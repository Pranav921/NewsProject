// Phone-profile one interaction with Chrome DevTools Protocol (no npm packages).
// Usage (local production server already running, nothing else on the CDP port):
//   node scripts/perf/profile-phone.mjs <load|type|pill|category> [origin] [label]
//   e.g. node scripts/perf/profile-phone.mjs type http://127.0.0.1:3200 r2-type-1
// Emulates 390x844 (DPR 3, mobile) with 4x CPU throttling, like measure-readiness.mjs MOBILE=1.
// Records a devtools-timeline trace plus a V8 CPU profile, writes the raw files to
// .next/performance/round2/<label>.trace.json and .cpuprofile, and prints a compact JSON
// summary (also written to .next/performance/round2/<label>.summary.json):
//   - main-thread self time by phase (script eval/compile, JS execution, GC, HTML parse,
//     style recalc, layout, paint/composite, other) for the whole window and for long tasks;
//   - every long task (>= 50 ms) with its phase split;
//   - top self-time JS functions (chunk, line:col, code snippet) and self time per chunk;
//   - Event Timing entries (input delay / processing / presentation) for trusted input.
// PILL_CHECK=textContent checks visibility with textContent (no forced layout) instead of the
// harness's innerText, to separate the app's cost from the measurement's own layout cost.
// Scenarios: load = cold navigation through hydration (+3 s); type = trusted key events
// for "election" starting ~300 ms after navigation, 150 ms apart; pill = the harness's
// synthetic-article injection, then a timed pill click; category = one category change.
// Analytics, Sentry, AI, auth and newsletter endpoints are blocked; no credentials are sent.
import { spawn } from "node:child_process";
import { mkdirSync, writeFileSync, readFileSync, existsSync, rmSync } from "node:fs";
import path from "node:path";
import os from "node:os";

const scenario = process.argv[2] ?? "load";
const origin = process.argv[3] ?? "http://127.0.0.1:3200";
const label = process.argv[4] ?? `r2-${scenario}`;
const PORT = Number(process.env.CDP_PORT ?? 9322);
const outDir = path.join(process.cwd(), ".next", "performance", "round2");
const chunkDir = path.join(process.cwd(), ".next", "static", "chunks");
mkdirSync(outDir, { recursive: true });
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const profileDir = path.join(os.tmpdir(), `kicker-profile-${label}-${Date.now()}`);
const chrome = spawn(process.env.CHROME_PATH ?? "C:/Program Files/Google/Chrome/Application/chrome.exe", ["--headless=new", "--disable-gpu", "--no-first-run", "--no-default-browser-check", "--window-size=390,844", `--remote-debugging-port=${PORT}`, `--user-data-dir=${profileDir}`, "about:blank"], { windowsHide: true, stdio: "ignore" });

let socket; let nextId = 0; const pending = new Map(); const listeners = [];
let injectSynthetic = false; const synthetic = [];
function cdp(method, params = {}) {
  const id = ++nextId;
  const p = new Promise((resolve, reject) => { const t = setTimeout(() => { pending.delete(id); reject(new Error("CDP timeout " + method)); }, 120000); pending.set(id, { resolve: (v) => { clearTimeout(t); resolve(v); }, reject: (e) => { clearTimeout(t); reject(e); } }); });
  socket.send(JSON.stringify({ id, method, params })); return p;
}
async function evaluate(expression) {
  const r = await cdp("Runtime.evaluate", { expression, returnByValue: true, awaitPromise: true });
  if (r.exceptionDetails) throw new Error("eval failed: " + JSON.stringify(r.exceptionDetails).slice(0, 300));
  return r.result.value;
}
async function until(fn, name, timeout = 90000) { const end = Date.now() + timeout; while (Date.now() < end) { try { const v = await fn(); if (v) return v; } catch {} await wait(100); } throw new Error("Timed out: " + name); }
const onEvent = (method) => new Promise((r) => listeners.push({ method, r }));

const CATEGORIES = ["-*", "devtools.timeline", "disabled-by-default-devtools.timeline", "disabled-by-default-devtools.timeline.frame", "v8.execute", "v8", "blink.user_timing", "loading", "latencyInfo", "toplevel", "blink.console", ...(process.env.TRACE_INVALIDATIONS === "1" ? ["disabled-by-default-devtools.timeline.invalidationTracking"] : []), ...(process.env.TRACE_EXTRA ? process.env.TRACE_EXTRA.split(",") : [])].join(",");
async function startRecording() {
  await cdp("Profiler.enable"); await cdp("Profiler.setSamplingInterval", { interval: 250 });
  await cdp("Tracing.start", { categories: CATEGORIES, transferMode: "ReturnAsStream", options: "" });
  await cdp("Profiler.start");
}
async function stopRecording() {
  const { profile } = await cdp("Profiler.stop");
  const done = onEvent("Tracing.tracingComplete");
  await cdp("Tracing.end");
  const { stream } = await done;
  let data = ""; for (;;) { const r = await cdp("IO.read", { handle: stream, size: 4 << 20 }); data += r.base64Encoded ? Buffer.from(r.data, "base64").toString("utf8") : r.data; if (r.eof) break; }
  await cdp("IO.close", { handle: stream });
  const parsed = JSON.parse(data); const events = Array.isArray(parsed) ? parsed : parsed.traceEvents;
  writeFileSync(path.join(outDir, `${label}.trace.json`), JSON.stringify({ traceEvents: events }));
  writeFileSync(path.join(outDir, `${label}.cpuprofile`), JSON.stringify(profile));
  return { events, profile };
}

// ---------- analysis ----------
const PHASE = (name) => {
  if (/^(v8\.compile|v8\.compileModule|V8\.CompileCode|v8\.produceCache|v8\.deserializeOnBackground|CompileScript|V8\.ScriptCompiler|v8\.parseOnBackground)/.test(name)) return "compile";
  if (name === "EvaluateScript" || name === "v8.evaluateModule") return "scriptEval";
  if (/GC|GCEvent|V8\.GC/.test(name)) return "gc";
  if (["FunctionCall", "TimerFire", "EventDispatch", "FireAnimationFrame", "RunMicrotasks", "v8.run", "V8.Execute", "v8.callFunction", "FireIdleCallback", "XHRReadyStateChange", "XHRLoad"].includes(name) || /^v8\./.test(name)) return "jsExecution";
  if (name === "ParseHTML") return "htmlParse";
  if (["UpdateLayoutTree", "ParseAuthorStyleSheet", "RecalculateStyles", "ScheduleStyleRecalculation"].includes(name)) return "style";
  if (["Layout", "UpdateLayout", "IntersectionObserverController::computeIntersections"].includes(name)) return "layout";
  if (["PrePaint", "Paint", "Layerize", "Commit", "UpdateLayer", "UpdateLayerTree", "CompositeLayers", "PaintImage", "Decode Image", "Decode LazyPixelRef", "ImageDecodeTask", "RasterTask"].includes(name)) return "paintComposite";
  if (name === "HitTest") return "hitTest";
  return null;
};
function analyzeTrace(events, profile, windowStart) {
  const threads = new Map();
  for (const e of events) if (e.ph === "M" && e.name === "thread_name") threads.set(`${e.pid}:${e.tid}`, e.args.name);
  const score = new Map();
  for (const e of events) { const k = `${e.pid}:${e.tid}`; if (threads.get(k) === "CrRendererMain" && (e.name === "ParseHTML" || e.name === "EvaluateScript" || e.name === "FunctionCall")) score.set(k, (score.get(k) ?? 0) + (e.dur ?? 0)); }
  const main = [...score.entries()].sort((a, b) => b[1] - a[1])[0]?.[0];
  const mainEvents = events.filter((e) => `${e.pid}:${e.tid}` === main && e.ph === "X" && typeof e.dur === "number").sort((a, b) => a.ts - b.ts || b.dur - a.dur);
  const t0 = windowStart ?? mainEvents[0]?.ts ?? 0;
  // Self time per event with a stack (complete events nest on one thread).
  const stack = []; const selfOf = new Map();
  for (const e of mainEvents) {
    while (stack.length && stack.at(-1).ts + stack.at(-1).dur <= e.ts) stack.pop();
    if (stack.length) selfOf.set(stack.at(-1), (selfOf.get(stack.at(-1)) ?? stack.at(-1).dur) - e.dur);
    if (!selfOf.has(e)) selfOf.set(e, e.dur);
    stack.push(e);
  }
  const tasks = mainEvents.filter((e) => e.name === "RunTask" || e.name === "ThreadControllerImpl::RunTask");
  const topTasks = []; let lastEnd = -1;
  for (const t of tasks) if (t.ts >= lastEnd) { topTasks.push(t); lastEnd = t.ts + t.dur; }
  const phaseSplit = (from, to) => {
    const acc = { compile: 0, scriptEval: 0, jsExecution: 0, gc: 0, htmlParse: 0, style: 0, layout: 0, paintComposite: 0, hitTest: 0, other: 0 };
    for (const e of mainEvents) {
      if (e.ts < from || e.ts >= to) continue;
      const s = selfOf.get(e) ?? 0; if (s <= 0) continue;
      const p = PHASE(e.name); if (p) acc[p] += s; else if (e.name === "RunTask" || e.name === "ThreadControllerImpl::RunTask") acc.other += s;
    }
    for (const k in acc) acc[k] = Math.round(acc[k] / 1000);
    return acc;
  };
  const long = topTasks.filter((t) => t.dur >= 50000).map((t) => ({ startMs: Math.round((t.ts - t0) / 1000), durMs: Math.round(t.dur / 1000), phases: phaseSplit(t.ts, t.ts + t.dur) }));
  const windowEnd = Math.max(...mainEvents.map((e) => e.ts + e.dur));
  const userTiming = events.filter((e) => e.cat?.includes("blink.user_timing") && (e.ph === "R" || e.ph === "I" || e.ph === "n" || e.ph === "b")).map((e) => ({ name: e.name, atMs: Math.round((e.ts - t0) / 1000) })).filter((m) => /^kicker-/.test(m.name));
  const navStart = events.find((e) => e.name === "navigationStart" && `${e.pid}:${e.tid}` === main);
  // ---- CPU profile: self time per function and per chunk
  const nodes = new Map(profile.nodes.map((n) => [n.id, n]));
  const parent = new Map(); for (const n of profile.nodes) for (const c of n.children ?? []) parent.set(c, n.id);
  const self = new Map(); let t = profile.startTime;
  for (let i = 0; i < profile.samples.length; i++) { t += profile.timeDeltas[i]; const dt = (profile.timeDeltas[i + 1] ?? 0); self.set(profile.samples[i], (self.get(profile.samples[i]) ?? 0) + dt); }
  const byFn = new Map(); const byChunk = new Map(); let totalJs = 0;
  for (const [id, us] of self) {
    const cf = nodes.get(id).callFrame; if (["(idle)", "(program)", "(root)"].includes(cf.functionName)) continue;
    const chunk = cf.url ? cf.url.split("/").pop() : cf.functionName.startsWith("(") ? cf.functionName : "(native)";
    const key = `${cf.functionName || "(anonymous)"}|${chunk}|${cf.lineNumber}:${cf.columnNumber}`;
    byFn.set(key, (byFn.get(key) ?? 0) + us); byChunk.set(chunk, (byChunk.get(chunk) ?? 0) + us); totalJs += us;
  }
  const snippet = (chunk, line, col) => { const f = path.join(chunkDir, chunk); if (!existsSync(f)) return null; const lines = readFileSync(f, "utf8").split("\n"); const l = lines[line] ?? ""; return l.slice(Math.max(0, col - 10), col + 110); };
  const topFunctions = [...byFn.entries()].sort((a, b) => b[1] - a[1]).slice(0, 25).map(([k, us]) => { const [fn, chunk, lc] = k.split("|"); const [line, col] = lc.split(":").map(Number); return { fn, chunk, line, col, selfMs: Math.round(us / 1000), snippet: snippet(chunk, line, col) }; });
  const chunks = [...byChunk.entries()].sort((a, b) => b[1] - a[1]).slice(0, 15).map(([c, us]) => ({ chunk: c, selfMs: Math.round(us / 1000) }));
  return {
    window: { durMs: Math.round((windowEnd - t0) / 1000), navStartMs: navStart ? Math.round((navStart.ts - t0) / 1000) : null },
    phasesWholeWindow: phaseSplit(t0, windowEnd),
    longTasks: { count: long.length, totalMs: long.reduce((a, l) => a + l.durMs, 0), longestMs: Math.max(0, ...long.map((l) => l.durMs)), phasesInLongTasks: long.reduce((acc, l) => { for (const k in l.phases) acc[k] = (acc[k] ?? 0) + l.phases[k]; return acc; }, {}), list: long.slice(0, 40) },
    userTiming,
    cpuProfile: { totalJsSelfMs: Math.round(totalJs / 1000), chunks, topFunctions },
  };
}

// ---------- scenarios ----------
const report = { scenario, label, origin, at: new Date().toISOString(), profile: "390x844 DPR3 mobile, CPU 4x" };
try {
  const target = await until(async () => (await (await fetch(`http://127.0.0.1:${PORT}/json/list`)).json()).find((t) => t.type === "page"), "chrome");
  socket = new WebSocket(target.webSocketDebuggerUrl);
  await new Promise((res, rej) => { socket.onopen = res; socket.onerror = rej; });
  socket.onmessage = async ({ data }) => {
    const m = JSON.parse(data);
    if (m.id && pending.has(m.id)) { const q = pending.get(m.id); pending.delete(m.id); m.error ? q.reject(new Error(m.error.message)) : q.resolve(m.result); return; }
    for (let i = listeners.length - 1; i >= 0; i--) if (listeners[i].method === m.method) { listeners[i].r(m.params); listeners.splice(i, 1); }
    if (m.method === "Fetch.requestPaused") {
      const { requestId, request, responseStatusCode, responseHeaders } = m.params;
      try {
        if (injectSynthetic && request.url.includes("/api/news") && responseStatusCode === 200) {
          const b = await cdp("Fetch.getResponseBody", { requestId });
          const json = JSON.parse(b.base64Encoded ? Buffer.from(b.body, "base64").toString("utf8") : b.body);
          json.articles = [...synthetic, ...json.articles];
          await cdp("Fetch.fulfillRequest", { requestId, responseCode: 200, responseHeaders: responseHeaders.filter((h) => !/content-(length|encoding)/i.test(h.name)), body: Buffer.from(JSON.stringify(json)).toString("base64") });
        } else await cdp("Fetch.continueRequest", { requestId });
      } catch { try { await cdp("Fetch.continueRequest", { requestId }); } catch {} }
    }
  };
  await cdp("Runtime.enable"); await cdp("Page.enable"); await cdp("Network.enable");
  await cdp("Network.setBlockedURLs", { urls: ["*plausible.io*", "*googletagmanager.com*", "*google-analytics.com*", "*posthog.com*", "*sentry.io*", "*/monitoring*", "*/api/ai/*", "*/api/send-newsletter*", "*/api/auth/*"] });
  await cdp("Emulation.setDeviceMetricsOverride", { width: 390, height: 844, deviceScaleFactor: 3, mobile: true });
  await cdp("Emulation.setTouchEmulationEnabled", { enabled: true, maxTouchPoints: 5 });
  await cdp("Emulation.setCPUThrottlingRate", { rate: 4 });
  // In-page probes: Event Timing, long tasks, and a mark when React has hydrated the search box.
  await cdp("Page.addScriptToEvaluateOnNewDocument", { source: `
    window.__ev=[]; window.__lt=[];
    new PerformanceObserver(l=>window.__ev.push(...l.getEntries().filter(e=>e.interactionId).map(e=>({id:e.interactionId,name:e.name,start:Math.round(e.startTime),inputDelay:Math.round(e.processingStart-e.startTime),processing:Math.round(e.processingEnd-e.processingStart),presentation:Math.round(e.startTime+e.duration-e.processingEnd),duration:e.duration})))).observe({type:'event',buffered:true,durationThreshold:16});
    new PerformanceObserver(l=>window.__lt.push(...l.getEntries().map(e=>({start:Math.round(e.startTime),dur:Math.round(e.duration)})))).observe({type:'longtask',buffered:true});
    (function poll(){ const el=document.getElementById('article-search'); if(el && !window.__hydratedAt) window.__preVal=el.value; if(el && Object.keys(el).some(k=>k.startsWith('__reactProps'))){ performance.mark('kicker-hydrated'); window.__hydratedAt=performance.now(); return; } setTimeout(poll,10); })();
    ${process.env.EXTRA_CSS ? `(function(){ const s=document.createElement('style'); s.textContent=${JSON.stringify(process.env.EXTRA_CSS)}; new MutationObserver((m,o)=>{ if(document.head){ document.head.appendChild(s); o.disconnect(); } }).observe(document,{childList:true,subtree:true}); })();` : ""}
  ` });
  // A/B experiments only (EXTRA_CSS env): CSS appended to <head> as soon as it exists.
  if (process.env.EXTRA_CSS) report.extraCss = process.env.EXTRA_CSS;

  if (scenario === "load" || scenario === "type") {
    let box = null;
    if (scenario === "type") {
      // Warm-up visit to learn where the search box is (layout is stable at 390 px), then a fresh navigation.
      await cdp("Page.navigate", { url: origin + "/" });
      await until(() => evaluate("document.readyState==='complete' && !!window.__hydratedAt"), "warm-up");
      box = await evaluate("(()=>{const r=document.getElementById('article-search').getBoundingClientRect();return{x:r.x+r.width/2,y:r.y+r.height/2,top:r.top}})()");
      await cdp("Page.navigate", { url: "about:blank" }); await wait(500);
      report.searchBox = box;
    }
    await startRecording();
    const navAt = Date.now();
    await cdp("Page.navigate", { url: origin + "/" });
    if (scenario === "type") {
      await wait(Math.max(0, 300 - (Date.now() - navAt)));
      if (process.env.FOCUS_WHEN_LAID_OUT === "1") {
        // Variant: focus the box as soon as it has a layout box (Runtime.evaluate runs between
        // main-thread tasks), so the keys land in the input while hydration is under way.
        report.focus = await until(() => evaluate("(()=>{const el=document.getElementById('article-search'); const r=el&&el.getBoundingClientRect(); if(r&&r.width>0){el.focus(); return {atMs:Math.round(performance.now()), hydrated:!!window.__hydratedAt, active:document.activeElement===el};} return null})()"), "search box laid out", 60000);
      } else {
        // Trusted tap on the input (queued behind whatever the main thread is doing), then keys.
        // Note: a tap before the first layout can miss the input; check preHydrationSearchValue.
        await cdp("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x: box.x, y: box.y }] });
        await cdp("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
      }
      report.keySentAtMs = [];
      for (const ch of "election") {
        report.keySentAtMs.push(Date.now() - navAt);
        await cdp("Input.dispatchKeyEvent", { type: "keyDown", text: ch, key: ch, unmodifiedText: ch });
        await cdp("Input.dispatchKeyEvent", { type: "keyUp", key: ch });
        await wait(150);
      }
    }
    await until(() => evaluate("document.readyState==='complete' && !!window.__hydratedAt"), "hydrated");
    await wait(3000);
    const { events, profile } = await stopRecording();
    report.page = await evaluate(`(()=>{const n=performance.getEntriesByType('navigation')[0];return{ttfbMs:Math.round(n.responseStart),responseEndMs:Math.round(n.responseEnd),dclMs:Math.round(n.domContentLoadedEventEnd),loadMs:Math.round(n.loadEventEnd),hydratedAtMs:Math.round(window.__hydratedAt),domNodes:document.querySelectorAll('*').length,longTasks:window.__lt,searchValue:document.getElementById('article-search').value,preHydrationSearchValue:window.__preVal,articles:document.querySelectorAll('article').length,visibleArticles:[...document.querySelectorAll('article')].filter(a=>a.getClientRects().length).length,firstTitle:document.querySelector('article h2, article h3')?.textContent?.slice(0,80)}})()`);
    report.eventTiming = await evaluate("window.__ev");
    report.analysis = analyzeTrace(events, profile);
  } else {
    await cdp("Page.navigate", { url: origin + "/" });
    await until(() => evaluate("document.readyState==='complete' && !!window.__hydratedAt"), "hydrated");
    await wait(3000);
    if (scenario === "pill") {
      const now = Date.now();
      for (let i = 1; i <= 3; i++) synthetic.push({ title: `Readiness synthetic story ${i} ${now}`, link: `https://example.com/readiness-synthetic-${now}-${i}`, source: "BBC News", summary: "Synthetic measurement article injected by the readiness harness.", publishedAt: new Date(now + 60000 - i * 1000).toISOString(), imageUrl: null, category: "general" });
      await cdp("Fetch.enable", { patterns: [{ urlPattern: "*/api/news*", requestStage: "Response" }] });
      injectSynthetic = true;
      const loadedAt = await evaluate("performance.now()");
      await wait(Math.max(0, 45000 - (loadedAt - await evaluate("window.__hydratedAt")))); // the poll skips checks within 30 s of mount; the mount effect runs well after the hydration mark
      await evaluate("document.dispatchEvent(new Event('visibilitychange'))");
      await until(() => evaluate("!!document.querySelector('[aria-label^=\"Refresh to show\"]')"), "pill", 60000);
      await wait(2000);
      await startRecording();
      report.clickToVisible = await evaluate(`(async () => {
        const want = ${JSON.stringify(synthetic[0].title)};
        performance.mark('kicker-click');
        const t0 = performance.now();
        Array.from(document.querySelectorAll('[aria-label^="Refresh to show"]')).find(b => b.offsetParent !== null).click();
        const syncMs = performance.now() - t0;
        await new Promise(r => { const tick = () => { if (${process.env.PILL_CHECK === "textContent" ? "document.body.textContent.includes(want)" : "document.body.innerText.includes(want)"} || performance.now() - t0 > 30000) r(); else requestAnimationFrame(tick); }; tick(); });
        performance.mark('kicker-visible');
        await new Promise(r => requestAnimationFrame(() => setTimeout(r, 0)));
        return { ms: Math.round(performance.now() - t0), syncClickHandlerMs: Math.round(syncMs), visible: document.body.innerText.includes(want) };
      })()`);
      await wait(1500);
      injectSynthetic = false; await cdp("Fetch.disable");
    } else if (scenario === "category") {
      await startRecording();
      report.categoryChange = await evaluate(`(async () => {
        performance.mark('kicker-change');
        const t0 = performance.now(); const el = document.getElementById('category-filter'); el.value = 'technology'; el.dispatchEvent(new Event('change',{bubbles:true}));
        const syncMs = performance.now() - t0;
        await new Promise(r => requestAnimationFrame(() => setTimeout(r, 0)));
        const firstFrameMs = performance.now() - t0;
        // The list itself uses deferred values: wait until the first card is a technology story or 5 s pass.
        await new Promise(r => setTimeout(r, 1500));
        performance.mark('kicker-settled');
        return { syncMs: Math.round(syncMs), toNextFrameMs: Math.round(firstFrameMs), articles: document.querySelectorAll('article').length };
      })()`);
      await wait(1000);
    }
    const { events, profile } = await stopRecording();
    report.analysis = analyzeTrace(events, profile);
    report.domNodes = await evaluate("document.querySelectorAll('*').length");
  }
} catch (e) {
  report.error = String(e?.stack ?? e).slice(0, 1500);
  console.error(report.error);
} finally {
  try { socket?.close(); } catch {}
  chrome.kill();
  await wait(800);
  try { rmSync(profileDir, { recursive: true, force: true }); } catch {}
  writeFileSync(path.join(outDir, `${label}.summary.json`), JSON.stringify(report, null, 2));
  console.log(JSON.stringify(report, null, 1).slice(0, 200000));
}
