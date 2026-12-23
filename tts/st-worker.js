/* 준의 업무비서 v1.38 — 여자 비서 목소리(Supertonic 3, 기기 안에서 만듦) 작업자
   - 모델 파일은 준이 [받기]를 눌렀을 때만 huggingface.co 고정 리비전에서 받아 크기·sha256 확인 후 Cache Storage(voice-st3-v1)에 둠
   - 글은 기기 밖으로 안 나감. 숫자 읽기 등 한국어 다듬기는 화면 쪽(Store.ttsNormalize)에서 끝낸 글을 받음 */
import * as ort from "./ort.wasm.min.mjs";

const CACHE = "voice-st3-v1";
const REV = "aafc6e32416a594460b32413efc49d7fe4ce6d46";
const HF = "https://huggingface.co/supertone-oss-archive/supertonic-3/resolve/" + REV + "/";
const BASE = new URL("./", self.location.href).href;
// [이름, 주소, 바이트, sha256]
const FILES = [
  ["ort.mjs", BASE + "ort-wasm-simd-threaded.mjs", 24738, "30ed0b5cd1182ede931fea448afb567d4dc705ec957af09f108a2be5f770dac3"],
  ["ort.wasm", BASE + "ort-wasm-simd-threaded.wasm", 14848852, "4b884c203b0fa48d057be3332c65513ff85aa3c5bddd6946acc0fab7ecda001d"],
  ["tts.json", HF + "onnx/tts.json", 8253, "42078d3aef1cd43ab43021f3c54f47d2d75ceb4e75f627f118890128b06a0d09"],
  ["unicode_indexer.json", HF + "onnx/unicode_indexer.json", 277676, "9bf7346e43883a81f8645c81224f786d43c5b57f3641f6e7671a7d6c493cb24f"],
  ["duration_predictor.onnx", HF + "onnx/duration_predictor.onnx", 3700147, "c3eb91414d5ff8a7a239b7fe9e34e7e2bf8a8140d8375ffb14718b1c639325db"],
  ["text_encoder.onnx", HF + "onnx/text_encoder.onnx", 36416150, "c7befd5ea8c3119769e8a6c1486c4edc6a3bc8365c67621c881bbb774b9902ff"],
  ["vector_estimator.onnx", HF + "onnx/vector_estimator.onnx", 256534781, "883ac868ea0275ef0e991524dc64f16b3c0376efd7c320af6b53f5b780d7c61c"],
  ["vocoder.onnx", HF + "onnx/vocoder.onnx", 101424195, "085de76dd8e8d5836d6ca66826601f615939218f90e519f70ee8a36ed2a4c4ba"],
  ["F1.json", HF + "voice_styles/F1.json", 292046, "bbdec6ee00231c2c742ad05483df5334cab3b52fda3ba38e6a07059c4563dbc2"],
  ["F2.json", HF + "voice_styles/F2.json", 292423, "7c722c6a72707b1a77f035d67f0d1351ba187738e06f7683e8c72b1df3477fc6"],
  ["F3.json", HF + "voice_styles/F3.json", 290794, "12f6ef2573baa2defa1128069cb59f203e3ab67c92af77b42df8a0e3a2f7c6ab"],
  ["F4.json", HF + "voice_styles/F4.json", 291808, "c2fa764c1225a76dfc3e2c73e8aa4f70d9ee48793860eb34c295fff01c2e032b"],
  ["F5.json", HF + "voice_styles/F5.json", 291479, "45966e73316415626cf41a7d1c6f3b4c70dbc1ba2bee5c1978ef0ce33244fc8d"],
];
const TOTAL = FILES.reduce((a, f) => a + f[2], 0);
const key = name => BASE + "voice/" + name;          // 캐시 안 열쇠(같은 주소 아래 가짜 경로)
let FILES_USE = FILES;                                  // 시험 때만 바꿈(cmd 'testFiles')
let abortCtl = null, eng = null, engLoading = null;

const hex = buf => [...new Uint8Array(buf)].map(b => b.toString(16).padStart(2, "0")).join("");
const post = (id, o) => self.postMessage(Object.assign({ id }, o));

async function status() {
  const c = await caches.open(CACHE); let have = 0, n = 0;
  for (const f of FILES_USE) { const r = await c.match(key(f[0])); if (r && r.headers.get("x-sha") === f[3]) { have += f[2]; n++; } }
  return { ready: n === FILES_USE.length, have, total: FILES_USE.reduce((a, f) => a + f[2], 0), files: n, of: FILES_USE.length };
}

async function download(id) {
  abortCtl = new AbortController();
  const c = await caches.open(CACHE), total = FILES_USE.reduce((a, f) => a + f[2], 0);
  let done = 0;
  for (const f of FILES_USE) {
    const old = await c.match(key(f[0]));
    if (old && old.headers.get("x-sha") === f[3]) { done += f[2]; post(id, { progress: done / total, done, total }); continue; }
    const res = await fetch(f[1], { signal: abortCtl.signal, cache: "no-store" });
    if (!res.ok) throw new Error(f[0] + " 받기 실패(" + res.status + ")");
    const buf = new Uint8Array(f[2]); let off = 0; const rd = res.body.getReader();
    for (;;) {
      const { done: end, value } = await rd.read(); if (end) break;
      if (off + value.length > f[2]) throw new Error(f[0] + " 크기가 다릅니다");
      buf.set(value, off); off += value.length; done += value.length;
      post(id, { progress: done / total, done, total, file: f[0] });
    }
    if (off !== f[2]) throw new Error(f[0] + " 크기가 다릅니다(" + off + ")");
    const sha = hex(await crypto.subtle.digest("SHA-256", buf));
    if (sha !== f[3]) throw new Error(f[0] + " 파일 확인(sha256) 실패");
    await c.put(key(f[0]), new Response(buf, { headers: { "x-sha": sha, "content-type": "application/octet-stream" } }));
  }
  abortCtl = null;
  return status();
}

async function readFile(name, kind) {
  const c = await caches.open(CACHE), r = await c.match(key(name));
  if (!r) throw new Error("목소리 파일 없음: " + name);
  return kind === "json" ? r.json() : r.arrayBuffer();
}

async function loadEngine() {
  if (eng) return eng;
  if (engLoading) return engLoading;
  engLoading = (async () => {
    const mjs = URL.createObjectURL(new Blob([await readFile("ort.mjs")], { type: "text/javascript" }));
    ort.env.wasm.wasmPaths = { mjs, wasm: URL.createObjectURL(new Blob([await readFile("ort.wasm")], { type: "application/wasm" })) };
    ort.env.wasm.numThreads = self.crossOriginIsolated ? Math.min(4, navigator.hardwareConcurrency || 1) : 1;
    const opt = { executionProviders: ["wasm"], graphOptimizationLevel: "all" };
    const S = async n => ort.InferenceSession.create(new Uint8Array(await readFile(n)), opt);
    const cfg = await readFile("tts.json", "json");
    const e = { cfg, idx: await readFile("unicode_indexer.json", "json"), dp: await S("duration_predictor.onnx"), te: await S("text_encoder.onnx"), ve: await S("vector_estimator.onnx"), vo: await S("vocoder.onnx"), styles: {} };
    e.sr = cfg.ae.sample_rate; e.base = cfg.ae.base_chunk_size; e.ccf = cfg.ttl.chunk_compress_factor; e.ldim = cfg.ttl.latent_dim;
    eng = e; return e;
  })();
  try { return await engLoading; } finally { engLoading = null; }
}

async function style(e, v) {
  if (!/^F[1-5]$/.test(v)) throw new Error("목소리 이름이 틀립니다");
  if (e.styles[v]) return e.styles[v];
  const j = await readFile(v + ".json", "json");
  const T = o => new ort.Tensor("float32", Float32Array.from(o.data.flat(Infinity)), o.dims);
  return (e.styles[v] = { ttl: T(j.style_ttl), dp: T(j.style_dp) });
}

// helper.py UnicodeProcessor._preprocess_text 와 같은 순서(한국어만)
const EMOJI = /[\u{1f600}-\u{1f64f}\u{1f300}-\u{1f5ff}\u{1f680}-\u{1f6ff}\u{1f700}-\u{1f77f}\u{1f780}-\u{1f7ff}\u{1f800}-\u{1f8ff}\u{1f900}-\u{1f9ff}\u{1fa00}-\u{1fa6f}\u{1fa70}-\u{1faff}\u2600-\u26ff\u2700-\u27bf\u{1f1e6}-\u{1f1ff}]+/gu;
export function prep(text) {
  let t = String(text).normalize("NFKD").replace(EMOJI, "");
  const R = { "–": "-", "‑": "-", "—": "-", "_": " ", "\u201c": '"', "\u201d": '"', "\u2018": "'", "\u2019": "'", "´": "'", "`": "'", "[": " ", "]": " ", "|": " ", "/": " ", "#": " ", "→": " ", "←": " " };
  for (const k in R) t = t.split(k).join(R[k]);
  t = t.replace(/[♥☆♡©\\]/g, "").split("@").join(" at ");
  t = t.replace(/ ,/g, ",").replace(/ \./g, ".").replace(/ !/g, "!").replace(/ \?/g, "?").replace(/ ;/g, ";").replace(/ :/g, ":").replace(/ '/g, "'");
  while (t.includes('""')) t = t.replace('""', '"');
  while (t.includes("''")) t = t.replace("''", "'");
  t = t.replace(/\s+/g, " ").trim();
  if (!/[.!?;:,'"')\]}…。」』】〉》›»]$/.test(t)) t += ".";
  return "<ko>" + t + "</ko>";
}

function randn(n) {   // 표준 정규 난수(Box-Muller)
  const a = new Float32Array(n);
  for (let i = 0; i < n; i += 2) {
    const u = 1 - Math.random(), v = Math.random(), r = Math.sqrt(-2 * Math.log(u));
    a[i] = r * Math.cos(2 * Math.PI * v); if (i + 1 < n) a[i + 1] = r * Math.sin(2 * Math.PI * v);
  }
  return a;
}

async function synth(e, text, voice, speed, steps) {
  const st = await style(e, voice), p = prep(text);
  const ids = []; for (const ch of p) { const k = e.idx[ch.codePointAt(0)]; if (k != null && k >= 0) ids.push(BigInt(k)); }
  const L = ids.length, tid = new ort.Tensor("int64", BigInt64Array.from(ids), [1, L]);
  const tmask = new ort.Tensor("float32", new Float32Array(L).fill(1), [1, 1, L]);
  const d = (await e.dp.run({ text_ids: tid, style_dp: st.dp, text_mask: tmask })).duration.data[0] / speed;
  const temb = (await e.te.run({ text_ids: tid, style_ttl: st.ttl, text_mask: tmask })).text_emb;
  const wavLen = Math.floor(d * e.sr), chunk = e.base * e.ccf, latLen = Math.ceil(d * e.sr / chunk), dim = e.ldim * e.ccf;
  const latValid = Math.ceil(wavLen / chunk);
  const lm = new Float32Array(latLen); for (let i = 0; i < latLen; i++) lm[i] = i < latValid ? 1 : 0;
  const x = randn(dim * latLen); for (let c = 0; c < dim; c++) for (let i = 0; i < latLen; i++) x[c * latLen + i] *= lm[i];
  let xt = new ort.Tensor("float32", x, [1, dim, latLen]);
  const lmask = new ort.Tensor("float32", lm, [1, 1, latLen]), tot = new ort.Tensor("float32", Float32Array.of(steps), [1]);
  for (let s = 0; s < steps; s++) {
    xt = (await e.ve.run({ noisy_latent: xt, text_emb: temb, style_ttl: st.ttl, latent_mask: lmask, text_mask: tmask, current_step: new ort.Tensor("float32", Float32Array.of(s), [1]), total_step: tot })).denoised_latent;
  }
  const w = (await e.vo.run({ latent: xt })).wav_tts.data;
  return w.slice(0, Math.min(w.length, wavLen));
}

self.onmessage = async ev => {
  const m = ev.data || {}, id = m.id;
  try {
    if (m.cmd === "status") post(id, { ok: true, result: await status() });
    else if (m.cmd === "download") post(id, { ok: true, result: await download(id) });
    else if (m.cmd === "cancel") { if (abortCtl) abortCtl.abort(); post(id, { ok: true }); }
    else if (m.cmd === "delete") { eng = null; post(id, { ok: true, result: await caches.delete(CACHE) }); }
    else if (m.cmd === "testFiles") { FILES_USE = m.files; post(id, { ok: true }); }   // 시험 전용(가짜 작은 파일)
    else if (m.cmd === "speak") {
      const t0 = Date.now(), e = await loadEngine(), t1 = Date.now();
      const sents = m.sentences || [m.text];
      for (let i = 0; i < sents.length; i++) {
        const pcm = await synth(e, sents[i], m.voice, Math.min(1.3, Math.max(0.7, +m.speed || 1)), m.steps || 8);
        self.postMessage({ id, chunk: i, of: sents.length, sr: e.sr, pcm, load_ms: t1 - t0 }, [pcm.buffer]);
      }
      post(id, { ok: true, done: true });
    } else post(id, { ok: false, error: "모르는 명령" });
  } catch (err) {
    post(id, { ok: false, error: err && err.name === "AbortError" ? "취소했습니다" : String(err && err.message || err) });
  }
};
