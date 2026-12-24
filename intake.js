/* v1.59 원료·액상 입고 요청 글(준 12/24 형식). 업무 칸 값으로만 만들고, 전송은 준이 함 */
(() => {
  const MAT = /원료|증점제|FMC|CSA|시멘트|첨가제|혼화제|소포제|규사/i;
  const LIQ = /액상|프라이머|코팅[재제]|코트|방지제|방청제|강화제/;
  const ASK = /입고|발주|주문/;
  const DOW = "일월화수목금토";
  const iso = d => /^\d{4}-\d{2}-\d{2}$/.test(String(d || ""));
  const dow = d => DOW[new Date(d + "T00:00:00Z").getUTCDay()];

  /** 입고 요청 글을 만들 업무인지 → "원료" | "액상" | "". 종류가 '기타'면 글에 입고·발주·주문과 제품 말이 함께 있을 때만 */
  function kind(category, tag, text) {
    if (category === "원료입고") return "원료";
    if (category === "액상입고") return "액상";
    if ((category && category !== "기타") || tag === "배차") return "";
    const s = String(text || "");
    if (!ASK.test(s) || /지대|출고|배차|취소/.test(s)) return "";
    return MAT.test(s) ? "원료" : LIQ.test(s) ? "액상" : "";
  }

  /** 받을 공장: 공장 칸 → 도착지 → 거래처. 도착지에 공장이 2곳이면 모름(""), org = [{rawName, alias}] */
  function factory(t, org) {
    const d = t.details || {}, sq = v => String(v || "").replace(/\s+/g, "");
    const hit = v => (org || []).filter(f => {
      const s = sq(v);
      return (f.alias || []).some(a => sq(a).length >= 2 && s.includes(sq(a))) || s === sq(f.rawName) || s.includes(sq(f.rawName) + "공장") || s.includes("(" + sq(f.rawName) + ")");
    });
    const byDest = hit(d.dest);
    if (byDest.length > 1) return "";
    if (String(d.factory || "").trim()) return String(d.factory).trim();
    const one = byDest.length ? byDest : hit(t.vendor);
    return one.length === 1 ? one[0].rawName : "";
  }

  const TIME = /(?:(?:오전|오후|새벽|아침|낮|저녁|밤)\s*)?(?:\d{1,2}:\d{2}|\d{1,2}\s*시(?:\s*\d{1,2}\s*분|\s*반)?)/;
  /** 날짜 글: "12/29(화) 까지". 날짜가 여러 개면 마지막, 시각은 원문 그대로 */
  function due(t) {
    const need = [], raw = String((t.details || {}).arrive || "");
    const ds = [...raw.matchAll(/(?:\d{4}[-./]\d{1,2}\s*[-./]|\d{1,2}\s*\/)\s*\d{1,2}(?!\d)|\d{1,2}\s*월\s*\d{1,2}\s*일/g)];
    let s = ds.length ? raw.slice(ds[ds.length - 1].index).replace(/^\d{4}[-./](\d{1,2})\s*[-./]\s*(\d{1,2})/, "$1/$2") : raw;
    const span = /^(\d{1,2}\s*(?:\/|월)\s*)\d{1,2}\s*일?(?:\s*\([월화수목금토일]\))?\s*[~∼-]\s*(\d{1,2})(?=\s*(?:일|\(|$))/.exec(s);   // 12/29~31
    if (span) s = span[1] + span[2] + s.slice(span[0].length);
    let day = "";
    if (ds.length) { const a = window.BiseoMsg.parseArrive(s, t.date); day = iso(a.date) ? a.date : ""; }
    else if (iso(t.date)) { day = t.date; need.push("입고 날짜(업무 날짜로 넣음)"); }
    if (!day) return { text: "(날짜 확인 필요)", need: ["입고 날짜"] };
    if (ds.length > 1 || span) need.push("날짜가 여러 개라 마지막 날짜로 넣음");
    const w = ds.length && /\(([일월화수목금토])\)|([일월화수목금토])요일/.exec(s);
    if (w && (w[1] || w[2]) !== dow(day)) need.push(`요일(업무 칸에는 ${w[1] || w[2]}요일)`);
    const rest = ds.length ? s.replace(/^\d{1,2}\s*(?:\/|월)\s*\d{1,2}\s*일?/, "") : s;
    const tm = new RegExp(TIME.source + "(?:\\s*[~∼-]\\s*" + TIME.source + ")?").exec(rest) || /(?:오전|오후)(?:\s*중)?/.exec(rest);
    return { text: `${+day.slice(5, 7)}/${+day.slice(8, 10)}(${dow(day)})${tm ? " " + tm[0].trim() : ""} 까지`, need };
  }

  const NO_FAC = "공장 확인 필요";
  /** 글 전체 → { text, need: [확인할 것], fac: 공장 이름 } */
  function text(t, k, org) {
    const fac = factory(t, org), need = [], items = window.BiseoMsg.facItems((t.details || {}).product), d = due(t);
    if (!fac) need.push("받을 공장");
    if (!items.length) { items.push("(제품 확인 필요)"); need.push("제품"); }
    const nm = fac ? window.BiseoMsg.factoryLabel(fac, org).short : NO_FAC;
    return { text: [`* ${k} 입고 요청(${nm})`, "", "", ...items.map((x, i) => `${i + 1}) ${x.replace(/\s+/g, " ")} - ${d.text}`)].join("\n"), need: need.concat(d.need), fac };
  }
  /** 첫 줄의 공장 이름만 바꿈(고친 글은 그대로) */
  function setFactory(body, name) { return String(body).replace(/^(.*입고 요청\s*\()[^()\n]*(\))/, (_, a, b) => a + name + b); }
  window.BiseoIntake = { kind, factory, due, text, setFactory, NO_FAC };
})();

function intakeOfTask(t) { return t.status === "정상" && !t.done ? BiseoIntake.kind(t.rawCategory || t.category || "기타", t.tag, [t.rawContent, (t.rawDetails || {}).product].join(" ")) : ""; }
function intakeOfProp(p) { return BiseoIntake.kind(propHeadCat(p), p.tag, [p.rawSummary, (p.rawDetails || {}).product].join(" ")); }
function intakeBtn(k, id) { return `<button class="btn btn-sm" onclick="openIntakeMsg('${k}', ${idArg(id)})">📥 입고 요청 문자</button>`; }

function openIntakeMsg(from, id) {
  const x = (from === "p" ? pendingProposals : approvedTasks).find(y => y.id === id); if (!x) return;
  const k = from === "p" ? intakeOfProp(x) : intakeOfTask(x); if (!k) return;
  const org = orgData.factories || [];
  const t = { date: x.date, vendor: from === "p" ? (x.raw && x.raw.vendor) || "" : x.rawVendor || "", details: x.rawDetails || {} };
  const r = BiseoIntake.text(t, k, org), key = "q:" + from + ":" + id;
  const keys = [key].concat(from === "t" && x.proposalId ? ["q:p:" + x.proposalId] : []);   // 승인 전 카드에서 저장한 글 이어 받음
  openMsgModal(`📥 ${k} 입고 요청`, "카톡에서 고름", r.need.length ? `확인할 것: ${r.need.join(", ")}` : "", r.text,
    { key, keys, make: () => BiseoIntake.text(t, k, org).text, kind: "q", company: r.fac, ld: t.details, intake: true });
  intakeFacRow();
}
/** 문자 창: 받을 공장을 모를 때만 고르는 단추 */
function intakeFacRow() {
  const box = document.getElementById("msg-intake"), ta = document.getElementById("msg-text");
  box.textContent = "";
  const show = !!(msgCur && msgCur.intake && !msgCur.company);
  box.style.display = show ? "" : "none"; if (!show) return;
  const q = document.createElement("span"); q.textContent = "받을 공장을 모릅니다. 골라 주세요"; box.appendChild(q);
  (orgData.factories || []).forEach(f => {
    const nm = BiseoMsg.factoryLabel(f.rawName, orgData.factories).short;
    box.appendChild(mkBtn(nm, () => { const c = msgCur, typed = learnTyped(c); c.lw = f.rawName;   // v1.60 고른 공장의 기억으로
      if (typed === null && c.fromMake && !c.savedView) { ta.value = learnRun(c, BiseoIntake.setFactory(c.learnRaw(), nm)); learnBase(); return; }
      c.base = BiseoIntake.setFactory(c.base, nm); const v = BiseoIntake.setFactory(ta.value, nm); if (v === ta.value && !v.includes(`(${nm})`)) showToast("첫 줄 모양이 달라 공장 이름을 못 넣었습니다. 직접 적어 주세요"); ta.value = v; }, "btn btn-sm"));
  });
}
