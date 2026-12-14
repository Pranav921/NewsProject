"use client";

import { getArticleCategory, getCategoryLabel } from "@/lib/news-categories";

import { ShareArticleButton } from "@/components/ShareArticleButton";
import { SubscriptionRequiredBadge } from "@/components/SubscriptionRequiredBadge";
import { trackEvent } from "@/lib/analytics";
import {
  formatPublishedCompact,
  formatPublishedDate,
  getCoverageLabel,
  isBreakingStory,
  isNewYorkTimesSource,
} from "@/lib/news-presentation";
import type { SmartAlertImportance } from "@/lib/smart-alerts";
import type { NewsItem } from "@/lib/types";
import { memo, useState } from "react";

type StoryCardBodyProps = {
  alertImportance?: SmartAlertImportance | null;
  article: NewsItem;
  isNew?: boolean;
  isSaved?: boolean;
  onAlertAction?: (article: NewsItem) => void;
  onToggleSaved?: (article: NewsItem) => void;
  saveButtonLabel?: string;
  viewMode?: "standard" | "compact";
};

type NewsCardProps = StoryCardBodyProps & {
  /** Play the entrance animation: on first load, or for a story that just arrived. */
  animate?: boolean;
};

function formatMobileRailDateParts(publishedAt: string | null | undefined) {
  const compactValue = formatPublishedCompact(publishedAt ?? null);
  const [datePart, ...timeParts] = compactValue.split(" ");

  return {
    datePart: datePart ?? compactValue,
    timePart: timeParts.join(" "),
  };
}

function ArticleMeta({
  alertImportance,
  article,
  isBreaking,
  isNew,
}: {
  alertImportance: SmartAlertImportance | null;
  article: NewsItem;
  isBreaking: boolean;
  isNew: boolean;
}) {
  const isImportantAlert = alertImportance === "important";
  const isNormalAlert = alertImportance === "normal";

  return (
    <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
      {isBreaking ? (
        <span className="mono-meta inline-flex items-center gap-[5px] rounded-[3px] bg-[var(--breaking)] px-[7px] py-[2px] text-[8px] font-medium uppercase tracking-[0.1em] text-white">
          <span className="ticker-flash-dot inline-flex h-[5px] w-[5px] rounded-full bg-white" />
          Breaking
        </span>
      ) : null}
      {isNew ? (
        <span className="mono-meta inline-flex rounded-[3px] bg-[var(--accent)] px-[7px] py-[2px] text-[8px] font-medium uppercase tracking-[0.1em] text-white">
          New
        </span>
      ) : null}
      {isImportantAlert ? (
        <span className="mono-meta inline-flex rounded-[3px] bg-[var(--breaking)] px-[7px] py-[2px] text-[8px] font-medium uppercase tracking-[0.1em] text-white">
          Important
        </span>
      ) : null}
      {isNormalAlert ? (
        <span className="mono-meta inline-flex rounded-[3px] bg-[color-mix(in_srgb,var(--accent)_10%,white)] px-[7px] py-[2px] text-[8px] font-medium uppercase tracking-[0.1em] text-[var(--accent)]">
          Match
        </span>
      ) : null}
      <span className="mono-meta text-[9px] font-medium uppercase tracking-[0.1em] text-[var(--text-muted)] md:text-[var(--accent)]">
        {article.source}
      </span>
      <span className="mono-meta text-[9px] text-[var(--text-muted)]">{getCategoryLabel(getArticleCategory(article))}</span>
      {isNewYorkTimesSource(article.source) ? (
        // Below md the badge takes its own line, so the coverage label stays beside the source.
        <span className="order-last flex w-full md:contents">
          <SubscriptionRequiredBadge />
        </span>
      ) : null}
      <span aria-hidden="true" className="hidden text-[10px] text-[var(--border)] md:inline">
        {"·"}
      </span>
      {/* Below md the rail states the time, so this one is for wider screens only. */}
      <time
        className="mono-meta hidden text-[9px] font-normal uppercase tracking-[0.1em] text-[var(--text-muted)] md:inline"
        dateTime={article.publishedAt ?? undefined}
      >
        {formatPublishedDate(article.publishedAt)}
      </time>
      <span className="mono-meta text-[9px] uppercase tracking-[0.1em] text-[var(--text-muted)] lg:ml-auto">
        {getCoverageLabel(article.source)}
      </span>
    </div>
  );
}

function ArticleActions({
  article,
  isCompact,
  isSaved,
  onAlertAction,
  onToggleSaved,
  saveButtonLabel,
}: {
  article: NewsItem;
  isCompact: boolean;
  isSaved: boolean;
  onAlertAction?: (article: NewsItem) => void;
  onToggleSaved?: (article: NewsItem) => void;
  saveButtonLabel: string;
}) {
  const shouldShowAlertAction = typeof onAlertAction === "function";
  const [isShareOpen, setIsShareOpen] = useState(false);

  return (
    <div className="story-actions" data-share-open={isShareOpen || undefined}>
      {shouldShowAlertAction ? (
        <button
          className="card-button hit-target"
          type="button"
          onClick={() => onAlertAction?.(article)}
        >
          Alert
        </button>
      ) : null}
      <button
        aria-label={`${isSaved ? "Remove saved article" : saveButtonLabel}: ${article.title}`}
        aria-pressed={isSaved}
        className="card-button hit-target"
        type="button"
        onClick={() => onToggleSaved?.(article)}
      >
        {isSaved ? "Saved" : saveButtonLabel}
      </button>
      <ShareArticleButton
        appearance="light"
        article={article}
        desktopPlacement={isCompact ? "stacked" : "adjacent"}
        fullWidth={isCompact}
        reserveOpenSpace={isCompact}
        onOpenChange={setIsShareOpen}
      />
      <a
        aria-label={`Read original article: ${article.title}`}
        className="card-read hit-target"
        href={article.link}
        rel="noreferrer noopener"
        style={{ color: "#ffffff" }}
        target="_blank"
        onClick={() =>
          trackEvent("article_original_click", {
            article_link: article.link,
            article_source: article.source,
            article_title: article.title,
          })
        }
      >
        Read article <span aria-hidden="true" className="ml-1">{"↗"}</span>
      </a>
    </div>
  );
}

/** The inside of a story card. A lead that is not breaking also uses it on phones. */
export function StoryCardBody({
  alertImportance = null,
  article,
  isNew = false,
  isSaved = false,
  onAlertAction,
  onToggleSaved,
  saveButtonLabel = "Save article",
  viewMode = "standard",
}: StoryCardBodyProps) {
  const isCompact = viewMode === "compact";
  const isBreaking = isBreakingStory(article);
  const tone =
    alertImportance ?? (isBreaking ? "breaking" : isNew ? "new" : undefined);
  const railParts = formatMobileRailDateParts(article.publishedAt);

  return (
    <div className="story-card" data-tone={tone} data-view={isCompact ? "list" : "grid"}>
      {isBreaking ? <div className="story-breaking-bar" /> : null}

      <div className="story-rail">
        <time className="mono-meta" dateTime={article.publishedAt ?? undefined}>
          <span>{railParts.datePart}</span>
          {railParts.timePart ? <span>{railParts.timePart}</span> : null}
        </time>
      </div>

      <div className="story-body">
        <div className="story-text">
          <div className="story-meta">
            <ArticleMeta
              alertImportance={alertImportance}
              article={article}
              isBreaking={isBreaking}
              isNew={isNew}
            />
          </div>

          <h2 className="story-heading">
            <a
              aria-label={`Open article: ${article.title}`}
              data-new-story={isNew || undefined}
              data-breaking={isBreaking || undefined}
              className="story-headline hit-target"
              href={article.link}
              rel="noreferrer noopener"
              target="_blank"
              onClick={() =>
                trackEvent("article_original_click", {
                  article_link: article.link,
                  article_source: article.source,
                  article_title: article.title,
                })
              }
            >
              {article.title}
            </a>
          </h2>

          <p className="story-summary">
            {article.summary ?? "No summary available."}
          </p>
        </div>

        <div className="story-actions-slot">
          <ArticleActions
            article={article}
            isCompact={isCompact}
            isSaved={isSaved}
            onAlertAction={onAlertAction}
            onToggleSaved={onToggleSaved}
            saveButtonLabel={saveButtonLabel}
          />
        </div>
      </div>
    </div>
  );
}

export const NewsCard = memo(function NewsCard({ animate = true, ...story }: NewsCardProps) {
  return (
    <article className={`${animate ? "fade-up " : ""}group relative`}>
      <StoryCardBody {...story} />
    </article>
  );
});
