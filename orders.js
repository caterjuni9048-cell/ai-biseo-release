/* v1.91 생산 발주 내역: [공장별][회사별], 생산 발주·생산 요청과 출고 발주의 바뀐 과정. 글은 모두 textContent로 넣음 */
(function (root) {
  "use strict";
  const DOW = "일월화수목금토";
  const md = d => { const x = new Date(d + "T00:00:00Z"); return isNaN(x) ? String(d || "") : `${x.getUTCMonth() + 1}/${x.getUTCDate()}(${DOW[x.getUTCDay()]})`; };
  const kstDay = s => new Date(Date.parse(s) + 9 * 3600000).toISOString().slice(0, 10);
  const at = s => { const k = new Date(Date.parse(s) + 9 * 3600000).toISOString(); return `${md(k.slice(0, 10))} ${k.slice(11, 16)}`; };
  const day = n => new Date(Date.now() + 9 * 3600000 + (n || 0) * 86400000).toISOString().slice(0, 10);
  const SRC = { call: "통화", kakao: "카톡", sms: "문자", me: "직접" };
  const T = n => `${Math.round(Number(n) * 10) / 10}톤`;

  // ---------- 계산(화면 없이도 시험) ----------
  /** 한 건의 기록을 말한 순서대로 더해 지금 값과 줄마다 바뀐 점을 만듦. 뺀 줄은 계산하지 않음 */
  function replay(events) {
    const s = { state: "진행", target: null, add: null, stock: null, qty: null, due: null, dueText: null };
    const xs = [...(events || [])].sort((a, b) => Date.parse(a.at) - Date.parse(b.at) || String(a.created_at || "").localeCompare(String(b.created_at || "")));
    const lines = [];
    for (const e of xs) {
      if (e.void_at) { lines.push({ ev: e, changes: [] }); continue; }
      const before = { ...s }, num = v => v === null || v === undefined ? null : Number(v), t = num(e.target_tons), a = num(e.add_tons), k = num(e.stock_tons);
      const fresh = (before.state === "완료" || before.state === "취소") && ["지시", "추가", "변경"].includes(e.act);
      if (fresh) Object.assign(s, { target: null, add: null, qty: null, due: null, dueText: null });
      if (e.act === "보류" || e.act === "취소" || e.act === "완료") s.state = e.act;
      else if (["지시", "추가", "변경", "재개"].includes(e.act)) s.state = "진행";
      if (t !== null) s.target = t;
      if (a !== null) s.add = e.act === "추가" && s.add !== null && a !== s.add ? Math.round((s.add + a) * 10) / 10 : e.act === "확인" && s.add !== null ? s.add : a;
      if (k !== null) s.stock = k;
      if (e.qty_text) s.qty = e.qty_text; else if ((t !== null && t !== before.target) || (a !== null && a !== before.add)) s.qty = null;
      if (e.due) { s.due = e.due; s.dueText = e.due_text || null; } else if (e.due_text) { s.dueText = e.due_text; s.due = null; }
      const changes = [], one = (label, x, y, f) => { if (x !== y && y !== null) changes.push(x === null ? `${label} ${f(y)}` : `${label} ${f(x)} → ${f(y)}`); };
      one("목표", fresh ? null : before.target, s.target, T);
      one("추가 생산", fresh ? null : before.add, s.add, T);
      one("재고", before.stock, s.stock, T);
      one("양", fresh ? null : before.qty, s.qty, String);
      const due = z => z.due ? md(z.due) : z.dueText ? `"${z.dueText}"` : null;
      one("기한", fresh ? null : due(before), due(s), String);
      if (s.state !== before.state) changes.push(`상태 ${before.state} → ${s.state}`);
      lines.push({ ev: e, changes });
    }
    const last = [...xs].reverse().find(e => !e.void_at) || null;
    return { ...s, lines, last, empty: !last };
  }
  function values(r) {
    const out = [];
    if (r.target !== null) out.push(`목표 ${T(r.target)}`);
    if (r.stock !== null) out.push(`재고 ${T(r.stock)}`);
    if (r.add !== null) out.push(`추가 생산 ${T(r.add)}`);
    if (r.qty) out.push(r.qty);
    if (r.due) out.push(`기한 ${md(r.due)}`); else if (r.dueText) out.push(`기한 "${r.dueText}"`);
    return out.join(" · ");
  }
  /** 설정의 공장·회사 이름이나 별칭이 들어 있으면 그 이름, 아니면 적힌 그대로, 비면 "미확인" */
  function canon(v, rows) {
    const t = String(v || "").replace(/\s+/g, ""); if (!t || t === "미확인") return "미확인";
    for (const r of rows || []) if (r && r.name && [r.name, ...(r.alias || [])].some(a => { const k = String(a || "").replace(/\s+/g, ""); return k.length >= 2 && t.includes(k); })) return r.name;
    return String(v).trim();
  }
  const FIELD = { date: "출고일", vendor: "회사", product: "제품·수량", arrive: "도착", dest: "도착지", factory: "공장", company: "회사", receiver: "인수자", note: "참조" };
  const same = (a, b) => String(a === null || a === undefined ? "" : a).replace(/\s+/g, "") === String(b === null || b === undefined ? "" : b).replace(/\s+/g, "");
  function diff(b, a) {
    b = b || {}; a = a || {}; const out = [], seen = new Set();
    const put = (k, x, y) => { if (y === undefined || same(x, y) || seen.has(FIELD[k])) return; seen.add(FIELD[k]); const f = v => k === "date" ? md(v) : String(v); out.push(x === undefined || x === null || x === "" ? `${FIELD[k]} ${f(y)}` : y === "" || y === null ? `${FIELD[k]} 지움(전: ${f(x)})` : `${FIELD[k]} ${f(x)} → ${f(y)}`); };
    put("date", b.date, a.date); put("vendor", b.vendor, a.vendor);
    const bd = b.details || {}, ad = a.details || {};
    if (a.details !== undefined) for (const k of ["product", "arrive", "dest", "factory", "company", "receiver", "note"]) if (b.details !== undefined) put(k, bd[k], ad[k] === undefined ? "" : ad[k]);
    if (!out.length && a.content !== undefined && b.content !== undefined && !same(a.content, b.content)) out.push(`내용 ${b.content} → ${a.content}`);
    return out;
  }
  /** 출고 한 건의 바뀐 과정(audit_log). 최신이 뒤 */
  function shipHistory(task, audits) {
    const out = [{ at: task.created_at, text: `등록${task.origin === "직접" ? "(직접)" : ""}` }]; let car = "";
    for (const a of [...(audits || [])].sort((x, y) => Date.parse(x.created_at) - Date.parse(y.created_at))) {
      let text = "";
      if (a.action === "업무 고침" || a.action === "업무 칸 고침" || a.action === "업무 변경(통합)") text = diff(a.before, a.after).join(" · ");
      else if (a.action === "출고 취소" || a.action === "업무 등록 취소") text = `${a.action === "출고 취소" ? "출고 취소" : "등록 취소"}${a.after && a.after.reason ? ` (${a.after.reason})` : ""}`;
      else if (a.action === "완료 표시") text = "완료";
      else if (a.action === "완료 해제") text = "완료 해제";
      else if (/^배차 (완료 자동 연결|연결\(준\))$/.test(a.action)) { const c = ((a.after || {}).cars || []).map(x => `${x.name || "기사"} ${x.plate || ""}`.trim()).join(", "); if (c && c !== car) { car = c; text = `차량 ${c}`; } }
      if (text) out.push({ at: a.created_at, text });
    }
    return out;
  }
  const api = { replay, values, canon, diff, shipHistory };
  if (typeof module !== "undefined" && module.exports) { module.exports = api; return; }

  // ---------- 화면 ----------
  const $ = id => document.getElementById(id);
  function el(tag, cls, text, kids) { const n = document.createElement(tag); if (cls) n.className = cls; if (text !== undefined && text !== null) n.textContent = text; (kids || []).forEach(k => k && n.appendChild(k)); return n; }
  function btn(text, cls, fn) { const b = el("button", "btn btn-sm" + (cls ? " " + cls : ""), text); b.type = "button"; b.addEventListener("click", fn); return b; }
  const say = m => window.showToast && window.showToast(m);
  let data = null, err = "", loading = false, again = false, reading = false, tab = "factory", showOld = false, memo = null;
  const opened = {}, busy = {};
  try { tab = localStorage.getItem("biseo_prod_tab") === "company" ? "company" : "factory"; } catch (e) {}
  const ready = () => typeof Store !== "undefined" && Store.enabled && Store.user;

  async function load() {
    if (!ready()) { paint(); return; }
    if (loading) { again = true; return; } loading = true;
    try { data = await Store.prodData(); err = ""; } catch (e) { err = data ? "새로 읽지 못해 앞서 읽은 값을 보여 줍니다." : "발주 내역을 읽지 못했습니다. 인터넷 연결을 확인해 주세요."; }
    finally { loading = false; paint(); if (again) { again = false; load(); } }
  }
  async function read(force) {
    if (!ready() || reading) return; reading = true; paint();
    try { const r = await Store.prodSync(force); if (force) say(r.state === "busy" ? "이미 읽는 중입니다. 잠시 뒤 나옵니다" : r.added ? `새 기록 ${r.added}건` : "새로 나온 발주가 없습니다"); if (r.state === "busy") setTimeout(load, 30000); }
    catch (e) { if (force) say((e && e.message) || "발주를 읽지 못했습니다"); }
    finally { reading = false; await load(); }
  }
  async function run(key, fn, msg, undo) {
    if (busy[key]) return; busy[key] = true; paint();
    try { await fn(); say(msg); if (undo) window.showToast && window.showToast(msg, { label: "되돌리기", ms: 7000, run: undo }); await load(); }
    catch (e) { say("저장하지 못했습니다. 인터넷 연결을 확인해 주세요"); }
    finally { delete busy[key]; paint(); }
  }
  const act = (it, a, note) => run(it.id, () => Store.prodAct(it.id, a, note || ""), a === "메모" ? "메모를 남겼습니다" : a === "재개" ? "다시 진행으로 바꿨습니다" : `${a} 처리했습니다`);
  const voidEv = (e, on) => run(e.id, () => Store.prodVoid(e.id, on), on ? "기록을 뺐습니다" : "기록을 되돌렸습니다", on ? () => voidEv(e, false) : null);

  const badge = s => el("span", "po-badge po-" + (s === "진행" || s === "예정" ? "go" : s === "보류" ? "hold" : s === "완료" ? "done" : "stop"), s);
  function itemEl(x) {
    const { it, r } = x, box = el("div", "po-card" + (r.state === "취소" || r.state === "완료" ? " po-past" : ""));
    box.append(el("div", "po-head", "", [el("b", "", it.product), badge(r.state)]));
    const v = values(r); if (v) box.append(el("div", "po-val", v));
    const lastLine = [...r.lines].reverse().find(l => !l.ev.void_at);
    if (lastLine) box.append(el("div", "po-sub", `${at(lastLine.ev.at)} ${SRC[lastLine.ev.src] || "연락"}${lastLine.ev.note ? ` · ${lastLine.ev.note}` : ` · ${lastLine.ev.act}`}`));
    const open = !!opened[it.id];
    box.append(btn(open ? "기록 접기" : `기록 ${r.lines.length}건 보기`, "", () => { opened[it.id] = !open; paint(); }));
    if (!open) return box;
    const tl = el("ol", "po-tl");
    [...r.lines].reverse().forEach(l => {
      const e = l.ev, li = el("li", e.void_at ? "po-void" : "");
      li.append(el("div", "po-when", `${at(e.at)} · ${SRC[e.src] || "연락"}${e.src === "me" ? "" : e.who ? ` · ${e.who}` : ""} · ${e.act}`));
      if (l.changes.length) li.append(el("div", "po-chg", l.changes.join(" / ")));
      if (e.note) li.append(el("div", "po-note", e.note));
      if (e.quote) li.append(el("div", "po-quote", `"${e.quote}"`));
      const b = btn(e.void_at ? "되돌리기" : "기록 빼기", "po-small", () => voidEv(e, !e.void_at)); b.disabled = !!busy[e.id]; li.append(b);
      tl.append(li);
    });
    box.append(tl);
    const bar = el("div", "po-btns");
    if (r.state !== "완료") bar.append(btn("완료", "btn-primary", () => act(it, "완료")));
    bar.append(r.state === "진행" ? btn("보류", "", () => act(it, "보류")) : btn("다시 진행", "", () => act(it, "재개")));
    if (r.state !== "취소") bar.append(btn("취소", "", () => act(it, "취소")));
    bar.append(btn("메모 추가", "", () => { memo = memo === it.id ? null : it.id; paint(); if (memo) { const i = $("po-memo"); if (i) i.focus(); } }));
    bar.querySelectorAll("button").forEach(b => b.disabled = !!busy[it.id]);
    box.append(bar);
    if (memo === it.id) {
      const i = el("input", "input"); i.id = "po-memo"; i.maxLength = 200; i.placeholder = "예: 공장에 전화로 확인함";
      const save = () => { const v2 = i.value.trim(); if (!v2) return say("메모 내용을 적어 주세요"); memo = null; act(it, "메모", v2); };
      i.addEventListener("keydown", e => { if (e.key === "Enter" && !e.isComposing) save(); });
      box.append(el("div", "input-row", "", [i, btn("저장", "btn-primary", save)]));
    }
    return box;
  }
  function shipEl(x) {
    const { t, hist } = x, d = t.details || {}, state = t.status !== "정상" ? "취소" : t.done ? "완료" : "예정";
    const box = el("div", "po-card" + (state !== "예정" ? " po-past" : ""));
    box.append(el("div", "po-head", "", [el("b", "", `${md(t.task_date)} ${d.product || t.content || "출고"}`), badge(state)]));
    box.append(el("div", "po-val", [tab === "factory" ? x.company : x.factory + (x.factory === "미확인" ? " 공장" : ""), d.arrive ? `도착 ${d.arrive}` : "", d.dest || ""].filter(Boolean).join(" · ")));
    const open = !!opened[t.id], n = hist.length - 1;
    if (n > 0) box.append(el("div", "po-sub", `${at(hist[n].at)} ${hist[n].text}`));
    box.append(btn(open ? "기록 접기" : n ? `기록 ${hist.length}건 보기` : "기록 보기", "", () => { opened[t.id] = !open; paint(); }));
    if (open) { const tl = el("ol", "po-tl"); [...hist].reverse().forEach(h => tl.append(el("li", "", "", [el("div", "po-when", at(h.at)), el("div", "po-chg", h.text)]))); box.append(tl); }
    return box;
  }
  /** 화면 묶음: 공장(회사)마다 생산 발주(요청)와 출고 */
  function groups() {
    const org = data.org || {}, F = org.factories || [], C = org.companies || [], side = tab === "factory" ? "factory" : "company", G = new Map();
    const get = k => { if (!G.has(k)) G.set(k, { name: k, items: [], ships: [] }); return G.get(k); };
    (side === "factory" ? F : C).forEach(o => get(o.name));
    const by = new Map(); data.events.forEach(e => { if (!by.has(e.item_id)) by.set(e.item_id, []); by.get(e.item_id).push(e); });
    let hidden = 0;
    data.items.filter(i => i.side === side).forEach(it => {
      const r = replay(by.get(it.id) || []); if (!r.lines.length) return;
      const old = (r.state === "완료" || r.state === "취소" || r.empty) && Date.now() - Date.parse((r.last || r.lines[r.lines.length - 1].ev).at) > 3 * 86400000;
      if (old && !showOld) { hidden++; return; }
      get(canon(it.party, side === "factory" ? F : C)).items.push({ it, r });
    });
    const au = new Map(); data.audits.forEach(a => { if (!au.has(a.target)) au.set(a.target, []); au.get(a.target).push(a); });
    data.tasks.forEach(t => {
      const d = t.details || {}, factory = canon(d.factory, F), company = canon(t.vendor && t.vendor !== "미확인" ? t.vendor : d.company, C);
      const past = t.task_date < day(-1) || (t.status !== "정상" && t.task_date < day());
      if (past && !showOld) { hidden++; return; }
      get(side === "factory" ? factory : company).ships.push({ t, factory, company, hist: shipHistory(t, au.get(t.id)) });
    });
    const order = { 진행: 0, 보류: 1, 완료: 2, 취소: 3 };
    const out = [...G.values()].filter(g => g.items.length || g.ships.length);
    out.forEach(g => { g.items.sort((a, b) => order[a.r.state] - order[b.r.state] || Date.parse((b.r.last || {}).at || 0) - Date.parse((a.r.last || {}).at || 0)); g.ships.sort((a, b) => a.t.task_date.localeCompare(b.t.task_date)); });
    out.sort((a, b) => (a.name === "미확인") - (b.name === "미확인"));
    return { list: out, hidden };
  }
  function paint() {
    const box = $("prod-body"); if (!box) return;
    const keep = $("po-memo") ? $("po-memo").value : "", focused = document.activeElement && document.activeElement.id === "po-memo";
    box.textContent = "";
    document.querySelectorAll("#screen-prod .seg-btn").forEach(b => b.classList.toggle("active", b.dataset.tab === tab));
    if (!ready()) { box.append(el("div", "muted", "로그인하면 발주 내역이 보입니다.")); return; }
    box.append(el("div", "po-top", "", [btn(reading ? "읽는 중…" : "지금 읽기", "btn-primary", () => read(true)), btn(showOld ? "지난 것 숨기기" : "지난 것 보기", "", () => { showOld = !showOld; paint(); })]));
    box.querySelector(".po-top button").disabled = reading;
    if (err) box.append(el("div", "muted", err));
    if (!data) { box.append(el("div", "muted", "읽는 중…")); return; }
    const g = groups();
    if (!g.list.length) box.append(el("div", "card muted", reading ? "지난 연락을 읽는 중입니다. 잠시 기다려 주세요." : "아직 발주 내역이 없습니다."));
    g.list.forEach(x => {
      const f = tab === "factory", sec = el("div", "card po-group", "", [el("h3", "", `${f ? "🏭" : "🏢"} ${x.name}${f && !/공장/.test(x.name) ? " 공장" : ""}`)]);
      if (x.items.length) { sec.append(el("h4", "", `${f ? "생산 발주" : "생산 요청·예상 물량"} ${x.items.length}`)); x.items.forEach(i => sec.append(itemEl(i))); }
      if (x.ships.length) { sec.append(el("h4", "", `${f ? "출고" : "출고 발주"} ${x.ships.length}`)); x.ships.forEach(s => sec.append(shipEl(s))); }
      box.append(sec);
    });
    if (g.hidden && !showOld) box.append(el("div", "muted", `지난 것 ${g.hidden}건은 숨겼습니다.`));
    box.append(el("div", "muted po-foot", "생산 발주는 통화·문자·카톡에서 비서가 읽어 적은 것입니다. 틀린 줄은 [기록 빼기]를 눌러 주세요."));
    const i = $("po-memo"); if (i) { i.value = keep; if (focused) i.focus(); }
  }
  function setTab(k) { tab = k; try { localStorage.setItem("biseo_prod_tab", k); } catch (e) {} paint(); }
  let ct = 0;
  root.Prod = {
    open() { paint(); load(); read(false); },
    setTab,
    changed() { if (!$("screen-prod").classList.contains("active")) return; clearTimeout(ct); ct = setTimeout(load, 800); },
    ...api,
    _t: { set data(v) { data = v; paint(); }, get data() { return data; } }
  };
})(typeof window !== "undefined" ? window : globalThis);
