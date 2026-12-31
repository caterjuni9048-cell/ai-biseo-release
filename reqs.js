/* 출고 발주 문자: 회사가 보낸 출고 발주 카톡·문자를 원문대로 모으고, 변경·취소 글과 출고 업무를 묶음(설계 docs/153). AI를 쓰지 않음. 글은 모두 textContent로 넣음 */
(function (root) {
  "use strict";
  const DOW = "일월화수목금토", DAY = 86400000;
  const kst = s => new Date(Date.parse(s) + 9 * 3600000).toISOString();
  const today = () => new Date(Date.now() + 9 * 3600000).toISOString().slice(0, 10);
  const add = (d, n) => new Date(Date.parse(d + "T00:00:00Z") + n * DAY).toISOString().slice(0, 10);
  const gap = (a, b) => Math.round((Date.parse(a + "T00:00:00Z") - Date.parse(b + "T00:00:00Z")) / DAY);
  const dow = d => DOW[new Date(d + "T00:00:00Z").getUTCDay()];
  const md = d => d ? `${+d.slice(5, 7)}/${+d.slice(8, 10)}(${dow(d)})` : "";
  const at = s => { const k = kst(s); return `${md(k.slice(0, 10))} ${k.slice(11, 16)}`; };
  const flat = s => String(s === null || s === undefined ? "" : s).replace(/[\u2066-\u2069\u200b-\u200f\ufeff]/g, "").replace(/\s+/g, "");
  const clean = s => String(s || "").replace(/[\u2066-\u2069\u200b-\u200f\ufeff]/g, "").replace(/[\u00a0\u3000]/g, " ").replace(/\r/g, "");
  const round = n => Math.round(n * 1000) / 1000;

  // ---------- 글 읽기 ----------
  function real(y, m, d) { const x = new Date(Date.UTC(y, m - 1, d)); return x.getUTCMonth() === m - 1 && x.getUTCDate() === d ? x.toISOString().slice(0, 10) : ""; }
  /** 글 속 날짜들 [{i, n, date, end?, fix?}]. base = 글을 받은 날. 해가 없으면 base에 가장 가까운 해 */
  function dates(text, base) {
    const out = [], by = +base.slice(0, 4), t = String(text);
    const near = (m, d) => [by - 1, by, by + 1].map(y => real(y, m, d)).filter(Boolean).sort((a, b) => Math.abs(gap(a, base)) - Math.abs(gap(b, base)))[0] || "";
    const put = (m, date, x) => { if (date && !out.some(o => m.index < o.i + o.n && o.i < m.index + m[0].length)) out.push({ i: m.index, n: m[0].length, date, ...x }); };
    // 요일이 날짜와 다르고 지난 날이면 달을 잘못 적은 것(10/17(목) → 12/17(목)). 화면에 그렇게 봤다고 적음
    const fixed = (date, d, w) => { if (!date || !w || dow(date) === w || gap(date, base) >= -7) return null; for (let k = 0; k <= 14; k++) { const c = add(base, k); if (+c.slice(8, 10) === d && dow(c) === w) return c; } return null; };
    const W = "(?:\\s*\\(?\\s*([일월화수목금토])(?:요일|\\s*\\)|(?=\\s|$)))?";
    for (const m of t.matchAll(new RegExp("(?:(20\\d{2}|\\d{2})\\s*년\\s*)?(\\d{1,2})\\s*월\\s*(\\d{1,2})\\s*일" + W + "(?:\\s*[~-]\\s*(\\d{1,2})\\s*일)?", "g"))) {
      const y = m[1] ? +m[1] % 100 + 2000 : 0, date = y ? real(y, +m[2], +m[3]) : near(+m[2], +m[3]), f = fixed(date, +m[3], m[4]);
      put(m, f || date, { ...(f ? { fix: `${+m[2]}/${+m[3]}(${m[4]})` } : {}), ...(m[5] && date ? { end: date.slice(0, 8) + m[5].padStart(2, "0") } : {}) });
    }
    for (const m of t.matchAll(new RegExp("(?<![\\d/.-])(\\d{1,2})\\s*/\\s*(\\d{1,2})(?![\\d/])" + W, "g"))) if (+m[1] <= 12 && +m[2] <= 31) { const date = near(+m[1], +m[2]), f = fixed(date, +m[2], m[3]); put(m, f || date, f ? { fix: `${+m[1]}/${+m[2]}(${m[3]})` } : {}); }
    for (const m of t.matchAll(new RegExp("(?<![\\d월]\\s?)(\\d{1,2})\\s*일" + W, "g"))) { for (let k = -1; k <= 27; k++) { const c = add(base, k); if (+c.slice(8, 10) === +m[1]) { if (!m[2] || dow(c) === m[2]) put(m, c, {}); break; } } }
    for (const m of t.matchAll(/오늘|금일|내일|낼|명일|모레/g)) put(m, add(base, /오늘|금일/.test(m[0]) ? 0 : m[0] === "모레" ? 2 : 1), {});
    for (const m of t.matchAll(/(?<![가-힣])([일월화수목금토])요일/g)) { for (let k = 0; k < 7; k++) { const c = add(base, k); if (dow(c) === m[1]) { put(m, c, {}); break; } } }
    return out.sort((a, b) => a.i - b.i);
  }
  /** 시각 → "06:30" / "당착" / "" */
  function clock(s) {
    const m = /(오전|오후|새벽|아침|저녁|밤|낮)?\s*(\d{1,2})\s*(?:시(?!\s*(?:간|흥))(?:\s*(반)|\s*(\d{1,2})\s*분?)?|:\s*(\d{2}))/.exec(String(s));
    if (!m) return /당착/.test(s) ? "당착" : "";
    let h = +m[2]; const mi = m[3] ? 30 : +(m[4] || m[5] || 0); if (/오후|저녁|밤/.test(m[1] || "") && h < 12) h += 12;
    return h > 23 || mi > 59 ? "" : `${String(h).padStart(2, "0")}:${String(mi).padStart(2, "0")}`;
  }
  const clockText = c => !c || c === "당착" ? c : (h => `${h < 12 ? "오전" : "오후"} ${h > 12 ? h - 12 : h}시${c.slice(3) === "00" ? "" : ` ${+c.slice(3)}분`}`)(+c.slice(0, 2));
  const GENERIC = /몰탈|모르타르|제품|품목|수량|마감재|총/g;
  /** 제품 비교값: 콘쉴드=콘실드, 리파인 벽체용="리파인|벽". 몰탈처럼 어느 제품인지 모르는 말뿐이면 "" */
  function pkey(name) {
    const s = String(name || ""), use = /벽/.test(s) ? "벽" : /바닥|\(\s*바\s*\)/.test(s) ? "바닥" : "";
    const k = s.replace(/\([^()]*\)/g, " ").replace(/(?:벽체|바닥)용?|(^|\s)벽(?=\s|$)/g, " ").replace(GENERIC, " ").replace(/브이(?=\s*[쉴실])/g, "V").replace(/실드/g, "쉴드").replace(/RHEA/gi, "레아").replace(/하이퍼쉴드|충진형용?/g, "충진").replace(/[^0-9A-Za-z가-힣]/g, "").toUpperCase();
    return k + (use ? "|" + use : "");
  }
  const LABEL = /^[\s*※\-]*((?:공\s*사\s*명)|납품\s*장소|도착지|주소|물건\s*받을\s*곳|\(?받는\s*곳\)?|하차지|납품\s*일자|도착\s*일시|일시|예상\s*날짜|인수자|받는\s*이|연락처|품목|제품|수량|특[이기]\s*사항|거래명세표|운임)\s*(?:[:：]|(?=\)?\s*$))\s*/;
  const PLACE = /납품\s*장소|도착지|주소|받을\s*곳|받는\s*곳|하차지/, WHEN = /납품\s*일자|도착\s*일시|^일시|예상/;
  const CITY = "서울|경기|인천|부산|대구|대전|광주|울산|세종|강원|충청|충남|충북|전라|전남|전북|경상|경남|경북|제주";
  const ADDR = new RegExp(`(?:^|[\\s(])(?:(?:${CITY})[가-힣]*\\s+[가-힣]|[가-힣]{1,4}(?:구|군)\\s+[가-힣0-9])`);
  const UNIT = /(\d+(?:\.\d+)?)\s*(톤|말|통|포|세트|셋트)(?!\s*(?:이상\s*)?(?:차량|차|카고|윙|트럭))/g;
  /** 글 한 토막에서 제품·수량만. 날짜·시각과 "(960포)" 같은 풀이는 뺌 */
  function qtys(line, base, head) {
    let s = line; for (const d of dates(line, base).reverse()) s = s.slice(0, d.i) + " " + s.slice(d.i + d.n);
    s = s.replace(/(?:오전|오후|새벽|아침|저녁)?\s*\d{1,2}\s*시(?:\s*반|\s*\d{1,2}\s*분?)?|\d{1,2}:\d{2}/g, " ").replace(/도착\s*예정|도착|당착/g, " ")
      .replace(/\(([^()]*)\)/g, (m, x) => /^\s*(?:벽체?|바닥?|충진형?)용?\s*$/.test(x) ? m : /\d|명|씩|동양|무지/.test(x) ? " " : m).replace(/\d+\s*(?:빠렛트?|파레트|파렛트|팔레트|빠레트|PLT)/gi, " ");
    const out = []; let p = 0;
    for (const m of s.matchAll(UNIT)) {
      let n = s.slice(p, m.index).replace(/^[\s,·/+&*~:)\]-]+|[\s,·/+:~(\-–]+$/g, "").replace(/^\d+\)\s*/, "").replace(/^(?:[일월화수목금토]|각)(?=\s|$)/, "").replace(/\s+/g, " ").trim(); p = m.index + m[0].length;
      if (/송장|표기/.test(n)) continue;
      const k0 = pkey(n).split("|")[0]; if (head && !k0) n = `${head}${n ? " " + n : ""}`;
      out.push({ name: n, n: +m[1], u: m[2] === "셋트" ? "세트" : m[2], key: pkey(n) });
    }
    return out;
  }
  /** 도착지 비교값: 도로명+번호, 없으면 동+번지 */
  function dkey(dest) {
    const s = String(dest || "").replace(/(로|길)\s+(\d+(?:번|[가-힣])?길)/g, "$1$2").replace(/(로|길)\s*(\d+[가-힣]?길)/g, "$1$2");
    const a = /([가-힣][가-힣0-9]*(?:로|길))\s*(\d+(?:-\d+)?)(?!\d*\s*[가-힣]?(?:길|로|층|호))/.exec(s) || /([가-힣]+동)\s*(\d+(?:-\d+)?)/.exec(s);
    return a ? a[1] + a[2] : "";
  }
  const gu = s => [...String(s || "").matchAll(/([가-힣]{1,4}(?:구|군|시))(?![가-힣])/g)].map(m => m[1]).filter(w => !new RegExp(`^(?:${CITY})`).test(w));
  /** 두 도착지: 2 = 같음, 1 = 한쪽이 비었거나 같은 구, 0 = 다름 */
  function place(a, b) { const x = dkey(a), y = dkey(b); if (x && y && x === y) return 2; const g = gu(a), h = gu(b); return !g.length || !h.length || g.some(w => h.includes(w)) ? 1 : 0; }
  const NOT = /추가\s*생산|현재고|재고\s*맞춤|회수|입고|원료|지대/, ASK = /\?\s*$/;
  const NOISE = /^(?:(?:네|넵|넹|예|응|ㅇ+|감사(?:합니다|요|해요)?|수고(?:하세요|하셨습니다)?|알겠습니다|확인(?:했습니다|하겠습니다)?|좋아요)[\s.,!~^ㅎㅋ]*)+$|^(?:네\s*)?감사합니다|^(?:사진|동영상|이모티콘)[^\n]*(?:보냈습니다)|^파일\s*:|^지금 전화를|저장되었습니다$|전화\s*주세요|^문자로/;
  /** 글 하나 → 발주들(없으면 []). 공사명·납품장소가 되풀이되거나 날짜+수량 줄이 여럿이면 나눔 */
  function parse(body, base) {
    const text = clean(body).trim(); if (!text || NOT.test(text) || ASK.test(text)) return [];
    const lines = text.split("\n").map(x => x.trim());
    const lab = l => { const m = LABEL.exec(l); return m ? m[1].replace(/\s+/g, "").replace(/[()]/g, "") : ""; };
    const one = ls => {
      const o = { items: [], real: [], date: "", clock: "", dest: "", fix: "", end: "" }, h1 = ls.find(l => l) || "", g = /([가-힣A-Za-z]{2,10})\s*공법/.exec(ls.join("\n"));
      const head = g ? g[1] : h1.length <= 12 && !/[\d:]/.test(h1) && !LABEL.test(h1) && !/발주|수정|변경|추가|도착/.test(h1) ? h1.replace(/[()]/g, "") : "";
      let mode = "on", want = "", when = null;
      const setWhen = (l, sure) => { const ds = dates(l, base); if (!ds.length || when && (when.sure || !sure)) return; when = { sure }; Object.assign(o, { date: ds[0].date, fix: ds[0].fix || "", end: ds[0].end || "", clock: clock(l.slice(ds[0].i + ds[0].n)) || clock(l) }); };
      for (const l of ls) {
        if (!l) { if (mode === "real" && o.real.length) mode = "off"; continue; }
        const k = lab(l), v = k ? l.replace(LABEL, "") : l;
        if (want && !k) { o.dest = l.replace(/\s+/g, " "); want = ""; mode = "on"; continue; }
        if (k) { mode = /특[이기]사항|거래명세표|운임|공사명|인수자|받는이|연락처/.test(k) ? "off" : PLACE.test(k) ? "place" : WHEN.test(k) ? "when" : "on"; if (mode === "off") continue; }
        else if (/^[*※\s]*(?:송장|거래명세)|^[*※]\s*첫/.test(l)) { mode = "off"; continue; }
        else if (/(?:제품\s*)?(?:실\s*출고|제품\s*출고)\s*(?:수량)?\s*(?:는|은)/.test(l)) { mode = "real"; o.real.push(...qtys(l.replace(/^.*?(?:는|은)/, "").replace(/(으로|로)?\s*출고.*$/, ""), base, head)); continue; }
        if (mode === "off") continue;
        if (mode === "place") { if (v) o.dest = v.replace(/\s+/g, " "); else want = "y"; mode = "on"; continue; }
        if (mode === "when") { setWhen(v, true); mode = "on"; continue; }
        if (mode === "real") { o.real.push(...qtys(l, base, head)); continue; }
        const q = qtys(v.replace(/\s*\/\s*송장.*$/, ""), base, head);
        if (/도착|당착/.test(l) || dates(l, base).length) setWhen(l, /도착|당착/.test(l));
        if (!q.length && !k) { if (!o.dest && ADDR.test(l) && !/공사/.test(l)) o.dest = l.replace(/\s+/g, " "); else if (o.dest && /^\([^)]*\)$/.test(l) && !/당착|도착/.test(l)) o.dest += " " + l; }
        o.items.push(...q);
      }
      if (!o.clock && o.date) { const c = ls.map(l => /^각\s/.test(l) || /도착/.test(l) ? clock(l) : "").find(Boolean); if (c) o.clock = c; }
      return o;
    };
    const ok = o => o.items.length > 0 && !!o.date;
    // 칸 모양이 되풀이되는 글
    const first = ["공사명", "납품장소"].map(n => lines.map((l, i) => lab(l.replace(/^수정\s*/, "")) === n ? i : -1).filter(i => i >= 0)).find(a => a.length > 1);
    if (first) { const top = lines.slice(0, first[0]).join(" "), rows = first.map((s, i) => one([...(i || /공법/.test(top) ? lines.slice(0, first[0]) : []), ...lines.slice(i ? s : 0, first[i + 1])])).filter(ok); if (rows.length) return rows; }
    // 날짜 + 수량 줄이 여럿("12월29일 화 25.5톤")
    const all = one(lines), rows = lines.filter(l => !LABEL.test(l) && dates(l, base).length === 1 && qtys(l, base, "").length);
    if (rows.length > 1 && all.items.length === rows.length) return rows.map((l, i) => ({ ...all, items: [all.items[i]], real: [], date: dates(l, base)[0].date, clock: clock(l) || all.clock }));
    return ok(all) ? [all] : [];
  }
  const itemText = xs => xs.map(x => `${x.name || "제품 미표기"} ${x.n}${x.u}`).join(", ");
  const tons = xs => { const t = xs.filter(x => x.u === "톤"), p = xs.filter(x => x.u === "포"); return t.length ? round(t.reduce((a, x) => a + x.n, 0)) : p.length ? round(p.reduce((a, x) => a + x.n * 25 / 1000, 0)) : null; };   // 몰탈 1포 25kg
  const keys = o => [...new Set([...o.items, ...o.real].map(x => x.key))];
  /** 제품이 같은가: 이름을 모르는 쪽이 있으면 같다고 봄. 벽체와 바닥은 다름 */
  function sameProd(a, b) {
    const n = k => k.split("|"), hit = (x, y) => { const [p, u] = n(x), [q, w] = n(y); return (!u || !w || u === w) && (!p || !q || p === q || (Math.min(p.length, q.length) >= 2 && (p.includes(q) || q.includes(p)))); };
    return !a.length || !b.length || a.some(x => b.some(y => hit(x, y)));
  }

  /** 이름이 적힌 제품끼리 실제로 겹치는가(모르는 이름끼리는 false) */
  const knownProd = (a, b) => { const f = ks => ks.filter(k => k.split("|")[0]), x = f(a), y = f(b); return x.length > 0 && y.length > 0 && sameProd(x, y); };

  // ---------- 회사 ----------
  function firms(org, aliases) {
    const cs = (org && org.companies || []).filter(c => c && c.name);
    return cs.map(c => { const short = String(c.name).slice(0, 2), uniq = cs.filter(x => String(x.name).startsWith(short)).length === 1; return { name: c.name, keys: [c.name, ...(c.alias || []), ...(aliases || []).filter(a => a.kind === "거래처" && a.canonical === c.name).map(a => a.alias), ...(uniq && String(c.name).length >= 4 ? [short] : [])].map(flat).filter(k => k.length >= 2) }; });
  }
  const inFirm = (s, fs) => { const t = flat(s), f = t && fs.find(x => x.keys.some(k => t.includes(k))); return f ? f.name : ""; };
  const isFile = m => /_.*_|\.(?:xlsx?|pdf|hwpx?|docx?)$/i.test(flat(m.sender)), isBoss = m => /에스알티엔씨/.test(flat(m.sender));

  // ---------- 묶기 ----------
  const CHANGE = /수정|변경|취소|밀[리린려]|연기|미루|미뤄|앞당|보류|같이\s*보내|추가/, HARD = /취소|밀[리린려]|연기|미루|미뤄|앞당|보류|(?:도착|출고|납품|수량|일정|날짜|시간|주소|장소)[^\n]{0,14}(?:수정|변경)|(?:수정|변경)[^\n]{0,14}(?:도착|출고|납품|수량|일정|날짜|시간|주소|장소)|송장/;
  const CANCEL = /취소(?!\s*(?:하고|하시고|한\s*뒤|한\s*후|후|뒤|하지|아니|아님|없))/;   // "기존 건 취소하고 아래로"는 새 발주
  const STOP = /^(?:출고건?|도착건?|도착지|도착시간|변경|수정|취소|송장|부탁|합니다|부탁합니다|발주|납품|현장|제품|추가|같이|보내주세요|일정|수량|때문에?|때문|배차시간|지게차|변경됨|오늘|내일|정도|오전|오후|나머지|자재|몰탈|서울시?|수도|예정|요청|드립니다|부탁드립니다|배차|차량|시간)$/;
  function words(s) {
    return [...new Set(clean(s).split(/[\s,.()~!?/]+/).map(w => w.replace(/(?:으로|에서|까지|부터|이요|이네요|은|는|이|가|을|를|로|도|건|오)$/, "")).filter(w => w.length >= 2 && !STOP.test(w) && !/^\d+(?:시|분|일|월|요일)?|^[일월화수목금토]요일/.test(w)))];
  }
  const tonWords = s => [...String(s).matchAll(/(\d+(?:\.\d+)?)\s*톤/g)].map(m => +m[1]);
  /** 앞 값과 달라진 것. 새 글에 없는 값은 그대로 둠 */
  function merge(o, n) {
    const ch = [], put = (l, a, b) => { if (b && flat(a) !== flat(b)) ch.push(a ? `${l} ${a} → ${b}` : `${l} ${b}`); };
    if (n.date && n.date !== o.date) { put("도착일", md(o.date), md(n.date)); o.date = n.date; o.end = n.end || ""; o.fix = n.fix || ""; }
    if (n.clock && n.clock !== o.clock) { put("시각", clockText(o.clock), clockText(n.clock)); o.clock = n.clock; }
    if (n.items && n.items.length) { const sig = xs => xs.map(x => x.key + x.n + x.u).sort().join(); if (sig(o.items) !== sig(n.items)) { put("수량", itemText(o.items), itemText(n.items)); o.items = n.items; } }
    if (n.real && n.real.length) { const a = itemText(o.real), b = itemText(n.real); put("실출고", a, b); o.real = n.real; }
    if (n.dest && (!dkey(o.dest) || dkey(n.dest) && dkey(n.dest) !== dkey(o.dest)) && flat(n.dest) !== flat(o.dest)) { put("도착지", o.dest, n.dest); o.dest = n.dest; }
    return ch;
  }
  /**
   * 글 → { orders, checks(어느 발주인지 확인), asks(회사 확인), off(제외한 글) }
   * d = { msgs, tasks, props, org, aliases, over: {글id#번호: {off, to, alone, co}} }
   */
  function build(d) {
    const fs = firms(d.org, d.aliases), over = d.over || {}, orders = [], checks = [], asks = [], off = [], last = {}, byKey = {};
    const tasks = (d.tasks || []).map(t => readTask(t, fs)), props = new Map();
    (d.props || []).forEach(p => (p.origin_ids || []).forEach(i => { if (!props.has(i)) props.set(i, []); props.get(i).push(p); }));
    const msgs = [...(d.msgs || [])].filter(m => !m.outgoing && m.source !== "call" && !isFile(m)).sort((a, b) => Date.parse(a.sent_at) - Date.parse(b.sent_at) || String(a.id).localeCompare(String(b.id)));
    const vendorCo = m => { for (const p of props.get(m.id) || []) { const c = inFirm(p.vendor, fs) || inFirm(p.details && p.details.company, fs); if (c) return c; } return ""; };
    for (const m of msgs) {
      const text = clean(m.body).trim(), base = kst(m.sent_at).slice(0, 10), room = flat(m.room || m.sender).replace(/\d+명$/, "");
      if (!text || NOISE.test(text)) continue;
      let co = inFirm(m.room, fs) || inFirm(m.sender, fs); const boss = !co && isBoss(m); if (!co && !boss) continue;
      let found = parse(text, base); if (boss) found = found.filter(o => o.dest);   // 사장님 글은 주소까지 있어야 발주로 봄(원료 입고·생산 이야기와 구분)
      if (found.length) {
        const made = [], stop = CANCEL.test(text);   // 발주 양식을 그대로 붙인 취소 글. 여러 건이면 어느 건인지 몰라 표시만 함
        found.forEach((o, i) => {
          const key = `${m.id}#${i}`, ov = over[key] || {}; let c = ov.co || co;
          if (!c) { const t = tasks.filter(t2 => t2.co && fits(o, t2, "")); c = t.length ? t[0].co : vendorCo(m); }
          const ev = { key, m, kind: "발주", changes: [], auto: true };
          if (ov.off) { off.push({ ...ev, o, co: c }); return; }
          if (!c) { asks.push({ ...ev, o, guess: (props.get(m.id) || []).map(p => p.vendor).find(v => v && v !== "미확인" && !isBoss({ sender: v })) || "" }); return; }
          const pool = orders.filter(x => x.co === c && gap(base, kst(x.at).slice(0, 10)) <= 30);
          let to = ov.to ? byKey[ov.to] : null;
          if (!to && !ov.alone) {
            const same = pool.filter(x => x.date === o.date && sameProd(keys(x), keys(o)) && (knownProd(keys(x), keys(o)) || dkey(o.dest) && dkey(x.dest) === dkey(o.dest)) && (dkey(x.dest) && dkey(o.dest) ? dkey(x.dest) === dkey(o.dest) : place(x.dest, o.dest) > 0));
            to = same[same.length - 1] || null;
            if (!to && /^\W*(?:수정|변경)/.test(text)) {   // '수정'으로 시작하는데 날짜가 다름 = 날짜 변경. 맞는 발주가 하나일 때만
              const near = pool.filter(x => x.date >= base && !x.cancel && sameProd(keys(x), keys(o)) && dkey(x.dest) && dkey(x.dest) === dkey(o.dest)); to = near.length === 1 ? near[0] : null;
            }
          }
          if (stop && found.length === 1 && !ov.alone) {
            if (to) { to.cancel = true; to.events.push({ ...ev, kind: "취소", changes: ["발주 취소"], auto: !ov.to }); byKey[key] = to; made.push(to); }
            else checks.push({ ...ev, kind: "취소", co: c, live: pool.filter(x => x.date >= base && !x.cancel).map(x => x.key) });
            return;
          }
          if (to) { const ch = merge(to, o); if (to.cancel) { to.cancel = false; ch.unshift("취소 뒤 다시 발주"); } if (stop) to.ask = true; to.events.push({ ...ev, kind: ch.length ? "변경" : "다시 보냄", changes: ch, auto: !ov.to }); byKey[key] = to; made.push(to); return; }
          const n = { ...o, items: [...o.items], real: [...o.real], key, co: c, at: m.sent_at, cancel: false, ask: stop, events: [ev], many: found.length }; orders.push(n); byKey[key] = n; made.push(n);
        });
        if (made.length) last[room] = { t: Date.parse(m.sent_at), orders: [...new Set(made)] };
        continue;
      }
      // 발주 모양이 아닌 글: 변경·취소·덧붙임
      const key = `${m.id}#0`, ov = over[key] || {}, lr = last[room], fresh = lr && Date.parse(m.sent_at) - lr.t <= 30 * 60000 ? lr.orders : [];
      if (!ov.to && !ov.off && (ASK.test(text) || NOT.test(text) || text.length > 300)) continue;
      const change = CHANGE.test(text), hard = HARD.test(text), ev = { key, m, kind: /취소/.test(text) ? "취소" : change ? "변경" : "덧붙임", changes: [], auto: true };
      let to = ov.to ? byKey[ov.to] || null : null;
      co = ov.co || co || (fresh.length ? fresh[0].co : vendorCo(m));
      if (!to) {
        if (!change && !hard && !fresh.length) continue;
        if (!co) continue;
        if (ov.off) { off.push({ ...ev, co }); continue; }
        const live = orders.filter(x => x.co === co && x.date >= base && !x.cancel && gap(base, kst(x.at).slice(0, 10)) <= 30), ws = words(text), tw = tonWords(text.replace(/송장[^\n]*$/, ""));
        const hit = live.filter(x => { const s = flat(x.events.map(e => e.m.body).join("\n")); return ws.some(w => s.includes(flat(w))) || tw.some(n => x.items.some(i => i.u === "톤" && i.n === n)); });
        if (change || hard) to = hit.length === 1 ? hit[0] : !hit.length && fresh.length === 1 ? fresh[0] : hit.length > 1 && fresh.length === 1 && hit.includes(fresh[0]) ? fresh[0] : null;
        else to = fresh.length === 1 ? fresh[0] : null;
        if (!to) { if (hard || (change && fresh.length)) checks.push({ ...ev, co, live: (hit.length ? hit : live).map(x => x.key) }); continue; }
      } else if (ov.off) { off.push({ ...ev, co }); continue; }
      const ds = dates(text, base), n = {};
      if (/취소/.test(text)) { to.cancel = true; ev.changes.push("발주 취소"); }
      else if (/밀[리린려]|연기|미루|미뤄|보류/.test(text)) ev.changes.push(ds.length ? "" : "일정 연기 안내(날짜 미정)");
      if (change && ds.length === 1 && !/취소/.test(text)) n.date = ds[0].date;
      if (/도착\s*시간|시[^\n]{0,8}(?:변경|수정)/.test(text) || n.date) n.clock = clock(text);
      if (!/취소/.test(text) && (ADDR.test(text) || /경동/.test(text)) && (dkey(text) || /경동/.test(text))) n.dest = text.split("\n").find(l => ADDR.test(l) || /경동/.test(l)).replace(/^\s*\[지도\]\s*/, "").trim();
      ev.changes = [...ev.changes.filter(Boolean), ...merge(to, n)]; if (ev.kind === "덧붙임" && ev.changes.length) ev.kind = "변경"; ev.auto = !ov.to;
      if (ev.kind === "변경" && !ev.changes.length) ev.changes = [`"${text.replace(/\s+/g, " ").slice(0, 60)}"`];   // 값으로 못 읽은 변경은 글 그대로
      to.events.push(ev); byKey[key] = to;
    }
    link(orders, tasks, props);
    return { orders, checks, asks, off, firms: fs.map(f => f.name) };
  }
  // ---------- 출고 업무 연결 ----------
  function readTask(t, fs) {
    const d = t.details || {}, base = t.task_date, ds = dates(d.arrive || "", base), its = String(d.product || "").trim() ? qtys(String(d.product).replace(/\n/g, ", "), base, "") : [];
    return { t, id: t.id, date: ds.length ? ds[0].date : "", items: its, keys: [...new Set(its.map(x => x.key))], tons: tons(its), dest: String(d.dest || ""), co: inFirm(t.vendor, fs) || inFirm(d.company, fs), day: t.task_date, live: t.status === "정상" };
  }
  function fits(o, t, co) {
    if (co && t.co && t.co !== co) return false;
    if (t.date ? t.date !== o.date && !(o.end && t.date > o.date && t.date <= o.end) : !(gap(o.date, t.day) >= 0 && gap(o.date, t.day) <= 2)) return false;
    return t.keys.length > 0 && sameProd(keys(o), t.keys) && place(o.dest, t.dest) > 0;
  }
  function link(orders, tasks, props) {
    const taken = new Set(), pick = xs => { const e = xs.filter(x => x[1] === 2); return (e.length ? e : xs).map(x => x[0]); };
    for (const o of orders) {
      const c = tasks.filter(t => fits(o, t, o.co)).map(t => [t, place(o.dest, t.dest)]), live = pick(c.filter(x => x[0].live));
      o.links = live.length ? live : pick(c.filter(x => !x[0].live)); o.moved = false;
    }
    // 한 업무가 여러 발주에 맞으면 가장 잘 맞는 발주에만(도착지 → 도착일 적힘 → 톤수)
    const claim = new Map(); orders.forEach(o => o.links.forEach(t => { if (!claim.has(t)) claim.set(t, []); claim.get(t).push(o); }));
    claim.forEach((os, t) => {
      taken.add(t.id); if (os.length < 2) return;
      const score = o => (place(o.dest, t.dest) === 2 ? 8 : 0) + (tons(o.items) !== null && tons(o.items) === t.tons || tons(o.real) !== null && tons(o.real) === t.tons ? 4 : 0) + (!t.date && gap(o.date, t.day) === 1 ? 2 : 0) + (knownProd(keys(o), t.keys) ? 1 : 0), top = Math.max(...os.map(score));
      os.filter(o => score(o) < top).forEach(o => { o.links = o.links.filter(x => x !== t); });
    });
    for (const o of orders.filter(x => !x.links.some(t => t.live))) {   // 업무 쪽 날짜만 바뀐 것
      const ids = new Set(o.events.flatMap(e => (props.get(e.m.id) || []).map(p => p.id)));
      const c = tasks.filter(t => t.live && !taken.has(t.id) && t.date && t.keys.length && (!t.co || t.co === o.co) && sameProd(keys(o), t.keys) && t.t.created_at >= o.at && Math.abs(gap(t.date, o.date)) <= 14
        && (dkey(o.dest) && dkey(o.dest) === dkey(t.dest) || (ids.has(t.t.proposal_id) && place(o.dest, t.dest) > 0))).sort((a, b) => Math.abs(gap(a.date, o.date)) - Math.abs(gap(b.date, o.date)));
      if (c.length) { o.links = [c[0]]; o.moved = true; taken.add(c[0].id); }
    }
    for (const o of orders) {
      const live = o.links.filter(t => t.live), t = tons(o.real.length ? o.real : o.items), sum = live.length && live.every(x => x.tons !== null) ? round(live.reduce((a, x) => a + x.tons, 0)) : null;
      o.warn = o.ask && !o.cancel ? ["취소라는 말이 있는 글입니다. 원문을 확인하세요"] : [];
      if (o.moved) o.warn.push(`출고 업무는 ${md(live[0].date)} 도착으로 되어 있음`);
      if (!o.cancel && t !== null && sum !== null && t !== sum) o.warn.push(`수량이 다름: 발주 ${t}톤, 출고 업무 ${sum}톤`);
      if (o.cancel && live.some(x => !x.t.done)) o.warn.push("취소한 발주인데 출고 업무가 남아 있음");
      o.state = o.cancel ? "취소" : live.length ? (live.every(x => x.t.done) ? "출고 완료" : live.some(x => x.t.done) ? "일부 완료" : "출고 예정") : o.links.length ? "출고 취소됨" : "출고 업무 없음";
    }
  }
  const api = { dates, clock, clockText, pkey, dkey, place, parse, itemText, tons, build, today, md };
  if (typeof module !== "undefined" && module.exports) { module.exports = api; return; }

  // ---------- 화면 ----------
  const $ = id => document.getElementById(id);
  function el(tag, cls, text, kids) { const n = document.createElement(tag); if (cls) n.className = cls; if (text !== undefined && text !== null) n.textContent = text; (kids || []).forEach(k => k && n.appendChild(k)); return n; }
  function btn(text, cls, fn) { const b = el("button", "btn btn-sm" + (cls ? " " + cls : ""), text); b.type = "button"; b.addEventListener("click", fn); return b; }
  const say = (m, o) => window.showToast && window.showToast(m, o);
  const ready = () => typeof Store !== "undefined" && Store.enabled && Store.user;
  let data = null, view = null, err = "", loading = false, again = false, tab = "", old = false, showOff = false, pick = "", busy = false; const opened = {};
  try { tab = localStorage.getItem("biseo_req_tab") || ""; } catch (e) {}

  async function load() {
    if (!ready()) { paint(); return; }
    if (loading) { again = true; return; } loading = true;
    try { data = await Store.reqData(); view = build(data); err = ""; }
    catch (e) { err = data ? "새로 읽지 못해 앞서 읽은 값을 보여 줍니다." : "발주 문자를 읽지 못했습니다. 인터넷 연결을 확인해 주세요."; }
    finally { loading = false; paint(); if (again) { again = false; load(); } }
  }
  async function put(key, v, msg, prev) {
    if (busy) return; busy = true;
    try {
      await Store.reqOver(key, v); if (v) data.over[key] = v; else delete data.over[key]; view = build(data); pick = "";
      say(msg, prev === undefined ? undefined : { label: "되돌리기", ms: 7000, run: () => put(key, prev, "되돌렸습니다") });
    } catch (e) { say("저장하지 못했습니다. 인터넷 연결을 확인해 주세요"); }
    finally { busy = false; paint(); }
  }
  const change = (key, v, msg) => { const p = data.over[key] || null; put(key, v, msg, p); };
  const keepCo = key => { const c = (data.over[key] || {}).co; return c ? { co: c } : {}; };
  const TONE = { "출고 예정": "go", "일부 완료": "go", "출고 완료": "done", "취소": "stop", "출고 취소됨": "stop" };
  const label = o => `${md(o.date)} ${itemText(o.items)}`;
  function mover(ev, co, cur) {   // 어느 발주에 붙일지 고르기
    const box = el("div", "rq-pick"), xs = view.orders.filter(o => o.co === co && o !== cur && Date.parse(o.at) <= Date.parse(ev.m.sent_at) && gap(kst(ev.m.sent_at).slice(0, 10), kst(o.at).slice(0, 10)) <= 45).sort((a, b) => b.date.localeCompare(a.date)).slice(0, 12);
    box.append(el("div", "muted", xs.length ? "어느 발주의 글인지 고르세요" : "앞서 온 발주가 없습니다"));
    xs.forEach(o => box.append(btn(`${label(o)}${o.dest ? ` · ${o.dest}` : ""}`, "rq-opt", () => change(ev.key, { ...keepCo(ev.key), to: o.key }, "발주에 붙였습니다"))));
    box.append(btn("닫기", "", () => { pick = ""; paint(); })); return box;
  }
  function source(ev, o, co) {
    const m = ev.m, box = el("div", "rq-msg" + (ev.kind === "발주" ? "" : " rq-sub"));
    box.append(el("div", "rq-when", "", [el("b", "rq-kind", ev.kind), el("span", "", `${at(m.sent_at)} · ${m.source === "sms" ? "문자" : "카톡"} · ${clean(m.sender)}${m.room ? ` · ${clean(m.room)}` : ""}`)]));
    if (ev.changes.length) box.append(el("div", "rq-chg", ev.changes.join(" / ")));
    if (ev.kind === "다시 보냄" && !opened["t" + ev.key]) box.append(el("div", "muted", "앞 글과 같은 내용"), btn("글 보기", "po-small", () => { opened["t" + ev.key] = true; paint(); }));   // 같은 긴 글이 되풀이되지 않게
    else box.append(el("div", "rq-text", clean(m.body)));
    const bar = el("div", "po-btns"), firstOne = o && o.events[0] === ev;
    if (co && !(firstOne && o.events.length > 1)) bar.append(btn(o ? "다른 발주로 이동" : "발주 선택", "po-small", () => { pick = pick === ev.key ? "" : ev.key; paint(); }));
    if (o && !firstOne && parse(m.body, kst(m.sent_at).slice(0, 10)).length) bar.append(btn("따로 보기", "po-small", () => change(ev.key, { ...keepCo(ev.key), alone: true }, "따로 나눴습니다")));
    if (!(firstOne && o.events.length > 1)) bar.append(btn("목록에서 제외", "po-small", () => change(ev.key, { ...keepCo(ev.key), off: true }, "목록에서 제외했습니다")));
    bar.querySelectorAll("button").forEach(b => b.disabled = busy); if (bar.childNodes.length) box.append(bar);
    if (pick === ev.key) box.append(mover(ev, co, o));
    return box;
  }
  function card(o) {
    const now = today(), future = (o.end || o.date) >= now, box = el("div", "po-card" + (future && !o.cancel ? "" : " po-past"));
    const none = o.state === "출고 업무 없음";
    box.append(el("div", "po-head", "", [el("b", "", itemText(o.items)), el("span", "po-badge po-" + (none ? (future ? "stop" : "hold") : TONE[o.state] || "go"), o.state)]));
    box.append(el("div", "po-val", [`도착 ${md(o.date)}${o.end ? `~${md(o.end)}` : ""}${o.clock ? " " + clockText(o.clock) : ""}`, o.dest || "도착지 미확인"].join(" · ")));
    if (o.fix) box.append(el("div", "po-sub", `글에는 ${o.fix}로 적혀 있어 요일에 맞춰 ${md(o.date)}로 봤습니다`));
    if (o.real.length) box.append(el("div", "po-sub", `실제 출고 ${itemText(o.real)}`));
    const ch = o.events.slice(1).flatMap(e => e.changes); if (ch.length) box.append(el("div", "rq-chg", `변경: ${ch.join(" / ")}`));
    o.warn.forEach(w => box.append(el("div", "rq-warn", w)));
    if (none && future && !o.cancel) box.append(el("div", "rq-warn", "등록된 출고 업무가 없습니다. 확인해 주세요."));
    o.links.forEach(l => {
      const d = l.t.details || {}, row = el("div", "rq-link", "", [el("span", "", `출고 업무 ${md(l.day)} ${d.product || l.t.content || ""} · ${l.live ? (l.t.done ? "완료" : "예정") : "취소됨"}`)]);
      if (l.live) row.append(btn("업무 보기", "po-small", () => window.goTask && window.goTask(l.id))); box.append(row);
    });
    const open = opened[o.key] === undefined ? future : opened[o.key], n = o.events.length;
    box.append(btn(open ? "원문 접기" : `원문 ${n > 1 ? n + "건 " : ""}보기`, "", () => { opened[o.key] = !open; paint(); }));
    if (open) { if (o.many > 1) box.append(el("div", "muted", `한 글에 발주 ${o.many}건이 들어 있습니다`)); o.events.forEach(e => box.append(source(e, o, o.co))); }
    return box;
  }
  function paint() {
    const box = $("req-body"); if (!box) return; box.textContent = "";
    if (!ready()) { box.append(el("div", "muted", "로그인하면 발주 문자가 보입니다.")); return; }
    if (err) box.append(el("div", "muted", err));
    if (!view) { if (!err) box.append(el("div", "muted", "읽는 중…")); return; }
    const fs = view.firms; if (!fs.length) { box.append(el("div", "card muted", "설정에서 회사를 먼저 등록해 주세요.")); return; }
    if (!fs.includes(tab)) tab = fs[0];
    const seg = el("div", "seg-tabs two-col"); if (fs.length > 2) seg.style.gridTemplateColumns = `repeat(${Math.min(fs.length, 3)},1fr)`;
    fs.forEach(f => { const b = el("button", "seg-btn" + (f === tab ? " active" : ""), f); b.type = "button"; b.addEventListener("click", () => { tab = f; pick = ""; try { localStorage.setItem("biseo_req_tab", f); } catch (e) {} paint(); }); seg.append(b); });
    box.append(seg);
    const now = today(), since = add(now, -14), day = m => kst(m.sent_at).slice(0, 10);
    const week = add(now, -7), asks = view.asks.filter(a => old || a.o.date >= now || day(a.m) >= week), checks = view.checks.filter(c => c.co === tab && (old || day(c.m) >= week)), offs = view.off.filter(x => !x.co || x.co === tab);
    const mine = view.orders.filter(o => o.co === tab), xs = mine.filter(o => old || (o.end || o.date) >= now || kst(o.events[o.events.length - 1].m.sent_at).slice(0, 10) >= since);
    if (asks.length) { const s = el("div", "card po-group", "", [el("h3", "", `회사 확인 ${asks.length}`)]); asks.forEach(a => { const c = el("div", "po-card", "", [el("div", "po-head", "", [el("b", "", label(a.o))]), source(a, null, "")]); const bar = el("div", "po-btns"); if (a.guess) c.append(el("div", "po-sub", `승인 카드의 회사: ${a.guess}`)); fs.forEach(f => bar.append(btn(f, "btn-primary", () => change(a.key, { co: f }, `${f} 발주로 옮겼습니다`)))); c.append(bar); s.append(c); }); box.append(s); }
    if (checks.length) { const s = el("div", "card po-group", "", [el("h3", "", `발주 확인 ${checks.length}`), el("div", "po-sub", "변경·취소 글인데 어느 발주인지 정하지 못했습니다.")]); [...checks].reverse().forEach(c => s.append(el("div", "po-card", "", [source(c, null, c.co)]))); box.append(s); }
    let cur = "", sec = null;
    [...xs].sort((a, b) => Date.parse(b.at) - Date.parse(a.at) || b.key.localeCompare(a.key)).forEach(o => { const k = kst(o.at).slice(0, 10); if (k !== cur) { cur = k; sec = el("div", "card po-group", "", [el("h3", "", `${md(k)} 받은 발주`)]); box.append(sec); } sec.append(card(o)); });
    if (!xs.length) box.append(el("div", "card muted", "최근 14일 안에 받은 발주 문자가 없습니다."));
    const bar = el("div", "po-top"), hid = mine.length - xs.length + view.asks.length - asks.length + view.checks.filter(c => c.co === tab).length - checks.length; if (old || hid) bar.append(btn(old ? "지난 것 숨기기" : `지난 것 ${hid}건 보기`, "", () => { old = !old; paint(); }));
    if (offs.length) bar.append(btn(showOff ? "제외한 글 숨기기" : `제외한 글 ${offs.length}건 보기`, "", () => { showOff = !showOff; paint(); })); if (bar.childNodes.length) box.append(bar);
    if (showOff && offs.length) { const s = el("div", "card po-group", "", [el("h3", "", "제외한 글")]); offs.forEach(x => s.append(el("div", "po-card po-past", "", [el("div", "rq-when", at(x.m.sent_at)), el("div", "rq-text", clean(x.m.body)), btn("다시 넣기", "", () => { const r = keepCo(x.key); change(x.key, r.co ? r : null, "목록에 다시 넣었습니다"); })]))); box.append(s); }
    box.append(el("div", "muted po-foot", "최근 90일 카톡·문자만 모읍니다. 통화나 사진으로 받은 발주는 나오지 않습니다."));
  }
  let ct = 0;
  root.Reqs = { open() { paint(); load(); }, changed() { const s = $("screen-reqs"); if (!s || !s.classList.contains("active")) return; clearTimeout(ct); ct = setTimeout(load, 1200); }, ...api };
})(typeof window !== "undefined" ? window : globalThis);
