// How long a page waits to learn who is signed in. Route handlers keep the
// transport's 10 s per-request bound instead.
export const AUTH_LOOKUP_TIMEOUT_MS = 4000;

// Resolves to null once the deadline passes, even while the auth client is still
// retrying a token refresh.
export function withDeadline<T>(task: Promise<T>, timeoutMs: number): Promise<T | null> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const deadline = new Promise<null>((resolve) => {
    timer = setTimeout(resolve, timeoutMs, null);
  });

  return Promise.race([task, deadline]).finally(() => clearTimeout(timer));
}

type AuthError = { name?: string; status?: number } | null;

// "Could not ask" is different from "asked, and there is no valid session".
export function isAuthOutage(error: AuthError) {
  if (!error) return false;

  const status = error.status ?? 0;

  return (
    error.name === "AuthRetryableFetchError" ||
    error.name === "AuthUnknownError" ||
    status === 429 ||
    status >= 500
  );
}

export async function lookupUser<User>(
  client: { auth: { getUser(): Promise<{ data: { user: User | null }; error: AuthError }> } },
  timeoutMs = AUTH_LOOKUP_TIMEOUT_MS,
): Promise<{ user: User | null; unavailable: boolean }> {
  try {
    const result = await withDeadline(client.auth.getUser(), timeoutMs);

    if (!result) return { user: null, unavailable: true };

    const { user } = result.data;

    return { user, unavailable: !user && isAuthOutage(result.error) };
  } catch {
    return { user: null, unavailable: true };
  }
}
