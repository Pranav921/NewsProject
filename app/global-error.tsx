"use client";

import { ErrorScreen } from "@/components/ErrorScreen";
import * as Sentry from "@sentry/nextjs";
import { useEffect } from "react";
import "./globals.css";

export default function GlobalError({ error, retry }: { error: unknown; retry: () => void }) {
  useEffect(() => {
    Sentry.captureException(error);
  }, [error]);

  // Replaces the root layout, so it brings its own document and styles.
  return (
    <html lang="en">
      <body>
        <title>Something went wrong | Kicker News</title>
        <ErrorScreen
          title="Something went wrong"
          message="Kicker News couldn't load. Please try again in a moment."
          onRetry={() => retry()}
        />
      </body>
    </html>
  );
}
