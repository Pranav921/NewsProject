"use client";

import { FeedHealthNotice } from "@/components/FeedHealthNotice";
import { NewsList } from "@/components/NewsList";
import { trackEvent } from "@/lib/analytics";
import {
  addAlertKeyword,
  CUSTOM_ALERT_KEYWORDS_STORAGE_KEY,
  parseAlertKeywords,
  suggestAlertKeywordForArticle,
} from "@/lib/custom-alerts";
import { NEWS_CATEGORIES, filterArticlesByCategory } from "@/lib/news-categories";
import { filterArticlesByCoverage } from "@/lib/feeds";
import {
  getNewArticleLinks,
  HANDLED_NEW_ARTICLE_LINKS_KEY,
  PENDING_NEW_ARTICLE_LINKS_KEY,
  PENDING_PREVIOUS_LINKS_KEY,
  resolveCurrentLinks,
} from "@/lib/news-updates";
import { countLabel } from "@/lib/plural";
import { createSavedToggler, toSavedArticle, toSavedArticleRow } from "@/lib/saved-articles";
import { loadSupabaseBrowserClient } from "@/lib/supabase/load-client";
import {
  getSmartAlertMatch,
  type SmartAlertImportance,
} from "@/lib/smart-alerts";
import type {
  CoverageFilter,
  FeedStatus,
  NewsCategory,
  NewsItem,
  SavedArticle,
  UserPreferences,
} from "@/lib/types";
import type { ShellTab } from "@/components/AppShell";
import {
  DEFAULT_SOURCE_FILTER,
  DEFAULT_TIME_FILTER,
  createPreferenceWriter,
  normalizeUserPreferences,
  resolveDisplayedSource,
  toPreferenceRow,
} from "@/lib/user-preferences";
import type { FormEvent, ReactNode } from "react";
import {
  useCallback,
  useDeferredValue,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";

type NewsFeedProps = {
  /** The account could not be checked: never ask this visitor to sign in. */
  accountUnavailable?: boolean;
  activeShellTab?: ShellTab;
  articles: NewsItem[];
  authCtaHref?: string;
  authSignupHref?: string;
  /** Hard failure only (no articles at all). Partial outages use feedStatus. */
  feedErrorMessage?: string | null;
  feedStatus?: FeedStatus | null;
  initialAlertKeywords?: string[];
  initialPreferences?: UserPreferences | null;
  initialSavedArticles?: SavedArticle[];
  onSavedArticlesCountChange?: (count: number) => void;
  onShellTabChange?: (tab: ShellTab) => void;
  userId?: string | null;
  viewerMode?: "authenticated" | "public";
};

type ViewMode = "standard" | "compact";
type FeedMode = "all" | "saved";
type AlertMatchView = "off" | "all" | "important" | "normal";
const SHOW_ALERTS_UI = false;
const COVERAGE_FILTER_OPTIONS: Array<{
  label: string;
  value: CoverageFilter;
}> = [
  { label: "All News", value: "all" },
  { label: "U.S. News", value: "national" },
  { label: "World News", value: "international" },
];
type TimeFilter =
  | "all"
  | "1h"
  | "3h"
  | "6h"
  | "12h"
  | "24h"
  | "1w";

const TIME_FILTER_OPTIONS: Array<{ label: string; value: TimeFilter }> = [
  { label: "All Time", value: "all" },
  { label: "Last Hour", value: "1h" },
  { label: "Last 3 Hours", value: "3h" },
  { label: "Last 6 Hours", value: "6h" },
  { label: "Last 12 Hours", value: "12h" },
  { label: "Last 24 Hours", value: "24h" },
  { label: "Last Week", value: "1w" },
];

const TIME_FILTER_WINDOWS_MS: Record<Exclude<TimeFilter, "all">, number> = {
  "1h": 60 * 60 * 1000,
  "3h": 3 * 60 * 60 * 1000,
  "6h": 6 * 60 * 60 * 1000,
  "12h": 12 * 60 * 60 * 1000,
  "24h": 24 * 60 * 60 * 1000,
  "1w": 7 * 24 * 60 * 60 * 1000,
};

const EMPTY_ALERT_KEYWORDS: string[] = [];
const EMPTY_SAVED_ARTICLES: SavedArticle[] = [];
const EMPTY_ALERT_IMPORTANCE: Record<string, SmartAlertImportance> = {};

export function NewsFeed({
  accountUnavailable = false,
  activeShellTab = "feed",
  articles,
  authCtaHref = "#public-auth-panel",
  authSignupHref = "#public-auth-panel",
  feedErrorMessage = null,
  feedStatus = null,
  initialAlertKeywords = EMPTY_ALERT_KEYWORDS,
  initialPreferences = null,
  initialSavedArticles = EMPTY_SAVED_ARTICLES,
  onSavedArticlesCountChange,
  onShellTabChange,
  userId = null,
  viewerMode = "authenticated",
}: NewsFeedProps) {
  const isPublicViewer = viewerMode === "public";
  const normalizedInitialPreferences = normalizeUserPreferences(initialPreferences);
  const [searchQuery, setSearchQuery] = useState("");
  const [categoryFilter, setCategoryFilter] = useState<NewsCategory | "all">("all");
  const [coverageFilter, setCoverageFilter] = useState<CoverageFilter>("all");
  const [selectedSource, setSelectedSource] = useState(
    normalizedInitialPreferences.defaultSourceFilter,
  );
  const [timeFilter, setTimeFilter] = useState<TimeFilter>(
    normalizedInitialPreferences.defaultTimeFilter as TimeFilter,
  );
  const [viewMode, setViewMode] = useState<ViewMode>(
    normalizedInitialPreferences.defaultViewMode,
  );
  const [feedMode, setFeedMode] = useState<FeedMode>("all");
  const [showOnlyNew, setShowOnlyNew] = useState(false);
  const [alertMatchView, setAlertMatchView] = useState<AlertMatchView>("off");
  const [alertsEnabledOverride, setAlertsEnabledOverride] = useState<boolean | null>(null);
  const [alertKeywords, setAlertKeywords] = useState<string[]>(initialAlertKeywords);
  const [savedArticles, setSavedArticles] = useState<SavedArticle[]>(initialSavedArticles);
  const [toggleSaved] = useState(createSavedToggler);
  const [saveFailure, setSaveFailure] = useState<{ link: string; message: string } | null>(null);
  const [savePreferences] = useState(() =>
    createPreferenceWriter(
      toPreferenceRow(normalizedInitialPreferences, userId),
      (row) => loadSupabaseBrowserClient()
        .then((supabase) => supabase.from("user_preferences").upsert(row))
        .catch(() => undefined),
    ),
  );
  const protectedActionRef = useRef<HTMLDivElement>(null);
  const [hasLoadedAlertKeywords, setHasLoadedAlertKeywords] = useState(false);
  const [protectedActionMessage, setProtectedActionMessage] = useState<{
    description: string;
    title: string;
  } | null>(null);
  const [alertDialogArticle, setAlertDialogArticle] = useState<NewsItem | null>(null);
  const [alertDraftKeyword, setAlertDraftKeyword] = useState("");
  const [isSavingAlertKeyword, setIsSavingAlertKeyword] = useState(false);
  const [alertDialogMessage, setAlertDialogMessage] = useState<{
    text: string;
    tone: "error" | "success";
  } | null>(null);
  const hasAlertKeywords = alertKeywords.length > 0;
  const alertsEnabledByDefault = !isPublicViewer && hasAlertKeywords;
  const alertsEnabled = alertsEnabledOverride ?? alertsEnabledByDefault;
  const currentLinks = useMemo(
    () => articles.map((article) => article.link),
    [articles],
  );
  const [newArticleLinks, setNewArticleLinks] = useState<string[]>([]);
  const [revealNewStory, setRevealNewStory] = useState(false);
  const focusNewStoryRef = useRef(false);
  const feedRef = useRef<HTMLDivElement>(null);
  const searchRef = useRef<HTMLInputElement>(null);
  // Text typed before hydration is in the field but not yet in state: adopt it.
  useLayoutEffect(() => {
    const typed = searchRef.current?.value;
    if (typed) setSearchQuery(typed);
  }, []);
  const savedArticleLinks = useMemo(
    () => savedArticles.map((article) => article.link),
    [savedArticles],
  );
  const effectiveFeedMode = isPublicViewer ? "all" : feedMode;
  const baseArticles = effectiveFeedMode === "saved" ? savedArticles : articles;
  // The controls render from the state above at once; the list, counts and empty
  // state follow from these deferred copies at lower priority.
  const listSearchQuery = useDeferredValue(searchQuery);
  const listCoverageFilter = useDeferredValue(coverageFilter);
  const listCategoryFilter = useDeferredValue(categoryFilter);
  const listSelectedSource = useDeferredValue(selectedSource);
  const listTimeFilter = useDeferredValue(timeFilter);
  const listShowOnlyNew = useDeferredValue(showOnlyNew);
  const coverageFilteredArticles = useMemo(
    () => filterArticlesByCategory(filterArticlesByCoverage(baseArticles, listCoverageFilter), listCategoryFilter),
    [baseArticles, listCoverageFilter, listCategoryFilter],
  );
  const sourceOptions = useMemo(
    () => [
      "All Sources",
      ...Array.from(
        new Set(coverageFilteredArticles.map((article) => article.source)),
      ).sort(),
    ],
    [coverageFilteredArticles],
  );
  const activeSource = resolveDisplayedSource(selectedSource, sourceOptions);
  const listSource = resolveDisplayedSource(listSelectedSource, sourceOptions);
  const normalizedSearchQuery = listSearchQuery.trim().toLowerCase();
  const searchedAndSourceFilteredArticles = useMemo(() => {
    return coverageFilteredArticles.filter((article) => {
      const matchesSource =
        listSource === "All Sources" || article.source === listSource;

      if (!matchesSource) {
        return false;
      }

      if (!normalizedSearchQuery) {
        return true;
      }

      const searchableText = [
        article.title,
        article.source,
        article.summary ?? "",
      ]
        .join(" ")
        .toLowerCase();

      return searchableText.includes(normalizedSearchQuery);
    });
  }, [listSource, coverageFilteredArticles, normalizedSearchQuery]);
  const timeFilteredArticles = useMemo(() => {
    if (listTimeFilter === "all") {
      return searchedAndSourceFilteredArticles;
    }

    const currentTime = Date.now();
    const timeWindow = TIME_FILTER_WINDOWS_MS[listTimeFilter];

    return searchedAndSourceFilteredArticles.filter((article) => {
      if (!article.publishedAt) {
        return false;
      }

      const publishedTime = Date.parse(article.publishedAt);

      if (Number.isNaN(publishedTime)) {
        return false;
      }

      return currentTime - publishedTime <= timeWindow;
    });
  }, [searchedAndSourceFilteredArticles, listTimeFilter]);
  const newArticleLinkSet = useMemo(
    () => new Set(newArticleLinks),
    [newArticleLinks],
  );
  const smartAlertMatches = useMemo(() => {
    if (!alertsEnabled) {
      return [];
    }

    return articles.flatMap((article) => {
      if (!newArticleLinkSet.has(article.link)) {
        return [];
      }

      const smartAlertMatch = getSmartAlertMatch(article, alertKeywords);

      if (smartAlertMatch.status === "none" || !smartAlertMatch.importance) {
        return [];
      }

      return [
        {
          article,
          importance: smartAlertMatch.importance,
          link: article.link,
          matchedKeywords: smartAlertMatch.matchedKeywords,
        },
      ];
    });
  }, [alertKeywords, alertsEnabled, articles, newArticleLinkSet]);
  const importantAlertMatchCount = useMemo(
    () =>
      new Set(
        smartAlertMatches
          .filter((match) => match.importance === "important")
          .map((match) => match.link),
      ).size,
    [smartAlertMatches],
  );
  const importantAlertMatchLinkSet = useMemo(
    () =>
      new Set(
        smartAlertMatches
          .filter((match) => match.importance === "important")
          .map((match) => match.link),
      ),
    [smartAlertMatches],
  );
  const normalAlertMatchCount = useMemo(
    () =>
      new Set(
        smartAlertMatches
          .filter(
            (match) =>
              match.importance === "normal" &&
              !importantAlertMatchLinkSet.has(match.link),
          )
          .map((match) => match.link),
      ).size,
    [importantAlertMatchLinkSet, smartAlertMatches],
  );
  const newAlertMatchLinks = useMemo(
    () => smartAlertMatches.map((match) => match.link),
    [smartAlertMatches],
  );
  const alertImportanceByLink = useMemo(
    () =>
      Object.fromEntries(
        smartAlertMatches.map((match) => [match.link, match.importance]),
      ) as Record<string, SmartAlertImportance>,
    [smartAlertMatches],
  );
  const newAlertMatchLinkSet = useMemo(
    () => new Set(newAlertMatchLinks),
    [newAlertMatchLinks],
  );
  const filteredAlertMatchLinkSet = useMemo(() => {
    if (alertMatchView === "off" || alertMatchView === "all") {
      return newAlertMatchLinkSet;
    }

    const allowedImportance = alertMatchView as SmartAlertImportance;

    return new Set(
      smartAlertMatches
        .filter((match) => match.importance === allowedImportance)
        .map((match) => match.link),
    );
  }, [alertMatchView, newAlertMatchLinkSet, smartAlertMatches]);
  const newOnlyFilteredArticles = useMemo(() => {
    if (!listShowOnlyNew) {
      return timeFilteredArticles;
    }

    return timeFilteredArticles.filter((article) => newArticleLinkSet.has(article.link));
  }, [timeFilteredArticles, newArticleLinkSet, listShowOnlyNew]);
  const displayedArticles = useMemo(() => {
    if (alertMatchView === "off") {
      return newOnlyFilteredArticles;
    }

    return newOnlyFilteredArticles.filter((article) =>
      filteredAlertMatchLinkSet.has(article.link),
    );
  }, [alertMatchView, filteredAlertMatchLinkSet, newOnlyFilteredArticles]);
  const filteredStoryCount = timeFilteredArticles.length;
  const filteredSourceCount = useMemo(
    () => new Set(timeFilteredArticles.map((article) => article.source)).size,
    [timeFilteredArticles],
  );
  const hasActiveFilters =
    normalizedSearchQuery.length > 0 ||
    listCoverageFilter !== "all" ||
    listCategoryFilter !== "all" ||
    listSource !== "All Sources" ||
    listTimeFilter !== "all" ||
    listShowOnlyNew;
  const hasFeedError = Boolean(feedErrorMessage) && articles.length === 0;
  const hasSavedArticles = savedArticles.length > 0;
  const hasNewOnlyToggle = newArticleLinks.length > 0;
  const useTightDesktopControls = hasNewOnlyToggle;
  const useTightestDesktopControls = hasNewOnlyToggle && showOnlyNew;

  function promptProtectedAction(feature: string) {
    setProtectedActionMessage(
      accountUnavailable
        ? {
            description: "Please try again in a moment.",
            title: "Your account is temporarily unavailable.",
          }
        : {
            description:
              "Create a free account to save stories and personalize your newsletter.",
            title: `Sign in to ${feature}.`,
          },
    );
  }

  function closeAlertDialog() {
    setAlertDialogArticle(null);
    setAlertDialogMessage(null);
    setAlertDraftKeyword("");
  }

  function resetFilters() {
    setSearchQuery("");
    setCoverageFilter("all");
    setCategoryFilter("all");
    // A preferred source that is missing right now is not an active filter: keep it.
    if (activeSource === selectedSource) setSelectedSource(DEFAULT_SOURCE_FILTER);
    setTimeFilter(DEFAULT_TIME_FILTER as TimeFilter);
    setShowOnlyNew(false);
    setAlertMatchView("off");
  }

  function renderSignedOutTabCta(feature: "saved" | "alerts") {
    if (accountUnavailable) {
      return (
        <p className="rounded-[1.45rem] border border-[var(--border)] bg-white px-8 py-16 text-center text-sm text-[var(--text-sub)]">
          Your account is temporarily unavailable. Please try again in a moment.
        </p>
      );
    }

    const title =
      feature === "saved" ? "Sign in to view saved stories" : "Sign in to manage alerts";
    const message =
      feature === "saved"
        ? "Create a free account to save articles and keep them in one place."
        : "Create a free account to save alert keywords and track matching stories.";

    return (
      <div className="rounded-[1.45rem] border border-[var(--border)] bg-white px-8 py-[157px] text-center shadow-[0_8px_24px_rgba(26,24,20,0.04)]">
        <p className="mono-meta text-[11px] font-semibold uppercase tracking-[0.18em] text-[var(--accent)]">
          {feature === "saved" ? "Saved" : "Alerts"}
        </p>
        <h2 className="mt-2 text-2xl font-semibold tracking-tight text-[var(--foreground)]">
          {title}
        </h2>
        <p className="mx-auto mt-3 max-w-xl text-sm leading-6 text-[var(--text-sub)]">
          {message}
        </p>
        <div className="mt-5 flex flex-col items-center justify-center gap-2.5 sm:flex-row">
          <a
            className="inline-flex min-h-11 items-center justify-center rounded-xl bg-[var(--navy)] px-4 py-2.5 text-sm font-medium text-white transition-colors hover:opacity-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)] focus-visible:ring-offset-2"
            href={authCtaHref}
            style={{ color: "#ffffff" }}
          >
            Sign in
          </a>
          <a
            className="inline-flex min-h-11 items-center justify-center rounded-xl border border-[var(--border)] bg-white px-4 py-2.5 text-sm font-medium text-[var(--text-sub)] transition-colors hover:bg-[var(--background)] hover:text-[var(--foreground)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)] focus-visible:ring-offset-2"
            href={authSignupHref}
          >
            Create account
          </a>
        </div>
      </div>
    );
  }

  function renderAlertsPanel() {
    if (isPublicViewer) {
      return renderSignedOutTabCta("alerts");
    }

    return (
      <section className="rounded-[1.45rem] border border-[var(--border)] bg-white p-5 shadow-[0_8px_24px_rgba(26,24,20,0.04)] sm:p-6">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
          <div>
            <p className="mono-meta text-[11px] font-semibold uppercase tracking-[0.18em] text-[var(--text-muted)]">
              ACTIVE ALERTS
            </p>
            <h2 className="mt-2 text-[1.4rem] font-semibold tracking-tight text-[var(--foreground)]">
              Your alert keywords
            </h2>
            <p className="mt-2 text-sm leading-6 text-[var(--text-sub)]">
              Manage the topics you want Kicker News to watch for in new stories.
            </p>
          </div>

          <a
            className="inline-flex min-h-11 items-center justify-center rounded-xl border border-[var(--border)] bg-white px-4 py-2.5 text-sm font-medium text-[var(--accent)] transition-colors hover:bg-[var(--background)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)] focus-visible:ring-offset-2"
            href="/account#alerts"
          >
            + New alert
          </a>
        </div>

        {hasAlertKeywords ? (
          <div className="mt-5 space-y-3">
            {alertKeywords.map((keyword) => (
              <div
                key={keyword}
                className="flex flex-col gap-3 rounded-[10px] border border-[var(--border)] bg-[var(--surface)] px-4 py-3 sm:flex-row sm:items-center sm:justify-between"
              >
                <div className="min-w-0">
                  <p className="text-lg font-semibold text-[var(--foreground)]">
                    {keyword}
                  </p>
                  <p className="mono-meta mt-1 text-[11px] uppercase tracking-[0.16em] text-[var(--text-muted)]">
                    Keyword alert • Email
                  </p>
                </div>

                <a
                  className="hit-target inline-flex min-h-10 items-center justify-center rounded-xl border border-[var(--border)] bg-white px-4 py-2 text-sm font-medium text-[var(--text-sub)] transition-colors hover:bg-[var(--background)] hover:text-[var(--foreground)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)] focus-visible:ring-offset-2"
                  href="/account#alerts"
                >
                  Edit / manage
                </a>
              </div>
            ))}
          </div>
        ) : (
          <div className="mt-5 rounded-[10px] border border-dashed border-[var(--border-strong)] bg-[var(--background)] px-6 py-10 text-center">
            <p className="text-base font-medium text-[var(--foreground)]">
              No active alerts yet.
            </p>
            <p className="mt-2 text-sm leading-6 text-[var(--text-sub)]">
              Add your first keyword alert to track stories that matter to you.
            </p>
          </div>
        )}
      </section>
    );
  }

  void renderAlertsPanel;

  function getEmptyState() {
    if (hasFeedError) {
      return {
        action: (
          <button
            className="inline-flex min-h-11 items-center justify-center rounded-xl bg-slate-900 px-4.5 py-2.5 text-white transition-colors hover:bg-slate-800"
            type="button"
            onClick={() => window.location.reload()}
          >
            Retry feed
          </button>
        ),
        message:
          feedErrorMessage ??
          "We couldn't load the live feed right now. Please refresh and try again in a moment.",
        title: "Live feed temporarily unavailable",
      };
    }

    if (effectiveFeedMode === "saved" && savedArticles.length === 0) {
      return {
        action: (
          <button
            className="inline-flex min-h-11 items-center justify-center rounded-xl border border-slate-300 bg-white px-4.5 py-2.5 text-slate-700 transition-colors hover:bg-slate-50"
            type="button"
            onClick={() => {
              setFeedMode("all");
              onShellTabChange?.("feed");
            }}
          >
            Browse all articles
          </button>
        ),
        message: "Save stories from the main feed and they will appear here for quick access.",
        title: "No saved articles yet",
      };
    }

    if (SHOW_ALERTS_UI && alertMatchView !== "off" && displayedArticles.length === 0) {
      return {
        action: (
          <button
            className="inline-flex min-h-11 items-center justify-center rounded-xl border border-slate-300 bg-white px-4.5 py-2.5 text-slate-700 transition-colors hover:bg-slate-50"
            type="button"
            onClick={() => setAlertMatchView("off")}
          >
            Show all articles
          </button>
        ),
        message:
          "New articles matching your saved keywords will appear here as they are highlighted.",
        title: "No alert matches right now",
      };
    }

    if (hasActiveFilters || normalizedSearchQuery.length > 0) {
      return {
        action: (
          <button
            className="inline-flex min-h-11 items-center justify-center rounded-xl border border-slate-300 bg-white px-4.5 py-2.5 text-slate-700 transition-colors hover:bg-slate-50"
            type="button"
            onClick={resetFilters}
          >
            Clear filters
          </button>
        ),
        message:
          "Try clearing the search, broadening the source or time window, or switching back to all articles.",
        title: "No articles match these filters",
      };
    }

    return {
      action: (
        <button
          className="inline-flex min-h-11 items-center justify-center rounded-xl border border-slate-300 bg-white px-4.5 py-2.5 text-slate-700 transition-colors hover:bg-slate-50"
          type="button"
          onClick={() => window.location.reload()}
        >
          Refresh feed
        </button>
      ),
      message:
        "The live feed is temporarily empty. Please refresh in a moment to check again.",
      title: "No articles available right now",
    };
  }

  // Built only for an empty list, so its new elements never re-render a filled one.
  const emptyState = displayedArticles.length === 0 ? getEmptyState() : null;

  useEffect(() => {
    if (activeShellTab === "feed") {
      setFeedMode("all");
      return;
    }

    if (activeShellTab === "saved") {
      if (isPublicViewer) {
        setFeedMode("all");
        return;
      }

      setFeedMode("saved");
      return;
    }

    if (isPublicViewer) {
      setFeedMode("all");
      return;
    }

    setFeedMode("all");
  }, [activeShellTab, isPublicViewer, onShellTabChange]);

  useEffect(() => {
    if (isPublicViewer) {
      setAlertKeywords((currentKeywords) =>
        currentKeywords.length === 0 ? currentKeywords : [],
      );
      setHasLoadedAlertKeywords(true);
      return;
    }

    if (userId) {
      setAlertKeywords(initialAlertKeywords);
      setHasLoadedAlertKeywords(true);
      return;
    }

    setAlertKeywords(
      parseAlertKeywords(localStorage.getItem(CUSTOM_ALERT_KEYWORDS_STORAGE_KEY)),
    );
    setHasLoadedAlertKeywords(true);
  }, [initialAlertKeywords, isPublicViewer, userId]);

  useEffect(() => {
    setSavedArticles(initialSavedArticles);
  }, [initialSavedArticles]);

  useEffect(() => {
    if (isPublicViewer && feedMode !== "all" && activeShellTab === "feed") {
      setFeedMode("all");
    }
  }, [activeShellTab, feedMode, isPublicViewer]);

  useEffect(() => {
    onSavedArticlesCountChange?.(savedArticles.length);
  }, [onSavedArticlesCountChange, savedArticles.length]);

  // Take the reader to the sign-in prompt, wherever in the list they tapped.
  useEffect(() => {
    const prompt = protectedActionRef.current;
    if (!prompt) return;
    prompt.focus({ preventScroll: true });
    prompt.scrollIntoView({ block: "center" });
  }, [protectedActionMessage]);

  useEffect(() => {
    if (isPublicViewer || !hasLoadedAlertKeywords || userId) {
      return;
    }

    localStorage.setItem(
      CUSTOM_ALERT_KEYWORDS_STORAGE_KEY,
      JSON.stringify(alertKeywords),
    );
  }, [alertKeywords, hasLoadedAlertKeywords, isPublicViewer, userId]);

  // A signed-in reader's client starts with the feed, which keeps the session fresh.
  useEffect(() => {
    if (!isPublicViewer) void loadSupabaseBrowserClient().catch(() => {});
  }, [isPublicViewer]);

  useEffect(() => {
    if (isPublicViewer || !userId) {
      return;
    }

    // Also runs on mount, where the writer sees what was read and sends nothing.
    savePreferences(
      toPreferenceRow(
        { defaultSourceFilter: selectedSource, defaultTimeFilter: timeFilter, defaultViewMode: viewMode },
        userId,
      ),
    );
  }, [isPublicViewer, savePreferences, selectedSource, timeFilter, userId, viewMode]);

  useEffect(() => {
    const savedPreviousLinks = sessionStorage.getItem(PENDING_PREVIOUS_LINKS_KEY);
    const pendingNewLinks = sessionStorage.getItem(PENDING_NEW_ARTICLE_LINKS_KEY);

    if (!savedPreviousLinks && !pendingNewLinks) {
      // A quiet merge of a recovered feed leaves existing badges in place.
      // An empty list stays the same array: a new one would hydrate the story list early.
      setNewArticleLinks((links) => (links.length ? resolveCurrentLinks(currentLinks, links) : links));
      return;
    }

    setRevealNewStory(Boolean(pendingNewLinks));

    let shouldClearPendingLinks = true;

    try {
      if (pendingNewLinks) {
        const promptDetectedLinks = JSON.parse(pendingNewLinks) as string[];
        const resolvedPromptDetectedLinks = resolveCurrentLinks(
          currentLinks,
          promptDetectedLinks,
        );

        setNewArticleLinks(resolvedPromptDetectedLinks);
        shouldClearPendingLinks =
          resolvedPromptDetectedLinks.length === promptDetectedLinks.length;

        if (shouldClearPendingLinks) {
          // Written only now that the stories are in the list; the next poll clears it.
          sessionStorage.setItem(HANDLED_NEW_ARTICLE_LINKS_KEY, pendingNewLinks);
          focusNewStoryRef.current = true;
        }

        return;
      }

      if (!savedPreviousLinks) {
        setNewArticleLinks([]);
        return;
      }

      const previousLinks = JSON.parse(savedPreviousLinks) as string[];
      setNewArticleLinks(getNewArticleLinks(previousLinks, currentLinks));
    } catch {
      setNewArticleLinks([]);
    } finally {
      if (shouldClearPendingLinks) {
        sessionStorage.removeItem(PENDING_PREVIOUS_LINKS_KEY);
        sessionStorage.removeItem(PENDING_NEW_ARTICLE_LINKS_KEY);
      }
    }
  }, [currentLinks]);

  // After the pill is used, take keyboard and screen-reader users to the first new story.
  useEffect(() => {
    if (!focusNewStoryRef.current) return;
    focusNewStoryRef.current = false;
    let attempts = 0;
    let frame = 0;

    function focusFirstNewStory() {
      const feed = feedRef.current;
      if (!feed) return;
      const story = Array.from(feed.querySelectorAll<HTMLElement>("[data-new-story]"))
        .find((link) => link.getClientRects().length > 0);

      if (story) {
        story.focus();
      } else if (attempts++ < 30) {
        // The feed panel may still be hidden while the dashboard switches sections.
        frame = requestAnimationFrame(focusFirstNewStory);
      } else {
        // The filters hide every new story: stay in the feed.
        feed.tabIndex = -1;
        feed.focus({ preventScroll: true });
      }
    }

    focusFirstNewStory();
    return () => cancelAnimationFrame(frame);
  }, [newArticleLinks]);

  useEffect(() => {
    if (newArticleLinks.length === 0 && showOnlyNew) {
      setShowOnlyNew(false);
    }
  }, [newArticleLinks, showOnlyNew]);

  useEffect(() => {
    if (newAlertMatchLinks.length === 0 && alertMatchView !== "off") {
      setAlertMatchView("off");
    }
  }, [alertMatchView, newAlertMatchLinks]);

  useEffect(() => {
    if (!alertsEnabled && alertMatchView !== "off") {
      setAlertMatchView("off");
    }
  }, [alertMatchView, alertsEnabled]);

  useEffect(() => {
    if (isPublicViewer || !hasAlertKeywords) {
      if (alertsEnabledOverride !== null) {
        setAlertsEnabledOverride(null);
      }

      if (alertMatchView !== "off") {
        setAlertMatchView("off");
      }
      return;
    }
  }, [
    alertMatchView,
    alertsEnabledOverride,
    hasAlertKeywords,
    isPublicViewer,
  ]);

  useEffect(() => {
    if (!SHOW_ALERTS_UI && activeShellTab === "alerts") {
      onShellTabChange?.("feed");
    }
  }, [activeShellTab, onShellTabChange]);

  async function handleToggleSavedArticle(article: NewsItem) {
    if (isPublicViewer) {
      promptProtectedAction("save articles");
      return;
    }

    if (!userId) {
      return;
    }

    const isAlreadySaved = savedArticles.some(
      (savedArticle) => savedArticle.link === article.link,
    );
    trackEvent("saved_article_click", {
      action: isAlreadySaved ? "unsave" : "save",
      article_link: article.link,
      article_source: article.source,
      article_title: article.title,
    });

    setSaveFailure((failure) => (failure?.link === article.link ? null : failure));

    const row = toSavedArticleRow(article, userId);
    const result = await toggleSaved({
      article: toSavedArticle(article),
      wasSaved: isAlreadySaved,
      update: setSavedArticles,
      write: async () => {
        const supabase = await loadSupabaseBrowserClient();
        if (isAlreadySaved) {
          return supabase
            .from("saved_articles")
            .delete()
            .eq("user_id", userId)
            .eq("article_link", article.link);
        }
        if (!row) return { error: new Error("The article link is too long to save.") };
        return supabase.from("saved_articles").upsert(row, {
          onConflict: "user_id,article_link",
        });
      },
    });

    if (result.status === "failed") {
      setSaveFailure({ link: article.link, message: result.message });
    }
  }

  // Stable callbacks keep the memoized list and cards from re-rendering.
  const toggleSavedArticleRef = useRef(handleToggleSavedArticle);
  useLayoutEffect(() => {
    toggleSavedArticleRef.current = handleToggleSavedArticle;
  });
  const toggleSavedArticle = useCallback((article: NewsItem) => {
    void toggleSavedArticleRef.current(article);
  }, []);

  const handleAlertAction = useCallback((article: NewsItem) => {
    setAlertDialogArticle(article);
    setAlertDraftKeyword(suggestAlertKeywordForArticle(article));
    setAlertDialogMessage(null);
  }, []);

  async function handleSaveSuggestedAlert(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();

    if (isPublicViewer) {
      promptProtectedAction("set alerts");
      return;
    }

    if (!userId || isSavingAlertKeyword) {
      return;
    }

    const nextAlertKeywords = addAlertKeyword(alertKeywords, alertDraftKeyword);
    const normalizedKeyword = alertDraftKeyword.trim().toLowerCase();

    if (!normalizedKeyword) {
      setAlertDialogMessage({
        text: "Enter a keyword or topic for this alert.",
        tone: "error",
      });
      return;
    }

    if (nextAlertKeywords === alertKeywords) {
      setAlertDialogMessage({
        text: "That alert keyword is already saved.",
        tone: "success",
      });
      return;
    }

    const previousAlertKeywords = alertKeywords;

    setIsSavingAlertKeyword(true);
    setAlertDialogMessage(null);
    setAlertKeywords(nextAlertKeywords);

    const { error } = await loadSupabaseBrowserClient()
      .then((supabase) => supabase.from("user_alert_keywords").upsert(
        {
          user_id: userId,
          keyword: normalizedKeyword,
        },
        {
          onConflict: "user_id,keyword",
        },
      ))
      .catch((error: unknown) => ({ error }));

    if (error) {
      setAlertKeywords(previousAlertKeywords);
      setAlertDialogMessage({
        text: "Unable to save alert keyword right now.",
        tone: "error",
      });
      setIsSavingAlertKeyword(false);
      return;
    }

    setAlertDialogMessage({
      text: `Saved alert keyword: ${normalizedKeyword}`,
      tone: "success",
    });
    setAlertsEnabledOverride(true);
    setIsSavingAlertKeyword(false);
  }

  return (
    <div className="space-y-5 focus:outline-none" ref={feedRef}>
      <section className="border-y border-[var(--border)] bg-white px-3 py-2.5 shadow-[0_8px_24px_rgba(26,24,20,0.03)] sm:px-4 sm:py-3.5 lg:-mx-7 lg:px-7 xl:-mx-7 xl:px-[28px] xl:py-[10px] 2xl:-mx-8 2xl:px-8">
        <div
          className="flex flex-col gap-2.5 xl:flex-row xl:flex-wrap xl:items-center xl:gap-x-[10px] xl:gap-y-[5px] [-ms-overflow-style:none] [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
          role="search"
          aria-label="News feed filters"
        >
          {/* At xl: search and the selects fill one row; the toggles and counts make a second. */}
          <div className="xl:min-w-[240px] xl:flex-1">
            <label className="sr-only" htmlFor="article-search">
              Search articles
            </label>
            <div className="relative">
              <span
                aria-hidden="true"
                className="pointer-events-none absolute left-[10px] top-1/2 -translate-y-1/2 text-[13px] text-[var(--text-muted)]"
              >
                🔍
              </span>
              <input
                id="article-search"
                ref={searchRef}
                className="min-h-11 w-full rounded-[8px] md:min-h-10 border border-[var(--border)] bg-[#faf9f7] px-3.5 py-2 pl-8 text-[var(--foreground)] outline-none transition-colors placeholder:text-[var(--text-muted)] focus:border-[var(--accent)] focus-visible:ring-1 focus-visible:ring-[var(--accent)] focus-visible:ring-inset"
                type="search"
                placeholder="Search headlines, sources..."
                value={searchQuery}
                onChange={(event) => setSearchQuery(event.target.value)}
              />
            </div>
          </div>

          <div className="grid grid-cols-2 gap-2 xl:contents">
            <div className="w-full xl:w-[164px] xl:shrink-0">
              <label className="sr-only" htmlFor="coverage-filter">
                Filter by coverage
              </label>
              <select
                id="coverage-filter"
                className="min-h-11 w-full rounded-[8px] md:min-h-10 border border-[var(--border)] bg-[#faf9f7] px-3.5 py-2 text-[var(--foreground)] outline-none transition-colors focus:border-[var(--accent)] focus-visible:ring-1 focus-visible:ring-[var(--accent)] focus-visible:ring-inset"
                value={coverageFilter}
                onChange={(event) =>
                  setCoverageFilter(event.target.value as CoverageFilter)
                }
              >
                {COVERAGE_FILTER_OPTIONS.map((option) => (
                  <option key={option.value} value={option.value}>
                    {option.label}
                  </option>
                ))}
              </select>
            </div>

            <div className="w-full xl:w-[184px] xl:shrink-0">
              <label className="sr-only" htmlFor="category-filter">
                Filter by category
              </label>
              <select
                id="category-filter"
                className="min-h-11 w-full rounded-[8px] md:min-h-10 border border-[var(--border)] bg-[#faf9f7] px-3.5 py-2 text-[var(--foreground)] outline-none focus:border-[var(--accent)] focus-visible:ring-1 focus-visible:ring-[var(--accent)]"
                value={categoryFilter}
                onChange={(event) => setCategoryFilter(event.target.value as NewsCategory | "all")}
              >
                <option value="all">All Categories</option>
                {NEWS_CATEGORIES.map((category) => (
                  <option key={category.value} value={category.value}>{category.label}</option>
                ))}
              </select>
            </div>
            <div className="w-full xl:w-[184px] xl:shrink-0">
              <label className="sr-only" htmlFor="source-filter">
                Filter by source
              </label>
              <select
                id="source-filter"
                className="min-h-11 w-full rounded-[8px] md:min-h-10 border border-[var(--border)] bg-[#faf9f7] px-3.5 py-2 text-[var(--foreground)] outline-none transition-colors focus:border-[var(--accent)] focus-visible:ring-1 focus-visible:ring-[var(--accent)] focus-visible:ring-inset"
                value={activeSource}
                onChange={(event) => {
                  setSelectedSource(event.target.value);
                  trackEvent("source_filter_change", {
                    source: event.target.value,
                  });
                }}
              >
                {sourceOptions.map((source) => (
                  <option key={source} value={source}>
                    {source}
                  </option>
                ))}
              </select>
            </div>

            <div className="w-full xl:w-[160px] xl:shrink-0">
              <label className="sr-only" htmlFor="time-filter">
                Filter by time
              </label>
              <select
                id="time-filter"
                className="min-h-11 w-full rounded-[8px] md:min-h-10 border border-[var(--border)] bg-[#faf9f7] px-3.5 py-2 text-[var(--foreground)] outline-none transition-colors focus:border-[var(--accent)] focus-visible:ring-1 focus-visible:ring-[var(--accent)] focus-visible:ring-inset"
                value={timeFilter}
                onChange={(event) => setTimeFilter(event.target.value as TimeFilter)}
              >
                {TIME_FILTER_OPTIONS.map((option) => (
                  <option key={option.value} value={option.value}>
                    {option.label}
                  </option>
                ))}
              </select>
            </div>

            <div aria-hidden="true" className="hidden xl:block xl:basis-full" />

            <div
              className={`col-span-2 flex rounded-full border border-[var(--border)] bg-[var(--background)] p-1 md:col-span-1 xl:col-auto xl:mr-1 ${
                useTightDesktopControls ? "xl:gap-0" : ""
              }`}
              role="group"
              aria-label="Article list scope"
            >
              <button
                className={`min-h-11 flex-1 rounded-full py-1.5 text-center transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)] focus-visible:ring-offset-2 xl:min-h-9 xl:flex-none xl:shrink-0 ${
                  useTightestDesktopControls
                    ? "px-3.5"
                    : useTightDesktopControls
                      ? "px-4.5"
                      : "px-6"
                } ${
                  activeShellTab === "feed"
                    ? "bg-[var(--foreground)] text-white"
                    : "text-[var(--text-sub)] hover:bg-white hover:text-[var(--foreground)]"
                }`}
                type="button"
                onClick={() => {
                  onShellTabChange?.("feed");
                }}
                aria-pressed={activeShellTab === "feed"}
              >
                All articles
              </button>
              <button
                className={`min-h-11 flex-1 rounded-full py-1.5 text-center transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)] focus-visible:ring-offset-2 xl:min-h-9 xl:flex-none xl:shrink-0 ${
                  useTightestDesktopControls
                    ? "px-3.5"
                    : useTightDesktopControls
                      ? "px-4.5"
                      : "px-6"
                } ${
                  activeShellTab === "saved"
                    ? "bg-[var(--foreground)] text-white"
                    : "text-[var(--text-sub)] hover:bg-white hover:text-[var(--foreground)]"
                }`}
                type="button"
                onClick={() => {
                  onShellTabChange?.("saved");
                }}
                aria-pressed={activeShellTab === "saved"}
              >
                Saved
              </button>
            </div>

            <div
              className={`hidden rounded-full border border-[var(--border)] bg-[var(--background)] p-1 md:flex xl:col-auto xl:mr-1 ${
                useTightDesktopControls ? "xl:gap-0" : ""
              }`}
              role="group"
              aria-label="Article view mode"
            >
              <button
                className={`min-h-9 shrink-0 rounded-full py-1.5 text-center transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)] focus-visible:ring-offset-2 ${
                  useTightestDesktopControls
                    ? "px-3.5"
                    : useTightDesktopControls
                      ? "px-4"
                      : "px-6"
                } ${
                  viewMode === "standard"
                    ? "bg-[var(--foreground)] text-white"
                    : "text-[var(--text-sub)] hover:bg-white hover:text-[var(--foreground)]"
                }`}
                type="button"
                onClick={() => setViewMode("standard")}
                aria-pressed={viewMode === "standard"}
              >
                Grid
              </button>
              <button
                className={`min-h-9 shrink-0 rounded-full py-1.5 text-center transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)] focus-visible:ring-offset-2 ${
                  useTightestDesktopControls
                    ? "px-3.5"
                    : useTightDesktopControls
                      ? "px-4"
                      : "px-6"
                } ${
                  viewMode === "compact"
                    ? "bg-[var(--foreground)] text-white"
                    : "text-[var(--text-sub)] hover:bg-white hover:text-[var(--foreground)]"
                }`}
                type="button"
                onClick={() => setViewMode("compact")}
                aria-pressed={viewMode === "compact"}
              >
                List
              </button>
            </div>

            {newArticleLinks.length > 0 ? (
              <button
                className={`hidden rounded-full border transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-500 focus-visible:ring-offset-2 md:inline-flex xl:col-auto ${
                  showOnlyNew
                    ? "px-3 py-[3px]"
                    : "px-3.5 py-1"
                } ${
                  showOnlyNew
                    ? "border-sky-200 bg-sky-50 text-sky-700 hover:bg-sky-100"
                    : "border-slate-200 bg-white text-slate-600 hover:bg-slate-50"
                }`}
                type="button"
                onClick={() => {
                  setShowOnlyNew((currentValue) => !currentValue);
                }}
                aria-pressed={showOnlyNew}
              >
                {showOnlyNew ? "Showing only new" : "Only new"}
              </button>
            ) : null}

            <div className="hidden xl:ml-auto xl:col-auto xl:block xl:shrink-0 xl:text-right">
              <div className="mono-meta text-left text-[10px] uppercase tracking-[0.12em] text-[var(--text-muted)] xl:text-right">
                <span className="block">{countLabel(filteredStoryCount, "story", "stories")}</span>
                <span className="mt-1 block">{countLabel(filteredSourceCount, "source")}</span>
              </div>
            </div>
          </div>
        </div>

        <div className="mt-2 flex flex-col gap-2">
          {protectedActionMessage && activeShellTab === "feed" ? (
            <div
              className="rounded-[1.1rem] border border-sky-200 bg-sky-50 px-4 py-3 focus:outline-none focus-visible:ring-2 focus-visible:ring-sky-500"
              ref={protectedActionRef}
              tabIndex={-1}
            >
              <p className="text-sm font-semibold text-slate-900">
                {protectedActionMessage.title}
              </p>
              <p className="mt-1 text-sm leading-6 text-slate-600">
                {protectedActionMessage.description}
              </p>
              <div className={accountUnavailable ? "hidden" : "mt-3 flex flex-wrap gap-2.5"}>
                <a
                  className="inline-flex min-h-11 items-center justify-center rounded-xl bg-slate-900 px-4 py-2 text-sm font-medium text-white transition-colors hover:bg-slate-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-500 focus-visible:ring-offset-2"
                  href={authCtaHref}
                  style={{ color: "#ffffff" }}
                >
                  Sign in
                </a>
                <a
                  className="inline-flex min-h-11 items-center justify-center rounded-xl border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-700 transition-colors hover:bg-slate-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-500 focus-visible:ring-offset-2"
                  href={authSignupHref}
                >
                  Create account
                </a>
              </div>
            </div>
          ) : null}

          <div className="flex items-center justify-between gap-2 xl:hidden">
            <div className="mono-meta text-[10px] uppercase tracking-[0.12em] text-[var(--text-muted)]">
              {`${countLabel(filteredStoryCount, "story", "stories")} · ${countLabel(filteredSourceCount, "source")}`}
            </div>

            {newArticleLinks.length > 0 ? (
              <button
                className={`hit-target inline-flex min-h-8 rounded-full border px-3 py-1 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-500 focus-visible:ring-offset-2 md:hidden ${
                  showOnlyNew
                    ? "border-sky-200 bg-sky-50 text-sky-700 hover:bg-sky-100"
                    : "border-slate-200 bg-white text-slate-600 hover:bg-slate-50"
                }`}
                type="button"
                onClick={() => {
                  setShowOnlyNew((currentValue) => !currentValue);
                }}
                aria-pressed={showOnlyNew}
              >
                Only new
              </button>
            ) : null}
          </div>

          {((SHOW_ALERTS_UI && newAlertMatchLinks.length > 0) || hasActiveFilters) ? (
            <div className="flex flex-wrap items-center justify-start gap-2">
              {SHOW_ALERTS_UI && newAlertMatchLinks.length > 0 ? (
                <>
                  {importantAlertMatchCount > 0 ? (
                    <StatusBadge tone="rose">
                      {countLabel(importantAlertMatchCount, "important match", "important matches")}
                    </StatusBadge>
                  ) : null}
                  {normalAlertMatchCount > 0 ? (
                    <StatusBadge tone="amber">
                      {countLabel(normalAlertMatchCount, "normal match", "normal matches")}
                    </StatusBadge>
                  ) : null}
                </>
              ) : null}

              {hasActiveFilters ? (
                <StatusBadge tone="slate">Filters active</StatusBadge>
              ) : null}
            </div>
          ) : null}
        </div>
      </section>

      {/* Below the filters and above the stories: visible, but never the first thing on the page. */}
      {articles.length > 0 && effectiveFeedMode !== "saved" ? <FeedHealthNotice status={feedStatus} /> : null}

      {activeShellTab === "saved" && isPublicViewer ? (
        renderSignedOutTabCta("saved")
      ) : (
        <NewsList
          alertImportanceByLink={SHOW_ALERTS_UI ? alertImportanceByLink : EMPTY_ALERT_IMPORTANCE}
          articles={displayedArticles}
          emptyStateAction={emptyState?.action}
          filterKey={JSON.stringify([effectiveFeedMode, normalizedSearchQuery, listCoverageFilter, listCategoryFilter, listSource, listTimeFilter, listShowOnlyNew, alertMatchView])}
          newArticleLinks={newArticleLinks}
          revealNewStory={revealNewStory}
          onAlertAction={SHOW_ALERTS_UI ? handleAlertAction : undefined}
          onToggleSavedArticle={toggleSavedArticle}
          savedArticleLinks={savedArticleLinks}
          saveButtonLabel={isPublicViewer && !accountUnavailable ? "Sign in to save" : "Save article"}
          viewMode={viewMode}
          emptyStateTitle={
            activeShellTab === "saved" && !hasSavedArticles
              ? "No saved stories yet"
              : emptyState?.title
          }
          emptyStateMessage={
            activeShellTab === "saved" && !hasSavedArticles
              ? "Tap Save on any story to find it here."
              : emptyState?.message
          }
        />
      )}

      {saveFailure ? (
        <div
          className="fixed inset-x-3 bottom-3 z-40 mx-auto flex max-w-md items-start gap-3 rounded-[12px] border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700 shadow-[0_14px_32px_rgba(26,24,20,0.16)]"
          role="alert"
        >
          <p className="min-w-0 flex-1 break-words">{saveFailure.message}</p>
          <button
            className="hit-target min-h-8 shrink-0 rounded-[6px] px-2 font-medium underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]"
            type="button"
            onClick={() => setSaveFailure(null)}
          >
            Dismiss
          </button>
        </div>
      ) : null}

      {SHOW_ALERTS_UI && alertDialogArticle ? (
        <div className="fixed inset-0 z-40 flex items-center justify-center bg-[rgba(26,24,20,0.5)] px-4 backdrop-blur-[8px]">
          <div className="w-full max-w-[380px] rounded-[16px] bg-white p-6 shadow-[0_16px_64px_rgba(0,0,0,0.2)]">
            <div className="flex items-start justify-between gap-4">
              <div>
                <p className="mono-meta text-[9px] uppercase tracking-[0.12em] text-[var(--accent)]">
                  Set alert
                </p>
                <h2 className="mt-2 text-xl font-semibold leading-[1.4] text-[var(--foreground)]">
                  {alertDialogArticle.title}
                </h2>
              </div>
              <button
                aria-label="Close alert dialog"
                className="hit-target inline-flex min-h-10 min-w-10 items-center justify-center rounded-full text-[var(--text-muted)] transition-colors hover:bg-[var(--background)] hover:text-[var(--foreground)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)] focus-visible:ring-offset-2"
                type="button"
                onClick={closeAlertDialog}
              >
                ×
              </button>
            </div>

            <form className="mt-6 space-y-4" onSubmit={handleSaveSuggestedAlert}>
              <div>
                <label
                  className="mono-meta text-[10px] uppercase tracking-[0.12em] text-[var(--text-muted)]"
                  htmlFor="suggested-alert-keyword"
                >
                  Keyword or topic
                </label>
                <input
                  id="suggested-alert-keyword"
                  className="mt-2 min-h-12 w-full rounded-[8px] border border-[var(--border)] bg-[#faf9f7] px-4 py-3 text-[var(--foreground)] outline-none transition-colors focus:border-[var(--accent)] focus-visible:ring-2 focus-visible:ring-[var(--accent)] focus-visible:ring-offset-2"
                  type="text"
                  value={alertDraftKeyword}
                  onChange={(event) => setAlertDraftKeyword(event.target.value)}
                />
              </div>

              {isPublicViewer ? (
                <div className="space-y-2.5">
                  <p className="text-sm leading-6 text-[var(--text-sub)]">
                    Sign in to save this alert and track matching stories in your feed.
                  </p>
                  <div className="flex flex-col gap-2.5 sm:flex-row">
                    <a
                      className="inline-flex min-h-11 flex-1 items-center justify-center rounded-[10px] bg-[var(--navy)] px-4 py-3 text-sm font-semibold text-white transition-colors hover:opacity-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)] focus-visible:ring-offset-2"
                      href={authCtaHref}
                      style={{ color: "#ffffff" }}
                    >
                      Sign in
                    </a>
                    <a
                      className="inline-flex min-h-11 flex-1 items-center justify-center rounded-[10px] border border-[var(--border)] bg-white px-4 py-3 text-sm font-semibold text-[var(--foreground)] transition-colors hover:bg-[var(--background)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)] focus-visible:ring-offset-2"
                      href={authSignupHref}
                    >
                      Create account
                    </a>
                  </div>
                </div>
              ) : (
                <div className="space-y-3">
                  <p className="text-sm leading-6 text-[var(--text-sub)]">
                    We suggested a keyword based on this story. You can edit it before saving.
                  </p>
                  <div className="flex flex-col gap-2.5 sm:flex-row">
                    <button
                      className="inline-flex min-h-11 flex-1 items-center justify-center rounded-[10px] bg-[var(--accent)] px-4 py-3 text-white transition-colors hover:opacity-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)] focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-70"
                      type="submit"
                      disabled={isSavingAlertKeyword}
                    >
                      {isSavingAlertKeyword ? "Saving..." : "Save alert keyword"}
                    </button>
                    <a
                      className="inline-flex min-h-11 flex-1 items-center justify-center rounded-[10px] border border-[var(--border)] bg-white px-4 py-3 text-sm font-semibold text-[var(--foreground)] transition-colors hover:bg-[var(--background)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)] focus-visible:ring-offset-2"
                      href="/account#alerts"
                    >
                      Manage alerts
                    </a>
                  </div>
                </div>
              )}

              {alertDialogMessage ? (
                <p
                  className={`rounded-[10px] border px-3.5 py-2.5 text-sm ${
                    alertDialogMessage.tone === "error"
                      ? "border-rose-200 bg-rose-50 text-rose-700"
                      : "border-emerald-200 bg-emerald-50 text-emerald-700"
                  }`}
                  aria-live="polite"
                >
                  {alertDialogMessage.text}
                </p>
              ) : null}
            </form>
          </div>
        </div>
      ) : null}
    </div>
  );
}

function StatusBadge({
  children,
  tone,
}: {
  children: ReactNode;
  tone: "amber" | "rose" | "slate";
}) {
  const toneClasses =
    tone === "rose"
      ? "border-rose-200 bg-rose-50 text-rose-700"
      : tone === "amber"
        ? "border-amber-200 bg-amber-50 text-amber-700"
        : "border-slate-200 bg-white text-slate-600";

  return (
    <span className={`inline-flex rounded-full border px-3 py-1.5 text-sm font-medium ${toneClasses}`}>
      {children}
    </span>
  );
}
