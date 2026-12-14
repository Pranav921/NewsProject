import assert from "node:assert/strict";
import { Buffer } from "node:buffer";
import test from "node:test";
import {
  buildNewsletterEmailHtml,
  buildNewsletterEmailSubject,
  buildNewsletterEmailText,
  canUserReceiveAutomaticNewsletterNow,
  getRecentNewsletterArticles,
  isNewsletterHomepageLink,
} from "../lib/newsletter.ts";

const HOUR_MS = 60 * 60 * 1000;
const now = new Date("2026-03-20T13:00:00.000Z");
const hoursAgo = (hours) => new Date(now.getTime() - hours * HOUR_MS).toISOString();
const story = (name, publishedAt) => ({
  title: `Story ${name}`,
  link: `https://example.com/${name}`,
  source: "NASA",
  summary: null,
  publishedAt,
});
const windowLinks = (frequency, lastSentAt, stories) =>
  getRecentNewsletterArticles(stories, now, { frequency, last_sent_at: lastSentAt })
    .map((article) => article.link.split("/").pop());

function withEnv(t, values) {
  const previous = Object.fromEntries(Object.keys(values).map((key) => [key, process.env[key]]));
  Object.assign(process.env, values);
  t.after(() => {
    for (const [key, value] of Object.entries(previous)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  });
}

// 21 cron runs at 13:00 UTC, each up to an hour early or late. The range
// includes the March daylight saving change.
function simulate(frequency, jitterHours) {
  const subscription = { frequency, custom_frequency: null, is_active: true, last_sent_at: null };
  const sendDays = [];

  for (let day = 0; day < 21; day += 1) {
    const runAt = new Date(Date.UTC(2026, 2, 1 + day, 13 + jitterHours(day)));

    if (canUserReceiveAutomaticNewsletterNow(subscription, runAt).eligible) {
      sendDays.push(day);
      subscription.last_sent_at = runAt.toISOString();
    }
  }

  return sendDays;
}

for (const [name, jitter] of [
  ["early then late", (day) => (day % 2 ? 1 : -1)],
  ["late then early", (day) => (day % 2 ? -1 : 1)],
  ["drifting earlier", (day) => (day < 7 ? 1 : day < 14 ? 0 : -1)],
]) {
  test(`21 days of cron runs, ${name}: daily sends 21 times and weekly 3 times`, () => {
    const daily = simulate("daily", jitter);
    assert.equal(daily.length, 21);
    assert.deepEqual(simulate("weekly", jitter), [0, 7, 14]);
    assert.deepEqual(simulate("hourly", jitter), daily);
    assert.deepEqual(simulate("custom", jitter), daily);
  });
}

test("eligibility follows New York dates, not elapsed hours", () => {
  const eligible = (frequency, lastSentAt, runAt) =>
    canUserReceiveAutomaticNewsletterNow(
      { frequency, is_active: true, last_sent_at: lastSentAt },
      new Date(runAt),
    ).eligible;

  // 03:00 UTC is still the previous evening in New York.
  assert.equal(eligible("daily", "2026-12-11T13:00:00Z", "2026-12-12T03:00:00Z"), false);
  assert.equal(eligible("daily", "2026-12-12T04:00:00Z", "2026-12-12T06:00:00Z"), true);
  assert.equal(eligible("weekly", "2026-12-05T23:00:00Z", "2026-12-12T13:00:00Z"), true);
  assert.equal(eligible("weekly", "2026-12-06T13:00:00Z", "2026-12-12T13:00:00Z"), false);
  assert.equal(eligible("weekly", null, "2026-12-12T13:00:00Z"), true);
});

test("a weekly reader receives stories from 6 days ago", () => {
  const stories = [story("six-days", hoursAgo(6 * 24)), story("eight-days", hoursAgo(8 * 24))];
  assert.deepEqual(windowLinks("weekly", hoursAgo(7 * 24), stories), ["six-days"]);
  assert.deepEqual(windowLinks("weekly", null, stories), ["six-days"]);
});

test("a daily window runs from the previous send, capped at 2 days", () => {
  const stories = [
    story("23h", hoursAgo(23)),
    story("29h", hoursAgo(29)),
    story("47h", hoursAgo(47)),
    story("49h", hoursAgo(49)),
    story("future", hoursAgo(-1)),
    story("undated", null),
  ];

  assert.deepEqual(windowLinks("daily", hoursAgo(30), stories), ["23h", "29h"]);
  assert.deepEqual(windowLinks("daily", hoursAgo(10 * 24), stories), ["23h", "29h", "47h"]);
  assert.deepEqual(windowLinks("hourly", hoursAgo(10 * 24), stories), ["23h", "29h", "47h"]);
  assert.deepEqual(windowLinks("daily", null, stories), ["23h"]);
});

test("the window starts 6 hours before the previous send", () => {
  const stories = [
    story("at-overlap-start", hoursAgo(26)),
    story("in-overlap", new Date(now.getTime() - 26 * HOUR_MS + 1).toISOString()),
    // Published 2 hours before the previous send, which did not have it.
    story("late", hoursAgo(22)),
  ];
  assert.deepEqual(windowLinks("daily", hoursAgo(20), stories), ["in-overlap", "late"]);
});

test("the 6-hour overlap does not widen the 2-day and 7-day caps", () => {
  const stories = [story("49h", hoursAgo(49)), story("169h", hoursAgo(169))];
  assert.deepEqual(windowLinks("daily", hoursAgo(47), stories), []);
  assert.deepEqual(windowLinks("weekly", hoursAgo(167), stories), ["49h"]);
});

// `now` is 09:00 on Friday, March 20 in New York.
for (const [span, ages, published, dailyHeading, weeklyHeading] of [
  ["8 hours", [1, 9], "published today", "Today's headlines", "Latest headlines"],
  ["a day", [1, 25], "published since yesterday", "Latest headlines", "Latest headlines"],
  ["2 days", [1, 49], "published since Wednesday", "Latest headlines", "Latest headlines"],
  ["7 days", [1, 167], "published since March 13", "Latest headlines", "This week's headlines"],
  ["only older days", [49, 73], "published between Tuesday and Wednesday", "Latest headlines", "Latest headlines"],
]) {
  for (const [cadence, name, heading] of [["daily", "Daily", dailyHeading], ["weekly", "Weekly", weeklyHeading]]) {
    test(`a ${cadence} email with stories spanning ${span} describes only that period`, () => {
      const stories = ages.map((age) => story(`h${age}`, hoursAgo(age)));
      const subject = buildNewsletterEmailSubject(2, cadence);
      assert.equal(subject, `Kicker News ${name}: 2 stories`);

      for (const format of ["standard", "compact"]) {
        const html = buildNewsletterEmailHtml(stories, now, "https://example.com/u", format, null, "default", { cadence });
        const text = buildNewsletterEmailText(stories, "https://example.com/u", format, "default", { cadence, now });

        assert.ok(html.includes(`>${heading.replace("'", "&#39;")}</h1>`));
        assert.ok(html.includes(`Your ${cadence} roundup for March 20, 2026: 2 stories ${published}.`));
        assert.ok(text.split("\n").includes(heading));
        assert.ok(text.includes(`Your ${cadence} roundup: 2 stories ${published}.`));

        for (const content of [subject, html, text]) {
          assert.doesNotMatch(content, /past week|last 24 hours|more stor/);
          if (heading !== "This week's headlines") assert.doesNotMatch(content, /This week/);
        }
      }
    });
  }
}

test("an email with more qualifying stories says how many and links to the homepage", (t) => {
  withEnv(t, { APP_BASE_URL: "https://kicker.example" });
  const tracking = { sendLogId: "send-1", subscriptionId: 7, email: "reader@example.com" };

  for (const format of ["standard", "compact"]) {
    for (const [moreCount, sentence] of [[1, "1 more story on Kicker News."], [5, "5 more stories on Kicker News."]]) {
      const html = buildNewsletterEmailHtml([story("a", hoursAgo(1))], now, "https://example.com/u", format, tracking, "default", { moreCount });
      const text = buildNewsletterEmailText([story("a", hoursAgo(1))], "https://example.com/u", format, "default", { moreCount, tracking });
      const htmlLink = html.match(/href="([^"]+)"[^>]*>See the latest headlines on Kicker News</)[1].replaceAll("&amp;", "&");
      const textLink = text.match(/See the latest headlines on Kicker News: (\S+)/)[1];

      assert.ok(html.includes(sentence));
      assert.ok(text.includes(sentence));
      for (const link of [htmlLink, textLink]) {
        const url = new URL(link);
        assert.equal(url.pathname, "/api/newsletter/click");
        assert.equal(url.searchParams.get("url"), "https://kicker.example");
      }
    }
  }

  // The click route stores the normalized URL.
  assert.equal(isNewsletterHomepageLink("https://kicker.example/"), true);
  assert.equal(isNewsletterHomepageLink("https://kicker.example/story"), false);
});

test("a full email with long content and both sponsors stays under Gmail's clipping limit", (t) => {
  const sponsor = (prefix) => Object.fromEntries(
    Object.entries({ LABEL: "Sponsored", TITLE: "T".repeat(100), DESCRIPTION: "D".repeat(300), CTA_TEXT: "Learn more", CTA_URL: `https://sponsor.example/${"c".repeat(200)}` })
      .map(([key, value]) => [`${prefix}_${key}`, value]),
  );
  const mailingAddress = "Kicker News, 100 Example Street, Suite 200, New York, NY 10001, USA";
  withEnv(t, {
    APP_BASE_URL: "https://www.kicker.example",
    NEWSLETTER_MAILING_ADDRESS: mailingAddress,
    ...sponsor("NEWSLETTER_TOP_SPONSOR"),
    ...sponsor("NEWSLETTER_MID_SPONSOR"),
  });

  const words = (length) => "word ".repeat(length / 5);
  // The longest realistic parts: a maximum-length address, long article URLs and
  // the source that adds the subscription label.
  const email = `${"a".repeat(64)}@${"b".repeat(185)}.com`;
  const stories = Array.from({ length: 40 }, (_, index) => ({
    title: words(300),
    summary: words(300),
    link: `https://www.nytimes.com/2026/03/20/world/${"long-slug-".repeat(25)}${index}.html`,
    source: "The New York Times",
    publishedAt: hoursAgo(1),
  }));
  const tracking = { sendLogId: "00000000-0000-4000-8000-000000000000", subscriptionId: 2147483647, email };
  const unsubscribeUrl = `https://www.kicker.example/api/unsubscribe?token=${"f".repeat(32)}`;

  for (const format of ["standard", "compact"]) {
    const html = buildNewsletterEmailHtml(stories, now, unsubscribeUrl, format, tracking, "category", { cadence: "weekly", moreCount: 999 });
    const bytes = Buffer.byteLength(html, "utf8");
    const head = Buffer.from(html, "utf8").subarray(0, 100_000).toString("utf8");

    assert.ok(bytes < 100_000, `${format} email is ${bytes} bytes`);
    assert.equal((html.match(/<article /g) ?? []).length, 40);
    assert.equal((html.match(/>Sponsored<\/p>/g) ?? []).length, 2);
    assert.ok(head.includes(unsubscribeUrl));
    assert.ok(head.includes(mailingAddress));
  }
});
