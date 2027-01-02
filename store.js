// 비서 앱 클라우드 저장소 (v1.4: AI 대화 실제 연결)
// - 로그인(이메일 6자리 코드), 불러오기, 실시간 동기화, 서버 함수 호출
// - 오프라인: 마지막 내용을 기기에 저장해 두고 보기만 가능
(function () {
  const CFG = window.BISEO_CONFIG || {};
  const CACHE_KEY = "biseo_cache_v1";
  const enabled = !!(CFG.supabaseUrl && CFG.anonKey && window.supabase);
  let mySettings = null, sb = null, user = null, channel = null, online = navigator.onLine, lastSync = null;
  let reloadTimer = null;
  const CATS_ALL = ["출고", "원료입고", "액상입고", "지대입고", "생산", "배차", "기타"];   // v1.11 업무 종류 / v1.19 배차
  // v1.19 준이 직접 넣은 종류도 받음(DB cat_ok와 같은 규칙)
  const catOk = c => typeof c === "string" && c.length > 0 && c === c.trim() && Array.from(c).length <= 10 && !/[\u0000-\u001f\u007f<>"'&`\u3131-\u318E]/.test(c);

  function esc(s) {
    return String(s == null ? "" : s).replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  }
  function day(v) { return v ? String(v).slice(0, 10) : ""; }
  // ---------- v1.24 승인 카드 머리줄: 어디서 / 종류 / 회사 - 사람 (서버 personOf와 같은 규칙, 같은 시험 표) ----------
  const P_TITLES = "대표이사|본부장|대표|사장|회장|부장|차장|과장|팀장|실장|이사|기사|소장|상무|전무|주임|대리|반장|담당자|담당";
  const P_TITLE_ANY = new RegExp(`(${P_TITLES})`);
  const P_GENERIC = /^(카카오톡|카카오|나|미확인|알\s*수\s*없음|unknown|모름)$/i;
  const P_FILE = /\.(xlsx?|pdf|jpe?g|png|hwp|docx?|zip)\b/i;
  const P_PHONE = /(?:\+?82[-\s]?)?0\d{1,2}[-\s.]?\d{3,4}[-\s.]?\d{4}/g;
  function pNames(org, aliases) {   // 서버 vendorNames의 찾을 글자·바른 이름(사람 떼기용이라 둘 다 씀)
    const out = []; const str = x => typeof x === "string" ? x.trim() : "";
    const o = org && typeof org === "object" ? org : {};
    [].concat(Array.isArray(o.companies) ? o.companies : [], Array.isArray(o.factories) ? o.factories : []).forEach(c => {
      const n = str(c && (c.rawName || c.name)); if (!n) return; out.push(n);
      (Array.isArray(c.alias) ? c.alias : []).forEach(a => { if (str(a)) out.push(str(a)); });
    });
    (Array.isArray(aliases) ? aliases : []).forEach(a => { if (a && a.kind === "거래처") { if (str(a.alias)) out.push(str(a.alias)); if (str(a.canonical)) out.push(str(a.canonical)); } });
    return out;
  }
  function dropHead(t, key) {
    const k = Array.from(String(key).replace(/\s+/g, "")); if (k.length < 2) return null;
    const a = Array.from(t); let i = 0, j = 0, diff = 0;
    while (i < a.length && j < k.length) {
      if (/\s/.test(a[i])) { i++; continue; }
      if (a[i] !== k[j]) { diff++; if (diff > (k.length >= 3 ? 1 : 0)) return null; }
      i++; j++;
    }
    if (j < k.length) return null;
    if (diff && a[0] !== k[0]) return null;
    return a.slice(i).join("").trim();
  }
  function personOf(sender, names, vendor) {
    const s0 = String(sender == null ? "" : sender).replace(/[\u0000-\u001f\u007f\u200b-\u200f\u202a-\u202e\u2066-\u2069\ufeff]/g, "").trim();
    if (!s0) return null;
    const noPhone = s0.replace(/\(\s*\+?[\d\s-]{7,}\s*\)/g, " ").replace(P_PHONE, " ").replace(/\s+/g, " ").trim();
    if (!noPhone || !/[^\d\s+().#*-]/.test(noPhone)) { const d = s0.replace(/\D/g, "").slice(-4); return d ? "번호 끝 " + d : null; }
    if (P_FILE.test(noPhone) || /_.*_/.test(noPhone)) return null;
    let t = noPhone.replace(/\s+-\s+.*$/, "").replace(/\([^()]*\)/g, " ").replace(/[가-힣]{2}\d{2,3}[가-힣]\d{4}/g, " ").replace(/\S*\d\S*/g, " ").replace(/\s+/g, " ").trim();
    const keys = (names || []).concat([vendor || ""]).map(k => String(k).trim()).filter(k => k && k !== "미확인" && !P_TITLE_ANY.test(k))
      .sort((a, b) => Array.from(b).length - Array.from(a).length);
    for (let round = 0; round < 2; round++) {
      let cut = false;
      for (const k of keys) { const r = dropHead(t, k); if (r != null && r !== t) { t = r; cut = true; break; } }
      if (!cut) break;
    }
    t = t.replace(new RegExp(`(${P_TITLES})\\s*님`, "g"), "$1").replace(/님$/, "").replace(/^[\s·,\-:/]+|[\s·,\-:/]+$/g, "").trim();
    let m = t.match(new RegExp(`^(${P_TITLES})\\s*([가-힣]{2,4})$`));
    if (m) t = `${m[2]} ${m[1]}`;
    else if ((m = t.match(new RegExp(`^([가-힣]{1,4}?)\\s*(${P_TITLES})$`)))) t = `${m[1]} ${m[2]}`;
    else if ((m = t.match(new RegExp(`^(${P_TITLES})\\s+([가-힣]{2,4})\\s*$`)))) t = `${m[2]} ${m[1]}`;
    if (!t || P_GENERIC.test(t) || !/[가-힣A-Za-z]/.test(t)) return null;
    return Array.from(t).slice(0, 20).join("");
  }
  function pickSender(ms) {
    const inc = ms.filter(m => m && !m.outgoing && m.sender).sort((a, b) => String(a.sent_at || "") <= String(b.sent_at || "") ? -1 : 1);
    if (!inc.length) return { sender: null, outgoing: ms.filter(Boolean).length > 0 };
    const cnt = {}; inc.forEach(m => { cnt[m.sender] = (cnt[m.sender] || 0) + 1; });
    let best = inc[0].sender, bn = 0; inc.forEach(m => { if (cnt[m.sender] > bn) { best = m.sender; bn = cnt[m.sender]; } });
    return { sender: best, outgoing: false };
  }
  // 원문 글 머리 "[통화 이름 12-19 10:00]" "[카톡 방 · 이름 12-19 10:00]" "[문자 ****1234 …]"에서 보낸 이름(원문 메시지가 목록에 없을 때)
  function senderFromOrigin(text) {
    const m = String(text || "").match(/^\s*\[(통화|카톡|문자)\s+([^\]\n]*?)\s+\d{2}-\d{2}\s+\d{2}:\d{2}\]/);
    if (!m) return null;
    if (m[1] === "문자") { if (/^내가 보냄/.test(m[2])) return null; const d = m[2].replace(/\D/g, "").slice(-4); return /^\*/.test(m[2]) || d.length === 4 ? (d ? "번호 끝 " + d : null) : m[2].trim() || null; }
    if (m[1] === "카톡") { const i = m[2].lastIndexOf(" · "); return i >= 0 ? m[2].slice(i + 3) : m[2]; }
    return m[2];
  }
  const CAT_SHOW = { 원료입고: "원료 입고", 액상입고: "액상 입고", 지대입고: "지대 입고" };
  function catShow(c) { return c ? (CAT_SHOW[c] || c) : "종류 미정"; }
  // ---------- v3.20 내가 보낸 글은 누구에게·어느 방에 썼는지(서버 peerShow·sentTo와 같음) ----------
  function smsName(v) {   // 저장된 이름, 번호만이면 "번호 끝 1234", 화면 글자면 ""
    const s = String(v == null ? "" : v).replace(/[\u2066-\u2069\u200e\u200f\u202a-\u202e]/g, "").replace(/\s+/g, " ").trim(); if (SENT_JUNK.test(s) || s === "미확인") return "";
    const n = s.replace(/\s*\(?\+?[\d][\d\s-]{6,}\)?\s*$/, "").trim(), d = (n || s).replace(/\D/g, "");
    return !n || d.length >= 7 ? "번호 끝 " + (d.slice(-4) || "없음") : n.slice(0, 40);
  }
  const cutP = (x, n) => { const a = Array.from(x); return a.length > n ? a.slice(0, n - 1).join("") + "…" : x; };
  const peerCo = (flat, cos) => [...new Set(cos.map(x => String(x).replace(/\s+/g, "")))].filter(x => x.length >= 2 && !P_TITLE_ANY.test(x)).sort((a, b) => b.length - a.length).find(x => flat.startsWith(x) && flat.length > x.length && /^[가-힣A-Za-z]/.test(flat.slice(x.length))) || "";
  function peerShow(sender, cos) {
    const p = smsName(sender); if (!p || p === "나") return "";
    const t = p.replace(/\s+-\s+.*$/, "").trim(), flat = t.replace(/\s+/g, ""), k = peerCo(flat, cos || []); if (!k) return cutP(t, 24);
    let i = 0, j = 0; while (j < k.length) { if (!/\s/.test(t[i])) j++; i++; }   // 회사 이름이 끝난 자리
    return cutP(k + " " + t.slice(i).trim(), 24);
  }
  function peerCos(org, senders) {
    const o = org && typeof org === "object" ? org : {}, out = [], add = x => { if (typeof x === "string" && x.trim()) out.push(x.trim()); };
    [].concat(Array.isArray(o.companies) ? o.companies : [], Array.isArray(o.factories) ? o.factories : []).forEach(c => { add(c && (c.rawName || c.name)); (c && Array.isArray(c.alias) ? c.alias : []).forEach(add); });
    (Array.isArray(senders) ? senders : []).forEach(r => add(String((r && r.vendor) || "").replace(/[<>\s]+$/, "")));
    return out;
  }
  /** ms = [{source, sender, room, outgoing}], main = {뺄 사람: 적을 사람}(같은 글을 둘에게 보낼 때). 내가 보낸 글이 아니면 "" */
  function sentTo(ms, cos, main) {
    const mine = (ms || []).filter(m => m && m.outgoing && m.source !== "call"), mk = main && typeof main === "object" ? main : {}; if (!mine.length) return "";
    const pk = m => smsName(m.sender).replace(/\s+/g, "");
    const rooms = [...new Set(mine.filter(m => m.source === "kakao").map(m => cutP(String(m.room || (m.sender === "나" ? "" : m.sender) || "").replace(/[\s\u0000-\u001f]+/g, " ").trim().replace(/\s*\d+\s*명$/, ""), 24)))];
    const sms = mine.filter(m => m.source !== "kakao"), have = new Set(sms.map(pk));
    const names = [...new Set(sms.filter(m => !(mk[pk(m)] && have.has(mk[pk(m)]))).map(m => peerShow(m.sender, cos)))].filter(Boolean);
    const a = sms.length ? `내가 보냄 → ${names.length > 2 ? `${names[0]} 외 ${names.length - 1}명` : names.join(", ") || "받는 사람 모름"}` : "";
    const b = rooms.length ? `내가 씀 · ${rooms.filter(Boolean).map(r => /방$/.test(r) ? r : r + " 방").join(", ") || "방 이름 모름"}` : "";
    return [a, b].filter(Boolean).join(" / ");
  }
  function sentFromOrigin(text) { const m = /^\s*\[(문자|카톡)\s+([^\]\n]*?)\s+\d{2}-\d{2}\s+\d{2}:\d{2}\]\s*나:/.exec(String(text || "")); return !m ? "" : m[1] === "카톡" ? sentTo([{ source: "kakao", room: m[2], outgoing: true }], [], {}) : /^내가 보냄/.test(m[2]) ? m[2] : "내가 보냄 → 받는 사람 모름"; }   // 원문 메시지가 목록에 없을 때
  window.BiseoPerson = { personOf, pickSender, senderFromOrigin, pNames, catShow, peerShow, peerCos, sentTo, sentFromOrigin };
  // ---- v1.29 출고 발주 확인·배차 문자 (AI 안 씀, 업무 칸 값만. 글자 그대로 = 화면엔 textarea.value로만) ----
  const MSG_DOW = ["일", "월", "화", "수", "목", "금", "토"];
  const SEOUL_GU = ["강남구", "강동구", "강북구", "관악구", "광진구", "구로구", "금천구", "노원구", "도봉구", "동대문구", "동작구", "마포구", "서대문구", "서초구", "성동구", "성북구", "송파구", "양천구", "영등포구", "용산구", "은평구", "종로구", "중랑구"];
  const GANGSEO = /마곡|방화|등촌|화곡|가양|염창|발산|공항대로|양천로|개화|허준로|강서로/;   // 부산 강서구와 헷갈리지 않는 서울 강서구 동·길 이름
  const NEED = "(확인 필요)";
  // v1.85 준이 문자에서 고쳐 알려 준 제품별 사실 {제품열쇠: 값} — lid 뚜껑색 / use 용도 / pal 한 빠렛 [1포 kg, 포 수]
  let FACT = { lid: {}, use: {}, pal: {} };
  function setFacts(f) { FACT = { lid: {}, use: {}, pal: {}, ...(f || {}) }; }
  /** 제품 이름 열쇠: 수량·괄호·몰탈·벽체/바닥 말을 뺀 이름("리파인(벽체용) 18톤" → "리파인") */
  function prodKey(x) {
    return String(x || "").replace(/\([^()]*\)/g, " ").replace(/\d+(?:\.\d+)?\s*(?:톤|말|세트|파레트|파렛트|팔레트|빠레트|빠렛|PLT|포|개).*$/i, " ").replace(/몰탈|모르타르|(?:벽체|바닥|충진형)용?|(?:백|황|청|회|녹|적)색\s*뚜껑?/g, " ")
      .replace(/브이(?=\s*[쉴실])/g, "V").replace(/실드/g, "쉴드").replace(/(^|\s)[벽바](?=\s|$)/g, " ").replace(/[^0-9A-Za-z가-힣]/g, "").toUpperCase().slice(0, 40);
  }
  function ymd(y, m, d) { return `${y}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`; }
  function dateObj(s) { const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(s || "")); return m ? new Date(Date.UTC(+m[1], +m[2] - 1, +m[3])) : null; }
  function addDays(s, n) { const d = dateObj(s); if (!d) return ""; d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); }
  function md(s) { const d = dateObj(s); return d ? `${d.getUTCMonth() + 1}/${d.getUTCDate()}(${MSG_DOW[d.getUTCDay()]})` : ""; }
  function dowOf(s) { const d = dateObj(s); return d ? MSG_DOW[d.getUTCDay()] : ""; }
  /** 도착일시 칸 읽기 → {date:'YYYY-MM-DD'|'' , h:0~23|null, mi:0~59} (base = 업무 날짜) */
  function parseArrive(arrive, base) {
    const s = String(arrive || "");
    const bd = dateObj(base);
    let date = "";
    const dm = /(\d{1,2})\s*\/\s*(\d{1,2})/.exec(s) || /(\d{1,2})\s*월\s*(\d{1,2})\s*일/.exec(s);
    if (dm && +dm[1] >= 1 && +dm[1] <= 12 && +dm[2] >= 1 && +dm[2] <= 31) {
      const by = bd ? bd.getUTCFullYear() : new Date().getFullYear();
      let best = "", gap = Infinity;
      [by - 1, by, by + 1].forEach(y => { const c = ymd(y, +dm[1], +dm[2]); const cd = dateObj(c); if (!cd || cd.getUTCDate() !== +dm[2]) return; const g = bd ? Math.abs(cd - bd) : (y === by ? 0 : 1); if (g < gap) { gap = g; best = c; } });
      date = best;
    } else if (/^\d{4}-\d{2}-\d{2}$/.test(String(base || ""))) date = base;
    const rest = dm ? s.replace(dm[0], " ") : s;
    let h = null, mi = 0;
    const hm = /(\d{1,2}):(\d{2})/.exec(rest);
    const km = /(오전|오후|새벽|아침|낮|저녁|밤)?\s*(\d{1,2})\s*시(?:\s*(\d{1,2})\s*분|\s*(반))?/.exec(rest);
    if (km) {
      h = +km[2]; mi = km[3] ? +km[3] : km[4] ? 30 : 0;
      const ap = km[1] || "";
      if ((ap === "오후" || ap === "저녁" || ap === "밤") && h < 12) h += 12;
      if ((ap === "오전" || ap === "새벽" || ap === "아침") && h === 12) h = 0;
    } else if (hm) { h = +hm[1]; mi = +hm[2]; }
    if (h !== null && (h > 23 || mi > 59)) { h = null; mi = 0; }
    return { date, h, mi };
  }
  function hourText(h, mi) {
    const t = h < 12 ? `오전 ${h}시` : h === 12 ? "낮 12시" : `오후 ${h - 12}시`;
    return t + (mi ? ` ${mi}분` : "");
  }
  function placeText(dest) {
    let s = String(dest || "").trim();
    if (!s) return NEED;
    const i = s.indexOf(", ");
    if (i > 0 && /공사|현장|보수/.test(s.slice(i + 2))) s = s.slice(0, i).trim();
    const first = s.split(/\s+/)[0];
    if (SEOUL_GU.includes(first) || (first === "강서구" && GANGSEO.test(s))) s = "서울 " + s;
    return s;
  }
  function tonsOf(t) { const m = /(\d+(?:\.\d+)?)\s*톤/.exec(String(t || "")); return m ? +m[1] : null; }
  /** v1.77.1 한 빠렛 = [1포 kg, 포 수]. 충진형 1.6톤 / 퍼티·바탕조정재 1.2톤 / 몰탈 1.5톤. 모르는 제품은 null(안 셈) */
  function bagUnit(s) {
    s = String(s || "");
    return /충진형/.test(s) ? [20, 80] : /퍼티|PUTTY|바탕조정/i.test(s) ? [20, 60]
      : /몰탈|모르타르|메디콘|(?:V|브이)[\s-]*[쉴실]드|콘[쉴실]드|레아|RHEA|슈브|벽체|바닥|\((?:벽|바)\)|리파인|세라핀|리코씰|WJ-?M30|NED|UHC|ARS-?M|HSD|HI-?DURA|JJCON|(?<![A-Za-z])(?:DH|ILK)(?![A-Za-z])/i.test(s) ? [25, 60] : FACT.pal[prodKey(s)] || null;
  }
  function palletsOf(product, tons) {   // 딱 떨어질 때만. '몰탈' 글자가 없어도 아는 제품이면 셈
    const u = bagUnit(facItems(product).find(x => /\d\s*톤/.test(x))); if (!u || tons === null || u[0] * u[1] !== 1500) return null;   // 충진형·퍼티는 확인·입차 글에 전처럼 안 붙임
    const k = tons * 1000 / (u[0] * u[1]); return Math.abs(k - Math.round(k)) < 1e-9 && k > 0 ? Math.round(k) : null;
  }
  /** v1.77.1 배차 글 빠렛 줄(준이 보낸 글 모양): "17개(1.5톤씩)" · "11개(1.5톤 10개 + 1톤 1개)" · "3개(벽 2개 / 바닥 1개)" · "몰탈 17개(1.5톤씩) / 액상 3말(60kg)" */
  function palletLine(product) {
    const dry = [], wet = [];
    for (const x of facItems(product)) {
      const out = x.replace(/\([^()]*\)/g, " "), qs = [...out.matchAll(/(\d+(?:\.\d+)?)\s*(톤|말|세트)/g)];
      if (qs.length !== 1) return NEED;   // 수량이 없거나 한 줄에 둘 이상이면 안 지어냄
      const n = +qs[0][1], w = qs[0][2];
      if (w !== "톤") { wet.push(`${w === "말" ? "액상" : "사각"} ${n}${w}(${n * 20}kg)`); continue; }
      const em = /(\d+)\s*(?:파레트|파렛트|팔레트|빠레트|빠렛|PLT|P(?![A-Za-z]))/i.exec(x) || /(?:파레트|파렛트|팔레트|빠레트|빠렛)\s*(\d+)\s*개/.exec(x), ex = em ? +em[1] : null, u = bagUnit(x);
      const bags = u ? n * 1000 / u[0] : 0, k = Math.round(bags);
      if (!u || Math.abs(bags - k) > 1e-6) { if (!ex) return NEED; dry.push({ x, c: ex, t: `${ex}개` }); continue; }
      const p = Math.floor(k / u[1]), r = k % u[1], more = p ? r > 2 : r > 0, c = p + (more ? 1 : 0), per = u[0] * u[1] / 1000;   // 남는 1~2포는 안 셈
      if (!c || (ex !== null && ex !== c)) return NEED;   // 글에 적힌 수와 계산이 다르면 준이 확인
      dry.push({ x, c, t: !p ? `1개(${r}포)` : more ? `${c}개(${per}톤 ${p}개 + ${+(r * u[0] / 1000).toFixed(3)}톤 1개)` : `${c}개(${per}톤씩)` });
    }
    if (!dry.length) return wet.join(" / ") || NEED;
    const use = x => (/바닥|\(바\)/.test(x) ? "바닥" : /벽/.test(x) ? "벽" : ""), us = dry.map(d => use(d.x));
    const nm = d => d.x.replace(/\([^()]*\)/g, " ").replace(/\d+(?:\.\d+)?\s*톤.*$/, "").replace(/몰탈|모르타르/g, "").replace(/\s+/g, " ").trim();
    const names = us.every(Boolean) && new Set(us).size === dry.length ? us : dry.map(nm);
    const t = dry.length === 1 ? dry[0].t : `${dry.reduce((a, d) => a + d.c, 0)}개(${dry.map((d, i) => `${names[i]} ${d.c}개`).join(" / ")})`;
    return wet.length ? [`몰탈 ${t}`, ...wet].join(" / ") : t;
  }
  function invoiceTons(note) { const m = /송장\s*(?:표기)?\s*:?\s*(\d+(?:\.\d+)?)\s*톤/.exec(String(note || "")); return m ? +m[1] : null; }
  function receiverText(d) {
    const r = String(d.receiver || "").trim(), p = String(d.phone || "").trim();
    if (!r && !p) return NEED;
    const name = r ? (/님$/.test(r) ? r : r + "님") : "";
    return [name, p].filter(Boolean).join(" ");
  }
  /** 공장 칸(예 "공주") → "빌드켐(공주)" 모양. org = [{rawName, alias:[...]}] */
  function factoryLabel(f, org) {
    f = String(f || "").trim(); if (!f) return { label: NEED, short: "", names: [] };
    const o = (org || []).find(x => x && (x.rawName === f || (x.alias || []).includes(f)));
    if (!o) return { label: f, short: f, names: [f] };
    const a = (o.alias || [])[0];
    return { label: a ? `${a}(${o.rawName})` : o.rawName, short: a || o.rawName, names: [o.rawName, ...(o.alias || [])] };
  }
  /** 보낸 문자들에서 "상차지 : X" 다음 "상차시간 : Y" 짝 (sent = [{body, at}] 최근 먼저). day = 상차일(토요일은 토요일 글, 평일은 평일 글 먼저) */
  function loadTimeFor(names, sent, day) {
    if (!names || !names.length) return "";
    const sat = day ? dowOf(day) === "토" : null; let any = "";
    for (const m of sent || []) {
      const lines = String(m.body || "").split(/\r?\n/), hd = /\d{1,2}\s*\/\s*\d{1,2}\s*\(([일월화수목금토])\)/.exec(lines.find(l => l.trim()) || "");
      for (let i = 0; i < lines.length; i++) {
        const a = /^[\s*\-•]*상차지\s*:\s*(.+)$/.exec(lines[i]); if (!a) continue;
        if (!names.some(n => n && a[1].includes(n))) continue;
        for (let j = i + 1; j < Math.min(lines.length, i + 4); j++) {
          const b = /^[\s*\-•]*상차시간\s*:\s*(.+)$/.exec(lines[j]); if (!b || /확인/.test(b[1])) continue;
          if (sat === null || (hd && (hd[1] === "토") === sat)) return b[1].trim();
          any = any || b[1].trim();
        }
      }
    }
    return any;
  }
  /** 업무 참조에 적힌 상차 시각: "12/29(화) 오후 5시 이전 상차" · "상차 12/23 오후 5시 이전" → "오후 5시 이전" */
  function noteLoadTime(note) {
    const T = "(?:오전|오후)\\s*\\d{1,2}\\s*시(?:\\s*\\d{1,2}\\s*분|\\s*반)?(?:\\s*(?:이전|이후|전|까지))?", s = String(note || "");
    const m = new RegExp("(" + T + ")\\s*(?:에\\s*)?상차").exec(s) || new RegExp("상차\\s*(?:시간)?\\s*:?\\s*(?:\\d{1,2}\\s*/\\s*\\d{1,2}\\s*(?:\\([일월화수목금토]\\))?\\s*)?(" + T + ")").exec(s);
    return m ? m[1].replace(/\s+/g, " ").trim() : "";
  }
  /** 출고 발주 확인 글. t = {date, details} */
  function confirmText(t) {
    const d = t.details || {};
    const a = parseArrive(d.arrive, t.date);
    let when;
    if (!d.arrive && !t.date) when = NEED;
    else if (!a.date) when = String(d.arrive) + " 도착";
    else when = `${md(a.date)} ${a.h === null ? NEED : hourText(a.h, a.mi)} 도착`;
    const tons = tonsOf(d.product), inv = invoiceTons(d.note);
    let prod = d.product ? String(d.product).trim() : NEED;
    const lines = ["[출고 발주 확인]", "", `- 납품일시 : ${when}`, `- 납품장소 : ${placeText(d.dest)}`];
    if (inv !== null) {
      const k1 = palletsOf(d.product, tons), k2 = palletsOf(d.product, inv);
      if (k1 !== null && !/파레트|PLT|빠렛/i.test(prod)) prod = prod.replace(/(\d+(?:\.\d+)?\s*톤)/, `$1(${k1}파레트)`);
      lines.push(`- 제품 : ${prod}`, `- 송장 표기 : ${inv}톤${k2 !== null ? `(${k2}파레트)` : ""}`);
    } else lines.push(`- 제품 : ${prod}`);
    lines.push(`- 인수자 : ${receiverText(d)}`);
    return lines.join("\n");
  }
  /** v1.30.1 야상·당착: 도착 시각 있으면 시각(12시 전 = 야상), 없으면 업무 글의 '야상'/'당착' 말, 그래도 없으면 "" (준이 고름) */
  function modeWord(t) {
    const d = t.details || {};
    const s = [d.arrive, d.note, d.product, t.content].map(x => String(x || "")).join(" ");
    const y = /야상/.test(s), c = /당착|당일\s*(?:도착|하차|착)|바로\s*하차/.test(s);
    return y && !c ? "야상" : c && !y ? "당착" : "";
  }
  // v3.15 쉬는 날: 토·일 + 공휴일(음력은 폰의 달력 계산) + 대체공휴일. 임시공휴일·선거일은 모름
  const SUN_OFF = { "01-01": 0, "03-01": 1, "05-01": 1, "05-05": 1, "06-06": 0, "07-17": 1, "08-15": 1, "10-03": 1, "10-09": 1, "12-25": 1 };   // 1 = 토·일과 겹치면 대체공휴일
  let lunFmt; const offMemo = new Map();
  function lunar(s) { try { lunFmt = lunFmt || new Intl.DateTimeFormat("en-u-ca-dangi", { month: "numeric", day: "numeric", timeZone: "UTC" }); const m = /(\d+)\/(\d+)/.exec(lunFmt.format(dateObj(s))); return m ? `${+m[1]}/${+m[2]}` : ""; } catch (e) { return ""; } }
  /** 공휴일이면 0(대체 없음)·1(토·일이면 대체)·2(일요일이면 대체), 아니면 null */
  function holiday(s) {
    const a = SUN_OFF[s.slice(5)], l = lunar(s);
    if (["1/1", "1/2", "8/14", "8/15", "8/16"].includes(l) || lunar(addDays(s, 1)) === "1/1") return 2;
    return l === "4/8" ? 1 : a === undefined ? null : a;
  }
  function isOff(s) {
    if (!dateObj(s)) return false; if (/[토일]/.test(dowOf(s))) return true; if (offMemo.has(s)) return offMemo.get(s);
    let v = holiday(s) !== null;
    for (let x = addDays(s, -1), i = 0; !v && i < 9; i++, x = addDays(x, -1)) { const w = dowOf(x), h = holiday(x); if (h === null && !/[토일]/.test(w)) break; if (h && (w === "일" || (h === 1 && w === "토"))) v = true; }
    offMemo.set(s, v); return v;
  }
  /** 배차 묶음 키: 상차일·공장·야상/당착. force = 시각·말이 없을 때 준이 고른 "야상"|"당착" */
  function loadKey(t, force) {
    const d = t.details || {};
    const a = parseArrive(d.arrive, t.date);
    const base = a.date || t.date || "";
    let mode, how;
    if (a.h !== null) { mode = a.h < 12 ? "야상" : "당착"; how = "time"; }
    else if ((mode = modeWord(t))) how = "word";
    else if ((force = force || t.modePick) === "야상" || force === "당착") { mode = force; how = "pick"; }
    else { mode = ""; how = ""; }
    const night = mode === "야상";
    // 시각 있는 야상 = 도착일(없으면 업무 날짜) 전날 상차(v1.29 그대로). 말·고름 야상: 도착 날짜가 글에 있으면 그 전날, 없으면 업무 날짜 = 상차일
    const hasDate = !!d.arrive && /(\d{1,2})\s*\/\s*(\d{1,2})|\d{1,2}\s*월\s*\d{1,2}\s*일/.test(String(d.arrive));
    let day = base, arr = base;
    if (night) { if (how === "time" || hasDate) day = addDays(base, -1); else arr = addDays(base, 1); }
    // v1.54 월요일 아침 도착인데 업무(출고) 날짜가 금·토면 그날 상차. v3.15 사이가 모두 쉬는 날(공휴일 낀 연휴 포함)이면 7일까지
    if (night && hasDate && t.date && t.date < day && t.date >= addDays(arr, -7)) {
      let gap = true; for (let x = addDays(t.date, 1); x < arr; x = addDays(x, 1)) if (!isOff(x)) gap = false;
      if (gap) day = t.date;
    }
    return { day, factory: String(d.factory || "").trim(), night, mode, how, arr, a };
  }
  /** 배차 글. ts = 같은 묶음 업무들, today = 'YYYY-MM-DD', org, sent */
  function dispatchText(ts, today, org, sent, extra, force) {
    force = force || ts[0].modePick;
    const k0 = loadKey(ts[0], force);
    const fl = factoryLabel(k0.factory, org);
    const mw = k0.mode || "(야상/당착 확인)";
    const tag = (extra ? "추가" : "") + mw;
    const n = ts.length;
    const nts = [...new Set(ts.map(t => noteLoadTime((t.details || {}).note)).filter(Boolean))];
    const ltime = (nts.length === 1 ? nts[0] : "") || loadTimeFor(fl.names, sent, k0.day) || NEED;
    const tagH = (extra ? "추가 " : "") + mw + " ";
    const out = [`* ${md(k0.day) || NEED} ${fl.label} ${tagH}${n}건`, "", `- 상차지 : ${fl.label}`, `- 상차시간 : ${ltime}`];
    ts.forEach((t, i) => {
      const d = t.details || {}, k = loadKey(t, force);
      const inv = invoiceTons(d.note);
      const dd = dateObj(k.arr);
      const when = !k.arr ? NEED : `${dd.getUTCDate()}일(${dowOf(k.arr)}) ${k.a.h === null ? NEED : hourText(k.a.h, k.a.mi)} 도착`;
      out.push("", "-------------", "", `(${tag}${i + 1})`, `- 하차지 : ${placeText(d.dest)}`, `- 하차시간 : ${when}`, `- 제품 : ${d.product ? String(d.product).trim() : NEED}`,
        `- 빠렛 : ${palletLine(d.product)}`);
      if (inv !== null) out.push(`- 참조 : 송장 표기 ${inv}톤`);
    });
    // 당착은 '금일' 안 붙임(준 실제 글 "# 주양상사 당착 1건 배차 부탁드립니다.")
    const when = k0.day && k0.day === today ? (k0.mode === "당착" ? "" : "금일") : k0.day && k0.day === addDays(today, 1) ? "내일" : k0.day ? dowOf(k0.day) + "요일" : "";
    out.push("", `# ${fl.short || NEED} ${when ? when + " " : ""}${tagH}${n}건 배차 부탁드립니다.`);
    return out.join("\n");
  }
  /** 누른 업무와 같은 묶음(상차일·공장·야상) 진행 중 출고 업무, 도착 시각→거래처 순, 최대 6건(누른 업무는 항상 포함) */
  function dispatchGroup(t, all) {
    const k = loadKey(t);
    if (!k.factory) return [t];
    const same = (all || []).filter(x => x.id !== t.id && !x.done && x.status === "정상" && x.isShip).filter(x => { const kx = loadKey(x); return kx.day === k.day && kx.factory === k.factory && kx.mode === k.mode; });
    const list = [t, ...same];
    const mins = x => { const a = loadKey(x).a; return a.h === null ? 9999 : a.h * 60 + a.mi; };
    list.sort((a, b) => (loadKey(a).arr || "").localeCompare(loadKey(b).arr || "") || mins(a) - mins(b) || String(a.vendor || "").localeCompare(String(b.vendor || "")));
    const top = list.slice(0, 6);
    if (!top.includes(t)) { top.pop(); top.unshift(t); }
    return top;
  }
  // ---- v1.30 입차 문자(차량 정보 글 → 출고 업무 맞추기 → 준 형식) ----
  const PLATE_RE = /(?:(?<![가-힣])(?:서울|부산|대구|인천|광주|대전|울산|세종|경기|강원|충북|충남|전북|전남|경북|경남|제주)\s?\d{2,3}\s?[가-힣]\s?\d{4}|(?<![\d가-힣])\d{2,3}\s?[가-힣]\s?\d{4})(?!\d)/g;
  const PHONE_RE = /01[016789][\s.\-]?\d{3,4}[\s.\-]?\d{4}(?!\d)/g;
  const DOW_CH = { 일: 0, 월: 1, 화: 2, 수: 3, 목: 4, 금: 5, 토: 6 };
  function phoneFmt(p) { const d = String(p || "").replace(/\D/g, ""); return d.length === 11 ? `${d.slice(0, 3)}-${d.slice(3, 7)}-${d.slice(7)}` : d.length === 10 ? `${d.slice(0, 3)}-${d.slice(3, 6)}-${d.slice(6)}` : d; }
  function plateNorm(p) { return String(p || "").replace(/\s+/g, ""); }
  // v1.42 짧게 쓴 배차 문자 읽기(서버 index.ts와 같은 규칙)
  const seoulGu = "강남|강동|강북|강서|관악|광진|구로|금천|노원|도봉|동대문|동작|마포|서대문|서초|성동|성북|송파|양천|영등포|용산|은평|종로|중랑";
  /** '구' 없이 쓴 서울 구: "동대문낼착" → 동대문구 (뒤가 끝·기호·낼/내일/당착/착/행/도착일 때만) */
  function bareGu(s) {
    const re = new RegExp(`(?<![가-힣])(${seoulGu})(?=$|[^가-힣]|낼|내일|당일?\\s*착|착|행|도착|야상|[월화수목금토일]\\s*착)`, "g");
    return [...new Set([...String(s || "").matchAll(re)].map((x) => x[1] + "구"))];
  }
  /** 숫자로 쓴 착 날짜: "12월 24일착", "12/24착", "24일 도착" → 날짜. 쓰였는데 문자 날짜 -2~+30일 밖이면 "" · 안 쓰였으면 null */
  function dateArr(s, date) {
    const t = String(s || "");
    const lab = /하차\s*(?:일시|일자|날짜|일)\s*[:：]?\s*(?:\d{4}\s*[-.\/년]\s*)?(\d{1,2})\s*[-.\/월]\s*(\d{1,2})(?!\d)/.exec(t);   // v1.84 "하차일시 : 12-29 06:30"
    const a = lab || /(?<!\d)(\d{1,2})\s*(?:월|\/)\s*(\d{1,2})\s*일?\s*(?:\([월화수목금토일]\)\s*)?(?:도\s*)?착/.exec(t);
    const b = a ? null : /(?<!\d)(\d{1,2})\s*일\s*(?:\([월화수목금토일]\)\s*)?(?:도\s*)?착/.exec(t);
    if (!a && !b) return null;
    const base = Date.parse(date + "T00:00:00Z"); if (!Number.isFinite(base)) return "";
    const d0 = new Date(base), y = d0.getUTCFullYear(), m0 = d0.getUTCMonth();
    const tries = a ? [[y, +a[1] - 1, +a[2]], [y + 1, +a[1] - 1, +a[2]]] : [[y, m0, +b[1]], [y, m0 + 1, +b[1]]];
    for (const [yy, mm, dd] of tries) {
      const x = Date.UTC(yy, mm, dd), diff = (x - base) / 86400000;
      if (new Date(x).getUTCDate() === dd && diff >= -2 && diff <= 30) return new Date(x).toISOString().slice(0, 10);
    }
    return "";
  }
  /** 띄어 쓴 기사 이름: "김 가나" → "김가나"(흔한 성만) */
  function joinName(s) {
    return String(s || "").replace(/(?<![가-힣])([김이박최정강조윤장임한오서신권황안송류유전홍고문양손배백허남심노하곽성차주우구민진지엄채원천방공현함변염여추도소석선설마길연위표명기반왕금옥육인맹제모])[ \t]+([가-힣]{2})(?![가-힣])/g, (m, a, b) => (NAME_STOP.test(b) || /(구|군|시|동|읍|착|톤)$/.test(b) ? m : a + b));
  }
  /** 차량이 바뀌었다는 문자(어느 업무인지는 따로 적혀 있어야 자동 연결) */
  function isCarChange(s) { return /(?:차량|차)\s*(?:변경|교체|바뀌|바꼈|바꿨)|대배차/.test(String(s || "")); }
  /** 공장 줄임말: 별칭이 4글자 이상이면 앞 2글자도("주양상사" → "주양"), 앞뒤가 한글이 아닐 때 */
  function facShort(text, n) {
    const c = Array.from(String(n || "")); if (c.length < 4 || !/^[가-힣]{2}/.test(String(n))) return false;
    return new RegExp(`(?<![가-힣])${c.slice(0, 2).join("")}(?![가-힣])`).test(text);
  }
  /** 공장 단서: org = [{rawName, alias}] → 글에 이름·별칭(2자 이상)이 있으면 그 공장 rawName */
  function factoryHint(text, org) {
    const hits = (org || []).filter(o => o && [o.rawName, ...(o.alias || [])].some(n => n && String(n).length >= 2 && (String(text).includes(n) || facShort(String(text), String(n)))));
    return hits.length === 1 ? hits[0].rawName : "";
  }
  function factoryWords(org) { return new Set((org || []).flatMap(o => [o.rawName, ...(o.alias || [])]).filter(Boolean).map(String)); }
  /** 글 하나 → 차량들. body = 글, date = 글 날짜 'YYYY-MM-DD' */
  // v1.34 붙여 쓴 지명 띄우기: "광진구중곡동" → "광진구 중곡동"(서버 dpSpacePlaces와 같음)
  function spacePlaces(s) { return String(s || "").replace(/([가-힣]{1,4}(?:구|군|시))(?=[가-힣]{1,4}(?:동|읍|면|리)(?![가-힣]))/g, "$1 "); }
  /** v1.98.1 "착"이 안 붙은 날짜 말("31일 강서구", "12/31", "내일 입차") → 날짜들. 못 읽는 날짜는 ""(서버 dpDayHints와 같음) */
  function dayHints(s, date) {
    const t = String(s || ""), base = Date.parse(date + "T00:00:00Z"); if (!Number.isFinite(base)) return [];
    const y = new Date(base).getUTCFullYear(), m0 = new Date(base).getUTCMonth(), out = [];
    const put = tries => {
      for (const [yy, mm, dd] of tries) { const x = Date.UTC(yy, mm, dd), diff = (x - base) / 86400000; if (new Date(x).getUTCDate() === dd && diff >= -2 && diff <= 30) { out.push(new Date(x).toISOString().slice(0, 10)); return; } }
      out.push("");
    };
    const rest = t.replace(/(?<![\d\/-])(\d{1,2})(?:\s*월\s*(\d{1,2})\s*일|\/(\d{1,2})(?![\d\/])|-(\d{2})(?![\d-]))(?!\s*(?:시|톤|파|빠|p|개|말|포|대))/gi, (all, a, b, c, d) => {
      const mm = +a, dd = +(b ?? c ?? d); if (mm < 1 || mm > 12 || dd < 1 || dd > 31 || (d && a.length < 2)) return all;
      put([[y, mm - 1, dd], [y + 1, mm - 1, dd]]); return " ";
    });
    for (const m of rest.matchAll(/(?<!\d)(\d{1,2})\s*일(?!\s*간)/g)) if (+m[1] >= 1 && +m[1] <= 31) put([[y, m0, +m[1]], [y, m0 + 1, +m[1]]]);
    if (/오늘|금일/.test(rest)) out.push(date);
    if (/내일|명일|(?<![가-힣])낼/.test(rest)) out.push(addDays(date, 1));
    if (/모레/.test(rest)) out.push(addDays(date, 2));
    for (const m of rest.matchAll(/([월화수목금토일])요일/g)) out.push(addDays(date, (DOW_CH[m[1]] - new Date(base).getUTCDay() + 7) % 7));
    return [...new Set(out)];
  }
  /** 착 날짜를 못 정했을 때만 단서를 붙임(착 날짜가 적혔는데 못 읽었으면 [""] = 자동으로 안 맞춤) */
  function hintOf(s, dArr, day, date) {
    if (day) return {};
    const h = dArr === "" ? [""] : dayHints(s, date);
    return h.length ? { hint: h } : {};
  }
  function parseCars(body, date, org) {
    const text = String(body || "").replace(/\r/g, "");
    PLATE_RE.lastIndex = 0;   // v1.33 matchAll은 lastIndex를 이어받음(앞의 .test()가 남긴 위치부터 찾아 차량번호를 놓치던 문제)
    const plates = [...text.matchAll(PLATE_RE)];
    if (!plates.length) return [];
    const fWords = factoryWords(org);
    const hint = factoryHint(text, org);
    const cuts = [];
    plates.forEach((m, i) => {
      const end = m.index + m[0].length;
      const nextStart = i + 1 < plates.length ? plates[i + 1].index : text.length;
      PHONE_RE.lastIndex = end; const ph = PHONE_RE.exec(text);
      let cut = ph && ph.index < nextStart ? ph.index + ph[0].length : end;
      const nl = text.indexOf("\n", cut); cut = i + 1 < plates.length ? (nl >= 0 && nl < nextStart ? nl : Math.max(cut, Math.min(nextStart, cut))) : text.length;
      cuts.push(cut);
    });
    return plates.map((m, i) => {
      const seg = text.slice(i ? cuts[i - 1] : 0, cuts[i]);
      const rest = seg.replace(PLATE_RE, " ").replace(PHONE_RE, " ").replace(/(낼|내일|당일?|[일월화수목금토])\s*(요일)?\s*착/g, " $&");
      PHONE_RE.lastIndex = 0; const phs = [...seg.matchAll(PHONE_RE)];
      const arrowSide = (() => { const l = /하차지\s*[:：]\s*([^\n]+)/.exec(rest); if (l) return l[1]; const a = rest.split(/→|->|ㅡ>|=>/); return a.length > 1 ? a[a.length - 1] : rest; })();
      const places = s => [...spacePlaces(s).matchAll(/([가-힣]{1,5}(?:구|군|시|동|읍))(?![가-힣])/g)].map(x => x[1])
        .filter(w => !fWords.has(w) && !/^(충남|충북|경남|경북|전남|전북|서울|경기|인천|당진시|공주시|합덕읍|상차|하차|입차|배차|기사|차주)/.test(w) && !/[0-9]/.test(w) && w.length >= 2);
      let pl = places(arrowSide); if (!pl.length) pl = places(rest); if (!pl.length) pl = bareGu(arrowSide); if (!pl.length) pl = bareGu(rest);
      if (pl.length && !pl.some(w => /(구|군|시)$/.test(w))) pl = [...bareGu(arrowSide), ...pl];   // v1.84 "서울 관악 봉천동" = 관악구 봉천동
      const gu = pl.filter(w => /(구|군|시)$/.test(w)), dong = pl.filter(w => /(동|읍)$/.test(w));
      const dArr = dateArr(rest, date);   // v1.42 숫자 날짜 먼저("24일착"을 일요일로 읽지 않게)
      const dm = dArr === null ? /(낼|내일|당일?|일|월|화|수|목|금|토)\s*(?:요일)?\s*착/.exec(rest) : null;
      let day = dArr || "";
      if (dm) { const k = dm[1]; day = k === "낼" || k === "내일" ? addDays(date, 1) : /^당/.test(k) ? date : (() => { const d0 = dateObj(date); if (!d0) return ""; let n = (DOW_CH[k] - d0.getUTCDay() + 7) % 7; if (n === 0) n = 7; return addDays(date, n); })(); }
      const night = /야상/.test(rest);
      // 입차 시각: "오전·새벽·아침"이 붙으면 그대로, "오후"면 +12, 아무것도 없고 1~7시면 오후로 봄(입차는 낮·저녁)
      const tm = /(오전|새벽|아침|오후|저녁|낮)?\s*(\d{1,2})\s*시(?:\s*(\d{1,2})\s*분|\s*(반))?(?:\s*[~\-]\s*(\d{1,2})\s*시)?\s*(?:경|쯤|입차|까지)?/.exec(rest.replace(/\d{1,2}\s*[\/\-]\s*\d{1,2}/g, " "));
      let time = null;
      if (tm) {
        const ap = tm[1] || ""; let h = +tm[2], h2 = tm[5] ? +tm[5] : null; const mi = tm[3] ? +tm[3] : tm[4] ? 30 : 0;
        const pm = x => (ap === "오후" || ap === "저녁" || (ap === "낮" && x < 12) || (!ap && x >= 1 && x <= 7)) && x < 12 ? x + 12 : x;
        h = pm(h); if (h2 !== null) h2 = pm(h2);
        if (h <= 23 && mi <= 59) time = { h, mi, h2: h2 !== null && h2 <= 23 ? h2 : null };
      }
      const dowMark = !!dm && /^[일월화수목금토]$/.test(dm[1]);
      // v1.33 기사 이름: 차량번호 뒤 ~ 전화(없으면 줄 끝) 사이 한글 2~4자(곳·말 제외)
      const aEnd = m.index + m[0].length, nextP = i + 1 < plates.length ? plates[i + 1].index : text.length;
      PHONE_RE.lastIndex = aEnd; const ph2 = PHONE_RE.exec(text); PHONE_RE.lastIndex = 0;
      const nl2 = text.indexOf("\n", aEnd);
      const aStop = Math.min(nextP, ph2 && ph2.index < nextP ? ph2.index : nextP, nl2 >= 0 && !(ph2 && ph2.index < nextP) ? nl2 : nextP);
      const name = carName(text.slice(aEnd, aStop), fWords) || labelName(seg, fWords);
      // v1.33 대배차: 이 차 뒤 ~ 다음 차 앞에 '빠지/취소/안 되'가 있으면 이 차는 빠짐(다음 차가 하차지·날짜 이어받음)
      const cancel = i + 1 < plates.length && CANCEL_RE.test(text.slice(aEnd, nextP));
      const tn = CAR_TONS_RE.exec(rest);   // v1.33.1 이 차에 실을 톤(표시용, '25톤카고' 같은 차 크기 빼고)
      return { plate: plateNorm(m[0]), phone: phs.length ? phoneFmt(phs[0][0]) : "", gu, dong, day, dowMark, night, time, factory: factoryHint(seg, org) || hint, date, name, cancel, tons: tn ? tn[1] : "", ...hintOf(rest, dArr, day, date) };
    }).map((c, i, a) => {
      if (i && a[i - 1].cancel) { const p = a[i - 1]; if (!c.gu.length && !c.dong.length) { c.gu = p.gu; c.dong = p.dong; } if (!c.day) { c.day = p.day; c.dowMark = p.dowMark; } if (!c.factory) c.factory = p.factory; if (!c.time) c.time = p.time; c.night = c.night || p.night; }
      if (i && !c.day && !c.hint && a[i - 1].day) { c.day = a[i - 1].day; c.dowMark = a[i - 1].dowMark; }   // v1.42 같은 문자 뒤 차 = 앞 차 날짜
      if (i && !c.day && !c.hint && a[i - 1].hint) c.hint = a[i - 1].hint;   // v1.98.1
      return c;
    });
  }
  // v1.33 기사 이름·취소 말
  const CANCEL_RE = /빠지|빠짐|빠져|취소|안\s*되|안돼|못\s*가/;
  const CAR_TONS_RE = /(\d{1,2}(?:\.\d)?)\s*톤(?!\s*(?:카고|윙|탑|트럭|차|추레라))/;
  // v1.33.2 업무 하나에 붙일 차 대수(서버 dpCarsWanted와 같음): 제품 칸 '숫자+톤' 줄 수와 ceil(합계/27) 중 큰 값, 1~4
  function carsWanted(product) {
    const ts = [...String(product || "").matchAll(/(\d+(?:\.\d+)?)\s*톤(?!\s*(?:카고|윙|탑|트럭|차|추레라))/g)].map(x => +x[1]).filter(x => x > 0 && x < 500);
    if (!ts.length) return 1;
    return Math.min(CAR_MAX, Math.max(1, Math.min(4, ts.length), Math.ceil(ts.reduce((a, b) => a + b, 0) / 27)));
  }
  const CAR_MAX = 30;   // v1.56 업무 하나에 붙일 수 있는 차(DB 048과 같음)
  /** v1.56 꼭 필요한 대수 = 합계 톤 ÷ 27 올림(줄이 여러 개여도 한 차에 실리면 1). 확인 불의 분모 (서버 dpCarNeed와 같음) */
  function carNeed(product) {
    const ts = [...String(product || "").matchAll(/(\d+(?:\.\d+)?)\s*톤(?!\s*(?:카고|윙|탑|트럭|차|추레라))/g)].map(x => +x[1]).filter(x => x > 0 && x < 500);
    return ts.length ? Math.min(CAR_MAX, Math.max(1, Math.ceil(ts.reduce((a, b) => a + b, 0) / 27))) : 1;
  }
  function carKey(c) { return c && c.plate ? String(c.plate) : c && c.driver ? "기사:" + c.driver : ""; }
  /** v1.56 차마다 확인했는지 (서버 dpCarOks·DB disp_cars와 같음). v=2면 차의 ok_at만, 옛 값은 준이 붙였거나 준이 ②를 누른 뒤 그대로면 확인된 것 */
  function carOks(d, checks) {
    if (!d || !["완료", "재확인"].includes(d.state)) return [];
    const cs = (Array.isArray(d.cars) && d.cars.length ? d.cars : [d]).filter(c => carKey(c));
    if (+d.v === 2) return cs.map(c => ({ c, ok: !!c.ok_at && d.state === "완료" }));
    const k2 = checks && checks["2"], old = d.state === "완료" && (d.by === "준" || !!(k2 && k2.on === true && k2.by !== "auto" && String(k2.at || "") >= String(d.set_at || "")));
    return cs.map(c => ({ c, ok: old }));
  }
  /** 배차확인 불: st = ""(차 없음) | "wait" | "on". total = 필요한 대수와 붙은 대수 중 큰 값, finish = 준이 '이 대수로 끝' */
  function carLamp(t) {
    const d = t && t.dispatch && typeof t.dispatch === "object" ? t.dispatch : null, ck = (t && t.checks) || {}, k2 = ck["2"];
    const cs = carOks(d, ck), okN = cs.filter(x => x.ok).length, need = carNeed((t && t.details || {}).product), total = Math.max(need, cs.length);
    const re = !!d && d.state === "재확인";
    const finish = !!cs.length && !!k2 && k2.on === true && Array.isArray(k2.cars) && k2.cars.slice().sort().join("|") === cs.map(x => carKey(x.c)).sort().join("|");
    const manual = !cs.length && !re && !!k2 && k2.on === true && !Array.isArray(k2.cars);   // 차 정보 없이 준이 확인을 누른 옛 값
    const st = re ? "" : manual ? "on" : !cs.length ? "" : okN === cs.length && (okN >= total || finish) ? "on" : "wait";
    return { st, re, manual, finish, okN, need, total, cars: cs };
  }
  // v1.33.2 출고 제품 칸 → 업무 나눌 줄(서버 dpShipLines와 같음). 톤 줄 2~4개이고 합계가 차 1대(27톤)를 넘을 때만, 아니면 []
  const SHIP_TON_RE = /\d+(?:\.\d+)?\s*톤(?!\s*(?:카고|윙|탑|트럭|차|추레라))/;
  function shipLines(product) {
    const s = String(product || "").replace(/\r/g, "").trim();
    if (!s || s.length > 400) return [];
    const tok = s.split(/(\s*(?:,|\/|\+|·|\n|\s및\s)\s*)/);
    const segs = [];
    for (let i = 0; i < tok.length; i += 2) {
      const t = tok[i] || "", sep = i ? tok[i - 1] : "";
      if (!segs.length) segs.push(t);
      else if (SHIP_TON_RE.test(t) && SHIP_TON_RE.test(segs[segs.length - 1])) segs.push(t);
      else segs[segs.length - 1] += sep + t;   // 톤 없는 조각 = 앞 조각에(첫 조각이 톤 없으면 다음 조각과 합침)
    }
    const out = segs.map(x => x.replace(/[\s,/+·]+$/, "").trim()).filter(Boolean);
    if (out.length < 2 || out.length > 4 || !out.every(x => SHIP_TON_RE.test(x))) return [];
    const total = out.reduce((a, x) => a + parseFloat(SHIP_TON_RE.exec(x)[0]), 0);
    if (!(total > 27)) return [];   // 차 1대에 다 실리면 안 나눔
    const name = out[0].replace(/\d.*$/, "").replace(/[\s,/+·]+$/, "").trim();
    return out.map(x => (/^\d/.test(x) && name ? `${name} ${x}` : x).slice(0, 200));
  }
  const NAME_STOP = /^(카고|윙바디|윙|탑차|냉동|추레라|트레일러|기사님?|사장님?|차주|대배차로?|빠지고요?|입차|상차|하차|야상|당착|낼착|내일|오늘|오전|오후|저녁|새벽|아침|배차|차량|연락처|번호|대기|충남|충북|경남|경북|전남|전북|서울|경기|인천|강원|제주|부산|대구|광주|대전|울산|세종|이용|감사|부탁|확인)$/;
  function carName(s, fWords) {
    const ws = joinName(s).match(/(?<![가-힣])[가-힣]{2,4}(?![가-힣])/g) || [];
    return ws.find(w => !NAME_STOP.test(w) && !/(구|군|시|동|읍|착|톤)$/.test(w) && !(fWords && fWords.has(w))) || "";
  }
  /** v1.69.1 "[차주정보] 홍길동 / 010…"처럼 이름이 차량번호 앞에 표시와 함께 적힌 모양(서버 dpLabelName과 같음) */
  function labelName(s, fWords) {
    const m = /(?:차주|기사)\s*(?:님|명|성함|이름|정보)*\s*(?:공유)?\s*[\]:：]\s*([가-힣][가-힣 ]{1,5}?)\s*(?=[\/,\n\d(]|$)/.exec(s);
    return m ? carName(m[1], fWords) : "";
  }
  /** v1.33 차량번호 없는 글: 단골 기사 말(윤기사 등) → 차량 1대 / 배차 취소 말 + 구·동 → 취소. drivers = [{name, alias[], plate, phone}] */
  function textEvents(body, date, org, drivers) {
    const text = String(body || "").replace(/\r/g, "");
    PLATE_RE.lastIndex = 0; if (PLATE_RE.test(text)) { PLATE_RE.lastIndex = 0; return []; }
    PLATE_RE.lastIndex = 0;
    const fWords = factoryWords(org);
    let places = [...spacePlaces(text).matchAll(/([가-힣]{1,5}(?:구|군|시|동|읍))(?![가-힣])/g)].map(x => x[1])
      .filter(w => !fWords.has(w) && !/^(충남|충북|경남|경북|전남|전북|서울|경기|인천|당진시|공주시|합덕읍|상차|하차|입차|배차|기사|차주)/.test(w) && w.length >= 2);
    if (!places.some(w => /(구|군|시)$/.test(w))) places = [...bareGu(text), ...places];   // v1.42, v1.84 "관악 봉천동"도
    const gu = places.filter(w => /(구|군|시)$/.test(w)), dong = places.filter(w => /(동|읍)$/.test(w));
    const dArr = dateArr(text, date);
    const dm = dArr === null ? /(낼|내일|당일?|일|월|화|수|목|금|토)\s*(?:요일)?\s*착/.exec(text) : null;
    let day = dArr || "";
    if (dm) { const k = dm[1]; day = k === "낼" || k === "내일" ? addDays(date, 1) : /^당/.test(k) ? date : (() => { const d0 = dateObj(date); if (!d0) return ""; let n = (DOW_CH[k] - d0.getUTCDay() + 7) % 7; if (n === 0) n = 7; return addDays(date, n); })(); }
    const factory = factoryHint(text, org);
    const base = { plate: "", phone: "", gu, dong, day, dowMark: !!dm && /^[일월화수목금토]$/.test(dm[1]), night: /야상/.test(text), time: null, factory, date, name: "", cancel: false, ...hintOf(text, dArr, day, date) };
    if (/배차\s*(?:안\s*되|안돼|취소|불가|못)|빠지|빠짐|빠져/.test(text) && (gu.length || dong.length)) return [{ ...base, kind: "cancel" }];
    const norm = w => String(w || "").replace(/\s+/g, "");
    const flat = norm(text);
    const hits = (drivers || []).filter(d => d && d.name && [d.name, ...(d.alias || [])].map(norm).filter(w => w.length >= 2).some(w => flat.includes(w)));
    if (hits.length !== 1) return [];   // 없거나 두 명 이상이면 안 봄
    const d = hits[0];
    return [{ ...base, kind: "driver", plate: plateNorm(d.plate || ""), phone: d.phone ? phoneFmt(d.phone) : "", name: String(d.name).slice(0, 20), driver: String(d.name).slice(0, 20) }];
  }
  /** 문자의 하차지가 업무 도착지에 있는지 */
  function placeHit(car, t) {
    const dest = String((t.details || {}).dest || "").replace(/\s+/g, "");
    const seoul = seoulGu.split("|").map(g => g + "구"), destGu = seoul.some(g => dest.includes(g));   // v1.42 도착지에 서울 구가 있으면 구 이름은 정확히
    return [...car.gu, ...car.dong].some(w => { if (destGu && seoul.includes(w)) return dest.includes(w); const w2 = w.replace(/(구|군|시|동|읍)$/, ""); return dest.includes(w) || (w2.length >= 2 && dest.includes(w2)); });
  }
  /** v1.98.1 도착일이 맞는지(서버 dpDayFits와 같음): 다르면 자동으로 안 맞춤. 업무에 도착일이 없으면 상차일 당일·다음 날(토요일은 월요일까지). 문자에 날짜가 없으면 문자 온 날·다음 날 상차만(near=false면 안 봄) */
  function dayFits(car, t, mDate, near = true) {
    const k = loadKey(t), d0 = t.date || "", s = String((t.details || {}).arrive || ""), dd = dateObj(d0);
    const known = /(\d{1,2})\s*\/\s*(\d{1,2})|\d{1,2}\s*월\s*\d{1,2}\s*일/.test(s), sat = !!dd && dd.getUTCDay() === 6;
    const arr = known ? [k.arr] : k.mode === "당착" && k.how !== "time" ? [d0] : [k.arr, ...(k.mode === "야상" && k.how !== "time" ? [] : [d0]), addDays(d0, 1), ...(sat ? [addDays(d0, 2)] : [])];
    if (car.day) return arr.includes(car.day);
    const load = [d0, k.day].filter(Boolean);
    if (car.hint && car.hint.length) return car.hint.every(x => !!x && (arr.includes(x) || load.includes(x)));
    return !near || load.some(x => x === mDate || x === addDays(mDate, 1));
  }
  /** v1.98.1 같은 구라도 문자의 동과 도착지에 적힌 동이 다르면 다른 현장(서버 dpDongClash와 같음) */
  function dongClash(car, t) {
    const pick = ws => ws.filter(w => /동$/.test(w) && !/^(강동|성동|본동|별동|관리동|사무동|공장동)$/.test(w)).map(w => w.replace(/\d/g, ""));
    const mine = pick(car.dong); if (!mine.length) return false;
    const dest = pick([...spacePlaces(String((t.details || {}).dest || "")).matchAll(/([가-힣]{1,4}\d?동)(?![가-힣])/g)].map(x => x[1]));
    return dest.length > 0 && !dest.some(w => mine.includes(w)) && !mine.some(w => String((t.details || {}).dest).replace(/\s+/g, "").includes(w));
  }
  /** 동이 다른 현장은 뺌. 뺀 것이 있는데 남은 업무에도 그 동이 안 적혀 있으면 아무 데도 안 맞춤(서버 dpDongKeep과 같음) */
  function dongKeep(car, xs) {
    const left = xs.filter(x => !dongClash(car, x.t));
    return left.length === xs.length || left.some(x => placeHit({ ...car, gu: [] }, x.t)) ? left : [];
  }
  /** 차량 1대 ↔ 업무 점수(3점 이상만 후보) */
  function carScore(car, t) {
    const d = t.details || {}, k = loadKey(t);
    if (car.factory && k.factory && car.factory !== k.factory) return -99;
    const dest = String(d.dest || "").replace(/\s+/g, "");
    let s = 0;
    const hit = placeHit(car, t);
    if (hit) s += 3;
    else if (car.gu.length || car.dong.length) return -99;   // 하차지가 적혀 있는데 다르면 다른 업무(공장·날짜만 같다고 붙이지 않음)
    if (car.factory && k.factory && car.factory === k.factory) s += 2;
    if (hit && car.dong.some(w => dest.includes(w))) s += 1;   // v1.84 같은 구 안에서는 동까지 맞는 업무 먼저
    if (car.day) s += car.day === k.arr ? 2 : -2;
    return s;
  }
  /** carMsgs = [{body, date, at}] (최신 먼저), tasks = 진행 중 출고 업무(msgTask 모양) → Map 업무id → 차량(최신 글) / 못 맞춘 차량 */
  function matchCars(carMsgs, tasks, org) {
    const byTask = new Map(), loose = [];
    (carMsgs || []).forEach(m => {
      parseCars(m.body, m.date, org).forEach(car => {
        if (car.cancel) return;   // v1.33 빠진 차
        let cands = (tasks || []).filter(t => t.isShip && !t.done && t.status === "정상").filter(t => { const k = loadKey(t); return k.day && m.date && k.day >= addDays(m.date, -1) && k.day <= addDays(m.date, 3); })
          .filter(t => placeHit(car, t) && dayFits(car, t, m.date))   // v1.98.1 도착일이 다른 업무에는 안 맞춤
          .map(t => ({ t, s: carScore(car, t) })).filter(x => x.s >= 3).sort((a, b) => b.s - a.s);
        cands = dongKeep(car, cands);
        if (!cands.length) { loose.push({ ...car, at: m.at || "" }); return; }
        let top = cands.filter(x => x.s === cands[0].s);
        if (top.length > 1) {
          // 같은 점수가 모두 같은 하차지(같은 현장 여러 대)면 아직 차가 없는 업무부터(톤 큰 것 먼저). 하차지가 다르면 연결 안 함
          const dk = x => String((x.t.details || {}).dest || "").replace(/\s+/g, "");
          if (new Set(top.map(dk)).size > 1) { loose.push({ ...car, at: m.at || "" }); return; }
          if (top.some(x => byTask.has(x.t.id) && byTask.get(x.t.id).plate === car.plate)) return;   // 같은 차 다른 글
          top = top.filter(x => !byTask.has(x.t.id)).sort((a, b) => (tonsOf((b.t.details || {}).product) || 0) - (tonsOf((a.t.details || {}).product) || 0));
          if (!top.length) { const t0 = cands[0].t.id; if (byTask.get(t0).plate !== car.plate) byTask.get(t0).others++; return; }
        }
        const id = top[0].t.id;
        if (!byTask.has(id)) byTask.set(id, { ...car, at: m.at || "", others: 0 });   // 최신 글이 먼저 오므로 처음 것 유지
        else if (byTask.get(id).plate !== car.plate) byTask.get(id).others++;   // 다른 차량 정보가 더 있음 → 화면에 알림
      });
    });
    return { byTask, loose };
  }
  function ipchaGroupKey(t) { const k = loadKey(t); return `${k.day}|${k.factory}`; }
  function prodShort(product, note) {
    let p = String(product || "").trim(); if (!p) return NEED;
    const tons = tonsOf(p), pal = palletsOf(p, tons), inv = /송장\s*(없음|X|x|미발행)/.test(String(note || "")) ? null : invoiceTons(note);   // 송장 없음이면 송장표기 안 씀
    p = p.replace(/\s*몰탈\s*/g, " ").replace(/\s+/g, " ").trim();
    if (pal !== null && !/PLT|파레트|빠렛/i.test(p)) p = p.replace(/(\d+(?:\.\d+)?\s*톤)/, `$1(${pal}PLT)`);
    return inv !== null ? `${p} / 송장표기 ${inv}톤` : p;
  }
  function areaText(dest) { const s = placeText(dest); if (s === NEED) return NEED; const w = s.split(/\s+/); return w.slice(0, /(시|도)$/.test(w[0]) || ["서울", "경기", "인천", "부산", "대구", "광주", "대전", "울산", "세종", "충남", "충북", "경남", "경북", "전남", "전북", "강원", "제주"].includes(w[0]) ? 2 : 1).join(" "); }
  /** 입차 글. group = 같은 상차일·공장 업무들, cars = Map 업무id→차량(v1.56 여러 대면 목록, no = 몇 호차·of = 붙은 대수), leftN = 아직 안 정해진 차 수(없으면 차 없는 업무 수) */
  function ipchaText(group, cars, org, sent, leftN) {
    const k0 = loadKey(group[0]); const fl = factoryLabel(k0.factory, org);
    const mins = x => { const a = loadKey(x).a; return a.h === null ? 9999 : a.h * 60 + a.mi; };
    const listOf = t => { const v = cars.get(t.id); return Array.isArray(v) ? v : v ? [v] : []; };
    const withCar = group.filter(t => listOf(t).length).sort((a, b) => (loadKey(a).arr || "").localeCompare(loadKey(b).arr || "") || mins(a) - mins(b)).flatMap(t => listOf(t).map(car => ({ t, car })));
    const left = leftN === undefined ? group.filter(t => !listOf(t).length).length : leftN;
    // v1.89 의뢰한 상차시간은 입차 시각이 아님 → 근거가 없으면 (확인 필요), 후보는 창의 버튼으로(ipcha.js)
    // 라벨: 차량 글 날짜(≒상차일) 다음 날 도착 = 야상, 그보다 뒤 = 요일도착(주말 등), 글 날짜 모르면 상차일(loadKey) 기준(v3.15)
    const labels = withCar.map(({ t, car: c }) => { const k = loadKey(t), from = (c && c.date) || k.day; const gap = from && k.arr ? Math.round((dateObj(k.arr) - dateObj(from)) / 86400000) : null;
      if (c && c.dowMark) return `${dowOf(k.arr)}도착`;   // "일착·월착" 이라고 온 차 = 준도 [일도착]
      return gap !== null ? (gap >= 2 ? `${dowOf(k.arr)}도착` : k.night ? "야상" : `${dowOf(k.arr)}도착`) : k.night ? "야상" : `${dowOf(k.arr)}도착`; });
    const cnt = {}; labels.forEach(l => { cnt[l] = (cnt[l] || 0) + 1; });
    const seen = {};
    const out = [`🚚 차량 입차 안내 / ${withCar.length}대`];
    withCar.forEach(({ t, car }, i) => {
      const d = t.details || {}, l = labels[i], nth = car.of > 1 ? ` 중 ${car.no}호차` : "";
      seen[l] = (seen[l] || 0) + 1;
      const lab = l === "야상" || cnt[l] > 1 ? `${l}${seen[l]}` : l;
      const tm = car.timeTxt ? car.timeTxt : car.time ? hourText(car.time.h, car.time.mi) + (car.time.h2 !== null ? `~${hourText(car.time.h2, 0).replace(/^(오전|오후|낮) /, "")}` : "") + "경" : NEED;
      out.push("", `[${lab}]`, `■ 운송 구간 : ${fl.short || NEED} → ${areaText(d.dest)}`, `■ 제품 : ${prodShort(d.product, d.note)}${nth}`, `■ 차량번호 : ${car.plate || NEED}`, `■ 연락처 : ${car.phone || NEED}`, `■ 입차 : ${tm}`);
      if (/송장\s*(없음|X|x|미발행)/.test(String(d.note || ""))) out.push("■ 송장 없음");
    });
    if (left > 0) out.push("", `※ 남은 차량 ${left}대 배차 중이며, 배차시 입차 문자 다시 남기겠습니다.`);
    return out.join("\n");
  }
  /** 같은 상차일·공장 진행 중 출고 업무 */
  function ipchaGroup(t, all) { const g = ipchaGroupKey(t); return (all || []).filter(x => x.isShip && !x.done && x.status === "정상" && ipchaGroupKey(x) === g); }
  /** 배차 문자 보낸 것인지: 최근 보낸 '상차지' 글에 하차지 앞부분(3낱말)이 있으면 */
  function destKey(dest) {
    const s = placeText(dest); if (s === NEED) return "";
    const road = /([가-힣0-9]+(?:로|길))\s*(\d+(?:-\d+)?)(?![\d가-힣])/.exec(s.replace(/(로|길)\s+(\d+\s*(?:번)?\s*(?:길|로))/g, (m0, a1, b1) => a1 + b1.replace(/\s+/g, "")));   // 도로명+번호가 있으면 그것만(앞 "서울시/서울" 차이 무시)
    if (road) return road[1] + road[2];
    return s.replace(/\([^)]*\)/g, " ").replace(/^서울(특별)?시/, "서울").split(/[\s,]+/).filter(Boolean).slice(0, 4).join(" ");
  }
  function dispatchSent(t, sent) {
    const key = destKey((t.details || {}).dest).replace(/\s+/g, ""); if (key.length < 4) return false;
    return (sent || []).some(m => String(m.body || "").split(/^\s*(?:-{5,}|\([^)\n]*\d+\))\s*$/m).some(b => b.replace(/\s+/g, "").includes(key) && sentDayOk(t, m, b)));
  }
  /** v1.57.1 같은 현장의 다른 날 배차를 이번 건으로 세지 않게: 머리 날짜 = 상차일(또는 업무 날짜), 아니면 하차 날짜 = 도착일. 글에 날짜가 없으면 상차 5일 전부터 보낸 것만 */
  function sentDayOk(t, m, block) {
    const k = loadKey(t); if (!k.day) return true;
    const at = Date.parse(m.at || ""), gap = Number.isFinite(at) ? (Date.parse(k.day + "T23:59:59+09:00") - at) / 86400000 : null;
    if (gap !== null && (gap > 15 || gap < -3)) return false;   // 날짜만 같은 다른 달
    const hd = /(\d{1,2})\s*\/\s*(\d{1,2})/.exec(String(m.body || "").split(/\r?\n/).find(l => /\d{1,2}\s*\/\s*\d{1,2}/.test(l)) || "");
    const un = /하차시간\s*:\s*(?:(\d{1,2})\s*[\/월]\s*)?(\d{1,2})\s*일?\s*\(/.exec(block);
    if (hd && [k.day, t.date].some(d => d && +d.slice(5, 7) === +hd[1] && +d.slice(8) === +hd[2])) return true;
    if (un && k.arr && +k.arr.slice(8) === +un[2] && (!un[1] || +k.arr.slice(5, 7) === +un[1])) return true;
    return !hd && !un && (gap === null || gap < 6);   // gap은 상차일 끝까지라 6 미만 = 5일 전 그날부터
  }
  /** 보낼 배차 묶음: tasks(진행 중 출고), today, sent → [{key, ts(안 보낸 것), extra(같은 묶음에 보낸 것 있음)}] */
  /** v1.30.2 배차할 실제 출고 건인지: 대략·계획 물량("200톤 정도", "소요", "가량")이나 한 차(30톤)를 넘는 물량은 아님 */
  // v1.30.2 계획 물량 판단(목록에서만 뺌, 업무는 그대로). 뺀 이유를 돌려줌, 아니면 ""
  function planWhy(t) {
    const d = t.details || {}, s = `${d.product || ""} ${t.content || ""}`;
    const m = s.match(/정도|소요|가량|예상\s*물량|총\s*\d+(?:\.\d+)?\s*톤/);
    if (m) return `'${m[0].replace(/\s+/g, " ")}' 말`;
    const tn = tonsOf(d.product) ?? tonsOf(t.content);
    return tn !== null && tn > 30 ? `${tn}톤(30톤 넘음)` : "";
  }
  function isDispatchable(t) { return !planWhy(t); }
  // v1.32 출고 업무 날짜 = 출고(상차)일. 도착 날짜가 있고 오전(야상)이면 전날, 오후(당착)면 그날. 업무 날짜가 도착일·전날 중 틀린 쪽일 때만 제안
  function shipDayFix(t) {
    const d = t.details || {}, arr = String(d.arrive || "");
    if (!arr || (/입차|상차/.test(arr) && !/도착|하차|납품/.test(arr)) || !/(\d{1,2})\s*\/\s*(\d{1,2})|\d{1,2}\s*월\s*\d{1,2}\s*일/.test(arr)) return null;
    if ((arr.match(/\d{1,2}\s*\/\s*\d{1,2}|\d{1,2}\s*월\s*\d{1,2}\s*일/g) || []).length > 1 || /~|부터|까지/.test(arr)) return null;   // 날짜 여러 개·기간이면 판단 안 함
    const k = loadKey(Object.assign({}, t, { modePick: "" }));
    if (!k.mode || (k.how !== "time" && k.how !== "word") || !k.a.date) return null;
    let want = k.night ? addDays(k.a.date, -1) : k.a.date;
    if (k.night && t.date === k.a.date && dowOf(want) === "일") {   // v1.75.4 월요일 아침 도착 = 토요일 출고(서버 shipDate와 같음). 일요일 상차 말이 있거나 토요일이 지났으면 일요일
      const sat = addDays(want, -1), now = new Date(Date.now() + 9 * 3600000).toISOString().slice(0, 10);
      if (sat >= now && !/(?:일요일|\(일\))[^\n.]{0,8}(?:상차|출고|야상|출발)/.test(`${t.content || ""} ${d.note || ""}`)) want = sat;
    }
    if (t.date === want || (t.date !== k.a.date && t.date !== addDays(k.a.date, -1))) return null;
    return { want, arr: k.a.date, mode: k.mode, how: k.how };
  }
  function skippedDispatch(tasks, today) {
    return (tasks || []).filter(t => t.isShip && !t.done && t.status === "정상" && planWhy(t))
      .filter(t => { const k = loadKey(t); return k.factory && k.day && k.day >= today && k.day <= addDays(today, 3); })
      .map(t => ({ t, why: planWhy(t) }));
  }
  function pendingDispatch(tasks, today, sent, org) {
    const live = (tasks || []).filter(t => t.isShip && !t.done && t.status === "정상" && isDispatchable(t)).filter(
      t => { const k = loadKey(t); return k.factory && k.day && k.day >= today && k.day <= addDays(today, 3); });
    const groups = new Map();
    live.forEach(t => { const k = loadKey(t); const g = `${k.day}|${k.factory}|${k.mode}`; if (!groups.has(g)) groups.set(g, []); groups.get(g).push(t); });
    // v1.30.2 보냄 판단: 하차지 도로명이 보낸 글에 있거나, 하차지·제품명이 비었어도 보낸 배차 문자에 같은 건(공장·톤·송장 톤)이 있으면 보낸 것
    const sentJob = t => { try { const j = sameJob(t, [], sent, org || []); return !!(j && j.from === "sent"); } catch (e) { return false; } };
    return [...groups.entries()].map(([key, ts]) => { const un = ts.filter(t => !(t.dispatch && t.dispatch.state === "완료") && !dispatchSent(t, sent) && !sentJob(t));   // v1.33 배차 완료면 뺌, v1.56 그래도 같은 묶음에 있던 것으로 셈(나머지는 '추가')
      return { key, ts: un, extra: un.length < ts.length }; })
      .filter(g => g.ts.length).sort((a, b) => a.key.localeCompare(b.key));
  }
  // ---- v1.31 업무 자세한 줄 · 같은 건 찾아 채우기 (AI 안 씀, 칸 값과 준이 보낸 배차 문자만) ----
  const BRANDLESS = /^\s*(?:\d+(?:\.\d+)?\s*톤\s*)?$/;   // 제품 칸이 비었거나 "24톤"뿐
  function shortPlace(dest) {
    let s = String(dest || "").replace(/\([^)]*\)/g, " ").replace(/\s+/g, " ").trim(); if (!s) return "";
    const i = s.indexOf(", "); if (i > 0) s = s.slice(0, i);
    return placeText(s).split(" ").slice(0, 5).join(" ");
  }
  /** 칸으로 만든 자세한 줄. 출고·배차면 빈 칸을 "공장 ?"·"제품명 ?"·"하차지 ?"로 보임 */
  function detailLine(t, org, cat) {
    const d = t.details || {}; const ship = cat === "출고" || cat === "배차";
    const parts = [];
    const f = String(d.factory || "").trim(), dest = shortPlace(d.dest);
    const fl = f ? factoryLabel(f, org).short : "";
    if (fl || dest || ship) parts.push(`🏭 ${fl || (ship ? "공장 ?" : "")}${dest ? " → " + dest : ship ? " → 하차지 ?" : ""}`.replace("🏭  → ", "→ "));
    const prod = String(d.product || "").trim(), inv = invoiceTons(d.note);
    if (prod || ship) parts.push((BRANDLESS.test(prod) && ship ? `제품명 ? ${prod}`.trim() : prod) + (inv !== null && !/송장/.test(prod) ? `(송장 ${inv}톤)` : ""));
    if (d.arrive) {
      const k = loadKey(t), a = k.a;
      const dd = a.date && /\d{1,2}\s*\/\s*\d{1,2}|월\s*\d{1,2}\s*일/.test(String(d.arrive)) ? md(a.date) + " " : "";
      parts.push(dd || a.h !== null ? `${dd}${a.h !== null ? hourText(a.h, a.mi) : ""} 도착`.replace(/\s+/g, " ").trim() : String(d.arrive).trim());
    }
    if (ship) { const m = loadKey(t).mode; if (m) parts.push(m); }
    if (d.receiver) parts.push("인수 " + String(d.receiver).trim());
    return parts.filter(Boolean).join(" · ");
  }
  /** 준이 보낸 배차 문자 → 건 목록 {factory, day, dest, arrive, product, inv, at} */
  function parseSentDispatch(sent, org) {
    const out = [];
    (sent || []).forEach(m => {
      const body = String(m.body || ""); const lines = body.split(/\r?\n/);
      const hd = /(\d{1,2})\s*\/\s*(\d{1,2})\s*\([^)]*\)/.exec(lines.find(l => /\d{1,2}\s*\/\s*\d{1,2}/.test(l)) || "");
      const sj = lines.map(l => /^[\s*\-•]*상차지\s*:\s*(.+)$/.exec(l)).find(Boolean);
      const fac = sj ? (org || []).find(o => [o.rawName, ...(o.alias || [])].some(n => n && sj[1].includes(n))) : null;
      let cur = null;
      const flush = () => { if (cur && (cur.dest || cur.product)) out.push(cur); cur = null; };
      lines.forEach(l => {
        if (/^\s*\(.*\d+\)\s*$/.test(l) || /^-{5,}/.test(l.trim())) { flush(); cur = { factory: fac ? fac.rawName : "", mon: hd ? +hd[1] : null, dayN: hd ? +hd[2] : null, dest: "", arrive: "", product: "", inv: null, at: m.at || "" }; return; }
        if (!cur) return;
        const kv = /^[\s\-•]*(하차지|하차시간|제품|참조)\s*:\s*(.+)$/.exec(l); if (!kv) return;
        if (kv[1] === "하차지") cur.dest = kv[2].trim();
        else if (kv[1] === "하차시간") {   // "22일(화) 오전 6시 도착" → "12/22(화) 오전 6시"(머리 날짜 기준 0~3일 뒤의 그 날)
          let a = kv[2].trim().replace(/\s*도착\s*$/, "");
          const dm = /^(\d{1,2})\s*일\s*(?:\([^)]*\))?\s*/.exec(a);
          if (dm && cur.mon && cur.dayN && m.at) {
            const y = new Date(m.at).getFullYear(); let hit = "";
            for (let i = 0; i <= 3 && !hit; i++) { const c = addDays(ymd(y, cur.mon, cur.dayN), i); if (c && +c.slice(8) === +dm[1]) hit = c; }
            if (hit) a = `${md(hit)} ${a.slice(dm[0].length)}`.trim();
          }
          cur.arrive = a;
        }
        else if (kv[1] === "제품") cur.product = kv[2].trim();
        else { const iv = invoiceTons(kv[2]); if (iv !== null) cur.inv = iv; }
      });
      flush();
    });
    return out;
  }
  /** v1.88 [발송함]으로 남긴 배차 글(앱이 만든 글) → 그 12시간 안에 실제로 보낸 배차 글 { body, at }. 도착 날짜·시각과 톤이 모두 같고 구가 어긋나지 않는 글이 한 가지일 때만, 아니면 null */
  function realSent(mark, sent, org) {
    const at = Date.parse(mark && mark.at); if (!Number.isFinite(at)) return null;
    const tn = p => [...String(p || "").matchAll(/(\d+(?:\.\d+)?)\s*톤/g)].map(m => +m[1]).sort((x, y) => x - y).join(",");
    const jobs = m => parseSentDispatch([m], org).map(j => { const x = csArr(j.arrive); return { k: x && tn(j.product) ? `${x.mo}/${x.d} ${x.t} ${tn(j.product)}` : "", w: destWords(j.dest).filter(z => /[구군]$/.test(z)) }; });
    const mine = jobs(mark); if (!mine.length || mine.some(j => !j.k)) return null;
    const ok = (sent || []).filter(m => { const t = Date.parse(m.at); if (!(t >= at - 12 * 3600000 && t <= at + 2 * 60000)) return false; const js = jobs(m);
      return js.length === mine.length && mine.every(a => js.some(b => b.k === a.k && (!a.w.length || !b.w.length || a.w.some(z => b.w.includes(z))))); });
    const kinds = new Set(ok.map(m => String(m.body).replace(/\s+/g, ""))); if (kinds.size !== 1) return null;
    return ok.sort((x, y) => Date.parse(x.at) - Date.parse(y.at))[0];
  }
  /** 제품명·하차지가 빈 출고 업무 → 같은 건으로 보이는 것 하나(공장·톤·송장 톤이 맞고 2일 안, 하나뿐일 때만). 없으면 null */
  function sameJob(t, tasks, sent, org) {
    const d = t.details || {};
    const prod = String(d.product || "").trim(), needP = BRANDLESS.test(prod), needD = !String(d.dest || "").trim();
    if (!needP && !needD) return null;
    const tons = tonsOf(prod) ?? tonsOf(t.content), inv = invoiceTons(d.note) ?? invoiceTons(t.content);
    const f = String(d.factory || "").trim();
    if (tons === null || !f) return null;
    const td = dateObj(t.date); if (!td) return null;
    const near = (y, mo, dn) => { if (!mo || !dn) return false; for (const yy of [y - 1, y, y + 1]) { const c = dateObj(ymd(yy, mo, dn)); if (c && Math.abs(c - td) <= 2 * 86400000) return true; } return false; };
    const hits = [];
    parseSentDispatch(sent, org).forEach(it => {
      if (it.factory !== f || tonsOf(it.product) !== tons || BRANDLESS.test(it.product.replace(/\(.*$/, ""))) return;
      if (inv !== null && it.inv !== inv) return;
      if (!near(td.getUTCFullYear(), it.mon, it.dayN)) return;
      hits.push({ product: it.product, dest: it.dest, arrive: it.arrive, from: "sent", at: it.at });
    });
    (tasks || []).forEach(x => {
      if (x.id === t.id || x.status !== "정상") return;   // v1.34 완료 체크된 업무도 같은 건 후보(준이 체크해도 정보는 같음)
      const xd = x.details || {};
      if (String(xd.factory || "").trim() !== f || BRANDLESS.test(String(xd.product || "")) ) return;
      const xt = String(xd.product).split(/,\s*/).find(p => tonsOf(p) === tons); if (!xt) return;
      const xdd = dateObj(x.date); if (!xdd || Math.abs(xdd - td) > 2 * 86400000) return;
      if (t.vendor && x.vendor && x.vendor !== t.vendor && !String(xd.company || "").includes(t.vendor)) return;
      if (inv !== null && invoiceTons(xd.note) !== null && invoiceTons(xd.note) !== inv) return;
      hits.push({ product: xt.trim(), dest: String(xd.dest || ""), arrive: String(xd.arrive || ""), from: "task", at: "", taskId: x.id });
    });
    // 같은 제품·하차지를 가리키면 하나로 봄(보낸 문자 우선). 서로 다르면 모름(null)
    const pk = h => h.product.replace(/\(.*$/, "").replace(/\s+/g, "");
    const gk = h => { const g = /([가-힣]+(?:구|군))(?=\s|$)/.exec(String(h.dest || "").replace(/\([^)]*\)/g, " ")) || /([가-힣]+시)(?=\s|$)/.exec(String(h.dest || "")); return g ? g[1] : ""; };
    if (!hits.length || new Set(hits.map(pk)).size > 1 || new Set(hits.map(gk).filter(Boolean)).size > 1) return null;
    const best = hits.find(h => h.from === "sent") || hits[0];
    const dest = (hits.filter(h => h.dest).sort((a, b) => b.dest.length - a.dest.length)[0] || {}).dest || "";   // 주소가 가장 자세한 것
    const arr = (hits.find(h => /\d{1,2}\s*\/\s*\d{1,2}/.test(h.arrive)) || {}).arrive || "";
    return Object.assign({}, best, { fill: { product: needP ? best.product.replace(/\s*\(\d+\s*(?:개|파레트|PLT)\)\s*$/i, "") : "", dest: needD ? dest : "", arrive: !d.arrive ? arr : "" } });
  }
  // v1.34 같은 출고 의심: 같은 업무 날짜·공장(한쪽 미확인 허용)·톤·제품 이름 앞 2글자·하차지 구/동 낱말. 줄별로 나눈 형제는 제외
  function shipNameKey(p) { return String(p || "").replace(/\([^)]*\)/g, " ").replace(/모르타르/g, "몰탈").replace(/\d.*$/, "").replace(/\s+/g, "").slice(0, 2); }
  function destWords(s) {
    return [...spacePlaces(String(s || "").replace(/\([^)]*\)/g, " ")).matchAll(/([가-힣]{1,5}(?:구|군|시|동|읍))(?![가-힣])/g)].map(x => x[1])
      .filter(w => w.length >= 2 && !/^(서울|경기|인천|부산|대구|광주|대전|울산|세종)/.test(w));
  }
  function splitBase(c) { const t = String(c || ""), i = t.lastIndexOf(" (나눔: "); return i > 0 && t.endsWith(")") ? t.slice(0, i) : null; }   // 줄에 괄호가 있어도(24톤(16파레트))
  // v1.88 벽체·바닥 구분, 칸을 고치면 업무 글도 (서버 index.ts와 같은 규칙, 시험 t_v1880_unit)
  function useSet(p) { const s = String(p == null ? "" : p); return (/벽/.test(s) ? "w" : "") + (/바닥|\(\s*바\s*\)/.test(s) ? "b" : "") + (/충진|하이퍼/.test(s) ? "f" : ""); }
  /** 부국건업 출고인데 벽체·바닥·충진이 안 적힌 제품이 있으면 true */
  function useMiss(t) {
    const d = t.details || {}; if (t.category !== "출고" || !/부국/.test(`${d.company || ""} ${t.vendor || ""}`)) return false;
    return String(d.product || "").split(/\s*[,\n]\s*/).some(x => /\d\s*톤/.test(x) && !useSet(x) && !/퍼티|PUTTY|바탕|폴리머/i.test(x));
  }
  const CS_KEYS = ["product", "dest", "arrive", "receiver", "phone"];
  const csArr = (v) => { const m = /(\d{1,2})\s*\/\s*(\d{1,2})\s*(\([일월화수목금토]\))?\s*(오전|오후)?\s*(\d{1,2})\s*(?::\s*(\d{2})|시(?:\s*(\d{1,2})\s*분|\s*(반))?)/.exec(String(v ?? "")); if (!m) return null; let h = +m[5]; if (m[4] === "오후" && h < 12) h += 12; if (m[4] === "오전" && h === 12) h = 0; return { mo: +m[1], d: +m[2], dow: m[3] ?? "", t: h * 60 + (m[8] ? 30 : +(m[6] ?? m[7] ?? 0)), len: m[0].length }; };
  /** 업무 글에서 옛 칸 값을 새 칸 값으로. 확실한 것만 바꾸고 나머지는 그대로(한 번에 훑어 바꾼 값을 다시 바꾸지 않음) */
  function contentSync(content, before, after, category) {
    const src = String(content ?? ""), b = before ?? {}, a = after ?? {}, S = (v) => String(v ?? "").trim();
    const keys = CS_KEYS.filter((k) => S(b[k]) && S(a[k]) && S(b[k]) !== S(a[k])); if (!keys.length) return src;
    const hits = [], add = (i, n, to) => { if (!hits.some((h) => i < h.i + h.n && h.i < i + n)) hits.push({ i, n, to }); };
    for (const k of keys) {
      const o = S(b[k]); let n = 0; if (o.length >= 2) for (let i = src.indexOf(o); i >= 0; i = src.indexOf(o, i + o.length)) { if (/\d$/.test(o) && /\d/.test(src[i + o.length] ?? "") || /^\d/.test(o) && /[\d.]/.test(src[i - 1] ?? "")) continue; add(i, o.length, S(a[k])); n++; }
      if (n) continue;
      if (k === "product" && category === "출고") {   // 글 맨 앞 "공주 DH 몰탈 18톤·12톤 " → 새 제품
        const m = /^((?:변경:\s*)?(?:배차:\s*)?(?:(?:공주|당진)\s+)?)([^\n\/]*?\d\s*(?:톤|말|포|세트)(?:\([^)]*\))?)(?=\s+(?:\d{1,2}\/\d{1,2}|내일|오늘)|\s*$)/.exec(src);
        const nm = (x) => x.replace(/\([^)]*\)/g, " ").replace(/모르타르/g, "몰탈").replace(/\d.*$/, "").replace(/\s+/g, "").replace(/몰탈$/, "");
        if (m && nm(m[2]).length >= 2 && nm(m[2]) === nm(o)) add(m[1].length, m[2].length, S(a[k]));
      }
      if (k === "arrive") {
        const x = csArr(o), y = csArr(a[k]);
        if (x && y) for (const m of src.matchAll(/\d{1,2}\s*\/\s*\d{1,2}\s*(?:\([일월화수목금토]\))?\s*(?:오전|오후)?\s*\d{1,2}\s*(?::\s*\d{2}|시(?:\s*\d{1,2}\s*분|\s*반)?)/g)) { const z = csArr(m[0]); if (z && z.mo === x.mo && z.d === x.d && z.t === x.t) add(m.index, m[0].length, `${y.mo}/${y.d}${y.dow} ${String(Math.floor(y.t / 60)).padStart(2, "0")}:${String(y.t % 60).padStart(2, "0")}`); }
      }
    }
    if (!hits.length) return src;
    let out = "", p = 0; for (const h of hits.sort((x, y) => x.i - y.i)) { out += src.slice(p, h.i) + h.to; p = h.i + h.n; }
    return out + src.slice(p);
  }
  /** 도착지 구·동이 없을 때: 회사가 같고, 톤이 모두 같고, 도착 날짜·시각이 둘 다 적혀 있고 똑같아야 같은 짐 */
  function sameLoadLoose(va, da, vb, db) {
    const co = (d, v) => String(d.company || v || "").replace(/\([^)]*\)|㈜|주식회사/g, "").replace(/\s+/g, ""), c = co(da, va);
    const tn = p => [...String(p || "").matchAll(/(\d+(?:\.\d+)?)\s*톤/g)].map(m => +m[1]).sort((x, y) => x - y).join(","), x = csArr(da.arrive), y = csArr(db.arrive);
    return !!c && c !== "미확인" && c === co(db, vb) && tn(da.product) === tn(db.product) && !!x && !!y && x.mo === y.mo && x.d === y.d && x.t === y.t;
  }
  function sameShip(a, b) {
    if (!a || !b || a.id === b.id) return false;
    for (const x of [a, b]) if (x.status !== "정상" || !x.isShip) return false;
    if (!a.date || a.date !== b.date) return false;
    const da = a.details || {}, db = b.details || {};
    const fa = String(da.factory || "").trim(), fb = String(db.factory || "").trim();
    if (fa && fb && fa !== fb) return false;
    const ta = tonsOf(da.product), tb = tonsOf(db.product);
    if (ta === null || ta !== tb) return false;
    const na = shipNameKey(da.product); if (na.length < 2 || na !== shipNameKey(db.product)) return false;
    const wa = destWords(da.dest), wb = destWords(db.dest), ua = useSet(da.product), ub = useSet(db.product);
    if (ua && ub && ![...ua].some(x => ub.includes(x))) return false;   // v1.88 벽체와 바닥은 다른 출고
    if (!wa.length || !wb.length) { if (!sameLoadLoose(a.vendor, da, b.vendor, db)) return false; }   // v1.88 도착지가 빈 업무
    else if (!wa.some(w => wb.includes(w))) return false;
    const ca = String(a.content || ""), cb = String(b.content || ""), ba = splitBase(ca), bb = splitBase(cb);
    if ((ba !== null && (ba === cb || ba === bb)) || (bb !== null && bb === ca)) return false;   // 줄별 나눔 형제
    return true;
  }
  // 둘 중 표시할 쪽(= 취소 후보): 직접 등록은 남김, 둘 다 같으면 나중에 만든 것
  function dupLoser(a, b) {
    if (a.origin === "직접" && b.origin !== "직접") return b;
    if (b.origin === "직접" && a.origin !== "직접") return a;
    const na = destWords((a.details || {}).dest).length, nb = destWords((b.details || {}).dest).length; if (!na !== !nb) return na ? b : a;   // v1.88 도착지가 빈 쪽
    return String(a.createdAt || "") > String(b.createdAt || "") ? a : b;
  }
  /** v1.56 확인 불 5개(서버 shipSteps와 같음, 준 12/24): ①출고확인문자 ②배차문자 ③공장출고문자 = 보낸 기록, ④배차확인 = 차마다 준이 확인(그 전엔 노랑), ⑤출고완료 = 준이 누름 */
  function shipSteps(t) {
    const ck = t && t.checks && typeof t.checks === "object" ? t.checks : {}, on3 = k => !!(ck[k] && ck[k].on === true), car = carLamp(t);
    return { on: [on3("o"), on3("1"), on3("f"), car.st === "on", !!(t && t.done)], wait: [false, false, false, car.st === "wait" && !(t && t.done), false], car };
  }
  function isCheckShip(t) { return !!t && t.status === "정상" && (t.category === "출고" || (t.category === "배차" && tonsOf((t.details || {}).product) !== null)); }
  /** v3.7 미배차 비상등(준 1/1): 상차일 14:00까지 차가 안 정해진 출고. t = {date, status, done, category, content, details, dispatch, checks}. 서버 noCar와 같은 규칙(비교 시험 t_v3700) → 한쪽만 고치지 말 것 */
  const NOCAR_AT = "14:00", NOT_TRUCK = /^[\s①]*(?:송장|서류|문자|명세서)|(?:송장|서류|명세서)\s*(?:발송|보내)|(?:다시|시기|일정)\s*확인\s*$/;
  /** 상차일 = 업무 날짜. 도착 칸에 적힌 아침 도착 날짜가 업무 날짜와 같으면(도착 날짜로 등록된 건) 그 전날 */
  function noCarDay(t) { const a = String((t.details || {}).arrive || ""), k = loadKey(t), b = addDays(t.date, -1); return /\d{1,2}\s*(?:\/|월)\s*\d{1,2}/.test(a) && k.night && k.arr === t.date && k.day === b ? b : t.date; }
  /** 미배차 까닭("차량 없음" · "차량 1/2대" · "배차 안 됨"), 아니면 "" (시각은 안 봄) */
  function noCarWhy(t) {
    if (!t || t.done || !t.date || !isCheckShip(t)) return "";
    const c = String(t.content || "").replace(/(^\s*|[①-⑨]\s*)(?:출고|생산|(?:원료|액상|지대) 입고): /g, "$1"), p = String((t.details || {}).product || "").trim();
    if (NOT_TRUCK.test(c) || tonsOf(p || c) === null) return "";
    const l = carLamp(t);
    return l.re ? "배차 안 됨" : l.st === "on" ? "" : !l.cars.length ? "차량 없음" : l.cars.length < l.need ? `차량 ${l.cars.length}/${l.need}대` : "";
  }
  function noCar(t, now) { const w = noCarWhy(t); return w && now >= Date.parse(`${noCarDay(t)}T${NOCAR_AT}:00+09:00`) ? w : ""; }
  /** v3.13 완료 확인(준 1/1 "체크 완료를 안 누르는 건들이 있는지 항상 확인"). 서버 missDone과 같은 규칙(비교 시험 t_v3130) → 한쪽만 고치지 말 것.
      안 끝난 업무 = "완료"(지난 날짜 60일, 오늘 것은 18:00부터) · 출고완료만 누르고 빠진 확인(최근 7일, 톤수 있는 출고) = "배차확인·출고증" · 아니면 "". t는 noCar와 같고 time·createdAt을 더함 */
  const BRIEF_CALL = /^(?:오늘\s*|아침\s*|저녁\s*)?(?:업무\s*)?(?:보고\s*)?(?:브리핑|업무\s*보고)\s*(?:전화|통화)?$/;
  function missDone(t, now, slip, ok) {
    if (!t || t.status !== "정상" || !t.date) return "";
    const c = String(t.content || "").replace(/(^\s*|[①-⑨]\s*)(?:출고|생산|(?:원료|액상|지대) 입고): /g, "$1"), k = new Date(now + 9 * 3600000).toISOString(), today = k.slice(0, 10), d = t.date;
    if (d > today || (t.time && t.category !== "출고" && BRIEF_CALL.test(c.trim()))) return "";
    if (!t.done) {
      if (d < today) return d >= addDays(today, -60) ? "완료" : "";
      const made = Date.parse(t.createdAt || ""), plan = t.time ? Date.parse(`${d}T${t.time}:00+09:00`) : NaN;
      return k.slice(11, 16) < "18:00" || made > now - 30 * 60000 || plan + 3600000 > now ? "" : "완료";
    }
    const p = String((t.details || {}).product || "").trim();
    if (ok || d < addDays(today, -7) || !isCheckShip(t) || NOT_TRUCK.test(c) || tonsOf(p || c) === null) return "";
    const on = shipSteps(t).on, out = ["출고확인문자", "배차문자", "공장출고문자", "배차확인"].filter((_, i) => !on[i]);
    if (slip === "안 보냄" || slip === "받아 둠") out.splice(out.includes("배차확인") ? out.length - 1 : out.length, 0, "출고증");
    return out.join("·");
  }
  /** v1.42 글이 공장 이름(정확히)·별칭(맨 앞)이면 그 공장 정식 이름, 아니면 "" (서버 factoryOfName과 같음). org = settings.org */
  function factoryOfName(v, org) {
    const t = String(v == null ? "" : v).replace(/\s+/g, ""); if (!t) return "";
    const fs = org && Array.isArray(org.factories) ? org.factories : [];
    for (const f of fs) {
      const n = String((f && f.name) || "").replace(/\s+/g, ""); if (!n) continue;
      if (t === n || t === n + "공장") return String(f.name).trim();
      for (const a of [...(Array.isArray(f.alias) ? f.alias : []).map(x => String(x).replace(/\s+/g, "")).filter(x => x.length >= 2), n + "("]) if (t.startsWith(a)) return String(f.name).trim();
    }
    return "";
  }
  /** v1.42 출고·배차에 보일 거래처: 공장 이름이면 회사 칸, 없으면 '미확인'. 배차 규칙 카드(tag 배차)는 그대로 */
  function shipVendor(vendor, details, category, tag, org) {
    if ((category !== "출고" && category !== "배차") || tag === "배차" || !factoryOfName(vendor, org)) return vendor || "";
    const co = String((details && details.company) || "").trim();
    return co && !factoryOfName(co, org) ? co : "미확인";
  }
  /** v1.46 배차 표시를 쓸지: 종류가 생산·입고면 안 씀. 서버 isDispTag와 같음 */
  const NO_DISP = ["생산", "원료입고", "액상입고", "지대입고"];
  function dispTag(tag, category) { return tag === "배차" && !NO_DISP.includes(category) ? "배차" : null; }
  /** v1.46 배차가 아닌 글의 앞·①② 뒤 "배차:" 떼기. 서버 stripDisp와 같음 */
  function stripDisp(s) { return String(s == null ? "" : s).replace(/(^\s*|[①-⑨]\s*|변경:\s*)배차\s*[:：]\s*/g, "$1"); }
  // 생산·입고 글에서만 "배차:"를 뗌
  function catText(s, category) { return NO_DISP.includes(category) ? stripDisp(s) : String(s == null ? "" : s); }
  /** v1.42 도착지 열쇠: 도로명+번호 또는 동+번지. 없으면 "" */
  function destKey(dest) {
    const s = String(dest || "").replace(/\([^)]*\)/g, " ");
    const a = /([가-힣][가-힣0-9]*(?:로|길))\s*(\d+(?:-\d+)?)(?!\d*\s*(?:길|로|층|호))/.exec(s) || /([가-힣]+동)\s*(\d+-\d+)/.exec(s);
    return a ? a[1] + a[2] : "";
  }
  // ---- v1.54 공장 출고 문자(준 형식: 상차일·공장·야상/당착이 같은 건 한 통, 인수자·전화·발주처는 안 넣음) ----
  const LID = [["백색", /백색|흰색|하양|하얀/], ["황색", /황색|노랑|노란/], ["청색", /청색|파랑|파란/], ["회색", /회색/], ["녹색", /녹색|연두|초록/], ["적색", /적색|빨강|빨간|레드/]];
  const LID_NO = { "3383": "청색", "500": "청색", "300": "회색", "200": "녹색", "100": "적색" };
  function lidColor(s) {   // 말통 뚜껑색(공장 이름). 글의 색과 번호의 색이 다르거나 둘 다 없으면 ""
    const w = LID.filter(x => x[1].test(s)).map(x => x[0]);
    const n = [...String(s).matchAll(/#\s*(\d{3,4}|동양)/g)].map(m => (m[1] === "동양" ? "황색" : LID_NO[m[1]])).filter(Boolean);
    const all = [...new Set([...w, ...n, ...(!w.length && !n.length && /프라이머|(?:PM|-P\d*)(?![A-Za-z])/.test(s) ? ["백색"] : [])])];
    return all.length === 1 ? all[0] : all.length ? "" : FACT.lid[prodKey(s)] || "";
  }
  function facItems(product) {   // 제품 칸 → 제품 하나씩(괄호 안·숫자 쉼표는 안 나눔)
    const out = []; let b = "", dep = 0; const a = [...String(product || "").replace(/\r/g, "")];
    a.forEach((c, i) => {
      if (c === "(") dep++; else if (c === ")") dep = Math.max(0, dep - 1);
      if (!dep && (c === "\n" || c === "+" || (c === "," && !/\d/.test(a[i + 1] || "")) || (c === "/" && /\s/.test(a[i - 1] || "")))) { out.push(b); b = ""; } else b += c;
    });
    return [...out, b].map(x => x.trim()).filter(Boolean);
  }
  /** 제품 하나 → { line: "리파인(벽) 18톤(12p)", foot: "# … 출고입니다.", need: [확인할 것] } */
  function facItem(raw) {
    const s = String(raw).trim(), need = [];
    const q = /(\d+(?:\.\d+)?)\s*(톤|말|세트)/.exec(s);
    let nm = (q ? s.replace(q[0], " ") : s).replace(/\(\s*벽체용?\s*\)|벽체용/g, "(벽)").replace(/\(\s*바닥용?\s*\)|바닥용/g, "(바)");
    nm = nm.replace(/\([^()]*(?:파레트|빠렛|PLT|톤)[^()]*\)/gi, " ").replace(/([A-Za-z])-(?=[A-Za-z0-9])/g, "$1").replace(/메디콘\s*몰탈/g, "메디콘").replace(/(^|\s)W\s+몰탈/g, "$1W몰탈");
    if (!q) return { line: `- ${s} (수량 확인 필요)`, foot: `# ${s} (수량 확인 필요) 출고입니다.`, need: ["수량"] };
    const n = +q[1];
    if (q[2] === "세트") { nm = nm.replace(/\s+/g, " ").trim(); return { line: `- ${nm} ${n}세트`, foot: `# ${nm} ${n}세트 출고입니다.`, need }; }
    if (q[2] === "말") {
      const col = lidColor(s) || "뚜껑색 확인 필요"; if (!lidColor(s)) need.push("뚜껑색");
      nm = nm.replace(/\([^()]*(?:뚜껑|색|#|무지|라벨)[^()]*\)/g, " ").replace(/[가-힣]+\s*뚜껑|(?:백|황|청|회|녹|적)색|무지|무라벨|라벨\s*[Xx]/g, " ").replace(/\s+/g, " ").trim();
      return { line: `- ${nm} ${n}말(${col})`, foot: `# ${nm} ${n}말(${col}) ${/무지|무라벨|라벨지?\s*(?:부착\s*)?[Xx]/.test(s) ? "라벨지 부착 X" : "라벨지 부착 부탁드립니다 ."}`, need };
    }
    nm = nm.replace(/\s+/g, " ").replace(/\s+\(/g, "(").trim();
    const u = bagUnit(s);
    const bags = u ? n * 1000 / u[0] : 0, k = Math.round(bags);
    if (!u || Math.abs(bags - k) > 1e-6) { need.push("빠렛 수"); return { line: `- ${nm} ${n}톤(빠렛 확인 필요)`, foot: `# ${nm} - ${n}톤 출고입니다.`, need }; }
    const p = Math.floor(k / u[1]), r = k % u[1], whole = Math.abs(n * 10 - Math.round(n * 10)) < 1e-9;
    const ton = whole || !p ? `${n}톤` : `${+(p * u[0] * u[1] / 1000).toFixed(2)}톤+${r}포`;
    return { line: `- ${nm} ${ton}(${[p && p + "p", r && r + "포"].filter(Boolean).join("+")})`, foot: `# ${nm} ${[p && p + "파레트", r && r + "포"].filter(Boolean).join("+")} - ${ton} 출고입니다.`, need };
  }
  const DO_SHORT = [["서울특별시", "서울"], ["서울시", "서울"], ["경기도", "경기"], ["강원특별자치도", "강원"], ["강원도", "강원"], ["충청남도", "충남"], ["충청북도", "충북"], ["전라남도", "전남"], ["전북특별자치도", "전북"], ["전라북도", "전북"], ["경상남도", "경남"], ["경상북도", "경북"], ["제주특별자치도", "제주"], ["제주도", "제주"], ["세종특별자치시", "세종"]];
  /** 주소 줄이기: 도 이름 짧게, 도로명 뒤 번지 뺌, 끝에 (동). known = 다른 글에서 찾은 동. 동을 모르면 "(동 확인)" */
  function facPlace(dest, known) {
    let s = placeText(dest); if (s === NEED) return { text: NEED, need: ["도착지"] };
    const d = DO_SHORT.find(x => s.startsWith(x[0])); if (d) s = d[1] + s.slice(d[0].length);
    s = s.replace(/^(부산|대구|인천|광주|대전|울산)(?:광역)?시/, "$1");
    const dm = /(?:^|[\s(,])([가-힣]{1,5}?)\d*동(?=주민센터|행정복지|[\s\d),]|$)/.exec(s), dong = dm ? dm[1] + "동" : String(known || "");
    const r = /^([^(]*?(?:로|길))\s*\d+(?:-\d+)?(?!\d)(?![가-힣\d]*길)/.exec(s);
    if (r) return { text: `${r[1].trim()}(${dong || "동 확인"})`, need: dong ? [] : ["동 이름"] };
    const l = /^([^(]*?[가-힣]+\d*(?:동|리))(?=[\s\d(]|$)/.exec(s);
    return l ? { text: l[1].trim(), need: [] } : { text: s, need: [] };
  }
  /** 공장 출고 글. ts = 같은 묶음 업무들(dispatchGroup) → { text, need: [확인할 것] } */
  function factoryText(ts, force) {
    force = force || ts[0].modePick;
    const k0 = loadKey(ts[0], force), mw = k0.mode || "(야상/당착 확인)", n = ts.length, need = new Set(), foot = [];
    const out = [`* ${md(k0.day) || NEED} ${mw} ${n}건`];
    ts.forEach((t, i) => {
      const d = t.details || {}, k = loadKey(t, force), items = facItems(d.product).map(facItem), pl = facPlace(d.dest, t.dong);
      if (!items.length) need.add("제품");
      items.forEach(x => { x.need.forEach(y => need.add(y)); foot.push(x.foot); }); pl.need.forEach(y => need.add(y));
      const half = k.a.h === null && (/(오전|오후)/.exec(String(d.arrive || "")) || [])[1];
      const at = k.a.h !== null ? hourText(k.a.h, k.a.mi) : half || NEED; if (at === NEED) need.add("도착 시각");
      const dd = dateObj(k.arr), day = k.arr && k.arr !== k.day ? `${dd.getUTCDate()}일(${dowOf(k.arr)}) ` : "";
      out.push("", `(${mw}${i + 1})`, ...(items.length ? items.map(x => x.line) : [`- ${NEED}`]), `=> ${pl.text} / ${day}${at} 도착`);
    });
    // # 줄은 (벽)/(바)를 안 붙임. 같은 이름이 벽·바닥 둘 다 있을 때만 남김
    const bare = x => x.replace(/\((?:벽|바)\)/g, ""), kinds = {};
    foot.forEach(x => { const m = /^# (.*?)\((벽|바)\)/.exec(x); if (m) (kinds[m[1]] = kinds[m[1]] || new Set()).add(m[2]); });
    const foots = foot.map(x => { const m = /^# (.*?)\((벽|바)\)/.exec(x); return m && kinds[m[1]].size > 1 ? x : bare(x); });
    out.push("", ...foots, "", `@ ${mw} ${n}건 송장 팩스로 보냈습니다.`, "@ 차량 수배 요청하였습니다.");
    return { text: out.join("\n"), need: [...need] };
  }
  // ---- v1.78 빌드켐(공주) 출고 문자: 준 양식(12/19·12/23·12/28 글). 당진은 factoryText 그대로 ----
  function isBuildchem(f, org) { return !!String(f || "").trim() && factoryLabel(f, org).names.some(n => /빌드[켐캠]|공주/.test(String(n))); }
  /** 제품 하나 → { name, qty, sum: [이름, "25.5톤(17PLT)"], need } */
  function bkItem(raw, han) {
    const s = String(raw).trim(), need = [], out = s.replace(/\([^()]*\)/g, " "), qs = [...out.matchAll(/(\d+(?:\.\d+)?)\s*(톤|말|세트)/g)];
    const q = qs.length === 1 ? qs[0] : null;
    let nm = (q ? s.replace(q[0], " ") : s).replace(/\([^()]*(?:벽|바닥|충진형|파레트|파렛트|팔레트|빠레트|빠렛|PLT|톤|\d\s*P)[^()]*\)|\(바\)/gi, " ").replace(/벽체용|바닥용|충진형/g, " ");
    nm = nm.replace(/(^|\s)W\s*(?:몰탈|모르타르)/g, "$1W몰탈").replace(/([가-힣A-Za-z0-9)]\s*)(?<!W)(?:몰탈|모르타르)/g, "$1 ").replace(/\s+/g, " ").replace(/\s+\(/g, "(").trim();
    if (!/[가-힣A-Za-z]/.test(nm)) { nm = NEED; need.push("제품명"); }
    if (!q) { need.push("수량"); return { name: nm, qty: NEED, sum: [nm, NEED], need }; }
    const n = +q[1], w = q[2];
    if (w === "세트") return { name: nm, qty: `${n}세트`, sum: [nm, `${n}세트`], need };
    if (w === "말") { const c = lidColor(s); if (!c) need.push("뚜껑색"); return { name: nm, qty: `${n}말 (${c || "뚜껑색 확인 필요"})`, sum: [nm, `${n}말`], need }; }
    const putty = /퍼티|PUTTY|바탕조정/i.test(s), use = /충진형/.test(s) ? "충진형" : /바닥|\(바\)/.test(s) ? "바닥용" : /벽/.test(s) || (!putty && (han || /메디콘|(?:V|브이)[\s-]*[쉴실]드/i.test(s))) ? "벽체용" : putty ? "" : FACT.use[prodKey(s)] || "용도 확인 필요";
    if (/확인/.test(use)) need.push("용도(벽체·바닥)");
    const em = /(\d+)\s*(?:파레트|파렛트|팔레트|빠레트|빠렛|PLT|P(?![A-Za-z]))/i.exec(s) || /(?:파레트|파렛트|팔레트|빠레트|빠렛)\s*(\d+)\s*개/.exec(s), ex = em ? +em[1] : null;
    const u = bagUnit(s), bags = u ? n * 1000 / u[0] : 0, k = Math.round(bags); let pl = "";
    if (!u || Math.abs(bags - k) > 1e-6) pl = ex ? `${ex}PLT` : "";
    else { const p = Math.floor(k / u[1]), r = k % u[1]; if (ex === null || ex === p || (r && ex === p + 1)) pl = [p && p + "PLT", r && r + "포"].filter(Boolean).join("+"); }
    if (!pl) { need.push("빠렛 수"); pl = "빠렛 확인 필요"; }
    return { name: nm + (use ? ` (${use})` : ""), qty: `${n}톤 (${pl})`, sum: [nm, `${n}톤(${pl})`], need };
  }
  /** 빌드켐 도착지: 안 줄임('서울'은 placeText가 붙임), 괄호 앞 한 칸 */
  function bkPlace(dest) {
    const s = placeText(dest);
    return s === NEED ? s : s.replace(/([^\s(])\(/g, "$1 (");
  }
  /** ts = 같은 묶음 업무들(carDone = 준이 확인한 차가 다 찼음), me = {name, phone}, extra = 앞서 보낸 뒤 늘어난 건만 → { text, need } */
  function buildchemText(ts, me, extra, force) {
    force = force || ts[0].modePick;
    const k0 = loadKey(ts[0], force), mw = k0.mode || "(야상/당착 확인)", n = ts.length, need = new Set(), sums = [], cnt = {}, ex = extra ? "추가" : "";
    const ks = ts.map(t => loadKey(t, force)), late = ks.map(k => (k.day && k.arr && k.arr >= addDays(k.day, 2) ? dowOf(k.arr) : ""));   // 토요일 상차·월요일 도착
    const noInv = ts.map(t => /송장\s*(없음|X|x|미발행)/.test(String((t.details || {}).note || "")));
    const same = late.every(x => x === late[0]), head = same && !late[0] ? `${mw} 출고` : "출고";
    const name = String((me || {}).name || "").trim(), phone = String((me || {}).phone || "").trim(); if (!name || !phone) need.add("업체명·연락처(설정)");
    const out = [`* ${md(k0.day) || NEED} ${ex ? ex + " " : ""}${head} ${n}건${same && late[0] ? ` (${late[0]}요일 도착)` : ""}`, "", `업체명 : ${name || NEED}`, `연락처 : ${phone || NEED}`, "", "-----------"], tags = [];
    ts.forEach((t, i) => {
      const d = t.details || {}, k = ks[i], lab = late[i] ? `${late[i]}도착${ex}` : ex + mw, its = facItems(d.product).map(x => bkItem(x, finKind(t) === "han")), pl = bkPlace(d.dest);
      cnt[lab] = (cnt[lab] || 0) + 1; tags.push(lab + cnt[lab]);
      if (!its.length) { need.add("제품"); its.push({ name: NEED, qty: NEED, sum: [NEED, ""], need: [] }); }
      if (pl === NEED) need.add("도착지");
      const half = k.a.h === null && (/(오전|오후)/.exec(String(d.arrive || "")) || [])[1], at = k.a.h !== null ? hourText(k.a.h, k.a.mi) : half || NEED; if (at === NEED) need.add("도착 시각");
      const dd = dateObj(k.arr), inv = noInv[i] ? null : invoiceTons(d.note);
      out.push("", `(${lab}${cnt[lab]})`);
      its.forEach(x => { x.need.forEach(y => need.add(y)); sums.push(x.sum); out.push(`제품명 : ${x.name}`, `수량 : ${x.qty}`); });
      out.push(`도착지 : ${pl}`, `도착시간 : ${dd ? `${dd.getUTCDate()}일(${dowOf(k.arr)}) ` : ""}${at}`, "출고번호 : 미기재");
      if (noInv[i]) out.push("특이사항 : 송장 없음"); else if (inv !== null) out.push(`특이사항 : 송장 표기 ${inv}톤`);
    });
    const g = []; sums.forEach(([a, b]) => { const l = g.find(x => x[0] === a); if (l) l[1].push(b); else g.push([a, [b]]); });
    const has = noInv.filter(x => !x).length, none = tags.filter((x, i) => noInv[i]);
    out.push("", "# 참조사항", `1) ${g.map(x => [x[0], x[1].filter(Boolean).join(", ")].filter(Boolean).join(" ")).join(" / ")}${n > 1 ? ` - ${n}건` : ""} 출고 확인 부탁드립니다.`,
      !has ? "2) 이번 건은 송장 없이 출고됩니다." : `2) 송장 ${has > 1 ? has + "장 " : ""}아래 첨부합니다.${none.length ? ` (${none.join("·")} : 송장 없음)` : ""}`,
      ts.every(t => t.carDone) ? "3) 차량 배차 완료되어 입차 문자 발송 예정입니다." : "3) 차량 배차 중이며, 배차시 입차 문자 발송 예정입니다.");
    return { text: out.join("\n"), need: [...need] };
  }

  // ---- v1.58 출고 완료 글(준 12/24, 12/22·12/23에 실제로 보낸 글 모양) ----
  /** 어느 회사 양식인지: "han" 한강이앤씨 / "buk" 부국건업 / "" 그 밖(부국 양식 + 확인) */
  function finKind(t) { const c = [(t.details || {}).company, t.vendor].map(x => String(x || "")); for (const x of c) { if (/한강/.test(x)) return "han"; if (/부국/.test(x)) return "buk"; } return ""; }
  /** 제품 요약: "레아 모르타르 18톤" → "레아 18톤", "리파인(벽체용) 16톤" → "리파인(벽) 16톤" */
  function finProd(product) {
    const out = facItems(product).map(x => x.replace(/\([^()]*(?:파레트|빠렛|PLT|\d\s*[Pp])[^()]*\)/gi, " ").replace(/\(\s*벽체용?\s*\)|벽체용/g, "(벽)").replace(/\(\s*바닥용?\s*\)|바닥용/g, "(바)")
      .replace(/([가-힣A-Za-z0-9)])\s*(?:몰탈|모르타르)/g, (m, a, i, all) => (/(^|\s)W$/.test(all.slice(0, i + 1)) ? a + "몰탈" : a)).replace(/\s+/g, " ").replace(/\s+\(/g, "(").trim()).filter(Boolean);
    return out.join(", ") || NEED;
  }
  /** 도착지 요약: 준이 쓰는 말 = 서울은 구 이름(서초·관악·동대문), 마곡·번2동은 동 이름, 지방은 시·군 */
  function finPlace(dest) {
    const one = s => {
      const dong = /마곡(?=\d*동|\s|$)|번\d?동/.exec(s.replace(/마곡(?=서로|중앙|동로)/g, "")); if (dong) return dong[0];
      const g = SEOUL_GU.find(x => s.includes(x)); if (g && !/^(부산|대구|인천|광주|대전|울산)/.test(s)) return g.length > 2 ? g.slice(0, -1) : g;
      const w = s.replace(/\([^)]*\)/g, " ").replace(/^(서울특별시|서울시?)\s*/, "").trim().split(/\s+/).filter(Boolean);
      if (/^(부산|대구|인천|광주|대전|울산)/.test(w[0] || "")) return [w[0].slice(0, 2), w[1]].filter(Boolean).join(" ");
      if (w.length > 1 && DO_SHORT.some(x => w[0] === x[0] || w[0] === x[1])) w.shift();
      return (w[0] || "").replace(/^([가-힣]{2,})(?:시|군|구)$/, "$1");
    };
    return [...new Set(String(dest || "").split(/\s+\/\s+/).map(x => one(x.trim())).filter(Boolean))].join("·") || NEED;
  }
  /** 업무들 → { text, need }. kind "han" = 상차일·공장별 묶음, 그 밖 = 제품 + 차량정보. 넣을 업무는 부르는 쪽이 고름 */
  /** v3.15 완료 글에 적는 날 = 상차일. 업무 날짜가 계산보다 앞이면 업무 날짜(도착 날짜로 등록된 건만 그 전날) */
  function finDay(t) { const k = loadKey(t); return t.date && k.day && t.date < k.day ? t.date : k.day || t.date || ""; }
  function finText(ts, kind, org) {
    const need = new Set(), chk = (v, n) => { if (v.includes(NEED)) need.add(n); return v; };
    if (!ts.length) return { text: "", need: [] };
    const row = t => `${chk(finProd((t.details || {}).product), "제품")} - ${chk(finPlace((t.details || {}).dest), "도착지")}`;
    if (kind === "han") {
      const g = new Map(), order = (org || []).map(o => o.rawName);
      ts.forEach(t => { const f = loadKey(t).factory; if (!f) need.add("출고 공장"); g.set(f, [...(g.get(f) || []), t]); });
      const at = f => { const i = order.indexOf(f); return i >= 0 ? i : f ? 98 : 99; };
      const out = [`* ${md(finDay(ts[0])) || NEED} 출고 완료 ${ts.length}건`];
      [...g.keys()].sort((a, b) => at(a) - at(b)).forEach(f => { out.push("", `● ${f || "공장 " + NEED} 출고 ${g.get(f).length}건 완료`); g.get(f).forEach((t, i) => out.push(`${i + 1}) ${row(t)}`)); });
      return { text: out.join("\n"), need: [...need] };
    }
    const cars = t => { const c = carLamp(t).cars; if (!c.length) { need.add("차량"); return [NEED]; } return c.map(({ c: x, ok }) => { if (!x.plate) need.add("차량번호"); if (!x.phone) need.add("기사 연락처"); if (!ok) need.add("차량(배차확인 전)"); return `${x.plate || NEED} / ${x.phone || NEED}`; }); };
    if (ts.length === 1) { const d = ts[0].details || {}; return { text: [`* ${chk(finProd(d.product), "제품")} 출고 완료 - ${chk(finPlace(d.dest), "도착지")}`, "(차량정보)", ...cars(ts[0])].join("\n"), need: [...need] }; }
    const nm = [...new Set(ts.map(t => finProd((t.details || {}).product).replace(/\s*\d.*$/, "")))];
    return { text: [`* ${nm.length === 1 && nm[0] !== NEED ? nm[0] + " " : ""}${ts.length}건 출고 완료`, ...ts.flatMap((t, i) => ["", `${i + 1}) ${row(t)}`, "(차량정보)", ...cars(t)])].join("\n"), need: [...need] };
  }
  // ---------- v1.68 거래처 옆 머리말(준 12/25): 한강이앤씨(생산관련)·진성엔지니어링(원료주문) ----------
  const HEAD_CAT = { "출고": "출고관련", "생산": "생산관련", "배차": "배차관련", "원료입고": "원료입고", "액상입고": "액상입고", "지대입고": "지대입고" };
  const HEAD_ORDER = { "원료입고": "원료주문", "액상입고": "액상주문", "지대입고": "지대주문" };
  // 종류가 기타일 때 글에서 찾는 말(위에서부터 먼저 맞는 것). 아무것도 안 맞으면 머리말 없음
  const HEAD_WORDS = [[/몰드.*(발송|보내|요청|출고)/, "몰드발송"], [/(샘플|시편|시험체|공시체|견본).*(발송|보내|요청|출고)/, "샘플발송"], [/(원료|증점제|시멘트|FMC\d).*(주문|발주)/, "원료주문"], [/(지대|포대).*(주문|발주)/, "지대주문"], [/액상.*(주문|발주)/, "액상주문"],
    [/휴무|휴가/, "휴무안내"], [/협약|계약/, "업무협약"], [/견적/, "견적요청"], [/결제|입금|계산서|명세서/, "결제관련"], [/성적서|서류/, "서류요청"], [/생산/, "생산관련"], [/출고|납품/, "출고관련"]];
  /** 저장된 머리말이 없을 때: 종류 → 글. 준이 만든 종류(지스몰드발송 등)는 그 이름 그대로 */
  function autoHead(category, tag, text) {
    const c = String(category || "기타"), s = String(text || "").replace(/\s+/g, " ");
    if (tag === "배차") return HEAD_CAT["배차"];
    if (HEAD_ORDER[c] && /(주문|발주)/.test(s)) return HEAD_ORDER[c];
    if (HEAD_CAT[c]) return HEAD_CAT[c];
    if (c !== "기타") return c;
    const w = HEAD_WORDS.find(x => x[0].test(s)); return w ? w[1] : "";
  }
  /** "한강이앤씨(생산관련)" → {co, head}. 괄호가 없으면 head null. (주) 같은 법인 표시와 20자 넘는 괄호는 회사 이름의 일부 */
  function splitHead(v) {
    const s = String(v || "").trim(), m = /^(.*?)\s*\(([^()]{1,20})\)$/.exec(s);
    return m && m[1] && !/^(주|유|합|사|재|합자|유한|사단|재단)$/.test(m[2].replace(/\s/g, "")) ? { co: m[1].trim(), head: m[2].trim() } : { co: s, head: null };
  }
  /** 화면에 보일 머리말. 준이 쓴 것 → 저장된 것 → 종류·글. 거래처를 모르거나 거래처 칸에 이미 괄호 말이 있으면 없음 */
  function headOf(x, vendor, text) {
    if (!vendor || vendor === "미확인" || splitHead(vendor).head) return "";
    if (x.head_by) return String(x.head || "");
    return String(x.head || "") || autoHead(x.category, x.tag, text);
  }
  window.BiseoMsg = { missDone, isOff, finDay, setFacts, prodKey, noteLoadTime, isBuildchem, buildchemText, palletLine, autoHead, splitHead, headOf, finKind, finProd, finPlace, finText, factoryText, facItem, facItems, facPlace, lidColor, dispTag, stripDisp, catText, factoryOfName, shipVendor, destKey, bareGu, dateArr, isCarChange, contactKey: (...a) => contactKey(...a), shipSteps, isCheckShip, noCar, noCarDay, noCarWhy, parseArrive, hourText, placeText, palletsOf, invoiceTons, receiverText, factoryLabel, loadTimeFor, confirmText, loadKey, modeWord, dispatchText, dispatchGroup, parseCars, matchCars, carScore, dayFits, dongClash, textEvents, carName, ipchaText, ipchaGroup, ipchaGroupKey, pendingDispatch, dispatchSent, phoneFmt, PLATE_RE, detailLine, parseSentDispatch, sameJob, BRANDLESS, isDispatchable, planWhy, skippedDispatch, shipDayFix, carsWanted, carNeed, carKey, carOks, carLamp, CAR_MAX, shipLines, spacePlaces, sameShip, dupLoser, useSet, useMiss, contentSync, realSent, areaText, loadTimeFor };
  // v1.35 출고 확인 칸(모양 검사). v1.56 'o' 출고확인문자 · '1' 배차문자 · 'f' 공장출고문자 · '2' 배차확인(이 대수로 끝)
  function checksOf(x) {
    const o = {}; if (!x || typeof x !== "object") return o;
    ["1", "2", "o", "f"].forEach(k => { const c = x[k]; if (c && typeof c === "object" && typeof c.on === "boolean") o[k] = { on: c.on, by: c.by === "auto" ? "auto" : "준", at: typeof c.at === "string" ? c.at.slice(0, 40) : "", ...(typeof c.old === "string" ? { old: c.old.slice(0, 40) } : {}), ...(Array.isArray(c.cars) ? { cars: c.cars.map(String).slice(0, 30) } : {}) }; });
    return o;
  }
  // v1.12 업무 칸: 정해진 칸만, 글은 escape (raw = 고치기 창용 원래 값)
  // v1.33 업무 배차 칸: 모양 검사만(글은 화면에서 escape)
  function dispOf(x) {
    if (!x || typeof x !== "object" || !["완료", "재확인", "떼기"].includes(x.state)) return null;
    const s = k => typeof x[k] === "string" ? x[k].slice(0, 120) : "";
    const out = { state: x.state, by: x.by === "준" ? "준" : "auto", plate: s("plate"), name: s("name"), phone: s("phone"), driver: s("driver"), tons: s("tons"), place: s("place"), note: s("note"), msg_id: s("msg_id"), msg_at: s("msg_at"), set_at: s("set_at") };
    // v1.33.1 차량 여러 대(v1.56 최대 30). 옛 값 = 맨 위 칸 1대
    const c1 = c => { const g = k => typeof c[k] === "string" ? c[k].slice(0, 60) : ""; return { plate: g("plate"), name: g("name"), phone: g("phone"), driver: g("driver"), tons: g("tons"), msg_id: g("msg_id"), msg_at: g("msg_at"), ok_at: g("ok_at") }; };
    if (+x.v === 2) out.v = 2;
    out.cars = Array.isArray(x.cars) && x.cars.length ? x.cars.filter(c => c && typeof c === "object").slice(0, CAR_MAX).map(c1)
      : (out.plate || out.driver ? [c1(out)] : []);
    return out;
  }
  const DET_KEYS = ["factory", "company", "product", "arrive", "dest", "receiver", "phone", "note"];
  function detRaw(x) {
    const o = {};
    if (x && typeof x === "object") DET_KEYS.forEach(k => { const v = x[k]; if (typeof v === "string" && v.trim()) o[k] = v.trim().slice(0, 200); });
    return o;
  }
  // v1.17 통화 건별 요약: 문자열만, 5개, 80자, escape
  function cleanPts(x) { return (Array.isArray(x) ? x : []).filter(v => typeof v === "string" && v.trim()).slice(0, 5).map(v => esc(Array.from(v.trim()).slice(0, 80).join(""))); }
  function detEsc(x) { const o = detRaw(x), e = {}; Object.keys(o).forEach(k => { e[k] = esc(o[k]); }); return e; }
  const CHAT_DET = [["product", "제품"], ["arrive", "도착"], ["dest", "도착지"], ["receiver", "인수자"], ["phone", "전화"], ["factory", "공장"], ["company", "회사"], ["note", "참조"]];   // v1.55 추가 카드의 칸
  const SRC = { sms: ["문자", "💬"], kakao: ["카톡", "💛"], call: ["통화", "📞"], chat: ["AI 대화", "🤖"] };
  function src(s) { return SRC[s] || ["기타", "📌"]; }
  const AI_NAME = { claude: "Claude", gemini: "Gemini", gpt: "GPT", cloudflare: "Cloudflare" };
  function kst(ts) {
    const d = new Date(ts);
    const p = n => String(n).padStart(2, "0");
    return { date: `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`, time: `${p(d.getHours())}:${p(d.getMinutes())}` };
  }

  function setStatus(state, text) {
    window.dispatchEvent(new CustomEvent("biseo-cloud", { detail: { state, text } }));
  }

  // DB 행 → 화면 배열 (화면에 넣는 글자는 모두 escape)
  let lastData = null;
  function applyData(d) {
    lastData = d;
    const props = d.proposals || [];
    const out = {};
    const caseById = {};
    (d.cases || []).forEach(c => { caseById[c.id] = c; });
    // 묶음에 이미 등록된(정상) 업무가 있으면 → 승인 시 그 업무를 고침
    const caseOfProp = {};
    props.forEach(p => { if (p.case_id) caseOfProp[p.id] = p.case_id; });
    // v1.5: 승인 때 고칠 업무 = 그 묶음의 정상·자동 업무 중 미완료 우선, 가장 최근 것 (서버와 같은 규칙, 직접 등록 업무 제외)
    const caseTarget = {};
    (d.tasks || []).filter(t => t.status === "정상" && (t.origin || "자동") === "자동" && t.proposal_id && caseOfProp[t.proposal_id])
      .forEach(t => {
        const cid = caseOfProp[t.proposal_id], cur = caseTarget[cid];
        const better = !cur || (cur.done && !t.done) || (cur.done === t.done && String(t.created_at || "") > String(cur.created_at || ""));
        if (better) caseTarget[cid] = t;
      });
    const caseHasTask = new Set(Object.keys(caseTarget));
    // v1.11.1: 카드가 가리킨 등록 업무(직접 등록 포함) · 같은 날 같은 거래처 업무(⚠ 표시용)
    const liveTasks = (d.tasks || []).filter(t => t.status === "정상" && !t.hidden_at);
    const taskById = {}; liveTasks.forEach(t => { taskById[t.id] = t; });
    const vnorm = v => String(v || "").replace(/\([^)]*\)/g, "").replace(/[^0-9A-Za-z가-힣]/g, "").toLowerCase();
    const orgRaw = (d.settings && d.settings.org) || {}, shipV = t => window.BiseoMsg.shipVendor(t.vendor, t.details, t.category, dispTag(t.tag, t.category), orgRaw), ct = (t, k) => catText(t[k], t.category);   // v1.42 공장은 거래처로 안 보임(DB 값은 그대로)
    const tgt = t => ({ id: t.id, date: day(t.task_date), vendor: esc(shipV(t)), summary: esc(ct(t, "content")), done: !!t.done,
      category: catOk(t.category) ? t.category : null, direct: (t.origin || "자동") === "직접" });
    const targetOf = p => (p.case_id && caseTarget[p.case_id]) ? tgt(caseTarget[p.case_id])
      : (p.ref_task_id && taskById[p.ref_task_id]) ? tgt(taskById[p.ref_task_id]) : null;
    const sameDayOf = (p, target) => {
      const vn = vnorm(shipV(p));
      if (!vn || vn === "미확인" || !p.target_date) return [];
      return liveTasks.filter(t => t.task_date === p.target_date && vnorm(shipV(t)) === vn && (!target || t.id !== target.id))
        .slice(0, 2).map(t => ({ date: day(t.task_date), vendor: esc(t.vendor || ""), summary: esc(ct(t, "content").slice(0, 40)), direct: (t.origin || "자동") === "직접" }));
    };
    // v1.18.1 카톡 방: 카드 원문(첫 메시지)의 방 이름. 단톡방 = "방이름", 1:1 = "1:1" (받은 카톡만, 원문이 최근 500개 안에 있을 때)
    const rawById = {}; (d.raw_messages || []).forEach(m => { rawById[m.id] = m; });
    const roomOf = p => {
      if (p.source !== "kakao" || !Array.isArray(p.origin_ids)) return "";
      const m = p.origin_ids.map(id => rawById[id]).find(x => x && x.source === "kakao" && !x.outgoing);
      return !m ? "" : m.room ? esc(String(m.room).slice(0, 30)) : "1:1";
    };
    // v1.24 카드 대표 보낸 사람(받은 메시지에서 가장 많이 나온 이름) → 사람
    const pNm = pNames((d.settings && d.settings.org) || {}, d.aliases || []), cos = peerCos(d.settings && d.settings.org, d.settings && d.settings.always_senders);
    const personInfo = p => {
      const ms = (Array.isArray(p.origin_ids) ? p.origin_ids : []).map(id => rawById[id]).filter(Boolean);
      let ps = pickSender(ms);
      if (!ms.length) { const so = sentFromOrigin(p.origin_text); if (so && !/\]\s*상대:/.test(p.origin_text)) return { person: "", out: true, outLine: so, peers: [] }; ps = { sender: senderFromOrigin(p.origin_text), outgoing: false }; }
      if (ps.outgoing) return { person: "", out: true, peers: ms.map(m => ({ source: m.source, sender: m.sender, room: m.room, outgoing: !!m.outgoing })) };
      if (!ps.sender) return { person: "", out: false };
      let who = /^번호 끝 \d{1,4}$/.test(ps.sender) ? ps.sender : personOf(ps.sender, pNm, p.vendor);
      // v3.20 보낸 사람이 카드의 거래처와 다른 회사면 회사 이름도(예: 발주 회사 카드에 공장 사람이 보낸 글)
      const flat = String(ps.sender).replace(/\s+/g, ""), co = who && peerCo(flat, cos), v = String(shipV(p) || "").replace(/\s+/g, ""), o1 = (d.settings && d.settings.org) || {};
      if (co && !(v && v !== "미확인" && (v.includes(co) || co.includes(v) || (factoryOfName(co, o1) && factoryOfName(co, o1) === factoryOfName(v, o1))))) who = co + " " + (personOf(flat.slice(co.length), pNm, "") || who);
      return { person: esc(who || ""), out: false };
    };
    // v1.30 입차 문자: 최근 3일 문자·카톡 중 차량번호 있는 글(준이 보낸 입차 안내·배차 문자 빼고). 글 그대로 = 화면엔 textarea.value로만
    const carCut = Date.now() - 3 * 86400000;
    const carMsgs = (d.raw_messages || []).filter(m => (m.source === "sms" || m.source === "kakao") && typeof m.body === "string" && Date.parse(m.sent_at || 0) >= carCut)
      .filter(m => { const re = window.BiseoMsg && window.BiseoMsg.PLATE_RE; if (!re) return false; re.lastIndex = 0; const ok = re.test(m.body); re.lastIndex = 0; return ok; })
      .filter(m => !(m.outgoing && /입차\s*안내|상차지\s*:/.test(m.body)))
      .slice(0, 60).map(m => ({ id: String(m.id), body: m.body.slice(0, 2000), date: kst(m.sent_at).date, at: m.sent_at || "", jj: !m.outgoing && /전진물류/.test(String(m.sender || "")) }));   // v1.33 jj = 전진물류가 보낸 글
    // v1.89 입차 시각을 찾을 글(문자·카톡·통화, 최근 3일)
    out.timeMsgs = (d.raw_messages || []).filter(m => typeof m.body === "string" && Date.parse(m.sent_at || 0) >= carCut && (/입차|\d\s*시|\d:\d\d/.test(m.body) || (m.source !== "call" && BiseoMsg.parseCars(m.body, "", []).length))).slice(0, 300)
      .map(m => { const who = String(m.sender || "").replace(/[\u2066-\u2069]/g, ""), n = /0?1[016789][\s.\-]?\d{3,4}[\s.\-]?\d{4}/.exec(who); return { body: m.body.slice(0, 4000), at: m.sent_at || "", date: kst(m.sent_at).date, src: m.source, out: !!m.outgoing, who, tel: n ? n[0] : "", jj: !m.outgoing && /전진물류/.test(who) }; });
    const carIdSet = new Set(carMsgs.map(m => m.id));
    out.carMsgs = carMsgs;
    out.propCars = {}; props.forEach(p => { const ids = (Array.isArray(p.origin_ids) ? p.origin_ids : []).map(String).filter(id => carIdSet.has(id)); if (ids.length) out.propCars[String(p.id)] = ids; });
    // v1.30 배차 문자 받는 번호 후보: 보낸 이름 "이름 (01012345678)" 모양(통화) → 최근 먼저, 휴대폰 번호만
    const seenNum = new Set(); out.contacts = [];
    (d.raw_messages || []).forEach(m => { const mm = /^(.{1,40}?)\s*\((01[016789]\d{7,8})\)\s*$/.exec(String(m.sender || "").replace(/[\u2066-\u2069]/g, "").trim()); if (mm && !seenNum.has(mm[2]) && out.contacts.length < 50) { seenNum.add(mm[2]); out.contacts.push({ name: mm[1].trim(), num: mm[2] }); } });
    // v1.37 연락 정리: 카드 ↔ 원래 연락(승인 대기 이동·회사 찾기). 화면에 쓸 글은 escape
    out.propOrigins = props.filter(p => Array.isArray(p.origin_ids) && p.origin_ids.length).map(p => ({ id: String(p.id), status: p.status, by: p.route_by || "", vendor: String(p.vendor || ""), ids: p.origin_ids.map(String) }));
    // v3.4 장부앱에서 보낸 카드(장부앱 서버가 details.ledger 에 적음). 글은 여기서 escape
    const ledOf = p => { const l = p && p.details && p.details.ledger; if (!l || typeof l !== "object" || !Array.isArray(l.fields)) return null; const k = kst(l.at || p.created_at);
      return { act: ["새로", "고침", "뺌"].includes(l.act) ? l.act : "고침", at: esc((k.date === kst(new Date().toISOString()).date ? "" : k.date.slice(5).replace("-", "/") + " ") + k.time), rows: l.fields.filter(x => x && typeof x === "object").slice(0, 20).map(x => ({ k: esc(String(x.k || "")), a: esc(String(x.a == null ? "" : x.a)), b: esc(String(x.b == null ? "" : x.b)), only: l.act === "새로" || x.f === "gone" || x.f === "made" })) }; };
    const ledSrc = p => ledOf(p) ? ["장부앱", "📒"] : src(p.source);
    const ledTask = {}; props.forEach(p => { if (p.status === "등록됨" && ledOf(p)) { ledTask["p" + p.id] = true; if (p.ref_task_id) ledTask[p.ref_task_id] = true; } });
    // v3.12 승인해 반영한 장부앱 변경: 업무마다 마지막에 이어진 장부앱 고침을 하나로 합쳐 앞→뒤로 보임. 그 뒤 연락으로 또 고쳤으면 안 만듦
    const upd = {}; props.filter(p => p.status === "등록됨" && p.ref_task_id).sort((a, b) => Date.parse(a.updated_at || 0) - Date.parse(b.updated_at || 0)).forEach(p => (upd[p.ref_task_id] = upd[p.ref_task_id] || []).push(p));
    const chgOf = id => { const list = upd[id] || [], run = []; for (let i = list.length - 1; i >= 0; i--) { const l = ledOf(list[i]); if (!l) break; run.unshift(l); }
      if (!run.length) return null;
      const m = new Map(); run.forEach(l => l.rows.forEach(r => { const o = m.get(r.k); m.set(r.k, o ? { k: r.k, a: o.a, b: r.b, only: r.only } : { ...r }); }));
      const rows = [...m.values()].filter(r => r.only || r.a !== r.b), last = run[run.length - 1];
      return rows.length ? { act: last.act, at: last.at, rows } : null; };
    const toPend = p => ({
      led: ledOf(p), refGone: !!(p.ref_task_id && !taskById[p.ref_task_id]),
      room: roomOf(p), srcName: ledSrc(p)[0], srcIcon: ledSrc(p)[1], ...(pi => ({ person: pi.person, sentByMe: pi.out, sentLine: () => pi.out ? pi.outLine || sentTo(pi.peers, cos, uiJson("biseo_sent_main", {})) : "" }))(personInfo(p)),
      id: p.id, channel: dispTag(p.tag, p.category) || src(p.source)[0], icon: dispTag(p.tag, p.category) ? "🚚" : src(p.source)[1], type: esc(p.kind) + (p.status === "미확인" ? " · 미확인" : ""),
      vendor: esc(shipV(p) || "미확인"), summary: esc(ct(p, "summary")), date: day(p.target_date),
      savedHead: p.head || "",   // v1.68 AI가 지은 머리말(화면은 propHd)
      title: typeof p.title === "string" ? esc(p.title.slice(0, 40)) : "",   // v1.18 에이닷식 한 줄 제목
      origin: esc(p.origin_text || "원문 없음"), raw: { vendor: shipV(p), summary: ct(p, "summary"), date: day(p.target_date) },
      unsure: p.status === "미확인",
      recs: window.Phone ? (Array.isArray(p.origin_ids) ? p.origin_ids : []).map(id => rawById[id]).filter(m => m && m.source === "call").map(m => Phone.rec(m.source, m.sender, m.sent_at)) : [],   // v2.2 녹음 듣기
      carIds: (Array.isArray(p.origin_ids) ? p.origin_ids : []).map(String).filter(id => carIdSet.has(id)),   // v1.30 차량 정보 글(입차 문자)
      isChange: !!(p.case_id && caseHasTask.has(p.case_id)) || !!(p.ref_task_id && taskById[p.ref_task_id]),
      category: catOk(p.category) ? p.category : null,   // v1.7.1: AI가 정한 종류(없으면 null)
      tag: dispTag(p.tag, p.category),   // v1.7.2 항상 등록할 보낸 사람(배차)
      details: detEsc(p.details),   // v1.12 업무 칸
      items: (Array.isArray(p.items) ? p.items : []).filter(x => x && typeof x.summary === "string" && x.summary.trim()).slice(0, 9).map(x => ({   // v1.69 한 통화의 건별 값(원래 글 → 화면에서 escape)
        content: x.summary, category: catOk(x.category) ? x.category : null, vendor: typeof x.vendor === "string" ? x.vendor : "", date: day(x.date) || "", head: typeof x.head === "string" ? x.head : "",
        details: detRaw(x.details), task: x.ref_task && taskById[x.ref_task] && taskById[x.ref_task].status === "정상" ? x.ref_task : null })),
      rawFactory: detRaw(p.details).factory || "",   // v1.25 승인 대기 출고 공장(비교·선택용 원래 값)
      rawDetails: detRaw(p.details), rawSummary: ct(p, "summary"),   // v1.26 공장 추천용(화면에 직접 안 씀)
      target: targetOf(p),
      sameDay: sameDayOf(p, targetOf(p)),
      caseTitle: p.case_id && caseById[p.case_id] ? esc(caseById[p.case_id].title) : "",
      caseSteps: p.case_id && caseById[p.case_id] ? (caseById[p.case_id].steps || []).length : 0,
      ai: p.ai_model ? esc((AI_NAME[p.ai_provider] || p.ai_provider || "AI") + (p.ai_fallback ? " (대체)" : "")) : ""
    });
    out.pendingProposals = props.filter(p => p.status === "제안됨" || p.status === "미확인").map(toPend);
    // v1.84 자동으로 연락 정리에 간 연락 중 아직 확인 안 한 것(최근 14일)
    const chkFrom = Date.now() - 14 * 86400000;
    out.checkCards = props.filter(p => p.status === "연락정리" && p.route_by === "ai" && !p.route_seen_at && Date.parse(p.created_at) > chkFrom).map(p => ({ ...toPend(p), why: esc(p.route_why || ""), at: kst(p.created_at) }));
    if (window.BiseoDelay) { try { const o1 = (d.settings && d.settings.org) || {}; out.delays = BiseoDelay.find(props, d.tasks || [], v => factoryOfName(v, o1)); } catch (e) { console.error("delay", e); } }   // v2.2 일정 밀림 연락
    out.rejectedItems = props.filter(p => p.status === "거절" || p.status === "연락정리").map(p => ({
      id: p.id, channel: ledSrc(p)[0], icon: ledSrc(p)[1], vendor: esc(p.vendor || "미확인"), routed: p.status === "연락정리",   // v1.39 연락 정리로 넘김
      summary: esc(ct(p, "summary")) + (p.status === "연락정리" ? (p.route_to === "약속" ? " (챙길 약속으로 이동)" : p.route_to === "메모" ? " (업무 메모로 이동)" : p.route_by === "ai" ? " (연락 정리로 자동 분류)" : " (연락 정리로 넘김)") : " (거절됨)"), date: day(p.target_date) || kst(p.updated_at).date, origin: esc(p.origin_text || "")
    }));
    // v1.39 인수자 → 회사 기억(DB 043, 글은 화면에서 escape)
    out.coPeople = (Array.isArray(d.settings && d.settings.co_people) ? d.settings.co_people : []).filter(x => x && typeof x.name === "string" && typeof x.company === "string");
    // v1.26 진행 메모: 업무(제안) → 묶음 → 업무 만든 뒤 붙은 단계(알림만 포함), 최근 10개, 글은 escape
    const propById = {}; props.forEach(p => { propById[p.id] = p; });
    const memoByTask = {}; props.forEach(p => { if (p.route_to === "메모" && p.route_task) (memoByTask[p.route_task] = memoByTask[p.route_task] || []).push(p); });
    const memoOf = t => {
      const p = t.proposal_id && propById[t.proposal_id]; const c = p && p.case_id && caseById[p.case_id];
      const moved = (memoByTask[t.id] || []).map(x => { const k = kst(x.created_at); return { icon: src(x.source)[1], ch: src(x.source)[0], when: esc(k.date.slice(5).replace("-", "/") + " " + k.time), text: esc(String(ct(x, "summary")).replace(/^변경:\s*/, "").slice(0, 160)) }; });   // v1.84 준이 메모로 옮긴 연락
      if (!c || !Array.isArray(c.steps)) return moved;
      const t0 = Date.parse(t.created_at || 0) || 0;
      return c.steps.filter(st => st && st.at && Date.parse(st.at) > t0 + 1000)
        .sort((a, b) => Date.parse(a.at) - Date.parse(b.at)).slice(-10)
        .map(st => { const k = kst(st.at); return { icon: src(st.ch)[1], ch: src(st.ch)[0], when: esc(k.date.slice(5).replace("-", "/") + " " + k.time), text: esc(String(st.text || "").slice(0, 60)) }; }).concat(moved);
    };
    const hd = (x, k) => window.BiseoMsg.headOf({ head: x.head, head_by: x.head_by, category: x.category, tag: dispTag(x.tag, x.category) }, shipV(x), `${detRaw(x.details).product || ""} ${ct(x, k)}`);   // v1.68 머리말
    out.approvedTasks = (d.tasks || []).map(t => ({
      head: esc(hd(t, "content")), rawHead: hd(t, "content"), headSaved: { head: t.head || null, by: t.head_by || null },
      led: !!(ledTask[t.id] || t.proposal_id && ledTask["p" + t.proposal_id]),   // v3.4 장부앱에서 고치거나 넣은 업무
      chg: chgOf(t.id),   // v3.12 장부앱에서 고친 앞뒤 값
      id: t.id, vendor: esc(shipV(t)), summary: esc(ct(t, "content")), date: day(t.task_date), done: t.done, status: t.status,
      cancelKind: t.cancel_kind === "출고" ? "출고" : "", cancelReason: esc(t.cancel_reason || ""),   // v1.40 출고 취소
      proposalId: t.proposal_id, rawVendor: shipV(t), rawContent: t.content || "", rawCategory: t.category || "기타", auto: !!t.auto,   // v1.9.6 고치기 창용 원래 값
      origin: t.origin || (t.proposal_id ? "자동" : "직접"), source: t.source || "direct", category: t.category || "기타", tag: dispTag(t.tag, t.category),   // v1.5 / v1.7.2 tag
      details: detEsc(t.details), rawDetails: detRaw(t.details), detailsDone: t.details != null,   // v1.12 칸 (null = 아직 안 나눔)
      memo: memoOf(t),   // v1.26 진행 메모: 업무가 나온 묶음에 등록 뒤 붙은 단계(업무는 안 바뀜)
      time: t.task_time ? String(t.task_time).slice(0, 5) : "", callState: t.call_state || null, callSeen: !!t.call_seen_at,   // v1.27 비서 전화
      repeatDays: (Array.isArray(t.repeat_days) ? t.repeat_days : []).filter(x => Number.isInteger(x) && x >= 1 && x <= 7),   // v1.69 반복 요일(1=월)
      dispatch: dispOf(t.dispatch),   // v1.33 배차 완료(글은 화면에서 escape)
      createdAt: t.created_at || "",   // v1.34 같은 출고 의심(나중 것에 표시)
      checks: checksOf(t.checks)   // v1.35 출고 확인(v1.56 불 5개)
    }));
    // v1.56 보낸 문자 기록: 업무 id → [{id, kind, src, to, body, at, off, cars, n(그 글에 든 업무 수)}] 오래된 것부터. 글은 화면에서 escape
    const msgOf = {}, nOf = {}, linkOf = {};
    (d.task_msgs || []).forEach(m => { if (m && m.id) msgOf[m.id] = m; });
    (d.task_msg_links || []).forEach(l => { if (!msgOf[l.msg_id]) return; nOf[l.msg_id] = (nOf[l.msg_id] || 0) + 1; (linkOf[l.task_id] = linkOf[l.task_id] || []).push(l); });
    out.shipMsgs = {};
    Object.keys(linkOf).forEach(tid => { out.shipMsgs[tid] = linkOf[tid].map(l => { const m = msgOf[l.msg_id]; return { id: m.id, key: String(m.client_key || ""), kind: m.kind, src: m.src, to: String(m.to_name || ""), body: String(m.body || ""), at: m.sent_at || "", off: !!l.off_at, cars: Array.isArray(m.cars) ? m.cars.map(String) : [], n: nOf[m.id] }; }).sort((a, b) => Date.parse(a.at) - Date.parse(b.at)); });
    out.drivers = (Array.isArray(d.settings && d.settings.drivers) ? d.settings.drivers : []).filter(x => x && typeof x.name === "string").slice(0, 10)
      .map(x => ({ name: String(x.name).slice(0, 20), alias: Array.isArray(x.alias) ? x.alias.map(String).slice(0, 5) : [], plate: String(x.plate || "").slice(0, 20), phone: String(x.phone || "").slice(0, 20) }));
    out.archiveLogs = (d.raw_messages || []).concat(older).map(m => {
      const k = kst(m.sent_at);
      const who = m.outgoing ? "나 → " + (m.source === "kakao" ? (m.room || m.sender || "") : (m.sender || ""))   // v1.8 내가 보낸 것
        : m.source === "kakao" ? (m.room ? m.room + " · " : "") + (m.sender || "") : (m.sender || "");
      return { id: m.id, channel: src(m.source)[0], icon: src(m.source)[1], vendor: esc(who || "미확인"), date: k.date, time: k.time, text: esc(m.body), points: m.source === "call" ? cleanPts(m.points) : [], rec: window.Phone ? Phone.rec(m.source, m.sender, m.sent_at) : null, source: m.source, outgoing: !!m.outgoing, room: esc(m.room || m.sender || ""), roomKey: normRoom(m.room || "") };   // v1.9 roomKey = 비교용(화면에 안 씀)
    });
    // v1.29 배차 문자 상차시간 기본값: 준이 보낸 문자 중 "상차지" 있는 것(최근 먼저, 글 그대로 = 화면엔 textarea.value로만)
    out.sentDispatch = (d.raw_messages || []).filter(m => m.outgoing && typeof m.body === "string" && /상차지/.test(m.body)).slice(0, 30).map(m => ({ id: m.id, body: m.body, at: m.sent_at || "" }));   // v1.31 at = 같은 건 찾기 근거 시각
    out.outMsgs = (d.raw_messages || []).filter(m => m.outgoing && m.source !== "call" && typeof m.body === "string" && m.body.length >= 20 && Date.now() - Date.parse(m.sent_at || 0) < 3 * 86400000).map(m => ({ id: m.id, body: m.body, at: m.sent_at }));   // v2.1 카톡에서 마저 고친 글 찾기(learn.js)
    out.settings = mySettings = d.settings || null;
    out.callPerm = d.settings && d.settings.call_perm && typeof d.settings.call_perm === "object" ? d.settings.call_perm : null;   // v1.27 폰 권한
    // v1.28 내일 출고 점검 설정·제품 재고·최근 점검(글은 모두 escape)
    out.dayCheck = dayCheckCfg(d.settings && d.settings.day_check);
    out.stocks = (d.stocks || []).filter(x => x && typeof x.product === "string").map(x => ({
      id: x.id, product: esc(x.product), rawProduct: x.product, aliases: (Array.isArray(x.aliases) ? x.aliases : []).filter(a => typeof a === "string").map(esc),
      rawAliases: (Array.isArray(x.aliases) ? x.aliases : []).filter(a => typeof a === "string"), factory: x.factory ? esc(x.factory) : "", rawFactory: x.factory || "",
      tons: x.tons === null || x.tons === undefined ? null : Number(x.tons), plt: x.plt === null || x.plt === undefined ? null : Number(x.plt), perPlt: x.per_plt ? Number(x.per_plt) : null, fromMsg: x.src === "문자", fromBook: x.src === "장부", company: x.company ? esc(x.company) : "",   // v1.69 공장 재고 글
      asOf: x.src === "장부" && x.book_at ? kst(x.book_at) : x.as_of ? kst(x.as_of) : null }));   // v1.87 장부 줄은 장부를 저장한 때
    out.dayChecks = (d.day_checks || []).filter(c => !(c && ((typeof c.slot === "string" && c.slot.startsWith("놓침")) || (c.production && ["지남", "미배차", "완료확인"].includes(c.production.kind))))).map(cleanDayCheck).filter(Boolean).slice(0, 5);   // v1.35 놓친 업무 전화 행은 점검 아님
    out.missCall = missCallCfg(d.settings && d.settings.miss_call);   // v1.35
    out.ttsVoice = /^F[1-5]$/.test(String(d.settings && d.settings.tts_voice || "")) ? d.settings.tts_voice : "phone";   // v1.38 비서 전화 여자 목소리(Supertonic)
    // v1.12 공장·회사 목록 (글은 escape)
    const orgList = a => (Array.isArray(a) ? a : []).filter(x => x && typeof x.name === "string" && x.name.trim())
      .map(x => ({ name: esc(x.name.trim()), rawName: x.name.trim(), alias: (Array.isArray(x.alias) ? x.alias : []).filter(y => typeof y === "string" && y.trim()).map(y => y.trim()) }));
    const org0 = (d.settings && d.settings.org) || {};
    out.org = { factories: orgList(org0.factories), companies: orgList(org0.companies) };
    // 날짜별 통합: 묶음 날짜별 카드
    const ST = { "제안됨": "승인 대기", "미확인": "승인 대기(미확인)", "등록됨": "업무 등록됨", "거절": "거절", "대체됨": "변경됨", "연락정리": "연락 정리로 넘김" };
    out.integratedByDate = {};
    (d.cases || []).forEach(c => {
      if (c.hidden_at && Date.parse(c.hidden_at) >= Date.parse(c.updated_at || 0)) return;   // v1.9.5 지운 묶음(지운 뒤 새 메시지로 바뀌면 다시 보임)
      const ps = props.filter(p => p.case_id === c.id);
      const pending = ps.find(p => p.status === "제안됨" || p.status === "미확인");
      const done = ps.some(p => p.status === "등록됨");
      const day0 = day(c.case_date);
      (out.integratedByDate[day0] = out.integratedByDate[day0] || []).push({
        id: c.id, title: esc(c.title), vendor: esc(c.vendor || "미확인"),
        steps: (c.steps || []).map(st => ({ icon: src(st.ch)[1], ch: src(st.ch)[0], time: esc(st.time || ""), text: esc(st.text || "") })),
        finalText: esc(c.final_text || "최종 내용 미정"), targetDate: day(c.target_date),
        state: c.status === "종료" ? "종료" : pending ? ST[pending.status] : done ? "업무 등록됨" : "진행 중",
        pendingId: pending ? pending.id : null, cloud: true
      });
    });
    // v1.4 AI 대화: 최근 30개 (화면 글자는 escape, 카드 항목도 escape)
    // v3.14 비서 전화 말풍선 id → 그 전화의 업무(카드에서 건을 누르면 그 업무로)
    const UID = x => typeof x === "string" && /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(x), uids = a => (Array.isArray(a) ? a : []).filter(UID);
    out.callRefs = {};
    (d.day_checks || []).forEach(c => { if (!c || !UID(c.call_chat)) return; const p = c.production || {}, w = c.weather || {};
      out.callRefs[c.call_chat] = { kind: p.kind || "점검", day: day(c.day), ids: Array.isArray(p.ids) ? p.ids.map(x => UID(x) ? x : "") : [], weather: (Array.isArray(w.warns) ? w.warns : []).map(x => uids((x && x.tasks || []).map(t => t && t.id))), shorts: (Array.isArray(p.shorts) ? p.shorts : []).map(x => uids(x && x.keys)) }; });
    (d.tasks || []).forEach(t => { if (UID(t.call_chat)) out.callRefs[t.call_chat] = { kind: "업무", day: day(t.task_date), ids: [t.id], weather: [], shorts: [] }; });
    out.chat = (d.chat_messages || []).slice().reverse().map(m => ({
      id: m.id, role: m.role, text: esc(m.content), time: kst(m.created_at).time, date: kst(m.created_at).date,
      status: m.confirm_status || null,
      ai: m.role === "assistant" && m.ai_provider ? esc((AI_NAME[m.ai_provider] || m.ai_provider) + (m.ai_fallback ? " (대체)" : "")) : "",
      items: Array.isArray(m.confirm) ? m.confirm.map(x => {
        const a = x && x.action ? x.action : x;
        return { label: esc(x && x.label ? x.label : ""), type: a && a.type, before: esc(a && a.before || ""), after: esc(a && a.after || ""), remind: esc(a && a.remind_text || ""),
          title: esc(a && a.title || ""), diff: Array.isArray(a && a.diff) ? a.diff.map(d => esc(String(d))) : [], warn: esc(a && a.warn || ""),
          det: a && (a.type || "add") === "add" && a.details ? esc(CHAT_DET.map(([k, n]) => a.details[k] ? `${n} ${a.details[k]}` : "").filter(Boolean).join(" · ")) : "" };   // v1.52 바뀐 칸만
      }) : [],
      // v1.27 문자 초안(화면 글은 escape, raw = 복사·문자 앱용 원래 글)
      drafts: Array.isArray(m.drafts) ? m.drafts.filter(x => x && typeof x.text === "string" && x.text).slice(0, 4).map(x => ({ to: esc(String(x.to || "받는 곳 미정")), text: esc(x.text), raw: String(x.text) })) : []
    }));
    out.collectors = (d.devices || []).filter(v => v.kind === "collector").map(v => ({
      id: v.id, name: esc(v.name || "수집 앱"), blocked: !!v.blocked,
      lastSeen: v.last_seen ? kst(v.last_seen).date + " " + kst(v.last_seen).time : "아직 없음"
    }));
    window.setCloudData && window.setCloudData(out);
  }

  // v1.37 연락 정리 사람 열쇠: 카톡 단톡방 = "카톡방|방 이름", 1:1 카톡·문자·통화 = 이름(번호 꼬리 뗌, 같은 사람끼리 묶임), 이름 없으면 번호(숫자만)
  // v1.37.1 보낸 문자는 폰이 받는 사람을 못 읽고 화면 글자('메시지', '12월 21일 월요일', '모두 보기')를 넣음 → 사람 아님
  const SENT_JUNK = /^(메시지|모두\s*보기|대화|새\s*메시지|답장|편집됨|미확인\s*대화|채팅|검색|전송|전송됨|읽음|안\s*읽음|오늘|어제|(?:오전|오후)\s*\d{1,2}:\d{2}|\d{1,2}월\s*\d{1,2}일(\s*\(?.요일\)?)?|\d{4}[.\-/]\s*\d{1,2}[.\-/]\s*\d{1,2}\.?(\s*\(?.\)?)?)?$/;
  function contactKey(source, sender, room, outgoing, id) {
    const raw = String(sender || "").replace(/[\u2066-\u2069]/g, "").trim();
    if (source === "sms" && outgoing && id && SENT_JUNK.test(raw)) return "msg|" + String(id).slice(0, 60);
    if (source === "kakao" && String(room || "").trim()) return ("카톡방|" + String(room).replace(/\s+/g, " ").trim()).slice(0, 80);
    const name = raw.replace(/\s*\(?\+?\d[\d\s-]{6,}\)?\s*$/, "").replace(/\s+/g, " ").trim();
    if (name) return name.slice(0, 80);
    const num = raw.replace(/\D/g, "");
    return (num || "미확인").slice(0, 80);
  }
  // ---------- v1.43 기기끼리 맞추기: 화면에서 고른 것을 항목 1개 = 1줄(DB ui_state)로 ----------
  // set = 글 목록, rows = [{id, day}], map = {열쇠: 값}, one = 값 하나. 한 줄씩이라 두 기기가 동시에 바꿔도 서로 안 지움
  const UI_DEF = {
    biseo_dmatch_hide: ["dmatch_hide", "set"], biseo_notdup: ["notdup", "set"], biseo_delay_ok: ["delay_ok", "set"], biseo_step_ok: ["step_ok", "set"], biseo_dtodo_hide: ["dtodo_hide", "rows"],
    biseo_dispatch_mode: ["dispatch_mode", "map"], biseo_draft_edits: ["draft_edits", "map"], biseo_msg_edits: ["msg_edits", "map"], biseo_msg_learn: ["msg_learn", "map"], biseo_msg_cmp: ["msg_cmp", "map"],
    biseo_sent_main: ["sent_main", "map"],   // v3.20 같은 글을 둘에게 보낼 때 적을 사람
    biseo_kakao_room: ["kakao_room", "one"], biseo_dispatch_to: ["dispatch_to", "one"], biseo_fac_sender: ["fac_sender", "one"], "biseo-work-src": ["work_src", "one"], "biseo-work-cat": ["work_cat", "one"],
    "biseo-wf-open": ["wf_open", "one"], biseo_dtodo_fold: ["dtodo_fold", "one"], biseo_late_fold: ["late_fold", "one"], biseo_room_fold: ["room_fold", "one"], biseo_talk_ai: ["talk_ai", "one"]
  };
  const uiSeen = {};      // 서버 값의 바뀐 시각(ms): 기기 시계가 느려도 방금 바꾼 것이 이기게
  const uiRecent = {};    // 방금 올린 것: 그보다 먼저 시작한 읽기가 되돌리지 않게
  let uiOff = false, uiTimer = null, uiBusy = false;
  const uiQKey = () => "biseo_ui_queue_" + (user ? user.id : "");
  function uiJson(k, d) { try { const v = JSON.parse(localStorage.getItem(k) || "null"); return v && typeof v === "object" ? v : d; } catch (e) { return d; } }
  function uiQueue() { return uiJson(uiQKey(), {}); }
  function uiSaveQueue(q) { try { localStorage.setItem(uiQKey(), JSON.stringify(q)); } catch (e) {} }
  function uiItems(def, str) {   // 저장 글 → {DB 열쇠: 값}
    const [p, kind] = def, out = {};
    if (kind === "one") { if (str != null && str !== "") out[p] = String(str); return out; }
    let v = null; try { v = JSON.parse(str || "null"); } catch (e) {}
    if (kind === "map") { if (v && typeof v === "object" && !Array.isArray(v)) Object.keys(v).forEach(k => { if (v[k] != null) out[p + "|" + k] = v[k]; }); return out; }
    (Array.isArray(v) ? v : []).forEach(x => { if (kind === "set" && typeof x === "string") out[p + "|" + x] = 1; else if (kind === "rows" && x && typeof x.id === "string") out[p + "|" + x.id] = { day: String(x.day || "") }; });
    return out;
  }
  const uiFits = (k, v) => k.length <= 200 && JSON.stringify(v == null ? null : v).length <= 15000;   // 너무 긴 것은 이 기기에만
  function uiAdd(items) {   // {열쇠: 값|null}
    const ks = Object.keys(items).filter(k => uiFits(k, items[k])); if (!ks.length || !user) return;
    const q = uiQueue(), now = Date.now();
    ks.forEach(k => { const at = Math.max(now, (uiSeen[k] || 0) + 1); q[k] = { v: items[k], at }; });
    uiSaveQueue(q); clearTimeout(uiTimer); uiTimer = setTimeout(uiPush, 600);
  }
  function uiChanged(key, oldStr, newStr) {   // 화면이 저장할 때마다: 바뀐 항목만 올림
    const def = UI_DEF[key]; if (!def || oldStr === newStr) return;
    const a = uiItems(def, oldStr), b = uiItems(def, newStr), ch = {};
    Object.keys(b).forEach(k => { if (JSON.stringify(a[k]) !== JSON.stringify(b[k])) ch[k] = b[k]; });
    Object.keys(a).forEach(k => { if (!(k in b)) ch[k] = null; });
    uiAdd(ch);
  }
  async function uiPush() {
    if (!sb || !user || uiOff || uiBusy || !navigator.onLine) return;
    const q = uiQueue(), ks = Object.keys(q).slice(0, 200); if (!ks.length) return;
    uiBusy = true;
    try {
      const { error } = await sb.rpc("ui_state_put", { p_items: ks.map(k => ({ k, v: q[k].v == null ? null : q[k].v, at: q[k].at })) });
      if (error) throw error;
      const q2 = uiQueue(), done = Date.now();
      ks.forEach(k => { uiRecent[k] = { v: q[k].v, done }; uiSeen[k] = Math.max(uiSeen[k] || 0, q[k].at); if (q2[k] && q2[k].at === q[k].at) delete q2[k]; });
      uiSaveQueue(q2);
      if (Object.keys(q2).length) { clearTimeout(uiTimer); uiTimer = setTimeout(uiPush, 300); }
    } catch (e) { console.error("ui sync", e && e.message); }   // 대기 목록에 남아 다음 동기화 때 다시
    finally { uiBusy = false; }
  }
  // v2.4 빠른 메모: 'memo|<id>' 줄. 이 기기에도 저장해 두고(끊겨도 보임) 올리기는 위 대기 목록을 같이 씀
  const memoKey = () => "biseo_memos_" + (user ? user.id : "");
  function memos() { return Object.entries(uiJson(memoKey(), {})).map(([id, v]) => ({ id, t: String((v && v.t) || ""), c: Number(v && v.c) || 0, d: Number(v && v.d) || 0 })).filter(m => m.t); }
  function memoPut(id, v) {   // v = null 삭제
    const m = uiJson(memoKey(), {}); if (v) m[id] = v; else delete m[id];
    localStorage.setItem(memoKey(), JSON.stringify(m));
    uiAdd({ ["memo|" + id]: v || null });
  }
  /** 서버에서 읽은 줄들을 이 기기에 맞춤. started = 읽기 시작한 시각. 바뀐 것이 있으면 true */
  function uiApply(rows, started) {
    const flag = "biseo_ui_first_" + user.id, first = localStorage.getItem(flag) !== "1";
    const srv = {}; rows.forEach(r => { srv[r.k] = r.v; uiSeen[r.k] = Date.parse(r.changed_at) || 0; });
    Object.keys(uiRecent).forEach(k => { if (uiRecent[k].done >= started) srv[k] = uiRecent[k].v; else delete uiRecent[k]; });
    const q = uiQueue(), up = {};
    if (first) Object.keys(UI_DEF).forEach(key => {   // 처음: 이 기기에만 있던 것 올리기(서버에 '지움'이 있으면 지움이 이김)
      const mine = uiItems(UI_DEF[key], localStorage.getItem(key));
      Object.keys(mine).forEach(k => { if (k in srv || k in q || !uiFits(k, mine[k])) return; if (UI_DEF[key][1] === "one" && !/Android/i.test(navigator.userAgent)) return; up[k] = mine[k]; });
    });
    Object.keys(q).forEach(k => { srv[k] = q[k].v; });
    Object.keys(up).forEach(k => { srv[k] = up[k]; });
    let changed = false;
    Object.keys(UI_DEF).forEach(key => {
      const def = UI_DEF[key], [p, kind] = def, oldStr = localStorage.getItem(key);
      let next;
      if (kind === "one") { if (!(p in srv)) return; next = srv[p] == null ? null : String(srv[p]); }
      else {
        const mine = uiItems(def, oldStr), keep = {};
        Object.keys(mine).forEach(k => { if (!uiFits(k, mine[k])) keep[k] = mine[k]; });   // 길어서 못 올린 것은 그대로
        Object.keys(srv).filter(k => k.startsWith(p + "|") && srv[k] != null).sort((a, b) => (uiSeen[a] || 9e15) - (uiSeen[b] || 9e15)).forEach(k => { keep[k] = srv[k]; });
        const ks = Object.keys(keep), id = k => k.slice(p.length + 1);
        next = kind === "map" ? (ks.length ? JSON.stringify(Object.fromEntries(ks.map(k => [id(k), keep[k]]))) : null)
          : ks.length ? JSON.stringify(ks.map(k => kind === "set" ? id(k) : { id: id(k), day: String((keep[k] || {}).day || "") })) : null;
        const a = JSON.stringify(Object.entries(mine).sort()), b = JSON.stringify(Object.entries(keep).sort());
        if (a === b) return;
      }
      if (next === oldStr) return;
      try { if (next == null) localStorage.removeItem(key); else localStorage.setItem(key, next); changed = true; } catch (e) {}
    });
    const memo = {};
    Object.keys(srv).filter(k => k.startsWith("memo|") && srv[k] != null).sort().forEach(k => { memo[k.slice(5)] = srv[k]; });
    const mine = uiJson(memoKey(), {}), sorted = o => JSON.stringify(Object.keys(o).sort().map(k => [k, o[k].t, o[k].c, o[k].d]));   // DB는 칸 순서를 바꿔 돌려줌
    if (sorted(mine) !== sorted(memo)) { try { localStorage.setItem(memoKey(), JSON.stringify(memo)); changed = true; } catch (e) {} }
    if (first) { try { localStorage.setItem(flag, "1"); } catch (e) {} }
    if (Object.keys(up).length) uiAdd(up);
    return changed;
  }
  async function uiPull(render) {   // 표가 아직 없거나 읽지 못하면 예전처럼 이 기기 값만 씀
    if (!sb || !user) return false;
    const started = Date.now(), rows = [];
    for (let i = 0; i < 4; i++) {   // 한 번에 1000줄까지라 나눠 읽음
      const { data, error } = await sb.from("ui_state").select("k,v,changed_at").order("k").range(i * 1000, i * 1000 + 999);
      if (error) { uiOff = true; return false; }
      rows.push(...(data || [])); if ((data || []).length < 1000) break;
    }
    uiOff = false;
    const ch = uiApply(rows, started);
    uiPush();
    if (ch && window.uiPulled) window.uiPulled(render);
    return ch;
  }
  let uiPullTimer = null;
  function uiPullSoon() { clearTimeout(uiPullTimer); uiPullTimer = setTimeout(() => uiPull(true).catch(() => {}), 300); }

  // ---------- v1.43 보관함 이전 기록(최근 500건보다 오래된 것) ----------
  const RAW_COLS = "id,source,sender,room,body,sent_at,outgoing,points", RAW_N = 500;
  let baseRaw = [], older = [], olderEnd = null, olderOn = false, olderStash = {};
  function mergeOlder(next) {   // 새 메시지가 와서 최근 500건 밖으로 밀려난 것도 잃지 않게
    if (olderOn) {
      const have = new Set(next.map(m => m.id)), last = next.length ? Date.parse(next[next.length - 1].sent_at) : 0;
      const slid = baseRaw.filter(m => !have.has(m.id) && Date.parse(m.sent_at) <= last);
      older = slid.concat(older.filter(m => !have.has(m.id) && !slid.some(x => x.id === m.id)));
    }
    if (!olderOn) olderEnd = next.length < RAW_N ? null : false;   // null = 90일 안은 다 옴(그 전 것은 눌러 봐야 앎)
    baseRaw = next;
  }
  async function loadAll() {
    if (!sb || !user) return;
    const uiP = uiPull(false).catch(() => false);
    try {
      const since = new Date(Date.now() - 90 * 86400000).toISOString();
      const since10 = new Date(Date.now() - 10 * 86400000).toISOString().slice(0, 10);
      const since45 = new Date(Date.now() - 45 * 86400000).toISOString();
      const [p, t, r, s, v, c, ch, st28, dc28, tm56, tl56] = await Promise.all([
        sb.from("proposals").select("*").is("hidden_at", null).order("created_at", { ascending: false }).limit(500),
        sb.from("tasks").select("*").is("hidden_at", null).order("task_date", { ascending: true }).limit(2000),
        sb.from("raw_messages").select(RAW_COLS).is("hidden_at", null).gte("sent_at", since).order("sent_at", { ascending: false }).order("id", { ascending: false }).limit(RAW_N),
        sb.from("settings").select("*").maybeSingle(),
        sb.from("devices").select("id,name,kind,blocked,last_seen").order("created_at", { ascending: false }).limit(50),
        sb.from("cases").select("*").gte("case_date", since10).order("updated_at", { ascending: false }).limit(200),
        sb.from("chat_messages").select("id,role,content,confirm,confirm_status,ai_provider,ai_fallback,created_at,drafts").is("hidden_at", null).order("created_at", { ascending: false }).limit(30),
        sb.from("stocks").select("*").is("hidden_at", null).order("product").limit(200),   // v1.28 제품 재고
        sb.from("day_checks").select("id,day,slot,run_state,warn,head,body,weather,production,call_state,call_chat,made_at").order("made_at", { ascending: false }).limit(40),   // v1.28 출고 점검(v1.28.1 가장 최근 먼저)
        sb.from("task_msgs").select("id,kind,src,to_name,body,cars,client_key,sent_at").gte("sent_at", since45).order("sent_at", { ascending: false }).limit(500),   // v1.56 보낸 문자 기록
        sb.from("task_msg_links").select("msg_id,task_id,off_at,msg_at").gte("msg_at", since45).order("msg_at", { ascending: false }).limit(1000)
      ]);
      const err = p.error || t.error || r.error || s.error || v.error || c.error || ch.error;
      if (err) throw err;
      const data = { proposals: p.data, tasks: t.data, raw_messages: r.data, settings: s.data, devices: v.data, cases: c.data, chat_messages: ch.data,
        stocks: st28.error ? [] : st28.data, day_checks: dc28.error ? [] : dc28.data, task_msgs: tm56.error ? [] : tm56.data, task_msg_links: tl56.error ? [] : tl56.data };
      try { localStorage.setItem(CACHE_KEY, JSON.stringify({ uid: user.id, at: Date.now(), data })); } catch (e) {}
      lastSync = new Date();
      await uiP;
      mergeOlder(data.raw_messages || []);
      applyData(data);
      setStatus("ok", "클라우드 정상");
    } catch (e) {
      setStatus("err", "연결 끊김 (마지막 저장 내용 표시)");
      loadCache();
    }
  }

  function loadCache() {
    try {
      const c = JSON.parse(localStorage.getItem(CACHE_KEY) || "null");
      if (c && (!user || c.uid === user.id)) { lastSync = new Date(c.at); applyData(c.data); return true; }
    } catch (e) {}
    return false;
  }

  let keepT = 0, careT = 0;
  function scheduleReload() { clearTimeout(reloadTimer); reloadTimer = setTimeout(loadAll, 400); }

  function subscribe() {
    if (channel) sb.removeChannel(channel);
    channel = sb.channel("biseo-" + user.id);
    ["proposals", "tasks", "raw_messages", "settings", "devices", "cases", "chat_messages"].forEach(tb => {
      channel.on("postgres_changes", { event: "*", schema: "public", table: tb, filter: "owner_id=eq." + user.id }, ev => {
        if (tb === "raw_messages" && ev && ev.new && ev.new.id && ev.new.hidden_at) older = older.filter(m => m.id !== ev.new.id);   // v1.43 다른 기기에서 지운 이전 기록
        scheduleReload(); if ((tb === "raw_messages" || tb === "tasks") && window.Reqs) Reqs.changed();
      });
    });
    channel.on("postgres_changes", { event: "*", schema: "public", table: "followups", filter: "owner_id=eq." + user.id }, () => { clearTimeout(keepT); keepT = setTimeout(() => window.Keep && Keep.changed(), 800); });   // v1.76
    channel.on("postgres_changes", { event: "*", schema: "public", table: "cares", filter: "owner_id=eq." + user.id }, () => { clearTimeout(careT); careT = setTimeout(() => window.Care && Care.changed(), 800); });   // v3.24
    channel.on("postgres_changes", { event: "*", schema: "public", table: "missed_calls", filter: "owner_id=eq." + user.id }, () => window.Phone && Phone.changed());   // v2.2
    channel.on("postgres_changes", { event: "*", schema: "public", table: "prod_events", filter: "owner_id=eq." + user.id }, () => window.Prod && Prod.changed());   // v1.91
    channel.on("postgres_changes", { event: "*", schema: "public", table: "stocks", filter: "owner_id=eq." + user.id }, () => { scheduleReload(); if (window.Keep && Keep.stock) Keep.stock(); });   // v1.87 장부가 바뀌면 재고판·설정 목록
    channel.on("postgres_changes", { event: "*", schema: "public", table: "ui_state", filter: "owner_id=eq." + user.id }, uiPullSoon);   // v1.43 다른 기기에서 고른 것
    let first = true;
    channel.subscribe(st => {
      if (st === "SUBSCRIBED") {
        setStatus("ok", "클라우드 정상 · 실시간");
        // 실시간이 끊겼다가 다시 붙으면 그 사이 바뀐 내용을 놓칠 수 있으니 전체 다시 불러오기
        if (!first) scheduleReload();
        first = false;
      } else if (st === "CHANNEL_ERROR" || st === "TIMED_OUT" || st === "CLOSED") {
        if (user && navigator.onLine) setStatus("ok", "클라우드 정상 · 실시간 재연결 중");
      }
    });
  }

  async function registerDevice() {
    let name = localStorage.getItem("biseo_device_name");
    if (!name) {
      name = /Android/i.test(navigator.userAgent) ? "휴대폰" : (/Windows/i.test(navigator.userAgent) ? "윈도우 PC" : "기기");
      localStorage.setItem("biseo_device_name", name);
    }
    let id = localStorage.getItem("biseo_device_id_" + user.id);
    if (id) {
      const { data } = await sb.from("devices").update({ last_seen: new Date().toISOString() }).eq("id", id).select("id");
      if (data && data.length) return;
    }
    const { data } = await sb.from("devices").insert({ name, kind: "pwa" }).select("id").single();
    if (data) localStorage.setItem("biseo_device_id_" + user.id, data.id);
  }

  let signedInFor = null;
  async function onSignedIn(u) {
    if (signedInFor === u.id) return; // 같은 로그인으로 두 번 불려도 한 번만 처리(기기 중복 등록 방지)
    signedInFor = u.id;
    user = u;
    window.hideLogin && window.hideLogin();
    loadCache();
    await loadAll();
    subscribe();
    registerDevice().catch(() => {});
  }

  function needOnline() {
    if (!navigator.onLine) { window.showToast && showToast("인터넷 연결이 필요합니다"); return false; }
    return true;
  }
  function friendly(e) {
    const m = (e && (e.message || e.error_description)) || "알 수 없는 오류";
    if (/Failed to fetch|NetworkError/i.test(m)) return "인터넷 연결이 필요합니다";
    return m;
  }
  async function rpc(fn, args) {
    if (!needOnline()) throw new Error("오프라인");
    const { data, error } = await sb.rpc(fn, args);
    if (error) { window.showToast && showToast(friendly(error)); throw error; }
    scheduleReload();
    return data;
  }

  // v1.28 출고 점검 / v1.28.1 시각 여러 개(서버 dayCheckCfg와 같음: 3시간 이상 떨어진 시각만, 3개까지)
  const HM_RE = /^([01]\d|2[0-3]):[0-5][05]$/;
  const hm2min = t => +t.slice(0, 2) * 60 + +t.slice(3, 5);
  function dayCheckTimes(raw) {
    const out = [];
    for (const t of [...new Set((Array.isArray(raw) ? raw : []).filter(x => typeof x === "string" && HM_RE.test(x)))].sort())
      if (out.length < 3 && (!out.length || hm2min(t) - hm2min(out[out.length - 1]) >= 180)) out.push(t);
    return out;
  }
  function dayCheckCfg(v) {
    const o = v && typeof v === "object" ? v : {};
    const times = dayCheckTimes(Array.isArray(o.times) ? o.times : typeof o.time === "string" ? [o.time] : []);
    return { on: o.on !== false, weather: o.weather !== false, prod: o.prod !== false,
      times: times.length ? times : ["08:00", "12:00"],
      pop: typeof o.pop === "number" && o.pop >= 30 && o.pop <= 90 ? Math.round(o.pop) : 60 };
  }
  // v1.35 놓친 새 업무 전화 설정(서버 missCallCfg·DB miss_call_ok와 같음)
  const MISS_WAITS = [10, 20, 30, 60];
  function missCallCfg(v) {
    const o = v && typeof v === "object" ? v : {}, hm = x => typeof x === "string" && /^([01]\d|2[0-3]):[0-5]\d$/.test(x);
    let from = hm(o.from) ? o.from : "07:00", to = hm(o.to) ? o.to : "19:00";
    if (from >= to) { from = "07:00"; to = "19:00"; }
    return { on: o.on !== false, wait: MISS_WAITS.includes(o.wait) ? o.wait : 30, from, to };
  }
  function cleanDayCheck(c) {
    if (!c || typeof c.day !== "string") return null;
    const byTask = {};
    const ws = c.weather && Array.isArray(c.weather.warns) ? c.weather.warns : [];
    ws.forEach(w => {
      if (!w || !Array.isArray(w.tasks)) return;
      const lab = `☔ ${String(w.seg || "")} ${String(w.kind || "비")} ${Number(w.pop) ? Number(w.pop) + "%" : ""} · ${String(w.place || "")}`.replace(/\s+/g, " ").trim();
      w.tasks.forEach(t => { if (t && typeof t.id === "string" && !byTask[t.id]) byTask[t.id] = esc(lab.slice(0, 40)); });
    });
    // v1.56 업무마다 출고 공장·도착지 날씨 {from:{name,day,st,seg,kind,pop}, to:{…}}
    const spots = {}, sp = c.weather && c.weather.spots && typeof c.weather.spots === "object" ? c.weather.spots : {};
    const one = x => x && typeof x === "object" && ["비", "없음", "예보 없음", "위치 미확인"].includes(x.st) ? { name: esc(String(x.name || "").slice(0, 20)), day: /^\d{4}-\d{2}-\d{2}$/.test(x.day) ? x.day : "", st: x.st, seg: esc(String(x.seg || "").slice(0, 8)), kind: esc(String(x.kind || "비").slice(0, 8)), pop: Number(x.pop) || 0 } : null;
    Object.keys(sp).slice(0, 300).forEach(id => { const v = sp[id]; if (v && typeof v === "object") spots[id] = { from: one(v.from), to: one(v.to) }; });
    const stockStat = {};   // "제품|공장" → 계산 결과(재고 넣은 제품)
    const pr = c.production && typeof c.production === "object" ? c.production : {};
    const md = d => typeof d === "string" && /^\d{4}-\d{2}-\d{2}$/.test(d) ? `${+d.slice(5, 7)}/${+d.slice(8, 10)}` : "";
    (Array.isArray(pr.shorts) ? pr.shorts : []).forEach(x => { if (x && typeof x.product === "string") stockStat[x.product + "|" + (x.factory || "")] = { short: true, text: esc(`${md(x.before)} 출고 전 ${Number(x.need)}톤 부족`) }; });
    (Array.isArray(pr.ok) ? pr.ok : []).forEach(x => { if (x && typeof x.product === "string" && !stockStat[x.product + "|" + (x.factory || "")]) stockStat[x.product + "|" + (x.factory || "")] = { short: false, text: esc(`14일 충분(남는 양 ${Number(x.left)}톤)`) }; });
    return { id: c.id, day: c.day, slot: typeof c.slot === "string" && (c.slot === "지금" || HM_RE.test(c.slot)) ? c.slot : "", runState: c.run_state, warn: Number(c.warn) || 0, stockStat, head: esc(c.head || ""), lines: String(c.body || "").split("\n").slice(0, 30).map(x => esc(x.slice(0, 300))),
      byTask, spots, callState: c.call_state || null, madeAt: c.made_at ? kst(c.made_at) : null };
  }
  // v1.9 방 이름 비교용(서버 normRoom과 같음): 앞뒤 공백, 끝 인원 수("4명"), 공백 여러 개, 대소문자 무시
  function normRoom(x) { return String(x == null ? "" : x).trim().replace(/\s*\d+\s*명$/, "").replace(/\s+/g, " ").trim().toLowerCase(); }
  function cleanSent(d) {
    const items = d.items || [];
    const final = items.some(i => i && typeof i.final === "string");   // v1.9 최종안 모양
    return { day: d.day, msg_count: d.msg_count || 0, time: d.updated_at ? kst(d.updated_at).time : "", final,
      items: final
        ? items.map(i => ({ title: esc(i.title || ""), final: esc(i.final || ""), date: esc(i.date || ""), changed: !!i.changed, before: esc(i.before || ""), cancelled: i.status === "취소",
            edited: !!i.edited, released: !!i.released && !i.edited, eid: /^[0-9a-f-]{36}$/i.test(String(i.eid || "")) ? String(i.eid) : null,   // v1.9.1 직접 고친 항목
            raw: { title: String(i.title || ""), final: String(i.final || ""), date: String(i.date || "") } }))   // raw = 입력칸 값(.value로만 넣음)
        : items.map(i => ({ conv: esc(i.conv || ""), summary: esc(i.summary || ""), business: !!i.business })) };
  }
  // v1.16 하루 요약 글은 모두 escape, 숫자는 숫자만
  function cleanDigest(x) {
    const b = x && x.body; if (!b || typeof b.greet !== "string" || !Array.isArray(b.sections) || !["am", "noon", "eve"].includes(x.slot)) return null;
    const T = v => typeof v === "string" ? v : "";
    return { day: T(x.day), slot: x.slot, made_at: x.made_at, body: { greet: b.greet, close: T(b.close), ai: b.ai !== false, sections: b.sections.map(s => ({ title: T(s && s.title), items: (s && Array.isArray(s.items) ? s.items : []).map(i => ({ title: T(i.title), lines: (Array.isArray(i.lines) ? i.lines : []).map(T), tasks: (Array.isArray(i.tasks) ? i.tasks : []).filter(k => /^[0-9a-f-]{36}$/i.test(k)) })) })) } };
  }
  function cleanDaySum(d) {
    const sm = d.summary && typeof d.summary === "object" ? d.summary : {};
    const strs = (x, n) => (Array.isArray(x) ? x : []).filter(v => typeof v === "string").slice(0, n).map(v => esc(v));
    const raws = (x, n) => (Array.isArray(x) ? x : []).filter(v => typeof v === "string").slice(0, n).map(v => v.slice(0, 100));   // v1.18 고치기 창용(escape 안 함, value로만 씀)
    const ST = ["진행", "완료", "변경", "취소", "문의"];
    const c = d.counts && typeof d.counts === "object" ? d.counts : {};
    const num = k => (Number.isFinite(Number(c[k])) ? Number(c[k]) : 0);
    return {
      day: String(d.day || "").slice(0, 10), headline: esc(sm.headline || ""),
      groups: (Array.isArray(sm.groups) ? sm.groups : []).filter(g => g && typeof g.who === "string").slice(0, 20)
        .map(g => ({ who: esc(g.who), state: ST.includes(g.state) ? g.state : "진행", lines: strs(g.lines, 5) })),
      todo: strs(sm.todo, 15), changes: strs(sm.changes, 10),
      raw: { headline: typeof sm.headline === "string" ? sm.headline.slice(0, 120) : "",   // v1.18 고치기 창에 넣을 원래 글
        groups: (Array.isArray(sm.groups) ? sm.groups : []).filter(g => g && typeof g.who === "string").slice(0, 20)
          .map(g => ({ who: g.who.slice(0, 30), state: ST.includes(g.state) ? g.state : "진행", lines: raws(g.lines, 5) })),
        todo: raws(sm.todo, 15), changes: raws(sm.changes, 10) },
      edited: !!d.edited_at, editedTime: d.edited_at ? kst(d.edited_at).time : "", hasAi: d.has_ai === true || !!d.edited_at,
      counts: { call: num("call"), kakao: num("kakao"), sms: num("sms"), sent: num("sent"), reg: num("reg"), wait: num("wait") },
      msgCount: Number(d.msg_count) || 0, lastMs: d.last_msg_at ? Date.parse(d.last_msg_at) || 0 : 0,
      time: d.updated_at ? kst(d.updated_at).time : "", date: d.updated_at ? kst(d.updated_at).date : "",
      updatedMs: d.updated_at ? Date.parse(d.updated_at) || 0 : 0   // v1.21 자동 다시 요약 간격
    };
  }
  const Store = {
    dayCheckTimes,   // v1.28.1 화면 저장 전 검사
    enabled,
    get user() { return user; },
    get lastSync() { return lastSync; },
    esc,
    normRoom,
    async init() {
      if (!enabled) { setStatus("demo", "예시 모드 (클라우드 미연결)"); return; }
      sb = window.supabase.createClient(CFG.supabaseUrl, CFG.anonKey, {
        auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true, flowType: "implicit" }
      });
      window.addEventListener("online", () => { online = true; loadAll(); });
      window.addEventListener("offline", () => { online = false; setStatus("err", "연결 끊김 (보기만 가능)"); });
      document.addEventListener("visibilitychange", () => { if (!document.hidden && user) loadAll(); });
      sb.auth.onAuthStateChange((ev, session) => {
        if (ev === "SIGNED_OUT") { user = null; window.showLogin && window.showLogin(); }
        else if (ev === "SIGNED_IN" && session && !user) { setTimeout(() => onSignedIn(session.user), 0); }
      });
      const { data } = await sb.auth.getSession();
      if (location.hash.includes("access_token") || location.hash.includes("error")) {
        const err = new URLSearchParams(location.hash.slice(1)).get("error_description");
        history.replaceState(null, "", location.pathname);
        if (err && !(data && data.session)) setTimeout(() => window.loginMessage && loginMessage("로그인 링크가 만료되었습니다. 다시 받아 주세요"), 0);
      }
      if (data && data.session) {
        await onSignedIn(data.session.user);
      } else if (!navigator.onLine && loadCache()) {
        setStatus("err", "연결 끊김 (보기만 가능)");
      } else {
        setStatus("login", "로그인 필요");
        window.showLogin && window.showLogin();
      }
    },
    async sendCode(email) {
      if (!needOnline()) return { ok: false, msg: "인터넷 연결이 필요합니다" };
      const { error } = await sb.auth.signInWithOtp({ email, options: { shouldCreateUser: false, emailRedirectTo: location.origin + location.pathname.replace(/index\.html$/, "") } });
      if (error) return { ok: false, msg: /not found|Signups not allowed|not allowed/i.test(error.message) ? "등록된 계정이 아닙니다" : friendly(error) };
      return { ok: true };
    },
    async verifyCode(email, token) {
      const { data, error } = await sb.auth.verifyOtp({ email, token, type: "email" });
      if (error) return { ok: false, msg: /expired|invalid/i.test(error.message) ? "코드가 틀렸거나 만료되었습니다" : friendly(error) };
      await onSignedIn(data.user);
      return { ok: true };
    },
    async signOut() {
      if (channel) sb.removeChannel(channel);
      localStorage.removeItem(CACHE_KEY);
      signedInFor = null; baseRaw = []; older = []; olderOn = false; olderStash = {};
      await sb.auth.signOut();
    },
    async approve(id, vendor, content, date, mode, taskId) {   // v1.5: mode 'update'(기존 업무 고침) | 'new'(새 업무 추가)
      if (!needOnline()) throw new Error("오프라인");
      const { data, error } = await sb.rpc("approve_proposal", { p_id: id, p_vendor: vendor || null, p_content: content || null, p_date: date || null,
        p_mode: mode || "new", p_task: mode === "update" ? (taskId || null) : null });
      if (error) {
        // 그 사이 새 변경이 도착해 제안이 바뀌었는지 확인
        const { data: cur } = await sb.from("proposals").select("status").eq("id", id).maybeSingle();
        window.showToast && showToast(cur && cur.status === "대체됨" ? "새 변경 내용이 도착해 이전 제안이 바뀌었습니다. 새 제안을 확인하세요" : friendly(error));
        scheduleReload();
        throw error;
      }
      scheduleReload();
      return data;
    },
    async splitProposal(id, items) {   // v1.69 카드 1장 → 고른 줄마다 업무 1건(하나라도 안 되면 모두 취소)
      if (!needOnline()) throw new Error("오프라인");
      const { data, error } = await sb.rpc("split_proposal", { p_id: id, p_items: items });
      if (error) { window.showToast && showToast(friendly(error)); scheduleReload(); throw error; }
      scheduleReload();
      return data || [];
    },
    reject(id) { return rpc("reject_proposal", { p_id: id }); },
    restore(id) { return rpc("restore_proposal", { p_id: id }); },
    moveToContacts(id) { return rpc("move_to_contacts", { p_id: id }); },   // v1.39
    routeProposal(id, to, task) { return rpc("route_proposal", { p_id: id, p_to: to, p_task: task || null }); },   // v1.84 챙길 약속 / 업무 메모로 이동
    contactsSeen(ids, on) { return rpc("contacts_seen", { p_ids: ids, p_seen: on !== false }); },   // v1.84 확인할 연락 → 확인 완료
    async setCoPerson(name, company) {   // v1.39 인수자 → 회사 기억(company 빈 값 = 지우기)
      if (!sb || !user) throw new Error("로그인 필요");
      const { data, error } = await sb.rpc("set_co_person", { p_name: name, p_company: company || null });
      if (error) throw new Error(friendly(error));
      return data;
    },
    cancelTask(id, restoreProposal) { return rpc("cancel_task", { p_id: id, p_restore_proposal: !!restoreProposal }); },
    restoreTask(id) { return rpc("restore_task", { p_id: id }); },   // v1.34 등록 취소 되돌리기
    shipCancelTask(id, reason) { return rpc("ship_cancel_task", { p_id: id, p_reason: reason || null }); },   // v1.40 출고 취소(사유 100자)
    setTaskCheck(id, step, on) { return rpc("set_task_check", { p_id: id, p_step: step, p_on: on, p_auto: false }); },   // v1.35 준이 누름
    // v1.56 보낸 문자 기록·배차 확인(DB 048)
    async shipMsgAdd(o) {   // o = {key, kind, tasks[], to, body, src, cars, at}. 같은 key는 1통
      if (!needOnline()) throw new Error("오프라인");
      const a = { p_key: o.key, p_kind: o.kind, p_tasks: o.tasks, p_to: o.to || "", p_body: o.body || "", p_src: o.src || "app", p_cars: o.cars || [], p_at: o.at || null };
      let r = await sb.rpc("ship_msg_add", a);
      if (r.error && !r.error.code) r = await sb.rpc("ship_msg_add", a);   // 통신 오류면 같은 key로 한 번 더(두 번 저장 안 됨)
      if (r.error) throw new Error(friendly(r.error));
      scheduleReload(); return r.data;
    },
    async shipMsgOff(msg, task, kind, off) {
      if (!needOnline()) throw new Error("오프라인");
      const { error } = await sb.rpc("ship_msg_off", { p_msg: msg || null, p_task: task || null, p_kind: kind, p_off: off !== false });
      if (error) throw new Error(friendly(error));
      scheduleReload();
    },
    async confirmCars(id, seen, ok, on, finish) {   // 돌려줌 "ok" | "changed"(그사이 차가 바뀜)
      if (!needOnline()) throw new Error("오프라인");
      const { data, error } = await sb.rpc("confirm_task_cars", { p_id: id, p_seen: seen, p_ok: ok, p_on: on !== false, p_finish: !!finish });
      if (error) throw new Error(friendly(error));
      scheduleReload(); return data;
    },
    async autoTaskCheck(id, step) {   // v1.35 앱 근거(보낸 배차 문자)로 먼저 체크. 값 있으면 DB가 안 덮음, 실패는 조용히
      if (!user || !navigator.onLine) return false;
      try { const { data, error } = await sb.rpc("set_task_check", { p_id: id, p_step: step, p_on: true, p_auto: true }); if (!error && data === "ok") scheduleReload(); return !error; } catch (e) { return false; }
    },
    async setCategory(id, category) {   // v1.6: 업무 종류 손으로 바꾸기
      if (!needOnline()) throw new Error("오프라인");
      const { error } = await sb.from("tasks").update({ category, updated_at: new Date().toISOString() }).eq("id", id);
      if (error) { showToast(friendly(error)); throw error; }
      scheduleReload();
    },
    async editTask(id, date, vendor, content, category) {   // v1.9.6 등록된 업무 고치기 (DB 019)
      if (!needOnline()) throw new Error("오프라인");
      return rpc("edit_task", { p_id: id, p_date: date, p_vendor: vendor, p_content: content, p_category: category });
    },
    /** v1.68 거래처 옆 머리말. by '준' = 직접 씀(자동이 안 덮음, 빈 글 = 지움), null = 앞 값으로 되돌리기 */
    async setTaskHead(id, head, by) { return rpc("set_task_head", { p_id: id, p_head: head || "", p_by: by || null }); },
    async editTaskFull(id, date, vendor, content, category, details) {   // v1.12 고치기 창 + 칸 (DB 023, 한 번에 저장)
      if (!needOnline()) throw new Error("오프라인");
      return rpc("edit_task_full", { p_id: id, p_date: date, p_vendor: vendor, p_content: content, p_category: category, p_details: details == null ? null : detRaw(details) });
    },
    // v1.12 기존 업무 칸 나누기: 서버 AI가 칸을 읽어 주고(DB 안 씀) → 한 건씩 set_task_details로 저장
    async detailsFill(ids) {
      if (!needOnline()) throw new Error("오프라인");
      const { data } = await sb.auth.getSession();
      const res = await fetch(CFG.supabaseUrl + "/functions/v1/biseo/details-fill", {
        method: "POST", headers: { "Content-Type": "application/json", Authorization: "Bearer " + (data.session && data.session.access_token), apikey: CFG.anonKey },
        body: JSON.stringify({ ids })
      });
      const j = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(j.error || "칸 나누기 실패");
      return Array.isArray(j.results) ? j.results : [];
    },
    setTaskTime(id, time) { return rpc("set_task_time", { p_id: id, p_time: time || "" }); },   // v1.27 알림 시각(빈칸 = 지움)
    setTaskRepeat(id, days) { return rpc("set_task_repeat", { p_id: id, p_days: days && days.length ? days : null }); },   // v1.69 비서 전화 반복
    setStockPer(id, per) { return rpc("set_stock_per", { p_id: id, p_per: per }); },   // v1.69 1PLT당 톤
    setStock(id, product, aliases, factory, tons) { return rpc("set_stock", { p_id: id || null, p_product: product, p_aliases: aliases || [], p_factory: factory || null, p_tons: tons }); },   // v1.28 제품 재고
    hideStock(id) { return rpc("hide_stock", { p_id: id }); },
    async dayCheckNow() {   // v1.28 지금 점검(서버, 하루 10번)
      if (!needOnline()) throw new Error("오프라인");
      const { data } = await sb.auth.getSession();
      const res = await fetch(CFG.supabaseUrl + "/functions/v1/biseo/day-check", { method: "POST", headers: { "Content-Type": "application/json", Authorization: "Bearer " + (data.session && data.session.access_token) }, body: "{}" });
      const j = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(j.error || "점검하지 못했습니다");
      scheduleReload();
      return { kmaKey: j.kma_key === true, check: cleanDayCheck({ day: j.day, slot: j.slot, made_at: j.made_at, warn: j.warn, head: j.head, body: j.body, weather: j.weather, production: j.production, run_state: "완료" }) };
    },
    async setTaskFactory(id, factory) {   // v1.25 승인 대기에서 고른 출고 공장: 지금 칸을 읽어 공장만 바꿔 저장(다른 칸 그대로)
      if (!needOnline()) throw new Error("오프라인");
      const { data: t, error: e1 } = await sb.from("tasks").select("details").eq("id", id).maybeSingle();
      if (e1 || !t) throw e1 || new Error("업무를 찾지 못했습니다");
      const d = Object.assign({}, detRaw(t.details), { factory: String(factory || "").trim() });
      if (!d.factory) delete d.factory;   // v1.26.1 '미확인' = 공장 칸 비움
      const { data, error } = await sb.rpc("set_task_details", { p_id: id, p_details: d });
      if (error) throw error;
      if (data !== "ok" && data !== "same" && !(data === "empty" && !d.factory)) throw new Error("공장 저장 안 됨: " + data);
      scheduleReload();
      return data;
    },
    async setTaskCompany(id, company) {   // v1.42 추천 회사 누름: 거래처·회사 칸만(지금 값을 읽어 나머지는 그대로). 반환 = 되돌리기용 원래 값
      if (!needOnline()) throw new Error("오프라인");
      const { data: t, error: e1 } = await sb.from("tasks").select("task_date,vendor,content,category,details,status").eq("id", id).maybeSingle();
      if (e1 || !t) throw e1 || new Error("업무를 찾지 못했습니다");
      const d = detRaw(t.details), prev = { vendor: t.vendor || "", company: d.company || "" };
      const put = typeof company === "string" ? { vendor: company, company } : company;
      if (put.company) d.company = put.company; else delete d.company;
      const { error } = await sb.rpc("edit_task_full", { p_id: id, p_date: t.task_date, p_vendor: put.vendor, p_content: t.content, p_category: t.category, p_details: d });
      if (error) throw new Error(friendly(error));
      scheduleReload();
      return prev;
    },
    async fillEmptyDetails(id, add) {   // v1.26.1 AI 칸은 빈 칸에만(지금 칸이 이김)
      const { data: t, error: e1 } = await sb.from("tasks").select("details").eq("id", id).maybeSingle();
      if (e1 || !t) throw e1 || new Error("업무를 찾지 못했습니다");
      const cur = detRaw(t.details), d = Object.assign({}, detRaw(add));
      if (Object.keys(cur).some(k => k !== "factory" && cur[k])) return "skip";   // 제미나이 조건: 그사이 준이 칸을 고쳤으면 손대지 않음
      Object.keys(cur).forEach(k => { if (cur[k]) d[k] = cur[k]; });
      const { data, error } = await sb.rpc("set_task_details", { p_id: id, p_details: d });
      if (error) throw error;
      scheduleReload();
      return data;
    },
    async boxFill(id, add) {   // v1.32.1 직접 등록 업무: 상자 칸이 비어 있을 때(공장만 있어도 빈 것으로 봄)만 AI 칸을 넣음. 반환 {prev, next} | 'skip'
      if (!needOnline()) throw new Error("오프라인");
      const { data: t, error: e1 } = await sb.from("tasks").select("details,status,done").eq("id", id).maybeSingle();
      if (e1 || !t) throw e1 || new Error("업무를 찾지 못했습니다");
      const cur = detRaw(t.details);
      if (t.status !== "정상" || t.done || Object.keys(cur).some(k => k !== "factory" && cur[k])) return "skip";
      const next = Object.assign({}, detRaw(add), cur.factory ? { factory: cur.factory } : {});
      if (!Object.keys(next).some(k => k !== "factory" && next[k])) return "skip";
      const { data, error } = await sb.rpc("set_task_details", { p_id: id, p_details: next });
      if (error) throw new Error(friendly(error));
      if (data !== "ok") return "skip";
      scheduleReload();
      return { prev: t.details == null ? null : cur, next };
    },
    async boxUndo(id, prev, next) {   // 넣은 칸이 그대로일 때만 되돌림
      if (!needOnline()) throw new Error("오프라인");
      const { data: t, error: e1 } = await sb.from("tasks").select("details").eq("id", id).maybeSingle();
      if (e1 || !t) throw e1 || new Error("업무를 찾지 못했습니다");
      const norm = o => JSON.stringify(Object.keys(o || {}).sort().reduce((a, k) => (a[k] = o[k], a), {}));
      if (norm(detRaw(t.details)) !== norm(next)) return "skip";
      const { error } = await sb.rpc("set_task_details", { p_id: id, p_details: prev || {} });
      if (error) throw new Error(friendly(error));
      scheduleReload();
      return "ok";
    },
    async setDispatch(id, disp) {   // v1.33 준이 배차 붙이기(disp) / 떼기(null)
      if (!needOnline()) throw new Error("오프라인");
      const { error } = await sb.rpc("set_task_dispatch", { p_id: id, p_disp: disp });
      if (error) throw new Error(friendly(error));
      scheduleReload();
    },
    async splitShip(id, product, lines) {   // v1.33.2 출고 업무 제품 줄별로 나누기 → 새 업무 id들
      if (!needOnline()) throw new Error("오프라인");
      const { data, error } = await sb.rpc("split_ship_task", { p_id: id, p_product: product, p_lines: lines });
      if (error) throw new Error(friendly(error));
      scheduleReload();
      return data || [];
    },
    async saveDrivers(list) {   // v1.33 단골 기사(번호는 DB에만)
      if (!needOnline()) throw new Error("오프라인");
      const clean = (list || []).filter(x => x && String(x.name || "").trim()).slice(0, 10).map(x => ({ name: String(x.name).trim().slice(0, 20), alias: (x.alias || []).map(y => String(y).trim().slice(0, 20)).filter(Boolean).slice(0, 5), plate: String(x.plate || "").replace(/\s+/g, "").slice(0, 20), phone: String(x.phone || "").replace(/[^\d]/g, "").slice(0, 11) }));
      const { error } = await sb.from("settings").upsert({ owner_id: user.id, updated_at: new Date().toISOString(), drivers: clean });
      if (error) throw new Error(friendly(error));
      scheduleReload();
      return clean;
    },
    async moveTaskDate(id, from, to) {   // v1.32 업무 날짜만 옮김(지금 DB 값을 다시 읽어 그대로 두고 날짜만). 그사이 날짜가 바뀌었으면 'skip'
      if (!needOnline()) throw new Error("오프라인");
      const { data: t, error: e1 } = await sb.from("tasks").select("task_date,vendor,content,category,status").eq("id", id).maybeSingle();
      if (e1 || !t) throw e1 || new Error("업무를 찾지 못했습니다");
      if (t.task_date !== from || t.status !== "정상") return "skip";
      const { error } = await sb.rpc("edit_task", { p_id: id, p_date: to, p_vendor: t.vendor, p_content: t.content, p_category: t.category });
      if (error) throw new Error(friendly(error));
      scheduleReload();
      return "ok";
    },
    async fillJobDetails(id, fill) {   // v1.31 같은 건에서 찾은 값: 빈 칸(제품은 "24톤"뿐일 때)만 채움. 반환 {prev} | 'skip'
      if (!needOnline()) throw new Error("오프라인");
      const { data: t, error: e1 } = await sb.from("tasks").select("details").eq("id", id).maybeSingle();
      if (e1 || !t) throw e1 || new Error("업무를 찾지 못했습니다");
      const cur = detRaw(t.details), d = Object.assign({}, cur);
      const tn = s => { const m = /(\d+(?:\.\d+)?)\s*톤/.exec(String(s || "")); return m ? +m[1] : null; };
      let n = 0;
      if (fill.product && window.BiseoMsg.BRANDLESS.test(cur.product || "") && (!cur.product || tn(cur.product) === tn(fill.product))) { d.product = String(fill.product).slice(0, 200); n++; }
      if (fill.dest && !String(cur.dest || "").trim()) { d.dest = String(fill.dest).slice(0, 200); n++; }
      if (fill.arrive && !String(cur.arrive || "").trim()) { d.arrive = String(fill.arrive).slice(0, 100); n++; }
      if (!n) return "skip";
      const { data, error } = await sb.rpc("set_task_details", { p_id: id, p_details: d });
      if (error) throw new Error(friendly(error));
      if (data !== "ok") throw new Error("저장 안 됨: " + data);
      scheduleReload();
      const filled = {}; ["product", "dest", "arrive"].forEach(k => { if (d[k] !== cur[k]) filled[k] = { from: cur[k] || "", to: d[k] }; });
      return { prev: cur, filled };
    },
    /** v1.88 칸 저장: 업무 글에 옛 값이 있으면 글도 같이. 바뀐 글이 없으면 전처럼 칸만 */
    async saveDet(id, t, d) {
      const c = window.BiseoMsg.contentSync(t.content, detRaw(t.details), d, t.category);
      if (c === String(t.content || "")) { const { data, error } = await sb.rpc("set_task_details", { p_id: id, p_details: d }); if (error) throw new Error(friendly(error)); return data; }
      const { error } = await sb.rpc("edit_task_full", { p_id: id, p_date: t.task_date, p_vendor: t.vendor, p_content: c, p_category: t.category, p_details: d }); if (error) throw new Error(friendly(error));
      return "ok";
    },
    async msgFill(id, vals, force) {   // v1.85 준이 문자에서 채운 값: 비었거나 '미정'인 칸(제품은 수량이 없을 때)에만. force = 준이 눌러 있던 값을 바꿈. 반환 {칸: {from, to}} | 'skip'
      if (!needOnline()) throw new Error("오프라인");
      const { data: t, error: e1 } = await sb.from("tasks").select("details,content,category,vendor,task_date").eq("id", id).maybeSingle();
      if (e1 || !t) throw e1 || new Error("업무를 찾지 못했습니다");
      const cur = detRaw(t.details), d = Object.assign({}, cur), out = {};
      Object.keys(vals || {}).forEach(k => { const v = String(vals[k] || "").trim(); if (!DET_KEYS.includes(k) || !v || v === cur[k] || !(force || window.BiseoFill.blank(cur, k))) return; d[k] = v; out[k] = { from: cur[k] || "", to: v }; });
      if (!Object.keys(out).length) return "skip";
      const data = await this.saveDet(id, t, d);   // v1.88
      if (data === "skip" || data === "same") return "skip";
      scheduleReload();
      return out;
    },
    async undoFillJob(id, filled) {   // v1.31 되돌리기: 채운 칸만, 아직 채운 값 그대로일 때만 원래 값으로(그사이 고친 칸은 그대로)
      if (!needOnline()) throw new Error("오프라인");
      const { data: t, error: e1 } = await sb.from("tasks").select("details,content,category,vendor,task_date").eq("id", id).maybeSingle();
      if (e1 || !t) throw e1 || new Error("업무를 찾지 못했습니다");
      const d = detRaw(t.details); let n = 0;
      Object.keys(filled || {}).forEach(k => { if (d[k] === filled[k].to) { if (filled[k].from) d[k] = filled[k].from; else delete d[k]; n++; } });
      if (!n) return "skip";
      const data = await this.saveDet(id, t, d);   // v1.88
      scheduleReload();
      return data;
    },
    async setTaskDetails(id, details) {   // 반환 'ok' | 'empty' | 'same' | 'skip' (알림·다시 불러오기 없음 — 여러 건 처리용)
      const { data, error } = await sb.rpc("set_task_details", { p_id: id, p_details: detRaw(details) });
      if (error) throw new Error(friendly(error));
      return data;
    },
    async saveOrg(org) {   // v1.12 공장·회사 목록 저장
      if (!needOnline()) throw new Error("오프라인");
      const clean = a => (a || []).map(x => ({ name: String(x.name || "").trim().slice(0, 30), alias: (x.alias || []).map(y => String(y).trim().slice(0, 30)).filter(Boolean).slice(0, 10) })).filter(x => x.name).slice(0, 20);
      const { error } = await sb.from("settings").upsert({ owner_id: user.id, updated_at: new Date().toISOString(), org: { factories: clean(org.factories), companies: clean(org.companies) } });
      if (error) throw new Error(friendly(error));
      scheduleReload();
    },
    reloadNow() { return loadAll(); },
    async setDone(id, done) {
      if (!needOnline()) throw new Error("오프라인");
      const { error } = await sb.from("tasks").update({ done, updated_at: new Date().toISOString() }).eq("id", id);
      if (error) { showToast(friendly(error)); throw error; }
      scheduleReload();
    },
    // ---- v1.4 AI 대화 ----
    // 질문 → 서버가 AI에 묻고 대화·확인 카드를 저장 (화면은 다시 불러오기로 그림)
    async chat(text, extra) {
      if (!needOnline()) throw new Error("오프라인");
      const { data } = await sb.auth.getSession();
      const token = data && data.session && data.session.access_token;
      let res, body = {};
      try {
        res = await fetch(CFG.supabaseUrl + "/functions/v1/biseo/chat", {
          method: "POST", headers: { "Content-Type": "application/json", Authorization: "Bearer " + token, apikey: CFG.anonKey },
          body: JSON.stringify({ ...(extra || {}), text })
        });
        body = await res.json().catch(() => ({}));
      } finally { scheduleReload(); }
      if (!res.ok) throw new Error(body.error || "AI 응답 실패 — 다시 시도해 주세요");
      return body;
    },
    confirmChat(id, cats) {   // v1.7.1: cats = 항목 순서대로 종류 배열(추가 항목만 쓰임, null = 자동)
      const ok = Array.isArray(cats) && cats.some(c => catOk(c));
      return rpc("confirm_chat", ok ? { p_chat_id: id, p_cats: cats.map(c => catOk(c) ? c : null) } : { p_chat_id: id });
    },
    pickCandidate(id, idx) { return rpc("pick_candidate", { p_chat_id: id, p_idx: idx }); },
    // v1.20 말로 저장: 녹음(WAV base64) → 받아쓴 글 (answer 모드는 저장/취소/번호 판단도)
    async voice(audio, mode, chatId, n, cmd) {
      if (!needOnline()) throw new Error("인터넷 연결이 필요합니다");
      // v1.77 끝없이 기다리지 않게: 서버가 두 번 해 보는 시간보다 조금 길게(55초) 기다리고 끊음
      const ctl = new AbortController(), late = new Error("받아쓰기 응답이 없습니다. 다시 말씀해 주세요"); let tm = 0;
      const limit = new Promise((_, no) => { tm = setTimeout(() => { no(late); ctl.abort(); }, 55000); });
      const run = (async () => {
      const { data } = await sb.auth.getSession();
      const token = data && data.session && data.session.access_token;
      const res = await fetch(CFG.supabaseUrl + "/functions/v1/biseo/voice", {
        method: "POST", signal: ctl.signal, headers: { "Content-Type": "application/json", Authorization: "Bearer " + token, apikey: CFG.anonKey },
        body: JSON.stringify({ audio, mode: mode === "answer" ? "answer" : "chat", chat_id: chatId || null, n: n || 0, ...(cmd ? { cmd: true } : {}) })
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(body.error || "받아쓰기 실패 — 다시 말해 주세요");
      return { text: String(body.text || ""), decision: body.decision || null, pick: Number.isInteger(body.pick) ? body.pick : null, steps: Array.isArray(body.steps) ? body.steps : null };
      })();
      run.catch(() => {});
      try { return await Promise.race([run, limit]); } finally { clearTimeout(tm); }
    },
    // v1.80 음성 명령: 말 → 할 일 순서 / 카톡 전송 표 만들기·결과 보기
    async command(text, prev) {
      const b = await this.talk("command", prev ? { text, prev } : { text }), xs = Array.isArray(b.steps) ? b.steps : [];
      if (!xs.length) throw new Error("명령을 알아듣지 못했습니다. 다시 말씀해 주세요");
      return xs.map(s => ({ ...s, keys: Array.isArray(s.keys) ? s.keys : [] }));
    },
    async kakaoTicket(o) { const b = await this.talk("kakao-ticket", o); if (!b.id) throw new Error("전송 준비에 실패했습니다"); return b.id; },
    async kakaoCancel(id) { const { data, error } = await sb.rpc("kakao_cancel", { p_id: id }); if (error) throw error; return data === true; },   // true = 아직 안 받아 간 표를 거둠
    async kakaoState(id) { const { data, error } = await sb.from("ui_state").select("v").eq("k", "ksend|" + id).maybeSingle(); if (error) throw error; return data ? data.v : null; },
    // v1.92 [오류 보내기]: 복사 대신 ui_state에 한 줄로 저장. 프로젝트 창의 AI가 읽고 처리하면 v에 done을 적음
    async cmdErrSend(id, v) {
      if (!sb || !user) throw new Error("로그인이 필요합니다");
      if (!navigator.onLine) throw new Error("인터넷 연결이 필요합니다");
      const { data, error } = await sb.rpc("ui_state_put", { p_items: [{ k: "cmderr|" + id, v, at: Date.now() }] });
      if (error) throw new Error(friendly(error));
      if (!(data >= 1)) throw new Error("저장되지 않았습니다");
    },
    // v3.23 비서 통화 녹음(비공개 저장소 talks, 본인 폴더)과 통화 기록 목록
    async talkRecPut(name, blob) { const { error } = await sb.storage.from("talks").upload(user.id + "/" + name, blob, { contentType: blob.type, upsert: false }); if (error && !/exist|duplicate/i.test(error.message || "") && String(error.statusCode) !== "409") throw error; },   // 이미 올라간 조각이면 된 것
    async talkRecList() { const out = []; for (let i = 0; i < 5; i++) { const { data, error } = await sb.storage.from("talks").list(user.id, { limit: 1000, offset: i * 1000, sortBy: { column: "name", order: "asc" } }); if (error) throw error; out.push(...(data || [])); if (!data || data.length < 1000) break; } return out; },
    async talkRecGet(name) { const { data, error } = await sb.storage.from("talks").download(user.id + "/" + name); if (error) throw error; return data; },
    async talkRecDel(names) { for (let i = 0; i < names.length; i += 100) { const part = names.slice(i, i + 100), { data, error } = await sb.storage.from("talks").remove(part.map(n => user.id + "/" + n)); if (error) throw error; if ((data || []).length < part.length) console.warn("talk rec del", (data || []).length, part.length); } },
    async talkLogs(before, q) {
      if (!needOnline()) throw new Error("인터넷 연결이 필요합니다");
      let r = sb.from("chat_messages").select("id,content,created_at").eq("role", "assistant").like("content", "📞 음성 대화%").is("hidden_at", null); if (before) r = r.lt("created_at", before); if (q) r = r.ilike("content", "%" + q.replace(/[\\%_]/g, "\\$&") + "%");
      const { data, error } = await r.order("created_at", { ascending: false }).limit(30); if (error) throw new Error(friendly(error)); return data || [];
    },
    // v1.49 비서와 통화: talk-start(입장권)·talk-now(새 자료)·talk-end(기록 저장)
    async talk(path, payload) {
      if (!needOnline()) throw new Error("인터넷 연결이 필요합니다");
      const { data } = await sb.auth.getSession();
      const token = data && data.session && data.session.access_token;
      const res = await fetch(CFG.supabaseUrl + "/functions/v1/biseo/" + path, {
        method: "POST", headers: { "Content-Type": "application/json", Authorization: "Bearer " + token, apikey: CFG.anonKey }, body: JSON.stringify(payload || {})
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) throw Object.assign(new Error(body.error || "서버 오류 — 잠시 뒤 다시 해 주세요"), { quota: !!body.quota, server: true });
      return body;
    },
    // v1.51 출고 도착 확인: 업무 id마다 확인한 도착 시각(due)을 적음. due null이면 지움
    async arriveOk(id, due) {
      if (!needOnline()) throw new Error("오프라인");
      const { error } = await sb.rpc("ui_state_put", { p_items: [{ k: "arrive_ok|" + id, v: due ? { due, at: new Date().toISOString() } : null, at: Date.now() }] });
      if (error) throw error;
    },
    // v2.7 AI 사용량(기간 합계). from·to = "2026-12-31"
    async aiUsage(from, to) {
      if (!needOnline()) throw new Error("인터넷 연결이 필요합니다");
      const { data, error } = await sb.rpc("ai_usage_report", { p_from: from, p_to: to });
      if (error) throw new Error(friendly(error));
      return data || { since: null, rows: [], days: [] };
    },
    dismissChat(id) { return rpc("dismiss_chat", { p_chat_id: id }); },
    // ---- v1.1 수집 앱 ----
    createPairCode() { return rpc("create_pair_code", {}); },
    blockDevice(id) { return rpc("block_device", { p_id: id }); },
    // v1.8.1 내가 보낸 메시지 AI 정리 요약 (날짜별, 글은 안전하게 바꿔서 돌려줌)
    async sentSummary(day) {
      const { data, error } = await sb.from("sent_summaries").select("day,items,msg_count,updated_at").eq("day", day).maybeSingle();
      if (error) throw new Error(friendly(error));
      return data ? cleanSent(data) : null;
    },
    async makeSentSummary(day) {
      const { data } = await sb.auth.getSession();
      const res = await fetch(CFG.supabaseUrl + "/functions/v1/biseo/sent-summary", {
        method: "POST", headers: { "Content-Type": "application/json", Authorization: "Bearer " + (data.session && data.session.access_token) }, body: JSON.stringify({ date: day })
      });
      const j = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(j.error || "요약 실패");
      return cleanSent(j);
    },
    // v1.9.1 AI 정리 요약 직접 고치기 (idx -1 = 추가, status 숨김/해제)
    async saveSentEdit(day, idx, eid, item) {
      const items = await rpc("save_sent_edit", { p_day: day, p_idx: idx, p_edit_id: eid || null, p_item: item });
      return cleanSent({ day, items: items || [] }).items;
    },
    async hiddenEdits() {
      const { data, error } = await sb.from("sent_edits").select("id,title,final").eq("active", true).eq("status", "숨김").order("edited_at", { ascending: false }).limit(30);
      if (error) throw new Error(friendly(error));
      return (data || []).map(e => ({ id: e.id, title: esc(e.title || e.final || "") }));
    },
    // v1.9.5 지우기 = 숨기기(hidden_at). 500건씩 나눠 보냄. 반환 = 바뀐 수
    uiChanged, memos, memoPut,
    uiPull, uiFresh: async () => { if (!sb || !user || !navigator.onLine || uiOff) return false; await uiPull(true); return !uiOff && !Object.keys(uiQueue()).some(k => k.startsWith("msg_learn|")); },   // v1.60 서버 값을 읽었고 올릴 기억이 남지 않았는지
    get hasOlder() { return olderEnd !== true; },
    async loadOlder() {   // 가장 오래된 것보다 앞의 500건. 같은 시각 경계는 겹쳐 읽고 id로 거름
      if (!needOnline()) throw new Error("오프라인");
      const all = baseRaw.concat(older), have = new Set(all.map(m => m.id)), last = all[all.length - 1];
      let q = sb.from("raw_messages").select(RAW_COLS).is("hidden_at", null);
      if (last) q = q.lte("sent_at", new Date(Date.parse(last.sent_at) + 1).toISOString());   // 1밀리초 넉넉히(같은 시각 묶음이 잘리지 않게)
      const { data, error } = await q.order("sent_at", { ascending: false }).order("id", { ascending: false }).limit(RAW_N + 1);
      if (error) throw error;
      const add = (data || []).filter(m => !have.has(m.id));
      olderOn = true; olderEnd = (data || []).length < RAW_N + 1 || !add.length;
      older = older.concat(add);
      if (lastData) applyData(lastData);
      return add.length;
    },
    async backupInfo() { const { data, error } = await sb.rpc("biseo_backup_info"); if (error) throw error; return data; },
    async backupFile() {
      if (!needOnline()) throw new Error("오프라인");
      const { data, error } = await sb.rpc("biseo_backup_file"); if (error) throw error;
      if (!data || !data.data || !Array.isArray(data.data.tasks)) throw new Error("내용이 비었습니다");
      await sb.rpc("ui_state_put", { p_items: [{ k: "backup_file", v: 1, at: Date.now() }] });
      return data;
    },
    async setHidden(kind, ids, hide) {
      let n = 0;
      if (kind === "msg" && Array.isArray(ids)) {   // v1.43 더 불러온 이전 기록도 바로 빠지고, 되돌리면 다시 보임
        const s = new Set(ids);
        if (hide) { older.filter(m => s.has(m.id)).forEach(m => { olderStash[m.id] = m; }); older = older.filter(m => !s.has(m.id)); }
        else { ids.forEach(i => { if (olderStash[i]) { older.push(olderStash[i]); delete olderStash[i]; } }); older.sort((a, b) => Date.parse(b.sent_at) - Date.parse(a.sent_at)); }
      }
      if (!hide && ids == null) { n = await rpc("set_hidden", { p_kind: kind, p_ids: null, p_hide: false }); scheduleReload(); return n || 0; }
      const list = Array.from(new Set(ids || []));
      for (let i = 0; i < list.length; i += 500) n += (await rpc("set_hidden", { p_kind: kind, p_ids: list.slice(i, i + 500), p_hide: !!hide })) || 0;
      scheduleReload();
      return n;
    },
    // v1.40 수집 표시(문자·카톡·통화): 종류별 마지막으로 받은 시각(읽기만)
    async lastBySource() {
      if (!sb || !user) return null;
      const out = {};
      await Promise.all(["sms", "kakao", "call"].map(async k => {
        const { data } = await sb.from("raw_messages").select("sent_at").eq("source", k).order("sent_at", { ascending: false }).limit(1);
        out[k] = data && data[0] ? Date.parse(data[0].sent_at) || 0 : 0;
      }));
      return out;
    },
    async hiddenCounts() { return (await rpc("hidden_counts", {})) || {}; },
    // v1.14 하루 타임라인: 읽기만(다시 불러오기를 부르지 않음). 글은 모두 escape
    // v1.16 하루 요약: 저장본은 RLS로 읽기(AI 없음), 만들기·다시 요약은 서버
    async daySummary(d) {
      if (!sb || !user) throw new Error("로그인 필요");
      const { data, error } = await sb.from("day_summaries").select("day,summary,counts,msg_count,last_msg_at,updated_at,edited_at").eq("day", d).maybeSingle();
      if (error) throw new Error(friendly(error));
      return data ? cleanDaySum(data) : null;
    },
    // v1.67 아침·낮·저녁 정리: 읽기는 본인 것만(RLS), 만들기는 서버
    async digests() {
      if (!sb || !user) throw new Error("로그인 필요");
      const from = new Date(Date.now() + 9 * 3600000 - 2 * 86400000).toISOString().slice(0, 10);
      const { data, error } = await sb.from("digests").select("day,slot,body,made_at").gte("day", from).order("day", { ascending: false }).limit(9);
      if (error) throw new Error(friendly(error));
      return (data || []).map(cleanDigest).filter(Boolean);
    },
    async makeDigest(slot, force) {
      const { data } = await sb.auth.getSession();
      const res = await fetch(CFG.supabaseUrl + "/functions/v1/biseo/digest", { method: "POST", headers: { "Content-Type": "application/json", Authorization: "Bearer " + (data.session && data.session.access_token) }, body: JSON.stringify({ slot, force: !!force }) });
      const j = await res.json().catch(() => ({})); if (!res.ok) throw new Error(j.error || "정리를 만들지 못했습니다");
      return res.status === 202 ? null : cleanDigest(j);
    },
    // v1.76 챙길 약속: 읽기는 본인 것만(RLS), 상태 바꾸기는 함수로, 찾기·재고 셈은 서버
    async followups() {
      if (!sb || !user) throw new Error("로그인 필요");
      const from = new Date(Date.now() - 60 * 86400000).toISOString();
      const { data, error } = await sb.from("followups").select("id,kind,who,what,due,due_text,src,said_at,quote,state,closed_how,closed_at").gte("said_at", from).order("said_at", { ascending: false }).limit(300);
      if (error) throw new Error(friendly(error));
      return data || [];
    },
    // v3.17 보관함 [조작]: 그날(KST) 남은 조작 기록을 읽기만 함(RLS: 본인 것만). 화면은 ops.js
    async opsDay(day) {
      if (!sb || !user) throw new Error("로그인 필요");
      const need = r => { if (r.error) throw new Error(friendly(r.error)); return r.data || []; };
      const from = new Date(day + "T00:00:00+09:00").toISOString(), to = new Date(Date.parse(day + "T00:00:00+09:00") + 86400000).toISOString();
      const within = (q, col) => q.gte(col, from).lt(col, to).order(col, { ascending: false }).limit(1000);
      const [audit, follows, missed, ht, hm, hp] = (await Promise.all([
        within(sb.from("audit_log").select("action,target,before,after,created_at").in("action", Object.keys(Ops.ACT)), "created_at"),
        within(sb.from("followups").select("who,what,closed_at").eq("closed_how", "me"), "closed_at"),
        within(sb.from("missed_calls").select("name,num,done_at"), "done_at"),
        within(sb.from("tasks").select("vendor,content,hidden_at"), "hidden_at"),
        within(sb.from("raw_messages").select("sender,room,body,hidden_at"), "hidden_at"),
        within(sb.from("proposals").select("vendor,summary,hidden_at"), "hidden_at")
      ])).map(need);
      const ids = new Set(), msgIds = [];
      audit.forEach(a => { if (/^문자/.test(a.action) && !a.action.includes("옛 표시")) msgIds.push(a.target); else ids.add(a.target); ((a.after && a.after.tasks) || []).forEach(x => ids.add(x)); ((a.after && a.after.ids) || []).forEach(x => ids.add(x)); });
      const uuid = l => [...l].filter(x => /^[0-9a-f]{8}-[0-9a-f-]{27}$/.test(x));
      const by = async (table, cols, list) => { let out = []; for (let i = 0; i < list.length; i += 60) out = out.concat(need(await sb.from(table).select(cols).in("id", list.slice(i, i + 60)))); return out; };
      const names = {}, msgs = {}, all = uuid(ids);
      const [ts, ps, pi, ms] = await Promise.all([by("tasks", "id,vendor,content", all), by("proposals", "id,vendor,summary", all), by("prod_items", "id,party,product", all), by("task_msgs", "id,to_name,body", uuid(msgIds))]);
      ts.forEach(x => { names[x.id] = { who: x.vendor, text: x.content }; });
      ps.forEach(x => { names[x.id] = { who: x.vendor, text: x.summary }; });
      pi.forEach(x => { names[x.id] = { who: x.party, text: x.product }; });
      ms.forEach(x => { msgs[x.id] = { who: x.to_name, text: x.body }; });
      const hidden = [...ht.map(x => ({ at: x.hidden_at, who: x.vendor, text: x.content })), ...hm.map(x => ({ at: x.hidden_at, who: x.room || x.sender, text: x.body })), ...hp.map(x => ({ at: x.hidden_at, who: x.vendor, text: x.summary }))];
      return { audit, names, msgs, follows, missed, hidden };
    },
    // v2.2 부재중 전화: 읽기는 본인 것만(RLS), 완료는 함수로
    async missedCalls(days) {
      if (!sb || !user) throw new Error("로그인 필요");
      const { data, error } = await sb.from("missed_calls").select("id,num,at,name,kind,hint,tried_at,back_at,done_at").gte("at", new Date(Date.now() - days * 86400000).toISOString()).is("back_at", null).is("done_at", null).order("at", { ascending: false }).limit(300);
      if (error) throw new Error(friendly(error));
      return data || [];
    },
    async missedDone(ids, on) { if (!needOnline()) throw new Error("오프라인"); const { error } = await sb.rpc("missed_done", { p_ids: ids, p_done: on }); if (error) throw error; },
    async followSet(id, state) { if (!needOnline()) throw new Error("오프라인"); const { error } = await sb.rpc("followup_set", { p_id: id, p_state: state }); if (error) throw error; },
    // v3.24 먼저 챙길 것: 읽기는 본인 것만(RLS), 누른 것은 함수로
    async cares() {
      if (!sb || !user) throw new Error("로그인 필요");
      const [a, b] = await Promise.all([sb.from("cares").select("id,key,kind,who,title,why,ask,draft,links,due,urgent,state,show_at,follow_id").eq("state", "open").order("show_at", { ascending: true }).limit(100), sb.from("ui_state").select("v").eq("k", "care_mute").limit(1)]);
      if (a.error) throw new Error(friendly(a.error)); const l = b.data && b.data[0] && b.data[0].v && b.data[0].v.list;
      return { rows: a.data || [], mutes: Array.isArray(l) ? l : [] };
    },
    async careSet(id, act) { if (!needOnline()) throw new Error("오프라인"); const { data, error } = await sb.rpc("care_set", { p_id: id, p_act: act }); if (error) throw error; return data; },
    async careMute(kind, who, on) { if (!needOnline()) throw new Error("오프라인"); const { data, error } = await sb.rpc("care_mute", { p_kind: kind, p_who: who, p_on: on }); if (error) throw error; return data; },
    followFind() { return this.talk("follow", {}); },
    stockBoard() { return this.talk("stock-board", {}); },
    // v1.91 생산 발주 내역: 읽기는 본인 것만(RLS), 직접 기록은 함수로, 연락 읽기는 서버
    async prodData() {
      if (!sb || !user) throw new Error("로그인 필요");
      const need = r => { if (r.error) throw new Error(friendly(r.error)); return r.data || []; };
      const from = new Date(Date.now() + 9 * 3600000 - 14 * 86400000).toISOString().slice(0, 10);
      const [items, events, tasks, st] = await Promise.all([
        sb.from("prod_items").select("id,side,party,product").order("updated_at", { ascending: false }).limit(200),
        sb.from("prod_events").select("id,item_id,at,src,who,act,target_tons,add_tons,stock_tons,qty_text,due,due_text,note,quote,void_at,created_at").order("at", { ascending: false }).limit(1000),
        sb.from("tasks").select("id,task_date,vendor,content,details,status,done,origin,created_at").eq("category", "출고").is("hidden_at", null).gte("task_date", from).order("task_date").limit(300),
        sb.from("settings").select("org").maybeSingle()
      ]);
      const ts = need(tasks), ids = ts.map(t => t.id); let audits = [];
      for (let i = 0; i < ids.length; i += 60) audits = audits.concat(need(await sb.from("audit_log").select("action,target,before,after,created_at").in("target", ids.slice(i, i + 60))
        .in("action", ["업무 고침", "업무 칸 고침", "업무 변경(통합)", "출고 취소", "업무 등록 취소", "완료 표시", "완료 해제", "배차 완료 자동 연결", "배차 연결(준)"]).order("created_at", { ascending: false }).limit(1000)));
      return { items: need(items), events: need(events), tasks: ts, audits, org: (st.data && st.data.org) || {} };
    },
    async prodAct(id, act, note) { if (!needOnline()) throw new Error("오프라인"); const { error } = await sb.rpc("prod_act", { p_item: id, p_act: act, p_note: note || "" }); if (error) throw error; },
    async prodVoid(id, on) { if (!needOnline()) throw new Error("오프라인"); const { error } = await sb.rpc("prod_void", { p_event: id, p_void: !!on }); if (error) throw error; },
    prodSync(force) { return this.talk("prod", { force: !!force }); },
    // 출고 발주 문자(docs/153): 읽기는 본인 것만(RLS). 회사 방·사람의 카톡·문자 90일 + 출고 업무 + 이어진 승인 카드 + 직접 고친 것
    async reqData() {
      if (!sb || !user) throw new Error("로그인 필요");
      const need = r => { if (r.error) throw new Error(friendly(r.error)); return r.data || []; };
      const all = async (q, n = 20) => { let out = []; for (let i = 0; i < n; i++) { const d = need(await q().range(i * 1000, i * 1000 + 999)); out = out.concat(d); if (d.length < 1000) break; } return out; };
      const from = new Date(Date.now() - 90 * 86400000).toISOString(), day = new Date(Date.now() + 9 * 3600000 - 95 * 86400000).toISOString().slice(0, 10);
      const [st, al] = await Promise.all([sb.from("settings").select("org").maybeSingle(), sb.from("aliases").select("kind,alias,canonical").eq("kind", "거래처").limit(500)]);
      if (st.error) throw new Error(friendly(st.error));
      const org = (st.data && st.data.org) || {}, aliases = need(al), cs = org.companies || [];
      const words = [...new Set(["에스알티엔씨", ...cs.flatMap(c => [String(c.name).length >= 4 ? String(c.name).slice(0, 2) : c.name, ...(c.alias || [])]), ...aliases.filter(a => cs.some(c => c.name === a.canonical)).map(a => a.alias)].map(w => String(w || "").replace(/[^0-9A-Za-z가-힣 ]/g, "").trim()).filter(w => w.length >= 2))];
      const or = words.flatMap(w => [`room.ilike."%${w}%"`, `sender.ilike."%${w}%"`]).join(",");
      const [msgs, tasks, over] = await Promise.all([
        all(() => sb.from("raw_messages").select("id,source,sender,room,body,sent_at,outgoing").in("source", ["kakao", "sms"]).eq("outgoing", false).eq("excluded", false).is("hidden_at", null).gte("sent_at", from).or(or).order("sent_at").order("id")),
        all(() => sb.from("tasks").select("id,task_date,vendor,content,details,status,done,created_at,proposal_id").in("category", ["출고", "배차"]).is("hidden_at", null).gte("task_date", day).order("task_date").order("id"), 5),
        all(() => sb.from("ui_state").select("k,v").like("k", "oship|%").not("v", "is", null).order("k"), 3)
      ]);
      const ids = msgs.map(m => m.id); let props = [];
      for (let i = 0; i < ids.length; i += 80) props = props.concat(need(await sb.from("proposals").select("id,vendor,origin_ids,details").overlaps("origin_ids", ids.slice(i, i + 80)).limit(1000)));
      return { org, aliases, msgs, tasks, props, over: Object.fromEntries(over.map(r => [r.k.slice(6), r.v])) };
    },
    async reqOver(key, v) { if (!needOnline()) throw new Error("오프라인"); const { error } = await sb.rpc("ui_state_put", { p_items: [{ k: "oship|" + key, v: v || null, at: Date.now() }] }); if (error) throw error; },
    // 지금 나와 있어야 하는 정리(시각이 지난 것 중 마지막)
    digestDue() {
      const st = mySettings || {}, k = new Date(Date.now() + 9 * 3600000), hm = k.toISOString().slice(11, 16), dow = k.getUTCDay() || 7, days = Array.isArray(st.brief_days) ? st.brief_days : [1, 2, 3, 4, 5, 6], ok = days.includes(dow);
      if (hm >= (st.eve_time || "18:30")) return "eve"; if (ok && st.noon_on !== false && hm >= (st.noon_time || "11:50")) return "noon"; return ok && st.brief_on !== false && hm >= (st.brief_time || "07:30") ? "am" : "";
    },
    async makeDaySummary(d, force, discard) {
      const { data } = await sb.auth.getSession();
      const res = await fetch(CFG.supabaseUrl + "/functions/v1/biseo/day-summary", {
        method: "POST", headers: { "Content-Type": "application/json", Authorization: "Bearer " + (data.session && data.session.access_token) }, body: JSON.stringify({ date: d, force: !!force, discard_edit: !!discard })
      });
      const j = await res.json().catch(() => ({}));
      if (!res.ok) { const e = new Error(j.error || "요약 실패"); e.edited = j.edited === true; throw e; }
      return cleanDaySum(j);
    },
    // v1.18 하루 요약 직접 고치기·AI 요약으로 되돌리기 (DB 함수가 본인·형식 검사)
    async editDaySummary(d, sum) {
      if (!sb || !user) throw new Error("로그인 필요");
      const { data, error } = await sb.rpc("edit_day_summary", { p_day: d, p_summary: sum });
      if (error) throw new Error(friendly(error));
      return cleanDaySum(data);
    },
    async restoreDaySummary(d) {
      if (!sb || !user) throw new Error("로그인 필요");
      const { data, error } = await sb.rpc("restore_day_summary", { p_day: d });
      if (error) throw new Error(friendly(error));
      return cleanDaySum(data);
    },
    // v1.17 통화 나/상대 다시 구분·원래대로 (서버가 처리. 카드·업무는 안 바뀜)
    async relabel(id, restore) {
      if (!sb || !user) throw new Error("로그인 필요");
      const { data } = await sb.auth.getSession();
      const res = await fetch(CFG.supabaseUrl + "/functions/v1/biseo/relabel", {
        method: "POST", headers: { "Content-Type": "application/json", Authorization: "Bearer " + (data.session && data.session.access_token) }, body: JSON.stringify({ id, restore: !!restore })
      });
      const j = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(j.error || "다시 구분 실패");
      scheduleReload();
      return { body: esc(j.body || ""), points: cleanPts(j.points), hasOrig: j.has_orig === true, mode: String(j.mode || "") };
    },
    // v1.37 연락 정리: 하루 연락(day_timeline) + 손 정리(contact_notes)
    async contactDay(d) {
      if (!sb || !user) throw new Error("로그인 필요");
      if (!/^\d{4}-\d{2}-\d{2}$/.test(d)) throw new Error("날짜 형식");
      const [tl, cn, al] = await Promise.all([
        this.dayTimeline(d),
        sb.from("contact_notes").select("id,kind,day,name,channel,at_time,memo,done,hidden,hidden_at").eq("day", d).in("kind", ["day", "manual"]).limit(300),
        sb.from("contact_notes").select("id,key,name,vendor").eq("kind", "alias").is("hidden_at", null).limit(500)
      ]);
      if (cn.error) throw cn.error; if (al.error) throw al.error;
      const days = {}, manuals = [];
      (cn.data || []).forEach(r => {
        if (r.kind === "day") days[r.name] = { id: r.id, done: !!r.done, hidden: !!r.hidden, memo: String(r.memo || "") };
        else if (!r.hidden_at) manuals.push({ id: r.id, name: String(r.name), channel: String(r.channel), time: String(r.at_time), memo: String(r.memo || "") });
      });
      const aliases = {}; (al.data || []).forEach(r => { aliases[String(r.key)] = { id: r.id, name: String(r.name), vendor: String(r.vendor || "") }; });
      return { tl, days, manuals: manuals.sort((a, b) => a.time.localeCompare(b.time)), aliases };
    },
    async contactPut(obj) {
      if (!needOnline()) throw new Error("오프라인");
      const { data, error } = await sb.rpc("contact_note_put", { p: obj });
      if (error) throw new Error(friendly(error));
      return data;
    },
    async contactHide(id, hide) {
      if (!needOnline()) throw new Error("오프라인");
      const { error } = await sb.rpc("contact_note_hide", { p_id: id, p_hide: !!hide });
      if (error) throw new Error(friendly(error));
    },
    async roomPaste(day, items) {   // v1.47 차량 오더 방 빠진 글 채우기
      if (!needOnline()) throw new Error("오프라인");
      const { data, error } = await sb.rpc("room_posts_paste", { p_day: day, p_items: items });
      if (error) throw new Error(friendly(error));
      return data || { new: 0, same: 0 };
    },
    async dayTimeline(d) {
      if (!sb || !user) throw new Error("로그인 필요");
      if (!navigator.onLine) throw new Error("오프라인");
      const { data, error } = await sb.rpc("day_timeline", { p_day: d });
      if (error) throw error;
      const STATES = ["대기", "등록", "거절", "변경됨", "묶음", "기록", "처리중"];
      const items = (data && Array.isArray(data.items) ? data.items : []).map(x => {
        const raw = String(x.sender || "");
        const nameOnly = raw.replace(/\s*\(?\+?\d[\d\s-]{6,}\)?\s*$/, "").trim();
        const peer = x.source === "kakao" ? (x.room || raw) : (nameOnly || raw || "미확인");
        const who = x.outgoing ? "나 → " + peer : peer;
        const convId = x.source === "kakao" ? normRoom(x.room || raw) : (raw.replace(/\D/g, "") || raw);
        return {
          id: x.id, source: x.source, ch: src(x.source)[0], icon: src(x.source)[1], time: kst(x.sent_at).time, ms: Date.parse(x.sent_at) || 0,
          who: esc(who), conv: x.source + "|" + (x.outgoing ? "o" : "i") + "|" + convId, outgoing: !!x.outgoing, roomKey: x.source === "kakao" ? normRoom(x.room || "") : "",
          pkey: contactKey(x.source, raw, x.room, x.outgoing, x.id), peer: esc(peer),   // v1.37 연락 정리 사람 열쇠(글로만)
          rec: window.Phone ? Phone.rec(x.source, raw, x.sent_at) : null,   // v2.2 녹음 듣기
          dur: esc(x.dur || ""), line: esc(x.line || ""), lineAi: !!x.line_ai, biz: x.biz === true ? true : x.biz === false ? false : null,
          state: STATES.includes(x.state) ? x.state : "기록", body: esc(x.body || ""),
          points: cleanPts(x.points), hasOrig: x.has_orig === true, timeUnknown: x.time_unknown === true   // v1.17 통화 건별 요약·처음 글 있음
        };
      });
      return { day: d, more: !!(data && data.more), items };
    },
    async reprocess(id) {
      await rpc("reprocess_proposal", { p_id: id });
      // 서버 함수에 바로 처리 요청 (실패해도 다음 문자 수신 때 다시 처리됨)
      try {
        const { data } = await sb.auth.getSession();
        const res = await fetch(CFG.supabaseUrl + "/functions/v1/biseo/process", {
          method: "POST", headers: { "Content-Type": "application/json", Authorization: "Bearer " + (data.session && data.session.access_token) }, body: "{}"
        });
        const j = await res.json().catch(() => ({}));
        scheduleReload();
        return res.ok ? j : { error: j.error || "처리 요청 실패" };
      } catch (e) { return { error: friendly(e) }; }
    },
    // v1.3: 서버 상태(받아쓰기 키 유무)
    async health() {
      try { const r = await fetch(CFG.supabaseUrl + "/functions/v1/biseo/health", { cache: "no-store" }); return r.ok ? await r.json() : null; }
      catch (e) { return null; }
    },
    async saveSettingsChecked(patch) {   // v1.7: 실패하면 알려 줌
      if (!needOnline()) throw new Error("오프라인");
      const { error } = await sb.from("settings").upsert(Object.assign({ owner_id: user.id, updated_at: new Date().toISOString() }, patch));
      if (error) throw new Error(friendly(error));
      scheduleReload();
    },
    async makeGcalToken() {
      if (!needOnline()) throw new Error("오프라인");
      const { data, error } = await sb.rpc("create_gcal_token");
      if (error) throw new Error(friendly(error));
      scheduleReload();
      return data;
    },
    async saveSettings(patch) {
      if (!user || !navigator.onLine) return;
      await sb.from("settings").upsert(Object.assign({ owner_id: user.id, updated_at: new Date().toISOString() }, patch));
    },
    async slipStates(ids) {   // v3.5 장부앱 출고증을 보냈는지(읽기만). 실패는 부른 쪽에서 조용히
      if (!user || !navigator.onLine) throw new Error("오프라인");
      const { data, error } = await sb.rpc("slip_task_states", { p_tasks: ids }); if (error) throw error; return data || [];
    },
    async bucketGet(key) {   // v3.8 통 사진(제품+뚜껑색마다 한 번 저장)
      if (!user || !navigator.onLine) throw new Error("오프라인");
      const { data, error } = await sb.from("bucket_photos").select("bucket,label,pos,mark,title").eq("owner_id", user.id).eq("key", key).maybeSingle(); if (error) throw error; return data;
    },
    async photoStates(ids) { const { data, error } = await client.rpc("photo_task_states", { p_tasks: ids }); if (error) throw error; return data || []; },
    async photoMark(rows) { const { error } = await client.from("photo_sent").upsert(rows.map(r => ({ ...r, owner_id: api.user.id })), { onConflict: "owner_id,task_id,key" }); if (error) throw error; },
    async jobOfTask(id) { const { data, error } = await client.from("ship_jobs").select("id").eq("task_id", id).is("hidden_at", null).limit(1); if (error) throw error; return data && data[0] ? data[0].id : ""; },
    async talkAdd(o) { const { data, error } = await client.rpc("ship_talk_add", o); if (error) throw error; return data || {}; },
    async talkView(job) { const { data, error } = await client.rpc("ship_talk_view", { p_job: job }); if (error) throw error; return data || {}; },
    async bucketList() {   // 설정 > 통 사진: 저장해 둔 제품
      if (!user || !navigator.onLine) throw new Error("오프라인");
      const { data, error } = await sb.from("bucket_photos").select("key,title").eq("owner_id", user.id).neq("key", "_shelf").order("updated_at", { ascending: false }).limit(100); if (error) throw error; return data || [];
    },
    async bucketPut(key, patch) {
      if (!user || !navigator.onLine) throw new Error("오프라인");
      const { error } = await sb.from("bucket_photos").upsert(Object.assign({ owner_id: user.id, key, updated_at: new Date().toISOString() }, patch)); if (error) throw error;
    },
    async markAppSeen() {   // v1.35 앱이 보임 = 새 업무 본 것(놓친 업무 전화 안 울림). 실패는 조용히
      if (!user || !navigator.onLine) return false;
      try { const { error } = await sb.rpc("mark_app_seen"); return !error; } catch (e) { return false; }
    },
    missCallCfg, MISS_WAITS,
    reload: loadAll
  };
  window.Store = Store;
})();
