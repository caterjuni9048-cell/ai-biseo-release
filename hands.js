/* v3.21 비서 통화의 손: 승인 카드 · 양식 문자 · 차량 · 메모 · 화면 · 설정 · 그 밖(준 1/2 "최대한 목소리로 컨트롤")
   여기서는 아무것도 바로 바꾸지 않음. {card}를 돌려주면 talk.js가 읽어 주고 준의 말을 확인한 뒤 card.fn을 부름. 바로 하는 것은 {reply}(목록 읽기)와 화면 이동뿐.
   실제 처리는 모두 화면 버튼과 같은 함수. 설계 docs/191 */
const Hands = (() => {
  const $ = id => document.getElementById(id);
  const KIND = { confirm: ["o", "출고 확인 문자"], factory: ["f", "공장 출고 문자"], dispatch: ["d", "배차 문자"], ipcha: ["i", "입차 문자"], intake: ["", "입고 요청 문자"], finish: ["c", "출고 완료 글"] };
  const HOLD = /확인 필요|야상\/당착 확인/, Q_KEY = "biseo_talk_send", Q_MS = 600000;
  const no = why => ({ reply: { status: "거절", why } }), ans = (answer, note) => ({ reply: { status: "답", answer, ...(note ? { note } : {}) } });
  const md = d => /^\d{4}-\d\d-\d\d$/.test(d || "") ? `${+d.slice(5, 7)}/${+d.slice(8, 10)}` : "";
  const flat = s => String(s || "").replace(/[\s.,!?~…"'·:;()[\]\-–—/→]/g, "");
  const cut = (s, n) => { const t = String(s || "").replace(/\s+/g, " ").trim(); return t.length > n ? t.slice(0, n) + "…" : t; };
  const plain = h => unesc(String(h || "").replace(/<[^>]*>/g, "")).replace(/\s+/g, " ").trim();
  /** 전화번호는 AI에 안 보냄(화면 카드에는 그대로) */
  const noTel = s => String(s || "").replace(/0\d{1,2}[-. ]?\d{3,4}[-. ]?\d{4}(?!\d)/g, "(전화번호는 화면에 있음)");
  const label = t => { const d = t.rawDetails || {}; return [md(t.date), String(t.rawVendor || "").replace(/\([^)]*\)/g, "").trim(), cut(d.product || t.rawContent, 40), String(d.dest || "").split(/\s+/).slice(0, 3).join(" ")].filter(Boolean).join(" "); };
  const reload = () => Promise.resolve().then(() => Store.reload());
  const taskOf = (cx, key) => { const it = cx.item(key); return it ? approvedTasks.find(t => t.id === it.id) : null; };
  const NOKEY = "어느 업무인지 모르는 표시입니다. 자료의 괄호 표시를 그대로 쓰거나 work_now로 다시 읽으세요";
  /** 말한 낱말이 가장 많이 맞는 것들 */
  function match(xs, text, of) {
    const w = String(text || "").split(/[\s,·]+/).map(flat).filter(x => x.length >= 2); if (!w.length) return [];
    const sc = xs.map(x => { const t = flat(of(x)); return [w.filter(k => t.includes(k)).length, x]; }).filter(x => x[0] > 0).sort((a, b) => b[0] - a[0]); return sc.filter(x => x[0] === sc[0][0]).map(x => x[1]);
  }
  const pickCard = (xs, of, next) => ({ card: { kind: "pick", items: xs.slice(0, 5).map(x => ({ label: of(x) })), pick: i => next(xs[i]) } });

  // ---------- 1. 승인 카드 ----------
  const propSig = p => JSON.stringify([p.rawSummary, p.raw && p.raw.vendor, p.date, p.target && [p.target.id, p.target.date, p.target.vendor, p.target.summary, p.target.done], p.rawDetails, (p.items || []).map(x => [x.content, x.date, x.vendor]), p.led && p.led.rows, p.refGone]);
  const rowSay = (x, i) => `${i + 1}번 줄 ${[md(x.date), plain(x.vendor), plain(x.content)].filter(Boolean).join(" ")}`;
  async function cards(a, cx) {
    const ops = [], seen = new Set();
    for (const x of (Array.isArray(a.items) ? a.items : []).slice(0, 5)) {
      const id = cx.hand("card", x && x.key), p = id && pendingProposals.find(y => y.id === id);
      if (!p) return no("승인 대기에 없는 표시입니다. 이미 처리됐을 수 있습니다. work_now로 다시 읽으세요");
      if (seen.has(id)) continue; seen.add(id);
      const say = plain(propSay(p)), head = p.led ? "장부앱 카드 " : "";
      if (x.decision === "reject") { ops.push({ id, d: "reject", sig: propSig(p), text: `거절: ${head}${say}`, need: say }); continue; }
      if (x.decision !== "approve") return no("승인인지 거절인지 물어보세요");
      if (p.led && p.refGone) return no(`${say}: 고칠 업무가 없어진 카드라 거절만 할 수 있습니다. 거절할지 물어보세요`);
      const rows = x.mode === "one" ? null : splitRows(p);
      if (rows && !(x.mode === "new" && p.target)) {
        const want = (Array.isArray(x.rows) ? x.rows : []).map(Number).filter(n => n >= 1 && n <= rows.length), on = rows.map((r, i) => ({ r, i })).filter(o => want.length ? want.includes(o.i + 1) : o.r.on);
        if (!on.length) return ans(rows.map(rowSay).join(". "), "체크된 줄이 없습니다. 몇 번 줄을 등록할지 물어보고 rows에 번호를 넣어 다시 부르세요");
        const bad = on.find(o => !o.r.content.trim() || !o.r.date); if (bad) return ans(`${rowSay(bad.r, bad.i)}: 날짜나 내용이 비어 있습니다`, "그 줄을 뺄지(rows에 나머지 번호), 화면에서 날짜를 넣을지 물어보세요");
        const dup = on.filter(o => o.r.dup).map(o => `${o.i + 1}번 줄은 비슷한 업무가 이미 있음`);
        ops.push({ id, d: "split", on: on.map(o => o.i), sig: propSig(p), text: `따로 ${on.length}건 등록: ${on.map(o => rowSay(o.r, o.i) + (o.r.act === "update" ? " (기존 업무 수정)" : "")).join(". ")}${on.length < rows.length ? `. 나머지 ${rows.length - on.length}줄은 등록하지 않음` : ""}${dup.length ? ". " + dup.join(", ") : ""}`, need: plain(on[0].r.content) }); continue;
      }
      const upd = !!p.target && x.mode !== "new"; let fac = "";
      if (facNeeded(p) && !p.led && !propFacValue(p) && !upd) {
        const fs = facOptions(), f = flat(x.factory), hit = f && fs.find(o => { const n = flat(o.label); return n.includes(f) || f.includes(flat(o.name)); });
        if (!hit && !/미확인|모름|몰라|나중/.test(x.factory || "")) return ans(`${say}: 출고 공장이 비어 있습니다. 공장은 ${fs.map(o => o.label).join(", ")}`, "어느 공장인지 한 번 물어보고 factory에 넣어 다시 부르세요. 모른다고 하면 factory에 미확인");
        fac = hit ? hit.name : "";
      }
      const t = p.target, was = t ? `${md(t.date)} ${plain(t.vendor)} ${cut(plain(t.summary), 50)}` : "";
      ops.push({ id, d: upd ? "update" : "new", fac, sig: propSig(p), text: upd && p.led ? `승인: ${head}${say}` : upd ? `기존 업무 수정: 이미 있는 ${was} 업무를 ${say}(으)로` : `${t ? `새 업무로 추가(이미 있는 ${was} 업무는 그대로 둠)` : "승인"}: ${head}${say}${fac ? `. 출고 공장 ${fac}` : ""}`, need: say });
    }
    if (!ops.length) return no("어느 카드인지 다시 물어보세요");
    const rej = ops.every(o => o.d === "reject"), mix = !rej && ops.some(o => o.d === "reject");
    return { card: {
      text: ops.map(o => o.text).join(". "), rows: ops.map(o => o.text), need: ops.map(o => o.need), ask: rej ? "거절할까요?" : mix ? "이대로 처리할까요?" : ops[0].d === "split" && ops.length === 1 ? "등록할까요?" : "승인할까요?", btn: rej ? "거절" : mix ? "처리" : "승인", yes: rej ? "거절" : mix ? "처리" : "승인|등록",
      fn: async () => {
        const ok = [], bad = [];
        for (const o of ops) {
          const p = pendingProposals.find(y => y.id === o.id); let r = false, why = "";
          if (!p) why = "이미 처리된 카드"; else if (propSig(p) !== o.sig) why = "읽는 사이 내용이 바뀜"; else {
            try {
              if (o.fac) setPropFac(o.id, o.fac);
              if (o.d === "split") { const rs = splitRows(p); rs.forEach((x, i) => { x.on = o.on.includes(i); }); r = await splitApprove(o.id, true); }
              else r = o.d === "reject" ? await rejectProposal(o.id, true) : await approveProposal(o.id, o.d, true);
            } catch (e) { why = String((e && e.message) || "").slice(0, 60); }
            try { await reload(); } catch (e) {}
            if (r && pendingProposals.some(y => y.id === o.id)) { r = false; why = "카드가 아직 남아 있음"; }
          }
          (r ? ok : bad).push(r ? o.text : `${o.need}${why ? ` (${why})` : ""}`);
        }
        return done(ok, bad, "승인 대기에 남아 있으니 다시 시킬 수 있음");
      }
    } };
  }
  const done = (ok, bad, hint) => ({ saved: ok, reply: !bad.length ? { status: "저장됨", card: noTel(ok.join(". ")) } : ok.length ? { status: "일부 저장", failed: noTel(bad.join(", ")), why: "이 건은 처리하지 못했습니다" + (hint ? ". " + hint : "") } : { status: "실패", why: "처리하지 못했습니다: " + noTel(bad.join(", ")) + (hint ? ". " + hint : "") } });

  // ---------- 2. 양식 문자 ----------
  let queue = [];   // 통화가 끝나면 보낼 글 {kind, id, mode, send, base, ok, again, name}
  const phone = () => /Android/i.test(navigator.userAgent || "");
  const body = () => $("msg-text").value.replace(/\r/g, "");
  const blanks = t => [...new Set(String(t).split("\n").filter(l => HOLD.test(l)).map(l => l.split(/[:：]|\(/)[0].replace(/^[-*#=>■\s]+/, "").trim().slice(0, 14)).filter(Boolean))].join(", ") || "내용";
  async function draft(a, cx) {
    if (a.op === "cancel") { const n = queue.length; queue = []; return { reply: { status: n ? "예약 취소됨" : "답", ...(n ? { count: n } : { answer: "보내기로 한 글이 없습니다" }) } }; }
    const K = KIND[a.kind]; if (!K) return no("어떤 글인지 물어보세요(출고 확인, 공장 출고, 배차, 입차, 입고 요청, 출고 완료)");
    const [k, nm] = K, t = taskOf(cx, a.key); if (!t) return no(NOKEY);
    if (a.kind === "intake" ? !intakeOfTask(t) : !shipTask(t)) return no(`${label(t)}: ${nm}를 만들 수 없는 종류의 업무입니다`);
    if (a.kind === "finish" && !t.done) return no("아직 출고 완료가 아닙니다. 나갔는지 물어보고 먼저 task_result로 완료를 저장하세요");
    if (a.kind !== "finish" && t.done) return no(`${label(t)}: 이미 완료된 업무라 ${nm}를 만들지 않습니다`);
    if ($("msg-modal").classList.contains("open")) return no("화면에 문자 창이 열려 있습니다. 창을 닫아 달라고 하세요");
    const sent = k ? msgLog(t, k).n : 0; let base = "", cover = [t.id];
    try {   // 창을 열어 글만 읽고 바로 닫음(같은 차례라 화면에는 안 보임)
      if (k) openKindMsg(t.id, k, !!sent); else openIntakeMsg("t", t.id);
      if (!msgCur) return no(`${nm}를 만들지 못했습니다`);
      if ((a.mode === "야상" || a.mode === "당착") && msgPickable().length) msgPickMode(a.mode);
      base = body(); const c = msgCur; cover = k === "d" || k === "f" ? c.lt || [t.id] : k === "c" && c.log ? c.log.tasks : [t.id];
      if ($("msg-mode").style.display !== "none" && (!base.trim() || /야상\/당착 확인/.test(base))) return ans("도착 시각이 없어 야상인지 당착인지 모릅니다", "야상인지 당착인지 물어보고 mode에 넣어 다시 부르세요");
    } finally { if (msgCur) closeMsgModal(); }
    let text = base;
    for (const f of (Array.isArray(a.fix) ? a.fix : []).slice(0, 5)) {
      const w = String((f && f.was) || ""), n = w ? text.split(w).length - 1 : 0; if (n !== 1) return ans(noTel(text), `글에서 "${w}"를 ${n ? "여러 곳에서 찾았습니다" : "찾지 못했습니다"}. was를 글에 있는 그대로 한 줄 넣어 다시 부르세요`);
      text = text.replace(w, () => String(f.now || ""));
    }
    if (!text.trim()) return no(`${nm}를 만들지 못했습니다`);
    if (HOLD.test(text)) return ans(noTel(text), `${nm}를 만들었지만 비어 있는 칸이 있어 보낼 수 없습니다: ${blanks(text)}. 그 값을 물어보고 edit_task로 업무에 저장한 뒤 message_draft를 다시 부르세요`);
    const send = a.send === "sms" ? "sms" : "kakao", many = cover.length > 1 ? ` ${cover.length}건` : "", where = send === "sms" ? "문자 앱" : `카톡 「${kroomName()}」 방`;
    if (!phone()) return ans(noTel(text), "컴퓨터에서는 카톡으로 보낼 수 없습니다. 글만 읽어 주고, 보내기는 휴대폰에서 하거나 업무 카드의 문자 버튼을 쓰라고 말하세요");
    return { card: {
      text: `${nm}${many}${sent ? `(이미 ${sent}번 보냄)` : ""}. ${noTel(text.split("\n").map(l => l.trim()).filter(Boolean).join(". "))}`, rows: [`${nm}${many} → ${where}${sent ? ` · ⚠ 이미 ${sent}번 보냄` : ""}`, text], need: cover.map(id => approvedTasks.find(x => x.id === id)).filter(Boolean).map(x => (x.rawDetails || {}).product || x.rawContent || "").slice(0, 4),
      ask: send === "sms" ? "통화를 마친 뒤 문자 앱으로 옮길까요?" : `통화를 마친 뒤 카톡으로 보낼까요?`, btn: "보내기 예약", yes: "보내|전송|발송|옮겨|옮기|예약",
      fn: async () => {
        queue = queue.filter(q => !(q.kind === a.kind && q.id === t.id)); queue.push({ kind: a.kind, id: t.id, mode: a.mode === "야상" || a.mode === "당착" ? a.mode : "none", send, base, ok: text, again: !!sent, name: `${nm}${many}` });
        return { saved: [`${nm}${many} 보내기 예약(통화 뒤)`], reply: { status: "예약됨", count: queue.length, note: `아직 보내지 않았습니다. "통화를 마치면 바로 ${send === "sms" ? "문자 앱으로 옮기겠습니다" : "보내겠습니다"}. 지금 끊을까요?"라고만 말하세요. 끊자고 하면 end_call. 보냈다고 말하지 마세요` } };
      }
    } };
  }
  const qSave = v => { try { if (v) localStorage.setItem(Q_KEY, JSON.stringify(v)); else localStorage.removeItem(Q_KEY); } catch (e) {} };
  const qRead = () => { let v = null; try { v = JSON.parse(localStorage.getItem(Q_KEY) || "null"); } catch (e) {} if (v && !(Date.now() - v.at < Q_MS)) { qSave(null); return null; } return v && Array.isArray(v.jobs) && v.jobs.length && v.uid === (Store.user && Store.user.id) ? v : null; };
  /** 통화가 끝남: 바로 보냄. 앱을 벗어나 끊겼으면 돌아왔을 때 다시 물음(10분까지) */
  function after(why) {
    const jobs = queue; queue = []; if (!jobs.length) return;
    qSave({ at: Date.now(), uid: Store.user && Store.user.id, jobs }); if (why === "left" || document.hidden) return;
    soon = true; setTimeout(() => { soon = false; flush(false); }, 1600);
  }
  let busy = false, soon = false;
  async function flush(askAgain) {
    const v = qRead(); if (!v || busy || soon || document.hidden || Talk.active() || Cmd.active() || voiceSess) return;
    busy = true; qSave(null);   // 꺼내는 순간 지움: 두 번 보내지 않게
    try { const went = await Cmd.sendReady(v.jobs.map(j => ({ do: "message", kind: j.kind, keys: [j.id], one: false, dayOff: "", mode: j.mode, send: j.send, cat: "none", screen: "none", date: "", text: j.name, base: j.base, ok: j.ok, again: j.again, re: !!askAgain }))); if (went === false) qSave(v); } finally { busy = false; }
  }
  document.addEventListener("visibilitychange", () => { if (!document.hidden) setTimeout(() => flush(true), 2800); });

  // ---------- 3. 차량 ----------
  const carSig = t => JSON.stringify(dispCars(t).map(c => [c.plate, c.name, c.driver, c.phone])), carNm = c => [c.plate || "번호 미확인", c.name || c.driver ? `${String(c.name || c.driver).replace(/\s*기사님?$/, "")} 기사` : ""].filter(Boolean).join(" ");
  const last4 = p => (String(p || "").match(/(\d{4})\D*$/) || [])[1] || "";
  const hearCar = (xs, q, nm) => { const d = String(q || "").replace(/\s/g, ""), g = (d.match(/\d{2,}/g) || []).pop() || "", n = flat(nm || (g ? "" : q)).replace(/기사님?$|차량$|차$/g, ""); return xs.filter(c => (!g || String(c.plate || "").includes(g)) && (!n || flat((c.name || "") + (c.driver || "")).includes(n))); };
  async function car(a, cx) {
    const t = taskOf(cx, a.key); if (!t) return no(NOKEY); if (!canCarPick(t)) return no(`${label(t)}: 차량을 붙일 수 없는 업무입니다`);
    const cars = dispCars(t), act = a.action; if (!["link", "change", "remove", "edit"].includes(act)) return no("연결, 바꾸기, 빼기, 고치기 가운데 무엇인지 물어보세요");
    const sig = carSig(t), still = () => { const n = approvedTasks.find(x => x.id === t.id); return n && carSig(n) === sig ? n : null; }, stale = { reply: { status: "실패", why: "읽는 사이 차량이 바뀌었습니다. work_now로 다시 읽으세요" } };
    const which = next => {   // 지금 붙은 차 가운데 어느 것
      if (!cars.length) return no(`${label(t)}: 붙은 차량이 없습니다`);
      const xs = a.old ? hearCar(cars, a.old) : cars; if (!xs.length) return ans(`지금 붙은 차: ${cars.map(carNm).join(", ")}`, "어느 차인지 다시 물어보세요");
      return xs.length === 1 ? next(xs[0]) : pickCard(xs, carNm, next);
    };
    const card = (text, ask, btn, yes, run, check, need) => ({ card: { text, rows: [text], need: need || [label(t)], ask, btn, yes, fn: async () => { if (!still()) return stale; const r = await run(); try { await reload(); } catch (e) {} const n = approvedTasks.find(x => x.id === t.id); return r !== false && n && check(n) ? done([text], []) : done([], [text]); } } });
    const has = (n, p) => dispCars(n).some(c => c.plate === p);
    if (act === "remove") return which(c => card(`${label(t)}에서 차량 ${carNm(c)} 제외`, "이 차를 뺄까요?", "제외", "빼|뺀|제외|떼", () => removeDispCar(t.id, BiseoMsg.carKey(c)), n => !dispCars(n).some(x => BiseoMsg.carKey(x) === BiseoMsg.carKey(c))));
    const tel = String(a.phone || "").replace(/\D/g, ""); if (tel && !/^0\d{8,10}$/.test(tel)) return no("전화번호가 맞지 않습니다. 번호를 다시 물어보세요");
    const plate = cleanPlate(a.plate), name = cut(a.name, 20).replace(/\s*기사님?$/, "");
    if (act === "edit") {
      if (!plate && !name && !tel) return no("차량번호, 기사 이름, 전화번호 가운데 무엇을 무엇으로 고칠지 물어보세요");
      return which(c => { const i = cars.indexOf(c), v = { plate: plate || c.plate || "", name: name || c.name || "", phone: tel ? BiseoMsg.phoneFmt(tel) : c.phone || "" }, ch = [plate && plate !== c.plate ? `차량번호 ${c.plate || "빈칸"} → ${plate}` : "", name && name !== c.name ? `기사 ${c.name || c.driver || "빈칸"} → ${name}` : "", tel ? `전화번호 끝자리 ${tel.slice(-4)}(으)로` : ""].filter(Boolean);
        if (!ch.length) return ans("이미 그렇게 되어 있습니다"); if (!v.plate) return no("차량번호부터 물어보세요");
        return card(`${label(t)} 차량 ${carNm(c)}: ${ch.join(", ")}`, "이대로 고칠까요?", "저장", "고쳐|고치|수정|바꿔|바꾸", () => saveCarEdit(t.id, i, v), n => dispCars(n).some(x => x.plate === v.plate && (!name || (x.name || "") === name)), [label(t), ...(plate ? [{ d4: last4(plate) }] : tel ? [{ d4: tel.slice(-4) }] : [])]); });
    }
    const go = old => {   // 붙이기(old = 바꿀 차)
      const swap = old ? cars.indexOf(old) : -1, all = carItems().filter(x => !x.hidden && !cars.some(c => c.plate === x.c.plate)), q = plate || a.car || "", hit = q || name ? hearCar(all.map(x => ({ plate: x.c.plate, name: x.c.name, x })), q, name).map(c => c.x) : [];
      let xs = hit; if (!q && !name) { const js = all.map(x => carJudge(x, t)); xs = js.filter(j => j.cand).sort((m, n) => n.sc - m.sc).map(j => j.it); if (!xs.length) return ans("이 업무에 맞는 최근 배차 문자의 차를 찾지 못했습니다", "차량번호나 기사 이름을 물어보세요"); }
      const seen = new Set(); xs = xs.filter(x => !seen.has(x.c.plate) && seen.add(x.c.plate));   // 같은 차는 가장 최근 글
      const mk = (rec, place, x) => { const u = x && x.usedBy && x.usedBy !== t.id ? approvedTasks.find(y => y.id === x.usedBy) : null, j = x ? carJudge(x, t) : null, from = x ? [x.c.factory, [...x.c.gu, ...x.c.dong].join(" "), x.c.day ? md(x.c.day) + " 도착" : ""].filter(Boolean).join(" ") : "";
        return card(`${label(t)}에 차량 ${old ? `${carNm(old)} 대신 ` : cars.length ? "추가로 " : ""}${carNm(rec)} 연결${rec.tons ? ` (${/톤/.test(rec.tons) ? rec.tons : rec.tons + "톤"})` : ""}${x ? (from ? `. 배차 문자에는 ${from}` : "") : ". 배차 문자에 없어 말씀하신 번호로 넣음"}${j && j.off ? ". 주의, 문자의 도착일이 이 업무와 다름" : ""}${u ? `. 주의, 이 차는 이미 ${label(u)} 업무에도 붙어 있음` : ""}`, old ? "이 차로 바꿀까요?" : "연결할까요?", old ? "변경" : "연결", "연결|붙여|붙이|바꿔|바꾸|변경", () => saveCar(t.id, rec, place, swap), n => has(n, rec.plate), [label(t), ...(last4(rec.plate) ? [{ d4: last4(rec.plate) }] : [])]); };
      const of = x => mk({ plate: x.c.plate, name: x.c.name || "", phone: x.c.phone || "", tons: x.c.tons || "", msg_id: x.m.id, msg_at: x.m.at }, [...x.c.gu, ...x.c.dong].join(" "), x);
      if (xs.length > 1) return pickCard(xs, x => [carNm(x.c), [...x.c.gu, ...x.c.dong].join(" "), x.c.day ? md(x.c.day) + " 도착" : "", x.usedBy ? "다른 업무에 붙음" : ""].filter(Boolean).join(", "), of);
      if (xs.length === 1) return of(xs[0]);
      if (!/\d{4}/.test(plate)) return ans("최근 배차 문자에서 그 차를 찾지 못했습니다", "차량번호 전체(예: 12가3456)를 물어보고 plate에 넣어 다시 부르세요");
      if (cars.some(c => c.plate === plate)) return ans("이미 이 업무에 붙어 있는 차입니다");
      return mk({ plate, name, phone: tel ? BiseoMsg.phoneFmt(tel) : "", tons: "", msg_id: "", msg_at: new Date().toISOString() }, "", null);
    };
    return act === "change" && cars.length ? which(go) : go(null);
  }

  // ---------- 4. 메모 · 화면 ----------
  async function memo(a) {
    const open = Store.memos().filter(m => !m.d).sort((x, y) => y.c - x.c), put = (id, v) => { Store.memoPut(id, v); if (window.Memo) Memo.paint(); };
    if (a.op === "list") return ans(open.length ? `메모 ${open.length}건. ${open.slice(0, 10).map((m, i) => `${i + 1}) ${noTel(cut(m.t, 120))}`).join(" ")}` : "남은 메모가 없습니다");
    const text = String(a.text || "").trim().slice(0, 2000);
    if (a.op === "add") { if (!text) return no("무엇을 적을지 물어보세요");
      return { card: { text: `메모: ${noTel(text)}`, rows: [`메모: ${text}`], ask: "메모로 저장할까요?", btn: "저장", yes: "적어|적어둬|메모|남겨", fn: async () => { const id = Date.now().toString(36) + Math.random().toString(36).slice(2, 6); try { put(id, { t: text, c: Date.now(), d: 0 }); } catch (e) {} return Store.memos().some(m => m.id === id) ? done([`메모: ${text}`], []) : done([], ["메모"]); } } }; }
    if (a.op !== "done") return no("메모 추가, 완료, 목록 가운데 무엇인지 물어보세요");
    const xs = match(open, text, m => m.t); if (!xs.length) return ans(open.length ? `메모는 ${open.slice(0, 5).map(m => noTel(cut(m.t, 60))).join(" / ")}` : "남은 메모가 없습니다", "어느 메모인지 물어보세요");
    const one = m => ({ card: { text: `메모 완료: ${noTel(cut(m.t, 120))}`, rows: [`메모 완료: ${m.t}`], ask: "완료로 할까요?", btn: "완료", yes: "완료|끝났어|끝", fn: async () => { try { put(m.id, { t: m.t, c: m.c, d: Date.now() }); } catch (e) {} return Store.memos().some(x => x.id === m.id && x.d) ? done([`메모 완료: ${cut(m.t, 120)}`], []) : done([], ["메모"]); } } });
    return xs.length === 1 ? one(xs[0]) : pickCard(xs, m => noTel(cut(m.t, 60)), one);
  }
  const SCR = { home: "홈", work: "업무", week: "이번 주 업무", month: "이번 달 업무", pending: "승인 대기", contacts: "연락 정리", timeline: "타임라인", archive: "보관함", settings: "설정", ai: "AI 대화", prod: "생산 발주 내역", reqs: "출고 발주 내역" };
  async function screen(a, cx) {
    const open = nm => ({ reply: { status: "열림", screen: nm, note: "짧게 '열었습니다'라고만 말하세요" } });
    if (a.key) { const id = cx.hand("card", a.key), t = !id && taskOf(cx, a.key); if (!id && !t) return no(NOKEY); goTask(id || t.id); return open(t ? label(t) : "승인 카드"); }
    const sc = a.screen, d = /^\d{4}-\d\d-\d\d$/.test(a.date || "") ? a.date : ""; if (!SCR[sc]) return no("어느 화면인지 물어보세요: " + Object.values(SCR).join(", "));
    if (["home", "archive", "settings", "prod", "reqs"].includes(sc)) switchScreen(sc);
    else if (sc === "ai") { switchScreen("ai"); setAiSub("chat"); }
    else { switchScreen("work");
      if (sc === "pending") showPendingTop(); else if (sc !== "work") { setWorkPeriod(sc); if (d && sc === "contacts") { ctDate = d; loadContacts(); } else if (d && sc === "timeline") { tlDate = d; loadTimeline(); } }
      else { if (workPeriod !== "today") setWorkPeriod("today"); selectedDate = d || todayStr(); calYear = +selectedDate.slice(0, 4); calMonth = +selectedDate.slice(5, 7) - 1; renderCalendar(); renderWorkList(); } }
    return open((d ? md(d) + " " : "") + SCR[sc]);
  }

  // ---------- 5. 설정 ----------
  const chk = (id, save, nm) => ({ nm, get: () => $(id).checked ? "켜짐" : "꺼짐", set: v => { const on = /^(on|켬|켜|켜짐)/i.test(v) ? true : /^(off|끔|꺼|꺼짐)/i.test(v) ? false : null; if (on === null) return "켤지 끌지 물어보세요"; $(id).checked = on; return ""; }, say: () => $(id).checked ? "켜기" : "끄기", raw: () => $(id).checked, back: v => { $(id).checked = v; }, save });
  const sel = (id, save, nm, hint, norm) => ({ nm, get: () => { const e = $(id); return e.selectedOptions[0] ? e.selectedOptions[0].textContent : "안 정함"; }, set: v => { const e = $(id), o = [...e.options], s = norm ? norm(String(v)) : String(v).trim(), x = o.find(y => y.value === s || y.value === s.replace(/^0/, "") || y.value === "0" + s || y.textContent === s); if (!x) return `${nm}에 그 값은 고를 수 없습니다. ${hint}`; e.value = x.value; return ""; }, say: () => $(id).selectedOptions[0].textContent, raw: () => $(id).value, back: v => { $(id).value = v; }, save });
  const hm = v => { const m = String(v).match(/(\d{1,2})\s*[:시]\s*(\d{1,2})?/); return m ? `${m[1].padStart(2, "0")}:${(m[2] || "0").padStart(2, "0")}` : v; }, mins = v => String(parseInt(v, 10));
  const local = (nm, get, opts, apply) => { let to = ""; const nmOf = v => (opts.find(o => o[0] === v) || [])[1] || v; return { nm, get: () => nmOf(get()), set: v => { const o = opts.find(x => x[0] === v || x[1] === v || (x[2] && x[2].test(v))); if (!o) return `${opts.map(x => x[1]).join(", ")} 가운데 무엇인지 물어보세요`; to = o[0]; return ""; }, say: () => nmOf(to), raw: get, back() {}, save: async () => { apply(to); return get() === to; } }; };
  const SET = {
    morning: () => chk("brief-on", saveBrief, "아침 브리핑"), morning_time: () => sel("brief-time", saveBrief, "아침 브리핑 시각", "5시부터 12시 55분까지 5분 간격입니다", hm), noon: () => chk("noon-on", saveBrief, "낮 정리"), noon_time: () => sel("noon-time", saveBrief, "낮 정리 시각", "10시부터 14시 50분까지 10분 간격입니다", hm),
    evening_time: () => sel("eve-time", saveEve, "저녁 하루 정리 시각", "15시부터 23시 30분까지 30분 간격입니다", hm), alert: () => chk("alert-on", saveAlertOn, "업무 연락 알림"),
    missed: () => chk("mc-on", saveMissCall, "놓친 새 업무 전화"), missed_wait: () => sel("mc-wait", saveMissCall, "놓친 새 업무 전화까지 기다릴 시간", `${Store.MISS_WAITS.join("분, ")}분 가운데 고릅니다`, mins), missed_from: () => sel("mc-from", saveMissCall, "놓친 새 업무 전화를 받는 시작 시각", "30분 간격입니다", hm), missed_to: () => sel("mc-to", saveMissCall, "놓친 새 업무 전화를 받는 끝 시각", "30분 간격입니다", hm),
    daycheck: () => chk("dc-on", saveDayCheck, "출고 점검"), daycheck_time: () => sel("dc-time", saveDayCheck, "출고 점검 첫 시각", "화면에 있는 시각 가운데 고르고, 두 시각은 3시간 이상 떨어져야 합니다", hm), daycheck_time2: () => sel("dc-time2", saveDayCheck, "출고 점검 둘째 시각", "화면에 있는 시각 가운데 고르고, 두 시각은 3시간 이상 떨어져야 합니다", hm),
    call_auto: () => chk("callauto-on", saveCallAuto, "통화 업무 바로 등록"),
    talk_ai: () => local("비서 통화 AI(다음 통화부터)", () => Talk.ai(), [["new", "새 AI", /새/], ["old", "이전 AI", /이전|옛|전에/]], v => pickTalkAI(v)),
    talk_rec: () => local("비서 통화 녹음(다음 통화부터)", () => TalkRec.on() ? "on" : "off", [["on", "켜기", /켜|켬|on/i], ["off", "끄기", /꺼|끄|끔|off/i]], v => { TalkRec.set(v === "on"); }),
    theme: () => local("화면 색", () => localStorage.getItem("biseo_theme") || "auto", [["auto", "자동", /자동|폰/], ["light", "밝게", /밝|하얀|흰/], ["dark", "어둡게", /어두|어둡|검/]], v => BiseoTheme.set(v)),
    speak: () => local("음성 명령 읽어 주기", () => voiceSpeakOn() ? "on" : "off", [["on", "켜기", /켜|켬|on/i], ["off", "끄기", /꺼|끄|끔|off/i]], v => { $("voice-speak").checked = v === "on"; saveVoiceSpeak(); })
  };
  async function setting(a) {
    const mk = SET[a.name]; if (!mk) return no("어느 설정인지 물어보세요. 그 밖의 설정은 open_screen으로 설정 화면을 열어 주세요");
    const s = mk(), now = s.get(); if (!String(a.value || "").trim()) return ans(`${s.nm}: 지금 ${now}`);
    const was = s.raw(), why = s.set(String(a.value).trim()), to = why ? "" : s.say(); s.back(was); if (why) return no(why);
    if (s.get() === to || (to === "켜기" && now === "켜짐") || (to === "끄기" && now === "꺼짐")) return ans(`${s.nm}: 이미 ${now}입니다`);
    const text = `${s.nm}: 지금 ${now} → ${to}`;
    return { card: { text, rows: [text], need: [s.nm], ask: "이렇게 바꿀까요?", btn: "저장", yes: "바꿔|바꾸|변경|켜|켜줘|꺼|꺼줘|끄", fn: async () => { const keep = s.raw(); s.set(String(a.value).trim()); let ok = false; try { ok = await s.save() === true; } catch (e) {} if (!ok) s.back(keep); return ok ? done([text], []) : done([], [text]); } } };
  }

  // ---------- 6. 그 밖 ----------
  async function more(a, cx) {
    if (a.op === "ship_cancel") {
      const t = taskOf(cx, a.key); if (!t) return no(NOKEY); if (!canShipCancel(t)) return no(`${label(t)}: 출고 취소를 할 수 없는 업무입니다(출고·배차이고 아직 완료가 아니어야 함). 잘못 등록한 업무를 없애는 것이면 work_order`);
      const why = cut(a.text, 100).replace(/…$/, ""), disp = !!t.dispatch || BiseoMsg.shipSteps(stepTask(t)).on[1], text = `출고 취소 처리: ${label(t)}${why ? `. 사유 ${why}` : ""}${disp ? ". 배차를 이미 신청한 건이라 물류회사에는 따로 연락해야 함" : ""}`;
      return { card: { text, rows: [text], need: [label(t)], ask: "이 출고를 취소 처리할까요? 맞으면 '처리해'라고 말씀해 주세요.", btn: "출고 취소", yes: "출고취소|출고를취소|취소처리|처리", odd: "취소", fn: async () => { await Store.shipCancelTask(t.id, why); try { await reload(); } catch (e) {} const n = approvedTasks.find(x => x.id === t.id); return !n || n.status !== "정상" ? done([text], []) : done([], [text]); } } };
    }
    if (a.op === "restore") {
      const xs0 = approvedTasks.filter(t => t.status === "취소됨").sort((x, y) => y.date.localeCompare(x.date)), xs = a.text ? match(xs0, a.text, label) : xs0; if (!xs.length) return ans("취소된 업무 가운데 맞는 것을 찾지 못했습니다");
      const nm = t => `${label(t)} (${t.cancelKind === "출고" ? "출고 취소" : "등록 취소"})`;
      const one = t => ({ card: { text: `취소 되돌리기: ${nm(t)}`, rows: [`취소 되돌리기: ${nm(t)}`], need: [label(t)], ask: "되돌릴까요?", btn: "되돌리기", yes: "되돌려|되돌리|살려|복구", fn: async () => { await Store.restoreTask(t.id); try { await reload(); } catch (e) {} const n = approvedTasks.find(x => x.id === t.id); return n && n.status === "정상" ? done([`취소 되돌리기: ${label(t)}`], []) : done([], [nm(t)]); } } });
      return xs.length === 1 ? one(xs[0]) : pickCard(xs, nm, one);
    }
    if (a.op === "promise_done" || a.op === "promise_drop") {
      const id = cx.hand("follow", a.key), nm = cx.name("follow", a.key); if (!id) return no("챙길 약속에 없는 표시입니다. work_now로 다시 읽으세요"); const dn = a.op === "promise_done", text = `챙길 약속 ${dn ? "완료" : "제외"}: ${noTel(nm)}`;
      return { card: { text, rows: [text], need: [nm], ask: dn ? "완료로 할까요?" : "목록에서 뺄까요?", btn: dn ? "완료" : "제외", yes: dn ? "완료|끝났어|끝" : "빼|뺀|제외", fn: async () => { await Store.followSet(id, dn ? "done" : "gone"); if (window.Keep) Keep.changed(); return done([text], []); } } };
    }
    if (a.op === "contact_list" || a.op === "contact_done") {
      const xs = checkCards.slice(0, 10), say = p => plain(propSay(p)); if (!checkCards.length) return ans("확인할 연락이 없습니다");
      if (a.op === "contact_list") return ans(`확인할 연락 ${checkCards.length}건. ${xs.map((p, i) => `${i + 1}) ${noTel(cut(say(p), 90))}`).join(" ")}`, "업무가 아니라고 나뉜 연락입니다. 확인 완료로 하자면 contact_done에 text로 번호나 '모두'");
      const q = [a.text, /^\d{1,2}$/.test(a.key || "") ? a.key : ""].filter(Boolean).join(" "), all = !/\d/.test(q) && /모두|전부|(^|\s)다(\s|$)/.test(q), ns = (q.match(/\d+/g) || []).map(Number).filter(n => n >= 1 && n <= xs.length), pick = all ? checkCards.slice() : ns.map(n => xs[n - 1]); if (!pick.length) return no("몇 번 연락인지, 모두인지 물어보세요");
      const ids = pick.map(p => p.id), text = `확인할 연락 ${pick.length}건 확인 완료: ${pick.slice(0, 3).map(p => noTel(cut(say(p), 50))).join(", ")}${pick.length > 3 ? ` 그 밖에 ${pick.length - 3}건` : ""}`;
      return { card: { text, rows: [text], need: [say(pick[0])], ask: "확인 완료로 할까요?", btn: "확인 완료", yes: "완료|확인완료|확인", fn: async () => { await Store.contactsSeen(ids, true); try { await reload(); } catch (e) {} return checkCards.some(p => ids.includes(p.id)) ? done([], [text]) : done([text], []); } } };
    }
    if (a.op === "rule_delete") {
      const id = cx.hand("rule", a.key), nm = cx.name("rule", a.key); if (!id) return no("기억한 규칙에 없는 표시입니다. work_now로 다시 읽으세요"); const text = `기억한 규칙 삭제: ${nm}`;
      return { card: { text, rows: [text], need: [nm], ask: "이 규칙을 지울까요?", btn: "삭제", yes: "삭제|지워|지우|없애", fn: async () => { const r = await Store.talk("talk-keep", { op: "del", id }); if (window.onKeepRules && r && r.list) window.onKeepRules(r.list); if (!r || !Array.isArray(r.list) || r.list.some(x => x.id === id)) return done([], [text]);
        showToast("규칙을 삭제했습니다", { label: "되돌리기", ms: 8000, run: async () => { try { const b = await Store.talk("talk-keep", { op: "add", text: nm, from: cx.extra("rule", a.key).from || "", to: cx.extra("rule", a.key).to || "" }); if (window.onKeepRules) window.onKeepRules(b.list); showToast("되돌렸습니다"); } catch (e) { showToast("되돌리지 못했습니다"); } } }); return done([text], []); } } };
    }
    return no("할 수 없는 일입니다");
  }

  /** v3.23 "클로드한테 보내": [오류 보내기]와 같은 칸에 준의 말 + 직전 대화 12줄(전화번호는 가림) */
  async function fixReq(a, cx) {
    const want = cut(a.text, 1000); if (!want) return no("무엇을 고쳐 달라고 할지 물어보세요"); const text = `클로드에게 수정 요청: ${noTel(want)}`, near = cx.lines(12).map(l => `${l.who === "me" ? "준" : "비서"}: ${noTel(cut(l.text, 300))}`).join("\n");
    return { card: { text, rows: [text], ask: "이대로 남길까요?", btn: "보내기", yes: "보내|남겨|남기|전해|전달|올려|접수", fn: async () => { await Store.cmdErrSend("talk-" + (cx.id || Date.now().toString(36)).slice(0, 8) + "-" + cx.seq(), { ver: typeof APP_VERSION === "undefined" ? "" : APP_VERSION, want: noTel(want), talk: cx.id, text: near.slice(0, 6000) }); const r = done([text], []); r.reply.note = "바로 고쳐지지는 않습니다. '네, 수정 요청으로 남겼습니다. 작업 창에서 확인하면 고칩니다.'라고만 말하세요"; return r; } } };
  }

  const RUN = { card_decide: cards, message_draft: draft, car_link: car, memo, open_screen: screen, change_setting: setting, more_task: more, fix_request: fixReq };
  return { has: n => Object.prototype.hasOwnProperty.call(RUN, n), run: (n, a, cx) => RUN[n](a || {}, cx), after, flush, noTel, get queued() { return queue.length; }, clear() { queue = []; } };
})();
window.Hands = Hands;
