/* v3.24 홈: 🔔 먼저 챙길 것. 비서가 기록을 맞춰 보고 찾은 일(cares). 결론·근거·제안만 보이고, 글은 준이 보고 보냄. 글은 모두 textContent로 넣음 */
(function () {
  "use strict";
  let rows = [], mutes = [], at = 0, busy = false, again = false, all = false, more = {}, act = {}, quiz = null;
  const $ = id => document.getElementById(id), LOCK = ["late", "redate", "made"], KIND = { me: "내가 하기로 한 일", them: "받기로 한 답", need: "들은 필요량", reply: "답 없는 물음" };
  const today = () => new Date(Date.now() + 9 * 3600000).toISOString().slice(0, 10);
  function el(tag, cls, text, kids) { const n = document.createElement(tag); if (cls) n.className = cls; if (text !== undefined && text !== null) n.textContent = text; (kids || []).forEach(k => k && n.appendChild(k)); return n; }
  function btn(text, cls, fn, label) { const b = el("button", "btn btn-sm" + (cls ? " " + cls : ""), text); b.type = "button"; if (label) b.setAttribute("aria-label", label); b.addEventListener("click", fn); return b; }
  const say = (m, o) => window.showToast && window.showToast(m, o);
  const muted = r => !LOCK.includes(r.kind) && mutes.some(m => m.kind === r.kind && m.who === r.who);
  const show = () => rows.filter(r => r.state === "open" && Date.parse(r.show_at) <= Date.now() && !muted(r)).sort((a, b) => (b.urgent ? 1 : 0) - (a.urgent ? 1 : 0) || (a.due || "9999").localeCompare(b.due || "9999") || a.key.localeCompare(b.key));
  const DONE = { done: "완료 처리했습니다", later: "내일 아침에 다시 알리겠습니다", drop: "목록에서 뺐습니다", wrong: "내용이 다른 것으로 표시하고 뺐습니다", open: "되돌렸습니다" };

  async function set(r, a) {
    if (act[r.id]) return; act[r.id] = true; paint();
    try {
      const x = await Store.careSet(r.id, a); if (!x || !x.ok) throw new Error();
      say(DONE[a], a === "open" ? undefined : { label: "되돌리기", ms: 7000, run: () => set(r, "open") });
      quiz = a === "drop" && x.ask ? { kind: x.kind, who: x.who } : a === "open" ? null : quiz;
    } catch (e) { say("저장하지 못했습니다. 인터넷 연결을 확인해 주세요"); }
    finally { delete act[r.id]; await load(true); if (window.Keep && r.follow_id) Keep.changed(); }
  }
  async function mute(m, on) {
    try { mutes = await Store.careMute(m.kind, m.who, on) || []; quiz = null; say(on ? "앞으로 알리지 않겠습니다. 설정에서 다시 켤 수 있습니다" : "다시 알리겠습니다"); }
    catch (e) { say("저장하지 못했습니다. 인터넷 연결을 확인해 주세요"); } paint();
  }
  function rowEl(r) {
    const box = el("div", "kp-row care-row" + (r.urgent ? " late" : r.due === today() ? " now" : "")), b = el("div", "kp-btns"), links = Array.isArray(r.links) ? r.links : [];
    box.append(el("div", "care-t", r.title), el("div", "kp-sub", r.why), r.ask ? el("div", "care-ask", r.ask) : "");
    if (r.draft) b.append(btn("문자 보기", "btn-primary", () => openMsgModal("✉️ 보낼 글", r.who, "내용을 확인하고 보내 주세요", r.draft, null)));
    b.append(btn("완료", r.draft ? "" : "btn-primary", () => set(r, "done")), btn("나중에", "", () => set(r, "later")), btn("필요 없음", "", () => set(r, "drop")));
    const m = btn(more[r.id] ? "접기" : links.length ? `이어진 기록 ${links.length}` : "더 보기", "", () => { more[r.id] = !more[r.id]; paint(); }); m.setAttribute("aria-expanded", more[r.id] ? "true" : "false"); b.append(m);
    if (act[r.id]) b.querySelectorAll("button").forEach(x => x.disabled = true);
    box.append(b);
    if (more[r.id]) { const w = el("div", "kp-why"); links.forEach(l => w.append(el("div", "", l))); w.append(btn("내용이 다름", "kp-more", () => set(r, "wrong"))); box.append(w); }
    return box;
  }
  function paint() {
    paintMutes(); const box = $("home-care"); if (!box) return; const xs = show(), n = all ? xs.length : Math.max(3, xs.filter(r => r.urgent).length);
    box.style.display = xs.length || quiz ? "" : "none"; box.textContent = ""; if (window.Keep && Keep.redraw) Keep.redraw(); if (!xs.length && !quiz) return;
    box.append(el("div", "dg-top", "", [el("b", "", `🔔 먼저 챙길 것 ${xs.length || ""}`.trim())]));
    if (quiz) box.append(el("div", "kp-row now", "", [el("div", "care-t", `${quiz.who}의 "${KIND[quiz.kind]}" 알림을 세 번 필요 없음으로 하셨습니다. 앞으로 알리지 않을까요?`), el("div", "kp-btns", "", [btn("그만 받기", "btn-primary", () => mute(quiz, true)), btn("계속 받기", "", () => { quiz = null; paint(); })])]));
    xs.slice(0, n).forEach(r => box.append(rowEl(r)));
    if (xs.length > n || all && xs.length > 3) box.append(btn(all ? "접기" : `${xs.length - n}개 더 보기`, "kp-more", () => { all = !all; paint(); }));
  }
  function paintMutes() {
    const box = $("care-mutes"); if (!box) return; box.textContent = ""; if (!mutes.length) { box.append(el("div", "muted", "그만 받는 알림이 없습니다.")); return; }
    mutes.forEach(m => box.append(el("div", "kp-done", "", [el("span", "", `${m.who} · ${KIND[m.kind] || m.kind}`), btn("다시 받기", "", () => mute(m, false), `다시 받기: ${m.who}`)])));
  }
  async function load(force) {
    if (!(typeof CLOUD === "function" && CLOUD() && Store.user)) return; if (busy) { again = again || force; return; } if (!force && Date.now() - at < 60000) { paint(); return; }
    busy = true; try { const r = await Store.cares(); rows = r.rows; mutes = r.mutes; at = Date.now(); } catch (e) { /* 다음에 다시. 앞서 읽은 것은 그대로 */ } finally { busy = false; paint(); if (again) { again = false; load(true); } }
  }
  let asked = 0;
  /** 홈을 열 때: 저장된 것을 바로 보이고, 10분이 지났으면 서버가 새로 맞춰 봄 */
  function home() { load(); if (typeof CLOUD === "function" && CLOUD() && Store.user && navigator.onLine && Date.now() - asked > 600000) { asked = Date.now(); Store.talk("care", {}).then(() => load(true)).catch(() => {}); } }
  window.Care = { home, changed() { load(true); }, ids: () => new Set(show().map(r => r.follow_id).filter(Boolean)) };
})();
