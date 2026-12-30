/* v1.94.1 문자 창 [카톡방에 입력](준 12/30 "전송까지만 되고 내가 마지막은 누르겠다"): 「차량 오더 / E.T.C」 방 입력칸에 글을 넣는 데까지. 카톡 [전송]은 준이 누름
   지금은 공장 출고 문자만(msgCur.kroomSend). 폰 = 수집 앱(음성 명령과 같은 길), 컴퓨터 = 노트북 프로그램 biseo-kakao:(tools/kakao_pc). 주소로는 표 번호만 넘기고 글은 서버에서 한 번만 받아 감
   넣은 것만으로는 발송으로 남기지 않음. 준이 [발송 완료 처리]를 눌러야 불이 켜짐 */
const KSend = (() => {
  const KS = "biseo_ksend", HOLD = /확인 필요|야상\/당착 확인/, ua = navigator.userAgent || "", phone = /Android/i.test(ua), pc = !phone && /Windows NT/i.test(ua);
  const $ = id => document.getElementById(id), sleep = ms => new Promise(r => setTimeout(r, ms)), T = { hint: 8000, drop: 20000, ready: 170000, taken: 90000, poll: 1000 };
  let busy = null, line = "";   // busy = { c, id, st: make|ready|stuck|taken }
  const can = c => !!(c && c.kroomSend && CLOUD() && (phone || pc));
  const get = () => { try { return JSON.parse(localStorage.getItem(KS) || "null"); } catch (e) { return null; } };
  const set = v => { try { if (v) localStorage.setItem(KS, JSON.stringify(v)); else localStorage.removeItem(KS); } catch (e) {} };
  T.go = id => { location.href = phone ? `intent://kakao-send#Intent;scheme=biseo;package=${COLLECTOR_PKG};S.ticket=${id};end` : `biseo-kakao:${id}`; };
  /** 창을 열 때·상태가 바뀔 때 버튼과 안내 줄 */
  function row() {
    const c = msgCur, on = can(c), mine = !!busy && busy.c === c, b = $("msg-ksend");
    $("msg-ksend-row").style.display = on ? "" : "none"; $("msg-text").readOnly = mine;
    const m = $("msg-mark"), wait = on && !mine && !!c.ksIn; m.classList.toggle("btn-primary", wait); b.classList.toggle("btn-primary", !wait);
    m.textContent = wait ? "✅ 발송 완료 처리 (카톡 전송 후)" : "✅ 발송 완료 처리 (다른 곳에서 발송한 경우)";
    $("msg-note").textContent = on ? `[카톡방에 입력]을 누르면 위 글이 「${kroomName()}」 방 입력칸에 들어갑니다. 전송은 카톡에서 직접 눌러 주세요.` : "자동으로 보내지 않습니다. 받는 사람·내용을 확인하고 직접 보내 주세요.";
    if (!on) return;
    b.disabled = mine && busy.st !== "stuck"; b.textContent = !mine ? "💬 카톡방에 입력" : busy.st === "stuck" ? "💬 카톡 다시 열기" : "카톡방에 입력 중…";
    const s = $("msg-ksend-st"); s.textContent = mine || c.ksLine ? (mine ? line : c.ksLine) : ""; s.style.display = s.textContent ? "" : "none"; s.style.color = !mine && c.ksLine && !c.ksIn ? "#b91c1c" : "#1e293b"; s.style.fontWeight = "600";
  }
  function say(t) { line = t; row(); }
  const logged = c => !!c.log && !c.toEdit && c.log.tasks.some(id => { const t = shipTaskById(id); return !!t && msgLog(t, c.log.kind).n > 0; });
  async function send() {
    const c = msgCur; if (!can(c)) return;
    const text = $("msg-text").value.replace(/\r/g, ""), room = kroomName();
    if (busy) { if (busy.c === c && busy.st === "stuck") { busy.st = "ready"; busy.t0 = Date.now(); say("카톡을 다시 여는 중입니다"); T.go(busy.id); } else showToast("앞의 글을 카톡방에 넣는 중입니다. 끝난 뒤 눌러 주세요"); return; }
    if (HOLD.test(text)) { if (/야상\/당착 확인/.test(text)) { msgEmpty(true); return; } if (!fillSync(c)) showToast("(확인 필요)가 남아 있어 넣지 않았습니다. 글에서 채운 뒤 눌러 주세요", { ms: 5000 }); return; }
    if (msgEmpty(true)) return;
    if (text.length > 2000) { showToast("글이 2000자를 넘어 넣을 수 없습니다"); return; }
    if (!navigator.onLine) { showToast("인터넷 연결이 필요합니다"); return; }
    if ((c.sent || logged(c)) && c.ksOk !== text) { c.ksOk = text; showToast("이미 보낸 기록이 있는 문자입니다. 그래도 넣으려면 한 번 더 눌러 주세요", { ms: 6000 }); return; }
    const me = busy = { c, id: "", st: "make", t0: Date.now() }; c.ksLine = ""; c.ksIn = false; say("카톡방에 넣을 준비를 하는 중입니다");
    try { navigator.clipboard.writeText(text).catch(() => {}); } catch (e) {}
    let v = null;
    try {
      const p = get(); if (p && p.id && p.btn) await Store.kakaoCancel(p.id); else if (p) await Cmd.late(true);   // 앞에서 끝을 못 본 표는 거둠. 이미 넣었으면 카톡 쪽이 입력칸에 글이 있는 것을 보고 겹쳐 넣지 않음
      const n = c.log ? c.log.tasks.length : (c.lt || []).length || 1;
      me.id = await Store.kakaoTicket({ text, room, what: `${c.log ? MSG_KIND[c.log.kind][1] : "문자"} ${n}건`, send: false, more: false });
      set({ id: me.id, at: Date.now(), btn: 1 });
      me.st = "ready"; me.t0 = Date.now(); say(phone ? "카톡으로 넘어갑니다. 끝날 때까지 화면을 그대로 두세요" : "컴퓨터 카톡방에 넣는 중입니다. '열기'를 묻는 창이 뜨면 [열기]를 눌러 주세요");
      T.go(me.id);
    } catch (e) { busy = null; c.ksLine = `카톡방에 넣지 못했습니다. ${e.message || ""}`.trim(); row(); showToast(c.ksLine, { ms: 6000 }); return; }
    const first = Date.now(); let res = "";
    while (!res) {
      await sleep(T.poll);
      try { v = await Store.kakaoState(me.id); } catch (e) { if (Date.now() - first > T.ready + T.taken) res = "none"; continue; }
      const age = Date.now() - me.t0;
      if (v && v.st === "done") res = v.res || "none";
      else if (v && v.st === "taken") { if (me.st !== "taken") { me.st = "taken"; me.t0 = Date.now(); say("카톡방에 글을 넣는 중입니다"); } else if (age > T.taken && (!document.hidden || age > T.taken * 3)) res = "none"; }
      else if (document.hidden) continue;
      else if (!v || Date.now() - first > T.ready || (msgCur !== c && age > T.drop)) { let off = false; try { off = await Store.kakaoCancel(me.id); } catch (e) {} if (off || !v) res = "cancel"; }
      else if (me.st === "ready" && age > T.hint) { me.st = "stuck"; say(phone ? "카톡으로 넘어가지 못했습니다. 아래 버튼을 한 번 더 눌러 주세요 (수집 앱 1.33.0 이상)" : "컴퓨터 카톡 입력 프로그램이 열리지 않았습니다. '열기'를 묻는 창이 있으면 [열기]를 누르고, 없으면 아래 버튼을 다시 눌러 주세요"); }
    }
    busy = null; if (res !== "none") set(null);
    const here = msgCur === c, ok = res === "pasted";
    if (ok) {
      c.ksIn = true; if (c.log) { c.log.to = room.slice(0, 40); if (here && c.toEdit) $("msg-to-in").value = c.log.to; }   // 기록에는 실제로 넣은 방 이름
      if (here) msgUse(false);
    }
    c.ksLine = ok ? `「${room}」 방에 글을 넣었습니다. 카톡에서 [전송]을 누른 뒤 업무비서에서 [발송 완료 처리]를 눌러 주세요`
      : res === "cancel" ? "카톡방에 넣지 않았습니다. 카톡 입력이 시작되지 않았습니다"
      : res === "fail" ? `카톡방에 넣지 못했습니다. ${(v && v.msg) || ""}`.trim() : "글이 들어갔는지 확인하지 못했습니다. 카톡방을 봐 주세요";
    row(); showToast(ok && !here ? `「${room}」 방에 글을 넣었습니다. 카톡에서 [전송]을 누른 뒤 공장출고문자에서 [발송 완료 처리]를 눌러 주세요` : c.ksLine, { ms: 7000 });
  }
  return { send, row, can, busy: () => !!busy, _t: T };
})();
