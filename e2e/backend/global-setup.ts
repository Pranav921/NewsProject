import type { ChildProcess } from "node:child_process";
import { randomBytes } from "node:crypto";
import { startApp, stopApp } from "./app-server";
import { startCaptureServer } from "./capture-server";
import { writeCurrentNewsFixture } from "./current-news-fixture";
import { BACKEND_URL, CAPTURE_DIR, CAPTURE_PORT, NEWS_FIXTURE_FILE, backendServerEnv } from "./env";
import { assertBackendEnv } from "./guard";
import { removeIdentitiesWhere } from "./helpers";

const STALE_AFTER_MS = 60 * 60 * 1000;

export default async function backendGlobalSetup() {
  const { readLocalStack } = await import("../../scripts/e2e-identity.mjs");
  const stack = readLocalStack();
  const env = backendServerEnv(stack);
  // Before any write: the capture server below empties its folder and binds a port.
  assertBackendEnv({ ...process.env, ...env }, stack);
  writeCurrentNewsFixture(NEWS_FIXTURE_FILE);
  const capture = await startCaptureServer({ dir: CAPTURE_DIR, port: CAPTURE_PORT });
  let app: ChildProcess | undefined;

  try {
    const staleBefore = Date.now() - STALE_AFTER_MS;
    await removeIdentitiesWhere(stack.serviceRoleKey, ({ createdAt }) => Date.parse(createdAt) < staleBefore);

    app = await startApp(BACKEND_URL, env);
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
