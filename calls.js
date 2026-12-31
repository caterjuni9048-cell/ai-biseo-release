/* v2.2 📵 부재중 전화 다시 걸기(홈·연락 정리) · 🎧 통화 녹음 다시 듣기(폰의 수집 앱 1.35.0이 폰 안 파일을 재생). 글은 모두 textContent로 넣음 */
(function () {
  "use strict";
  let rows = [], at = 0, busy = false, again = false, act = {};
  const DAYS = 7, android = () => /Android/i.test(navigator.userAgent || "");
  const ICON = { "공장": "🏭", "기사": "🚚", "물류": "🚚", "거래처": "🏢", "현장": "🏗️" };
  function el(tag, cls, text, kids) { const n = document.createElement(tag); if (cls) n.className = cls; if (text !== undefined && text !== null) n.textContent = text; (kids || []).forEach(k => k && n.appendChild(k)); return n; }
  const k = s => new Date(Date.parse(s) + 9 * 3600000).toISOString(), today = () => new Date(Date.now() + 9 * 3600000).toISOString().slice(0, 10);
  const when = s => { const x = k(s), d = x.slice(0, 10), y = new Date(Date.parse(today()) - 86400000).toISOString().slice(0, 10); return `${d === today() ? "오늘" : d === y ? "어제" : `${+d.slice(5, 7)}/${+d.slice(8, 10)}`} ${x.slice(11, 16)}`; };
  const fmt = n => (window.BiseoMsg && BiseoMsg.phoneFmt(n)) || n, say = (m, o) => window.showToast && window.showToast(m, o);
  /** 번호마다 한 줄: 마지막 통화 뒤에 온, 아직 완료 안 한 부재중만 */
  function group(xs) {
    const by = {}, from = Date.now() - DAYS * 86400000;
    xs.filter(r => !r.back_at && !r.done_at && Date.parse(r.at) >= from).forEach(r => (by[r.num] = by[r.num] || []).push(r));
    return Object.values(by).map(g => { g.sort((a, b) => Date.parse(b.at) - Date.parse(a.at)); const f = g[0], tried = g.map(r => r.tried_at).filter(Boolean).sort((a, b) => Date.parse(b) - Date.parse(a))[0];
      return { num: f.num, name: f.name || (f.kind === "기사" ? "기사" : "") || "이름 없음", kind: f.kind, hint: f.hint && !(f.name || "").includes(f.hint) ? f.hint : "", at: f.at, n: g.length, ids: g.map(r => r.id), tried: tried && Date.parse(tried) > Date.parse(f.at) ? tried : "" }; })
      .sort((a, b) => Date.parse(b.at) - Date.parse(a.at));
  }
  async function done(g, on) {
    if (act[g.num]) return; act[g.num] = true; paint();
    try { await Store.missedDone(g.ids, on); const t = on ? new Date().toISOString() : null; rows.forEach(r => { if (g.ids.includes(r.id)) r.done_at = t; });
      say(on ? "완료 처리했습니다" : "되돌렸습니다", on ? { label: "되돌리기", ms: 7000, run: () => done(g, false) } : undefined); if (!on) load(true); }
    catch (e) { say("저장하지 못했습니다. 인터넷 연결을 확인해 주세요"); } finally { delete act[g.num]; paint(); }
  }
  function rowEl(g) {
    const b = el("div", "kp-btns");
    if (android()) { const a = el("a", "btn btn-sm btn-primary", "전화 걸기"); a.href = "tel:" + g.num; b.append(a); }
    const ok = el("button", "btn btn-sm", "완료"); ok.type = "button"; ok.disabled = !!act[g.num]; ok.setAttribute("aria-label", `${g.name} 부재중 완료`); ok.addEventListener("click", () => done(g, true)); b.append(ok);
    return el("div", "kp-row ms-row", null, [el("div", "kp-prod", `${ICON[g.kind] || "📞"} ${g.name}`),
      el("div", "kp-sub", null, [el("b", "", when(g.at)), document.createTextNode(`${g.n > 1 ? ` · 부재중 ${g.n}번` : ""} · ${g.kind}${g.hint ? ` ${g.hint}` : ""} · `), el("span", "ms-num", fmt(g.num))]),
      g.tried ? el("div", "kp-sub", `${when(g.tried)}에 걸었으나 연결되지 않음`) : null, b]);
  }
  function paint() {
    const xs = group(rows);
    document.querySelectorAll(".missed-box").forEach(box => { box.style.display = xs.length ? "" : "none"; box.textContent = ""; if (!xs.length) return;
      box.append(el("div", "dg-top", null, [el("b", "", `📵 부재중 전화 ${xs.length}`)]), ...xs.map(rowEl)); });
  }
  async function load(force) {
    if (!(typeof CLOUD === "function" && CLOUD() && window.Store && Store.user)) return;
    if (busy) { if (force) again = true; return; } if (!force && Date.now() - at < 60000) return; busy = true;
    try { rows = await Store.missedCalls(DAYS); at = Date.now(); } catch (e) { /* 다음에 다시 */ } finally { busy = false; paint(); if (again) { again = false; load(true); } }
  }
  let t = 0; function changed() { clearTimeout(t); t = setTimeout(() => load(true), 800); }

  // ---- 녹음 듣기: 받은 글(raw)의 상대·시각만 폰 앱에 넘김. 폰(안드로이드)에서만 보임 ----
  function rec(source, sender, sentAt) {
    if (source !== "call") return null; const s = String(sender || "").replace(/[\u2066-\u2069]/g, "").trim(), m = /^(.*?)\s*\((\d{3,12})\)$/.exec(s), ms = Date.parse(sentAt); if (!ms) return null;
    return m ? { at: ms, num: m[2], name: m[1] } : /^\d{3,12}$/.test(s) ? { at: ms, num: s, name: "" } : { at: ms, num: "", name: s === "미확인" ? "" : s };
  }
  const q = r => `at=${r.at}&num=${encodeURIComponent(r.num)}&name=${encodeURIComponent(r.name)}`.replace(/'/g, "%27");
  function btn(r) { return r && android() && (r.num || r.name) ? `<button type="button" class="btn btn-sm rec-play" data-rec="${q(r)}" onclick="event.preventDefault(); Phone.play(this)">🎧 녹음 듣기</button>` : ""; }
  const btns = rs => { const xs = (rs || []).filter(Boolean), h = xs.map(r => btn(r)); return h.some(Boolean) ? `<div class="btn-row rec-row">${xs.map((r, i) => xs.length > 1 && h[i] ? h[i].replace("녹음 듣기", `${when(new Date(r.at).toISOString())} 녹음 듣기`) : h[i]).join("")}</div>` : ""; };
  function play(b) { const s = b && b.dataset.rec; if (/^at=\d+&num=\d*&name=[^&#;]*$/.test(s || "")) location.href = colIntent("call-play?" + s, "call-play"); }
  window.Phone = { load, changed, rec, btn, btns, play, _t: { group, q, set rows(v) { rows = v; at = Date.now(); paint(); } } };
})();
