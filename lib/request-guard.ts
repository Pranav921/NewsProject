/**
 * The origin the client addressed. `request.url` can name the server's own
 * hostname (`next dev` says "localhost"), so the Host header comes first. A
 * browser does not let a page choose Host or x-forwarded-proto for another site.
 */
export function getOwnOrigin(request: Request): string {
  const url = new URL(request.url);
  const host = request.headers.get("host");
  if (!host) return url.origin;

  const protocol = request.headers.get("x-forwarded-proto")?.split(",")[0].trim() || url.protocol.slice(0, -1);
  try {
    return new URL(`${protocol}://${host}`).origin;
  } catch {
    return url.origin;
  }
}

/** A browser request that another site started. */
export function isCrossOrigin(request: Request): boolean {
  const origin = request.headers.get("origin");
  return request.headers.get("sec-fetch-site") === "cross-site" || (origin !== null && origin !== getOwnOrigin(request));
}

function rejection(text: string, status: number) {
  // Clients of these routes read either `error` or `message`.
  return Response.json({ error: text, message: text }, { status });
}

/**
 * Call first in every state-changing handler. Returns the refusal for a
 * cross-site or non-JSON request, otherwise null. Clients that are not browsers
 * send no Origin and are let through.
 */
export function rejectUnsafeRequest(request: Request): Response | null {
  if (isCrossOrigin(request)) {
    return rejection("Request origin is not allowed.", 403);
  }

  const mediaType = request.headers.get("content-type")?.split(";")[0].trim().toLowerCase();

  if (mediaType !== "application/json") {
    return rejection("Requests must be sent as application/json.", 415);
  }

  return null;
}
