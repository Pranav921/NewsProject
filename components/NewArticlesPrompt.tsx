"use client";

import {
  getAnnouncedArticles,
  getNewArticles,
  HANDLED_NEW_ARTICLE_LINKS_KEY,
  mergeNewArticles,
  normalizeArticleLink,
  PENDING_PREVIOUS_LINKS_KEY,
  preparePendingNewArticleRefresh,
} from "@/lib/news-updates";
import { fetchLatestNews } from "@/lib/news-client";
import { countLabel } from "@/lib/plural";
import type { FeedStatus, NewsItem } from "@/lib/types";
import { useEffect, useMemo, useRef, useState } from "react";

export type DetectedUpdate = {
  articles: NewsItem[];
  feedStatus: FeedStatus | null;
};

type NewsUpdatesOptions = {
  articles: NewsItem[];
  feedStatus: FeedStatus | null;
  setArticles: (articles: NewsItem[]) => void;
  setFeedError: (message: string | null) => void;
  setFeedStatus: (status: FeedStatus | null) => void;
  /** Brings the full story list into view before the new stories are added. */
  onShow: () => void;
};

function describeStories(count: number) {
  return countLabel(count, "new story", "new stories");
}

/** Holds the stories the poll found until the reader asks for them. */
export function useNewsUpdates({
  articles,
  feedStatus,
  setArticles,
  setFeedError,
  setFeedStatus,
  onShow,
}: NewsUpdatesOptions) {
  const [pending, setPending] = useState<(DetectedUpdate & { announced: NewsItem[]; listKey: string }) | null>(null);
  const [announcement, setAnnouncement] = useState("");
  const [isRefreshing, setIsRefreshing] = useState(false);
  const listKey = useMemo(() => articles.map((article) => article.link).join("|"), [articles]);
  // Stories detected against an earlier list no longer apply.
  const current = pending?.listKey === listKey ? pending : null;

  function apply(update: DetectedUpdate) {
    setArticles(mergeNewArticles(articles, update.articles));
    setFeedStatus(update.feedStatus);
    setFeedError(null);
  }

  /** Returns false when the update was not taken, so the next poll offers it again. */
  function handleDetected(update: DetectedUpdate): boolean {
    // A manual refresh is authoritative and about to replace the list.
    if (isRefreshing) return false;

    const announced = getAnnouncedArticles(articles, update.articles, feedStatus);

    if (announced.length) {
      setPending({ ...update, announced, listKey });
      setAnnouncement(`${describeStories(announced.length)} available`);
      return true;
    }

    setPending(null);
    setAnnouncement("");

    if (update.articles.length) {
      // Only a recovered feed: add it quietly. A baseline left by a failed
      // refresh would otherwise badge these stories.
      sessionStorage.removeItem(PENDING_PREVIOUS_LINKS_KEY);
      apply(update);
    }

    return true;
  }

  function showPending() {
    if (!current || isRefreshing) return;

    preparePendingNewArticleRefresh(
      articles.map((article) => article.link),
      current.announced.map((article) => article.link),
    );
    onShow();
    apply(current);
    setPending(null);
    setAnnouncement(`${describeStories(current.announced.length)} added`);
  }

  async function trackRefresh(refresh: () => Promise<void>) {
    setIsRefreshing(true);
    setAnnouncement("");
    try {
      await refresh();
    } finally {
      setIsRefreshing(false);
    }
  }

  return {
    announcement,
    handleDetected,
    isRefreshing,
    pendingCount: current?.announced.length ?? 0,
    showPending,
    trackRefresh,
  };
}

type NewArticlesPromptProps = {
  initialLinks: string[];
  onDetected: (update: DetectedUpdate) => boolean;
};

const POLL_INTERVAL_MS = 180_000;

export function NewArticlesPrompt({
  initialLinks,
  onDetected,
}: NewArticlesPromptProps) {
  const initialLinksRef = useRef(initialLinks);
  const onDetectedRef = useRef(onDetected);
  const detectedKeyRef = useRef("");
  const initialLinksKey = useMemo(() => initialLinks.join("|"), [initialLinks]);

  useEffect(() => {
    initialLinksRef.current = initialLinks;
    onDetectedRef.current = onDetected;
  });

  useEffect(() => {
    let isCancelled = false;
    let inFlight = false;
    let lastCheckedAt = Date.now();
    const controller = new AbortController();
    // A changed list starts over: the same stories may need offering again.
    detectedKeyRef.current = "";

    async function checkForNewArticles() {
      if (inFlight || Date.now() - lastCheckedAt < 30000 || document.visibilityState !== "visible") return;
      inFlight = true;
      lastCheckedAt = Date.now();
      try {
        const currentInitialLinks = initialLinksRef.current;
        const handledNewLinks = JSON.parse(
          sessionStorage.getItem(HANDLED_NEW_ARTICLE_LINKS_KEY) ?? "[]",
        ) as string[];
        const handledNewLinkSet = new Set(
          handledNewLinks.map(normalizeArticleLink),
        );
        const normalizedInitialLinks = new Set(
          currentInitialLinks.map(normalizeArticleLink),
        );

        if (
          handledNewLinks.length > 0 &&
          handledNewLinks.every((link) =>
            normalizedInitialLinks.has(normalizeArticleLink(link)),
          )
        ) {
          sessionStorage.removeItem(HANDLED_NEW_ARTICLE_LINKS_KEY);
        }

        let feedStatus: FeedStatus | null = null;
        const latestArticles = await fetchLatestNews("checkForUpdates", {
          signal: controller.signal,
          onFeedStatus: (status) => { feedStatus = status; },
        });
        const detected = currentInitialLinks.length
          ? getNewArticles([], latestArticles).filter((article) => {
            const link = normalizeArticleLink(article.link);
            return !normalizedInitialLinks.has(link) && !handledNewLinkSet.has(link);
          })
          : [];
        const detectedKey = detected.map((article) => normalizeArticleLink(article.link)).sort().join("|");

        // An unchanged set must not touch the view.
        if (isCancelled || detectedKey === detectedKeyRef.current) return;
        if (onDetectedRef.current({ articles: detected, feedStatus })) {
          detectedKeyRef.current = detectedKey;
        }
      } catch {
        // Ignore temporary network errors and try again on the next check.
      } finally { inFlight = false; }
    }

    function handleVisibilityChange() {
      if (document.visibilityState === "visible") {
        void checkForNewArticles();
      }
    }

    document.addEventListener("visibilitychange", handleVisibilityChange);

    // Poll every three minutes while the page stays open so the prompt stays
    // reasonably fresh without feeling noisy or flickery.
    const pollInterval = window.setInterval(() => {
      if (document.visibilityState === "visible") {
        void checkForNewArticles();
      }
    }, POLL_INTERVAL_MS);

    // The server just loaded this feed. Do not immediately refetch all publishers
    // on mount (or twice under Strict Mode). The interval/visibility handles updates.

    return () => {
      isCancelled = true;
      controller.abort();
      document.removeEventListener("visibilitychange", handleVisibilityChange);
      window.clearInterval(pollInterval);
    };
  }, [initialLinksKey]);

  return null;
}
