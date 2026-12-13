import { trackingPixelResponse } from "@/lib/newsletter-tracking";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

// Legacy pixel: nothing links to it any more, so it records nothing.
export async function GET() {
  return trackingPixelResponse();
}
