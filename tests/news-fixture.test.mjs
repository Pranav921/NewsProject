import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import test from "node:test";
import * as newsFixture from "../lib/news-fixture.ts";
import * as categories from "../lib/news-categories.ts";
import * as format from "../lib/rss-format.ts";
import * as updates from "../lib/news-updates.ts";
import * as feedCache from "../lib/feed-cache.ts";
import { isBreakingStory } from "../lib/news-presentation.ts";
import { loadAiModule } from "./helpers/load-ai-module.mjs";

const fixturePath = fileURLToPath(new URL("../e2e/fixtures/news.json", import.meta.url));
const { referenceTime, articles } = JSON.parse(readFileSync(fixturePath, "utf8"));

test("the fixture path is honoured only in test and development", async () => {
  const env = (NODE_ENV) => ({ NODE_ENV, KICKER_NEWS_FIXTURE_PATH: fixturePath });

  assert.equal(newsFixture.getNewsFixturePath(env("test")), fixturePath);
  assert.equal(newsFixture.getNewsFixturePath(env("development")), fixturePath);
  assert.equal(newsFixture.getNewsFixturePath(env("production")), null);
  assert.equal(newsFixture.getNewsFixturePath(env(undefined)), null);
  assert.equal(newsFixture.getNewsFixturePath({ NODE_ENV: "test" }), null);
  assert.equal(await newsFixture.readNewsFixtureSnapshot(env("production")), null);
});

test("the news snapshot serves the fixture without fetching any publisher", async () => {
  const rss = loadAiModule("../../lib/rss.ts", {
    "./news-categories.ts": categories, "./feeds.ts": { RSS_FEEDS: [] }, "./news-updates.ts": updates,
    "./rss-format.ts": format, "./feed-cache.ts": feedCache, "./news-fixture.ts": newsFixture,
  }, {
    process: { env: { NODE_ENV: "test", KICKER_NEWS_FIXTURE_PATH: fixturePath } },
    fetch: () => assert.fail("fixture mode must not fetch"),
  });

  const snapshot = await rss.getNewsSnapshot();

  assert.equal(snapshot.articles.length, articles.length);
  assert.equal(snapshot.feedStatus.failedFeeds, 0);
});

test("the fixture is deterministic, newest first, with one breaking story", () => {
  const times = articles.map((article) => Date.parse(article.publishedAt));

  assert.equal(articles.length, 60);
  assert.equal(new Set(articles.map((article) => article.link)).size, 60);
  assert.ok(times.every((time, index) => time < (times[index - 1] ?? Date.parse(referenceTime))));
  assert.equal(articles.filter(isBreakingStory).length, 1);
  assert.equal(new Set(articles.map((article) => article.category)).size, categories.NEWS_CATEGORIES.length);
  assert.ok(new Set(articles.map((article) => article.source)).size >= 5);
});
