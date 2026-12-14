import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import ts from "typescript";
import * as newsletter from "../lib/newsletter.ts";
import * as requestGuard from "../lib/request-guard.ts";

const HOME = "https://kicker.example/";
const ARTICLE = "https://news.example.com/story?id=1&ref=a";
const OTHER_ARTICLE = "https://news.example.com/other";
const SPONSOR = "https://sponsor.example/offer";

// Compile the real modules with boundary mocks so no database is touched.
function compile(path, imports, globals = {}) {
  const code = ts.transpileModule(readFileSync(new URL(path, import.meta.url), "utf8"), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
  const exports = {};
  runInNewContext(code, { exports, require(name) { assert.ok(imports[name], `Unexpected dependency ${name}`); return imports[name]; }, URL, Date, Error, Uint8Array, ...globals });
  return exports;
}

class NextResponse extends Response {
  static redirect(url, status = 307) { return new Response(null, { status, headers: { location: String(url) } }); }
}

// `fail(table, action)` turns a matching query into a database error.
function database(tables, fail = () => false) {
  const writes = [], queries = [];
  return { writes, queries, from(table) {
    const filters = [];
    let action = "select", payload = null;
    const result = () => {
      queries.push({ table, action });
      if (fail(table, action)) return { data: null, error: { code: "XX000", message: "failure for reader@example.com" } };
      const rows = (tables[table] ?? []).filter(row => filters.every(([key, value]) => row[key] === value));
      if (action === "insert") writes.push({ table, data: { ...payload } });
      if (action === "update") writes.push({ table, data: { ...payload }, filters });
      return { data: rows.map(row => ({ ...row })), error: null };
    };
    return {
      select() { return this; },
      eq(key, value) { filters.push([key, value]); return this; },
      insert(value) { action = "insert"; payload = value; return this; },
      update(value) { action = "update"; payload = value; return this; },
      async maybeSingle() { const { data, error } = result(); return { data: data?.[0] ?? null, error }; },
      then(resolve, reject) { return Promise.resolve().then(result).then(resolve, reject); },
    };
  } };
}

const trackingTables = () => ({
  email_send_logs: [
    { id: "log-1", subscription_id: 1, email: "reader@example.com" },
    { id: "log-2", subscription_id: 2, email: "other@example.com" },
  ],
  newsletter_sent_articles: [
    { send_log_id: "log-1", article_link: ARTICLE, article_title: "Story", article_source: "NASA" },
    { send_log_id: "log-2", article_link: OTHER_ARTICLE, article_title: "Other", article_source: "BBC" },
  ],
});

function loadTracking(routePath, { fail } = {}) {
  const db = database(trackingTables(), fail);
  const logs = [];
  const logApiError = (...args) => logs.push(args);
  const sponsor = url => () => ({ ctaUrl: url });
  const library = compile("../lib/newsletter-tracking.ts", {
    "@/lib/api-logging": { logApiError },
    "@/lib/newsletter": { getAppBaseUrl: () => "https://kicker.example", SEE_ALL_LINK_TITLE: newsletter.SEE_ALL_LINK_TITLE },
    "@/lib/sponsors": { getNewsletterTopSponsor: sponsor(SPONSOR), getNewsletterMidSponsor: () => null },
    "@/lib/supabase/admin": { createSupabaseAdminClient: () => db },
    "next/server": { NextResponse },
  });
  const route = compile(routePath, { "@/lib/newsletter-tracking": library });
  const get = params => route.GET(new Request(`https://kicker.example/api?${new URLSearchParams(params)}`, { headers: { "user-agent": "test-agent", "x-forwarded-for": "203.0.113.5, 10.0.0.1" } }));
  return { get, writes: db.writes, logs };
}

const CLICK_ROUTES = [["../app/api/newsletter/click/route.ts", "sendLogId"], ["../app/api/email-click/route.ts", "sid"]];
const forged = { subscriptionId: "99", sub: "99", email: "forged@example.com", title: "Forged", source: "Forged" };

for (const [routePath, idParam] of CLICK_ROUTES) {
  test(`${routePath} records a sent article with the subscriber from the send log`, async () => {
    const { get, writes } = loadTracking(routePath);
    // Emails already delivered carry the extra parameters; they are ignored.
    const response = await get({ [idParam]: "log-1", url: ARTICLE, ...forged });

    assert.equal(response.status, 302);
    assert.equal(response.headers.get("location"), ARTICLE);
    assert.deepEqual(writes, [{ table: "email_click_events", data: {
      send_log_id: "log-1", subscription_id: 1, email: "reader@example.com",
      article_link: ARTICLE, article_title: "Story", article_source: "NASA",
      user_agent: "test-agent", ip_address: "203.0.113.5",
    } }]);
  });

  for (const [name, url] of [["the homepage", "https://kicker.example"], ["a sponsor link", SPONSOR]]) {
    test(`${routePath} allows ${name}`, async () => {
      const { get, writes } = loadTracking(routePath);
      const response = await get({ [idParam]: "log-1", url });

      assert.equal(response.headers.get("location"), new URL(url).href);
      assert.equal(writes.length, 1);
      assert.equal(writes[0].data.subscription_id, 1);
    });
  }

  for (const [name, params, options] of [
    ["a foreign URL", { id: "log-1", url: "https://evil.example/phish" }],
    ["an article from another email", { id: "log-1", url: OTHER_ARTICLE }],
    ["a script URL", { id: "log-1", url: "javascript:alert(1)" }],
    ["a missing URL", { id: "log-1" }],
    ["an unknown send log", { id: "nope", url: ARTICLE }],
    ["an unknown send log with the homepage", { id: "nope", url: HOME }],
    ["a missing send log id", { url: ARTICLE }],
    ["a send log lookup error", { id: "log-1", url: ARTICLE }, { fail: table => table === "email_send_logs" }],
    ["a sent-article lookup error", { id: "log-1", url: ARTICLE }, { fail: table => table === "newsletter_sent_articles" }],
  ]) {
    test(`${routePath} sends ${name} to the homepage and records nothing`, async () => {
      const { get, writes, logs } = loadTracking(routePath, options);
      const { id, ...rest } = params;
      const response = await get({ ...(id ? { [idParam]: id } : {}), ...rest, ...forged });

      assert.equal(response.status, 302);
      assert.equal(response.headers.get("location"), HOME);
      assert.equal(writes.length, 0);
      assert.doesNotMatch(JSON.stringify(logs), /@example/);
    });
  }
}

test("open tracking records a known send log and returns an uncached pixel", async () => {
  const { get, writes } = loadTracking("../app/api/newsletter/open/route.ts");
  const response = await get({ sendLogId: "log-1", ...forged });

  assert.equal(response.headers.get("content-type"), "image/gif");
  assert.match(response.headers.get("cache-control"), /no-store/);
  assert.deepEqual(writes, [{ table: "email_open_events", data: { send_log_id: "log-1", subscription_id: 1, email: "reader@example.com", user_agent: "test-agent", ip_address: "203.0.113.5" } }]);
});

for (const [name, sendLogId, options] of [["an unknown send log", "nope"], ["a lookup error", "log-1", { fail: () => true }]]) {
  test(`open tracking returns the pixel and records nothing for ${name}`, async () => {
    const { get, writes } = loadTracking("../app/api/newsletter/open/route.ts", options);
    const response = await get({ sendLogId, ...forged });

    assert.equal(response.status, 200);
    assert.equal(response.headers.get("content-type"), "image/gif");
    assert.match(response.headers.get("cache-control"), /no-store/);
    assert.equal(writes.length, 0);
  });
}

test("the legacy open pixel records nothing", async () => {
  const { get, writes } = loadTracking("../app/api/email-open/route.ts");
  const response = await get({ sid: "log-1", sub: "1" });

  assert.equal(response.headers.get("content-type"), "image/gif");
  assert.equal(writes.length, 0);
});

test("new tracking URLs carry only the send log id and the destination", (t) => {
  const previous = process.env.APP_BASE_URL;
  process.env.APP_BASE_URL = "https://kicker.example";
  t.after(() => { if (previous === undefined) delete process.env.APP_BASE_URL; else process.env.APP_BASE_URL = previous; });
  const tracking = { sendLogId: "log-1", subscriptionId: 1, email: "reader@example.com" };

  assert.deepEqual([...new URL(newsletter.buildOpenTrackingUrl(tracking)).searchParams], [["sendLogId", "log-1"]]);
  assert.deepEqual([...new URL(newsletter.buildTrackedUrl(ARTICLE, tracking)).searchParams], [["sendLogId", "log-1"], ["url", ARTICLE]]);
});

function loadUnsubscribe({ fail } = {}) {
  const db = database({ newsletter_subscriptions: [{ id: 7, unsubscribe_token: "good-token" }] }, fail);
  const route = compile("../app/api/unsubscribe/route.ts", {
    "@/lib/api-logging": { logApiError() {}, logApiInfo() {} },
    "@/lib/request-guard": requestGuard,
    "@/lib/supabase/admin": { createSupabaseAdminClient: () => db },
    "next/server": { NextResponse },
  });
  const send = (method, token, body) => route[method](new Request(`https://kicker.example/api/unsubscribe${token ? `?token=${token}` : ""}`, { method, body }));
  return { send, writes: db.writes, queries: db.queries };
}
const confirmation = () => new URLSearchParams({ confirm: "true" });
const oneClick = () => new URLSearchParams({ "List-Unsubscribe": "One-Click" });
const statusOf = response => new URL(response.headers.get("location")).searchParams.get("status");

test("GET of the unsubscribe link shows a confirmation form and changes nothing", async () => {
  const { send, writes, queries } = loadUnsubscribe();
  const response = await send("GET", "good-token");
  const html = await response.text();

  assert.equal(response.status, 200);
  assert.match(response.headers.get("content-type"), /text\/html/);
  assert.match(html, /<form method="post">/);
  assert.match(html, /<button type="submit"[^>]*>Unsubscribe<\/button>/);
  assert.match(html, /<input type="hidden" name="confirm" value="true">/);
  assert.doesNotMatch(html, /good-token|You have been unsubscribed/);
  assert.equal(writes.length, 0);
  assert.equal(queries.length, 0);
});

test("HEAD of the unsubscribe link changes nothing", async () => {
  const { send, writes, queries } = loadUnsubscribe();
  assert.equal((await send("HEAD", "good-token")).status, 200);
  assert.equal(writes.length, 0);
  assert.equal(queries.length, 0);
});

test("a GET without a token shows the invalid page", async () => {
  const { send } = loadUnsubscribe();
  assert.equal(statusOf(await send("GET", "")), "invalid");
});

test("the confirmed form deactivates the subscription and redirects to the success page", async () => {
  const { send, writes } = loadUnsubscribe();
  const response = await send("POST", "good-token", confirmation());

  assert.equal(response.status, 303);
  assert.equal(statusOf(response), "success");
  assert.equal(writes.length, 1);
  assert.equal(writes[0].data.is_active, false);
  assert.deepEqual(writes[0].filters, [["id", 7]]);
});

for (const [name, body] of [["form-encoded", oneClick], ["empty", () => undefined]]) {
  test(`a one-click POST with a ${name} body deactivates and returns 200`, async () => {
    const { send, writes } = loadUnsubscribe();
    assert.equal((await send("POST", "good-token", body())).status, 200);
    assert.equal(writes[0].data.is_active, false);
  });
}

for (const [name, token, fail, status, page] of [
  ["a missing token", "", undefined, 400, "invalid"],
  ["an unknown token", "nope", undefined, 404, "invalid"],
  ["a lookup error", "good-token", (table, action) => action === "select", 503, "error"],
  ["an update error", "good-token", (table, action) => action === "update", 503, "error"],
]) {
  test(`unsubscribe reports ${name} without writing`, async () => {
    const { send, writes } = loadUnsubscribe({ fail });
    assert.equal((await send("POST", token, oneClick())).status, status);
    assert.equal(statusOf(await send("POST", token, confirmation())), page);
    assert.equal(writes.length, 0);
  });
}

// The admin client either cannot be built (no service key) or cannot reach the database.
const OUTAGES = {
  "a missing service key": () => { throw new Error("Missing SUPABASE_SERVICE_ROLE_KEY environment variable."); },
  "an unreachable database": () => ({ from() { throw new TypeError("fetch failed"); } }),
};

for (const [outage, createSupabaseAdminClient] of Object.entries(OUTAGES)) {
  const trackingRoute = routePath => {
    const library = compile("../lib/newsletter-tracking.ts", {
      "@/lib/api-logging": { logApiError() {} },
      "@/lib/newsletter": { getAppBaseUrl: () => "https://kicker.example", SEE_ALL_LINK_TITLE: newsletter.SEE_ALL_LINK_TITLE },
      "@/lib/sponsors": { getNewsletterTopSponsor: () => null, getNewsletterMidSponsor: () => null },
      "@/lib/supabase/admin": { createSupabaseAdminClient },
      "next/server": { NextResponse },
    });
    return compile(routePath, { "@/lib/newsletter-tracking": library });
  };

  test(`a click during ${outage} redirects to the homepage`, async () => {
    const { GET } = trackingRoute("../app/api/newsletter/click/route.ts");
    const response = await GET(new Request(`https://kicker.example/api?${new URLSearchParams({ sendLogId: "log-1", url: ARTICLE })}`));

    assert.equal(response.status, 302);
    assert.equal(response.headers.get("location"), HOME);
  });

  test(`an open during ${outage} still returns the pixel`, async () => {
    const { GET } = trackingRoute("../app/api/newsletter/open/route.ts");
    const response = await GET(new Request("https://kicker.example/api?sendLogId=log-1"));

    assert.equal(response.status, 200);
    assert.equal(response.headers.get("content-type"), "image/gif");
  });

  test(`unsubscribe during ${outage} says to try again later`, async () => {
    const { POST } = compile("../app/api/unsubscribe/route.ts", {
      "@/lib/api-logging": { logApiError() {}, logApiInfo() {} },
      "@/lib/request-guard": requestGuard,
      "@/lib/supabase/admin": { createSupabaseAdminClient },
      "next/server": { NextResponse },
    });
    const send = body => POST(new Request("https://kicker.example/api/unsubscribe?token=good-token", { method: "POST", body }));

    assert.equal((await send(oneClick())).status, 503);
    const redirect = await send(confirmation());
    assert.equal(redirect.status, 303);
    assert.equal(statusOf(redirect), "error");
  });
}

for (const [name, routePath] of [["login", "../app/api/auth/login/route.ts"], ["signup", "../app/api/auth/signup/route.ts"]]) {
  test(`${name} logs contain no email address`, async () => {
    const logs = [];
    let failure = null;
    const auth = async () => ({ data: { user: { id: "user-1" }, session: {} }, error: failure });
    const { POST } = compile(routePath, {
      "@/lib/api-logging": { logApiError: (...args) => logs.push(args), logApiInfo: (...args) => logs.push(args) },
      "@/lib/auth-messages": compile("../lib/auth-messages.ts", {}),
      "@/lib/auth-redirect": { authConfirmUrl: () => undefined },
      "@/lib/ratelimit": { async enforceRateLimit() { return null; } },
      "@/lib/request-guard": requestGuard,
      "@/lib/supabase/server": { async createSupabaseServerClient() { return { auth: { signInWithPassword: auth, signUp: auth } }; } },
      "next/server": { NextResponse: { json: (body, init) => Response.json(body, init) } },
    });
    const post = body => POST(new Request("https://kicker.example/api/auth", { method: "POST", headers: { "Content-Type": "application/json" }, body }));
    const credentials = JSON.stringify({ email: "reader@example.com", password: "fixture-password" });

    assert.equal((await post(credentials)).status, 200);
    failure = { name: "AuthApiError", code: "email_address_invalid", message: 'Email address "reader@example.com" is invalid' };
    assert.equal((await post(credentials)).status, 400);
    assert.equal((await post("reader@example.com")).status, 400);

    assert.equal(logs.length, 3);
    assert.doesNotMatch(JSON.stringify(logs), /reader@|fixture-password/);
  });
}
