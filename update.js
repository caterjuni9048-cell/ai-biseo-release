/* 준의 업무비서 — 자동 업데이트 모듈
 * 버전 원본은 version.json 하나. 이 파일의 APP_VERSION, sw.js의 VERSION은
 * tools/bump_version.py 가 같이 바꾼다. (손으로 고치지 말 것)
 */
const APP_VERSION = "1.52.0";

const Updater = (() => {
  const CHECK_EVERY_MS = 10 * 60 * 1000; // 10분마다
  const LS_AUTO = "biseo.autoUpdate";      // 자동 업데이트 켜짐/꺼짐 (기본 켜짐)
  const LS_JUST = "biseo.justUpdated";     // 방금 적용된 버전 (안내 배너용)
  const LS_LAST = "biseo.lastCheck";
  const LS_TRY = "biseo.updateTry";        // 새로고침 시도한 버전·시각 (반복 새로고침 방지)
  let reg = null;
  let latest = null;       // 서버의 version.json 내용
  let pendingReload = false;

  const isAuto = () => localStorage.getItem(LS_AUTO) !== "off";
  const setAuto = on => localStorage.setItem(LS_AUTO, on ? "on" : "off");

  // "0.10.2" > "0.9.9" 처럼 숫자로 비교
  function newer(a, b) {
    const pa = a.split(".").map(Number), pb = b.split(".").map(Number);
    for (let i = 0; i < 3; i++) {
      if ((pa[i] || 0) > (pb[i] || 0)) return true;
      if ((pa[i] || 0) < (pb[i] || 0)) return false;
    }
    return false;
  }

  function typing() {
    const el = document.activeElement;
    if (!el) return false;
    const tag = el.tagName;
    return (tag === "INPUT" && !["checkbox", "radio", "button"].includes(el.type)) || tag === "TEXTAREA" || el.isContentEditable;
  }

  let hideTimer = null;
  function banner(text, withButton, autoHideMs) {
    const b = document.getElementById("update-banner");
    if (!b) return;
    clearTimeout(hideTimer);
    if (autoHideMs) hideTimer = setTimeout(hideBanner, autoHideMs);
    b.querySelector(".ub-text").textContent = text;
    b.querySelector(".ub-btn").style.display = withButton ? "" : "none";
    b.classList.add("show");
  }
  function hideBanner() {
    const b = document.getElementById("update-banner");
    if (b) b.classList.remove("show");
  }

  function reloadWhenSafe() {
    if (pendingReload) return;
    pendingReload = true;
    const go = () => {
      if (typing() || (typeof Talk !== "undefined" && Talk.active())) { setTimeout(go, 3000); return; } // 글자 입력 중이면 미룸
      if (latest) localStorage.setItem(LS_JUST, latest.version);
      location.reload();
    };
    go();
  }

  async function fetchLatest() {
    const res = await fetch("version.json?t=" + Date.now(), { cache: "no-store" });
    if (!res.ok) throw new Error("version.json " + res.status);
    return res.json();
  }

  // manual=true: 설정의 [지금 업데이트 확인] 버튼
  async function check(manual) {
    try {
      latest = await fetchLatest();
      localStorage.setItem(LS_LAST, new Date().toISOString());
      paintSettings();
      if (!newer(latest.version, APP_VERSION)) {
        if (manual) banner(`최신 버전입니다 (v${APP_VERSION})`, false, 3000);
        return "latest";
      }
      // 같은 버전으로 이미 새로고침했는데도 옛 파일이 오면(서버 캐시 지연) 10분간 반복 새로고침 금지
      const tried = JSON.parse(localStorage.getItem(LS_TRY) || "null");
      if (tried && tried.v === latest.version && Date.now() - tried.at < 10 * 60 * 1000) {
        banner(`새 버전 v${latest.version} 준비 중 (잠시 후 자동 적용)`, false, 5000);
        return "waiting";
      }
      if (isAuto()) {
        localStorage.setItem(LS_TRY, JSON.stringify({ v: latest.version, at: Date.now() }));
        await apply();
        return "applying";
      }
      banner(`새 버전 v${latest.version} 있음`, true);
      return "available";
    } catch (e) {
      if (manual) banner("업데이트 확인 실패 (인터넷 연결 확인)", false);
      return "error";
    }
  }

  async function apply() {
    banner(`새 버전 v${latest ? latest.version : ""} 적용 중…`, false);
    if (reg) {
      try { await reg.update(); } catch (e) {}
      if (reg.waiting) reg.waiting.postMessage("SKIP_WAITING");
      // 새 서비스워커가 제어권을 잡으면(controllerchange) 새로고침
      setTimeout(reloadWhenSafe, 4000); // 서비스워커 변화가 없어도 4초 뒤 새로고침
    } else {
      reloadWhenSafe();
    }
  }

  function paintSettings() {
    const v = document.getElementById("app-version-text");
    if (v) v.textContent = "v" + APP_VERSION;
    const l = document.getElementById("last-check-text");
    const t = localStorage.getItem(LS_LAST);
    if (l && t) l.textContent = "마지막 확인: " + new Date(t).toLocaleString("ko-KR");
    const s = document.getElementById("auto-update-switch");
    if (s) s.checked = isAuto();
  }

  async function init() {
    paintSettings();
    const just = localStorage.getItem(LS_JUST);
    if (just) {
      localStorage.removeItem(LS_JUST);
      if (just === APP_VERSION) localStorage.removeItem(LS_TRY);
      if (just === APP_VERSION) {
        banner(`v${APP_VERSION} 적용됨`, false, 5000);
      }
    }
    if ("serviceWorker" in navigator && location.protocol !== "file:") {
      try {
        reg = await navigator.serviceWorker.register("sw.js");
        reg.addEventListener("updatefound", () => {
          const nw = reg.installing;
          nw && nw.addEventListener("statechange", () => {
            if (nw.state === "installed" && navigator.serviceWorker.controller && isAuto()) nw.postMessage("SKIP_WAITING");
          });
        });
        // 새 서비스워커로 바뀌어도 화면은 이미 최신 파일(인터넷 우선)이라 따로 새로고침하지 않음.
        // 업데이트 적용 중(pendingReload)일 때만 reloadWhenSafe 가 처리한다.
      } catch (e) { /* 서비스워커 실패해도 앱은 동작 */ }
    }
    if (location.protocol !== "file:") {
      check(false);
      setInterval(() => check(false), CHECK_EVERY_MS);
      document.addEventListener("visibilitychange", () => { if (!document.hidden) check(false); });
    }
  }

  return { init, check, apply, setAuto, isAuto, hideBanner, newer };
})();

document.addEventListener("DOMContentLoaded", () => Updater.init());
