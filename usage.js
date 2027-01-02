/* v2.7 설정: AI 사용량(어느 AI를 어디에 몇 번, 얼마나, 요금). 서버가 부를 때마다 적은 것(DB ai_usage)을 기간별로 더해 보여 줌. 설계 docs/158 */
(function () {
  "use strict";
  const AI = { claude: "Claude", gemini: "Gemini", gpt: "GPT", cloudflare: "Cloudflare" };
  // 서버가 부를 때 붙이는 이름 → 화면 이름. 새로 만들면 여기에도 넣을 것(없으면 '기타')
  const USE = { items: "연락 읽고 정리", stt: "통화 받아쓰기", relabel: "통화 나·상대 구분", points: "통화 건별 요약", voice: "음성 명령 받아쓰기", command: "음성 명령 처리", talk: "비서와 통화", chat: "AI 대화",
    drafts: "문자 초안", fill: "업무 칸 채우기", sent: "내가 보낸 정리", sentfinal: "내가 보낸 정리", daysum: "하루 요약", digest: "아침·낮·저녁 정리", talksum: "비서 통화 요약", followups: "챙길 약속 찾기", prod: "생산 필요 확인", prod_orders: "생산 발주 내역", credit: "크레딧 확인", probe: "연결 점검" };
  const PERIOD = [["today", "오늘"], ["week", "최근 7일"], ["month", "이번 달"], ["last", "지난 달"], ["pick", "기간 선택"]];
  let per = "month", from = "", to = "", data = null, err = "", seq = 0, showDays = false;
  const p2 = n => String(n).padStart(2, "0"), iso = d => `${d.getUTCFullYear()}-${p2(d.getUTCMonth() + 1)}-${p2(d.getUTCDate())}`;
  /** 한국 날짜 기준 기간 */
  function range(k, now) {
    const t = new Date((now || Date.now()) + 9 * 3600e3), y = t.getUTCFullYear(), m = t.getUTCMonth(), d = t.getUTCDate(), D = (a, b, c) => iso(new Date(Date.UTC(a, b, c)));
    return k === "today" ? [D(y, m, d), D(y, m, d)] : k === "week" ? [D(y, m, d - 6), D(y, m, d)] : k === "last" ? [D(y, m - 1, 1), D(y, m, 0)] : [D(y, m, 1), D(y, m, d)];
  }
  const num = n => Number(n || 0).toLocaleString("ko-KR");
  /** 1만부터는 '만' 단위 */
  const amt = n => { n = Number(n || 0); return n >= 1e8 ? (n / 1e8).toFixed(1) + "억" : n >= 1e4 ? num(Math.round(n / 1e4)) + "만" : num(n); };
  const usd = v => { v = Number(v || 0); return v > 0 && v < 0.01 ? "0.01달러 미만" : v.toFixed(2) + "달러"; };
  /** 요금 글: 무료 / 금액 / 금액 + 미확인 N회 */
  function cost(x) {
    const free = x.provider === "gemini", c = Number(x.usd || 0), n = Number(x.nocost || 0);
    if (n && !c) return `미확인 ${num(n)}회`;
    return (free && !c ? "무료" : usd(c)) + (n ? ` + 미확인 ${num(n)}회` : "");
  }
  function group(rows, key) {
    const m = new Map();
    for (const r of rows) {
      const k = key(r), g = m.get(k) || { key: k, provider: r.provider, calls: 0, fails: 0, in_tok: 0, out_tok: 0, usd: 0, nocost: 0, ais: new Set(), models: new Set() };
      ["calls", "fails", "in_tok", "out_tok", "usd", "nocost"].forEach(f => { g[f] += Number(r[f] || 0); });
      g.ais.add(AI[r.provider] || r.provider); if (r.model) g.models.add(r.model); if (g.provider !== r.provider) g.provider = "mix";
      m.set(k, g);
    }
    return [...m.values()].sort((a, b) => b.usd - a.usd || b.calls - a.calls);
  }
  const useName = p => USE[p] || "기타";
  function el(tag, cls, text, kids) { const n = document.createElement(tag); if (cls) n.className = cls; if (text !== undefined && text !== null) n.textContent = text; (kids || []).forEach(k => k && n.appendChild(k)); return n; }
  function btn(text, cls, fn, on) { const b = el("button", cls, text); b.type = "button"; if (on !== undefined) b.setAttribute("aria-pressed", String(!!on)); b.addEventListener("click", fn); return b; }
  /** 이름 ↔ 요금, 아래 줄에 횟수와 AI */
  const line = (name, sub, right, sub2) => el("div", "us-row", "", [el("div", "t", "", [el("b", "", name), el("b", "", right)]), el("small", "", sub2), el("small", "", sub)]);
  /** claude-haiku-5-5 → Haiku 5.5, gemini-3.5-flash-lite → 3.5 flash-lite */
  const short = m => { const h = /^claude-([a-z]+)-(\d+)-(\d+)/.exec(m); return h ? `${h[1][0].toUpperCase()}${h[1].slice(1)} ${h[2]}.${h[3]}` : m.replace(/^gemini-/, "").replace(/^(\d+(?:\.\d+)?)-/, "$1 "); };
  const how = x => `읽음 ${amt(x.in_tok)} · 씀 ${amt(x.out_tok)}`, times = x => `${num(x.calls)}회${x.fails ? ` (실패 ${num(x.fails)})` : ""}`;
  const md = s => { const m = /^(\d+)-(\d+)-(\d+)/.exec(s || ""); return m ? `${+m[2]}/${+m[3]}` : ""; };
  async function load() {
    const my = ++seq; data = null; err = "";
    if (per !== "pick") [from, to] = range(per);
    else if (from > to) [from, to] = [to, from];
    paint();
    try { const d = await Store.aiUsage(from, to); if (my === seq) data = d; }
    catch (e) { if (my === seq) err = e.message || "불러오지 못했습니다"; }
    if (my === seq) paint();
  }
  function paint() {
    const box = document.getElementById("ai-usage"); if (!box) return;
    box.textContent = "";
    box.append(el("div", "card-title", "AI 사용량"), el("div", "us-chips", "", PERIOD.map(([k, n]) => btn(n, "chip-btn" + (per === k ? " active" : ""), () => { per = k; load(); }, per === k))));
    if (per === "pick") {
      const day = (v, label, set) => { const i = el("input", "input"); i.type = "date"; i.value = v; i.max = range("today")[0]; i.setAttribute("aria-label", label); i.addEventListener("change", () => { if (i.value) { set(i.value); load(); } }); return i; };
      box.append(el("div", "us-days", "", [day(from, "시작 날짜", v => { from = v; }), el("span", "", "~"), day(to, "끝 날짜", v => { to = v; })]));
    }
    if (err) { box.append(el("div", "muted", "사용량을 불러오지 못했습니다. " + err), btn("다시 불러오기", "btn btn-sm", load)); return; }
    if (!data) { box.append(el("div", "muted", "불러오는 중입니다.")); return; }
    const rows = data.rows || [], all = group(rows, () => "all")[0];
    if (!all) box.append(el("div", "muted", "이 기간에는 사용 기록이 없습니다."));
    else {
      box.append(el("div", "us-sum", `요금 ${all.usd || !all.nocost ? usd(all.usd) : "미확인"}`), el("div", "muted", `${md(from)}${from === to ? "" : " ~ " + md(to)} · AI ${times(all)} 사용${all.usd && all.nocost ? ` · 요금 미확인 ${num(all.nocost)}회` : ""}`));
      box.append(el("div", "us-h", "AI별"), ...group(rows, r => r.provider).map(g => line(AI[g.key] || g.key, [...g.models].map(short).join(", "), cost(g), `${times(g)} · ${how(g)}`)));
      box.append(el("div", "us-h", "쓰임새별"), ...group(rows, r => useName(r.purpose)).map(g => line(g.key, [...g.ais].join(", "), cost(g.provider === "mix" && !g.usd && !g.nocost ? { ...g, provider: "gemini" } : g), `${times(g)} · ${how(g)}`)));
      const days = group(data.days || [], r => r.day).sort((a, b) => a.key < b.key ? 1 : -1);
      if (days.length > 1) { const b = btn(showDays ? "날짜별 접기" : "날짜별 보기", "btn btn-sm", () => { showDays = !showDays; paint(); }); b.style.marginTop = "12px"; b.setAttribute("aria-expanded", String(showDays)); box.append(b);
        if (showDays) box.append(...days.map(g => line(md(g.key), [...g.ais].join(", "), cost(g.provider === "mix" && !g.usd && !g.nocost ? { ...g, provider: "gemini" } : g), `${times(g)} · ${how(g)}`))); }
    }
    const note = el("div", "muted", `${data.since ? `${md(data.since)}부터 기록했습니다. 그 전에 쓴 것은 기록이 없어 볼 수 없습니다. ` : ""}'읽음·씀'은 AI가 세는 글자 조각(토큰) 수입니다. 요금은 공식 단가로 계산한 값이라 실제 청구 금액과 조금 다를 수 있습니다.`);
    note.style.cssText = "font-size:14px;margin-top:12px;"; box.append(note);
  }
  if (typeof module !== "undefined") module.exports = { range, amt, usd, cost, group, useName, short, USE };
  else window.AiUsage = { open: load };
})();
