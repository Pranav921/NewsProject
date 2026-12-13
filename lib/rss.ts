import { categoryFromPublisherLabels, getArticleCategory } from "./news-categories.ts";
import { RSS_FEEDS } from "./feeds.ts";
import { compareNewestFirst, normalizeArticleLink } from "./news-updates.ts";
import { cleanSummary, stripCdata, stripHtml } from "./rss-format.ts";
import type { FeedDefinition, FeedIssue, FeedStatus, NewsItem } from "./types.ts";
import { createFeedCache, FEED_TIMEOUT_MS, isConnectionError, isInterrupted } from "./feed-cache.ts";
import { readNewsFixtureSnapshot } from "./news-fixture.ts";

const cacheGlobal = globalThis as typeof globalThis & { __kickerFeedCache?: ReturnType<typeof createFeedCache<NewsItem>> };
const feedCache = cacheGlobal.__kickerFeedCache ??= createFeedCache<NewsItem>();

function truncateSummary(summary: string, maxLength = 220): string | null {
  const minimumSummaryLength = 50;

  if (!summary) {
    return null;
  }

  // Very short summaries usually read like broken fragments, so it is clearer
  // to treat them as missing and let the UI show a fallback message.
  if (summary.length < minimumSummaryLength) {
    return null;
  }

  if (summary.length <= maxLength) {
    return summary;
  }

  // First choice: end on a full sentence if we can do that without making the
  // summary too short.
  const trimmedSummary = summary.slice(0, maxLength).trim();
  const lastPeriodIndex = trimmedSummary.lastIndexOf(".");

  if (lastPeriodIndex >= minimumSummaryLength) {
    return trimmedSummary.slice(0, lastPeriodIndex + 1).trim();
  }

  // Second choice: stop at the last whole word so we avoid cutting a word in
  // half, then add an ellipsis because the sentence is incomplete.
  const lastSpaceIndex = trimmedSummary.lastIndexOf(" ");

  if (lastSpaceIndex >= minimumSummaryLength) {
    return `${trimmedSummary.slice(0, lastSpaceIndex).trim()}...`;
  }

  return `${trimmedSummary}...`;
}

function getFirstTagValue(block: string, tagName: string): string | null {
  const pattern = new RegExp(`<${tagName}[^>]*>([\\s\\S]*?)<\\/${tagName}>`, "i");
  const match = block.match(pattern);

  if (!match?.[1]) {
    return null;
  }

  return stripCdata(match[1]).trim();
}

function getAtomLink(block: string): string | null {
  const alternateLinkMatch = block.match(
    /<link\b[^>]*rel=["']alternate["'][^>]*href=["']([^"']+)["'][^>]*\/?>/i,
  );

  if (alternateLinkMatch?.[1]) {
    return alternateLinkMatch[1].trim();
  }

  const anyLinkMatch = block.match(/<link\b[^>]*href=["']([^"']+)["'][^>]*\/?>/i);
  return anyLinkMatch?.[1]?.trim() ?? null;
}

function getFeedBlocks(xml: string): string[] {
  // RSS usually uses <item>, while Atom usually uses <entry>.
  const itemMatches = [...xml.matchAll(/<item\b[\s\S]*?<\/item>/gi)].map(
    (match) => match[0],
  );

  if (itemMatches.length > 0) {
    return itemMatches;
  }

  return [...xml.matchAll(/<entry\b[\s\S]*?<\/entry>/gi)].map((match) => match[0]);
}

function parseDate(value: string | null): string | null {
  if (!value) {
    return null;
  }

  const timestamp = Date.parse(value);
  return Number.isNaN(timestamp) ? null : new Date(timestamp).toISOString();
}

function normalizeImageUrl(value: string | null): string | null {
  if (!value) {
    return null;
  }

  const trimmedValue = stripCdata(value)
    .replace(/&amp;/g, "&")
    .trim();

  if (!trimmedValue) {
    return null;
  }

  if (trimmedValue.startsWith("//")) {
    return `https:${trimmedValue}`;
  }

  if (/^https?:\/\//i.test(trimmedValue)) {
    return trimmedValue;
  }

  return null;
}

function upgradeImageUrl(value: string): string {
  let upgradedValue = value;

  // Many publishers expose WordPress-style resized derivatives such as
  // `photo-300x200.jpg`. Prefer the original asset path when possible.
  upgradedValue = upgradedValue.replace(/-\d{2,4}x\d{2,4}(?=\.(?:jpg|jpeg|png|webp))/i, "");

  try {
    const parsedUrl = new URL(upgradedValue);

    if (parsedUrl.searchParams.has("w")) {
      parsedUrl.searchParams.set("w", "1600");
    }
    if (parsedUrl.searchParams.has("width")) {
      parsedUrl.searchParams.set("width", "1600");
    }
    if (parsedUrl.searchParams.has("h")) {
      parsedUrl.searchParams.delete("h");
    }
    if (parsedUrl.searchParams.has("height")) {
      parsedUrl.searchParams.delete("height");
    }
    if (parsedUrl.searchParams.has("q")) {
      parsedUrl.searchParams.set("q", "90");
    }
    if (parsedUrl.searchParams.has("quality")) {
      parsedUrl.searchParams.set("quality", "90");
    }

    upgradedValue = parsedUrl.toString();
  } catch {
    return upgradedValue;
  }

  return upgradedValue;
}

function getFirstAttributeValue(block: string, tagPattern: string, attributeName: string): string | null {
  const pattern = new RegExp(`<${tagPattern}[^>]*\\b${attributeName}=["']([^"']+)["'][^>]*\\/?>`, "i");
  const match = block.match(pattern);

  return normalizeImageUrl(match?.[1] ?? null);
}

function parseSrcsetLargestCandidate(srcset: string): string | null {
  const candidates = srcset
    .split(",")
    .map((candidate) => candidate.trim())
    .map((candidate) => {
      const [urlPart, descriptorPart] = candidate.split(/\s+/, 2);
      const normalizedUrl = normalizeImageUrl(urlPart ?? null);

      if (!normalizedUrl) {
        return null;
      }

      const widthMatch = descriptorPart?.match(/(\d+)w/i);
      const densityMatch = descriptorPart?.match(/(\d+(?:\.\d+)?)x/i);
      const score = widthMatch
        ? Number.parseInt(widthMatch[1], 10)
        : densityMatch
          ? Math.round(Number.parseFloat(densityMatch[1]) * 1000)
          : 0;

      return {
        score,
        url: normalizedUrl,
      };
    })
    .filter((candidate): candidate is { score: number; url: string } => candidate !== null)
    .sort((left, right) => right.score - left.score);

  return candidates[0]?.url ?? null;
}

function extractImageFromHtml(value: string | null): string | null {
  if (!value) {
    return null;
  }

  const html = stripCdata(value);
  const srcsetMatch = html.match(/<img\b[^>]*\bsrcset=["']([^"']+)["'][^>]*>/i);
  const srcsetImage = srcsetMatch?.[1] ? parseSrcsetLargestCandidate(srcsetMatch[1]) : null;

  if (srcsetImage) {
    return srcsetImage;
  }

  const imgMatch = html.match(/<img\b[^>]*\bsrc=["']([^"']+)["'][^>]*>/i);
  return normalizeImageUrl(imgMatch?.[1] ?? null);
}

function selectLargestMediaImage(block: string): string | null {
  const mediaTagPattern = /<media:(?:content|thumbnail)\b[^>]*\/?>/gi;
  const tags = [...block.matchAll(mediaTagPattern)].map((match) => match[0]);

  const candidates = tags
    .map((tag) => {
      const urlMatch = tag.match(/\burl=["']([^"']+)["']/i);
      const widthMatch = tag.match(/\bwidth=["'](\d+)["']/i);
      const heightMatch = tag.match(/\bheight=["'](\d+)["']/i);
      const normalizedUrl = normalizeImageUrl(urlMatch?.[1] ?? null);

      if (!normalizedUrl) {
        return null;
      }

      const width = widthMatch?.[1] ? Number.parseInt(widthMatch[1], 10) : 0;
      const height = heightMatch?.[1] ? Number.parseInt(heightMatch[1], 10) : 0;

      return {
        score: width * height,
        url: normalizedUrl,
      };
    })
    .filter((candidate): candidate is { score: number; url: string } => candidate !== null)
    .sort((left, right) => right.score - left.score);

  return candidates[0]?.url ?? null;
}

function extractImageUrl(block: string, summarySource: string | null): string | null {
  const mediaContentImage =
    selectLargestMediaImage(block) ??
    getFirstAttributeValue(block, "media:content", "url") ??
    getFirstAttributeValue(block, "media:thumbnail", "url");

  if (mediaContentImage) {
    return upgradeImageUrl(mediaContentImage);
  }

  const enclosureBlockMatch = block.match(/<enclosure\b[^>]*\/?>/i);
  const enclosureBlock = enclosureBlockMatch?.[0] ?? null;
  const enclosureTypeMatch = enclosureBlock?.match(/\btype=["'](image\/[^"']+)["']/i);
  const enclosureUrlMatch = enclosureBlock?.match(/\burl=["']([^"']+)["']/i);
  const enclosureImage =
    enclosureTypeMatch?.[1] && enclosureUrlMatch?.[1]
      ? normalizeImageUrl(enclosureUrlMatch[1])
      : null;

  if (enclosureImage) {
    return upgradeImageUrl(enclosureImage);
  }

  const htmlImage = extractImageFromHtml(summarySource);
  return htmlImage ? upgradeImageUrl(htmlImage) : null;
}

function parseNewsItem(block: string, fallbackSource: string): NewsItem | null {
  const title = stripHtml(getFirstTagValue(block, "title") ?? "");
  const rawLink =
    getFirstTagValue(block, "link")?.trim() ??
    getAtomLink(block) ??
    getFirstTagValue(block, "guid")?.trim() ??
    "";
  const link = normalizeArticleLink(rawLink);
  const summarySource =
    getFirstTagValue(block, "description") ??
    getFirstTagValue(block, "content:encoded") ??
    getFirstTagValue(block, "summary") ??
    getFirstTagValue(block, "content");
  const source =
    stripHtml(getFirstTagValue(block, "source") ?? "") || fallbackSource;
  const publishedAt = parseDate(
    getFirstTagValue(block, "pubDate") ??
      getFirstTagValue(block, "published") ??
      getFirstTagValue(block, "updated") ??
      getFirstTagValue(block, "dc:date"),
  );
  const cleanedSummary = summarySource ? cleanSummary(summarySource) : "";
  const summary = truncateSummary(cleanedSummary);
  const imageUrl = extractImageUrl(block, summarySource);

  if (!title || !link) {
    return null;
  }

  return {
    title,
    link,
    source,
    summary,
    publishedAt,
    imageUrl,
  };
}

export function parseRssXml(xml: string, feed: FeedDefinition): NewsItem[] {
  const blocks = getFeedBlocks(xml);

  return blocks
    // Turn raw XML blocks into easy-to-render article objects.
    .map((block): NewsItem | null => {
      const item = parseNewsItem(block, feed.name);
      if (!item) return null;
      const labels = [...block.matchAll(/<category\b[^>]*>([\s\S]*?)<\/category>/gi)].map((match) => stripHtml(stripCdata(match[1].trim())));
      const atomLabels = [...block.matchAll(/<category\b[^>]*\bterm=["']([^"']+)["'][^>]*\/?>/gi)].map((match) => match[1]);
      return {
        ...item,
        category: feed.category && feed.category !== "general"
          ? feed.category
          : categoryFromPublisherLabels([...labels, ...atomLabels]),
      };
    })
    .filter((item): item is NewsItem => item !== null);
}

type GetAllNewsItemsOptions = {
  fresh?: boolean;
  // Receives background feed refreshes so request handlers can pass them to `after()`.
  defer?: (task: Promise<unknown>) => void;
};

class FeedFetchError extends Error {
  reason: string;
  constructor(reason: string) { super("feed-unavailable"); this.reason = reason; }
}

// Maps a feed failure to one short, fixed category for logs and diagnostics:
// timeout | dns | tls | network | http-<status> | not-a-feed | empty-feed | unknown.
// It never returns URLs, response bodies, headers or raw error messages.
export function classifyFeedFailure(error: unknown): string {
  if (error instanceof FeedFetchError) return error.reason;
  const failure = error as { name?: unknown; code?: unknown; cause?: { code?: unknown } } | null;
  if (failure?.name === "TimeoutError" || failure?.name === "AbortError") return "timeout";
  const code = String(failure?.cause?.code ?? failure?.code ?? "");
  if (/^(ENOTFOUND|EAI_AGAIN|ENODATA)$/.test(code)) return "dns";
  if (/CERT|SSL|TLS|SELF_SIGNED|HOSTNAME|UNABLE_TO_VERIFY/i.test(code)) return "tls";
  if (isConnectionError(error)) return "network";
  return "unknown";
}

// A 200 response with no items is either a removed endpoint redirected to an HTML
// page (often a homepage) or a genuinely empty/unparseable feed.
function emptyFeedReason(contentType: string, body: string) {
  return /html/i.test(contentType) || /^\s*(<!doctype html|<html)/i.test(body.slice(0, 200)) ? "not-a-feed" : "empty-feed";
}

// Node's fetch reuses pooled keep-alive sockets, which can be dead after the
// instance was paused. A new agent of the same kind as fetch's shared one has an
// empty pool. If the runtime does not expose it, the retry uses the shared pool.
export function freshConnectionOptions(): RequestInit {
  const shared = (globalThis as unknown as Record<symbol, object | undefined>)[Symbol.for("undici.globalDispatcher.1")];
  try {
    const Agent = shared!.constructor as new () => object;
    return { dispatcher: new Agent() } as RequestInit;
  } catch {
    return {};
  }
}

async function fetchFeed(
  feed: FeedDefinition,
  freshConnection = false,
): Promise<NewsItem[]> {
  const startedAt = Date.now();
  let redirected = false;
  try {
    const fetchOptions: RequestInit = {
      // The shared per-feed cache owns freshness for every consumer.
      cache: "no-store",
      headers: {
        "User-Agent": "breaking-news-site/0.1 (+https://github.com/)",
      },
    };

    const response = await fetch(feed.url, {
      ...fetchOptions,
      ...(freshConnection ? { ...freshConnectionOptions(), headers: { ...fetchOptions.headers, Connection: "close" } } : {}),
      signal: AbortSignal.timeout(FEED_TIMEOUT_MS),
    });

    redirected = response.redirected;
    if (!response.ok) throw new FeedFetchError(`http-${response.status}`);

    const xml = await response.text();
    const items = parseRssXml(xml, feed);
    if (!items.length) throw new FeedFetchError(emptyFeedReason(response.headers.get("content-type") ?? "", xml));
    console.info("[rss][feed]", { source: feed.name, category: feed.category ?? "headlines", count: items.length, durationMs: Date.now() - startedAt });
    return items;
  } catch (error) {
    // Bounded, sanitized diagnostics: publisher, topic, failure category only.
    const durationMs = Date.now() - startedAt;
    const reason = isInterrupted(durationMs) ? "interrupted" : classifyFeedFailure(error);
    console.warn("[rss][feed][unavailable]", { source: feed.name, category: feed.category ?? "headlines", reason, redirected, durationMs });
    // The cache reads only the error code (to decide on a retry) and never logs it.
    throw error;
  }
}

function dedupeByLink(items: NewsItem[]): NewsItem[] {
  const seenLinks = new Map<string, NewsItem>();

  return items.filter((item) => {
    // Links make a practical unique key because the same story can appear
    // across multiple feeds.
    const normalizedLink = normalizeArticleLink(item.link);

    const existing = seenLinks.get(normalizedLink);
    if (existing) {
      if (getArticleCategory(existing) === "general" && getArticleCategory(item) !== "general") existing.category = item.category;
      return false;
    }

    seenLinks.set(normalizedLink, item);
    return true;
  });
}

function sortNewestFirst(items: NewsItem[]): NewsItem[] {
  return [...items].sort(compareNewestFirst);
}

export async function getAllNewsItems(
  options: GetAllNewsItemsOptions = {},
): Promise<NewsItem[]> {
  return (await getNewsSnapshot(options)).articles;
}

export async function getNewsSnapshot(options: GetAllNewsItemsOptions = {}) {
  const fixtureSnapshot = await readNewsFixtureSnapshot(process.env);
  if (fixtureSnapshot) return fixtureSnapshot;

  const feedResults = await Promise.all(
    RSS_FEEDS.map((feed) => feedCache.read(feed.url, (freshConnection) => fetchFeed(feed, freshConnection), options.fresh, options.defer)),
  );
  const mergedItems = feedResults.flatMap((result) => result.items.map((item) => ({ ...item })));
  // Reader-facing detail for the feed-health notice. Counts keep their existing
  // meaning (Ask Kicker coverage relies on them); a stale feed is also a failed one.
  const issues: FeedIssue[] = feedResults.flatMap((result, index) => result.failed ? [{
    source: RSS_FEEDS[index].name,
    topic: RSS_FEEDS[index].category ?? "headlines",
    state: result.stale ? "stale" as const : "unavailable" as const,
    lastSuccessAt: result.lastSuccessAt ? new Date(result.lastSuccessAt).toISOString() : null,
  }] : []);

  // Keep the homepage predictable: no duplicates and newest stories first.
  const snapshot = {
    articles: sortNewestFirst(dedupeByLink(mergedItems)),
    feedStatus: { failedFeeds: feedResults.filter((result) => result.failed).length, staleFeeds: feedResults.filter((result) => result.stale).length, issues } satisfies FeedStatus,
  };
  console.info("[rss][snapshot]", { articleCount: snapshot.articles.length, failedFeeds: snapshot.feedStatus.failedFeeds, staleFeeds: snapshot.feedStatus.staleFeeds });
  return snapshot;
}
