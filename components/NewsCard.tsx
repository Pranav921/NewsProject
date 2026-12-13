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

type NewsCardProps = {
  alertImportance?: SmartAlertImportance | null;
  article: NewsItem;
  isNew?: boolean;
  isSaved?: boolean;
  /** Set by a list that shows one width range only, so the other layout is not sent. */
  layout?: "mobile" | "desktop";
  onAlertAction?: (article: NewsItem) => void;
  onToggleSaved?: (article: NewsItem) => void;
  saveButtonLabel?: string;
  viewMode?: "standard" | "compact";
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
  mobile = false,
}: {
  alertImportance: SmartAlertImportance | null;
  article: NewsItem;
  isBreaking: boolean;
  isNew: boolean;
  mobile?: boolean;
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
      <span
        className={`mono-meta text-[9px] font-medium uppercase tracking-[0.1em] ${
          mobile ? "text-[var(--text-muted)]" : "text-[var(--accent)]"
        }`}
      >
        {article.source}
      </span>
      <span className="mono-meta text-[9px] text-[var(--text-muted)]">{getCategoryLabel(getArticleCategory(article))}</span>
      {isNewYorkTimesSource(article.source) ? (
        <SubscriptionRequiredBadge />
      ) : null}
      {mobile ? null : (
        <span aria-hidden="true" className="text-[10px] text-[var(--border)]">
          {"\u00b7"}
        </span>
      )}
      <time
        className="mono-meta text-[9px] font-normal uppercase tracking-[0.1em] text-[var(--text-muted)]"
        dateTime={article.publishedAt ?? undefined}
      >
        {mobile
          ? formatPublishedCompact(article.publishedAt)
          : formatPublishedDate(article.publishedAt)}
      </time>
      <span
        className={`mono-meta text-[9px] uppercase tracking-[0.1em] text-[var(--text-muted)] ${
          mobile ? "" : "lg:ml-auto"
        }`}
      >
        {getCoverageLabel(article.source)}
      </span>
    </div>
  );
}

function ArticleActions({
  article,
  isSaved,
  mobile = false,
  onAlertAction,
  onToggleSaved,
  saveButtonLabel,
  stacked = false,
}: {
  article: NewsItem;
  isSaved: boolean;
  mobile?: boolean;
  onAlertAction?: (article: NewsItem) => void;
  onToggleSaved?: (article: NewsItem) => void;
  saveButtonLabel: string;
  stacked?: boolean;
}) {
  const shouldShowAlertAction = typeof onAlertAction === "function";
  const [isShareOpen, setIsShareOpen] = useState(false);
  const layoutClasses = mobile
    ? `grid w-full grid-cols-[minmax(0,1fr)_36px_auto] items-center gap-2 ${
        isShareOpen ? "pt-[52px]" : ""
      }`
    : stacked
      ? "flex w-full flex-col items-end gap-2"
      : "flex flex-wrap items-center gap-2";

  return (
    <div className={layoutClasses}>
      {shouldShowAlertAction ? (
        <button
          className={`${stacked ? "w-full" : ""} ${mobile ? "hit-target min-h-7 px-2.5 py-[3px]" : "min-h-8 px-[11px] py-[4px]"} inline-flex items-center justify-center rounded-[6px] border border-[var(--border)] bg-white text-[var(--text-muted)] transition-colors hover:border-[var(--accent)] hover:text-[var(--accent)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)] focus-visible:ring-offset-2`}
          type="button"
          onClick={() => onAlertAction?.(article)}
        >
          Alert
        </button>
      ) : null}
      <button
        aria-label={`${isSaved ? "Remove saved article" : saveButtonLabel}: ${article.title}`}
        aria-pressed={isSaved}
        className={`${stacked ? "w-full" : ""} ${mobile ? "hit-target min-h-7 px-2.5 py-[3px]" : "min-h-8 px-[11px] py-[4px]"} inline-flex items-center justify-center rounded-[6px] border transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)] focus-visible:ring-offset-2 ${
          isSaved
            ? "border-[var(--accent)] bg-[color-mix(in_srgb,var(--accent)_10%,white)] text-[var(--accent)]"
            : "border-[var(--border)] bg-white text-[var(--text-muted)] hover:border-[var(--accent)] hover:text-[var(--accent)]"
        }`}
        type="button"
        onClick={() => onToggleSaved?.(article)}
      >
        {isSaved ? "Saved" : saveButtonLabel}
      </button>
      <ShareArticleButton
        appearance="light"
        article={article}
        desktopPlacement={stacked ? "stacked" : "adjacent"}
        fullWidth={stacked && !mobile}
        reserveOpenSpace={stacked && !mobile}
        onOpenChange={mobile || stacked ? setIsShareOpen : undefined}
      />
      <a
        aria-label={`Read original article: ${article.title}`}
        className={`${stacked ? "mt-auto w-full" : mobile ? "" : "ml-auto"} ${mobile ? "hit-target min-h-7 px-2.5 py-[3px] text-[10px]" : "min-h-8 px-3 py-[4px] text-[11px]"} inline-flex items-center justify-center rounded-[6px] bg-[var(--navy)] font-medium text-white transition-colors hover:opacity-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)] focus-visible:ring-offset-2`}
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
        Read article <span aria-hidden="true" className="ml-1">{"\u2197"}</span>
      </a>
    </div>
  );
}

export const NewsCard = memo(function NewsCard({
  alertImportance = null,
  article,
  isNew = false,
  isSaved = false,
  layout,
  onAlertAction,
  onToggleSaved,
  saveButtonLabel = "Save article",
  viewMode = "standard",
}: NewsCardProps) {
  const isCompact = viewMode === "compact";
  const isBreaking = isBreakingStory(article);
  const isImportantAlert = alertImportance === "important";
  const isNormalAlert = alertImportance === "normal";
  const cardToneClasses = isImportantAlert
    ? "border-rose-200 bg-white"
    : isNormalAlert
      ? "border-amber-200 bg-white"
      : isBreaking
        ? "border-[#e8c8c4] bg-white"
        : isNew
          ? "border-[var(--accent)] bg-white"
          : "border-[var(--border)] bg-white";
  const mobileRailParts = formatMobileRailDateParts(article.publishedAt);

  return (
    <article className="fade-up group relative">
      {layout === "desktop" ? null : (
      <div className="md:hidden">
        <div className="grid grid-cols-[68px_minmax(0,1fr)] gap-0 border-b border-[var(--border)]">
          <div className="flex flex-col items-center border-r border-[var(--border)] px-2 pt-1.5">
            <time
              className="mono-meta text-center text-[8px] font-normal uppercase tracking-[0.03em] leading-[1.35] text-[var(--text-muted)]"
              dateTime={article.publishedAt ?? undefined}
            >
              <span className="block whitespace-nowrap">{mobileRailParts.datePart}</span>
              {mobileRailParts.timePart ? (
                <span className="mt-0.5 block whitespace-nowrap">{mobileRailParts.timePart}</span>
              ) : null}
            </time>
          </div>

          <div className="px-3 pb-3 pl-3">
            <div className="mb-2">
              <ArticleMeta
                alertImportance={alertImportance}
                article={article}
                isBreaking={isBreaking}
                isNew={isNew}
                mobile
              />
            </div>

            <h2 className="mb-[7px]">
              <a
                aria-label={`Open article: ${article.title}`}
                data-new-story={isNew || undefined}
                className="hit-target block text-balance text-[14px] font-semibold leading-[1.45] text-[var(--foreground)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)] focus-visible:ring-offset-2"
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

            <p className="mb-3 line-clamp-2 text-[12px] leading-[1.6] text-[var(--text-sub)]">
              {article.summary ?? "No summary available."}
            </p>

            <ArticleActions
              article={article}
              isSaved={isSaved}
              mobile
              onAlertAction={onAlertAction}
              onToggleSaved={onToggleSaved}
              saveButtonLabel={saveButtonLabel}
            />
          </div>
        </div>
      </div>
      )}

      {layout === "mobile" ? null : isCompact ? (
        <div
          className={`hidden md:block md:overflow-visible md:rounded-[10px] md:border md:px-[16px] md:py-[14px] md:shadow-[0_8px_24px_rgba(26,24,20,0.04)] ${cardToneClasses}`}
        >
          {isBreaking ? (
            <div className="absolute inset-x-0 top-0 h-[2px] bg-[linear-gradient(90deg,#c8200e_0%,transparent_100%)]" />
          ) : null}

          <div className="flex items-start gap-5">
            <div className="min-w-0 flex-1">
              <div className="mb-[8px]">
                <ArticleMeta
                  alertImportance={alertImportance}
                  article={article}
                  isBreaking={isBreaking}
                  isNew={isNew}
                />
              </div>

              <h2 className="mb-[7px]">
                <a
                  aria-label={`Open article: ${article.title}`}
                  data-new-story={isNew || undefined}
                  className={`block text-balance text-[15px] font-semibold leading-[1.45] text-[var(--foreground)] transition-colors hover:text-[var(--navy)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)] focus-visible:ring-offset-2 sm:pointer-events-none sm:cursor-default sm:hover:text-[var(--foreground)] ${
                    isBreaking ? "text-[var(--breaking)]" : ""
                  }`}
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

              <p className="line-clamp-2 text-[13px] leading-[1.65] text-[var(--text-sub)]">
                {article.summary ?? "No summary available."}
              </p>
            </div>

            <div className="flex min-w-[180px] shrink-0 self-stretch">
              <ArticleActions
                article={article}
                isSaved={isSaved}
                onAlertAction={onAlertAction}
                onToggleSaved={onToggleSaved}
                saveButtonLabel={saveButtonLabel}
                stacked
              />
            </div>
          </div>
        </div>
      ) : (
        <div
          className={`hidden md:flex md:h-full md:flex-col md:overflow-hidden md:rounded-[10px] md:border md:p-[13px] md:shadow-[0_8px_24px_rgba(26,24,20,0.04)] xl:min-h-[15.5rem] xl:p-[16px] ${cardToneClasses} md:min-h-[14.5rem]`}
        >
          {isBreaking ? (
            <div className="absolute inset-x-0 top-0 h-[2px] bg-[linear-gradient(90deg,#c8200e_0%,transparent_100%)]" />
          ) : null}

          <div className="mb-[9px]">
            <ArticleMeta
              alertImportance={alertImportance}
              article={article}
              isBreaking={isBreaking}
              isNew={isNew}
            />
          </div>

          <h2 className="mb-[8px]">
            <a
              aria-label={`Open article: ${article.title}`}
              data-new-story={isNew || undefined}
              className={`block text-balance text-[16px] font-semibold leading-[1.4] text-[var(--foreground)] transition-colors hover:text-[var(--navy)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)] focus-visible:ring-offset-2 sm:pointer-events-none sm:cursor-default sm:hover:text-[var(--foreground)] ${
                isBreaking ? "text-[var(--breaking)]" : ""
              }`}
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

          <p className="mb-[9px] line-clamp-3 text-[13px] font-normal leading-[1.65] text-[var(--text-sub)]">
            {article.summary ?? "No summary available."}
          </p>

          <div className="mt-auto">
            <ArticleActions
              article={article}
              isSaved={isSaved}
              onAlertAction={onAlertAction}
              onToggleSaved={onToggleSaved}
              saveButtonLabel={saveButtonLabel}
            />
          </div>
        </div>
      )}
    </article>
  );
});
