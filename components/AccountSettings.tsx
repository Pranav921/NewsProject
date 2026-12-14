"use client";

import {
  addAlertKeyword,
  removeAlertKeyword,
} from "@/lib/custom-alerts";
import { RSS_FEEDS } from "@/lib/feeds";
import {
  NEWSLETTER_CADENCE_DESCRIPTION,
  NEWSLETTER_CADENCE_OPTIONS,
  toNewsletterCadence,
} from "@/lib/newsletter-subscription-settings";
import { PERSONALIZATION_MIN_UNIQUE_CLICKS } from "@/lib/personalization";
import { countLabel, pluralWord } from "@/lib/plural";
import { createSupabaseBrowserClient } from "@/lib/supabase/client";
import { sourcePreferenceOptions } from "@/lib/user-preferences";
import type {
  EmailSendLog,
  NewsletterArticleMode,
  NewsletterEmailFormat,
  NewsletterFrequency,
  NewsletterSortOrder,
  UserPreferences,
} from "@/lib/types";
import type { FormEvent } from "react";
import { useState } from "react";

type AccountSettingsProps = {
  email: string;
  initialAlertKeywords: string[];
  initialNewsletterClickedArticleCount: number;
  initialEmailSendLogs: EmailSendLog[];
  initialNewsletterSortOrder?: NewsletterSortOrder | null;
  initialNewsletterArticleMode: NewsletterArticleMode | null;
  initialNewsletterEmailFormat: NewsletterEmailFormat | null;
  initialNewsletterEnabled: boolean;
  initialNewsletterFrequency: NewsletterFrequency | null;
  initialNewsletterPersonalizationReady: boolean;
  initialPreferences: UserPreferences;
  userId: string;
};

type ViewMode = "standard" | "compact";
type TimeFilter = "all" | "1h" | "3h" | "6h" | "12h" | "24h" | "1w";

const TIME_FILTER_OPTIONS: Array<{ label: string; value: TimeFilter }> = [
  { label: "All Time", value: "all" },
  { label: "Last Hour", value: "1h" },
  { label: "Last 3 Hours", value: "3h" },
  { label: "Last 6 Hours", value: "6h" },
  { label: "Last 12 Hours", value: "12h" },
  { label: "Last 24 Hours", value: "24h" },
  { label: "Last Week", value: "1w" },
];

const DEFAULT_SOURCE_OPTIONS = sourcePreferenceOptions(RSS_FEEDS.map((feed) => feed.name));

const NEWSLETTER_FIELD_CLASSES =
  "mt-2 min-h-11 w-full rounded-xl border border-slate-300 bg-slate-50 px-3.5 py-2.5 text-base text-slate-700 outline-none transition-colors focus:border-sky-700 focus-visible:ring-2 focus-visible:ring-sky-700 focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-60";

const NEWSLETTER_EMAIL_FORMAT_OPTIONS: Array<{
  label: string;
  value: NewsletterEmailFormat;
}> = [
  { label: "Grid email", value: "standard" },
  { label: "List email", value: "compact" },
];

const NEWSLETTER_ARTICLE_MODE_OPTIONS: Array<{
  description: string;
  label: string;
  value: NewsletterArticleMode;
}> = [
  {
    description:
      "Recommended. Sends recent stories you have not been sent yet, up to 40 per email.",
    label: "Recent stories not yet sent",
    value: "all_missed",
  },
  {
    description:
      "Rank and send up to the newsletter article limit using your preferences, alerts, and newsletter click history.",
    label: "Personalized digest",
    value: "personalized",
  },
];

export function AccountSettings({
  email,
  initialAlertKeywords,
  initialNewsletterClickedArticleCount,
  initialEmailSendLogs,
  initialNewsletterArticleMode,
  initialNewsletterSortOrder,
  initialNewsletterEmailFormat,
  initialNewsletterEnabled,
  initialNewsletterFrequency,
  initialNewsletterPersonalizationReady,
  initialPreferences,
  userId,
}: AccountSettingsProps) {
  const [supabase] = useState(() => createSupabaseBrowserClient());
  const [defaultSourceFilter, setDefaultSourceFilter] = useState(
    initialPreferences.defaultSourceFilter,
  );
  const [defaultTimeFilter, setDefaultTimeFilter] = useState<TimeFilter>(
    initialPreferences.defaultTimeFilter as TimeFilter,
  );
  const [defaultViewMode, setDefaultViewMode] = useState<ViewMode>(
    initialPreferences.defaultViewMode,
  );
  const [alertKeywords, setAlertKeywords] = useState(initialAlertKeywords);
  const [alertKeywordInput, setAlertKeywordInput] = useState("");
  const [newsletterEnabled, setNewsletterEnabled] = useState(
    initialNewsletterEnabled,
  );
  const [newsletterFrequency, setNewsletterFrequency] = useState(() =>
    toNewsletterCadence(initialNewsletterFrequency),
  );
  const [newsletterEmailFormat, setNewsletterEmailFormat] =
    useState<NewsletterEmailFormat>(
      initialNewsletterEmailFormat ?? "standard",
    );
  const [newsletterSortOrder, setNewsletterSortOrder] = useState<NewsletterSortOrder>(initialNewsletterSortOrder ?? "default");
  const [newsletterArticleMode, setNewsletterArticleMode] =
    useState<NewsletterArticleMode>(
      initialNewsletterArticleMode ?? "all_missed",
    );
  const [preferencesMessage, setPreferencesMessage] = useState<string | null>(null);
  const [alertsMessage, setAlertsMessage] = useState<string | null>(null);
  const [newsletterMessage, setNewsletterMessage] = useState<string | null>(null);
  const [newsletterFailed, setNewsletterFailed] = useState(false);
  const [isSavingPreferences, setIsSavingPreferences] = useState(false);
  const [isSavingAlert, setIsSavingAlert] = useState(false);
  const [isSavingNewsletter, setIsSavingNewsletter] = useState(false);
  const personalizationProgressLabel = `${Math.min(
    initialNewsletterClickedArticleCount,
    PERSONALIZATION_MIN_UNIQUE_CLICKS,
  )}/${PERSONALIZATION_MIN_UNIQUE_CLICKS}`;
  const personalizedSelectedButNotReady =
    newsletterArticleMode === "personalized" &&
    !initialNewsletterPersonalizationReady;

  async function handleSavePreferences() {
    setIsSavingPreferences(true);
    setPreferencesMessage(null);

    const { error } = await supabase.from("user_preferences").upsert({
      user_id: userId,
      default_source_filter: defaultSourceFilter,
      default_time_filter: defaultTimeFilter,
      default_view_mode: defaultViewMode,
    });

    setPreferencesMessage(
      error ? "Unable to save preferences right now." : "Preferences saved.",
    );
    setIsSavingPreferences(false);
  }

  async function handleAddAlertKeyword(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();

    const nextAlertKeywords = addAlertKeyword(alertKeywords, alertKeywordInput);

    if (nextAlertKeywords === alertKeywords || isSavingAlert) {
      setAlertKeywordInput("");
      return;
    }

    const keywordToSave = nextAlertKeywords[nextAlertKeywords.length - 1];
    const previousAlertKeywords = alertKeywords;

    setIsSavingAlert(true);
    setAlertsMessage(null);
    setAlertKeywords(nextAlertKeywords);
    setAlertKeywordInput("");

    const { error } = await supabase.from("user_alert_keywords").upsert(
      {
        user_id: userId,
        keyword: keywordToSave,
      },
      {
        onConflict: "user_id,keyword",
      },
    );

    if (error) {
      setAlertKeywords(previousAlertKeywords);
      setAlertsMessage("Unable to save alert keyword right now.");
    } else {
      setAlertsMessage("Alert keyword saved.");
    }

    setIsSavingAlert(false);
  }

  async function handleRemoveAlertKeyword(keywordToRemove: string) {
    if (isSavingAlert) {
      return;
    }

    const previousAlertKeywords = alertKeywords;

    setIsSavingAlert(true);
    setAlertsMessage(null);
    setAlertKeywords((currentKeywords) =>
      removeAlertKeyword(currentKeywords, keywordToRemove),
    );

    const { error } = await supabase
      .from("user_alert_keywords")
      .delete()
      .eq("user_id", userId)
      .eq("keyword", keywordToRemove);

    if (error) {
      setAlertKeywords(previousAlertKeywords);
      setAlertsMessage("Unable to remove alert keyword right now.");
    } else {
      setAlertsMessage("Alert keyword removed.");
    }

    setIsSavingAlert(false);
  }

  async function handleSaveNewsletter() {
    setIsSavingNewsletter(true);
    setNewsletterMessage(null);
    setNewsletterFailed(false);

    try {
      const response = await fetch("/api/newsletter-subscriptions", {
        method: newsletterEnabled ? "PUT" : "DELETE",
        headers: {
          "Content-Type": "application/json",
        },
        body: newsletterEnabled
          ? JSON.stringify({
              articleMode: newsletterArticleMode,
              sortOrder: newsletterSortOrder,
              emailFormat: newsletterEmailFormat,
              preferredFrequency: newsletterFrequency,
            })
          : undefined,
      });

      const result = (await response.json()) as { message?: string };

      if (!response.ok) {
        setNewsletterFailed(true);
        setNewsletterMessage(
          result.message ?? "Unable to update newsletter settings right now.",
        );
      } else {
        setNewsletterMessage(
          result.message ??
            (newsletterEnabled
              ? "Newsletter settings saved."
              : "Newsletter subscription removed."),
        );
      }
    } catch {
      setNewsletterFailed(true);
      setNewsletterMessage("Unable to update newsletter settings right now.");
    } finally {
      setIsSavingNewsletter(false);
    }
  }

  return (
    <div className="space-y-5">
      <section className="editorial-page-card rounded-[1rem] p-5 sm:p-6">
        <p className="editorial-section-label">Account</p>
        <h2 className="mt-2 text-[1.8rem] font-semibold tracking-tight text-[var(--foreground)]">
          Account settings
        </h2>
        <p className="mt-2 text-sm leading-6 text-[var(--text-sub)]">
          Manage your preferences, alert keywords, and newsletter subscription.
        </p>

        <div className="editorial-page-subcard mt-5 p-3.5">
          <p className="editorial-section-label">Signed in as</p>
          <p className="mt-1 break-all text-sm text-[var(--text-sub)]">{email}</p>
        </div>
      </section>

      <section className="editorial-page-card rounded-[1rem] p-5 sm:p-6">
        <p className="editorial-section-label">Preferences</p>
        <h2 className="mt-2 text-[1.45rem] font-semibold tracking-tight text-[var(--foreground)]">
          Saved preferences
        </h2>
        <p className="mt-2 text-sm leading-6 text-[var(--text-sub)]">
          Choose the defaults to apply when you open the app.
        </p>

        <div className="mt-5 grid gap-4 md:grid-cols-3">
          <div>
            <label
              className="text-sm font-medium text-[var(--text-sub)]"
              htmlFor="default-source-filter"
            >
              Default source filter
            </label>
            <select
              id="default-source-filter"
              className="editorial-input mt-2 min-h-11 w-full rounded-xl px-3.5 py-2.5 outline-none transition-colors focus:border-[var(--accent)]"
              value={defaultSourceFilter}
              onChange={(event) => setDefaultSourceFilter(event.target.value)}
            >
              {DEFAULT_SOURCE_OPTIONS.map((option) => (
                <option key={option.value || "all"} value={option.value}>
                  {option.label}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label
              className="text-sm font-medium text-[var(--text-sub)]"
              htmlFor="default-time-filter"
            >
              Default time filter
            </label>
            <select
              id="default-time-filter"
              className="editorial-input mt-2 min-h-11 w-full rounded-xl px-3.5 py-2.5 outline-none transition-colors focus:border-[var(--accent)]"
              value={defaultTimeFilter}
              onChange={(event) =>
                setDefaultTimeFilter(event.target.value as TimeFilter)
              }
            >
              {TIME_FILTER_OPTIONS.map((option) => (
                <option key={option.value} value={option.value}>
                  {option.label}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label
              className="text-sm font-medium text-[var(--text-sub)]"
              htmlFor="default-view-mode"
            >
              Default view mode
            </label>
            <select
              id="default-view-mode"
              className="editorial-input mt-2 min-h-11 w-full rounded-xl px-3.5 py-2.5 outline-none transition-colors focus:border-[var(--accent)]"
              value={defaultViewMode}
              onChange={(event) =>
                setDefaultViewMode(event.target.value as ViewMode)
              }
            >
              <option value="standard">Grid</option>
              <option value="compact">List</option>
            </select>
          </div>
        </div>

        <button
          className="editorial-primary-button mt-5 inline-flex min-h-11 items-center justify-center px-4.5 py-2.5 transition-colors hover:opacity-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)] focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-70"
          type="button"
          onClick={handleSavePreferences}
          disabled={isSavingPreferences}
        >
          {isSavingPreferences ? "Saving..." : "Save preferences"}
        </button>

        {preferencesMessage ? (
          <p className="mt-3 text-sm text-[var(--text-sub)]" aria-live="polite">{preferencesMessage}</p>
        ) : null}
      </section>

      <section
        id="alerts"
        className="editorial-page-card scroll-mt-24 rounded-[1rem] p-5 sm:p-6"
      >
        <p className="editorial-section-label">Alerts</p>
        <h2 className="mt-2 text-[1.45rem] font-semibold tracking-tight text-[var(--foreground)]">
          Saved alerts
        </h2>
        <p className="mt-2 text-sm leading-6 text-[var(--text-sub)]">
          Manage the keywords used by your custom alerts and smart alerts.
        </p>
        <div className="mt-4 rounded-[1.05rem] border border-slate-200 bg-slate-50 p-3.5 text-sm leading-6 text-slate-600">
          <p>
            Important alerts require one of your saved keywords to appear in the
            article title.
          </p>
          <p className="mt-2">
            Normal alerts happen when a saved keyword appears only in the
            summary, so you still catch related coverage without treating it as
            urgent.
          </p>
        </div>

        <form className="mt-5 flex flex-col gap-2.5 sm:flex-row" onSubmit={handleAddAlertKeyword}>
          <label className="sr-only" htmlFor="alert-keyword-input">
            Add alert keyword
          </label>
          <input
            id="alert-keyword-input"
            className="min-h-11 w-full rounded-xl border border-slate-300 bg-slate-50 px-3.5 py-2.5 text-slate-700 outline-none transition-colors focus:border-sky-400 focus-visible:ring-2 focus-visible:ring-sky-500 focus-visible:ring-offset-2"
            type="text"
            placeholder="Add alert keyword"
            value={alertKeywordInput}
            onChange={(event) => setAlertKeywordInput(event.target.value)}
          />
          <button
            className="inline-flex min-h-11 shrink-0 items-center justify-center whitespace-nowrap rounded-xl bg-slate-900 px-4.5 py-2.5 text-white transition-colors hover:bg-slate-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-500 focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-70"
            type="submit"
            disabled={isSavingAlert}
          >
            {isSavingAlert ? "Saving..." : "Add keyword"}
          </button>
        </form>

        {alertKeywords.length > 0 ? (
          <div className="mt-4 flex flex-wrap gap-2">
            {alertKeywords.map((keyword) => (
              <span
                key={keyword}
              className="inline-flex items-center gap-2 rounded-full border border-sky-200 bg-sky-50 px-3 py-1.5 text-sm text-sky-700"
              >
                {keyword}
                <button
                  aria-label={`Remove alert keyword ${keyword}`}
                  className="text-slate-600 transition-colors hover:text-slate-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-500 focus-visible:ring-offset-2"
                  type="button"
                  onClick={() => handleRemoveAlertKeyword(keyword)}
                  disabled={isSavingAlert}
                >
                  Remove
                </button>
              </span>
            ))}
          </div>
        ) : (
          <p className="mt-4 text-sm text-slate-500">
            No alert keywords saved yet.
          </p>
        )}

        {alertsMessage ? (
          <p className="mt-3 text-sm text-slate-600" aria-live="polite">{alertsMessage}</p>
        ) : null}
      </section>

      <section
        id="newsletter"
        className="editorial-page-card scroll-mt-24 rounded-[1rem] p-5 sm:p-6"
      >
        <p className="editorial-section-label">Newsletter</p>
        <h2 className="mt-2 text-[1.45rem] font-semibold tracking-tight text-[var(--foreground)]">
          Newsletter
        </h2>
        <p className="mt-2 text-sm leading-6 text-[var(--text-sub)]">
          {NEWSLETTER_CADENCE_DESCRIPTION} You can unsubscribe at any time.
        </p>
        <p className="mt-1.5 text-sm leading-6 text-[var(--text-sub)]">
          Each email has up to 40 stories. When there are more, a link takes you to
          the latest headlines on Kicker News.
        </p>

        <div className="mt-4">
          <label className="text-sm font-medium text-slate-700" htmlFor="newsletter-email">
            Email
          </label>
          <input
            id="newsletter-email"
            className={NEWSLETTER_FIELD_CLASSES}
            type="email"
            value={email}
            readOnly
          />
        </div>

        <label className="mt-5 flex items-center gap-3 text-sm font-medium text-slate-700">
          <input
            className="h-4 w-4 rounded border-slate-300 text-slate-900 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky-700"
            type="checkbox"
            checked={newsletterEnabled}
            onChange={(event) => setNewsletterEnabled(event.target.checked)}
          />
          Receive newsletter emails
        </label>

        <div className="mt-4 max-w-sm">
          <label
            className="text-sm font-medium text-slate-700"
            htmlFor="newsletter-frequency"
          >
            Preferred frequency
          </label>
          <select
            id="newsletter-frequency"
            className={NEWSLETTER_FIELD_CLASSES}
            value={newsletterFrequency}
            onChange={(event) =>
              setNewsletterFrequency(toNewsletterCadence(event.target.value))
            }
            disabled={!newsletterEnabled}
          >
            {NEWSLETTER_CADENCE_OPTIONS.map((option) => (
              <option key={option.value} value={option.value}>
                {option.label}
              </option>
            ))}
          </select>
        </div>

        <div className="mt-4 max-w-sm">
          <label
            className="text-sm font-medium text-slate-700"
            htmlFor="newsletter-email-format"
          >
            Email format
          </label>
          <select
            id="newsletter-email-format"
            className={NEWSLETTER_FIELD_CLASSES}
            value={newsletterEmailFormat}
            onChange={(event) =>
              setNewsletterEmailFormat(
                event.target.value as NewsletterEmailFormat,
              )
            }
            disabled={!newsletterEnabled}
          >
            {NEWSLETTER_EMAIL_FORMAT_OPTIONS.map((option) => (
              <option key={option.value} value={option.value}>
                {option.label}
              </option>
            ))}
          </select>
        </div>

        <div className="mt-4 max-w-sm">
          <label className="text-sm font-medium text-slate-700" htmlFor="newsletter-sort-order">
            Newsletter order
          </label>
          <select
            id="newsletter-sort-order"
            className={NEWSLETTER_FIELD_CLASSES}
            value={newsletterSortOrder}
            onChange={(event) => setNewsletterSortOrder(event.target.value as NewsletterSortOrder)}
            disabled={!newsletterEnabled}
          >
            <option value="default">Default article order</option>
            <option value="category">Group by category</option>
          </select>
          <p className="mt-1.5 text-sm leading-6 text-slate-500">
            Group stories into alphabetical category sections in both email formats.
            Stories keep their usual order within each section.
          </p>
        </div>
        <div className="mt-4 max-w-2xl">
          <label
            className="text-sm font-medium text-slate-700"
            htmlFor="newsletter-article-mode"
          >
            Newsletter Article Mode
          </label>
          <select
            id="newsletter-article-mode"
            className={NEWSLETTER_FIELD_CLASSES}
            value={newsletterArticleMode}
            onChange={(event) =>
              setNewsletterArticleMode(
                event.target.value as NewsletterArticleMode,
              )
            }
            disabled={!newsletterEnabled}
          >
            {NEWSLETTER_ARTICLE_MODE_OPTIONS.map((option) => (
              <option
                key={option.value}
                value={option.value}
                disabled={
                  option.value === "personalized" &&
                  !initialNewsletterPersonalizationReady
                }
              >
                {option.label}
              </option>
            ))}
          </select>
          <p className="mt-1.5 text-sm leading-6 text-slate-500">
            {NEWSLETTER_ARTICLE_MODE_OPTIONS.find(
              (option) => option.value === newsletterArticleMode,
            )?.description ?? ""}
          </p>
          <p className="mt-1.5 text-sm leading-6 text-slate-500">
            Personalized digest unlocks after you click at least{" "}
            {PERSONALIZATION_MIN_UNIQUE_CLICKS} newsletter articles so
            recommendations are based on real interests.
          </p>
          <p className="mt-1.5 text-sm font-medium text-slate-700">
            Personalization progress: {personalizationProgressLabel}{" "}
            {pluralWord(initialNewsletterClickedArticleCount, "article click")}
          </p>
          {personalizedSelectedButNotReady ? (
            <p className="mt-1.5 text-sm text-amber-700">
              Personalized digest is saved on your account, but until you reach{" "}
              {PERSONALIZATION_MIN_UNIQUE_CLICKS} unique newsletter article
              clicks, newsletters will send recent stories you have not been
              sent yet, up to 40 per email.
            </p>
          ) : null}
        </div>

        <button
          className="mt-5 inline-flex min-h-11 items-center justify-center rounded-xl bg-slate-900 px-4.5 py-2.5 text-white transition-colors hover:bg-slate-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-700 focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-70"
          type="button"
          onClick={handleSaveNewsletter}
          disabled={isSavingNewsletter}
        >
          {isSavingNewsletter ? "Saving..." : "Save newsletter settings"}
        </button>

        {/* Always rendered, so a screen reader hears each new message. */}
        <div aria-live="polite">
          {newsletterMessage ? (
            <p className={`mt-3 text-sm ${newsletterFailed ? "text-rose-700" : "text-slate-600"}`}>
              {newsletterFailed ? <strong>Error: </strong> : null}
              {newsletterMessage}
            </p>
          ) : null}
        </div>
      </section>

      <section className="editorial-page-card rounded-[1rem] p-5 sm:p-6">
        <p className="editorial-section-label">History</p>
        <h2 className="mt-2 text-[1.45rem] font-semibold tracking-tight text-[var(--foreground)]">
          Email send history
        </h2>
        <p className="mt-2 text-sm leading-6 text-[var(--text-sub)]">
          Review your recent newsletter delivery activity.
        </p>

        {initialEmailSendLogs.length > 0 ? (
          <div className="mt-5 space-y-2.5">
            {initialEmailSendLogs.map((log) => (
              <div
                key={`${log.sentAt}-${log.status}-${log.articleCount ?? "na"}`}
                className="rounded-[1.1rem] border border-slate-200 bg-slate-50 p-3.5"
              >
                <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                  <div>
                    <p className="text-sm font-medium text-slate-900">
                      {formatSentAt(log.sentAt)}
                    </p>
                    <p className="mt-1 text-sm text-slate-600">
                      {log.articleCount !== null
                        ? countLabel(log.articleCount, "article")
                        : "Article count unavailable"}
                    </p>
                  </div>

                  <span
                    className={`inline-flex rounded-full px-3 py-1 text-xs font-semibold uppercase tracking-wide ${
                      log.status === "sent"
                        ? "bg-emerald-100 text-emerald-700"
                        : log.status === "failed"
                          ? "bg-rose-100 text-rose-700"
                          : "bg-slate-200 text-slate-700"
                    }`}
                  >
                    {log.status}
                  </span>
                </div>

                {log.error ? (
                  <p className="mt-3 text-sm text-rose-700">{log.error}</p>
                ) : null}
              </div>
            ))}
          </div>
        ) : (
          <p className="mt-6 text-sm text-slate-500">
            No newsletter send history yet.
          </p>
        )}
      </section>

      <section className="editorial-page-card rounded-[1rem] p-5 sm:p-6">
        <p className="editorial-section-label">Account Management</p>
        <h2 className="mt-2 text-[1.45rem] font-semibold tracking-tight text-[var(--foreground)]">
          Account Management
        </h2>
        <p className="mt-2 text-sm leading-6 text-[var(--text-sub)]">
          To delete your account or export your data,{" "}
          <a
            className="hit-target inline-block font-medium text-[var(--accent)] underline underline-offset-2 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
            href="mailto:latest@kicker.news?subject=Account%20deletion%20or%20data%20export%20request"
          >
            contact support
          </a>
          .
        </p>
      </section>
    </div>
  );
}

function formatSentAt(value: string): string {
  const timestamp = Date.parse(value);

  if (Number.isNaN(timestamp)) {
    return "Unknown send time";
  }

  return new Intl.DateTimeFormat("en-US", {
    dateStyle: "medium",
    timeStyle: "short",
    timeZone: "UTC",
  }).format(new Date(timestamp));
}
