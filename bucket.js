/* v3.8 통 사진(준 1/1 "출고문자·출고증·공장문자와 함께 업무를 … 업무비서에서"): 공장 문자 창의 출고증 아래.
   양식은 준 확정(docs/제품사진_문구넣기_양식.md, 바꾸지 말 것). 사진은 제품+뚜껑색마다 한 번 저장해 다시 씀. 글은 이 기기에 기억 */
const BiseoBucket = (() => {
  const $ = id => document.getElementById(id), mem = {};
  let cur = "", seq = 0;
  /** 말·포로 나가는 줄만(톤 몰탈은 통이 없음) */
  function itemsOf(ids) {
    const out = [];
    ids.forEach(id => {
      const t = shipTaskById(id); if (!t) return;
      BiseoMsg.facItems((t.rawDetails || {}).product).forEach(raw => {
        if (!/\d\s*(말|포)(?![가-힣])|\d\s*(말|포)(?=[(（\s]|$)/.test(raw)) return;
        const color = BiseoMsg.lidColor(raw), key = (BiseoMsg.prodKey(raw) + "|" + color).slice(0, 80);
        out.push({ id, raw: raw.trim(), color, key });
      });
    });
    return out;
  }
  const COLORS = ["백색", "황색", "청색", "회색", "녹색", "적색"];
  const QTY = /\d+(?:\.\d+)?\s*(?:말|포)/;
  const bare = s => String(s || "").replace(/[(（][^()（）]*(?:색|뚜껑|파랑|노랑|빨강)[^()（）]*[)）]/g, " ").replace(/(?:백|황|청|회|녹|적)색(?:\s*뚜껑)?/g, " ").replace(QTY, " ").replace(/\s+/g, " ").trim();
  /** "V쉴드코트 5말(황색)" — 이름은 준이 고쳐 쓴 것이 있으면 그것 */
  const lineOf = (it, info) => { const q = (QTY.exec(it.raw) || [""])[0].replace(/\s+/g, ""), nm = (info && info.name) || bare(it.raw) || it.raw, col = it.color || (info && info.color) || ""; return [nm, q].filter(Boolean).join(" ") + (col ? `(${col})` : ""); };
  const infoOf = p => { const [name, color] = String((p && p.title) || "").split("|"); return { name: name || "", color: COLORS.includes(color) ? color : "" }; };
  const textKey = it => "biseo_bucket:" + it.id + ":" + it.raw;
  const saved = it => { try { return localStorage.getItem(textKey(it)); } catch (e) { return null; } };
  const fileName = first => (String(first || "").replace(/[^0-9A-Za-z가-힣]+/g, "_").replace(/^_+|_+$/g, "") || "통사진") + ".jpg";
  const load = src => new Promise((ok, no) => { const i = new Image(); i.onload = () => ok(i); i.onerror = () => no(new Error("사진을 열지 못했습니다")); i.src = src; });
  const canvas = (w, h) => { const c = document.createElement("canvas"); c.width = w; c.height = h; return c; };
  /** 위아래 검은 여백을 자르고 폭을 width로 */
  function trim(img, width) {
    const W = img.naturalWidth || img.width, H = img.naturalHeight || img.height, k = Math.min(1, width / W);
    const a = canvas(Math.round(W * k), Math.round(H * k)), g = a.getContext("2d", { willReadFrequently: true }); g.drawImage(img, 0, 0, a.width, a.height);
    const px = g.getImageData(0, 0, a.width, a.height).data, lit = y => { let s = 0; for (let i = y * a.width * 4, e = i + a.width * 4; i < e; i += 4) s += px[i] * .299 + px[i + 1] * .587 + px[i + 2] * .114; return s / a.width > 30; };
    let t = 0, b = a.height - 1; while (t < b && !lit(t)) t++; while (b > t && !lit(b)) b--;
    const w2 = width, h2 = Math.max(1, Math.round((b - t + 1) * w2 / a.width)), c = canvas(w2, h2); c.getContext("2d").drawImage(a, 0, t, a.width, b - t + 1, 0, 0, w2, h2); return c;
  }
  async function shrink(file, width) {
    const url = URL.createObjectURL(file);
    try { return trim(await load(url), width).toDataURL("image/jpeg", .86); } finally { URL.revokeObjectURL(url); }
  }
  let font = null;
  const fontReady = () => font || (font = new FontFace("BucketBlack", "url(fonts/caption-black.woff2)").load().then(f => { document.fonts.add(f); }).catch(e => { font = null; throw e; }));
  /** 통 사진(바탕, 폭 1250) + 라벨(폭 45%, 오른쪽 아래, 검정 테두리 4px) + 문구 */
  async function compose(bucket, label, lines) {
    await fontReady();
    const a = trim(await load(bucket), 1250), W = a.width, H = a.height, g = a.getContext("2d");
    if (label) {
      const iw = Math.round(W * .45), b = trim(await load(label), iw), x = W - iw, y = H - b.height;
      g.fillStyle = "#000"; g.fillRect(x - 4, y - 4, iw + 4, b.height + 4); g.drawImage(b, x, y);
    }
    let ty = Math.round(H * (lines.length >= 3 ? .10 : .12));
    g.textBaseline = "alphabetic"; g.lineJoin = "round"; g.lineWidth = 12;
    lines.forEach((t, i) => {
      let s = i === 0 ? 110 : 100; const set = () => { g.font = `${s}px BucketBlack, sans-serif`; };
      for (set(); g.measureText(t).width > W - 60 && s > 20; set()) s -= 4;
      const x = (W - g.measureText(t).width) / 2, y = ty + Math.round(s * 1.16);
      g.strokeStyle = g.fillStyle = "#1E3A3A"; g.strokeText(t, x + 6, y + 6); g.fillText(t, x + 6, y + 6);
      g.strokeStyle = "#2B4A4A"; g.fillStyle = "#6EE6C8"; g.strokeText(t, x, y); g.fillText(t, x, y);
      ty += Math.round(s * 1.3);
    });
    return a;
  }
  /** 선반 사진에서 누른 자리에 빨간 동그라미와 제품명(준 예시 모양) */
  async function markUp(src, marks) {
    await fontReady();
    const img = await load(src), W = img.naturalWidth, H = img.naturalHeight, c = canvas(W, H), g = c.getContext("2d"); g.drawImage(img, 0, 0);
    (marks || []).forEach(mark => {
      const r = W * .095, x = mark.x * W, y = mark.y * H, t = String(mark.t || "").trim();
      g.strokeStyle = "#E11D24"; g.lineWidth = W * .01; g.beginPath(); g.arc(x, y, r, 0, Math.PI * 2); g.stroke();
      if (!t) return;
      let s = Math.round(W * .075); const set = () => { g.font = `${s}px BucketBlack, sans-serif`; };
      for (set(); g.measureText(t).width > W - 40 && s > 20; set()) s -= 4;
      const w = g.measureText(t).width, tx = Math.min(Math.max(x - w / 2, 20), W - 20 - w), ty = y + r + s * 1.1 < H ? y + r + s : y - r - s * .3;
      g.textBaseline = "alphabetic"; g.lineJoin = "round"; g.lineWidth = s * .16; g.strokeStyle = "#fff"; g.strokeText(t, tx, ty); g.fillStyle = "#E11D24"; g.fillText(t, tx, ty);
    });
    return c;
  }
  const SHELVES = ["_shelf", "_shelf2", "_shelf3", "_shelf4", "_shelf5", "_shelf6"];   // 저장한 선반 사진들. 제품마다 골라서 상자를 누름
  const shelfList = () => SHELVES.filter(k => (mem[k] || {}).pos);
  // 당진 라벨 선반 2곳의 상자 이름과 자리(준 1/1 "각 원표기로 이름을"). 사진 지문으로 어느 선반인지 알아봄
  const BOXES = [
    { nm: "선반 라벨지 밖", fp: "1111111011110000111111001111100011111000001110000001001001110000", spots: [["AM", 0.188, 0.135], ["SR", 0.441, 0.122], ["사용X", 0.721, 0.109], ["스티콘", 0.897, 0.151], ["V쉴드", 0.319, 0.378], ["메디콘", 0.525, 0.375], ["콘쉴드", 0.741, 0.346], ["아론", 0.284, 0.571], ["W", 0.473, 0.561], ["슈브", 0.587, 0.538], ["ILK", 0.755, 0.535], ["세이브콘", 0.323, 0.702], ["레아", 0.477, 0.679], ["철근방청제(주제경화제)", 0.597, 0.641], ["코트프라이머(공용)", 0.793, 0.635], ["레비나", 0.365, 0.779]] },
    { nm: "선반 라벨지 안", fp: "0111110000011000011011010010110000101101000001010111110011111111", spots: [["PB프라이머", 0.222, 0.092], ["SP 상도", 0.491, 0.080], ["SP 하도", 0.698, 0.075], ["PB방청제(주제)", 0.267, 0.324], ["PB방청제(경화제)", 0.472, 0.304], ["SP퍼티", 0.681, 0.320], ["회색뚜껑 코팅제(코트)", 0.906, 0.310], ["NED·HSD·SI·리파인·세라핀·하이퍼세라", 0.397, 0.608], ["JJCON·HI-DURA·WJ-M30·RS100", 0.679, 0.545], ["리코씰 프라이머", 0.395, 0.675], ["GM-100", 0.679, 0.635], ["SAL-100", 0.679, 0.635], ["PS-100(정연)", 0.679, 0.635], ["PS-100(서도)", 0.679, 0.635], ["AWO", 0.135, 0.790], ["DH(HAVE)", 0.414, 0.830], ["UHC", 0.732, 0.810]] }];
  async function fingerprint(src) {
    let c = await load(src), w = c.naturalWidth, h = c.naturalHeight;
    while (w > 256 || h > 256) { w = Math.max(8, w >> 1); h = Math.max(8, h >> 1); const n = canvas(w, h); n.getContext("2d").drawImage(c, 0, 0, w, h); c = n; }
    const g = canvas(w, h).getContext("2d", { willReadFrequently: true }); g.drawImage(c, 0, 0); const d = g.getImageData(0, 0, w, h).data, v = new Array(64).fill(0), cnt = new Array(64).fill(0);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const i = (y * w + x) * 4, k = (y * 8 / h | 0) * 8 + (x * 8 / w | 0); v[k] += d[i] * .299 + d[i + 1] * .587 + d[i + 2] * .114; cnt[k]++; }
    const m = v.map((t, i) => t / cnt[i]), avg = m.reduce((a, b) => a + b, 0) / 64; return m.map(t => t > avg ? "1" : "0").join("");
  }
  async function spotsFor(src) {
    const f = await fingerprint(src), far = a => [...a].reduce((n, ch, i) => n + (ch !== f[i]), 0), hit = BOXES.find(b => far(b.fp) <= 8);
    return hit || null;
  }
  const nameOf = it => it.raw.replace(/\s*\d+(\.\d+)?\s*(말|포).*$/, "").trim() || it.raw;
  const MARK_MAX = 3;   // 한 번에 2~3개까지(준 1/1)
  const marksOf = p => { try { const m = JSON.parse(p.mark || "null"); return Array.isArray(m) ? m.filter(x => x && x.x >= 0) : []; } catch (e) { return []; } };
  function show(c) {
    const el = $("msg-bucket"), ids = c && c.lk === "f" && Store.enabled && Store.user ? (c.lt || []) : [], list = itemsOf(ids), sig = list.map(i => i.id + i.raw).join();
    if (!list.length) { drop(); return; }
    if (sig === cur && el.childElementCount) return;   // 야상·당착을 고쳐 글만 다시 만들 때는 그대로
    cur = sig; seq++; el.textContent = ""; el.style.display = "";
    const hd = document.createElement("div"); hd.className = "slip-hd"; hd.textContent = "액상그림"; el.append(hd);
    const acts = mk("div", "bk-acts"), phone = mk("button", "btn btn-primary bk-all"), pc = mk("button", "btn btn-primary bk-pc", "액상그림 카톡(컴퓨터)"), st = mk("div", "muted bk-st"); phone.type = pc.type = "button"; st.setAttribute("role", "status");
    list.forEach(it => { const r = row(it, seq); el.append(r); r.querySelector("button").click(); });   // 바로 만들어 둠
    acts.append(phone, pc); el.append(acts, st); phone.onclick = sendPhone; pc.onclick = sendPc; syncAll();
  }
  const phoneUA = () => /Android|iPhone/i.test(navigator.userAgent);
  const allFiles = () => { const seen = new Set(), out = []; $("msg-bucket").querySelectorAll(".bk-body").forEach(b => (b.bkFiles ? b.bkFiles() : []).forEach(f => { const k = f.name + ":" + f.size; if (!seen.has(k)) { seen.add(k); out.push(f); } })); return out; };
  function syncAll() {
    const b = $("msg-bucket").querySelector(".bk-all"), c = $("msg-bucket").querySelector(".bk-pc"); if (!b) return;
    const n = allFiles().length; b.disabled = !n; c.disabled = !n || busy; b.textContent = n ? `액상그림 카톡(휴대폰) ${n}장` : "통 사진을 고르면 보낼 수 있습니다";
  }
  const download = files => files.forEach(f => { const a = mk("a"); a.href = URL.createObjectURL(f); a.download = f.name; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 5000); });
  const ready = () => [...$("msg-bucket").querySelectorAll(".bk-body")].filter(b => b.bkFiles && b.bkFiles().length);
  const sendKey = it => ("액상:" + it.key).slice(0, 76);
  const say = t => { const e = $("msg-bucket").querySelector(".bk-st"); if (e) e.textContent = t; };
  async function sendPhone() {
    const bodies = ready(), files = allFiles(); if (!files.length) return;
    if (!phoneUA() || !(navigator.canShare && navigator.canShare({ files }))) { download(files); showToast("그림을 저장했습니다. 카톡방에 끌어다 놓으세요"); return; }
    try { await navigator.share({ files }); } catch (e) { if (e.name !== "AbortError") showToast("보내지 못했습니다. 위의 [사진 저장]을 써 주세요"); return; }
    const rows = bodies.map(b => ({ task_id: b.bkItem.id, key: sendKey(b.bkItem) }));
    try { await Store.photoMark(rows); rows.forEach(r => BiseoSlip.photoDone(r.task_id, [r.key])); say("카톡으로 넘겼습니다"); } catch (e) { say("카톡으로 넘겼지만 보낸 표시를 저장하지 못했습니다"); }
  }
  let busy = false, again = false;
  const toPng = async file => {   // 노트북 길은 png·300만 바이트까지
    const url = URL.createObjectURL(file);
    try { const i = await load(url); for (let k = 1; k > .3; k *= .85) { const c = canvas(Math.round(i.naturalWidth * k), Math.round(i.naturalHeight * k)); c.getContext("2d").drawImage(i, 0, 0, c.width, c.height); const b = await new Promise(ok => c.toBlob(ok, "image/png")); if (b.size <= 2900000) return b; } throw new Error("그림이 너무 큽니다"); }
    finally { URL.revokeObjectURL(url); }
  };
  /** 출고증 [카톡(컴퓨터)]와 같은 길: 노트북이 「차량 오더 / E.T.C」 방에 파일을 보냄 */
  async function sendPc() {
    const bodies = ready(); if (!bodies.length || busy) return; busy = true; syncAll(); const my = cur, sent = [];
    const retry = again; again = false;
    try {
      say("노트북으로 그림을 올리는 중입니다…");
      for (const b of bodies) {
        const it = b.bkItem, job = await Store.jobOfTask(it.id); if (!job) throw new Error("이 업무의 출고 건이 없어 컴퓨터로는 못 보냅니다. [카톡(휴대폰)]을 써 주세요");
        const files = b.bkFiles();
        for (let n = 0; n < files.length; n++) {
          const blob = await toPng(files[n]), buf = await blob.arrayBuffer(), sha = [...new Uint8Array(await crypto.subtle.digest("SHA-256", buf))].map(x => x.toString(16).padStart(2, "0")).join("");
          const data = await new Promise((ok, no) => { const r = new FileReader(); r.onload = () => ok(String(r.result).split(",")[1]); r.onerror = no; r.readAsDataURL(blob); });
          const key = sendKey(it) + (n ? "#" + n : ""), res = await Store.talkAdd({ p_id: crypto.randomUUID(), p_job: job, p_key: key, p_rev: 1, p_kind: "png", p_name: files[n].name.replace(/\.jpg$/, ".png"), p_sha: sha, p_size: blob.size, p_data: data, p_content: { photo: true, sha }, p_again: retry });
          if (res.again) { again = true; throw new Error("같은 그림을 보낸 기록이 있습니다. 또 보내려면 한 번 더 누르세요"); }
          sent.push({ job, key, id: res.id, task: it.id });
        }
      }
      say(`노트북이 보내는 중입니다(${sent.length}장)…`);
      for (let t = 0; t < 120 && cur === my; t++) {
        await new Promise(ok => setTimeout(ok, T.poll));
        const rows = []; for (const j of [...new Set(sent.map(x => x.job))]) rows.push(...((await Store.talkView(j)).rows || []));
        const got = sent.map(x => rows.find(r => r.id === x.id) || {});
        if (got.every(r => r.status && !["대기", "보내는 중"].includes(r.status))) {
          const bad = got.filter(r => r.status !== "보냄");
          sent.forEach((x, i) => { if (got[i].status === "보냄" && !x.key.includes("#")) BiseoSlip.photoDone(x.task, [x.key]); });
          say(bad.length ? `${got.length}장 중 ${bad.length}장 확인 필요: ${bad[0].reason || bad[0].status}. 카톡방을 봐 주세요` : `${got.length}장을 방에 보냈습니다`); return;
        }
      }
      say("아직 끝나지 않았습니다. 카톡방을 봐 주세요");
    } catch (e) { say(e.message || "보내지 못했습니다"); }
    finally { busy = false; syncAll(); }
  }
  const T = { poll: 2000 };
  function drop() { cur = ""; seq++; const el = $("msg-bucket"); el.textContent = ""; el.style.display = "none"; }
  const mk = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text !== undefined) e.textContent = text; return e; };
  function row(it, my) {
    const box = mk("div", "bk-one"), head = mk("div", "bk-head"), name = mk("b", "", lineOf(it)), openB = mk("button", "btn btn-sm", "사진 만들기"), body = mk("div", "bk-body");
    openB.type = "button"; body.style.display = "none"; head.append(name, openB); box.append(head, body);
    let built = false;
    openB.onclick = () => { const on = body.style.display === "none"; body.style.display = on ? "" : "none"; openB.textContent = on ? "접기" : "사진 만들기"; if (on && !built) { built = true; build(it, body, () => my === seq); } };
    return box;
  }
  async function build(it, body, alive) {
    const pics = mk("div", "bk-pics"), ta = mk("textarea"), out = mk("img", "bk-out"), note = mk("div", "muted"), acts = mk("div", "bk-acts");
    ta.rows = 3; ta.value = saved(it) ?? lineOf(it); ta.setAttribute("aria-label", "사진에 쓸 문구"); out.alt = "완성 사진"; out.style.display = "none";
    const pics2 = mk("div", "bk-pics"), h = t => mk("div", "bk-no", t);
    const colorRow = mk("div", "bk-chips");
    body.append(h("보낼 사진 1 · 통 + 라벨 합친 사진"), colorRow, pics, mk("div", "muted", "사진에 쓸 문구 (줄마다 한 줄)"), ta, out, h("보낼 사진 2 · 라벨지가 있는 위치 사진"), pics2, note, acts);
    const color = () => it.color || infoOf(mem[it.key]).color;
    const lidKey = () => /\d\s*말/.test(it.raw) && color() ? "_lid:" + color() : it.key;   // 말통은 뚜껑색끼리 같은 통 사진
    const bucketSrc = () => (mem[lidKey()] || {}).bucket || (mem[it.key] || {}).bucket || "";
    let file = null, posFiles = [], posData = [], n = 0, timer = 0;
    const files = () => [file, ...posFiles].filter(Boolean); body.bkFiles = () => file ? files() : []; body.bkItem = it;   // 위치 사진은 합치지 않고 두 번째 장으로 같이 보냄
    const slot = (field, title) => {
      const l = mk("label", "bk-pick"), img = mk("img"), cap = mk("span"), inp = mk("input"); inp.type = "file";  inp.accept = "image/*"; inp.hidden = true; l.dataset.f = field;
      const paint = () => { const v = field === "bucket" ? bucketSrc() : (mem[it.key] || {})[field]; if (field === "bucket" && color()) title = color() + " 통 사진"; img.style.display = v ? "" : "none"; if (v) img.src = v; cap.textContent = v ? title + " · 바꾸기" : "＋ " + title + " 고르기"; };
      inp.onchange = async () => {
        const f = inp.files[0]; inp.value = ""; if (!f) return;
        try {
          const v = await shrink(f, field === "label" ? 900 : 1250); const key = field === "bucket" ? lidKey() : it.key; mem[key] = { ...mem[key], [field]: v }; paint(); draw();
          try { await Store.bucketPut(key, { [field]: v }); } catch (e) { showToast("사진을 저장하지 못했습니다. 이번에만 씁니다"); }
        } catch (e) { showToast("사진을 열지 못했습니다"); }
      };
      l.append(img, cap, inp); pics.append(l); return paint;
    };
    const paintA = slot("bucket", "통 사진"), paintB = slot("label", "라벨 사진");
    // 라벨지 위치 사진: 누르면 표시. 이 제품 사진이 없으면 마지막 선반 사진을 보여 주되, 눌러서 표시하기 전에는 안 보냄(다른 제품 자리가 나가지 않게)
    const shelf = mk("img", "bk-shelf"), hint = mk("div", "muted"), name = mk("input"), tools = mk("div", "bk-acts"), pick = mk("label", "btn btn-sm"), pickText = mk("span"), pin = mk("input"), unmark = mk("button", "btn btn-sm", "표시 지우기");
    shelf.alt = "라벨지 위치 사진"; name.type = "text"; name.maxLength = 30; name.placeholder = "직접 누를 때 쓸 이름 (비우면 제품 이름)"; name.setAttribute("aria-label", "표시할 이름"); pin.type = "file"; pin.accept = "image/*"; pin.hidden = true; unmark.type = "button"; pick.dataset.f = "pos";
    pick.append(pickText, pin); tools.append(pick, unmark); const thumbs = mk("div", "bk-thumbs"), addL = mk("label", "btn btn-sm", "＋ 선반 추가"), addIn = mk("input"); addIn.type = "file"; addIn.accept = "image/*"; addIn.hidden = true; addL.dataset.f = "shelf"; addL.append(addIn); tools.append(addL);
    const chips = mk("div", "bk-chips");
    pics2.append(thumbs, hint, shelf, chips, name, tools);
    // 표시 = [{s: 선반, x, y, t}]. 표시가 있는 선반 사진만 보냄(안·밖에 나뉘면 2장)
    const marks = () => marksOf(mem[it.key] || {}).filter(m => (mem[m.s] || {}).pos);
    let view = "";
    const viewKey = () => view && (mem[view] || {}).pos ? view : (marks()[0] || {}).s || shelfList()[0] || "";
    const marked = () => shelfList().map(k => ({ src: mem[k].pos, list: marks().filter(m => m.s === k) })).filter(g => g.list.length);
    const put = async (key, patch) => { mem[key] = { ...mem[key], ...patch }; try { await Store.bucketPut(key, patch); } catch (e) { showToast("저장하지 못했습니다. 이번에만 씁니다"); } };
    const saveMarks = async list => { const saving = put(it.key, { mark: list.length ? JSON.stringify(list) : null }); paintC(); draw(); await saving; };
    const addMark = async m => { const list = marks(); if (list.length >= MARK_MAX) { showToast(`표시는 ${MARK_MAX}개까지입니다. 하나를 지워 주세요`); return; } await saveMarks([...list, m]); };
    let shelfN = 0;
    async function paintC() {
      const my = ++shelfN, k = viewKey(), src = k ? mem[k].pos : "", list = marks(), here = list.filter(m => m.s === k);
      shelf.style.display = src ? "" : "none"; name.style.display = src ? "" : "none"; unmark.style.display = list.length ? "" : "none";
      pickText.textContent = src ? "이 선반 사진 바꾸기" : "＋ 선반 사진 고르기";
      addL.style.display = shelfList().length && shelfList().length < SHELVES.length ? "" : "none";
      hint.textContent = !src ? "라벨지가 있는 선반 사진을 고르세요" : list.length ? `표시 ${list.length}개: ${list.map(m => m.t).join(", ")}` : "상자 이름을 누르거나 사진에서 상자를 눌러 표시하세요";
      thumbs.textContent = ""; chips.textContent = ""; chips.style.display = "none";
      if (!src) return;
      const info = await Promise.all(shelfList().map(k2 => spotsFor(mem[k2].pos).catch(() => null)));
      if (my !== shelfN) return;
      thumbs.textContent = ""; thumbs.style.display = shelfList().length > 1 ? "" : "none";
      shelfList().forEach((k2, i) => { const b = mk("button", "bk-th"), im = mk("img"); b.type = "button"; im.src = mem[k2].pos; b.append(im, mk("span", "", info[i] ? info[i].nm : "선반 " + (i + 1))); b.setAttribute("aria-pressed", String(k2 === k)); b.onclick = () => { view = k2; paintC(); }; thumbs.append(b); });
      const hit = info[shelfList().indexOf(k)];
      if (hit) { chips.style.display = ""; hit.spots.forEach(([t, x, y]) => {
        const b = mk("button", "btn btn-sm", t), on = here.some(m => m.t === t); b.type = "button"; b.setAttribute("aria-pressed", String(on));
        b.onclick = () => on ? saveMarks(marks().filter(m => !(m.s === k && m.t === t))) : addMark({ s: k, x, y, t }); chips.append(b); }); }
      try { const out2 = here.length ? (await markUp(src, here)).toDataURL("image/jpeg", .9) : src; if (my === shelfN) shelf.src = out2; } catch (e) { if (my === shelfN) shelf.src = src; }
    }
    // 사진에서 누름: 있던 동그라미를 누르면 지우고, 빈 곳을 누르면 더함(이름 칸이 비면 제품 이름)
    shelf.onclick = async e => {
      const k = viewKey(); if (!k) return; view = k; const r = shelf.getBoundingClientRect(), x = +((e.clientX - r.left) / r.width).toFixed(3), y = +((e.clientY - r.top) / r.height).toFixed(3);
      const list = marks(), near = list.find(m => m.s === k && Math.hypot((m.x - x) * r.width, (m.y - y) * r.height) < r.width * .095);
      if (near) await saveMarks(list.filter(m => m !== near && !(m.s === near.s && m.x === near.x && m.y === near.y))); else await addMark({ s: k, x, y, t: name.value.trim() || nameOf(it) });
      name.value = "";
    };
    unmark.onclick = () => saveMarks([]);
    // add = 새 선반으로 더함, 아니면 지금 보는 선반 사진을 바꿈(그 선반에 한 이 제품 표시는 지움)
    const pickShelf = (input, add) => async () => {
      const f = input.files[0]; input.value = ""; if (!f) return;
      try {
        const v = await shrink(f, 1250), key = (!add && viewKey()) || SHELVES.find(k => !(mem[k] || {}).pos) || SHELVES[0];
        const left = marks().filter(m => m.s !== key); view = key; const a = put(key, { pos: v }); await saveMarks(left); await a;
      } catch (e) { showToast("사진을 열지 못했습니다"); }
    };
    pin.onchange = pickShelf(pin, false); addIn.onchange = pickShelf(addIn, true);
    const btn = (text, fn, primary) => { const b = mk("button", "btn btn-sm" + (primary ? " btn-primary" : ""), text); b.type = "button"; b.disabled = true; b.onclick = fn; acts.append(b); return b; };
    const bShare = btn("카톡으로 보내기", async () => {
      if (!file) return;
      if (!(navigator.canShare && navigator.canShare({ files: files() }))) { save(); showToast("이 기기는 바로 보내기가 안 되어 사진을 저장했습니다"); return; }
      try { await navigator.share({ files: files() }); } catch (e) { if (e.name !== "AbortError") showToast("보내지 못했습니다. [사진 저장]을 써 주세요"); }
    }, true);
    const copy = async src => {
      try {
        const png = load(src).then(i => { const c = canvas(i.naturalWidth, i.naturalHeight); c.getContext("2d").drawImage(i, 0, 0); return new Promise(ok => c.toBlob(ok, "image/png")); });
        await navigator.clipboard.write([new ClipboardItem({ "image/png": png })]); showToast("그림을 복사했습니다. 카톡에 붙여 넣으세요");
      } catch (e) { showToast("복사하지 못했습니다. [사진 저장]을 써 주세요"); }
    };
    const bCopy = btn("그림 복사", () => copy(out.src)), bCopy2 = btn("위치 사진 복사", () => { const i = copyN++ % posData.length; copy(posData[i]); });
    let copyN = 0;
    const save = () => { if (file) download(files()); };
    const bSave = btn("사진 저장", save);
    async function draw() {
      const my = ++n, p = { ...mem[it.key], bucket: bucketSrc() }, lines = ta.value.split("\n").map(s => s.trim()).filter(Boolean);
      file = null; posFiles = []; posData = []; bCopy2.style.display = marked().length ? "" : "none"; [bShare, bCopy, bCopy2, bSave].forEach(b => b.disabled = true); syncAll();
      if (!p.bucket || !lines.length) { out.style.display = "none"; note.textContent = p.bucket ? "문구를 적어 주세요" : "통 사진을 고르면 완성 사진이 나옵니다. 한 번 고르면 같은 제품·색은 다시 안 고릅니다"; return; }
      try {
        shots = await Promise.all(marked().map(async g => (await markUp(g.src, g.list)).toDataURL("image/jpeg", .9))), pbs = await Promise.all(shots.map(async u => (await fetch(u)).blob())), c = await compose(p.bucket, p.label, lines), blob = await new Promise(ok => c.toBlob(ok, "image/jpeg", .92));
        if (my !== n) return;
        file = new File([blob], fileName(lines[0]), { type: "image/jpeg" }); posData = shots; posFiles = pbs.map((b, i) => new File([b], fileName(lines[0]).replace(/\.jpg$/, `_라벨지위치${pbs.length > 1 ? i + 1 : ""}.jpg`), { type: "image/jpeg" })); out.src = c.toDataURL("image/jpeg", .92); out.style.display = "";
        note.textContent = [p.label ? "" : "라벨 사진 없이 만들었습니다. 라벨이 있으면 골라 주세요", posFiles.length ? `사진 ${posFiles.length + 1}장을 함께 보냅니다` : "표시한 선반이 없어 1장만 보냅니다"].filter(Boolean).join(" · "); [bShare, bCopy, bCopy2, bSave].forEach(b => b.disabled = false); syncAll();
      } catch (e) { if (my === n) { out.style.display = "none"; note.textContent = "사진을 만들지 못했습니다. 인터넷을 확인하고 다시 열어 주세요"; } }
    }
    /** 고쳐 쓴 제품 이름·고른 색을 제품에 기억(다음 출고는 수량만 바뀜) */
    const remember = (name, col) => { const title = name + "|" + col; if (title === String((mem[it.key] || {}).title || "|")) return; mem[it.key] = { ...mem[it.key], title }; Store.bucketPut(it.key, { title }).catch(() => showToast("이름을 저장하지 못했습니다")); };
    ta.onchange = () => { const m = /^\s*(.+?)\s*\d+(?:\.\d+)?\s*(?:말|포)/.exec(ta.value.split("\n")[0] || ""); if (m && bare(m[1]) && bare(m[1]) !== bare(it.raw)) remember(bare(m[1]), color()); };
    const colors = () => { colorRow.textContent = ""; colorRow.style.display = it.color || !/\d\s*말/.test(it.raw) ? "none" : ""; if (colorRow.style.display) return;
      colorRow.append(mk("span", "muted", "뚜껑색")); COLORS.forEach(c => { const b = mk("button", "btn btn-sm", c); b.type = "button"; b.setAttribute("aria-pressed", String(c === color()));
        b.onclick = async () => { remember(infoOf(mem[it.key]).name, c); if (saved(it) === null) ta.value = lineOf(it, infoOf(mem[it.key])); await loadLid(); colors(); paintA(); draw(); }; colorRow.append(b); }); };
    const loadLid = async () => { const k = lidKey(); if (k === it.key || mem[k]) return; try { const r = await Store.bucketGet(k); mem[k] = { bucket: r && r.bucket }; } catch (e) {} };
    ta.oninput = () => { try { localStorage.setItem(textKey(it), ta.value); } catch (e) {} clearTimeout(timer); file = null; [bShare, bCopy, bCopy2, bSave].forEach(b => b.disabled = true); syncAll(); timer = setTimeout(draw, 400); };
    paintA(); paintB(); paintC(); note.textContent = "저장한 사진을 찾는 중입니다…";
    await Promise.all(SHELVES.filter(k => !mem[k]).map(async k => { try { const r = await Store.bucketGet(k); mem[k] = { pos: r && r.pos }; } catch (e) {} }));
    if (!mem[it.key]) { try { const r = await Store.bucketGet(it.key); mem[it.key] = { ...(r ? { bucket: r.bucket, label: r.label, pos: r.pos, mark: r.mark, title: r.title } : {}), ...mem[it.key] }; } catch (e) { showToast("저장한 사진을 불러오지 못했습니다"); } }
    await loadLid(); if (!alive()) return; if (saved(it) === null) ta.value = lineOf(it, infoOf(mem[it.key]));
    colors(); paintA(); paintB(); paintC(); draw();
  }
  /** 설정 > 통 사진: 출고 업무 없이 저장해 둔 사진으로 만들어 보냄 */
  async function openSaved() {
    let m = $("bk-modal");
    if (!m) {
      m = mk("div", "modal-backdrop"); m.id = "bk-modal"; const box = mk("div", "modal-box"), list = mk("div"), x = mk("button", "btn", "닫기"); list.id = "bk-saved"; x.type = "button"; x.onclick = () => m.classList.remove("open");
      const add = mk("div", "bk-acts"), inp = mk("input"), go = mk("button", "btn btn-primary", "새로 만들기"); inp.type = "text"; inp.id = "bk-new"; inp.maxLength = 60; inp.placeholder = "제품·수량 (예: 제품명 3말(백색))"; go.type = "button";
      go.onclick = () => { const raw = inp.value.trim(), name = raw && BiseoMsg.prodKey(raw); if (!name) { showToast("제품 이름을 적어 주세요"); return; } const color = BiseoMsg.lidColor(raw), el2 = row({ id: "free", raw, color, key: (name + "|" + color).slice(0, 80) }, seq); $("bk-saved").prepend(el2); inp.value = ""; el2.querySelector("button").click(); };
      add.append(inp, go); box.append(mk("div", "card-title", "통 사진"), add, list, x); m.append(box); document.body.append(m);
    }
    const list = $("bk-saved"), my = ++seq; cur = ""; list.textContent = "불러오는 중입니다…"; m.classList.add("open");
    let rows; try { rows = (await Store.bucketList()).filter(r => !r.key.startsWith("_")); } catch (e) { list.textContent = "불러오지 못했습니다. 로그인과 인터넷을 확인해 주세요"; return; }
    list.textContent = rows.length ? "" : "저장한 사진이 아직 없습니다. 위에 제품을 적고 [새로 만들기]를 누르세요";
    rows.forEach(r => { const [nm, col] = r.key.split("|"), info = infoOf(r), raw = `${info.name || nm} 1말`; const it = { id: "free", raw, key: r.key, color: col || info.color || "" }; list.append(row(it, seq)); });
  }
  return { sendKey, _t: T, fingerprint, spotsFor, openSaved, show, drop, compose, itemsOf, fileName };
})();
