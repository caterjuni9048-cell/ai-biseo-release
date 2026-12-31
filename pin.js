/* v2.6 PC 일정·메모 창: 주소 뒤에 ?pin=1 이면 오늘·내일 일정과 빠른 메모만 보임. 창을 맨 앞에 두는 것은 tools/pc_pin/pin_window.ps1.
   일정은 읽기만 함(완료·고치기는 업무비서에서). 글은 모두 textContent로 넣음 */
(function () {
  "use strict";
  if (!/[?&]pin=1(&|$)/.test(location.search)) return;
  window.BISEO_PIN = true;   // 켜 두기만 하는 창: '앱을 봤다'로 세지 않고 하루 정리도 부르지 않음
  // 맨 앞·뒤로: 창 제목으로 pin_window.ps1에 알림. ' · 뒤 n'의 n이 바뀌면 그때 한 번 뒤로 보냄
  const TITLE = "업무비서 일정·메모", KEY = "biseo_pin_back";
  let back = false, backN = 0;
  try { back = localStorage.getItem(KEY) === "1"; } catch (e) {}
  if (back) backN = 1;
  const retitle = () => { document.title = back ? `${TITLE} · 뒤 ${backN}` : TITLE; };
  retitle();
  const css = document.createElement("style");
  css.textContent = "#pin-view{position:fixed;inset:0;z-index:190;overflow-y:auto;background:var(--bg);padding:10px 10px 24px;font-size:14px}"
    + "#pin-view .pin-top{display:flex;justify-content:space-between;align-items:center;gap:8px;margin-bottom:8px}"
    + "#pin-view .pin-top b{font-size:17px}#pin-view .pin-note{margin:0 0 8px;font-weight:700;color:#b45309}"
    + "#pin-view .pin-day{margin:12px 0 4px;font-weight:800}"
    + "#pin-view .pin-row{background:var(--surface);border-radius:10px;padding:7px 9px;margin-bottom:5px}"
    + "#pin-view .pin-row .pin-tx{white-space:pre-line;overflow-wrap:anywhere}"
    + "#pin-view .pin-done{opacity:.55;text-decoration:line-through}"
    + "#pin-view .pin-z{display:flex;gap:6px;margin-bottom:8px}#pin-view .pin-z button{flex:1}"
    + "#pin-view #home-memo{margin-top:12px}#toast{z-index:195 !important}";
  document.head.appendChild(css);
  const el = (tag, cls, text) => { const n = document.createElement(tag); if (cls) n.className = cls; if (text) n.textContent = text; return n; };
  const box = el("div"); box.id = "pin-view";
  const top = el("div", "pin-top"), date = el("b"), open = el("button", "btn btn-sm btn-primary", "업무비서 열기");
  open.type = "button"; open.addEventListener("click", () => window.open("./", "_blank"));
  top.append(date, open);
  const z = el("div", "pin-z"), zf = el("button", "", "맨 앞"), zb = el("button", "", "뒤로");
  zf.type = zb.type = "button"; z.append(zf, zb);
  const zpaint = () => [[zf, !back], [zb, back]].forEach(([b, on]) => { b.className = "btn btn-sm" + (on ? " btn-primary" : ""); b.setAttribute("aria-pressed", on ? "true" : "false"); });
  const zset = v => { back = v; if (v) backN++; try { localStorage.setItem(KEY, v ? "1" : "0"); } catch (e) {} retitle(); zpaint(); };
  zf.addEventListener("click", () => zset(false)); zb.addEventListener("click", () => zset(true)); zpaint();
  const list = el("div"); list.id = "pin-list";
  box.append(top, z, list);
  const memo = document.getElementById("home-memo"); if (memo) box.append(memo);
  document.body.appendChild(box);

  function row(t) {
    const r = el("div", "pin-row" + (t.done ? " pin-done" : ""));
    r.append(el("b", "", `${WG_ICON[taskGK(t).group]} ${unesc(t.vendor)}${coHd(t)}`), el("div", "pin-tx", unesc(taskDetailText(t) || t.summary).replace(/<br>/g, "\n")));
    return r;
  }
  function day(name, ds) {
    const xs = approvedTasks.filter(t => t.date === ds && t.status !== "취소됨");
    const todo = sortWork(xs.filter(t => !t.done), taskGK), done = sortWork(xs.filter(t => t.done), taskGK);
    list.append(el("div", "pin-day", `${name} ${dayLabel(ds)} · ${todo.length}건${done.length ? ` (완료 ${done.length}건)` : ""}`));
    if (!xs.length) list.append(el("div", "muted", "일정이 없습니다."));
    todo.concat(done).forEach(t => list.append(row(t)));
  }
  let ready = false;
  function paint() {
    const today = todayStr();
    date.textContent = dayLabel(today);
    list.textContent = "";
    if (!ready) { list.append(el("div", "muted", "일정을 읽는 중입니다.")); return; }
    if (pendingProposals.length) list.append(el("div", "pin-note", `승인 대기 ${pendingProposals.length}건`));
    const late = lateTasks().length; if (late) list.append(el("div", "pin-note", `날짜 지난 안 끝난 업무 ${late}건`));
    day("오늘", today);
    day("내일", addDays(today, 1));
  }
  // 켜 둔 채 오래 두는 창: 실시간 알림이 끊겨도 5분마다 다시 읽음
  setInterval(() => { if (CLOUD() && navigator.onLine) { Store.reload(); Store.uiPull(true); } }, 300000);
  window.Pin = { paint, ready: () => { ready = true; paint(); } };
  paint();
})();
