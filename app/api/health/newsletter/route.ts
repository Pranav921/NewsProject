import { logApiError } from "@/lib/api-logging";
import { resolveNewsletterDeliveryMode } from "@/lib/newsletter-delivery-mode";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import { NextResponse } from "next/server";

export const dynamic = "force-dynamic";
export const revalidate = 0;

// Public: only booleans, a mode name and a timestamp may be returned.
export async function GET() {
  const delivery = resolveNewsletterDeliveryMode({
    ...process.env,
    // As in the send route: check the URL that was built into the app.
    NEXT_PUBLIC_SUPABASE_URL: process.env.NEXT_PUBLIC_SUPABASE_URL,
  });
  let databaseReadable = true;
  let lastSuccessfulSendAt: string | null = null;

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

    lastSuccessfulSendAt = data?.sent_at ?? null;
  } catch (error) {
    databaseReadable = false;
    logApiError("[health][newsletter]", error);
  }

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
