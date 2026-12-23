/* 준의 업무비서 v1.38 — 비서 목소리로 읽기 전 글 다듬기(숫자·시각·날짜·번호를 한국어 읽기로)
   수집 앱 Core.kt koRead 와 같은 규칙(같은 시험 문장 tests/data/ko_read_cases.json 으로 결과 일치 확인) */
(function (G) {
  const D = ["영", "일", "이", "삼", "사", "오", "육", "칠", "팔", "구"];
  function sino4(n) {   // 0 < n < 10000
    const u = ["", "십", "백", "천"]; let s = "", p = 0;
    while (n > 0) { const d = n % 10; if (d) s = (d === 1 && p > 0 ? "" : D[d]) + u[p] + s; n = Math.floor(n / 10); p++; }
    return s;
  }
  function sino(n) {    // 정수 → 일 이 삼(한자어)
    n = Math.floor(Math.abs(n)); if (n === 0) return "영";
    const big = ["", "만", "억", "조"]; let s = "", p = 0;
    while (n > 0 && p < 4) {
      const c = n % 10000;
      if (c) s = (c === 1 && p === 1 ? "" : sino4(c)) + big[p] + (s ? " " + s : "");
      n = Math.floor(n / 10000); p++;
    }
    return s.trim();
  }
  const N1 = ["", "한", "두", "세", "네", "다섯", "여섯", "일곱", "여덟", "아홉"];
  const N10 = ["", "열", "스물", "서른", "마흔", "쉰", "예순", "일흔", "여든", "아흔"];
  function native(n) {  // 1~99 → 한 두 세(고유어, 단위 앞 꼴). 그 밖은 한자어
    if (n < 1 || n > 99 || n !== Math.floor(n)) return sino(n);
    if (n === 20) return "스무";
    return N10[Math.floor(n / 10)] + N1[n % 10];
  }
  function num(s) {     // "25.5" "1,500" → 읽기(한자어)
    s = String(s).replace(/,/g, "");
    const [a, b] = s.split(".");
    let r = sino(parseInt(a || "0", 10));
    if (b) r += " 점 " + [...b].map(c => D[+c]).join(" ");
    return r;
  }
  const digits = s => [...String(s)].map(c => c === "0" ? "공" : D[+c]).join("");
  const MON = m => (m === 6 ? "유" : m === 10 ? "시" : sino(m)) + "월";
  // 고유어로 읽는 단위(앞 숫자 1~99), 나머지 단위는 한자어
  const NATIVE = "시간|시|건|대|명|개(?!월)|곳|군데|살|번째|번|통|가지|판|장|병|박스|봉|포대|자루|마리";
  const SINO = "톤|분|초|원|퍼센트|%|일|월|년|층|호|회|차|동|번지|킬로|키로|kg|km|미터|m|리터|L|도|주|개월|평|루베";

  function koRead(text) {
    let t = String(text == null ? "" : text);
    // 1) 지울 기호·바꿀 기호
    t = t.replace(/[①②③④⑤⑥⑦⑧⑨⑩]/g, c => sino("①②③④⑤⑥⑦⑧⑨⑩".indexOf(c) + 1) + " 단계 ");
    t = t.replace(/[⚠✓✔✗✘•·▶◀★☆※→←↑↓⏳✍📞💬💛📝🚚✉🔗\uFE0F]/gu, " ");
    // 2) 전화번호(가짜 포함) → '번호' (숫자 9자리 넘는 덩어리, 0으로 시작하는 하이픈 번호)
    t = t.replace(/(?<![0-9A-Za-z_])0\d{1,2}[-. ]\d{3,4}[-. ]\d{4}(?![0-9A-Za-z_])/g, "번호").replace(/\d{9,}/g, "번호");
    // 3) 차량번호: 숫자 2~3 + 한글 1 + 숫자 4 → 숫자 한 자씩
    t = t.replace(/(\d{2,3})([가-힣])(\d{4})(?!\d)/g, (_, a, h, b) => digits(a) + " " + h + " " + digits(b));
    // 4) 천 단위 쉼표
    t = t.replace(/(\d{1,3}(?:,\d{3})+)(?!\d)/g, m => m.replace(/,/g, ""));
    // 5) 시각 HH:MM
    t = t.replace(/(?<!\d)(\d{1,2}):(\d{2})(?!\d)/g, (_, h, m) => {
      const H = +h, M = +m; if (H > 24 || M > 59) return _;
      return (H === 0 ? "영" : native(H)) + " 시" + (M ? " " + sino(M) + " 분" : "");
    });
    // 6-1) 날짜 YYYY-MM-DD / YYYY.MM.DD / YYYY/MM/DD
    t = t.replace(/(?<!\d)((?:19|20)\d{2})[-./](\d{1,2})[-./](\d{1,2})(?!\d)/g, (_, y, m, d) => (+m >= 1 && +m <= 12 && +d >= 1 && +d <= 31) ? sino(+y) + "년 " + MON(+m) + " " + sino(+d) + "일" : _);
    // 6) 날짜 M/D (앞뒤가 숫자가 아님)
    t = t.replace(/(?<![\d/])(\d{1,2})\/(\d{1,2})(?![\d/])/g, (_, m, d) => (+m >= 1 && +m <= 12 && +d >= 1 && +d <= 31) ? MON(+m) + " " + sino(+d) + "일" : _);
    // 7) 범위 A~B단위
    t = t.replace(new RegExp("(\\d+(?:\\.\\d+)?)[ \\t]*[~\\-][ \\t]*(\\d+(?:\\.\\d+)?)[ \\t]*(" + NATIVE + ")", "g"), (_, a, b, u) => rd(a, u) + "에서 " + rd(b, u) + " " + u);
    t = t.replace(new RegExp("(\\d+(?:\\.\\d+)?)[ \\t]*[~\\-][ \\t]*(\\d+(?:\\.\\d+)?)[ \\t]*(" + SINO + ")", "g"), (_, a, b, u) => num(a) + "에서 " + num(b) + " " + unitWord(u));
    // 8) 숫자+단위
    t = t.replace(new RegExp("(\\d+(?:\\.\\d+)?)[ \\t]*(" + NATIVE + ")", "g"), (_, a, u) => rd(a, u) + " " + u);
    t = t.replace(new RegExp("(\\d+(?:\\.\\d+)?)[ \\t]*(" + SINO + ")(?![a-zA-Z])", "g"), (_, a, u) => (u === "월" && /^\d+$/.test(a) && +a >= 1 && +a <= 12 ? MON(+a) : num(a) + " " + unitWord(u)));
    // 9) 남은 숫자는 한자어
    t = t.replace(/\d+(?:\.\d+)?/g, m => num(m));
    t = t.replace(/~/g, "에서 ");
    return t.replace(/[ \t]+/g, " ").replace(/ ?\n ?/g, "\n").trim();
  }
  function rd(a, u) {   // 고유어 단위 앞: 1~99 정수면 고유어(번째는 1→첫)
    if (!/^\d+$/.test(a)) return num(a);
    const n = +a; if (u === "번째" && n === 1) return "첫";
    return n >= 1 && n <= 99 ? native(n) : num(a);
  }
  function unitWord(u) { return u === "%" ? "퍼센트" : u === "kg" ? "킬로그램" : u === "km" ? "킬로미터" : u === "m" ? "미터" : u === "L" ? "리터" : u; }
  // 문장 나누기: 다 바꾼 뒤 . ? ! 줄바꿈에서만, 조각 최대 120자
  function koSplit(text, max) {
    max = max || 120; const out = [];
    const parts = String(text).split(/(?<=[.?!。])\s+|\n+/).map(s => s.trim()).filter(Boolean);
    let cur = "";
    for (const p of parts) {
      if (p.length > max) {      // 너무 긴 문장: 쉼표·공백에서 자름
        if (cur) { out.push(cur); cur = ""; }
        let rest = p;
        while (rest.length > max) { let k = rest.lastIndexOf(",", max); if (k < max / 2) k = rest.lastIndexOf(" ", max); if (k < 1) k = max - 1; out.push(rest.slice(0, k + 1).trim()); rest = rest.slice(k + 1).trim(); }
        cur = rest; continue;
      }
      if (cur && cur.length + 1 + p.length > max) { out.push(cur); cur = p; } else cur = cur ? cur + " " + p : p;
    }
    if (cur) out.push(cur);
    return out;
  }
  const api = { koRead, koSplit, sino, native };
  G.KoRead = api;
  if (typeof module !== "undefined" && module.exports) module.exports = api;
})(typeof globalThis !== "undefined" ? globalThis : this);
