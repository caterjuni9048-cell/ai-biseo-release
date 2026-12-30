/* v1.95 날짜·시각을 달력에서 고르기 (도착일시·하루 요약 날짜·직접 기록 시각). 저장 글 형식은 예전 그대로 "12/30(수) 오전 6시" */
(function () {
  const DOW = "일월화수목금토", p2 = n => String(n).padStart(2, "0");
  const iso = d => `${d.getUTCFullYear()}-${p2(d.getUTCMonth() + 1)}-${p2(d.getUTCDate())}`;
  const obj = s => { const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(s || "")); return m ? new Date(Date.UTC(+m[1], +m[2] - 1, +m[3])) : null; };
  const today = () => { const d = new Date(); return `${d.getFullYear()}-${p2(d.getMonth() + 1)}-${p2(d.getDate())}`; };
  const DAY = "(?:\\s*\\([일월화수목금토](?:요일)?\\))?";
  const DATE = `(?:(?<!\\d)\\d{1,2}\\s*/\\s*\\d{1,2}(?!\\d)|\\d{1,2}\\s*월\\s*\\d{1,2}\\s*일)${DAY}`;
  const AP = "(?:(?:오전|오후|새벽|아침|낮|저녁|밤)\\s*)?";
  const HM = "(?:시(?!간)(?:\\s*\\d{1,2}\\s*분|\\s*반)?|:\\d{2})";
  const T = `${AP}(?<!\\d)\\d{1,2}\\s*${HM}`;
  const TIME = `(?:${AP}(?<!\\d)\\d{1,2}\\s*[~∼-]\\s*)?${T}(?:\\s*[~∼-]\\s*${AP}\\d{1,2}\\s*${HM})?`;
  function timeText(h, mi) {
    if (h === null) return "";
    return `${h < 12 ? "오전" : "오후"} ${h % 12 || 12}시${mi ? ` ${mi}분` : ""}`;
  }
  function dateText(date) { const d = obj(date); return d ? `${d.getUTCMonth() + 1}/${d.getUTCDate()}(${DOW[d.getUTCDay()]})` : ""; }
  /** 고른 날짜·시각 + 원래 글에 있던 다른 말(당착·잠정 등)은 남김 */
  function compose(old, date, h, mi) {
    let rest = String(old || "");
    rest = rest.replace(new RegExp(`(?:\\d{4}\\s*년\\s*)?${DATE}(?:\\s*[~∼]\\s*(?:\\d{1,2}\\s*/\\s*)?\\d{1,2}일?${DAY})?`), " ");
    rest = rest.replace(new RegExp(TIME), " ");
    rest = rest.replace(/(^|\s)(?:오늘|내일|모레)(?=\s|$)/g, "$1");
    if (h !== null) rest = rest.replace(/(^|\s)(?:오전|오후)(?:\s*중)?(?=\s|$)/g, "$1");
    rest = rest.replace(/\(\s*\)/g, " ").replace(/\s+/g, " ").replace(/^[\s,·\/~-]+|[\s,·\/~-]+$/g, "").replace(/^(까지|경|쯤)\s*/, "$1 ").trim();
    return [dateText(date), timeText(h, mi), rest].filter(Boolean).join(" ").replace(/ (까지|경|쯤)(?=\s|$)/g, "$1");
  }
  /** 글에 적힌 날짜·시각(달력에 미리 표시) */
  function read(value, base) {
    const has = new RegExp(DATE).test(String(value || ""));
    const a = window.BiseoMsg.parseArrive(value, base);
    return { date: has && a.date ? a.date : (obj(base) ? base : today()), h: a.h, mi: a.mi };
  }

  const css = document.createElement("style");
  css.textContent = `#pick-modal{z-index:60}#pick-modal .modal-box{max-width:400px}
.pk-nav{display:flex;align-items:center;justify-content:space-between;margin-bottom:6px}.pk-nav b{font-size:18px}
.pk-grid{display:grid;grid-template-columns:repeat(7,1fr);gap:3px;text-align:center}.pk-grid span{font-size:13px;opacity:.7}
.pk-grid button,.pk-times button{min-height:40px;border:1px solid transparent;border-radius:10px;background:none;color:var(--text);font:inherit;padding:0;cursor:pointer}
.pk-grid button.sun{color:#ef4444}.pk-grid button.today{border-color:var(--primary)}
.pk-times{display:grid;grid-template-columns:repeat(6,1fr);gap:4px;margin-top:8px}.pk-times button{border-color:var(--border)}
.pk-grid button.on,.pk-times button.on{background:var(--primary);border-color:var(--primary);color:#fff;font-weight:700}
.pk-times .wide{grid-column:span 2}.pk-out{font-size:18px;font-weight:800;margin:10px 0 0;word-break:keep-all}
.pick-wrap{display:flex;gap:6px;min-width:0}.fill-q .pick-wrap{flex:1 1 220px}.pick-wrap .input{flex:1;min-width:0}.pick-wrap .btn{flex:none}`;
  document.head.appendChild(css);
  const box = document.createElement("div"); box.id = "pick-modal"; box.className = "modal-backdrop";
  box.innerHTML = `<div class="modal-box" role="dialog" aria-label="날짜·시각 고르기"><div class="card-title" id="pk-title"></div><div id="pk-body"></div><div class="pk-out" id="pk-out"></div>
<div class="btn-row"><button type="button" class="btn" id="pk-type">직접 입력</button><button type="button" class="btn" id="pk-cancel">취소</button><button type="button" class="btn btn-primary" id="pk-ok">확인</button></div></div>`;
  document.body.appendChild(box);
  const $ = id => document.getElementById(id);
  let st = null;

  const btn = (text, on, fn, cls) => { const b = document.createElement("button"); b.type = "button"; b.textContent = text; if (cls) b.className = cls; if (on) b.classList.add("on"); b.addEventListener("click", fn); return b; };
  const div = cls => { const d = document.createElement("div"); d.className = cls; return d; };
  const result = () => st.mode === "d" ? (d => `${d.getUTCMonth() + 1}/${d.getUTCDate()}`)(obj(st.date))
    : st.mode === "t" ? (st.h === null ? "" : `${p2(st.h)}:${p2(st.mi)}`) : compose(st.old, st.date, st.h, st.mi);
  function draw() {
    const body = $("pk-body"); body.textContent = "";
    if (st.mode !== "t") {
      const nav = div("pk-nav"), y = st.ym[0], m = st.ym[1];
      const move = n => { const d = new Date(Date.UTC(y, m + n, 1)); st.ym = [d.getUTCFullYear(), d.getUTCMonth()]; draw(); };
      const title = document.createElement("b"); title.textContent = `${y}년 ${m + 1}월`;
      nav.append(btn("◀", false, () => move(-1), "btn btn-sm"), title, btn("▶", false, () => move(1), "btn btn-sm"));
      const g = div("pk-grid");
      [...DOW].forEach(w => { const s = document.createElement("span"); s.textContent = w; g.appendChild(s); });
      const first = new Date(Date.UTC(y, m, 1)).getUTCDay(), last = new Date(Date.UTC(y, m + 1, 0)).getUTCDate();
      for (let i = 0; i < first; i++) g.appendChild(document.createElement("i"));
      for (let n = 1; n <= last; n++) {
        const v = iso(new Date(Date.UTC(y, m, n)));
        const b = btn(String(n), v === st.date, () => { st.date = v; draw(); }, (first + n - 1) % 7 === 0 ? "sun" : v === today() ? "today" : "");
        b.dataset.d = v; g.appendChild(b);
      }
      body.append(nav, g);
    }
    if (st.mode !== "d") {
      const pm = st.h === null ? st.pm : st.h >= 12;
      const ap = div("pk-times"), hours = div("pk-times"), mins = div("pk-times");
      const half = v => () => { st.pm = v; if (st.h !== null) st.h = st.h % 12 + (v ? 12 : 0); draw(); };
      ap.append(btn("오전", !pm, half(false), "wide"), btn("오후", pm, half(true), "wide"));
      if (st.mode === "dt" && !st.needTime) ap.append(btn("시각 없음", st.h === null, () => { st.h = null; st.mi = 0; draw(); }, "wide"));
      for (let n = 1; n <= 12; n++) { const h = n % 12 + (pm ? 12 : 0); const b = btn(`${n}시`, st.h === h, () => { st.h = h; draw(); }); b.dataset.h = n; hours.appendChild(b); }
      const list = [0, 10, 20, 30, 40, 50]; if (st.mi && !list.includes(st.mi)) list.push(st.mi);
      if (st.h !== null) list.forEach(mi => { const b = btn(`${p2(mi)}분`, st.mi === mi, () => { st.mi = mi; draw(); }); b.dataset.mi = mi; mins.appendChild(b); });
      body.append(ap, hours, mins);
    }
    $("pk-out").textContent = st.mode === "t" ? timeText(st.h, st.mi) : st.mode === "d" ? dateText(st.date) : result();
  }
  function close(value) {
    if (!st) return;
    const done = st.done; st = null; box.classList.remove("open"); done(value);
  }
  /** mode: "dt" 날짜+시각 / "d" 날짜 / "t" 시각. 결과: 글 · 취소 null · 직접 입력 false */
  function open(o) {
    close(null);
    return new Promise(done => {
      const mode = o.mode || "dt";
      let r;
      if (mode === "t") { const m = /^(\d{1,2}):(\d{2})/.exec(o.value || ""); r = { date: today(), h: m ? +m[1] : null, mi: m ? +m[2] : 0 }; }
      else r = read(o.value, o.base);
      const d = obj(r.date);
      st = { mode, old: o.value || "", date: r.date, h: r.h, mi: r.mi, pm: false, needTime: !!o.needTime, ym: [d.getUTCFullYear(), d.getUTCMonth()], done };
      $("pk-title").textContent = o.title || "날짜·시각 고르기";
      $("pk-type").style.display = o.typing === false ? "none" : "";
      draw(); box.classList.add("open");
    });
  }
  $("pk-ok").addEventListener("click", () => {
    if (!st) return;
    if (st.h === null && (st.mode === "t" || st.needTime)) { window.showToast && window.showToast("시각을 골라 주세요"); return; }
    close(result());
  });
  $("pk-cancel").addEventListener("click", () => close(null));
  $("pk-type").addEventListener("click", () => close(false));
  box.addEventListener("click", e => { if (e.target === box) close(null); });

  /** 글 칸에 붙이기: 칸이나 📅를 누르면 달력. [직접 입력]을 누르면 그 칸에 글자를 칠 수 있음. 돌려주는 값 = 칸+버튼 묶음 */
  function attach(input, o) {
    let typing = false;
    input.setAttribute("inputmode", "none");
    const show = async () => {
      input.blur();
      const v = await open({ mode: o.mode, title: o.title, needTime: o.needTime, value: input.value, base: o.base ? o.base() : "" });
      if (v === null) return;
      if (v === false) { typing = true; input.setAttribute("inputmode", "text"); input.focus(); return; }
      input.value = v; input.dispatchEvent(new Event("input", { bubbles: true }));
      if (o.onPick) o.onPick(v);
    };
    input.addEventListener("click", () => { if (!typing) show(); });
    input.addEventListener("blur", () => { if (typing) { typing = false; input.setAttribute("inputmode", "none"); } });
    const wrap = div("pick-wrap"), b = btn("📅", false, show, "btn btn-sm pick-btn");
    b.setAttribute("aria-label", "달력에서 고르기");
    if (input.parentNode) input.parentNode.insertBefore(wrap, input);
    wrap.append(input, b);
    return wrap;
  }
  window.BiseoPick = { open, attach, compose, cancel: () => close(null) };
})();
