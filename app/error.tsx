"use client";

import { ErrorScreen } from "@/components/ErrorScreen";
import * as Sentry from "@sentry/nextjs";
import { useEffect } from "react";

export default function ErrorPage({ error, retry }: { error: unknown; retry: () => void }) {
  useEffect(() => {
    Sentry.captureException(error);
  }, [error]);

  return (
    <ErrorScreen
      title="Something went wrong"
      message="We couldn't show this page. Please try again in a moment."
      onRetry={() => retry()}
    />
  );
}
