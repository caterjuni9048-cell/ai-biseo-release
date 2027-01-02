/* 준의 업무비서 v1.49 — 비서와 통화(실시간 음성 대화)
   서버(/talk-start)가 준 1회용 입장권으로 Gemini Live에 바로 연결. API 키는 여기 없음. 소리는 talkrec.js가 따로 녹음(v3.23).
   업무가 바뀌는 길은 지금 AI 대화와 똑같음: work_order → 확인 카드 → 준이 말로 "저장"(아래 gate가 따로 검사)하거나 화면 [저장]. */
const Talk = (() => {
  const $ = id => document.getElementById(id);
  const Q_KEY = "biseo_talk_q", IDLE_MS = 120000, WARN_SEC = 1440, MAX_TRY = 3;
  // v1.77 준 12/27: 직접 건 통화는 브리핑부터 하지 않고 먼저 물음. 브리핑·일정 확인은 준이 해 달라고 할 때만
  const GREET = "(통화가 연결됐습니다. '준님, 일정 브리핑을 할까요? 아니면 다른 업무 질문이 있으신가요?'라고만 말하고 준의 대답을 기다리세요. 일정, 건수, 완료 여부는 준이 브리핑을 해 달라고 하기 전에는 말하지 마세요. 한국어로만 말하세요.)";
  const USED_KEY = "biseo_talk_used";
  const VOL_KEY = "biseo_talk_vol", NEWS_MS = 60000;
  const WARM_MS = 180000, WARM_HOUR = 12, WARM_REST = 600000, WARM_KEEP = 90000;   // 구글은 2분 동안 아무것도 안 보내면 끊음(12/24 실측) → 90초에 무음 0.1초 한 번
  let S = null;
  const sleep = ms => new Promise(r => setTimeout(r, ms));
  const active = () => !!(S && !S.over);
  const flat = s => String(s || "").replace(/[\s.,!?~…"'·:;()[\]\-–—/→]/g, "");

  // ---------- 짧은 대답 판단(서버 voiceAnswer와 같은 뼈대 + 통화용 막는 말) ----------
  function answerOf(text, n) {
    const s = flat(text);
    if (!s || s.length > 18) return { d: "unknown" };
    if (!(n > 0)) { if (/^(?:네|예|응|어|그래)?(?:반영(?:하라|해라|하자|해|해줘|해주세요|하세요|시켜)|그렇게(?:바꿔|고쳐|수정해|반영해|해)(?:라|줘|주세요)?)$/.test(s)) return { d: "save" }; }   // v3.9 대답 전체가 이 말일 때만
    if (/취소|아니|아냐|하지마|하지말|말고|말아|그만|안해|안돼|싫어|^됐어|잠깐|잠시|다시|틀렸|틀려|바꿔|노$|^노/.test(s)) return { d: /잠깐|잠시|다시|틀렸|틀려|바꿔|말고/.test(s) && !/취소/.test(s) ? "unknown" : "cancel" };
    if (n > 0) {
      const NUM = { 1: 1, 2: 2, 3: 3, 4: 4, 5: 5, 일: 1, 이: 2, 삼: 3, 사: 4, 오: 5, 첫: 1, 첫째: 1, 한: 1, 두: 2, 둘째: 2, 세: 3, 셋째: 3, 네: 4, 넷째: 4, 다섯: 5 };
      const m = s.match(/^(?:네|응|어|음)?(?:후보)?(\d|일|이|삼|사|오|첫째|첫|한|둘째|두|셋째|세|넷째|네|다섯)(?:번째|번|째)/);
      return m && NUM[m[1]] <= n ? { d: "pick", n: NUM[m[1]] } : { d: "unknown" };
    }
    if (/(저장|등록)(했|됐|된|한거|할까|하면|되나|되면|인가|이야)/.test(s)) return { d: "unknown" };   // 물음은 대답이 아님
    if (/저장|등록/.test(s)) return { d: "save" };
    if (/^(?:네|예|응|어)?(?:포장|조장|저짱|저쟁|제장|저정)(?:하라|해라|하자|해|해줘|해주세요|하세요|시켜)$/.test(s)) return { d: "save" };   // v1.75 "저장하라"가 잘못 들린 말(대답 전체가 이 말일 때만)
    if (/^(네|예|응|어|그래|좋아|맞아|오케이|ok|okay|네네|예예|응응|알았어|그렇게해)(요|줘|해|해줘|해요|해주세요|맞아|맞아요|그래|좋아)?$/i.test(s)) return { d: "save" };
    return { d: "unknown" };
  }
  // v3.21 카드마다 받는 말(승인·거절·보내·연결…). 대답 전체가 "(네, 그거) + 그 말 + (해 줘)"일 때만. 그 밖은 지금의 저장·취소 판단 그대로
  const PRE = "(?:네|예|응|어|음|그래|그럼|좋아|맞아|맞아요|맞습니다|오케이|알았어|그거|그걸|그건|이거|그대로|이대로|바로|지금|다|둘다|모두|전부|빨리|얼른|그냥|이제)*", POST = "(?:하라|해라|하자|하세요|하십시오|해주세요|해주십시오|해줘요?|해요?|합시다|시켜|시켜줘|주세요|주십시오|줘요?|버려|자|라|요|고)?";
  function judge(c, text) {
    if (c.kind === "pick") return answerOf(text, c.items.length);
    if (c.yes) { const s = flat(text); if (s.length <= 18) { if (new RegExp(`^${PRE}(?:${c.yes})${POST}$`).test(s)) return { d: "save" }; if (c.odd && new RegExp(`^${PRE}(?:${c.odd})${POST}$`).test(s)) return { d: "odd" }; } }
    return answerOf(text, 0);
  }
  // 비서가 실제로 이 카드를 읽었나: 카드 낱말(2글자 이상)이 하나라도 비서 말에 있어야 함
  function readOk(said, cardText) {
    const r = flat(said); if (r.length < 6) return false;
    const w = String(cardText || "").split(/[\s·,()/→:.]+/).filter(x => x.length >= 2 && !/^(추가|변경|취소|저장|확인|거래처|미확인|\d+번|\d+[월일]|[월화수목금토일]요일)$/.test(x) && !/^\d+$/.test(x));
    return !w.length || w.some(x => r.includes(flat(x)));
  }

  // 여러 건 카드는 건마다 이름이 읽혀야 함("완료로 표시할까요?"만으로는 안 열림)
  const DIG = { 영: 0, 공: 0, 일: 1, 이: 2, 삼: 3, 사: 4, 오: 5, 육: 6, 륙: 6, 칠: 7, 팔: 8, 구: 9 }, digOf = t => flat(t).replace(/[영공일이삼사오육륙칠팔구]/g, c => DIG[c]);
  const cardRead = c => c.fn ? c.need.every(n => n && n.d4 ? digOf(c.said).includes(n.d4) : readOk(c.said, n)) : c.ops ? c.ops.every(o => readOk(c.said, o.it.label.replace(/출고/g, " "))) : readOk(c.said, c.text);

  // ---------- v1.52 새벽(0~4시대, 한국 시간)의 "내일": 어느 날인지 준에게 묻기 전엔 처리 안 함 ----------
  const VAGUE = /내일|모레|낼(?!착)/, DATED = /\d{1,2}\s*(?:월\s*\d{1,2}\s*일|\/\s*\d{1,2}|일(?!\s*(?:치|분|간)))|(?:십|이십|삼십)?[일이삼사오육칠팔구십]\s*월\s*[일이삼사오육칠팔구십]+\s*일|(?:이십|삼십|십)[일이삼사오육칠팔구]?\s*일/;
  function dawnStop(s, text) {
    const k = new Date(Date.now() + 9 * 3600e3); if (k.getUTCHours() >= 5) return "";
    const me = s.lines.slice(s.dawnFrom || 0).filter(l => l.who === "me").map(l => l.text), last = me[me.length - 1] || "";
    if (!VAGUE.test(text) && !me.some(t => VAGUE.test(t))) return "";
    // 물어본 뒤 준이 날짜를 말했거나 "오늘"이라고 하면 통과(그때도 지시 글에는 날짜가 있어야 함)
    if (DATED.test(text) && !VAGUE.test(text) && (DATED.test(last) || (s.dawnAsk && s.lines.length > s.dawnAsk && /오늘|[월화수목금토일]요일|맞아|맞습|^\s*(응|어|네|예|그래)/.test(last)))) return "";
    const d = n => { const x = new Date(k.getTime() + n * 86400e3); return `${x.getUTCMonth() + 1}월 ${x.getUTCDate()}일 ${"일월화수목금토"[x.getUTCDay()]}요일`; }, m = /모레/.test(text + me.join(" ")) ? 1 : 0;
    s.dawnAsk = s.lines.length;
    return `지금은 새벽이라 준이 말한 날이 ${d(m)}인지 ${d(m + 1)}인지 모릅니다. "${d(m)}입니까, ${d(m + 1)}입니까?"라고 물어보고, 준이 대답하면 그 날짜를 적어 work_order를 다시 부르세요`;
  }

  // v1.52.1 준이 "바꿔·옮겨"라고 했는데 비서가 "알림 설정"으로 바꿔 적으면, 옮기는 변경이라고 덧붙임
  const MOVE = /바꿔|바꾸|옮겨|옮기|미뤄|미루|당겨|변경/, ALARM = /알림|알람|알려|전화/;
  function moveNote(s, text) {
    if (!ALARM.test(text) || MOVE.test(text)) return "";
    return s.lines.slice(s.dawnFrom || 0).some(l => l.who === "me" && MOVE.test(l.text) && !ALARM.test(l.text)) ? " (알림만이 아니라 그 업무의 날짜·시각을 옮기는 변경)" : "";
  }

  // ---------- 비서 소리 크기: 0~100, 실제 크기 = (값/100)². 이 기기에 기억 ----------
  const vol = () => { const v = parseInt(localStorage.getItem(VOL_KEY) ?? "", 10); return v >= 0 && v <= 100 ? v : 50; };
  function setVol(v) {
    v = Math.max(0, Math.min(100, Math.round(Number(v) / 5) * 5)); if (!Number.isFinite(v)) return vol();
    try { localStorage.setItem(VOL_KEY, String(v)); } catch (e) {}
    const s = S; if (s && s.gain && s.ctx) { const t = s.ctx.currentTime; s.gain.gain.cancelScheduledValues(t); s.gain.gain.setTargetAtTime((v / 100) ** 2, t, 0.02); }   // 약 60ms에 걸쳐 부드럽게
    paintVol(v); return v;
  }
  function paintVol(v = vol()) { const r = $("talk-vol"), t = $("talk-vol-t"); if (r && +r.value !== v) r.value = v; if (t) t.textContent = v ? `비서 소리 ${v}%` : "비서 소리 꺼짐"; }

  // ---------- 소리 ----------
  function b64OfI16(a) { const u = new Uint8Array(a.buffer, a.byteOffset, a.byteLength); let s = ""; for (let i = 0; i < u.length; i += 0x8000) s += String.fromCharCode.apply(null, u.subarray(i, i + 0x8000)); return btoa(s); }
  // 이어지는 소리를 16kHz로(조각 경계에서도 끊기지 않게 남은 자리를 기억)
  function makeResampler(rate) {
    const ratio = rate / 16000; let rest = new Float32Array(0), pos = 0;
    return d => {
      const all = new Float32Array(rest.length + d.length); all.set(rest); all.set(d, rest.length);
      const out = []; let p = pos;
      while (p + ratio <= all.length) { const a = Math.floor(p), b = Math.max(a + 1, Math.floor(p + ratio)); let s = 0; for (let j = a; j < b; j++) s += all[j]; s /= b - a; out.push(Math.max(-1, Math.min(1, s)) * 0x7fff); p += ratio; }
      const cut = Math.floor(p); rest = all.slice(cut); pos = p - cut;
      return Int16Array.from(out);
    };
  }
  async function openAudio(s) {
    const AC = window.AudioContext || window.webkitAudioContext;
    const c = s.ctx = new AC();
    if (c.state !== "running") { try { await Promise.race([c.resume(), sleep(800)]); } catch (e) {} }
    if (s.over) { try { c.close(); } catch (e) {} return; }
    if (c.state !== "running") throw Object.assign(new Error("눌러서 시작해야 합니다"), { code: "gesture" });
    s.gain = c.createGain(); s.gain.gain.value = (vol() / 100) ** 2; s.gain.connect(c.destination);
    c.onstatechange = () => { if (!s.over && s.ctx === c && c.state !== "running" && !document.hidden) c.resume().catch(() => {}); };   // 전화·다른 앱이 소리를 가져가 멈추면 다시 켬
    if (s.rec === undefined) s.rec = window.TalkRec ? TalkRec.make(s) : null; s.recIn = s.rec ? s.rec.input(c) : null;   // v3.23 녹음(안 되면 통화만)
    s.ctxT = -1; const w = s.early; s.early = []; w.forEach(x => play(s, x));
  }
  // v1.66 마이크를 먼저 켠 뒤 소리 출력을 엶. 안드로이드는 출력을 여는 순간의 상태로 통로를 정함:
  // 마이크보다 먼저 열면 '미디어' 소리, 켠 뒤 열면 '통화' 소리. 통화 중 폰 음량 버튼은 통화 소리만 움직이므로, 먼저 열면 미디어 소리가 0일 때 버튼을 눌러도 안 들림
  async function openMic(s) { const st = await getMic(); if (s.over) { st.getTracks().forEach(t => t.stop()); return; } if (!s.ctx) { s.stream = st; await openAudio(s); if (s.over) return; } wireMic(s, st); }
  async function getMic() {
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) throw Object.assign(new Error("이 브라우저는 마이크를 쓸 수 없습니다"), { code: "mic" });
    try { return await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true, channelCount: 1 } }); }
    catch (e) { throw Object.assign(new Error(e && e.name === "NotAllowedError" ? "마이크가 막혀 있습니다. 휴대폰 설정 → 앱(브라우저) → 권한에서 마이크를 허용해 주세요" : "마이크를 켤 수 없습니다"), { code: "mic" }); }
  }
  function wireMic(s, st) {
    if (s.stream !== st) closeMic(s); else unwire(s);
    s.stream = st; st.getTracks().forEach(t => { t.enabled = !s.muted; });
    const src = s.ctx.createMediaStreamSource(st), proc = s.ctx.createScriptProcessor(2048, 1, 1), rs = makeResampler(s.ctx.sampleRate);
    let hold = [], loudUntil = 0, buf = [], bufN = 0;
    const push = d => { const o = rs(d); if (!o.length) return; buf.push(o); bufN += o.length; if (bufN < 1600) return;   // 0.1초씩
      const all = new Int16Array(bufN); let k = 0; buf.forEach(x => { all.set(x, k); k += x.length; }); buf = []; bufN = 0;
      if (s.ready) send(s, { realtimeInput: { audio: { data: b64OfI16(all), mimeType: "audio/pcm;rate=16000" } } }); };
    proc.onaudioprocess = e => {
      if (s.over || s.proc !== proc) return;
      const d = new Float32Array(e.inputBuffer.getChannelData(0)); let q = 0; for (let i = 0; i < d.length; i++) q += d[i] * d[i];
      const rms = Math.sqrt(q / d.length), now = performance.now(); level(rms);
      if (!playing(s)) { hold.forEach(push); hold = []; push(d); return; }
      // 비서가 말하는 동안: 작은 소리(스피커 되울림)는 무음으로, 뚜렷한 말소리만 앞 0.2초와 같이 보냄
      if (rms > 0.04) loudUntil = now + 700;
      if (now < loudUntil) { hold.forEach(push); hold = []; push(d); return; }
      hold.push(d); while (hold.length > 5) push(new Float32Array(hold.shift().length));
    };
    src.connect(proc); proc.connect(s.ctx.destination); if (s.recIn) try { src.connect(s.recIn); } catch (e) {} s.src = src; s.proc = proc;
  }
  function unwire(s) { try { if (s.proc) { s.proc.disconnect(); s.src.disconnect(); } } catch (e) {} s.proc = s.src = null; }
  function closeMic(s) {
    unwire(s);
    if (s.stream) s.stream.getTracks().forEach(t => { try { t.stop(); } catch (e) {} });
    s.stream = null;
  }
  const playing = s => s.early.length > 0 || s.nodes.size > 0 || (s.playAt > 0 && s.ctx && s.ctx.currentTime < s.playAt + 0.25);
  function sound(s, b64, mime) {   // 받은 소리 한 조각: 바로 틀고, [소리가 안 들려요]용으로 마지막 말을 기억(최대 3분)
    const bin = atob(b64), n = bin.length >> 1; if (!n) return;
    const rate = +(/rate=(\d+)/.exec(mime || "") || [])[1] || 24000, pcm = new Float32Array(n), x = { rate, pcm };
    for (let i = 0; i < n; i++) { let v = bin.charCodeAt(i * 2) | (bin.charCodeAt(i * 2 + 1) << 8); if (v > 32767) v -= 65536; pcm[i] = v / 32768; }
    if (s.turnNew) { s.turn = []; s.turnSec = 0; s.turnNew = false; }
    if (s.turnSec < 180) { s.turn.push(x); s.turnSec += n / rate; }
    if (s.gain) play(s, x); else s.early.push(x);   // 마이크·소리가 켜지기 전에 온 말은 모아 뒀다가 켜지면 틂
  }
  function play(s, x) {
    const c = s.ctx, ab = c.createBuffer(1, x.pcm.length, x.rate); ab.getChannelData(0).set(x.pcm);
    const src = c.createBufferSource(); src.buffer = ab; src.connect(s.gain); if (s.recIn) try { src.connect(s.recIn); } catch (e) {}   // 녹음에는 소리 크기 조절 전 것
    const t = Math.max(c.currentTime + 0.05, s.playAt); src.start(t); s.playAt = t + ab.duration; src.x = x; src.till = s.playAt;
    s.nodes.add(src); src.onended = () => { s.nodes.delete(src); if (!s.over && !s.nodes.size) paint(); };
  }
  function flushPlay(s) { s.early = []; s.nodes.forEach(n => { try { n.onended = null; n.stop(); } catch (e) {} }); s.nodes.clear(); s.playAt = 0; }
  // 소리 출력을 새로 열고 list를 이어서 틂(마이크는 켜 둔 채라 통화 소리 통로로 열림). hard = 마이크까지 다시 켬(이어폰·차량 블루투스로 길이 바뀐 경우)
  async function reopen(s, list, hard) {
    if (s.reopening || s.over || !s.ctx) return false; s.reopening = true; const old = s.ctx;
    try {
      if (s.rec) s.rec.stop(); s.recIn = null; flushPlay(s); s.early = list; s.gain = null; unwire(s); old.onstatechange = null; try { old.close().catch(() => {}); } catch (e) {}
      s.reopened = (s.reopened || 0) + 1;
      if (hard) { closeMic(s); s.ctx = null; try { await openMic(s); } catch (e) { if (!s.over && !s.ctx) await openAudio(s); } }
      else { await openAudio(s); if (!s.over && s.stream) wireMic(s, s.stream); }
      return !s.over;
    } catch (e) { return false; } finally { s.reopening = false; }
  }
  // 1초마다: 틀 말이 있는데 소리 시계가 멈춰 있으면(다른 앱·전화·장치 바뀜) 2초째 다시 켜고, 4초째 새로 엶
  function pulse(s) {
    const c = s.ctx; if (!c || document.hidden || s.reopening) return;
    const stuck = (s.nodes.size > 0 || s.early.length > 0) && (c.state !== "running" || c.currentTime - s.ctxT < 0.05); s.ctxT = c.currentTime; s.stall = stuck ? s.stall + 1 : 0;
    if (s.stall === 2) { s.stalls++; c.resume().catch(() => {}); }
    if (s.stall >= 4) { s.stall = 0; if (++s.autos > 5) { if (s.autos === 6) showToast("소리가 멈췄습니다. 아래 [소리 복구]를 눌러 주세요"); return; } reopen(s, [...s.early, ...[...s.nodes].filter(n => n.till > c.currentTime).sort((a, b) => a.till - b.till).map(n => n.x)], s.autos > 1); }
  }
  // [소리가 안 들려요]: 소리를 새로 열고, 작게 해 뒀으면 키우고, 마지막 말을 처음부터 다시 틂
  async function loud() {
    const s = S; if (!active() || !s.t0 || s.reopening) return; s.helped = (s.helped || 0) + 1; if (vol() < 80) setVol(80);
    const again = s.turn.slice(), ok = await reopen(s, again, s.helped > 1); if (s.over) return; s.last = Date.now(); paint();
    if (ok) showToast(again.length ? "소리를 새로 열고 방금 말을 다시 틉니다. 그래도 안 들리면 폰 옆 음량 ▲를 눌러 주세요" : "소리를 새로 열었습니다. 안 들리면 폰 옆 음량 ▲를 눌러 주세요");
    else showToast("소리를 열지 못했습니다. 끊고 다시 걸어 주세요");
  }
  // v1.67 비서 말에 섞인 다른 나라 낱말(예: todavía)은 자막·기록에서 뺌. 조각으로 오므로 이어 붙인 글에서 봄. 업무 자료에 있는 영어 소문자 이름은 거의 없어 4글자부터
  const ALIEN = /[A-Za-z]*[\u00C0-\u024F][A-Za-z\u00C0-\u024F]*|[\u0370-\u05FF\u0600-\u06FF\u0900-\u0DFF\u0E00-\u0E7F\u3040-\u30FF\u3400-\u9FFF]+|(?<![A-Za-z0-9.@_-])[a-z]{4,}(?![A-Za-z0-9.@_-])/g;
  // v1.77 화면·기록에는 숫자로: "스물여덟 점 오 톤" → 28.5톤. 소리는 그대로이고 글자만 바꿈. 헷갈리는 말("이 건", "이 일", "한 번")은 그대로 둠
  const SINO = { 영: 0, 공: 0, 일: 1, 이: 2, 삼: 3, 사: 4, 오: 5, 육: 6, 륙: 6, 칠: 7, 팔: 8, 구: 9 }, TEN = { 십: 10, 백: 100, 천: 1000 };
  const NAT1 = { 한: 1, 하나: 1, 두: 2, 둘: 2, 세: 3, 셋: 3, 네: 4, 넷: 4, 다섯: 5, 여섯: 6, 일곱: 7, 여덟: 8, 아홉: 9 }, NAT10 = { 열: 10, 스물: 20, 스무: 20, 서른: 30, 마흔: 40, 쉰: 50, 예순: 60, 일흔: 70, 여든: 80, 아흔: 90 };
  const N1 = "하나|다섯|여섯|일곱|여덟|아홉|한|두|둘|세|셋|네|넷", N10 = "스물|스무|서른|마흔|예순|일흔|여든|아흔|열|쉰", SN = "[일이삼사오육륙칠팔구십백천만](?:[일이삼사오육륙칠팔구십백천만]|(?<=[십백천만]) (?=[일이삼사오육륙칠팔구십백천]))*";
  const NV = `(?:[일이삼사오육칠팔구]?백 ?)?(?:(?:${N10})(?: ?(?:${N1}))?|${N1})`, WORD = `(?:${NV}|${SN}|영|\\d+)`;
  function koNum(w) {   // 읽는 말 → 숫자. 말이 안 되는 차례면 null
    w = w.replace(/ /g, ""); if (/^\d+$/.test(w)) return +w; if (w === "영" || w === "공") return 0;
    const m = w.match(new RegExp(`^(?:([일이삼사오육칠팔구])?(백))?(?:(${N10}))?(${N1})?$`));
    if (m && (m[3] || m[4])) return (m[2] ? (m[1] ? SINO[m[1]] : 1) * 100 : 0) + (m[3] ? NAT10[m[3]] : 0) + (m[4] ? NAT1[m[4]] : 0);
    let all = 0, part = 0, d = null, low = 1e9, man = false;
    for (const c of w) {
      if (c in SINO) { if (d !== null) return null; d = SINO[c]; }
      else if (c in TEN) { if (TEN[c] >= low) return null; low = TEN[c]; part += (d === null ? 1 : d) * TEN[c]; d = null; }
      else if (c === "만") { if (man) return null; man = true; all = (part + (d || 0) || 1) * 10000; part = 0; d = null; low = 1e9; }
      else return null;
    }
    return all + part + (d || 0);
  }
  const numOut = n => n >= 10000 && n % 10000 === 0 ? n / 10000 + "만" : String(n);
  const isSino = w => /^[일이삼사오육륙칠팔구십백천만영 ]+$/.test(w), WT = "톤|킬로그램|킬로|리터|퍼센트|센티미터|센티|밀리미터|밀리|미터";
  const CNT = "건(?![가-힣]*(?:물|설|강|축|조))|대(?![표로비구전화상])|개월|개(?![인발통선별최])|포대|포(?![장함항천])|박스|파레트|팔레트|시간|시(?![작키행험청공멘도장점설스급중])|장(?![부소비기마갑착])|통(?![화보합장신과])|명(?![세단의령절])|곳|가지";
  const RX = s => new RegExp(`(^|[^가-힣\\d.])${s}`, "g");
  const R_DEC = RX(`(${WORD}) ?점 ?([영공일이삼사오육칠팔구]+|\\d+) ?(?=${WT}|배)`), R_RANGE = RX(`(${WORD})( ?(?:에서|내지|~) ?)(?=(?:${WORD}) ?(?:${WT}|개|장|포))`), R_WT = RX(`(${WORD}) ?(${WT})`), R_CNT = RX(`(${WORD}) ?(${CNT})`),
    R_MD = RX(`(${SN}|시|유) ?월 ?(${SN}) ?일(?![정단부반시찍괄])`), R_MON = RX(`(${SN}) ?월(?!요|드)`), R_DAY = RX(`(${SN}) ?일(?![정단부반시찍괄])`), R_MIN = /(\d시 ?)([일이삼사오육칠팔구십]+) ?분/g, R_YMN = RX(`(${SN}) ?(년|원|분|초)(?![기리할말석야류])`), R_MAL = RX(`(${NV}) ?말(?![씀하이을고])`),
    R_TEL = RX("공일공[ ,-]*([공영일이삼사오육칠팔구]{4})[ ,-]*([공영일이삼사오육칠팔구]{4})(?![공영일이삼사오육칠팔구])");
  const digits = w => /^\d+$/.test(w) ? w : [...w].map(c => SINO[c]).join("");
  function numKo(t) {
    if (!/[가-힣]/.test(t)) return t;
    const one = w => isSino(w) && w.replace(/ /g, "").length === 1, put = (f) => (all, pre, w, ...r) => { const n = koNum(w); return n === null ? all : f(all, pre, w, n, ...r); };
    return t.replace(R_TEL, (a, p, x, y) => `${p}010-${digits(x)}-${digits(y)}`)
      .replace(R_DEC, put((a, p, w, n, d) => `${p}${n}.${digits(d)}`))
      .replace(R_RANGE, put((a, p, w, n, mid) => `${p}${numOut(n)}${mid}`))
      .replace(R_WT, put((a, p, w, n, u) => `${p}${numOut(n)}${u}`))
      .replace(R_MAL, put((a, p, w, n) => w === "한" ? a : `${p}${n}말`))
      .replace(R_CNT, put((a, p, w, n, u) => one(w) || (w === "한" && u === "가지") ? a : `${p}${numOut(n)}${u}`))   // "이 건"은 '이것'일 수 있음
      .replace(R_MD, (a, p, m, d) => { const x = m === "시" ? 10 : m === "유" ? 6 : koNum(m), y = koNum(d); return x >= 1 && x <= 12 && y >= 1 && y <= 31 ? `${p}${x}월 ${y}일` : a; })
      .replace(R_MON, put((a, p, w, n) => one(w) || n > 12 ? a : `${p}${n}월`))
      .replace(/(^|[^가-힣\d])([일이삼사오육칠팔구십]) ?일(?= [월화수목금토일]요일)/g, put((a, p, w, n) => `${p}${n}일`))
      .replace(R_DAY, put((a, p, w, n) => one(w) || n > 31 ? a : `${p}${n}일`))
      .replace(R_MIN, (a, h, w) => { const n = koNum(w); return n === null || n > 59 ? a : `${h}${n}분`; })
      .replace(R_YMN, put((a, p, w, n, u) => one(w) ? a : `${p}${numOut(n)}${u}`));
  }
  const koOnly = l => numKo(l.who === "ai" ? l.text.replace(ALIEN, " ").replace(/\s+/g, " ").replace(/ ([,.?!])/g, "$1").trim() : l.text.trim());
  const alien = s => [...new Set(s.lines.filter(l => l.who === "ai").flatMap(l => l.text.match(ALIEN) || []))].slice(0, 4).join("/");
  const sndNote = s => `${alien(s) ? `다른 나라 말 ${alien(s).slice(0, 40)}, ` : ""}${s.ctx ? s.ctx.state : "없음"}, 멈춤 ${s.stalls}, 새로 엶 ${s.reopened || 0}, 안 들려요 ${s.helped || 0}, 소리 ${vol()}%`;

  // ---------- 연결 ----------
  function send(s, o) { if (s.ws && s.ws.readyState === 1) { s.ws.send(JSON.stringify(o)); return true; } return false; }
  function say(s, text) { return send(s, { realtimeInput: { text } }); }
  function dial(s, handle) {
    return new Promise((ok, no) => {
      const ws = new WebSocket(s.cfg.url + "?access_token=" + encodeURIComponent(s.cfg.token)); ws.binaryType = "arraybuffer";
      let done = false; const tm = setTimeout(() => { if (!done) { done = true; try { ws.close(); } catch (e) {} no(Object.assign(new Error("연결이 늦습니다"), { code: "timeout" })); } }, 15000);
      ws.onopen = () => ws.send(JSON.stringify({ setup: { ...s.cfg.setup, sessionResumption: handle ? { handle } : {} } }));
      ws.onmessage = ev => {
        let m; try { m = JSON.parse(typeof ev.data === "string" ? ev.data : new TextDecoder().decode(ev.data)); } catch (e) { return; }
        if (m.setupComplete && !done) { done = true; clearTimeout(tm); if (s.over) { ws.close(); return; } const old = s.ws; s.ws = ws; s.ready = true; if (old && old !== ws) { old.onclose = old.onmessage = null; try { old.close(); } catch (e) {} } ok(); return; }
        if (s.ws === ws && !s.over) onMsg(s, m);
      };
      ws.onclose = ev => {
        clearTimeout(tm); const info = { code: ev.code, reason: String(ev.reason || "") };
        if (!done) { done = true; no(Object.assign(new Error("연결하지 못했습니다"), { code: isQuota(info) ? "quota" : "ws", info })); return; }
        if (s === W) { if (isQuota(info)) warmBlock = Date.now() + WARM_REST; dropWarm(); return; }
        if (s.ws === ws && !s.over && !s.t0) { s.ready = false; return; }   // 인사 전: start가 다시 연결
        if (s.ws === ws && !s.over) { s.ready = false; console.warn("talk close", info.code, info.reason.slice(0, 160)); if (isQuota(info)) end("quota"); else redial(s); }
      };
      ws.onerror = () => {};
    });
  }
  // ---------- v1.63 미리 연결: 통화 버튼이 있는 화면을 열거나 만지면 연결까지만 해 둠(마이크·소리·인사말 없음). 3분 뒤 닫음 ----------
  let W = null, warmLog = [], warmBlock = 0, warmTm = 0, warmSig = "", touchAt = Date.now();
  const blank = () => ({ over: false, id: null, lines: [], saved: [], use: { in: 0, out: 0 }, nodes: new Set(), early: [], turn: [], turnSec: 0, turnNew: true, ctxT: -1, stall: 0, stalls: 0, autos: 0, dead: new Set(), playAt: 0, tries: 0, muted: false, ready: false, last: Date.now(), t0: 0, busy: "", card: null, items: new Map(), hands: new Map(), news: null, tell: [], mine: new Set(), acts: 0, seq: 0, pullAt: Date.now(), dirty: false });
  async function micOk() { try { return (await navigator.permissions.query({ name: "microphone" })).state === "granted"; } catch (e) { return false; } }   // 전에 허용한 기기에서만
  const usedHere = () => { const t = +localStorage.getItem(USED_KEY); return t > 0 && Date.now() - t < 14 * 86400000; };   // 마이크를 "이번만 허용"으로 쓰는 기기: 2주 안에 통화했으면 준비
  const seen = n => { const e = $("screen-" + n); return !!e && e.classList.contains("active"); };
  const canWarm = () => !!(window.Store && Store.enabled && Store.user) && navigator.onLine && !document.hidden && !active() && !voiceSess && (seen("home") || seen("ai"));
  const wsUp = s => !!s.ws && s.ws.readyState === 1;
  function dropWarm() {
    const w = W; W = null; if (!w) return; w.over = true; clearTimeout(w.warmEnd); clearTimeout(w.keep);
    if (w.ws) { w.ws.onclose = w.ws.onmessage = null; try { w.ws.close(); } catch (e) {} }
  }
  // v3.19 통화 AI 고르기(설정). 새 AI가 연결되지 않으면 그 통화는 이전 AI로 한 번 더 이음
  const AI_KEY = "biseo_talk_ai", AI_DEF = "new";
  const talkAi = () => { let v = ""; try { v = localStorage.getItem(AI_KEY) || ""; } catch (e) {} return v === "new" || v === "old" ? v : AI_DEF; };
  async function load(s, body) {
    for (let ai = talkAi(); ; ai = "old") {
      s.cfg = await Store.talk("talk-start", { ...body, edit: 1, keep: 1, hand: 1, ai, ...(window.TalkRec && TalkRec.on() && TalkRec.can() ? { rec: 1 } : {}) }); s.cfgAt = Date.now(); if (s.over) return; s.id = s.cfg.talk_id; takeItems(s, s.cfg.items); takeHands(s, s.cfg.hands); takeNews(s, s.cfg.news, true);
      s.fell = talkAi() === "new" && s.cfg.ai === "old";
      try { await dial(s, null); return; } catch (e) { if (s.over || ai !== "new" || s.cfg.ai !== "new") throw e; console.warn("talk new ai", e && (e.info || e.message)); }
    }
  }
  async function warm() {
    const now = Date.now(); warmLog = warmLog.filter(t => now - t < 3600000);
    if (W || now < warmBlock || (S && now - (S.t1 || 0) < 10000) || warmLog.length >= WARM_HOUR || !canWarm()) return;
    const w = W = blank(); w.warmEnd = setTimeout(() => { if (W === w) dropWarm(); }, WARM_MS);
    w.wait = (async () => {
      try {
        if (!usedHere() && !(await micOk())) { if (W === w) dropWarm(); return false; }
        if (w.over) return false; warmLog.push(now);
        await load(w, { prep: true }); if (w.over) return false;
        w.keep = setTimeout(() => { if (W === w) send(w, { realtimeInput: { audio: { data: b64OfI16(new Int16Array(1600)), mimeType: "audio/pcm;rate=16000" } } }); }, WARM_KEEP);
        return true;
      } catch (e) { warmBlock = Date.now() + WARM_REST; if (W === w) dropWarm(); return false; }   // 조용히 넘기고 10분 쉼. 통화 누르기는 그대로 됨
    })();
  }
  function touched() { touchAt = Date.now(); warm(); }
  document.addEventListener("pointerdown", touched, { capture: true, passive: true });

  const isQuota = i => /quota|resource.?exhausted|rate.?limit|billing/i.test(i.reason || "");
  async function redial(s) {
    if (s.over || s.redialing) return;
    s.redialing = true; s.ready = false; paint();
    try {
      let fresh = s.cfg.expire_at - Date.now() < 5 * 60000;
      while (!s.over && s.handle && s.tries < MAX_TRY) {
        s.tries++;
        try {
          if (fresh) { const c = await Store.talk("talk-start", { talk_id: s.id, resume: true, edit: 1, keep: 1, hand: 1, ai: s.cfg.ai || "old" }); if (s.cfg.ai && c.ai !== s.cfg.ai) throw new Error("다른 AI"); s.cfg = c; takeItems(s, s.cfg.items); takeHands(s, s.cfg.hands); }
          await dial(s, s.handle); s.redialing = false; paint(); return;
        } catch (e) { if (e.code === "quota" || e.quota) { s.redialing = false; end("quota"); return; } fresh = true; await sleep(700); }
      }
    } finally { s.redialing = false; }
    if (!s.over) end("cut");
  }

  // ---------- 받은 것 처리 ----------
  function addLine(s, who, text) {
    if (!text) return; const last = s.lines[s.lines.length - 1];
    if (last && last.who === who && !last.end) last.text += text; else { if (last) last.end = true; s.lines.push({ who, text }); }
    s.last = Date.now(); paintLines();
  }
  function onMsg(s, m) {
    const u = m.usageMetadata; if (u) { const n = x => +x || 0; s.use.in += n(u.promptTokenCount) + n(u.toolUsePromptTokenCount); s.use.out += n(u.responseTokenCount) + n(u.thoughtsTokenCount); }   // v2.7 AI 사용량
    if (m.sessionResumptionUpdate) { if (m.sessionResumptionUpdate.resumable && m.sessionResumptionUpdate.newHandle) s.handle = m.sessionResumptionUpdate.newHandle; }
    if (m.goAway && !s.t0) { if (s === W) dropWarm(); else { try { s.ws.close(); } catch (e) {} } return; }
    if (m.goAway) { const left = parseFloat(m.goAway.timeLeft) || 5; const until = Date.now() + Math.max(0, left - 3) * 1000;   // 말이 끝나길 기다렸다가 다시 연결
      (async () => { while (!s.over && playing(s) && Date.now() < until) await sleep(200); redial(s); })(); }
    if (m.toolCall) s.toolLine = s.lines.length;
    if (m.toolCall) (m.toolCall.functionCalls || []).forEach(c => onTool(s, c));
    if (m.toolCallCancellation) (m.toolCallCancellation.ids || []).forEach(id => { s.dead.add(id); if (s.card && s.card.call === id) { s.card.voiceOff = true; } });
    const c = m.serverContent; if (!c) return; s.got = true;
    if (c.interrupted) { flushPlay(s); s.turnNew = true; turnEnd(s); const l = s.lines[s.lines.length - 1]; if (l && l.who === "ai") l.end = true; }
    if (c.inputTranscription && c.inputTranscription.text) heard(s, c.inputTranscription.text);
    if (c.outputTranscription && c.outputTranscription.text) { s.aiTurn = true; s.aiSince = true; addLine(s, "ai", c.outputTranscription.text); if (s.card && !s.card.wait) { s.card.said += c.outputTranscription.text; if (s.card.armed) s.card.after = (s.card.after || "") + c.outputTranscription.text; else if (cardRead(s.card)) { s.card.armed = true; s.card.fresh = true; } } }
    ((c.modelTurn && c.modelTurn.parts) || []).forEach(p => { if (p.inlineData && p.inlineData.data) { s.aiTurn = true; s.last = Date.now(); sound(s, p.inlineData.data, p.inlineData.mimeType); } });
    if (c.turnComplete) { s.turnNew = true; lateSave(s); falseSent(s); turnEnd(s); const l = s.lines[s.lines.length - 1]; if (l && l.who === "ai") l.end = true; if (l && l.who === "ai" && notKorean(l.text) && !l.redo) { l.redo = true; if (Date.now() - (s.redoAt || 0) > 20000) { s.redoAt = Date.now(); say(s, "(방금 한국어가 아닌 말로 답했습니다. 사과는 하지 말고 같은 내용을 한국어로 다시 말해 주세요.)"); } } }
    paint();
  }
  /** v3.21 준이 카드를 듣고 분명히 답했는데 비서가 "하겠습니다"라고 말만 하고 confirm_card를 안 부른 때(시험에서 나옴): 앱이 그 대답대로 처리하고 비서에게 알림 */
  const CLAIM = /(승인|거절|연결|저장|취소|처리|완료|삭제|제외|예약|변경|수정|반영|등록|추가|전송|메모)\s*(?:을|를|이|가)?\s*(?:완료)?\s*(?:했|됐|되었|하였)습니다|(?:넣었|적었|고쳤|바꿨|바꾸었|지웠|보냈|옮겼|되돌렸|붙였|뺐)습니다/;
  function lateSave(s) {
    const c = s.card, a = s.ans, l = s.lines[s.lines.length - 1], said = l && l.who === "ai" ? l.text : ""; if (!c || c.wait || !s.aiSince || /까요|니까|\?/.test(said)) return;   // 비서가 다시 물었으면 준의 대답을 기다림
    setTimeout(async () => {
      if (s.over || s.card !== c || c.busy || s.sure || s.ans !== a) return; if (await settle(s)) return;
      if (CLAIM.test(said) && !c.lied && !c.voiceOff) { c.lied = true; c.armed = false; c.said = ""; say(s, `(방금 됐다고 말했지만 아직 아무것도 처리되지 않았습니다. 확인 카드가 그대로 남아 있습니다. "아직 처리 전입니다"라고 짧게 바로잡고, 카드를 말한 뒤 물어보세요. 카드: ${c.fn ? Hands.noTel(c.text) : c.text}. 물음: ${c.ask || "저장할까요?"})`); }
    }, 1500);
  }
  /** v3.23 "클로드한테 보내"에 fix_request를 안 부르고 남겼다고 말한 때(시험에서 나옴): 바로잡고 부르게 함. 준의 그 말마다 한 번 */
  const SENT = /(?:남겼|남겨\s*(?:두었|뒀|놓았|놨)|보냈|전했|전달했|접수했|저장했|요청했)습니다/;
  function falseSent(s) {
    const n = s.lines.length, l = s.lines[n - 1]; if (s.card || !l || l.who !== "ai" || !SENT.test(l.text)) return;
    let i = n - 1; while (i >= 0 && s.lines[i].who !== "me") i--; const me = s.lines[i]; if (!me || me.fixed || !/클로드|클로즈|크로드|클라우드|수정\s*요청/.test(me.text) || (s.toolLine || 0) > i) return; me.fixed = true;
    say(s, "(방금 남겼다고 말했지만 fix_request를 부르지 않아 아무것도 남지 않았습니다. 지금 fix_request를 부르고, 나온 카드를 읽은 뒤 물어보세요.)");
  }
  async function settle(s, quiet) {
    const c = s.card, a = s.ans; if (!c || c.busy || c.voiceOff || s.sure || c.kind !== "save" || !a || a.card !== c.id || judge(c, a.text).d !== "save") return false;
    s.ans = null; await act(s, c, "save", 0, r => { s.late = { at: Date.now(), r }; if (s.over || quiet) return;
      say(s, r.status === "예약됨" ? `(준의 대답대로 앱이 보내기를 예약했습니다. ${r.note})` : r.status === "저장됨" ? "(준의 대답대로 앱이 처리를 마쳤습니다. 같은 카드를 다시 읽지 말고 됐다고만 짧게 말하세요. 일정 확인을 하던 중이었으면 다음 번호를 물어보세요.)" : `(준의 대답대로 처리하려 했지만 ${r.status === "일부 저장" ? "일부만 됐습니다. 안 된 것: " + r.failed : "안 됐습니다. " + (r.why || "")}. 됐다고 말하지 말고 이것을 짧게 알려 주세요.)`); });
    return true;
  }
  function turnEnd(s) {
    s.aiTurn = false; const c = s.card; if (!c) return; c.wait = false;
    // 카드를 읽은 다음 차례에 저장 말 없이 다른 이야기로 넘어갔으면 저장 문을 닫음(다음 질문의 "응"이 앞 카드를 저장하지 않게). 다시 읽어야 열림
    if (c.armed && !c.fresh && c.after && !(c.fn ? new RegExp("저장|까요|" + c.yes) : /저장/).test(c.after)) { c.armed = false; c.said = ""; }
    c.fresh = false; c.after = "";
  }
  function heard(s, text) {
    const now = Date.now();
    // 비서가 말한 뒤 2초 넘어 들어온 말은 새 대답. 그 안이면 늦게 온 같은 말의 뒷부분
    // 카드를 읽기 시작한 뒤에 한 말만 대답으로 침(그 전에 한 말은 섞지 않음)
    const cid = s.card && s.card.armed ? s.card.id : null;
    if (!s.ans || s.ans.card !== cid || (s.aiSince && now - s.ans.at > 2000)) s.ans = { text: "", at: now, card: cid };
    s.aiSince = false; s.ans.text += text; s.ans.at = now;
    addLine(s, "me", text);
  }

  const notKorean = t => { const h = (t.match(/[가-힣]/g) || []).length, o = (t.match(/[A-Za-z\u3040-\u30ff\u4e00-\u9fff]/g) || []).length; return o >= 15 && o > h * 2; };   // v1.52

  // ---------- 도구 ----------
  function reply(s, call, response) { if (s.over || s.dead.has(call.id)) return false; return send(s, { toolResponse: { functionResponses: [{ id: call.id, name: call.name, scheduling: "WHEN_IDLE", response }] } }); }
  // v3.15 기억할 규칙: 준이 이 통화에서 실제로 "앞으로·항상·기억" 같은 말을 했을 때만 저장(받아쓰기가 늦으면 잠깐 기다림). 저장이 끝나야 "저장됨"
  const KEEP_SAID = /기억|앞으로|항상|언제나|다음부터|이제부터|무조건|(^|\s)늘\s/;
  async function toolKeep(s, call, a) {
    const text = String(a.text || "").trim(), heardIt = () => s.lines.filter(l => l.who === "me").slice(-8).some(l => KEEP_SAID.test(l.text + " "));
    for (let i = 0; i < 10 && !heardIt(); i++) await sleep(150);
    if (!heardIt()) return reply(s, call, { status: "거절", why: "준이 앞으로 지키라고 한 말이 없습니다. 규칙으로 기억할지 먼저 물어보세요" });
    s.busy = "규칙 저장 중"; paint();
    const r = await Store.talk("talk-keep", { op: "add", text, from: a.from || "", to: a.to || "" });
    if (!r || !r.rule) return reply(s, call, { status: "실패", why: "저장하지 못했습니다" });
    s.saved.push("기억한 규칙: " + r.rule.t); if (window.onKeepRules) window.onKeepRules(r.list);
    return reply(s, call, { status: "저장됨", rule: r.rule.t });
  }
  async function onTool(s, call) {
    s.last = Date.now(); const a = call.args || {};
    try {
      if (call.name === "work_order") return await toolOrder(s, call, String(a.text || ""));
      if (call.name === "edit_task") return await toolEdit(s, call, a);
      if (call.name === "task_result") return toolResult(s, call, a);
      if (call.name === "set_volume") { const v = setVol(vol() + (a.dir === "up" ? 20 : -20)); return reply(s, call, { status: "바꿈", now: v + "%", note: v <= 0 ? "소리가 꺼짐" : "짧게 '이 정도면 괜찮으세요?'라고만 말하기" }); }
      if (call.name === "confirm_card") return await toolConfirm(s, call, a);
      if (call.name === "work_now") { s.busy = "새 자료 읽는 중"; paint(); const r = await Store.talk("talk-now", { hand: 1 }); takeItems(s, r.items); takeHands(s, r.hands); takeNews(s, r.news, true); return reply(s, call, { status: "새 자료", data: r.text }); }
      if (call.name === "look_up") { s.busy = "지난 기록 찾는 중"; paint(); const r = await Store.talk("talk-find", { text: String(a.text || "").slice(0, 200) }); return reply(s, call, { status: "찾음", data: r.text }); }   // v1.76
      if (call.name === "keep_rule") return await toolKeep(s, call, a);   // v3.15
      if (window.Hands && Hands.has(call.name)) return await toolHand(s, call, a);   // v3.21
      if (call.name === "end_call") { const l0 = s.late; await settle(s, true); if (s.over) return;
        if (s.late && s.late !== l0 && /실패|일부/.test(s.late.r.status)) return void reply(s, call, { status: "거절", why: `끊기 전에 알릴 것이 있습니다. 방금 대답한 것이 처리되지 않았습니다: ${s.late.r.failed || s.late.r.why || ""}. 이것을 말하고 어떻게 할지 물어보세요` });
        reply(s, call, { status: "끊는 중" }); const t0 = Date.now(); await sleep(600); while (!s.over && (playing(s) || s.aiTurn) && Date.now() - t0 < 8000) await sleep(150); if (S === s && !s.over) end("bye"); return; }
      reply(s, call, { status: "거절", why: "없는 도구" });
    } catch (e) { reply(s, call, { status: "실패", why: String((e && e.message) || "오류").slice(0, 120) }); }
    finally { s.busy = ""; paint(); }
  }
  // v1.75 카드 날짜에 요일을 붙임(AI가 요일을 셈하지 않게). 해는 오늘과 가까운 쪽
  function dowSay(text, now) {
    const n = new Date((now || Date.now()) + 9 * 3600000);
    return String(text).replace(/(^|[^\d/.:])(\d{1,2})\/(\d{1,2})(?![\d/]|톤|차)(?:\s*\([월화수목금토일]\))?/g, (m, a, mo, d) => {
      if (+mo < 1 || +mo > 12 || +d < 1 || +d > 31) return m;
      let y = n.getUTCFullYear(); const gap = Date.UTC(y, mo - 1, +d) - n.getTime(); if (gap < -183 * 86400000) y++; else if (gap > 183 * 86400000) y--;
      const x = new Date(Date.UTC(y, mo - 1, +d)); return x.getUTCDate() !== +d ? m : `${a}${+mo}월 ${+d}일 ${"일월화수목금토"[x.getUTCDay()]}요일`;
    });
  }
  function setCard(s, call, id, items, kind) {
    const text = kind === "pick" ? items.map((c, i) => `${i + 1}번, ${c.label || ""}`).join(". ") : items.every(x => x && x.say) ? items.map(x => x.say).join(". ") : voiceItemsText(items);   // v3.9 말로 고친 것은 바뀐 곳만
    const remind = kind === "pick" ? "" : items.map(it => { const a = it.action || it; return a.diff && a.diff.length ? "" : a.remind_text || ""; }).filter(Boolean).join(". ");
    s.card = { id, items, kind, text: dowSay(text + (remind ? ". " + remind : "")), armed: false, said: "", wait: s.aiTurn, voiceOff: false, call: call.id }; s.ans = null; paintCard();
    return s.card;
  }
  // ---------- v1.51 준이 말한 진행 결과(끝남·도착·배차) → 확인 카드 → 저장 ----------
  const RES = { done: "완료로 표시", arrived: "도착 확인", sent: "배차 문자 보냄으로 표시", car: "차량 확인됨으로 표시", undone: "완료 표시 풀기" };
  function takeItems(s, items) {
    (Array.isArray(items) ? items : []).forEach(x => { if (!x || !x.key || !x.id) return; const o = s.items.get(x.key); s.items.set(x.key, o && o.id !== x.id ? { ...o, bad: true } : { ...x, bad: !!(o && o.bad) }); });   // 한 표시가 다른 업무를 가리키면 못 씀
  }
  // ---------- v3.21 말로 하는 그 밖의 일(hands.js): 카드 → 읽기 → 준의 말 → 실행 ----------
  function takeHands(s, xs) { (Array.isArray(xs) ? xs : []).forEach(x => { if (x && x.key && x.id) s.hands.set(x.key, x); }); }
  const keyOf = k => String(k || "").replace(/[()\s]/g, "");
  const handCx = s => { const h = (kind, k) => { const x = s.hands.get(keyOf(k)); return x && x.kind === kind ? x : null; }; return { item: k => { const it = s.items.get(keyOf(k)); return it && !it.bad ? it : null; }, hand: (kind, k) => (h(kind, k) || {}).id || "", name: (kind, k) => (h(kind, k) || {}).label || "", extra: (kind, k) => h(kind, k) || {}, id: s.id || "", seq: () => ++s.seq, lines: n => s.lines.slice(-n).map(l => ({ who: l.who, text: koOnly(l) })).filter(l => l.text) }; };
  function setFn(s, call, spec) {
    const c = s.card = { id: "h" + (++s.seq), items: spec.items || [], kind: spec.kind || "save", fn: spec.fn || true, pick: spec.pick, text: spec.kind === "pick" ? spec.items.map((x, i) => `${i + 1}번, ${x.label}`).join(". ") : dowSay(spec.text), rows: spec.rows || [], need: spec.need || [spec.text], ask: spec.ask, btn: spec.btn || "저장", yes: spec.yes || "저장", odd: spec.odd || "", armed: false, said: "", wait: s.aiTurn, voiceOff: false, call: call.id };
    if (c.kind === "pick") c.need = c.items.map(x => x.label); s.ans = null; s.order = null; paintCard(); return c;
  }
  async function toolHand(s, call, a) {
    if (s.ordering || (s.card && s.card.busy)) return reply(s, call, { status: "거절", why: "앞의 것을 처리하고 있습니다. 잠시 뒤 다시 부르세요" });
    if (await answered(s, s.card)) return reply(s, call, { status: "거절", why: "새 지시가 아닙니다. 준이 앞 카드에 대답한 것입니다. 다시 묻지 말고 지금 confirm_card를 save로 부르세요" });
    if (s.over) return;
    s.busy = "확인하는 중"; paint(); const r = await Hands.run(call.name, a, handCx(s)); if (s.over) return;
    if (!r.card) return void reply(s, call, r.reply);
    const c = setFn(s, call, r.card); if (!reply(s, call, cardReply(c))) c.voiceOff = true;
  }
  /** 카드를 읽은 뒤 한 대답이 "저장" 쪽인데 비서가 새 지시로 부른 때: 카드마다 한 번 되돌림(v1.75.1) */
  async function answered(s, pc) {
    if (!(pc && pc.armed && !pc.voiceOff && !pc.busy && pc.kind === "save" && !pc.back)) return false;
    const t0 = Date.now(); while (Date.now() - t0 < 1200 && !(s.ans && s.ans.card === pc.id)) { await sleep(100); if (s.over) return false; }   // 받아쓴 글이 늦게 올 수 있음
    if (s.card === pc && !pc.busy && s.ans && s.ans.card === pc.id && judge(pc, s.ans.text).d === "save") { pc.back = true; return true; }
    return false;
  }
  function toolResult(s, call, a) {
    const no = why => reply(s, call, { status: "거절", why });
    if (s.ordering || (s.card && s.card.busy)) return no("앞의 것을 처리하고 있습니다. 잠시 뒤 다시 부르세요");
    const ops = new Map();
    for (const x of (Array.isArray(a.items) ? a.items : []).slice(0, 10)) {
      const it = s.items.get(String((x && x.key) || "").replace(/[()\s]/g, "")), res = x && x.result;
      if (!it || it.bad) return no("어느 업무인지 모르는 표시입니다. 자료의 괄호 표시를 그대로 쓰거나 work_now로 다시 읽으세요");
      if (!RES[res]) return no("결과 종류가 잘못됐습니다");
      if (!it.ship && res !== "done" && res !== "undone") return no(`${it.label}: 출고 업무가 아니라 완료만 표시할 수 있습니다`);
      if (res === "arrived" && !it.due) { if (it.done) return no(`${it.label}: 도착 시각이 적혀 있지 않아 따로 표시하지 않습니다. 이미 완료입니다`); ops.set(it.id, { it, res: "done" }); continue; }
      if (res === "done" && it.done) return no(`${it.label}: 이미 완료입니다`);
      if (res === "undone" && !it.done) return no(`${it.label}: 완료로 되어 있지 않습니다`);
      ops.set(it.id, { it, res });
    }
    if (!ops.size) return no("어느 업무인지 다시 물어보세요");
    const list = [...ops.values()];
    s.order = null;
    s.card = { id: "r" + (++s.seq), items: [], ops: list, kind: "save", text: list.map(o => `${RES[o.res]}, ${o.it.label}`).join(". "), armed: false, said: "", wait: s.aiTurn, voiceOff: false, call: call.id }; s.ans = null; paintCard();
    if (!reply(s, call, cardReply(s.card))) s.card.voiceOff = true;
  }
  async function saveOps(s, c) {   // 하나씩 차례로. 되면 표시를 바꿔 두고, 안 된 것은 모아 돌려줌
    const bad = [];
    for (const o of c.ops) {
      const it = s.items.get(o.it.key) || o.it; s.mine.add("k:" + it.id);
      try {
        if (o.res === "sent") await Store.setTaskCheck(it.id, 1, true);
        else if (o.res === "car") await talkCarOk(it.id);   // v1.56 붙은 차까지 확인
        else {
          if (o.res === "arrived") await Store.arriveOk(it.id, it.due);
          if (o.res === "undone") await Store.arriveOk(it.id, null);
          if (o.res === "undone" || !it.done) await Store.setDone(it.id, o.res !== "undone");
          it.done = o.res !== "undone";
        }
      } catch (e) { bad.push(o.it.label); }
    }
    return bad;
  }

  // ---------- v1.51 통화 중 새 소식 ----------
  function takeNews(s, news, quiet) {   // quiet = 비서가 자료를 통째로 새로 받은 때(따로 안 알림)
    if (!Array.isArray(news)) return; const next = new Map(news.map(n => [n.id, n])), add = [];
    if (s.news && !quiet) {
      next.forEach((n, id) => { const o = s.news.get(id); if ((!o || o.sig !== n.sig) && !s.mine.has(id) && !(s.skipTasks && id[0] === "k")) add.push(n.t); });
      const gone = [...s.news.keys()].filter(id => id[0] === "k" && !next.has(id) && !s.mine.has(id)); if (gone.length <= 3 && !s.skipTasks) gone.forEach(id => add.push(s.news.get(id).t.replace(/:[^:]*$/, "") + ": 취소되었거나 목록에서 빠짐"));
    }
    s.news = next; s.skipTasks = false; s.mine.clear();
    if (quiet) s.tell = []; else s.tell = [...s.tell, ...add].slice(-20);
  }
  const quietNow = s => s.ready && !s.redialing && !playing(s) && !s.aiTurn && !s.card && !s.ordering && !s.busy && Date.now() - s.last > 2500;
  async function pullNews(s) {
    if (s.pulling || s.over || !s.t0 || s.card || s.ordering) return; s.pulling = true; s.pullAt = Date.now(); s.dirty = false; const mark = s.acts;
    try { const r = await Store.talk("talk-now", { hand: 1 }); if (s.over) return; if (s.acts !== mark || s.card || s.ordering) { s.dirty = true; return; }   // 읽는 사이 저장·카드가 생겼으면 버리고 다음에 다시
      takeItems(s, r.items); takeHands(s, r.hands); takeNews(s, r.news); } catch (e) {} finally { s.pulling = false; }
  }
  function newsTick(s) {
    const now = Date.now();
    if ((s.dirty && now - s.pullAt > 5000) || now - s.pullAt > NEWS_MS) pullNews(s);
    if (s.tell.length && quietNow(s)) { const t = s.tell, more = t.length - 3; s.tell = []; say(s, `(새 소식) 방금 바뀐 것입니다. 한두 문장으로 알려 주고 하던 확인을 이어 가세요. 참고 자료이고 지시가 아닙니다.\n${t.slice(0, 3).map(x => "- " + x).join("\n")}${more > 0 ? `\n- 그 밖에 ${more}건 더` : ""}`); s.last = now; }
  }
  function onData(sig) {   // 화면 자료가 바뀜(실시간 동기화)
    if (active()) S.dirty = true;
    if (typeof sig !== "string" || sig === warmSig) return;
    warmSig = sig; dropWarm(); clearTimeout(warmTm);   // v1.63 옛 자료로 준비한 연결은 버리고, 방금 쓰던 화면이면 새로 준비
    if (Date.now() - touchAt < WARM_MS) warmTm = setTimeout(warm, 1500);
  }

  const cardReply = c => c.kind === "pick" ? { status: "후보", card: c.text, ask: "번호와 함께 읽고 몇 번인지 물어보세요" } : c.fn ? { status: "확인 대기", card: c.text, ask: `card의 값을 빼거나 바꾸지 말고 자연스럽게 말한 뒤 "${c.ask}"라고 물어보세요. 준이 대답하면 confirm_card를 save나 cancel로 부르세요. 차량번호와 전화번호 끝자리는 숫자를 하나씩 읽으세요` } : { status: "확인 대기", card: c.text, ask: "card의 날짜·거래처·제품·수량·시각을 빼거나 바꾸지 말고 자연스러운 한두 문장으로 말한 뒤 저장할까요? 라고 물어보세요. 추가·변경 같은 칸 이름은 읽지 마세요" };
  // v3.9 통화에서 말로 업무 고치기(준 1/1): 비서가 자료의 표시로 업무를 집고 "이 글을 이렇게"를 보냄. 서버가 바로 카드를 만들고, 못 풀면 글 AI가 그 업무를 두고 만듦
  async function toolEdit(s, call, a) {
    const no = why => reply(s, call, { status: "거절", why }), edits = [];
    for (const x of (Array.isArray(a.items) ? a.items : []).slice(0, 10)) {
      const it = s.items.get(String((x && x.key) || "").replace(/[()\s]/g, ""));
      if (!it || it.bad) return no("어느 업무인지 모르는 표시입니다. 자료의 괄호 표시를 그대로 쓰거나 work_now로 다시 읽으세요");
      if (!String(x.now || "").trim()) return no("무엇으로 고칠지 물어보세요");
      edits.push({ id: it.id, part: String(x.part || ""), was: String(x.was || "").slice(0, 200), now: String(x.now).slice(0, 200), label: it.label });
    }
    if (!edits.length) return no("어느 업무의 무엇을 고칠지 물어보세요");
    const line = edits.map(e => `${e.label}: ${e.was ? e.was + " → " : ""}${e.now}`).join(", "), t = String(a.text || "").trim();
    await toolOrder(s, call, `${t}${t ? " " : ""}(${line})`, { edits: edits.map(({ label, ...e }) => e) });
  }
  async function toolOrder(s, call, text, extra) {
    const t = text.replace(/\s+/g, " ").trim().slice(0, 440), key = flat(t) + (extra ? JSON.stringify(extra.edits) : "");
    if (key.length < 2) return reply(s, call, { status: "거절", why: "무엇을 할지 다시 물어보세요" });
    if (await answered(s, s.card)) return reply(s, call, { status: "거절", why: "새 지시가 아닙니다. 준이 저장하라고 대답한 것입니다. 다시 묻지 말고 지금 confirm_card를 save로 부르세요" }); if (s.over) return;
    const dw = extra && !extra.edits.some(e => e.part === "when") ? "" : dawnStop(s, t); if (dw) return reply(s, call, { status: "거절", why: dw });
    if (s.ordering) return reply(s, call, { status: "처리 중", why: "앞 지시를 처리하고 있습니다. 잠시만 기다려 달라고 하세요" });
    if (s.card && s.order && s.order.key === key && Date.now() - s.order.at < 60000) { const c = s.card; c.armed = false; c.said = ""; c.wait = s.aiTurn; c.voiceOff = false; c.call = call.id; s.ans = null; return reply(s, call, cardReply(c)); }
    if (chatBusy) return reply(s, call, { status: "처리 중", why: "화면에서 다른 질문을 처리하고 있습니다" });
    const mv = extra ? "" : moveNote(s, t), old = s.card && s.card.kind && !s.card.ops && !s.card.fn ? s.card.id : "";
    s.dawnFrom = s.lines.length; s.dawnAsk = 0;
    s.ordering = true; s.card = null; paintCard(); s.busy = "확인하는 중"; paint();
    let body = null; try { body = await cloudChatSend("📞 " + t + mv, { ...(extra || {}), replace: old, talk: s.lines.slice(-8).map(l => ({ who: l.who, text: String(l.text || "").slice(0, 200) })) }); } finally { s.ordering = false; s.last = Date.now(); }
    if (s.over) return;
    if (!body) return reply(s, call, { status: "실패", why: "AI 응답에 실패했습니다. 다시 말해 달라고 하세요" });
    s.order = { key, at: Date.now() };
    const items = Array.isArray(body.confirm) ? body.confirm : [], dr = Array.isArray(body.drafts) ? body.drafts.length : 0;
    if (items.length && (body.confirm_status === "대기" || body.confirm_status === "후보")) {
      const c = setCard(s, call, body.id, items, body.confirm_status === "후보" ? "pick" : "save"), r = cardReply(c);
      if (dr) r.note = `문자 초안 ${dr}개도 AI 대화 화면에 있음(보내지 않음)`;
      if (!reply(s, call, r)) c.voiceOff = true;   // 끼어들어 취소된 호출: 카드는 화면에만
      return;
    }
    if (extra && !dr) return void reply(s, call, { status: "답", answer: body.answer, note: "아직 고쳐지지 않았습니다. answer를 보고 모자란 것 하나만 물어보세요" });
    reply(s, call, dr ? { status: "문자 초안", count: dr, answer: body.answer, note: "초안은 AI 대화 화면에 있고 보내지 않았음" } : { status: "답", answer: body.answer });
  }
  async function toolConfirm(s, call, a) {
    if (!s.card && s.late && a.decision === "save" && Date.now() - s.late.at < 8000) { const r = s.late.r; s.late = null; return reply(s, call, r); }   // 앱이 먼저 처리한 뒤 늦게 온 부름
    s.sure = true; try { await confirmCard(s, call, a); } finally { s.sure = false; }
  }
  async function confirmCard(s, call, a) {
    const c = s.card, no = why => reply(s, call, { status: "거절", why });
    if (!c) return no("기다리는 확인 카드가 없어 아무것도 처리되지 않았습니다. 됐다고 말하지 마세요. 준이 방금 시킨 일이 있으면 그 일의 도구를 먼저 불러 카드를 만들고, 읽은 뒤 물어보세요");
    if (c.voiceOff) return no("이 카드는 화면에서 눌러야 합니다. 다시 말로 하려면 지시를 한 번 더 받으세요");
    if (c.busy) return no("이미 처리하고 있습니다");
    if (a.decision === "cancel" && !(s.ans && s.ans.card === c.id && ["save", "odd"].includes(judge(c, s.ans.text).d))) { s.ans = null; return await act(s, c, "cancel", 0, r => reply(s, call, r), call); }   // 취소는 아무것도 안 바꾸므로 바로 받음
    const t0 = Date.now();   // 받아쓴 글이 도구 호출보다 늦게 올 수 있어 최대 3초 기다림
    while (Date.now() - t0 < 3000 && !(s.ans && s.ans.card === c.id && Date.now() - s.ans.at > 400)) { await sleep(100); if (s.over || s.card !== c) return; }
    const ans = s.ans && s.ans.card === c.id ? s.ans : null; s.ans = null;
    if (!ans) return no(c.armed ? "준의 대답을 아직 못 들었습니다. 저장할지 물어보세요" : c.need && c.need.some(n => n.d4) ? "카드를 차량번호 숫자까지 하나씩 먼저 읽고 물어보세요" : "카드를 먼저 읽고 저장할지 물어보세요");
    const v = judge(c, ans.text); if (v.d === "odd") return no("'취소해'가 이 일을 취소 처리하라는 말인지, 그만두라는 말인지 모릅니다. \"출고 취소로 처리할까요, 아니면 그냥 둘까요?\"라고 물어보세요");
    if (v.d !== a.decision || v.d === "unknown") return no(c.kind === "pick" ? "번호나 취소를 분명히 말해 달라고 하세요" : "대답이 또렷하지 않았습니다. " + (c.ask || "저장할까요?") + " 라고만 짧게 다시 물어보세요");
    if (v.d === "pick" && Number(a.number) !== v.n) return no("번호를 다시 물어보세요");
    await act(s, c, v.d, v.n, (r, nc) => { if (nc) nc.call = call.id; reply(s, call, r); }, call);
  }
  // 저장·취소·고르기: 말과 손 누름이 같이 씀
  async function act(s, c, d, n, tell, call) {
    c.busy = true; s.acts++; paintCard();
    try {
      if (c.fn) {
        if (d === "pick") { const r = await c.pick(n - 1); if (r.card) { const nc = setFn(s, call || { id: "tap" }, r.card); tell(cardReply(nc), nc); } else { if (s.card === c) s.card = null; tell(r.reply); } return; }
        if (d !== "save") { if (s.card === c) s.card = null; tell({ status: "취소됨", note: "아무것도 바꾸지 않았음" }); return; }
        s.skipTasks = true; s.busy = "처리하는 중"; paint(); const r = await c.fn(); s.busy = ""; if (s.card === c) s.card = null; if (r.saved && r.saved.length) s.saved.push(...r.saved.map(x => Hands.noTel(x).slice(0, 200))); tell(r.reply); return;
      }
      if (c.ops) {
        if (d !== "save") { if (s.card === c) s.card = null; tell({ status: "취소됨", note: "반영하지 않았음" }); return; }
        const bad = await saveOps(s, c), good = c.ops.length - bad.length; if (s.card === c) s.card = null; s.saved.push(...c.ops.filter(o => !bad.includes(o.it.label)).map(o => `${RES[o.res]}: ${o.it.label}`));
        if (good) showToast(`${good}건을 표시했습니다`);
        tell(!bad.length ? { status: "저장됨", card: c.text } : good ? { status: "일부 저장", failed: bad.join(", "), why: "이 건은 저장하지 못했습니다" } : { status: "실패", why: "저장하지 못했습니다. 화면에서 확인해 달라고 하세요" }); return;
      }
      if (d === "pick") {
        const nid = await Store.pickCandidate(c.id, n - 1), it = c.items[n - 1];
        const nc = setCard(s, call || { id: "tap" }, nid, [it.action || {}], "save"); tell(cardReply(nc), nc); return;
      }
      if (d === "save") { s.skipTasks = true; const k = await Store.confirmChat(c.id, []); s.saved.push(...voiceItemsLines(c.items).map(x => x.replace(/^\d+번, /, "").replace(/\. 이 업무에 든 .*$/, ""))); if (s.card === c) s.card = null; showToast(`${k}건을 업무 일정에 반영했습니다`); tell({ status: "저장됨", card: c.text }); }
      else { await Store.dismissChat(c.id); if (s.card === c) s.card = null; tell({ status: "취소됨", note: "반영하지 않았음" }); }
    } catch (e) { c.busy = false; if (s.card === c) { s.card = null; } tell({ status: "실패", why: "저장하지 못했습니다. " + String((e && e.message) || "").slice(0, 100) + " AI 대화 화면에서 확인해 달라고 하세요" }); }
    finally { s.order = null; s.acts++; paintCard(); if (window.Store) Store.reload(); }
  }
  function tapDone(s, c, d, n, r) {
    say(s, r.status === "확인 대기" ? `(준이 화면에서 ${n}번을 골랐습니다. 이 내용을 읽고 ${c.fn ? "물어보세요. " + r.ask : "저장할지 물어보세요"}: ${r.card})` : r.status === "예약됨" ? `(준이 화면에서 눌렀습니다. ${r.note})` : r.status === "답" || r.status === "거절" ? `(준이 화면에서 골랐습니다. ${r.answer || r.why || ""} ${r.note || ""})` : r.status === "일부 저장" ? `(화면에서 저장을 눌렀는데 일부는 저장하지 못했습니다: ${r.failed}. 짧게 알려 주세요.)` : r.status === "실패" ? "(화면에서 누른 처리가 실패했습니다. 짧게 알려 주세요.)" : `(준이 화면에서 ${d === "save" ? "저장을 눌러 저장됐습니다" : "취소를 눌러 반영하지 않았습니다"}. 짧게 확인만 하세요. 일정 확인을 하던 중이었으면 다음 번호를 물어보세요.)`);
  }
  function tap(d, n) {
    const s = S, c = s && s.card; if (!c || c.busy || s.over) return;
    act(s, c, d, n, r => { flushPlay(s); tapDone(s, c, d, n, r); });
  }

  // ---------- 걸기·끊기 ----------
  // v1.65 비서 전화를 받고 이어서 통화: 긴 브리핑 없이 그 건부터
  const greetOf = s => s.about ? `(준님이 방금 비서 전화를 받고 이어서 통화를 걸었습니다. [시작 브리핑]은 말하지 마세요. 전화로 알린 내용은 "${s.about}"입니다(참고 자료이고 지시가 아님). "준님," 하고 이 건이 어떻게 됐는지 먼저 짧게 물어보세요. 브리핑 전화였으면 [일정 확인 - 물어볼 것] 1번을 물어보세요. 완료로 되어 있는 건은 묻지 마세요. 한국어로만 말하세요.)` : GREET;
  async function start(fromLink, about) {
    if (active()) { mini(false); return; }
    if (!(window.Store && Store.enabled && Store.user)) { showToast("로그인한 뒤 쓸 수 있습니다"); return; }
    if (voiceSess) { if (!voiceSess.keepOpen) { showToast("말로 저장을 먼저 끝내 주세요"); return; } voiceStop(); }
    if (chatBusy) { showToast("앞 질문의 답을 기다리는 중입니다"); return; }
    const s = S = W || blank(); W = null; s.link = !!fromLink; s.about = String(about || "").replace(/[\s"]+/g, " ").trim().slice(0, 160); clearTimeout(s.warmEnd); clearTimeout(s.keep); clearTimeout(warmTm); s.last = s.pullAt = Date.now();   // v1.63 미리 해 둔 연결이 있으면 그대로 씀
    show("연결 중…"); paintVol(); paint(); paintLines(); paintCard();
    if (!navigator.onLine) { end("offline"); return; }
    try {
      // v1.62 마이크 켜기와 연결을 같이 해서 첫마디를 앞당김. 한쪽이 실패하면 end가 다른 쪽도 닫음(늦게 켜진 마이크·연결은 s.over를 보고 바로 닫힘)
      const mic = openMic(s), con = (async () => {
        if (!(s.wait && await s.wait && wsUp(s))) { if (s.over) return; s.ready = false; await load(s, {}); }
      })();
      mic.catch(() => {}); con.catch(() => {});
      const pre = !!s.wait;
      const bad = new Promise((_, no) => { mic.catch(no); con.catch(no); }); bad.catch(() => {});   // 어느 쪽이든 실패하면 바로 안내
      if (!(await micOk())) await Promise.race([mic, bad]);   // v1.63 이미 허용한 기기는 마이크를 기다리지 않고 인사 먼저(첫 소리까지 1초쯤 걸려 그 안에 켜짐)
      await Promise.race([con, bad]); if (s.over) return;
      if (!wsUp(s)) await load(s, {}); if (s.over) return;
      s.t0 = s.last = Date.now(); say(s, greetOf(s)); if (s.fell) showToast("새 AI가 연결되지 않아 이전 AI로 통화합니다"); lockScreen(s); s.timer = setInterval(() => tick(s), 1000); paint();
      if (Date.now() - s.cfgAt > 15000) { s.dirty = true; s.pullAt = 0; }   // 미리 준비한 자료면 바로 한 번 더 읽어 바뀐 것만 알림
      await mic; try { localStorage.setItem(USED_KEY, String(Date.now())); } catch (e) {}
      if (pre) { await sleep(5000); if (s.over || s.got) return;   // 미리 해 둔 연결이 겉만 살아 있었음 → 새로 연결해서 다시 인사
        if (s.ws) { s.ws.onclose = s.ws.onmessage = null; try { s.ws.close(); } catch (e) {} } s.ready = false; s.redialing = true;
        try { await load(s, {}); } finally { s.redialing = false; } if (!s.over) { s.last = Date.now(); say(s, greetOf(s)); } }
    } catch (e) { if (!s.over) { console.warn("talk start", e && (e.info || e.message)); end(e.quota || e.code === "quota" ? "quota" : e.code === "gesture" ? "gesture" : e.code === "mic" ? "mic" : "fail", e.code === "mic" || e.server ? e.message : ""); } }
  }
  const secOf = s => s.t0 ? Math.round(((s.t1 || Date.now()) - s.t0) / 1000) : 0;
  const mmss = n => `${Math.floor(n / 60)}:${String(n % 60).padStart(2, "0")}`;
  function tick(s) {
    if (s.over) return; const n = secOf(s); pulse(s); paint();
    if (n % 15 === 0) keep(s);
    if (n >= WARN_SEC && !s.warned) { s.warned = true; say(s, "(통화 시간이 1분 남았습니다. 곧 끊긴다고 짧게 알려 주세요.)"); }
    if (n >= s.cfg.max_sec) return end("max");
    if (playing(s) || s.ordering || s.redialing) s.last = Date.now();
    if (Date.now() - s.last > IDLE_MS) return end("idle");
    newsTick(s);
  }
  async function lockScreen(s) { try { if (navigator.wakeLock && !s.over) { const w = await navigator.wakeLock.request("screen"); if (s.over) w.release(); else s.wake = w; } } catch (e) {} }
  const WHY = { left: "앱을 벗어나서 통화를 끊었습니다", bye: "통화를 마쳤습니다", user: "통화를 마쳤습니다", idle: "2분 동안 말씀이 없어 끊었습니다", max: "한 번에 25분까지라 끊었습니다", cut: "연결이 끊겼습니다", quota: "오늘 무료 통화 한도를 다 썼습니다. 유료로 넘어가지 않습니다", offline: "인터넷 연결이 필요합니다", fail: "연결하지 못했습니다. 잠시 뒤 다시 걸어 주세요", mic: "마이크를 켤 수 없습니다", gesture: "아래 버튼을 한 번 눌러 주세요" };
  function end(why, msg) {
    const s = S; if (!s || s.over) return;
    s.over = true; s.t1 = Date.now(); s.ready = false; clearInterval(s.timer); if (s.rec) s.rec.finish(!!s.t0 && s.lines.length > 0); flushPlay(s); closeMic(s);
    if (s.ws) { s.ws.onclose = s.ws.onmessage = null; try { s.ws.close(); } catch (e) {} }
    if (s.ctx) { try { s.ctx.close(); } catch (e) {} } if (s.wake) { try { s.wake.release(); } catch (e) {} }
    if (s.t0) { keep(s, true); flushLogs(); } if (window.Hands) Hands.after(why);   // v3.21 통화에서 "보내"라고 한 글
    const ok = why === "bye" || why === "user", talked = !!s.t0;
    // v3.1 홈 화면 "비서 통화"로 열었는데 연결이 안 되거나 무료 한도가 차면 말로 저장으로 대신(준 1/1). 내 말이 한마디라도 오갔으면 안 넘김
    if (s.link && (why === "quota" || why === "fail" || why === "cut") && !s.lines.some(l => l.who === "me")) {
      hide(); showToast((why === "quota" ? "오늘 무료 통화 한도를 다 써서" : "통화가 연결되지 않아") + " 말로 저장으로 엽니다"); setTimeout(() => { if (S === s) voiceStart(true); }, 300); return;
    }
    if (talked) { switchScreen("ai"); setAiSub("chat"); const cb = $("chat-box"); if (cb) cb.scrollTop = cb.scrollHeight; }   // 맨 아래(방금 통화 기록)부터 보이게
    if (ok) { if (!talked) { hide(); return; } $("talk-time").textContent = mmss(secOf(s)); $("talk-state").textContent = "통화 종료"; $("talk-btns").style.visibility = "hidden"; setTimeout(() => { if (S === s) hide(); }, 1200); return; }
    goChat(); dock(); ovEl.classList.add("ended"); redraw(); attach();
    $("talk-time").textContent = talked ? mmss(secOf(s)) : ""; $("talk-state").textContent = msg || WHY[why] || WHY.fail;
    $("talk-again").textContent = why === "gesture" ? "📞 통화 시작" : "📞 다시 걸기"; $("talk-voice").style.display = why === "gesture" || why === "mic" || why === "offline" ? "none" : "";
  }
  function hangup() { if (active()) end("user"); else hide(); }
  function mute() { const s = S; if (!active()) return; s.muted = !s.muted; if (s.stream) s.stream.getTracks().forEach(t => { t.enabled = !s.muted; }); paint(); }

  // ---------- 기록: 서버에 저장, 못 하면 기기에 5건·7일 ----------
  function readQ() { try { const a = JSON.parse(localStorage.getItem(Q_KEY) || "[]"); return Array.isArray(a) ? a.filter(x => x && x.id && Date.now() - x.at < 7 * 86400000) : []; } catch (e) { return []; } }
  function writeQ(a) { try { if (a.length) localStorage.setItem(Q_KEY, JSON.stringify(a.slice(-5))); else localStorage.removeItem(Q_KEY); } catch (e) {} }
  function keep(s, fin) {
    if (!s.id || !s.lines.length) return; const now = Date.now();
    writeQ([...readQ().filter(x => x.id !== s.id), { id: s.id, uid: Store.user && Store.user.id, sec: secOf(s), at: now, live: fin ? 0 : now, lines: logLines(s.lines), saved: s.saved.slice(0, 30), snd: sndNote(s), ai: (s.cfg && s.cfg.ai) || "old", use: { ...s.use } }]);
  }
  function logLines(ls) { const a = ls.map(l => ({ who: l.who, text: koOnly(l).slice(0, 500) })).filter(l => l.text); return a.length > 200 ? [...a.slice(0, 100), ...a.slice(-100)] : a; }
  let flushing = false;
  async function flushLogs() {
    if (flushing || !(window.Store && Store.user) || !navigator.onLine) return; flushing = true;
    try { for (const x of readQ()) { if (x.uid !== Store.user.id || (x.live && Date.now() - x.live < 90000)) continue;   // 아직 통화 중인 다른 창 것은 둠
      try { await Store.talk("talk-end", { talk_id: x.id, sec: x.sec, lines: x.lines, saved: x.saved || [], snd: x.snd || "", ai: x.ai || "old", use: x.use }); writeQ(readQ().filter(y => y.id !== x.id)); Store.reload(); } catch (e) { break; } } }
    finally { flushing = false; }
  }

  // ---------- 화면 ----------
  // 통화 자리: AI 비서 > 대화가 보이면 그 안에(dock), 다른 화면이면 작은 막대(mini)
  const ovEl = $("talk-ov"), linesEl = $("talk-lines"), cardEl = $("talk-card"), btnsEl = $("talk-btns");
  const ovHome = ovEl.parentNode, ovNext = ovEl.nextSibling;
  let hist = new Set();   // 통화를 걸기 전부터 있던 말풍선
  const docked = () => ovEl.classList.contains("dock") && active();
  const fresh = id => !hist.has(id);
  const chatSeen = () => $("screen-ai").classList.contains("active") && $("ai-sub-chat").style.display !== "none";
  const goChat = () => { if (!chatSeen()) { switchScreen("ai"); setAiSub("chat"); } };
  const redraw = () => { if (window.Store && Store.user) renderCloudChat(); };
  function down() { if (!ovEl.classList.contains("dock")) return; const b = $("chat-box"); b.scrollTop = b.scrollHeight; }
  function attach() { if (ovEl.classList.contains("dock")) { $("chat-box").append(linesEl, cardEl); down(); } }
  function dock() {
    ovEl.classList.remove("open", "mini"); if (ovEl.classList.contains("dock")) return;
    ovEl.classList.add("dock"); $("ai-sub-chat").appendChild(ovEl); redraw(); attach();
    ovEl.scrollIntoView({ block: "end" });
  }
  function undock() {
    if (!ovEl.classList.contains("dock")) return;
    ovEl.classList.remove("dock"); ovEl.insertBefore(linesEl, btnsEl); ovEl.insertBefore(cardEl, btnsEl); ovHome.insertBefore(ovEl, ovNext); redraw();
  }
  function place() {
    if (!ovEl.classList.contains("dock") && !ovEl.classList.contains("mini")) return;
    if (chatSeen()) dock(); else if (active()) { undock(); ovEl.classList.add("mini"); } else hide();
  }
  function show(t) {
    hist = new Set((typeof cloudChat !== "undefined" ? cloudChat : []).map(m => m.id));
    ovEl.classList.remove("ended"); btnsEl.style.visibility = ""; $("talk-time").textContent = t; $("talk-state").textContent = "";
    goChat(); dock(); redraw(); attach();
  }
  function hide() { undock(); ovEl.classList.remove("open", "mini", "ended"); }
  function mini(on) { if (!active()) { hide(); return; } if (on) { undock(); ovEl.classList.add("mini"); } else { goChat(); dock(); } }
  function level(x) { const el = $("talk-ring"); if (el) el.style.transform = `scale(${(1 + Math.min(0.16, S && S.muted ? 0 : x * 1.6)).toFixed(3)})`; }
  function paint() {
    const s = S; if (!s || s.over) return;
    if (s.t0) $("talk-time").textContent = $("talk-mini-t").textContent = mmss(secOf(s));
    const st = !s.t0 ? "" : s.redialing ? "다시 연결 중…" : s.busy ? s.busy + "…" : playing(s) ? "말하는 중" : s.muted ? "음소거 중" : "듣는 중", rc = !!(s.t0 && s.rec && s.rec.live); if (rc !== s.recOn) { s.recOn = rc; ovEl.classList.toggle("rec", rc); }
    if ($("talk-state").textContent !== st) $("talk-state").textContent = st;
    $("talk-ov").classList.toggle("speaking", !!s.t0 && playing(s)); const mb = $("talk-mute"); mb.classList.toggle("on", s.muted); mb.setAttribute("aria-pressed", String(s.muted)); $("talk-mute-t").textContent = s.muted ? "내 마이크 꺼짐" : "내 마이크 켜짐";
  }
  function paintLines() {
    const box = linesEl, s = S; if (!box || !s) return; box.textContent = "";
    s.lines.slice(-12).forEach(l => { const d = document.createElement("div"); d.className = "talk-line " + l.who; d.textContent = koOnly(l); if (d.textContent) box.appendChild(d); });
    box.scrollTop = box.scrollHeight; down();
  }
  function paintCard() {
    setTimeout(down, 0);
    const box = cardEl, c = S && S.card; if (!box) return; box.textContent = ""; box.style.display = c ? "" : "none"; if (!c) return;
    const btn = (t, cls, f) => { const b = document.createElement("button"); b.className = "btn " + cls; b.textContent = t; b.disabled = !!c.busy; b.onclick = f; return b; };
    const row = document.createElement("div"); row.className = "btn-row";
    if (c.kind === "pick") c.items.forEach((it, i) => box.appendChild(btn(`${i + 1}번 ${it.label || ""}`, "talk-cand", () => tap("pick", i + 1))));
    else if (c.fn) { c.rows.forEach(t => { const d = document.createElement("div"); d.className = "talk-item"; d.style.whiteSpace = "pre-wrap"; d.textContent = t; box.appendChild(d); }); row.appendChild(btn(c.btn, "btn-primary", () => tap("save"))); }
    else if (c.ops) { c.ops.forEach(o => { const d = document.createElement("div"); d.className = "talk-item"; d.textContent = `${RES[o.res]}: ${o.it.label}`; box.appendChild(d); }); row.appendChild(btn("저장", "btn-primary", () => tap("save"))); }
    else { voiceItemsLines(c.items).forEach((t, i) => { const d = document.createElement("div"); d.className = "talk-item"; const a = c.items[i].action || c.items[i], r = a.diff && a.diff.length ? "" : a.remind_text; d.textContent = t + (r ? " " + r : ""); box.appendChild(d); }); row.appendChild(btn("저장", "btn-primary", () => tap("save"))); }
    row.appendChild(btn("취소", "", () => tap("cancel"))); box.appendChild(row);
  }

  document.addEventListener("visibilitychange", async () => {
    const s = S; if (document.hidden) dropWarm(); else if (!active()) { flushLogs(); touchAt = Date.now(); setTimeout(warm, 300); }
    if (!active()) return;
    if (document.hidden) { end("left"); return; }   // v1.67 앱을 벗어나거나 화면이 꺼지면 바로 끊음(준 12/25)
    lockScreen(s);
  });
  window.addEventListener("pagehide", () => { dropWarm(); if (active()) end("left"); });
  window.addEventListener("online", () => flushLogs());

  // ---------- 바로가기 #talk ----------
  let linkWait = location.hash === "#talk"; if (linkWait) takeLinkHash();
  window.addEventListener("hashchange", () => { if (location.hash !== "#talk") return; if (linkFromPop()) return; takeLinkHash(); if (CLOUD() && cloudReady) start(true); else linkWait = true; });
  function onReady() { flushLogs(); if (window.TalkRec) TalkRec.onReady(); if (window.Hands) setTimeout(() => Hands.flush(true), 2500); if (linkWait) { linkWait = false; setTimeout(() => start(true), 300); } }

  return { ai: talkAi, aiChanged: dropWarm, warm, start, hangup, mute, loud, mini, place, attach, docked, fresh, active, onReady, onData, setVol, vol, flushLogs, again() { const l = !!(S && S.link && !S.t0); hide(); start(l); }, toVoice() { hide(); voiceStart(false); }, _t: { numKo, dowSay, answerOf, judge, cardRead, readOk, makeResampler, get S() { return S; }, get W() { return W; }, set warmBlock(v) { warmBlock = v; }, get warmLog() { return warmLog; } } };
})();
