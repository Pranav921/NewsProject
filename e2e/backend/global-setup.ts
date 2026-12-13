import { execFileSync, spawn, type ChildProcess } from "node:child_process";
import { randomBytes } from "node:crypto";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { createServer } from "node:net";
import path from "node:path";
import { startCaptureServer } from "./capture-server";
import { BACKEND_URL, CAPTURE_DIR, CAPTURE_PORT, NEWS_FIXTURE_FILE, backendServerEnv } from "./env";
import { assertBackendEnv } from "./guard";
import { removeIdentitiesWhere } from "./helpers";

const STALE_AFTER_MS = 60 * 60 * 1000;
const START_TIMEOUT_MS = 180_000;

// Never reuse a running server: it may hold real credentials.
function assertPortFree(url: string) {
  const { hostname, port } = new URL(url);
  return new Promise<void>((resolve, reject) => {
    const probe = createServer();
    probe.once("error", () => reject(new Error(`Backend E2E: port ${port} is already in use.`)));
    probe.listen(Number(port), hostname, () => probe.close(() => resolve()));
  });
}

async function startApp(env: Record<string, string>) {
  await assertPortFree(BACKEND_URL);
  const child = spawn(
    process.execPath,
    [path.resolve("node_modules/next/dist/bin/next"), "dev", "-H", "127.0.0.1", "-p", new URL(BACKEND_URL).port],
    { env: { ...process.env, ...env }, stdio: ["ignore", "ignore", "inherit"], detached: process.platform !== "win32" },
  );

  const deadline = Date.now() + START_TIMEOUT_MS;
  while (Date.now() < deadline && child.exitCode === null) {
    try {
      if ((await fetch(`${BACKEND_URL}/about`)).ok) return child;
    } catch {
      // Not listening yet.
    }
    await new Promise((resolve) => setTimeout(resolve, 500));
  }
  stopApp(child);
  throw new Error("Backend E2E: the app server did not start.");
}

// `next dev` runs the server in a child process, so the whole tree has to go.
function stopApp(child: ChildProcess) {
  if (!child.pid || child.exitCode !== null) return;
  if (process.platform === "win32") {
    execFileSync("taskkill", ["/pid", String(child.pid), "/T", "/F"], { stdio: "ignore" });
  } else {
    process.kill(-child.pid, "SIGTERM");
  }
}

/** Moves every story forward so the fixture's reference time is now. */
function writeCurrentNewsFixture() {
  const { referenceTime, articles } = JSON.parse(readFileSync(path.resolve("e2e/fixtures/news.json"), "utf8")) as {
    referenceTime: string;
    articles: { publishedAt: string }[];
  };
  const shift = Date.now() - Date.parse(referenceTime);
  const current = articles.map((article) => ({
    ...article,
    publishedAt: new Date(Date.parse(article.publishedAt) + shift).toISOString(),
  }));
  mkdirSync(path.dirname(NEWS_FIXTURE_FILE), { recursive: true });
  writeFileSync(NEWS_FIXTURE_FILE, JSON.stringify({ articles: current }));
}

export default async function backendGlobalSetup() {
  const { readLocalStack } = await import("../../scripts/e2e-identity.mjs");
  const stack = readLocalStack();
  const env = backendServerEnv(stack);
  // Before any write: the capture server below empties its folder and binds a port.
  assertBackendEnv({ ...process.env, ...env }, stack);
  writeCurrentNewsFixture();
  const capture = await startCaptureServer({ dir: CAPTURE_DIR, port: CAPTURE_PORT });
  let app: ChildProcess | undefined;

  try {
    const staleBefore = Date.now() - STALE_AFTER_MS;
    await removeIdentitiesWhere(stack.serviceRoleKey, ({ createdAt }) => Date.parse(createdAt) < staleBefore);

    app = await startApp(env);
    // Compile the routes the specs use before any test starts its clock.
    for (const route of ["/", "/api/auth/login"]) {
      await fetch(`${BACKEND_URL}${route}`);
    }
  } catch (error) {
    if (app) stopApp(app);
    await capture.close();
    throw error;
  }

  const runId = `${Date.now().toString(36)}-${randomBytes(4).toString("hex")}`;
  process.env.KICKER_E2E_RUN_ID = runId;
  process.env.KICKER_E2E_SERVICE_ROLE_KEY = stack.serviceRoleKey;

  // Global teardown: runs whether or not the tests passed.
  return async () => {
    const own = new RegExp(`^kicker-e2e\\+${runId}[-@]`);
    try {
      await removeIdentitiesWhere(stack.serviceRoleKey, ({ email }) => own.test(email));
    } finally {
      stopApp(app);
      await capture.close();
    }
  };
}
