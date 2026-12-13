import { expect, type Page } from "@playwright/test";
import { createClient } from "@supabase/supabase-js";
import { randomUUID } from "node:crypto";
import path from "node:path";
import { readCaptures } from "./capture-server";
import { BACKEND_URL, CAPTURE_DIR, MAILPIT_URL, MANIFEST_DIR, SUPABASE_URL } from "./env";

// Loaded on demand: the identity tool is an ES module.
const identityTool = () => import("../../scripts/e2e-identity.mjs");

// Set by backend global setup and inherited by the test workers.
function fromSetup(name: "KICKER_E2E_RUN_ID" | "KICKER_E2E_SERVICE_ROLE_KEY") {
  const value = process.env[name];
  if (!value) throw new Error(`${name} is not set: backend global setup did not run.`);
  return value;
}

export function adminClient(serviceRoleKey = fromSetup("KICKER_E2E_SERVICE_ROLE_KEY")) {
  return createClient(SUPABASE_URL, serviceRoleKey, { auth: { persistSession: false, autoRefreshToken: false } });
}

/** `kicker-e2e+<run-id>@example.test`, with an optional suffix for a second identity. */
export function testIdentity(suffix?: string) {
  return `kicker-e2e+${fromSetup("KICKER_E2E_RUN_ID")}${suffix ? `-${suffix}` : ""}@example.test`;
}

export async function createConfirmedUser(email: string, password: string) {
  const { data, error } = await adminClient().auth.admin.createUser({ email, password, email_confirm: true });
  if (error) throw new Error(`Creating the test user failed: ${error.code ?? error.message}`);
  return data.user;
}

/** Creates a confirmed user and signs them in through the UI of the backend app. */
export async function signInNewReader(page: Page, email: string) {
  const password = randomUUID();
  const user = await createConfirmedUser(email, password);
  await signInThroughUi(page, email, password);
  return user;
}

export async function signInThroughUi(page: Page, email: string, password: string) {
  await page.goto(`${BACKEND_URL}/#public-auth-panel-login`);
  const panel = page.locator("#public-auth-panel");
  // The panel renders only after hydration, and focuses its first field.
  await expect(panel.getByLabel("Email address")).toBeFocused({ timeout: 30_000 });
  await panel.getByLabel("Email address").fill(email);
  await panel.getByLabel("Password").fill(password);
  await panel.getByLabel("Password").press("Enter");
  await expect(page).toHaveURL(`${BACKEND_URL}/`, { timeout: 30_000 });
}

/** Deletes everything one test identity created, through the identity tool. */
export async function removeIdentity(email: string, serviceRoleKey?: string) {
  const { cleanup, supabaseStore } = await identityTool();
  return cleanup(supabaseStore(adminClient(serviceRoleKey)), email, {
    apply: true,
    target: SUPABASE_URL,
    manifestPath: path.join(MANIFEST_DIR, `${Date.now()}-${email.split("@")[0]}.json`),
  });
}

export async function identityRecords(email: string) {
  const { inventory, supabaseStore } = await identityTool();
  return inventory(supabaseStore(adminClient()), email);
}

export async function removeIdentitiesWhere(
  serviceRoleKey: string,
  matches: (identity: { email: string; createdAt: string }) => boolean,
) {
  const { listTestIdentities, supabaseStore } = await identityTool();
  for (const identity of await listTestIdentities(supabaseStore(adminClient(serviceRoleKey)))) {
    if (matches(identity)) await removeIdentity(identity.email, serviceRoleKey);
  }
}

/** Newsletter emails the app sent to the capture server during this run. */
export function capturedEmails() {
  return readCaptures(CAPTURE_DIR);
}

type MailpitMessage = { ID: string; Subject: string; Created: string; To: { Address: string }[] };

async function mailpit<T>(route: string): Promise<T> {
  const response = await fetch(`${MAILPIT_URL}/api/v1${route}`);
  if (!response.ok) throw new Error(`Mailpit answered ${response.status}.`);
  return response.json() as Promise<T>;
}

/** Supabase Auth emails to one address, newest first, with their bodies. */
export async function mailpitMessages(address: string) {
  const { messages } = await mailpit<{ messages: MailpitMessage[] }>("/messages?limit=200");
  const matching = messages.filter((message) => message.To.some((to) => to.Address === address));
  return Promise.all(
    matching.map((message) => mailpit<MailpitMessage & { Text: string; HTML: string }>(`/message/${message.ID}`)),
  );
}
