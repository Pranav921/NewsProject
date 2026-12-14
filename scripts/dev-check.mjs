// `npm run dev:check`: proves sign-up, confirmation, sign-in, password reset and
// newsletter capture against the local stack. It prints no keys, passwords or
// emailed links, so the server's output (which logs request URLs) is discarded.
import { randomBytes } from "node:crypto";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { startApp, stopApp } from "../e2e/backend/app-server.ts";
import { forwardToMailpit, readCaptures, startCaptureServer } from "../e2e/backend/capture-server.ts";
import { writeCurrentNewsFixture } from "../e2e/backend/current-news-fixture.ts";
import { localServerEnv, MAILPIT_URL, SUPABASE_URL } from "../e2e/backend/env.ts";
import { assertIsolatedEnv } from "../e2e/support/guard.ts";
import { assertPortFree } from "./dev-local.mjs";
import { supabaseStore } from "./e2e-identity.mjs";
import { removeLocalAccount } from "./local-accounts.mjs";
import { adminClient, LOCAL_ACCOUNT_PREFIX, localTarget } from "./local-stack.mjs";

const PORTS = Array.from({ length: 10 }, (_, index) => 3390 + index);
// Its own folders, so it can run beside `npm run dev` and the browser tests.
const DIST_DIR = ".next/dev-check";
const CAPTURE_DIR = path.resolve(".next/dev-check-captures");
const NEWS_FILE = path.resolve(".next/dev-check-news.json");
const MANIFEST_DIR = path.resolve(".next/dev-check-manifests");

/** A failure whose message is safe to print. */
export class CheckFailed extends Error {}

// Other errors can quote a URL or a value, so only their type is printed.
const reason = (error) => (error instanceof CheckFailed ? error.message : (error?.name ?? "Error"));

function expect(condition, message) {
  if (!condition) throw new CheckFailed(message);
}

/**
 * Runs the steps in order, stopping at the first failure, then always runs every
 * cleanup action. Prints one line per step and returns whether all passed.
 */
export async function runCheck({ steps, cleanup, log = console.log }) {
  let passed = true;
  for (const [index, [name, action]] of steps.entries()) {
    const label = `${index + 1}. ${name}`;
    if (!passed) {
      log(`FAIL ${label} (not run: an earlier step failed)`);
      continue;
    }
    try {
      await action();
      log(`PASS ${label}`);
    } catch (error) {
      passed = false;
      log(`FAIL ${label}: ${reason(error)}`);
    }
  }

  const problems = [];
  for (const [name, action] of cleanup) {
    try {
      await action();
    } catch (error) {
      problems.push(`${name}: ${reason(error)}`);
    }
  }
  const label = `${steps.length + 1}. ${cleanup.map(([name]) => name).join(", ")}`;
  log(problems.length ? `FAIL ${label} (${problems.join("; ")})` : `PASS ${label}`);
  return passed && !problems.length;
}

async function freePort() {
  for (const port of PORTS) {
    try {
      await assertPortFree(port);
      return port;
    } catch {
      // Taken: try the next one.
    }
  }
  throw new CheckFailed(`No free port from ${PORTS[0]} to ${PORTS.at(-1)}.`);
}

/** Requests to the app, keeping its cookies as a browser would. */
function browserSession(origin) {
  const cookies = new Map();
  return async function request(route, body, headers = {}) {
    // A URLSearchParams body is sent as a form post; anything else as JSON.
    const form = body instanceof URLSearchParams;
    const response = await fetch(new URL(route, origin), {
      method: body ? "POST" : "GET",
      redirect: "manual",
      signal: AbortSignal.timeout(120_000),
      headers: {
        ...(body && !form && { "Content-Type": "application/json" }),
        ...(cookies.size && { Cookie: [...cookies].map((pair) => pair.join("=")).join("; ") }),
        ...headers,
      },
      body: form ? body : body && JSON.stringify(body),
    });
    for (const cookie of response.headers.getSetCookie()) {
      const [pair] = cookie.split(";");
      const at = pair.indexOf("=");
      const name = pair.slice(0, at);
      const value = pair.slice(at + 1);
      if (value) cookies.set(name, value);
      else cookies.delete(name);
    }
    return response;
  };
}

async function mailpit(route) {
  const response = await fetch(`${MAILPIT_URL}/api/v1${route}`, { signal: AbortSignal.timeout(10_000) });
  expect(response.ok, `Mailpit answered ${response.status}.`);
  return response.json();
}

async function messagesTo(address) {
  const { messages } = await mailpit("/messages?limit=200");
  return messages.filter((message) => message.To.some((to) => to.Address === address));
}

/** The Supabase Auth link of one type, emailed to the address. */
async function emailedLink(address, type) {
  const deadline = Date.now() + 30_000;
  while (Date.now() < deadline) {
    for (const { ID } of await messagesTo(address)) {
      const { HTML } = await mailpit(`/message/${ID}`);
      const link = HTML.match(/href="([^"]*\/auth\/v1\/verify[^"]*)"/)?.[1].replaceAll("&amp;", "&");
      if (link?.includes(`type=${type}`)) {
        expect(new URL(link).origin === SUPABASE_URL, "The emailed link does not point at the local stack.");
        return link;
      }
    }
    await new Promise((resolve) => setTimeout(resolve, 500));
  }
  throw new CheckFailed(`No ${type} email arrived in Mailpit.`);
}

/** Follows an emailed link through the app, and returns where the reader lands. */
async function followLink(session, origin, link) {
  const verified = await fetch(link, { redirect: "manual", signal: AbortSignal.timeout(30_000) });
  const callback = verified.headers.get("location") ?? "";
  expect(callback.startsWith(`${origin}/auth/confirm`), "The emailed link did not return to the app.");
  // Opening the link changes nothing; this is the POST its button submits.
  const confirmed = await session("/auth/confirm/verify", new URL(callback).searchParams, { Origin: origin });
  const landing = new URL(confirmed.headers.get("location") ?? "/", origin);
  expect(landing.searchParams.get("auth") === "confirmed", "The app did not accept the emailed link.");
  return landing;
}

async function check() {
  // Before anything else.
  const target = localTarget();
  const email = `${LOCAL_ACCOUNT_PREFIX}devcheck-${randomBytes(6).toString("hex")}@example.com`;
  const password = randomBytes(18).toString("base64url");
  const newPassword = randomBytes(18).toString("base64url");

  let origin = "";
  let env;
  let capture;
  let app;
  let session;

  async function startServer() {
    const port = await freePort();
    origin = `http://127.0.0.1:${port}`;
    writeCurrentNewsFixture(NEWS_FILE);
    capture = await startCaptureServer({
      dir: CAPTURE_DIR,
      port: 0,
      forward: (message) => forwardToMailpit(message, MAILPIT_URL),
    });
    env = localServerEnv({
      origin,
      distDir: DIST_DIR,
      fixturePath: NEWS_FILE,
      captureUrl: capture.url,
      stack: target.stack,
    });
    assertIsolatedEnv({ ...process.env, ...env });
    try {
      await startApp(origin, env, { stderr: "ignore", onSpawn: (child) => (app = child) });
    } catch {
      throw new CheckFailed("The app server did not start.");
    }
  }

  async function post(route, body) {
    const response = await session(route, body);
    expect(response.ok, `${route} answered ${response.status}.`);
    return response.json();
  }

  async function signIn(secret) {
    session = browserSession(origin);
    await post("/api/auth/login", { email, password: secret });
  }

  const steps = [
    [
      "sign up through the app",
      async () => {
        await startServer();
        session = browserSession(origin);
        const answer = await post("/api/auth/signup", { email, password });
        expect(answer.confirmationRequired === true, "Sign-up did not ask for email confirmation.");
      },
    ],
    [
      "confirm from the email in Mailpit",
      async () => {
        await followLink(session, origin, await emailedLink(email, "signup"));
      },
    ],
    ["sign in", () => signIn(password)],
    [
      "reset the password from the emailed link and sign in with it",
      async () => {
        session = browserSession(origin);
        await post("/api/auth/reset-password", { email });
        const landing = await followLink(session, origin, await emailedLink(email, "recovery"));
        expect(landing.pathname === "/account/update-password", "The reset link did not open the new password page.");
        await post("/api/auth/update-password", { password: newPassword, confirmation: newPassword });
        await signIn(newPassword);
      },
    ],
    [
      "subscribe and receive a captured newsletter",
      async () => {
        await post("/api/newsletter/subscribe", { frequency: "daily" });
        const response = await session(`/api/send-newsletter?email=${encodeURIComponent(email)}`, undefined, {
          Authorization: `Bearer ${env.CRON_SECRET}`,
        });
        expect(response.ok, `The send route answered ${response.status}.`);
        const { sent } = await response.json();
        expect(sent === 1, "The send did not report one email sent.");
        const captured = readCaptures(CAPTURE_DIR).find(({ body }) => [body.to].flat().includes(email));
        expect(captured, "The newsletter was not captured.");
        const inbox = await messagesTo(email);
        expect(
          inbox.some((message) => message.Subject === captured.body.subject),
          "The newsletter did not arrive in Mailpit.",
        );
      },
    ],
  ];

  // Ctrl+C fails the current step, so the cleanup below still runs.
  const interrupted = new Promise((_, reject) => {
    for (const signal of ["SIGINT", "SIGTERM"]) process.on(signal, () => reject(new CheckFailed("Interrupted.")));
  });
  interrupted.catch(() => {});

  return runCheck({
    steps: steps.map(([name, action]) => [name, () => Promise.race([action(), interrupted])]),
    cleanup: [
      [
        "delete the identity",
        () =>
          removeLocalAccount(supabaseStore(adminClient(target)), email, {
            manifestPath: path.join(MANIFEST_DIR, `${Date.now()}-${email.split("@")[0]}.json`),
          }),
      ],
      [
        "stop the server",
        async () => {
          try {
            if (app) stopApp(app);
          } finally {
            await capture?.close();
          }
        },
      ],
    ],
  });
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  check().then(
    (passed) => process.exit(passed ? 0 : 1),
    // Only the setup checks can reject here, and their messages hold no values.
    (error) => {
      console.error(error.message);
      process.exit(1);
    },
  );
}
