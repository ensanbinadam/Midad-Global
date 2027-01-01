// TinyASR by Dmitry Karaush and contributors. Apache-2.0.
// Source: https://github.com/dkaraush/tinyasr/blob/ded454fb883c967cbb970a866170ada4b7f85fc9/web/index.html
// Extracted threads-src and worker-src; modified to accept beam width 1 or 4 and stream file PCM chunks.
// SPDX-License-Identifier: Apache-2.0
// Each engine has its own memory and helpers: live recognition and language ID can run concurrently.
let MEM, H = 0, ctl, runTask;
const mem = () => new Uint8Array(MEM.buffer);
function str(p) { if (!p) return null; const m = mem(); let e = p; while (m[e]) e++; return new TextDecoder().decode(m.slice(p, e)); }
const SPIN = 2000;  // checks before sleeping (the next step usually comes within microseconds)
function parallel_for(n, task, ctx) {
  ctl[1] = n; ctl[4] = task; ctl[5] = ctx; Atomics.store(ctl, 2, 0); Atomics.store(ctl, 3, 0);
  Atomics.add(ctl, 0, 1); Atomics.notify(ctl, 0);
  for (;;) { const i = Atomics.add(ctl, 2, 1); if (i >= n) break; runTask(task, ctx, i); }
  // every helper reports once per step (all of them started before the first): ctx is not used after this returns
  for (let k = 0, done; (done = Atomics.load(ctl, 3)) < H; k++) if (k > SPIN) Atomics.wait(ctl, 3, done, 1);
}
async function instantiate(m, name) {
  const now = () => performance.now() / 1000;
  if (m.mt && m.threads > 1 && self.crossOriginIsolated && typeof SharedArrayBuffer === "function") {
    const helpers = [];
    let src, timeout;
    try {
      MEM = new WebAssembly.Memory({ initial: 1024, maximum: 16384, shared: true });
      ctl = new Int32Array(new SharedArrayBuffer(64));  // step, n, next task, helpers done, task, ctx
      const mod = new WebAssembly.Module(m.mt);
      const ex = new WebAssembly.Instance(mod, { env: { memory: MEM, now, parallel_for } }).exports;
      runTask = ex[name + "_web_task"];
      if (!runTask) throw new Error("not a threaded build");
      const STACK = 1 << 20, alloc = ex[name + "_alloc"];
      src = URL.createObjectURL(new Blob([m.helper], { type: "text/javascript" }));
      await new Promise((resolve, reject) => {
        let up = 0;
        timeout = setTimeout(() => reject(new Error("helper startup timed out")), 10000);
        for (let k = 1; k < m.threads; k++) {
          const w = new Worker(src);
          helpers.push(w);
          w.onerror = w.onmessageerror = e => { e.preventDefault(); reject(e); };
          w.onmessage = () => { if (++up === m.threads - 1) resolve(); };
          w.postMessage({ mod, name, memory: MEM, ctl, top: alloc(STACK) + STACK, tls: alloc(ex.__tls_size.value), spin: SPIN });
        }
      });
      H = helpers.length;
      for (const w of helpers) w.onerror = w.onmessageerror = w.onmessage = null;
      return ex;
    } catch (err) {
      helpers.forEach(w => w.terminate());
      runTask = null;
      console.warn(name + ": using one thread", err);
    } finally {
      clearTimeout(timeout);
      if (src) URL.revokeObjectURL(src);
    }
  }
  const ex = new WebAssembly.Instance(new WebAssembly.Module(m.wasm), { env: { now } }).exports;
  MEM = ex.memory;
  return ex;
}

// Recognition worker: tinyasr (WebAssembly), one Models per downloaded model, one Session per recording. All the
// session logic (streaming pass, re-decodes, Silero VAD, end of turn) is in the library; this only moves bytes and JSON.
let x = null;
const models = {};  // file -> tinyasr_models pointer
const beamWidth = value => value === 4 ? 4 : 1; // مداد: choose documented beam 1 or 4.
let S = 0, M = 0;
function put(b) { const p = x.tinyasr_alloc(b.length); mem().set(b, p); return [p, b.length]; }
function cstr(s) { return put(new TextEncoder().encode(s + "\0")); }
function free([p, n]) { x.tinyasr_dealloc(p, n); }
function withPcm(a, f) {
  const p = x.tinyasr_alloc(a.length * 4);
  new Float32Array(MEM.buffer, p, a.length).set(a);
  try { return f(p); } finally { x.tinyasr_dealloc(p, a.length * 4); }
}
let vad = null, para = null;

function load(file, buf) {
  if (models[file]) return;
  const a = put(new Uint8Array(buf)), v = put(vad), err = x.tinyasr_alloc(256);
  const m = x.tinyasr_load(a[0], a[1], v[0], v[1], err, 256);
  free(a); free(v);
  const e = str(err); x.tinyasr_dealloc(err, 256);
  if (!m) throw new Error(e || "could not load " + file);
  if (para) {
    const pb = put(para), pe = x.tinyasr_alloc(256);
    x.tinyasr_set_para(m, pb[0], pb[1], pe, 256);
    free(pb); x.tinyasr_dealloc(pe, 256);
  }
  if (H) x.tinyasr_set_parallel_for(m, x.tinyasr_web_parallel_for(), 0, H + 1);
  models[file] = m;
}
// A session / file takes exactly one language (tinylid picks it, below); without one, or with several, the library
// returns NULL and says why
function create(make, lang) {
  const l = cstr(lang || ""), err = x.tinyasr_alloc(512);
  mem()[err] = 0;
  const p = make(l[0], err, 512), e = str(err);
  free(l); x.tinyasr_dealloc(err, 512);
  if (!p) throw new Error(e || "could not start recognition");
  return p;
}
const newSession = (lang, beam) => create((l, err, n) => x.tinyasr_session_new(M, l, x.tinyasr_clock(), beamWidth(beam), 0, err, n), lang);
function stop() {
  if (!S) return;
  postMessage({ type: "events", ev: JSON.parse(str(x.tinyasr_session_finish(S))) });
  x.tinyasr_session_free(S); S = 0;
}

// مداد 1.2: one file-recognition state across acknowledged PCM chunks, without retaining all PCM.
let F = null;
function freeFile() {
  if (F) { try { x.tinyasr_file_free(F.ptr); } finally { F = null; } }
}
function startFile(m) {
  stop(); freeFile();
  const ptr = create((l, err, n) => x.tinyasr_file_new(models[m.file], l, beamWidth(m.beam), err, n), m.lang);
  F = { ptr, samples: 0, start: performance.now() };
}
function drainFile() {
  if (!F) throw new Error("file session not started");
  for (let r; (r = x.tinyasr_file_next(F.ptr));) {
    postMessage({ type: "events", ev: [{ type: "commit", words: JSON.parse(str(r)) }] });
  }
}
function pushFile(pcm) {
  if (!F) throw new Error("file session not started");
  if (!(pcm instanceof Float32Array)) throw new Error("invalid PCM");
  for (let off = 0; off < pcm.length; off += 80000) {
    const ch = pcm.subarray(off, Math.min(off + 80000, pcm.length));
    withPcm(ch, p => x.tinyasr_file_push(F.ptr, p, ch.length));
    F.samples += ch.length;
    drainFile();
  }
}
function endFile() {
  if (!F) throw new Error("file session not started");
  try {
    x.tinyasr_file_finish(F.ptr); drainFile();
    const lang = str(x.tinyasr_file_lang(F.ptr));
    const sec = F.samples / 16000;
    postMessage({ type: "filedone", rtf: sec ? (performance.now() - F.start) / 1000 / sec : 0, lang });
  } finally { freeFile(); }
}
onmessage = async ev => {
  const m = ev.data;
  try {
    if (m.type === "init") {
      vad = new Uint8Array(m.vad);
      para = m.para ? new Uint8Array(m.para) : null;
      x = await instantiate(m, "tinyasr");
      postMessage({ type: "ready", threads: H + 1 });
    } else if (m.type === "model") {
      const t = performance.now();
      load(m.file, m.buf);
      postMessage({ type: "loaded", file: m.file, ms: performance.now() - t });
    } else if (m.type === "start") {
      stop();
      M = models[m.file];
      S = newSession(m.lang, m.beam);
    } else if (m.type === "replay") {
      // auto-detect switched the language: the old session is dropped (no events), a new one hears the recording so far
      if (S) { x.tinyasr_session_free(S); S = 0; }
      M = models[m.file];
      S = newSession(m.lang, m.beam);
      const ev = [];
      for (const c of m.chunks) ev.push(...JSON.parse(str(withPcm(c, p => x.tinyasr_session_push(S, p, c.length)))));
      postMessage({ type: "events", reset: true, ev });
      if (m.finish) stop();
    } else if (m.type === "audio") {
      if (S) postMessage({ type: "events", ev: JSON.parse(str(withPcm(m.x, p => x.tinyasr_session_push(S, p, m.x.length)))) });
      postMessage({ type: "audioDone", samples: m.x.length });
    } else if (m.type === "stop") {
      stop(); postMessage({ type: "stopped" });
    } else if (m.type === "fileBegin") {
      startFile(m);
      postMessage({ type: "fileReady" });
    } else if (m.type === "fileChunk") {
      pushFile(m.x);
      postMessage({ type: "fileChunkDone", samples: F.samples });
    } else if (m.type === "fileEnd") {
      endFile();
    } else if (m.type === "file") {
      // Compatibility with the original client and regression tests.
      startFile(m);
      for (let off = 0; off < m.x.length; off += 80000) {
        pushFile(m.x.subarray(off, Math.min(off + 80000, m.x.length)));
      }
      endFile();
    }
  } catch (err) { freeFile(); postMessage({ type: "error", text: String(err && err.stack || err) }); }
};
