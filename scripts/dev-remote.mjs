// `npm run dev:remote`: plain `next dev`, which loads .env.local. For deliberate use only.
import { spawn } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";

export const REMOTE_WARNING = [
  "",
  "WARNING: dev:remote loads .env.local and uses the PRODUCTION database.",
  "Sign-ups and edits made here are REAL. For safe local work, use `npm run dev`.",
  "",
].join("\n");

/** Warns first, then starts Next. */
export function startRemoteDev(argv, { warn = console.warn, start = spawn } = {}) {
  warn(REMOTE_WARNING);
  return start(process.execPath, [path.resolve("node_modules/next/dist/bin/next"), "dev", ...argv], {
    stdio: "inherit",
  });
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const app = startRemoteDev(process.argv.slice(2));
  process.on("SIGINT", () => {});
  process.on("SIGTERM", () => app.kill("SIGTERM"));
  app.on("exit", (code) => process.exit(code ?? 0));
}
