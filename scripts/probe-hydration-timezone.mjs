// Read-only probe: load a page in headless Chrome with a browser timezone override and
// report hydration/console errors. Analytics, Sentry, AI and auth endpoints are blocked.
import { spawn } from "node:child_process";
import os from "node:os"; import path from "node:path"; import { rmSync } from "node:fs";
const url = process.argv[2]; const tz = process.argv[3] ?? "America/New_York"; const PORT = 9330;
const dir = path.join(os.tmpdir(), "kicker-tz-" + Date.now());
const chrome = spawn("C:/Program Files/Google/Chrome/Application/chrome.exe", ["--headless=new", "--disable-gpu", "--no-first-run", `--remote-debugging-port=${PORT}`, `--user-data-dir=${dir}`, "about:blank"], { stdio: "ignore" });
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
let ws, id = 0; const pend = new Map(); const errors = [];
const cdp = (method, params = {}) => new Promise((res, rej) => { const i = ++id; pend.set(i, { res, rej }); ws.send(JSON.stringify({ id: i, method, params })); });
try {
  let t; for (let i = 0; i < 50 && !t; i++) { try { t = (await (await fetch(`http://127.0.0.1:${PORT}/json/list`)).json()).find((x) => x.type === "page"); } catch {} await wait(200); }
  ws = new WebSocket(t.webSocketDebuggerUrl); await new Promise((r) => (ws.onopen = r));
  ws.onmessage = ({ data }) => { const m = JSON.parse(data); if (m.id && pend.has(m.id)) { pend.get(m.id).res(m.result); pend.delete(m.id); return; }
    if (m.method === "Runtime.exceptionThrown") errors.push("exception: " + (m.params.exceptionDetails.exception?.description ?? m.params.exceptionDetails.text).slice(0, 300));
    if (m.method === "Runtime.consoleAPICalled" && (m.params.type === "error" || m.params.type === "warning")) errors.push(m.params.type + ": " + m.params.args.map((a) => a.value ?? a.description ?? "").join(" ").slice(0, 300)); };
  await cdp("Runtime.enable"); await cdp("Network.enable");
  await cdp("Network.setBlockedURLs", { urls: ["*plausible.io*", "*googletagmanager.com*", "*google-analytics.com*", "*posthog.com*", "*sentry.io*", "*/monitoring*", "*/api/ai/*", "*/api/auth/*", "*/api/send-newsletter*"] });
  await cdp("Emulation.setTimezoneOverride", { timezoneId: tz });
  await cdp("Page.enable"); await cdp("Page.navigate", { url }); await wait(9000);
  const info = await cdp("Runtime.evaluate", { expression: "JSON.stringify({tz: Intl.DateTimeFormat().resolvedOptions().timeZone, firstTime: document.querySelector('time')?.textContent ?? null, articles: document.querySelectorAll('article').length})", returnByValue: true });
  console.log(JSON.stringify({ url, tz, page: JSON.parse(info.result.value), errorCount: errors.length, errors: errors.slice(0, 6) }, null, 1));
} finally { try { ws?.close(); } catch {} chrome.kill(); await wait(400); try { rmSync(dir, { recursive: true, force: true }); } catch {} }
