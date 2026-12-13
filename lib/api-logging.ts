type LogDetails = Record<string, unknown>;

type MaybeStructuredError = {
  code?: string | null;
  details?: string | null;
  hint?: string | null;
  message?: string | null;
  stack?: string | null;
};

// Database and provider errors can quote a row or a filter value. `/` is left out
// so that package paths in stack traces survive.
const EMAIL_ADDRESS = /[^\s@/\\"'<>()[\]{}=:,;]+@[a-z0-9-]+(\.[a-z0-9-]+)*\.[a-z]{2,}/gi;

function withoutAddresses(details: LogDetails): LogDetails {
  return Object.fromEntries(
    Object.entries(details).map(([key, value]) => [
      key,
      typeof value === "string" ? value.replace(EMAIL_ADDRESS, "[address]") : value,
    ]),
  );
}

export function getErrorLogDetails(error: unknown): LogDetails {
  return withoutAddresses(readErrorDetails(error));
}

function readErrorDetails(error: unknown): LogDetails {
  if (error instanceof Error) {
    return {
      message: error.message,
      stack: error.stack,
    };
  }

  if (error && typeof error === "object") {
    const structuredError = error as MaybeStructuredError;

    return {
      code: structuredError.code ?? null,
      details: structuredError.details ?? null,
      hint: structuredError.hint ?? null,
      message: structuredError.message ?? String(error),
      stack: structuredError.stack ?? undefined,
    };
  }

  return {
    message: String(error),
  };
}

export function logApiInfo(scope: string, details: LogDetails) {
  console.info(scope, details);
}

export function logApiError(
  scope: string,
  error: unknown,
  details: LogDetails = {},
) {
  console.error(scope, {
    ...details,
    ...getErrorLogDetails(error),
  });
}
