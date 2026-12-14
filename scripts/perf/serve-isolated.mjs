// Build or serve the app with the e2e fixture environment (secrets blanked, Supabase at an
// unused loopback port, newsletters dry-run) plus real public RSS and NODE_ENV=production.
// Never reads .env files: explicitly set variables beat .env.local in Next's loader.
// Usage: node scripts/perf/serve-isolated.mjs . build|start [port]
// EXTRA_ENV='{"NAME":"value"}' adds variables after the e2e environment (used once to build with a
// placeholder Sentry DSN on an .invalid host, to compare the Sentry build-plugin path).
import { spawn } from "node:child_process";
import path from "node:path";
import { pathToFileURL } from "node:url";

const [repo, mode, port = "3200"] = process.argv.slice(2);
const { webServerEnv } = await import(pathToFileURL(path.join(repo, "e2e/support/env.ts")).href);
const env = { ...process.env, ...webServerEnv, NODE_ENV: "production", KICKER_NEWS_FIXTURE_PATH: "", ...JSON.parse(process.env.EXTRA_ENV ?? "{}") };
const nextBin = path.join(repo, "node_modules/next/dist/bin/next");
const args = mode === "build" ? [nextBin, "build"] : [nextBin, "start", "--hostname", "127.0.0.1", "--port", port];
const child = spawn(process.execPath, args, { cwd: repo, env, stdio: "inherit" });
child.on("exit", (code) => process.exit(code ?? 1));
for (const signal of ["SIGINT", "SIGTERM"]) process.on(signal, () => child.kill());
