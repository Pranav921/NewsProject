"use client";

import { LeadStoryCard } from "@/components/LeadStoryCard";
import { NewsCard } from "@/components/NewsCard";
import { getLeadArticle } from "@/lib/news-presentation";
import { normalizeArticleLink } from "@/lib/news-updates";
import { countLabel } from "@/lib/plural";
import type { SmartAlertImportance } from "@/lib/smart-alerts";
import type { NewsItem } from "@/lib/types";
import { Activity, memo, useState, type ReactNode } from "react";

type NewsListProps = {
  alertImportanceByLink?: Record<string, SmartAlertImportance>;
  articles: NewsItem[];
  emptyStateAction?: ReactNode;
  emptyStateMessage?: string;
  emptyStateTitle?: string;
  /** Changes whenever the reader changes what the list is filtered to. */
  filterKey?: string;
  newArticleLinks?: string[];
  /** Mount enough cards to include the first new story. */
  revealNewStory?: boolean;
  onAlertAction?: (article: NewsItem) => void;
  onToggleSavedArticle?: (article: NewsItem) => void;
  savedArticleLinks?: string[];
  saveButtonLabel?: string;
  viewMode?: "standard" | "compact";
};

/**
 * The list hydrates on its own, after the header, search and filters. It is an
 * Activity boundary rather than Suspense, so the server never swaps a fallback in
 * for a long list. `memo` is required: a re-render of the boundary with new props
 * would force the list to hydrate before the reader's keystroke is handled.
 */
export const NewsList = memo(function NewsList(props: NewsListProps) {
  return (
    <Activity mode="visible">
      <StoryList {...props} />
    </Activity>
  );
});

function StoryList({
  alertImportanceByLink = {},
  articles,
  emptyStateAction,
  emptyStateMessage = "The RSS parser is ready, but no articles were returned right now. This can happen if a feed is temporarily unavailable while developing locally.",
  emptyStateTitle = "No news yet",
  filterKey = "",
  newArticleLinks = [],
  revealNewStory = false,
  onAlertAction,
  onToggleSavedArticle,
  savedArticleLinks = [],
  saveButtonLabel = "Save article",
  viewMode = "standard",
}: NewsListProps) {
  const leadArticle = getLeadArticle(articles);
  const orderedArticles = leadArticle ? [leadArticle, ...articles.filter((article) => article.link !== leadArticle.link)] : articles;
  // All filters/counts still operate on the complete feed; only mounted cards are
  // bounded. `entering` holds the stories whose cards animate in.
  const [page, setPage] = useState(() => ({
    articles,
    filterKey,
    limit: 30,
    entering: new Set(orderedArticles.slice(0, 30).map((article) => article.link)),
  }));
  // Stories merged in by a poll keep what the reader loaded; a filter change or a
  // replaced list starts again. Adjusted during render, so no short list is painted.
  if (page.articles !== articles || page.filterKey !== filterKey) {
    const links = new Set(articles.map((article) => article.link));
    const previousLinks = new Set(page.articles.map((article) => article.link));
    const sameFilter = page.filterKey === filterKey;
    const onlyAdded = sameFilter && page.articles.every((article) => links.has(article.link));
    const arrived = sameFilter ? [...links].filter((link) => !previousLinks.has(link)) : [];
    const limit = onlyAdded ? page.limit : 30;
    // A card that stays mounted keeps its `animate`, so its memoised render is
    // skipped. One that remounts (pushed off, or to or from lead) does not replay.
    const previousLead = getLeadArticle(page.articles)?.link;
    const staying = sameFilter
      ? orderedArticles.slice(0, limit).map((article) => article.link).filter((link) =>
          page.entering.has(link) && (link === previousLead) === (link === leadArticle?.link))
      : [];
    setPage({ articles, filterKey, limit, entering: new Set([...staying, ...arrived]) });
  }
  const newArticleLinkSet = new Set(newArticleLinks);
  const savedArticleLinkSet = new Set(savedArticleLinks);
  const visibleLimit = Math.max(
    page.limit,
    revealNewStory ? orderedArticles.findIndex((article) => newArticleLinkSet.has(article.link)) + 1 : 0,
  );
  const visibleArticles = orderedArticles.slice(0, visibleLimit);
  const gridArticles = leadArticle ? visibleArticles.slice(1) : visibleArticles;

  if (articles.length === 0) {
    return (
      <div className="rounded-[1.8rem] border border-dashed border-[var(--border-strong)] bg-white p-10 text-center shadow-[0_10px_28px_rgba(26,24,20,0.04)]">
        <h2 className="text-2xl font-semibold tracking-tight text-slate-900">
          {emptyStateTitle}
        </h2>
        <p className="mt-3 text-sm leading-6 text-slate-600">
          {emptyStateMessage}
        </p>
        {emptyStateAction ? <div className="mt-4">{emptyStateAction}</div> : null}
      </div>
    );
  }

  const storyProps = (article: NewsItem) => ({
    alertImportance: alertImportanceByLink[article.link] ?? null,
    article,
    isNew: newArticleLinkSet.has(article.link),
    isSaved: savedArticleLinkSet.has(article.link),
    onAlertAction,
    onToggleSaved: onToggleSavedArticle,
    saveButtonLabel,
  });
  const gridClassName =
    viewMode === "compact"
      ? "flex flex-col gap-3 empty:hidden md:gap-[10px]"
      : "flex flex-col gap-3 empty:hidden md:grid md:grid-cols-2 md:gap-[10px] xl:grid-cols-3";

  return (
    <div className="space-y-4">
      <div className="flex flex-col gap-3 md:gap-4">
        {leadArticle ? (
          <LeadStoryCard
            {...storyProps(leadArticle)}
            key={normalizeArticleLink(leadArticle.link)}
            animate={page.entering.has(leadArticle.link)}
            viewMode={viewMode}
          />
        ) : null}

        <div className={gridClassName}>
          {gridArticles.map((article) => (
            <NewsCard
              {...storyProps(article)}
              key={normalizeArticleLink(article.link)}
              animate={page.entering.has(article.link)}
              viewMode={viewMode}
            />
          ))}
        </div>
      </div>
      {visibleLimit < articles.length ? (
        <div className="flex flex-wrap items-center justify-center gap-3 py-3">
          <p className="text-sm text-text-sub">Showing {visibleArticles.length} of {countLabel(articles.length, "story", "stories")}</p>
          {/* Only the cards this reveals enter; the ones on screen lose the mark. */}
          <button type="button" onClick={() => setPage({ ...page, limit: visibleLimit + 30,
              entering: new Set(orderedArticles.slice(visibleLimit, visibleLimit + 30).map((article) => article.link)) })}
            className="min-h-11 rounded-xl border border-border-strong bg-surface px-5 py-2 text-navy focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent">
            Show more stories
          </button>
        </div>
      ) : null}
    </div>
  );
}
