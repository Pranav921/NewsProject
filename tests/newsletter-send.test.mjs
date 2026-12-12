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

function loadSender({ migrated = false, providerStatus = 200, lastSent = null, env = productionEnv, token = "fixture-token", providerUrl = "https://api.resend.com/emails", hangFor = null, builtSupabaseUrl = null } = {}) {
  const deliveries = [], writes = [], sorts = [], reads = [], providerRequests = [], errors = [], timeouts = [];
  const subscriptions = ["reader@example.com", "other@example.com"].map((email, index) => ({
    id: index + 1, user_id: null, email, is_active: true, frequency: "daily",
    custom_frequency: null, article_mode: "all_missed", email_format: "standard",
    last_sent_at: lastSent, unsubscribe_token: token,
    ...(migrated ? { sort_order: "category" } : {}),
  }));
  subscriptions.push({ ...subscriptions[0], id: 3, email: "paused@example.com", is_active: false });
  const supabase = { from(table) {
    let columns = "*", payload = null, action = null;
    const filters = [];
    const result = () => {
      if (action) {
        writes.push({ table, action, payload, filters });
        return { data: { id: "send-log" }, error: null };
      }
      reads.push({ table, columns, filters });
      if (table === "newsletter_subscriptions") {
        if (!migrated && columns.includes("sort_order")) return { data: null, error: { code: "42703", message: "column newsletter_subscriptions.sort_order does not exist" } };
        return { data: subscriptions.filter(row => filters.every(([key, value]) => row[key] === value)), error: null };
      }
      return { data: [], error: null };
    };
    const builder = {
      select(value) { columns = value; return this; },
      eq(key, value) { filters.push([key, value]); return this; },
      in() { return this; }, order() { return this; }, limit() { return this; },
      update(value) { action = "update"; payload = value; return this; },
      insert(value) { action = "insert"; payload = value; return this; },
      upsert(value) { action = "upsert"; payload = value; return this; },
      delete() { action = "delete"; return this; },
      async single() { return result(); },
      then(resolve, reject) { return Promise.resolve(result()).then(resolve, reject); },
    };
    return builder;
  }, async rpc(name, payload) { writes.push({ table: name, action: "rpc", payload }); return { data: null, error: null }; } };
  const article = { title: "Astronauts prepare next space station mission", link: "https://example.com/story", source: "NASA", category: "science", summary: null, publishedAt: new Date().toISOString() };
  const imports = {
    "@/lib/rss": { async getAllNewsItems() { return [article]; } },
    "node:buffer": nodeBuffer,
    "node:crypto": nodeCrypto,
    "@/lib/newsletter-delivery-mode": deliveryMode,
    "@/lib/api-logging": { logApiError(...args) { errors.push(args); }, logApiInfo() {} },
    "@/lib/newsletter": { ...newsletter,
      buildNewsletterUnsubscribeUrl: () => "https://example.com/unsubscribe",
      buildNewsletterEmailHtml(...args) { sorts.push(args[5]); return "<p>Newsletter</p>"; },
      buildNewsletterEmailText: () => "Newsletter",
    },
    "@/lib/newsletter-deduplication": { deduplicateNewsletterArticles },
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
      return Response.json(providerStatus === 200 ? { id: "provider-id" } : { message: "Provider unavailable" }, { status: providerStatus });
    },
  });
  return { handler: exports.GET, deliveries, writes, sorts, reads, providerRequests, errors, timeouts };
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
  const { handler, writes } = loadSender({ providerStatus: 503 });
  const response = await handler(request("?email=reader@example.com"));
  assert.equal((await response.json()).failed, 1);
  assert.ok(writes.some(row => row.table === "newsletter_subscriptions" && row.payload.last_status === "failed"));
  assert.ok(!writes.some(row => row.table === "newsletter_subscriptions" && row.payload.last_sent_at));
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
  assert.deepEqual(await response.json(), { attempted: 2, eligible_users: 2, failed: 0, sent: 2, skipped: 0 });
  const [{ method, headers }] = providerRequests;
  assert.equal(method, "POST");
  assert.deepEqual(Object.keys(headers), ["Authorization", "Content-Type", "Idempotency-Key", "User-Agent"]);
  assert.equal(headers.Authorization, "Bearer fixture-key");
  assert.deepEqual(deliveries[0], {
    from: "Kicker News <latest@kicker.news>",
    headers: { "List-Unsubscribe": "<https://example.com/unsubscribe>", "List-Unsubscribe-Post": "List-Unsubscribe=One-Click" },
    html: "<p>Newsletter</p>",
    subject: "Kicker News: 1 story from the last 24 hours",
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
      subject: "Kicker News: 1 story from the last 24 hours", htmlBytes: 17,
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
  assert.deepEqual(await response.json(), { attempted: 2, eligible_users: 2, failed: 0, sent: 2, skipped: 0 });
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
  const body = await (await handler(request())).json();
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
