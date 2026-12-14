import { getFeedCoverage } from "./feeds.ts";
import type { NewsItem } from "./types.ts";

const BREAKING_TITLE_PATTERN =
  /\b(breaking|urgent|launches|missile|strike|earthquake|evacuation|war|attack|explosion)\b/i;

export function isBreakingStory(article: NewsItem): boolean {
  return BREAKING_TITLE_PATTERN.test(article.title);
}

/** The newest breaking story, else the newest story. Ties keep the earlier list position. */
export function getLeadArticle(articles: NewsItem[]): NewsItem | null {
  let newest: NewsItem | null = null;
  let newestBreaking: NewsItem | null = null;
  let newestTime = -Infinity;
  let newestBreakingTime = -Infinity;

  // Feeds arrive newest-first, but saved stories need not, so compare times.
  for (const article of articles) {
    const time = (article.publishedAt && Date.parse(article.publishedAt)) || 0;

    if (time > newestTime) {
      newest = article;
      newestTime = time;
    }

    if (time > newestBreakingTime && isBreakingStory(article)) {
      newestBreaking = article;
      newestBreakingTime = time;
    }
  }

  return newestBreaking ?? newest;
}

export function getCoverageLabel(source: string): string {
  const coverage = getFeedCoverage(source);

  if (coverage === "national") {
    return "U.S. News";
  }

  if (coverage === "international" || coverage === "both") {
    return "World News";
  }

  return "World News";
}

export function isNewYorkTimesSource(source: string): boolean {
  const normalizedSource = source.toLowerCase().replace(/[^a-z]/g, "");

  return (
    normalizedSource === "thenewyorktimes" ||
    normalizedSource === "newyorktimes" ||
    normalizedSource === "nytimes" ||
    normalizedSource === "nyt"
  );
}

export const LEAD_IMAGE_MAX_WIDTH = 960;

/**
 * Asks publishers that resize by query string for a lead image no wider than
 * 960 px. Signed URLs are left alone, because changing them breaks the image.
 */
export function capLeadImageWidth(imageUrl: string): string {
  const relativeBase = "http://relative.invalid";
  let url: URL;

  try {
    url = new URL(imageUrl, relativeBase);
  } catch {
    return imageUrl;
  }

  if (!["s", "sig", "signature"].some((key) => url.searchParams.has(key))) {
    for (const [widthKey, heightKey] of [["w", "h"], ["width", "height"]]) {
      const width = Number(url.searchParams.get(widthKey));
      if (!(width > LEAD_IMAGE_MAX_WIDTH)) continue;
      const height = Number(url.searchParams.get(heightKey));
      url.searchParams.set(widthKey, String(LEAD_IMAGE_MAX_WIDTH));
      if (height > 0) url.searchParams.set(heightKey, String(Math.round((height * LEAD_IMAGE_MAX_WIDTH) / width)));
    }
  }

  return url.origin === relativeBase ? `${url.pathname}${url.search}` : url.toString();
}

// A fixed zone keeps server and browser output identical. Eastern matches the newsletter.
// Created on first use: building them at module load slows phone startup.
let publishedDateFormat: Intl.DateTimeFormat | undefined;
let publishedCompactFormat: Intl.DateTimeFormat | undefined;

/** ICU versions differ in the kind of space before AM/PM, so use plain spaces. */
function formatEastern(format: Intl.DateTimeFormat, publishedAt: string): string {
  return `${format.format(new Date(publishedAt)).replace(/\s+/g, " ")} ET`;
}

export function formatPublishedDate(publishedAt: string | null): string {
  if (!publishedAt) {
    return "Date unavailable";
  }

  publishedDateFormat ??= new Intl.DateTimeFormat("en-US", {
    dateStyle: "medium",
    timeStyle: "short",
    timeZone: "America/New_York",
  });

  return formatEastern(publishedDateFormat, publishedAt);
}

export function formatPublishedCompact(publishedAt: string | null): string {
  if (!publishedAt) {
    return "";
  }

  publishedCompactFormat ??= new Intl.DateTimeFormat("en-US", {
    month: "2-digit",
    day: "2-digit",
    year: "2-digit",
    hour: "numeric",
    minute: "2-digit",
    timeZone: "America/New_York",
  });

  return formatEastern(publishedCompactFormat, publishedAt).replace(",", "");
}
