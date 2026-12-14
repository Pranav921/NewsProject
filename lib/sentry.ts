import type { ErrorEvent, EventHint } from "@sentry/nextjs";
type SentryOptions = NonNullable<Parameters<typeof import("@sentry/nextjs").init>[0]>;
type TransactionEvent = Parameters<NonNullable<SentryOptions["beforeSendTransaction"]>>[0];
type SpanJSON = Parameters<NonNullable<SentryOptions["beforeSendSpan"]>>[0];

type ExceptionValue = NonNullable<NonNullable<ErrorEvent["exception"]>["values"]>[number];
type StackFrame = NonNullable<NonNullable<ExceptionValue["stacktrace"]>["frames"]>[number];

// Rewrites a frame's location relative to the app. Only the part from a known app
// directory survives, so home directories, user names, hosts and query strings never do.
function appRelativeFilename(raw: unknown): string | undefined {
  if (typeof raw !== "string") return undefined;
  if (raw === "<anonymous>" || raw === "native" || /^node:[\w/.-]+$/.test(raw)) return raw;
  const path = raw.split(/[?#]/)[0].replace(/\\/g, "/").replace(/^[a-z][a-z0-9+.-]+:\/\/[^/]*/i, "");
  // Anything still carrying a scheme (data:, blob:) holds content rather than a path.
  if (/^[a-z][a-z0-9+.-]+:/i.test(path)) return undefined;
  const built = /(?:^|\/)((?:node_modules|\.next|_next)\/.*)$/.exec(path);
  if (built) return built[1];
  // The greedy prefix picks the last source directory, past any same-named parent.
  const source = /^(?:.*\/)?((?:app|components|lib|scripts|tests)\/.*)$/.exec(path);
  const file = path.slice(path.lastIndexOf("/") + 1);
  if (source) return source[1];
  return /\.[cm]?[jt]sx?$/.test(file) ? file : undefined;
}

function sanitizeFrame(frame: StackFrame): StackFrame {
  return {
    function: typeof frame.function === "string" && /^[\w$.<>\[\] ?#]{1,200}$/.test(frame.function) ? frame.function : undefined,
    filename: appRelativeFilename(frame.filename ?? frame.abs_path),
    lineno: typeof frame.lineno === "number" ? frame.lineno : undefined,
    colno: typeof frame.colno === "number" ? frame.colno : undefined,
    in_app: typeof frame.in_app === "boolean" ? frame.in_app : undefined,
  };
}

// The type and code locations of each exception; never its value.
function sanitizeException(exception: ExceptionValue) {
  const frames = exception.stacktrace?.frames;
  return {
    type: typeof exception.type === "string" && /^[A-Za-z_$][\w$]{0,99}$/.test(exception.type) ? exception.type : "Error",
    ...(frames ? { stacktrace: { frames: frames.map(sanitizeFrame) } } : {}),
  };
}

// Group by exception type and code location. The thrown exception is listed last
// (after its causes), and frames run oldest first, so the first in-app frame of the
// stack trace, the one nearest the throw, is the last in-app entry.
function fingerprintFor(exceptions: ReturnType<typeof sanitizeException>[]) {
  const thrown = exceptions[exceptions.length - 1];
  if (!thrown) return ["sanitized-application-error"];
  const frame = [...(thrown.stacktrace?.frames ?? [])].reverse().find((candidate) => candidate.in_app);
  return [thrown.type, ...(frame ? [frame.filename ?? "unknown-file", frame.function ?? "unknown-function"] : [])];
}

// Privacy allowlist, rather than a growing blacklist of secret/question fields.
// Keep correlation/status/timing; never forward arbitrary text, payloads or context.
export function sanitizeSentryEvent<T extends ErrorEvent | TransactionEvent>(event: T, hint?: EventHint): T {
  if (hint) hint.attachments = [];
  const safe: Record<string, unknown> = { type: event.type, event_id: event.event_id,
    timestamp: event.timestamp, platform: event.platform, level: event.level,
    release: event.release, environment: event.environment };
  if (event.type === "transaction") {
    const transaction = event as TransactionEvent;
    safe.transaction = "Application request";
    safe.start_timestamp = transaction.start_timestamp;
    safe.spans = [];
  } else {
    const exceptions = ((event as ErrorEvent).exception?.values ?? []).map(sanitizeException);
    if (exceptions.length) safe.exception = { values: exceptions };
    safe.message = "Application error (private content removed)";
    safe.fingerprint = fingerprintFor(exceptions);
  }
  const trace = event.contexts?.trace;
  if (trace && /^[a-f0-9]{32}$/.test(String(trace.trace_id)) && /^[a-f0-9]{16}$/.test(String(trace.span_id))) {
    safe.contexts = { trace: { trace_id: trace.trace_id, span_id: trace.span_id,
      ...(typeof trace.status === "string" && ["ok", "internal_error", "deadline_exceeded", "unknown_error"].includes(trace.status) ? { status: trace.status } : {}) } };
  }
  return safe as T;
}

export function sanitizeSentrySpan(span: SpanJSON): SpanJSON {
  return { trace_id: span.trace_id, span_id: span.span_id, parent_span_id: span.parent_span_id,
    start_timestamp: span.start_timestamp, timestamp: span.timestamp, status: span.status,
    op: "application", description: "Private span content removed", data: {} };
}

// Release-health session envelopes (ProcessSession on the server, BrowserSession in
// the browser) bypass beforeSend and carry user identity (`did`) and user agent once a
// release is set, as on Vercel. Drop them so nothing leaves outside the allowlist.
export function withoutSessionIntegrations<T extends { name: string }>(defaults: T[]): T[] {
  return defaults.filter((integration) => !/Session$/.test(integration.name));
}

export const sentryPrivacyOptions = {
  integrations: withoutSessionIntegrations,
  beforeSend: sanitizeSentryEvent,
  beforeSendTransaction: sanitizeSentryEvent,
  beforeSendSpan: sanitizeSentrySpan,
  beforeBreadcrumb: () => null,
  beforeSendLog: () => null,
  enableLogs: false,
  sendDefaultPii: false,
};

// The same variable the three Sentry init files read. SENTRY_DSN alone enables nothing.
export function getSentryEnabled() {
  return Boolean(process.env.NEXT_PUBLIC_SENTRY_DSN?.trim());
}
