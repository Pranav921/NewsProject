import assert from "node:assert/strict";
import test from "node:test";
import { createSavedToggler } from "../lib/saved-articles.ts";
import {
  createPreferenceWriter,
  normalizeUserPreferences,
  resolveDisplayedSource,
  sourcePreferenceOptions,
} from "../lib/user-preferences.ts";

/** Like a Supabase builder: nothing is sent until `then` is called. */
const lazyWrite = (sent, row) => ({ then: () => { sent.push(row); } });

const story = (id) => ({ title: `Story ${id}`, link: `https://example.com/${id}`, source: "Wire", summary: null, publishedAt: null });

function store(initial = []) {
  const state = { list: initial };
  state.update = (change) => { state.list = change(state.list); };
  state.links = () => state.list.map((article) => article.link.split("/").pop());
  return state;
}

function deferred() {
  let resolve;
  const promise = new Promise((done) => { resolve = done; });
  return { promise, resolve };
}

test("saves lock per article: three quick taps on different stories all save", async () => {
  const toggle = createSavedToggler();
  const saved = store();
  const writes = [deferred(), deferred(), deferred()];
  const results = writes.map((write, index) =>
    toggle({ article: story(index), wasSaved: false, update: saved.update, write: () => write.promise }));
  const repeat = await toggle({ article: story(0), wasSaved: true, update: saved.update, write: () => assert.fail("locked") });

  assert.equal(repeat.status, "locked");
  writes.forEach((write) => write.resolve({ error: null }));
  assert.deepEqual((await Promise.all(results)).map((result) => result.status), ["ok", "ok", "ok"]);
  assert.deepEqual(saved.links(), ["2", "1", "0"]);
});

test("a failed save reverts only that story and returns a message", async () => {
  const toggle = createSavedToggler();
  const saved = store();
  const first = deferred();
  const failing = toggle({ article: story("a"), wasSaved: false, update: saved.update, write: () => first.promise });
  await toggle({ article: story("b"), wasSaved: false, update: saved.update, write: async () => ({ error: null }) });
  first.resolve({ error: new Error("offline") });

  assert.deepEqual(await failing, { status: "failed", message: "Couldn't save \"Story a\". Please try again." });
  assert.deepEqual(saved.links(), ["b"]);
});

test("a failed removal puts the story back in place, and it can be tried again", async () => {
  const toggle = createSavedToggler();
  const saved = store([story("a"), story("b"), story("c")]);
  const result = await toggle({ article: story("b"), wasSaved: true, update: saved.update, write: async () => { throw new Error("network"); } });

  assert.match(result.message, /^Couldn't remove "Story b"/);
  assert.deepEqual(saved.links(), ["a", "b", "c"]);
  const retry = await toggle({ article: story("b"), wasSaved: true, update: saved.update, write: async () => ({ error: null }) });
  assert.equal(retry.status, "ok");
  assert.deepEqual(saved.links(), ["a", "c"]);
});

test("an outage that removes the preferred source never overwrites it, and recovery restores it", () => {
  const writes = [];
  const preferred = "NASA";
  const save = createPreferenceWriter({ source: preferred, time: "all" }, (row) => lazyWrite(writes, row));

  assert.equal(resolveDisplayedSource(preferred, ["All Sources", "BBC"]), "All Sources");
  save({ source: preferred, time: "all" });
  assert.deepEqual(writes, []);
  assert.equal(resolveDisplayedSource(preferred, ["All Sources", "BBC", "NASA"]), "NASA");

  save({ source: preferred, time: "24h" });
  assert.deepEqual(writes, [{ source: "NASA", time: "24h" }]);
});

test("account settings stores All Sources the same way the feed does", () => {
  assert.deepEqual(sourcePreferenceOptions(["NASA", "BBC", "NASA"]), [
    { label: "All Sources", value: "All Sources" },
    { label: "NASA", value: "NASA" },
    { label: "BBC", value: "BBC" },
  ]);
});

test("All Sources has one stored representation", () => {
  for (const value of [undefined, null, "", "all", "All sources", "All Sources"]) {
    assert.equal(normalizeUserPreferences({ defaultSourceFilter: value }).defaultSourceFilter, "All Sources");
  }
  assert.equal(normalizeUserPreferences({ defaultSourceFilter: "NASA" }).defaultSourceFilter, "NASA");
});
