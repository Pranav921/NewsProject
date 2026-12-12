import { Buffer } from "node:buffer";
import { timingSafeEqual } from "node:crypto";
import { getAllNewsItems } from "@/lib/rss";
import { logApiError, logApiInfo } from "@/lib/api-logging";
import {
  buildNewsletterEmailHtml,
  buildNewsletterEmailSubject,
  buildNewsletterEmailText,
  buildNewsletterUnsubscribeUrl,
  canUserReceiveAutomaticNewsletterNow,
  getNewsletterCadence,
  getRecentNewsletterArticles,
  isNewsletterHomepageLink,
  type NewsletterSubscriptionRow,
} from "@/lib/newsletter";
import { resolveNewsletterDeliveryMode } from "@/lib/newsletter-delivery-mode";
import { deduplicateNewsletterArticles } from "@/lib/newsletter-deduplication";
import {
  selectNewsletterArticlesForUser,
  type PersonalizationProfile,
} from "@/lib/personalization";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import { NextResponse } from "next/server";

const NEWSLETTER_FROM = "Kicker News <latest@kicker.news>";
const RESEND_EMAILS_URL = "https://api.resend.com/emails";
const PROVIDER_TIMEOUT_MS = 15_000;
const SENT_HISTORY_WINDOW_MS = 8 * 24 * 60 * 60 * 1000;
const SENT_HISTORY_PAGE_SIZE = 1000;

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

type SendResultSummary = {
  attempted: number;
  eligible_users: number;
  failed: number;
  // Delivered, but not fully recorded. These are also counted in `sent`.
  partial: number;
  sent: number;
  skipped: number;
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
  const startedAt = Date.now();
  const authorizationHeader = request.headers.get("authorization");
  const isDevelopment = process.env.NODE_ENV === "development";

  if (!isAuthorizedCronRequest(authorizationHeader, process.env.CRON_SECRET)) {
    return NextResponse.json({ message: "Unauthorized." }, { status: 401 });
  }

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

  if (!isDryRun && !process.env.RESEND_API_KEY) {
    return NextResponse.json(
      { message: "Missing RESEND_API_KEY environment variable." },
      { status: 500 },
    );
  }

  const supabase = createSupabaseAdminClient();
  const now = new Date();
  const requestedEmail = new URL(request.url).searchParams.get("email")?.trim().toLowerCase();
  let subscriptionsQuery = supabase
    .from("newsletter_subscriptions")
    // Optional preferences may not exist until their migrations are installed.
    // Read available columns and use the defaults below rather than aborting
    // delivery for every subscriber when a new preference column is missing.
    .select("*")
    .eq("is_active", true)
    .order("created_at", { ascending: true });
  if (requestedEmail) {
    subscriptionsQuery = subscriptionsQuery.eq("email", requestedEmail);
  }
  const { data: subscriptions, error: subscriptionsError } = await subscriptionsQuery;

  if (subscriptionsError) {
    logApiError("[newsletter][send][subscriptions]", subscriptionsError);

    return NextResponse.json(
      {
        message: subscriptionsError.message || "Unable to load subscriptions.",
      },
      { status: 500 },
    );
  }

  const activeSubscriptions = (subscriptions ??
    []) as NewsletterSubscriptionRow[];
  const testEmail =
    process.env.TEST_NEWSLETTER_EMAIL?.trim().toLowerCase() ?? "";
  const filteredSubscriptions = testEmail
    ? activeSubscriptions.filter(
        (subscription) => subscription.email.toLowerCase() === testEmail,
      )
    : activeSubscriptions;
  const personalizationMaps = await getPersonalizationMaps(
    supabase,
    filteredSubscriptions,
  );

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

  for (const subscription of filteredSubscriptions) {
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
      getPersonalizationProfile(subscription, personalizationMaps),
      now,
      sentArticleLinks,
      subscription.article_mode,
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
    const renderOptions = { cadence, moreCount };

    if (isDryRun) {
      // A same-length placeholder keeps the size accurate without saving a token.
      const html = buildNewsletterEmailHtml(
        rankedArticles,
        now,
        buildNewsletterUnsubscribeUrl(
          subscription.unsubscribe_token || "0".repeat(32),
        ),
        subscription.email_format === "compact" ? "compact" : "standard",
        {
          sendLogId: crypto.randomUUID(),
          subscriptionId: subscription.id,
          email: subscription.email,
        },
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

    const trackingContext = {
      sendLogId: crypto.randomUUID(),
      subscriptionId: subscription.id,
      email: subscription.email,
    };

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

    const sendResult = await sendNewsletterEmail({
      captureBaseUrl,
      email: subscription.email,
      debug: isDevelopment,
      html,
      idempotencyKey: `newsletter-${subscription.id}-${claimedAt}`,
      headers: emailHeaders,
      subject: buildNewsletterEmailSubject(rankedArticles.length, cadence),
      text,
    });

    if (sendResult.ok) {
      summary.sent += 1;

      const sendLogId = await insertEmailSendLog(supabase, {
        articleCount: rankedArticles.length,
        email: subscription.email,
        error: null,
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
          last_error: null,
          last_sent_at: now.toISOString(),
          last_status: "sent",
        })
        .eq("id", subscription.id);

      if (updateError) {
        logApiError("[newsletter][send][update-success]", updateError, {
          subscriptionId: subscription.id,
        });
      }

      // The claim stays: the email has gone, whatever was or wasn't recorded.
      if (!articlesRecorded || updateError) {
        summary.partial += 1;
      }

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
    sent: summary.sent,
    skipped: summary.skipped,
    subscriptionsConsidered: filteredSubscriptions.length,
  });

  if (isDryRun) {
    return NextResponse.json({
      mode: delivery.mode,
      ...summary,
      subscribers: dryRunSubscribers,
    });
  }

  const runFailed =
    summary.partial > 0 || (summary.attempted > 0 && summary.sent === 0);

  return NextResponse.json(summary, { status: runFailed ? 500 : 200 });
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

type PersonalizationMaps = {
  alertKeywordsByUserId: Map<string, string[]>;
  clickedArticleLinksByEmail: Map<string, string[]>;
  clickedArticleLinksBySubscriptionId: Map<number, string[]>;
  clickedArticleLinksByUserId: Map<string, string[]>;
  clickedSourcesByEmail: Map<string, string[]>;
  clickedSourcesBySubscriptionId: Map<number, string[]>;
  clickedSourcesByUserId: Map<string, string[]>;
  preferredSourceByUserId: Map<string, string | null>;
};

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
    const response = await fetch(url, {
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

    if (debug) {
      logApiInfo("[newsletter][send][resend-debug]", {
        ok: response.ok,
        recipient: email,
        status: response.status,
        statusText: response.statusText,
      });
    }

    if (!response.ok) {
      const errorBody = (await response.text()).slice(0, 1000);

      if (debug) {
        console.error("[newsletter][send][resend-debug-error]", {
          body: errorBody,
          recipient: email,
        });
      }

      return {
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

    return {
      errorMessage:
        error instanceof Error ? error.message : "Unknown send error.",
      ok: false as const,
    };
  }
}

async function getPersonalizationMaps(
  supabase: ReturnType<typeof createSupabaseAdminClient>,
  subscriptions: NewsletterSubscriptionRow[],
): Promise<PersonalizationMaps> {
  const userIds = Array.from(
    new Set(
      subscriptions
        .map((subscription) => subscription.user_id)
        .filter((value): value is string => Boolean(value)),
    ),
  );
  const subscriptionIds = Array.from(
    new Set(subscriptions.map((subscription) => subscription.id)),
  );
  const emails = Array.from(
    new Set(
      subscriptions
        .map((subscription) => subscription.email.trim().toLowerCase())
        .filter(Boolean),
    ),
  );

  const [
    preferencesResult,
    alertKeywordsResult,
    clicksBySubscriptionResult,
    clicksByEmailResult,
    clicksByUserIdResult,
  ] =
    await Promise.all([
      userIds.length > 0
        ? supabase
            .from("user_preferences")
            .select("user_id, default_source_filter")
            .in("user_id", userIds)
        : Promise.resolve({ data: [], error: null }),
      userIds.length > 0
        ? supabase
            .from("user_alert_keywords")
            .select("user_id, keyword")
            .in("user_id", userIds)
            .order("created_at", { ascending: true })
        : Promise.resolve({ data: [], error: null }),
      subscriptionIds.length > 0
        ? supabase
            .from("email_click_events")
            .select("subscription_id, article_link, article_source")
            .in("subscription_id", subscriptionIds)
            .order("clicked_at", { ascending: false })
            .limit(500)
        : Promise.resolve({ data: [], error: null }),
      emails.length > 0
        ? supabase
            .from("email_click_events")
            .select("email, article_link, article_source")
            .in("email", emails)
            .order("clicked_at", { ascending: false })
            .limit(500)
        : Promise.resolve({ data: [], error: null }),
      userIds.length > 0
        ? supabase
            .from("email_click_events")
            .select("user_id, article_link, article_source")
            .in("user_id", userIds)
            .order("clicked_at", { ascending: false })
            .limit(500)
        : Promise.resolve({ data: [], error: null }),
    ]);

  if (preferencesResult.error) {
    logApiError(
      "[newsletter][send][personalization-preferences]",
      preferencesResult.error,
    );
  }

  if (alertKeywordsResult.error) {
    logApiError(
      "[newsletter][send][personalization-alert-keywords]",
      alertKeywordsResult.error,
    );
  }

  if (clicksBySubscriptionResult.error) {
    logApiError(
      "[newsletter][send][personalization-clicks-subscription]",
      clicksBySubscriptionResult.error,
    );
  }

  if (clicksByEmailResult.error) {
    logApiError(
      "[newsletter][send][personalization-clicks-email]",
      clicksByEmailResult.error,
    );
  }

  if (clicksByUserIdResult.error) {
    logApiError(
      "[newsletter][send][personalization-clicks-user-id]",
      clicksByUserIdResult.error,
    );
  }

  const preferredSourceByUserId = new Map<string, string | null>();
  for (const row of preferencesResult.data ?? []) {
    preferredSourceByUserId.set(
      row.user_id,
      normalizePreferredSource(row.default_source_filter),
    );
  }

  const alertKeywordsByUserId = new Map<string, string[]>();
  for (const row of alertKeywordsResult.data ?? []) {
    const normalizedKeyword = normalizeKeyword(row.keyword);
    if (!normalizedKeyword) {
      continue;
    }

    const existing = alertKeywordsByUserId.get(row.user_id) ?? [];
    existing.push(normalizedKeyword);
    alertKeywordsByUserId.set(row.user_id, existing);
  }

  const clickedArticleLinksBySubscriptionId = new Map<number, string[]>();
  const clickedSourcesBySubscriptionId = new Map<number, string[]>();
  for (const row of clicksBySubscriptionResult.data ?? []) {
    appendUnique(
      clickedArticleLinksBySubscriptionId,
      row.subscription_id,
      row.article_link,
    );
    appendUnique(
      clickedSourcesBySubscriptionId,
      row.subscription_id,
      normalizeSource(row.article_source),
    );
  }

  const clickedArticleLinksByEmail = new Map<string, string[]>();
  const clickedSourcesByEmail = new Map<string, string[]>();
  for (const row of clicksByEmailResult.data ?? []) {
    const normalizedEmail = row.email.trim().toLowerCase();
    appendUnique(clickedArticleLinksByEmail, normalizedEmail, row.article_link);
    appendUnique(
      clickedSourcesByEmail,
      normalizedEmail,
      normalizeSource(row.article_source),
    );
  }

  const clickedArticleLinksByUserId = new Map<string, string[]>();
  const clickedSourcesByUserId = new Map<string, string[]>();
  for (const row of clicksByUserIdResult.data ?? []) {
    appendUnique(clickedArticleLinksByUserId, row.user_id, row.article_link);
    appendUnique(
      clickedSourcesByUserId,
      row.user_id,
      normalizeSource(row.article_source),
    );
  }

  return {
    alertKeywordsByUserId,
    clickedArticleLinksByEmail,
    clickedArticleLinksBySubscriptionId,
    clickedArticleLinksByUserId,
    clickedSourcesByEmail,
    clickedSourcesBySubscriptionId,
    clickedSourcesByUserId,
    preferredSourceByUserId,
  };
}

function getPersonalizationProfile(
  subscription: NewsletterSubscriptionRow,
  maps: PersonalizationMaps,
): PersonalizationProfile {
  const normalizedEmail = subscription.email.trim().toLowerCase();
  const userId = subscription.user_id;
  const clickedArticleLinks = dedupeStrings([
    ...(maps.clickedArticleLinksBySubscriptionId.get(subscription.id) ?? []),
    ...(userId ? maps.clickedArticleLinksByUserId.get(userId) ?? [] : []),
    ...(maps.clickedArticleLinksByEmail.get(normalizedEmail) ?? []),
  ]).filter((link) => !isNewsletterHomepageLink(link));
  const clickedSources = dedupeStrings([
    ...(maps.clickedSourcesBySubscriptionId.get(subscription.id) ?? []),
    ...(userId ? maps.clickedSourcesByUserId.get(userId) ?? [] : []),
    ...(maps.clickedSourcesByEmail.get(normalizedEmail) ?? []),
  ]);

  // Ranking stays additive: we blend preferences, alerts, and click history,
  // then fall back to recency if the user has little or no personal history.
  return {
    alertKeywords: userId ? maps.alertKeywordsByUserId.get(userId) ?? [] : [],
    clickedArticleLinks,
    clickedSources,
    preferredSource: userId
      ? maps.preferredSourceByUserId.get(userId) ?? null
      : null,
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

function appendUnique<TKey>(
  map: Map<TKey, string[]>,
  key: TKey,
  value: string | null,
) {
  if (!value) {
    return;
  }

  const existing = map.get(key) ?? [];

  if (!existing.includes(value)) {
    existing.push(value);
    map.set(key, existing);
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
  const links = new Set<string>();
  let offset = 0;

  while (true) {
    const { data, error, count } = await supabase
      .from("newsletter_sent_articles")
      // The count comes with each page, so a server row limit below the page
      // size cannot end the loop early.
      .select("article_link", { count: "exact" })
      .eq("subscription_id", subscriptionId)
      .gte("sent_at", since)
      .order("sent_at", { ascending: true })
      .order("article_link", { ascending: true })
      .range(offset, offset + SENT_HISTORY_PAGE_SIZE - 1);

    if (error) {
      logApiError("[newsletter][send][sent-articles]", error, {
        subscriptionId,
      });
      return null;
    }

    const rows = data ?? [];
    rows.forEach((row) => links.add(row.article_link));
    offset += rows.length;

    if (rows.length === 0 || offset >= (count ?? 0)) {
      return links;
    }
  }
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
