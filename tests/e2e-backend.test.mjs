import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import test from "node:test";
import { readCaptures, startCaptureServer } from "../e2e/backend/capture-server.ts";
import { backendServerEnv, SUPABASE_URL } from "../e2e/backend/env.ts";
import { assertBackendEnv } from "../e2e/backend/guard.ts";

const stack = { apiUrl: SUPABASE_URL, anonKey: "anon-fixture", serviceRoleKey: "service-fixture" };

test("the backend server environment passes the backend guard", () => {
  const env = backendServerEnv(stack);
  assert.doesNotThrow(() => assertBackendEnv(env, stack));
  assert.equal(env.ANTHROPIC_API_KEY, "");
  assert.equal(env.UPSTASH_REDIS_REST_URL, "");
});

test("the backend guard refuses anything but the local stack and capture server", () => {
  for (const [name, value] of [
    ["NEXT_PUBLIC_SUPABASE_URL", "https://project.supabase.co"],
    ["NEXT_PUBLIC_SUPABASE_URL", "http://127.0.0.1:54321"],
    ["SUPABASE_SERVICE_ROLE_KEY", "another-key"],
    ["NEWSLETTER_DELIVERY_MODE", "live"],
    ["RESEND_API_BASE_URL", "https://api.resend.com"],
    ["NODE_ENV", "development"],
  ]) {
    assert.throws(() => assertBackendEnv({ ...backendServerEnv(stack), [name]: value }, stack), (error) => {
      assert.match(error.message, new RegExp(name));
      assert.ok(!error.message.includes("another-key"));
      return true;
    });
  }
  assert.throws(() => assertBackendEnv(backendServerEnv(stack), { ...stack, apiUrl: "http://127.0.0.1:54321" }));
});

test("the capture server listens on loopback and records each email", async (t) => {
  const dir = mkdtempSync(path.join(tmpdir(), "e2e-captures-"));
  const server = await startCaptureServer({ dir, port: 0 });
  t.after(async () => {
    await server.close();
    rmSync(dir, { recursive: true, force: true });
  });
  assert.equal(server.address, "127.0.0.1");

  const response = await fetch(`${server.url}/emails`, {
    method: "POST",
    headers: { "Idempotency-Key": "key-1" },
    body: JSON.stringify({ to: ["reader@example.test"], subject: "Fixture" }),
  });
  const { id } = await response.json();
  assert.equal(response.status, 200);
  assert.equal((await fetch(`${server.url}/other`)).status, 404);

  const [captured, ...rest] = readCaptures(dir);
  assert.equal(rest.length, 0);
  assert.equal(captured.id, id);
  assert.equal(captured.headers["idempotency-key"], "key-1");
  assert.equal(captured.body.subject, "Fixture");
});
