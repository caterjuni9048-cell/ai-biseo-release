/* v3.23 비서 통화 녹음과 다시 듣기(준 1/2 "통화내용도 기록 되게"). 설계 docs/193
   녹음: 마이크 + 비서 목소리를 한 줄로 섞어 5초마다 기기(IndexedDB)에 적음 → 끝나면 비공개 저장소(Storage 'talks', 본인 폴더)에 올리고 기기에서 지움.
   통화에 보내는 소리 길은 건드리지 않고, 여기서 무엇이 실패해도 통화는 그대로 함. 녹음은 AI에 보내지 않음. */
const TalkRec = (() => {
  const SET = "biseo_talk_rec", SWEEP = "biseo_talk_sweep", BUCKET = "talks", DAY = 86400000;
  const KEEP_DAYS = 90, MAX_BYTES = 700e6, LOCAL_DAYS = 7, LIVE_MS = 90000, SLICE = 5000;
  const MIMES = ["audio/webm;codecs=opus", "audio/webm", "audio/mp4"];
  const $ = id => document.getElementById(id);
  const mimeOf = () => { try { return window.MediaRecorder && window.indexedDB ? MIMES.find(m => MediaRecorder.isTypeSupported(m)) || "" : ""; } catch (e) { return ""; } };
  const can = () => !!mimeOf();
  const on = () => { let v = ""; try { v = localStorage.getItem(SET) || ""; } catch (e) {} return v !== "off"; };
  const set = v => { try { localStorage.setItem(SET, v ? "on" : "off"); } catch (e) {} paintSet(); return on() === !!v; };
  const uid = () => window.Store && Store.user && Store.user.id;

  // ---------- 기기 안 보관: head(통화 하나) · part(5초 조각) ----------
  let dbp = null;
  const db = () => dbp || (dbp = new Promise((ok, no) => {
    const r = indexedDB.open("biseo_talkrec", 1);
    r.onupgradeneeded = () => { r.result.createObjectStore("head", { keyPath: "key" }); r.result.createObjectStore("part", { keyPath: "k" }); };
    r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error);
  }).catch(e => { dbp = null; throw e; }));
  const tx = async (mode, f) => { const d = await db(); return new Promise((ok, no) => { const t = d.transaction(["head", "part"], mode); let v; const q = f(t.objectStore("head"), t.objectStore("part")); if (q) q.onsuccess = () => { v = q.result; }; t.oncomplete = () => ok(v); t.onerror = t.onabort = () => no(t.error); }); };
  const rng = key => IDBKeyRange.bound(key + "|", key + "|\uffff"), pad = n => String(n).padStart(5, "0");
  const drop = key => tx("readwrite", (h, p) => { h.delete(key); p.delete(rng(key)); });

  // ---------- 녹음 ----------
  /** 통화 하나의 녹음. talk.js가 소리를 열 때마다 input(ctx)로 섞을 자리를 받고, 끝나면 finish() */
  function make(s) {
    if (!on() || !can()) return null;
    const mime = mimeOf(), R = { key: Date.now().toString(36) + Math.random().toString(36).slice(2, 7), at: Date.now(), part: 0, mr: null, dest: null, bad: false, over: false };
    let wait = Promise.resolve();   // 적는 차례
    const head = fin => ({ key: R.key, uid: uid(), id: s.id || "", at: R.at, live: fin ? 0 : Date.now(), mime, parts: R.part });
    const save = (part, n, blob) => { wait = wait.then(async () => { const buf = await blob.arrayBuffer(); await tx("readwrite", (h, p) => { h.put(head(false)); p.put({ k: `${R.key}|${pad(part)}|${pad(n)}`, part, buf }); }); }).catch(e => { if (!R.bad) console.warn("talk rec", e && e.message); R.bad = true; }); };
    R.input = ctx => {   // 새 소리 길(처음 또는 다시 엶) → 새 조각 파일
      R.stop(); if (R.over || R.bad) return null;
      try {
        const d = ctx.createMediaStreamDestination(); d.channelCount = 1; d.channelCountMode = "explicit";
        const mr = new MediaRecorder(d.stream, { mimeType: mime, audioBitsPerSecond: 24000 }), part = ++R.part; let n = 0;
        mr.ondataavailable = e => { if (e.data && e.data.size) save(part, ++n, e.data); };
        mr.onstop = () => { if (mr.done) mr.done(); }; mr.onerror = () => { R.bad = true; };
        mr.start(SLICE); R.mr = mr; R.dest = d; return d;
      } catch (e) { console.warn("talk rec", e && e.message); R.bad = true; R.mr = null; return null; }
    };
    R.stop = () => { const m = R.mr; R.mr = R.dest = null; if (!m || m.state === "inactive") return; const p = new Promise(ok => { m.done = ok; setTimeout(ok, 3000); }); try { m.stop(); } catch (e) { m.done(); } R.last = p; };
    R.beat = () => { const m = R.mr; if (m && m.state === "recording") try { m.requestData(); } catch (e) {} };
    Object.defineProperty(R, "live", { get: () => !!(R.mr && R.mr.state === "recording" && !R.bad) });
    /** keep = 남길 통화(말이 오간 것). 아니면 버림 */
    R.finish = async keep => {
      if (R.over) return; R.stop(); R.over = true; try { await R.last; } catch (e) {} await new Promise(r => setTimeout(r, 0)); await wait;
      try { if (!keep || !s.id || !R.part) await drop(R.key); else { await tx("readwrite", h => { h.put(head(true)); }); flush(); } } catch (e) {}
    };
    return R;
  }

  // ---------- 올리기 ----------
  let busy = false, again = false;
  async function flush() {
    if (!can() || !uid() || !navigator.onLine || !Store.talkRecPut) return; if (busy) { again = true; return; } busy = true; let put = 0;
    try {
      for (const h of await tx("readonly", h => h.getAll()) || []) {
        if (h.uid !== uid() || (h.live && Date.now() - h.live < LIVE_MS)) continue;   // 통화 중인 것은 둠
        if (Date.now() - h.at > LOCAL_DAYS * DAY || !h.id) { await drop(h.key); if (h.id) showToast("인터넷으로 올리지 못한 7일 지난 통화 녹음을 지웠습니다"); continue; }
        const ps = await tx("readonly", (x, p) => p.getAll(rng(h.key))) || [], type = h.mime.split(";")[0], ext = type === "audio/mp4" ? "m4a" : "webm", no = [...new Set(ps.map(p => p.part))].sort((a, b) => a - b);
        if (!no.length) { await drop(h.key); continue; }
        for (const n of no) await Store.talkRecPut(`${h.id}.${n}.${ext}`, new Blob(ps.filter(p => p.part === n).map(p => p.buf), { type }));
        await drop(h.key); put++;
      }
    } catch (e) { console.warn("talk rec up", e && e.message); }   // 다음에 앱을 열거나 인터넷이 되면 다시
    finally { busy = false; }
    if (again) { again = false; return flush(); }
    if (put) await load();
  }

  // ---------- 목록(저장소에 실제 있는 것만) ----------
  let files = new Map(), loaded = false;   // 통화 id → [{name, part}]
  async function load() {
    if (!uid() || !navigator.onLine || !Store.talkRecList) return;
    try {
      const xs = await Store.talkRecList(), m = new Map();
      xs.forEach(f => { const g = String(f.name).match(/^([0-9a-f-]{36})\.(\d+)\.\w+$/i); if (g) m.set(g[1], [...(m.get(g[1]) || []), { name: f.name, part: +g[2] }]); });
      m.forEach(v => v.sort((a, b) => a.part - b.part)); const was = [...files.keys()].join(); files = m; loaded = true; if (was !== [...m.keys()].join()) redraw();
      await sweep(xs);
    } catch (e) { console.warn("talk rec list", e && e.message); }
  }
  /** 하루 한 번: 90일 지난 것, 모두 700MB를 넘으면 오래된 것부터 */
  function old(xs, now) {
    const s = xs.map(f => ({ name: f.name, at: Date.parse(f.created_at) || now, n: (f.metadata && +f.metadata.size) || 0 })).sort((a, b) => a.at - b.at); let sum = s.reduce((a, f) => a + f.n, 0);
    return s.filter(f => { if (now - f.at > KEEP_DAYS * DAY || sum > MAX_BYTES) { sum -= f.n; return true; } return false; }).map(f => f.name);
  }
  async function sweep(xs) {
    const today = new Date().toISOString().slice(0, 10); try { if (localStorage.getItem(SWEEP) === today) return; localStorage.setItem(SWEEP, today); } catch (e) { return; }
    const d = old(xs, Date.now()); if (d.length) { await Store.talkRecDel(d); const gone = new Set(d); files.forEach((v, k) => { const l = v.filter(f => !gone.has(f.name)); if (l.length) files.set(k, l); else files.delete(k); }); redraw(); }
  }
  const redraw = () => { if (typeof renderCloudChat === "function") renderCloudChat(); if (box && box.dataset.calls) draw(); };
  const has = id => files.has(id);
  const btn = id => has(id) ? `<button type="button" class="btn btn-sm rec-play" onclick="TalkRec.play('${id}')">▶ 다시 듣기</button>` : "";

  // ---------- 다시 듣기: 화면 위 재생 막대 하나 ----------
  let P = null, bar = null, au = null;
  const mm = s => Number.isFinite(s) && s >= 0 ? `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, "0")}` : "-:--";
  function mkBar() {
    if (bar) return; bar = document.createElement("div"); bar.id = "rec-bar"; bar.className = "rec-bar"; bar.setAttribute("role", "region"); bar.setAttribute("aria-label", "통화 다시 듣기");
    bar.innerHTML = `<div class="rec-top"><b id="rec-nm"></b><button type="button" class="btn btn-sm" id="rec-x">닫기</button></div>
      <input type="range" id="rec-seek" min="0" max="100" step="0.1" value="0" aria-label="재생 위치">
      <div class="rec-row"><button type="button" class="btn btn-sm btn-primary" id="rec-go">재생</button><span id="rec-t" class="rec-t"></span><button type="button" class="btn btn-sm" id="rec-rate">1배</button><button type="button" class="btn btn-sm" id="rec-del">녹음 삭제</button></div>`;
    document.body.appendChild(bar); au = new Audio(); au.preload = "auto"; bar.appendChild(au);
    $("rec-x").onclick = close; $("rec-go").onclick = () => { if (!P || !P.ready) return; if (au.paused) au.play().catch(() => {}); else au.pause(); };
    $("rec-rate").onclick = () => { if (!P) return; P.rate = P.rate === 1 ? 1.5 : P.rate === 1.5 ? 2 : 1; au.playbackRate = P.rate; paint(); };
    $("rec-seek").oninput = e => { if (P && P.ready && Number.isFinite(P.dur)) au.currentTime = P.dur * e.target.value / 100; };
    $("rec-del").onclick = () => P && del(P.id);
    au.ontimeupdate = au.onplay = au.onpause = paint; au.onended = () => { if (P && P.ready) part(P.i + 1); };
  }
  function paint() {
    if (!P || !bar) return; const n = P.list.length;
    $("rec-nm").textContent = `통화 다시 듣기${n > 1 ? ` ${P.i + 1}/${n}` : ""}`; $("rec-go").textContent = !P.ready ? "여는 중" : au.paused ? "재생" : "멈춤"; $("rec-rate").textContent = P.rate + "배";
    const t = P.ready ? au.currentTime : 0; $("rec-t").textContent = `${mm(t)} / ${mm(P.dur)}`; if (document.activeElement !== $("rec-seek") || au.paused) $("rec-seek").value = P.ready && P.dur ? t / P.dur * 100 : 0;
  }
  async function part(i) {
    const p = P; if (!p) return; if (i >= p.list.length) { if (p.list.length > 1) { p.hold = true; return part(0); } au.currentTime = 0; au.pause(); return paint(); }
    p.i = i; p.ready = false; p.dur = NaN; paint();
    try {
      const b = p.blob[i] || (p.blob[i] = await Store.talkRecGet(p.list[i].name)); if (P !== p || p.i !== i) return;
      if (p.url) URL.revokeObjectURL(p.url); au.src = p.url = URL.createObjectURL(b); au.playbackRate = p.rate;
      await new Promise((ok, no) => { au.onloadedmetadata = ok; au.onerror = () => no(new Error("소리를 열 수 없습니다")); });
      if (!Number.isFinite(au.duration)) { await new Promise(ok => { const f = () => { if (Number.isFinite(au.duration)) { au.removeEventListener("durationchange", f); ok(); } }; au.addEventListener("durationchange", f); setTimeout(ok, 4000); au.currentTime = 1e7; }); au.currentTime = 0; }   // 녹음 파일에는 길이가 안 적혀 있어 끝까지 한 번 찾아 길이를 앎
      if (P !== p || p.i !== i) return; p.dur = au.duration; p.ready = true; if (!p.hold) await au.play().catch(() => {}); p.hold = false; paint();
    } catch (e) { if (P === p) { close(); showToast("녹음을 열지 못했습니다" + (navigator.onLine ? "" : ": 인터넷 연결이 필요합니다")); } }
  }
  function play(id) {
    if (window.Talk && Talk.active()) return showToast("통화 중에는 다시 들을 수 없습니다"); const list = files.get(id); if (!list) return showToast("녹음이 없습니다");
    mkBar(); close(); P = { id, list, i: 0, rate: 1, blob: [], ready: false, dur: NaN }; bar.classList.add("on"); part(0);
  }
  function close() { const p = P; P = null; if (au) { au.pause(); au.onerror = null; au.removeAttribute("src"); au.load(); } if (p && p.url) URL.revokeObjectURL(p.url); if (bar) bar.classList.remove("on"); }
  async function del(id) {
    const l = files.get(id); if (!l || !confirm("이 통화의 녹음을 삭제할까요?\n되돌릴 수 없습니다. 글 기록과 요약은 남습니다.")) return;
    try { await Store.talkRecDel(l.map(f => f.name)); files.delete(id); close(); redraw(); showToast("녹음을 삭제했습니다"); } catch (e) { showToast("삭제하지 못했습니다"); }
  }

  // ---------- 보관함 [🎧 비서 통화] ----------
  let box = null, q = "", rows = [], more = false, err = "", seq = 0, got = false, timer = 0;
  const esc = s => Store.esc(s), kst = at => new Date(Date.parse(at) + 9 * 3600e3).toISOString();
  function draw() {
    if (!box || !box.isConnected || !box.dataset.calls) return; let h = "", d = "";
    if (err) h = `<div class="card muted" style="text-align:center;">${esc(err)} <button class="btn btn-sm" type="button" onclick="TalkRec.reload()">다시</button></div>`;
    else if (!got) h = `<div class="card muted" style="text-align:center;">불러오는 중…</div>`;
    else if (!rows.length) h = `<div class="card muted" style="text-align:center;">${q ? "찾는 통화가 없습니다." : "비서와 통화한 기록이 없습니다."}</div>`;
    rows.forEach(r => { const k = kst(r.created_at), day = k.slice(0, 10); if (day !== d) { d = day; h += `<div class="muted" style="font-weight:700;margin:12px 2px 6px;">${+day.slice(5, 7)}/${+day.slice(8)} (${"일월화수목금토"[new Date(day + "T00:00:00Z").getUTCDay()]})</div>`; }
      h += `<div class="card call-rec"><div class="muted" style="font-size:14px;">${k.slice(11, 16)}</div>${fmtTalkLog({ id: r.id, text: esc(r.content) })}</div>`; });
    if (more) h += `<button class="btn" type="button" style="width:100%;" onclick="TalkRec.next()">이전 통화 더 보기</button>`; box.innerHTML = h;
  }
  async function fetchRows(add) {
    const me = ++seq; try { const r = await Store.talkLogs(add && rows.length ? rows[rows.length - 1].created_at : "", q); if (me !== seq) return; rows = add ? [...rows, ...r] : r; more = r.length === 30; got = true; err = ""; } catch (e) { if (me !== seq) return; err = (e && e.message) || "불러오지 못했습니다"; } draw();
  }
  function show(el, query) { const same = box === el && el.dataset.calls && q === query; box = el; box.dataset.calls = "1"; q = query || ""; if (!same) { got = false; rows = []; more = false; err = ""; clearTimeout(timer); timer = setTimeout(() => fetchRows(false), q ? 350 : 0); } else if (got) { clearTimeout(timer); timer = setTimeout(() => fetchRowsHead(), 600); } draw(); if (!loaded) load(); }
  async function fetchRowsHead() { if (rows.length <= 30) fetchRows(false); }   // 새 통화·요약이 들어왔을 때 첫 쪽만 다시

  // ---------- 설정 ----------
  function paintSet() { const el = $("talk-rec-set"); if (!el) return; const c = can(), v = c && on(); el.innerHTML = `<b>비서 통화 녹음</b><div class="ai-row${v ? "" : " off"}"><span class="ai-nm"><b>${v ? "녹음함" : "녹음 안 함"}</b><small>${c ? "90일 보관 · 본인만 들을 수 있음" : "이 기기는 녹음을 지원하지 않습니다"}</small></span><button class="btn btn-sm${v ? " btn-primary" : ""}" ${c ? "" : "disabled"} onclick="TalkRec.set(${!v})" aria-pressed="${v}">${v ? "사용 중" : "사용"}</button></div><div class="muted" style="font-size:14px;margin-top:6px;">다음 통화부터, 이 기기에만 적용됩니다. 통화 글과 요약은 녹음과 관계없이 남습니다.</div>`; }

  function onReady() { setTimeout(async () => { await flush(); await load(); }, 3500); }
  window.addEventListener("online", () => flush());
  return { make, on, set, can, flush, load, has, btn, play, close, del, show, hide(el) { if (el) delete el.dataset.calls; }, next: () => fetchRows(true), reload() { got = false; err = ""; draw(); fetchRows(false); }, paintSet, onReady, _t: { old, tx, get P() { return P; }, get au() { return au; } } };
})();
window.TalkRec = TalkRec;
