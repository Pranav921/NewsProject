import { logApiError } from "@/lib/api-logging";
import { getAppBaseUrl, SEE_ALL_LINK_TITLE } from "@/lib/newsletter";
import { getNewsletterMidSponsor, getNewsletterTopSponsor } from "@/lib/sponsors";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import { NextResponse } from "next/server";

// The send log id is the only input trusted from a tracking URL: it appears only
// in that email, and the subscriber and allowed destinations are read from it.

type SupabaseAdminClient = ReturnType<typeof createSupabaseAdminClient>;

const ONE_BY_ONE_GIF = Uint8Array.from([
  71, 73, 70, 56, 57, 97, 1, 0, 1, 0, 128, 0, 0, 0, 0, 0, 255, 255, 255, 33,
  249, 4, 1, 0, 0, 0, 0, 44, 0, 0, 0, 0, 1, 0, 1, 0, 0, 2, 2, 68, 1, 0,
  59,
]);

export function trackingPixelResponse() {
  return new NextResponse(ONE_BY_ONE_GIF, {
    headers: {
      "Content-Type": "image/gif",
      "Cache-Control": "no-store, max-age=0",
    },
  });
}

export async function recordNewsletterOpen(
  request: Request,
  sendLogId: string | null,
) {
  if (!sendLogId) return;

  try {
    const supabase = createSupabaseAdminClient();
    const sendLog = await findSendLog(supabase, sendLogId);

    if (!sendLog) return;

    await insertEvent(supabase, "email_open_events", request, {
      send_log_id: sendLog.id,
      subscription_id: sendLog.subscription_id,
      email: sendLog.email,
    });
  } catch (error) {
    logApiError("[newsletter-tracking][open]", error);
  }
}

// Redirects to the destination only if that send log's email could contain it.
// Everything else goes to the homepage with nothing recorded.
export async function redirectNewsletterClick(
  request: Request,
  sendLogId: string | null,
  rawUrl: string | null,
) {
  const homepage = new URL(getAppBaseUrl()).href;
  const destination = parseDestination(rawUrl);

  try {
    if (sendLogId && destination) {
      const supabase = createSupabaseAdminClient();
      const sendLog = await findSendLog(supabase, sendLogId);
      const link =
        sendLog &&
        (await findSentLink(supabase, sendLog.id, destination, homepage));

      if (sendLog && link) {
        await insertEvent(supabase, "email_click_events", request, {
          send_log_id: sendLog.id,
          subscription_id: sendLog.subscription_id,
          email: sendLog.email,
          article_link: destination,
          article_title: link.title,
          article_source: link.source,
        });

        return NextResponse.redirect(destination, 302);
      }
    }
  } catch (error) {
    logApiError("[newsletter-tracking][click]", error);
  }

  return NextResponse.redirect(homepage, 302);
}

async function findSendLog(supabase: SupabaseAdminClient, sendLogId: string) {
  const { data, error } = await supabase
    .from("email_send_logs")
    .select("id, subscription_id, email")
    .eq("id", sendLogId)
    .maybeSingle();

  if (error) {
    logDatabaseError("[newsletter-tracking][send-log]", error);
    return null;
  }

  return data;
}

async function findSentLink(
  supabase: SupabaseAdminClient,
  sendLogId: string,
  destination: string,
  homepage: string,
): Promise<{ title: string | null; source: string | null } | null> {
  if (destination === homepage) {
    return { title: SEE_ALL_LINK_TITLE, source: null };
  }

  const sponsors = [getNewsletterTopSponsor(), getNewsletterMidSponsor()];

  if (
    sponsors.some(
      (sponsor) => sponsor && parseDestination(sponsor.ctaUrl) === destination,
    )
  ) {
    return { title: null, source: null };
  }

  const { data, error } = await supabase
    .from("newsletter_sent_articles")
    .select("article_link, article_title, article_source")
    .eq("send_log_id", sendLogId);

  if (error) {
    logDatabaseError("[newsletter-tracking][sent-articles]", error);
    return null;
  }

  const article = data?.find(
    (row) => parseDestination(row.article_link) === destination,
  );

  return article
    ? { title: article.article_title, source: article.article_source }
    : null;
}

async function insertEvent(
  supabase: SupabaseAdminClient,
  table: "email_open_events" | "email_click_events",
  request: Request,
  row: Record<string, unknown>,
) {
  const { error } = await supabase.from(table).insert({
    ...row,
    user_agent: request.headers.get("user-agent"),
    ip_address: getIpAddress(request),
  });

  if (!error) return;

  // Retry without the request details, which not every schema accepts.
  const fallback = await supabase.from(table).insert(row);
  logDatabaseError(`[newsletter-tracking][${table}]`, fallback.error ?? error);
}

// Database messages can quote row values, including addresses, so log the code only.
function logDatabaseError(scope: string, error: { code?: string }) {
  logApiError(scope, { code: error.code, message: "Database request failed." });
}

function getIpAddress(request: Request) {
  const forwardedFor = request.headers.get("x-forwarded-for");
  if (forwardedFor) {
    const first = forwardedFor.split(",")[0]?.trim();
    if (first) return first;
  }

  const realIp = request.headers.get("x-real-ip");
  if (realIp) return realIp.trim();

  return null;
}

function parseDestination(rawUrl: string | null) {
  if (!rawUrl) return null;

  try {
    const parsed = new URL(rawUrl);

    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
      return null;
    }

    return parsed.toString();
  } catch {
    return null;
  }
}
