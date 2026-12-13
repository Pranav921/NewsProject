import type { FeedStatus, NewsItem } from "./types";

export const PENDING_PREVIOUS_LINKS_KEY = "breaking-news-previous-links";
export const PENDING_NEW_ARTICLE_LINKS_KEY = "breaking-news-pending-new-links";
export const HANDLED_NEW_ARTICLE_LINKS_KEY = "breaking-news-handled-new-links";

export function preparePendingNewArticleRefresh(
  previousLinks: string[],
  newArticleLinks: string[],
) {
  sessionStorage.setItem(
    PENDING_PREVIOUS_LINKS_KEY,
    JSON.stringify(previousLinks),
  );
  sessionStorage.setItem(
    PENDING_NEW_ARTICLE_LINKS_KEY,
    JSON.stringify(newArticleLinks),
  );
}

/** Newest first; a missing date sorts as 0. Shared with the server feed. */
export function compareNewestFirst(left: NewsItem, right: NewsItem): number {
  const leftTime = left.publishedAt ? Date.parse(left.publishedAt) : 0;
  const rightTime = right.publishedAt ? Date.parse(right.publishedAt) : 0;

  return rightTime - leftTime;
}

/** Stories in `incoming` whose link is not in `current`, each once. */
export function getNewArticles(current: NewsItem[], incoming: NewsItem[]): NewsItem[] {
  const seenLinks = new Set(current.map((article) => normalizeArticleLink(article.link)));

  return incoming.filter((article) => {
    const link = normalizeArticleLink(article.link);
    if (!link || seenLinks.has(link)) return false;
    seenLinks.add(link);
    return true;
  });
}

/** A union, never a replacement: a poll may cover fewer feeds than the current list. */
export function mergeNewArticles(current: NewsItem[], incoming: NewsItem[]): NewsItem[] {
  return [...current, ...getNewArticles(current, incoming)].sort(compareNewestFirst);
}

/**
 * The new stories worth announcing. A source with nothing on screen, or one
 * reported unavailable, is a recovered feed rather than fresh news.
 */
export function getAnnouncedArticles(
  current: NewsItem[],
  detected: NewsItem[],
  feedStatus: FeedStatus | null,
): NewsItem[] {
  const shownSources = new Set(current.map((article) => article.source));
  const unavailableSources = new Set(
    feedStatus?.issues?.filter((issue) => issue.state === "unavailable").map((issue) => issue.source),
  );

  return detected.filter((article) => shownSources.has(article.source) && !unavailableSources.has(article.source));
}

/** Comfortably above the links one page holds, so a session never re-parses them. */
export const ARTICLE_LINK_MEMO_LIMIT = 5000;
const articleLinkMemo = new Map<string, string>();

export function getArticleLinkMemoSize() {
  return articleLinkMemo.size;
}

/** `canonicalizeArticleLink`, remembered by raw link: `new URL` is slow on phones. */
export function normalizeArticleLink(link: string): string {
  const known = articleLinkMemo.get(link);
  if (known !== undefined) return known;

  const normalized = canonicalizeArticleLink(link);
  // Full: forget the oldest entry.
  if (articleLinkMemo.size >= ARTICLE_LINK_MEMO_LIMIT) {
    articleLinkMemo.delete(articleLinkMemo.keys().next().value!);
  }
  articleLinkMemo.set(link, normalized);
  return normalized;
}

/** The canonical form of an absolute http(s) link; "" for anything else. */
export function canonicalizeArticleLink(link: string): string {
  try {
    const parsedUrl = new URL(link.trim());

    if (parsedUrl.protocol !== "http:" && parsedUrl.protocol !== "https:") {
      return "";
    }

    parsedUrl.hash = "";
    parsedUrl.pathname = parsedUrl.pathname.replace(/\/+$/, "") || "/";

    return parsedUrl.toString();
  } catch {
    // Relative and protocol-relative links have no scheme to trust.
    return "";
  }
}

export function getNewArticleLinks(
  previousLinks: string[],
  latestLinks: string[],
): string[] {
  const previousLinkSet = new Set(previousLinks.map(normalizeArticleLink));
  const seenNewNormalizedLinks = new Set<string>();

  // Compare the full previous list with the full latest list and keep every
  // truly new canonical link exactly once, even if feeds disagree about
  // trailing slashes or other normalizable URL differences.
  return latestLinks.filter((link) => {
    const normalizedLink = normalizeArticleLink(link);

    if (!normalizedLink || previousLinkSet.has(normalizedLink)) {
      return false;
    }

    if (seenNewNormalizedLinks.has(normalizedLink)) {
      return false;
    }

    seenNewNormalizedLinks.add(normalizedLink);
    return true;
  });
}

export function resolveCurrentLinks(
  currentLinks: string[],
  targetLinks: string[],
): string[] {
  const currentLinkMap = new Map(
    currentLinks.map((link) => [normalizeArticleLink(link), link]),
  );

  return targetLinks.flatMap((targetLink) => {
    const matchingCurrentLink = currentLinkMap.get(normalizeArticleLink(targetLink));
    return matchingCurrentLink ? [matchingCurrentLink] : [];
  });
}
