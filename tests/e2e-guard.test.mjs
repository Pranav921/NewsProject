import assert from "node:assert/strict";
import test from "node:test";
import { webServerEnv } from "../e2e/support/env.ts";
import { assertIsolatedEnv } from "../e2e/support/guard.ts";

test("the browser suite's own environment passes the isolation guard", () => {
  assert.doesNotThrow(() => assertIsolatedEnv(webServerEnv));
  assert.equal(webServerEnv.NODE_ENV, "test");
  assert.equal(webServerEnv.AI_BRIEFING_ENABLED, "false");
  assert.equal(webServerEnv.ANTHROPIC_API_KEY, "");
  assert.equal(webServerEnv.UPSTASH_REDIS_REST_TOKEN, "");
});

test("the guard trips on a remote or missing Supabase URL", () => {
  for (const url of ["https://project.supabase.co", "http://127.0.0.1.example.com", "", undefined]) {
    assert.throws(() => assertIsolatedEnv({ ...webServerEnv, NEXT_PUBLIC_SUPABASE_URL: url }), /NEXT_PUBLIC_SUPABASE_URL/);
  }
});

test("the guard trips on a Resend key that is not a fixture, without echoing it", () => {
  for (const key of ["re_live_1234567890", "", undefined]) {
    assert.throws(() => assertIsolatedEnv({ ...webServerEnv, RESEND_API_KEY: key }), (error) => {
      assert.match(error.message, /RESEND_API_KEY/);
      assert.ok(!error.message.includes("re_live_1234567890"));
      return true;
    });
  }
});
