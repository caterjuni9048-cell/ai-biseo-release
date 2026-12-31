/* v2.1 글 양식 기억(배차·공장 글): 준이 줄을 옮기거나 새로 짠 글을 통째 양식으로 기억하고, 다음 글은 그 건의 값으로 채움.
   같은 모양(공장 · 1건/여러 건 · 야상/당착 · 주말 넘김)의 글에만 씀. 고칠 때마다 새 양식으로 바뀜. learn.js가 부름 */
window.BiseoForm = (() => {
  // 자리: N 제품 B 제품((바)→(바닥)) K 제품(괄호 뺌) t 톤수 p 빠렛 P 빠렛 줄 D 도착지 W 도착 날·시각 y 도착 날 w 도착 시각 q 도착 요일 i 번호 / T 날짜 n 건수 m 야상·당착 e 금일·내일·토요일 a 상차지 l 상차시간 c 연락처 s 제품 요약 v 차량 줄
  const O = "\u27e6", C = "\u27e7", RE = /\u27e6(\w)\u27e7/g, tok = k => O + k + C, HOLE = /확인 필요|동 확인|당착 확인|상세주소 미정/;
  const DAY = "\\d{1,2}/\\d{1,2}\\([일월화수목금토]\\)", esc = s => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), SEP = s => !s.trim() || /^\s*[-=_─]{5,}\s*$/.test(s), HEAD = /^\s*[(\[]\s*(?:추가\s*)?(?:야상|당착|[일월화수목금토]도착|\u27e6m\u27e7)\s*(\d+)\s*[)\]]\s*$/;
  const lines = t => String(t || "").replace(/\r/g, "").split("\n").map(x => x.trimEnd());
  const names = n => ({ N: n, B: n.replace(/\(바\)/, "(바닥)"), K: n.replace(/\s*\([^()]*\)/g, "").trim() });
  const ton = s => { const m = /^(\d+(?:\.\d+)?)톤$/.exec(s); return m && m[1]; };

  /** 자동 글 → { g: 글 전체 값, items: 건별 값, labels: 줄 라벨 → 그 줄의 기본 모양 } | null(제품이 둘이거나 특별한 줄이 있는 글) */
  function parse(A, kind) {
    const L = lines(A), bk = L.some(x => /^업체명\s*:/.test(x)), items = [], g = {}; let cur = null, m;
    if (!(m = new RegExp("^\\* (" + DAY + ") ").exec(L[0]))) return null; g.T = m[1];
    for (const x of L.slice(1)) {
      if (SEP(x)) continue;
      if (HEAD.test(x)) { items.push(cur = { i: String(items.length + 1) }); continue; }
      if (/^[#@]|^\d\)/.test(x)) cur = null;
      if (!cur) {
        if ((m = /^- 상차시간 : (.+)$/.exec(x))) g.l = m[1]; else if ((m = /^- 상차지 : (.+)$/.exec(x))) g.a = m[1]; else if ((m = /^연락처 : (.+)$/.exec(x))) g.c = m[1]; else if (/^3\) 차량 배차/.test(x)) g.v = x;
        else if ((m = /^1\) (.+?)(?: - \d+건)? 출고 확인/.exec(x))) g.s = m[1]; else if ((m = /^# \S+ (금일|내일|[일월화수목금토]요일) .*배차 부탁드립니다\.$/.exec(x))) g.e = m[1];
        continue;
      }
      const put = o => Object.keys(o).every(k => { if (o[k] === undefined || cur[k] !== undefined) return false; cur[k] = o[k]; return true; });
      const when = s => { const w = /^(\d{1,2}일\(([일월화수목금토])\)) (.+)$/.exec(s); return w ? { W: s, y: w[1], q: w[2], w: w[3] } : { W: s, w: s }; };
      let ok = false;
      if (kind === "f" && !bk) { if ((m = /^- (.+?) (\d+(?:\.\d+)?톤)\((\d+)p\)$/.exec(x))) ok = put({ ...names(m[1]), t: ton(m[2]), p: m[3] }); else if ((m = /^=> (.+) \/ (.+) 도착$/.exec(x))) ok = put({ D: m[1], ...when(m[2]) }); }
      else if (kind === "f") {
        if ((m = /^제품명 : (.+)$/.exec(x))) ok = put(names(m[1])); else if ((m = /^수량 : (\d+(?:\.\d+)?톤) \((\d+)PLT\)$/.exec(x))) ok = put({ t: ton(m[1]), p: m[2] });
        else if ((m = /^도착지 : (.+)$/.exec(x))) ok = put({ D: m[1] }); else if ((m = /^도착시간 : (.+)$/.exec(x))) ok = put(when(m[1])); else ok = /^출고번호 : 미기재$/.test(x);
      } else if (kind === "d") {
        if ((m = /^- 하차지 : (.+)$/.exec(x))) ok = put({ D: m[1] }); else if ((m = /^- 하차시간 : (.+) 도착$/.exec(x))) ok = put(when(m[1]));
        else if ((m = /^- 제품 : ([^,+\/]+?)\s*(\d+(?:\.\d+)?톤)$/.exec(x))) ok = put({ ...names(m[1]), t: ton(m[2]) }); else if ((m = /^- 빠렛 : (.+)$/.exec(x))) ok = put({ P: m[1], p: (/^(\d+)개/.exec(m[1]) || [])[1] || "" });
      }
      if (!ok) return null;
    }
    if (!items.length || items.some(x => !x.N || !x.t || !x.D || !x.w)) return null;
    g.n = String(items.length); g.m = (/야상|당착/.exec((L.find(x => HEAD.test(x)) || "") + L[0]) || [])[0]; if (/추가/.test(L[0])) return null;   // 빌드켐 주말 글엔 야상 말이 없음
    if (items.every(x => x.q === items[0].q)) g.q = items[0].q;
    return { g, items, bk };
  }
  // 값만 바꾼 줄(시각·주소를 이번 건만 고침)의 기본 모양
  const BASE = [[/^(\s*-?\s*상차지\s*:\s*).+$/, "a", ""], [/^(\s*-?\s*상차시간\s*:\s*).+$/, "l", ""], [/^(\s*-?\s*(?:하차지|도착지)\s*:\s*).+$/, "D", ""], [/^(\s*-?\s*(?:하차시간|도착시간)\s*:\s*).+?(\s*도착)?$/, "W", "$2"], [/^(\s*=>\s*).+ \/ .+ 도착$/, "D", " / " + O + "W" + C + " 도착"], [/^(\s*연락처\s*:\s*).+$/, "c", ""]];

  /** 줄의 값 → 자리. 돌려줌 [가능한 모양들] | null(다른 건에 쓰면 안 되는 값이 남음). S = 쓸 수 있는 값, it = 그 건(번호) */
  function slot(s, S, loop, ctx) {
    if (S.a && BASE[0][0].test(s)) return [s.replace(BASE[0][0], (x, b) => b + tok("a"))];   // 상차지는 앱이 보낸 글을 알아보는 줄이라 늘 자동 글 값
    const V = window.BiseoLearn.hasVol, go = (src, nm) => {
      let t = src; const rep = (re, k) => { t = t.split(/(\u27e6\w\u27e7)/).map((x, i) => i % 2 ? x : x.replace(re, (...a) => { const b = typeof a[1] === "string" ? a[1] : ""; return b + tok(k); })).join(""); };
      const lit = (k, a = "", z = "") => { if (S[k]) rep(new RegExp(a + (HOLE.test(S[k]) && S[k].replace(/\([^()]*\)/g, "").trim().length >= 4 ? S[k].split(/\([^()]*확인\)/).map(esc).join("\\([^()]+\\)") : esc(S[k])) + z, "g"), k); };
      if (S.v && t === S.v) return tok("v");
      lit("D"); lit("s"); lit("P"); lit("W"); lit("l"); lit("c", "", "(?!\\d)"); lit("y", "(?<!\\d)"); lit("w"); lit("T", "(?<!\\d)");
      if (S[nm]) lit(nm, "(?<![0-9A-Za-z가-힣])", "(?![A-Za-z0-9])");
      if (S.t) rep(new RegExp("(?<![\\d.])" + esc(S.t) + "(?=\\s*톤(?!씩))", "g"), "t");
      if (S.p) rep(new RegExp("(?<![\\d.])" + S.p + "(?=\\s*(?:PLT|plt|P|p|파레트|빠렛|팔레트|개)(?![A-Za-z가-힣]))", "g"), "p");
      if (S.q) rep(new RegExp(S.q + "(?=도착|요일)", "g"), "q"); if (S.e) rep(new RegExp("(?<![가-힣])" + S.e + "(?![가-힣])", "g"), "e");
      if (S.m) rep(new RegExp(S.m, "g"), "m"); if (S.n) rep(new RegExp("(?<!\\d)" + S.n + "(?=\\s*건|장\\s)", "g"), "n");
      if (S.i) t = t.replace(new RegExp("(도착|" + tok("m") + ")" + S.i + "(?!\\d)", "g"), "$1" + tok("i")); if (S.i && loop) t = t.replace(new RegExp("^(\\s*)" + S.i + "(?=[).]\\s)"), "$1" + tok("i"));
      return t;
    };
    const bad = t => { const r = t.replace(RE, " ").replace(/^\s*\d[).]\s/, "").replace(/톤|PLT/g, " "); return V(r) || HOLE.test(r) || ctx.dirty(r) || /[{}\u27e6\u27e7]/.test(r); };
    const out = [];
    for (const nm of ["N", "B", "K"]) { const t = go(s, nm); if (!bad(t) && !out.includes(t)) out.push(t); }
    if (out.length > 1) { const w = out.filter(t => /\u27e6[NBK]\u27e7/.test(t)); if (w.length) return w; }
    if (out.length) return out;
    for (const [re, k, z] of BASE) if (S[k] && re.test(s)) return [s.replace(re, (a, b, c) => b + tok(k) + (z === "$2" ? (typeof c === "string" ? c : "") : z))];
    return null;
  }
  const fixed = t => t.trim() && t.search(RE) < 0;
  const poly = t => /부탁\s*(?:드립|드려|합)|바랍니다|감사합니다|수고하/.test(t);

  /** 자동 글 A와 준이 완성한 글 F → 양식 글(JSON) | null. prev = 지금 기억한 양식(제품별 줄을 넓힐 때 봄) */
  function learn(A, F, opt) {
    const P = parse(A, opt.kind); if (!P) return null; const L = lines(F); while (L.length && !L[L.length - 1].trim()) L.pop(); if (!L.length || L.length > 200) return null;
    const own = new Set(P.items.flatMap(x => (x.N.match(/[0-9A-Za-z가-힣]+/g) || []).filter(w => w.length >= 2)));
    const ctx = { dirty: s => /특별시|광역시|[가-힣]+[0-9]*(?:로|길)\s*\d+/.test(s) || opt.dirty(s) || (s.match(/[0-9A-Za-z가-힣]+/g) || []).some(w => own.has(w)) };
    const lab = x => (/^[\s\-•*■]*([^:：]{1,12}?)\s*[:：]/.exec(x) || [])[1], labs = new Set(lines(A).map(lab).filter(Boolean)), inA = { has: t => lines(A).some(x => x.trim() === t) || labs.has(lab(t)) }, cond = (t, it) => fixed(t) && !SEP(t) && !inA.has(t.trim()) && !poly(t) ? [t, [it.N]] : t;
    const T = { v: 1 }, one = P.items.length === 1;
    if (one) { const S = { ...P.items[0], ...P.g }; T.h = []; for (const x of L) { const a = slot(x, S, false, ctx); if (!a) return null; T.h.push(cond(a[0], P.items[0])); } }
    else {
      const at = L.map((x, i) => HEAD.test(x) ? i : -1).filter(i => i >= 0); if (at.length !== P.items.length || at.some((i, k) => +HEAD.exec(L[i])[1] !== k + 1)) return null;
      const G = [], fill = (from, to, S, loop) => { const o = []; for (let i = from; i < to; i++) { const a = slot(L[i], S, loop, ctx); if (!a) return null; o.push(a); } return o; };
      T.h = fill(0, at[0], P.g, false); if (!T.h) return null; T.h = T.h.map(a => a[0]);
      // 마지막 건 뒤쪽은 어디까지가 그 건인지 앞 건과 맞춰 보고 정함
      const blk = []; let sep = null;
      for (let k = 0; k < at.length - 1; k++) { const b = fill(at[k], at[k + 1], { ...P.g, ...P.items[k] }, true); if (!b) return null; let e = b.length; while (e && SEP(b[e - 1][0])) e--; const s = b.slice(e).map(a => a[0]); if (sep && JSON.stringify(sep) !== JSON.stringify(s)) return null; sep = s; blk.push(b.slice(0, e)); }
      const last = P.items.length - 1, tail = L.slice(at[last]); let B = blk[0].map(a => ({ a, c: null }));
      const walk = (X, it, end) => {   // B(지금까지의 모양)와 X(다음 건)를 맞춤. 한쪽에만 있는 고정 글 줄 = 그 제품에만 쓰는 줄
        const o = []; let i = 0, j = 0; const seen = P.items.slice(0, P.items.indexOf(it)).map(x => x.N);
        while (i < B.length) {
          const x = j < X.length ? X[j] : null, both = x ? B[i].a.filter(t => x.includes(t)) : [];
          if (both.length) { o.push({ a: both, c: B[i].c && [...B[i].c, it.N] }); i++; j++; continue; }
          if (x && fixed(x[0]) && !SEP(x[0]) && !B.slice(i).some(b => b.a.includes(x[0]))) { o.push({ a: x, c: [it.N] }); j++; continue; }
          if (fixed(B[i].a[0])) { o.push({ a: B[i].a, c: B[i].c || seen }); i++; continue; }
          return null;
        }
        while (j < X.length && fixed(X[j][0]) && !SEP(X[j][0]) && !inA.has(X[j][0].trim())) { o.push({ a: X[j], c: [it.N] }); j++; }
        if (!end && j < X.length) return null; B = o; return j;
      };
      for (let k = 1; k < last; k++) if (walk(blk[k], P.items[k], false) === null) return null;
      const S = { ...P.g, ...P.items[last] }, X = []; for (const x of tail) { const a = slot(x, S, true, ctx); if (!a) break; X.push(a); }
      const j = walk(X, P.items[last], true); if (j === null) return null;
      T.b = B.map(x => x.c && !x.a.some(SEP) && !(new Set(x.c).size === P.items.length) ? [x.a[0], [...new Set(x.c)]] : x.a[0]); T.s = sep;
      T.f = []; for (const x of tail.slice(j)) { const a = slot(x, P.g, false, ctx); if (!a) return null; T.f.push(a[0]); }
    }
    // 꼭 있어야 하는 값이 빠졌으면 양식으로 안 씀
    const body = (T.b || T.h).map(x => typeof x === "string" ? x : x[0]).join("\n"), hasK = r => r.test(body);
    if (!hasK(/\u27e6[NBK]\u27e7/) || !hasK(/\u27e6t\u27e7/) || !hasK(/\u27e6D\u27e7/) || !hasK(/\u27e6[Ww]\u27e7/) || !(T.h.map(x => typeof x === "string" ? x : x[0]).join("\n")).includes(tok("T"))) return null;
    if (opt.kind === "d" && !["상차지", "상차시간", "하차지", "하차시간", "제품"].every(k => new RegExp("^[\\s\\-•*]*" + k + "\\s*[:：]", "m").test(T.h.concat(T.b || []).map(x => typeof x === "string" ? x : x[0]).join("\n")))) return null;   // 보낸 배차 글을 앱이 알아보는 줄
    // 제품별 줄: 전에 다른 제품으로도 넣었으면 모든 제품에
    let old = null; try { old = JSON.parse(opt.prev || "null"); } catch (e) {} const was = old ? [...(old.h || []), ...(old.b || [])] : [];
    const wide = X => X.map(x => { if (typeof x === "string") return x; const o = was.find(y => (typeof y === "string" ? y : y[0]) === x[0]); return !o ? x : typeof o === "string" ? x[0] : o[1].some(n => !x[1].includes(n)) ? x[0] : x; });
    T.h = wide(T.h); if (T.b) T.b = wide(T.b);
    const js = JSON.stringify(T), back = render(js, A, opt.kind); if (back === null || js.length > 6000) return null;
    // 다시 만들어 본 글이 준의 글과 같은지(이번 건만 고친 값·빈칸을 채운 값은 빼고)
    const X = lines(back), same = X.length === L.length && X.every((x, i) => x === L[i] || (HOLE.test(x) && !HOLE.test(L[i])) || BASE.some(([re]) => re.test(x) && re.test(L[i])));
    return same ? js : null;
  }
  /** 양식 + 다음 자동 글 → 글 | null(값이 모자라면 자동 글 그대로) */
  function render(js, A, kind) {
    let T; try { T = JSON.parse(js); } catch (e) { return null; } const P = parse(A, kind); if (!P || !T || !Array.isArray(T.h) || !!T.b !== P.items.length > 1) return null; let miss = false;
    const put = (X, S) => X.filter(x => typeof x === "string" || x[1].includes(S.N)).map(x => (typeof x === "string" ? x : x[0]).replace(RE, (m, k) => { if (!S[k]) miss = true; return S[k]; }));
    let o; if (!T.b) o = put(T.h, { ...P.items[0], ...P.g });
    else { o = put(T.h, P.g); P.items.forEach((it, k) => { if (k) o.push(...T.s); o.push(...put(T.b, { ...P.g, ...it })); }); o.push(...put(T.f, P.g)); }
    return miss ? null : o.join("\n");
  }
  /** 보여 주는 말 */
  function say(p) { const m = /^([12])([YC])(W?)\|(.*)$/.exec(p) || []; return `글 양식 전체 (${[m[4], m[1] === "2" ? "여러 건" : "1건", m[2] === "C" ? "당착" : m[3] ? "주말 지나 도착" : "야상"].filter(Boolean).join(" · ")})`; }
  return { learn, render, parse, say };
})();
