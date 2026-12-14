import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import { coverageNotes, coverageWindowLabel, formatWait } from "../lib/ai/ask-ui.ts";
import { summarizeFeedHealth } from "../lib/feed-health.ts";
import { buildNewsletterEmailSubject } from "../lib/newsletter.ts";
import { describeNewSubscription } from "../lib/newsletter-subscription-settings.ts";
import { countLabel, pluralWord } from "../lib/plural.ts";

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");

test("counts read correctly for none, one and many", () => {
  assert.deepEqual([0, 1, 2].map((count) => countLabel(count, "source")), ["0 sources", "1 source", "2 sources"]);
  assert.deepEqual([0, 1, 2].map((count) => countLabel(count, "story", "stories")), ["0 stories", "1 story", "2 stories"]);
  assert.deepEqual([0, 1, 2].map((count) => pluralWord(count, "Article")), ["Articles", "Article", "Articles"]);
});

// Components are not rendered here, so each call site is read and its own nouns are checked at 1.
const CALL_SITES = [
  ["components/NewsFeed.tsx", ["story", "stories"], ["source"], ["important match", "important matches"], ["normal match", "normal matches"]],
  ["components/NewsList.tsx", ["story", "stories"]],
  ["components/NewArticlesPrompt.tsx", ["new story", "new stories"]],
  ["components/AppShell.tsx", ["new update"]],
  ["components/AccountSettings.tsx", ["article"], ["article click"]],
  ["components/AskKicker.tsx", ["statement"], ["citation"], ["Article"], ["Source"], ["article"]],
  ["components/AiNewsBriefing.tsx", ["briefing item"]],
  ["app/email-analytics/page.tsx", ["total send"]],
];

for (const [path, ...nouns] of CALL_SITES) {
  test(`${path} counts through the shared helper`, () => {
    const source = read(path);
    for (const [one, many] of nouns) {
      const args = many ? `"${one}", "${many}"` : `"${one}"`;
      assert.match(source, new RegExp(`(countLabel|pluralWord)\\([^()]+, ${args}\\)`), `${one} in ${path}`);
      assert.equal(countLabel(1, one, many), `1 ${one}`);
    }
  });
}

test("library copy uses the singular for one", () => {
  assert.equal(buildNewsletterEmailSubject(1), "Kicker News Daily: 1 story");
  assert.equal(formatWait(1, 0), "in 1 second");
  const at = (from) => ({ requestedWindow: { from, to: "2026-12-02T00:00:00Z" } });
  assert.equal(coverageWindowLabel(at("2026-12-01T23:00:00Z")), "Past hour");
  assert.deepEqual(coverageNotes({ failedFeeds: 1, staleFeeds: 1 }), [
    "1 news feed could not be loaded, so some publishers may be missing.",
    "1 feed used a recently cached copy instead of a fresh update.",
  ]);
  const health = summarizeFeedHealth({ issues: [{ source: "Gone Wire", topic: "headlines", state: "unavailable", lastSuccessAt: null }] });
  assert.match(health.headline, /^1 source is /);
});

test("the joining message names the chosen cadence", () => {
  for (const returning of [false, true]) {
    const weekly = describeNewSubscription("weekly", returning);
    assert.match(weekly, /Weekly (newsletter|email)/);
    assert.match(weekly, /(first|next) .*email goes out/);
    assert.doesNotMatch(weekly, /daily|a day/i);
    assert.match(describeNewSubscription("daily", returning), /Daily (newsletter|email)/);
  }
});
