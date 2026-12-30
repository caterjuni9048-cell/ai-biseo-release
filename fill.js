/* 준의 업무비서 — v1.85 문자의 "(확인 필요)" 자동 채움 + 고친 값을 업무에 돌려 넣기 (learn.js 다음에 읽힘)
   앞부분 BiseoFill = 화면 없이 시험 가능, 뒷부분 = 문자 창. 근거가 하나로 모일 때만 채우고, 근거를 창에 보여 줌 */
window.BiseoFill = (() => {
  const M = () => window.BiseoMsg, S = v => String(v == null ? "" : v).trim();
  const HOLE = /\(?(?:확인 필요|동 확인|야상\/당착 확인)\)?|상세\s*주소\s*미정/;
  /** 비었거나 '미정·확인 필요'라고만 적힌 값 */
  const vague = v => !S(v) || /미정|미확인|확인\s*필요/.test(S(v));
  const co = t => S((t.details || {}).company || t.vendor).replace(/\([^)]*\)/g, "").replace(/\s+/g, "");
  const tel = v => S(v).replace(/\D/g, "");
  const keysOf = p => [...new Set(M().facItems(p).map(M().prodKey).filter(Boolean))];
  const QTY = /(\d+(?:\.\d+)?)\s*(톤|말|세트)(?!\s*(?:카고|윙|탑|트럭|차|축|추레라))/g;
  const qtys = s => [...S(s).matchAll(QTY)].map(m => m[1] + m[2]);
  const NAME = { factory: "공장", dest: "도착지", arrive: "도착일시", receiver: "인수자", phone: "인수자 전화", product: "제품", lid: "뚜껑색", use: "용도", pal: "빠렛 수" };

  // ---- 문자 글 읽기 ----
  const LAB = { o: { 납품일시: "arrive", 납품장소: "dest", 제품: "product", 인수자: "who" }, d: { 하차지: "dest", 하차시간: "arrive", 제품: "product" }, f: { 도착지: "dest", 도착시간: "arrive" } };
  /** 글 → { factory, jobs: [{dest, arrive, product, who}] } */
  function read(kind, text) {
    const map = LAB[kind], out = { factory: "", jobs: [] }; if (!map) return out; let cur = null;
    const open = () => { cur = {}; out.jobs.push(cur); }; if (kind === "o") open();
    String(text || "").split("\n").forEach(l => {
      if (kind !== "o" && /^\s*\([^()]*\d+\)\s*$/.test(l)) { open(); return; }
      const m = /^[\s\-•*■]*([가-힣]+(?:\s?[가-힣]+)?)\s*[:：]\s*(.*)$/.exec(l); if (!m) return; const lab = m[1].replace(/\s/g, "");
      if (lab === "상차지") out.factory = out.factory || m[2].trim(); else if (map[lab] && cur && !(map[lab] in cur)) cur[map[lab]] = m[2].trim();
    });
    return out;
  }
  function facName(v, org) { const s = S(v).replace(/\s+/g, ""); if (!s || HOLE.test(v)) return ""; const h = (org || []).filter(o => [o.rawName, ...(o.alias || [])].some(n => n && s.includes(String(n).replace(/\s+/g, "")))); return h.length === 1 ? h[0].rawName : ""; }
  /** 배차 글의 "29일(화) 오전 6시 도착" → "12/29(화) 오전 6시" */
  function arriveOf(v, t) {
    let s = S(v).replace(/\s*도착\s*$/, ""); if (/\d{1,2}\s*\/\s*\d{1,2}/.test(s)) return s;
    const m = /^(\d{1,2})\s*일\s*(?:\([^)]*\))?\s*/.exec(s), arr = M().loadKey(t).arr || t.date; if (!m || !arr) return "";
    for (const i of [0, 1, -1, 2, -2, 3, 4, 5, 6]) { const d = new Date(Date.parse(arr + "T00:00:00Z") + i * 86400000); if (d.getUTCDate() === +m[1]) return `${d.getUTCMonth() + 1}/${d.getUTCDate()}(${"일월화수목금토"[d.getUTCDay()]}) ${s.slice(m[0].length)}`.trim(); }
    return "";
  }
  /** 자동 글(base)과 지금 글(cur)에서 값이 달라진 칸 → [{i 몇째 건, f, from, to}] */
  function changes(kind, base, cur, ts, org) {
    const a = read(kind, base), b = read(kind, cur), out = [], sq = v => S(v).replace(/\s+/g, ""); if (a.jobs.length !== b.jobs.length || a.jobs.length !== ts.length) return out;
    const add = (i, f, from, to) => { if (to && !HOLE.test(to) && sq(from) !== sq(to)) out.push({ i, f, from: HOLE.test(from) ? "" : S(from), to: S(to).slice(0, f === "phone" ? 40 : 200) }); };
    if (kind === "d" && b.factory) ts.forEach((t, i) => add(i, "factory", facName(a.factory, org), facName(b.factory, org)));
    b.jobs.forEach((j, i) => {
      const o = a.jobs[i];
      ["dest", "product"].forEach(f => { if (f in j && f in o && sq(o[f]) !== sq(j[f])) add(i, f, o[f], j[f]); });
      if ("arrive" in j && sq(o.arrive) !== sq(j.arrive) && !HOLE.test(j.arrive)) add(i, "arrive", HOLE.test(o.arrive || "") ? "" : arriveOf(o.arrive, ts[i]), arriveOf(j.arrive, ts[i]));
      if ("who" in j && sq(o.who) !== sq(j.who) && !HOLE.test(j.who)) {
        const w = v => { const p = /0\d{1,2}[\s.\-]?\d{3,4}[\s.\-]?\d{4}/.exec(v || ""); return { n: S((v || "").replace(p ? p[0] : "", "")).replace(/님$/, "").trim(), p: p ? p[0] : "" }; }, x = w(o.who), y = w(j.who);
        add(i, "receiver", x.n, y.n); if (tel(x.p) !== tel(y.p)) add(i, "phone", x.p, y.p);
      }
    });
    return out;
  }
  /** 값이 바뀌어 새로 만든 글(next)을 준이 고치던 글(cur)에 합침: 안 고친 줄은 새 줄로, "(확인 필요)"가 든 줄은 같은 모양의 새 줄로, 고친 줄은 그대로 */
  function merge(cur, base, next) {
    const C = cur.split("\n"), B = base.split("\n"), N = next.split("\n"), same = B.length === N.length, seen = {}; let p = 0;
    return C.map(l => {
      const i = B.indexOf(l, p); if (i >= 0) { p = i + 1; if (same) return N[i]; }
      if (!HOLE.test(l)) return l;
      const re = new RegExp("^" + l.trim().split(/\(확인 필요\)|\(동 확인\)|\(?(?:상세\s*주소\s*미정)\)?/).map(x => x.trim().replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("\\s*(.+?)\\s*") + "$"), hit = N.filter(x => re.test(x.trim())), n = seen[l] = (seen[l] || 0) + 1, h = hit[Math.min(n, hit.length) - 1];
      return h && !HOLE.test(h) ? h : l;
    }).join("\n");
  }

  // ---- 자동 채움 ----
  /** ctx = { tasks(취소된 것 포함), msgs: {업무id: [{kind, body}]}, sent: [{body}], facts: {factory: {제품열쇠: {v, at}}}, today, org } */
  function factoryFor(t, ctx) {
    const ks = keysOf((t.details || {}).product), got = [], day = x => Date.parse(x + "T00:00:00Z");
    ks.forEach(k => {
      const hist = ctx.tasks.filter(x => x.id !== t.id && x.status === "정상" && !vague((x.details || {}).factory) && Math.abs(day(ctx.today) - day(x.date)) <= 90 * 86400000 && keysOf(x.details.product).includes(k))
        .sort((a, b) => b.date.localeCompare(a.date) || String(b.createdAt || "").localeCompare(String(a.createdAt || "")));
      const f = ((ctx.facts || {}).factory || {})[k], late = f ? hist.filter(x => (Date.parse(x.createdAt) || 0) > f.at).slice(0, 2) : [];
      if (f && !(late.length === 2 && late.every(x => S(x.details.factory) === S(late[0].details.factory)) && S(late[0].details.factory) !== f.v)) { got.push({ k, v: f.v, why: "준이 이 제품에 고른 공장" }); return; }
      const top = hist.slice(0, 3), v = top.length ? S(top[0].details.factory) : "";
      if (top.length >= 2 && top.every(x => S(x.details.factory) === v)) got.push({ k, v, why: `지난 출고 ${top.length}건 모두 ${v}` });
      else if (top.length >= 2) got.push({ k, v: "?" });   // 최근에 공장이 갈린 제품이 하나라도 있으면 안 채움
    });
    return got.length && got.every(x => x.v === got[0].v && x.v !== "?") ? { v: got[0].v, why: `${got[0].k} ${got[0].why}` } : null;
  }
  const when = t => { const k = M().loadKey(t); return k.arr && k.a.h !== null ? `${k.arr} ${k.a.h}:${k.a.mi}` : ""; };
  const tons = t => qtys((t.details || {}).product).sort().join(",");
  /** 같은 짐: 같은 회사 + 도착 날짜·시각 같음 + (제품 이름이 하나라도 같거나 인수자 전화 같음). 살아 있는 다른 업무는 수량까지 같을 때만(두 현장으로 나가는 다른 짐일 수 있음) */
  function sameLoad(t, ctx) {
    const w = when(t), c = co(t), ks = keysOf((t.details || {}).product), p = tel((t.details || {}).phone);
    return ctx.tasks.filter(x => { if (x.id === t.id) return true; const d = x.details || {}; if (!w || when(x) !== w || !c || co(x) !== c) return false; if (!(keysOf(d.product).some(k => ks.includes(k)) || (p && tel(d.phone) === p))) return false; return x.status !== "정상" || tons(x) === tons(t); });
  }
  const guOf = v => (/([가-힣]{1,5}(?:구|군))(?=[\s(,]|$)/.exec(S(v)) || [])[1] || "";
  function placeFor(t, ctx) {
    const have = S((t.details || {}).dest), gu = guOf(have), got = new Map();
    sameLoad(t, ctx).forEach(x => {
      const put = v => { v = S(v); if (vague(v) || (gu && !v.includes(gu)) || !/(?:로|길)\s*\d|(?:동|리|읍|면)(?:\s|$|\d)|\d+-\d+/.test(v)) return; const k = M().destKey(v) || v.replace(/\s+/g, ""); if (!got.has(k) || got.get(k).length < v.length) got.set(k, v); };
      if (x.id !== t.id) put((x.details || {}).dest);
      (ctx.msgs[x.id] || []).forEach(m => { const r = read(m.kind, m.body); if (r.jobs.length === 1) put(r.jobs[0].dest); });
    });
    return got.size === 1 ? { v: [...got.values()][0], why: "같은 건에서 준이 쓴 주소" } : null;
  }
  function whoFor(t, dest, ctx) {
    const pick = (l, why) => { const m = new Map(); l.forEach(d => { if (!vague(d.receiver) && !m.has(tel(d.phone) || S(d.receiver))) m.set(tel(d.phone) || S(d.receiver), d); }); return m.size === 1 ? { d: [...m.values()][0], why } : null; };
    const near = pick(sameLoad(t, ctx).filter(x => x.id !== t.id).map(x => x.details || {}), "같은 건의 인수자"); if (near) return near;
    const k = M().destKey(dest), c = co(t); if (!k || !c) return null;
    return pick(ctx.tasks.filter(x => x.id !== t.id && x.status === "정상" && co(x) === c && M().destKey((x.details || {}).dest) === k).sort((a, b) => b.date.localeCompare(a.date)).slice(0, 1).map(x => x.details), "같은 현장 지난 출고의 인수자");
  }
  const DONG = /([가-힣][가-힣0-9]*(?:로|길))\s*(\d+(?:-\d+)?)[^\n()]{0,14}\(\s*([가-힣]{1,5})\d*동/g;
  function dongFor(dest, ctx) {
    const k = M().destKey(dest); if (!k) return "";
    if (!ctx.dong) { ctx.dong = new Map(); [...ctx.tasks.map(x => (x.details || {}).dest), ...(ctx.sent || []).map(m => m.body), ...Object.values(ctx.msgs).flat().map(m => m.body)].forEach(s => { for (const m of S(s).matchAll(DONG)) { const y = m[1] + m[2]; ctx.dong.set(y, (ctx.dong.get(y) || new Set()).add(m[3] + "동")); } }); }
    const h = ctx.dong.get(k); return h && h.size === 1 ? [...h][0] : "";
  }
  /** 업무 → 빈 칸을 채운 업무 { ...t, details, orig, auto: [{f, v, why}], miss: [{f, k?}], dong } */
  function fill(t, ctx) {
    const o = t.orig || t.details || {}, d = { ...o }, auto = [], set = (f, v, why) => { d[f] = v; auto.push({ f, v, why }); }, x = { ...t, orig: o, details: d }, hand = (ctx.hand || {})[t.id] || {};
    Object.keys(hand).forEach(f => { d[f] = hand[f]; });
    const its = M().facItems(d.product);
    if (its.length === 1 && !qtys(its[0]).length) { const q = [...new Set(qtys(t.content))]; if (q.length === 1) set("product", `${its[0]} ${q[0]}`, "업무 글에 적힌 수량"); }
    if (vague(d.factory)) { const f = factoryFor(x, ctx); if (f) set("factory", f.v, f.why); else delete d.factory; }
    if (vague(d.dest) && !hand.dest) { const p = placeFor(x, ctx); if (p) set("dest", p.v, p.why); }
    if (vague(d.receiver) && vague(d.phone)) { const w = whoFor(x, d.dest, ctx); if (w) { set("receiver", S(w.d.receiver), w.why); if (!vague(w.d.phone)) d.phone = S(w.d.phone); } }
    x.auto = auto; x.dong = dongFor(d.dest, ctx); x.miss = [];
    ["factory", "dest"].forEach(f => { if (vague(d[f])) x.miss.push({ f }); });
    if (M().loadKey(x).a.h === null && !/오전|오후/.test(S(d.arrive))) x.miss.push({ f: "arrive" }); if (vague(d.receiver) && vague(d.phone)) x.miss.push({ f: "receiver" });
    const now = M().facItems(d.product); if (!now.length || now.some(i => !qtys(i).length)) x.miss.push({ f: "product" });
    now.forEach(i => { const k = M().prodKey(i); if (!k) return; const nd = M().facItem(i).need; if (nd.includes("뚜껑색")) x.miss.push({ f: "lid", k }); if (nd.includes("빠렛 수")) x.miss.push({ f: "pal", k }); if (/\d\s*톤/.test(i) && !/벽|바닥|\(바\)|충진형|퍼티|PUTTY|바탕조정|메디콘|(?:V|브이)[\s-]*[쉴실]드/i.test(i) && M().finKind(t) !== "han" && !(ctx.use || {})[k]) x.miss.push({ f: "use", k }); });
    return x;
  }
  const LIDS = ["백색", "황색", "청색", "회색", "녹색", "적색"], USES = ["벽체용", "바닥용", "충진형"], PALS = { "1": [25, 40], "1.2": [20, 60], "1.5": [25, 60], "1.6": [20, 80] };
  /** 준이 글에서 채운 제품 성질 → [{f: lid|use|pal, k, v}] (비어 있던 것만) */
  function factsOf(kind, text, ts) {
    const out = [], want = ts.flatMap(t => t.miss || []).filter(m => m.k); if (!want.length) return out;
    const L = String(text).split("\n"), rows = [];
    L.forEach((l, i) => { const m = /^\s*제품명\s*:\s*(.+)$/.exec(l), q = m && /^\s*수량\s*:\s*(.+)$/.exec(L[i + 1] || ""); if (q) rows.push(`${m[1]} ${q[1]}`); else if (/^\s*-\s*[^:：]*\d\s*(?:톤|말)/.test(l)) rows.push(l.replace(/^\s*-\s*/, "")); });
    if (kind === "d" && ts.length === 1) { const p = M().facItems(ts[0].details.product), m = /^[\s\-]*빠렛\s*:\s*(\d+)\s*개/m.exec(text); if (p.length === 1 && m) rows.push(`${p[0]} (${m[1]}p)`); }
    want.forEach(w => rows.filter(r => M().prodKey(r) === w.k).forEach(r => {
      let v = null;
      if (w.f === "lid") { const h = LIDS.filter(c => r.includes(c)); if (h.length === 1) v = h[0]; }
      if (w.f === "use") { const h = USES.filter(c => r.includes(c)); if (h.length === 1) v = h[0]; }
      if (w.f === "pal") { const n = /\(\s*(\d+)\s*(?:p|PLT|파레트|빠렛)\s*\)/i.exec(r), t = /(\d+(?:\.\d+)?)\s*톤/.exec(r); if (n && t) { const per = String(Math.round(+t[1] / +n[1] * 1000) / 1000); if (PALS[per]) v = PALS[per]; } }
      if (v && !out.some(o => o.f === w.f && o.k === w.k)) out.push({ f: w.f, k: w.k, v });
    }));
    return out;
  }
  /** 업무 칸이 비었는지(제품은 수량이 없어도 빈 것) */
  function blank(o, f) { return vague((o || {})[f]) || (f === "product" && M().facItems(o.product).some(i => !qtys(i).length)); }
  return { fill, read, changes, blank, merge, factsOf, vague, facName, keysOf, NAME, LIDS, USES, HOLE };
})();

// ================= 문자 창 =================
let fillHand = {}, fillSrc = null, fillMemo = null;   // fillHand = 준이 창에서 채운 값(업무에 저장되기 전까지)
function fillFacts() {
  const o = { factory: {}, lid: {}, use: {}, pal: {} };
  learnRules(true).filter(r => r.t === "fact" && o[r.p]).forEach(r => { if (r.p === "factory") o.factory[r.a] = { v: r.b, at: r.at }; else if (r.p === "pal") { const m = /^(\d+)x(\d+)$/.exec(r.b); if (m) o.pal[r.a] = [+m[1], +m[2]]; } else o[r.p][r.a] = r.b; });
  return o;
}
function fillCtx() {
  const key = [approvedTasks, shipMsgs, sentDispatch], ls = localStorage.getItem(LEARN_KEY) + "|" + localStorage.getItem(MSG_EDIT_KEY) + "|" + TODAY;
  if (fillMemo && fillSrc && key.every((x, i) => x === fillSrc[i]) && fillMemo.ls === ls && fillMemo.n === approvedTasks.length) { fillMemo.hand = fillHand; return fillMemo; }
  const ts = approvedTasks.filter(shipTask), ed = msgEdits(), msgs = {}, facts = fillFacts();
  ts.forEach(t => {
    const l = (shipMsgs[t.id] || []).filter(m => !m.off && m.n === 1 && (m.kind === "o" || m.kind === "d")).map(m => ({ kind: m.kind, body: m.body }));
    [["o", "t:" + t.id], ["d", "d:" + t.id], ["o", t.proposalId && "p:" + t.proposalId]].forEach(([k, id]) => { if (id && ed[id] && typeof ed[id].t === "string") l.push({ kind: k, body: ed[id].t }); });
    if (l.length) msgs[t.id] = l;
  });
  BiseoMsg.setFacts(facts); fillSrc = key;
  return fillMemo = { ls, n: approvedTasks.length, hand: fillHand, tasks: ts.map(t => ({ ...msgTask(t), createdAt: t.createdAt || "" })), msgs, sent: fillSent(), facts, use: facts.use, today: TODAY, org: orgData.factories || [] };
}
/** 상차시간을 찾을 글: 수집한 보낸 문자 + 앱에 남은 배차 문자 기록(최근 먼저) */
function fillSent() {
  const seen = new Set(), out = []; [...(sentDispatch || []), ...Object.values(shipMsgs || {}).flat().filter(m => m.kind === "d" && !m.off && m.body)].forEach(m => { if (seen.has(m.body)) return; seen.add(m.body); out.push(m); });
  return out.sort((a, b) => (Date.parse(b.at) || 0) - (Date.parse(a.at) || 0));
}
/** 글을 만들 때 쓰는 업무(빈 칸을 채운 것). 못 채우면 원래 업무 그대로 */
function msgTaskF(t) { const m = t.rawDetails || t.category ? msgTask(t) : t; try { return BiseoFill.fill(m, fillCtx()); } catch (e) { console.error("fill", e); return m; } }
function shipFill() { return approvedTasks.filter(shipTask).map(msgTaskF); }
const FILL_ASK = { o: ["dest", "arrive", "receiver", "product"], d: ["factory", "dest", "arrive", "product"], f: ["factory", "dest", "arrive", "product", "lid", "use"] };
const FILL_SHOW = { o: ["dest", "receiver", "product"], d: ["factory", "dest", "product"], f: ["factory", "dest", "product"], i: ["factory", "dest", "product"], c: ["factory", "dest", "product"] };
function fillVal(f, v) { return f === "factory" ? BiseoMsg.factoryLabel(v, orgData.factories || []).label : v; }
function fillCo(t) { return String(BiseoMsg.finPlace((t.details || {}).dest)).replace("(확인 필요)", "") || t.vendor || ""; }
/** 창 위 칸: 자동으로 채운 것과 근거 / 비어 있는 것 고르기 / 업무 값과 다르게 고친 것 */
function fillRow() {
  const box = document.getElementById("msg-fill"), c = msgCur; if (!box) return; box.textContent = ""; box.style.display = "none"; if (!c || !c.fts) return;
  const k = c.lk || c.kind || (c.log && c.log.kind), many = c.fts.length > 1, tag = i => many ? `${i + 1}) ` : "", add = e => { box.appendChild(e); box.style.display = ""; };
  const au = c.fts.flatMap((t, i) => (t.auto || []).filter(a => (FILL_SHOW[k] || []).includes(a.f)).map(a => `${tag(i)}${BiseoFill.NAME[a.f]} ${fillVal(a.f, a.v)} (${a.why})`));
  if (au.length) add(mkEl("fill-a", "자동으로 채움: " + [...new Set(au)].join(" · ")));
  c.fts.forEach((t, i) => (t.miss || []).filter((m, n, l) => (FILL_ASK[k] || []).includes(m.f) && (m.f !== "use" || c.bk) && l.findIndex(x => x.f === m.f && x.k === m.k) === n).forEach(m => {
    const r = mkEl("fill-q"), opts = m.f === "factory" ? (orgData.factories || []).map(o => [BiseoMsg.factoryLabel(o.rawName, orgData.factories).label, o.rawName]) : m.f === "lid" ? BiseoFill.LIDS.map(x => [x, x]) : m.f === "use" ? BiseoFill.USES.map(x => [x, x]) : null;
    r.appendChild(mkEl("fill-l", `${tag(i)}${m.k ? m.k + " " : ""}${BiseoFill.NAME[m.f]}`));
    if (opts) opts.forEach(([l, v]) => r.appendChild(mkBtn(l, () => fillPick(c, i, m, v), "btn btn-sm")));
    else {
      const inp = document.createElement("input"); inp.type = "text"; inp.className = "input"; inp.maxLength = 200; inp.setAttribute("aria-label", BiseoFill.NAME[m.f]);
      inp.placeholder = { dest: "예: 서울 관악구 신림로 1(신림동)", arrive: "예: 12/29 오전 6시 30분", receiver: "예: 홍길동 과장 010-0000-0000", product: "예: 리파인(벽체용) 3톤" }[m.f] || "";
      if (m.f === "product") inp.value = (t.details || {}).product || "";
      const go = () => { if (inp.value.trim()) fillPick(c, i, m, inp.value.trim()); }; inp.addEventListener("keydown", e => { if (e.key === "Enter" && !e.isComposing) go(); }); r.appendChild(m.f === "arrive" ? BiseoPick.attach(inp, { title: "도착일시 고르기", needTime: true, base: () => t.date, onPick: go }) : inp); r.appendChild(mkBtn("적용", go, "btn btn-sm"));
    }
    add(r);
  }));
  const df = fillDiff(c).filter(x => !x.blank);
  if (df.length && CLOUD()) { const r = mkEl("fill-q"); r.appendChild(mkEl("fill-l", "업무에 적힌 값과 다릅니다. " + df.map(x => `${tag(x.i)}${BiseoFill.NAME[x.f]} : ${fillVal(x.f, x.from) || "없음"} → ${fillVal(x.f, x.to)}`).join(" / "))); r.appendChild(mkBtn("업무에도 반영", () => fillForce(c, df), "btn btn-sm")); add(r); }
  if (c.did && c.did.length) { const r = mkEl("fill-q"); r.appendChild(mkEl("fill-l", "✅ " + c.did.map(x => x.text).join(" · "))); r.appendChild(mkBtn("되돌리기", () => fillUndo(c), "btn btn-sm")); add(r); }
}
/** 준이 글에서 바꾼 값. blank = 업무 칸이 비어 있던 것 */
function fillDiff(c, v) {
  if (!c || !c.fts || typeof c.base !== "string" || c.toEdit) return [];
  const k = c.lk || c.kind; v = v === undefined ? document.getElementById("msg-text").value : v;
  return BiseoFill.changes(k, c.base, v, c.fts, orgData.factories || []).map(x => ({ ...x, id: c.fts[x.i].id, blank: BiseoFill.blank(c.fts[x.i].orig, x.f) })).filter(x => !(c.forced || []).includes(x.id + x.f + x.to));
}
/** 준이 창에서 고르거나 적은 값 → 글 전체를 다시 만들고(고친 줄은 그대로), 보내거나 저장할 때 업무에 넣음 */
function fillPick(c, i, m, v) {
  if (msgCur !== c) return; const t = c.fts[i], ta = document.getElementById("msg-text"), k = c.lk || c.kind;
  if (m.k) { const u = learnFact(m.f, m.k, v); (c.did = c.did || []).push({ text: `기억: ${m.k} ${BiseoFill.NAME[m.f]} ${v}`, undo: u }); }
  else {
    const h = { ...(fillHand[t.id] || {}) };
    if (m.f === "receiver") { const p = /0\d{1,2}[\s.\-]?\d{3,4}[\s.\-]?\d{4}/.exec(v); h.receiver = v.replace(p ? p[0] : "", "").trim(); if (p) h.phone = p[0]; }
    else { if (m.f === "arrive" && BiseoMsg.parseArrive(v, t.date).h === null) { showToast("시각까지 적어 주세요. 예: 12/29 오전 6시 30분"); return; } h[m.f] = v; }
    fillHand = { ...fillHand, [t.id]: h };
  }
  const clean = ta.value === c.base && !c.savedView && !c.ip && !c.sent && !c.toEdit;
  if (m.f === "factory" && c.reopen && clean) { const re = c.reopen; c.usedText = false; closeMsgModal(); re(); return; }   // 공장을 알면 같은 공장 건과 묶이고 양식도 바뀜
  fillAgain(c); if (k === "f" && m.f === "factory") showToast("공장을 채웠습니다. 다른 공장 양식으로 바꾸려면 글을 닫고 다시 여세요");
}
/** 채운 값으로 자동 글을 다시 만들어 지금 글에 합침. 바뀌었으면 true */
function fillAgain(c) {
  const ta = document.getElementById("msg-text"), was = c.base, cur = ta.value; c.fts.forEach(t => Object.assign(t, BiseoFill.fill({ ...t, details: t.orig }, fillCtx())));
  c.base = c.make(); const next = cur.trim() ? BiseoFill.merge(cur, was, c.base) : c.base; if (next !== cur) ta.value = next;
  fillWarn(c); learnRow(); return next !== cur;
}
function fillWarn(c) { if (!c.warnFn) return; const w = c.warnFn(), e = document.getElementById("msg-warn"); e.textContent = w; e.style.display = w ? "" : "none"; }
/** 글 한 곳에 적은 값(상차지 등)을 같은 글의 다른 "(확인 필요)"에도 맞춤 */
function fillSync(c) {
  if (!c || !c.fts || c.toEdit || msgCur !== c) return false; const l = fillDiff(c).filter(x => x.blank && (x.f === "factory" || x.f === "dest" || x.f === "arrive") && ((c.fts[x.i].details || {})[x.f] || "") !== x.to); if (!l.length) return false;
  l.forEach(x => { fillHand = { ...fillHand, [x.id]: { ...(fillHand[x.id] || {}), [x.f]: x.to } }; });
  const ch = fillAgain(c); if (ch) { c.synced = Date.now(); showToast(`적은 ${[...new Set(l.map(x => BiseoFill.NAME[x.f]))].join("·")}에 맞춰 나머지 칸도 채웠습니다`); } return ch;
}
/** 보내기 전: 빈 곳이 남았으면 한 번 멈춤(같은 글로 한 번 더 누르면 진행) */
function fillStop(c) {
  if (!c) return false; const ch = fillSync(c), ta = document.getElementById("msg-text");
  if (ch || (c.synced && Date.now() - c.synced < 1500)) { c.synced = 0; showToast("적은 값에 맞춰 글을 채웠습니다. 확인하고 한 번 더 눌러 주세요", { ms: 5000 }); return true; }
  const L = ta.value.split("\n").filter(l => BiseoFill.HOLE.test(l)); if (!L.length || c.needOk === ta.value) return false;
  c.needOk = ta.value; const nm = [...new Set(L.map(l => l.split(/[:：(]/)[0].replace(/^[-*#=>■\s]+/, "").trim() || "제목").map(x => x.slice(0, 12)))].slice(0, 4);
  showToast(`확인할 곳 ${L.length}군데가 남아 있습니다 (${nm.join(", ")}). 이대로 보내려면 한 번 더 눌러 주세요`, { ms: 6000 }); return true;
}
/** 준이 글을 쓴 때(보냄·복사·저장): 업무의 빈 칸에 넣고, 제품 성질과 말투를 기억. sent = 실제로 넘겼을 때만 자동 추정값도 업무에 확정 */
async function msgUse(sent) {
  const c = msgCur; if (!c) return; c.usedText = true; const v = document.getElementById("msg-text").value.replace(/\r/g, ""); c.did = c.did || [];
  try { const t = learnAuto(c, v); if (t) c.did.push(t); } catch (e) { console.error("learn", e); }
  if (!c.fts || c.toEdit) { if (msgCur === c) learnRow(); return; }
  const k = c.lk || c.kind, put = {}, set = (id, f, x) => { if (x) (put[id] = put[id] || {})[f] = x; }, own = new Set();
  const df = fillDiff(c, v);
  c.fts.forEach(t => { const h = fillHand[t.id] || {}; Object.keys(h).forEach(f => { if (BiseoFill.blank(t.orig, f)) { set(t.id, f, h[f]); own.add(t.id + f); } });
    if (sent) (t.auto || []).filter(a => (FILL_SHOW[k] || []).includes(a.f)).forEach(a => { if (!(put[t.id] || {})[a.f]) set(t.id, a.f, a.v); if (a.f === "receiver" && !(t.orig || {}).phone) set(t.id, "phone", t.details.phone); }); });
  df.filter(x => x.blank).forEach(x => { set(x.id, x.f, x.to); own.add(x.id + x.f); });
  BiseoFill.factsOf(k, v, c.fts).forEach(x => { const u = learnFact(x.f, x.k, x.f === "pal" ? x.v.join("x") : x.v); if (u) c.did.push({ text: `기억: ${x.k} ${BiseoFill.NAME[x.f]}${x.f === "pal" ? "" : " " + x.v}`, undo: u }); });
  c.fts.forEach(t => { const f = put[t.id] && put[t.id].factory; if (f && own.has(t.id + "factory")) BiseoFill.keysOf(t.details.product).forEach(p => { const u = learnFact("factory", p, f); if (u) c.did.push({ text: `기억: ${p} 공장 ${fillVal("factory", f)}`, undo: u }); }); });
  if (CLOUD()) for (const t of c.fts) { const p = put[t.id]; if (!p || !approvedTasks.some(x => x.id === t.id)) continue; await fillSave(c, t, p, false); }
  if (msgCur === c) learnRow(); else fillToast(c);
}
async function fillSave(c, t, vals, force) {
  try {
    const r = await Store.msgFill(t.id, vals, force); if (r === "skip") return;
    Object.keys(r).forEach(f => { t.orig = { ...t.orig, [f]: r[f].to }; }); const h = { ...fillHand }; delete h[t.id]; fillHand = h; t.auto = (t.auto || []).filter(a => !(a.f in r)); t.miss = (t.miss || []).filter(m => !(m.f in r));
    c.did.push({ text: `업무에 저장: ${Object.keys(r).map(f => `${BiseoFill.NAME[f]} ${fillVal(f, r[f].to)}`).join(", ")}`, undo: () => Store.undoFillJob(t.id, r) });
  } catch (e) { showToast("고친 값을 업무에 저장하지 못했습니다: " + (e.message || e)); }
}
/** 이미 값이 있던 칸: 준이 눌렀을 때만 바꿈 */
async function fillForce(c, df) {
  const by = {}; df.forEach(x => { (by[x.i] = by[x.i] || {})[x.f] = x.to; }); c.did = c.did || []; const n = c.did.length;
  for (const i of Object.keys(by)) await fillSave(c, c.fts[i], by[i], true);
  if (c.did.length > n) { c.forced = [...(c.forced || []), ...df.map(x => x.id + x.f + x.to)]; if (msgCur === c) fillRow(); else fillToast(c); }
}
async function fillUndo(c) {
  const l = (c.did || []).splice(0).reverse(); let bad = 0; for (const x of l) { try { if (x.undo && await x.undo() === "skip") bad++; } catch (e) { bad++; } }
  renderLearn(); if (msgCur === c) learnRow(); showToast(bad ? `되돌리지 못한 것이 ${bad}가지 있습니다(그사이 값이 바뀜)` : "되돌렸습니다");
}
function fillToast(c) { if (c.did && c.did.length && !c.told) { c.told = true; showToast(c.did.map(x => x.text).join(" · "), { label: "되돌리기", ms: 9000, run: () => fillUndo(c) }); } }
/** 창을 닫을 때: 한 일을 알리고, 업무에 반영하지 않은 값이 있으면 한 번 물음 */
function fillClose(c, v) {
  if (!c || !c.usedText) return; if (c.did && c.did.length && !c.told) setTimeout(() => fillToast(c), 50);
  const df = c.fts && CLOUD() ? fillDiff(c, v).filter(x => !x.blank && approvedTasks.some(t => t.id === x.id)) : []; if (!df.length) return;
  setTimeout(() => { if (!msgCur) showToast(`업무에는 ${df.map(x => `${BiseoFill.NAME[x.f]} ${fillVal(x.f, x.from) || "없음"}`).join(", ")}(으)로 남아 있습니다`, { label: "고친 값 반영", ms: 9000, run: () => fillForce(c, df) }); }, c.did && c.did.length ? 6000 : 300);
}
document.getElementById("msg-text") && document.getElementById("msg-text").addEventListener("blur", () => { if (msgCur) fillSync(msgCur); });
