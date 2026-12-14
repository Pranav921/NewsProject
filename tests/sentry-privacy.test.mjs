import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import test from "node:test";
import * as privacy from "../lib/sentry.ts";
import { loadAiModule } from "./helpers/load-ai-module.mjs";

test("Sentry error/transaction/span hooks drop questions, payloads, credentials and arbitrary nested context", () => {
  const privateText = "PRIVATE_QUESTION_PROMPT_ARTICLE_RESPONSE_COOKIE_KEY";
  for (const type of [undefined, "transaction"]) {
    const event = { type, event_id: "a".repeat(32), timestamp: 123, level: "error", platform: "node",
      message: privateText, logentry: { message: privateText }, exception: { values: [{ value: privateText, stacktrace: { frames: [{ vars: { question: privateText } }] } }] },
      request: { url: `https://user:${privateText}@example.test/api/ai/ask?q=${privateText}`, data: { question: privateText }, cookies: privateText,
        headers: { Authorization: privateText, Cookie: privateText, "X-API-Key": privateText } },
      user: { email: privateText }, extra: { raw: privateText }, tags: { anything: privateText },
      contexts: { arbitrary: { question: privateText }, trace: { trace_id: "a".repeat(32), span_id: "b".repeat(16), data: privateText } },
      breadcrumbs: [{ message: privateText }], spans: [{ data: { request_body: privateText } }], transaction: privateText,
    };
    const hint = { attachments: [{ filename: "question.txt", data: privateText }] };
    const safe = privacy.sanitizeSentryEvent(event, hint);
    assert.doesNotMatch(JSON.stringify(safe), /PRIVATE_|Authorization|Cookie|question\.txt/);
    assert.equal(hint.attachments.length, 0); assert.equal(safe.event_id, event.event_id);
    assert.equal(safe.contexts.trace.trace_id, "a".repeat(32));
    assert.equal(event.message, privateText, "do not mutate the original error/payload");
  }
  const span = privacy.sanitizeSentrySpan({ trace_id: "a".repeat(32), span_id: "b".repeat(16), start_timestamp: 1, timestamp: 2,
    description: privateText, data: { body: privateText }, unknown: privateText });
  assert.doesNotMatch(JSON.stringify(span), /PRIVATE_/);
  assert.equal(privacy.sentryPrivacyOptions.beforeBreadcrumb({ message: privateText }), null);
  assert.equal(privacy.sentryPrivacyOptions.beforeSendLog({ body: privateText }), null);
});

const errorEvent = (type, frames) => ({ exception: { values: [{ type, value: "PRIVATE_value", stacktrace: { frames } }] } });
const frame = (filename, name, extra = {}) => ({ filename, function: name, lineno: 3, colno: 7, in_app: true, ...extra });

test("error events keep only exception types and allowlisted frame fields, with app-relative paths", () => {
  const safe = privacy.sanitizeSentryEvent(errorEvent("TypeError", [
    frame("C:\\Users\\PRIVATE_name\\app\\site\\app\\api\\route.ts", "GET", { abs_path: "PRIVATE_abs", module: "PRIVATE_module",
      pre_context: ["PRIVATE_pre"], context_line: "PRIVATE_line", post_context: ["PRIVATE_post"], vars: { key: "PRIVATE_var" } }),
    frame("https://PRIVATE_host.example/_next/static/chunks/page.js?q=PRIVATE_query", "render"),
    frame("file:///home/PRIVATE_name/site/node_modules/next/dist/server.js", "run", { in_app: false }),
    frame("/Users/PRIVATE_name/site/proxy.ts", "proxy"),
    frame("data:text/javascript,PRIVATE_source.js", "https://PRIVATE_function"),
  ]));

  assert.doesNotMatch(JSON.stringify(safe), /PRIVATE_/);
  const [exception] = safe.exception.values;
  assert.deepEqual(Object.keys(exception), ["type", "stacktrace"]);
  assert.equal(exception.type, "TypeError");
  assert.deepEqual(exception.stacktrace.frames.map((f) => f.filename),
    ["app/api/route.ts", "_next/static/chunks/page.js", "node_modules/next/dist/server.js", "proxy.ts", undefined]);
  assert.deepEqual(JSON.parse(JSON.stringify(exception.stacktrace.frames[0])),
    { function: "GET", filename: "app/api/route.ts", lineno: 3, colno: 7, in_app: true });
});

test("errors are fingerprinted by type and the in-app frame nearest the throw", () => {
  const fingerprint = (type, frames) => privacy.sanitizeSentryEvent(errorEvent(type, frames)).fingerprint;
  const entry = frame("/srv/lib/entry.js", "entry");
  const library = frame("/srv/node_modules/dep/index.js", "throwIt", { in_app: false });
  const first = fingerprint("TypeError", [entry, frame("/srv/lib/a.js", "readA"), library]);

  assert.deepEqual(first, ["TypeError", "lib/a.js", "readA"]);
  assert.notDeepEqual(fingerprint("TypeError", [entry, frame("/srv/lib/b.js", "readB"), library]), first);
  assert.notDeepEqual(fingerprint("RangeError", [entry, frame("/srv/lib/a.js", "readA")]), first);
  assert.deepEqual(fingerprint("TypeError", [library]), ["TypeError"]);
  assert.deepEqual(privacy.sanitizeSentryEvent({ message: "PRIVATE_message" }).fingerprint, ["sanitized-application-error"]);
});

test("only NEXT_PUBLIC_SENTRY_DSN enables Sentry, in the check-in rule and all three initializations", () => {
  const dsn = "https://key@example.invalid/1";
  for (const [env, enabled] of [[{}, false], [{ SENTRY_DSN: dsn }, false], [{ NEXT_PUBLIC_SENTRY_DSN: " " }, false],
    [{ NEXT_PUBLIC_SENTRY_DSN: dsn }, true]]) {
    const globals = { process: { env } };
    assert.equal(loadAiModule("../../lib/sentry.ts", {}, globals).getSentryEnabled(), enabled);
  }
  for (const path of ["../../sentry.server.config.ts", "../../sentry.edge.config.ts", "../../instrumentation-client.ts"]) {
    const initialized = (env) => {
      let options;
      loadAiModule(path, { "@sentry/nextjs": { init(value) { options = value; } }, "./lib/sentry": privacy }, { process: { env } });
      return options.dsn;
    };
    assert.ok(!initialized({ SENTRY_DSN: dsn }), path);
    assert.equal(initialized({ NEXT_PUBLIC_SENTRY_DSN: dsn }), dsn, path);
    // The server and edge SDKs read SENTRY_DSN themselves when dsn is undefined.
    if (path !== "../../instrumentation-client.ts") assert.equal(initialized({ SENTRY_DSN: dsn }), "", path);
  }
});

test("Sentry privacy hooks are actually registered in server, edge and browser initialization; no replay or logs", () => {
  for (const path of ["../../sentry.server.config.ts", "../../sentry.edge.config.ts", "../../instrumentation-client.ts"]) {
    let options;
    loadAiModule(path, { "@sentry/nextjs": { init(value) { options = value; } }, "./lib/sentry": privacy });
    assert.equal(options.beforeSend, privacy.sanitizeSentryEvent);
    assert.equal(options.beforeSendTransaction, privacy.sanitizeSentryEvent);
    assert.equal(options.beforeSendSpan, privacy.sanitizeSentrySpan);
    assert.equal(options.sendDefaultPii, false); assert.equal(options.enableLogs, false);
    assert.equal(options.integrations, privacy.withoutSessionIntegrations); assert.equal(options.replaysOnErrorSampleRate, undefined);
  }
  // Session integrations bypass beforeSend; everything else (and no Replay) is unchanged.
  const defaults = ["InboundFilters", "ProcessSession", "BrowserSession", "Http", "Dedupe"].map((name) => ({ name }));
  assert.deepEqual(privacy.withoutSessionIntegrations(defaults).map((i) => i.name), ["InboundFilters", "Http", "Dedupe"]);
});

test("the real Sentry SDK pipeline emits no sentinel text in any envelope (in-memory transport, no network)", () => {
  // Separate process: Sentry's global instrumentation must not leak into other tests.
  const run = spawnSync(process.execPath, ["--experimental-strip-types", "scripts/verify-sentry-privacy-local.mjs"],
    { cwd: new URL("..", import.meta.url), encoding: "utf8", timeout: 60000 });
  assert.equal(run.status, 0, run.stderr.split("\n").filter(line => !/MODULE_TYPELESS|Reparsing|eliminate|trace-warnings/.test(line)).join("\n"));
  assert.match(run.stdout, /PASS no question\/answer/);
});
