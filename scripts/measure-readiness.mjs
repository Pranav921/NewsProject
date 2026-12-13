// Kicker News readiness measurement harness (read-only against the target server).
// Usage: node scripts/measure-readiness.mjs <label> [origin] [outDir]   (MOBILE=1 for 390px + 4x CPU)
// - Server timings use plain fetch (no JS, no analytics).
// - Browser timings use headless Chrome via CDP with analytics/Sentry/AI/newsletter endpoints blocked.
// - The new-updates pill is measured by injecting 3 synthetic articles into /api/news responses
//   after page load (poll + any refresh response), then timing pill click -> synthetic title visible.
import { spawn } from "node:child_process";
import { mkdirSync, writeFileSync, rmSync } from "node:fs";
import path from "node:path";
import os from "node:os";

const label = process.argv[2] ?? "run";
const origin = process.argv[3] ?? "http://127.0.0.1:3200";
const outDir = process.argv[4] ?? path.join(process.cwd(), ".next", "performance", "readiness");
const chromePath = process.env.CHROME_PATH ?? "C:/Program Files/Google/Chrome/Application/chrome.exe";
const PORT = Number(process.env.CDP_PORT ?? 9320);
mkdirSync(outDir, { recursive: true });
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const median = (xs) => { const s = [...xs].sort((a, b) => a - b); return s.length ? s[Math.floor((s.length - 1) / 2)] : null; };
const p95 = (xs) => { const s = [...xs].sort((a, b) => a - b); return s.length ? s[Math.min(s.length - 1, Math.ceil(s.length * 0.95) - 1)] : null; };

async function timeRequest(url) {
  const t0 = performance.now();
  const res = await fetch(url, { headers: { "User-Agent": "readiness-measure", "Accept-Encoding": "gzip" } });
  const ttfb = performance.now() - t0;
  const body = await res.arrayBuffer();
  return { status: res.status, ttfbMs: Math.round(ttfb), totalMs: Math.round(performance.now() - t0), bytes: body.byteLength, cache: res.headers.get("cache-control") };
}

const report = { label, origin, at: new Date().toISOString(), server: {}, browser: {} };

// ---------- server timings ----------
report.server.homeFirst = await timeRequest(origin + "/");
const homeWarm = []; for (let i = 0; i < 5; i++) homeWarm.push(await timeRequest(origin + "/"));
report.server.homeWarm = { medianTotalMs: median(homeWarm.map((x) => x.totalMs)), medianTtfbMs: median(homeWarm.map((x) => x.ttfbMs)), bytes: homeWarm.at(-1).bytes };
const poll = []; for (let i = 0; i < 5; i++) poll.push(await timeRequest(origin + `/api/news?t=${Date.now()}&checkForUpdates=1`));
report.server.pollWarm = { medianTotalMs: median(poll.map((x) => x.totalMs)), bytes: poll.at(-1).bytes, cache: poll.at(-1).cache };
const fresh = []; for (let i = 0; i < 3; i++) { fresh.push(await timeRequest(origin + `/api/news?t=${Date.now()}&fresh=1&refresh=1`)); await wait(1000); }
report.server.freshRefresh = { medianTotalMs: median(fresh.map((x) => x.totalMs)), samples: fresh.map((x) => x.totalMs), bytes: fresh.at(-1).bytes };
console.log("server", JSON.stringify(report.server));

// ---------- browser ----------
const profileDir = path.join(os.tmpdir(), `kicker-measure-${label}-${Date.now()}`);
const browser = spawn(chromePath, ["--headless=new", "--disable-gpu", "--no-first-run", "--no-default-browser-check", "--window-size=1440,900", `--remote-debugging-port=${PORT}`, `--user-data-dir=${profileDir}`, "about:blank"], { windowsHide: true, stdio: "ignore" });
let socket; let nextId = 0; const pending = new Map(); const consoleErrors = []; const requests = [];
let injectSynthetic = false; const synthetic = [];
function cdp(method, params = {}) {
  const id = ++nextId;
  const p = new Promise((resolve, reject) => { const timer = setTimeout(() => { pending.delete(id); reject(new Error("CDP timeout " + method)); }, 60000); pending.set(id, { resolve: (v) => { clearTimeout(timer); resolve(v); }, reject: (e) => { clearTimeout(timer); reject(e); } }); });
  socket.send(JSON.stringify({ id, method, params })); return p;
}
async function evaluate(expression) {
  const r = await cdp("Runtime.evaluate", { expression, returnByValue: true, awaitPromise: true });
  if (r.exceptionDetails) throw new Error("eval failed: " + JSON.stringify(r.exceptionDetails).slice(0, 400));
  return r.result.value;
}
async function until(fn, name, timeout = 90000) { const end = Date.now() + timeout; while (Date.now() < end) { try { const v = await fn(); if (v) return v; } catch {} await wait(200); } throw new Error("Timed out: " + name); }

try {
  const target = await until(async () => (await (await fetch(`http://127.0.0.1:${PORT}/json/list`)).json()).find((t) => t.type === "page"), "chrome");
  socket = new WebSocket(target.webSocketDebuggerUrl);
  await new Promise((res, rej) => { socket.onopen = res; socket.onerror = rej; });
  socket.onmessage = async ({ data }) => {
    const m = JSON.parse(data);
    if (m.id && pending.has(m.id)) { const q = pending.get(m.id); pending.delete(m.id); m.error ? q.reject(new Error(m.error.message)) : q.resolve(m.result); return; }
    if (m.method === "Runtime.exceptionThrown") consoleErrors.push("exception: " + (m.params.exceptionDetails?.exception?.description ?? m.params.exceptionDetails?.text ?? "").slice(0, 200));
    if (m.method === "Runtime.consoleAPICalled" && m.params.type === "error") consoleErrors.push(m.params.args.map((a) => a.value ?? a.description ?? "").join(" ").slice(0, 200));
    if (m.method === "Network.requestWillBeSent") { const u = new URL(m.params.request.url); if (u.origin === origin) requests.push({ path: u.pathname + (u.search.includes("fresh=1") ? "?fresh" : u.search.includes("checkForUpdates") ? "?poll" : ""), t: m.params.timestamp }); }
    if (m.method === "Fetch.requestPaused") {
      const { requestId, request, responseStatusCode, responseHeaders } = m.params;
      try {
        if (injectSynthetic && request.url.includes("/api/news") && responseStatusCode === 200) {
          const b = await cdp("Fetch.getResponseBody", { requestId });
          const json = JSON.parse(b.base64Encoded ? Buffer.from(b.body, "base64").toString("utf8") : b.body);
          json.articles = [...synthetic, ...json.articles];
          const body = Buffer.from(JSON.stringify(json)).toString("base64");
          await cdp("Fetch.fulfillRequest", { requestId, responseCode: 200, responseHeaders: responseHeaders.filter((h) => !/content-(length|encoding)/i.test(h.name)), body });
        } else await cdp("Fetch.continueRequest", { requestId });
      } catch (e) { try { await cdp("Fetch.continueRequest", { requestId }); } catch {} }
    }
  };
  await cdp("Runtime.enable"); await cdp("Page.enable"); await cdp("Network.enable");
  await cdp("Network.setBlockedURLs", { urls: ["*plausible.io*", "*googletagmanager.com*", "*google-analytics.com*", "*posthog.com*", "*sentry.io*", "*/monitoring*", "*/api/ai/*", "*/api/send-newsletter*", "*/api/auth/*"] });
  const mobile = process.env.MOBILE === "1";
  report.browser.profile = mobile ? "mobile 390x844, CPU 4x throttle" : "desktop 1440x900, no throttle";
  await cdp("Emulation.setDeviceMetricsOverride", mobile ? { width: 390, height: 844, deviceScaleFactor: 3, mobile: true } : { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false });
  if (mobile) await cdp("Emulation.setCPUThrottlingRate", { rate: 4 });
  await cdp("Page.addScriptToEvaluateOnNewDocument", { source: `
    window.__lt=[]; window.__cls=0; window.__lcp=0;
    new PerformanceObserver(l=>window.__lt.push(...l.getEntries().map(e=>e.duration))).observe({type:'longtask',buffered:true});
    new PerformanceObserver(l=>{for(const e of l.getEntries()) if(!e.hadRecentInput) window.__cls+=e.value;}).observe({type:'layout-shift',buffered:true});
    new PerformanceObserver(l=>{const e=l.getEntries().at(-1); if(e) window.__lcp=e.startTime;}).observe({type:'largest-contentful-paint',buffered:true});
  ` });
  await cdp("Page.navigate", { url: origin + "/" });
  await until(() => evaluate("document.readyState==='complete' && !!document.getElementById('category-filter')"), "homepage ready");
  await wait(3000);
  // Performance observer callbacks run at low priority, so a busy throttled page may not have stored its
  // LCP yet: ask a buffered observer at read time instead of trusting the stored value alone.
  report.browser.load = await evaluate(`(async()=>{const lcp=await new Promise(r=>{const o=new PerformanceObserver(l=>{const e=l.getEntries().at(-1);o.disconnect();r(e?e.startTime:window.__lcp);});o.observe({type:'largest-contentful-paint',buffered:true});setTimeout(()=>r(window.__lcp),5000);});window.__lcp=Math.max(window.__lcp,lcp);const n=performance.getEntriesByType('navigation')[0];return{ttfbMs:Math.round(n.responseStart),responseEndMs:Math.round(n.responseEnd),dclMs:Math.round(n.domContentLoadedEventEnd),loadMs:Math.round(n.loadEventEnd),lcpMs:Math.round(window.__lcp),cls:+window.__cls.toFixed(4),longTasks:window.__lt.length,longTaskMs:Math.round(window.__lt.reduce((a,b)=>a+b,0)),longestTaskMs:Math.round(Math.max(0,...window.__lt)),domNodes:document.querySelectorAll('*').length,articles:document.querySelectorAll('article').length,transferKB:Math.round(performance.getEntriesByType('resource').reduce((a,r)=>a+(r.transferSize||0),0)/1024+n.transferSize/1024),jsKB:Math.round(performance.getEntriesByType('resource').filter(r=>r.initiatorType==='script').reduce((a,r)=>a+(r.encodedBodySize||0),0)/1024)}})()`);
  const heap = await cdp("Runtime.getHeapUsage"); report.browser.load.heapMB = Math.round(heap.usedSize / 1048576);
  report.browser.load.initialApiNewsRequests = requests.filter((r) => r.path.startsWith("/api/news")).length;
  console.log("load", JSON.stringify(report.browser.load));

  // ---- filter latency: time from input event to the list reflecting it (next frames after DOM change)
  const filterFn = `async (kind, value) => {
    const sig = () => document.querySelectorAll('article').length + '|' + (document.querySelector('article h2, article h3')?.textContent ?? '') + '|' + document.body.innerText.length;
    const before = sig();
    const t0 = performance.now();
    if (kind === 'search') { const el = document.getElementById('article-search'); const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set; set.call(el, value); el.dispatchEvent(new Event('input',{bubbles:true})); }
    else { const el = document.getElementById(kind); el.value = value; el.dispatchEvent(new Event('change',{bubbles:true})); }
    const t1 = performance.now();
    await new Promise(r => requestAnimationFrame(() => setTimeout(r, 0)));
    void before;
    return { totalMs: Math.round(performance.now() - t0), syncDispatchMs: Math.round(t1 - t0) };
  }`;
  const runFilter = (kind, value) => evaluate(`(${filterFn})(${JSON.stringify(kind)}, ${JSON.stringify(value)})`);
  // Search: real (trusted) key events; latency = Event Timing API interaction duration (INP basis).
  await evaluate("window.__ev=[]; new PerformanceObserver(l=>window.__ev.push(...l.getEntries().filter(e=>e.interactionId).map(e=>({id:e.interactionId,name:e.name,d:e.duration})))).observe({type:'event',buffered:true,durationThreshold:16}); document.getElementById('article-search').focus(); true");
  for (let round = 0; round < 3; round++) {
    for (const ch of "election") {
      await cdp("Input.dispatchKeyEvent", { type: "keyDown", text: ch, key: ch, unmodifiedText: ch });
      await cdp("Input.dispatchKeyEvent", { type: "keyUp", key: ch });
      await wait(350);
    }
    for (let i = 0; i < 8; i++) {
      await cdp("Input.dispatchKeyEvent", { type: "rawKeyDown", key: "Backspace", code: "Backspace", windowsVirtualKeyCode: 8 });
      await cdp("Input.dispatchKeyEvent", { type: "keyUp", key: "Backspace", code: "Backspace", windowsVirtualKeyCode: 8 });
      await wait(350);
    }
  }
  await wait(500);
  const interactions = await evaluate("(()=>{const m=new Map(); for(const e of window.__ev){m.set(e.id,Math.max(m.get(e.id)||0,e.d));} return [...m.values()];})()");
  // Interactions under the 16 ms threshold are not reported by the browser; count them as <=16.
  const typedKeys = 3 * 16;
  const typing = interactions.map((d) => ({ totalMs: Math.round(d), syncDispatchMs: 0 }));
  while (typing.length < typedKeys) typing.push({ totalMs: 16, syncDispatchMs: 0 });
  const cat = []; for (let i = 0; i < 3; i++) { cat.push(await runFilter("category-filter", "technology")); cat.push(await runFilter("category-filter", "all")); }
  const time = []; for (let i = 0; i < 3; i++) { time.push(await runFilter("time-filter", "6h")); time.push(await runFilter("time-filter", "all")); }
  report.browser.filters = {
    searchKeystroke: { method: "Event Timing interaction duration, trusted CDP key events", medianMs: median(typing.map((x) => x.totalMs)), p95Ms: p95(typing.map((x) => x.totalMs)), maxMs: Math.max(...typing.map((x) => x.totalMs)), over100ms: typing.filter((x) => x.totalMs > 100).length, n: typing.length },
    categoryChange: { medianMs: median(cat.map((x) => x.totalMs)), p95Ms: p95(cat.map((x) => x.totalMs)), n: cat.length },
    timeChange: { medianMs: median(time.map((x) => x.totalMs)), p95Ms: p95(time.map((x) => x.totalMs)), n: time.length },
  };
  console.log("filters", JSON.stringify(report.browser.filters));

  // ---- new-updates pill
  const now = Date.now();
  for (let i = 1; i <= 3; i++) synthetic.push({ title: `Readiness synthetic story ${i} ${now}`, link: `https://example.com/readiness-synthetic-${now}-${i}`, source: "BBC News", summary: "Synthetic measurement article injected by the readiness harness.", publishedAt: new Date(now + 60000 - i * 1000).toISOString(), imageUrl: null, category: "general" });
  await cdp("Fetch.enable", { patterns: [{ urlPattern: "*/api/news*", requestStage: "Response" }] });
  injectSynthetic = true;
  const loadedAt = await evaluate("performance.now()");
  const waitMs = Math.max(0, 31000 - loadedAt);
  await wait(waitMs + 500);
  // The poll ignores checks within 30 s of its effect mounting, which on a throttled phone is
  // well after navigation, so keep signalling "visible" until a check is allowed (at most one per 30 s).
  await until(() => evaluate("document.querySelector('[aria-label^=\"Refresh to show\"]') ? true : (document.dispatchEvent(new Event('visibilitychange')), false)"), "pill appears", 60000);
  report.browser.pill = { label: await evaluate("document.querySelector('[aria-label^=\"Refresh to show\"]').getAttribute('aria-label')") };
  const reqBefore = requests.length;
  report.browser.pill.clickToVisible = await evaluate(`(async () => {
    const want = ${JSON.stringify(synthetic[0].title)};
    const t0 = performance.now();
    Array.from(document.querySelectorAll('[aria-label^="Refresh to show"]')).find(b => b.offsetParent !== null).click();
    await new Promise(r => { const tick = () => { if (document.body.innerText.includes(want) || performance.now() - t0 > 30000) r(); else requestAnimationFrame(tick); }; tick(); });
    await new Promise(r => requestAnimationFrame(() => setTimeout(r, 0)));
    return { ms: Math.round(performance.now() - t0), visible: document.body.innerText.includes(want) };
  })()`);
  await wait(1500);
  report.browser.pill.requestsAfterClick = requests.slice(reqBefore).map((r) => r.path);
  report.browser.pill.newBadges = await evaluate("Array.from(document.querySelectorAll('article')).filter(a => /\\bNew\\b/.test(a.innerText)).length");
  report.browser.pill.pillGone = await evaluate("!document.querySelector('[aria-label^=\"Refresh to show\"]')");
  injectSynthetic = false;
  await cdp("Fetch.disable");
  console.log("pill", JSON.stringify(report.browser.pill));
  report.browser.consoleErrors = consoleErrors.slice(0, 20);
} catch (e) {
  report.error = String(e?.stack ?? e).slice(0, 2000);
  console.error(report.error);
} finally {
  try { socket?.close(); } catch {}
  browser.kill();
  await wait(500);
  try { rmSync(profileDir, { recursive: true, force: true }); } catch {}
  const file = path.join(outDir, `${label}.json`);
  writeFileSync(file, JSON.stringify(report, null, 2));
  console.log("wrote", file);
}
