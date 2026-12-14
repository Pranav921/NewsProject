// `npm run dev`: the app against this machine only. NODE_ENV is "test", so Next
// never loads .env.local. See README.md, "Local development".
//
//   npm run dev [-- --fixture]
import { spawn } from "node:child_process";
import { createConnection } from "node:net";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { forwardToMailpit, startCaptureServer } from "../e2e/backend/capture-server.ts";
import {
  DEV_CAPTURE_DIR,
  DEV_CAPTURE_PORT,
  DEV_PORT,
  DEV_URL,
  MAILPIT_URL,
  SUPABASE_URL,
  devServerEnv,
} from "../e2e/backend/env.ts";
import { assertIsolatedEnv } from "../e2e/support/guard.ts";
import { readLocalStack } from "./e2e-identity.mjs";

/** The running local stack, or null for offline mode. */
export function detectStack(read = readLocalStack) {
  try {
    const stack = read();
    return stack.apiUrl === SUPABASE_URL ? stack : null;
  } catch {
    return null;
  }
}

export function modeMessage(stack) {
  return stack
    ? `Local accounts mode: Supabase at ${SUPABASE_URL}. All local email lands in ${MAILPIT_URL}.`
    : "Offline mode: accounts are unavailable because the local Supabase stack was not reached.\n" +
        "To turn them on, start Docker Desktop, run `npm run stack:start`, then restart `npm run dev`.";
}

// Another server on this port (`dev:remote`, say) could answer http://localhost
// on one address family while this one listens on the other.
export async function assertPortFree(port) {
  for (const host of ["127.0.0.1", "::1"]) {
    const taken = await new Promise((resolve) => {
      const socket = createConnection({ host, port });
      const done = (answer) => {
        socket.destroy();
        resolve(answer);
      };
      socket.once("connect", () => done(true));
      socket.once("error", () => done(false));
    });
    if (taken) throw new Error(`Port ${port} is already in use. Stop the other server first.`);
  }
}

async function startLocalDev(argv) {
  const { values } = parseArgs({ args: argv, options: { fixture: { type: "boolean", default: false } } });
  const stack = detectStack();
  const env = { ...process.env, ...devServerEnv(stack, values) };
  // Before any server starts.
  assertIsolatedEnv(env);
  await assertPortFree(DEV_PORT);

  const capture = stack
    ? await startCaptureServer({
        dir: DEV_CAPTURE_DIR,
        port: DEV_CAPTURE_PORT,
        forward: (email) => forwardToMailpit(email, MAILPIT_URL),
      })
    : null;

  console.log(modeMessage(stack));
  console.log(`News: ${values.fixture ? "fixture file" : "public RSS feeds"}. Open ${DEV_URL}\n`);

  const app = spawn(
    process.execPath,
    [path.resolve("node_modules/next/dist/bin/next"), "dev", "-H", "127.0.0.1", "-p", String(DEV_PORT)],
    { env, stdio: "inherit" },
  );
  // Ctrl+C reaches Next as well; wait for it to exit.
  process.on("SIGINT", () => {});
  process.on("SIGTERM", () => app.kill("SIGTERM"));
  app.on("exit", async (code) => {
    await capture?.close();
    process.exit(code ?? 0);
  });
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  startLocalDev(process.argv.slice(2)).catch((error) => {
    console.error(error.message);
    process.exitCode = 1;
  });
}
