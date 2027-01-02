/* 준의 업무비서 — 서비스워커 (오프라인 보기 + 버전별 캐시) */
const VERSION = "3.24.0";
const CACHE = "biseo-v" + VERSION;
const SHELL = [
  "./", "index.html", "skin.css", "theme.js", "update.js", "config.js", "store.js", "learn.js", "form.js", "fill.js", "delay.js", "ship.js", "ipcha.js", "picker.js", "swipe.js", "ops.js", "intake.js", "hands.js", "talkrec.js", "talk.js", "command.js", "ksend.js", "slip.js", "bucket.js", "fonts/caption-black.woff2", "keep.js", "care.js", "calls.js", "memo.js", "usage.js", "pin.js", "orders.js", "reqs.js", "supabase.js", "manifest.webmanifest",
  "icons/call-tile.png", "icons/note-192.png", "icons/note-512.png", "icons/note-art.png", "icons/from-ledger.png",
  "icons/A_work.png", "icons/A_ai.png", "icons/A_archive.png",
  "icons/A_settings.png", "icons/A_ledger.png", "icons/A_approve.png", "icons/A_merge.png",
  "icons/A_prod.png", "icons/A_order.png", "icons/A_call.png", "icons/A_stock.png"
];

self.addEventListener("install", e => {
  e.waitUntil(caches.open(CACHE).then(c => c.addAll(SHELL.map(u => new Request(u, { cache: "reload" })))));
});

self.addEventListener("activate", e => {
  e.waitUntil(
    caches.keys()
      .then(keys => Promise.all(keys.filter(k => k.startsWith("biseo-") && k !== CACHE).map(k => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener("message", e => { if (e.data === "SKIP_WAITING") self.skipWaiting(); });

self.addEventListener("fetch", e => {
  const url = new URL(e.request.url);
  if (e.request.method !== "GET" || url.origin !== location.origin) return;
  // version.json 은 항상 서버에서 (캐시 안 함)
  if (url.pathname.endsWith("/version.json")) {
    e.respondWith(fetch(e.request, { cache: "no-store" }));
    return;
  }
  // 나머지: 인터넷 먼저, 안 되면 저장본
  e.respondWith(
    fetch(e.request.url, { cache: "no-cache" }) // 브라우저 캐시의 옛 파일 대신 서버에 확인
      .then(res => {
        if (res.ok) { const copy = res.clone(); caches.open(CACHE).then(c => c.put(e.request, copy)); }
        return res;
      })
      .catch(() => caches.match(e.request).then(r => r || caches.match("index.html")))
  );
});
