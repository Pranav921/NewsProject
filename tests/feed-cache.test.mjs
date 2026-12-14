import assert from "node:assert/strict";
import { createServer } from "node:http";
import test from "node:test";
import { createFeedCache, isConnectionError, isDeadSocketError } from "../lib/feed-cache.ts";
import { freshConnectionOptions } from "../lib/rss.ts";

const HOUR = 3600000;
const networkError = (code) => Object.assign(new TypeError("fetch failed"), { cause: { code } });
const fail = async () => { throw new Error("upstream unavailable"); };
// Lets already-settled loads finish before a mocked timer is advanced.
const flush = () => new Promise((resolve) => setImmediate(resolve));

function setup() {
  const clock = { time: 1000000 };
  const deferred = [];
  return { clock, deferred, defer: (task) => deferred.push(task), cache: createFeedCache(() => clock.time) };
}

test("a failed refresh after 45 idle minutes keeps the stories, flagged stale", async () => {
  const { cache, clock, deferred, defer } = setup();
  await cache.read("feed", async () => ["story"]);
  clock.time += 45 * 60000;
  assert.deepEqual((await cache.read("feed", fail, false, defer)).items, ["story"], "served at once");
  await deferred[0];
  const after = await cache.read("feed", fail, false, defer);
  assert.deepEqual([after.items, after.failed, after.stale], [["story"], true, true]);
});

test("last-good stories are dropped only after 6 hours without a success", async () => {
  const { cache, clock } = setup();
  await cache.read("feed", async () => ["story"]);
  clock.time += 6 * HOUR;
  const kept = await cache.read("feed", fail, true);
  assert.deepEqual([kept.items, kept.stale], [["story"], true]);
  clock.time += 1;
  const expired = await cache.read("feed", fail);
  assert.deepEqual([expired.items, expired.failed, expired.stale], [[], true, false]);
});

test("an interrupted attempt sets no retry delay, with or without a last-good copy", async () => {
  const { cache, clock } = setup();
  let calls = 0;
  const paused = async () => { calls++; clock.time += 10 * 60000; throw Object.assign(new Error("late"), { name: "TimeoutError" }); };

  const cold = await cache.read("cold", paused);
  assert.deepEqual([cold.items, cold.failed, cold.stale], [[], true, false]);
  assert.deepEqual((await cache.read("cold", async () => ["back"])).items, ["back"], "retried on the next read");

  await cache.read("warm", async () => ["story"]);
  clock.time += 91000;
  const interrupted = await cache.read("warm", paused, true);
  assert.deepEqual([interrupted.items, interrupted.stale], [["story"], true]);
  await cache.read("warm", paused, true);
  assert.equal(calls, 3, "even a forced read right afterwards starts a new attempt");

  // Up to 5s past the 12s timeout is an ordinary failure with its retry delay.
  const slow = async () => { calls++; clock.time += 17000; throw new Error("slow"); };
  await cache.read("slow", slow);
  await cache.read("slow", slow);
  assert.equal(calls, 4);
});

test("a connection reset is retried once on a fresh connection before it counts as failed", async () => {
  const { cache } = setup();
  const attempts = [];
  const result = await cache.read("feed", async (freshConnection = false) => {
    attempts.push(freshConnection);
    if (!freshConnection) throw networkError("ECONNRESET");
    return ["story"];
  });
  assert.deepEqual([result.items, result.failed, attempts], [["story"], false, [false, true]]);

  let calls = 0;
  const alwaysClosed = async () => { calls++; throw networkError("UND_ERR_SOCKET"); };
  assert.equal((await cache.read("closed", alwaysClosed)).failed, true);
  assert.equal(calls, 2, "only one retry");
});

test("only a reset or closed socket is retried", async () => {
  for (const code of ["ECONNRESET", "ECONNABORTED", "EPIPE", "UND_ERR_SOCKET", "UND_ERR_CLOSED"]) {
    assert.equal(isDeadSocketError(networkError(code)), true, code);
  }
  const timeouts = ["ETIMEDOUT", "UND_ERR_CONNECT_TIMEOUT", "UND_ERR_HEADERS_TIMEOUT", "UND_ERR_BODY_TIMEOUT"];
  const unreachable = ["ECONNREFUSED", "EHOSTUNREACH", "ENETUNREACH"];
  for (const code of [...timeouts, ...unreachable]) {
    assert.equal(isDeadSocketError(networkError(code)), false, code);
    assert.equal(isConnectionError(networkError(code)), true, `${code} is still labelled "network"`);
  }
  for (const name of ["AbortError", "TimeoutError"]) {
    assert.equal(isDeadSocketError(new DOMException("stopped", name)), false, name);
  }
});

test("a timed-out or refused feed is attempted once", async () => {
  const { cache } = setup();
  const errors = [new DOMException("timed out", "TimeoutError"), networkError("UND_ERR_CONNECT_TIMEOUT"), networkError("ECONNREFUSED")];
  for (const [index, error] of errors.entries()) {
    let calls = 0;
    assert.equal((await cache.read(`slow-${index}`, async () => { calls++; throw error; })).failed, true);
    assert.equal(calls, 1, error.message);
  }
});

test("DNS, TLS and HTTP status failures are not retried", async () => {
  const { cache } = setup();
  const errors = [networkError("ENOTFOUND"), networkError("CERT_HAS_EXPIRED"), new Error("http-503")];
  for (const [index, error] of errors.entries()) {
    let calls = 0;
    assert.equal((await cache.read(`feed-${index}`, async () => { calls++; throw error; })).failed, true);
    assert.equal(calls, 1, error.message);
  }
});

test("a cold read waits 5 seconds at most; a slow feed finishes in the background", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const { cache, deferred, defer } = setup();
  let release;
  let calls = 0;
  const slow = () => { calls++; return new Promise((resolve) => { release = resolve; }); };
  let settled = false;
  const reads = Promise.all([
    cache.read("ready", async () => ["quick"], false, defer),
    cache.read("slow", slow, false, defer),
    cache.read("slow", slow, false, defer),
  ]).then((results) => { settled = true; return results; });

  await flush();
  t.mock.timers.tick(4999);
  await flush();
  assert.equal(settled, false);
  t.mock.timers.tick(1);
  const [ready, first, second] = await reads;
  assert.deepEqual([ready.items, ready.failed], [["quick"], false]);
  for (const late of [first, second]) assert.deepEqual([late.items, late.failed, late.stale], [[], true, false]);
  assert.equal(calls, 1, "concurrent requests share one in-flight load");
  assert.equal(deferred.length, 3, "unfinished loads are handed to defer");

  release(["slow story"]);
  await Promise.all(deferred);
  assert.deepEqual((await cache.read("slow", slow, false, defer)).items, ["slow story"]);
  assert.equal(calls, 1);
});

test("a caller without defer waits for the whole load", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const { cache } = setup();
  let release;
  const read = cache.read("feed", () => new Promise((resolve) => { release = resolve; }), true);
  t.mock.timers.tick(10000);
  release(["story"]);
  assert.deepEqual((await read).items, ["story"]);
});

test("the retry does not reuse a pooled keep-alive socket", async (t) => {
  let connections = 0;
  const server = createServer((request, response) => response.end("ok"));
  server.on("connection", () => { connections++; });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  t.after(() => { server.closeAllConnections(); server.close(); });
  const url = `http://127.0.0.1:${server.address().port}/`;
  const get = async (options) => (await fetch(url, options)).text();

  await get();
  await flush();
  await get();
  assert.equal(connections, 1, "ordinary requests share the pooled socket");
  await get(freshConnectionOptions());
  assert.equal(connections, 2);
});
