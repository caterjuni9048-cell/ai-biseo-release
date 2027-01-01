/* v2.9 AI비서 컨트롤러(PC 작은 창, 준 12/31 A안): 주소 뒤에 ?pin=1 이면 오늘·내일 일정 한 줄씩 + 메모. 창을 앞·뒤에 두는 것은 tools/pc_pin/pin_window.ps1.
   일정은 읽기만 함(완료·고치기는 업무비서에서). 글은 모두 textContent로 넣음 */
(function () {
  "use strict";
  if (!/[?&]pin=1(&|$)/.test(location.search)) return;
  window.BISEO_PIN = true;   // 켜 두기만 하는 창: '앱을 봤다'로 세지 않고 하루 정리도 부르지 않음
  // 앞·뒤는 창 제목으로 pin_window.ps1에 알림. 뒤 = 제목 끝에 안 보이는 글자 하나
  const TITLE = "AI비서 컨트롤러", KEY = "biseo_pin_back";
  let back = false;
  try { back = localStorage.getItem(KEY) === "1"; } catch (e) {}
  const retitle = () => { document.title = back ? TITLE + "\u200B" : TITLE; };
  retitle();
  const css = document.createElement("style");
  css.textContent = "#pin-view{position:fixed;inset:0;z-index:190;overflow-y:auto;background:var(--surface);padding:8px 12px 16px;font-size:13.5px}"
    + "#pin-view .pin-top{display:flex;align-items:center;gap:8px;padding-bottom:7px;border-bottom:1px solid #8884}"
    + "#pin-view .pin-top b{font-size:16px}#pin-view .pin-sp{flex:1}"
    + "#pin-view .pin-badge{font-size:11px;font-weight:700;color:#b45309;background:#fef3c7;border-radius:9px;padding:2px 8px}#pin-view button.pin-badge{border:0;cursor:pointer;font-family:inherit}#pin-view .pin-more{margin-left:auto;padding:0 4px;align-self:center}"
    + "#pin-view .pin-ic{border:0;background:none;padding:4px;cursor:pointer;color:#9ca3af;display:flex;border-radius:6px}"
    + "#pin-view .pin-ic:hover{background:#8882}#pin-view .pin-ic[aria-pressed=true]{color:#1d4ed8}#pin-view .pin-ic[aria-pressed=true] svg{fill:currentColor}"
    + "#pin-view .pin-row{display:flex;gap:9px;align-items:baseline;padding:8px 0;border-bottom:1px solid #8882;cursor:pointer}"
    + "#pin-view .pin-row i{width:7px;height:7px;border-radius:4px;flex:none;align-self:center}"
    + "#pin-view .pin-tx{flex:1;min-width:0;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}#pin-view .pin-tx span{opacity:.65}"
    + "#pin-view .pin-row.open .pin-tx{white-space:pre-line;overflow-wrap:anywhere}"
    + "#pin-view .pin-done{opacity:.45;text-decoration:line-through}"
    + "#pin-view .pin-sec{font-size:12px;opacity:.55;padding:10px 0 2px}"
    + "#pin-view .pin-input{width:100%;box-sizing:border-box;margin-top:10px;border:0;border-radius:8px;background:#8881;color:inherit;font:inherit;padding:9px 10px;resize:none}"
    + "#pin-view .pin-memo{display:flex;gap:8px;align-items:flex-start;padding:7px 0;border-bottom:1px solid #8882}"
    + "#pin-view .pin-memo span{flex:1;min-width:0;white-space:pre-line;overflow-wrap:anywhere}"
    + "#toast{z-index:195 !important}";
  document.head.appendChild(css);
  const el = (tag, cls, text) => { const n = document.createElement(tag); if (cls) n.className = cls; if (text) n.textContent = text; return n; };
  const icon = (label, path, fn) => {
    const b = el("button", "pin-ic"); b.type = "button"; b.title = label; b.setAttribute("aria-label", label);
    b.innerHTML = `<svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="${path}"/></svg>`;   // 고정 글만
    b.addEventListener("click", fn); return b;
  };
  // 업무비서 열기: 이 창이 연 창 하나를 다시 씀. #p=<업무 id> = 그 건, #pending = 승인 대기(폰 알림과 같은 길)
  function goApp(hash) { const w = window.open("./" + (hash || ""), "biseo-main"); if (w) try { w.focus(); } catch (e) {} }
  const box = el("div"); box.id = "pin-view";
  const top = el("div", "pin-top"), date = el("b"), badges = el("span");
  const pin = icon("맨 앞에 두기", "M9 3h6l-1 6 4 4v2H6v-2l4-4zM12 15v6", () => { back = !back; try { localStorage.setItem(KEY, back ? "1" : "0"); } catch (e) {} retitle(); pinPaint(); });
  const open = icon("업무비서 열기", "M14 4h6v6M20 4l-9 9M18 14v6H4V6h6", () => goApp(""));
  const pinPaint = () => { pin.setAttribute("aria-pressed", back ? "false" : "true"); pin.title = back ? "뒤로 보낸 상태. 누르면 맨 앞" : "맨 앞 상태. 누르면 뒤로"; };
  pinPaint();
  top.append(date, badges, el("span", "pin-sp"), pin, open);
  const list = el("div"); list.id = "pin-list";
  const input = el("textarea", "pin-input"); input.rows = 1; input.maxLength = 2000; input.placeholder = "+ 메모 적고 Enter"; input.setAttribute("aria-label", "메모");
  const memoList = el("div"); memoList.id = "pin-memos";
  box.append(top, list, input, memoList);
  document.body.appendChild(box);

  // ---- 메모 ----
  const say = (m, a) => window.showToast && window.showToast(m, a);
  function put(id, v) {
    try { Store.memoPut(id, v); return true; }
    catch (e) { say("저장하지 못했습니다. 이 기기의 저장 공간을 확인해 주세요"); return false; }
    finally { memos(); }
  }
  input.addEventListener("keydown", e => {
    if (e.key !== "Enter" || e.shiftKey || e.isComposing) return;
    e.preventDefault();
    const t = input.value.trim(); if (!t || !CLOUD()) return;
    if (put(Date.now().toString(36) + Math.random().toString(36).slice(2, 6), { t, c: Date.now(), d: 0 })) input.value = "";
  });
  function memos() {
    memoList.textContent = "";
    if (!ready || !CLOUD()) return;
    Store.memos().filter(m => !m.d).sort((a, b) => b.c - a.c).forEach(m => {
      const v = { t: m.t, c: m.c, d: m.d };
      const done = icon("메모 완료", "M12 4a8 8 0 1 0 0 16a8 8 0 1 0 0-16z", () => { if (put(m.id, { ...v, d: Date.now() })) say("메모를 완료했습니다", { label: "되돌리기", ms: 7000, run: () => put(m.id, v) }); });
      const del = icon("메모 삭제", "M7 7l10 10M17 7L7 17", () => { if (put(m.id, null)) say("메모를 삭제했습니다", { label: "되돌리기", ms: 7000, run: () => put(m.id, v) }); });
      const r = el("div", "pin-memo"); r.append(done, el("span", "", m.t), del); memoList.append(r);
    });
  }

  // ---- 일정 ----
  const COLOR = { "출고": "#dc2626", "생산": "#2563eb", "입고": "#eab308", "배차": "#7c3aed", "기타": "#16a34a" };
  const opened = new Set();
  const flat = s => unesc(s).replace(/<br>/g, " ").replace(/\s+/g, " ").trim();
  function row(t) {
    const group = taskGK(t).group, name = unesc(t.vendor).trim(), head = (t.head || "").replace(/(관련|요청)$/, "");
    // 거래처·공장 이름만 되풀이하는 글은 뺌("주양상사 / 🏭 주양상사")
    const useful = s => flat(s).replace(/🏭\s*/g, "").split(name || "\u0000").join("").replace(/^[\s·,:/()-]+|[\s·,:/()-]+$/g, "") ? flat(s) : "";
    const text = useful(taskDetailText(t)) || useful(t.summary);
    const sub = [head || (text ? "" : group), text].filter(Boolean).join(" · ");
    const r = el("div", "pin-row" + (t.done ? " pin-done" : "") + (opened.has(t.id) ? " open" : ""));
    const dot = el("i"); dot.style.background = COLOR[group]; dot.title = group;
    const tx = el("div", "pin-tx"); tx.append(el("b", "", name), el("span", "", " " + sub));
    const more = el("button", "pin-ic pin-more", "▾"); more.type = "button"; more.title = "글 펼치기"; more.setAttribute("aria-label", "글 펼치기");
    more.addEventListener("click", e => { e.stopPropagation(); opened.has(t.id) ? opened.delete(t.id) : opened.add(t.id); r.classList.toggle("open"); });
    r.append(dot, tx, more); r.title = "업무비서에서 열기";
    r.addEventListener("click", () => goApp("#p=" + t.id));
    return r;
  }
  function day(ds, label) {
    const xs = approvedTasks.filter(t => t.date === ds && t.status !== "취소됨");
    const rows = sortWork(xs.filter(t => !t.done), taskGK).concat(sortWork(xs.filter(t => t.done), taskGK));
    if (label) list.append(el("div", "pin-sec", `${label} · ${rows.length ? rows.length + "건" : "없음"}`));
    else if (!rows.length) list.append(el("div", "pin-sec", "오늘 일정 없음"));
    rows.forEach(t => list.append(row(t)));
  }
  let ready = false;
  function paint() {
    const today = todayStr(), d = new Date(today + "T00:00:00");
    date.textContent = `${d.getMonth() + 1}/${d.getDate()} (${"일월화수목금토"[d.getDay()]})`;
    list.textContent = ""; badges.textContent = "";
    memos();
    if (!ready) { list.append(el("div", "pin-sec", "일정을 읽는 중입니다.")); return; }
    if (pendingProposals.length) {
      const b = el("button", "pin-badge", `승인 ${pendingProposals.length}`); b.type = "button"; b.title = "승인 대기 열기";
      b.addEventListener("click", () => goApp("#pending")); badges.append(b);
    }
    const late = lateTasks().length; if (late) badges.append(el("span", "pin-badge", `완료 확인 ${late}`));
    day(today);
    day(addDays(today, 1), "내일");
  }
  // 켜 둔 채 오래 두는 창: 실시간 알림이 끊겨도 5분마다 다시 읽음
  setInterval(() => { if (CLOUD() && navigator.onLine) { Store.reload(); Store.uiPull(true); } }, 300000);
  window.Pin = { paint, ready: () => { ready = true; paint(); } };
  paint();
})();
