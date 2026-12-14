import { createSentryTunnelRoute } from "@sentry/nextjs/tunnel";

// The Sentry build plugin rewrites /monitoring here. Only envelopes for this app's own
// project are forwarded, so the site cannot be used to send events to anyone else's.
const dsn = process.env.NEXT_PUBLIC_SENTRY_DSN?.trim() ?? "";
// The SDK answers 500 when it cannot parse the DSN, so a mistyped one counts as unset.
const isDsn = /^https?:\/\/\w+(:\w+)?@[\w.-]+(:\d+)?\/([^\s?#]+\/)?\d+$/.test(dsn);
const tunnel = isDsn ? createSentryTunnelRoute({ allowedDsns: [dsn] }) : null;

export async function POST(request: Request) {
  return tunnel ? tunnel.POST(request) : new Response(null, { status: 404 });
}
