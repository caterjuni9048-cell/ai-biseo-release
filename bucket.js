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
  const lineOf = it => it.raw + (it.color && !/색|파랑|노랑|빨강/.test(it.raw) ? `(${it.color})` : "");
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
  async function markUp(src, mark) {
    await fontReady();
    const img = await load(src), W = img.naturalWidth, H = img.naturalHeight, c = canvas(W, H), g = c.getContext("2d"); g.drawImage(img, 0, 0);
    if (mark) {
      const r = W * .095, x = mark.x * W, y = mark.y * H, t = String(mark.t || "").trim();
      g.strokeStyle = "#E11D24"; g.lineWidth = W * .01; g.beginPath(); g.arc(x, y, r, 0, Math.PI * 2); g.stroke();
      if (t) {
        let s = Math.round(W * .085); const set = () => { g.font = `${s}px BucketBlack, sans-serif`; };
        for (set(); g.measureText(t).width > W - 40 && s > 20; set()) s -= 4;
        const w = g.measureText(t).width, tx = Math.min(Math.max(x - w / 2, 20), W - 20 - w), ty = y + r + s * 1.1 < H ? y + r + s : y - r - s * .3;
        g.textBaseline = "alphabetic"; g.lineJoin = "round"; g.lineWidth = s * .16; g.strokeStyle = "#fff"; g.strokeText(t, tx, ty); g.fillStyle = "#E11D24"; g.fillText(t, tx, ty);
      }
    }
    return c;
  }
  const SHELF = "_shelf";   // 마지막에 고른 선반 사진. 다른 제품은 이 사진에서 상자를 누르기만 하면 됨
  const nameOf = it => it.raw.replace(/\s*\d+(\.\d+)?\s*(말|포).*$/, "").trim() || it.raw;
  const markOf = p => { try { const m = JSON.parse(p.mark || "null"); return m && m.x >= 0 ? m : null; } catch (e) { return null; } };
  function show(c) {
    const el = $("msg-bucket"), ids = c && c.lk === "f" && Store.enabled && Store.user ? (c.lt || []) : [], list = itemsOf(ids), sig = list.map(i => i.id + i.raw).join();
    if (!list.length) { drop(); return; }
    if (sig === cur && el.childElementCount) return;   // 야상·당착을 고쳐 글만 다시 만들 때는 그대로
    cur = sig; seq++; el.textContent = ""; el.style.display = "";
    const hd = document.createElement("div"); hd.className = "slip-hd"; hd.textContent = "통 사진"; el.append(hd);
    list.forEach(it => el.append(row(it, seq)));
  }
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
    ta.rows = 3; ta.value = saved(it) ?? (it.title || lineOf(it)); ta.setAttribute("aria-label", "사진에 쓸 문구"); out.alt = "완성 사진"; out.style.display = "none";
    const pics2 = mk("div", "bk-pics"), h = t => mk("div", "bk-no", t);
    body.append(h("보낼 사진 1 · 통 + 라벨 합친 사진"), pics, mk("div", "muted", "사진에 쓸 문구 (줄마다 한 줄)"), ta, out, h("보낼 사진 2 · 라벨지가 있는 위치 사진"), pics2, note, acts);
    let file = null, posFile = null, posData = "", n = 0, timer = 0;
    const files = () => posFile ? [file, posFile] : [file];   // 위치 사진은 합치지 않고 두 번째 장으로 같이 보냄
    const slot = (field, title) => {
      const l = mk("label", "bk-pick"), img = mk("img"), cap = mk("span"), inp = mk("input"); inp.type = "file";  inp.accept = "image/*"; inp.hidden = true; l.dataset.f = field;
      const paint = () => { const v = (mem[it.key] || {})[field]; img.style.display = v ? "" : "none"; if (v) img.src = v; cap.textContent = v ? title + " · 바꾸기" : "＋ " + title + " 고르기"; };
      inp.onchange = async () => {
        const f = inp.files[0]; inp.value = ""; if (!f) return;
        try {
          const v = await shrink(f, field === "label" ? 900 : 1250); mem[it.key] = { ...mem[it.key], [field]: v }; paint(); draw();
          try { await Store.bucketPut(it.key, { [field]: v }); } catch (e) { showToast("사진을 저장하지 못했습니다. 이번에만 씁니다"); }
        } catch (e) { showToast("사진을 열지 못했습니다"); }
      };
      l.append(img, cap, inp); pics.append(l); return paint;
    };
    const paintA = slot("bucket", "통 사진"), paintB = slot("label", "라벨 사진");
    // 라벨지 위치 사진: 누르면 표시. 이 제품 사진이 없으면 마지막 선반 사진을 보여 주되, 눌러서 표시하기 전에는 안 보냄(다른 제품 자리가 나가지 않게)
    const shelf = mk("img", "bk-shelf"), hint = mk("div", "muted"), name = mk("input"), tools = mk("div", "bk-acts"), pick = mk("label", "btn btn-sm"), pickText = mk("span"), pin = mk("input"), unmark = mk("button", "btn btn-sm", "표시 지우기");
    shelf.alt = "라벨지 위치 사진"; name.type = "text"; name.maxLength = 30; name.setAttribute("aria-label", "표시할 이름"); pin.type = "file"; pin.accept = "image/*"; pin.hidden = true; unmark.type = "button"; pick.dataset.f = "pos";
    pick.append(pickText, pin); tools.append(pick, unmark); pics2.append(hint, shelf, name, tools);
    const source = () => { const p = mem[it.key] || {}; return { own: !!p.pos, src: p.pos || (mem[SHELF] || {}).pos || "", mark: markOf(p) }; };
    const put = async (key, patch) => { mem[key] = { ...mem[key], ...patch }; try { await Store.bucketPut(key, patch); } catch (e) { showToast("저장하지 못했습니다. 이번에만 씁니다"); } };
    let shelfN = 0;
    async function paintC() {
      const my = ++shelfN, v = source(); name.value = v.mark ? v.mark.t : nameOf(it);
      shelf.style.display = v.src ? "" : "none"; name.style.display = v.src ? "" : "none"; unmark.style.display = v.mark ? "" : "none";
      pickText.textContent = v.src ? "선반 사진 바꾸기" : "＋ 선반 사진 고르기";
      hint.textContent = !v.src ? "라벨지가 있는 선반 사진을 고르세요" : v.mark ? "다른 상자를 누르면 표시가 옮겨집니다" : v.own ? "라벨 상자를 누르면 표시합니다. 이미 표시한 사진이면 그대로 보냅니다" : "라벨 상자를 눌러야 이 사진을 보냅니다";
      if (!v.src) return;
      try { const out2 = v.mark ? (await markUp(v.src, v.mark)).toDataURL("image/jpeg", .9) : v.src; if (my === shelfN) shelf.src = out2; } catch (e) { if (my === shelfN) shelf.src = v.src; }
    }
    shelf.onclick = async e => {
      const v = source(); if (!v.src) return; const r = shelf.getBoundingClientRect(), mark = JSON.stringify({ x: +((e.clientX - r.left) / r.width).toFixed(4), y: +((e.clientY - r.top) / r.height).toFixed(4), t: name.value.trim() });
      const saving = put(it.key, v.own ? { mark } : { pos: v.src, mark }); paintC(); draw(); await saving;
    };
    name.onchange = async () => { const m = markOf(mem[it.key] || {}); if (!m) return; const saving = put(it.key, { mark: JSON.stringify({ ...m, t: name.value.trim() }) }); paintC(); draw(); await saving; };
    unmark.onclick = async () => { const saving = put(it.key, { mark: null }); paintC(); draw(); await saving; };
    pin.onchange = async () => {
      const f = pin.files[0]; pin.value = ""; if (!f) return;
      try { const v = await shrink(f, 1250), a = put(it.key, { pos: v, mark: null }), b = put(SHELF, { pos: v }); paintC(); draw(); await a; await b; }
      catch (e) { showToast("사진을 열지 못했습니다"); }
    };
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
    const bCopy = btn("그림 복사", () => copy(out.src)), bCopy2 = btn("위치 사진 복사", () => copy(posData));
    const save = () => { if (!file) return; files().forEach(f => { const a = mk("a"); a.href = URL.createObjectURL(f); a.download = f.name; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 5000); }); };
    const bSave = btn("사진 저장", save);
    async function draw() {
      const my = ++n, p = mem[it.key] || {}, lines = ta.value.split("\n").map(s => s.trim()).filter(Boolean);
      file = null; posFile = null; const has = source(); bCopy2.style.display = has.src && (has.own || has.mark) ? "" : "none"; [bShare, bCopy, bCopy2, bSave].forEach(b => b.disabled = true);
      if (!p.bucket || !lines.length) { out.style.display = "none"; note.textContent = p.bucket ? "문구를 적어 주세요" : "통 사진을 고르면 완성 사진이 나옵니다. 한 번 고르면 같은 제품·색은 다시 안 고릅니다"; return; }
      try {
        const v = source(), pos = v.own || v.mark ? v.src : "", pb = pos ? await new Promise(async ok => (await markUp(pos, v.mark)).toBlob(ok, "image/jpeg", .9)) : null, c = await compose(p.bucket, p.label, lines), blob = await new Promise(ok => c.toBlob(ok, "image/jpeg", .92));
        if (my !== n) return;
        posData = pos ? (await markUp(pos, v.mark)).toDataURL("image/jpeg", .9) : ""; if (my !== n) return;
        file = new File([blob], fileName(lines[0]), { type: "image/jpeg" }); posFile = pb && new File([pb], fileName(lines[0]).replace(/\.jpg$/, "_라벨지위치.jpg"), { type: "image/jpeg" }); out.src = c.toDataURL("image/jpeg", .92); out.style.display = "";
        note.textContent = [p.label ? "" : "라벨 사진 없이 만들었습니다. 라벨이 있으면 골라 주세요", pos ? "사진 2장을 함께 보냅니다" : "라벨지 위치 사진이 없어 1장만 보냅니다"].filter(Boolean).join(" · "); [bShare, bCopy, bCopy2, bSave].forEach(b => b.disabled = false);
      } catch (e) { if (my === n) { out.style.display = "none"; note.textContent = "사진을 만들지 못했습니다. 인터넷을 확인하고 다시 열어 주세요"; } }
    }
    ta.oninput = () => { try { localStorage.setItem(textKey(it), ta.value); } catch (e) {} clearTimeout(timer); file = null; [bShare, bCopy, bCopy2, bSave].forEach(b => b.disabled = true); timer = setTimeout(draw, 400); };
    paintA(); paintB(); paintC(); note.textContent = "저장한 사진을 찾는 중입니다…";
    if (!mem[SHELF]) { try { const r = await Store.bucketGet(SHELF); mem[SHELF] = { pos: r && r.pos }; } catch (e) {} }
    if (!mem[it.key]) { try { const r = await Store.bucketGet(it.key); mem[it.key] = { ...(r ? { bucket: r.bucket, label: r.label, pos: r.pos, mark: r.mark } : {}), ...mem[it.key] }; } catch (e) { showToast("저장한 사진을 불러오지 못했습니다"); } }
    if (!alive()) return; paintA(); paintB(); paintC(); draw();
  }
  /** 설정 > 통 사진: 출고 업무 없이 저장해 둔 사진으로 만들어 보냄 */
  async function openSaved() {
    let m = $("bk-modal");
    if (!m) {
      m = mk("div", "modal-backdrop"); m.id = "bk-modal"; const box = mk("div", "modal-box"), list = mk("div"), x = mk("button", "btn", "닫기"); list.id = "bk-saved"; x.type = "button"; x.onclick = () => m.classList.remove("open");
      const add = mk("div", "bk-acts"), inp = mk("input"), go = mk("button", "btn btn-primary", "새로 만들기"); inp.type = "text"; inp.id = "bk-new"; inp.maxLength = 60; inp.placeholder = "제품·수량 (예: 제품명 3말(백색))"; go.type = "button";
      go.onclick = () => { const raw = inp.value.trim(), name = raw && BiseoMsg.prodKey(raw); if (!name) { showToast("제품 이름을 적어 주세요"); return; } const color = BiseoMsg.lidColor(raw), el2 = row({ id: "free", raw, color, key: (name + "|" + color).slice(0, 80), title: "" }, seq); $("bk-saved").prepend(el2); inp.value = ""; el2.querySelector("button").click(); };
      add.append(inp, go); box.append(mk("div", "card-title", "통 사진"), add, list, x); m.append(box); document.body.append(m);
    }
    const list = $("bk-saved"), my = ++seq; cur = ""; list.textContent = "불러오는 중입니다…"; m.classList.add("open");
    let rows; try { rows = await Store.bucketList(); } catch (e) { list.textContent = "불러오지 못했습니다. 로그인과 인터넷을 확인해 주세요"; return; }
    list.textContent = rows.length ? "" : "저장한 사진이 아직 없습니다. 위에 제품을 적고 [새로 만들기]를 누르세요";
    rows.forEach(r => { const title = r.title || r.key.replace(/\|$/, "").replace("|", " · "), raw = title.split("\n")[0]; const it = { id: "free", raw, key: r.key, title: r.title || "", color: "" }; list.append(row(it, seq)); });
  }
  return { openSaved, show, drop, compose, itemsOf, fileName };
})();
