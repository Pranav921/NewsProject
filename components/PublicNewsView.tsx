"use client";

import { AccountUnavailableNotice } from "@/components/AccountUnavailable";
import { AuthPanel } from "@/components/AuthPanel";
import { AppShell, type ShellTab } from "@/components/AppShell";
import { NewArticlesPrompt, useNewsUpdates } from "@/components/NewArticlesPrompt";
import { NewsFeed } from "@/components/NewsFeed";
import { PublicFooter } from "@/components/PublicFooter";
import { fromClientArticles, type ClientArticle } from "@/lib/client-articles";
import { fetchLatestNews } from "@/lib/news-client";
import type { FeedStatus, NewsItem } from "@/lib/types";
import { useEffect, useMemo, useState } from "react";

type PublicNewsViewProps = {
  // The account could not be checked: show the news with no sign-in prompts.
  accountUnavailable?: boolean;
  articles: Array<ClientArticle | NewsItem>;
  feedErrorMessage?: string | null;
  feedStatus?: FeedStatus | null;
};

export function PublicNewsView({
  accountUnavailable = false,
  articles: serverArticles,
  feedErrorMessage = null,
  feedStatus = null,
}: PublicNewsViewProps) {
  const articles = useMemo(() => fromClientArticles(serverArticles), [serverArticles]);
  const [currentArticles, setCurrentArticles] = useState(articles);
  const [currentFeedError, setCurrentFeedError] = useState(feedErrorMessage);
  const [currentFeedStatus, setCurrentFeedStatus] = useState(feedStatus);
  const [activeShellTab, setActiveShellTab] = useState<ShellTab>("feed");
  const [isAuthPanelVisible, setIsAuthPanelVisible] = useState(false);
  const articleLinks = currentArticles.map((article) => article.link);
  const updates = useNewsUpdates({
    articles: currentArticles,
    feedStatus: currentFeedStatus,
    setArticles: setCurrentArticles,
    setFeedError: setCurrentFeedError,
    setFeedStatus: setCurrentFeedStatus,
    onShow: () => setActiveShellTab("feed"),
  });

  // Reset local refresh results only when a new server snapshot arrives.
  const [serverSnapshot, setServerSnapshot] = useState({ articles, feedErrorMessage, feedStatus });
  if (serverSnapshot.articles !== articles || serverSnapshot.feedErrorMessage !== feedErrorMessage || serverSnapshot.feedStatus !== feedStatus) {
    setServerSnapshot({ articles, feedErrorMessage, feedStatus });
    setCurrentArticles(articles);
    setCurrentFeedError(feedErrorMessage);
    setCurrentFeedStatus(feedStatus);
  }

  useEffect(() => {
    function syncAuthPanelVisibilityFromHash() {
      const currentHash = window.location.hash;
      const shouldShowAuthPanel =
        currentHash === "#public-auth-panel-login" ||
        currentHash === "#public-auth-panel-signup";

      setIsAuthPanelVisible(shouldShowAuthPanel);
    }

    syncAuthPanelVisibilityFromHash();
    window.addEventListener("hashchange", syncAuthPanelVisibilityFromHash);

    return () => {
      window.removeEventListener("hashchange", syncAuthPanelVisibilityFromHash);
    };
  }, []);

  async function refreshArticles() {
    await updates.trackRefresh(async () => {
      const latestArticles = await fetchLatestNews("refresh", { onFeedStatus: setCurrentFeedStatus });
      setCurrentArticles(latestArticles);
      setCurrentFeedError(null); // stories loaded, so any earlier "no stories" error is resolved
    });
  }

  return (
    // Header, main and footer are sibling landmarks.
    <div className="space-y-4">
      <AppShell
        activeTab={activeShellTab}
        onRefresh={refreshArticles}
        onTabChange={setActiveShellTab}
        onShowUpdates={updates.showPending}
        pendingUpdateCount={updates.pendingCount}
        isRefreshing={updates.isRefreshing}
        updateAnnouncement={updates.announcement}
        refreshLinks={articleLinks}
        viewerMode={accountUnavailable ? "unavailable" : "public"}
      />

      <main className="space-y-4">
      <h1 className="sr-only">Kicker News: latest headlines</h1>

      {accountUnavailable ? <AccountUnavailableNotice /> : null}

      <NewArticlesPrompt
        key={articleLinks.join("|")}
        initialLinks={articleLinks}
        onDetected={updates.handleDetected}
      />

      {isAuthPanelVisible && !accountUnavailable ? (
        <section
          id="public-auth-panel"
          aria-labelledby="public-auth-title"
          className="scroll-mt-24 rounded-[1.5rem] border border-slate-200 bg-white p-4 shadow-[0_14px_34px_rgba(15,23,42,0.05)] sm:p-5"
        >
          <div className="mb-4 flex justify-end">
            <button
              className="hit-target inline-flex min-h-10 items-center justify-center rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-slate-600 transition-colors hover:bg-slate-50 hover:text-slate-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-500 focus-visible:ring-offset-2"
              type="button"
              onClick={() => {
                window.history.replaceState(null, "", window.location.pathname + window.location.search);
                setIsAuthPanelVisible(false);
              }}
            >
              Close
            </button>
          </div>

          <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(320px,390px)] lg:items-center">
            <div className="hidden h-full flex-col justify-center rounded-[1.2rem] border border-slate-200 bg-[linear-gradient(180deg,#f8fbff_0%,#ffffff_100%)] p-4 sm:flex sm:p-5">
              <p className="mono-meta text-[11px] font-semibold uppercase tracking-[0.16em] text-[var(--accent)]">
                Join Kicker News
              </p>
              <h2
                id="public-auth-title"
                className="mt-2 text-[1.45rem] font-semibold tracking-tight text-[var(--foreground)]"
              >
                Save stories and keep your reading in one place.
              </h2>
              <p className="mt-2 text-sm leading-6 text-slate-600">
                Create a free account to unlock saved articles, newsletter
                preferences, and email analytics built around your reading habits.
              </p>

              <div className="mt-4 grid gap-2.5 sm:grid-cols-2">
                <div className="rounded-[1rem] border border-slate-200 bg-white px-3.5 py-3">
                  <p className="text-sm font-semibold text-slate-900">Save what matters</p>
                  <p className="mt-1 text-sm leading-5 text-slate-600">
                    Keep a personal reading list across devices.
                  </p>
                </div>
                <div className="rounded-[1rem] border border-slate-200 bg-white px-3.5 py-3">
                  <p className="text-sm font-semibold text-slate-900">Get newsletters that fit</p>
                  <p className="mt-1 text-sm leading-5 text-slate-600">
                    Tune delivery settings without leaving the Kicker experience.
                  </p>
                </div>
              </div>
            </div>

            <div className="flex h-full items-center">
              <div id="public-auth-panel-login" className="scroll-mt-24" />
              <div id="public-auth-panel-signup" className="scroll-mt-24" />
              <AuthPanel syncWithHash />
            </div>
          </div>
        </section>
      ) : null}

      <NewsFeed
        accountUnavailable={accountUnavailable}
        activeShellTab={activeShellTab}
        articles={currentArticles}
        authCtaHref="#public-auth-panel-login"
        authSignupHref="#public-auth-panel-signup"
        feedErrorMessage={currentFeedError}
        feedStatus={currentFeedStatus}
        onShellTabChange={setActiveShellTab}
        viewerMode="public"
      />
      </main>

      <PublicFooter />
    </div>
  );
}
