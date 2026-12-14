import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import test from "node:test";

import {
  formatPublishedCompact,
  formatPublishedDate,
  getLeadArticle,
  isBreakingStory,
  isNewYorkTimesSource,
} from "../lib/news-presentation.ts";

test("recognizes New York Times source naming variants for paywall badges", () => {
  assert.equal(isNewYorkTimesSource("The New York Times"), true);
  assert.equal(isNewYorkTimesSource("New York Times"), true);
  assert.equal(isNewYorkTimesSource("NYTimes"), true);
  assert.equal(isNewYorkTimesSource("NYT"), true);
  assert.equal(isNewYorkTimesSource("BBC News"), false);
});

// The sort-based implementation that the linear scan replaced.
function previousLeadArticle(articles) {
  const time = (article) => (article.publishedAt ? Date.parse(article.publishedAt) : 0);
  const sorted = [...articles].sort((left, right) => time(right) - time(left));
  return sorted.find((article) => isBreakingStory(article)) ?? sorted[0] ?? null;
}

const story = (title, publishedAt) => ({ title, publishedAt });
const calm = story("Library opens", "2026-12-01T11:00:00.000Z");
const calmNewer = story("Market returns", "2026-12-01T12:00:00.000Z");
const calmTie = story("Garden opens", "2026-12-01T12:00:00.000Z");
const breaking = story("Breaking: rail restored", "2026-12-01T09:00:00.000Z");
const breakingNewer = story("Earthquake felt", "2026-12-01T10:00:00.000Z");
const breakingTie = story("Strike ends", "2026-12-01T10:00:00.000Z");
const undated = story("Undated note", null);
const undatedBreaking = story("Urgent undated notice", null);

test("getLeadArticle matches the previous sort on mixed, undated and breaking lists", () => {
  const lists = [
    [],
    [calmNewer, calm],
    [calm, calmNewer],
    [calmNewer, calmTie, calm],
    [calmNewer, breakingNewer, breaking],
    [breaking, calm, breakingNewer],
    [breakingTie, breakingNewer],
    [undated],
    [undated, calm],
    [undated, undatedBreaking, calmNewer],
    [undatedBreaking, breaking],
  ];

  for (const list of lists) {
    assert.equal(getLeadArticle(list), previousLeadArticle(list), JSON.stringify(list));
  }
});

test("formats publication times in Eastern Time, across daylight saving", () => {
  assert.equal(formatPublishedDate("2026-12-01T11:55:00.000Z"), "Dec 1, 2026, 6:55 AM ET");
  assert.equal(formatPublishedDate("2026-07-01T03:30:00.000Z"), "Jun 30, 2026, 11:30 PM ET");
  assert.equal(formatPublishedCompact("2026-12-01T11:55:00.000Z"), "12/01/26 6:55 AM ET");
  assert.equal(formatPublishedCompact("2026-07-01T03:30:00.000Z"), "06/30/26 11:30 PM ET");
  assert.equal(formatPublishedDate(null), "Date unavailable");
  assert.equal(formatPublishedCompact(null), "");
});

test("date formatting does not depend on the process time zone", () => {
  const moduleUrl = new URL("../lib/news-presentation.ts", import.meta.url).href;
  const script = `
    const { formatPublishedDate, formatPublishedCompact } = await import(${JSON.stringify(moduleUrl)});
    const at = "2026-07-01T03:30:00.000Z";
    process.stdout.write(formatPublishedDate(at) + "|" + formatPublishedCompact(at));
  `;

  for (const TZ of ["America/Los_Angeles", "Asia/Tokyo"]) {
    const output = execFileSync(
      process.execPath,
      ["--experimental-strip-types", "--input-type=module", "-e", script],
      { encoding: "utf8", env: { ...process.env, TZ } },
    );
    assert.equal(output, "Jun 30, 2026, 11:30 PM ET|06/30/26 11:30 PM ET", TZ);
  }
});
