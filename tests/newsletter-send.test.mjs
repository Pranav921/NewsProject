import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import * as nodeBuffer from "node:buffer";
import * as nodeCrypto from "node:crypto";
import ts from "typescript";
import * as newsletter from "../lib/newsletter.ts";
import * as deliveryMode from "../lib/newsletter-delivery-mode.ts";
import { loadAiModule } from "./helpers/load-ai-module.mjs";
import { deduplicateNewsletterArticles } from "../lib/newsletter-deduplication.ts";
import { excludeAutomatedClicks, selectNewsletterArticlesForUser } from "../lib/personalization.ts";

const { webcrypto } = nodeCrypto;
const productionEnv = { NODE_ENV: "production", VERCEL: "1", VERCEL_ENV: "production", CRON_SECRET: "fixture-secret", RESEND_API_KEY: "fixture-key", APP_BASE_URL: "https://kicker.example" };
const localEnv = { NODE_ENV: "development", CRON_SECRET: "fixture-secret", RESEND_API_KEY: "fixture-key", APP_BASE_URL: "http://localhost:3000" };

const fixtureArticle = { title: "Astronauts prepare next space station mission", link: "https://example.com/story", source: "NASA", category: "science", summary: null, publishedAt: new Date().toISOString() };

// `fail` turns a matching query into a database error, `beforeQuery` stands in
// for a concurrent writer, and `maxRows` is the server's row limit.
// `clock.now` stands in for the time, and `adminError` for a client that cannot
// be created.
function loadSender({ migrated = false, providerStatus = 200, lastSent = null, env = productionEnv, token = "fixture-token", providerUrl = "https://api.resend.com/emails", hangFor = null, builtSupabaseUrl = null, articles = [fixtureArticle], history = [], clicks = [], maxRows = 1000, fail = null, beforeQuery = null, provider = null, realHtml = false, clock = null, adminError = null, feedError = null } = {}) {
  const deliveries = [], writes = [], sorts = [], reads = [], providerRequests = [], errors = [], timeouts = [], rendered = [], tokens = [], delays = [], profiles = [], checkIns = [], flushes = [];
  const subscriptions = ["reader@example.com", "other@example.com"].map((email, index) => ({
    id: index + 1, user_id: null, email, is_active: true, frequency: "daily",
    custom_frequency: null, article_mode: "all_missed", email_format: "standard",
    last_sent_at: lastSent, unsubscribe_token: token,
    ...(migrated ? { sort_order: "category" } : {}),
  }));
  subscriptions.push({ ...subscriptions[0], id: 3, email: "paused@example.com", is_active: false });
  const tables = { newsletter_subscriptions: subscriptions, newsletter_sent_articles: history.map(row => ({ ...row })), email_click_events: clicks.map(row => ({ ...row })) };
  // In memory. Each query runs in one synchronous step, so a conditional update
  // is atomic, and reads return copies, as a real database would.
  const supabase = { from(table) {
    let columns = "*", payload = null, action = null, window = null;
    const filters = [], orders = [];
    const result = () => {
      const query = { table, action, payload, columns, filters };
      beforeQuery?.(query, tables);
      if (fail?.(query)) return { data: null, count: null, error: { message: "fixture database failure" } };
      const rows = (tables[table] ??= []);
      const matching = () => rows.filter(row => filters.every(([key, value, operator]) => operator === "gte" ? row[key] >= value : operator === "in" ? value.includes(row[key]) : row[key] === value));
      if (action) {
        writes.push({ table, action, payload, filters });
        if (action === "insert") {
          rows.push(...[payload].flat().map(row => ({ ...row })));
          return { data: { id: "send-log" }, error: null };
        }
        const updated = matching();
        updated.forEach(row => Object.assign(row, payload));
        return { data: updated.map(row => ({ ...row })), error: null };
      }
      reads.push({ table, columns, filters, window });
      if (table === "newsletter_subscriptions" && !migrated && columns.includes("sort_order")) return { data: null, error: { code: "42703", message: "column newsletter_subscriptions.sort_order does not exist" } };
      const found = matching().sort((a, b) => {
        for (const [key, ascending] of orders) {
          if (a[key] !== b[key]) return (a[key] > b[key] ? 1 : -1) * (ascending ? 1 : -1);
        }
        return 0;
      });
      const [from, to] = window ?? [0, Infinity];
      return { data: found.slice(from, Math.min(to + 1, from + maxRows)).map(row => ({ ...row })), count: found.length, error: null };
    };
    const builder = {
      select(value) { columns = value; return this; },
      eq(key, value) { filters.push([key, value, "eq"]); return this; },
      is(key, value) { filters.push([key, value, "is"]); return this; },
      gte(key, value) { filters.push([key, value, "gte"]); return this; },
      order(key, { ascending = true } = {}) { orders.push([key, ascending]); return this; },
      range(from, to) { window = [from, to]; return this; },
      in(key, values) { filters.push([key, values, "in"]); return this; },
      limit(count) { window = [0, count - 1]; return this; },
      update(value) { action = "update"; payload = value; return this; },
      insert(value) { action = "insert"; payload = value; return this; },
      upsert(value) { action = "upsert"; payload = value; return this; },
      delete() { action = "delete"; return this; },
      async single() { return result(); },
      async maybeSingle() { const { data, error } = result(); return { data: data?.[0] ?? null, error }; },
      then(resolve, reject) { return Promise.resolve().then(result).then(resolve, reject); },
    };
    return builder;
  }, async rpc(name, payload) { writes.push({ table: name, action: "rpc", payload }); return { data: null, error: null }; } };
  const imports = {
    "@/lib/rss": { async getAllNewsItems() { if (feedError) throw feedError; return articles; } },
    "@sentry/nextjs": {
      captureCheckIn(checkIn, config) { checkIns.push(JSON.parse(JSON.stringify({ checkIn, config }))); return "check-in-id"; },
      async flush(timeout) { flushes.push(timeout); return true; },
    },
    "@/lib/sentry": { getSentryEnabled: () => Boolean(env.SENTRY_DSN || env.NEXT_PUBLIC_SENTRY_DSN) },
    "node:buffer": nodeBuffer,
    "node:crypto": nodeCrypto,
    "@/lib/newsletter-delivery-mode": deliveryMode,
    "@/lib/api-logging": { logApiError(...args) { errors.push(args); }, logApiInfo() {} },
    "@/lib/newsletter": { ...newsletter,
      buildNewsletterUnsubscribeUrl: value => { tokens.push(value); return "https://example.com/unsubscribe"; },
      buildNewsletterEmailHtml(...args) { sorts.push(args[5]); rendered.push(args[0].map(item => item.link)); return realHtml ? newsletter.buildNewsletterEmailHtml(...args) : "<p>Newsletter</p>"; },
      buildNewsletterEmailText: () => "Newsletter",
    },
    // Generated fixture stories are near-identical, so grouping would merge them.
    "@/lib/newsletter-deduplication": { deduplicateNewsletterArticles: articles.length > 1 ? items => items : deduplicateNewsletterArticles },
    "@/lib/personalization": { excludeAutomatedClicks, selectNewsletterArticlesForUser(...args) { profiles.push(args[1]); return selectNewsletterArticlesForUser(...args); } },
    "@/lib/supabase/admin": { createSupabaseAdminClient: () => { if (adminError) throw adminError; return supabase; } },
    "next/server": { NextResponse: { json: (body, init) => Response.json(body, init) } },
  };
  const exports = {};
  let code = ts.transpileModule(readFileSync(new URL("../app/api/send-newsletter/route.ts", import.meta.url), "utf8"), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
  // Mimics the Next.js build, which replaces NEXT_PUBLIC_ reads with literals.
  if (builtSupabaseUrl) code = code.replaceAll("process.env.NEXT_PUBLIC_SUPABASE_URL", JSON.stringify(builtSupabaseUrl));
  // Records the requested timeout but expires quickly, so tests do not wait for it.
  const abortSignal = { timeout(ms) {
    timeouts.push(ms);
    const controller = new AbortController();
    setTimeout(() => controller.abort(new DOMException("The operation was aborted due to timeout", "TimeoutError")), 5);
    return controller.signal;
  } };
  const FakeDate = class extends Date {
    constructor(...args) { super(...(args.length ? args : [clock.now])); }
    static now() { return clock.now; }
  };
  runInNewContext(code, { exports, require(name) { assert.ok(imports[name], name); return imports[name]; },
    process: { env: { ...env } },
    URL, Date: clock ? FakeDate : Date, Error, AbortSignal: abortSignal, crypto: webcrypto, console: { info() {}, error() {} },
    // Records the retry wait and returns at once.
    setTimeout(resolve, ms) { delays.push(ms); resolve(); },
    async fetch(url, init) {
      assert.equal(url, providerUrl);
      providerRequests.push(init);
      const delivery = JSON.parse(init.body);
      deliveries.push(delivery);
      if (delivery.to[0] === hangFor) {
        return new Promise((resolve, reject) => init.signal.addEventListener("abort", () => reject(init.signal.reason)));
      }
      if (provider) return provider(tables);
      return Response.json(providerStatus === 200 ? { id: "provider-id" } : { message: "Provider unavailable" }, { status: providerStatus });
    },
  });
  return { handler: exports.GET, routeExports: exports, deliveries, writes, sorts, reads, providerRequests, errors, timeouts, rendered, tokens, tables, subscriptions, delays, profiles, checkIns, flushes };
}
function request(query = "", authorized = true) { return new Request(`https://example.com/api/send-newsletter${query}`, { headers: authorized ? { authorization: "Bearer fixture-secret" } : {} }); }

for (const migrated of [false, true]) {
  test(`scheduled delivery works ${migrated ? "with category preferences" : "before the optional category migration"}`, async () => {
    const { handler, deliveries, writes, sorts } = loadSender({ migrated });
    const response = await handler(request());
    assert.equal(response.status, 200);
    assert.equal((await response.json()).sent, 2);
    assert.equal(deliveries.length, 2);
    assert.deepEqual(sorts, [migrated ? "category" : "default", migrated ? "category" : "default"]);
    assert.equal(writes.filter(row => row.table === "newsletter_sent_articles").length, 2);
    assert.equal(writes.filter(row => row.table === "newsletter_subscriptions" && row.payload.last_status === "sent").length, 2);
  });
}
test("authenticated targeted delivery sends only to the requested active subscription", async () => {
  const { handler, deliveries, reads } = loadSender();
  const response = await handler(request("?email=READER%40example.com"));
  assert.equal((await response.json()).sent, 1);
  assert.deepEqual(deliveries.map(delivery => delivery.to), [["reader@example.com"]]);
  assert.ok(reads.find(row => row.table === "newsletter_subscriptions").filters.some(([key, value]) => key === "email" && value === "reader@example.com"));
});
test("targeted delivery still requires cron authorization", async () => {
  const { handler, deliveries, reads } = loadSender();
  assert.equal((await handler(request("?email=reader@example.com", false))).status, 401);
  assert.equal(deliveries.length, 0);
  assert.equal(reads.length, 0);
});
test("targeted delivery preserves the normal duplicate-send and active-subscription checks", async () => {
  const { handler, deliveries } = loadSender({ lastSent: new Date().toISOString() });
  assert.equal((await (await handler(request("?email=reader@example.com"))).json()).sent, 0);
  assert.equal(deliveries.length, 0);
  assert.equal((await (await handler(request("?email=not-subscribed@example.com"))).json()).sent, 0);
  assert.equal((await (await handler(request("?email=paused@example.com"))).json()).sent, 0);
});
test("provider failure is recorded without marking the subscription as sent", async () => {
  const { handler, writes, subscriptions } = loadSender({ providerStatus: 422 });
  const response = await handler(request("?email=reader@example.com"));
  assert.equal(response.status, 500);
  assert.equal((await response.json()).failed, 1);
  assert.ok(writes.some(row => row.table === "newsletter_subscriptions" && row.payload.last_status === "failed"));
  assert.equal(subscriptions[0].last_sent_at, null);
});

for (const [name, env, authorization] of [
  ["development without a header", localEnv, null],
  ["an unset CRON_SECRET", { ...productionEnv, CRON_SECRET: undefined }, "Bearer undefined"],
  ["an empty CRON_SECRET", { ...localEnv, CRON_SECRET: "" }, "Bearer "],
  ["a wrong secret of the same length", productionEnv, "Bearer fixture-secreT"],
  ["a wrong secret of another length", localEnv, "Bearer wrong"],
]) {
  test(`${name} is unauthorized and sends and writes nothing`, async () => {
    const { handler, deliveries, reads, writes } = loadSender({ env });
    const response = await handler(new Request("https://example.com/api/send-newsletter", { headers: authorization ? { authorization } : {} }));
    assert.equal(response.status, 401);
    assert.deepEqual([deliveries.length, reads.length, writes.length], [0, 0, 0]);
  });
}

test("production defaults to live with the provider request and response unchanged", async () => {
  const { handler, providerRequests, deliveries } = loadSender();
  const response = await handler(request());
  assert.deepEqual(await response.json(), { attempted: 2, eligible_users: 2, failed: 0, partial: 0, remaining: 0, sent: 2, skipped: 0 });
  const [{ method, headers }] = providerRequests;
  assert.equal(method, "POST");
  assert.deepEqual(Object.keys(headers), ["Authorization", "Content-Type", "Idempotency-Key", "User-Agent"]);
  assert.equal(headers.Authorization, "Bearer fixture-key");
  assert.deepEqual(deliveries[0], {
    from: "Kicker News <latest@kicker.news>",
    headers: { "List-Unsubscribe": "<https://example.com/unsubscribe>", "List-Unsubscribe-Post": "List-Unsubscribe=One-Click" },
    html: "<p>Newsletter</p>",
    subject: "Kicker News Daily: 1 story",
    text: "Newsletter",
    to: ["reader@example.com"],
  });
});

for (const [name, env] of [
  ["local development", localEnv],
  ["a Vercel preview", { ...productionEnv, VERCEL_ENV: "preview" }],
  ["a local run with VERCEL_ENV=production", { ...localEnv, VERCEL_ENV: "production" }],
  ["an explicit production dry run", { ...productionEnv, NEWSLETTER_DELIVERY_MODE: "dry-run" }],
  ["a run without a provider key", { ...localEnv, RESEND_API_KEY: undefined }],
]) {
  test(`${name} is a dry run with no provider request and no database writes`, async () => {
    const { handler, deliveries, writes } = loadSender({ env, token: null });
    const response = await handler(request());
    assert.equal(response.status, 200);
    const text = await response.text();
    assert.doesNotMatch(text, /@/);
    const body = JSON.parse(text);
    assert.equal(body.mode, "dry-run");
    assert.equal(body.sent, 0);
    assert.deepEqual(body.subscribers, [1, 2].map(subscriptionId => ({
      subscriptionId, eligible: true, reason: "eligible", articleCount: 1,
      subject: "Kicker News Daily: 1 story", htmlBytes: 17,
    })));
    assert.deepEqual([deliveries.length, writes.length], [0, 0]);
  });
}

test("a dry run reports skipped subscribers without logging them", async () => {
  const { handler, writes } = loadSender({ env: localEnv, lastSent: new Date().toISOString() });
  const body = await (await handler(request())).json();
  assert.equal(body.skipped, 2);
  assert.deepEqual(body.subscribers[0], { subscriptionId: 1, eligible: false, reason: "already-sent-recently", articleCount: 0, subject: null, htmlBytes: null });
  assert.equal(writes.length, 0);
});

for (const [name, env] of [
  ["live outside production without a test address", { ...localEnv, NEWSLETTER_DELIVERY_MODE: "live" }],
  ["live outside production with a blank test address", { ...localEnv, NEWSLETTER_DELIVERY_MODE: "live", TEST_NEWSLETTER_EMAIL: "  " }],
  ["live with VERCEL_ENV=production but no VERCEL=1 or test address", { ...localEnv, VERCEL_ENV: "production", NEWSLETTER_DELIVERY_MODE: "live" }],
  ["pulled production values on a development server", { ...productionEnv, NODE_ENV: "development" }],
  ["VERCEL=1 without VERCEL_ENV",{ ...productionEnv, VERCEL_ENV: undefined }],
  ["VERCEL=1 with an empty VERCEL_ENV", { ...productionEnv, VERCEL_ENV: "", NEWSLETTER_DELIVERY_MODE: "dry-run" }],
  ["an unknown delivery mode", { ...productionEnv, NEWSLETTER_DELIVERY_MODE: "dryrun" }],
]) {
  test(`${name} is refused before any subscriber is loaded`, async () => {
    const { handler, deliveries, reads, writes, errors } = loadSender({ env });
    const response = await handler(request());
    assert.equal(response.status, 500);
    assert.deepEqual([deliveries.length, reads.length, writes.length], [0, 0, 0]);
    assert.equal(errors.length, 1);
  });
}

test("live outside production delivers only to the test address", async () => {
  const env = { ...localEnv, NEWSLETTER_DELIVERY_MODE: "live", TEST_NEWSLETTER_EMAIL: "Reader@example.com" };
  const { handler, deliveries } = loadSender({ env });
  assert.equal((await (await handler(request())).json()).sent, 1);
  assert.equal((await (await handler(request("?email=other@example.com"))).json()).sent, 0);
  assert.deepEqual(deliveries.map(delivery => delivery.to), [["reader@example.com"]]);
});

const captureEnv = { ...localEnv, NEWSLETTER_DELIVERY_MODE: "capture", RESEND_API_BASE_URL: "http://127.0.0.1:3399", NEXT_PUBLIC_SUPABASE_URL: "http://localhost:54321" };
const captureUrl = "http://127.0.0.1:3399/emails";

test("capture sends the live provider request to the loopback server and writes normally", async () => {
  const live = loadSender();
  const capture = loadSender({ env: captureEnv, providerUrl: captureUrl });
  await live.handler(request());
  const response = await capture.handler(request());
  assert.deepEqual(await response.json(), { attempted: 2, eligible_users: 2, failed: 0, partial: 0, remaining: 0, sent: 2, skipped: 0 });
  const comparable = ({ method, headers, body }) => ({ method, body, headers: { ...headers, "Idempotency-Key": typeof headers["Idempotency-Key"] } });
  assert.deepEqual(capture.providerRequests.map(comparable), live.providerRequests.map(comparable));
  const shape = ({ table, action }) => `${table}:${action}`;
  assert.deepEqual(capture.writes.map(shape), live.writes.map(shape));
  assert.equal(capture.providerRequests[0].redirect, "error");
  assert.equal(live.providerRequests[0].redirect, undefined);
});

for (const [name, overrides] of [
  ["in production on Vercel", { VERCEL: "1", VERCEL_ENV: "production" }],
  ["with VERCEL_ENV=production outside Vercel", { VERCEL_ENV: "production" }],
  ["without a provider base URL", { RESEND_API_BASE_URL: undefined }],
  ["to a non-loopback host", { RESEND_API_BASE_URL: "https://api.resend.com" }],
  ["to a host that only starts like loopback", { RESEND_API_BASE_URL: "http://localhost.example.com" }],
  ["over a non-http protocol", { RESEND_API_BASE_URL: "ftp://127.0.0.1:3399" }],
  ["without a Supabase URL", { NEXT_PUBLIC_SUPABASE_URL: undefined }],
  ["with a non-loopback Supabase URL", { NEXT_PUBLIC_SUPABASE_URL: "https://project.supabase.co" }],
]) {
  test(`capture ${name} is refused with nothing read, sent or written`, async () => {
    const { handler, deliveries, reads, writes, errors } = loadSender({ env: { ...captureEnv, ...overrides } });
    const response = await handler(request());
    assert.equal(response.status, 500);
    assert.deepEqual([deliveries.length, reads.length, writes.length], [0, 0, 0]);
    assert.equal(errors.length, 1);
  });
}

test("capture checks the Supabase URL that was built into the app", async () => {
  const { handler, deliveries, reads, writes } = loadSender({ env: captureEnv, builtSupabaseUrl: "https://project.supabase.co" });
  assert.equal((await handler(request())).status, 500);
  assert.deepEqual([deliveries.length, reads.length, writes.length], [0, 0, 0]);
});

test("the delivery mode helper accepts every loopback host for capture", () => {
  for (const url of ["http://localhost:3399", "https://127.0.0.1", "http://[::1]:3399/"]) {
    assert.deepEqual(
      deliveryMode.resolveNewsletterDeliveryMode({ NEWSLETTER_DELIVERY_MODE: "capture", RESEND_API_BASE_URL: url, NEXT_PUBLIC_SUPABASE_URL: url }),
      { ok: true, mode: "capture", providerBaseUrl: url.replace(/\/$/, "") },
    );
  }
});

test("a timeout with a failed retry keeps the claim, records the stories and is reported as unconfirmed", async () => {
  const { handler, deliveries, providerRequests, timeouts, tables, subscriptions } = loadSender({ hangFor: "reader@example.com" });
  const response = await handler(request());
  assert.equal(response.status, 200);
  const body = await response.json();
  assert.deepEqual([body.sent, body.failed, body.partial, body.unconfirmed], [1, 0, 0, 1]);
  assert.deepEqual(body.unconfirmedSubscriptionIds, [1]);
  assert.deepEqual(timeouts, [15_000, 15_000, 15_000]);
  assert.deepEqual(deliveries.map(delivery => delivery.to[0]), ["reader@example.com", "other@example.com", "reader@example.com"]);
  assert.equal(providerRequests[2].body, providerRequests[0].body);
  assert.equal(providerRequests[2].headers["Idempotency-Key"], providerRequests[0].headers["Idempotency-Key"]);
  const log = tables.email_send_logs.find(row => row.email === "reader@example.com");
  assert.equal(log.status, "sent");
  assert.match(log.error, /^provider-response-unknown: .*timeout/);
  assert.equal(subscriptions[0].last_status, "sent");
  assert.match(subscriptions[0].last_error, /^provider-response-unknown/);
  assert.ok(subscriptions[0].last_sent_at);
  // "send-log" is the id the fake database returns for every insert.
  assert.deepEqual(tables.newsletter_sent_articles.filter(row => row.subscription_id === 1).map(row => [row.article_link, row.send_log_id]), [[fixtureArticle.link, "send-log"]]);
});

for (const [name, answer] of [
  ["a replayed 2xx", () => Response.json({ id: "provider-id" })],
  ["a 409", () => Response.json({ name: "concurrent_idempotent_requests" }, { status: 409 })],
]) {
  test(`a timeout, then the end-of-run retry receiving ${name}, is confirmed`, async () => {
    let calls = 0;
    const { handler, providerRequests, tables, subscriptions } = loadSender({ provider: () => ++calls === 1 ? timedOut() : answer() });
    const response = await handler(request(reader));
    assert.equal(response.status, 200);
    assert.deepEqual(await response.json(), { attempted: 1, eligible_users: 1, failed: 0, partial: 0, remaining: 0, sent: 1, skipped: 0 });
    assert.equal(providerRequests.length, 2);
    assert.equal(providerRequests[1].body, providerRequests[0].body);
    assert.equal(providerRequests[1].headers["Idempotency-Key"], providerRequests[0].headers["Idempotency-Key"]);
    assert.deepEqual(tables.email_send_logs.map(row => [row.status, row.error]), [["sent", null]]);
    assert.deepEqual([subscriptions[0].last_status, subscriptions[0].last_error], ["sent", null]);
  });
}

for (const [name, provider] of [
  ["a 5xx", () => Response.json({ message: "Unavailable" }, { status: 503 })],
  ["a network error", () => Promise.reject(new TypeError("fetch failed", { cause: { code: "ECONNRESET" } }))],
  ["a definite rejection on the retry only", null],
]) {
  test(`${name} is unclear: the claim is kept`, async () => {
    let calls = 0;
    const lastSent = twoDaysAgo();
    const { handler, providerRequests, subscriptions } = loadSender({ lastSent, provider: provider ?? (() => ++calls === 1 ? timedOut() : Response.json({ message: "Invalid" }, { status: 422 })) });
    const response = await handler(request(reader));
    assert.equal(response.status, 500);
    assert.equal((await response.json()).unconfirmed, 1);
    assert.equal(providerRequests.length, 2);
    assert.notEqual(subscriptions[0].last_sent_at, lastSent);
    assert.equal(subscriptions[0].last_status, "sent");
    assert.equal((await handler(request(reader))).status, 200);
    assert.equal(providerRequests.length, 2);
  });
}

test("the next day's run does not send to a weekly subscriber after an unclear outcome", async () => {
  const { runAt, providerRequests, subscriptions } = loadClockedSender("2026-01-11T13:00:00.000Z", unavailable);
  subscriptions[0].frequency = "weekly";
  await runAt("2026-01-11T13:00:00.000Z");
  assert.equal(providerRequests.length, 2);
  assert.equal((await (await runAt("2026-01-12T13:00:00.000Z")).json()).skipped, 1);
  assert.equal(providerRequests.length, 2);
});

const addSubscribers = (subscriptions, count) => {
  const [first] = subscriptions;
  subscriptions.length = 0;
  subscriptions.push(...Array.from({ length: count }, (_, index) => ({ ...first, id: index + 1, email: `reader-${index + 1}@example.com` })));
};

test("three unclear outcomes in a row stop the run with later subscribers unclaimed", async () => {
  const { handler, providerRequests, subscriptions } = loadSender({ providerStatus: 503 });
  addSubscribers(subscriptions, 5);
  const response = await handler(request());
  assert.equal(response.status, 500);
  const body = await response.json();
  assert.deepEqual([body.stoppedReason, body.attempted, body.remaining, body.unconfirmed], ["provider-unavailable", 3, 2, 3]);
  assert.equal(providerRequests.length, 6);
  assert.deepEqual(subscriptions.slice(3).map(row => row.last_sent_at), [null, null]);
});

test("a clear response between unclear outcomes restarts the count", async () => {
  let calls = 0;
  const { handler, subscriptions } = loadSender({ provider: () => ++calls === 3 ? Response.json({ id: "provider-id" }) : unavailable() });
  addSubscribers(subscriptions, 5);
  const body = await (await handler(request())).json();
  assert.deepEqual([body.stoppedReason, body.attempted, body.remaining], [undefined, 5, 0]);
});

test("a subscriber is not claimed with under 60 seconds of the budget left", async () => {
  const clock = { now: Date.now() };
  const { handler, deliveries, writes } = loadSender({ clock, beforeQuery({ table }) {
    if (table === "newsletter_sent_articles") clock.now += 180_001;
  } });
  const response = await handler(request());
  assert.equal(response.status, 500);
  assert.equal((await response.json()).remaining, 2);
  assert.deepEqual([deliveries.length, writes.length], [0, 0]);
});

test("no retry is made once the budget is nearly used", async () => {
  const clock = { now: Date.now() };
  const { handler, providerRequests } = loadSender({ clock, provider: () => {
    clock.now += 200_000;
    return unavailable();
  } });
  const body = await (await handler(request(reader))).json();
  assert.equal(body.unconfirmed, 1);
  assert.equal(providerRequests.length, 1);
});

test("the admin client's fetch is bounded", async () => {
  const signals = [];
  const { createSupabaseFetch } = loadAiModule("../../lib/supabase/fetch.ts", {}, { AbortSignal: { any: AbortSignal.any.bind(AbortSignal), timeout(ms) { signals.push(ms); return AbortSignal.timeout(ms); } } });
  let options, sent;
  const { createSupabaseAdminClient } = loadAiModule("../../lib/supabase/admin.ts", {
    "@supabase/supabase-js": { createClient(_url, _key, value) { options = value; } },
    "@/lib/supabase/env": { getSupabaseServiceRoleEnv: () => ({ supabaseUrl: "https://fixture.supabase.co", supabaseServiceRoleKey: "fixture-key" }) },
    "./fetch": { createSupabaseFetch: () => createSupabaseFetch(async (_input, init) => { sent = init; return new Response(); }) },
  });
  createSupabaseAdminClient();
  await options.global.fetch("https://fixture.supabase.co/rest/v1/newsletter_subscriptions");
  assert.deepEqual(signals, [10_000]);
  assert.ok(sent.signal);
});

const reader = "?email=reader@example.com";
const twoDaysAgo = () => new Date(Date.now() - 2 * 24 * 60 * 60 * 1000).toISOString();
const skipReasons = writes => writes.filter(row => row.table === "email_send_logs" && row.payload.status === "skipped").map(row => row.payload.error);

for (const [name, lastSent] of [["never sent", null], ["sent before", twoDaysAgo()]]) {
  test(`two concurrent runs over a subscriber ${name} make one provider call`, async () => {
    const { handler, providerRequests, writes, subscriptions } = loadSender({ lastSent });
    const responses = await Promise.all([handler(request(reader)), handler(request(reader))]);
    assert.deepEqual(responses.map(response => response.status), [200, 200]);
    const bodies = await Promise.all(responses.map(response => response.json()));
    assert.deepEqual(bodies.map(body => body.sent).sort(), [0, 1]);
    assert.deepEqual(bodies.map(body => body.attempted).sort(), [0, 1]);
    assert.equal(providerRequests.length, 1);
    assert.deepEqual(skipReasons(writes), ["claimed-by-another-run"]);
    assert.equal(providerRequests[0].headers["Idempotency-Key"], `newsletter-1-${newsletter.getNewYorkDate(new Date(subscriptions[0].last_sent_at))}`);
  });
}

test("a failed claim write sends nothing and is reported as a failure", async () => {
  const { handler, deliveries, subscriptions } = loadSender({ fail: ({ action, payload }) => action === "update" && Boolean(payload.last_sent_at) });
  const response = await handler(request(reader));
  assert.equal(response.status, 500);
  assert.equal((await response.json()).failed, 1);
  assert.equal(deliveries.length, 0);
  assert.equal(subscriptions[0].last_sent_at, null);
});

for (const [name, provider] of [
  ["a definite 400", () => Response.json({ message: "Invalid" }, { status: 400 })],
  ["a definite rejection", () => Response.json({ message: "Invalid" }, { status: 422 })],
  ["a refused connection", () => Promise.reject(new TypeError("fetch failed", { cause: { code: "ECONNREFUSED" } }))],
]) {
  test(`${name} releases the claim so a later run can deliver`, async () => {
    const lastSent = twoDaysAgo();
    let failing = true;
    const { handler, deliveries, subscriptions } = loadSender({ lastSent, provider: () => failing ? provider() : Response.json({ id: "provider-id" }) });
    assert.equal((await handler(request(reader))).status, 500);
    assert.equal(subscriptions[0].last_sent_at, lastSent);
    assert.equal(subscriptions[0].last_status, "failed");
    failing = false;
    assert.equal((await (await handler(request(reader))).json()).sent, 1);
    assert.equal(deliveries.length, 2);
  });
}

// Runs the sender at chosen instants. January is UTC-5 in New York.
function loadClockedSender(start, provider) {
  const clock = { now: Date.parse(start) };
  const articles = [{ ...fixtureArticle, publishedAt: new Date(clock.now - 60_000).toISOString() }];
  const sender = loadSender({ clock, articles, provider });
  const runAt = async instant => {
    clock.now = Date.parse(instant);
    return sender.handler(request(reader));
  };
  const keys = () => sender.providerRequests.map(init => init.headers["Idempotency-Key"]);
  return { ...sender, runAt, keys };
}
const unavailable = () => Response.json({ message: "Unavailable" }, { status: 503 });
const rejected = () => Response.json({ message: "Invalid" }, { status: 422 });
const timedOut = () => Promise.reject(new DOMException("The operation was aborted due to timeout", "TimeoutError"));

test("the idempotency key changes with the New York day, not the claim time", async () => {
  // 23:30 on 10 January, then 00:30 and 22:00 on 11 January, New York time.
  const instants = ["2026-01-11T04:30:00.000Z", "2026-01-11T05:30:00.000Z", "2026-01-12T03:00:00.000Z"];
  const { runAt, keys, writes } = loadClockedSender(instants[0], rejected);
  for (const instant of instants) await runAt(instant);
  assert.deepEqual(writes.filter(row => row.table === "newsletter_subscriptions" && row.filters.some(([key]) => key === "last_sent_at") && row.payload.last_sent_at).map(row => row.payload.last_sent_at), instants);
  assert.deepEqual(keys(), ["newsletter-1-2026-01-10", "newsletter-1-2026-01-11", "newsletter-1-2026-01-11"]);
});

test("after a rejection, a later run on the same day sends with the same key", async () => {
  let calls = 0;
  const { runAt, keys } = loadClockedSender("2026-01-11T13:00:00.000Z", () => ++calls === 1 ? rejected() : Response.json({ id: "provider-id" }));
  assert.equal((await runAt("2026-01-11T13:00:00.000Z")).status, 500);
  assert.equal((await (await runAt("2026-01-11T18:00:00.000Z")).json()).sent, 1);
  assert.deepEqual(keys(), ["newsletter-1-2026-01-11", "newsletter-1-2026-01-11"]);
});

for (const name of ["invalid_idempotent_request", "concurrent_idempotent_requests"]) {
  test(`a 409 ${name} keeps the claim and sends nothing more`, async () => {
    let calls = 0;
    const { runAt, providerRequests, writes, subscriptions } = loadClockedSender("2026-01-11T13:00:00.000Z", () => ++calls === 1 ? rejected() : Response.json({ name }, { status: 409 }));
    await runAt("2026-01-11T13:00:00.000Z");
    const response = await runAt("2026-01-11T18:00:00.000Z");
    assert.equal(response.status, 200);
    assert.deepEqual(await response.json(), { attempted: 1, eligible_users: 1, failed: 0, partial: 0, remaining: 0, sent: 0, skipped: 1 });
    assert.equal(subscriptions[0].last_sent_at, "2026-01-11T18:00:00.000Z");
    assert.deepEqual(skipReasons(writes), ["idempotency-conflict"]);
    await runAt("2026-01-11T20:00:00.000Z");
    assert.equal(providerRequests.length, 2);
  });
}

test("releasing a claim leaves a newer value written by someone else", async () => {
  const newer = "2099-01-01T00:00:00.000Z";
  const { handler, subscriptions } = loadSender({ provider(tables) {
    tables.newsletter_subscriptions[0].last_sent_at = newer;
    return Response.json({ message: "Invalid" }, { status: 422 });
  } });
  await handler(request(reader));
  assert.equal(subscriptions[0].last_sent_at, newer);
});

test("an accepted email with an unreadable response body counts as sent", async () => {
  const { handler, subscriptions } = loadSender({ provider: () => new Response("not json", { status: 200 }) });
  const response = await handler(request(reader));
  assert.equal(response.status, 200);
  assert.equal((await response.json()).sent, 1);
  assert.ok(subscriptions[0].last_sent_at);
});

for (const [name, fail] of [
  ["the send log", ({ table, action }) => table === "email_send_logs" && action === "insert"],
  ["the sent-article rows", ({ table, action }) => table === "newsletter_sent_articles" && action === "insert"],
  ["the final status", ({ action, payload }) => action === "update" && payload.last_status === "sent"],
]) {
  test(`a delivered email is partial and not sent again when ${name} cannot be written`, async () => {
    const { handler, deliveries, subscriptions } = loadSender({ fail });
    const response = await handler(request(reader));
    assert.equal(response.status, 500);
    assert.deepEqual(await response.json(), { attempted: 1, eligible_users: 1, failed: 0, partial: 1, remaining: 0, sent: 1, skipped: 0 });
    assert.ok(subscriptions[0].last_sent_at);
    assert.equal((await handler(request(reader))).status, 200);
    assert.equal(deliveries.length, 1);
  });
}

test("a token stored first by a concurrent writer is the one in the email", async () => {
  const { handler, deliveries, tokens, subscriptions } = loadSender({ token: null, beforeQuery({ action, payload }, tables) {
    if (action === "update" && payload.unsubscribe_token) tables.newsletter_subscriptions[0].unsubscribe_token = "their-token";
  } });
  assert.equal((await (await handler(request(reader))).json()).sent, 1);
  assert.deepEqual(tokens, ["their-token"]);
  assert.equal(subscriptions[0].unsubscribe_token, "their-token");
  assert.equal(deliveries.length, 1);
});

test("a new token is stored and used in the email", async () => {
  const { handler, tokens, subscriptions } = loadSender({ token: null });
  await handler(request(reader));
  assert.match(subscriptions[0].unsubscribe_token, /^[0-9a-f]{32}$/);
  assert.deepEqual(tokens, [subscriptions[0].unsubscribe_token]);
});

for (const [name, env] of [["a live run", productionEnv], ["a dry run", localEnv]]) {
  test(`${name} skips a subscriber whose sent history cannot be read`, async () => {
    const { handler, deliveries, writes, errors } = loadSender({ env, fail: ({ table, action }) => table === "newsletter_sent_articles" && !action });
    const response = await handler(request(reader));
    assert.equal(response.status, 200);
    const body = await response.json();
    assert.deepEqual([body.skipped, body.attempted, deliveries.length], [1, 0, 0]);
    assert.equal(errors.length, 1);
    if (env === localEnv) {
      assert.equal(body.subscribers[0].reason, "sent-history-unavailable");
      assert.equal(writes.length, 0);
    } else {
      assert.deepEqual(skipReasons(writes), ["sent-history-unavailable"]);
      assert.equal(writes.length, 1);
    }
  });
}

for (const [maxRows, pages] of [[1000, 3], [400, 7]]) {
  test(`every page of sent history is excluded with a server limit of ${maxRows} rows`, async () => {
    const link = index => `https://example.com/sent-${index}`;
    const sent = Array.from({ length: 2500 }, (_, index) => ({ subscription_id: 1, article_link: link(index), sent_at: twoDaysAgo() }));
    const old = { subscription_id: 1, article_link: "https://example.com/old", sent_at: new Date(Date.now() - 9 * 24 * 60 * 60 * 1000).toISOString() };
    const other = { subscription_id: 2, article_link: "https://example.com/other", sent_at: twoDaysAgo() };
    const articles = [...sent, old, other].map(row => ({ ...fixtureArticle, link: row.article_link }));
    const { handler, rendered, reads } = loadSender({ articles, history: [...sent, old, other], maxRows });
    assert.equal((await (await handler(request(reader))).json()).sent, 1);
    assert.deepEqual([...rendered[0]].sort(), [old.article_link, other.article_link]);
    const lookups = reads.filter(row => row.table === "newsletter_sent_articles");
    assert.equal(lookups.length, pages);
    assert.ok(lookups.every(row => row.window[1] - row.window[0] === 999));
  });
}

const hoursAgo = hours => new Date(Date.now() - hours * 60 * 60 * 1000).toISOString();
const storyAged = (name, hours) => ({ ...fixtureArticle, link: `https://example.com/${name}`, publishedAt: hoursAgo(hours) });

test("each subscriber's window starts at their own previous send", async () => {
  // "before-send" is older than the 6 hours before the daily reader's send.
  const articles = [storyAged("new", 1), storyAged("older", 29), storyAged("before-send", 37)];
  const { handler, rendered, subscriptions } = loadSender({ articles });
  subscriptions[0].last_sent_at = hoursAgo(30);
  subscriptions[1].frequency = "weekly";
  assert.equal((await (await handler(request())).json()).sent, 2);
  // The never-sent subscriber is processed first.
  assert.deepEqual(rendered.map(links => links.map(link => link.split("/").pop())), [["new", "older", "before-send"], ["new", "older"]]);
});

test("only the listed stories are recorded as sent when more than 40 qualify", async () => {
  const articles = Array.from({ length: 45 }, (_, index) => storyAged(`story-${index}`, 1));
  const { handler, deliveries, tables } = loadSender({ articles });
  assert.equal((await (await handler(request(reader))).json()).sent, 1);
  assert.equal(deliveries[0].subject, "Kicker News Daily: 40 stories");
  assert.equal(tables.newsletter_sent_articles.length, 40);
});

test("stories left out by the limit and older than the overlap are not carried into the next day's email", async t => {
  const previousBaseUrl = process.env.APP_BASE_URL;
  process.env.APP_BASE_URL = "https://example.com";
  t.after(() => { if (previousBaseUrl === undefined) delete process.env.APP_BASE_URL; else process.env.APP_BASE_URL = previousBaseUrl; });
  const articles = Array.from({ length: 45 }, (_, index) => storyAged(`first-${index}`, 7));
  const { handler, deliveries, rendered, tables, subscriptions } = loadSender({ articles, realHtml: true });
  await handler(request(reader));
  const unlisted = articles.map(article => article.link).filter(link => !rendered[0].includes(link));
  assert.equal(unlisted.length, 5);

  // A day passes: the first send and its stories move 26 hours into the past.
  const dayEarlier = value => new Date(Date.parse(value) - 26 * 60 * 60 * 1000).toISOString();
  subscriptions[0].last_sent_at = dayEarlier(subscriptions[0].last_sent_at);
  tables.newsletter_sent_articles.forEach(row => { row.sent_at = dayEarlier(row.sent_at); });
  articles.forEach(article => { article.publishedAt = dayEarlier(article.publishedAt); });
  articles.push(...Array.from({ length: 43 }, (_, index) => storyAged(`second-${index}`, 1)));

  assert.equal((await (await handler(request(reader))).json()).sent, 1);
  assert.equal(rendered[1].length, 40);
  assert.ok(rendered[1].every(link => link.includes("/second-")));
  assert.match(deliveries[1].html, /3 more stories on Kicker News\.[^]*>See the latest headlines on Kicker News</);
  const recorded = new Set(tables.newsletter_sent_articles.map(row => row.article_link));
  assert.equal(recorded.size, 80);
  assert.ok(unlisted.every(link => !recorded.has(link)));
});

for (const [name, options] of [
  ["a missing APP_BASE_URL", { env: { ...productionEnv, APP_BASE_URL: undefined } }],
  ["a relative APP_BASE_URL", { env: { ...productionEnv, APP_BASE_URL: "/news" } }],
  ["an APP_BASE_URL without a scheme", { env: { ...productionEnv, APP_BASE_URL: "localhost:3000" } }],
  ["a non-http APP_BASE_URL", { env: { ...productionEnv, APP_BASE_URL: "ftp://kicker.example" } }],
  ["a missing APP_BASE_URL in a dry run", { env: { ...localEnv, APP_BASE_URL: "" } }],
  ["a live run without a provider key", { env: { ...productionEnv, RESEND_API_KEY: undefined } }],
  ["a capture run without a provider key", { env: { ...captureEnv, RESEND_API_KEY: undefined } }],
  ["an unusable database client", { adminError: new Error("Missing SUPABASE_SERVICE_ROLE_KEY environment variable.") }],
]) {
  test(`${name} fails the run before any subscriber is processed`, async () => {
    const { handler, deliveries, reads, writes, errors } = loadSender({ token: null, ...options });
    const response = await handler(request());
    assert.equal(response.status, 500);
    assert.deepEqual([deliveries.length, reads.length, writes.length], [0, 0, 0]);
    assert.equal(errors.length, 1);
  });
}

test("the route allows 300 seconds", () => {
  assert.equal(loadSender().routeExports.maxDuration, 300);
});

const daysAgo = days => new Date(Date.now() - days * 24 * 60 * 60 * 1000).toISOString();

test("no subscriber is started after 240 seconds, and those waiting longest go first", async () => {
  const clock = { now: Date.now() };
  // Each send takes 80 seconds, so a fourth would start at exactly 240.
  const { handler, deliveries, writes, subscriptions } = loadSender({ clock, provider: () => {
    clock.now += 80_000;
    return Response.json({ id: "provider-id" });
  } });
  subscriptions.length = 0;
  subscriptions.push(...[["two", 2], ["ten", 10], ["never", null], ["five", 5], ["three", 3]].map(([name, days], index) => ({
    id: index + 1, user_id: null, email: `${name}@example.com`, is_active: true, frequency: "daily",
    article_mode: "all_missed", last_sent_at: days === null ? null : daysAgo(days), unsubscribe_token: "fixture-token",
  })));
  const response = await handler(request());
  assert.equal(response.status, 500);
  const body = await response.json();
  assert.deepEqual([body.sent, body.remaining], [3, 2]);
  assert.deepEqual(deliveries.map(delivery => delivery.to[0]), ["never@example.com", "ten@example.com", "five@example.com"]);
  assert.equal(writes.filter(row => row.table === "email_send_logs").length, 3);
});

test("a dry run cut short by the time budget also reports what remains", async () => {
  const clock = { now: Date.now() };
  const { handler } = loadSender({ env: localEnv, clock, beforeQuery({ table }) {
    if (table === "newsletter_sent_articles") clock.now += 240_000;
  } });
  const response = await handler(request());
  assert.equal(response.status, 500);
  assert.equal((await response.json()).remaining, 1);
});

for (const maxRows of [1000, 400]) {
  test(`all 1,202 subscriptions are read with a server limit of ${maxRows} rows`, async () => {
    const { handler, reads, subscriptions } = loadSender({ env: localEnv, maxRows });
    subscriptions.push(...Array.from({ length: 1200 }, (_, index) => ({ ...subscriptions[0], id: index + 4, email: `reader-${index}@example.com` })));
    const body = await (await handler(request())).json();
    assert.equal(body.subscribers.length, 1202);
    assert.equal(new Set(body.subscribers.map(row => row.subscriptionId)).size, 1202);
    const pages = reads.filter(row => row.table === "newsletter_subscriptions");
    assert.equal(pages.length, Math.ceil(1202 / maxRows));
    assert.ok(pages.every(row => row.window[1] - row.window[0] === 999));
  });
}

test("a subscriber's clicks are all read, however many newer clicks others have", async t => {
  const previousBaseUrl = process.env.APP_BASE_URL;
  process.env.APP_BASE_URL = "https://kicker.example";
  t.after(() => { if (previousBaseUrl === undefined) delete process.env.APP_BASE_URL; else process.env.APP_BASE_URL = previousBaseUrl; });
  const click = (id, email, link, clickedAt) => ({ subscription_id: id, user_id: null, email, article_link: link, article_source: "NASA", clicked_at: clickedAt });
  const theirs = Array.from({ length: 600 }, (_, index) => click(2, "other@example.com", `https://example.com/theirs-${index}`, daysAgo(1)));
  const mine = Array.from({ length: 1100 }, (_, index) => click(1, "reader@example.com", `https://example.com/mine-${index}`, daysAgo(30)));
  const homepage = click(1, "reader@example.com", "https://kicker.example/", daysAgo(30));
  const { handler, profiles } = loadSender({ clicks: [...theirs, ...mine, homepage] });
  await handler(request(reader));
  assert.equal(profiles[0].clickedArticleLinks.length, 1100);
  assert.ok(profiles[0].clickedArticleLinks.every(link => link.includes("/mine-")));
  assert.deepEqual([...profiles[0].clickedSources], ["nasa"]);
});

test("a link scanner's burst of clicks stays out of the profile", async t => {
  const previousBaseUrl = process.env.APP_BASE_URL;
  process.env.APP_BASE_URL = "https://kicker.example";
  t.after(() => { if (previousBaseUrl === undefined) delete process.env.APP_BASE_URL; else process.env.APP_BASE_URL = previousBaseUrl; });
  const click = (link, seconds) => ({ subscription_id: 1, user_id: null, email: "reader@example.com", send_log_id: "log-1", article_link: `https://example.com/${link}`, article_source: "NASA", clicked_at: new Date(Date.parse(daysAgo(1).slice(0, 10)) + seconds * 1000).toISOString() });
  const { handler, profiles } = loadSender({ env: localEnv, clicks: [click("a", 0), click("b", 1), click("c", 2), click("genuine", 600)] });
  await handler(request(reader));
  assert.deepEqual([...profiles[0].clickedArticleLinks], ["https://example.com/genuine"]);
});

test("a story already sent stays out although it falls in the overlap", async () => {
  const articles = [storyAged("sent", 26), storyAged("late", 26)];
  const history = [{ subscription_id: 1, article_link: articles[0].link, sent_at: hoursAgo(24) }];
  const { handler, rendered } = loadSender({ articles, history, lastSent: hoursAgo(24) });
  await handler(request(reader));
  assert.deepEqual(rendered.map(links => [...links]), [[articles[1].link]]);
});

test("a subscriber's account preferences and keywords shape their profile", async () => {
  const { handler, profiles, subscriptions, tables } = loadSender();
  subscriptions[0].user_id = "user-1";
  tables.user_preferences = [{ user_id: "user-1", default_source_filter: "NASA" }, { user_id: "user-2", default_source_filter: "BBC" }];
  tables.user_alert_keywords = [{ user_id: "user-1", keyword: " Space " }, { user_id: "user-2", keyword: "markets" }];
  await handler(request(reader));
  assert.equal(profiles[0].preferredSource, "NASA");
  assert.deepEqual([...profiles[0].alertKeywords], ["space"]);
});

const rateLimited = retryAfter => Response.json({ message: "Too many requests" }, { status: 429, headers: retryAfter === null ? {} : { "Retry-After": retryAfter } });

for (const [retryAfter, delay] of [["3", 3000], [null, 2000], ["soon", 2000], ["60", 10000]]) {
  test(`a rate limit with Retry-After ${retryAfter} waits ${delay} ms and retries with the same key`, async () => {
    let calls = 0;
    const { handler, providerRequests, delays } = loadSender({ provider: () => ++calls === 1 ? rateLimited(retryAfter) : Response.json({ id: "provider-id" }) });
    const response = await handler(request(reader));
    assert.equal(response.status, 200);
    assert.equal((await response.json()).sent, 1);
    assert.deepEqual(delays, [delay]);
    assert.equal(providerRequests.length, 2);
    assert.match(providerRequests[0].headers["Idempotency-Key"], /^newsletter-1-\d{4}-\d{2}-\d{2}$/);
    assert.equal(providerRequests[0].headers["Idempotency-Key"], providerRequests[1].headers["Idempotency-Key"]);
  });
}

test("a second rate limit is recorded as a provider failure", async () => {
  const { handler, providerRequests, writes, subscriptions } = loadSender({ provider: () => rateLimited("1") });
  const response = await handler(request(reader));
  assert.equal(response.status, 500);
  assert.equal((await response.json()).failed, 1);
  assert.equal(providerRequests.length, 2);
  assert.equal(subscriptions[0].last_sent_at, null);
  assert.equal(subscriptions[0].last_status, "failed");
  assert.match(writes.find(row => row.table === "email_send_logs").payload.error, /^Resend error 429/);
});

const sentryEnv = { ...productionEnv, NEXT_PUBLIC_SENTRY_DSN: "https://key@sentry.invalid/1" };

for (const [name, options, status] of [
  ["a successful run", {}, "ok"],
  ["a failed send", { providerStatus: 503 }, "error"],
  ["a configuration failure", { env: { ...sentryEnv, APP_BASE_URL: undefined } }, "error"],
]) {
  test(`${name} checks in to Sentry Crons as ${status}`, async () => {
    const { handler, checkIns, flushes } = loadSender({ env: sentryEnv, ...options });
    await handler(request());
    assert.deepEqual(checkIns.map(entry => entry.checkIn), [
      { monitorSlug: "newsletter-send", status: "in_progress" },
      { checkInId: "check-in-id", monitorSlug: "newsletter-send", status },
    ]);
    assert.deepEqual(checkIns[0].config.schedule, { type: "crontab", value: "0 13 * * *" });
    assert.equal(checkIns[0].config.timezone, "UTC");
    assert.doesNotMatch(JSON.stringify(checkIns), /@/);
    assert.equal(flushes.length, 1);
  });
}

test("a run that throws checks in as error", async () => {
  const { handler, checkIns } = loadSender({ env: sentryEnv, feedError: new Error("feeds down") });
  await assert.rejects(handler(request()), /feeds down/);
  assert.deepEqual(checkIns.map(entry => entry.checkIn.status), ["in_progress", "error"]);
});

test("nothing is sent to Sentry when it is disabled or the request is unauthorized", async () => {
  const disabled = loadSender();
  await disabled.handler(request());
  const unauthorized = loadSender({ env: sentryEnv });
  await unauthorized.handler(request("", false));
  assert.deepEqual([disabled.checkIns.length, disabled.flushes.length, unauthorized.checkIns.length], [0, 0, 0]);
});

test("the delivery mode helper resolves defaults from the deployment environment", () => {
  const resolve = deliveryMode.resolveNewsletterDeliveryMode;
  const production = { NODE_ENV: "production", VERCEL: "1", VERCEL_ENV: "production" };
  assert.deepEqual(resolve(production), { ok: true, mode: "live" });
  assert.deepEqual(resolve({ ...production, NEWSLETTER_DELIVERY_MODE: "" }), { ok: true, mode: "live" });
  assert.deepEqual(resolve({ ...production, NEWSLETTER_DELIVERY_MODE: "dry-run" }), { ok: true, mode: "dry-run" });
  assert.deepEqual(resolve({ ...production, TEST_NEWSLETTER_EMAIL: "reader@example.com" }), { ok: true, mode: "live" });
  assert.deepEqual(resolve({ NODE_ENV: "production", VERCEL: "1", VERCEL_ENV: "preview" }), { ok: true, mode: "dry-run" });
  // Pulled production values without a production build are refused outright.
  for (const NODE_ENV of ["development", "test", undefined]) {
    for (const extra of [{}, { NEWSLETTER_DELIVERY_MODE: "live" }, { NEWSLETTER_DELIVERY_MODE: "dry-run" }, { TEST_NEWSLETTER_EMAIL: "reader@example.com" }]) {
      const decision = resolve({ ...production, NODE_ENV, ...extra });
      assert.equal(decision.ok, false, `${NODE_ENV} ${JSON.stringify(extra)}`);
      assert.match(decision.reason, /production build \(NODE_ENV=production\)/);
    }
  }
  assert.deepEqual(resolve({ VERCEL_ENV: "production" }), { ok: true, mode: "dry-run" });
  assert.equal(resolve({ VERCEL_ENV: "production", NEWSLETTER_DELIVERY_MODE: "live" }).ok, false);
  assert.deepEqual(resolve({ VERCEL_ENV: "production", NEWSLETTER_DELIVERY_MODE: "live", TEST_NEWSLETTER_EMAIL: "reader@example.com" }), { ok: true, mode: "live" });
  assert.deepEqual(resolve({ NODE_ENV: "production" }), { ok: true, mode: "dry-run" });
  assert.deepEqual(resolve({ VERCEL: "1", VERCEL_ENV: "development" }), { ok: true, mode: "dry-run" });
});
