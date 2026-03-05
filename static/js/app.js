const $ = (q)=>document.querySelector(q);

let state = {
  mode: "auto",
  preset: "Spotify - Standard",
  human: "on",
  outFmt: "MP3 320",
  manual: { loud:50, comp:50, eq:50, width:50 },
  oriUrl: null,
  mastUrl: null,
  compareMode: "mastered" // or "original"
};

function ui(){
  $("#app").innerHTML = `
  <div class="wrap">
    <div class="card">
      <div class="row between">
        <div>
          <h1>Mastering Pro</h1>
          <div class="hint">Upload lagu, lihat waveform, generate, lalu bandingkan ORI vs Mastered.</div>
        </div>
        <span class="pill" id="sys">CPU: - | MEM: -</span>
      </div>

      <hr>

      <div class="audioBox">
        <div class="hint">Upload Lagu</div>
        <input id="audio" class="file" type="file" accept=".wav,.mp3,.flac,.m4a,.aac,.ogg,.aiff" />
        <div class="hint" id="fileInfo" style="margin-top:8px;">Format: - | Durasi: - | File: -</div>

        <div class="hint" style="margin-top:10px;">Waveform (Original)</div>
        <div class="waveBox"><canvas id="waveOri" width="1200" height="180"></canvas></div>
      </div>

      <hr>

      <div class="audioBox">
        <div class="hint">Mode</div>
        <div class="row" style="margin-top:8px;">
          <button class="btn ${state.mode==="auto"?"primary":""}" id="m_auto">Auto</button>
          <button class="btn ${state.mode==="manual"?"primary":""}" id="m_manual">Manual</button>
        </div>

        <div id="controls" style="margin-top:10px;"></div>

        <div class="row between" style="margin-top:12px;">
          <div class="hint" id="status">Siap.</div>
          <button class="btn primary" id="gen">Generate</button>
        </div>
      </div>

      <div id="result" style="display:none; margin-top:12px;">
        <hr>

        <div class="audioBox">
          <div class="row between">
            <div class="badge">Bandingkan</div>
            <div class="row">
              <button class="btn ${state.compareMode==="original"?"primary":""}" id="btnOri">Original</button>
              <button class="btn ${state.compareMode==="mastered"?"primary":""}" id="btnMas">Mastered</button>
            </div>
          </div>

          <audio id="player" controls style="width:100%; margin-top:10px;"></audio>

          <div class="hint" style="margin-top:10px;">Waveform (After)</div>
          <div class="waveBox"><canvas id="waveMas" width="1200" height="180"></canvas></div>

          <div class="row" style="margin-top:12px;">
            <a class="btn primary" id="dl" href="#" download>Download</a>
            <button class="btn" id="again">Generate Lagi</button>
          </div>

          <div class="hint" style="margin-top:8px;">Toggle untuk dengar perbedaan cepat. Waveform After muncul setelah selesai.</div>
        </div>
      </div>
    </div>
  </div>
  `;

  bind();
  renderControls();
  pollSystem();
  setInterval(pollSystem, 3000);
}

function renderControls(){
  const c = $("#controls");
  if(state.mode === "auto"){
    c.innerHTML = `
      <div class="row between">
        <div class="badge">Human Feel</div>
        <div class="row">
          <button class="btn ${state.human==="on"?"primary":""}" id="h_on">ON</button>
          <button class="btn ${state.human==="off"?"primary":""}" id="h_off">OFF</button>
        </div>
      </div>

      <div style="margin-top:10px;">
        <div class="hint">Auto Preset</div>
        <select id="preset" class="file">
          ${[
            "Spotify - Warm",
            "Spotify - Loud",
            "Spotify - Standard",
            "YouTube - Clean",
            "YouTube - Punchy",
            "Apple Music - Smooth",
            "Apple Music - Loud",
            "Generic - Balanced",
            "Generic - Bass Up",
            "Generic - Airy"
          ].map(x=>`<option ${x===state.preset?"selected":""}>${x}</option>`).join("")}
        </select>
      </div>

      <div style="margin-top:10px;">
        <div class="hint">Output</div>
        <select id="outFmt" class="file">
          ${["WAV","FLAC","MP3 320","M4A/AAC"].map(x=>`<option ${x===state.outFmt?"selected":""}>${x}</option>`).join("")}
        </select>
      </div>

      <div class="hint" style="margin-top:8px;">Dropdown selalu aktif. Human Feel hanya nambah rasa.</div>
    `;
    $("#h_on").onclick = ()=>{ state.human="on"; renderControls(); };
    $("#h_off").onclick = ()=>{ state.human="off"; renderControls(); };
    $("#preset").onchange = (e)=> state.preset = e.target.value;
    $("#outFmt").onchange = (e)=> state.outFmt = e.target.value;

  } else {
    c.innerHTML = `
      <label class="hint">Manual (0 kiri, 50 tengah, 100 kanan)</label>
      ${slider("Loudness", "loud", state.manual.loud)}
      ${slider("Compression", "comp", state.manual.comp)}
      ${slider("EQ Brightness", "eq", state.manual.eq)}
      ${slider("Stereo Width", "width", state.manual.width)}
      <div style="margin-top:10px;">
        <div class="hint">Output</div>
        <select id="outFmt" class="file">
          ${["WAV","FLAC","MP3 320","M4A/AAC"].map(x=>`<option ${x===state.outFmt?"selected":""}>${x}</option>`).join("")}
        </select>
      </div>
    `;
    $("#outFmt").onchange = (e)=> state.outFmt = e.target.value;

    ["loud","comp","eq","width"].forEach(k=>{
      const s = $(`#s_${k}`);
      const v = $(`#v_${k}`);
      s.oninput = ()=>{ state.manual[k] = Number(s.value); v.textContent = s.value; };
    });
  }
}

function slider(label, key, val){
  return `
  <div class="sliderBlock">
    <div class="row between">
      <div class="badge">${label}</div>
      <div class="badge"><span id="v_${key}">${val}</span></div>
    </div>
    <div class="row between tiny" style="margin:6px 2px 2px;">
      <div class="hint">0</div><div class="hint">50</div><div class="hint">100</div>
    </div>
    <input id="s_${key}" class="slider" type="range" min="0" max="100" value="${val}">
  </div>`;
}

function bind(){
  $("#m_auto").onclick = ()=>{ state.mode="auto"; ui(); };
  $("#m_manual").onclick = ()=>{ state.mode="manual"; ui(); };

  $("#audio").onchange = async (e)=>{
    const f = e.target.files[0];
    if(!f) return;

    // set original url + audio metadata
    if(state.oriUrl) URL.revokeObjectURL(state.oriUrl);
    state.oriUrl = URL.createObjectURL(f);
    state.mastUrl = null;

    // draw ori waveform
    $("#status").textContent = "Membaca waveform original…";
    await drawWaveFromUrl(state.oriUrl, $("#waveOri"));
    $("#status").textContent = "Siap.";

    // duration
    const a = new Audio();
    a.src = state.oriUrl;
    a.onloadedmetadata = ()=>{
      const dur = fmtTime(a.duration);
      $("#fileInfo").textContent = `Format: ${guessFmt(f.name)} | Durasi: ${dur} | File: ${f.name}`;
    };
  };

  $("#gen").onclick = generate;

  $("#again").onclick = ()=>{
    $("#result").style.display = "none";
    $("#status").textContent = "Siap.";
  };

  // compare buttons (set source)
  $("#btnOri").onclick = ()=> setCompare("original");
  $("#btnMas").onclick = ()=> setCompare("mastered");
}

function setCompare(mode){
  state.compareMode = mode;
  const p = $("#player");
  const t = p.currentTime || 0;
  const was = !p.paused;

  if(mode === "original"){
    p.src = state.oriUrl || "";
  } else {
    p.src = state.mastUrl || "";
  }
  p.onloadedmetadata = ()=>{
    try{ p.currentTime = Math.min(t, p.duration || t); }catch(e){}
    if(was) p.play();
  };

  // repaint ui button styles only
  $("#btnOri").className = "btn " + (mode==="original" ? "primary":"");
  $("#btnMas").className = "btn " + (mode==="mastered" ? "primary":"");
}

async function pollSystem(){
  try{
    const r = await fetch("/api/system");
    const j = await r.json();
    $("#sys").textContent = `CPU: ${j.cpu}% | MEM: ${j.mem}%`;
  }catch(e){}
}

function setProcessing(on){
  const btn = $("#gen");
  if(on){
    btn.disabled = true;
    btn.innerHTML = `Processing <span class="spinner"></span>`;
  } else {
    btn.disabled = false;
    btn.textContent = "Generate";
  }
}

async function generate(){
  const f = $("#audio").files[0];
  if(!f){ $("#status").textContent="Pilih file dulu."; return; }

  setProcessing(true);
  $("#status").textContent = "Upload + proses…";

  const fd = new FormData();
  fd.append("audio", f);
  fd.append("mode", state.mode);
  fd.append("preset", state.preset);
  fd.append("human_feel", state.human);
  fd.append("out_fmt", state.outFmt);
  fd.append("manual_json", JSON.stringify(state.manual));

  const res = await fetch("/api/job/start", { method:"POST", body: fd });
  const data = await res.json();
  if(!data.ok){
    setProcessing(false);
    $("#status").textContent = data.error || "Gagal.";
    return;
  }

  await pollJob(data.job_id);
}

async function pollJob(jobId){
  while(true){
    const r = await fetch(`/api/job/${jobId}`);
    const j = await r.json();
    if(!j.ok){
      $("#status").textContent = j.error || "Job error.";
      setProcessing(false);
      return;
    }
    const job = j.job;
    $("#status").textContent = `${job.message} (${job.progress}%)`;

    if(job.status === "done" && job.download_url){
      setProcessing(false);
      $("#status").textContent = "Selesai.";

      state.mastUrl = job.download_url;

      // show result
      $("#result").style.display = "block";
      $("#dl").href = job.download_url;

      // default compare = mastered
      const p = $("#player");
      p.src = state.mastUrl;
      state.compareMode = "mastered";
      $("#btnOri").className = "btn";
      $("#btnMas").className = "btn primary";

      // draw mastered waveform
      $("#status").textContent = "Menggambar waveform hasil…";
      await drawWaveFromUrl(state.mastUrl, $("#waveMas"));
      $("#status").textContent = "Selesai.";

      return;
    }

    await new Promise(r=>setTimeout(r, 500));
  }
}

function fmtTime(sec){
  sec = Number(sec || 0);
  const m = Math.floor(sec/60);
  const s = Math.floor(sec%60);
  return `${m}:${String(s).padStart(2,"0")}`;
}

function guessFmt(name){
  const ext = (name||"").split(".").pop().toUpperCase();
  return ext || "-";
}

async function drawWaveFromUrl(url, canvas){
  const ctx = canvas.getContext("2d");
  // clear
  ctx.clearRect(0,0,canvas.width,canvas.height);

  const ac = new (window.AudioContext || window.webkitAudioContext)();
  const buf = await fetch(url).then(r=>r.arrayBuffer());
  const audio = await ac.decodeAudioData(buf);

  const data = audio.getChannelData(0); // mono preview
  const w = canvas.width;
  const h = canvas.height;

  // downsample: peak per pixel column
  const step = Math.max(1, Math.floor(data.length / w));
  const mid = Math.floor(h/2);

  // background
  ctx.fillStyle = "#000";
  ctx.fillRect(0,0,w,h);

  // waveform
  ctx.strokeStyle = "rgba(255,255,255,0.85)";
  ctx.lineWidth = 1;

  ctx.beginPath();
  for(let x=0; x<w; x++){
    const start = x*step;
    let min = 1, max = -1;
    for(let i=0; i<step; i++){
      const v = data[start+i] || 0;
      if(v < min) min = v;
      if(v > max) max = v;
    }
    const y1 = mid + (min * mid);
    const y2 = mid + (max * mid);
    ctx.moveTo(x, y1);
    ctx.lineTo(x, y2);
  }
  ctx.stroke();

  try{ await ac.close(); }catch(e){}
}

ui();
