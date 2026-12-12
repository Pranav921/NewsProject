import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import * as nodeBuffer from "node:buffer";
import * as nodeCrypto from "node:crypto";
import ts from "typescript";
import * as newsletter from "../lib/newsletter.ts";
import * as deliveryMode from "../lib/newsletter-delivery-mode.ts";
import { deduplicateNewsletterArticles } from "../lib/newsletter-deduplication.ts";
import { selectNewsletterArticlesForUser } from "../lib/personalization.ts";

const { webcrypto } = nodeCrypto;
const productionEnv = { NODE_ENV: "production", VERCEL: "1", VERCEL_ENV: "production", CRON_SECRET: "fixture-secret", RESEND_API_KEY: "fixture-key" };
const localEnv = { NODE_ENV: "development", CRON_SECRET: "fixture-secret", RESEND_API_KEY: "fixture-key" };

const fixtureArticle = { title: "Astronauts prepare next space station mission", link: "https://example.com/story", source: "NASA", category: "science", summary: null, publishedAt: new Date().toISOString() };

// `fail` turns a matching query into a database error, `beforeQuery` stands in
// for a concurrent writer, and `maxRows` is the server's row limit.
function loadSender({ migrated = false, providerStatus = 200, lastSent = null, env = productionEnv, token = "fixture-token", providerUrl = "https://api.resend.com/emails", hangFor = null, builtSupabaseUrl = null, articles = [fixtureArticle], history = [], maxRows = 1000, fail = null, beforeQuery = null, provider = null, realHtml = false } = {}) {
  const deliveries = [], writes = [], sorts = [], reads = [], providerRequests = [], errors = [], timeouts = [], rendered = [], tokens = [];
  const subscriptions = ["reader@example.com", "other@example.com"].map((email, index) => ({
    id: index + 1, user_id: null, email, is_active: true, frequency: "daily",
    custom_frequency: null, article_mode: "all_missed", email_format: "standard",
    last_sent_at: lastSent, unsubscribe_token: token,
    ...(migrated ? { sort_order: "category" } : {}),
  }));
  subscriptions.push({ ...subscriptions[0], id: 3, email: "paused@example.com", is_active: false });
  const tables = { newsletter_subscriptions: subscriptions, newsletter_sent_articles: history.map(row => ({ ...row })) };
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
      const matching = () => rows.filter(row => filters.every(([key, value, operator]) => operator === "gte" ? row[key] >= value : row[key] === value));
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
      in() { return this; }, limit() { return this; },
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
    "@/lib/rss": { async getAllNewsItems() { return articles; } },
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
    "@/lib/personalization": { selectNewsletterArticlesForUser },
    "@/lib/supabase/admin": { createSupabaseAdminClient: () => supabase },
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
  runInNewContext(code, { exports, require(name) { assert.ok(imports[name], name); return imports[name]; },
    process: { env: { ...env } },
    URL, Date, Error, AbortSignal: abortSignal, crypto: webcrypto, console: { info() {}, error() {} },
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
  return { handler: exports.GET, deliveries, writes, sorts, reads, providerRequests, errors, timeouts, rendered, tokens, tables, subscriptions };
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
  const { handler, writes, subscriptions } = loadSender({ providerStatus: 503 });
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
  assert.deepEqual(await response.json(), { attempted: 2, eligible_users: 2, failed: 0, partial: 0, sent: 2, skipped: 0 });
  const [{ method, headers }] = providerRequests;
  assert.equal(method, "POST");
  assert.deepEqual(Object.keys(headers), ["Authorization", "Content-Type", "Idempotency-Key", "User-Agent"]);
  assert.equal(headers.Authorization, "Bearer fixture-key");
  assert.deepEqual(deliveries[0], {
    from: "Kicker News <latest@kicker.news>",
    headers: { "List-Unsubscribe": "<https://example.com/unsubscribe>", "List-Unsubscribe-Post": "List-Unsubscribe=One-Click" },
    html: "<p>Newsletter</p>",
    subject: "Kicker News: today's 1 story",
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
      subject: "Kicker News: today's 1 story", htmlBytes: 17,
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
  assert.deepEqual(await response.json(), { attempted: 2, eligible_users: 2, failed: 0, partial: 0, sent: 2, skipped: 0 });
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

test("a provider timeout is recorded as a failure and the next subscriber is still processed", async () => {
  const { handler, deliveries, writes, timeouts } = loadSender({ hangFor: "reader@example.com" });
  const response = await handler(request());
  assert.equal(response.status, 200);
  const body = await response.json();
  assert.deepEqual([body.failed, body.sent], [1, 1]);
  assert.deepEqual(timeouts, [15_000, 15_000]);
  assert.deepEqual(deliveries.map(delivery => delivery.to[0]), ["reader@example.com", "other@example.com"]);
  const log = writes.find(row => row.table === "email_send_logs" && row.payload.status === "failed");
  assert.equal(log.payload.email, "reader@example.com");
  assert.match(log.payload.error, /timeout/);
  const update = writes.find(row => row.table === "newsletter_subscriptions" && row.payload.last_status === "failed");
  assert.match(update.payload.last_error, /timeout/);
  assert.equal(update.payload.last_sent_at, undefined);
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
    assert.equal(providerRequests[0].headers["Idempotency-Key"], `newsletter-1-${subscriptions[0].last_sent_at}`);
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
  ["an error response", () => Response.json({ message: "Unavailable" }, { status: 503 })],
  ["a network error", () => Promise.reject(new TypeError("fetch failed"))],
  ["a timeout", () => Promise.reject(new DOMException("The operation was aborted due to timeout", "TimeoutError"))],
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

test("releasing a claim leaves a newer value written by someone else", async () => {
  const newer = "2099-01-01T00:00:00.000Z";
  const { handler, subscriptions } = loadSender({ provider(tables) {
    tables.newsletter_subscriptions[0].last_sent_at = newer;
    return Response.json({ message: "Unavailable" }, { status: 503 });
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
    assert.deepEqual(await response.json(), { attempted: 1, eligible_users: 1, failed: 0, partial: 1, sent: 1, skipped: 0 });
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
  const articles = [storyAged("new", 1), storyAged("older", 29), storyAged("before-send", 31)];
  const { handler, rendered, subscriptions } = loadSender({ articles });
  subscriptions[0].last_sent_at = hoursAgo(30);
  subscriptions[1].frequency = "weekly";
  assert.equal((await (await handler(request())).json()).sent, 2);
  assert.deepEqual(rendered.map(links => links.map(link => link.split("/").pop())), [["new", "older"], ["new", "older", "before-send"]]);
});

test("only the listed stories are recorded as sent when more than 40 qualify", async () => {
  const articles = Array.from({ length: 45 }, (_, index) => storyAged(`story-${index}`, 1));
  const { handler, deliveries, tables } = loadSender({ articles });
  assert.equal((await (await handler(request(reader))).json()).sent, 1);
  assert.equal(deliveries[0].subject, "Kicker News: today's 40 stories");
  assert.equal(tables.newsletter_sent_articles.length, 40);
});

test("stories left out by the limit are not carried into the next day's email", async t => {
  const previousBaseUrl = process.env.APP_BASE_URL;
  process.env.APP_BASE_URL = "https://example.com";
  t.after(() => { if (previousBaseUrl === undefined) delete process.env.APP_BASE_URL; else process.env.APP_BASE_URL = previousBaseUrl; });
  const articles = Array.from({ length: 45 }, (_, index) => storyAged(`first-${index}`, 1));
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
  assert.match(deliveries[1].html, /3 more stories on Kicker News\.[^]*>See all stories</);
  const recorded = new Set(tables.newsletter_sent_articles.map(row => row.article_link));
  assert.equal(recorded.size, 80);
  assert.ok(unlisted.every(link => !recorded.has(link)));
});

test("the delivery mode helper resolves defaults from the deployment environment", () => {
  const resolve = deliveryMode.resolveNewsletterDeliveryMode;
  assert.deepEqual(resolve({ VERCEL: "1", VERCEL_ENV: "production" }), { ok: true, mode: "live" });
  assert.deepEqual(resolve({ VERCEL: "1", VERCEL_ENV: "production", NEWSLETTER_DELIVERY_MODE: "" }), { ok: true, mode: "live" });
  assert.deepEqual(resolve({ VERCEL_ENV: "production" }), { ok: true, mode: "dry-run" });
  assert.equal(resolve({ VERCEL_ENV: "production", NEWSLETTER_DELIVERY_MODE: "live" }).ok, false);
  assert.deepEqual(resolve({ VERCEL_ENV: "production", NEWSLETTER_DELIVERY_MODE: "live", TEST_NEWSLETTER_EMAIL: "reader@example.com" }), { ok: true, mode: "live" });
  assert.deepEqual(resolve({ NODE_ENV: "production" }), { ok: true, mode: "dry-run" });
  assert.deepEqual(resolve({ VERCEL: "1", VERCEL_ENV: "development" }), { ok: true, mode: "dry-run" });
});
