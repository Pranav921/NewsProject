// Sends synthetic sentinel events through the REAL Sentry Next.js SDK pipeline
// (scope, integrations, event processors, envelope creation) using the app's
// registered privacy options. A custom in-memory transport captures envelopes;
// the DSN uses the reserved `.invalid` TLD, so nothing can reach a live service.
//
//   node --experimental-strip-types scripts/verify-sentry-privacy-local.mjs
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { sentryPrivacyOptions } from "../lib/sentry.ts";

// The Node build is CommonJS with getter re-exports that ESM named imports cannot see.
const Sentry = createRequire(import.meta.url)("@sentry/nextjs");

const SENTINEL = "ASKPRIVATE7731";
const envelopes = [];
const decoder = new TextDecoder();
Sentry.init({
  dsn: "https://publickey@sentry.invalid/1",
  tracesSampleRate: 1,
  // Production (Vercel) and CI always have a release; release health only runs with one.
  release: "privacy-check@1.0.0",
  transport: () => ({
    send: async (envelope) => { envelopes.push(envelope); return { statusCode: 200 }; },
    flush: async () => true,
  }),
  ...sentryPrivacyOptions,
});

// Everything an interactive Ask request might attach, deliberately.
Sentry.setUser({ id: SENTINEL, email: `${SENTINEL}@example.test`, ip_address: "203.0.113.9" });
Sentry.setTag("question", SENTINEL);
Sentry.setExtra("question", SENTINEL);
Sentry.setContext("ask", { question: SENTINEL, answer: SENTINEL });
Sentry.addBreadcrumb({ message: `fetch /api/ai/ask ${SENTINEL}`, data: { body: SENTINEL } });
Sentry.withScope((scope) => {
  scope.setSDKProcessingMetadata({ normalizedRequest: { method: "POST",
    url: `https://kicker.example/api/ai/ask?question=${SENTINEL}`, query_string: `question=${SENTINEL}`,
    headers: { cookie: `sb-access-token=${SENTINEL}`, authorization: `Bearer ${SENTINEL}`, "x-api-key": SENTINEL },
    cookies: { sb: SENTINEL }, data: JSON.stringify({ question: SENTINEL }) } });
  scope.addAttachment({ filename: "question.txt", data: SENTINEL });
  Sentry.captureException(new Error(`Provider failed for question ${SENTINEL}`));
});
// Stack traces are kept for grouping: put the sentinel everywhere one could carry it.
const crafted = new TypeError(`Bad value ${SENTINEL}`);
crafted.stack = `TypeError: Bad value ${SENTINEL}
    at outer (/home/${SENTINEL}/site/lib/outer.js:3:4)
    at inner (C:\\Users\\${SENTINEL}\\site\\app\\api\\inner.js:10:2)`;
Sentry.captureException(crafted);
Sentry.captureEvent({ exception: { values: [{ type: "RangeError", value: SENTINEL, stacktrace: { frames: [{
  function: "render", lineno: 1, colno: 2, in_app: true, module: SENTINEL,
  filename: `https://${SENTINEL}.example/_next/static/chunks/page.js?token=${SENTINEL}`,
  abs_path: `/Users/${SENTINEL}/site/.next/static/chunks/page.js`,
  vars: { question: SENTINEL }, context_line: SENTINEL, pre_context: [SENTINEL], post_context: [SENTINEL],
}] } }] } });
Sentry.captureMessage(`Question was ${SENTINEL}`, "error");
Sentry.captureEvent({ message: SENTINEL, extra: { prompt: SENTINEL }, request: { data: SENTINEL }, tags: { model: SENTINEL } });
Sentry.startSpan({ name: "POST /api/ai/ask", op: "http.server", attributes: { "http.request.body": SENTINEL, question: SENTINEL } }, () => {
  Sentry.startSpan({ name: `anthropic.messages ${SENTINEL}`, attributes: { prompt: SENTINEL } }, () => {});
  // Newer SDKs can send gen_ai spans as separate `span` items, outside the transaction.
  Sentry.startSpan({ name: `chat ${SENTINEL}`, op: "gen_ai.chat", attributes: { "gen_ai.input.messages": SENTINEL } }, () => {});
});
Sentry.logger?.info?.(`log line ${SENTINEL}`);
await Sentry.flush(3000);

const serialized = JSON.stringify(envelopes, (_, value) => value instanceof Uint8Array ? decoder.decode(value) : value);
const items = envelopes.flatMap(([, list]) => list.map(([header]) => header.type));
console.log(`Captured ${envelopes.length} envelopes; item types: ${[...new Set(items)].join(", ")}`);
assert.ok(items.filter((type) => type === "event").length >= 3, "error events were captured (test is not vacuous)");
assert.ok(items.includes("transaction"), "a transaction was captured (test is not vacuous)");
for (const forbidden of ["attachment", "log", "replay_event", "replay_recording", "session", "sessions", "span"]) assert.ok(!items.includes(forbidden), `${forbidden} item was sent`);
assert.ok(!serialized.includes(SENTINEL), `sentinel leaked: ${serialized.slice(Math.max(0, serialized.indexOf(SENTINEL) - 200), serialized.indexOf(SENTINEL) + 60)}`);
assert.doesNotMatch(serialized, /203\.0\.113\.9|sb-access-token|Bearer |question\.txt/);
// The stack frames really were sent, rewritten, and group the errors apart.
for (const kept of ["lib/outer.js", "app/api/inner.js", "_next/static/chunks/page.js", "TypeError", "RangeError"]) assert.ok(serialized.includes(kept), `${kept} is missing`);
const fingerprints = envelopes.flatMap(([, list]) => list.filter(([header]) => header.type === "event").map(([, event]) => JSON.stringify(event.fingerprint)));
assert.ok(new Set(fingerprints).size >= 3, `errors were grouped together: ${fingerprints.join(" ")}`);
console.log("PASS no question/answer/prompt/cookie/header/user/IP/attachment/log text in any outgoing envelope (headers included)");
