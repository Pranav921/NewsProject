// Cold-start and feed-latency measurement for a local production build (D5 evidence).
// Usage (after `npm run build`, with nothing else on the port):
//   node scripts/perf/cold-start.mjs <label> [restarts=3] [concurrent=10] [port=3200]
// Each restart spawns a fresh `next start` in an isolated environment (the e2e
// webServerEnv: every secret blanked, Supabase at an unused loopback port, newsletters
// in dry-run) with KICKER_NEWS_FIXTURE_PATH="" so the app fetches the real public RSS
// feeds. It times spawn -> ready, the first homepage request, a warm request, and parses
// the server's own `[rss][feed]` log lines for per-feed latency and failures. A final
// restart fires `concurrent` simultaneous homepage requests at the cold server.
// It also records the size of what a shared cache would hold: the /api/news payload
// (one merged snapshot) as JSON and gzip bytes. Output: .next/performance/cold-start/<label>.json
// Never reads .env files; explicitly set variables override .env.local in Next's loader.
import { spawn, spawnSync } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { gzipSync } from "node:zlib";

const label = process.argv[2] ?? "cold";
const restarts = Number(process.argv[3] ?? 3);
const concurrent = Number(process.argv[4] ?? 10);
const port = Number(process.argv[5] ?? 3200);
const repo = process.cwd();
const origin = `http://127.0.0.1:${port}`;
const outDir = path.join(repo, ".next", "performance", "cold-start");
mkdirSync(outDir, { recursive: true });
const { webServerEnv } = await import(pathToFileURL(path.join(repo, "e2e/support/env.ts")).href);
const env = { ...process.env, ...webServerEnv, NODE_ENV: "production", KICKER_NEWS_FIXTURE_PATH: "" };
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const pct = (xs, p) => { const s = [...xs].sort((a, b) => a - b); return s.length ? s[Math.min(s.length - 1, Math.ceil(s.length * p) - 1)] : null; };

async function timed(url) {
  const t0 = performance.now();
  const res = await fetch(url, { headers: { "Accept-Encoding": "gzip" } });
  const ttfbMs = Math.round(performance.now() - t0);
  const body = Buffer.from(await res.arrayBuffer());
  return { status: res.status, ttfbMs, totalMs: Math.round(performance.now() - t0), bytes: body.length, body };
}

function parseFeedLines(log) {
  const feeds = [];
  for (const m of log.matchAll(/\[rss\]\[feed\](\[unavailable\])? \{([^}]*)\}/g)) {
    const o = {}; for (const kv of m[2].matchAll(/(\w+): ('([^']*)'|[\w.-]+)/g)) o[kv[1]] = kv[3] ?? (isNaN(Number(kv[2])) ? kv[2] : Number(kv[2]));
    feeds.push({ ok: !m[1], ...o });
  }
  return feeds;
}

async function startServer() {
  const t0 = performance.now();
  const child = spawn(process.execPath, [path.join(repo, "node_modules/next/dist/bin/next"), "start", "--hostname", "127.0.0.1", "--port", String(port)], { cwd: repo, env, stdio: ["ignore", "pipe", "pipe"], windowsHide: true });
  let log = "";
  child.stdout.on("data", (d) => { log += d; });
  child.stderr.on("data", (d) => { log += d; });
  let readyMs = null;
  const end = Date.now() + 60000;
  while (Date.now() < end) {
    if (/Ready in|✓ Ready/.test(log)) { readyMs = Math.round(performance.now() - t0); break; }
    await wait(25);
  }
  return { child, get log() { return log; }, readyMs, t0 };
}
function stopServer(child) {
  spawnSync("taskkill", ["/pid", String(child.pid), "/T", "/F"], { stdio: "ignore" });
}

const report = { label, at: new Date().toISOString(), origin, restarts: [], concurrent: null, snapshotSize: null };
for (let i = 0; i < restarts; i++) {
  const s = await startServer();
  try {
    const first = await timed(origin + "/");
    await wait(300);
    const firstLog = s.log;
    const warm = []; for (let k = 0; k < 3; k++) { const r = await timed(origin + "/"); warm.push(r.totalMs); }
    const feeds = parseFeedLines(firstLog);
    const html = first.body.toString("utf8");
    const entry = {
      readyMs: s.readyMs,
      first: { status: first.status, ttfbMs: first.ttfbMs, totalMs: first.totalMs, bytes: first.bytes, articles: (html.match(/<article\b/g) ?? []).length, accountUnavailableNotice: /temporarily unavailable|account unavailable/i.test(html) },
      warmTotalMs: warm,
      feeds: feeds.map(({ ok, source, category, count, durationMs, reason }) => ({ ok, source, category, count, durationMs, reason })),
      feedOk: feeds.filter((f) => f.ok).length,
      feedFailed: feeds.filter((f) => !f.ok).length,
      feedDurations: { p50: pct(feeds.map((f) => f.durationMs), 0.5), p90: pct(feeds.map((f) => f.durationMs), 0.9), max: Math.max(...feeds.map((f) => f.durationMs)) },
      snapshotLine: (firstLog.match(/\[rss\]\[snapshot\] \{[^}]*\}/) ?? [null])[0],
    };
    if (i === 0) {
      const api = await timed(origin + "/api/news?checkForUpdates=1");
      const json = api.body;
      const parsed = JSON.parse(json.toString("utf8"));
      report.snapshotSize = { apiStatus: api.status, articles: parsed.articles?.length, jsonBytes: json.length, gzipBytes: gzipSync(json).length, articlesOnlyJsonBytes: Buffer.byteLength(JSON.stringify(parsed.articles)), articlesOnlyGzipBytes: gzipSync(Buffer.from(JSON.stringify(parsed.articles))).length };
    }
    report.restarts.push(entry);
    console.log(`restart ${i + 1}: ready ${entry.readyMs} ms, first / ${entry.first.ttfbMs}/${entry.first.totalMs} ms (${entry.first.bytes} B, ${entry.first.articles} <article>), warm ${warm.join("/")} ms, feeds ok ${entry.feedOk} failed ${entry.feedFailed}, p50 ${entry.feedDurations.p50} max ${entry.feedDurations.max}`);
  } finally { stopServer(s.child); await wait(1500); }
}

if (concurrent > 0) {
  const s = await startServer();
  try {
    const t0 = performance.now();
    const results = await Promise.all(Array.from({ length: concurrent }, () => timed(origin + "/").then((r) => ({ status: r.status, ttfbMs: r.ttfbMs, totalMs: r.totalMs, bytes: r.bytes }))));
    const wall = Math.round(performance.now() - t0);
    await wait(300);
    const feeds = parseFeedLines(s.log);
    const perFeedFetches = {}; for (const f of feeds) perFeedFetches[`${f.source}/${f.category}`] = (perFeedFetches[`${f.source}/${f.category}`] ?? 0) + 1;
    report.concurrent = { n: concurrent, readyMs: s.readyMs, wallMs: wall, results, ttfb: { min: Math.min(...results.map((r) => r.ttfbMs)), p50: pct(results.map((r) => r.ttfbMs), 0.5), max: Math.max(...results.map((r) => r.ttfbMs)) }, feedFetchLines: feeds.length, maxFetchesOfOneFeed: Math.max(...Object.values(perFeedFetches)), snapshotLines: (s.log.match(/\[rss\]\[snapshot\]/g) ?? []).length };
    console.log("concurrent", JSON.stringify(report.concurrent.ttfb), "feed fetch lines", feeds.length, "max per feed", report.concurrent.maxFetchesOfOneFeed);
  } finally { stopServer(s.child); await wait(1500); }
}

const file = path.join(outDir, `${label}.json`);
writeFileSync(file, JSON.stringify(report, null, 2));
console.log("wrote", file);
