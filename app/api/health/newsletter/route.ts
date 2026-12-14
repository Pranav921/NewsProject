import { logApiError } from "@/lib/api-logging";
import { resolveNewsletterDeliveryMode } from "@/lib/newsletter-delivery-mode";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import { NextResponse } from "next/server";

export const dynamic = "force-dynamic";
export const revalidate = 0;

const DATABASE_CHECK_TTL_MS = 30_000;

type DatabaseCheck = {
  databaseReadable: boolean;
  lastSuccessfulSendAt: string | null;
};

// The endpoint is public, so each server instance queries at most once per TTL.
// The promise is cached, so requests arriving before the answer share it too.
let cachedCheck: { expiresAt: number; result: Promise<DatabaseCheck> } | null =
  null;

function checkDatabase() {
  const now = Date.now();

  if (!cachedCheck || now >= cachedCheck.expiresAt) {
    cachedCheck = {
      expiresAt: now + DATABASE_CHECK_TTL_MS,
      result: queryDatabase(),
    };
  }

  return cachedCheck.result;
}

async function queryDatabase(): Promise<DatabaseCheck> {
  try {
    const { data, error } = await createSupabaseAdminClient()
      .from("email_send_logs")
      .select("sent_at")
      .eq("status", "sent")
      .order("sent_at", { ascending: false })
      .limit(1)
      .maybeSingle();

    if (error) {
      throw error;
    }

    return {
      databaseReadable: true,
      lastSuccessfulSendAt: data?.sent_at ?? null,
    };
  } catch (error) {
    logApiError("[health][newsletter]", error);
    return { databaseReadable: false, lastSuccessfulSendAt: null };
  }
}

// Public: only booleans, a mode name and a timestamp may be returned.
export async function GET() {
  const delivery = resolveNewsletterDeliveryMode({
    ...process.env,
    // As in the send route: check the URL that was built into the app.
    NEXT_PUBLIC_SUPABASE_URL: process.env.NEXT_PUBLIC_SUPABASE_URL,
  });
  const { databaseReadable, lastSuccessfulSendAt } = await checkDatabase();

  return NextResponse.json(
    {
      appBaseUrlConfigured: Boolean(process.env.APP_BASE_URL?.trim()),
      // Null when the delivery settings are refused, so a run would fail.
      deliveryMode: delivery.ok ? delivery.mode : null,
      lastSuccessfulSendAt,
      ok: databaseReadable,
      resendConfigured: Boolean(process.env.RESEND_API_KEY?.trim()),
      testGateActive: Boolean(process.env.TEST_NEWSLETTER_EMAIL?.trim()),
    },
    {
      status: databaseReadable ? 200 : 503,
      headers: {
        "Cache-Control": "no-store",
      },
    },
  );
}
