import { Buffer } from "node:buffer";
import { timingSafeEqual } from "node:crypto";
import * as Sentry from "@sentry/nextjs";
import { getAllNewsItems } from "@/lib/rss";
import { logApiError, logApiInfo } from "@/lib/api-logging";
import {
  buildNewsletterEmailHtml,
  buildNewsletterEmailSubject,
  buildNewsletterEmailText,
  buildNewsletterUnsubscribeUrl,
  canUserReceiveAutomaticNewsletterNow,
  getNewsletterCadence,
  getNewYorkDate,
  getRecentNewsletterArticles,
  isNewsletterHomepageLink,
  type NewsletterSubscriptionRow,
} from "@/lib/newsletter";
import { resolveNewsletterDeliveryMode } from "@/lib/newsletter-delivery-mode";
import { deduplicateNewsletterArticles } from "@/lib/newsletter-deduplication";
import {
  excludeAutomatedClicks,
  selectNewsletterArticlesForUser,
  type PersonalizationProfile,
} from "@/lib/personalization";
import { getSentryEnabled } from "@/lib/sentry";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import { NextResponse } from "next/server";

const NEWSLETTER_FROM = "Kicker News <latest@kicker.news>";
const RESEND_EMAILS_URL = "https://api.resend.com/emails";
const PROVIDER_TIMEOUT_MS = 15_000;
const RATE_LIMIT_DEFAULT_DELAY_MS = 2_000;
const RATE_LIMIT_MAX_DELAY_MS = 10_000;
// The run's time budget, which leaves a margin inside `maxDuration`.
const RUN_BUDGET_MS = 240_000;
// No subscriber is claimed or retried with less than this left: enough for a
// claim, a send with its 429 retry, and the logs.
const SUBSCRIBER_RESERVE_MS = 60_000;
const MAX_CONSECUTIVE_UNCLEAR = 3;
// Recorded on a send that the provider may or may not have accepted.
const UNCONFIRMED_NOTE = "provider-response-unknown";
// Failures to connect: the request never left, so nothing was accepted.
const NOT_SENT_ERROR_CODES = new Set([
  "EAI_AGAIN",
  "ECONNREFUSED",
  "ENOTFOUND",
  "UND_ERR_CONNECT_TIMEOUT",
]);
const SENT_HISTORY_WINDOW_MS = 8 * 24 * 60 * 60 * 1000;
const PAGE_SIZE = 1000;
const CRON_MONITOR_SLUG = "newsletter-send";
const CRON_MONITOR_CONFIG = {
  // Matches the cron in vercel.json.
  schedule: { type: "crontab" as const, value: "0 13 * * *" },
  timezone: "UTC",
  // Minutes. Vercel may start a cron late within its hour.
  checkinMargin: 60,
  maxRuntime: 6,
};

export const dynamic = "force-dynamic";
export const maxDuration = 300;
export const runtime = "nodejs";

type SendResultSummary = {
  attempted: number;
  eligible_users: number;
  failed: number;
  // Delivered or possibly delivered, but not fully recorded.
  partial: number;
  // Not started because the run stopped early.
  remaining: number;
  sent: number;
  skipped: number;
  // Why new subscribers stopped being claimed, other than the time budget.
  stoppedReason?: "provider-unavailable";
  // Possibly delivered: recorded as sent, but the provider never confirmed it.
  // Not counted in `sent` or `failed`.
  unconfirmed?: number;
  unconfirmedSubscriptionIds?: number[];
};

// What a dry run reports for each subscriber. It must never carry an address.
type DryRunSubscriber = {
  subscriptionId: number;
  eligible: boolean;
  reason: string;
  articleCount: number;
  subject: string | null;
  htmlBytes: number | null;
};

export async function GET(request: Request) {
  const authorizationHeader = request.headers.get("authorization");

  if (!isAuthorizedCronRequest(authorizationHeader, process.env.CRON_SECRET)) {
    return NextResponse.json({ message: "Unauthorized." }, { status: 401 });
  }

  return withCronCheckIn(() => runNewsletter(request));
}

// Reports the run to Sentry Crons, so a missed or failed run raises an alert.
async function withCronCheckIn(run: () => Promise<Response>) {
  if (!getSentryEnabled()) {
    return run();
  }

  const monitorSlug = CRON_MONITOR_SLUG;
  const checkInId = Sentry.captureCheckIn(
    { monitorSlug, status: "in_progress" },
    CRON_MONITOR_CONFIG,
  );
  let status: "ok" | "error" = "error";

  try {
    const response = await run();
    status = response.ok ? "ok" : "error";
    return response;
  } finally {
    Sentry.captureCheckIn({ checkInId, monitorSlug, status });
    // A serverless function can be frozen as soon as it has responded.
    await Sentry.flush(2000);
  }
}

async function runNewsletter(request: Request) {
  const startedAt = Date.now();
  const isDevelopment = process.env.NODE_ENV === "development";

  const delivery = resolveNewsletterDeliveryMode({
    ...process.env,
    // Next.js inlines this literal at build time. Passing it makes the capture
    // rule check the same database URL that the Supabase client writes to.
    NEXT_PUBLIC_SUPABASE_URL: process.env.NEXT_PUBLIC_SUPABASE_URL,
  });

  if (!delivery.ok) {
    logApiError("[newsletter][send][delivery-mode]", delivery.reason);

    return NextResponse.json({ message: delivery.reason }, { status: 500 });
  }

  const isDryRun = delivery.mode === "dry-run";
  const captureBaseUrl =
    delivery.mode === "capture" ? delivery.providerBaseUrl : null;

  // Everything the run needs is checked before any subscriber is touched.
  let supabase: ReturnType<typeof createSupabaseAdminClient>;

  try {
    if (!isAbsoluteHttpUrl(process.env.APP_BASE_URL?.trim() ?? "")) {
      throw new Error("APP_BASE_URL must be an absolute http(s) URL.");
    }

    if (!isDryRun && !process.env.RESEND_API_KEY) {
      throw new Error("Missing RESEND_API_KEY environment variable.");
    }

    // Throws when a Supabase variable is missing or unusable.
    supabase = createSupabaseAdminClient();
  } catch (error) {
    logApiError("[newsletter][send][config]", error);

    return NextResponse.json(
      {
        message:
          error instanceof Error ? error.message : "Invalid configuration.",
      },
      { status: 500 },
    );
  }

  const now = new Date();
  const requestedEmail = new URL(request.url).searchParams.get("email")?.trim().toLowerCase();
  const { data: subscriptions, error: subscriptionsError } =
    await readAllPages<NewsletterSubscriptionRow, { message: string }>(
      (from, to) => {
        let query = supabase
          .from("newsletter_subscriptions")
          // Optional preferences may not exist until their migrations are
          // installed. Read available columns and use the defaults below rather
          // than aborting delivery for every subscriber when a new preference
          // column is missing.
          .select("*", { count: "exact" })
          .eq("is_active", true)
          .order("created_at", { ascending: true })
          .order("id", { ascending: true });
        if (requestedEmail) {
          query = query.eq("email", requestedEmail);
        }
        return query.range(from, to);
      },
    );

  if (subscriptionsError) {
    logApiError("[newsletter][send][subscriptions]", subscriptionsError);

    return NextResponse.json(
      {
        message: "Unable to load subscriptions.",
      },
      { status: 500 },
    );
  }

  const activeSubscriptions = subscriptions;
  const testEmail =
    process.env.TEST_NEWSLETTER_EMAIL?.trim().toLowerCase() ?? "";
  const filteredSubscriptions = testEmail
    ? activeSubscriptions.filter(
        (subscription) => subscription.email.toLowerCase() === testEmail,
      )
    : activeSubscriptions;
  // Least recently sent first, never sent before everyone, so those who have
  // waited longest are served before the time budget runs out.
  const lastSentTime = (subscription: NewsletterSubscriptionRow) =>
    Date.parse(subscription.last_sent_at ?? "") || 0;
  filteredSubscriptions.sort((a, b) => lastSentTime(a) - lastSentTime(b));

  const feedArticles = await getAllNewsItems({ fresh: true });
  // Each subscriber has their own window. Most share one, so each distinct window
  // is filtered and deduplicated once.
  const articlesByWindow = new Map<string, typeof feedArticles>();
  const getWindowArticles = (subscription: NewsletterSubscriptionRow) => {
    const key = `${getNewsletterCadence(subscription.frequency)}|${subscription.last_sent_at}`;
    const articles =
      articlesByWindow.get(key) ??
      deduplicateNewsletterArticles(
        getRecentNewsletterArticles(feedArticles, now, subscription),
      );
    articlesByWindow.set(key, articles);
    return articles;
  };

  const summary: SendResultSummary = {
    attempted: 0,
    eligible_users: 0,
    failed: 0,
    partial: 0,
    remaining: 0,
    sent: 0,
    skipped: activeSubscriptions.length - filteredSubscriptions.length,
  };
  const dryRunSubscribers: DryRunSubscriber[] = [];
  const reportDryRunSkip = (
    subscriptionId: number,
    eligible: boolean,
    reason: string,
  ) => {
    dryRunSubscribers.push({
      subscriptionId,
      eligible,
      reason,
      articleCount: 0,
      subject: null,
      htmlBytes: null,
    });
  };

  const hasTimeForSend = () =>
    RUN_BUDGET_MS - (Date.now() - startedAt) >= SUBSCRIBER_RESERVE_MS;
  let consecutiveUnclear = 0;
  // Each keeps its exact message, so a retry has the same key and body.
  const unconfirmed: Array<{
    claimedAt: string;
    message: Parameters<typeof sendNewsletterEmail>[0];
    sendLogId: string;
    subscriptionId: number;
  }> = [];

  for (const [index, subscription] of filteredSubscriptions.entries()) {
    const providerUnavailable = consecutiveUnclear >= MAX_CONSECUTIVE_UNCLEAR;

    if (providerUnavailable || !hasTimeForSend()) {
      if (providerUnavailable) summary.stoppedReason = "provider-unavailable";
      summary.remaining = filteredSubscriptions.length - index;
      break;
    }

    const eligibility = canUserReceiveAutomaticNewsletterNow(subscription, now);

    if (!eligibility.eligible) {
      summary.skipped += 1;

      if (isDryRun) {
        reportDryRunSkip(subscription.id, false, eligibility.reason);
        continue;
      }

      await insertEmailSendLog(supabase, {
        articleCount: 0,
        email: subscription.email,
        error: eligibility.reason,
        sentAt: now.toISOString(),
        status: "skipped",
        sendLogId: crypto.randomUUID(),
        subscriptionId: subscription.id,
        userId: subscription.user_id,
      });

      continue;
    }

    summary.eligible_users += 1;

    const cadence = getNewsletterCadence(subscription.frequency);
    const recentArticles = getWindowArticles(subscription);

    if (recentArticles.length === 0) {
      summary.skipped += 1;

      if (isDryRun) {
        reportDryRunSkip(subscription.id, true, "no-recent-articles");
        continue;
      }

      await insertEmailSendLog(supabase, {
        articleCount: 0,
        email: subscription.email,
        error: "no-recent-articles",
        sentAt: now.toISOString(),
        status: "skipped",
        sendLogId: crypto.randomUUID(),
        subscriptionId: subscription.id,
        userId: subscription.user_id,
      });

      continue;
    }

    const sentArticleLinks = await getSentArticleLinksForSubscription(
      supabase,
      subscription.id,
      now,
    );

    // Without the history a repeat cannot be ruled out, so do not send.
    if (!sentArticleLinks) {
      summary.skipped += 1;

      if (isDryRun) {
        reportDryRunSkip(subscription.id, true, "sent-history-unavailable");
        continue;
      }

      await insertEmailSendLog(supabase, {
        articleCount: 0,
        email: subscription.email,
        error: "sent-history-unavailable",
        sentAt: now.toISOString(),
        status: "skipped",
        sendLogId: crypto.randomUUID(),
        subscriptionId: subscription.id,
        userId: subscription.user_id,
      });

      continue;
    }

    const rankedArticles = selectNewsletterArticlesForUser(
      recentArticles,
      await getPersonalizationProfile(supabase, subscription),
      now,
      sentArticleLinks,
      subscription.article_mode,
      cadence,
    );

    if (rankedArticles.length === 0) {
      summary.skipped += 1;

      if (isDryRun) {
        reportDryRunSkip(subscription.id, true, "all-articles-already-sent");
        continue;
      }

      await insertEmailSendLog(supabase, {
        articleCount: 0,
        email: subscription.email,
        error: "all-articles-already-sent",
        sentAt: now.toISOString(),
        status: "skipped",
        sendLogId: crypto.randomUUID(),
        subscriptionId: subscription.id,
        userId: subscription.user_id,
      });

      continue;
    }

    // Stories past the article limit are not listed or recorded as sent.
    const moreCount =
      recentArticles.filter((article) => !sentArticleLinks.has(article.link))
        .length - rankedArticles.length;
    const renderOptions = { cadence, moreCount, now };

    if (isDryRun) {
      // A same-length placeholder keeps the size accurate without saving a token.
      const html = buildNewsletterEmailHtml(
        rankedArticles,
        now,
        buildNewsletterUnsubscribeUrl(
          subscription.unsubscribe_token || "0".repeat(32),
        ),
        subscription.email_format === "compact" ? "compact" : "standard",
        { sendLogId: crypto.randomUUID() },
        subscription.sort_order ?? "default",
        renderOptions,
      );

      dryRunSubscribers.push({
        subscriptionId: subscription.id,
        eligible: true,
        reason: "eligible",
        articleCount: rankedArticles.length,
        subject: buildNewsletterEmailSubject(rankedArticles.length, cadence),
        htmlBytes: Buffer.byteLength(html, "utf8"),
      });

      continue;
    }

    const unsubscribeToken = await ensureUnsubscribeToken(
      supabase,
      subscription,
    );

    if (!unsubscribeToken) {
      summary.attempted += 1;
      summary.failed += 1;

      await insertEmailSendLog(supabase, {
        articleCount: rankedArticles.length,
        email: subscription.email,
        error: "unsubscribe-token-generation-failed",
        sentAt: now.toISOString(),
        status: "failed",
        sendLogId: crypto.randomUUID(),
        subscriptionId: subscription.id,
        userId: subscription.user_id,
      });

      continue;
    }

    const unsubscribeUrl = buildNewsletterUnsubscribeUrl(unsubscribeToken);
    const emailHeaders = {
      "List-Unsubscribe": `<${unsubscribeUrl}>`,
      "List-Unsubscribe-Post": "List-Unsubscribe=One-Click",
    };

    const trackingContext = { sendLogId: crypto.randomUUID() };

    // Render before claiming, so nothing but the provider call can fail while
    // the claim is held and unsent.
    const html = buildNewsletterEmailHtml(
      rankedArticles,
      now,
      unsubscribeUrl,
      subscription.email_format === "compact" ? "compact" : "standard",
      trackingContext,
      subscription.sort_order ?? "default",
      renderOptions,
    );
    const text = buildNewsletterEmailText(
      rankedArticles,
      unsubscribeUrl,
      subscription.email_format === "compact" ? "compact" : "standard",
      subscription.sort_order ?? "default",
      { ...renderOptions, tracking: trackingContext },
    );

    // Checked again here: the reads above take time, and a claim must not be
    // made unless the send and its records can finish.
    if (!hasTimeForSend()) {
      summary.remaining = filteredSubscriptions.length - index;
      break;
    }

    const claimedAt = now.toISOString();
    const claim = await claimSubscription(supabase, subscription, claimedAt);

    if (claim === "taken") {
      summary.skipped += 1;

      await insertEmailSendLog(supabase, {
        articleCount: 0,
        email: subscription.email,
        error: "claimed-by-another-run",
        sentAt: now.toISOString(),
        status: "skipped",
        sendLogId: trackingContext.sendLogId,
        subscriptionId: subscription.id,
        userId: subscription.user_id,
      });

      continue;
    }

    summary.attempted += 1;

    if (claim === "error") {
      summary.failed += 1;

      // The write may have applied even though its response was an error.
      await releaseClaim(supabase, subscription, claimedAt);
      await insertEmailSendLog(supabase, {
        articleCount: rankedArticles.length,
        email: subscription.email,
        error: "claim-failed",
        sentAt: now.toISOString(),
        status: "failed",
        sendLogId: trackingContext.sendLogId,
        subscriptionId: subscription.id,
        userId: subscription.user_id,
      });

      continue;
    }

    const message = {
      captureBaseUrl,
      email: subscription.email,
      debug: isDevelopment,
      html,
      // One key per subscriber per New York day, so Resend deduplicates any
      // same-day retry.
      idempotencyKey: `newsletter-${subscription.id}-${getNewYorkDate(now)}`,
      headers: emailHeaders,
      subject: buildNewsletterEmailSubject(rankedArticles.length, cadence),
      text,
    };
    const sendResult = await sendNewsletterEmail(message);

    consecutiveUnclear =
      !sendResult.ok && sendResult.unclear ? consecutiveUnclear + 1 : 0;

    // An unclear outcome is recorded like a delivery: the email may have gone,
    // so the claim stays, its links must work and its stories must not repeat.
    if (sendResult.ok || sendResult.unclear) {
      let note: string | null = null;

      if (sendResult.ok) {
        summary.sent += 1;
      } else {
        note = `${UNCONFIRMED_NOTE}: ${sendResult.errorMessage}`;
        unconfirmed.push({
          claimedAt,
          message,
          sendLogId: trackingContext.sendLogId,
          subscriptionId: subscription.id,
        });
      }

      const sendLogId = await insertEmailSendLog(supabase, {
        articleCount: rankedArticles.length,
        email: subscription.email,
        error: note,
        sentAt: now.toISOString(),
        status: "sent",
        sendLogId: trackingContext.sendLogId,
        subscriptionId: subscription.id,
        userId: subscription.user_id,
      });

      const articlesRecorded = sendLogId
        ? await insertSentArticles(supabase, {
            articles: rankedArticles,
            email: subscription.email,
            sentAt: now.toISOString(),
            sendLogId,
            subscriptionId: subscription.id,
            userId: subscription.user_id,
          })
        : false;

      const { error: updateError } = await supabase
        .from("newsletter_subscriptions")
        .update({
          last_error: note,
          last_sent_at: now.toISOString(),
          last_status: "sent",
        })
        .eq("id", subscription.id);

      if (updateError) {
        logApiError("[newsletter][send][update-success]", updateError, {
          subscriptionId: subscription.id,
        });
      }

      // The claim stays, whatever was or wasn't recorded.
      if (!articlesRecorded || updateError) {
        summary.partial += 1;
      }

      continue;
    }

    // Today's key is already in use, so an earlier email may have gone. Keep
    // the claim so nothing more is sent.
    if (sendResult.conflict) {
      summary.skipped += 1;

      await insertEmailSendLog(supabase, {
        articleCount: 0,
        email: subscription.email,
        error: "idempotency-conflict",
        sentAt: now.toISOString(),
        status: "skipped",
        sendLogId: trackingContext.sendLogId,
        subscriptionId: subscription.id,
        userId: subscription.user_id,
      });

      continue;
    }

    summary.failed += 1;

    await releaseClaim(supabase, subscription, claimedAt);
    await insertEmailSendLog(supabase, {
      articleCount: rankedArticles.length,
      email: subscription.email,
      error: sendResult.errorMessage,
      sentAt: now.toISOString(),
      status: "failed",
      sendLogId: trackingContext.sendLogId,
      subscriptionId: subscription.id,
      userId: subscription.user_id,
    });

    const { error: updateError } = await supabase
      .from("newsletter_subscriptions")
      .update({
        last_error: sendResult.errorMessage,
        last_status: "failed",
      })
      .eq("id", subscription.id);

    if (updateError) {
      logApiError("[newsletter][send][update-failure]", updateError, {
        subscriptionId: subscription.id,
      });
    }
  }

  // One retry each, with the same key and body: Resend either replays the
  // earlier acceptance or sends now, and a 409 means it already has the email.
  const stillUnconfirmed: number[] = [];

  for (const pending of unconfirmed) {
    const retry = hasTimeForSend()
      ? await sendNewsletterEmail(pending.message)
      : null;

    if (!retry || (!retry.ok && !retry.conflict)) {
      stillUnconfirmed.push(pending.subscriptionId);
      continue;
    }

    summary.sent += 1;

    const { error: logError } = await supabase
      .from("email_send_logs")
      .update({ error: null })
      .eq("id", pending.sendLogId);
    const { error: updateError } = await supabase
      .from("newsletter_subscriptions")
      .update({ last_error: null })
      .eq("id", pending.subscriptionId)
      .eq("last_sent_at", pending.claimedAt);

    if (logError || updateError) {
      logApiError("[newsletter][send][confirm]", logError ?? updateError, {
        subscriptionId: pending.subscriptionId,
      });
    }
  }

  if (stillUnconfirmed.length > 0) {
    summary.unconfirmed = stillUnconfirmed.length;
    summary.unconfirmedSubscriptionIds = stillUnconfirmed;
  }

  logApiInfo("[newsletter][send]", {
    mode: delivery.mode,
    attempted: summary.attempted,
    durationMs: Date.now() - startedAt,
    eligible: summary.eligible_users,
    failed: summary.failed,
    partial: summary.partial,
    // Feed stories inside the widest window, before deduplication.
    recentArticles: getRecentNewsletterArticles(feedArticles, now, {
      frequency: "weekly",
      last_sent_at: null,
    }).length,
    remaining: summary.remaining,
    sent: summary.sent,
    skipped: summary.skipped,
    stoppedReason: summary.stoppedReason,
    subscriptionsConsidered: filteredSubscriptions.length,
    unconfirmed: stillUnconfirmed.length,
  });

  if (isDryRun) {
    return NextResponse.json(
      {
        mode: delivery.mode,
        ...summary,
        subscribers: dryRunSubscribers,
      },
      { status: summary.remaining > 0 ? 500 : 200 },
    );
  }

  const runFailed =
    summary.remaining > 0 ||
    summary.partial > 0 ||
    // An idempotency conflict is attempted but not failed.
    (summary.failed + stillUnconfirmed.length > 0 && summary.sent === 0);

  return NextResponse.json(summary, { status: runFailed ? 500 : 200 });
}

function isAbsoluteHttpUrl(value: string) {
  if (!/^https?:\/\//i.test(value)) {
    return false;
  }

  try {
    return Boolean(new URL(value).hostname);
  } catch {
    return false;
  }
}

// Reads every row of a query, a page at a time. The count comes with each page,
// so a server row limit below the page size cannot end the loop early.
async function readAllPages<TRow, TError>(
  readPage: (
    from: number,
    to: number,
  ) => PromiseLike<{
    data: TRow[] | null;
    error: TError | null;
    count: number | null;
  }>,
): Promise<{ data: TRow[]; error: null } | { data: null; error: TError }> {
  const rows: TRow[] = [];

  while (true) {
    const { data, error, count } = await readPage(
      rows.length,
      rows.length + PAGE_SIZE - 1,
    );

    if (error) {
      return { data: null, error };
    }

    rows.push(...(data ?? []));

    if (!data?.length || rows.length >= (count ?? 0)) {
      return { data: rows, error: null };
    }
  }
}

function isAuthorizedCronRequest(
  authorizationHeader: string | null,
  cronSecret: string | undefined,
) {
  if (!cronSecret || !authorizationHeader) {
    return false;
  }

  const received = Buffer.from(authorizationHeader);
  const expected = Buffer.from(`Bearer ${cronSecret}`);

  return (
    received.length === expected.length && timingSafeEqual(received, expected)
  );
}

// Seconds or an HTTP date, per the Retry-After header's two forms.
function getRateLimitDelayMs(retryAfter: string | null) {
  const value = retryAfter?.trim() ?? "";
  const delay = /^\d+(\.\d+)?$/.test(value)
    ? Number(value) * 1000
    : Date.parse(value) - Date.now();

  return Number.isNaN(delay)
    ? RATE_LIMIT_DEFAULT_DELAY_MS
    : Math.min(Math.max(delay, 0), RATE_LIMIT_MAX_DELAY_MS);
}

async function sendNewsletterEmail({
  captureBaseUrl,
  debug,
  email,
  headers,
  html,
  idempotencyKey,
  subject,
  text,
}: {
  captureBaseUrl: string | null;
  debug: boolean;
  email: string;
  headers: Record<string, string>;
  html: string;
  idempotencyKey: string;
  subject: string;
  text: string;
}) {
  try {
    const url = captureBaseUrl ? `${captureBaseUrl}/emails` : RESEND_EMAILS_URL;
    const post = () =>
      fetch(url, {
        method: "POST",
        signal: AbortSignal.timeout(PROVIDER_TIMEOUT_MS),
        // A redirect could carry a captured email off this machine.
        ...(captureBaseUrl ? { redirect: "error" as const } : {}),
        headers: {
          Authorization: `Bearer ${process.env.RESEND_API_KEY}`,
          "Content-Type": "application/json",
          "Idempotency-Key": idempotencyKey,
          "User-Agent": "kicker-news-newsletter/0.1",
        },
        body: JSON.stringify({
          from: NEWSLETTER_FROM,
          headers,
          html,
          subject,
          text,
          to: [email],
        }),
      });
    let response = await post();

    // One retry for a rate limit. The same key stops a second delivery.
    if (response.status === 429) {
      const delayMs = getRateLimitDelayMs(response.headers.get("retry-after"));
      await new Promise((resolve) => setTimeout(resolve, delayMs));
      response = await post();
    }

    if (debug) {
      logApiInfo("[newsletter][send][resend-debug]", {
        ok: response.ok,
        recipient: email,
        status: response.status,
        statusText: response.statusText,
      });
    }

    if (!response.ok) {
      // An unreadable body must not turn a 409 into a released claim.
      const errorBody = (await response.text().catch(() => "")).slice(0, 1000);

      if (debug) {
        console.error("[newsletter][send][resend-debug-error]", {
          body: errorBody,
          recipient: email,
        });
      }

      return {
        // 409 is Resend's answer to a reused or in-flight idempotency key.
        conflict: response.status === 409,
        // Only a 4xx says the email was definitely not accepted.
        unclear: response.status < 400 || response.status >= 500,
        errorMessage: `Resend error ${response.status}: ${errorBody}`,
        ok: false as const,
      };
    }

    // The provider has accepted the email. An unreadable body must not release
    // the claim and send it again.
    const responseBody = (await response.json().catch(() => ({}))) as {
      id?: string;
    };

    if (debug) {
      logApiInfo("[newsletter][send][resend-debug-success]", {
        id: responseBody.id ?? null,
        recipient: email,
      });
    }

    return {
      ok: true as const,
      resendId: responseBody.id ?? null,
    };
  } catch (error) {
    if (debug) {
      console.error("[newsletter][send][resend-debug-catch]", {
        error: error instanceof Error ? (error.stack ?? error.message) : String(error),
        recipient: email,
      });
    }

    const code = (error as { cause?: { code?: string } } | null)?.cause?.code;

    return {
      conflict: false,
      // A timeout, or a network error after the request may have been sent.
      unclear: !NOT_SENT_ERROR_CODES.has(code ?? ""),
      errorMessage:
        error instanceof Error ? error.message : "Unknown send error.",
      ok: false as const,
    };
  }
}

// Only this subscriber's rows are read, so nobody else's history can crowd them
// out of a result.
async function getPersonalizationProfile(
  supabase: ReturnType<typeof createSupabaseAdminClient>,
  subscription: NewsletterSubscriptionRow,
): Promise<PersonalizationProfile> {
  const email = subscription.email.trim().toLowerCase();
  const userId = subscription.user_id;
  const noRows = Promise.resolve({ data: [], error: null });
  const readClicks = (
    column: "email" | "subscription_id" | "user_id",
    value: number | string,
  ) =>
    readAllPages<
      {
        article_link: string | null;
        article_source: string | null;
        clicked_at: string | null;
        send_log_id: string | null;
      },
      { message: string }
    >((from, to) =>
      supabase
        .from("email_click_events")
        .select("article_link, article_source, clicked_at, send_log_id", {
          count: "exact",
        })
        .eq(column, value)
        .order("clicked_at", { ascending: false })
        // Ties need a fixed order, or a page boundary could skip a row.
        .order("article_link", { ascending: true })
        .order("article_source", { ascending: true })
        .order("send_log_id", { ascending: true })
        .range(from, to),
    );

  const [
    preferencesResult,
    alertKeywordsResult,
    clicksBySubscriptionResult,
    clicksByEmailResult,
    clicksByUserIdResult,
  ] = await Promise.all([
    userId
      ? supabase
          .from("user_preferences")
          .select("default_source_filter")
          .eq("user_id", userId)
      : noRows,
    userId
      ? supabase
          .from("user_alert_keywords")
          .select("keyword")
          .eq("user_id", userId)
          .order("created_at", { ascending: true })
      : noRows,
    readClicks("subscription_id", subscription.id),
    email ? readClicks("email", email) : noRows,
    userId ? readClicks("user_id", userId) : noRows,
  ]);

  for (const [scope, { error }] of [
    ["preferences", preferencesResult],
    ["alert-keywords", alertKeywordsResult],
    ["clicks-subscription", clicksBySubscriptionResult],
    ["clicks-email", clicksByEmailResult],
    ["clicks-user-id", clicksByUserIdResult],
  ] as const) {
    if (error) {
      logApiError(`[newsletter][send][personalization-${scope}]`, error, {
        subscriptionId: subscription.id,
      });
    }
  }

  const clicks = excludeAutomatedClicks([
    ...(clicksBySubscriptionResult.data ?? []),
    ...(clicksByUserIdResult.data ?? []),
    ...(clicksByEmailResult.data ?? []),
  ]);

  // Ranking stays additive: we blend preferences, alerts, and click history,
  // then fall back to recency if the user has little or no personal history.
  return {
    alertKeywords: (alertKeywordsResult.data ?? [])
      .map((row) => normalizeKeyword(row.keyword))
      .filter(Boolean),
    clickedArticleLinks: dedupeStrings(
      clicks.map((row) => row.article_link ?? ""),
    ).filter((link) => !isNewsletterHomepageLink(link)),
    clickedSources: dedupeStrings(
      clicks.map((row) => normalizeSource(row.article_source) ?? ""),
    ),
    preferredSource: normalizePreferredSource(
      preferencesResult.data?.at(-1)?.default_source_filter ?? null,
    ),
  };
}

async function ensureUnsubscribeToken(
  supabase: ReturnType<typeof createSupabaseAdminClient>,
  subscription: NewsletterSubscriptionRow,
) {
  if (subscription.unsubscribe_token) {
    return subscription.unsubscribe_token;
  }

  const nextToken = crypto.randomUUID().replace(/-/g, "");
  const { data, error } = await supabase
    .from("newsletter_subscriptions")
    .update({
      unsubscribe_token: nextToken,
    })
    .eq("id", subscription.id)
    .is("unsubscribe_token", null)
    .select("id");

  if (error) {
    logApiError("[newsletter][send][unsubscribe-token]", error, {
      subscriptionId: subscription.id,
    });
    return null;
  }

  if (data?.length) {
    return nextToken;
  }

  // Another run stored a token first. Only the stored one can unsubscribe.
  const { data: stored, error: readError } = await supabase
    .from("newsletter_subscriptions")
    .select("unsubscribe_token")
    .eq("id", subscription.id)
    .maybeSingle();

  if (readError) {
    logApiError("[newsletter][send][unsubscribe-token-read]", readError, {
      subscriptionId: subscription.id,
    });
    return null;
  }

  return (stored?.unsubscribe_token as string | null | undefined) || null;
}

// Compare-and-set on `last_sent_at`: of all the runs that loaded the same value,
// only one can move it, and only that run may call the provider.
async function claimSubscription(
  supabase: ReturnType<typeof createSupabaseAdminClient>,
  subscription: NewsletterSubscriptionRow,
  claimedAt: string,
) {
  const update = supabase
    .from("newsletter_subscriptions")
    .update({ last_sent_at: claimedAt })
    .eq("id", subscription.id);
  const { data, error } = await (
    subscription.last_sent_at === null
      ? update.is("last_sent_at", null)
      : update.eq("last_sent_at", subscription.last_sent_at)
  ).select("id");

  if (error) {
    logApiError("[newsletter][send][claim]", error, {
      subscriptionId: subscription.id,
    });
    return "error";
  }

  return data?.length ? "claimed" : "taken";
}

async function releaseClaim(
  supabase: ReturnType<typeof createSupabaseAdminClient>,
  subscription: NewsletterSubscriptionRow,
  claimedAt: string,
) {
  const { error } = await supabase
    .from("newsletter_subscriptions")
    .update({ last_sent_at: subscription.last_sent_at })
    .eq("id", subscription.id)
    .eq("last_sent_at", claimedAt);

  if (error) {
    logApiError("[newsletter][send][release-claim]", error, {
      subscriptionId: subscription.id,
    });
  }
}

function normalizeKeyword(value: string | null) {
  return value?.trim().toLowerCase() ?? "";
}

function normalizePreferredSource(value: string | null) {
  if (!value || value === "All Sources") {
    return null;
  }

  return value.trim();
}

function normalizeSource(value: string | null) {
  return value?.trim().toLowerCase() ?? null;
}

function dedupeStrings(values: string[]) {
  return Array.from(new Set(values.map((value) => value.trim()).filter(Boolean)));
}

async function insertEmailSendLog(
  supabase: ReturnType<typeof createSupabaseAdminClient>,
  {
    articleCount,
    email,
    error,
    sentAt,
    status,
    sendLogId,
    subscriptionId,
    userId,
  }: {
    articleCount: number | null;
    email: string;
    error: string | null;
    sentAt: string;
    status: "failed" | "sent" | "skipped";
    sendLogId?: string;
    subscriptionId: number | null;
    userId: string | null;
  },
) {
  const { data, error: insertError } = await supabase
    .from("email_send_logs")
    .insert({
      id: sendLogId,
      article_count: articleCount,
      email,
      error,
      sent_at: sentAt,
      status,
      subscription_id: subscriptionId,
      user_id: userId,
    })
    .select("id")
    .single();

  if (insertError) {
    logApiError("[newsletter][send][email-send-log]", insertError, {
      subscriptionId,
    });
    return null;
  }

  if (data?.id) {
    return data.id;
  }

  const { data: fallbackRow, error: fallbackError } = await supabase
    .from("email_send_logs")
    .select("id")
    .eq("email", email)
    .eq("sent_at", sentAt)
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle();

  if (fallbackError) {
    logApiError("[newsletter][send][email-send-log-fallback]", fallbackError, {
      subscriptionId,
    });
    return null;
  }

  return fallbackRow?.id ?? null;
}

async function getSentArticleLinksForSubscription(
  supabase: ReturnType<typeof createSupabaseAdminClient>,
  subscriptionId: number,
  now: Date,
) {
  const since = new Date(now.getTime() - SENT_HISTORY_WINDOW_MS).toISOString();
  const { data, error } = await readAllPages<
    { article_link: string },
    { message: string }
  >((from, to) =>
    supabase
      .from("newsletter_sent_articles")
      .select("article_link", { count: "exact" })
      .eq("subscription_id", subscriptionId)
      .gte("sent_at", since)
      .order("sent_at", { ascending: true })
      .order("article_link", { ascending: true })
      .range(from, to),
  );

  if (error) {
    logApiError("[newsletter][send][sent-articles]", error, {
      subscriptionId,
    });
    return null;
  }

  return new Set(data.map((row) => row.article_link));
}

async function insertSentArticles(
  supabase: ReturnType<typeof createSupabaseAdminClient>,
  {
    articles,
    email,
    sentAt,
    sendLogId,
    subscriptionId,
    userId,
  }: {
    articles: Array<{ link: string; title: string; source: string }>;
    email: string;
    sentAt: string;
    sendLogId: string;
    subscriptionId: number | null;
    userId: string | null;
  },
) {
  const payload = articles.map((article) => ({
    article_link: article.link,
    article_source: article.source,
    article_title: article.title,
    email,
    send_log_id: sendLogId,
    sent_at: sentAt,
    subscription_id: subscriptionId,
    user_id: userId,
  }));

  const { error } = await supabase
    .from("newsletter_sent_articles")
    .insert(payload);

  if (error) {
    logApiError("[newsletter][send][sent-articles-insert]", error, {
      subscriptionId,
      articleCount: articles.length,
    });
  }

  return !error;
}
