/* 준의 업무비서 — v1.60 고친 문자 기억해 다시 쓰기 (index.html보다 먼저 읽힘. 화면 쪽은 index.html·ship.js의 함수·값을 그대로 씀)
   앞부분 BiseoLearn = 글 비교·적용(화면 없이 시험 가능), 뒷부분 = 문자 창·설정 화면 */
window.BiseoLearn = (() => {
  // 건마다 다른 것: 기억하지 않음(날짜·시각·수량·차량번호·전화·야상/당착·확인 필요)
  const VOL_SRC = [
    "\\(?확인 필요\\)?", "[가-힣]{0,4}\\d{2,3}\\s?[가-힣]\\s?\\d{4}(?!\\d)", "0\\d{1,2}[-.\\s]?\\d{3,4}[-.\\s]?\\d{4}",
    "\\d{1,4}\\s*/\\s*\\d{1,2}(?:\\s*\\([일월화수목금토]\\))?", "\\d{1,2}월(?:\\s*\\d{1,2}일)?(?:\\s*\\([일월화수목금토]\\))?", "\\d{1,2}일(?:\\s*\\([일월화수목금토]\\))?",
    "\\d{1,2}:\\d{2}", "\\d{1,2}시(?:\\s*\\d{1,2}분|\\s*반)?",
    "\\d+(?:[.,]\\d+)*\\s*(?:톤|파레트|빠렛|팔레트|대|건|분|포|개|차|말|통|세트|롤|장|박스|매|리터|호차|번|명|원|%|(?:PLT|plt|EA|ea|KG|Kg|kg|T|t|P|L)(?![A-Za-z]))",
    "(?:야상|당착)\\d*", "[일월화수목금토](?:도착\\d*|요일|착)(?![가-힣])", "금일|내일|모레|오늘|어제|익일|명일|오전|오후|정오|새벽",
    "(?<![0-9A-Za-z가-힣\\-.])\\d+(?:[.,]\\d+)*(?![0-9A-Za-z가-힣\\-])"
  ].join("|");
  const vol = () => new RegExp(VOL_SRC, "g");
  const hasVol = s => vol().test(s);
  const WORD = /[0-9A-Za-z가-힣]/;
  const ADDR = /특별시|광역시|[가-힣]+(?:시|군|구)\s+[가-힣0-9]+(?:구|동|읍|면|로|길)(?![가-힣])|[가-힣]+[0-9]*(?:로|길)\s*\d+/;
  // 값이 건마다 다른 줄(라벨은 고쳐도 되지만 값은 기억 안 함)
  const PROTECT = /하차지|상차지|납품\s*장소|운송\s*구간|도착지|장소|주소|인수자|담당|연락처|전화|번호|시간|일시|입차|기사|차량|빠렛|파레트|톤수/;
  // 앱이 보낸 문자를 알아보는 데 쓰는 말: 바꿔도 기억하지 않음
  const LOCK = { d: /^[\s\-•*]*(?:상차지|상차시간|하차지|하차시간|제품|참조)\s*[:：]/, i: /입차\s*안내/ };
  const HOLE = /확인 필요|동 확인|당착 확인|주소\s*미정/;
  const GENERIC = new Set("송장 표기 출고 입고 차량 배차 요청 제품 도착 몰탈 모르타르 입차 상차 하차 납품 연락 문자 확인 완료 부탁 현장 업무 공장 발주 카톡 예정 없음 안내 추가 별도".split(" "));

  function labelOf(line) { const m = /^(\s*[^0-9:：/]{1,24}?)(\s*[:：])/.exec(line); return m && (m[1].match(/[가-힣A-Za-z]/g) || []).length >= 2 ? { text: m[1], end: m[0].length, key: "L:" + m[1].replace(/\s+/g, " ").trim() } : null; }
  function skel(line) { return line.trim().replace(vol(), "#").replace(/\s+/g, " "); }
  /** 줄을 다시 찾는 열쇠: 라벨, 아니면 숫자를 뺀 뼈대. 너무 짧거나 빈 줄이면 null */
  function keyOf(line) {
    if (!line.trim()) return null;
    const l = labelOf(line); if (l) return l.key;
    const s = skel(line); return (s.match(/[가-힣A-Za-z]/g) || []).length >= 4 ? "S:" + s : null;
  }
  // 그 업무 칸에 있는 말(도착지·인수자·전화·참조, product=true면 제품도)인지
  function jobWords(list) { const o = new Set(); (list || []).forEach(s => (String(s || "").match(/[0-9A-Za-z가-힣]+/g) || []).forEach(w => { if (w.length >= 2 && !GENERIC.has(w) && !/^\d+$/.test(w)) o.add(w); })); return [...o]; }
  function hits(s, words) { return (String(s).match(/[0-9A-Za-z가-힣]+/g) || []).some(t => t.length >= 2 && !GENERIC.has(t) && words.some(w => w === t || (w.startsWith(t) && t.length >= 2) || (t.startsWith(w) && w.length >= 2))); }

  // v1.99 넣은 줄의 값 자리: 그 글의 제품·톤수·빠렛 수·날짜와 같은 값은 자리로 기억하고, 다음 글에서는 그 글의 값으로 채움
  const SLOT = /\{(제품|톤수|빠렛|날짜)\}/g, PAL = "(?:PLT|plt|P|p|파레트|빠렛|팔레트)(?![A-Za-z])";
  /** 글에서 자리 값을 읽음. 제품 줄이 하나이고 제품이 하나일 때만 제품·톤수·빠렛을 앎 */
  function slotsOf(text) {
    const o = {}, L = String(text || "").split("\n"), h = /(\d{1,2}\/\d{1,2})(\([일월화수목금토]\))?/.exec(L.find(x => x.trim()) || ""); if (h) o.날짜 = h[1] + (h[2] || "");
    const val = re => L.map(x => re.exec(x)).filter(Boolean).map(m => m[1].trim()), ps = val(/^\s*[■\-•]?\s*(?:제품|제품명)\s*[:：]\s*(.+)$/), qs = val(/^\s*[■\-•]?\s*(?:수량|빠렛)\s*[:：]\s*(.+)$/);
    if (ps.length !== 1 || /,|\/|\+|확인 필요/.test(ps[0].replace(/\s*\/\s*송장표기.*$/, ""))) return o;
    const p = ps[0].replace(/\s*\/\s*송장표기.*$/, ""), all = [p, ...qs].join(" "), name = p.split(/\s*\d/)[0].replace(/\s*\([^)]*\)?\s*$/, "").trim();
    const one = re => { const v = [...new Set([...all.matchAll(re)].map(m => m[1]))]; return v.length === 1 ? v[0] : ""; };
    if (name.length >= 2 && !/^\d/.test(name)) o.제품 = name;
    const t = one(/(\d+(?:\.\d+)?)\s*톤(?!씩)/g), n = one(new RegExp("(\\d+)\\s*(?:" + PAL + "|개(?![가-힣]))", "g")); if (t) o.톤수 = t; if (n) o.빠렛 = n;
    return o;
  }
  const esc = s => String(s).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  /** 줄의 값을 자리로 바꿈 */
  function slotify(s, S) {
    let t = s;
    if (S.날짜) { t = t.replace(new RegExp("(?<!\\d)" + esc(S.날짜) + "(?!\\d)", "g"), "{날짜}"); }
    if (S.제품) t = t.replace(new RegExp("(?<![0-9A-Za-z가-힣])" + esc(S.제품) + "(?![A-Za-z])", "g"), "{제품}");
    if (S.톤수) t = t.replace(new RegExp("(?<![\\d.])" + esc(S.톤수) + "(?=\\s*톤(?!씩))", "g"), "{톤수}");
    if (S.빠렛) t = t.replace(new RegExp("(?<![\\d.])" + esc(S.빠렛) + "(?=\\s*" + PAL + ")", "g"), "{빠렛}");
    return t;
  }
  /** 자리를 뺀 나머지(자리 뒤 단위까지 뺌): 여기에 숫자가 남으면 기억 안 함 */
  const bare = s => s.replace(/\{톤수\}\s*톤/g, " ").replace(new RegExp("\\{빠렛\\}\\s*" + PAL, "g"), " ").replace(SLOT, " ");
  /** 자리를 채움. 하나라도 모르면 null */
  function fillSlots(b, S) { let miss = false; const o = b.replace(SLOT, (m, k) => { if (!S[k]) miss = true; return S[k]; }); return miss ? null : o; }
  /** 부탁·인사 줄(처음부터 기억해도 되는 넣은 줄) */
  function asking(r) { return r.t === "add" && r.b.split("\n").filter(x => x.trim()).every(x => !labelOf(x) && /(?:부탁\s*(?:드립|드려|합)|바랍니다|주세요|주십시오|감사합니다|수고하).{0,12}$/.test(x.trim())); }
  /** 글의 모양(입차 글): 1대/여러 대 + 남은 차량 줄 */
  function shapeOf(kind, text) { return kind === "i" ? ((String(text).match(/■\s*차량번호/g) || []).length > 1 ? "2" : "1") + (/^\s*※\s*남은/m.test(text) ? "L" : "") : ""; }
  /** 기억하지 않은 까닭 */
  function whyOf(from, to, line) {
    const s = `${from} ${to}`, l = (labelOf(line) || {}).text || "";
    if (/\d{1,2}시|\d{1,2}:\d{2}|오전|오후|정오|새벽/.test(s) || /시간|입차|일시/.test(l)) return "건마다 다른 시각·날짜"; if (/0\d{1,2}[-.\s]?\d{3,4}[-.\s]?\d{4}/.test(s) || /연락처|전화/.test(l)) return "건마다 다른 전화번호"; if (/차량|번호|기사/.test(l) || /[가-힣]\s?\d{4}(?!\d)/.test(s)) return "건마다 다른 차량·번호";
    if (/\d{1,2}\/\d{1,2}|\d{1,2}월|\d{1,2}일|금일|내일|모레|오늘|어제|익일|명일/.test(s)) return "건마다 다른 날짜"; if (/야상|당착/.test(s)) return "건마다 다른 야상·당착";
    if (/\d\s*(?:톤|PLT|p\b|개|대|말|세트|포|kg)/i.test(s) || /빠렛|파레트|톤수|수량/.test(l)) return "건마다 다른 수량"; if (ADDR.test(s) || /하차지|상차지|장소|구간|도착지|주소/.test(l)) return "건마다 다른 장소"; if (/인수자|담당/.test(l)) return "건마다 다른 사람";
    return "이 건의 내용";
  }

  function tokens(line) {
    const out = [], push = (s, v, at) => out.push({ s, v, at }), plain = (s, at) => { const re = /[0-9A-Za-z가-힣]+(?:[.\-][0-9A-Za-z]+)*|\s+|[^\s]/g; let m; while ((m = re.exec(s))) push(m[0], false, at + m.index); };
    const re = vol(); let m, p = 0;
    while ((m = re.exec(line))) { if (!m[0]) { re.lastIndex++; continue; } plain(line.slice(p, m.index), p); push(m[0], true, m.index); p = m.index + m[0].length; }
    plain(line.slice(p), p); return out;
  }
  /** 두 목록의 다른 구간 [{i0,i1,j0,j1}] */
  function diffRuns(a, b, eq) {
    const n = a.length, m = b.length, L = Array.from({ length: n + 1 }, () => new Uint16Array(m + 1));
    for (let i = n - 1; i >= 0; i--) for (let j = m - 1; j >= 0; j--) L[i][j] = eq(a[i], b[j]) ? L[i + 1][j + 1] + 1 : Math.max(L[i + 1][j], L[i][j + 1]);
    const out = []; let i = 0, j = 0, cur = null;
    while (i < n || j < m) {
      if (i < n && j < m && eq(a[i], b[j]) && L[i][j] === L[i + 1][j + 1] + 1) { cur = null; i++; j++; continue; }
      if (!cur) out.push(cur = { i0: i, i1: i, j0: j, j1: j });
      if (j >= m || (i < n && L[i + 1][j] >= L[i][j + 1])) cur.i1 = ++i; else cur.j1 = ++j;
    }
    return out;
  }
  function sim(a, b) {
    const x = a.match(/[0-9A-Za-z가-힣]+/g) || [], y = b.match(/[0-9A-Za-z가-힣]+/g) || []; if (!x.length || !y.length) return 0;
    const left = y.slice(); let n = 0; x.forEach(w => { const i = left.indexOf(w); if (i >= 0) { left.splice(i, 1); n++; } }); return 2 * n / (x.length + y.length);
  }

  /** 줄 하나 안에서 바뀐 낱말 → 규칙들 */
  function lineDiff(d, a, ctx) {
    const T = tokens(d), U = tokens(a), lab = labelOf(d), locked = ctx.lock && ctx.lock.test(d), out = [], bad = { vol: 0, lock: 0, list: [] };
    let runs = diffRuns(T, U, (x, y) => x.s === y.s && x.v === y.v);
    const ws = t => /^\s+$/.test(t.s);
    runs = runs.reduce((r, h) => { const p = r[r.length - 1]; if (p && T.slice(p.i1, h.i0).every(ws)) { p.i1 = h.i1; p.j1 = h.j1; } else r.push({ ...h }); return r; }, []);
    const S = (X, i, j) => X.slice(i, j).map(t => t.s).join("");
    for (const h of runs) {
      let { i0, i1, j0, j1 } = h;
      if (!S(T, i0, i1).trim() && !S(U, j0, j1).trim()) continue;   // 띄어쓰기만
      const inLab = lab && T[Math.min(i0, T.length - 1)] && (i0 < T.length ? T[i0].at : d.length) < lab.end;
      if (locked && (inLab || !lab)) { bad.lock++; continue; }
      if (HOLE.test(S(T, i0, i1)) || HOLE.test(S(T, Math.max(0, i0 - 2), Math.min(T.length, i1 + 2)))) { bad.vol++; bad.list.push([S(T, i0, i1).trim(), S(U, j0, j1).trim(), d]); continue; }   // v2.1 빈칸을 채운 값("동 확인" → 신림동)은 그 건의 값
      const wrong = () => [T.slice(i0, i1), U.slice(j0, j1)].some(X => X.some(t => t.v)) || [S(T, i0, i1), S(U, j0, j1)].some(s => ADDR.test(s) || hits(s, ctx.place));
      if (wrong() || (lab && !inLab && PROTECT.test(lab.text))) { bad.vol++; bad.list.push([S(T, i0, i1).trim(), S(U, j0, j1).trim(), d]); continue; }
      const wordy = X => X.some(t => WORD.test(t.s)), f = T.slice(i0, i1), t = U.slice(j0, j1);
      const spaced = !wordy(f) && S(T, i0, i1).trim() && S(U, j0, j1).trim() && i0 > 0 && ws(T[i0 - 1]) && T[i1] && ws(T[i1]) && j0 > 0 && ws(U[j0 - 1]) && U[j1] && ws(U[j1]);
      let A, B;
      if (spaced) { A = " " + S(T, i0, i1).trim() + " "; B = " " + S(U, j0, j1).trim() + " "; }   // " - " → " / "
      else {
        if (!wordy(f) || !wordy(t)) {   // 넣거나 뺀 낱말·부호는 옆 낱말까지 묶어야 다음에 자리를 찾음
          let k = 1; while (i0 - k >= 0 && !WORD.test(T[i0 - k].s)) k++;
          let e = 0; while (i1 + e < T.length && !WORD.test(T[i1 + e].s)) e++;
          const okAt = (i, j) => i >= 0 && i < T.length && U[j] && T[i].s === U[j].s && !T[i].v && !hits(T[i].s, ctx.place) && (!lab || (T[i].at < lab.end) === !!inLab);
          if (okAt(i0 - k, j0 - k)) { i0 -= k; j0 -= k; } else if (okAt(i1 + e, j1 + e)) { i1 += e + 1; j1 += e + 1; } else { bad.vol++; bad.list.push([S(T, i0, i1).trim(), S(U, j0, j1).trim(), d]); continue; }
          if (wrong()) { bad.vol++; bad.list.push([S(T, i0, i1).trim(), S(U, j0, j1).trim(), d]); continue; }
        }
        A = S(T, i0, i1).trim(); B = S(U, j0, j1).trim();
      }
      if (!A || A === B || A.length > 120 || B.length > 200) continue;
      out.push({ t: "rep", a: A, b: B });
    }
    // 낱말로 못 나눈 고정 문구 줄: 줄 틀째 기억(숫자는 제자리에 다시 넣음)
    if (bad.vol && !lab && !locked && !HOLE.test(d) && !ctx.dirty(d) && !ctx.dirtyNew(a)) {   // "(확인 필요)"를 채운 것은 말투가 아니라 값(fill.js가 처리)
      const dv = T.filter(t => t.v).map(t => t.s), used = new Set(); let ok = true;
      const b = U.map(t => { if (!t.v) return t.s; const i = dv.findIndex((x, n) => x === t.s && !used.has(n)); if (i < 0) { ok = false; return ""; } used.add(i); return `{${i}}`; }).join("");
      const p = keyOf(d); if (ok && p && !/[{}]/.test(d + a)) return { out: [{ t: "line", p, b }], bad: { vol: 0, lock: 0, list: [] } };
    }
    return { out, bad };
  }

  /** 자동 글(base)과 고친 글(edited)을 비교 → {props:[규칙 후보], skip:{vol,lock,big}} */
  function diff(base, edited, opt = {}) {
    const props = [], skip = { vol: 0, lock: 0, big: 0, list: [] }, B = base.replace(/\r/g, "").split("\n").map(x => x.trimEnd()), E = edited.replace(/\r/g, "").split("\n").map(x => x.trimEnd());
    if (!edited.trim() || !base.trim() || B.length > 600 || E.length > 600) return { props, skip };
    const values = jobWords(opt.values), place = [...jobWords(opt.place), ...values], prod = jobWords(opt.product), lock = LOCK[opt.kind], rules = opt.rules || [];
    const ctx = { place, lock, dirty: s => hits(s, place) || hits(s, prod), dirtyNew: s => ADDR.test(s) || hits(s, place) };
    const slots = slotsOf(base), shape = shapeOf(opt.kind, base), no = (from, to, line, why) => skip.list.push({ from, to, label: (labelOf(line || "") || { text: "" }).text.replace(/^[\s■\-•*]+/, "").trim(), why: why || whyOf(from, to, line || "") });
    const D = [], A = []; diffRuns(B, E, (x, y) => x === y).forEach((h, n) => { for (let i = h.i0; i < h.i1; i++) if (B[i].trim()) D.push({ n, i, s: B[i] }); for (let j = h.j0; j < h.j1; j++) if (E[j].trim()) A.push({ n, j, s: E[j] }); });
    const keyFor = s => { const k = keyOf(s); return !k || (k[0] === "S" && ctx.dirty(s)) ? null : k; };
    const cnt = k => B.filter(x => keyOf(x) === k).length;
    const near = (X, i, step) => { for (let j = i + step; j >= 0 && j < X.length; j += step) if (X[j].trim()) return { s: X[j], j }; return null; };
    const add = r => props.push(r);
    // 1) 자리만 옮긴 줄
    D.slice().forEach(d => {
      const a = A.find(x => x.s === d.s); if (!a) return;
      D.splice(D.indexOf(d), 1); A.splice(A.indexOf(a), 1);
      if (lock && lock.test(d.s)) { skip.lock++; return; }
      const k = keyFor(d.s), up = E[a.j - 1] && E[a.j - 1].trim() ? E[a.j - 1] : "", dn = E[a.j + 1] && E[a.j + 1].trim() ? E[a.j + 1] : "";
      const ku = up && keyFor(up), kd = dn && keyFor(dn);
      if (k && ku && ku !== k) add({ t: "move", p: k, a: ku, b: "after" }); else if (k && kd && kd !== k) add({ t: "move", p: k, a: kd, b: "before" }); else skip.big++;
    });
    const clean = s => !hasVol(bare(s)) && !ctx.dirtyNew(bare(s)) && !hits(bare(s), prod) && s.length <= 200, tpl = s => /[{}]/.test(s) ? "" : [s, slotify(s, slots)].find(x => clean(x) && !(x === s && slotify(s, slots) !== s)) || "";
    // 1-1) 기억해서 넣은 줄을 또 고침 → 그 기억을 새 문장으로(지운 것은 4)에서)
    const mine = s => rules.find(r => r.t === "add" && String(r.out || r.b).split("\n").some(x => x.trim() && x.trimEnd() === s));
    D.slice().forEach(d => {
      const r = mine(d.s); if (!r) return; const a = A.filter(x => x.n === d.n).map(x => ({ x, v: sim(d.s, x.s) })).sort((x, y) => y.v - x.v)[0]; if (!a || a.v < 0.3) return;
      const i = String(r.out || r.b).split("\n").findIndex(x => x.trimEnd() === d.s), L = r.b.split("\n"), t = tpl(a.x.s); D.splice(D.indexOf(d), 1); A.splice(A.indexOf(a.x), 1);
      if (!t) { skip.vol++; no(d.s, a.x.s, a.x.s); return; } const old = props.find(p => p.id === r.id); if (old) { const o = old.b.split("\n"); o[i] = t; old.b = o.join("\n"); return; }
      L[i] = t; if (L.join("\n") !== r.b) { const { out: _, ...q } = r; add({ ...q, b: L.join("\n"), was: r.b }); }
    });
    // 2) 고친 줄 짝짓기(같은 라벨이거나 절반 넘게 같은 줄)
    const pairs = [];
    D.slice().forEach(d => {
      const last = pairs.filter(p => p.d.n === d.n).reduce((m, p) => Math.max(m, p.a.j), -1), kl = labelOf(d.s);
      const c = A.filter(a => a.n === d.n && a.j > last).map(a => ({ a, v: (kl && labelOf(a.s) && labelOf(a.s).key === kl.key ? 1 : 0) + sim(d.s, a.s) })).sort((x, y) => y.v - x.v)[0];
      if (c && c.v >= 0.4) { pairs.push({ d, a: c.a }); D.splice(D.indexOf(d), 1); A.splice(A.indexOf(c.a), 1); }
    });
    pairs.forEach(({ d, a }) => { const r = lineDiff(d.s, a.s, ctx); r.out.forEach(add); skip.vol += r.bad.vol; skip.lock += r.bad.lock; r.bad.list.forEach(x => no(...x)); });
    // 3) 통째로 다시 쓴 줄
    D.slice().forEach(d => {
      const a = A.find(x => x.n === d.n); if (!a || D.filter(x => x.n === d.n).length !== A.filter(x => x.n === d.n).length) return;
      const k = keyFor(d.s); D.splice(D.indexOf(d), 1); A.splice(A.indexOf(a), 1);
      if (lock && lock.test(d.s)) skip.lock++; else if (k && !labelOf(d.s) && clean(a.s) && !/[{}]/.test(a.s)) add({ t: "line", p: k, b: a.s }); else { skip.big++; no(d.s, a.s, d.s, "문장이 통째로 바뀌어 자리를 정할 수 없음"); }
    });
    // 4) 뺀 줄
    const byKey = new Map(); D.forEach(d => { const k = keyFor(d.s) || "?" + d.i; byKey.set(k, [...(byKey.get(k) || []), d]); });
    byKey.forEach((ds, k) => {
      const old = mine(ds[0].s); if (old) { if (!props.some(p => p.undo === old.id)) add({ undo: old.id, r: old }); return; }
      if (lock && ds.some(d => lock.test(d.s))) { skip.lock += ds.length; return; }
      if (k[0] === "?" || cnt(k) !== ds.length) { skip.vol += ds.length; ds.forEach(d => no(d.s, "", d.s)); return; }
      add({ t: "del", p: k });
    });
    // 5) 넣은 줄(이어진 줄은 하나로)
    const groups = []; A.forEach(a => { const g = groups[groups.length - 1]; if (g && E.slice(g[g.length - 1].j + 1, a.j).every(x => !x.trim())) g.push(a); else groups.push([a]); });
    // v2.1 이어진 줄 가운데 이 건에만 쓰는 줄이 있어도 나머지 줄은 기억
    const split = groups.flatMap(g => { if (g.every(x => tpl(x.s)) || g.length < 2) return [g]; const o = []; let run = null; g.forEach(x => { if (tpl(x.s) && /[가-힣A-Za-z]{2}/.test(x.s)) { if (run) run.push(x); else o.push(run = [x]); } else { skip.vol++; no("", x.s, x.s); run = null; } }); return o; });
    const adds = split.map(g => {
      const j0 = g[0].j, j1 = g[g.length - 1].j, raw = E.slice(j0, j1 + 1), text = raw.map(x => x.trim() ? tpl(x) : x);
      if (raw.some((x, i) => x.trim() && !text[i]) || text.length > 10) { skip.vol += g.length; g.forEach(x => no("", x.s, x.s)); return null; }
      const up = near(E, j0, -1), dn = near(E, j1, 1), body = text.join("\n");
      if (!dn) return { t: "add", p: "end", a: "", b: "\n".repeat(up ? Math.min(3, j0 - up.j - 1) : 0) + body };
      if (!up) return { t: "add", p: "top", a: "", b: body + "\n".repeat(Math.min(3, dn.j - j1 - 1)) };
      const inB = s => B.includes(s), ku = inB(up.s) && keyFor(up.s), kd = inB(dn.s) && keyFor(dn.s);
      if (ku && (up.j === j0 - 1 || !kd)) return { t: "add", p: "after", a: ku, b: "\n".repeat(Math.min(3, j0 - up.j - 1)) + body };
      if (kd) return { t: "add", p: "before", a: kd, b: body + "\n".repeat(Math.min(3, dn.j - j1 - 1)) };
      skip.big++; return null;
    }).filter(Boolean);
    adds.forEach(x => {
      const back = x.b.split("\n").filter(l => l.trim()), del = back.length === 1 && rules.find(r => r.t === "del" && r.p === keyOf(back[0])); if (del) { add({ undo: del.id, r: del }); return; }   // v2.1 뺐던 줄을 다시 적음 = 뺀 기억 삭제
      if (shape) x.m = shape; if (x.a && adds.filter(y => y.a === x.a && y.b === x.b && y.p === x.p).length < cnt(x.a)) { skip.big++; no("", x.b.trim(), "", "같은 자리가 여러 곳이라 정할 수 없음"); return; } add(x); });
    // 같은 후보 합치기 + 앞 규칙 고쳐 쓰기(A→B 다음 B→C = A→C, B→A = 앞 기억 지우기)
    const seen = new Map(), out = [];
    props.forEach(p => {
      let q = p;
      if (p.t === "rep") { const r = rules.find(x => x.t === "rep" && x.b === p.a); if (r) q = r.a === p.b ? { undo: r.id, r } : { ...r, b: p.b, was: r.b }; }
      if (p.t === "line") { const r = rules.find(x => x.t === "line" && keyOf(x.b.replace(/\{\d\}/g, "1건")) === p.p); if (r && !/\{/.test(p.b)) q = { ...r, b: p.b, was: r.b }; }
      const s = sig(q); if (seen.has(s)) { seen.get(s).n++; return; } q = { ...q, n: 1 }; seen.set(s, q); out.push(q);
    });
    return { props: out, skip };
  }
  function sig(r) { return r.undo ? "undo|" + r.undo : [r.t, r.p || "", r.a || "", r.b == null ? "" : r.b, ...(r.m ? [r.m] : [])].join("|"); }

  const digits = s => (s.match(/\d+/g) || []).sort().join(",");
  /** 낱말 바꾸기: 날짜·수량·번호와 '건마다 다른 줄'의 값은 건드리지 않음 */
  function repLine(line, r) {
    const l = labelOf(line), end = l && PROTECT.test(l.text) ? l.end : line.length, held = []; const re = vol(); let m;
    while ((m = re.exec(line))) { if (!m[0]) re.lastIndex++; else held.push([m.index, m.index + m[0].length]); }
    let out = "", p = 0, n = 0, i;
    while ((i = line.indexOf(r.a, p)) >= 0) {
      const j = i + r.a.length, ok = j <= end && !(WORD.test(r.a[0]) && i && WORD.test(line[i - 1])) && !(WORD.test(r.a[r.a.length - 1]) && line[j] && WORD.test(line[j]) && !held.some(h => h[0] === j)) && !held.some(h => h[0] < j && h[1] > i);
      out += line.slice(p, i) + (ok ? r.b : r.a); if (ok) n++; p = j;
    }
    return { s: out + line.slice(p), n };
  }
  function runOne(text, r) {
    let L = text.split("\n"), n = 0; const has = k => L.some(x => keyOf(x) === k);
    if (r.t === "rep") { if (!r.a) return text; const o = L.map(x => { const y = repLine(x, r); n += y.n; return y.s; }).join("\n"); return n && /\d/.test(r.a + r.b) === false && digits(o) !== digits(text) ? text : o; }
    if (r.t === "line") return L.map(x => { if (keyOf(x) !== r.p) return x; const v = tokens(x).filter(t => t.v).map(t => t.s); let miss = false; const o = r.b.replace(/\{(\d+)\}/g, (m, i) => { if (v[i] === undefined) miss = true; return v[i]; }); return miss ? x : o; }).join("\n");
    if (r.t === "del") {
      const o = []; let cut = false; L.forEach(x => { if (keyOf(x) === r.p) { cut = true; return; } if (cut && !x.trim() && (!o.length || !o[o.length - 1].trim())) return; cut = false; o.push(x); });
      while (o.length && !o[o.length - 1].trim()) o.pop(); return o.some(x => x.trim()) ? o.join("\n") : text;
    }
    if (r.t === "add") {
      const b = r.b, core = b.replace(/^\n+|\n+$/g, "");
      if (r.p === "end") return text.trimEnd().endsWith(core) ? text : text.trimEnd() + "\n" + b;
      if (r.p === "top") return text.startsWith(core) ? text : b + "\n" + text;
      if (!has(r.a)) return text; const o = [];
      L.forEach((x, i) => { const hit = keyOf(x) === r.a; if (hit && r.p === "before" && L.slice(0, i).join("\n").trimEnd().endsWith(core) === false) o.push(b); o.push(x); if (hit && r.p === "after" && !L.slice(i + 1).join("\n").trimStart().startsWith(core)) o.push(b); });
      return o.join("\n");
    }
    if (r.t === "move") {
      const mv = P => { const i = P.findIndex(x => keyOf(x) === r.p), j = P.findIndex(x => keyOf(x) === r.a); if (i < 0 || j < 0) return P; const Q = P.slice(), [x] = Q.splice(i, 1), k = Q.findIndex(y => keyOf(y) === r.a); Q.splice(r.b === "before" ? k : k + 1, 0, x); return Q; };
      const ps = []; L.forEach(x => { if (!x.trim()) ps.push([x], []); else { if (!ps.length) ps.push([]); ps[ps.length - 1].push(x); } });
      return ps.map(mv).flat().join("\n");
    }
    return text;
  }
  /** 규칙을 오래된 것부터 적용 → {text, used:[적용된 규칙]} */
  function apply(text, rules, prods) {   // v2.1 prods = 이 글의 제품들(r.o = 그 제품 글에만 쓰는 고침)
    const used = []; let t = String(text || ""); if (!t.trim()) return { text: t, used };
    const S = slotsOf(t), sh = shapeOf("i", t);
    (rules || []).slice().sort((a, b) => (a.at || 0) - (b.at || 0)).forEach(r => {
      if (r.m && r.m !== sh) return; if (r.o && !(prods || []).includes(r.o)) return; let q = r; if (r.t === "add" && r.b.search(SLOT) >= 0) { const b = fillSlots(r.b, S); if (b === null) return; q = { ...r, b }; }   // v1.99 모양이 다르거나 자리를 못 채우면 안 넣음
      let o = t; try { o = runOne(t, q); } catch (e) {} if (o !== t) { used.push(q === r ? r : { ...r, out: q.b }); t = o; }
    });
    return { text: t, used };
  }
  /** v2.1 이 글에 이미 들어 있는 기억(보낸 글을 다시 고칠 때: 넣었던 줄을 또 고치면 새로 만들지 않고 그 기억을 고침) */
  function usedIn(text, rules) {
    const S = slotsOf(text), L = String(text).split("\n"), at = l => L.some(x => x.trimEnd() === l.trimEnd());
    return (rules || []).map(r => {
      if (r.t === "add") { const b = fillSlots(r.b, S); return b !== null && b.split("\n").every(l => !l.trim() || at(l)) ? { ...r, out: b } : null; }
      if (r.t === "rep") return r.b.trim() && text.includes(r.b) ? r : null; if (r.t === "del") return L.some(x => keyOf(x) === r.p) ? null : r;
      if (r.t === "line") return L.some(x => keyOf(x) === keyOf(r.b.replace(/\{\d\}/g, "1건"))) ? r : null; return null;
    }).filter(Boolean);
  }
  const kn = k => String(k || "").slice(2).replace(/#/g, "○");
  const q = s => `'${String(s).trim().replace(/\s*\n\s*/g, " / ")}'`;
  function say(r) {
    if (r.undo) return `기억한 내용 삭제: ${say(r.r)}`;
    if (r.t === "form") return window.BiseoForm.say(r.p); if (r.o) return `${say({ ...r, o: "" })} · ${r.o} 글에만`;
    if (r.t === "fact") { const m = /^(\d+)x(\d+)$/.exec(r.b); return `${r.a} ${{ factory: "공장", lid: "뚜껑색", use: "용도", pal: "한 빠렛" }[r.p]} : ${r.p === "pal" && m ? `${m[1] * m[2] / 1000}톤` : r.b}`; }
    if (r.t === "add" && r.b.search(SLOT) >= 0) return say({ ...r, b: r.b.replace(SLOT, "[$1]") });
    if (r.t === "rep") return r.b.trim() ? `${q(r.a)} → ${q(r.b)}` : `${q(r.a)} 제외`;
    if (r.t === "line") return `${q(kn(r.p))} 줄 → ${q(r.b.replace(/\{\d+\}/g, "○"))}`;
    if (r.t === "del") return `${q(kn(r.p))} 줄 제외`;
    if (r.t === "move") return `${q(kn(r.p))} 줄을 ${q(kn(r.a))} 줄 ${r.b === "before" ? "위로" : "아래로"}`;
    return `${q(r.b)} 넣기 (${r.p === "end" ? "맨 아래" : r.p === "top" ? "맨 위" : `${q(kn(r.a))} 줄 ${r.p === "before" ? "위" : "아래"}`})`;
  }
  /** 저장된 값 모양 검사 */
  function clean(id, v) {
    if (!v || typeof v !== "object" || !["rep", "line", "del", "add", "move", "fact", "form"].includes(v.t) || typeof v.k !== "string") return null;
    const s = (x, n) => typeof x === "string" ? x.slice(0, n) : ""; const r = { id, k: v.k.slice(0, 4), w: s(v.w, 40), t: v.t, p: s(v.p, 200), a: s(v.a, 200), b: s(v.b, v.t === "form" ? 8000 : 1500), at: Number(v.at) || 0, s: Number(v.s) || 0, ...(/^[12]L?$/.test(v.m || "") ? { m: v.m } : {}), ...(v.c ? { c: 1, j: s(v.j, 80) } : {}), ...(typeof v.o === "string" && v.o ? { o: v.o.slice(0, 60) } : {}) };
    if (r.t === "form") return r.p && r.b[0] === "{" ? r : null;
    if (r.t === "rep" && HOLE.test(r.a)) return null;   // v2.1 "동 확인 → ○○동"처럼 빈칸을 채운 값을 잘못 배운 것
    if (r.t === "fact") return ["factory", "lid", "use", "pal"].includes(r.p) && r.a && r.b ? r : null;
    if (r.t === "line" && /\{[1-9]\}/.test(r.b) && !/\{0\}/.test(r.b)) return null;   // v1.85 "(확인 필요)"를 채운 것을 잘못 배운 옛 틀(공장 이름이 박힘)
    return (r.t === "rep" && !r.a) || (["line", "del", "move"].includes(r.t) && !r.p) ? null : r;
  }
  /** 말투만 바꾼 고침인지(제품·주소·공장 말이 없는 낱말 바꿈) → 묻지 않고 바로 기억 */
  function wording(r, words) { return r.t === "rep" && !hits(r.a, words) && !hits(r.b, words) && /[가-힣A-Za-z]{2}/.test(r.a + r.b); }
  return { diff, apply, say, sig, clean, keyOf, hasVol, wording, jobWords, asking, slotsOf, sim, usedIn, hits };
})();

// ================= 화면 =================
const LEARN_KEY = "biseo_msg_learn", LEARN_MAX = 200;
const LEARN_KIND = { o: "출고확인문자", d: "배차문자", f: "공장출고문자", i: "입차 문자", c: "출고 완료 글", q: "입고 요청 글", a: "AI 대화 초안" };
function learnMap() { try { const o = JSON.parse(localStorage.getItem(LEARN_KEY) || "{}"); return o && typeof o === "object" && !Array.isArray(o) ? o : {}; } catch (e) { return {}; } }
/** 기억한 고침. all = 후보(한 번 본 고침)와 제품별 사실까지 */
function learnRules(all) { const m = learnMap(); return Object.keys(m).map(id => BiseoLearn.clean(id, m[id])).filter(r => r && (all || (!r.c && r.t !== "fact" && r.t !== "form"))).sort((a, b) => a.at - b.at); }
function learnFor(k, w) { return learnRules().filter(r => r.k === k && (!r.w || r.w === w)); }
function learnPut(m) { try { prefSet(LEARN_KEY, Object.keys(m).length ? JSON.stringify(m) : null); return true; } catch (e) { showToast("이 기기에 저장하지 못했습니다"); return false; } }
/** 회사 이름을 하나로: 한강이앤씨·부국건업은 완료 글과 같은 기준, 나머지는 설정의 별칭 → 괄호·띄어쓰기 뺀 이름 */
function learnCo(...names) {
  const n = names.map(x => String(x || "").trim()).find(x => x && x !== "미확인") || ""; if (!n) return "";
  const k = BiseoMsg.finKind({ vendor: n, details: {} }); if (k) return k === "han" ? "한강이앤씨" : "부국건업";
  const c = (orgData.companies || []).find(o => [o.rawName, ...(o.alias || [])].some(x => sameCo(x, n))); return (c ? c.rawName : normCo(n)).slice(0, 40);
}
function learnTaskCo(t) { const d = t.rawDetails || {}; return learnCo(BiseoMsg.factoryOfName(d.company || "", orgSet()) ? "" : d.company, t.rawVendor); }
/** 창의 글 종류·회사·그 업무 칸 */
function learnInfo(c) {
  const k = c.iv ? "" : c.lk || c.kind || (c.log && c.log.kind) || "", ids = [...new Set([...((c.log && c.log.tasks) || []), ...(c.lt || [])])], ts = ids.map(i => approvedTasks.find(t => t.id === i)).filter(Boolean);
  const ds = [...ts.map(t => t.rawDetails || {}), ...(c.ld ? [c.ld] : []), ...(c.fts || []).map(t => t.details || {})];
  let w = ""; if (typeof c.lw === "string") w = c.lw; else if (typeof c.company === "string") w = c.company; else if (k === "o" || k === "c" || k === "i") { const s = new Set(ts.map(learnTaskCo)); w = s.size === 1 ? [...s][0] : ""; }
  const prod = new Set(ds.flatMap(d => String(d.product || "").match(/[0-9A-Za-z가-힣]+/g) || []));   // 참조 칸에 제품 이름이 있어도 제품 줄임말은 기억
  const prods = [...new Set(ds.flatMap(d => learnProds(d.product)))];
  return { k, w, prods, dest: ds.flatMap(d => [d.dest, d.receiver, d.phone]), place: ds.flatMap(d => [d.dest, d.receiver, d.phone, String(d.note || "").replace(/[0-9A-Za-z가-힣]+/g, x => prod.has(x) ? " " : x)]), product: ds.map(d => d.product) };
}
/** v2.1 제품 이름표(벽·바닥은 따로): 제품 하나에만 쓰는 고침을 나눌 때 */
function learnProds(p) { return BiseoMsg.facItems(p).map(x => { const k = BiseoMsg.prodKey(x); return k ? k + (/벽/.test(x) ? "(벽)" : /바닥|\(바\)/.test(x) ? "(바닥)" : "") : ""; }).filter(Boolean); }
/** openMsgModal에서 부름: 자동 글에 기억을 입힘. 돌려주는 값 = 창에 넣을 글 */
function learnOpen(c, text, saved) {
  if (!c || !c.make) return text;
  const raw = c.make, auto = text === raw(); c.learnRaw = raw;
  c.make = () => learnRun(c, raw());
  if (auto && !saved) text = c.make();
  c.base = saved ? c.make() : text; c.fromMake = auto || !!saved; c.savedView = !!saved;
  if (typeof saved === "string") learnMute(c, saved); else if (!auto) c.used = BiseoLearn.usedIn(text, learnFor(learnInfo(c).k, learnInfo(c).w));   // v2.1 예전 글을 여는 것만으로 그 뒤의 기억이 지워지지 않게 · 보낸 글을 다시 고치면 앞 기억을 이어서 고침
  return text;
}
function learnRun(c, text) {
  if (!c) return text; if (c.plain) { c.used = []; return text; } const i = learnInfo(c); let rs = i.k ? learnFor(i.k, i.w) : [], f = learnForm(c, i), t = null;
  if (f) { t = BiseoForm.render(f.b, text, i.k); if (t !== null) rs = rs.filter(r => r.at > f.at); }   // v2.1 통째 양식을 먼저, 그 뒤에 기억한 고침만 더함
  const r = BiseoLearn.apply(t === null ? text : t, rs, i.prods); c.used = t === null ? r.used : [f, ...r.used]; return r.text;
}
/** v2.1 글 양식을 쓰는 글이면 그 모양(공장 · 1건/여러 건 · 야상/당착 · 주말 넘김), 아니면 "" */
function learnShape(c, i) {
  if ((i.k !== "d" && i.k !== "f") || c.ip || !(c.fts || []).length) return ""; const ks = c.fts.map(t => BiseoMsg.loadKey(t)), k = ks[0]; if (!k.factory || !k.mode || !k.day) return "";
  const late = ks.map(x => !!x.arr && Date.parse(x.arr) - Date.parse(x.day) >= 2 * 86400000); if (late.some(x => x !== late[0])) return "";
  return `${ks.length > 1 ? 2 : 1}${k.mode === "당착" ? "C" : "Y"}${late[0] ? "W" : ""}|${k.factory}`;
}
const learnFormId = (k, p) => "form|" + k + "|" + p;
function learnForm(c, i) { const p = learnShape(c, i); return p ? BiseoLearn.clean(learnFormId(i.k, p), learnMap()[learnFormId(i.k, p)]) : null; }
/** 낱말·줄 고침으로 다 담지 못한 글이면 양식째 기억. 반환 = {text, undo} | null */
function learnFormPut(c, v, i) {
  const p = learnShape(c, i); if (!p || !c.learnRaw || c.plain) return null; const raw = c.learnRaw(), old = learnForm(c, i), id = learnFormId(i.k, p), same = (a, b) => a.trimEnd() === b.trimEnd();
  if (same(learnRun({ ...c }, raw), v)) return null;
  const js = BiseoForm.learn(raw, v, { kind: i.k, dirty: s => BiseoLearn.hits(s, BiseoLearn.jobWords(i.dest)), prev: old && old.b }); if (!js || (old && old.b === js && !learnFor(i.k, i.w).some(r => r.at > old.at))) return null;
  const rs = learnFor(i.k, i.w), plain = BiseoLearn.apply(raw, rs, i.prods).text; if (!old && BiseoForm.render(js, raw, i.k) === plain) return null;   // 줄 고침만으로 같은 글이 나오면 양식은 필요 없음
  const m = learnMap(), was = JSON.stringify(m), now = Date.now() + 500; if (!m[id] && Object.keys(m).length >= LEARN_MAX) return null; m[id] = { k: i.k, w: "", t: "form", p, a: "", b: js, at: now, s: now }; if (!learnPut(m)) return null; renderLearn();
  return { text: `기억: ${BiseoForm.say(p)}`, undo: learnBack(was, m) };
}
/** 창의 글을 코드로 바꾼 뒤: 지금 글이 새 기준 */
function learnBase(text) { if (msgCur) { msgCur.savedView = false; msgCur.base = text === undefined ? document.getElementById("msg-text").value : text; learnRow(); } }
const learnNo = new Set();   // [이번만] 누른 것
let learnTimer = null;
function learnDiff(c, v) {
  if (!c || typeof c.base !== "string" || v === learnFrom(c)) return { props: [], skip: {} };
  const i = learnInfo(c); if (!i.k) return { props: [], skip: {} };
  const org = [...(orgData.factories || []), ...(orgData.companies || [])].flatMap(o => [o.rawName, ...(o.alias || [])]);
  const r = BiseoLearn.diff(learnFrom(c), v, { kind: i.k, place: i.place, product: i.product, values: org, rules: (c.used || []).filter(r => r.t !== "form") }); i.words = BiseoLearn.jobWords([...i.place, ...i.product, ...org, ...(i.k === "a" ? approvedTasks.map(t => (t.rawDetails || {}).product) : [])]);
  if (i.k === "a") r.props = r.props.filter(p => p.t === "rep" || p.undo);   // AI 초안은 글이 매번 달라 낱말 바꿈만
  r.props = r.props.filter(p => !learnNo.has((c.key || "") + "|" + BiseoLearn.sig(p))); r.info = i; return r;
}
function learnRow() {
  const box = document.getElementById("msg-learn"), used = document.getElementById("msg-learned"), c = msgCur; if (!box) return; clearTimeout(learnTimer);
  fillRow(); used.textContent = ""; used.style.display = "none"; box.textContent = ""; box.style.display = "none"; if (!c) return;
  if (!c.savedView && (c.plain || (c.used || []).length)) {
    used.appendChild(document.createTextNode(c.plain ? "🧠 기억을 빼고 만든 글입니다 " : `🧠 기억한 대로 ${c.used.length}가지 고침 `)); used.title = (c.used || []).map(BiseoLearn.say).join("\n");
    const ta = document.getElementById("msg-text");
    used.appendChild(mkBtn(c.plain ? "기억한 대로" : "원래 글로", () => {
      const was = ta.value, edited = was !== c.base; c.plain = !c.plain;
      if (c.ip) ipchaRow(); else { ta.value = c.make(); learnBase(); }
      showToast(c.plain ? "기억을 빼고 다시 만들었습니다" : "기억한 대로 다시 만들었습니다", edited ? { label: "고치던 글로", ms: 6000, run: () => { if (msgCur !== c) return; ta.value = was; learnRow(); } } : undefined);
    }, "btn btn-sm")); used.style.display = "";
  }
  const r = learnDiff(c, document.getElementById("msg-text").value); c.pend = r.props.length ? r : null;
  learnAsk(box, r, c, () => learnRow());
}
/** 질문 칸 그리기. done(남은 기준 다시 잡기) */
function learnAsk(box, r, c, done) {
  box.textContent = ""; const sk = r.skip || {}, notes = [];
  if (sk.lock) notes.push(`앱이 보낸 문자를 알아보는 데 쓰는 줄 ${sk.lock}곳은 기억하지 않습니다`);
  const list = sk.list || [], cut = x => x.length > 60 ? x.slice(0, 60) + "…" : x;
  if (!r.props.length && !notes.length && !list.length) { box.style.display = "none"; return; } box.style.display = "";
  if (r.props.length) {
    box.appendChild(mkEl("learn-q", "🧠 고친 내용 기억")); const off = c.off = c.off || new Set(), on = r.props.map(p => !off.has(BiseoLearn.sig(p))), w = r.info.w; let who = typeof c.who === "string" ? c.who : w;
    r.props.forEach((p, i) => { const l = document.createElement("label"), x = document.createElement("input"); x.type = "checkbox"; x.checked = on[i]; x.addEventListener("change", () => { on[i] = x.checked; const s = BiseoLearn.sig(p); if (x.checked) off.delete(s); else off.add(s); }); l.appendChild(x); l.appendChild(document.createTextNode(" " + BiseoLearn.say(p) + (p.n > 1 ? ` (${p.n}곳)` : "") + (learnNow(p, r.info, c) ? " · 다음 글부터 적용" : learnOnly(p, r.info) ? ` · 다음 ${learnOnly(p, r.info)} 글부터 적용` : " · 같은 수정이 한 번 더 나오면 적용"))); box.appendChild(l); });
    const nm = LEARN_KIND[r.info.k] || "이 글", sc = mkEl("learn-sc");
    if (w) { const bs = [mkBtn(`${w} 글에만`, () => pick(w), "btn btn-sm btn-primary"), mkBtn(`모든 ${nm}`, () => pick(""), "btn btn-sm")], pick = v => { who = c.who = v; bs.forEach((b, i) => b.classList.toggle("btn-primary", (i === 0) === !!v)); }; bs.forEach(b => sc.appendChild(b)); pick(who); }
    else sc.appendChild(mkEl("muted", `모든 ${nm}에 씁니다`));
    box.appendChild(sc); const row = mkEl("msg-row");
    row.appendChild(mkBtn("바로 기억", () => { const ps = r.props.filter((_, i) => on[i]); r.props.filter((_, i) => !on[i]).forEach(p => learnNo.add((c.key || "") + "|" + BiseoLearn.sig(p))); if (!ps.length) { showToast("체크한 것이 없어 기억하지 않았습니다"); done(false); return; } const made = c === msgCur && !c.ip && c.make && c.base === c.make(); if (learnSave(r.info.k, who, ps)) {
      learnAgain(c, made); done(true); } }, "btn btn-primary btn-sm"));
    row.appendChild(mkBtn("이번만", () => { r.props.forEach(p => learnNo.add((c.key || "") + "|" + BiseoLearn.sig(p))); done(false); }, "btn btn-sm")); box.appendChild(row);
  }
  if (list.length) {
    box.appendChild(mkEl("learn-q learn-one", "📌 이번 글에만 씀 (다음 글에는 넣지 않음)"));
    list.slice(0, 8).forEach(x => box.appendChild(mkEl("learn-n", `${x.label ? x.label + " : " : ""}${x.from ? cut(x.from) + " → " : "추가 "}${x.to ? cut(x.to) : "삭제"} · ${x.why}`)));
    if (list.length > 8) box.appendChild(mkEl("muted learn-n", `그 밖에 ${list.length - 8}곳`));
  }
  notes.forEach(t => box.appendChild(mkEl("muted learn-n", t)));
}
function learnSave(k, w, ps) {
  const u = learnPutRules(k, w, ps); if (!u) return false;
  showToast(`기억했습니다. 다음 글부터 이렇게 씁니다`, { label: "되돌리기", ms: 6000, run: () => { u(); learnNo.clear(); renderLearn(); if (msgCur) learnRow(); showToast("되돌렸습니다"); } });
  return true;
}
/** 규칙 저장. cand = 후보로만(job = 처음 본 건). 반환 = 되돌리는 함수, 못 하면 null */
function learnPutRules(k, w, ps, cand, job) {
  const m = learnMap(), old = JSON.stringify(m), now = Date.now();
  if (Object.keys(m).length + ps.filter(p => !p.undo && !p.id).length > LEARN_MAX) Object.keys(m).filter(id => m[id] && m[id].c).sort((a, b) => m[a].s - m[b].s).slice(0, 20).forEach(id => delete m[id]);   // 꽉 차면 후보부터 비움
  if (Object.keys(m).length + ps.filter(p => !p.undo && !p.id).length > LEARN_MAX) { showToast(`기억은 ${LEARN_MAX}개까지입니다. 설정에서 안 쓰는 것을 지워 주세요`); return null; }
  ps.forEach((p, i) => {
    if (p.undo) { delete m[p.undo]; return; }
    const same = Object.keys(m).find(id => { const x = m[id]; return x && x.k === k && (x.w || "") === w && x.t === p.t && (x.p || "") === (p.p || "") && (x.a || "") === (p.a || "") && (x.m || "") === (p.m || "") && (x.o || "") === (p.o || "") && ((p.t !== "add" && !cand && !x.c) || x.b === p.b || (p.t === "add" && !cand && !x.c && BiseoLearn.sim(x.b, p.b) >= 0.6)); });   // v1.99 같은 자리의 비슷한 줄은 새 문장으로 바꿈(두 번 안 넣음)
    const id = p.id && m[p.id] && (m[p.id].w || "") === w ? p.id : same || p.nid || now.toString(36) + i + Math.random().toString(36).slice(2, 6);
    m[id] = { k, w, t: p.t, p: p.p || "", a: p.a || "", b: p.b == null ? "" : p.b, ...(p.m ? { m: p.m } : {}), ...(p.o ? { o: p.o } : {}), at: p.id === id && m[id] ? m[id].at : now + i, s: now, ...(cand ? { c: 1, j: String(job || "").slice(0, 80) } : {}) };
  });
  if (!learnPut(m)) return null; renderLearn(); return learnBack(old, m);
}
function learnBack(old, m) { return () => { const cur = learnMap(), was = JSON.parse(old); Object.keys(m).forEach(id => { if (JSON.stringify(m[id]) !== JSON.stringify(was[id])) { if (was[id]) cur[id] = was[id]; else delete cur[id]; } }); Object.keys(was).forEach(id => { if (!m[id]) cur[id] = was[id]; }); learnPut(cur); }; }
/** 제품별 사실(공장·뚜껑색·용도·한 빠렛) 기억. 이미 같으면 null, 아니면 되돌리는 함수 */
function learnFact(f, key, v) {
  const m = learnMap(), old = JSON.stringify(m), id = "f" + f + "|" + key; if (!key || !v || (m[id] && m[id].b === v)) return null; if (!m[id] && Object.keys(m).length >= LEARN_MAX) return null;
  m[id] = { k: "*", w: "", t: "fact", p: f, a: key, b: String(v), at: Date.now(), s: Date.now() }; if (!learnPut(m)) return null; renderLearn(); return learnBack(old, m);
}
const LEARN_CAND = 60 * 86400000;
function learnJob(c) { return String((c.log && c.log.tasks && c.log.tasks[0]) || (c.lt && c.lt[0]) || c.key || ""); }
function learnWho(c, i) { return typeof c.who === "string" ? c.who : i.w; }
/** 같은 고침을 다른 건에서 60일 안에 본 적이 있는지 */
function learnSeen(p, i, c) { const s = BiseoLearn.sig(p), w = learnWho(c, i), j = learnJob(c); const like = r => r.t === "add" && p.t === "add" && (r.p || "") === (p.p || "") && (r.a || "") === (p.a || "") && (r.m || "") === (p.m || "") && BiseoLearn.sim(r.b, p.b) >= 0.6; return learnRules(true).find(r => (r.c || (r.o && !i.prods.includes(r.o))) && r.k === i.k && r.w === w && (BiseoLearn.sig(r) === s || like(r)) && (r.o || (Date.now() - r.s < LEARN_CAND && r.j !== j))); }
/** v2.1 처음 본 고침: 제품이 하나뿐인 글이면 그 제품 글에 바로 씀(다른 제품에서도 나오면 모두에). 제품이 여럿이면 "" = 한 번 더 나올 때까지 후보 */
function learnOnly(p, i) { return i.k !== "a" && i.prods.length === 1 ? i.prods[0] : ""; }
const learnFrom = c => c.lb && c.lb.of === c.base ? c.lb.t : c.base;
/** v2.1 기억한 뒤 비교 기준을 새로 잡음: 같은 창에서 두 번째·세 번째로 고친 것도 그때마다 새로 봄 */
function learnAgain(c, made) {
  const i = learnInfo(c), v = c === msgCur ? document.getElementById("msg-text").value : c.lastV;
  if (made) { c.base = c.make(); c.lb = null; }
  else if (typeof v === "string") { c.lb = { of: c.base, t: v }; c.used = BiseoLearn.usedIn(v, learnFor(i.k, i.w)); }   // 다시 만들 수 없는 글은 방금 쓴 글이 다음 비교의 기준
  learnMute(c, v);
}
/** 기준과 글이 아직 다른 곳 가운데 '기억 삭제·바꿈'으로 읽히는 것은 준이 한 것이 아님 → 이 글에서는 안 봄 */
function learnMute(c, v) { if (typeof v !== "string") return; learnDiff(c, v).props.filter(p => p.undo || p.id).forEach(p => learnNo.add((c.key || "") + "|" + BiseoLearn.sig(p))); }
/** 이번에 바로 기억할 고침인지: 말투 낱말 / 이미 기억한 것을 또 고침 / 다른 건에서 이미 한 번 나온 고침. 나머지는 후보로만 */
function learnNow(p, i, c) { return !!(p.undo || p.id || BiseoLearn.asking(p) || BiseoLearn.wording(p, i.words || []) || learnSeen(p, i, c)); }
/** 글을 쓴 때(보냄·복사·저장): 묻지 않고 기억. 몇 번을 고쳐 쓰든 그때마다. 반환 = {text, undo} | null */
function learnAuto(c, v) {
  if (c.lastV === v) return null; const again = c.lastV !== undefined;
  const r = learnDiff(c, v), i = r.info || learnInfo(c); if (!i.k || typeof c.base !== "string") return null; c.lastV = v;
  const w = learnWho(c, i), made = !c.ip && !c.toEdit && !!c.make && c.base === c.make(), ps = r.props.filter(p => !(c.off && c.off.has(BiseoLearn.sig(p)))), now = [], cand = [], us = [];
  ps.forEach(p => { if (learnNow(p, i, c)) now.push(p); else if (learnOnly(p, i)) now.push({ ...p, o: learnOnly(p, i) }); else cand.push(p); });
  if (c.cmp) now.concat(cand).forEach(p => { if (!p.undo && !p.id) p.nid = "k" + learnHash([i.k, w, p.o || "", BiseoLearn.sig(p)].join("|")); });   // 폰과 컴퓨터가 동시에 배워도 한 줄
  if (again) { const m = learnMap(), old = JSON.stringify(m), j = learnJob(c); let ch = false; Object.keys(m).forEach(id => { const x = m[id]; if (x && x.c && x.k === i.k && x.j === j && !cand.some(p => BiseoLearn.sig(p) === BiseoLearn.sig(x)) && !learnHas(c, x, v)) { delete m[id]; ch = true; } }); if (ch && learnPut(m)) us.push(learnBack(old, m)); }   // 같은 글에서 다시 바꾼 옛 후보는 지움
  const drop = now.map(p => !p.undo && !p.o && learnSeen(p, i, c)).filter(Boolean);
  if (drop.length) { const m = learnMap(), old = JSON.stringify(m); drop.forEach(x => delete m[x.id]); if (learnPut(m)) us.push(learnBack(old, m)); }
  if (now.length) { const u = learnPutRules(i.k, w, now); if (u) us.push(u); }
  if (cand.length) { const u = learnPutRules(i.k, w, cand, true, learnJob(c)); if (u) us.push(u); }
  const f = learnFormPut(c, v, i); if (f) us.push(f.undo);
  if (us.length) learnAgain(c, made);
  if (!now.length && !cand.length && !f) return null;
  return { text: [now.length && `기억: ${now.map(BiseoLearn.say).join(", ")}`, f && f.text, cand.length && !f && `한 번 더 나오면 기억: ${cand.map(BiseoLearn.say).join(", ")}`].filter(Boolean).join(" · "), undo: () => { us.reverse().forEach(u => u()); } };
}
/** 후보로 적어 둔 고침이 지금 글에 그대로 있는지 */
function learnHas(c, x, v) { return x.t === "add" || x.t === "rep" ? BiseoLearn.usedIn(v, [x]).length > 0 : true; }
/** 창을 닫을 때: 쓴 뒤 더 고친 것까지 기억하고 한 일을 알림(되돌리기) */
function learnClose(c, v) {
  if (!c || !c.usedText || typeof c.base !== "string") return;
  const t = learnAuto(c, v); if (t) (c.did = c.did || []).push(t); fillClose(c, v);
}
document.addEventListener("input", e => { if (e.target && e.target.id === "msg-text") { clearTimeout(learnTimer); learnTimer = setTimeout(learnRow, 1200); } });   // 한글을 이어 쓰는 동안에는 안 나옴
/** 체크를 바꿔 글을 다시 만들 때 고치던 글이 있었으면 되살릴 단추 */
function learnKeepText(c, was) { if (!c || was === null) return; showToast("고른 것에 맞춰 글을 다시 만들었습니다", { label: "고치던 글로", ms: 6000, run: () => { if (msgCur !== c) return; document.getElementById("msg-text").value = was; learnRow(); } }); }
function learnTyped(c) { const v = document.getElementById("msg-text").value; return c && typeof c.base === "string" && v.trim() && v !== c.base ? v : null; }

// ---- v2.1 카톡·문자 입력칸에서 마저 고쳐 보낸 글: 앱이 넘긴 글과 실제로 보낸 글을 대조해 기억 ----
let outMsgs = [];   // 최근 3일 보낸 글(store.js)
const CMP_KEY = "biseo_msg_cmp", CMP_DAY = 3 * 86400000;
function learnHash(s) { let a = 5381, b = 52711; for (const ch of s) { const x = ch.codePointAt(0); a = (a * 33 ^ x) >>> 0; b = (b * 31 ^ x) >>> 0; } return a.toString(36) + b.toString(36); }
/** 앱에서 넘긴 글마다 그 뒤 실제로 보낸 글(여러 번이면 순서대로) → [{m, ts, sent:[{id, body}]}] */
function learnPairs(logs, outs, now) {
  const by = new Map(); Object.keys(logs || {}).forEach(tid => (logs[tid] || []).forEach(m => { if (m.off || m.src === "found" || !LEARN_KIND[m.kind] || !m.body || !(now - Date.parse(m.at) < CMP_DAY)) return; const o = by.get(m.id) || { m, ts: [], sent: [] }; o.ts.push(tid); by.set(m.id, o); }));
  const L = [...by.values()]; (outs || []).forEach(r => {
    const ed = /에서 [“"]([\s\S]+)[”"]로 편집됨\s*$/.exec(r.body), body = (ed ? ed[1] : r.body).replace(/\r/g, "").trimEnd(), at = Date.parse(r.at); if (/(?:\.\.\.|…|전체\s*보기)$/.test(body)) return;
    const c = L.map(x => { const a = Date.parse(x.m.at); return at >= a - (x.m.src === "mark" ? 12 * 3600000 : 2 * 60000) && at <= a + 3600000 ? { x, v: BiseoLearn.sim(x.m.body, body), a } : null; }).filter(x => x && x.v >= 0.7).sort((p, q) => q.v - p.v || q.a - p.a)[0];
    if (c) c.x.sent.push({ id: String(r.id), body, at });
  });
  L.forEach(x => x.sent.sort((a, b) => a.at - b.at)); return L.filter(x => x.sent.length);
}
function learnKakao() {
  if (!CLOUD() || msgCur || !outMsgs.length) return; let seen = {}; try { seen = JSON.parse(localStorage.getItem(CMP_KEY) || "{}") || {}; } catch (e) {}
  const now = Date.now(), did = [], old = JSON.stringify(seen); Object.keys(seen).forEach(k => { if (!seen[k] || now - (Number(seen[k].at) || 0) > 2 * CMP_DAY) delete seen[k]; });
  const todo = learnPairs(shipMsgs, outMsgs, now).sort((a, b) => Date.parse(a.m.at) - Date.parse(b.m.at)).map(x => { const s = seen[x.m.id], i = s ? x.sent.findIndex(r => r.id === s.r) : -1; return { ...x, from: i, new: s && i < 0 ? [] : x.sent.slice(i + 1) }; }).filter(x => x.new.length);
  todo.forEach(x => { seen[x.m.id] = { r: x.sent[x.sent.length - 1].id, at: now }; }); if (JSON.stringify(seen) !== old) { try { prefSet(CMP_KEY, Object.keys(seen).length ? JSON.stringify(seen) : null); } catch (e) { return; } }
  for (const x of todo) { try {
    const ts = x.ts.map(shipTaskById).filter(Boolean); if (ts.length !== x.ts.length) continue; const c = learnSentCur(x.m, ts, x.from >= 0 ? x.sent[x.from].body : x.m.body);
    for (const r of x.new) { const t = learnAuto(c, r.body); if (t) did.push(t); }
  } catch (e) { console.error("learn kakao", e); } }
  if (did.length) showToast(`카톡에서 고친 글도 기억했습니다. ${did.map(x => x.text).join(" · ")}`, { label: "되돌리기", ms: 9000, run: () => { did.reverse().forEach(x => x.undo()); renderLearn(); showToast("되돌렸습니다"); } });
}
/** 이미 보낸 글을 문자 창처럼 다루는 값 */
function learnSentCur(m, ts, base) {
  let fts = ts.map(msgTaskF); const k0 = BiseoMsg.loadKey(fts[0]), org = orgData.factories || [], live = fts.map(t => ({ ...t, done: false, status: "정상", isShip: true })); if (live.length > 1 && k0.factory) fts = BiseoMsg.dispatchGroup(live[0], live);
  const c = { key: "m:" + m.id, lk: m.kind, lt: ts.map(t => t.id), fts, base, cmp: true, toEdit: true }; if (m.kind === "d") c.lw = ""; else if (m.kind === "f" || m.kind === "i") c.lw = k0.factory || "";
  const day = (kstParts(m.at) || {}).day || TODAY, before = sentDispatch.filter(x => Date.parse(x.at) < Date.parse(m.at) - 60000);
  if (fts.length === ts.length && (m.kind === "d" || m.kind === "f")) c.learnRaw = () => m.kind === "d" ? BiseoMsg.dispatchText(fts, day, org, before, false) : BiseoMsg.isBuildchem(k0.factory, org) ? BiseoMsg.buildchemText(fts, facSender(), false).text : BiseoMsg.factoryText(fts).text;
  const i = learnInfo(c); c.used = BiseoLearn.usedIn(base, learnFor(i.k, i.w)); return c;
}

// ---- AI 대화 초안 ----
function learnDraft(raw) { return BiseoLearn.apply(raw, learnFor("a", "")).text; }
function learnDraftSaved(raw, v, to) {
  const x = BiseoLearn.apply(raw, learnFor("a", "")), c = { lk: "a", lw: "", base: x.text, used: x.used, key: "a", ld: { receiver: to } }, r = learnDiff(c, v);
  if (!r.props.length) return; c.usedText = true; learnClose(c, v);
}

// ---- 설정: 기억한 문자 고침 ----
function renderLearn() {
  const box = document.getElementById("learn-list"); if (!box) return; box.textContent = ""; const rs = learnRules(true);
  if (!rs.length) { box.appendChild(mkEl("muted", "아직 기억한 것이 없습니다. 문자 창에서 글을 고치고 보내거나 저장하면 여기에 쌓입니다.")); return; }
  const g = new Map(); rs.forEach(r => { const n = r.t === "fact" ? "제품별로 기억한 것" : r.c ? "한 번 더 나오면 적용할 것" : `${LEARN_KIND[r.k] || "그 밖의 글"} · ${r.w || "모두"}`; g.set(n, [...(g.get(n) || []), r]); });
  [...g.keys()].sort().forEach(n => { box.appendChild(mkEl("learn-g", n)); g.get(n).forEach(r => {
    const row = mkEl("learn-r"); row.appendChild(mkEl("learn-t", BiseoLearn.say(r)));
    row.appendChild(mkBtn("삭제", () => { const m = learnMap(), v = m[r.id]; delete m[r.id]; if (!learnPut(m)) return; renderLearn(); showToast("기억에서 삭제했습니다", { label: "되돌리기", ms: 6000, run: () => { const x = learnMap(); x[r.id] = v; learnPut(x); renderLearn(); } }); }, "btn btn-sm")); box.appendChild(row); }); });
}
/** 서버 표가 180일 안 바뀐 줄을 지우므로, 60일 지난 기억은 확인 날짜만 고쳐 살려 둠(서버 값을 읽은 뒤에만 부름) */
function learnKeep() {
  const m = learnMap(), now = Date.now(); let ch = false;
  Object.keys(m).forEach(id => { if (m[id] && m[id].c && now - (Number(m[id].s) || 0) > LEARN_CAND) { delete m[id]; ch = true; } });   // 60일 안에 다시 안 나온 후보는 지움
  Object.keys(m).forEach(id => { if (m[id] && now - (Number(m[id].s) || 0) > 60 * 86400000) { m[id] = { ...m[id], s: now }; ch = true; } }); if (ch) learnPut(m);
}
