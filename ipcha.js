/* 준의 업무비서 — v1.89 입차 시각: 따로 온 문자·통화에서 찾아 버튼으로 제안, 보낸 뒤 바뀌면 변경 안내 글 (ship.js 다음에 읽힘)
   앞부분 BiseoIpcha = 화면 없이 시험 가능. 저절로 보내거나 저장하는 것 없음 */
window.BiseoIpcha = (() => {
  const M = () => window.BiseoMsg, S = v => String(v == null ? "" : v).trim(), tel = v => S(v).replace(/\D/g, "").replace(/^82(?=1)/, "0");
  const T = /(오전|새벽|아침|오후|저녁|낮)?\s*(?<![\d:])(\d{1,2})\s*(?:시(?!간)\s*(?:(\d{1,2})\s*분|(반))?|:\s*(\d{2})(?!\d))/g;
  const plateRe = () => { const r = M().PLATE_RE; r.lastIndex = 0; return r; }, hasPlate = s => { const ok = plateRe().test(s); plateRe(); return ok; };
  /** 글 → [{h, mi}] (입차는 낮·저녁이라 오전·오후 말이 없고 1~7시면 오후) */
  function times(s) {
    return [...S(s).replace(/\d{1,2}\s*[\/\-]\s*\d{1,2}(?!\s*시)/g, " ").matchAll(T)].map(m => {
      let h = +m[2]; const ap = m[1] || "", mi = +(m[3] || m[5] || (m[4] ? 30 : 0));
      if (h < 12 && (ap === "오후" || ap === "저녁" || (ap === "낮" && h < 7) || (!ap && h >= 1 && h <= 7))) h += 12; else if (h === 12 && (ap === "오전" || ap === "새벽")) h = 0;
      return h <= 23 && mi <= 59 ? { h, mi } : null;
    }).filter(Boolean);
  }
  const min = t => t.h * 60 + t.mi, label = t => M().hourText(t.h, t.mi) + "경";
  /** 기사 통화 글 → 시각들(많이 말한 순서, 3개까지). "몇 시 입차" 물음 뒤만 봄 */
  function fromCall(body) {
    const cnt = new Map(); let left = 0;
    S(body).split("\n").forEach(l => {
      const ask = /입차|들어(?:가|오)|픽업/.test(l) && /몇\s*시|언제|\d\s*시/.test(l); if (ask) left = 9; if (left <= 0) return; left--;
      const stop = !ask && /파레트|빠렛|송장|다른\s*분|내일|인수자|알겠습니다/.exec(l), part = (stop ? l.slice(0, stop.index) : l).split(/다른\s*분|내일\s*(?:아침|오전)/)[0];
      if (!/도착|하차/.test(part)) times(part).forEach(t => { const k = min(t), o = cnt.get(k) || { t, n: 0, i: cnt.size }; o.n++; cnt.set(k, o); });
      if (stop) left = 0;
    });
    return [...cnt.values()].sort((a, b) => b.n - a.n || a.i - b.i).slice(0, 3).map(x => x.t);
  }
  const ASK = /이후|부탁|해야|되면|하면|가능|\?|？|나요|까요|안내|내일|시키|취소/;
  /** 차량번호 없는 문자·카톡 → { times, word } | null */
  function fromText(body) {
    const s = S(body); if (!s || hasPlate(s)) return null;
    const L = s.length <= 40 ? [s.replace(/\n/g, " ")] : s.split("\n");
    for (const l of L) {
      if (!/입차|들어(?:가|오|온)/.test(l) || ASK.test(l)) continue;
      const ts = times(l); if (ts.length) return { times: ts.slice(-1), word: "" };
      const w = /(오전|오후|바로|지금)\s*(?:중\s*)?입차/.exec(l); if (w) return { times: [], word: /바로|지금/.test(w[1]) ? "바로 입차" : w[1] + " 중" };
    }
    return null;
  }
  const words = s => [...S(s).matchAll(/([가-힣]{2,5}?)(?:특별시|광역시|구|군|시|동)(?![가-힣])/g)].map(m => m[1]).filter(w => !/^(서울|경기|인천)$/.test(w));
  const facNames = (f, org) => { const o = (org || []).find(x => [x.rawName, ...(x.alias || [])].some(n => n && S(f) && (S(f) === n || S(f).includes(n)))); return o ? [o.rawName, ...(o.alias || [])].filter(Boolean) : S(f) ? [S(f)] : []; };
  /** 이 글이 말하는 차들 → { l, sure }. sure = 글에 번호 끝자리·지명·공장이 있어 한 대로 정해졌거나, 물류 차 문자 앞뒤 60분 안의 차가 한 대뿐. cars = 같은 상차일 차 [{plate, phone, factory, dest, at}] */
  function whose(m, cars, org) {
    const txt = S(m.body).replace(/\s+/g, ""), who = S(m.who).replace(/\s+/g, "");
    const near = m.out ? cars : cars.filter(c => Math.abs(Date.parse(c.at) - Date.parse(m.at)) <= 3600000), base = near.length ? near : cars; let hit = false;
    const cut = (l, f) => { const r = l.filter(f); if (r.length) hit = true; return r.length ? r : l; };
    let l = cut(base, c => seek(c.plate) && txt.includes(S(c.plate).slice(-4)));
    l = cut(l, c => words(c.dest).some(w => txt.includes(w)));
    l = cut(l, c => facNames(c.factory, org).some(n => txt.includes(n.replace(/\s+/g, "")) || (m.out && who.includes(n.replace(/\s+/g, "")))));
    return { l, sure: l.length === 1 && (hit || (!m.out && near.length > 0)) };
  }
  /** 한 차의 입차 시각 후보 [{t, text, src, at, sure, quote, room}] 최근 먼저. msgs = [{body, at, date, src, out, who, tel, jj}] */
  function find(car, cars, msgs, day, org) {
    const out = [], add = (m, t, word, sure, src) => { const text = t ? label(t) : word; if (!out.some(x => x.text === text && x.sure === sure)) out.push({ t, text, src, at: m.at, sure, room: !!(m.out && m.src === "kakao"), quote: S(m.body).replace(/\s+/g, " ").slice(0, 60) }); };
    [...msgs].filter(m => m.date === day).sort((a, b) => Date.parse(b.at) - Date.parse(a.at)).forEach(m => {
      if (m.src === "call") { if (tel(car.phone) && tel(m.tel) === tel(car.phone)) fromCall(m.body).forEach((t, i, a) => add(m, t, "", a.length === 1, "통화")); return; }
      const r = fromText(m.body), src = m.src === "kakao" ? "카톡" : "문자";
      if (r) { if (m.out ? /전진물류/.test(m.who) : !m.jj) return; const { l, sure } = whose(m, cars, org); if (l.some(c => c.plate === car.plate)) { r.times.forEach(t => add(m, t, "", sure, (m.out ? "보낸 " : "") + src)); if (r.word) add(m, null, r.word, sure, src); } return; }
      if (!m.out && seek(car.plate) && S(m.body).replace(/\s+/g, "").includes(car.plate)) { const p = M().parseCars(m.body, m.date, org).find(c => !c.cancel && c.plate === car.plate); if (p && p.time) add(m, { h: p.time.h, mi: p.time.mi }, "", true, "차 " + src); const x = /상차일시\s*[:：]\s*(?:\d{1,2}\s*[-\/.]\s*\d{1,2})?\s*(\d{1,2}:\d{2})/.exec(m.body); if (x) times(x[1]).forEach(t => add(m, t, "", false, "배차표 상차일시")); }
    });
    return out;
  }
  const blocks = s => S(s).split(/\n\s*\n/);
  // 2.11.2 손으로 아무렇게 적은 번호(예: "12", "미정")는 다른 글자에 우연히 걸리지 않게: 끝 4자리 숫자일 때만 글에서 찾고, 아니면 차량번호 줄이 똑같을 때만
  const seek = p => /\d{4}$/.test(S(p));
  function has(s, p) { return !!p && (S(s).split("\n").some(l => { const x = l.replace(/\s+/g, ""); return x === "■차량번호:" + p || x === "#" + p || x.startsWith("#" + p + "("); }) || (seek(p) && S(s).replace(/\s+/g, "").includes(p))); }
  /** 글에서 그 차의 "■ 입차" 줄만 바꿈 */
  function put(text, plate, v) { return String(text).split(/(\n[ \t]*\n)/).map(b => has(b, plate) ? b.replace(/^(\s*■\s*입차\s*:).*$/m, (_, h) => `${h} ${v}`) : b).join(""); }
  function lineOf(text, plate) { const b = blocks(text).find(x => has(x, plate) && /■\s*입차\s*:/.test(x)), m = b && /■\s*입차\s*:\s*(.+)/.exec(b); return m ? m[1].trim() : ""; }
  /** 이 차로 이미 알린 입차 시각(가장 최근). sent = [{body, at}] 입차 안내·변경 안내 글 */
  function told(plate, sent) {
    let best = null;
    (sent || []).forEach(m => {
      let v = lineOf(m.body, plate); if (!v && has(m.body, plate)) { const x = /(?:→\s*)?([^\n→#]+?)\s*입차\s*예정/.exec(S(m.body).slice(S(m.body).indexOf("\n") + 1)); v = x ? x[1].trim() : ""; }
      if (!v || /확인 필요/.test(v)) return; const at = Date.parse(m.at); if (!best || at > best.ms) best = { ms: at, at: m.at, text: v, t: times(v).slice(-1)[0] || null };
    });
    return best;
  }
  /** 알린 뒤 바뀐 시각 → { from, to } | null. 그 차로 확실한 것만, 20분 이상 다를 때, 이미 카톡으로 알렸으면 null */
  function change(was, cands, msgs, day) {
    if (!was || !was.t) return null;
    const to = cands.find(c => c.sure && c.t && !c.room && c.src !== "배차표 상차일시" && Date.parse(c.at) > was.ms); if (!to || Math.abs(min(to.t) - min(was.t)) < 20) return null;
    const said = msgs.some(m => m.out && m.src === "kakao" && m.date === day && Date.parse(m.at) >= Date.parse(to.at) && /입차/.test(m.body) && times(m.body).some(t => min(t) === min(to.t)));
    return said ? null : { from: was, to };
  }
  /** 변경 안내 글(준이 12/28에 쓴 모양). o = { day, today, lab, plate, route, from, to: {t, text} } */
  function notice(o) {
    const f = o.from && o.from.t, t = o.to.t, d = f && t ? min(t) - min(f) : 0, dt = o.day === o.today ? "금일" : `${+o.day.slice(5, 7)}/${+o.day.slice(8, 10)}`;
    return [`# ${dt} ${o.lab ? o.lab + " " : ""}차량 입차가 ${d > 0 ? "늦어집니다" : d < 0 ? "빨라집니다" : "변경되었습니다"}.`, `# ${o.plate}${o.route ? ` (${o.route})` : ""}`,
      `# ${o.from && o.from.text ? o.from.text + " → " : ""}${o.to.text} 입차 예정입니다.`, d > 0 ? "# 양해 부탁드립니다." : "# 확인 부탁드립니다."].join("\n");
  }
  return { times, fromCall, fromText, whose, find, put, lineOf, told, change, notice, label, tel };
})();

// ================= 화면 =================
let timeMsgs = []; const IPT_OFF = "biseo_ipcha_chg_off";
function iptOff() { try { const a = JSON.parse(localStorage.getItem(IPT_OFF) || "[]"); return Array.isArray(a) ? a : []; } catch (e) { return []; } }
function iptDay(t) { return BiseoMsg.loadKey(msgTask(t)).day || t.date; }
/** 같은 상차일의 붙은 차 모두 */
function iptCars(day) {
  return approvedTasks.filter(x => shipTask(x) && x.status === "정상" && iptDay(x) === day).flatMap(x => BiseoMsg.carLamp(stepTask(x)).cars.filter(y => y.c.plate).map(y => ({ plate: y.c.plate, phone: y.c.phone || "", at: y.c.msg_at || (timeMsgs.find(m => !m.out && m.body.replace(/\s+/g, "").includes(y.c.plate)) || {}).at || "", factory: (x.rawDetails || {}).factory || "", dest: (x.rawDetails || {}).dest || "", task: x.id })));
}
function iptFind(t, car) { const day = iptDay(t); return BiseoIpcha.find(car, iptCars(day), timeMsgs, day, orgData.factories || []); }
function iptTold(t, plate) { return BiseoIpcha.told(plate, [...(shipMsgs[t.id] || []).filter(m => m.kind === "i" && !m.off), ...timeMsgs.filter(m => m.out && m.src === "kakao" && m.date === iptDay(t))]); }
function iptChanges(t) {
  if (t.done) return []; const day = iptDay(t), off = iptOff();
  return BiseoMsg.carLamp(stepTask(t)).cars.filter(y => y.ok && y.c.plate).map(y => { const c = BiseoIpcha.change(iptTold(t, y.c.plate), iptFind(t, y.c), timeMsgs, day); return c && { ...c, plate: y.c.plate, key: `${y.c.plate}|${c.to.at}` }; }).filter(c => c && !off.includes(c.key));
}
/** 카드의 "입차 시각 변경" 줄 */
function iptCard(t) {
  let l = []; try { l = iptChanges(t); } catch (e) { console.error("ipcha", e); }
  return l.map(c => `<div class="ipt-chg"><b>🕒 입차 시각 변경</b> <span>${escText(c.plate)} ${escText(c.from.text)} → ${escText(c.to.text)}</span> <small>${escText(c.to.src)} ${kstParts(c.to.at).hm}</small><div class="cb-b"><button class="btn btn-sm btn-primary" type="button" onclick="openIptNotice(${idArg(t.id)}, '${escText(c.plate)}')">변경 안내 글</button><button class="btn btn-sm" type="button" onclick="iptHide('${escText(c.key)}')">표시 안 함</button></div></div>`).join("");
}
function iptHide(k) { try { localStorage.setItem(IPT_OFF, JSON.stringify([...iptOff(), k].slice(-60))); } catch (e) {} renderCalendar(); }
/** 후보 버튼 + 직접 고르는 칸. on(v = {t, text}) */
function iptButtons(row, cands, cur, on, extra) {
  cands.slice(0, 6).forEach(c => { const b = mkBtn(`${c.text} · ${c.src} ${c.at ? kstParts(c.at).hm : ""}${c.sure || !c.at ? "" : c.src === "통화" || /배차표/.test(c.src) ? "" : " (어느 차인지 확인)"}`.trim(), () => on(c), "btn btn-sm" + (cur === c.text ? " btn-primary" : "")); b.title = c.quote || ""; row.appendChild(b); });
  if (extra) row.appendChild(mkBtn(`${extra.text} · 의뢰한 상차시간`, () => on(extra), "btn btn-sm" + (cur === extra.text ? " btn-primary" : "")));
  const i = document.createElement("input"); i.type = "time"; i.className = "input ipt-in"; i.setAttribute("aria-label", "입차 시각 직접 입력");
  row.appendChild(i); row.appendChild(mkBtn("적용", () => { const m = /^(\d\d):(\d\d)$/.exec(i.value); if (!m) { showToast("시각을 골라 주세요"); return; } const t = { h: +m[1], mi: +m[2] }; on({ t, text: BiseoIpcha.label(t) }); }, "btn btn-sm"));
}
/** 입차 문자 창의 시각 칸(차마다). 글이 새로 만들어질 때마다 다시 그림 */
function iptRow() {
  const box = document.getElementById("msg-times"), c = msgCur; if (!box) return; box.textContent = ""; box.style.display = "none"; if (!c) return;
  if (c.iv) return iptNoticeRow(box, c); if (!c.ip) return;
  const ta = document.getElementById("msg-text"), on = c.ip.items.filter(x => x.on && x.car.plate && ta.value.replace(/\s+/g, "").includes(x.car.plate)); if (!on.length) return;
  on.forEach(x => {
    const t = shipTaskById(x.task); if (!t) return; const cur = BiseoIpcha.lineOf(ta.value, x.car.plate), r = mkEl("fill-q"), fl = BiseoMsg.factoryLabel((t.rawDetails || {}).factory, orgData.factories || []);
    const lt = BiseoMsg.loadTimeFor(fl.names, fillSent(), iptDay(t)), lt1 = lt ? BiseoIpcha.times(lt)[0] : null, cands = iptFind(t, { ...x.car, phone: x.car.phone });
    r.appendChild(mkEl("fill-l", `${on.length > 1 ? x.car.plate + " " : ""}입차 시각${/확인 필요/.test(cur) || !cur ? " (확인 필요)" : " : " + cur}`));
    iptButtons(r, cands, cur, v => {
      const was = c.ip.auto ? c.ip.auto[c.ip.at] || "" : c.base, next = BiseoIpcha.put(ta.value, x.car.plate, v.text), nb = BiseoIpcha.put(was, x.car.plate, v.text);
      if (next === ta.value && cur !== v.text) { showToast("글에 '■ 입차' 줄이 없어 바꾸지 못했습니다"); return; }
      x.car.timeTxt = v.text; const typed = ta.value !== c.base; ta.value = next; if (c.ip.auto) c.ip.auto[c.ip.at] = nb; if (typed) c.ip.edited = true; else c.ip.parts[c.ip.at] = next;
      c.base = nb; if (c.sent) { c.sid = newSid(); c.sent = false; } learnRow(); iptRow();
    }, lt1 ? { t: lt1, text: BiseoIpcha.label(lt1) } : null);
    box.appendChild(r); box.style.display = "";
  });
}
// ---- 변경 안내 글 ----
function openIptNotice(id, plate) {
  const t = shipTaskById(id); if (!t) return; const cars = BiseoMsg.carLamp(stepTask(t)).cars.filter(y => y.ok && y.c.plate), y = cars.find(z => z.c.plate === plate) || cars[0]; if (!y) { showToast("확인한 차가 없습니다"); return; }
  const p = y.c.plate, was = iptTold(t, p), ch = iptChanges(t).find(c => c.plate === p), m = msgTaskF(t), k = BiseoMsg.loadKey(m), fl = BiseoMsg.factoryLabel(k.factory, orgData.factories || []);
  const iv = { id, plate: p, cars, from: was, to: ch ? ch.to : { t: null, text: "(확인 필요)" }, cands: iptFind(t, y.c).filter(c => !was || c.text !== was.text) }, day = iptDay(t);
  const area = BiseoMsg.areaText((m.details || {}).dest), route = [fl.short, area].filter(x => x && !/확인 필요/.test(x)).join(" → ");
  const make = () => BiseoIpcha.notice({ day, today: TODAY, lab: k.mode || "", plate: p, route, from: iv.from, to: iv.to });
  openMsgModal("🕒 입차 시각 변경 안내", "카톡방: " + kroomName(), was ? `먼저 알린 시각은 ${was.text}입니다. 새 시각을 확인한 뒤 보내세요` : "먼저 보낸 입차 시각을 찾지 못했습니다. 새 시각만 적습니다",
    make(), { key: `iv:${id}:${p}:${was ? was.at : ""}`, keys: [`iv:${id}:${p}:${was ? was.at : ""}`], make, iv, log: { kind: "i", tasks: [id], to: kroomName(), cars: [BiseoMsg.carKey(y.c)] } });
}
function iptNoticeRow(box, c) {
  const v = c.iv; box.style.display = "";
  if (v.cars.length > 1) { const r = mkEl("fill-q"); r.appendChild(mkEl("fill-l", "차량")); v.cars.forEach(y => r.appendChild(mkBtn(y.c.plate, () => { closeMsgModal(); openIptNotice(v.id, y.c.plate); }, "btn btn-sm" + (y.c.plate === v.plate ? " btn-primary" : "")))); box.appendChild(r); }
  const r = mkEl("fill-q"); r.appendChild(mkEl("fill-l", "새 입차 시각")); iptButtons(r, v.cands.filter(x => x.t), v.to.text, x => { v.to = x; document.getElementById("msg-text").value = c.make(); if (c.sent) { c.sid = newSid(); c.sent = false; } learnBase(); iptRow(); }); box.appendChild(r);
}
