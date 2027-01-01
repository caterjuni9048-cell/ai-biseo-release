/* v3.5 공장 문자 창에서 출고증도(준 1/1 "출고증과 문자를 … 실제 엑셀파일도 … 팩스 보내기까지"): 위는 출고증, 아래는 공장 문자
   출고증은 장부앱 화면(?slip=업무 번호)을 창 안에 그대로 띄움 → PDF·그림·엑셀·팩스와 보낸 기록, 회사별 폴더 저장이 장부앱과 똑같이 감
   보냈는지는 장부앱 기록을 읽음(slip_task_states). 못 읽으면 아무 표시도 안 함. 언제까지 보낼지는 업무비서 출고일 기준 */
const BiseoSlip = (() => {
  const T = { base: LED_APP, wait: 25000 }, $ = id => document.getElementById(id);
  let ST = {}, PH = {}, ok = false, want = "", view = "", seq = 0, cur = null, frame = null, timer = 0;   // ST 업무 id → {s, at} · cur {c, ids, open}
  const WORD = { "안 보냄": "출고증 미발송", "받아 둠": "출고증 미발송 (파일만 받음)", "바뀜": "출고증 내용 바뀜 · 다시 보내기", "업무 바뀜": "출고증 확인 필요 · 업무 내용 바뀜" };
  const of = t => (ST[t.id] || {}).s || "", need = t => !t.done && !!WORD[of(t)];
  function word(t) {
    const x = ST[t.id]; if (!x) return "";
    if (x.s !== "보냄") return WORD[x.s] || "";
    const p = kstParts(x.at); return p ? `출고증 ${p.day === TODAY ? p.hm : p.md} 발송` : "출고증 발송";
  }
  /** 출고 업무(끝난 것은 최근 14일)의 출고증 상태. 바뀐 것이 있을 때만 다시 그림 */
  async function load() {
    const from = addDaysW(TODAY, -14), ids = approvedTasks.filter(t => useShipCard(t) && (!t.done || t.date >= from)).sort((a, b) => !!a.done - !!b.done || (a.date < b.date ? 1 : -1)).slice(0, 300).map(t => t.id), n = ++seq; if (!ids.length) { ST = {}; return; }
    let rows; try { rows = await Store.slipStates(ids); } catch (e) { return; }
    if (n !== seq || !Array.isArray(rows)) return;
    const now = {}; rows.forEach(r => { now[r.task_id] = { s: String(r.state || ""), at: r.sent_at || "" }; });
    let ph = PH; try { const r = await Store.photoStates(ids); ph = {}; r.forEach(x => { (ph[x.task_id] = ph[x.task_id] || []).push(x.key); }); } catch (e) {}
    if (n !== seq) return;
    if (!ok || JSON.stringify(now) !== JSON.stringify(ST) || JSON.stringify(ph) !== JSON.stringify(PH)) { ok = true; ST = now; PH = ph; redraw(); }
  }
  function redraw() { try { renderWorkList(); renderHome(); } catch (e) {} if (cur) rows(); }
  /** 확인 불 줄의 [출고증] 칸: [상태, 작은 글]. 보낸 뒤에도 늘 눌러서 다시 보낼 수 있음 */
  function lamp(t) {
    const s = of(t); if (s === "보냄" && !t.done && photoLeft(t)) return ["wait", "사진 남음"]; if (s === "보냄") { const p = kstParts(ST[t.id].at); return ["on", p ? `${p.day === TODAY ? p.hm : p.md} 발송` : "발송"]; }
    if (!WORD[s]) return ["off", s === "전부터" ? "기록 없음" : ok ? "장부앱 확인" : "확인 전"];
    return t.done ? ["off", "미발송"] : s === "바뀜" ? ["wait", "다시 발송 필요"] : s === "업무 바뀜" ? ["wait", "확인 필요"] : ["go", "미발송"];
  }
  const photoLeft = t => BiseoBucket.itemsOf([t.id]).some(it => !(PH[t.id] || []).includes(BiseoBucket.sendKey(it)));
  function photoDone(id, keys) { PH[id] = [...new Set([...(PH[id] || []), ...keys])]; seq++; redraw(); }
  /** 접힌 카드: 출고일이 됐는데 안 보낸 것만 */
  const alert = t => need(t) && t.date <= TODAY ? (of(t) === "안 보냄" || of(t) === "받아 둠" ? "출고증 미발송" : "출고증 확인") : "";
  function go(id) { const t = shipTaskById(id); if (!t) return; want = id; view = "slip"; try { openKindMsg(id, "f", msgLog(t, "f").n > 0); } finally { want = ""; view = ""; } if (cur && cur.ids.includes(id)) open(id); }   // want: 완료해서 공장 글 묶음에서 빠진 건도 출고증은 열림
  // ---- 문자 창 위 칸 ----
  function show(c) {
    const el = $("msg-slip"), ids = c && c.lk === "f" && CLOUD() ? [...new Set(view === "slip" ? [want] : [...(want ? [want] : []), ...(c.lt || [])])].filter(id => shipTaskById(id)) : [];
    if (!ids.length) { drop(); el.style.display = "none"; return; }
    if (!cur || cur.ids.join() !== ids.join()) { drop(); cur = { ids, open: "", last: "" }; }   // 야상·당착을 고쳐 글만 다시 만들 때는 그대로
    el.style.display = ""; rows();
    const first = ids.find(id => need(shipTaskById(id))); if (!cur.seen) { cur.seen = true; if (ids.length === 1 && first) open(first); }
  }
  function rows() {
    const el = $("msg-slip-rows"); el.textContent = "";
    cur.ids.forEach(id => {
      const t = shipTaskById(id); if (!t) return; const d = t.rawDetails || {}, on = cur.open === id, r = document.createElement("div"), s = document.createElement("span"), b = document.createElement("button"), w = word(t);
      r.className = "slip-one" + (of(t) === "보냄" ? " ok" : ""); s.innerHTML = "<b></b><small></small>";
      s.firstChild.textContent = [t.rawVendor || d.company, d.product || "출고"].filter(x => x && x !== "미확인").join(" · "); s.lastChild.textContent = w || "장부앱에서 확인";
      b.type = "button"; b.className = "btn btn-sm" + (!on && need(t) ? " btn-primary" : ""); b.textContent = on ? "접기" : of(t) === "보냄" ? "수정 · 다시 보내기" : "출고증 보내기"; b.setAttribute("aria-expanded", String(on));
      b.onclick = () => on ? close() : open(id); r.append(s, b); el.append(r);
    });
  }
  function open(id) {
    if (!cur || cur.open === id) return; stop(); cur.open = id; rows();
    const v = $("msg-slip-view"), url = T.base + "?slip=" + encodeURIComponent(id), a = document.createElement("a"), p = document.createElement("div");
    frame = document.createElement("iframe"); frame.title = "출고증"; frame.allow = "web-share; clipboard-write; clipboard-read"; frame.src = url; frame.style.height = "160px";
    p.className = "muted"; p.id = "msg-slip-note"; p.textContent = "출고증을 여는 중입니다…";
    a.href = url; a.target = "_blank"; a.rel = "noopener"; a.className = "slip-out"; a.textContent = "새 창에서 열기"; v.append(p, frame, a); v.style.display = ""; box(true);
    timer = setTimeout(() => { p.textContent = "출고증이 안 열립니다. 아래 [새 창에서 열기]를 눌러 주세요"; }, T.wait);
  }
  const box = on => document.querySelector("#msg-modal .modal-box").classList.toggle("slip-open", on);
  function stop() { clearTimeout(timer); if (frame) frame.remove(); frame = null; box(false); const v = $("msg-slip-view"); v.textContent = ""; v.style.display = "none"; }
  function close() { stop(); if (cur) { cur.open = ""; rows(); } }
  function drop() { stop(); if (cur) { cur = null; if (CLOUD()) load(); } }   // 창을 닫으면 상태를 한 번 더 읽음
  window.addEventListener("message", e => {
    if (!frame || e.source !== frame.contentWindow || e.origin !== new URL(T.base, location.href).origin) return;
    const d = e.data; if (!d || d.ledgerSlip !== cur.open) return;
    if (Number.isFinite(d.h)) { clearTimeout(timer); const p = $("msg-slip-note"); if (p) p.remove(); frame.style.height = Math.min(Math.max(d.h, 80), 6000) + "px"; }
    if (typeof d.state === "string" && d.state !== of({ id: cur.open })) { seq++; ST[cur.open] = { s: d.state, at: d.state === "보냄" ? new Date().toISOString() : "" }; redraw(); }
  });
  return { photoDone, wanted: () => want, view: () => view || "fac", load, state: of, lamp, alert, go, show, drop, _t: T, _st: o => { ST = o; } };
})();
