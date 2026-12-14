import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import path from "node:path";
import test from "node:test";
import { forwardToMailpit, readCaptures, startCaptureServer } from "../e2e/backend/capture-server.ts";
import { backendServerEnv, devServerEnv, SUPABASE_URL } from "../e2e/backend/env.ts";
import { assertIsolatedEnv } from "../e2e/support/guard.ts";
import { detectStack, modeMessage } from "../scripts/dev-local.mjs";
import { startRemoteDev } from "../scripts/dev-remote.mjs";
import { resolveNewsletterDeliveryMode } from "../lib/newsletter-delivery-mode.ts";

const stack = { apiUrl: SUPABASE_URL, anonKey: "anon-fixture", serviceRoleKey: "service-fixture" };
const modes = { accounts: stack, offline: null };
// Commented-out names ("# AI_ASK_CACHE_SECONDS=300") count too.
const exampleNames = [
  ...readFileSync(new URL("../.env.example", import.meta.url), "utf8").matchAll(/^(?:#\s*)?([A-Z][A-Z0-9_]+)=/gm),
].map((match) => match[1]);

test("each mode passes the guard; offline has no accounts and newsletters are never live", () => {
  for (const current of Object.values(modes)) assert.doesNotThrow(() => assertIsolatedEnv(devServerEnv(current)));

  const offline = devServerEnv(null);
  assert.equal(offline.NEXT_PUBLIC_SUPABASE_URL, "http://127.0.0.1:9");
  assert.equal(resolveNewsletterDeliveryMode(offline).mode, "dry-run");

  const accounts = devServerEnv(stack);
  assert.equal(accounts.NEXT_PUBLIC_SUPABASE_URL, SUPABASE_URL);
  assert.equal(accounts.SUPABASE_SERVICE_ROLE_KEY, stack.serviceRoleKey);
  assert.equal(resolveNewsletterDeliveryMode(accounts).mode, "capture");

  for (const env of [offline, accounts]) {
    assert.equal(env.NODE_ENV, "test");
    assert.equal(env.APP_BASE_URL, "http://localhost:3000");
    assert.equal(env.AI_BRIEFING_ENABLED, "false");
    assert.equal(env.KICKER_NEWS_FIXTURE_PATH, "");
  }
  assert.equal(devServerEnv(null, { fixture: true }).KICKER_NEWS_FIXTURE_PATH, path.resolve("e2e/fixtures/news.json"));
});

test("the guard refuses every route to a real service, naming the variable and not the value", () => {
  const refused = [
    ["NEXT_PUBLIC_SUPABASE_URL", "https://project.supabase.co"],
    ["NEXT_PUBLIC_SUPABASE_URL", ""],
    ["RESEND_API_KEY", "re_live_secret"],
    ["RESEND_API_BASE_URL", "https://api.resend.com"],
    ["RESEND_API_BASE_URL", "not a url"],
    ["NEWSLETTER_DELIVERY_MODE", "live"],
    ["VERCEL", "1"],
    ["VERCEL_ENV", "production"],
    ["UPSTASH_REDIS_REST_URL", "https://secret.upstash.io"],
    ["UPSTASH_REDIS_REST_TOKEN", "secret-token"],
    ["ANTHROPIC_API_KEY", "secret-anthropic"],
    ["SENTRY_DSN", "https://secret@sentry.example"],
    ["NEXT_PUBLIC_SENTRY_DSN", "https://secret@sentry.example"],
    ["SENTRY_AUTH_TOKEN", "secret-sentry"],
  ];
  for (const current of Object.values(modes)) {
    for (const [name, value] of refused) {
      assert.throws(() => assertIsolatedEnv({ ...devServerEnv(current), [name]: value }), (error) => {
        assert.ok(error.message.includes(` ${name} `), name);
        assert.ok(!value || !error.message.includes(value), name);
        return true;
      });
    }
  }
});

test("every .env.example name is set or blanked, and no inherited value survives", (t) => {
  assert.ok(exampleNames.includes("SUPABASE_SERVICE_ROLE_KEY") && exampleNames.includes("AI_ASK_CACHE_SECONDS"));
  const saved = { ...process.env };
  t.after(() => {
    for (const name of exampleNames) {
      if (name in saved) process.env[name] = saved[name];
      else delete process.env[name];
    }
  });
  for (const name of exampleNames) process.env[name] = `https://production.example/${name}`;

  for (const current of Object.values(modes)) {
    const built = devServerEnv(current);
    assert.deepEqual(exampleNames.filter((name) => !(name in built)), []);
    // What Next receives: the shell's variables under the built ones.
    const values = Object.values({ ...process.env, ...built });
    assert.deepEqual(values.filter((value) => value?.startsWith("https://production.example/")), []);
  }
});

test("npm run dev and the backend tests differ only in origin, ports, build folder and feed", () => {
  const dev = devServerEnv(stack);
  const backend = backendServerEnv(stack);
  assert.deepEqual(Object.keys(dev).sort(), Object.keys(backend).sort());
  assert.deepEqual(Object.keys(dev).filter((name) => dev[name] !== backend[name]).sort(), [
    "APP_BASE_URL",
    "KICKER_NEWS_E2E_DIST_DIR",
    "KICKER_NEWS_FIXTURE_PATH",
    "NEXT_PUBLIC_APP_BASE_URL",
    "RESEND_API_BASE_URL",
  ]);
});

test("an unreachable stack means offline mode, and the message says how to start it", () => {
  assert.equal(detectStack(() => stack), stack);
  assert.equal(detectStack(() => { throw new Error("not running"); }), null);
  assert.equal(detectStack(() => ({ ...stack, apiUrl: "http://127.0.0.1:54321" })), null);
  assert.match(modeMessage(null), /Docker Desktop.*npm run stack:start/);
});

test("captured newsletters stay on disk and are forwarded to Mailpit", async (t) => {
  const sent = [];
  const mailpit = createServer((request, response) => {
    let body = "";
    request.on("data", (chunk) => (body += chunk));
    request.on("end", () => {
      sent.push({ url: request.url, body: JSON.parse(body) });
      response.end("{}");
    });
  });
  await new Promise((resolve) => mailpit.listen(0, "127.0.0.1", resolve));
  const dir = mkdtempSync(path.join(tmpdir(), "dev-captures-"));
  const mailpitUrl = `http://127.0.0.1:${mailpit.address().port}`;
  const server = await startCaptureServer({ dir, port: 0, forward: (email) => forwardToMailpit(email, mailpitUrl) });
  t.after(async () => {
    await server.close();
    mailpit.close();
    rmSync(dir, { recursive: true, force: true });
  });

  const response = await fetch(`${server.url}/emails`, {
    method: "POST",
    body: JSON.stringify({
      from: "Kicker News <latest@kicker.news>",
      to: ["reader@example.test"],
      subject: "Fixture",
      html: "<p>Hi</p>",
      text: "Hi",
      headers: { "List-Unsubscribe": "<http://localhost:3000/x>" },
    }),
  });

  assert.equal(response.status, 200);
  assert.equal(readCaptures(dir).length, 1);
  assert.deepEqual(sent, [{
    url: "/api/v1/send",
    body: {
      From: { Name: "Kicker News", Email: "latest@kicker.news" },
      To: [{ Email: "reader@example.test" }],
      Subject: "Fixture",
      HTML: "<p>Hi</p>",
      Text: "Hi",
      Headers: { "List-Unsubscribe": "<http://localhost:3000/x>" },
    },
  }]);
});

test("dev:remote warns about production before it starts Next", () => {
  const events = [];
  startRemoteDev([], {
    warn: (message) => events.push(message),
    start: (_command, args) => events.push(args.at(-1)),
  });
  assert.equal(events.length, 2);
  assert.match(events[0], /PRODUCTION database[\s\S]*REAL/);
  assert.equal(events[1], "dev");
});

test("the local stack allows auth redirects to npm run dev and the self-test ports", () => {
  const config = readFileSync(new URL("../e2e/supabase/config.jsonc", import.meta.url), "utf8");
  assert.match(config, /"site_url": "http:\/\/127\.0\.0\.1:3301"/);
  for (const port of [3000, 3301, ...Array.from({ length: 10 }, (_, index) => 3390 + index)]) {
    for (const host of ["127.0.0.1", "localhost"]) assert.ok(config.includes(`"http://${host}:${port}/**"`), `${host}:${port}`);
  }
});
