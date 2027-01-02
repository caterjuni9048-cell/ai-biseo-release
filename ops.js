// v3.17 보관함 [조작](준 1/2): 내가 앱에서 누르고 처리한 것을 하루씩 시간대별로. 읽기만 함(기록은 원래 남던 audit_log 등).
// AI·수집 앱이 스스로 한 것(자동 연결·자동 등록·점검·백업)과 Claude가 직접 고친 것은 뺌.
(function () {
  "use strict";
  // [표시 이름, 그림, 이름을 찾을 곳]
  const ACT = {
    "제안 등록": ["승인", "✅", "proposals"], "업무 변경(통합)": ["승인 (업무 고침)", "✅", "tasks"],
    "업무 변경(직접 업무)": ["승인 (업무 고침)", "✅", "tasks"], "카드 건별 등록": ["승인 (건별 등록)", "✅", "proposals"],
    "다른 곳으로 이동": ["다른 곳으로 이동", "📒", "proposals"], "비서 전화 반복": ["전화 반복 설정", "📞", "tasks"],
    "1PLT당 톤": ["1PLT 톤 수정", "📦", ""], "통화 다시 구분": ["통화 다시 구분", "🔁", ""], "통화 원래대로": ["통화 원래대로", "↩️", ""], "백업 파일 받기": ["백업 파일 받기", "💾", ""],
    "제안 거절": ["거절", "⛔", "proposals"], "제안 복구": ["거절 복구", "↩️", "proposals"],
    "연락 정리로 넘김": ["연락 정리로", "📒", "proposals"], "연락 정리에서 되돌림": ["승인 대기로 되돌림", "↩️", "proposals"],
    "연락 확인 완료": ["연락 확인 완료", "👀", "ids"], "연락 확인 취소": ["연락 확인 취소", "↩️", "ids"],
    "완료 표시": ["완료", "☑️", "tasks"], "완료 해제": ["완료 해제", "↩️", "tasks"],
    "업무 고침": ["업무 수정", "✏️", "tasks"], "업무 칸 고침": ["업무 수정", "✏️", "tasks"], "머리말 고침": ["머리말 수정", "✏️", "tasks"], "알림 시각": ["알림 시각", "⏰", "tasks"],
    "업무 등록 취소": ["등록 취소", "🚫", "tasks"], "업무 등록 취소 되돌림": ["등록 취소 되돌림", "↩️", "tasks"],
    "출고 취소": ["출고 취소", "🚫", "tasks"], "출고 취소 되돌림": ["출고 취소 되돌림", "↩️", "tasks"],
    "출고 확인 체크": ["출고 확인 체크", "🔘", "tasks"], "배차 연결(준)": ["차량 연결", "🚚", "tasks"], "배차 떼기(준)": ["차량 떼기", "🚚", "tasks"],
    "배차 확인(준)": ["차량 확인", "🚚", "tasks"], "배차 확인 취소(준)": ["차량 확인 취소", "↩️", "tasks"], "업무 줄 나눔(준)": ["업무 나누기", "✂️", "tasks"],
    "문자 발송 기록": ["문자 발송 표시", "📤", "msg"], "문자 미발송으로": ["미발송으로", "↩️", "msg"], "문자 미발송으로(옛 표시)": ["미발송으로", "↩️", "tasks"], "문자 발송으로 되돌림": ["발송으로 되돌림", "📤", "msg"],
    "대화 업무 추가": ["AI 대화로 등록", "💬", "tasks"], "대화 업무 변경": ["AI 대화로 수정", "💬", "tasks"], "대화 업무 취소": ["AI 대화로 취소", "💬", "tasks"],
    "생산 발주 직접 기록": ["생산 발주 기록", "🏭", "prod"], "생산 발주 기록 빼기": ["생산 발주 빼기", "🏭", ""], "생산 발주 기록 되돌림": ["생산 발주 되돌림", "🏭", ""],
    "하루 요약 고침": ["하루 요약 수정", "📝", ""], "하루 요약 원래대로": ["하루 요약 원래대로", "↩️", ""],
    "💬 컴퓨터 카톡 전송": ["카톡 전송", "💬", ""], "💬 컴퓨터 카톡 입력": ["카톡 입력칸에 넣기", "💬", ""], "🎙 음성 명령 카톡": ["음성 명령 카톡", "🎙", ""], "🎤 말로 확인": ["말로 확인", "🎤", ""], "먼저 챙기기": ["먼저 챙길 것", "🔔", ""]
  };
  const FIELD = { date: "날짜", time: "시각", vendor: "거래처", content: "내용", category: "종류", head: "머리말", product: "제품", dest: "도착지", arrive: "도착", receiver: "인수자", phone: "전화", note: "참고", company: "회사", factory: "공장", ref: "참조", status: "상태" };
  const DIFF = ["업무 변경(직접 업무)", "업무 고침", "업무 칸 고침", "업무 변경(통합)", "머리말 고침", "알림 시각", "대화 업무 변경"];
  const UUID = /^[0-9a-f]{8}-[0-9a-f-]{27}$/;
  const kst = iso => new Date(Date.parse(iso) + 9 * 3600000).toISOString();
  const today = () => kst(new Date().toISOString()).slice(0, 10);
  const plus = (d, n) => new Date(Date.parse(d + "T00:00:00Z") + n * 86400000).toISOString().slice(0, 10);
  const esc = s => String(s == null ? "" : s).replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const clip = (s, n) => { s = String(s || "").replace(/\s+/g, " ").trim(); return s.length > n ? s.slice(0, n) + "…" : s; };
  const byHand = a => !/준 (지시|승인|답|요청|결정)|\(v\d/.test(a.action) && !/^(Claude|준 지시)/.test(((a.after || {}).by || "") + "") && !(a.action === "문자 발송 기록" && (a.after || {}).src === "found");

  const flat = o => { const r = {}; Object.entries(o || {}).forEach(([k, v]) => { if (k === "details") Object.assign(r, v || {}); else r[k] = v; }); return r; };
  function diff(a) {
    const b = flat(a.before), n = flat(a.after);
    return Object.keys(n).filter(k => FIELD[k] && k in b && String(b[k] ?? "") !== String(n[k] ?? "")).map(k => `${FIELD[k]}: ${b[k] || "(빈칸)"} → ${n[k] || "(빈칸)"}`);
  }
  const cars = d => ((d && (d.cars || (d.dispatch && d.dispatch.cars))) || []).map(c => [c.plate, c.name].filter(Boolean).join(" ")).filter(Boolean).join(", ");

  // d = { audit, names:{id:{who,text}}, msgs:{id:{who,text,tasks}}, follows, missed, hidden }
  function rows(d) {
    const out = [], name = id => d.names[id] || null;
    (d.audit || []).forEach(a => {
      const def = ACT[a.action]; if (!def || !byHand(a)) return;
      const af = a.after || {}, bf = a.before || {};
      let who = "", text = "", more = [];
      if (def[2] === "ids") { const ids = af.ids || []; const ns = ids.map(name).filter(Boolean); text = `${ids.length}건`; more = ns.map(x => [x.who, clip(x.text, 60)].filter(Boolean).join(" · ")); if (ns.length === 1) { who = ns[0].who; text = ns[0].text; more = []; } }
      else if (def[2] === "msg") { const m = d.msgs[a.target] || {}; const ts = (af.tasks || []).map(name).filter(Boolean); who = (ts[0] && ts[0].who) || m.who || ""; text = (ts[0] && ts[0].text) || m.text || ""; if (m.who) more.push("받는 곳: " + m.who); if (m.text) more.push(m.text); }
      else { const x = name(a.target) || {}; who = af.vendor || x.who || bf.vendor || ""; text = af.summary || af.content || bf.summary || bf.content || x.text || ""; }
      if (DIFF.includes(a.action)) more = diff(a);
      if (a.action.startsWith("배차")) { const c = cars(af) || cars(bf); if (c) more = ["차량: " + c]; }
      if (a.action === "출고 확인 체크") { const label = def[0] + (af.check && af.check.on === false ? " 해제" : ""); out.push({ at: a.created_at, act: label, icon: def[1], who, text, more: [`${af.step || ""}단계`] }); return; }
      if (a.action === "알림 시각") more = [`${bf.time ? String(bf.time).slice(0, 5) : "없음"} → ${af.time ? String(af.time).slice(0, 5) : "없음"}`];
      if (a.action === "다른 곳으로 이동") more = ["옮긴 곳: " + (af.to === "약속" ? "챙길 약속" : af.to || "")];
      if (a.action === "비서 전화 반복") more = [af.days && af.days.length ? "요일: " + af.days.map(n => "월화수목금토일"[n - 1]).join("") : "반복 끔"];
      if (a.action === "1PLT당 톤") { who = af.product || ""; text = `1PLT ${af.per || ""}톤`; }
      if (a.action === "머리말 고침") more = [`${bf.head || "(빈칸)"} → ${af.head || "(빈칸)"}`];
      if (a.action.startsWith("💬") || a.action.startsWith("🎙")) { who = af.room || ""; text = af.what || ""; }
      if (a.action === "먼저 챙기기") { who = af.who || ""; text = af.title || ""; more = [({ done: "완료", drop: "필요 없음", wrong: "내용이 다름", open: "되돌림" })[af.act] || ""]; }
      if (a.action === "🎤 말로 확인") text = af.heard || "";
      if (a.action === "출고 취소" && af.reason) more = ["사유: " + af.reason];
      out.push({ at: a.created_at, act: def[0], icon: def[1], who, text, more });
    });
    (d.follows || []).forEach(f => out.push({ at: f.closed_at, act: "챙길 약속 닫음", icon: "🤝", who: f.who || "", text: f.what || "", more: [] }));
    (d.missed || []).forEach(m => out.push({ at: m.done_at, act: "부재중 확인 완료", icon: "📵", who: m.name || m.num || "", text: "", more: [] }));
    const del = {};   // 같은 분에 지운 것은 한 줄
    (d.hidden || []).forEach(h => (del[kst(h.at).slice(0, 16)] = del[kst(h.at).slice(0, 16)] || []).push(h));
    Object.values(del).forEach(l => out.push({ at: l[0].at, act: "삭제", icon: "🗑", who: l.length > 1 ? "" : l[0].who, text: l.length > 1 ? `${l.length}건 삭제` : l[0].text, more: l.length > 1 ? l.map(h => [h.who, clip(h.text, 60)].filter(Boolean).join(" · ")) : [] }));
    return out.sort((x, y) => (x.at < y.at ? 1 : x.at > y.at ? -1 : 0));
  }

  let day = "", data = null, got = 0, gotDay = "", busy = false, err = "", open = new Set(), box = null, q = "";
  const key = r => r.at + r.act + r.text;
  function hourName(h) { return (h < 12 ? "오전 " : "오후 ") + (h % 12 || 12) + "시"; }
  function draw() {
    if (!box || !box.isConnected || !box.dataset.ops) return;
    const wd = "일월화수목금토"[new Date(day + "T00:00:00Z").getUTCDay()];
    let list = data && gotDay === day ? rows(data) : null;
    if (list && q) list = list.filter(r => [r.act, r.who, r.text, ...r.more].join(" ").toLowerCase().includes(q));
    let html = `<div class="tl-nav ops-nav" style="display:flex;align-items:center;justify-content:space-between;gap:8px;margin-bottom:8px;">
      <button class="btn btn-sm" type="button" onclick="Ops.move(-1)">◀ 전날</button>
      <strong>${Number(day.slice(5, 7))}/${Number(day.slice(8))} (${wd})${day === today() ? " 오늘" : ""}${list ? ` · ${list.length}건` : ""}</strong>
      <button class="btn btn-sm" type="button" onclick="Ops.move(1)" ${day >= today() ? "disabled" : ""}>다음 ▶</button></div>`;
    if (!list) html += `<div class="card muted" style="text-align:center;">${err ? esc(err) + ` <button class="btn btn-sm" type="button" onclick="Ops.reload()">다시</button>` : "불러오는 중…"}</div>`;
    else if (!list.length) html += `<div class="card muted" style="text-align:center;">${q ? "찾는 기록이 없습니다." : "이날 누른 기록이 없습니다."}</div>`;
    else {
      let hour = -1;
      list.forEach((r, i) => {
        const t = kst(r.at), h = Number(t.slice(11, 13)), k = key(r), on = open.has(k);
        if (h !== hour) { if (hour !== -1) html += "</div>"; hour = h; html += `<div class="muted ops-hour" style="font-weight:700;margin:10px 2px 4px;">${hourName(h)}</div><div class="card" style="padding:4px 12px;">`; }
        const first = i === 0 || Number(kst(list[i - 1].at).slice(11, 13)) !== h;
        html += `<div class="ops-row" data-i="${i}" style="display:flex;gap:10px;padding:8px 0;cursor:pointer;${first ? "" : "border-top:1px solid rgba(128,128,128,.22);"}">
          <span class="muted" style="font-variant-numeric:tabular-nums;flex:none;">${t.slice(11, 16)}</span>
          <div style="min-width:0;flex:1;overflow-wrap:anywhere;"><div><strong>${r.icon} ${esc(r.act)}</strong>${r.who ? ` <span>· ${esc(r.who)}</span>` : ""}</div>
          ${r.text ? `<div style="${on ? "white-space:pre-wrap;" : "overflow:hidden;text-overflow:ellipsis;white-space:nowrap;"}">${esc(r.text)}</div>` : ""}
          ${r.more.length ? (on ? `<div class="muted" style="white-space:pre-wrap;margin-top:4px;">${r.more.map(esc).join("\n")}</div>` : `<div class="muted" style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">${esc(clip(r.more[0], 80))}${r.more.length > 1 ? ` 외 ${r.more.length - 1}` : ""}</div>`) : ""}</div></div>`;
      });
      html += "</div>";
    }
    box.innerHTML = html;
    box.querySelectorAll(".ops-row").forEach(el => { el.onclick = () => { const k = key(list[Number(el.dataset.i)]); open.has(k) ? open.delete(k) : open.add(k); draw(); }; });
  }
  async function load() {
    if (busy) return; busy = true; const d = day;
    try { data = await Store.opsDay(d); gotDay = d; got = Date.now(); err = ""; } catch (e) { if (gotDay !== d) err = (e && e.message) || "불러오지 못했습니다"; got = Date.now(); }
    busy = false; if (d !== day) return load(); draw();
  }
  window.Ops = {
    rows,
    show(el, query) {
      box = el; box.dataset.ops = "1"; q = query || ""; day = day || today();
      if (gotDay !== day || Date.now() - got > 5000) load();
      draw();
    },
    hide(el) { if (el) delete el.dataset.ops; },
    move(n) { const d = plus(day, n); if (d > today()) return; day = d; err = ""; open.clear(); draw(); load(); },
    reload() { err = ""; draw(); load(); },
    reset() { day = ""; got = 0; },   // 보관함 [조작]을 새로 누르면 오늘부터
    ACT
  };
})();
