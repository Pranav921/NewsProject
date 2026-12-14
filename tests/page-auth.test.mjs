import assert from "node:assert/strict";
import { createRequire } from "node:module";
import test from "node:test";
import { loadAiModule } from "./helpers/load-ai-module.mjs";

// The real @supabase/ssr client over the app's transport; only the network is faked.
const ssr = createRequire(import.meta.url)("@supabase/ssr");

const session = JSON.stringify({
  access_token: "fixture-access-token", refresh_token: "fixture-refresh-token", token_type: "bearer",
  expires_in: 3600, expires_at: Math.floor(Date.now() / 1000) + 3600, user: { id: "user-1" },
});

function load({ fetch, signedIn = true }) {
  const globals = { fetch, AbortSignal, setTimeout, clearTimeout };
  const lookup = loadAiModule("../../lib/supabase/auth-lookup.ts", {}, globals);
  const transport = loadAiModule("../../lib/supabase/fetch.ts", {}, globals);
  const cookieList = signedIn ? [{ name: "sb-fixture-auth-token", value: session }] : [];
  const server = loadAiModule("../../lib/supabase/server.ts", {
    "@supabase/ssr": ssr,
    "next/headers": { async cookies() { return { getAll: () => cookieList, set() {} }; }, async headers() { return new Headers(); } },
    "@/lib/supabase/env": { getSupabaseEnv: () => ({ supabaseUrl: "https://fixture.supabase.co", supabaseAnonKey: "fixture-anon-key" }) },
    "./auth-lookup": lookup,
    "./cookie-options": loadAiModule("../../lib/supabase/cookie-options.ts"),
    "./fetch": transport,
  }, globals);
  return { server, lookup };
}

const json = (body, status = 200) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

test("pages give the auth lookup 4 s", () => {
  assert.equal(load({ fetch: async () => json({}) }).lookup.AUTH_LOOKUP_TIMEOUT_MS, 4000);
});

test("a valid session is signed in", async () => {
  const { server } = load({ fetch: async () => json({ id: "user-1", email: "reader@example.com" }) });
  const { user, accountUnavailable } = await server.getPageAuth();

  assert.equal(user.id, "user-1");
  assert.equal(accountUnavailable, false);
});

test("a lookup that times out reports the account unavailable and aborts the request", async () => {
  let signal;
  const hang = (_url, init) => new Promise((_resolve, reject) => {
    signal = init.signal;
    signal.addEventListener("abort", () => reject(signal.reason));
  });
  const { server } = load({ fetch: hang });
  // The deadline timers do not keep the test process alive by themselves.
  const keepAlive = setTimeout(() => {}, 2000);
  const { user, accountUnavailable } = await server.getPageAuth(50);
  clearTimeout(keepAlive);

  assert.equal(user, null);
  assert.equal(accountUnavailable, true);
  assert.equal(signal.aborted, true);
});

test("a lookup that never settles is still given up on", async () => {
  const { lookup } = load({ fetch: async () => json({}) });
  const stuck = { auth: { getUser: () => new Promise(() => {}) } };

  assert.deepEqual({ ...await lookup.lookupUser(stuck, 10) }, { user: null, unavailable: true });
});

for (const [name, fetch] of [
  ["a network error", async () => { throw new TypeError("fetch failed"); }],
  ["a gateway error", async () => json({ message: "unavailable" }, 503)],
  ["a server error", async () => json({ message: "broken" }, 500)],
]) {
  test(`${name} reports the account unavailable, not signed out`, async () => {
    const { server } = load({ fetch });
    const { user, accountUnavailable } = await server.getPageAuth();

    assert.equal(user, null);
    assert.equal(accountUnavailable, true);
  });
}

test("no session is signed out, without asking Supabase", async () => {
  let calls = 0;
  const { server } = load({ signedIn: false, fetch: async () => { calls++; return json({}); } });
  const { user, accountUnavailable } = await server.getPageAuth();

  assert.equal(user, null);
  assert.equal(accountUnavailable, false);
  assert.equal(calls, 0);
});

test("a session Supabase rejects is signed out", async () => {
  const { server } = load({ fetch: async () => json({ message: "invalid JWT" }, 401) });
  const { user, accountUnavailable } = await server.getPageAuth();

  assert.equal(user, null);
  assert.equal(accountUnavailable, false);
});

test("the proxy lets the page through when the session check hangs", async () => {
  const lookup = loadAiModule("../../lib/supabase/auth-lookup.ts", {}, { setTimeout, clearTimeout });
  const passThrough = { passedThrough: true };
  const { updateSupabaseSession } = loadAiModule("../../lib/supabase/middleware.ts", {
    "@supabase/ssr": { createServerClient: () => ({ auth: { getClaims: () => new Promise(() => {}) } }) },
    "next/server": { NextResponse: { next: () => passThrough } },
    "@/lib/supabase/env": { getSupabaseEnv: () => ({}) },
    "./session-policy": { shouldRefreshSession: () => true },
    "./auth-lookup": { ...lookup, AUTH_LOOKUP_TIMEOUT_MS: 10 },
    "./cookie-options": loadAiModule("../../lib/supabase/cookie-options.ts"),
    "./fetch": { createSupabaseFetch: () => undefined },
  }, { fetch() {} });

  const response = await updateSupabaseSession({ headers: new Headers(), nextUrl: { pathname: "/", protocol: "http:" }, cookies: { getAll: () => [] } });

  assert.equal(response, passThrough);
});

test("the auth deadline leaves data requests and route handler clients on the 10 s bound", async () => {
  const signals = [];
  const { createSupabaseFetch } = loadAiModule("../../lib/supabase/fetch.ts");
  const record = async (_url, init) => { signals.push(init.signal); return new Response(); };
  const pageFetch = createSupabaseFetch(record, AbortSignal.abort());

  await pageFetch("https://fixture.supabase.co/auth/v1/user");
  await pageFetch("https://fixture.supabase.co/rest/v1/saved_articles");
  await createSupabaseFetch(record)("https://fixture.supabase.co/auth/v1/user");

  assert.deepEqual(signals.map((signal) => signal.aborted), [true, false, false]);
});
