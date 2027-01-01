/* A안 새 디자인(준 1/1, docs/169): 어두운 화면. 폰이 색을 강제로 뒤집지 않게 하고, 화면 글(style)에 적힌 밝은 색을 어두운 색으로 바꿔 씀.
   새 화면을 만들 때는 밝은 색만 적으면 됨(여기서 자동으로 바뀜). 손으로 정한 색은 skin.css */
(function () {
  "use strict";
  const mq = window.matchMedia("(prefers-color-scheme: dark)"), KEY = "biseo_theme", orig = new WeakMap(), memo = new Map();
  // v3.2 삼성 인터넷은 폰이 어두워도 앱에는 "밝음"이라고 알리고 색을 억지로 뒤집음(준 1/1 캡처: 흰 칸 → #0d0d0d). 설정 > 화면 색 [어둡게]를 고르면 앱이 가진 어두운 색을 직접 씀
  const mode = () => { try { const v = localStorage.getItem(KEY); return v === "light" || v === "dark" ? v : "auto"; } catch (e) { return "auto"; } };
  const isDark = () => mode() === "auto" ? mq.matches : mode() === "dark";
  const lin = v => { v /= 255; return v <= .04045 ? v / 12.92 : Math.pow((v + .055) / 1.055, 2.4); };
  const gam = v => Math.round(255 * Math.min(1, Math.max(0, v <= .0031308 ? 12.92 * v : 1.055 * Math.pow(v, 1 / 2.4) - .055)));
  function toLch(r, g, b) {
    r = lin(r); g = lin(g); b = lin(b);
    const l = Math.cbrt(.4122214708 * r + .5363325363 * g + .0514459929 * b), m = Math.cbrt(.2119034982 * r + .6806995451 * g + .1073969566 * b), s = Math.cbrt(.0883024619 * r + .2817188376 * g + .6299787005 * b);
    const A = 1.9779984951 * l - 2.428592205 * m + .4505937099 * s, B = .0259040371 * l + .7827717662 * m - .808675766 * s;
    return [.2104542553 * l + .793617785 * m - .0040720468 * s, Math.hypot(A, B), Math.atan2(B, A)];
  }
  function toRgb(L, C, h) {
    const a = C * Math.cos(h), b = C * Math.sin(h), l = (L + .3963377774 * a + .2158037573 * b) ** 3, m = (L - .1055613458 * a - .0638541728 * b) ** 3, s = (L - .0894841775 * a - 1.291485548 * b) ** 3;
    return [gam(4.0767416621 * l - 3.3077115913 * m + .2309699292 * s), gam(-1.2684380046 * l + 2.6097574011 * m - .3413193965 * s), gam(-.0041960863 * l - .7034186147 * m + 1.707614701 * s)];
  }
  const COOL = 4.2;   // 회색은 푸른 먹색 쪽으로
  function pick(L, C, h, role) {
    const gray = C < .03;
    if (role === "bg") {
      if (L >= .85) return gray ? [.28 + (1 - L) * .55, .024, COOL] : [.335, Math.min(.06, C * 1.1), h];
      if (gray && L > .6) return [.47, .02, COOL];
      return null;
    }
    if (role === "line") return L > .78 ? (gray ? [.37, .025, COOL] : [.46, Math.min(.07, C), h]) : L < .5 ? [.66, Math.min(.1, C), h] : null;
    if (L > .74) return null;
    return gray ? [Math.max(.76, .99 - L * .42), .015, COOL] : [.84, Math.min(.1, C), h];
  }
  function one(hex, role) {
    const key = role + hex; if (memo.has(key)) return memo.get(key);
    let x = hex.slice(1); if (x.length < 6) x = [...x].map(c => c + c).join("");
    const lch = toLch(parseInt(x.slice(0, 2), 16), parseInt(x.slice(2, 4), 16), parseInt(x.slice(4, 6), 16));
    const n = x.length === 8 ? null : pick(...lch, role), out = n ? "rgb(" + toRgb(...n).join(",") + ")" : hex;
    memo.set(key, out); return out;
  }
  const HEX = /#[0-9a-f]{3,8}(?![\w-])/gi;
  const roleOf = p => /^(color|fill|stroke|caret-color|text-decoration|--ftx)/.test(p) ? "text" : /shadow/.test(p) ? "" : /^(border|outline)/.test(p) ? "line" : /^(background|--fbg)/.test(p) ? "bg" : "";
  const white = v => v.replace(/\bwhite\b/gi, "#ffffff");
  function block(body) {
    // 바탕이 그대로 남는 진한·노란 칸이면 그 칸의 글자색도 그대로 둠
    const bg = /(?:^|[;\s])background(?:-color)?\s*:\s*([^;]+)/i.exec(body), lit = bg && white(bg[1]).match(HEX);
    const keepText = !!lit && lit.every(c => one(c, "bg") === c);
    return body.replace(/(^|[;\s])([a-z-]+)(\s*:\s*)([^;]+)/gi, (m, a, p, c, v) => {
      const r = roleOf(p.toLowerCase()); if (!r || (r === "text" && keepText)) return m;
      return a + p + c + (r === "bg" ? white(v) : v).replace(HEX, x => one(x, r));
    });
  }
  const conv = css => css.replace(/\/\*[\s\S]*?\*\//g, "").replace(/\{([^{}]*)\}/g, (m, b) => "{" + block(b) + "}");
  function paint(el) {
    if (!orig.has(el)) orig.set(el, el.textContent);
    const t = isDark() ? conv(orig.get(el)) : orig.get(el);
    if (el.textContent !== t) el.textContent = t;
  }
  const DARK = /prefers-color-scheme:\s*dark/, medias = [];
  function sheets() {   // 어두울 때만 쓰는 모양(@media)도 고른 대로 켜고 끔
    for (const s of document.styleSheets) { let rs; try { rs = s.cssRules; } catch (e) { continue; } for (const r of rs) if (r.media && DARK.test(r.media.mediaText) && !medias.includes(r)) medias.push(r); }
    const m = mode(); medias.forEach(r => { r.media.mediaText = m === "auto" ? "(prefers-color-scheme: dark)" : m === "dark" ? "all" : "not all"; });
  }
  const metas = [...document.querySelectorAll('meta[name="theme-color"]')].map(e => [e, e.content]);
  function all() {
    const m = mode(); sheets(); document.querySelectorAll("style").forEach(paint);
    document.documentElement.style.colorScheme = m === "auto" ? "" : m;
    const cs = document.querySelector('meta[name="color-scheme"]'); if (cs) cs.content = m === "auto" ? "light dark" : m;
    metas.forEach(([e, c]) => { e.content = m === "auto" ? c : m === "dark" ? "#141d25" : "#edf2f5"; });
    document.querySelectorAll("[data-theme-v]").forEach(b => { b.classList.toggle("active", b.dataset.themeV === m); b.setAttribute("aria-pressed", String(b.dataset.themeV === m)); });
  }
  all();
  new MutationObserver(ms => ms.forEach(m => m.addedNodes.forEach(n => { if (n.tagName === "STYLE") paint(n); }))).observe(document.head, { childList: true });
  mq.addEventListener("change", all); document.addEventListener("DOMContentLoaded", all);
  window.BiseoTheme = { conv, set(v) { try { v === "auto" ? localStorage.removeItem(KEY) : localStorage.setItem(KEY, v); } catch (e) {} all(); } };
})();
