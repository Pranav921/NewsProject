import type {
  NewsItem,
  NewsletterArticleMode,
  NewsletterEmailFormat,
  NewsletterFrequency,
  NewsletterSortOrder,
  SponsorConfig,
} from "./types.ts";
import {
  getNewsletterMidSponsor,
  getNewsletterTopSponsor,
} from "./sponsors.ts";
import { isNewYorkTimesSource } from "./news-presentation.ts";

import { getArticleCategory, getCategoryLabel, orderNewsletterArticles } from "./news-categories.ts";

const NEWSLETTER_TIME_ZONE = "America/New_York";
export const NEWSLETTER_ARTICLE_LIMIT = 40;
export const NEWSLETTER_PREHEADER_TEXT =
  "Top headlines from trusted sources in under 5 minutes.";
// Long titles in the click URL would push a full email past Gmail's clipping limit.
const TRACKED_TITLE_LIMIT = 100;
const SEE_ALL_LINK_TITLE = "See all stories";

export type NewsletterSubscriptionRow = {
  article_mode?: NewsletterArticleMode | null;
  sort_order?: NewsletterSortOrder | null;
  custom_frequency: string | null;
  email: string;
  email_format?: NewsletterEmailFormat | null;
  id: number;
  is_active: boolean;
  last_error: string | null;
  last_sent_at: string | null;
  last_status: string | null;
  frequency: NewsletterFrequency;
  unsubscribe_token: string | null;
  user_id: string | null;
};

export type NewsletterCadence = "daily" | "weekly";

type NewsletterEligibilityResult = {
  automaticFrequency: NewsletterCadence;
  eligible: boolean;
  reason: "already-sent-recently" | "inactive";
};

export type NewsletterRenderOptions = {
  cadence?: NewsletterCadence;
  // Qualifying stories left out by the article limit.
  moreCount?: number;
};

type NewsletterTracking = {
  sendLogId: string;
  subscriptionId: number;
  email: string;
};

const DAY_MS = 24 * 60 * 60 * 1000;
// `sendEveryDays` counts New York calendar days. The window lengths are how far
// back stories go, without and with a previous send.
const CADENCES = {
  daily: { sendEveryDays: 1, firstWindowMs: DAY_MS, maxWindowMs: 2 * DAY_MS },
  weekly: { sendEveryDays: 7, firstWindowMs: 7 * DAY_MS, maxWindowMs: 7 * DAY_MS },
};

// Legacy `hourly` and `custom` rows are delivered daily; stored values stay as they are.
export function getNewsletterCadence(frequency: string): NewsletterCadence {
  return frequency === "weekly" ? "weekly" : "daily";
}

export function canUserReceiveAutomaticNewsletterNow(
  subscription: NewsletterSubscriptionRow,
  now: Date,
): NewsletterEligibilityResult {
  const cadence = getNewsletterCadence(subscription.frequency);

  if (!subscription.is_active) {
    return { automaticFrequency: cadence, eligible: false, reason: "inactive" };
  }

  const lastSentTimestamp = Date.parse(subscription.last_sent_at ?? "");

  if (Number.isNaN(lastSentTimestamp)) {
    return { automaticFrequency: cadence, eligible: true, reason: "inactive" };
  }

  return {
    automaticFrequency: cadence,
    eligible:
      getNewYorkDayNumber(now) - getNewYorkDayNumber(new Date(lastSentTimestamp)) >=
      CADENCES[cadence].sendEveryDays,
    reason: "already-sent-recently",
  };
}

// The stories for one subscriber: published after their previous send and no
// further back than their cadence allows. `last_sent_at` must be the value read
// before any claim.
export function getRecentNewsletterArticles(
  articles: NewsItem[],
  now: Date,
  subscription: Pick<NewsletterSubscriptionRow, "frequency" | "last_sent_at">,
): NewsItem[] {
  const { firstWindowMs, maxWindowMs } =
    CADENCES[getNewsletterCadence(subscription.frequency)];
  const lastSentTimestamp = Date.parse(subscription.last_sent_at ?? "");
  const hasPreviousSend = !Number.isNaN(lastSentTimestamp);
  const earliest = now.getTime() - (hasPreviousSend ? maxWindowMs : firstWindowMs);

  return articles.filter((article) => {
    const published = Date.parse(article.publishedAt ?? "");

    // A missing or invalid date is NaN, which fails every comparison.
    return (
      published <= now.getTime() &&
      published >= earliest &&
      (!hasPreviousSend || published > lastSentTimestamp)
    );
  });
}

export function buildNewsletterEmailSubject(
  articleCount: number,
  cadence: NewsletterCadence = "daily",
): string {
  const period = cadence === "weekly" ? "this week's" : "today's";

  return `Kicker News: ${period} ${countStories(articleCount)}`;
}

function countStories(count: number): string {
  return count === 1 ? "1 story" : `${count} stories`;
}

function newsletterHeading(cadence: NewsletterCadence): string {
  return cadence === "weekly" ? "This week's headlines" : "Today's headlines";
}

function describeRoundup(
  cadence: NewsletterCadence,
  articleCount: number,
  now?: Date,
): string {
  const dateLabel = now
    ? ` for ${now.toLocaleDateString("en-US", {
        month: "long",
        day: "numeric",
        year: "numeric",
        timeZone: NEWSLETTER_TIME_ZONE,
      })}`
    : "";
  const period = cadence === "weekly" ? "from the past week" : "since yesterday";

  return `Your ${cadence} roundup${dateLabel}: ${countStories(articleCount)} ${period}.`;
}

function describeMoreStories(moreCount: number): string {
  return `${moreCount} more ${moreCount === 1 ? "story" : "stories"} on Kicker News.`;
}

function buildSeeAllUrl(tracking: NewsletterTracking | null): string {
  return buildTrackedUrl(getAppBaseUrl(), tracking, SEE_ALL_LINK_TITLE);
}

// A "see all" click is not a story click, so personalization ignores it.
export function isNewsletterHomepageLink(link: string): boolean {
  return link === new URL(getAppBaseUrl()).href;
}

function buildSeeAllHtml(
  moreCount: number,
  tracking: NewsletterTracking | null,
): string {
  return moreCount > 0
    ? `<p style="margin:20px 0 0;color:#475569;font-size:14px;line-height:1.7;">${escapeHtml(describeMoreStories(moreCount))} <a href="${escapeAttribute(buildSeeAllUrl(tracking))}" style="color:#0369a1;font-weight:600;">See all stories</a></p>`
    : "";
}

function buildSeeAllText(
  moreCount: number,
  tracking: NewsletterTracking | null,
): string[] {
  return moreCount > 0
    ? [describeMoreStories(moreCount), `See all stories: ${buildSeeAllUrl(tracking)}`, ""]
    : [];
}

function getMailingAddress(): string {
  return process.env.NEWSLETTER_MAILING_ADDRESS?.trim() ?? "";
}

// Indentation is a large share of a full email and changes nothing on screen.
function stripIndentation(html: string): string {
  return html.replace(/\n\s+/g, "\n");
}

export function buildNewsletterEmailHtml(
  articles: NewsItem[],
  now: Date,
  unsubscribeUrl: string,
  emailFormat: "standard" | "compact" = "standard",
  tracking: NewsletterTracking | null = null,
  sortOrder: NewsletterSortOrder = "default",
  { cadence = "daily", moreCount = 0 }: NewsletterRenderOptions = {},
): string {
  articles = orderNewsletterArticles(articles, sortOrder);
  const topSponsor = getNewsletterTopSponsor();
  const midSponsor = getNewsletterMidSponsor();

  if (emailFormat === "compact") {
    return stripIndentation(buildCompactNewsletterEmailHtml(
      articles,
      now,
      unsubscribeUrl,
      tracking,
      topSponsor,
      midSponsor,
      sortOrder,
      cadence,
      moreCount,
    ));
  }

  const midpointIndex =
    midSponsor && articles.length > 3
      ? Math.min(Math.max(Math.ceil(articles.length / 2), 1), articles.length - 1)
      : -1;
  const articleMarkup = articles
    .map((article, index) => {
      const publishedLabel = formatPublishedTime(article.publishedAt);
      const summary = article.summary
        ? `<p style="margin:12px 0 0;color:#475569;font-size:14px;line-height:1.7;">${escapeHtml(article.summary)}</p>`
        : "";
      const publishedMarkup = publishedLabel
        ? `<p style="margin:8px 0 0;color:#64748b;font-size:13px;">Published ${escapeHtml(publishedLabel)}</p>`
        : "";
      const trackedLink = buildTrackedUrl(
        article.link,
        tracking,
        article.title,
        article.source,
      );
      const subscriptionRequiredMarkup = isNewYorkTimesSource(article.source)
        ? `<span style="display:inline-block;margin-left:8px;border:1px solid #cbd5e1;border-radius:9999px;padding:3px 8px;color:#475569;font-size:10px;font-weight:600;letter-spacing:normal;text-transform:none;">Subscription required</span>`
        : "";

      const articleBlock = `${buildCategoryHeadingHtml(articles, index, sortOrder)}
        <article style="padding:24px 0;border-top:1px solid #e2e8f0;">
          <p style="margin:0;color:#0369a1;font-size:12px;font-weight:700;letter-spacing:0.12em;text-transform:uppercase;">${escapeHtml(article.source)}${subscriptionRequiredMarkup}</p>
          <h2 style="margin:10px 0 0;font-size:22px;line-height:1.3;color:#0f172a;">${escapeHtml(article.title)}</h2>
          ${publishedMarkup}
          ${summary}
          <p style="margin:16px 0 0;">
            <a href="${escapeAttribute(trackedLink)}" style="display:inline-block;border-radius:9999px;background:#0f172a;color:#ffffff;padding:10px 18px;font-size:14px;font-weight:600;text-decoration:none;">Read more</a>
          </p>
        </article>
      `;

      if (midSponsor && index === midpointIndex - 1) {
        return `${articleBlock}${buildSponsorBlockHtml(midSponsor)}`;
      }

      return articleBlock;
    })
    .join("");

  const trackingPixel = tracking
    ? `<img src="${escapeAttribute(buildOpenTrackingUrl(tracking))}" alt="" width="1" height="1" style="display:block;border:0;outline:none;opacity:0;" />`
    : "";
  const hiddenPreheaderMarkup = buildHiddenPreheaderHtml(
    NEWSLETTER_PREHEADER_TEXT,
  );
  const mailingAddress = getMailingAddress();
  const mailingAddressMarkup = mailingAddress
    ? `<p style="margin:16px 0 0;color:#64748b;font-size:13px;line-height:1.7;">${escapeHtml(mailingAddress)}</p>`
    : "";

  return stripIndentation(`
    <div style="margin:0;padding:32px 16px;background:#f8fafc;font-family:Arial,sans-serif;">
      <div style="margin:0 auto;max-width:720px;background:#ffffff;border:1px solid #e2e8f0;border-radius:24px;padding:32px;box-shadow:0 10px 30px rgba(15,23,42,0.08);">
        ${hiddenPreheaderMarkup}
        <p style="margin:0;color:#0369a1;font-size:12px;font-weight:700;letter-spacing:0.18em;text-transform:uppercase;">Kicker News</p>
        <p style="margin:14px 0 0;">
          <a href="${escapeAttribute(unsubscribeUrl)}" style="display:inline-block;border-radius:9999px;border:1px solid #cbd5e1;color:#475569;padding:8px 14px;font-size:13px;font-weight:600;text-decoration:none;">Unsubscribe</a>
        </p>
        ${topSponsor ? buildSponsorBlockHtml(topSponsor) : ""}
        <h1 style="margin:14px 0 0;color:#0f172a;font-size:34px;line-height:1.1;">${escapeHtml(newsletterHeading(cadence))}</h1>
        <p style="margin:14px 0 0;color:#475569;font-size:15px;line-height:1.7;">
          ${escapeHtml(describeRoundup(cadence, articles.length, now))}
        </p>
        <section style="margin-top:28px;">
          ${articleMarkup}
        </section>
        ${buildSeeAllHtml(moreCount, tracking)}
        <p style="margin:28px 0 0;color:#64748b;font-size:13px;line-height:1.7;">
          You are receiving this email because you subscribed to Kicker News updates.
          <a href="${escapeAttribute(unsubscribeUrl)}" style="color:#0369a1;">Unsubscribe instantly</a>.
        </p>
        ${mailingAddressMarkup}
        ${trackingPixel}
      </div>
    </div>
  `);
}

export function buildNewsletterEmailText(
  articles: NewsItem[],
  unsubscribeUrl: string,
  emailFormat: "standard" | "compact" = "standard",
  sortOrder: NewsletterSortOrder = "default",
  {
    cadence = "daily",
    moreCount = 0,
    tracking = null,
  }: NewsletterRenderOptions & { tracking?: NewsletterTracking | null } = {},
): string {
  articles = orderNewsletterArticles(articles, sortOrder);
  const topSponsor = getNewsletterTopSponsor();
  const midSponsor = getNewsletterMidSponsor();
  const introLines = [
    newsletterHeading(cadence),
    describeRoundup(cadence, articles.length),
  ];
  const seeAllLines = buildSeeAllText(moreCount, tracking);

  if (emailFormat === "compact") {
    return buildCompactNewsletterEmailText(
      articles,
      unsubscribeUrl,
      topSponsor,
      midSponsor,
      sortOrder,
      introLines,
      seeAllLines,
    );
  }

  const mailingAddress = getMailingAddress();

  return [
    "Kicker News",
    "",
    `Unsubscribe: ${unsubscribeUrl}`,
    ...(topSponsor ? ["", ...buildSponsorBlockText(topSponsor), ""] : []),
    "",
    ...introLines,
    "",
    ...articles.flatMap((article, index) => {
      const publishedLabel = formatPublishedTime(article.publishedAt);
      const lines = [
        categoryHeading(articles, index, sortOrder),
        `${article.title}`,
        `Source: ${article.source}${isNewYorkTimesSource(article.source) ? " (Subscription required)" : ""}`,
        publishedLabel ? `Published: ${publishedLabel}` : null,
        article.summary ?? null,
        `Read more: ${article.link}`,
        "",
      ].filter((line): line is string => Boolean(line));

      if (
        midSponsor &&
        articles.length > 3 &&
        index === Math.min(Math.max(Math.ceil(articles.length / 2), 1), articles.length - 1) - 1
      ) {
        return [...lines, ...buildSponsorBlockText(midSponsor), ""];
      }

      return lines;
    }),
    ...seeAllLines,
    ...(mailingAddress ? ["", mailingAddress] : []),
    "Unsubscribe:",
    unsubscribeUrl,
  ].filter((line): line is string => Boolean(line)).join("\n");
}

function buildCompactNewsletterEmailHtml(
  articles: NewsItem[],
  now: Date,
  unsubscribeUrl: string,
  tracking: NewsletterTracking | null,
  topSponsor: SponsorConfig | null,
  midSponsor: SponsorConfig | null,
  sortOrder: NewsletterSortOrder,
  cadence: NewsletterCadence,
  moreCount: number,
): string {
  const midpointIndex =
    midSponsor && articles.length > 3
      ? Math.min(Math.max(Math.ceil(articles.length / 2), 1), articles.length - 1)
      : -1;
  const articleMarkup = articles
    .map((article, index) => {
      const trackedLink = buildTrackedUrl(
        article.link,
        tracking,
        article.title,
        article.source,
      );
      const subscriptionRequiredMarkup = isNewYorkTimesSource(article.source)
        ? `<span style="display:inline-block;margin-left:8px;border:1px solid #cbd5e1;border-radius:9999px;padding:2px 7px;color:#475569;font-size:9px;font-weight:600;letter-spacing:normal;text-transform:none;">Subscription required</span>`
        : "";

      const articleBlock = `${buildCategoryHeadingHtml(articles, index, sortOrder)}
        <article style="padding:16px 0;border-top:1px solid #e2e8f0;">
          <p style="margin:0;color:#0369a1;font-size:11px;font-weight:700;letter-spacing:0.12em;text-transform:uppercase;">${escapeHtml(article.source)}${subscriptionRequiredMarkup}</p>
          <p style="margin:8px 0 0;font-size:16px;line-height:1.4;color:#0f172a;font-weight:600;">
            <a href="${escapeAttribute(trackedLink)}" style="color:#0f172a;text-decoration:none;">${escapeHtml(article.title)}</a>
          </p>
        </article>
      `;

      if (midSponsor && index === midpointIndex - 1) {
        return `${articleBlock}${buildSponsorBlockHtml(midSponsor)}`;
      }

      return articleBlock;
    })
    .join("");

  const trackingPixel = tracking
    ? `<img src="${escapeAttribute(buildOpenTrackingUrl(tracking))}" alt="" width="1" height="1" style="display:block;border:0;outline:none;opacity:0;" />`
    : "";
  const hiddenPreheaderMarkup = buildHiddenPreheaderHtml(
    NEWSLETTER_PREHEADER_TEXT,
  );
  const mailingAddress = getMailingAddress();
  const mailingAddressMarkup = mailingAddress
    ? `<p style="margin:14px 0 0;color:#64748b;font-size:12px;line-height:1.6;">${escapeHtml(mailingAddress)}</p>`
    : "";

  return `
    <div style="margin:0;padding:24px 12px;background:#f8fafc;font-family:Arial,sans-serif;">
      <div style="margin:0 auto;max-width:640px;background:#ffffff;border:1px solid #e2e8f0;border-radius:20px;padding:24px;box-shadow:0 10px 26px rgba(15,23,42,0.08);">
        ${hiddenPreheaderMarkup}
        <div style="display:flex;flex-wrap:wrap;gap:12px;align-items:center;justify-content:space-between;">
          <p style="margin:0;color:#0369a1;font-size:11px;font-weight:700;letter-spacing:0.18em;text-transform:uppercase;">Kicker News</p>
          <a href="${escapeAttribute(unsubscribeUrl)}" style="display:inline-block;border-radius:9999px;border:1px solid #cbd5e1;color:#475569;padding:6px 12px;font-size:12px;font-weight:600;text-decoration:none;">Unsubscribe</a>
        </div>
        ${topSponsor ? buildSponsorBlockHtml(topSponsor) : ""}
        <h1 style="margin:14px 0 0;color:#0f172a;font-size:24px;line-height:1.2;">${escapeHtml(newsletterHeading(cadence))}</h1>
        <p style="margin:8px 0 0;color:#64748b;font-size:13px;line-height:1.6;">
          ${escapeHtml(describeRoundup(cadence, articles.length, now))}
        </p>
        <section style="margin-top:18px;">
          ${articleMarkup}
        </section>
        ${buildSeeAllHtml(moreCount, tracking)}
        <p style="margin:18px 0 0;color:#64748b;font-size:12px;line-height:1.6;">
          You are receiving this email because you subscribed to Kicker News updates.
          <a href="${escapeAttribute(unsubscribeUrl)}" style="color:#0369a1;">Unsubscribe instantly</a>.
        </p>
        ${mailingAddressMarkup}
        ${trackingPixel}
      </div>
    </div>
  `;
}

function buildCompactNewsletterEmailText(
  articles: NewsItem[],
  unsubscribeUrl: string,
  topSponsor: SponsorConfig | null,
  midSponsor: SponsorConfig | null,
  sortOrder: NewsletterSortOrder,
  introLines: string[],
  seeAllLines: string[],
): string {
  const midpointIndex =
    midSponsor && articles.length > 3
      ? Math.min(Math.max(Math.ceil(articles.length / 2), 1), articles.length - 1)
      : -1;
  const mailingAddress = getMailingAddress();

  return [
    "Kicker News",
    "",
    `Unsubscribe: ${unsubscribeUrl}`,
    ...(topSponsor ? ["", ...buildSponsorBlockText(topSponsor), ""] : []),
    "",
    ...introLines,
    "",
    ...articles.flatMap((article, index) => {
      const subscriptionLabel = isNewYorkTimesSource(article.source)
        ? " - Subscription required"
        : "";
      const lines = [
        categoryHeading(articles, index, sortOrder),
        `${article.title} (${article.source})${subscriptionLabel}`,
        article.link,
        "",
      ];

      if (midSponsor && index === midpointIndex - 1) {
        return [...lines, ...buildSponsorBlockText(midSponsor), ""];
      }

      return lines;
    }),
    ...seeAllLines,
    ...(mailingAddress ? ["", mailingAddress] : []),
    "Unsubscribe:",
    unsubscribeUrl,
  ].filter((line): line is string => Boolean(line)).join("\n");
}

function categoryHeading(articles: NewsItem[], index: number, sortOrder: NewsletterSortOrder): string {
  const category = getArticleCategory(articles[index]);
  return sortOrder === "category" && (index === 0 || getArticleCategory(articles[index - 1]) !== category)
    ? getCategoryLabel(category) : "";
}

function buildCategoryHeadingHtml(articles: NewsItem[], index: number, sortOrder: NewsletterSortOrder): string {
  const heading = categoryHeading(articles, index, sortOrder);
  return heading ? `<h2 style="margin:24px 0 8px;color:#0369a1;font-size:18px;">${escapeHtml(heading)}</h2>` : "";
}

function buildSponsorBlockHtml(sponsor: SponsorConfig): string {
  return `
    <section style="margin-top:18px;border:1px solid #dbeafe;background:#f8fbff;border-radius:20px;padding:18px;">
      <p style="margin:0;color:#0369a1;font-size:11px;font-weight:700;letter-spacing:0.14em;text-transform:uppercase;">${escapeHtml(sponsor.label)}</p>
      <h2 style="margin:10px 0 0;font-size:20px;line-height:1.3;color:#0f172a;">${escapeHtml(sponsor.title)}</h2>
      <p style="margin:10px 0 0;color:#475569;font-size:14px;line-height:1.7;">${escapeHtml(sponsor.description)}</p>
      <p style="margin:14px 0 0;">
        <a href="${escapeAttribute(sponsor.ctaUrl)}" style="display:inline-block;border-radius:9999px;background:#0f172a;color:#ffffff;padding:10px 18px;font-size:14px;font-weight:600;text-decoration:none;">${escapeHtml(sponsor.ctaText)}</a>
      </p>
    </section>
  `;
}

function buildHiddenPreheaderHtml(preheaderText: string): string {
  return `
    <div style="display:none;max-height:0;max-width:0;overflow:hidden;opacity:0;mso-hide:all;font-size:1px;line-height:1px;color:#ffffff;">
      ${escapeHtml(preheaderText)}
    </div>
    <div style="display:none;max-height:0;max-width:0;overflow:hidden;opacity:0;mso-hide:all;font-size:1px;line-height:1px;color:#ffffff;">
      &zwnj;&nbsp;&zwnj;&nbsp;&zwnj;&nbsp;&zwnj;&nbsp;&zwnj;&nbsp;&zwnj;&nbsp;
    </div>
  `;
}

function buildSponsorBlockText(sponsor: SponsorConfig): string[] {
  return [
    sponsor.label,
    sponsor.title,
    sponsor.description,
    `${sponsor.ctaText}: ${sponsor.ctaUrl}`,
  ];
}

export function buildNewsletterUnsubscribeUrl(token: string): string {
  const baseUrl = getAppBaseUrl();

  return `${baseUrl}/api/unsubscribe?token=${encodeURIComponent(token)}`;
}

export function buildOpenTrackingUrl(tracking: {
  sendLogId: string;
  subscriptionId: number;
  email: string;
}) {
  const baseUrl = getAppBaseUrl();

  return `${baseUrl}/api/newsletter/open?sendLogId=${encodeURIComponent(
    tracking.sendLogId,
  )}&subscriptionId=${encodeURIComponent(
    tracking.subscriptionId,
  )}&email=${encodeURIComponent(tracking.email)}`;
}

export function buildTrackedUrl(
  destination: string,
  tracking:
    | { sendLogId: string; subscriptionId: number; email: string }
    | null,
  title?: string,
  source?: string,
) {
  if (!tracking) {
    return destination;
  }

  const baseUrl = getAppBaseUrl();
  const params = new URLSearchParams({
    sendLogId: tracking.sendLogId,
    subscriptionId: String(tracking.subscriptionId),
    email: tracking.email,
    url: destination,
  });

  if (title) {
    // Array.from keeps a surrogate pair from being cut in half.
    params.set("title", Array.from(title).slice(0, TRACKED_TITLE_LIMIT).join(""));
  }

  if (source) {
    params.set("source", source);
  }

  return `${baseUrl}/api/newsletter/click?${params.toString()}`;
}

// Counts New York calendar days, so differences ignore send-time drift and DST.
function getNewYorkDayNumber(date: Date): number {
  const calendarDate = new Intl.DateTimeFormat("en-CA", {
    timeZone: NEWSLETTER_TIME_ZONE,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(date);

  return Date.parse(calendarDate) / DAY_MS;
}

function formatPublishedTime(value: string | null): string | null {
  if (!value) {
    return null;
  }

  const timestamp = Date.parse(value);

  if (Number.isNaN(timestamp)) {
    return null;
  }

  return new Intl.DateTimeFormat("en-US", {
    dateStyle: "medium",
    timeStyle: "short",
    timeZone: NEWSLETTER_TIME_ZONE,
  }).format(new Date(timestamp));
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function escapeAttribute(value: string): string {
  return escapeHtml(value);
}

function getAppBaseUrl(): string {
  const configuredBaseUrl = process.env.APP_BASE_URL?.trim();

  if (configuredBaseUrl) {
    return configuredBaseUrl.replace(/\/+$/, "");
  }

  if (process.env.NODE_ENV === "development") {
    return "http://localhost:3000";
  }

  throw new Error("Missing APP_BASE_URL environment variable.");
}
