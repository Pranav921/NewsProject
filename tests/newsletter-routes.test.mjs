import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import ts from "typescript";
import * as subscriptionSettings from "../lib/newsletter-subscription-settings.ts";
import * as deliveryMode from "../lib/newsletter-delivery-mode.ts";
import * as requestGuard from "../lib/request-guard.ts";

// Compile the real route with boundary mocks so no database or emails are touched.
function loadRoute(routePath, { existing = null, user = { id: "user-1", email: "USER@example.com" }, writeError = null } = {}) {
  const writes = [];
  const scopes = [];
  const builder = {
    select() { return this; },
    eq(key, value) { scopes.push([key, value]); return this; },
    async maybeSingle() { return { data: existing, error: null }; },
    update(data) { writes.push({ action: "update", data }); return this; },
    async insert(data) { writes.push({ action: "insert", data }); return { error: writeError }; },
    then(resolve, reject) { return Promise.resolve({ error: writeError }).then(resolve, reject); },
  };
  const supabase = { auth: { async getUser() { return { data: { user } }; } }, from(table) { assert.equal(table, "newsletter_subscriptions"); return builder; } };
  const imports = {
    "@/lib/newsletter-subscription-settings": subscriptionSettings,
    "@/lib/api-logging": { logApiError() {}, logApiInfo() {} },
    "@/lib/ratelimit": { async enforceRateLimit() { return null; } },
    "@/lib/request-guard": requestGuard,
    "@/lib/supabase/server": { async createSupabaseServerClient() { return supabase; } },
    "next/server": { NextResponse: { json: (body, init) => Response.json(body, init) } },
  };
  const code = ts.transpileModule(readFileSync(new URL(routePath, import.meta.url), "utf8"), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
  const exports = {};
  runInNewContext(code, { exports, require(name) { assert.ok(imports[name], `Unexpected dependency ${name}`); return imports[name]; }, Date });
  return { handlers: exports, writes, scopes };
}
function request(body) { return new Request("https://example.com/api/newsletter-subscriptions", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }); }

function loadHealth({ env = {}, logs = [], error = null, adminError = null, clock = { now: 0 }, queries = [] } = {}) {
  const admin = { from(table) {
    assert.equal(table, "email_send_logs");
    queries.push(clock.now);
    let rows = logs;
    return {
      select(columns) { assert.equal(columns, "sent_at"); return this; },
      eq(key, value) { rows = rows.filter(row => row[key] === value); return this; },
      order(key, { ascending }) { rows = [...rows].sort((a, b) => a[key].localeCompare(b[key]) * (ascending ? 1 : -1)); return this; },
      limit(count) { rows = rows.slice(0, count); return this; },
      async maybeSingle() { return error ? { data: null, error } : { data: rows[0] ? { sent_at: rows[0].sent_at } : null, error: null }; },
    };
  } };
  const imports = {
    "@/lib/api-logging": { logApiError() {} },
    "@/lib/newsletter-delivery-mode": deliveryMode,
    "@/lib/supabase/admin": { createSupabaseAdminClient: () => { if (adminError) throw adminError; return admin; } },
    "next/server": { NextResponse: { json: (body, init) => Response.json(body, init) } },
  };
  const code = ts.transpileModule(readFileSync(new URL("../app/api/health/newsletter/route.ts", import.meta.url), "utf8"), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
  const exports = {};
  runInNewContext(code, { exports, require(name) { assert.ok(imports[name], `Unexpected dependency ${name}`); return imports[name]; }, process: { env }, URL, Error, Date: { now: () => clock.now } });
  return exports.GET;
}

const productionHealthEnv = { NODE_ENV: "production", VERCEL: "1", VERCEL_ENV: "production",APP_BASE_URL: "https://kicker.example", RESEND_API_KEY: "fixture-key" };
const sendLog = (status, sent_at) => ({ id: "private-id", email: "reader@example.com", status, sent_at });

test("newsletter health reports the delivery settings and the last successful send", async () => {
  const get = loadHealth({ env: productionHealthEnv, logs: [sendLog("sent", "2026-04-13T13:00:00.000Z"), sendLog("sent", "2026-04-14T13:00:00.000Z"), sendLog("failed", "2026-04-15T13:00:00.000Z")] });
  const response = await get();
  assert.equal(response.status, 200);
  assert.equal(response.headers.get("Cache-Control"), "no-store");
  assert.deepEqual(await response.json(), {
    appBaseUrlConfigured: true, deliveryMode: "live", lastSuccessfulSendAt: "2026-04-14T13:00:00.000Z",
    ok: true, resendConfigured: true, testGateActive: false,
  });
});

test("newsletter health reports an active test gate and no send yet", async () => {
  const response = await loadHealth({ env: { TEST_NEWSLETTER_EMAIL: "reader@example.com" }, logs: [sendLog("skipped", "2026-04-14T13:00:00.000Z")] })();
  assert.equal(response.status, 200);
  const text = await response.text();
  assert.doesNotMatch(text, /@|private-id/);
  assert.deepEqual(JSON.parse(text), {
    appBaseUrlConfigured: false, deliveryMode: "dry-run", lastSuccessfulSendAt: null,
    ok: true, resendConfigured: false, testGateActive: true,
  });
});

for (const [name, options] of [
  ["a query fails", { error: { message: "fixture database failure" } }],
  ["no client can be created", { adminError: new Error("Missing SUPABASE_SERVICE_ROLE_KEY environment variable.") }],
]) {
  test(`newsletter health returns 503 when ${name}`, async () => {
    const response = await loadHealth({ env: productionHealthEnv, ...options })();
    assert.equal(response.status, 503);
    const body = await response.json();
    assert.deepEqual([body.ok, body.lastSuccessfulSendAt], [false, null]);
  });
}

test("newsletter health queries the database once per 30 seconds and again after expiry", async () => {
  const clock = { now: 1_000 };
  const queries = [];
  const logs = [sendLog("sent", "2026-04-13T13:00:00.000Z")];
  const get = loadHealth({ env: productionHealthEnv, logs, clock, queries });
  const lastSend = async () => (await (await get()).json()).lastSuccessfulSendAt;

  // Requests that arrive together share the one query.
  assert.deepEqual(await Promise.all([lastSend(), lastSend()]), ["2026-04-13T13:00:00.000Z", "2026-04-13T13:00:00.000Z"]);
  logs.push(sendLog("sent", "2026-04-14T13:00:00.000Z"));
  clock.now += 29_999;
  assert.equal(await lastSend(), "2026-04-13T13:00:00.000Z");
  assert.deepEqual(queries, [1_000]);

  clock.now += 1;
  assert.equal(await lastSend(), "2026-04-14T13:00:00.000Z");
  assert.deepEqual(queries, [1_000, 31_000]);
});

test("newsletter health caches a failed database check with its 503", async () => {
  const clock = { now: 0 };
  const queries = [];
  const get = loadHealth({ env: productionHealthEnv, error: { message: "fixture database failure" }, clock, queries });
  assert.deepEqual([(await get()).status, (await get()).status, queries.length], [503, 503, 1]);
  clock.now = 30_000;
  assert.deepEqual([(await get()).status, queries.length], [503, 2]);
});

test("analytics counts delivered articles from sent runs only", async () => {
  const log = (status, article_count) => ({ subscription_id: 17, email: "user@example.com", status, error: null, article_count, sent_at: `2026-04-14T13:00:0${article_count % 10}.000Z` });
  const tables = {
    newsletter_subscriptions: [{ id: 17, user_id: "user-1", email: "user@example.com", frequency: "daily", is_active: true }],
    email_send_logs: [log("sent", 3), log("sent", 4), log("skipped", 25), log("failed", 16)],
  };
  const admin = { from(table) {
    const result = { data: tables[table] ?? [], error: null };
    return { select() { return this; }, eq() { return this; }, in() { return this; }, then(resolve, reject) { return Promise.resolve(result).then(resolve, reject); } };
  } };
  const imports = {
    "@/lib/api-logging": { logApiError() {}, logApiInfo() {} },
    "@/lib/supabase/admin": { createSupabaseAdminClient: () => admin },
    "@/lib/supabase/server": { async createSupabaseServerClient() { return { auth: { async getUser() { return { data: { user: { id: "user-1", email: "user@example.com" } } }; } } }; } },
    "next/server": { NextResponse: { json: (body, init) => Response.json(body, init) } },
  };
  const code = ts.transpileModule(readFileSync(new URL("../app/api/email-analytics/route.ts", import.meta.url), "utf8"), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
  const exports = {};
  runInNewContext(code, { exports, require(name) { assert.ok(imports[name], `Unexpected dependency ${name}`); return imports[name]; }, URL, Date });
  const body = await (await exports.GET(new Request("https://example.com/api/email-analytics"))).json();
  assert.equal(body.overview[0].total_articles_sent, 7);
  assert.equal(body.overview[0].total_skipped, 1);
  assert.equal(body.overview[0].total_failed, 1);
});

const { getValidatedNewsletterSettings, toNewsletterCadence } = subscriptionSettings;
const REJECTED_FREQUENCIES = ["hourly", "custom", "monthly", "", 24, undefined];

test("newsletter settings accept daily and weekly only, and name the rejected field", () => {
  for (const frequency of ["daily", "weekly"]) {
    for (const field of ["frequency", "preferredFrequency"]) {
      const result = getValidatedNewsletterSettings({ [field]: frequency });
      assert.deepEqual([result.status, result.frequency, result.customFrequency], [200, frequency, null]);
    }
  }
  for (const frequency of REJECTED_FREQUENCIES) {
    const result = getValidatedNewsletterSettings({ frequency, customFrequency: "3" });
    assert.equal(result.status, 400, String(frequency));
    assert.match(result.errorMessage, /^Frequency /);
  }
});

test("legacy stored frequencies read as daily", () => {
  assert.deepEqual(["hourly", "custom", "daily", "weekly", null].map(toNewsletterCadence), ["daily", "daily", "daily", "weekly", "daily"]);
});

for (const [routePath, methods] of [["../app/api/newsletter-subscriptions/route.ts", ["POST", "PUT"]], ["../app/api/newsletter/subscribe/route.ts", ["POST"]]]) {
  for (const method of methods) {
    test(`${routePath} ${method} accepts daily and weekly and rejects anything else without writes`, async () => {
      for (const frequency of ["daily", "weekly"]) {
        const { handlers, writes } = loadRoute(routePath);
        assert.equal((await handlers[method](request({ preferredFrequency: frequency }))).status, 200);
        assert.deepEqual([writes[0].data.frequency, writes[0].data.custom_frequency], [frequency, null]);
      }
      for (const frequency of REJECTED_FREQUENCIES) {
        const { handlers, writes } = loadRoute(routePath);
        const response = await handlers[method](request({ preferredFrequency: frequency, customFrequency: "3" }));
        assert.equal(response.status, 400, String(frequency));
        const body = await response.json();
        assert.match(body.error ?? body.message, /^Frequency /);
        assert.equal(writes.length, 0);
      }
    });
    for (const stored of ["hourly", "custom"]) {
      test(`${routePath} ${method} resubscribes a ${stored} row as daily and keeps its article mode and format`, async () => {
        const existing = { id: 17, is_active: false, frequency: stored, article_mode: "personalized", email_format: "compact" };
        const { handlers, writes } = loadRoute(routePath, { existing });
        const response = await handlers[method](request({ preferredFrequency: toNewsletterCadence(existing.frequency), sortOrder: "default" }));
        assert.equal(response.status, 200);
        assert.equal(writes.length, 1);
        assert.equal(writes[0].action, "update");
        assert.deepEqual([writes[0].data.frequency, writes[0].data.custom_frequency, writes[0].data.is_active], ["daily", null, true]);
        for (const column of ["article_mode", "email_format", "unsubscribe_token", "last_sent_at"]) {
          assert.ok(!(column in writes[0].data), `${column} must keep its stored value`);
        }
      });
    }
    test(`${routePath} ${method} uses the session email, not the request's`, async () => {
      const { handlers, writes } = loadRoute(routePath);
      await handlers[method](request({ preferredFrequency: "daily", email: "someone-else@example.com" }));
      assert.equal(writes[0].data.email, "user@example.com");
    });
    for (const existing of [null, { id: 17, is_active: false }, ...(method === "PUT" ? [{ id: 17, is_active: true }] : [])]) {
      test(`${routePath} ${method} persists category order on ${existing ? existing.is_active ? "update" : "reactivation" : "insert"}`, async () => {
        const { handlers, writes, scopes } = loadRoute(routePath, { existing });
        const response = await handlers[method](request({ preferredFrequency: "weekly", sortOrder: "category", emailFormat: "compact", articleMode: "all_missed" }));
        assert.equal(response.status, 200);
        assert.equal(writes.length, 1);
        assert.equal(writes[0].data.sort_order, "category");
        assert.equal(writes[0].data.frequency, "weekly");
        assert.equal(writes[0].data.email_format, "compact");
        assert.equal(writes[0].data.user_id, "user-1");
        assert.ok(scopes.some(([key, value]) => key === "email" && value === "user@example.com"));
        if (existing) assert.ok(scopes.some(([key, value]) => key === "id" && value === 17));
      });
    }
    test(`${routePath} ${method} rejects invalid ordering without writes`, async () => {
      const { handlers, writes } = loadRoute(routePath);
      const response = await handlers[method](request({ preferredFrequency: "daily", sortOrder: "unsafe" }));
      assert.equal(response.status, 400);
      assert.equal(writes.length, 0);
    });
    test(`${routePath} ${method} requires authentication`, async () => {
      const { handlers, writes } = loadRoute(routePath, { user: null });
      assert.equal((await handlers[method](request({ preferredFrequency: "daily", sortOrder: "category" }))).status, 401);
      assert.equal(writes.length, 0);
    });
    test(`${routePath} ${method} reports a database write failure`, async () => {
      const { handlers } = loadRoute(routePath, { writeError: { message: "Write failed" } });
      assert.equal((await handlers[method](request({ preferredFrequency: "daily", sortOrder: "category" }))).status, 500);
    });
  }
}
