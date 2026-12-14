// Bound network work that otherwise holds an auth refresh/storage lock indefinitely.
// Never inspect or log headers, tokens, request bodies, or credential-bearing URLs.
// `authDeadline` additionally cuts off auth requests only; data requests keep 10 s.
export function createSupabaseFetch(fetcher: typeof fetch = fetch, authDeadline?: AbortSignal): typeof fetch {
  return (input, init) => fetcher(input, {
    ...init,
    signal: AbortSignal.any([
      AbortSignal.timeout(10000),
      ...(authDeadline && String(input).includes("/auth/v1/") ? [authDeadline] : []),
      ...(init?.signal ? [init.signal] : []),
    ]),
  });
}
