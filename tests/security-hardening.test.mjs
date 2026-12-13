import assert from "node:assert/strict";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import ts from "typescript";
import { loadAiModule } from "./helpers/load-ai-module.mjs";
import * as apiLogging from "../lib/api-logging.ts";
import { normalizeArticleLink } from "../lib/news-updates.ts";
import * as requestGuard from "../lib/request-guard.ts";
import { parseRssXml } from "../lib/rss.ts";
import { SAVED_ARTICLE_LIMITS, toSavedArticleRow } from "../lib/saved-articles.ts";

const ROOT = fileURLToPath(new URL("..", import.meta.url));
const ORIGIN = "https://kicker.example";

// Every state-changing handler, loaded with dependencies that fail the test if reached.
const GUARDED = [
  ["auth/login", "POST"], ["auth/signup", "POST"], ["auth/reset-password", "POST"], ["auth/update-password", "POST"],
  ["newsletter/subscribe", "POST"],
  ["newsletter-subscriptions", "POST"], ["newsletter-subscriptions", "PUT"], ["newsletter-subscriptions", "DELETE"],
];

function loadGuardedRoute(name) {
  const reached = () => { throw new Error("A refused request must go no further."); };
  const unused = new Proxy({}, { get: () => reached });
  const source = readFileSync(join(ROOT, "app/api", name, "route.ts"), "utf8");
  const imports = Object.fromEntries([...source.matchAll(/from "(@\/lib\/[^"]+)"/g)].map((match) => [match[1], unused]));
  return loadAiModule(`../../app/api/${name}/route.ts`, {
    ...imports,
    "@/lib/request-guard": requestGuard,
    "next/server": { NextResponse: Response },
  });
}

function send(method, headers, body = "{}") {
  return new Request(`${ORIGIN}/api/route`, { method, headers, body });
}

for (const [name, method] of GUARDED) {
  test(`${method} /api/${name} refuses non-JSON and cross-site requests`, async () => {
    const handler = loadGuardedRoute(name)[method];
    const json = { "Content-Type": "application/json" };

    for (const [status, headers] of [
      [415, { "Content-Type": "text/plain" }],
      [415, { "Content-Type": "application/x-www-form-urlencoded" }],
      [415, { "Content-Type": "text/plain; x=application/json" }],
      [403, { ...json, Origin: "https://evil.example" }],
      [403, { ...json, Origin: "null" }],
      [403, { ...json, Origin: "http://kicker.example" }],
      [403, { ...json, "Sec-Fetch-Site": "cross-site" }],
      [403, { "Content-Type": "text/plain", Origin: "https://evil.example" }],
    ]) {
      assert.equal((await handler(send(method, headers))).status, status, JSON.stringify(headers));
    }
  });
}

test("same-origin JSON and clients without an Origin pass", () => {
  const { rejectUnsafeRequest } = requestGuard;
  for (const headers of [
    { "Content-Type": "application/json", Origin: ORIGIN, "Sec-Fetch-Site": "same-origin" },
    { "Content-Type": "Application/JSON; charset=utf-8", Origin: ORIGIN },
    { "Content-Type": "application/json" },
  ]) {
    assert.equal(rejectUnsafeRequest(send("POST", headers)), null, JSON.stringify(headers));
  }
});

test("the app's own origin follows the Host header, not the server's own hostname", () => {
  const request = new Request("http://localhost:3000/api/auth/login", {
    method: "POST",
    headers: { "Content-Type": "application/json", Host: "127.0.0.1:3000", Origin: "http://127.0.0.1:3000" },
  });
  assert.equal(requestGuard.rejectUnsafeRequest(request), null);

  const proxied = new Request("http://localhost:3000/api/auth/login", {
    method: "POST",
    headers: { "Content-Type": "application/json", Host: "kicker.example", "x-forwarded-proto": "https", Origin: ORIGIN },
  });
  assert.equal(requestGuard.rejectUnsafeRequest(proxied), null);
});

test("every state-changing API route is guarded or is a known exemption", () => {
  // AI routes keep their own origin checks; unsubscribe takes mail clients and its own form.
  const exempt = new Set(["ai/ask", "ai/briefing", "unsubscribe"]);
  const changing = readdirSync(join(ROOT, "app/api"), { recursive: true })
    .map((file) => file.replaceAll("\\", "/"))
    .filter((file) => file.endsWith("route.ts"))
    .map((file) => [file.replace(/\/route\.ts$/, ""), readFileSync(join(ROOT, "app/api", file), "utf8")])
    .filter(([, source]) => /export (async )?function (POST|PUT|PATCH|DELETE)\b/.test(source));

  for (const [name, source] of changing) {
    const handlers = source.match(/export (async )?function (POST|PUT|PATCH|DELETE)\b/g).length;
    const checks = source.match(/rejectUnsafeRequest\(request\)/g)?.length ?? 0;
    assert.equal(checks, exempt.has(name) ? 0 : handlers, `/api/${name}`);
  }
});

test("the cron route answers a cross-site, non-JSON request with its own authorization check", () => {
  const source = readFileSync(join(ROOT, "app/api/send-newsletter/route.ts"), "utf8");
  assert.doesNotMatch(source, /request-guard|export (async )?function (POST|PUT|PATCH|DELETE)\b/);
});

test("the one-click and form unsubscribe POSTs are not subject to the checks", async () => {
  const chain = {
    select: () => chain, eq: () => chain, update: () => chain,
    maybeSingle: async () => ({ data: { id: 1 }, error: null }),
    then: (done, failed) => Promise.resolve({ error: null }).then(done, failed),
  };
  const { POST } = loadAiModule("../../app/api/unsubscribe/route.ts", {
    "@/lib/api-logging": { logApiError() {}, logApiInfo() {} },
    "@/lib/request-guard": requestGuard,
    "@/lib/supabase/admin": { createSupabaseAdminClient: () => ({ from: () => chain }) },
    "next/server": { NextResponse: class extends Response {
      static redirect(url, status) { return new Response(null, { status, headers: { location: String(url) } }); }
    } },
  });
  const post = (body) => POST(new Request("http://localhost:3000/api/unsubscribe?token=t", {
    method: "POST", body: new URLSearchParams(body),
    headers: { Host: "127.0.0.1:3000", Origin: "https://mail.example", "Sec-Fetch-Site": "cross-site" },
  }));

  assert.equal((await post({ "List-Unsubscribe": "One-Click" })).status, 200);
  const confirmed = await post({ confirm: "true" });
  assert.equal(confirmed.status, 303);
  // The redirect stays on the origin the form was posted to, as `form-action 'self'` requires.
  assert.equal(confirmed.headers.get("location"), "http://127.0.0.1:3000/unsubscribe/success?status=success");
});

const UNSAFE_LINKS = [
  "javascript:alert(1)", "JavaScript:alert(1)", "  javascript:alert(1)", "java\tscript:alert(1)",
  "data:text/html,<script>alert(1)</script>", "vbscript:msgbox(1)", "file:///etc/passwd",
  "//evil.example/story", "/relative/story", "not a link",
];

test("normalizeArticleLink returns only http and https links", () => {
  for (const link of UNSAFE_LINKS) assert.equal(normalizeArticleLink(link), "", link);
  assert.equal(normalizeArticleLink(" HTTPS://Example.com/story/#top "), "https://example.com/story");
  assert.equal(normalizeArticleLink("http://example.com/story"), "http://example.com/story");
});

test("the RSS parser drops items with a link that is not http or https", () => {
  const item = (link) => `<item><title>Story</title><link><![CDATA[${link}]]></link></item>`;
  const xml = `<rss><channel>${UNSAFE_LINKS.map(item).join("")}${item("https://example.com/kept")}</channel></rss>`;

  assert.deepEqual(parseRssXml(xml, { name: "Feed", url: "https://example.com/rss" }).map((story) => story.link), ["https://example.com/kept"]);
});

function sourceFiles(folder) {
  return readdirSync(join(ROOT, folder), { recursive: true })
    .map((file) => join(ROOT, folder, file))
    .filter((file) => /\.tsx?$/.test(file));
}

// Imports that survive compilation: `import type` is erased.
function runtimeImports(file) {
  const code = ts.transpileModule(readFileSync(file, "utf8"), {
    compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.Preserve },
  }).outputText;
  return ts.preProcessFile(code).importedFiles.flatMap(({ fileName }) => {
    if (!/^(@\/|\.)/.test(fileName)) return [];
    const base = fileName.startsWith("@/") ? join(ROOT, fileName.slice(2)) : resolve(dirname(file), fileName);
    const found = [base, `${base}.ts`, `${base}.tsx`, join(base, "index.ts")].find((path) => /\.tsx?$/.test(path) && existsSync(path));
    return found ? [found] : [];
  });
}

test("no client component imports the admin client, directly or through another module", () => {
  const admin = join(ROOT, "lib/supabase/admin.ts");
  const clients = ["app", "components", "lib"].flatMap(sourceFiles)
    .filter((file) => /^\s*(\/\/.*\n|\/\*[\s\S]*?\*\/\s*)*["']use client["']/.test(readFileSync(file, "utf8")));
  assert.ok(clients.length > 0);

  const seen = new Set(clients);
  for (const file of seen) {
    for (const next of runtimeImports(file)) {
      assert.notEqual(next, admin, `${relative(ROOT, file)} reaches lib/supabase/admin.ts`);
      seen.add(next);
    }
  }
});

test("the admin client refuses to load in a browser", () => {
  const imports = { "@supabase/supabase-js": { createClient() {} }, "@/lib/supabase/env": {}, "./fetch": {} };
  assert.throws(() => loadAiModule("../../lib/supabase/admin.ts", imports, { window: {} }), /server-only/);
  assert.doesNotThrow(() => loadAiModule("../../lib/supabase/admin.ts", imports));
});

const RAW = 'duplicate key value: Key (email)=(reader+news@example.co.uk) already exists in "newsletter_subscriptions"';

test("database errors are logged without addresses", () => {
  const details = apiLogging.getErrorLogDetails({ code: "23505", message: RAW, details: RAW, hint: "Ask reader@example.com" });
  assert.equal(details.code, "23505");
  assert.match(details.message, /Key \(email\)=\(\[address\]\) already exists/);
  assert.doesNotMatch(JSON.stringify(details), /reader|example\./);

  const stack = "at get (C:/app/node_modules/@supabase/postgrest-js/dist/index.js:1:2)";
  assert.equal(apiLogging.getErrorLogDetails({ message: "x", stack }).stack, stack);
  assert.equal(apiLogging.getErrorLogDetails(new Error("bad reader@example.com")).message, "bad [address]");
});

// Fails the lookup, or succeeds with `existing` and then fails every write.
function failingDatabase({ lookupFails, existing }) {
  const error = { code: "XX000", message: RAW };
  const builder = {
    select() { return this; }, eq() { return this; }, update() { return this; },
    async maybeSingle() { return lookupFails ? { data: null, error } : { data: existing, error: null }; },
    async insert() { return { error }; },
    then(done, failed) { return Promise.resolve({ error }).then(done, failed); },
  };
  return { auth: { async getUser() { return { data: { user: { id: "user-1", email: "reader@example.com" } } }; } }, from: () => builder };
}

for (const [name, method] of GUARDED.filter(([route]) => route.startsWith("newsletter"))) {
  test(`${method} /api/${name} answers database failures with a generic message`, async () => {
    const cases = method === "DELETE"
      ? [{}]
      : [{ lookupFails: true }, { existing: null }, { existing: { id: 1, is_active: false } },
        ...(method === "PUT" ? [{ existing: { id: 1, is_active: true } }] : [])];

    for (const scenario of cases) {
      const route = loadAiModule(`../../app/api/${name}/route.ts`, {
        "@/lib/api-logging": { logApiError() {}, logApiInfo() {} },
        "@/lib/newsletter-subscription-settings": await import("../lib/newsletter-subscription-settings.ts"),
        "@/lib/ratelimit": { async enforceRateLimit() { return null; } },
        "@/lib/request-guard": requestGuard,
        "@/lib/supabase/server": { async createSupabaseServerClient() { return failingDatabase(scenario); } },
        "next/server": { NextResponse: Response },
      });
      const response = await route[method](send(method, { "Content-Type": "application/json" }, JSON.stringify({ preferredFrequency: "daily" })));

      assert.equal(response.status, 500, JSON.stringify(scenario));
      assert.match(await response.text(), /Unable to [a-z -]+ right now\./);
    }
  });
}

test("saved-article writes are capped", () => {
  const article = {
    title: "t".repeat(600), link: "https://example.com/story", source: "s".repeat(300),
    summary: "📰".repeat(2100), publishedAt: null,
  };
  const row = toSavedArticleRow(article, "user-1");

  assert.deepEqual(SAVED_ARTICLE_LIMITS, { title: 500, link: 2048, source: 200, summary: 2000 });
  assert.equal(row.title, "t".repeat(500));
  assert.equal(row.source, "s".repeat(200));
  assert.equal(row.summary, "📰".repeat(2000));
  assert.equal(row.article_link, article.link);
  assert.equal(toSavedArticleRow({ ...article, summary: null }, "user-1").summary, null);

  const link = (length) => "https://example.com/".padEnd(length, "a");
  assert.equal(toSavedArticleRow({ ...article, link: link(2048) }, "user-1").article_link, link(2048));
  assert.equal(toSavedArticleRow({ ...article, link: link(2049) }, "user-1"), null);
});
