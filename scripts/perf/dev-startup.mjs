// `next dev` startup and first-compile timing (Turbopack, isolated environment).
// Usage: node scripts/perf/dev-startup.mjs <label> [port=3210]
// Spawns `next dev` with the e2e webServerEnv (secrets blanked, real public RSS because
// KICKER_NEWS_FIXTURE_PATH=""), times spawn -> "Ready", the first GET / (route compile +
// RSS fetch) and a second GET /, keeps Next's own request log lines, then stops the
// process tree. `next dev` rewrites the tracked next-env.d.ts (dev types path), so the
// script restores its exact bytes afterwards. Output: .next/performance/dev/<label>.json
// Reports the size of the Turbopack dev cache (.next/dev/cache/turbopack) before the run.
import { spawn, spawnSync } from "node:child_process";
import { mkdirSync, readFileSync, writeFileSync, readdirSync, statSync } from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";

const label = process.argv[2] ?? "dev";
const port = Number(process.argv[3] ?? 3210);
const repo = process.cwd();
const outDir = path.join(repo, ".next", "performance", "dev");
mkdirSync(outDir, { recursive: true });
const { webServerEnv } = await import(pathToFileURL(path.join(repo, "e2e/support/env.ts")).href);
const env = { ...process.env, ...webServerEnv, NODE_ENV: "development", KICKER_NEWS_FIXTURE_PATH: "" };
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
function dirSize(dir) { let n = 0, files = 0; try { for (const e of readdirSync(dir, { withFileTypes: true })) { const p = path.join(dir, e.name); if (e.isDirectory()) { const s = dirSize(p); n += s.bytes; files += s.files; } else { n += statSync(p).size; files++; } } } catch {} return { bytes: n, files }; }
const cacheRoot = path.join(repo, ".next", "dev", "cache", "turbopack");
let cacheDirs = []; try { cacheDirs = readdirSync(cacheRoot).map((d) => ({ dir: d, ...dirSize(path.join(cacheRoot, d)) })); } catch {}
const nextEnvPath = path.join(repo, "next-env.d.ts");
const nextEnvBytes = readFileSync(nextEnvPath);

const t0 = performance.now();
const child = spawn(process.execPath, [path.join(repo, "node_modules/next/dist/bin/next"), "dev", "--hostname", "127.0.0.1", "--port", String(port)], { cwd: repo, env, stdio: ["ignore", "pipe", "pipe"], windowsHide: true });
let log = ""; const onData = (d) => { for (const line of String(d).split(/\r?\n/)) if (line.trim()) log += `[${Math.round(performance.now() - t0)}] ${line}\n`; };
child.stdout.on("data", onData); child.stderr.on("data", onData);
const report = { label, at: new Date().toISOString(), cacheDirs };
try {
  const end = Date.now() + 120000;
  while (!/Ready in/.test(log) && Date.now() < end) await wait(25);
  report.readyMs = Math.round(performance.now() - t0);
  report.readyLine = (log.match(/Ready in [^\n]*/) ?? [null])[0];
  for (const name of ["first", "second"]) {
    const s = performance.now();
    const res = await fetch(`http://127.0.0.1:${port}/`);
    const ttfb = Math.round(performance.now() - s);
    const body = await res.text();
    report[name] = { status: res.status, ttfbMs: ttfb, totalMs: Math.round(performance.now() - s), bytes: body.length, articles: (body.match(/<article\b/g) ?? []).length };
  }
  await wait(500);
  report.requestLogLines = log.split("\n").filter((l) => /GET \/ |Compil|compile|next\.config/.test(l)).slice(0, 20);
} finally {
  spawnSync("taskkill", ["/pid", String(child.pid), "/T", "/F"], { stdio: "ignore" });
  await wait(1000);
  writeFileSync(nextEnvPath, nextEnvBytes);
  writeFileSync(path.join(outDir, `${label}.json`), JSON.stringify(report, null, 2));
  console.log(JSON.stringify(report, null, 2));
}
