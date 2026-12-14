import {
  recordNewsletterOpen,
  trackingPixelResponse,
} from "@/lib/newsletter-tracking";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export async function GET(request: Request) {
  const { searchParams } = new URL(request.url);

  await recordNewsletterOpen(request, searchParams.get("sendLogId"));

  return trackingPixelResponse();
}
