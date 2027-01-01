// v3.3 손가락으로 날짜 넘기기(준 1/1): 왼쪽으로 밀면 다음, 오른쪽으로 밀면 전. 화면에 있는 [전]·[다음] 단추를 대신 눌러 주므로 규칙(저장 안 한 글 확인, 못 누르는 날)이 단추와 같음
(function () {
  "use strict";
  const EDGE = 28, MIN = 56, MAX_MS = 800;   // 가장자리는 폰의 뒤로 가기 손짓 자리
  const two = (box, sel) => { const b = box && box.querySelectorAll(sel); return b && b.length >= 2 ? [b[0], b[b.length - 1]] : null; };
  // [미는 자리, 그 자리의 단추 둘]
  const AREAS = [
    ["#pk-body", e => two(e, ".pk-nav button")],
    ["#timeline-box", e => two(e, ".tl-nav button")],
    ["#contacts-box", e => two(e, ".tl-nav button")],
    ["#work-main", e => two(e, "#cal-prev, #cal-next")],
    ["#ai-sub-summary", e => two(e, ".cal-header button")],
    ["#archive-grouped-list", e => two(e, '[onclick^="moveSentDay"]') || two(e, ".ops-nav button")],
  ];
  const sideways = (n, top) => { for (; n && n !== top; n = n.parentElement) if (n.scrollWidth > n.clientWidth + 2 && /auto|scroll/.test(getComputedStyle(n).overflowX)) return true; return false; };   // 이미 옆으로 밀어 보는 줄
  let s = null;
  function begin(e) {
    s = null; if (e.touches.length !== 1) return;
    const t = e.touches[0], el = e.target; if (!el.closest || t.clientX < EDGE || t.clientX > innerWidth - EDGE) return;
    if (el.closest("input, textarea, select, [contenteditable=true]")) return;
    const hit = AREAS.find(([q]) => el.closest(q)); if (!hit) return;
    const box = el.closest(hit[0]); if (sideways(el, box)) return;
    if (hit[0] !== "#pk-body" && document.querySelector(".modal-backdrop.open")) return;
    const v = window.visualViewport; if (v && v.scale > 1.05) return;   // 확대해서 보는 중
    s = { x: t.clientX, y: t.clientY, at: Date.now(), box, get: hit[1] };
  }
  function finish(e) {
    const g = s; s = null; if (!g || e.touches.length || !g.box.isConnected) return;
    const t = e.changedTouches[0], dx = t.clientX - g.x, dy = t.clientY - g.y;
    if (Date.now() - g.at > MAX_MS || Math.abs(dx) < MIN || Math.abs(dx) < 2 * Math.abs(dy)) return;
    if (String(window.getSelection && getSelection()).length) return;   // 글을 고르는 중
    const pair = g.get(g.box), b = pair && pair[dx < 0 ? 1 : 0]; if (!b || b.disabled || !b.offsetParent) return;
    b.click();
    if (g.box.animate && !matchMedia("(prefers-reduced-motion: reduce)").matches) g.box.animate([{ transform: `translateX(${dx < 0 ? 28 : -28}px)`, opacity: .35 }, { transform: "none", opacity: 1 }], { duration: 180, easing: "ease-out" });
  }
  document.addEventListener("touchstart", begin, { passive: true });
  document.addEventListener("touchmove", e => { if (e.touches.length !== 1) s = null; }, { passive: true });
  document.addEventListener("touchend", finish, { passive: true });
  document.addEventListener("touchcancel", () => { s = null; }, { passive: true });
})();
