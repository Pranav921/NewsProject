// This file configures the initialization of Sentry on the server.
// The config you add here will be used whenever the server handles a request.
// https://docs.sentry.io/platforms/javascript/guides/nextjs/

import * as Sentry from "@sentry/nextjs";
import { sentryPrivacyOptions } from "./lib/sentry";

const isProduction = process.env.NODE_ENV === "production";

Sentry.init({
  // Empty rather than undefined, so the SDK does not fall back to SENTRY_DSN.
  dsn: process.env.NEXT_PUBLIC_SENTRY_DSN ?? "",
  tracesSampleRate: isProduction ? 0.1 : 1,
  ...sentryPrivacyOptions,
});
