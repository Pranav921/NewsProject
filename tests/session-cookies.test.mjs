import assert from "node:assert/strict";
import { createRequire } from "node:module";
import test from "node:test";
import { loadAiModule } from "./helpers/load-ai-module.mjs";

// The real @supabase/ssr client writes the cookies; only the network and Next are faked.
const ssr = createRequire(import.meta.url)("@supabase/ssr");
const cookieOptions = loadAiModule("../../lib/supabase/cookie-options.ts");
const env = { getSupabaseEnv: () => ({ supabaseUrl: "https://fixture.supabase.co", supabaseAnonKey: "fixture-anon-key" }) };
const COOKIE = "sb-fixture-auth-token";

const now = () => Math.floor(Date.now() / 1000);
const session = (expiresAt) => ({
  access_token: "fixture-access-token", refresh_token: "fixture-refresh-token", token_type: "bearer",
  expires_in: 3600, expires_at: expiresAt, user: { id: "user-1" },
});
const transport = { createSupabaseFetch: () => async () => Response.json(session(now() + 3600)) };
const globals = { setTimeout, clearTimeout };

// What a route handler writes when a reader signs in.
async function routeHandlerCookies(forwardedProto) {
  const written = [];
  const { createSupabaseServerClient } = loadAiModule("../../lib/supabase/server.ts", {
    "@supabase/ssr": ssr,
    "next/headers": {
      async cookies() { return { getAll: () => [], set: (name, value, options) => written.push({ name, options }) }; },
      async headers() { return new Headers(forwardedProto ? { "x-forwarded-proto": forwardedProto } : {}); },
    },
    "@/lib/supabase/env": env,
    "./auth-lookup": loadAiModule("../../lib/supabase/auth-lookup.ts", {}, globals),
    "./cookie-options": cookieOptions,
    "./fetch": transport,
  }, { ...globals, fetch() {} });
  const supabase = await createSupabaseServerClient();
  await supabase.auth.signInWithPassword({ email: "reader@example.com", password: "fixture-password" });
  return written;
}

// What the proxy writes when it refreshes an expired session.
async function proxyCookies({ forwardedProto, protocol }) {
  const written = [];
  const { updateSupabaseSession } = loadAiModule("../../lib/supabase/middleware.ts", {
    "@supabase/ssr": ssr,
    "next/server": { NextResponse: { next: () => ({ cookies: { set: (name, value, options) => written.push({ name, options }) } }) } },
    "@/lib/supabase/env": env,
    "./session-policy": { shouldRefreshSession: () => true },
    "./auth-lookup": loadAiModule("../../lib/supabase/auth-lookup.ts", {}, globals),
    "./cookie-options": cookieOptions,
    "./fetch": transport,
  }, { fetch() {} });
  await updateSupabaseSession({
    headers: new Headers(forwardedProto ? { "x-forwarded-proto": forwardedProto } : {}),
    nextUrl: { pathname: "/", protocol },
    cookies: { getAll: () => [{ name: COOKIE, value: JSON.stringify(session(now() - 60)) }], set() {} },
  });
  return written;
}

function browserOptions(protocol) {
  const { createSupabaseBrowserClient } = loadAiModule("../../lib/supabase/client.ts", {
    "@supabase/ssr": { createBrowserClient: (_url, _key, options) => options },
    "@/lib/supabase/env": env,
    "./cookie-options": cookieOptions,
    "./fetch": transport,
  }, { window: { location: { protocol } } });
  return createSupabaseBrowserClient().cookieOptions;
}

function assertCookies(written, secure, label) {
  assert.ok(written.some(({ name }) => name === COOKIE), label);
  for (const { options } of written) {
    assert.equal(options.secure, secure, label);
    assert.equal(options.sameSite, "lax", label);
    assert.equal(options.path, "/", label);
    assert.equal(options.httpOnly, false, label);
  }
}

test("route handlers and server components mark session cookies Secure only for https requests", async () => {
  assertCookies(await routeHandlerCookies("https"), true, "https");
  assertCookies(await routeHandlerCookies("https,http"), true, "behind two proxies");
  assertCookies(await routeHandlerCookies("http"), false, "http");
});

test("the proxy marks refreshed session cookies Secure only for https requests", async () => {
  assertCookies(await proxyCookies({ forwardedProto: "https", protocol: "http:" }), true, "forwarded https");
  assertCookies(await proxyCookies({ protocol: "https:" }), true, "https URL");
  assertCookies(await proxyCookies({ forwardedProto: "http", protocol: "http:" }), false, "http");
});

test("the browser client marks session cookies Secure only on an https page", () => {
  assert.deepEqual({ ...browserOptions("https:") }, { secure: true });
  assert.deepEqual({ ...browserOptions("http:") }, { secure: false });
});
