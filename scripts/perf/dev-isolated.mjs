// Start `next dev` exactly like the e2e webServer (playwright.config.ts): the e2e webServerEnv
// (secrets blanked, fixture feed, Supabase at an unused loopback port, newsletters dry-run).
// Never reads .env files: explicitly set variables beat .env.local in Next's loader.
// Usage: node scripts/perf/dev-isolated.mjs . [port]
import { spawn } from "node:child_process";
import path from "node:path";
import { pathToFileURL } from "node:url";

const [repo, port = "3400"] = process.argv.slice(2);
const { webServerEnv } = await import(pathToFileURL(path.join(repo, "e2e/support/env.ts")).href);
const env = { ...process.env, ...webServerEnv };
delete env.NODE_ENV;
const nextBin = path.join(repo, "node_modules/next/dist/bin/next");
const child = spawn(process.execPath, [nextBin, "dev", "-H", "127.0.0.1", "-p", port], { cwd: repo, env, stdio: "inherit" });
child.on("exit", (code) => process.exit(code ?? 1));
for (const signal of ["SIGINT", "SIGTERM"]) process.on(signal, () => child.kill());
