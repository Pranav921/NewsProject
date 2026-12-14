import assert from "node:assert/strict";
import { createRequire } from "node:module";
import test from "node:test";
import { loadAiModule } from "./helpers/load-ai-module.mjs";

// The real Sentry SDK handler; only the network is faked.
const sdk = createRequire(import.meta.url)("@sentry/nextjs/tunnel");
const DSN = "https://publickey@o111.ingest.us.sentry.io/222";

const loadRoute = (dsn) => loadAiModule("../../app/sentry-tunnel/route.ts", { "@sentry/nextjs/tunnel": sdk },
  { process: { env: dsn === undefined ? {} : { NEXT_PUBLIC_SENTRY_DSN: dsn } } });

function envelope(dsn) {
  const body = `${JSON.stringify({ dsn })}\n{"type":"event"}\n{}\n`;
  return new Request("https://kicker.example/monitoring?o=111&p=222", {
    method: "POST", body, headers: { "Content-Length": String(Buffer.byteLength(body)) },
  });
}

function fakeNetwork(t) {
  const sent = [];
  t.mock.method(globalThis, "fetch", async (url, init) => { sent.push({ url: new URL(url), init }); return new Response("{}"); });
  return sent;
}

test("the tunnel forwards an envelope for the configured project to its ingest URL", async (t) => {
  const sent = fakeNetwork(t);
  const response = await loadRoute(DSN).POST(envelope(DSN));

  assert.equal(response.status, 200);
  assert.equal(sent.length, 1);
  assert.equal(sent[0].url.origin, "https://o111.ingest.us.sentry.io");
  assert.equal(sent[0].url.pathname, "/api/222/envelope/");
  assert.equal(sent[0].url.searchParams.get("sentry_key"), "publickey");
  assert.equal(sent[0].init.method, "POST");
});

test("the tunnel refuses another project or organisation and forwards nothing", async (t) => {
  const sent = fakeNetwork(t);
  const route = loadRoute(DSN);
  for (const other of [
    "https://publickey@o111.ingest.us.sentry.io/333",
    "https://publickey@o999.ingest.us.sentry.io/222",
    "https://otherkey@o999.ingest.sentry.io/1",
  ]) {
    assert.equal((await route.POST(envelope(other))).status, 403, other);
  }
  assert.equal(sent.length, 0);
});

test("without a DSN the tunnel answers 404 and forwards nothing", async (t) => {
  const sent = fakeNetwork(t);
  for (const dsn of [undefined, "", "  "]) {
    assert.equal((await loadRoute(dsn).POST(envelope(DSN))).status, 404);
  }
  assert.equal(sent.length, 0);
});

test("with a malformed DSN the tunnel answers 404 and forwards nothing", async (t) => {
  const sent = fakeNetwork(t);
  for (const dsn of [
    "not-a-dsn",
    "https://o111.ingest.us.sentry.io/222",
    "https://publickey@o111.ingest.us.sentry.io",
    "https://publickey@o111.ingest.us.sentry.io/project",
    "https://publickey@o111.ingest.us.sentry.io/222/",
    "ftp://publickey@o111.ingest.us.sentry.io/222",
  ]) {
    assert.equal((await loadRoute(dsn).POST(envelope(dsn))).status, 404, dsn);
  }
  assert.equal(sent.length, 0);
});
