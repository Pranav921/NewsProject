import { redirectNewsletterClick } from "@/lib/newsletter-tracking";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export async function GET(request: Request) {
  const { searchParams } = new URL(request.url);

  return redirectNewsletterClick(
    request,
    searchParams.get("sendLogId"),
    searchParams.get("url"),
  );
}
