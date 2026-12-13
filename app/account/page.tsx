import { AccountSettings } from "@/components/AccountSettings";
import { AccountUnavailablePage } from "@/components/AccountUnavailable";
import {
  excludeAutomatedClicks,
  PERSONALIZATION_MIN_UNIQUE_CLICKS,
} from "@/lib/personalization";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import { getPageAuth } from "@/lib/supabase/server";
import type { EmailSendLog } from "@/lib/types";
import { normalizeUserPreferences } from "@/lib/user-preferences";
import Link from "next/link";
import { redirect } from "next/navigation";

export const dynamic = "force-dynamic";
export const revalidate = 0;

export default async function AccountPage() {
  const { supabase, user, accountUnavailable } = await getPageAuth();

  if (accountUnavailable) {
    return <AccountUnavailablePage />;
  }

  if (!user) {
    redirect("/");
  }

  const adminSupabase = createSupabaseAdminClient();

  const [
    { data: userPreferencesRow },
    { data: alertKeywordRows },
    { data: newsletterRow },
    { data: emailSendLogRows },
  ] = await Promise.all([
    supabase
      .from("user_preferences")
      .select("default_source_filter, default_time_filter, default_view_mode")
      .eq("user_id", user.id)
      .maybeSingle(),
    supabase
      .from("user_alert_keywords")
      .select("keyword")
      .eq("user_id", user.id)
      .order("created_at", { ascending: true }),
    supabase
      .from("newsletter_subscriptions")
      .select("id, frequency, email_format, article_mode, sort_order, is_active")
      .eq("user_id", user.id)
      .maybeSingle(),
    supabase
      .from("email_send_logs")
      .select("status, error, article_count, sent_at")
      .eq("user_id", user.id)
      .order("sent_at", { ascending: false }),
  ]);
  // These need the subscription id, so they run after it.
  const [
    clickEventsBySubscriptionResult,
    clickEventsByEmailResult,
    clickEventsByUserIdResult,
  ] =
    await Promise.all([
      newsletterRow?.id
        ? adminSupabase
            .from("email_click_events")
            .select("article_link, clicked_at, send_log_id")
            .eq("subscription_id", newsletterRow.id)
        : Promise.resolve({ data: [], error: null }),
      user.email
        ? adminSupabase
            .from("email_click_events")
            .select("article_link, clicked_at, send_log_id")
            .eq("email", user.email.toLowerCase())
        : Promise.resolve({ data: [], error: null }),
      adminSupabase
        .from("email_click_events")
        .select("article_link, clicked_at, send_log_id")
        .eq("user_id", user.id),
    ]);

  const initialPreferences = normalizeUserPreferences(
    userPreferencesRow
      ? {
          defaultSourceFilter: userPreferencesRow.default_source_filter,
          defaultTimeFilter: userPreferencesRow.default_time_filter,
          defaultViewMode: userPreferencesRow.default_view_mode,
        }
      : null,
  );
  const initialAlertKeywords = (alertKeywordRows ?? []).map((row) => row.keyword);
  const initialEmailSendLogs: EmailSendLog[] = (emailSendLogRows ?? []).map(
    (row) => ({
      articleCount: row.article_count,
      error: row.error,
      sentAt: row.sent_at,
      status: row.status,
    }),
  );
  // The same automated clicks the sender ignores do not count here either.
  const newsletterClickedArticleCount = countUniqueArticleLinks(
    excludeAutomatedClicks([
      ...(clickEventsBySubscriptionResult.data ?? []),
      ...(clickEventsByUserIdResult.data ?? []),
      ...(clickEventsByEmailResult.data ?? []),
    ]).map((row) => row.article_link),
  );
  const newsletterPersonalizationReady =
    newsletterClickedArticleCount >= PERSONALIZATION_MIN_UNIQUE_CLICKS;

  return (
    <main className="mx-auto flex w-full max-w-6xl flex-1 flex-col bg-[var(--background)] px-4 py-6 sm:px-6 lg:px-8 lg:py-8">
      <div className="mb-5">
        <Link
          className="editorial-outline-button inline-flex min-h-11 items-center justify-center px-5 py-2 text-sm font-medium transition-colors hover:bg-[var(--background)] hover:text-[var(--foreground)]"
          href="/"
        >
          Back to dashboard
        </Link>
      </div>

      <section className="editorial-page-card mb-5 overflow-hidden rounded-[1rem]">
        <div className="grid gap-4 p-4 sm:p-5 lg:grid-cols-[minmax(0,1fr)_17rem] lg:items-center">
          <div className="editorial-page-subcard rounded-[1rem] p-4 sm:p-5">
            <p className="editorial-section-label inline-flex items-center gap-2 rounded-full border border-[var(--border)] bg-white px-4 py-2">
              Account
            </p>
            <h1 className="mt-3 text-[2rem] font-semibold tracking-tight text-[var(--foreground)] sm:text-[2.3rem]">
              Settings and newsletter controls
            </h1>
            <p className="mt-2.5 max-w-2xl text-sm leading-6 text-[var(--text-sub)] sm:text-base">
              Manage your feed defaults, alert keywords, newsletter preferences,
              and delivery history from one place.
            </p>
          </div>

          <div className="editorial-page-subcard rounded-[1rem] p-4">
            <p className="editorial-section-label">Analytics</p>
            <h2 className="mt-2 text-lg font-semibold tracking-tight text-[var(--foreground)]">
              Email analytics
            </h2>
            <p className="mt-1.5 text-sm leading-6 text-[var(--text-sub)]">
              Review send performance, engagement, and top content trends.
            </p>
            <div className="mt-3.5">
              <Link
                className="editorial-outline-button inline-flex min-h-11 w-full items-center justify-center px-4 py-2.5 text-sm font-medium transition-colors hover:bg-white hover:text-[var(--foreground)]"
                href="/email-analytics"
              >
                View email analytics
              </Link>
            </div>
          </div>
        </div>
      </section>

      <AccountSettings
        email={user.email ?? ""}
        initialAlertKeywords={initialAlertKeywords}
        initialEmailSendLogs={initialEmailSendLogs}
        initialNewsletterSortOrder={newsletterRow?.sort_order ?? "default"}
        // Stored choices are passed for a paused row too, so turning the
        // newsletter back on keeps them.
        initialNewsletterArticleMode={newsletterRow?.article_mode ?? null}
        initialNewsletterClickedArticleCount={newsletterClickedArticleCount}
        initialNewsletterEmailFormat={newsletterRow?.email_format ?? null}
        initialNewsletterEnabled={Boolean(newsletterRow?.is_active)}
        initialNewsletterFrequency={newsletterRow?.frequency ?? null}
        initialNewsletterPersonalizationReady={newsletterPersonalizationReady}
        initialPreferences={initialPreferences}
        userId={user.id}
      />
    </main>
  );
}

function countUniqueArticleLinks(links: Array<string | null>) {
  return new Set(links.map((link) => link?.trim() ?? "").filter(Boolean)).size;
}
