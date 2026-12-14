import assert from "node:assert/strict";
import test from "node:test";

import {
  ARTICLE_LINK_MEMO_LIMIT,
  canonicalizeArticleLink,
  getAnnouncedArticles,
  getArticleLinkMemoSize,
  getNewArticleLinks,
  mergeNewArticles,
  normalizeArticleLink,
  resolveCurrentLinks,
} from "../lib/news-updates.ts";

test("the link memo gives the unmemoised result and parses a seen link only once", (t) => {
  const links = [
    "https://example.com/memo/a/#top",
    "  HTTPS://Example.com:443/memo/b//?q=1  ",
    "http://example.com",
    "//example.com/memo",
    "/memo/relative",
    "mailto:reader@example.com",
    "",
  ];
  const expected = links.map(canonicalizeArticleLink);

  assert.deepEqual(links.map((link) => normalizeArticleLink(link)), expected);

  const RealURL = globalThis.URL;
  t.after(() => { globalThis.URL = RealURL; });
  globalThis.URL = class { constructor() { assert.fail("parsed a seen link again"); } };

  assert.deepEqual(links.map((link) => normalizeArticleLink(link)), expected);
});

test("the link memo stays within its bound and stays correct after eviction", () => {
  const link = (index) => `https://example.com/bounded/${index}/`;

  for (let index = 0; index < ARTICLE_LINK_MEMO_LIMIT + 100; index += 1) normalizeArticleLink(link(index));

  assert.equal(getArticleLinkMemoSize(), ARTICLE_LINK_MEMO_LIMIT);
  assert.equal(normalizeArticleLink(link(0)), canonicalizeArticleLink(link(0)));
  assert.equal(getArticleLinkMemoSize(), ARTICLE_LINK_MEMO_LIMIT);
});

test("first load produces no new-article detection when baseline and latest links match", () => {
  const currentLinks = [
    "https://example.com/story-a",
    "https://example.com/story-b",
  ];

  assert.deepEqual(getNewArticleLinks(currentLinks, currentLinks), []);
});

test("adding one new link produces one detection", () => {
  const previousLinks = [
    "https://example.com/story-a",
    "https://example.com/story-b",
  ];
  const latestLinks = [
    "https://example.com/story-new",
    "https://example.com/story-a",
    "https://example.com/story-b",
  ];

  assert.deepEqual(getNewArticleLinks(previousLinks, latestLinks), [
    "https://example.com/story-new",
  ]);
});

test("filters do not affect detection because comparison uses full link arrays only", () => {
  const fullPreviousLinks = [
    "https://example.com/us-story",
    "https://example.com/world-story",
    "https://example.com/saved-story",
  ];
  const fullLatestLinks = [
    "https://example.com/new-story",
    ...fullPreviousLinks,
  ];
  const filteredVisibleLinks = [
    "https://example.com/us-story",
  ];

  assert.deepEqual(getNewArticleLinks(fullPreviousLinks, fullLatestLinks), [
    "https://example.com/new-story",
  ]);
  assert.notDeepEqual(getNewArticleLinks(filteredVisibleLinks, fullLatestLinks), []);
});

test("duplicate links do not create duplicate notifications", () => {
  const previousLinks = [
    "https://example.com/story-a",
  ];
  const latestLinks = [
    "https://example.com/story-new",
    "https://example.com/story-new/",
    "https://example.com/story-a",
  ];

  assert.deepEqual(getNewArticleLinks(previousLinks, latestLinks), [
    "https://example.com/story-new",
  ]);
});

test("resolveCurrentLinks maps normalized pending links back to current links", () => {
  const currentLinks = [
    "https://example.com/story-a/",
    "https://example.com/story-b",
  ];
  const pendingLinks = [
    "https://example.com/story-a",
  ];

  assert.deepEqual(resolveCurrentLinks(currentLinks, pendingLinks), [
    "https://example.com/story-a/",
  ]);
});

test("normalizeArticleLink remains the canonical identity comparison key", () => {
  assert.equal(
    normalizeArticleLink("https://example.com/story-a/#fragment"),
    "https://example.com/story-a",
  );
});

const story = (id, publishedAt, extra = {}) => ({
  title: id, link: `https://example.com/${id}`, source: "BBC News", summary: null, publishedAt, ...extra,
});
const titles = (articles) => articles.map((article) => article.title);

test("merge returns newest first, keeps ties in order and sorts a missing date as 0", () => {
  const current = [story("tie-a", "2026-12-01T10:00:00Z"), story("tie-b", "2026-12-01T10:00:00Z"), story("undated", null)];
  const incoming = [story("old", "2026-11-01T00:00:00Z"), story("newest", "2026-12-01T11:00:00Z"), story("tie-c", "2026-12-01T10:00:00Z")];

  assert.deepEqual(titles(mergeNewArticles(current, incoming)), ["newest", "tie-a", "tie-b", "tie-c", "old", "undated"]);
});

test("merge keeps the existing object for a link that is already present", () => {
  const existing = story("a", "2026-12-01T10:00:00Z");
  const incoming = [
    { ...existing, link: `${existing.link}/#top`, title: "rewritten" },
    story("b", "2026-12-01T09:00:00Z"),
    story("b", "2026-12-01T09:00:00Z", { title: "b again" }),
  ];
  const merged = mergeNewArticles([existing], incoming);

  assert.equal(merged[0], existing);
  assert.deepEqual(titles(merged), ["a", "b"]);
});

test("merge is a union: it never removes a current story or mutates its inputs", () => {
  const current = [story("a", "2026-12-01T10:00:00Z"), story("b", "2026-12-01T09:00:00Z")];

  assert.deepEqual(titles(mergeNewArticles(current, [])), ["a", "b"]);
  assert.deepEqual(titles(mergeNewArticles(current, [story("c", "2026-12-01T11:00:00Z")])), ["c", "a", "b"]);
  assert.deepEqual(titles(current), ["a", "b"]);
});

test("a recovered feed is not announced", () => {
  const current = [story("a", null), story("n", null, { source: "NPR" })];
  const detected = [
    story("fresh", null),
    story("absent-source", null, { source: "NASA" }),
    story("was-unavailable", null, { source: "NPR" }),
  ];
  const status = (state) => ({ failedFeeds: 1, staleFeeds: 0, issues: [{ source: "NPR", topic: "headlines", state, lastSuccessAt: null }] });

  assert.deepEqual(titles(getAnnouncedArticles(current, detected, status("unavailable"))), ["fresh"]);
  assert.deepEqual(titles(getAnnouncedArticles(current, detected, status("stale"))), ["fresh", "was-unavailable"]);
  assert.deepEqual(titles(getAnnouncedArticles(current, detected, null)), ["fresh", "was-unavailable"]);
});
