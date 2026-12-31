/* v2.4 홈: 📝 빠른 메모(날짜 없음). 저장 = ui_state 'memo|<id>' {t: 글, c: 적은 시각, d: 완료 시각|0} → 폰·PC 같음. 글은 모두 textContent로 넣음 */
(function () {
  "use strict";
  const $ = id => document.getElementById(id);
  let shut = false, showDone = false, all = false, edit = null, draft = "";
  try { shut = localStorage.getItem("biseo_memo_shut") === "1"; } catch (e) {}
  function el(tag, cls, text, kids) { const n = document.createElement(tag); if (cls) n.className = cls; if (text !== undefined && text !== null) n.textContent = text; (kids || []).forEach(k => k && n.appendChild(k)); return n; }
  function btn(text, cls, fn) { const b = el("button", "btn btn-sm" + (cls ? " " + cls : ""), text); b.type = "button"; b.addEventListener("click", fn); return b; }
  const say = (m, a) => window.showToast && window.showToast(m, a);
  function put(id, v) {
    try { Store.memoPut(id, v); return true; }
    catch (e) { say("저장하지 못했습니다. 이 기기의 저장 공간을 확인해 주세요"); return false; }
    finally { paint(); }
  }
  function add() {
    const i = $("memo-input"), t = i.value.trim(); if (!t) { i.focus(); return; }
    const id = Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
    if (put(id, { t, c: Date.now(), d: 0 })) { i.value = ""; say("메모를 저장했습니다"); }
  }
  const val = m => ({ t: m.t, c: m.c, d: m.d });
  const done = (m, on) => put(m.id, { ...val(m), d: on ? Date.now() : 0 });
  function drop(m) { if (edit === m.id) edit = null; if (put(m.id, null)) say("메모를 삭제했습니다", { label: "되돌리기", ms: 7000, run: () => put(m.id, val(m)) }); }
  function row(m) {
    const box = el("div", "kp-row");
    if (edit === m.id) {
      const a = el("textarea", "input memo-edit"); a.rows = 3; a.maxLength = 2000; a.value = draft; a.setAttribute("aria-label", "메모 고치기"); a.addEventListener("input", () => { draft = a.value; });
      box.append(a, el("div", "kp-btns", "", [btn("저장", "btn-primary", () => { const t = draft.trim(); if (!t) return say("내용을 적어 주세요"); edit = null; put(m.id, { ...val(m), t }); }), btn("취소", "", () => { edit = null; paint(); })]));
      return box;
    }
    box.append(el("div", "memo-text", m.t), el("div", "kp-btns", "", [btn("완료", "btn-primary", () => done(m, true)), btn("수정", "", () => { edit = m.id; draft = m.t; paint(); }), btn("삭제", "", () => drop(m))]));
    return box;
  }
  function frame(box) {   // 입력칸은 한 번만 만듦: 다시 그려도 적던 글이 남게
    box.textContent = "";
    const fold = btn("", "btn-primary memo-fold", () => { shut = !shut; try { localStorage.setItem("biseo_memo_shut", shut ? "1" : "0"); } catch (e) {} paint(); });
    const i = el("textarea", "input"); i.id = "memo-input"; i.rows = 2; i.maxLength = 2000; i.placeholder = "메모를 적어 주세요"; i.setAttribute("aria-label", "빠른 메모");
    i.addEventListener("keydown", e => { if (e.key === "Enter" && !e.shiftKey && !e.isComposing && matchMedia("(pointer: fine)").matches) { e.preventDefault(); add(); } });
    const list = el("div"); list.id = "memo-list";
    box.append(el("div", "dg-top", "", [el("b", "", "📝 빠른 메모"), fold]), el("div", "memo-new", "", [i, btn("저장", "btn-primary memo-save", add)]), list);
  }
  function paint() {
    const box = $("home-memo"); if (!box) return;
    const on = typeof CLOUD === "function" && CLOUD() && Store.user; box.style.display = on ? "" : "none"; if (!on) return;
    if (!$("memo-list")) frame(box);
    const xs = Store.memos(), open = xs.filter(m => !m.d).sort((a, b) => b.c - a.c), fin = xs.filter(m => m.d).sort((a, b) => b.d - a.d);
    const fold = box.querySelector(".memo-fold"); fold.textContent = shut ? "펼치기" : "접기"; fold.setAttribute("aria-expanded", shut ? "false" : "true");
    if (edit && !open.some(m => m.id === edit)) edit = null;   // 다른 기기에서 지우거나 완료함
    const list = $("memo-list"), had = document.activeElement && document.activeElement.classList.contains("memo-edit"); list.textContent = "";
    if (shut) { list.append(el("div", "kp-sub", open.length ? `메모 ${open.length}건` : "메모가 없습니다.")); return; }
    open.slice(0, all ? open.length : 5).forEach(m => list.append(row(m)));
    if (open.length > 5) list.append(btn(all ? "접기" : `${open.length - 5}개 더 보기`, "", () => { all = !all; paint(); }));
    if (fin.length) {
      list.append(btn(showDone ? "완료 접기" : `완료 ${fin.length}건 보기`, "", () => { showDone = !showDone; paint(); }));
      if (showDone) fin.slice(0, 30).forEach(m => list.append(el("div", "kp-done", "", [el("span", "", `✓ ${m.t}`), btn("되돌리기", "", () => done(m, false)), btn("삭제", "", () => drop(m))])));
    }
    const e = list.querySelector(".memo-edit"); if (e && had) e.focus({ preventScroll: true });
  }
  window.Memo = { paint };
})();
