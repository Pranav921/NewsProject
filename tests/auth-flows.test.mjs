import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { runInNewContext } from "node:vm";
import ts from "typescript";
import { loadAiModule } from "./helpers/load-ai-module.mjs";

const messages = loadAiModule("../../lib/auth-messages.ts");
const BASE_URL = "https://kicker.example";
const redirects = loadAiModule("../../lib/auth-redirect.ts", {}, { process: { env: { APP_BASE_URL: `${BASE_URL}/` } } });
const recovery = loadAiModule("../../lib/supabase/recovery-session.ts");
const GENERIC = "Something went wrong. Try again.";
const RESET_ANSWER = "If an account exists for that email, we've sent a reset link.";

// Runs a real auth route with a fake Supabase auth client, limiter and log.
function authRoute(path, { auth = {}, blocked = null } = {}) {
  const logs = [];
  const scopes = [];
  let clients = 0;
  const route = loadAiModule(`../../app/${path}/route.ts`, {
    "@/lib/api-logging": { logApiError: (...args) => logs.push(args), logApiInfo: (...args) => logs.push(args) },
    "@/lib/auth-messages": messages,
    "@/lib/auth-redirect": redirects,
    "@/lib/ratelimit": { async enforceRateLimit(_request, scope) { scopes.push(scope); return blocked; } },
    "@/lib/request-guard": loadAiModule("../../lib/request-guard.ts"),
    "@/lib/supabase/auth-lookup": loadAiModule("../../lib/supabase/auth-lookup.ts"),
    "@/lib/supabase/recovery-session": recovery,
    "@/lib/supabase/server": { async createSupabaseServerClient() { clients += 1; return { auth }; } },
    "next/server": { NextResponse: Response },
  }, { URLSearchParams });
  return { ...route, logs, scopes, clientCount: () => clients };
}

const post = (route, body) => route.POST(new Request(`${BASE_URL}/api/auth`, {
  method: "POST", headers: { "Content-Type": "application/json" }, body: typeof body === "string" ? body : JSON.stringify(body),
}));
const credentials = { email: "Reader@Example.com", password: "fixture-password" };

const confirmed = async () => ({ data: { user: { id: "user-1" } }, error: null });
// Posts the link's parameters as the confirm page's form does: in the body.
const confirm = (route, query, headers = { Origin: BASE_URL }) =>
  route.POST(new Request(`${BASE_URL}/auth/confirm/verify`, { method: "POST", headers, body: new URLSearchParams(query) }));
const FAILURE = "/?auth=link-expired#public-auth-panel-login";
const UNCHECKED = "/?auth=link-unchecked#public-auth-panel-login";
const LIMITED = "/?auth=link-limited#public-auth-panel-login";

const LINKS = [
  ["?token_hash=h&type=signup", "Confirm your email"],
  ["?token_hash=h&type=email", "Confirm your email"],
  ["?token_hash=h&type=recovery", "Continue to reset your password"],
  ["?token_hash=h&type=email_change", "Confirm your new email"],
  ["?code=abc", "Continue"],
];
// The app sends no invite or magic-link email, so those types are dead links too.
const DEAD_LINKS = ["", "?token_hash=x", "?type=signup", "?token_hash=x&type=sms", "?token_hash=x&type=invite",
  "?token_hash=x&type=magiclink", "?error=access_denied&error_code=otp_expired"];

// Opens /auth/confirm as GET and HEAD do: the proxy, then the page. Neither gets a
// Supabase module (the page) or may call the session refresh (the proxy).
function openLink(query) {
  const proxy = loadAiModule("../../proxy.ts", {
    "@/lib/auth-redirect": redirects,
    "@/lib/supabase/middleware": { updateSupabaseSession: () => assert.fail("no Supabase call") },
    "next/server": { NextResponse: {
      next: () => "page",
      redirect: (url, status) => ({ status, location: `${url.pathname}${url.search}${url.hash}` }),
    } },
  });
  const url = new URL(`${BASE_URL}/auth/confirm${query}`);
  return proxy.proxy({ url: url.href, nextUrl: url });
}

async function renderPage(query) {
  const code = ts.transpileModule(readFileSync(new URL("../app/auth/confirm/page.tsx", import.meta.url), "utf8"), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX },
    fileName: "page.tsx",
  }).outputText;
  const element = (type, props) => ({ type, props });
  const imports = {
    "react/jsx-runtime": { jsx: element, jsxs: element },
    "@/components/PublicPageShell": { PublicPageShell: "shell" },
    "@/components/SingleUseSubmitButton": { SingleUseSubmitButton: "single-use-submit" },
    "@/lib/auth-redirect": redirects,
    "next/navigation": { redirect: path => { throw new Error(`redirect ${path}`); } },
  };
  const exports = {};
  runInNewContext(code, { exports, URLSearchParams, require: name => {
    assert.ok(Object.hasOwn(imports, name), `Unexpected dependency ${name}`);
    return imports[name];
  } });
  const shell = await exports.default({ searchParams: Promise.resolve(Object.fromEntries(new URLSearchParams(query))) });
  const form = shell.props.children;
  const [inputs, button] = form.props.children;
  assert.ok(inputs.every(input => input.type === "input" && input.props.type === "hidden"));
  const fields = Object.fromEntries(inputs.map(input => [input.props.name, input.props.value]));
  return { metadata: exports.metadata, form: form.props, fields, button };
}

test("confirm: opening any link verifies nothing and shows one button", async () => {
  for (const [query, label] of LINKS) {
    assert.equal(openLink(query), "page", query);
    const { form, fields, button, metadata } = await renderPage(query);
    assert.equal(button.type, "single-use-submit");
    assert.equal(button.props.children, label, query);
    assert.equal(form.method, "post");
    assert.equal(form.action, "/auth/confirm/verify");
    assert.deepEqual(fields, { ...Object.fromEntries(new URLSearchParams(query)), next: "/" }, query);
    assert.equal(metadata.robots.index, false);
  }
});

test("confirm: the page carries only a sanitised next through", async () => {
  const sent = async next => (await renderPage(`?code=abc&next=${encodeURIComponent(next)}`)).fields;
  assert.deepEqual(await sent("/account/update-password"), { code: "abc", next: "/account/update-password" });
  assert.deepEqual(await sent("//evil.example"), { code: "abc", next: "/" });
});

test("confirm: opening a link with missing or unknown parameters goes to the expired notice", () => {
  for (const query of DEAD_LINKS) assert.deepEqual({ ...openLink(query) }, { status: 303, location: FAILURE }, query);
});

test("confirm: a cross-origin POST is refused and verifies nothing", async () => {
  for (const headers of [{ Origin: "https://evil.example" }, { Origin: "null" }, { "Sec-Fetch-Site": "cross-site" },
    { Origin: BASE_URL, "Sec-Fetch-Site": "cross-site" }]) {
    for (const query of ["?code=abc", "?token_hash=h&type=signup"]) {
      const route = authRoute("auth/confirm/verify");
      const response = await confirm(route, query, headers);
      assert.equal(response.headers.get("Location"), FAILURE, JSON.stringify(headers));
      assert.equal(route.clientCount(), 0);
    }
  }
});

test("confirm: a PKCE code creates the session and lands on / with the notice", async () => {
  const codes = [];
  const route = authRoute("auth/confirm/verify",{ auth: { exchangeCodeForSession: async code => { codes.push(code); return confirmed(); } } });
  const response = await confirm(route, "?code=abc");
  assert.equal(response.status, 303);
  assert.equal(response.headers.get("Location"), "/?auth=confirmed");
  assert.deepEqual(codes, ["abc"]);
});

test("confirm: a token hash is verified and a relative next is followed", async () => {
  let verified;
  const route = authRoute("auth/confirm/verify", { auth: { verifyOtp: async params => { verified = { ...params }; return confirmed(); } } });
  const response = await confirm(route, "?token_hash=hash-1&type=recovery&next=/account/update-password");
  assert.equal(response.headers.get("Location"), "/account/update-password?auth=confirmed");
  assert.deepEqual(verified, { token_hash: "hash-1", type: "recovery" });
});

test("confirm: a used or expired link, or missing parameters, open the panel with the expired notice", async () => {
  const expired = async () => ({ data: { user: null }, error: { code: "otp_expired", name: "AuthApiError", status: 403 } });
  const failing = { exchangeCodeForSession: expired, verifyOtp: expired };
  for (const query of ["?code=used", "?token_hash=x&type=signup", ...DEAD_LINKS]) {
    const response = await confirm(authRoute("auth/confirm/verify", { auth: failing }), query);
    assert.equal(response.headers.get("Location"), FAILURE, query);
  }
});

test("confirm: a Supabase failure asks the reader to try the link again", async () => {
  const answers = [
    async () => { throw new Error("network"); },
    ...[
      { name: "AuthRetryableFetchError", status: 0 },
      { name: "AuthRetryableFetchError", status: 503 },
      { name: "AuthApiError", status: 500 },
      { name: "AuthUnknownError" },
    ].map(error => async () => ({ data: { user: null }, error })),
  ];
  for (const answer of answers) {
    for (const query of ["?code=abc", "?token_hash=x&type=signup"]) {
      const route = authRoute("auth/confirm/verify", { auth: { exchangeCodeForSession: answer, verifyOtp: answer } });
      const response = await confirm(route, query);
      assert.equal(response.headers.get("Location"), UNCHECKED, query);
      assert.equal(response.headers.get("Cache-Control"), "no-store");
    }
  }
  const throttled = async () => ({ data: { user: null }, error: { name: "AuthApiError", status: 429 } });
  const response = await confirm(authRoute("auth/confirm/verify", { auth: { verifyOtp: throttled } }), "?token_hash=x&type=signup");
  assert.equal(response.headers.get("Location"), LIMITED);
});

test("confirm: a token only in the query string is refused and verifies nothing", async () => {
  for (const query of ["?code=abc", "?token_hash=h&type=signup"]) {
    const route = authRoute("auth/confirm/verify");
    const response = await route.POST(new Request(`${BASE_URL}/auth/confirm/verify${query}`, { method: "POST", headers: { Origin: BASE_URL } }));
    assert.equal(response.status, 303);
    assert.equal(response.headers.get("Location"), FAILURE, query);
    assert.equal(route.clientCount(), 0);
  }
});

test("confirm: the rate limit, or a limiter outage, redirects before Supabase is called", async () => {
  for (const [status, location] of [[429, LIMITED], [503, UNCHECKED]]) {
    const route = authRoute("auth/confirm/verify", { blocked: Response.json({ error: "Refused" }, { status }) });
    const response = await confirm(route, "?token_hash=h&type=signup");
    assert.equal(response.status, 303);
    assert.equal(response.headers.get("Location"), location);
    assert.equal(response.headers.get("Cache-Control"), "no-store");
    assert.deepEqual(route.scopes, ["auth-confirm"]);
    assert.equal(route.clientCount(), 0);
  }
});

test("confirm: next cannot leave the site", async () => {
  const route = authRoute("auth/confirm/verify", { auth: { exchangeCodeForSession: confirmed } });
  for (const next of ["//evil.example", "https://evil.example", "/\\evil.example", "/\t/evil.example", "/.//evil.example",
    "evil.example", "javascript:alert(1)"]) {
    const response = await confirm(route, `?code=abc&next=${encodeURIComponent(next)}`);
    assert.equal(response.headers.get("Location"), "/?auth=confirmed", next);
  }
  assert.equal(redirects.safeNextPath("/newsletter?a=1#b"), "/newsletter?a=1#b");
});

test("sign-up sends the confirmation link to /auth/confirm on APP_BASE_URL", async () => {
  let sent;
  const route = authRoute("api/auth/signup", { auth: { signUp: async params => { sent = params; return { data: { user: { id: "u" }, session: null }, error: null }; } } });
  assert.equal((await post(route, credentials)).status, 200);
  assert.equal(sent.options.emailRedirectTo, `${BASE_URL}/auth/confirm`);
});

test("sign-up needs 8 characters before Supabase is called", async () => {
  const sent = [];
  const auth = { signUp: async params => { sent.push(params.password); return { data: { user: { id: "u" }, session: null }, error: null }; } };

  const short = authRoute("api/auth/signup", { auth });
  const refused = await post(short, { email: credentials.email, password: "short12" });
  assert.equal(refused.status, 400);
  assert.deepEqual(await refused.json(), { error: "Choose a stronger password with at least 8 characters." });
  assert.equal(short.clientCount(), 0);

  assert.equal((await post(authRoute("api/auth/signup", { auth }), { email: credentials.email, password: "12345678" })).status, 200);
  assert.deepEqual(sent, ["12345678"]);
});

const PROVIDER_ERRORS = [
  [{ code: "invalid_credentials", status: 400 }, 400, "Email or password is incorrect."],
  [{ code: "email_not_confirmed", status: 400 }, 400, "Confirm your email before signing in. Check your inbox for the link."],
  [{ code: "weak_password", status: 422 }, 400, "Choose a stronger password with at least 8 characters."],
  [{ code: "over_request_rate_limit", status: 429 }, 429, "Too many attempts. Wait a minute and try again."],
  [{ code: "over_email_send_rate_limit", status: 429 }, 429, "Too many attempts. Wait a minute and try again."],
  [{ code: "unexpected_failure", status: 500 }, 400, GENERIC],
  [{}, 400, GENERIC],
];

test("login and sign-up answer each provider error with a fixed message", async () => {
  for (const [error, status, message] of PROVIDER_ERRORS) {
    const failing = async () => ({ data: {}, error: { ...error, name: "AuthApiError", message: "raw reader@example.com detail" } });
    for (const path of ["api/auth/login", "api/auth/signup"]) {
      const route = authRoute(path, { auth: { signInWithPassword: failing, signUp: failing } });
      const response = await post(route, credentials);
      assert.equal(response.status, status, `${path} ${error.code}`);
      assert.deepEqual(await response.json(), { error: message });
      assert.doesNotMatch(JSON.stringify(route.logs), /reader@|raw /i);
    }
  }
  for (const path of ["api/auth/login", "api/auth/signup"]) {
    assert.deepEqual(await (await post(authRoute(path), "not json")).json(), { error: GENERIC });
  }
});

test("sign-up for an existing address is answered like a new one", async () => {
  const answer = async result => {
    const response = await post(authRoute("api/auth/signup", { auth: { signUp: async () => result } }), credentials);
    return [response.status, await response.json()];
  };
  const fresh = await answer({ data: { user: { id: "new" }, session: null }, error: null });
  for (const code of ["user_already_exists", "email_exists"]) {
    assert.deepEqual(await answer({ data: { user: null, session: null }, error: { code, status: 422 } }), fresh);
  }
});

test("password reset gives one answer whatever happens", async () => {
  const sent = [];
  const outcomes = [
    [{ email: " Reader@Example.com " }, async (...args) => { sent.push(args); return { error: null }; }],
    [{ email: "nobody@example.com" }, async () => ({ error: { code: "user_not_found", name: "AuthApiError", message: "nobody@example.com" } })],
    [{ email: "reader@example.com" }, async () => ({ error: { code: "over_email_send_rate_limit", name: "AuthApiError" } })],
    [{ email: "reader@example.com" }, async () => { throw new Error("reader@example.com"); }],
    [{}, async () => ({ error: null })],
    ["not json", async () => ({ error: null })],
  ];
  for (const [body, resetPasswordForEmail] of outcomes) {
    const route = authRoute("api/auth/reset-password", { auth: { resetPasswordForEmail } });
    const response = await post(route, body);
    assert.equal(response.status, 200);
    assert.deepEqual(await response.json(), { message: RESET_ANSWER });
    assert.doesNotMatch(JSON.stringify(route.logs), /@example/);
  }
  assert.equal(sent[0][0], "reader@example.com");
  assert.equal(sent[0][1].redirectTo, `${BASE_URL}/auth/confirm?next=/account/update-password`);
});

test("password reset and update stop at the rate limit", async () => {
  for (const [path, scope] of [["api/auth/reset-password", "auth-reset-password"], ["api/auth/update-password", "auth-update-password"]]) {
    const route = authRoute(path, { blocked: Response.json({ error: "Too many requests" }, { status: 429 }) });
    assert.equal((await post(route, credentials)).status, 429);
    assert.deepEqual(route.scopes, [scope]);
    assert.equal(route.clientCount(), 0);
  }
});

function updateRoute({ amr = [{ method: "recovery", timestamp: Date.now() / 1000 }], updateError = null } = {}) {
  const updates = [];
  const route = authRoute("api/auth/update-password", { auth: {
    getClaims: async () => ({ data: amr ? { claims: { amr } } : null, error: null }),
    updateUser: async attributes => { updates.push({ ...attributes }); return { error: updateError }; },
  } });
  return { route, updates };
}

test("a new password needs 8 characters and a matching confirmation", async () => {
  for (const [password, confirmation, error] of [
    ["short12", "short12", "Choose a stronger password with at least 8 characters."],
    ["long-enough", "different", "The passwords do not match."],
  ]) {
    const { route, updates } = updateRoute();
    const response = await post(route, { password, confirmation });
    assert.equal(response.status, 400);
    assert.deepEqual(await response.json(), { error });
    assert.equal(updates.length, 0);
  }

  const { route, updates } = updateRoute();
  assert.equal((await post(route, { password: "12345678", confirmation: "12345678" })).status, 200);
  assert.deepEqual(updates, [{ password: "12345678" }]);

  const failed = updateRoute({ updateError: { code: "unexpected_failure", name: "AuthApiError", message: "raw" } });
  assert.deepEqual(await (await post(failed.route, { password: "12345678", confirmation: "12345678" })).json(), { error: GENERIC });
});

test("a new password is accepted only from a recent recovery session", async () => {
  const now = Date.now() / 1000;
  for (const amr of [null, [{ method: "password", timestamp: now }], [{ method: "recovery", timestamp: now - 7200 }]]) {
    const { route, updates } = updateRoute({ amr });
    const response = await post(route, { password: "12345678", confirmation: "12345678" });
    assert.equal(response.status, 401);
    assert.equal(updates.length, 0);
  }
  assert.equal(recovery.isRecoveryClaims([{ method: "otp", timestamp: now }]), true);
});
