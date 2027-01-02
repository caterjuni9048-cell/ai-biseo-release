// v1.80 음성 명령(준 12/28): 한마디 → 여러 단계를 이어서 처리 → 끝나면 한 일을 소리로 말함
//   단계는 모두 지금 있는 버튼 함수(index.html·ship.js·intake.js)를 부름. 카톡 전송은 글을 읽어 주고 '네' 한 뒤 수집 앱이 누름(표 방식, 서버 /kakao-ticket)
const Cmd = (() => {
  const KIND = { confirm: ["o", "출고 확인 문자"], factory: ["f", "공장 출고 문자"], dispatch: ["d", "배차 문자"], ipcha: ["i", "입차 문자"], intake: ["", "입고 요청 문자"], finish: ["c", "출고 완료 글"] };
  const HOLD = /확인 필요|야상\/당착 확인/, KS = "biseo_ksend", WAIT_LEAVE = 3000, WAIT_DONE = 75000;
  const YES = /^(?:(?:네|예|응|어|그래|좋아|좋습니다|맞아|맞습니다|오케이|ok|okay)요?)*(?:(?:전송|저장|등록|완료|추가|계속|진행|보내|카톡으로|카톡에|그렇게|바로)(?:해|하|시|세요|줘|주세요|요|라)*)?$/i;
  const NO = /취소|아니|아냐|하지마|그만|안해|안돼|싫|됐어|말고|멈춰|중지/;
  const $ = id => document.getElementById(id), sleep = ms => new Promise(r => setTimeout(r, ms));
  const flat = t => String(t || "").replace(/[\s.,!?~…"'·]/g, "");
  /** 확인할 칸 이름들: "하차지: (확인 필요)" → 하차지 */
  const holds = t => [...new Set(String(t).split("\n").filter(l => HOLD.test(l)).map(l => l.split(/[:：]|\(/)[0].replace(/^[-*#=>\s]+/, "").trim().slice(0, 14)).filter(Boolean))].slice(0, 4).join(", ");
  const mdSay = d => `${+d.slice(5, 7)}월 ${+d.slice(8, 10)}일`;
  let run = null, S = null, tapWait = null, nextTap = null;

  // ---- v1.81 자동 기록과 [오류 보내기](준 12/28): 말한 것·이해한 것·묻고 답한 것·결과를 이 기기에 적어 두고, 준이 [보내기]를 누르면 서버에 저장(v1.92) ----
  const LK = "biseo_cmd_log", LMAX = 20, CATS_IN = ["원료입고", "액상입고", "지대입고"];
  let rec = null;
  const noTel = t => String(t == null ? "" : t).replace(/(?<!\d)(?:\+?82[-\s.]?)?0?1[016789][-\s.]?\d{3,4}[-\s.]?\d{4}(?!\d)|(?<!\d)0\d{1,2}[-\s.]\d{3,4}[-\s.]\d{4}(?!\d)/g, "(번호 생략)");
  const cut = (t, n) => { const x = noTel(t).replace(/\s+/g, " ").trim(); return x.length > n ? x.slice(0, n) + "…" : x; };
  let mem = null;   // v1.81.1 휴대폰 저장이 막히거나 가득 차면 앱이 켜져 있는 동안만 들고 있음
  function logs() { if (mem) return mem; try { const a = JSON.parse(localStorage.getItem(LK) || "[]"); return Array.isArray(a) ? a : []; } catch (e) { return []; } }
  function keep() { if (!rec) return; const l = [...logs().filter(x => x.id !== rec.id), rec].slice(-LMAX); try { localStorage.setItem(LK, JSON.stringify(l)); mem = null; } catch (e) { mem = l; } }
  /** 시작도 못 한 것도 적음(누른 것 자체는 남아야 원인을 앎) */
  function blocked(why, msg) { if (rec && !rec.end) { note("또 누름: " + why); } else { recNew(); recEnd("시작하지 못함: " + why, false); } if (msg !== "") showToast(msg || why); return false; }
  function recNew() { rec = { id: Date.now() + "" + Math.random().toString(36).slice(2, 6), at: Date.now(), ver: typeof APP_VERSION === "string" ? APP_VERSION : "", scr: currentScreen(), heard: "", steps: [], ev: [], end: "", ok: null, auto: 1 }; keep(); }
  function note(t) { if (!rec || rec.end || rec.ev.length >= 60) return; rec.ev.push([Math.round((Date.now() - rec.at) / 100) / 10, cut(t, 220)]); keep(); }
  function recEnd(t, ok, bug) { if (!rec || rec.end) return; rec.end = cut(t, 400) || "끝"; rec.ok = !!ok; rec.sec = Math.round((Date.now() - rec.at) / 1000); if (bug || rec.ev.some(x => x[1].startsWith("화면 오류"))) rec.send = 1; keep(); if (rec.send) autoSend(); }
  // ---- v1.93 안 된 명령은 저절로 보냄(준 12/29 "자동적으로 오류가 난것들을 보내게 하라"). 직접 취소·멈춤·거절, 시작 전 안내는 오류가 아님 ----
  let flushing = false;
  function markSent(id) { const l = logs(), r = l.find(x => x.id === id); if (!r) return; r.sent = 1; if (rec && rec.id === id) rec.sent = 1; try { localStorage.setItem(LK, JSON.stringify(l)); mem = null; } catch (e) { mem = l; } }
  /** 못 보낸 것은 표시가 남아 다음 명령·인터넷 복구·앱 켤 때 다시. 열쇠가 기록 번호라 두 줄 안 생김 */
  async function autoSend() {
    if (flushing) return; flushing = true;
    try {
      for (let r; (r = logs().find(x => x.send && !x.sent));) {
        await Store.cmdErrSend("auto-" + r.id, { ver: r.ver, want: "", auto: true, text: report(1, "", [r]).slice(0, 12000) });
        markSent(r.id);
      }
    } catch (e) { console.warn("error report", e && e.message); }
    finally { flushing = false; }
  }
  /** 앱이 꺼져 끝까지 못 간 명령(켤 때 한 번) */
  function sweep() {
    const l = logs(); let n = 0;
    l.forEach(r => { if (r.auto && r.ok === null && !r.send && !(rec && rec.id === r.id)) { r.send = 1; n++; } });
    if (n) { try { localStorage.setItem(LK, JSON.stringify(l)); mem = null; } catch (e) { mem = l; } }
    autoSend();
  }
  window.addEventListener("error", e => note(`화면 오류: ${e.message || ""} ${String(e.filename || "").split("/").pop()}:${e.lineno || ""}`));
  window.addEventListener("unhandledrejection", e => note(`화면 오류: ${(e.reason && e.reason.message) || e.reason || ""}`));
  const stepLog = s => [name(s), s.about && s.about !== "none" ? { list: "목록 묻기", sent: "발송 묻기", car: "배차 묻기", done: "완료 묻기", carinfo: "차량 묻기", arrive: "도착 묻기" }[s.about] : "", s.cat && s.cat !== "none" ? s.cat : "", s.screen !== "none" ? s.screen : "", s.date, s.keys.length ? s.keys.map(id => { const t = approvedTasks.find(x => x.id === id) || pendingProposals.find(x => x.id === id); return t ? (t.rawContent !== undefined ? label(t) : cut(t.rawSummary || "승인 카드", 40)) : "목록에 없는 업무"; }).join(" / ") : "", s.one ? "하나 고르기" : "", s.off ? (s.off > 0 ? "다음" : "지난") : "", s.left ? "안 된 것만" : "", s.dayOff ? "날짜 다름" : ""].filter(Boolean).join(" · ");
  /** 보낼 글. n = 최근 몇 번, want = 준이 적은 말 */
  function report(n, want, only) {
    const l = only || logs().slice(-n).reverse(), ua = navigator.userAgent || "", kt = ms => new Date(ms + 9 * 3600000).toISOString().slice(5, 16).replace("T", " ").replace("-", "/");
    const env = [(ua.match(/Android [\d.]+/) || [/Windows/.test(ua) ? "윈도우" : ""])[0], (ua.match(/(?:SamsungBrowser|Chrome)\/\d+/) || [""])[0], voiceSpeakOn() ? "" : "읽어 주기 꺼짐", navigator.onLine ? "" : "인터넷 끊김", mem ? "휴대폰 저장이 막힘" : ""].filter(Boolean).join(" · ");
    const out = [`[음성 명령 오류] ${kt(Date.now())} · 업무비서 ${typeof APP_VERSION === "string" ? APP_VERSION : ""} · ${env}`];
    if (want) out.push(`원한 것: ${noTel(want).trim()}`);
    l.forEach((r, i) => {
      out.push("", `${i + 1}) ${kt(r.at)} · ${r.ok === null ? "⚠ 도중에 끊김" : r.ok ? "✓ 앱은 됐다고 봄" : "✕ 안 됨"}${r.sec ? ` · ${r.sec}초` : ""}${r.ver ? ` · ${r.ver}` : ""}`, `말: ${r.heard || "(못 들음)"}`);
      if (r.steps.length) out.push(`알아들은 것: ${r.steps.join(" → ")}`);
      r.ev.forEach(([s, t]) => out.push(`- ${s}초 ${t}`));
      out.push(`결과: ${r.end || "끝까지 가지 못함"}`);
    });
    if (!l.length) out.push("", "이 휴대폰에서 [🎙 음성 명령]을 쓴 기록이 아직 없습니다. 음성 명령을 한 번 쓴 뒤 다시 눌러 주세요. (1.81.0 전에 쓴 것은 기록되지 않았습니다)");
    return out.join("\n");
  }
  function errDraw() { const n = +$("cmd-err-n").value || 5; $("cmd-err-text").value = report(n, $("cmd-err-want").value); }
  function errOpen() { if (run && !run.end) stop(); hide(); $("cmd-err-want").value = ""; $("cmd-err-n").value = "5"; $("cmd-err-copy").style.display = "none"; errDraw(); $("cmd-err-modal").classList.add("open"); }
  function errClose() { $("cmd-err-modal").classList.remove("open"); }
  let sending = false, unsent = null;   // 못 보낸 것을 같은 내용으로 다시 보내면 같은 번호(응답만 잃었을 때 두 줄 안 생김)
  /** 서버에 저장(한 줄 2만 자 제한이라 길면 오래된 기록부터 뺌). 못 보낸 때만 [복사]를 보임 */
  async function errSend() {
    if (sending) return;
    if (!logs().length) { showToast("아직 기록이 없습니다. 음성 명령을 한 번 쓴 뒤 보내 주세요", { ms: 6000 }); return; }
    let n = +$("cmd-err-n").value || 5, v;
    const make = () => ({ ver: typeof APP_VERSION === "string" ? APP_VERSION : "", want: noTel($("cmd-err-want").value).trim(), text: report(n, $("cmd-err-want").value) });
    for (v = make(); JSON.stringify(v).length > 15000 && n > 1; v = make()) n = Math.min(n, logs().length) - 1;
    if (JSON.stringify(v).length > 15000) v.text = v.text.slice(0, 7000);
    const sig = JSON.stringify([v.want, logs().slice(-n).map(x => [x.id, x.ev.length, x.end])]);
    if (!unsent || unsent.sig !== sig) unsent = { sig, id: Date.now() + "-" + Math.random().toString(36).slice(2, 8) };
    sending = true; const btn = $("cmd-err-send"); btn.disabled = true;
    try {
      await Store.cmdErrSend(unsent.id, v); unsent = null; errClose();
      showToast("보냈습니다. 프로젝트 창에 '오류 확인'이라고 적어 주세요", { ms: 6000 });
    } catch (e) {
      $("cmd-err-copy").style.display = ""; errDraw();
      showToast(`보내지 못했습니다(${(e && e.message) || "알 수 없음"}). 다시 누르거나 [복사]를 써 주세요`, { ms: 7000 });
    } finally { sending = false; btn.disabled = false; }
  }
  async function errCopy() {
    errDraw(); if (!logs().length) { showToast("아직 기록이 없습니다. 음성 명령을 한 번 쓴 뒤 복사해 주세요", { ms: 6000 }); return; }
    const el = $("cmd-err-text"); let ok = false;
    try { await navigator.clipboard.writeText(el.value); ok = true; } catch (e) { try { el.focus(); el.select(); ok = document.execCommand("copy"); } catch (x) {} }
    showToast(ok ? "복사했습니다. 프로젝트 창에 붙여 넣어 주세요" : "복사가 막혔습니다. 글을 길게 눌러 복사하세요", { ms: 5000 });
  }

  // ---- v1.82 바로 앞 답 기억(준 12/28 "좀 전에 읽은 문구를 카톡으로 보내줘"): 15분 안의 것만 ----
  const PK = "biseo_cmd_last"; let lastMem = null;
  function lastSet(v) { lastMem = v; try { localStorage.setItem(PK, JSON.stringify({ ...v, said: noTel(v.said), share: noTel(v.share) })); } catch (e) {} }
  function last() { let v = lastMem; if (!v) try { v = JSON.parse(localStorage.getItem(PK) || "null"); } catch (e) {} return v && Date.now() - v.at < 900000 ? v : null; }

  // ---- v1.81 종류만 골라 보여 주기: 저장된 거르기는 그대로 두고 잠깐만, [닫기]를 누르면 되돌림 ----
  let filt = null;
  const inCat = (t, c) => { if (!c || c === "none") return true; const k = catKey(t.category || "기타"); return c === "입고" ? CATS_IN.includes(k) : c === "배차" ? isDispatch(t.tag, t.rawContent || t.summary, t.category) : k === c; };
  function filtOn(c) { filtOff(); if (!c || c === "none") return; const mine = c === "입고" ? CATS_IN.slice() : [c]; filt = { mine, cat: workCat, src: workSrc }; workCat = mine; workSrc = []; }
  function filtOff() { if (!filt) return; const f = filt; filt = null; if (workCat === f.mine) { workCat = f.cat; workSrc = f.src; renderWorkList(); } }

  // ---- 화면: 말하는 창(말로 저장과 같은 창)과 위쪽 진행 줄 ----
  function open() { if (S && voiceSess === S && !S.abort) return S; S = voiceSess = { abort: false, cmd: true }; $("voice-retry").style.display = "none"; $("voice-ov").classList.add("show"); return S; }
  function close() { const s = S; S = null; if (s) s.abort = true; VoiceIO.stopSpeak(); VoiceIO.close(); if (voiceSess === s) voiceSess = null; opts([]); $("voice-ov").classList.remove("show"); }
  function opts(list) {
    const box = $("voice-opts"); box.textContent = "";
    list.forEach((o, i) => { const b = document.createElement("button"); b.type = "button"; b.className = "btn voice-big" + (i ? "" : " btn-primary"); b.textContent = o.label; b.addEventListener("click", () => { if (o.tap) o.tap(); if (tapWait) tapWait({ i, tapped: true }); }); box.appendChild(b); });
  }
  function bar(end) {
    const el = $("cmd-bar"); if (!run) { el.classList.remove("show"); return; }
    el.textContent = ""; el.classList.add("show");
    const h = document.createElement("div"); h.className = "cmd-h"; h.textContent = end || `🎙 ${run.text}`; el.appendChild(h);
    run.steps.forEach((s, i) => { const d = document.createElement("div"); d.className = "cmd-s"; d.textContent = `${s.mark || (i === run.i ? "▶" : "○")} ${s.note || name(s)}`; el.appendChild(d); });
    const r = document.createElement("div"); r.className = "btn-row";
    const b = (t, f, c) => { const x = document.createElement("button"); x.type = "button"; x.className = "btn btn-sm" + (c || ""); x.textContent = t; x.addEventListener("click", f); r.appendChild(x); };
    if (end) { b("오류 보내기", errOpen); b("🎙 다시 말하기", start, " btn-primary"); b("닫기", hide); } else { if (nextTap) b("다음 단계", () => nextTap && nextTap(), " btn-primary"); b("중지", stop); }
    el.appendChild(r);
  }
  function hide() { if (run && !run.end) return; run = null; $("cmd-bar").classList.remove("show"); filtOff(); }
  function name(s) {
    if (s.do === "message") return `${KIND[s.kind][1]} 작성${s.send === "kakao" ? " → 카톡방" : s.send === "sms" ? " → 문자 앱" : ""}`;
    return { show: "화면 열기", ask: "묻는 말에 답하기", share: "앞 답을 카톡방으로", repeat: "다시 읽기", approve: "승인 카드 등록", done: "업무 완료 표시", chat: s.text, no: "할 수 없는 일" }[s.do];
  }
  /** 멈춤: 취소 버튼, 화면을 벗어남, [중지] */
  function stop() { if (run && !run.end) run.stop = true; if (tapWait) tapWait({ i: -1 }); if (nextTap) nextTap(); close(); }

  /** v3.21 통화에서 확인받은 글을 통화가 끝난 뒤 보냄 */
  async function sendReady(steps) { if (!ready()) return false; recNew(); await go("통화에서 확인한 글 보내기", steps); return true; }

  /** 말하는 창의 [취소]: 묻는 중이면 그 물음만 취소(무엇을 안 했는지 말함), 아니면 멈춤 */
  function cancel() { note("[취소] 누름"); if (!run) recEnd("듣는 중에 취소함", false); if (tapWait) tapWait({ i: -1 }); else stop(); }

  /** 화면을 벗어남: 카톡·문자 앱으로 넘어가려던 중이면 넘어간 것, 아니면 멈춤 */
  let going = false;
  function away() { if (!going) { note("화면을 벗어남"); if (!run) recEnd("듣는 중에 화면을 벗어남", false); } if (going && tapWait) tapWait({ i: 0, left: true }); else stop(); }

  // ---- 말하기 · 묻기 ----
  async function say(text, shown) {
    if (!run || run.stop) return;
    if (!voiceSpeakOn()) { showToast(shown || text, { ms: 5000 }); return; }
    const s = open(); opts([]); note("말함: " + cut(text, 80)); await vSay(s, text, shown); if (S === s && !run.keep) close();
  }
  /** 말과 버튼 둘 다로 답함. 돌려주는 값 {i: 고른 번호(-1 취소·모름), text, fix} */
  async function ask(q, list, o = {}) {
    if (!run || run.stop) return { i: -1 };
    note("물음: " + (q.length > 150 ? cut(q, 70) + " " + cut(q.slice(-50), 60) : q)); const s = open(); opts(list); s.hint = o.hint || `"${list.length > 1 && o.pick ? "번호" : "네"}" 또는 "취소"`;
    const tapped = new Promise(r => { tapWait = r; });
    const voice = (async () => {
      const never = new Promise(() => {});
      if (!voiceSpeakOn()) { voiceUi("🎙 골라 주세요", undefined, o.shown || q); return never; }
      await vSay(s, q, o.shown); if (s.abort) return never;
      if (o.tapOnly) { voiceUi("👆 한 번 눌러 주세요", undefined, o.shown || q); return never; }
      note("다 읽음, 대답 듣기 시작"); try { await VoiceIO.open(); } catch (e) { note("마이크 못 씀: " + ((e && (e.name + " " + e.message)) || "")); voiceUi("🎙 골라 주세요", "마이크를 쓸 수 없어 버튼으로 답해 주세요", o.shown || q); return never; }
      for (let n = 0; n < 2 && !s.abort; n++) {
        let r; try { r = await vListen(s, "answer", o.pick ? Math.min(5, list.length) : 0, null); } catch (e) { r = { none: true }; note("받아쓰기 실패: " + ((e && e.message) || "")); }
        if (s.abort) return never;
        note(r.text ? "대답 들음: " + r.text : "대답 못 들음");
        const t = flat(r.text);
        if (o.fix && r.decision === "fix") return { i: -1, fix: r.text };
        const w = list.map((x, i) => x.re && x.re.test(t) ? i : -1).filter(i => i >= 0);
        if (w.length === 1) return { i: w[0] };   // "전송 말고 넣기만"
        if (NO.test(t)) return { i: -1, no: true };
        if (o.pick && r.decision === "pick" && list[r.pick]) return { i: r.pick };
        if (!o.pick && t && YES.test(t)) return { i: 0 };
        if (!n) await vSay(s, r.none ? "못 들었습니다. 다시 말씀해 주세요." : "다시 말씀해 주세요.", o.shown || q);
      }
      if (!s.abort) voiceUi("🎙 골라 주세요", undefined, o.shown || q);   // 못 알아들으면 버튼을 기다림(멋대로 고르지 않음)
      return never;
    })();
    const r = await Promise.race([tapped, voice]); tapWait = null; close(); if (run && r.i < 0 && !r.fix) run.declined = true; if (r.tapped) note("누름: " + ((list[r.i] || {}).label || "")); else if (r.i < 0) note("대답: 취소");
    return run && run.stop ? { i: -1 } : r;
  }

  // ---- 시작 ----
  function ready() {
    if (run && !run.end) return blocked("앞 명령을 처리하는 중입니다");
    if (voiceSess) return blocked("다른 음성 창이 열려 있습니다", "");
    if (typeof Talk !== "undefined" && Talk.active()) return blocked("비서와 통화 중입니다");
    if (!CLOUD()) return blocked("로그인한 뒤 쓸 수 있습니다");
    if (!navigator.onLine) return blocked("인터넷 연결이 필요합니다");
    if (chatBusy) return blocked("앞 질문의 답을 기다리는 중입니다");
    return true;
  }
  async function start() {
    if (!ready()) return;
    run = null; bar(); filtOff(); recNew(); const t0 = Date.now(); let took = 0;
    const pre = Promise.resolve().then(() => Store.reload()).then(() => { took = Date.now() - t0; }, () => {});   // v1.83 말하는 동안 업무를 미리 새로 읽음
    const s = open(); s.hint = '예: "내일 콘쉴드 배차 문자 만들어서 카톡방에 넣어 줘"\n말을 멈추면 저절로 끝납니다'; opts([]);
    voiceUi("🎙 마이크 준비 중…", "", "");
    let heard = "", quick = null;
    try {
      try { await VoiceIO.open(); note("마이크 켜짐"); }
      catch (e) {
        recEnd("마이크를 열지 못함: " + ((e && [e.code, e.name, e.message].filter(Boolean).join(" ")) || ""), false, !(e && e.code === "gesture")); const g = e && e.code === "gesture"; voiceUi(g ? "🎙 눌러서 시작" : "🎙 마이크를 쓸 수 없습니다", "", g ? "아래 버튼을 한 번 눌러 주세요" : e && e.name === "NotAllowedError" ? "휴대폰 설정 → 앱(브라우저) → 권한에서 마이크를 허용해 주세요" : (e && e.message) || "마이크 오류");
        if (g) $("voice-retry").style.display = ""; return;
      }
      s.silenceMs = 1200; const r = await vListen(s, "chat"); if (s.abort) return;
      if (r.ms) { const f = x => (x / 1000).toFixed(1); note(`${f(r.ms[0])}초 뒤 말 시작, ${f(r.ms[1])}초 말함, 받아쓰기 ${f(r.ms[2])}초`); }
      heard = r.text || ""; quick = Array.isArray(r.steps) && r.steps.length ? r.steps : null;
      if (!heard) { recEnd("말을 듣지 못함", false, true); voiceUi("잘 못 들었습니다", "", "다시 눌러 말씀해 주세요"); if (voiceSpeakOn()) await VoiceIO.speak("잘 못 들었습니다. 다시 눌러 말씀해 주세요."); close(); return; }
    } catch (e) { recEnd("받아쓰기 실패: " + ((e && e.message) || ""), false, !s.abort); if (!s.abort) { showToast((e && e.message) || "받아쓰기에 실패했습니다"); if (voiceSpeakOn()) await VoiceIO.speak("받아쓰기에 실패했습니다. 다시 말씀해 주세요."); close(); } return; }
    VoiceIO.close(); await go(heard, quick, async () => { await pre; if (took) note(`업무 새로 읽기 ${(took / 1000).toFixed(1)}초(말하는 동안)`); });
  }
  /** quick = 받아쓰면서 바로 정해진 단계(AI 안 거침), pre = 미리 읽어 둔 업무를 기다림 */
  async function go(text, quick, pre) {
    if (run && !run.end) return;
    if (!rec || rec.end) recNew(); rec.heard = cut(text, 400); keep();
    const me = run = { text, steps: [], i: 0, out: [], stop: false, end: false };
    const s = open(); opts([]); voiceUi("🤖 할 일을 정하는 중…", "🎙 " + text, "");
    let steps;
    const pv = last(); try { steps = quick || await Store.command(text, pv ? { heard: pv.heard, answer: pv.answer, keys: pv.keys } : undefined); }
    catch (e) { me.steps = []; await finish(me, (e && e.message) || "명령을 알아듣지 못했습니다"); return; }
    if (s.abort || me.stop) { recEnd("할 일을 정하는 중에 멈춤", false); me.end = true; run = null; bar(); return; }
    me.steps = steps; rec.steps = steps.map(stepLog); note(quick ? "할 일을 바로 정함" : "할 일을 정함"); bar(); close();
    if (pre && steps.every(x => ["ask", "share", "repeat", "show", "no"].includes(x.do))) { if (steps.some(x => x.do === "ask")) await pre(); }
    else if (steps.some(x => !["show", "no", "repeat"].includes(x.do))) await Store.reload();   // 다른 기기·방금 보낸 것까지 본 뒤 실행(두 번 보내기 막음)
    try {
      for (me.i = 0; me.i < me.steps.length && !me.stop; me.i++) {
        const st = me.steps[me.i]; bar();
        let ok; try { ok = await DO[st.do](st, me.i < me.steps.length - 1); } catch (e) { console.error(e); note("오류: " + ((e && e.message) || e)); bad(st, (e && e.message) || "처리하지 못했습니다"); ok = false; }
        if (!st.mark) st.mark = ok ? "✓" : "✕"; bar();
        if (!ok) break;   // 앞 단계가 안 되면 뒤 단계는 하지 않음
      }
    } finally { if (run === me) await finish(me); }
  }
  function good(st, text, spoken, ans) { run.out.push({ ok: true, text, spoken: !!spoken, ans: !!ans }); st.note = text; return true; }
  function bad(st, text, spoken) { run.out.push({ ok: false, text, spoken: !!spoken }); st.note = text; st.mark = "✕"; return false; }
  /** 끝 보고: 실제로 된 것만. 카톡 결과만 있으면 수집 앱이 이미 말했으므로 글로만 보임 */
  async function finish(me, err) {
    const oks = me.out.filter(x => x.ok), bads = me.out.filter(x => !x.ok), left = me.steps.slice(me.out.length ? me.i + (bads.length || me.stop ? 1 : 0) : me.i).filter(s => !s.mark).length;
    let t;
    if (err) t = err;
    else if (!bads.length && !me.stop) t = (oks.every(x => x.ans) ? "" : "끝났습니다. ") + oks.map(x => x.text.replace(/\.$/, "") + ".").join(" ");
    else t = `${oks.map(x => x.text + ".").join(" ")} ${me.stop && !bads.length ? "여기서 멈췄습니다." : bads.map(x => x.text + ".").join(" ")}${left ? ` 남은 ${left}단계는 하지 않았습니다.` : ""}`.trim();
    const quiet = me.out.length > 0 && me.out.every(x => x.spoken) && !left, wasStop = me.stop;
    me.stop = false; me.keep = false; nextTap = null; const isAns = !err && !bads.length && oks.length > 0 && oks.every(x => x.ans), head = isAns ? `🎙 ${me.text}` : t; if (!err && me.steps.length && !me.steps.some(x => ["share", "repeat"].includes(x.do))) lastSet({ at: Date.now(), said: t.slice(0, 1500), heard: cut(me.text, 200), answer: isAns ? noTel(t).slice(0, 600) : "", share: isAns ? me.share || oks.map(x => x.text).join("\n") : "", keys: me.seen || [...new Set(me.steps.flatMap(x => x.do === "approve" ? [] : x.keys))] });
    recEnd(t || "멈춤", !err && !bads.length && !wasStop, !wasStop && !me.declined && !!(err || bads.length));
    if (!quiet && !(wasStop && !me.out.length)) { bar(head); if (voiceSpeakOn()) { const s = open(); opts([]); note("결과 읽기"); await vSay(s, t); if (S === s) close(); } else close(); } else close();
    me.end = true; me.final = t; if (run === me) { bar(head); if (!isAns && !err && !bads.length) setTimeout(() => { if (run === me) hide(); }, 20000); }   // 안 된 것·답은 [닫기]까지 남김
  }

  // ---- 단계 ----
  const label = t => { const d = t.rawDetails || {}; return [mdSay(t.date), String(t.rawVendor || "").replace(/\([^)]*\)/g, "").trim(), d.product || String(t.rawContent || "").replace(/\s+/g, " ").slice(0, 30), String(d.dest || "").split(/\s+/).slice(0, 3).join(" ")].filter(Boolean).join(", "); };
  async function choose(ts, q) {
    const l = ts.slice(0, 8), r = await ask(`${q} ${l.map((t, i) => `${i + 1}번, ${label(t)}`).join(". ")}. 번호로 말씀해 주세요.`, l.map((t, i) => ({ label: `${i + 1}. ${label(t)}` })), { pick: true, shown: q, hint: '번호 또는 "취소"' });
    return r.i < 0 ? null : l[r.i];
  }
  async function dayOk(st, ts) {
    if (!st.dayOff || ts.length > 1 && !st.one && ts.every(t => t.date !== st.dayOff)) return true;
    const t = ts.find(x => x.date === st.dayOff) || ts[0];
    return (await ask(`말씀하신 날짜와 업무 날짜가 다릅니다. ${label(t)} 건으로 할까요?`, [{ label: "네" }])).i === 0;
  }
  /** 창이 닫히거나 [다음 단계]를 누를 때까지 */
  async function waitMsg() {
    nextTap = () => { nextTap = null; if ($("msg-modal").classList.contains("open")) closeMsgModal(); }; bar();
    while (run && !run.stop && $("msg-modal").classList.contains("open")) await sleep(300);
    nextTap = null; if (run) bar();
  }
  /** 다른 앱으로 넘어가 봄. 화면이 실제로 바뀌었으면 true (누름 없이는 브라우저가 막을 수 있음) */
  function leave(url) {
    return new Promise(res => {
      let fin = false; const end = v => { if (fin) return; fin = true; clearTimeout(tm); document.removeEventListener("visibilitychange", h); res(v); };
      const h = () => { if (document.hidden) end(true); }; document.addEventListener("visibilitychange", h);
      const tm = setTimeout(() => end(document.hidden), WAIT_LEAVE);
      if (url) location.href = url;
    });
  }
  async function leaveOr(url, q, btn) {
    if (await leave(url)) return true;
    let p = null; going = true; const r = await ask(q, [{ label: btn, tap: () => { p = leave(url); } }], { tapOnly: true }); going = false;
    if (r.left) return true;   // 늦게 넘어감
    return r.i === 0 && p ? await p : false;
  }
  function ksGet() { try { return JSON.parse(localStorage.getItem(KS) || "null"); } catch (e) { return null; } }
  function ksSet(v) { try { if (v) localStorage.setItem(KS, JSON.stringify(v)); else localStorage.removeItem(KS); } catch (e) {} }
  /** 카톡: 표를 만들고 수집 앱으로. 결과는 수집 앱이 실제 화면을 보고 알려 준 것만 믿음 */
  async function kakao(cur, text, what, send, more) {
    const room = kroomName(), id = await Store.kakaoTicket({ text, room, what, send, more });
    const o = cur.log ? { key: cur.sid, kind: cur.log.kind, tasks: cur.log.tasks.slice(), to: msgToName(), body: text, src: "app", cars: cur.log.cars || [], at: new Date().toISOString() } : null;
    ksSet({ id, o, at: Date.now() });
    const url = `intent://kakao-send#Intent;scheme=biseo;package=${COLLECTOR_PKG};S.ticket=${id};end`;
    if (!await leaveOr(url, "브라우저가 막아 카톡으로 바로 넘어가지 못했습니다. 화면의 버튼을 한 번 눌러 주세요.", "💬 카톡으로 이동")) { let s = null; try { s = await Store.kakaoState(id); } catch (e) {} if (s && s.st === "ready") ksSet(null); return { res: s && s.st === "ready" ? "stay" : "none" }; }
    const t0 = Date.now(); let v = null;
    while (run && !run.stop) { try { v = await Store.kakaoState(id); } catch (e) {} if (v && v.st === "done") break; if (Date.now() - t0 > WAIT_DONE && !document.hidden) break; await sleep(1500); }
    if (!v || v.st !== "done") return { res: "none" };   // 표는 남겨 두고 나중에 확인(kakaoLate)
    ksSet(null); if ((v.res === "sent" || v.res === "pasted") && msgCur === cur) { await msgLogged("app"); await msgUse(true); await Store.reload(); }
    return v;
  }
  /** 카톡에 다녀오는 사이 앱이 새로 열렸을 때: 결과를 보고 발송 표시만 마저 남김 */
  async function kakaoLate(force) {
    const p = ksGet(); if (!p || run && !run.end || KSend.busy() && !force) return;   // [카톡방에 입력]이 보는 중이면 그쪽이 마무리
    if (Date.now() - p.at > 86400000) { ksSet(null); return; }
    let v; try { v = await Store.kakaoState(p.id); } catch (e) { return; }
    if (!v) { ksSet(null); return; }
    if (v.st !== "done") { if (Date.now() - p.at > 300000) ksSet(null); return; }
    ksSet(null); const good = v.res === "sent" || v.res === "pasted";
    if (good && p.o && !(p.btn && v.res === "pasted")) try { await Store.shipMsgAdd(p.o); } catch (e) { pendSet([...pendGet().filter(x => x.key !== p.o.key), p.o]); }
    showToast(`${p.btn ? "💬" : "🎙"} ${v.what || "글"}: ${v.res === "sent" ? "카톡 전송까지 마쳤습니다" : v.res === "pasted" ? `카톡방에 넣었습니다. 전송은 직접 눌러 주세요${p.btn ? ". 전송했으면 공장출고문자에서 [발송 완료 처리]를 눌러 주세요" : ""}` : v.msg || "보내지 못했습니다"}`, { ms: 7000 });
  }

  function goDay(d) { if (workPeriod !== "today") setWorkPeriod("today"); selectedDate = d; calYear = +d.slice(0, 4); calMonth = +d.slice(5, 7) - 1; renderCalendar(); renderWorkList(); }

  const DO = {
    async show(st) {
      const t = st.keys.length === 1 && approvedTasks.find(x => x.id === st.keys[0]);
      if (t) { goTask(t.id); return good(st, `${label(t)} 업무를 열었습니다`); }
      const day = st.date, sc = st.screen, cn = st.cat && st.cat !== "none" ? st.cat + " " : "";
      if (sc === "contacts" || sc === "timeline") {
        switchScreen("work"); setWorkPeriod(sc);
        if (day && sc === "contacts") { ctDate = day; loadContacts(); } else if (day) { tlDate = day; loadTimeline(); }
        return good(st, `${day ? mdSay(day) + " " : ""}${sc === "contacts" ? "연락 정리" : "타임라인"}를 열었습니다`.replace("타임라인를", "타임라인을"));
      }
      if (sc === "pending") { switchScreen("work"); showPendingTop(); return good(st, `승인 대기 ${pendingProposals.length}건을 열었습니다`); }
      if (["home", "ai", "archive", "settings"].includes(sc) && !day) { switchScreen(sc); if (sc === "ai") setAiSub("chat"); return good(st, `${{ home: "홈", ai: "AI 비서", archive: "보관함", settings: "설정" }[sc]} 화면을 열었습니다`); }
      switchScreen("work"); filtOn(st.cat); if (sc === "week" || sc === "month") { setWorkPeriod(sc); return good(st, `${sc === "week" ? "이번 주" : "이번 달"} ${cn}업무를 열었습니다`); }
      const d = day || todayStr(); goDay(d);
      const n = approvedTasks.filter(x => x.date === d && x.status === "정상" && inCat(x, st.cat)).length;
      return good(st, `${mdSay(d)} ${cn}업무 ${n}건을 열었습니다`);
    },
    /** 묻는 말(준 12/28): 앱의 실제 기록을 보고 답함. 보냈는지·배차·완료는 카드의 불과 같은 기준 */
    async ask(st) {
      const td = todayStr(), k = KIND[st.kind] && KIND[st.kind][0], nm = KIND[st.kind] && KIND[st.kind][1], shipQ = st.about === "sent" && st.kind !== "intake" || st.about === "car" || st.about === "carinfo";
      if (st.kind === "intake" && st.about === "sent") return bad(st, "입고 요청 문자는 보낸 기록을 남기지 않아 알 수 없습니다");
      const cat = shipQ ? "출고" : st.cat, cn = cat && cat !== "none" ? cat : "업무", live = approvedTasks.filter(t => t.status === "정상" && (shipQ ? useShipCard(t) : inCat(t, cat)));
      let d = st.date || td, ts, when, multi = false, next = "";
      if (st.keys.length) { ts = live.filter(t => st.keys.includes(t.id)); if (!ts.length) return bad(st, `말씀하신 ${cn}${cn === "업무" ? "를" : " 업무를"} 찾지 못했습니다`); when = ""; multi = true; }
      else if (st.screen === "week" || st.screen === "month") {
        const wk = st.screen === "week", off = st.off || 0, w = (new Date(td + "T00:00:00Z").getUTCDay() + 6) % 7, m0 = new Date(Date.UTC(+td.slice(0, 4), +td.slice(5, 7) - 1 + off, 1)).toISOString().slice(0, 8), a = wk ? addDaysW(td, off * 7 - w) : m0 + "01", z = wk ? addDaysW(a, 6) : m0 + "31";
        ts = live.filter(t => t.date >= a && t.date <= z); when = (off > 0 ? "다음 " : off < 0 ? "지난 " : "이번 ") + (wk ? "주" : "달"); multi = true; d = off ? (ts.map(t => t.date).sort()[0] || a) : td;
      } else if (st.left && !st.date) {   // "배차 안 된 거 있어?" = 오늘부터 앞으로
        ts = live.filter(t => t.date >= td && !t.done); when = "오늘부터"; multi = true;
      } else {
        ts = live.filter(t => t.date === d); when = d === td ? "오늘" : d === addDaysW(td, 1) ? "내일" : mdSay(d);
        if (!ts.length && !st.date) {   // 오늘 것이 없으면 다음 것도 알려 줌
          const nx = live.filter(t => t.date > td && !t.done).map(t => t.date).sort()[0];
          if (nx) { d = nx; ts = live.filter(t => t.date === nx); next = nx; }
        }
      }
      ts = ts.slice().sort((a, b) => a.date.localeCompare(b.date));
      if (st.keys.length === 1 && ts.length === 1) goTask(ts[0].id);
      else { switchScreen("work"); filtOn(cat); if ((st.screen === "week" || st.screen === "month") && !st.off) setWorkPeriod(st.screen); else goDay(st.keys.length ? ts[0].date : d); }
      if (st.about === "sent" && k) run.unsentK = k, run.unsent = ts.filter(t => !msgLog(t, k).n && !t.done).map(t => t.id);
      const eun = cn === "업무" || /[고차타]$/.test(cn) ? "는" : "은";
      if (!ts.length) return good(st, `${when} ${cn}${eun} 없습니다`, false, true);
      const destSay = v => { const s = String(v || ""), m = s.match(/\(([^)]*(?:미정|미확인)[^)]*)\)/); return [s.replace(/\([^)]*\)/g, " ").trim().split(/\s+/).slice(0, 4).join(" ").replace(/[\s,]+$/, ""), m ? m[1].trim() : ""].filter(Boolean).join(" "); };   // "(상세주소 미정)"은 빼지 않음
      // v1.92 출고 브리핑(준 12/29 "간략하게"): 회사, 제품·수량, 도착지명, 출고 공장만. 팔레트 수·도착 시각·완료는 읽지 않음
      const placeSay = v => {
        const m = String(v || "").match(/\(([^)]*(?:미정|미확인)[^)]*)\)/), s = String(v || "").replace(/\([^)]*\)/g, " ").replace(/\s+/g, " ").trim();
        if (!s) return m ? m[1].trim() : "도착지 미확인";
        const addr = !/화물|택배|영업소|터미널/.test(s) && (/^(서울|부산|대구|인천|광주|대전|울산|세종|경기|강원|충청|충북|충남|전라|전북|전남|경상|경북|경남|제주|마곡)/.test(s) || /^[가-힣]{1,4}(시|군|구)(\s|$)/.test(s));
        return [addr ? BiseoMsg.finPlace(s) : s.split(" ").slice(0, 3).join(" ").replace(/[\s,]+$/, ""), m ? m[1].trim() : ""].filter(Boolean).join(" ");
      };
      const facSay = f => f ? `${((orgData.factories || []).find(o => o.rawName === f || (o.alias || []).includes(f)) || { rawName: f }).rawName} 공장` : "공장 미확인";
      const noPlt = v => String(v || "").replace(/\([^()]*(?:파레트|파렛트|빠렛|PLT|\d\s*[Pp]\b)[^()]*\)/gi, "").trim();
      const one = t => { const x = t.rawDetails || {}, ship = useShipCard(t); return [multi ? mdSay(t.date) : "", String(t.rawVendor || "").replace(/\([^)]*\)/g, "").trim(), (ship ? noPlt(x.product) : x.product) || cut(t.rawContent, 40), ship ? placeSay(x.dest) : destSay(x.dest), ship ? facSay(x.factory) : ""].filter(Boolean).join(", "); };
      const sentSay = (t, k, nm) => { const g = msgLog(t, k); if (!g.n) return `${nm} 아직 안 보냄`; const p = kstParts(g.on.length ? g.on[g.on.length - 1].at : g.old); return `${nm} ${g.n > 1 ? g.n + "번 " : ""}보냄${p ? ` (${p.day === td ? "오늘" : mdSay(p.day)} ${+p.hm.slice(0, 2)}시 ${+p.hm.slice(3)}분)` : ""}`; };
      const carSay = t => { const s = BiseoMsg.shipSteps(stepTask(t)), c = s.car, n = c.cars.length; return s.on[3] ? `배차 확인 완료${n > 1 ? ` ${n}대` : ""}` : c.re ? "배차 다시 확인 필요" : c.st === "wait" ? (c.total > 1 ? `차량 ${c.total}대 중 ${c.okN}대 확인` : "차량은 정해졌고 확인 필요") : "차량 아직 미정"; };
      const miss = t => [["o", "출고 확인 문자"], ["d", "배차 문자"], ["f", "공장 출고 문자"]].filter(([x]) => !msgLog(t, x).n).map(x => x[1]);
      const cars = t => BiseoMsg.carLamp(stepTask(t)).cars.map(y => [carPlateTxt(y.c), carWho(y.c), y.c.phone].filter(Boolean).join(" ")), info = t => { const x = t.rawDetails || {}; return [x.arrive ? `도착 ${x.arrive}` : "도착 시각은 적혀 있지 않음", x.dest ? `도착지 ${x.dest}` : "", x.receiver ? `인수자 ${x.receiver}` : ""].filter(Boolean).join(", "); };
      const st1 = t => st.about === "carinfo" ? (cars(t).join(", ") || "차량 아직 미정") : st.about === "arrive" ? info(t) : st.about === "sent" && !k ? (miss(t).length ? miss(t).join(", ") + " 안 보냄" : "문자 모두 보냄") : st.about === "sent" ? sentSay(t, k, nm) + (k === "d" ? ". " + carSay(t) : "") : st.about === "car" ? carSay(t) : st.about === "done" ? (t.done ? "완료" : "아직 진행 중") : useShipCard(t) ? "" : [(t.rawDetails || {}).arrive ? `도착 ${t.rawDetails.arrive}` : "", t.done ? "완료" : ""].filter(Boolean).join(", ");
      const good1 = t => st.about === "sent" && !k ? !miss(t).length : st.about === "sent" && st.left ? msgLog(t, k).n > 0 : st.about === "sent" ? msgLog(t, k).n > 0 && (k !== "d" || BiseoMsg.shipSteps(stepTask(t)).on[3]) : st.about === "car" ? BiseoMsg.shipSteps(stepTask(t)).on[3] : !!t.done;
      const all = ts.length, ok = ts.filter(good1).length, max = 6; if (st.left) ts = ts.filter(t => !good1(t));
      const lw = st.about === "sent" ? ["문자를 보냈습니다", "안 보낸 것은"] : st.about === "car" ? ["배차가 확인됐습니다", "배차가 확인되지 않은 것은"] : ["완료됐습니다", "안 끝난 것은"];
      if (st.left && !ts.length) { run.seen = []; return good(st, `${when ? when + " " : ""}${cn} ${all}건 모두 ${lw[0]}`, false, true); }
      const n = ts.length;
      let h = next ? `오늘 ${cn}${eun} 없습니다. 다음은 ${mdSay(next)} ${n}건입니다` : st.left ? `${when ? when + " " : ""}${cn} ${all}건 중 ${lw[1]} ${n}건입니다` : when ? `${when} ${cn}${eun} ${n}건입니다` : `${n}건입니다`;
      if (["sent", "car", "done"].includes(st.about) && !st.left && n > 1) h += `. 그중 ${st.about === "sent" ? (k === "d" ? `문자를 보내고 배차까지 확인된 것은 ${ok}건입니다` :  `${k ? "" : "문자를 모두 "}보낸 것은 ${ok}건입니다`) : st.about === "car" ? `배차가 확인된 것은 ${ok}건입니다` : `완료된 것은 ${ok}건입니다`}. ${st.about === "car" ? "배차 안 된 것은" : st.about === "sent" ? (k === "d" ? "아직 남은 것은" : "안 보낸 것은") : "안 끝난 것은"} ${n - ok ? n - ok + "건입니다" : "없습니다"}`;   // v1.83.1 "안"을 잘못 들어도 답이 반대로 들리지 않게 양쪽 모두
      const l = ts.slice(0, max).map((t, i) => `${n > 1 ? `${i + 1}번, ` : ""}${one(t)}${st1(t) ? `. ${st1(t)}` : ""}`);
      if (n > max) l.push(`나머지 ${n - max}건은 화면에 있습니다`);
      run.seen = ts.map(t => t.id);
      const dl = x => `${+x.slice(5, 7)}/${+x.slice(8, 10)}(${"일월화수목금토"[new Date(x + "T00:00:00Z").getUTCDay()]})`, same = ts.every(t => t.date === ts[0].date);
      run.share = [`${same ? dl(ts[0].date) + " " : ""}${cn} ${n}건`, ...ts.map((t, i) => { const x = t.rawDetails || {}; return [`${n > 1 ? `${i + 1}. ` : "- "}${[same ? "" : dl(t.date), String(t.rawVendor || "").replace(/\([^)]*\)/g, "").trim(), x.product || cut(t.rawContent, 60)].filter(Boolean).join(" / ")}`, x.dest ? `- 도착지 : ${x.dest}` : "", x.arrive ? `- 도착 : ${x.arrive}` : "", st.about === "arrive" ? (x.receiver ? `- 인수자 : ${x.receiver}` : "") : st.about !== "list" && st1(t) ? `- ${st1(t)}` : t.done ? "- 완료" : ""].filter(Boolean).join("\n"); })].join("\n\n").replace(/확인 필요/g, "확인 전");
      return good(st, [st.keys.length && n === 1 ? "" : h, ...l].filter(Boolean).join(".\n"), false, true);
    },
    async repeat(st) { const p = last(); return p && p.said ? good(st, p.said.replace(/[.。]\s*$/, ""), false, true) : bad(st, "바로 앞에 읽어 드린 내용이 없습니다"); },
    /** 바로 앞에 읽어 준 답을 카톡방으로. 전송 기준은 문자와 같음(방·글을 읽고 '네') */
    async share(st, more) {
      const p = run.share ? run : last(), text = p && p.share ? p.share.replace(/확인 필요/g, "확인 전").trim().slice(0, 1900) : ""; if (!text) return bad(st, "바로 앞에 읽어 드린 내용이 없습니다. 무엇을 보낼지 말씀해 주세요");
      const what = "앞에서 읽은 내용";
      if (!/Android/i.test(navigator.userAgent || "")) { try { await navigator.clipboard.writeText(text); } catch (e) {} return bad(st, `${what}을 복사했습니다. 카톡 전송은 휴대폰에서만 됩니다`); }
      const a = await ask(`${kroomName()} 방에 보낼 글입니다. ${text}\n카톡 전송을 할까요?`, [{ label: "네, 전송" }, { label: "넣기만", re: /넣기만|넣어만|넣어두|붙여/ }], { shown: `💬 「${kroomName()}」 방\n\n${text}\n\n카톡 전송을 할까요?`, hint: '"네" · "넣기만" · "취소"' });
      if (a.i < 0) return bad(st, `${what}은 보내지 않았습니다`);
      const v = await kakao({}, text, what, a.i === 0, more);
      if (v.res === "stay") return bad(st, `${what}을 보내지 못했습니다. 수집 앱이 1.33.0 이상인지 확인해 주세요`);
      if (v.res === "none") return bad(st, `${what}이 보내졌는지 확인하지 못했습니다. 카톡방을 봐 주세요`);
      if (v.res !== "sent" && v.res !== "pasted") return bad(st, `${what}: ${v.msg || "보내지 못했습니다"}`, true);
      return good(st, `${what}을 ${v.res === "sent" ? "카톡 전송까지 마쳤습니다" : "카톡방에 넣었습니다. 전송은 직접 눌러 주세요"}`, true);
    },
    async message(st, more) {
      const [k, nm] = KIND[st.kind];
      if (!st.keys.length && run.unsent && run.unsentK === k) {   // v1.81 "보냈는지 보고 안 보냈으면 만들어 줘"
        if (!run.unsent.length) return good(st, "새로 만들 글은 없습니다");
        st.keys = run.unsent.slice(); st.one = false;
      }
      if (!st.keys.length) {   // 바로 앞에서 새로 저장한 업무: 이제 목록에서 찾음
        if (run.added && run.added.length) { st.keys = run.added.slice(); st.one = false; }
        else if (!run.steps.slice(0, run.i).some(x => x.do === "chat")) {   // v1.83 맞는 업무가 없을 때: 못 알아들은 것이 아니라 없다고 말함
          const d = st.date, kn = st.kind === "intake" ? "입고" : "출고", x = d ? approvedTasks.filter(t => t.status === "정상" && t.date === d && (st.kind === "intake" ? intakeOfTask(t) : shipTask(t) && (st.kind === "finish" || !t.done))) : [];
          if (!x.length) return bad(st, d ? `${d === todayStr() ? "오늘" : d === addDaysW(todayStr(), 1) ? "내일" : mdSay(d)} ${kn} 업무가 없어 ${nm}를 만들지 않았습니다` : `말씀하신 ${kn} 업무를 찾지 못해 ${nm}를 만들지 않았습니다`);
          const t = await choose(x, `말씀하신 업무를 찾지 못했습니다. ${x.length > 1 ? "이 중에" : "이 업무가"} 맞으면 골라 주세요.`); if (!t) return bad(st, `${nm}는 만들지 않았습니다`); st.keys = [t.id];   // 다른 현장 글을 멋대로 만들지 않음
        }
        else { const r = (await Store.command(st.text)).find(x => x.do === "message" && x.keys.length); if (!r) return bad(st, "방금 저장한 업무를 찾지 못했습니다");
        st.keys = r.keys; st.one = r.one || r.keys.length > 1; st.dayOff = r.dayOff; }
      }
      let ts = st.keys.map(id => approvedTasks.find(x => x.id === id)).filter(Boolean); if (!ts.length) return bad(st, "그 업무를 찾지 못했습니다");
      const all = shipFill(), grp = t => k === "d" || k === "f" ? BiseoMsg.dispatchGroup(msgTaskF(t), all).map(x => x.id) : [t.id];
      if (st.one && ts.length > 1) { const g = grp(ts[0]); if (!ts.every(t => g.includes(t.id))) { const t = await choose(ts, "어느 업무인지 골라 주세요."); if (!t) return bad(st, `${nm}는 만들지 않았습니다`); ts = [t]; } }
      if (!await dayOk(st, ts)) return bad(st, `${nm}는 만들지 않았습니다`);
      let total = 0, res = ""; const q = [...ts];
      while (q.length && !run.stop) {
        const t = q.shift();
        if (st.kind === "intake" ? !intakeOfTask(t) : !shipTask(t)) return bad(st, `${label(t)} 업무는 ${nm}를 만들 수 없는 종류입니다`);
        if (st.kind !== "finish" && t.done) return bad(st, `${label(t)} 업무는 이미 완료되어 ${nm}를 만들지 않았습니다`);
        if (st.kind === "finish" && !t.done) { goTask(t.id); return bad(st, "출고완료를 먼저 눌러 주세요. 업무를 열어 두었습니다"); }
        let again = false;
        const sent = k && (msgLog(t, k).n || pendGet().some(o => o.kind === k && o.tasks.includes(t.id))), hang = k && ksGet(), maybe = !sent && hang && hang.o && hang.o.kind === k && hang.o.tasks.includes(t.id);
        if (st.again && sent && !st.re) again = true;   // v3.21 통화에서 "이미 보냄"을 듣고 시킨 것
        else if (sent || maybe) { again = (await ask(`${label(t)}, ${nm}는 ${maybe ? "조금 전에 보냈는지 확인되지 않았습니다. 카톡방을 먼저 봐 주세요. 그래도" : "이미 보냈습니다. 추가로"} 한 번 더 만들까요?`, [{ label: "추가 문자 작성" }])).i === 0; if (!again) return bad(st, `${maybe ? "보냈는지 확인되지 않은" : "이미 보낸"} ${nm}라 다시 만들지 않았습니다`); if (maybe) { ksSet(null); again = false; } }
        if (k) openKindMsg(t.id, k, again); else openIntakeMsg("t", t.id);
        if (!msgCur) return bad(st, `${nm} 창을 열지 못했습니다`);
        if (st.mode !== "none" && msgPickable().length) msgPickMode(st.mode);
        const blank = () => $("msg-mode").style.display !== "none" && (!$("msg-text").value.trim() || /야상\/당착 확인/.test($("msg-text").value));
        if (blank()) { const r = await ask("도착 시각이 없어 야상인지 당착인지 모릅니다. 야상인가요, 당착인가요?", [{ label: "🌙 야상", re: /야상/ }, { label: "☀️ 당착", re: /당착|당일/ }], { pick: true, hint: '"야상" 또는 "당착"' }); if (r.i < 0) return bad(st, `야상·당착을 몰라 ${nm}를 만들지 못했습니다. 창을 열어 두었습니다`); msgPickMode(r.i ? "당착" : "야상"); }
        const cur = msgCur, cover = k === "d" || k === "f" ? cur.lt || [t.id] : k === "c" && cur.log ? cur.log.tasks : [t.id];
        let okd = false; if (st.ok) { okd = $("msg-text").value.replace(/\r/g, "") === st.base; if (okd) $("msg-text").value = st.ok; }   // v3.21 통화에서 읽고 확인받은 글 그대로일 때만. 그사이 바뀌었으면 다시 물음
        for (let i = q.length - 1; i >= 0; i--) if (cover.includes(q[i].id)) q.splice(i, 1);
        const n = cover.length, what = `${nm} ${n}건`, text = $("msg-text").value.replace(/\r/g, "");
        const phone = /Android/i.test(navigator.userAgent || ""), offer = st.send === "none" && phone && text.trim() && !HOLD.test(text);   // 준 12/28: 만들기만 시켜도 끝에 "카톡 전송을 할까요?"까지
        if (st.send === "none" && !offer) {
          if (HOLD.test(text)) return bad(st, `${what}을 만들었습니다. 확인할 칸이 남아 있습니다${holds(text) ? `. 확인할 것은 ${holds(text)}입니다` : ""}. 창을 열어 두었습니다`);
          res = "make"; total += n; if (more || q.length) { await say(`${what}을 만들었습니다. 확인하고 창을 닫으면 다음으로 갑니다.`); await waitMsg(); } continue; }
        if (!text.trim() || HOLD.test(text)) return bad(st, `${what}을 만들었지만 확인할 칸이 남아 보내지 않았습니다${holds(text) ? `. 확인할 것은 ${holds(text)}입니다` : ""}. 창을 열어 두었습니다`);
        let send = st.send;
        if (st.ch && send === "sms" && phone) {   // 카톡인지 문자인지 말하지 않음
          const w = await ask(`${what}을 만들었습니다. 카톡방으로 보낼까요, 문자 앱으로 보낼까요?`, [{ label: "💬 카톡방", re: /카톡|톡방/ }, { label: "✉️ 문자 앱", re: /문자/ }], { pick: true, hint: '"카톡방" 또는 "문자 앱"' });
          if (w.i < 0) return bad(st, `${what}은 보내지 않았습니다. 창을 열어 두었습니다`); send = w.i === 0 ? "kakao" : "sms";
        }
        if (send === "kakao" || offer) {
          if (!phone) { msgCopy(); return bad(st, `${what}을 만들어 복사했습니다. 카톡 전송은 휴대폰에서만 됩니다`); }
          const a = okd && !st.re ? { i: 0 } : await ask(`${st.ok ? (okd ? "통화에서 확인한 글입니다. " : "통화 뒤에 업무 내용이 바뀌어 글을 새로 만들었습니다. ") : ""}${what}을 만들었습니다. ${kroomName()} 방에 보낼 글입니다. ${text}\n카톡 전송을 할까요?`, [{ label: "네, 전송" }, { label: "넣기만", re: /넣기만|넣어만|넣어두|붙여/ }], { shown: `💬 「${kroomName()}」 방\n\n${text}\n\n카톡 전송을 할까요?`, hint: '"네" · "넣기만" · "취소"' });
          if (a.i < 0 && offer && !run.stop) { res = res || "make"; total += n; if (more || q.length) closeMsgModal(); continue; }   // 만들기만 시킨 것이라 실패가 아님
          if (a.i < 0) return bad(st, `${what}은 보내지 않았습니다. 창을 열어 두었습니다`);
          if (msgCur !== cur || $("msg-text").value.replace(/\r/g, "") !== text) return bad(st, "글이 바뀌어 보내지 않았습니다. 다시 말씀해 주세요");
          if (cur.log) { cur.log.to = kroomName(); if (cur.toEdit) $("msg-to-in").value = kroomName(); }   // 기록에는 실제로 보낸 방 이름
          const v = await kakao(cur, text, what, a.i === 0, more || q.length > 0);
          if (v.res === "stay") return bad(st, `${what}을 보내지 못했습니다. 수집 앱이 1.33.0 이상인지 확인해 주세요`);
          if (v.res === "none") return bad(st, `${what}이 보내졌는지 확인하지 못했습니다. 카톡방을 봐 주세요`);
          if (v.res !== "sent" && v.res !== "pasted") return bad(st, `${what}: ${v.msg || "보내지 못했습니다"}`, true);
          total += n; res = res === "pasted" ? res : v.res; if (msgCur === cur) closeMsgModal();
        } else {
          const num = cur.smsTo && /^01[016789]\d{7,8}$/.test(cur.smsTo) ? cur.smsTo : "";
          await say(`${what}을 문자 앱으로 옮깁니다. 전송은 직접 눌러 주세요.`);
          if (run.stop) break;
          if (!await leaveOr("sms:" + num + "?body=" + encodeURIComponent(text), "브라우저가 막아 문자 앱으로 바로 넘어가지 못했습니다. 화면의 버튼을 한 번 눌러 주세요.", "💬 문자 앱 열기")) return bad(st, `${what}을 문자 앱으로 옮기지 못했습니다. 창을 열어 두었습니다`);
          await msgLogged("app"); await msgUse(true); while (document.hidden) await sleep(500);
          total += n; res = "sms"; if (msgCur === cur) closeMsgModal();
        }
      }
      if (run.stop) return total ? good(st, `${nm} ${total}건까지 했습니다`) : bad(st, `${nm}는 멈췄습니다`);
      return good(st, `${nm} ${total}건을 ${{ make: "만들었습니다", sent: "카톡 전송까지 마쳤습니다", pasted: "카톡방에 넣었습니다. 전송은 직접 눌러 주세요", sms: "문자 앱에 넣었습니다. 전송은 직접 눌러 주세요" }[res]}`, res === "sent" || res === "pasted");
    },
    async approve(st) {
      const p = pendingProposals.find(x => x.id === st.keys[0]); if (!p) return bad(st, "그 승인 카드를 찾지 못했습니다");
      goTask(p.id); const sum = `${p.rawVendor || (p.raw && p.raw.vendor) || ""} ${String(p.rawSummary || "").replace(/\s+/g, " ")}`.trim().slice(0, 160);
      if (p.target || splitRows(p) || (p.carIds && p.carIds.length) || (facNeeded(p) && !propFacValue(p))) return bad(st, "고를 것이 있는 카드라 열어 두었습니다. 화면에서 확인해 주세요");
      if ((await ask(`${sum}. ${p.date ? mdSay(p.date) + ". " : ""}등록할까요?`, [{ label: "등록" }])).i !== 0) return bad(st, "승인 카드는 등록하지 않았습니다");
      await approveProposal(p.id, "new", true); await Store.reload();   // v3.18 말로 확인했으니 연달아 눌림 검사 안 함
      return pendingProposals.some(x => x.id === p.id) ? bad(st, "등록하지 못했습니다. 카드를 확인해 주세요") : good(st, "승인 카드 1건을 등록했습니다");
    },
    async done(st) {
      let ts = st.keys.map(id => approvedTasks.find(x => x.id === id)).filter(x => x && !x.done); if (!ts.length) return bad(st, "완료할 업무가 없거나 이미 완료되어 있습니다");
      if (st.one && ts.length > 1) { const t = await choose(ts, "어느 업무를 완료할까요?"); if (!t) return bad(st, "완료로 표시하지 않았습니다"); ts = [t]; }
      const ship = ts.find(useShipCard); if (ship) { goTask(ship.id); return bad(st, "출고완료는 직접 눌러 주세요. 업무를 열어 두었습니다"); }
      if (!await dayOk(st, ts)) return bad(st, "완료로 표시하지 않았습니다");
      if ((await ask(`${ts.map(label).join(". ")}. ${ts.length}건을 완료로 표시할까요?`, [{ label: "완료" }])).i !== 0) return bad(st, "완료로 표시하지 않았습니다");
      for (const t of ts) await Store.setDone(t.id, true);
      return good(st, `업무 ${ts.length}건을 완료로 표시했습니다`);
    },
    async chat(st, more) {
      switchScreen("ai"); setAiSub("chat"); let text = st.text;
      const it = st.keys.length === 1 && /그거|그것|그\s*(?:건|업무)|방금|아까|좀\s*전/.test(text) && approvedTasks.find(x => x.id === st.keys[0]); if (it) text += ` (그 건: ${label(it)})`;   // AI 대화는 앞 음성 명령을 모름
      for (let n = 0; n < 4; n++) {
        const s = open(); opts([]); voiceUi("🤖 확인 카드를 만드는 중…", "🎙 " + text, "보통 5~20초");
        const b = await cloudChatSend("🎤 " + text); if (S === s) close(); if (run.stop) return bad(st, "여기서 멈췄습니다"); if (!b) return bad(st, "AI가 답하지 못했습니다");
        let id = b.id, items = Array.isArray(b.confirm) ? b.confirm : [];
        if (b.confirm_status === "후보" && items.length) {
          const r = await ask(`어느 건인지 골라 주세요. ${items.map((c, i) => `${i + 1}번, ${c.label || ""}`).join(". ")}`, items.map((c, i) => ({ label: `${i + 1}. ${c.label || ""}` })), { pick: true, shown: "어느 건인지 골라 주세요", hint: '번호 또는 "취소"' });
          if (r.i < 0) { try { await Store.dismissChat(id); } catch (e) {} return bad(st, "업무를 바꾸지 않았습니다"); }
          id = await Store.pickCandidate(id, r.i); items = [items[r.i].action || {}];
        } else if (b.confirm_status !== "대기" || !items.length) {
          const a = joinSay(ansLines(b.answer)); if (more && !/[?？]\s*$/.test(st.text) && !(b.drafts || []).length) return bad(st, a.slice(0, 200) || "바꿀 내용을 찾지 못했습니다");
          return good(st, (a.length > 300 ? a.slice(0, 300) + ". 나머지는 화면에 있습니다" : a || "답이 없습니다").replace(/[.。]\s*$/, ""), false, true);
        }
        const r = await ask(`${items.length}건 확인합니다. ${voiceItemsText(items)}. 저장할까요?`, [{ label: "저장" }], { shown: `${voiceItemsLines(items).join("\n")}\n저장할까요?`, fix: true, hint: '"네" 또는 "취소"' });
        if (r.fix) { text = r.fix; continue; }   // "아니 7시로" → 고친 카드로 다시
        if (r.i !== 0) { try { await Store.dismissChat(id); } catch (e) {} return bad(st, "저장하지 않았습니다"); }
        const had = new Set(approvedTasks.map(x => x.id)), c = await Store.confirmChat(id, []); await Store.reload();
        run.added = approvedTasks.filter(x => !had.has(x.id)).map(x => x.id);   // 뒤 단계 "그 업무로 문자"가 쓸 것
        return c ? good(st, `업무 ${c}건을 저장했습니다`) : bad(st, "저장하지 못했습니다");
      }
      return bad(st, "여러 번 고쳐 카드를 화면에 남겨 두었습니다");
    },
    async no(st) { return bad(st, st.text.replace(/[.。]\s*$/, "")); }
  };

  // ---- 바로가기 #cmd ----
  let link = location.hash === "#cmd"; if (link) takeLinkHash();
  window.addEventListener("hashchange", () => { if (location.hash !== "#cmd") return; if (linkFromPop()) return; takeLinkHash(); if (CLOUD() && cloudReady) start(); else link = true; });
  document.addEventListener("visibilitychange", () => { if (!document.hidden) setTimeout(() => kakaoLate(), 2500); });
  window.addEventListener("online", () => setTimeout(autoSend, 3000));
  ["cmd-err-n", "cmd-err-want"].forEach(id => $(id).addEventListener("input", errDraw));
  return { errOpen, errClose, errSend, errCopy, start, go, sendReady, stop, cancel, away, active: () => !!(run && !run.end), onReady() { setTimeout(sweep, 2000); if (link) { link = false; setTimeout(start, 300); } setTimeout(() => kakaoLate(), 1500); }, late: kakaoLate, _t: { logs, report, get run() { return run; }, YES, NO } };
})();
