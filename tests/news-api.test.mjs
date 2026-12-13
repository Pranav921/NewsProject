import assert from "node:assert/strict";
import test from "node:test";

import {
  buildNewsApiPayload,
  shouldBypassNewsCache,
} from "../lib/news-api.ts";
import { loadAiModule } from "./helpers/load-ai-module.mjs";

test("/api/news is CDN-cacheable except for forced refreshes and outages, and defers background work", async () => {
  let snapshot;
  const tasks = [];
  const received = [];
  const { GET } = loadAiModule("../../app/api/news/route.ts", {
    "@/lib/rss": { getNewsSnapshot: async ({ defer }) => { defer(Promise.resolve("feed")); return snapshot; } },
    "@/lib/article-images": { enhanceLeadArticleImage: (items, defer) => { defer(Promise.resolve("image")); return items; } },
    "@/lib/news-api": { buildNewsApiPayload, shouldBypassNewsCache },
    "@/lib/api-logging": { logApiInfo() {}, logApiError() {} },
    "next/server": { NextResponse: Response, after: (task) => tasks.push(task) },
  });
  const get = async (query, failedFeeds = 0, staleFeeds = 0, articles = [{ link: "https://publisher.example/story" }]) => {
    snapshot = { articles, feedStatus: { failedFeeds, staleFeeds } };
    const response = await GET(new Request(`https://app.example/api/news${query}`));
    received.push(await response.json());
    return response.headers.get("Cache-Control");
  };

  const healthy = "public, s-maxage=60, stale-while-revalidate=300";
  const degraded = "public, s-maxage=15, stale-while-revalidate=300";
  assert.equal(await get("?checkForUpdates=1"), healthy);
  assert.equal(await get("?checkForUpdates=1", 1, 0), degraded);
  assert.equal(await get("?checkForUpdates=1", 1, 1), degraded);
  assert.equal(await get(""), healthy);
  assert.match(await get("?t=1&fresh=1&refresh=1"), /no-store/);
  assert.match(await get("?checkForUpdates=1", 30, 0, []), /no-store/);
  assert.deepEqual(Object.keys(received[0]), ["articles", "feedStatus"]);
  // Every scheduled task is a callback for Next's after() that resolves the background work.
  assert.deepEqual([...new Set(await Promise.all(tasks.map((task) => task())))].sort(), ["feed", "image"]);
});

test("/api/news payload keeps the same top-level response shape", () => {
  const articles = [
    {
      link: "https://example.com/story-a",
      publishedAt: "2026-05-03T12:00:00.000Z",
      source: "Example Source",
      summary: "Example summary",
      title: "Example title",
    },
  ];

  assert.deepEqual(buildNewsApiPayload(articles), {
    articles,
  });
});

test("/api/news payload preserves article.link values for new-article detection", () => {
  const articles = [
    {
      link: "https://example.com/story-a",
      publishedAt: null,
      source: "Example Source",
      summary: null,
      title: "Story A",
    },
    {
      link: "https://example.com/story-b",
      publishedAt: null,
      source: "Another Source",
      summary: null,
      title: "Story B",
    },
  ];

  const payload = buildNewsApiPayload(articles);

  assert.deepEqual(
    payload.articles.map((article) => article.link),
    [
      "https://example.com/story-a",
      "https://example.com/story-b",
    ],
  );
});

test("/api/news shares the RSS snapshot for polling and bypasses it for manual refresh", () => {
  assert.equal(
    shouldBypassNewsCache(new URLSearchParams("checkForUpdates=1")),
    false,
  );
  assert.equal(
    shouldBypassNewsCache(new URLSearchParams("refresh=1")),
    true,
  );
  assert.equal(
    shouldBypassNewsCache(new URLSearchParams("fresh=1")),
    true,
  );
  assert.equal(
    shouldBypassNewsCache(new URLSearchParams("t=123456")),
    false,
  );
});
