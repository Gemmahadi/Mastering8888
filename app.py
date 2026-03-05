import os, time, uuid, shutil, asyncio
import subprocess
from pathlib import Path
from dataclasses import dataclass, asdict
from typing import Dict, Optional

import psutil
from fastapi import FastAPI, Request, UploadFile, File, Form
from fastapi.responses import HTMLResponse, JSONResponse, FileResponse
from fastapi.staticfiles import StaticFiles
from fastapi.templating import Jinja2Templates

BASE = Path("/root/mastering8888")
RUNTIME = BASE / "runtime"
TMP = RUNTIME / "tmp"
TMP.mkdir(parents=True, exist_ok=True)

def env_int(k: str, d: int) -> int:
    try: return int(os.getenv(k, str(d)).strip() or d)
    except: return d

MAX_UPLOAD_MB = env_int("MAX_UPLOAD_MB", 200)

app = FastAPI(title="Mastering Pro", version="1.0")
app.mount("/static", StaticFiles(directory=str(BASE / "static")), name="static")
templates = Jinja2Templates(directory=str(BASE / "templates"))

@dataclass
class Job:
    id: str
    filename: str
    status: str
    progress: int
    message: str
    src_path: str
    out_path: str
    created_at: float

JOBS: Dict[str, Job] = {}

def cpu_mem():
    try: cpu = int(psutil.cpu_percent(interval=0.1))
    except: cpu = 0
    try: mem = int(psutil.virtual_memory().percent)
    except: mem = 0
    return cpu, mem

@app.get("/", response_class=HTMLResponse)
async def home(request: Request):
    return templates.TemplateResponse("index.html", {"request": request})

@app.get("/api/system")
async def api_system():
    cpu, mem = cpu_mem()
    return {"cpu": cpu, "mem": mem, "max_upload_mb": MAX_UPLOAD_MB}

async def save_upload(job_id: str, up: UploadFile) -> str:
    ext = (up.filename or "audio").split(".")[-1].lower()
    path = TMP / f"{job_id}_in.{ext}"
    limit = MAX_UPLOAD_MB * 1024 * 1024
    total = 0
    with path.open("wb") as f:
        while True:
            chunk = await up.read(1024 * 1024)
            if not chunk: break
            total += len(chunk)
            if total > limit:
                try: path.unlink(missing_ok=True)
                except: pass
                raise ValueError("too_big")
            f.write(chunk)
    return str(path)


def preset_params(preset: str, human: str, mode: str, manual_json: str):
    # basic targets (LUFS) per platform-ish (simplified)
    preset = (preset or "").lower()
    human_on = (human or "").lower() == "on"

    # loudness target + extra flavor
    if "spotify" in preset:
        lufs = -14.0
        tp = -1.0
        if "loud" in preset: lufs = -11.0
        if "warm" in preset: warm = 1
        else: warm = 0
    elif "youtube" in preset:
        lufs = -14.0
        tp = -1.0
        warm = 0
        if "punchy" in preset: lufs = -12.0
    elif "apple" in preset:
        lufs = -16.0
        tp = -1.0
        warm = 0
        if "loud" in preset: lufs = -14.0
        if "smooth" in preset: warm = 1
    else:
        lufs = -14.0
        tp = -1.0
        warm = 0

    # manual mapping (0-100) -> gentle ranges
    # loudness: +/- 3 LU
    # comp: ratio-ish effect via threshold
    # eq: brightness shelf
    # width: stereo widen (we do very light or skip on mono)
    try:
        import json
        m = json.loads(manual_json or "{}") if isinstance(manual_json, str) else (manual_json or {})
    except Exception:
        m = {}
    loud = float(m.get("loud", 50))
    comp = float(m.get("comp", 50))
    eq = float(m.get("eq", 50))
    wid = float(m.get("width", 50))

    if mode == "manual":
        lufs += (loud - 50.0) * (3.0/50.0)  # -3..+3 LU shift
        warm = 0  # manual overrides "warm" preset feel, keep neutral

    # EQ shelf amount: -2..+2 dB
    shelf_db = (eq - 50.0) * (2.0/50.0)

    # compressor threshold: -18..-10 dB
    thr = -18.0 + (comp/100.0)*8.0
    # makeup gain small
    makeup = 2.0

    # human feel = micro randomization (tiny)
    if human_on:
        import random
        lufs += random.uniform(-0.2, 0.2)
        shelf_db += random.uniform(-0.2, 0.2)
        thr += random.uniform(-0.5, 0.5)

    return dict(lufs=lufs, tp=tp, warm=warm, shelf_db=shelf_db, thr=thr, makeup=makeup, wid=wid)

def build_filter(params):
    # simple chain: EQ -> comp -> limiter -> loudnorm
    shelf = params["shelf_db"]
    thr = params["thr"]
    makeup = params["makeup"]

    # warm = low-shelf tiny
    if params["warm"]:
        warm_f = "bass=g=1.2:f=120:w=0.7"
    else:
        warm_f = ""

    # high shelf for brightness
    hs = f"highshelf=f=6000:g={shelf:.2f}:w=0.7"

    comp = f"acompressor=threshold={thr:.1f}dB:ratio=2.5:attack=5:release=120:makeup={makeup:.1f}"

    # limiter before loudnorm to avoid overs
    lim = "alimiter=limit=0.98:level=disabled"

    # loudnorm (EBU R128) single-pass (good enough for this tool)
    ln = f"loudnorm=I={params['lufs']:.2f}:TP={params['tp']:.2f}:LRA=11"

    parts = [x for x in [warm_f, hs, comp, lim, ln] if x]
    return ",".join(parts)

def out_ext(out_fmt: str):
    o = (out_fmt or "wav").lower()
    if "flac" in o: return "flac"
    if "mp3" in o: return "mp3"
    if "m4a" in o or "aac" in o: return "m4a"
    return "wav"

def ffmpeg_cmd(src: str, dst: str, filt: str, ext: str):
    # choose encoder per ext
    if ext == "mp3":
        enc = ["-c:a", "libmp3lame", "-b:a", "320k"]
    elif ext == "flac":
        enc = ["-c:a", "flac"]
    elif ext == "m4a":
        enc = ["-c:a", "aac", "-b:a", "256k"]
    else:
        enc = ["-c:a", "pcm_s16le"]

    return ["ffmpeg", "-y", "-i", src, "-vn", "-af", filt] + enc + [dst]

async def simulate_master(job: Job, out_fmt: str, preset: str = "Spotify - Standard", human: str = "off", mode: str = "auto", manual_json: str = "{}"):
    job.status = "processing"
    job.message = "Processing…"
    job.progress = 1

    ext = out_ext(out_fmt)
    out_path = TMP / f"{job.id}_out.{ext}"

    params = preset_params(preset, human, mode, manual_json)
    filt = build_filter(params)
    cmd = ffmpeg_cmd(job.src_path, str(out_path), filt, ext)

    # run ffmpeg
    try:
        proc = await asyncio.create_subprocess_exec(
            *cmd,
            stdout=asyncio.subprocess.DEVNULL,
            stderr=asyncio.subprocess.PIPE
        )
        # progress fake-ish (we can't parse easily without -progress); still give UI movement
        for p in range(2, 90):
            job.progress = p
            await asyncio.sleep(0.05)
            if proc.returncode is not None:
                break

        err = await proc.stderr.read()
        rc = await proc.wait()
        if rc != 0:
            job.status = "error"
            job.progress = 0
            job.message = "FFmpeg error"
            # keep a short snippet
            try:
                txt = (err.decode("utf-8", "ignore")[-800:]).strip()
                job.message = "FFmpeg error: " + (txt.splitlines()[-1] if txt else "unknown")
            except:
                pass
            return
    except Exception as e:
        job.status = "error"
        job.progress = 0
        job.message = f"Error: {e}"
        return

    job.out_path = str(out_path)
    job.progress = 100
    job.status = "done"
    job.message = "Done."


@app.post("/api/job/start")
async def start_job(
    audio: UploadFile = File(...),
    mode: str = Form("auto"),
    preset: str = Form("Spotify - Standard"),
    human_feel: str = Form("off"),
    out_fmt: str = Form("WAV"),
    manual_json: str = Form("{}"),
):
    fn = audio.filename or "audio.wav"
    ext = fn.split(".")[-1].lower()
    allowed = {"wav","mp3","flac","m4a","aac","ogg","aiff"}
    if ext not in allowed:
        return JSONResponse({"ok": False, "error": f"Format tidak didukung: .{ext}"}, status_code=400)

    jid = uuid.uuid4().hex[:12]
    try:
        src = await save_upload(jid, audio)
    except ValueError:
        return JSONResponse({"ok": False, "error": f"File terlalu besar. Max {MAX_UPLOAD_MB} MB."}, status_code=413)

    job = Job(
        id=jid,
        filename=fn,
        status="queued",
        progress=0,
        message="Queued…",
        src_path=src,
        out_path="",
        created_at=time.time(),
    )
    JOBS[jid] = job

    # run async
    asyncio.create_task(simulate_master(job, out_fmt, preset=preset, human=human_feel, mode=mode, manual_json=manual_json))
    return {"ok": True, "job_id": jid}

@app.get("/api/job/{job_id}")
async def get_job(job_id: str):
    job = JOBS.get(job_id)
    if not job:
        return JSONResponse({"ok": False, "error": "Job not found"}, status_code=404)

    d = asdict(job)
    d.pop("src_path", None)
    d.pop("out_path", None)
    if job.status == "done" and job.out_path and Path(job.out_path).exists():
        d["download_url"] = f"/api/job/{job_id}/download"
    else:
        d["download_url"] = None
    return {"ok": True, "job": d}

@app.get("/api/job/{job_id}/download")
async def download(job_id: str):
    job = JOBS.get(job_id)
    if not job or job.status != "done" or not job.out_path or not Path(job.out_path).exists():
        return JSONResponse({"ok": False, "error": "Output not ready"}, status_code=400)

    original = Path(job.filename).stem
    ext = Path(job.out_path).suffix
    dlname = f"{original}{ext}"
    return FileResponse(job.out_path, filename=dlname, media_type="application/octet-stream")
