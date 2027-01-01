// v1.56 출고 카드(준 12/24): 왼쪽 내용 · 오른쪽 확인 불 5개 · 아래 배차 묶음. 불을 누르면 문자 창/보낸 기록. 전송은 늘 준이 함
//   index.html의 함수·값(approvedTasks, openMsgModal, showToast …)을 그대로 씀
const LAMPS = [["o", "출고확인문자"], ["d", "배차문자"], ["f", "공장출고문자"], ["car", "배차확인"], ["done", "출고완료"]];
const MSG_KIND = { o: ["✉️", "출고확인문자", "o"], d: ["🚚", "배차문자", "1"], f: ["🏭", "공장출고문자", "f"], i: ["🚗", "입차 문자", ""], c: ["✅", "출고 완료 글", ""] };
let shipMsgs = {};   // 업무 id → 보낸 기록(store.js)
function useShipCard(t) { return CLOUD() && t.status === "정상" && BiseoMsg.isCheckShip(stepTask(t)); }
function shipTaskById(id) { return approvedTasks.find(x => x.id === id); }
function kstParts(iso) { const n = Date.parse(iso || ""); if (!Number.isFinite(n)) return null; const s = new Date(n + 9 * 3600000).toISOString(); return { day: s.slice(0, 10), md: `${+s.slice(5, 7)}/${+s.slice(8, 10)}`, hm: s.slice(11, 16) }; }
/** 보낸 기록: 켜진 것(on)·끈 것(off)·기록이 생기기 전 녹색불(old 시각) */
function msgLog(t, k) {
  const all = (shipMsgs[t.id] || []).filter(m => m.kind === k), c = k === "i" || k === "c" ? null : (t.checks || {})[MSG_KIND[k][2]];
  const old = !c ? "" : c.old ? c.old : c.on && !all.length ? c.at || "-" : "";
  return { on: all.filter(m => !m.off), off: all.filter(m => m.off), old, auto: !!(c && c.by === "auto"), n: all.filter(m => !m.off).length + (old ? 1 : 0) };
}
function sentLabel(t, k) {
  const g = msgLog(t, k); if (!g.n) return "";
  if (g.n > 1) return `${g.n}건 발송`;
  const p = kstParts(g.on.length ? g.on[0].at : g.old); return p ? `${p.day === TODAY ? p.hm : p.md} 발송` : "발송";
}
function lampView(t) {   // [상태(on|wait|go|off), 작은 글] × 5
  const s = BiseoMsg.shipSteps(stepTask(t)), c = s.car, out = [];
  ["o", "d", "f"].forEach((k, i) => out.push(s.on[i] ? ["on", sentLabel(t, k) || "발송"] : [t.done ? "off" : "go", "미발송"]));
  out.push(s.on[3] ? ["on", c.cars.length > 1 ? `${c.cars.length}대 확인 완료` : "확인 완료"] : c.re ? ["off", "다시 확인"]
    : c.st === "wait" ? [t.done ? "off" : "wait", t.done ? "확인 안 함" : c.total > 1 ? `${c.okN}/${c.total} 확인` : "확인 필요"] : ["off", t.done ? "차량 기록 없음" : "배차 대기"]);
  out.push(t.done ? ["on", msgLog(t, "c").n ? "완료·글 발송" : "완료"] : ["off", "출고 전"]);
  return out;
}
/** 화면에 보이는 확인 불 6개(v3.6, 준 1/1 "출고증 보내기 칸도 12345 안에"): 공장출고문자 앞에 출고증. 저장하는 체크 번호(lampView·shipSteps)는 그대로 */
function lampList(t) {
  const out = lampView(t).map(([st, sub], i) => ({ k: LAMPS[i][0], nm: LAMPS[i][1], st, sub, tap: `lampTap(${idArg(t.id)}, ${i})` })), [st, sub] = BiseoSlip.lamp(t);
  out.splice(2, 0, { k: "slip", nm: "출고증", st, sub, tap: `BiseoSlip.go(${idArg(t.id)})` }); return out;
}
function lampHtml(t) {
  return `<div class="sh-lamps">${lampList(t).map(x => `<button type="button" class="lamp ${x.st}" data-lamp="${x.k}" onclick="${x.tap}" aria-label="${x.nm} ${x.sub}"><i></i><span>${x.nm.replace(/(문자|확인|완료)$/, "<wbr>$1")}<small>${x.sub}</small></span></button>`).join("")}</div>`;
}
function lampTap(id, i) {
  const t = shipTaskById(id); if (!t) return;
  if (i === 4) return t.done ? openLampLog(id, "c") : toggleTaskDone(id);   // v1.58 완료된 불 = 완료 글·완료 취소 창
  if (i === 3) {
    const c = BiseoMsg.carLamp(stepTask(t));
    if (c.cars.length && !c.re || c.manual) return openCarLamp(id);
    if (canCarPick(t)) return openCarPick(id);
    if (!t.done) return carManual(id, true);   // 배차 종류 업무: 차 칸이 없어 확인만 표시
    return;
  }
  const k = LAMPS[i][0], g = msgLog(t, k);
  if (g.n || g.off.length) return openLampLog(id, k);
  if (t.done) { showToast("완료한 출고입니다. 보낸 기록이 없습니다"); return; }
  openKindMsg(id, k);
}
function openKindMsg(id, k, again) {
  if (k === "c") openFinMsg(id); else if (k === "o") openConfirmMsg("t", id, again); else if (k === "d") openDispatchMsg(id, again); else if (k === "f") openFactoryMsg(id, again); else openIpchaMsg("t", id, again);
}

// ---- 날씨 줄: 출고 공장과 도착지 ----
function shipWxRow(t) {
  if (t.done || t.date < TODAY) return "";
  const c = latestCheck(); if (!c) return "";
  const s = c.spots && c.spots[t.id];
  if (!s) { const lab = c.byTask[t.id]; return lab ? `<div class="sh-wx"><span class="w1"><em>${lab}</em></span></div>` : ""; }
  const one = (nm, x) => { if (!x) return ""; const day = x.day ? ` ${+x.day.slice(5, 7)}/${+x.day.slice(8, 10)}` : "";
    const v = x.st === "비" ? `<em>${x.kind === "눈" ? "❄️" : "☔"} ${x.seg} ${x.kind}${x.pop ? ` ${x.pop}%` : ""}</em>` : x.st === "없음" ? (x.pop > 20 ? `<em class="lo">비 ${x.pop}%</em>` : `<em class="ok">비 없음</em>`) : `<em class="un">${x.st}</em>`;
    return `<span class="w1"><b>${nm}</b> ${x.name ? x.name : ""}${day} ${v}</span>`; };
  return `<div class="sh-wx" title="출고 점검(기상청)${c.madeAt ? " " + c.madeAt.time : ""}">${one("출고", s.from)}${one("도착", s.to)}</div>`;
}

// ---- 도착지 → 네이버 지도 ----
/** 지도에 넣을 검색어: 괄호·(확인 필요)를 빼고, 도로명+번호나 동+번지가 있으면 거기까지만(뒤의 현장 이름이 붙으면 안 찾아짐) */
function mapQuery(dest) {
  const s = String(dest || "").replace(/\([^()]*\)/g, " ").replace(/\s+/g, " ").trim();
  if (!s || /^(미확인|확인 ?필요)$/.test(s)) return "";
  const m = /^.*?(?:(?:로|길)(?:\s?\d+번?[가-힣]?길)?\s?\d+(?:-\d+)?(?![\d가-힣])|[가-힣]+\d?[동리]\s?(?:산\s?)?\d+(?:-\d+)?(?:번지)?(?![\d가-힣]))/.exec(s);
  return m ? m[0] : s;
}
/** 폰(안드로이드)은 네이버 지도 앱, 앱이 없거나 컴퓨터면 네이버 지도 웹 */
function mapHref(q) {
  const k = encodeURIComponent(q), web = "https://map.naver.com/p/search/" + k;
  if (!/Android/i.test(navigator.userAgent)) return web;
  return `intent://search?query=${k}&appname=${encodeURIComponent(location.origin)}#Intent;scheme=nmap;action=android.intent.action.VIEW;category=android.intent.category.BROWSABLE;package=com.nhn.android.nmap;S.browser_fallback_url=${encodeURIComponent(web)};end`;
}
/** html = 이스케이프한 도착지 글. 찾을 말이 없으면 글 그대로 */
function mapLink(raw, html) {
  const q = mapQuery(raw); if (!q) return html;
  const h = mapHref(q);
  return `<a class="map-link" href="${escText(h)}"${h.startsWith("http") ? ` target="_blank" rel="noopener"` : ""} title="네이버 지도에서 보기">${html}<span class="map-go">🗺️ 지도</span></a>`;
}

// ---- v3.7 미배차 비상등(준 1/1): 상차일 14:00까지 차가 안 정해진 출고. 규칙은 store.js noCar ----
function noCarOf(t) { return useShipCard(t) ? BiseoMsg.noCar({ ...stepTask(t), date: t.date, content: t.rawContent || "" }, Date.now()) : ""; }
function noCarList() { return approvedTasks.filter(t => noCarOf(t)).sort((a, b) => a.date < b.date ? -1 : a.date > b.date ? 1 : 0); }
let noCarKey = "";
function noCarPaint() {   // 업무 화면 맨 위(기간 단추 아래)와 홈 맨 위의 빨간 띠. 다른 날짜를 보고 있어도 보임
  const ts = noCarList(), to = todayStr(); noCarKey = ts.map(t => t.id + noCarOf(t)).join();
  const html = ts.length ? `<div class="nc-t"><i aria-hidden="true">🚨</i><b>미배차 ${ts.length}건</b><span>상차일 14:00 지남</span></div>` + ts.slice(0, 5).map(t => {
    const d = t.details || {}, day = BiseoMsg.noCarDay({ date: t.date, content: t.rawContent || "", details: t.rawDetails || {} });
    return `<button type="button" class="nc-r" onclick="goTask(${idArg(t.id)})"><span>${day === to ? "" : `<b>${mdw(day)} 상차</b> · `}${!t.vendor || t.vendor === "미확인" ? "회사 미확인" : t.vendor} · ${d.product ? noBr(d.product) : String(t.summary).split("\n")[0]}</span><em>${noCarOf(t)}</em></button>`; }).join("") + (ts.length > 5 ? `<div class="nc-m">그 밖에 ${ts.length - 5}건</div>` : "") : "";
  ["nocar-work", "nocar-home"].forEach(k => { const el = document.getElementById(k); if (!el) return; el.style.display = html ? "" : "none"; if (el.innerHTML !== html) el.innerHTML = html; });
}
/** 앱을 켜 둔 채 14:00가 지나면 켬: 미배차 건이 달라질 때만 다시 그림 */
function noCarTick() { if (!document.hidden && noCarList().map(t => t.id + noCarOf(t)).join() !== noCarKey) { renderWorkList(); noCarPaint(); } }
setInterval(noCarTick, 30000);
document.addEventListener("visibilitychange", noCarTick);

// ---- 배차 묶음 ----
function carTel(v) { const h = telHref(v); return h ? `<a class="dc-phone" href="${h}">${escText(v)}</a>` : escText(v || ""); }
function carPlateTxt(c) { return c.plate || (c.driver ? `${c.driver} (번호 미확인)` : "번호 미확인"); }
function carWho(c) { const n = c.name || c.driver || ""; return n && carPlateTxt(c) !== `${c.driver} (번호 미확인)` ? `${n}${/기사$/.test(n) ? "" : " 기사"}` : ""; }
function shipCars(t) {   // {inline: 정보 칸 안(차 1대), wide: 아래 넓은 칸}
  const x = t.dispatch, c = BiseoMsg.carLamp(stepTask(t)), can = canCarPick(t) && !t.done, id = idArg(t.id);   // 완료한 건은 [차량 수정]만
  const btn = (fn, nm, cls = "") => `<button class="btn ${cls}" type="button" onclick="${fn}">${nm}</button>`;
  if (!c.cars.length || c.re) {
    if (c.re) return { wide: `<div class="disp-warn cmb"><div class="disp-head"><span>🚚 <b>배차 다시 확인</b></span></div><div class="disp-note">${escText((x && x.note) || "배차 안 됨 문자")}</div>${can ? `<div class="cb-b">${btn(`openCarPick(${id})`, "🚚 차량 연결")}</div>` : ""}</div>` };
    return { inline: canCarPick(t) && (!t.done || t.date >= addDaysW(TODAY, -1)) ? `<button class="btn sh-car car-btn" type="button" onclick="openCarPick(${id})">🚚 차량 연결</button>` : "" };
  }
  const nIp = msgLog(t, "i").n, ip = n => c.okN && !t.done ? btn(`ipchaTap(${id})`, `🚗 입차 문자${n > 1 ? ` ${n}대` : ""}${nIp ? ` · ${nIp}건 발송` : ""}`, "car-ip") : "";
  const fix = t.done && canCarPick(t) ? `<div class="cb-b">${btn(`openCarPick(${id})`, "차량 수정", "car-btn")}</div>` : "";
  const add = can ? btn(`openCarPick(${id}, 'add')`, "➕ 차량 추가") : "", note = carChangeNote(t, c.cars.map(y => y.c));
  const key = y => idArg(escText(BiseoMsg.carKey(y.c)).replace(/'/g, ""));
  if (c.total === 1) {
    const y = c.cars[0], ok = c.st === "on", w = kstParts(y.c.msg_at);
    return { inline: `<div class="car-y${ok ? " car-g" : t.done ? " car-n" : ""}"><b>${ok ? "🟢 배차 완료" : t.done ? "배차 (확인 안 함)" : "🟡 배차 확인 필요"}</b>${w ? `<small>${x.by === "준" && !y.c.msg_id ? "직접 붙임" : "전진물류 문자"} ${w.day === TODAY ? "" : w.md + " "}${w.hm}${x.by === "준" && y.c.msg_id ? " · 직접 붙임" : ""}</small>` : ""}
      <div class="cb-r"><span class="cb-p">${escText(carPlateTxt(y.c))}</span>${y.c.tons ? `<span>${escText(y.c.tons)}톤</span>` : ""}</div>${carWho(y.c) ? `<div class="cb-r"><span>${escText(carWho(y.c))}</span></div>` : ""}${y.c.phone ? `<div class="cb-r">${carTel(y.c.phone)}</div>` : ""}
      ${t.done ? fix : `<div class="cb-b">${ok ? ip(1) + (can ? btn(`openCarPick(${id})`, "차량 수정", "car-btn") : "") : btn(`carOk(${id}, ${key(y)})`, "✅ 맞음", "car-ok") + (can ? btn(`openCarPick(${id}, ${key(y)})`, "다른 차") : "")}${add}</div>`}${note}</div>` };
  }
  const all = c.st === "on", left = c.total - c.okN, lack = c.total - c.cars.length;
  const rows = c.cars.map((y, i) => `<div class="cm${y.ok ? " g" : ""}"><span class="cm-n">${i + 1}호차</span><div class="cm-i"><div><span class="cb-p">${escText(carPlateTxt(y.c))}</span>${y.c.tons ? ` ${escText(y.c.tons)}톤` : ""}</div><div>${escText(carWho(y.c))} ${carTel(y.c.phone)}</div></div><div class="cm-b">${y.ok ? `<span class="cm-ok">✅ 확인 완료</span>` : t.done ? "" : btn(`carOk(${id}, ${key(y)})`, "✅ 맞음", "car-ok") + (can ? btn(`openCarPick(${id}, ${key(y)})`, "다른 차") : "")}</div></div>`).join("");
  const wait = c.cars.length - c.okN;
  return { wide: `<div class="car-y cmb${all ? " car-g" : t.done ? " car-n" : ""}"><div class="cb-h"><b>배차 · ${all ? `🟢 배차 완료 ${c.cars.length}대` : t.done ? "확인 안 함" : wait ? `🟡 배차 확인 필요 ${wait}대` : `🟡 남은 차 ${lack}대 배차 대기`}</b><span>${c.okN}/${all ? c.cars.length : c.total} 확인</span></div>${rows}${!all && !t.done && lack > 0 ? `<div class="cm-lack">제품 톤수로는 차가 ${c.need}대 필요합니다. 지금 ${c.cars.length}대 붙었습니다.</div>` : ""}
    ${t.done ? fix : `<div class="cb-b">${wait > 1 ? btn(`carOkAll(${id})`, "✅ 모두 맞음", "car-ok") : ""}${!wait && lack > 0 && !all ? btn(`carFinish(${id})`, `${c.cars.length}대로 끝`, "car-ok") : ""}${ip(c.okN)}${can ? btn(`openCarPick(${id})`, "차량 수정", "car-btn") : ""}${add}</div>`}${note}</div>` };
}
function ipchaTap(id) { const t = shipTaskById(id); if (!t) return; if (msgLog(t, "i").n) openLampLog(id, "i"); else openIpchaMsg("t", id); }
async function carSend(id, okKeys, on, finish, msg) {
  const t = shipTaskById(id); if (!t) return;
  const keys = BiseoMsg.carLamp(stepTask(t)).cars.map(y => BiseoMsg.carKey(y.c));
  let r; try { r = await Store.confirmCars(id, keys, okKeys || keys, on, finish); } catch (e) { showToast("저장하지 못했습니다: " + (e.message || e)); return; }
  if (r === "changed") { showToast("그사이 차가 바뀌었습니다. 새 차를 보고 다시 눌러 주세요"); Store.reload && Store.reload(); return; }
  closeLamp(); showToast(msg, on !== false && okKeys && okKeys.length ? { label: "되돌리기", ms: 5000, run: () => carSend(id, okKeys, false, false, "배차 확인을 되돌렸습니다") } : undefined);
}
function carOk(id, k) { return carSend(id, [k], true, false, `배차 확인: ${k}`); }
function carOkAll(id) { const t = shipTaskById(id); return carSend(id, BiseoMsg.carLamp(stepTask(t)).cars.filter(y => !y.ok).map(y => BiseoMsg.carKey(y.c)), true, false, "붙은 차를 모두 확인했습니다"); }
function carFinish(id) { return carSend(id, null, true, true, "이 대수로 배차를 끝냈습니다"); }

async function carManual(id, on) {
  try { await Store.setTaskCheck(id, 2, on); } catch (e) { return; }
  closeLamp(); showToast(on ? "차량 정보 없이 배차 확인으로 표시했습니다" : "배차 확인을 취소했습니다", on ? { label: "되돌리기", ms: 5000, run: () => carManual(id, false) } : undefined);
}
/** 비서 통화에서 "배차 확인됐어": 붙은 차가 있으면 그 차를 모두 확인, 없으면 확인만 표시 */
async function talkCarOk(id) {
  const t = shipTaskById(id), c = t && BiseoMsg.carLamp(stepTask(t)), keys = c ? c.cars.map(y => BiseoMsg.carKey(y.c)) : [];
  if (!keys.length || c.re) return Store.setTaskCheck(id, 2, true);
  if (await Store.confirmCars(id, keys, keys, true, true) !== "ok") throw new Error("그사이 차가 바뀜");
}

// ---- 카드 ----
// v1.96 접기(준 12/30 "A안: 모두 접힘"): 처음엔 모든 출고 건이 접힌 칸. 누르면 그 건만 펼침. 상태는 화면을 열어 둔 동안만
let shipOpenDef = false; const shipOpen = new Map();
function shipIsOpen(id) { return shipOpen.has(id) ? shipOpen.get(id) : shipOpenDef; }
function shipFold(id, on) {
  shipOpen.set(id, on); renderWorkList();
  const el = document.getElementById("trow-" + id); if (!el) return;
  const b = el.querySelector(on ? ".sh-fold" : ".sf-open"); if (b) b.focus({ preventScroll: true });
  if (!on) el.scrollIntoView({ block: "nearest" });
}
function shipFoldAll(on) { shipOpenDef = on; shipOpen.clear(); renderWorkList(); }
function shipAnyOpen() { return shipOpenDef || [...shipOpen.values()].some(Boolean); }   // v3.2 펼치기·접기는 제목 줄의 단추 하나
/** 접힌 칸에서도 놓치면 안 되는 것: 펼친 카드에만 있는 경고 */
function shipAlerts(t) {
  const out = [], fv = (t.rawDetails && t.rawDetails.factory) || "";
  if (!t.done) {
    if (!fv) out.push("공장 미확인");
    if ((t.details || {}).product && BiseoMsg.useMiss(stepUse(t))) out.push("벽체·바닥 확인");
    if (BiseoMsg.carLamp(stepTask(t)).re && !noCarOf(t)) out.push("배차 다시 확인");
    if (BiseoDelay.of(t).length) out.push("일정 밀림 연락");   // v2.2
    if (BiseoSlip.alert(t)) out.push(BiseoSlip.alert(t));   // v3.5
    if (taskDupRow(t) || taskCoRow(t) || taskDateRow(t) || taskSplitRow(t) || taskJobRow(t)) out.push("확인할 것 있음");
    const c = t.date >= TODAY && latestCheck(), s = c && c.spots && c.spots[t.id];
    const wet = s ? [s.from, s.to].find(x => x && x.st === "비") : null;
    if (wet) out.push(`${wet.kind} 예보`);
  }
  if (String(t.summary).split("\n").some(x => x.startsWith("🔄 변경:"))) out.push("변경 있음");
  return out;
}
/** v1.97 공장별 색(준 12/30): 당진=청록, 공주=분홍, 그 밖의 공장=갈색, 미확인=회색. 빨강·파랑·보라·녹색·주황은 다른 뜻이 있어 안 씀 */
function facCls(name) {
  const f = facNorm(name);
  return "fc " + (!f ? "fc-n" : /당진|주양/.test(f) ? "fc-a" : /공주|빌드켐/.test(f) ? "fc-b" : "fc-c");
}
function shipRow(t) {
  const d = t.details || {}, id = idArg(t.id), v = lampList(t), nc = noCarOf(t);
  const vendor = !t.vendor || t.vendor === "미확인" ? "회사 미확인" : t.vendor;
  const left = t.done ? [] : v.filter(x => x.st !== "on" && !(x.k === "slip" && x.st === "off")).map(x => x.nm);   // 출고증을 확인 못 한 건은 남은 일로 안 셈
  const tag = t.done ? `<span class="sf-tag ok">출고완료</span>` : `<span class="sf-tag">남음: ${left.length > 2 ? `${left[0]} 외 ${left.length - 1}` : left.join(" · ")}</span>`;
  const line = [d.arrive ? `${noBr(d.arrive)} 도착` : mdw(t.date), d.product ? noBr(d.product) : String(t.summary).split("\n")[0]].filter(Boolean).join(" · ");
  const dots = `<span class="sf-dots" role="img" aria-label="${v.map(x => `${x.nm} ${x.sub}`).join(", ")}">${v.map(x => `<i class="${x.st}" title="${x.nm} ${x.sub}"></i>`).join("")}</span>`;
  return `<div class="todo-row ship-fold ${facCls((t.rawDetails || t.details || {}).factory)}${t.done ? " done" : ""}${nc ? " nocar" : ""}" id="trow-${t.id}" onclick="if (!event.target.closest('input,button,a,select')) shipFold(${id}, true)">
    <input type="checkbox" class="todo-check" aria-label="출고완료" ${t.done ? "checked" : ""} onchange="toggleTaskDone(${id})" />
    <button type="button" class="sf-open" aria-expanded="false" onclick="shipFold(${id}, true)"><span class="sf-l1">🏢 ${vendor}${coHd(t)}${d.dest ? `<span>${noBr(d.dest)}</span>` : ""}</span>${t.led ? ledBadge : ""}<span class="sf-l2">${line}</span></button>
    <span class="sf-st">${nc ? `<span class="sf-tag nc-tag">🚨 미배차</span>` : ""}${tag}${shipAlerts(t).map(x => `<span class="sf-tag warn">⚠ ${x}</span>`).join("")}${taskTimeChip(t)}${dots}</span><span class="sf-ar" aria-hidden="true">▼</span></div>`;
}
function stepUse(t) { return { category: t.rawCategory || t.category, vendor: t.rawVendor || "", details: t.rawDetails || {} }; }
function shipCard(t) {
  if (!shipIsOpen(t.id)) return shipRow(t);
  const d = t.details || {}, id = idArg(t.id), fv = (t.rawDetails && t.rawDetails.factory) || "", opts = facOptions();
  if (fv && !opts.some(o => o.name === fv)) opts.push({ name: fv, label: fv });
  const fac = `<select class="input fac-sel" id="tf-${t.id}" onchange="setTaskFac(${id}, this.value)" aria-label="출고 공장"><option value="">미확인</option>${opts.map(o => `<option value="${escText(o.name)}"${o.name === fv ? " selected" : ""}>${escText(o.label)}</option>`).join("")}</select>`;
  const rec = fv || t.done ? null : facRecommend({ rawDetails: t.rawDetails || {}, raw: { vendor: t.rawVendor }, rawSummary: t.rawContent }, t.id);
  const h = telHref(d.phone), who = `${d.receiver || ""}${d.phone ? ` ${h ? `<a href="${h}">${d.phone}</a>` : d.phone}` : ""}`.trim();
  const nc = noCarOf(t), car = shipCars(t), det = hasDetails(taskDetNoFac(t));
  const co = d.company && !sameCo(d.company, t.vendor) && !BiseoMsg.factoryOfName(d.company, orgSet()) ? d.company : "";
  const lines = [["출고공장", fac + (rec ? `<button class="fac-rec" type="button" onclick="setTaskFac(${id}, ${escText(JSON.stringify(rec.name))})">추천 ${escText(rec.label)} · ${escText(rec.why)}</button>` : "")], ["회사", co], ["제품", d.product ? detItems(noBr(d.product)) + (!t.done && BiseoMsg.useMiss(stepUse(t)) ? `<div class="use-miss">벽체·바닥 확인 필요</div>` : "") : ""], ["도착일시", noBr(d.arrive)], ["도착지", d.dest ? mapLink((t.rawDetails || t.details).dest, noBr(d.dest)) : ""], ["인수자", who], ["참조사항", noBr(d.note)], [det ? "" : "내용", det ? "" : fmtSum(t.summary)], ["배차", car.inline]].filter(x => x[1]);
  const vendor = !t.vendor || t.vendor === "미확인" ? "회사 미확인" : t.vendor;
  const ch = String(t.summary).split("\n").filter(x => x.startsWith("🔄 변경:")).map(x => `<div class="det-change">${x}</div>`).join("");
  return `<div class="todo-row ship ${facCls((t.rawDetails || t.details || {}).factory)}${t.done ? " ship-done" : ""}${nc ? " nocar" : ""}" id="trow-${t.id}">
    <div class="sh-head"><input type="checkbox" class="todo-check" aria-label="출고완료" ${t.done ? "checked" : ""} onchange="toggleTaskDone(${id})" /><span class="sh-co">🏢 ${vendor}${coHd(t)}${t.tag === "배차" ? ` <span class="dispatch-badge">🚚 배차</span>` : ""}${t.led ? " " + ledBadge : ""}</span><span class="sh-date">${mdw(t.date)} · ${SRC_NAME[t.source] || "직접 입력"}</span>${taskTimeChip(t)}${t.origin === "직접" ? ` <span class="direct-badge">직접 등록</span>` : ""}${t.auto ? ` <span class="auto-badge" title="통화에서 승인 없이 바로 등록">📞 자동</span>` : ""}${catSelect(t)}<button type="button" class="btn btn-sm sh-fold" aria-expanded="true" onclick="shipFold(${id}, false)">▲ 접기</button></div>
    ${nc ? `<div class="nc-card"><i aria-hidden="true">🚨</i><div><b>미배차 · ${nc}</b><span>상차일 14:00이 지났습니다</span></div></div>` : ""}${BiseoDelay.row(t)}${shipWxRow(t)}${taskDupRow(t)}${taskCoRow(t)}${taskDateRow(t)}${taskSplitRow(t)}${taskJobRow(t)}
    <div class="sh-body"><div class="sh-info">${lines.map(([k, v]) => `<span class="k${k === "배차" ? " k-car" : ""}">${k}</span><div class="v${k === "배차" ? " v-car" : k === "출고공장" && !fv ? " fac-unk" : ""}"${k === "출고공장" ? ` id="tfac-${t.id}"` : ""}>${v}</div>`).join("")}</div>${lampHtml(t)}</div>
    ${car.wide || ""}${iptCard(t)}${ch}
    <div class="sh-btns"><button class="btn btn-sm task-edit-btn" onclick="openEditTask(${id})">✏️ 수정</button>${canShipCancel(t) ? `<button class="btn btn-sm btn-ship-cx" onclick="shipCancel(${id})">🚫 출고 취소</button>` : ""}<button class="btn btn-sm" onclick="cancelTask(${id})">등록 취소</button></div>
    ${det ? `<details class="det-orig"><summary>원래 글</summary><div style="white-space:pre-wrap;">${t.summary}</div></details>` : ""}${memoHtml(t)}
  </div>`;
}
/** 공장 제목 옆 건수: 그 공장의 출고 건마다 센 배차확인·출고완료 */
function facCount(ts) {
  const xs = ts.filter(useShipCard); if (!xs.length) return "";
  const ok = xs.filter(t => BiseoMsg.shipSteps(stepTask(t)).on[3]).length, dn = xs.filter(t => t.done).length;
  return ` <span class="fac-n${ok === xs.length ? " all" : ""}">배차확인 ${ok}/${xs.length}</span> <span class="fac-n${dn === xs.length ? " all" : ""}">출고완료 ${dn}/${xs.length}</span>`;
}

// ---- 불을 누르면 뜨는 창: 보낸 기록 / 배차 확인 ----
let lampCur = null;
function closeLamp() { const m = document.getElementById("lamp-modal"); if (m) m.classList.remove("open"); lampCur = null; }
function lampOpen(title, node) {
  document.getElementById("lamp-title").textContent = title;
  const b = document.getElementById("lamp-body"); b.textContent = ""; b.appendChild(node);
  document.getElementById("lamp-modal").classList.add("open");
}
function mkBtn(label, fn, cls = "btn") { const b = document.createElement("button"); b.type = "button"; b.className = cls; b.textContent = label; b.addEventListener("click", fn); return b; }
function mkEl(cls, text) { const e = document.createElement("div"); e.className = cls; if (text != null) e.textContent = text; return e; }
function openLampLog(id, k) {
  const t = shipTaskById(id); if (!t) return;
  const g = msgLog(t, k), nm = MSG_KIND[k][1], box = mkEl("lm-list"); lampCur = { id, k };
  const when = iso => { const p = kstParts(iso); return p ? `${p.day === TODAY ? "오늘" : p.md} ${p.hm} 발송` : "발송"; };
  const list = [...(g.old ? [{ old: true, at: g.old }] : []), ...g.on];
  list.forEach((m, i) => {
    const real = k === "d" && m.src === "mark" ? BiseoMsg.realSent(m, sentDispatch, orgData.factories || []) : null;   // v1.88 [발송함]: 실제로 보낸 글을 찾아 보여 줌
    const row = mkEl("lm-row"), tx = mkEl("lm-tx"), bs = mkEl("lm-bs"), body = mkEl("lm-body", (real || m).body || ""); body.style.display = "none";
    const n = document.createElement("b"); n.textContent = `${i + 1}차`; row.appendChild(n);
    tx.appendChild(mkEl("lm-t", when(real ? real.at : m.at)));
    tx.appendChild(mkEl("lm-w", m.old ? (g.auto ? "보낸 배차 문자에서 찾음 (글 기록 없음)" : "글 기록 없음") : [m.to || "받는 곳 안 적음", m.src === "found" ? "보낸 문자에서 찾음" : m.src === "mark" ? (real ? "실제 보낸 문자" : "앱이 만든 글 (실제 보낸 글과 다를 수 있음)") : "", m.n > 1 ? `${m.n}건 묶음` : ""].filter(Boolean).join(" · ")));
    row.appendChild(tx);
    if (m.body) bs.appendChild(mkBtn("글 보기", e => { const on = body.style.display === "none"; body.style.display = on ? "" : "none"; e.target.textContent = on ? "글 접기" : "글 보기"; }, "btn btn-sm"));
    bs.appendChild(mkBtn("미발송", () => {
      if (m.old || m.n < 2) return msgOff(m, id, k);
      bs.textContent = ""; bs.appendChild(mkBtn("이 건만", () => msgOff(m, id, k), "btn btn-sm")); bs.appendChild(mkBtn(`${m.n}건 모두`, () => msgOff(m, null, k), "btn btn-sm"));
    }, "btn btn-sm"));
    row.appendChild(bs); box.appendChild(row); box.appendChild(body);
  });
  g.off.forEach(m => { const row = mkEl("lm-row lm-off"), n = document.createElement("b"); n.textContent = "끔"; row.appendChild(n); const tx = mkEl("lm-tx"); tx.appendChild(mkEl("lm-t", when(m.at).replace(" 발송", ""))); tx.appendChild(mkEl("lm-w", "미발송으로 바꾼 글")); row.appendChild(tx);
    const bs = mkEl("lm-bs"); bs.appendChild(mkBtn("되돌리기", () => msgOff(m, id, k, false), "btn btn-sm")); row.appendChild(bs); box.appendChild(row); });
  const wrap = document.createElement("div"); wrap.appendChild(box);
  if (k === "c") {
    const bs = mkEl("lm-col"); bs.appendChild(mkBtn(g.n ? "💬 완료 글 다시 보내기" : "💬 완료 글 보내기", () => { closeLamp(); openFinMsg(id); }, "btn btn-primary"));
    bs.appendChild(mkBtn("출고완료 취소", () => { closeLamp(); toggleTaskDone(id); })); if (g.n) bs.appendChild(mkEl("lm-w", "취소해도 보낸 글 기록은 남습니다."));
    wrap.appendChild(bs); return lampOpen(`🟢 출고완료 · 완료 글 ${g.n ? `${g.n}건 발송` : "미발송"}`, wrap);
  }
  if (k === "i" && !t.done && g.n) wrap.appendChild(mkBtn("🕒 입차 시각 변경 안내", () => { closeLamp(); openIptNotice(id); }, "btn lm-add"));   // v1.89
  if (!t.done) wrap.appendChild(mkBtn(g.n ? "➕ 추가 문자" : `${MSG_KIND[k][0]} 문자 만들기`, () => { closeLamp(); openKindMsg(id, k, g.n > 0); }, "btn btn-primary lm-add"));
  lampOpen(`${g.n ? "🟢" : "⚪"} ${nm} · ${g.n ? `${g.n}건 발송` : "미발송"}`, wrap);
}
async function msgOff(m, taskId, k, off = true) {
  try { await Store.shipMsgOff(m.old ? null : m.id, m.old ? lampCur && lampCur.id : taskId, k, off); } catch (e) { showToast("바꾸지 못했습니다: " + (e.message || e)); return; }
  const at = lampCur && lampCur.id; closeLamp();
  showToast(off ? "미발송으로 바꿨습니다" : "발송으로 되돌렸습니다", off && !m.old ? { label: "되돌리기", ms: 6000, run: () => { lampCur = { id: at, k }; msgOff(m, taskId, k, false); } } : undefined);
}
function openCarLamp(id) {
  const t = shipTaskById(id); if (!t) return;
  const c = BiseoMsg.carLamp(stepTask(t)), w = document.createElement("div"), list = mkEl("lm-list"); lampCur = { id, k: "car" };
  if (c.manual) list.appendChild(mkEl("lm-w", "차량 정보 없이 확인만 눌러 둔 건입니다."));
  c.cars.forEach((y, i) => { const r = mkEl("lm-row"), n = document.createElement("b"); n.textContent = `${i + 1}호차`; r.appendChild(n); const tx = mkEl("lm-tx"); tx.appendChild(mkEl("lm-t", carPlateTxt(y.c))); tx.appendChild(mkEl("lm-w", [y.c.tons && y.c.tons + "톤", carWho(y.c), y.c.phone].filter(Boolean).join(" · "))); r.appendChild(tx); r.appendChild(mkEl("lm-w", y.ok ? "✅ 확인" : "확인 전")); list.appendChild(r); });
  w.appendChild(list);
  const bs = mkEl("lm-col"), wait = c.cars.filter(y => !y.ok);
  if (wait.length && !t.done) bs.appendChild(mkBtn(wait.length > 1 ? "✅ 모두 맞음" : "✅ 맞음", () => carOkAll(id), "btn btn-primary"));
  if (!wait.length && c.st === "wait" && !t.done) bs.appendChild(mkBtn(`${c.cars.length}대로 끝 (톤수로는 ${c.need}대 필요)`, () => carFinish(id), "btn btn-primary"));
  if (canCarPick(t)) bs.appendChild(mkBtn(c.cars.length ? "차량 수정" : "🚚 차량 연결", () => { closeLamp(); openCarPick(id); }));
  if (c.okN && !t.done) bs.appendChild(mkBtn("확인 취소", () => carSend(id, null, false, false, "배차 확인을 취소했습니다")));
  if (c.manual) bs.appendChild(mkBtn("확인 취소", () => carManual(id, false)));
  w.appendChild(bs);
  lampOpen(c.st === "on" ? "🟢 배차확인 · 확인 완료" : "🟡 배차확인 · 확인 필요", w);
}

// ---- 보낸 기록 남기기: 문자 앱·카톡으로 넘길 때, [발송함]을 누를 때. 창 하나 = 기록 하나(두 번 눌러도 1통) ----
const PEND_KEY = "biseo_msg_pend";
function pendGet() { try { const a = JSON.parse(localStorage.getItem(PEND_KEY) || "[]"); return Array.isArray(a) ? a : []; } catch (e) { return []; } }
function pendSet(a) { try { localStorage.setItem(PEND_KEY, JSON.stringify(a.slice(-20))); } catch (e) {} }
function newSid() { return "w-" + (window.crypto && crypto.randomUUID ? crypto.randomUUID() : Date.now() + "-" + Math.random().toString(36).slice(2, 12)); }
async function msgLogged(src, note) {
  const c = msgCur; if (!c || !c.log) return;
  const sid = c.sid, body = document.getElementById("msg-text").value.replace(/\r/g, ""), to = msgToName();
  const o = { key: sid, kind: c.log.kind, tasks: c.log.tasks.slice(), to, body, src, cars: c.log.cars || [], at: new Date().toISOString() };
  const again = c.sent; c.sent = true;
  if (!again) pendSet([...pendGet().filter(x => x.key !== sid), o]);   // 카톡·문자 앱으로 넘어가며 저장이 끊겨도 돌아와서 다시 보냄
  let id; try { id = await Store.shipMsgAdd(o); } catch (e) { showToast(`${MSG_KIND[o.kind][1]} 발송 기록을 아직 저장하지 못했습니다. 연결되면 다시 저장합니다`); return; }
  pendSet(pendGet().filter(x => x.key !== sid));
  if (!again) showToast(`${note ? note + " · " : ""}${MSG_KIND[o.kind][1]}${o.tasks.length > 1 ? ` ${o.tasks.length}건` : ""} 발송으로 표시했습니다. 안 보냈으면 되돌리세요`, { label: "되돌리기", ms: 9000, run: async () => { try { await Store.shipMsgOff(id, null, o.kind, true); c.sent = false; c.sid = newSid(); showToast("미발송으로 되돌렸습니다"); } catch (e) { showToast("되돌리지 못했습니다. 불을 눌러 [미발송]으로 바꿔 주세요"); } } });
}
let pendBusy = false;
async function pendFlush() {
  if (pendBusy || !CLOUD() || !navigator.onLine) return; pendBusy = true;
  try { for (const o of pendGet()) { if (msgCur && msgCur.sid === o.key) continue; try { await Store.shipMsgAdd(o); } catch (e) { if (!/찾을 수 없|잘못/.test(String(e.message || e))) break; } pendSet(pendGet().filter(x => x.key !== o.key)); } } finally { pendBusy = false; }
}
document.addEventListener("visibilitychange", () => { if (!document.hidden) setTimeout(pendFlush, 1500); });
function msgToName() { const c = msgCur, i = document.getElementById("msg-to-in"); return String(c && c.toEdit ? i.value : (c && c.log && c.log.to) || "").trim().slice(0, 40); }
async function msgMark() { if (!msgCur || !msgCur.log) return; if (msgEmpty()) return; const c = msgCur; await msgUse(false);   /* 다른 곳에서 보낸 것이라 추정값은 확정하지 않음 */ if (msgCur !== c) return; await msgLogged("mark"); if (msgCur === c) closeMsgModal(); }
/** [추가 문자]: 마지막에 보낸 글과 받는 곳을 불러옴. 업무 칸으로 새로 만들 수도 있음 */
function againSetup(t, k, cur) {
  const g = msgLog(t, k), last = [...g.on].reverse().find(m => m.body);
  cur.toEdit = true; cur.nth = g.n + 1;
  const live = last ? approvedTasks.filter(x => !x.done && x.status === "정상" && (shipMsgs[x.id] || []).some(m => m.id === last.id && !m.off)).map(x => x.id) : [];
  cur.pick = last ? { n: g.n, body: last.body, tasks: live.length ? live : [t.id], to: last.to } : null;
  cur.fresh = { tasks: cur.log.tasks.slice(), to: cur.log.to, cars: cur.log.cars };
  cur.key += "|" + cur.nth; cur.keys = [cur.key];
  return last && k !== "i" ? last.body : null;
}
function msgAgainRow() {
  const box = document.getElementById("msg-again"), inp = document.getElementById("msg-to-in"), c = msgCur;
  box.style.display = c && c.toEdit ? "" : "none"; if (!c || !c.toEdit) return;
  const bs = document.getElementById("msg-from"); bs.textContent = "";
  const use = last => { const p = last ? c.pick : c.fresh; c.log.tasks = p.tasks.slice(); inp.value = p.to || ""; document.getElementById("msg-text").value = last ? p.body : c.make(); if (last) c.used = BiseoLearn.usedIn(p.body, learnFor(learnInfo(c).k, learnInfo(c).w)); learnBase(); [...bs.querySelectorAll("button")].forEach((b, i) => b.classList.toggle("btn-primary", (i === 0) === !!last)); };
  if (c.pick && c.log.kind !== "i") { bs.appendChild(mkBtn(`${c.pick.n}차 글`, () => use(true), "btn btn-sm btn-primary")); bs.appendChild(mkBtn("업무 칸으로 새로", () => use(false), "btn btn-sm")); c.log.tasks = c.pick.tasks.slice(); }
  bs.parentElement.style.display = bs.children.length ? "" : "none";
  inp.value = (c.pick && c.log.kind !== "i" ? c.pick.to : c.log.to) || "";
}

// ---- 입차 문자: 확인한 차를 모두 넣고 창에서 고름. 2,000자를 넘으면 차 단위로 여러 통 ----
function ipchaCarsOf(t) {   // 저장된 차 [{key, ok, car}] (시각·날짜는 받은 문자에서)
  const org = orgData.factories || [], x = BiseoMsg.carLamp(stepTask(t));
  if (x.re) return [];
  return x.cars.map(y => {
    let p = null; for (const m of carMsgs || []) { if (p) break; try { p = BiseoMsg.parseCars(m.body, m.date, org).find(c => !c.cancel && c.plate === y.c.plate) || null; } catch (e) {} }
    return { key: BiseoMsg.carKey(y.c), ok: y.ok, car: { gu: [], dong: [], day: "", dowMark: false, night: false, time: null, factory: "", date: "", ...(p || {}), plate: y.c.plate, phone: y.c.phone || (p && p.phone) || "", name: y.c.name || "", others: 0, ...(p && p.date !== iptDay(t) ? { time: null } : {}) } };   // v1.89 같은 차가 날마다 옴: 다른 날 글의 시각은 안 씀
  });
}
function ipchaParts(text) {
  if (text.length <= 1900) return [text];
  const [head, ...bl] = text.split(/\n\n(?=\[|※)/), out = []; let cur = "";
  bl.forEach(b => { if (cur && (head + cur + "\n\n" + b).length > 1900) { out.push(cur); cur = ""; } cur += "\n\n" + b; });
  out.push(cur);
  return out.map((x, i) => `${head} (${i + 1}/${out.length})${x}`);
}
function ipchaRow() {
  if (msgCur && msgCur.fin) return finRow();
  const box = document.getElementById("msg-cars"), c = msgCur; box.textContent = ""; box.style.display = c && c.ip ? "" : "none"; if (!c || !c.ip) return;
  const P = document.getElementById("msg-parts"); 
  const make = () => {
    c.log.cars = c.ip.items.filter(x => x.on).map(x => x.key); c.log.tasks = [...new Set(c.ip.items.filter(x => x.on).map(x => x.task))];
    if (!c.log.tasks.length) c.log.tasks = [c.ip.id];
    c.ip.parts = c.ip.items.some(x => x.on) ? ipchaParts(learnRun(c, c.ip.text(c.ip.items.filter(x => x.on)))) : [""]; c.ip.auto = c.ip.parts.slice();   // 고른 차가 없으면 빈 글(보내기 막힘)
    c.ip.at = 0; show(0);
  };
  const show = i => {
    if (c.ip.edited) c.ip.parts[c.ip.at] = document.getElementById("msg-text").value;
    if (i !== c.ip.at || c.sent) { c.sid = newSid(); c.sent = false; }   // 통마다 기록 하나
    c.ip.at = i; document.getElementById("msg-text").value = c.ip.parts[i] || ""; c.ip.edited = false; learnBase(c.ip.auto ? c.ip.auto[i] || "" : undefined);
    P.textContent = ""; P.style.display = c.ip.parts.length > 1 ? "" : "none";
    if (c.ip.parts.length > 1) { const s = document.createElement("span"); s.textContent = `글이 길어 ${c.ip.parts.length}통으로 나눴습니다. 한 통씩 보내세요`; P.appendChild(s); c.ip.parts.forEach((_, n) => P.appendChild(mkBtn(`${n + 1}통`, () => { c.ip.edited = true; show(n); }, "btn btn-sm" + (n === i ? " btn-primary" : "")))); }
    iptRow();
  };
  const many = new Set(c.ip.items.map(x => x.task)).size > 1;
  c.ip.items.forEach(x => {
    const l = document.createElement("label"), i = document.createElement("input"); i.type = "checkbox"; i.checked = x.on; i.disabled = !x.ok;
    i.addEventListener("change", () => { const was = learnTyped(c); x.on = i.checked; make(); learnKeepText(c, was); }); l.appendChild(i);
    l.appendChild(document.createTextNode(` ${x.no}호차 ${x.key}${many && x.place ? " · " + x.place : ""}${x.ok ? "" : " (확인 전)"}`)); if (!x.ok) l.className = "off"; box.appendChild(l);
  });
  const t = shipTaskById(c.ip.id); if (t && canCarPick(t)) box.appendChild(mkBtn("➕ 차량 추가", () => { c.usedText = false; closeMsgModal(); openCarPick(c.ip.id, "add"); }, "btn btn-sm"));
  if (document.getElementById("msg-saved").style.display === "none") make(); else { c.ip.parts = [document.getElementById("msg-text").value]; c.ip.at = 0; P.style.display = "none"; }
}

// ---- v1.58 출고 완료 글: 출고완료를 누르면 뜸. 한강이앤씨 = 같은 상차일의 완료한 건을 공장별로, 부국건업 = 누른 건 + 차량정보 ----
const finJust = new Set();   // 방금 완료를 눌러 아직 다시 불러오기 전인 업무
function finTask(t) { return { ...msgTaskF(t), checks: t.checks || {}, vendor: t.rawVendor || t.vendor || "" }; }
function openFinMsg(id) {
  const x = shipTaskById(id); if (!x) return;
  const me = finTask(x), kind = BiseoMsg.finKind(me), day = BiseoMsg.loadKey(me).day, org = orgData.factories || [];
  const items = approvedTasks.filter(y => y.id === id || (kind && useShipCard(y) && (() => { const z = finTask(y); return BiseoMsg.finKind(z) === kind && BiseoMsg.loadKey(z).day === day; })()))
    .map(y => { const t = finTask(y), done = y.id === id || y.done || finJust.has(y.id); return { id: y.id, t, done, sent: msgLog(y, "c").n > 0, on: y.id === id || (kind === "han" && done), name: `${BiseoMsg.finProd(t.details.product)} - ${BiseoMsg.finPlace(t.details.dest)}` }; });
  const cur = { fin: { id, kind, items }, log: { kind: "c", tasks: [id], to: kroomName() } }, on = () => items.filter(i => i.on);
  cur.make = () => BiseoMsg.finText(on().map(i => i.t), kind, org).text;
  cur.pick = () => { const o = on(); cur.log.tasks = o.length ? o.map(i => i.id) : [id]; cur.key = "c:" + o.map(i => i.id.slice(0, 8)).sort().join(","); cur.keys = [cur.key]; };
  cur.warn = () => {
    const w = [], o = on(), need = BiseoMsg.finText(o.map(i => i.t), kind, org).need, left = items.filter(i => !i.done), sent = o.filter(i => i.sent).length;
    if (!kind) w.push("한강이앤씨·부국건업이 아니거나 회사 미확인이라 부국건업 양식으로 만들었습니다");
    if (need.length) w.push(`확인할 것: ${need.join(", ")}`);
    if (kind === "han" && left.length) w.push(`아직 출고완료를 안 누른 ${left.length}건은 빠졌습니다`);
    if (sent) w.push(`이미 완료 글을 보낸 ${sent}건이 들어 있습니다. 빼려면 체크를 푸세요`);
    return w.join(" · ");
  };
  cur.pick();
  openMsgModal(`✅ 출고 완료 글${kind === "han" ? " · 한강이앤씨" : kind === "buk" ? " · 부국건업" : ""}`, "카톡방: " + kroomName(), cur.warn(), cur.make(), cur);
}
function finRow() {
  const box = document.getElementById("msg-cars"), c = msgCur; box.textContent = ""; box.style.display = c.fin.items.length > 1 ? "" : "none";
  c.fin.items.forEach(x => {
    const l = document.createElement("label"), i = document.createElement("input"); i.type = "checkbox"; i.checked = x.on; i.disabled = !x.done; if (!x.done) l.className = "off";
    i.addEventListener("change", () => {
      const was = learnTyped(c); x.on = i.checked; c.pick(); if (c.sent) { c.sid = newSid(); c.sent = false; }
      const s = msgEditGet(c.key), w = c.warn(), e = document.getElementById("msg-warn");
      document.getElementById("msg-text").value = s ? s.t : c.make(); e.textContent = w; e.style.display = w ? "" : "none"; msgSavedLine(); learnBase(c.make()); if (!s) learnKeepText(c, was);
    });
    l.appendChild(i); l.appendChild(document.createTextNode(` ${x.name}${x.done ? x.sent ? " (글 보냄)" : "" : " (출고 전)"}`)); box.appendChild(l);
  });
}

// ---- 준이 앱 밖에서 보낸 배차 문자(수집한 보낸 문자)를 배차문자 기록으로 ----
const foundTried = new Set();
/** 업무 1건: 보낸 배차 글 중 아직 기록에 없는 것. 앱에서 넘긴 기록 하나는 그 뒤 30분 안의 보낸 글 하나와 같은 발송으로 봄 */
function foundMsgs(t, sent, log) {
  const raws = (sent || []).filter(m => m.id && Number.isFinite(Date.parse(m.at)) && BiseoMsg.dispatchSent(msgTask(t), [m])).sort((a, b) => Date.parse(a.at) - Date.parse(b.at));
  const used = new Set(); log.filter(m => m.src === "found").forEach(m => used.add(m.key));
  const free = raws.filter(r => !used.has("raw-" + r.id));
  log.filter(m => m.src !== "found").sort((a, b) => Date.parse(a.at) - Date.parse(b.at)).forEach(m => {
    const a = Date.parse(m.at), back = m.src === "mark" ? 12 * 3600000 : 2 * 60000;   // [발송함]은 먼저 보내고 누름
    const i = free.findIndex(r => { const x = Date.parse(r.at); return x >= a - back && x <= a + 30 * 60000; }); if (i >= 0) free.splice(i, 1);
  });
  return free;
}
async function autoStepChecks() {
  if (!CLOUD() || !sentDispatch.length || !navigator.onLine) return;
  const from = addDays(TODAY, -1), by = new Map();
  for (const t of approvedTasks) {
    if (t.done || t.date < from || !useShipCard(t)) continue;
    const c1 = (t.checks || {})["1"], log = (shipMsgs[t.id] || []).filter(m => m.kind === "d");
    if (pendGet().some(o => o.kind === "d" && o.tasks.includes(t.id))) continue;
    let f = []; try { f = foundMsgs(t, sentDispatch, log); } catch (e) {}
    f.forEach(r => { if (c1 && c1.on === false && Date.parse(r.at) <= Date.parse(c1.at)) return;   // 준이 미발송으로 바꾼 뒤엔 그 전 글로 다시 안 켬
      if (foundTried.has(r.id + t.id)) return; foundTried.add(r.id + t.id); if (!by.has(r.id)) by.set(r.id, { r, ids: [] }); by.get(r.id).ids.push(t.id); });
  }
  const to = dispatchTo();
  for (const { r, ids } of [...by.values()].sort((a, b) => Date.parse(a.r.at) - Date.parse(b.r.at)).slice(0, 5)) {
    try { await Store.shipMsgAdd({ key: "raw-" + r.id, kind: "d", tasks: ids, to: (r.to || (to && to.name) || "").slice(0, 40), body: r.body.slice(0, 8000), src: "found", at: r.at }); } catch (e) {}
  }
}
