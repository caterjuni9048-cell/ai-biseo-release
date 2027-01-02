/* v1.76 홈: 🤝 챙길 약속(통화·문자에서 하기로 한 말) · 🏭 재고와 나갈 것. 글은 모두 textContent로 넣음 */
(function () {
  "use strict";
  let rows = [], board = null, rowsAt = 0, boardAt = 0, busyRows = false, busyBoard = false, again = false, finding = false, boardErr = "", pend = null;
  let open = false, showDone = false, all = {}, why = {}, act = {};
  let shut = false;   // v2.0.3 챙길 약속 접기(준 12/31). 이 기기에 기억
  try { open = localStorage.getItem("biseo_board_open") === "1"; shut = localStorage.getItem("biseo_follow_shut") === "1"; } catch (e) {}
  const $ = id => document.getElementById(id), day = n => new Date(Date.now() + 9 * 3600000 + (n || 0) * 86400000).toISOString().slice(0, 10);
  const md = d => { const x = new Date(d + "T00:00:00Z"); return `${x.getUTCMonth() + 1}/${x.getUTCDate()}(${"일월화수목금토"[x.getUTCDay()]})`; };
  const at = s => { const k = new Date(Date.parse(s) + 9 * 3600000).toISOString(); return `${md(k.slice(0, 10))} ${k.slice(11, 16)}`; };
  const SRC = { call: "통화", kakao: "카톡", sms: "문자" };
  function el(tag, cls, text, kids) { const n = document.createElement(tag); if (cls) n.className = cls; if (text !== undefined && text !== null) n.textContent = text; (kids || []).forEach(k => k && n.appendChild(k)); return n; }
  function btn(text, cls, fn, label) { const b = el("button", "btn btn-sm" + (cls ? " " + cls : ""), text); b.type = "button"; if (label) b.setAttribute("aria-label", label); b.addEventListener("click", fn); return b; }
  const say = m => window.showToast && window.showToast(m);
  const live = r => r.state === "open" && (r.due ? r.due >= day(-7) : r.said_at.slice(0, 10) >= day(-14));
  const byDue = (a, b) => (a.due || "9999") < (b.due || "9999") ? -1 : (a.due || "9999") > (b.due || "9999") ? 1 : Date.parse(b.said_at) - Date.parse(a.said_at);
  const due = r => r.due ? (r.due < day() ? `${md(r.due)} 지남` : r.due === day() ? "오늘까지" : r.due === day(1) ? `내일 ${md(r.due)}까지` : `${md(r.due)}까지`) : r.due_text ? `"${r.due_text}"` : "날짜 말 없음";

  async function set(r, state, msg) {
    if (act[r.id]) return; act[r.id] = true; paint();
    try { await Store.followSet(r.id, state); r.state = state; r.closed_at = state === "open" ? null : new Date().toISOString(); r.closed_how = state === "open" ? null : "me"; window.showToast && window.showToast(msg, state === "open" ? undefined : { label: "되돌리기", ms: 7000, run: () => set(r, "open", "되돌렸습니다") }); if (r.kind === "need") loadBoard(true); }
    catch (e) { say("저장하지 못했습니다. 인터넷 연결을 확인해 주세요"); }
    finally { delete act[r.id]; paint(); }
  }
  function toTask(r) {   // AI 대화 확인 카드로 이어짐. 저장은 준이 [등록]을 눌러야 됨
    const when = r.due && r.due >= day() ? md(r.due) : "오늘", c = r.kind === "them" ? `${r.who}에게 받을 것: ${r.what}` : `${r.what}${r.what.includes(r.who) ? "" : ` (${r.who})`}`;
    pend = { id: r.id, at: Date.now() };
    switchScreen("ai"); setAiSub("chat"); $("chat-input").value = `${when} 업무로 추가해: ${c}`.slice(0, 480); handleChatSend();
  }
  /** 대화의 확인 카드가 등록되면 그 약속을 챙긴 것으로 */
  function registered() { const p = pend; pend = null; if (!p || Date.now() - p.at > 600000) return; const r = rows.find(x => x.id === p.id); if (r && r.state === "open") set(r, "done", "약속을 업무로 등록했습니다"); }

  function rowEl(r) {
    const late = r.due && r.due < day(), now = r.due === day(), box = el("div", "kp-row" + (late ? " late" : now ? " now" : ""));
    const top = el("button", "kp-what", r.what); top.type = "button"; top.setAttribute("aria-expanded", why[r.id] ? "true" : "false"); top.addEventListener("click", () => { why[r.id] = !why[r.id]; paint(); });
    box.append(top, el("div", "kp-sub", "", [el("b", "", due(r)), document.createTextNode(` · ${r.who}`)]));
    if (why[r.id]) box.append(el("div", "kp-why", `${at(r.said_at)} ${SRC[r.src] || "연락"}: "${r.quote}"`));
    const b = el("div", "kp-btns", "", [btn("완료", "btn-primary", () => set(r, "done", "완료 처리했습니다")), btn("업무 등록", "", () => toTask(r)), btn("제외", "", () => set(r, "gone", "제외했습니다"))]);
    if (act[r.id]) b.querySelectorAll("button").forEach(x => x.disabled = true);
    box.append(b); return box;
  }
  function group(title, k, xs) {
    if (!xs.length) return null; const n = all[k] ? xs.length : 3, g = el("div", "kp-group", "", [el("h4", "", `${title} ${xs.length}`)]);
    xs.slice(0, n).forEach(r => g.append(rowEl(r))); if (xs.length > 3) g.append(btn(all[k] ? "접기" : `${xs.length - 3}개 더 보기`, "kp-more", () => { all[k] = !all[k]; paint(); })); return g;
  }
  function paintKeep() {
    const box = $("home-follow"); if (!box) return; const up = window.Care ? Care.ids() : new Set(), xs = rows.filter(r => r.kind !== "need" && !(r.state === "open" && up.has(r.id))), me = xs.filter(r => r.kind === "me" && live(r)).sort(byDue), them = xs.filter(r => r.kind === "them" && live(r)).sort(byDue);
    const done = xs.filter(r => r.state === "done" && r.closed_at && Date.parse(r.closed_at) > Date.now() - 3 * 86400000).sort((a, b) => Date.parse(b.closed_at) - Date.parse(a.closed_at));
    box.style.display = rowsAt ? "" : "none"; if (!rowsAt) return; box.textContent = "";
    const seek = btn(finding ? "찾는 중…" : "약속 찾기", "", find); seek.disabled = finding;
    const fold = btn(shut ? "펼치기" : "접기", "btn-primary kp-fold", () => { shut = !shut; try { localStorage.setItem("biseo_follow_shut", shut ? "1" : "0"); } catch (e) {} paint(); $("home-follow").querySelector(".kp-fold").focus({ preventScroll: true }); }); fold.setAttribute("aria-expanded", shut ? "false" : "true");
    box.append(el("div", "dg-top", "", [el("b", "", "🤝 챙길 약속"), seek, fold]));
    if (shut) {
      const late = me.concat(them).filter(r => r.due && r.due < day()).length, today = me.concat(them).filter(r => r.due === day()).length;
      box.append(el("div", "kp-sub", [me.length ? `처리할 약속 ${me.length}` : "", them.length ? `받을 약속 ${them.length}` : "", today ? `오늘까지 ${today}` : "", late ? `지난 것 ${late}` : ""].filter(Boolean).join(" · ") || "챙길 약속이 없습니다.")); return;
    }
    if (!me.length && !them.length) box.append(el("div", "muted", "챙길 약속이 없습니다. 통화·문자에서 하기로 한 말이 있으면 여기에 모읍니다."));
    [group("처리할 약속", "me", me), group("받을 약속", "them", them)].forEach(g => g && box.append(g));
    if (done.length) {
      box.append(btn(showDone ? "완료 접기" : `완료 ${done.length}건 보기`, "kp-more", () => { showDone = !showDone; paint(); }));
      if (showDone) done.forEach(r => box.append(el("div", "kp-done", "", [el("span", "", `✓ ${r.what} · ${r.who}${r.closed_how === "ai" ? " (연락을 보고 비서가 완료 처리)" : r.closed_how === "replace" ? " (뒤에 말이 바뀜)" : ""}`), btn("되돌리기", "", () => set(r, "open", "되돌렸습니다"))])));
    }
  }
  const T = n => n === null || n === undefined ? "?" : String(Math.round(n * 10) / 10);
  /** 홈 [재고] 버튼: 부족 건수와 재고판 열기(준 12/31). 건수는 재고판의 부족 계산 그대로 */
  let goBoard = false;
  function paintTile() {
    const s = $("home-stock-sub"); if (!s) return; const n = board ? board.rows.filter(r => r.short).length : 0;
    s.textContent = board ? (n ? `부족 ${n}건` : "부족 없음") : boardErr ? "확인 필요" : "확인 중"; s.style.color = n ? "var(--warn)" : "";
    if (goBoard && (board || boardErr) && $("screen-home").classList.contains("active")) { goBoard = false; $("home-stock").scrollIntoView({ behavior: "smooth", block: "start" }); }
  }
  function openBoard() {
    open = true; try { localStorage.setItem("biseo_board_open", "1"); } catch (e) {}
    goBoard = true; paintBoard(); if (!board) { say("재고를 읽는 중입니다"); loadBoard(true); }
  }
  function paintBoard() { drawBoard(); paintTile(); }
  function drawBoard() {
    const box = $("home-stock"); if (!box) return; box.style.display = board || boardErr ? "" : "none"; if (!board && !boardErr) return; box.textContent = "";
    const top = el("div", "dg-top", "", [el("b", "", "🏭 재고와 나갈 것")]); box.append(top);
    if (!board) { box.append(el("div", "muted", boardErr), btn("새로고침", "", () => loadBoard(true))); return; }
    const use = board.rows.filter(r => r.tons || r.plt || r.outs.length || r.ins.length || (r.gone || []).length || r.short || r.book), rest = board.rows.length - use.length, sh = use.filter(r => r.short), heard = board.needs.length + board.other.length;
    top.append(btn(open ? "접기" : "펼치기", "btn-primary", () => { open = !open; try { localStorage.setItem("biseo_board_open", open ? "1" : "0"); } catch (e) {} paint(); }));
    box.append(el("div", sh.length ? "kp-short" : "dg-greet", sh.length ? `부족 ${sh.length}가지: ${sh.slice(0, 4).map(r => `${r.factory} ${r.product} ${T(r.short.need)}톤(${md(r.short.before)} 출고)`).join(", ")}` : "등록된 14일 출고에 모자라는 제품이 없습니다."));
    if (boardErr) box.append(el("div", "muted", boardErr));
    if (!open) { if (heard) box.append(el("div", "kp-sub", `통화로 들은 앞으로 필요한 양 ${heard}가지가 있습니다.`)); return; }
    // v1.87 공장 → 회사 → 품목. 공장·회사 줄에 합계
    const uniq = xs => [...new Set(xs)].sort((x, y) => (x ? 0 : 1) - (y ? 0 : 1) || x.localeCompare(y, "ko")), add = xs => xs.reduce((n, x) => n + x.tons, 0);
    const total = xs => { const k = xs.filter(r => r.tons !== null), t = k.reduce((n, r) => n + r.tons, 0), o = k.reduce((n, r) => n + add(r.outs) + add(r.gone || []), 0), i = k.reduce((n, r) => n + add(r.ins), 0); return { t, o, left: t - o + i, more: k.length < xs.length ? "+" : "" }; };
    uniq(use.map(r => r.factory)).forEach(f => {
      const fx = use.filter(r => r.factory === f), ft = total(fx), tb = el("table", "kp-tb kp-tree"), hd = el("tr"); ["품목", "재고", "나갈 것", "남음"].forEach(h => hd.append(el("th", "", h))); tb.append(el("thead", "", null, [hd]));
      uniq(fx.map(r => r.company || "")).forEach(c => {
        const xs = fx.filter(r => (r.company || "") === c), ct = total(xs), bd = el("tbody"), name = el("th", "", `${c || "회사 미확인"} ${xs.length}`); name.scope = "rowgroup"; tb.append(bd);
        bd.append(el("tr", "co", null, [name, el("td", "", T(ct.t) + ct.more), el("td", "", ct.o ? T(ct.o) : "-"), el("td", "", T(ct.left) + ct.more)]));
        xs.forEach(r => {
          const gone = r.gone || [], tr = el("tr", r.short ? "bad" : ""), p = el("td", "", r.product), out = el("td", "", r.outs.length + gone.length ? T(add(r.outs) + add(gone)) : "-");
          if (r.ins.length) p.append(el("small", "", `생산 예정 ${T(add(r.ins))}톤`)); r.notes.slice(0, 2).forEach(n => p.append(el("small", "", n)));
          if (r.src === "문자") p.append(el("small", "", `공장 글 ${md(r.as_of)}${r.book === null || r.book === undefined ? "" : ` · 장부는 ${T(r.book)}톤`}`)); else if (r.src === "직접") p.append(el("small", "", `직접 입력 ${md(r.as_of)}${r.book === null || r.book === undefined ? "" : ` · 장부는 ${T(r.book)}톤`}`));
          gone.slice(0, 3).forEach(x => out.append(el("small", "gone", `${md(x.d)} ${T(x.tons)} 출고됨, ${r.src === "장부" ? "장부" : "재고"} 미반영`))); if (gone.length > 3) out.append(el("small", "gone", `출고됨 외 ${gone.length - 3}건`));
          r.outs.slice(0, 3).forEach(x => out.append(el("small", "", `${md(x.d)} ${T(x.tons)}`))); if (r.outs.length > 3) out.append(el("small", "", `외 ${r.outs.length - 3}건`));
          tr.append(p, el("td", "", r.tons === null ? `${r.plt === null ? "?" : T(r.plt)}PLT` : T(r.tons)), out, el("td", "", r.short ? `${T(r.short.need)} 부족` : r.tons === null ? "?" : T(r.left))); bd.append(tr);
        });
      });
      const bk = uniq(fx.filter(r => r.src === "장부").map(r => `${r.company} ${md(r.as_of)}`)), old = fx.some(r => r.old);
      box.append(el("div", "kp-group", "", [el("h4", "", `🏭 ${f}${/공장/.test(f) ? "" : " 공장"} (톤)`), el("div", "kp-sub", `재고 ${T(ft.t)}${ft.more} · 나갈 것 ${T(ft.o)} · 남음 ${T(ft.left)}${ft.more}`), tb, bk.length || old ? el("div", "kp-sub" + (old ? " warn" : ""), `${bk.length ? `장부 저장일: ${bk.join(", ")}` : ""}${old ? " · 7일 넘은 재고가 있어 실제와 다를 수 있음" : ""}`) : null]));
    });
    if (heard) {
      const g = el("div", "kp-group", "", [el("h4", "", "통화로 들은 앞으로 필요한 양 (확정 아님, 남음에서 빼지 않음)")]);
      board.needs.forEach(n => { const r = el("div", "kp-row", "", [el("div", "kp-prod", `${n.product} · 지금 재고 ${n.where ? n.where + "톤" : "모름"}`)]);
        n.items.forEach(i => r.append(el("div", "kp-heard" + (i.over ? " over" : ""), "", [el("span", "", "", [el("b", "", i.tons ? i.tons + " " : ""), document.createTextNode(`${i.what} · ${i.who} ${i.when}${i.over ? " · 재고보다 많음" : ""}`)]), btn("제외", "", () => set(rows.find(x => x.id === i.id) || { id: i.id, kind: "need", state: "open" }, "gone", "제외했습니다"))]))); g.append(r); });
      board.other.forEach(i => g.append(el("div", "kp-row", "", [el("div", "kp-heard", "", [el("span", "", i.text), btn("제외", "", () => set(rows.find(x => x.id === i.id) || { id: i.id, kind: "need", state: "open" }, "gone", "제외했습니다"))])])));
      box.append(g);
    }
    if (rest) box.append(el("div", "kp-sub", `재고 0이고 나갈 것도 없는 제품 ${rest}가지는 숨겼습니다(설정에서 볼 수 있음).`));
    box.append(btn(busyBoard ? "읽는 중…" : "새로고침", "", () => loadBoard(true)));
  }
  function paint() { paintKeep(); paintBoard(); }
  const ready = () => typeof CLOUD === "function" && CLOUD() && Store.user;
  async function loadRows(force) {
    if (!ready() || busyRows || (!force && Date.now() - rowsAt < 60000)) return; busyRows = true;
    try { rows = await Store.followups(); rowsAt = Date.now(); } catch (e) { /* 다음에 다시 */ } finally { busyRows = false; paintKeep(); }
  }
  async function loadBoard(force) {
    if (busyBoard && force) again = true;
    if (!ready() || busyBoard || (!force && Date.now() - boardAt < 120000)) return; busyBoard = true; boardAt = Date.now(); if (force) paintBoard();
    try { board = await Store.stockBoard(); boardErr = ""; } catch (e) { boardErr = board ? "새로 읽지 못해 앞서 읽은 값을 보여 줍니다." : "재고를 읽지 못했습니다."; } finally { busyBoard = false; paintBoard(); if (again) { again = false; loadBoard(true); } }
  }
  async function find() {
    if (finding) return; finding = true; paintKeep();
    try { const r = await Store.followFind(); say(r.state === "busy" ? "이미 찾는 중입니다. 잠시 뒤 나옵니다" : r.added || r.closed ? `새로 ${r.added}개, 완료 ${r.closed}개` : "새로 나온 약속이 없습니다"); if (r.state === "busy") setTimeout(() => loadRows(true), 30000); }
    catch (e) { say((e && e.message) || "약속을 찾지 못했습니다"); } finally { finding = false; await loadRows(true); paintKeep(); loadBoard(true); }
  }
  let stT = 0;
  function stockChanged() { clearTimeout(stT); stT = setTimeout(() => loadBoard(true), 1200); }   // v1.87 장부·공장 글로 재고가 바뀌면 바로(여러 줄이 한꺼번에 와도 한 번만)
  window.Keep = { stock: stockChanged, home() { loadRows(); loadBoard(); }, changed() { loadRows(true); }, redraw: paintKeep, registered, openBoard, _t: { due, live, set rows(v) { rows = v; rowsAt = 1; paint(); }, set board(v) { board = v; open = true; paint(); } } };
})();
