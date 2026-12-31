/* v2.2 일정이 밀린다는 연락(준 12/31): 어느 출고 이야기인지 후보 출고 카드에 표시. 날짜는 자동으로 바꾸지 않음. 글은 모두 escape해서 그림 */
(function () {
  "use strict";
  // 서버 index.ts의 DELAY_RE와 같은 말
  const RE = /밀림|밀려|밀린|밀렸|밀릴|미뤄|미룸|미룬|미뤘|(?<![가-힣])연기|늦춰|늦춤|늦춘|딜레이|순연|작업\s*중지|공사\s*중지/;
  const KEY = "biseo_delay_ok", DAY = 86400000, IN = ["원료입고", "액상입고", "지대입고"];
  const kday = ms => new Date(ms + 9 * 3600000).toISOString().slice(0, 10), norm = v => String(v || "").replace(/\([^)]*\)|주식회사|㈜/g, "").replace(/[^0-9A-Za-z가-힣]/g, "").toLowerCase();
  const words = x => [...new Set((String(x || "").replace(/\([^)]*\)/g, " ").replace(/실드/g, "쉴드").toUpperCase().match(/[가-힣]{2,}|[A-Z]{2,}/g) || []).map(w => w.replace(/(몰탈|모르타르)$/, "")))].filter(w => w && !/^(톤|제품|출고|차량|파레트|빠렛|PLT)$/.test(w));
  const tons = x => [...String(x || "").matchAll(/(\d+(?:\.\d+)?)\s*톤(?!\s*(?:카고|윙|탑|트럭|차|추레라))/g)].reduce((a, m) => a + +m[1], 0);
  const places = x => [...String(x || "").matchAll(/([가-힣]{2,5}?)(?:구|동|시|군)?(?=[\s,()]|$)/g)].map(m => m[1]).filter(w => !/^(서울|현장|도착|납품)$/.test(w));
  const sq = x => String(x || "").replace(/실드/g, "쉴드").replace(/\s+/g, "").toUpperCase();
  /** 밀림 연락 → 업무별 표시, 연락별 후보. factoryOf(이름) = 공장이면 이름 */
  function find(props, tasks, factoryOf, now) {
    const byTask = {}, byCard = {}, t0 = now || Date.now();
    (props || []).forEach(p => {
      const at = Date.parse(p.created_at || 0); if (!(at > t0 - 10 * DAY) || !["연락정리", "제안됨", "미확인"].includes(p.status) || p.ref_task_id || p.hidden_at) return;
      const parts = Array.isArray(p.items) && p.items.length ? p.items.map(x => ({ s: x.summary, v: x.vendor, d: x.details, ref: x.ref_task, c: x.category })) : [{ s: p.summary, v: p.vendor, d: p.details, c: p.category }];
      parts.forEach(x => {
        const s = String(x.s || ""); if (!RE.test(s) || x.ref || IN.includes(x.c)) return;
        const d = x.d || {}, co = [d.company, x.v].find(v => v && v !== "미확인" && !factoryOf(v)) || "", gs = words(d.product), tn = gs.length ? tons(`${d.product}`) || tons(s) : 0, pl = d.dest ? places(d.dest) : [];
        const card = byCard[p.id] = byCard[p.id] || { tasks: [], orders: [] }; if (!co && !gs.length) return;   // 회사도 제품도 모르면 후보를 못 냄
        const from = kday(at), to = kday(at + 14 * DAY);
        const fits = (vendor, det, text, date) => {
          const e = det || {}, prod = String(e.product || text || "");
          if (!date || date < from || date > to) return false;
          if (co && ![vendor, e.company].some(v => norm(v) === norm(co))) return false;
          if (gs.length && !gs.every(w => sq(prod).includes(sq(w)))) return false;
          if (tn) { const t = tons(prod); if (t && Math.abs(t - tn) / Math.max(t, tn) > 0.1) return false; }
          return !pl.length || pl.some(w => sq(e.dest).includes(w)) || !e.dest;
        };
        (tasks || []).forEach(t => {
          if (t.status !== "정상" || t.done || t.category !== "출고" || t.hidden_at || !(Date.parse(t.created_at || 0) < at) || !fits(t.vendor, t.details, t.content, t.task_date)) return;
          if (Object.values(t.checks || {}).some(c => c && c.on && Date.parse(c.at || 0) > at)) return;   // 연락 뒤에 준이 문자를 보내는 등 진행한 건은 이미 정리된 것
          card.tasks.push(t.id); (byTask[t.id] = byTask[t.id] || []).push({ id: String(p.id), at: p.created_at, src: p.source, who: co || p.vendor || "", text: s.replace(/^변경:\s*/, "") });
        });
        (props || []).forEach(q => {   // 등록하지 않은 발주도 알려 줌(연락 정리로 넘긴 주문)
          if (q.id === p.id || q.kind !== "발주" || q.category !== "출고" || q.status !== "연락정리" || q.route_to || q.ref_task_id || !(Date.parse(q.created_at || 0) < at) || RE.test(q.summary || "") || !fits(q.vendor, q.details, q.summary, q.target_date)) return;
          if ((tasks || []).some(t => t.status === "정상" && t.task_date && Math.abs(Date.parse(t.task_date) - Date.parse(q.target_date)) <= 2 * DAY && tons((t.details || {}).product || t.content) === tons((q.details || {}).product || q.summary) && words((q.details || {}).product).every(w => sq((t.details || {}).product || t.content).includes(sq(w))))) return;   // 이미 업무로 있는 주문
          card.orders.push({ date: q.target_date, text: String((q.details || {}).product || q.summary || ""), dest: String((q.details || {}).dest || "") });
        });
      });
    });
    return { byTask, byCard };
  }

  let data = { byTask: {}, byCard: {} };
  const seen = () => { try { const v = JSON.parse(localStorage.getItem(KEY) || "[]"); return Array.isArray(v) ? v : []; } catch (e) { return []; } };
  const put = v => { try { prefSet(KEY, JSON.stringify(v.slice(-200))); } catch (e) {} };
  const of = t => { if (!t || t.done || t.status !== "정상") return []; const ok = seen(); return (data.byTask[t.id] || []).filter(n => !ok.includes(`${n.id}|${t.id}`)); };
  const when = iso => { const k = new Date(Date.parse(iso) + 9 * 3600000).toISOString(); return `${+k.slice(5, 7)}/${+k.slice(8, 10)} ${k.slice(11, 16)}`; };
  const md = d => `${+d.slice(5, 7)}/${+d.slice(8, 10)}`;
  function row(t) {
    const ns = of(t); if (!ns.length) return "";
    return `<div class="date-fix delay-row"><b>⏳ 일정 밀림 연락 ${ns.length}건</b> · 이 출고인지 확인해 주세요${ns.slice(-3).map(n => `<div>${escText(when(n.at))} ${escText({ call: "통화", kakao: "카톡", sms: "문자" }[n.src] || "")} ${escText(n.who)}: ${escText(n.text)}</div>`).join("")}`
      + `<div class="delay-btns"><button class="btn btn-sm btn-primary" type="button" onclick="openEditTask(${idArg(t.id)})">날짜 변경</button><button class="btn btn-sm" type="button" onclick="BiseoDelay.done(${idArg(t.id)})">확인 완료</button></div></div>`;
  }
  function done(id, quiet) {
    const ks = (data.byTask[id] || []).map(n => `${n.id}|${id}`), old = seen(), add = ks.filter(k => !old.includes(k)); if (!add.length) return;
    put(old.concat(add)); renderWorkList(); if (quiet) return;
    showToast("일정 밀림 연락을 확인 완료로 처리했습니다", { label: "되돌리기", ms: 6000, run: () => { put(seen().filter(k => !add.includes(k))); renderWorkList(); } });
  }
  /** 확인할 연락 카드에 붙는 줄 */
  function card(p) {
    const c = data.byCard[p.id]; if (!c) return "";
    const ts = c.tasks.map(id => approvedTasks.find(t => t.id === id)).filter(Boolean), line = (d, a, b) => `<div>${escText(md(d))} ${escText(a)}${b ? " · " + escText(b) : ""}</div>`;
    return `<div class="date-fix delay-card">${ts.length ? `<b>관련 출고일 수 있는 업무 ${ts.length}건</b>${ts.map(t => line(t.date, `${t.rawVendor || ""} ${(t.rawDetails || {}).product || t.rawContent || ""}`, (t.rawDetails || {}).dest)).join("")}` : "<b>관련된 출고 업무를 찾지 못했습니다</b>"}`
      + (c.orders.length ? `<div style="margin-top:4px"><b>업무로 등록하지 않은 발주 ${c.orders.length}건</b></div>${c.orders.slice(0, 5).map(o => line(o.date, o.text, o.dest)).join("")}` : "") + `</div>`;
  }
  window.BiseoDelay = { RE, find, of, row, done, card, set: d => { data = d || { byTask: {}, byCard: {} }; } };
})();
