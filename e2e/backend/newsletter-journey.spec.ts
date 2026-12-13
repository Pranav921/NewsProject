import type { Page } from "@playwright/test";
import { randomUUID } from "node:crypto";
import { mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { webServerEnv } from "../support/env";
import { BACKEND_URL } from "./env";
import {
  adminClient,
  capturedEmails,
  createConfirmedUser,
  identityRecords,
  removeIdentity,
  signInThroughUi,
  testIdentity,
} from "./helpers";
import { expect, test } from "./test";

// See docs/readiness/NEWSLETTER_VERIFICATION.md.

const EVIDENCE_DIR = "ui-evidence/newsletter-journey";
const MANIFEST = "ui-evidence/manifest.json";
const STORY_PREFIX = "http://127.0.0.1:9/story/";
const HOMEPAGE = `${BACKEND_URL}/`;

/** HTML to screenshot for a step that has no app page of its own. */
type Shot = { html: string } | void;

const escapeHtml = (value: string) => value.replaceAll("&", "&amp;").replaceAll("<", "&lt;");

function card(title: string, observed: Record<string, unknown>) {
  return { html: `<h1>${escapeHtml(title)}</h1><pre>${escapeHtml(JSON.stringify(observed, null, 2))}</pre>` };
}

async function screenshot(page: Page, file: string, shot: Shot) {
  const options = { path: file, fullPage: true, animations: "disabled", style: "nextjs-portal { display: none; }" } as const;
  if (!shot) return page.screenshot(options);

  const evidence = await page.context().newPage();
  // Rendering the email must not count as the reader opening it.
  await evidence.route("**/api/newsletter/open**", (route) => route.abort());
  await evidence.setContent(shot.html);
  await evidence.screenshot(options);
  await evidence.close();
}

function writeManifest(captures: object[]) {
  let others: { file: string }[] = [];
  try {
    others = (JSON.parse(readFileSync(MANIFEST, "utf8")) as { captures: { file: string }[] }).captures;
  } catch {
    // No manifest yet: this spec ran on its own.
  }
  const kept = others.filter((capture) => !capture.file.startsWith(`${EVIDENCE_DIR}/`));
  writeFileSync(MANIFEST, `${JSON.stringify({ captures: [...kept, ...captures] }, null, 2)}\n`);
}

async function subscriptionRow(email: string) {
  const { data, error } = await adminClient().from("newsletter_subscriptions").select("*").eq("email", email).single();
  if (error) throw new Error(`Reading the subscription failed: ${error.code}`);
  return data;
}

async function clickRows(sendLogId: string) {
  const { data, error } = await adminClient()
    .from("email_click_events")
    .select("article_link, email")
    .eq("send_log_id", sendLogId);
  if (error) throw new Error(`Reading the clicks failed: ${error.code}`);
  return data;
}

/** The account page's newsletter section, hydrated: input made earlier is lost. */
async function openAccountSettings(page: Page) {
  await page.goto("/account#newsletter");
  await page.waitForLoadState("networkidle");
  return page.locator("#newsletter");
}

async function saveAccountSettings(page: Page) {
  const settings = page.locator("#newsletter");
  await settings.getByRole("button", { name: "Save newsletter settings" }).click();
  await expect(settings.getByText("Newsletter settings updated.")).toBeVisible({ timeout: 30_000 });
}

test("a reader subscribes, reads, leaves, returns and is removed", async ({ page }) => {
  // The dev server compiles each route on first use.
  test.setTimeout(420_000);
  const email = testIdentity("journey");
  const password = randomUUID();
  const captures: object[] = [];

  rmSync(EVIDENCE_DIR, { recursive: true, force: true });
  mkdirSync(EVIDENCE_DIR, { recursive: true });

  async function step(state: string, action: string, run: () => Promise<Shot>) {
    await test.step(action, async () => {
      const startedAt = Date.now();
      const shot = await run();
      const durationMs = Date.now() - startedAt;
      const file = `${EVIDENCE_DIR}/${state}.png`;
      await screenshot(page, file, shot);
      captures.push({
        file,
        state: `newsletter-journey-${state}`,
        label: action,
        journey: "newsletter",
        action,
        viewport: "1440x900",
        measurements: { durationMs },
      });
    });
  }

  function send() {
    return page.request.get(`/api/send-newsletter?email=${encodeURIComponent(email)}`, {
      headers: { Authorization: `Bearer ${webServerEnv.CRON_SECRET}` },
      timeout: 120_000,
    });
  }

  let sendLogId = "";
  let trackedLink = "";
  let destination = "";
  let unsubscribeUrl = "";

  try {
    await step("01-create-user", "Create a confirmed user through the local admin API", async () => {
      const user = await createConfirmedUser(email, password);
      expect(user.email_confirmed_at).toBeTruthy();
      return card("Confirmed user created", { email });
    });

    await step("02-sign-in", "Sign in through the UI", async () => {
      await signInThroughUi(page, email, password);
      await expect(page.getByRole("link", { name: "Account settings" }).filter({ visible: true })).toBeVisible();
    });

    await step("03-subscribe", "Subscribe Weekly on /newsletter, then choose the list (compact) format", async () => {
      await page.goto("/newsletter");
      await page.waitForLoadState("networkidle");
      await page.getByLabel("Frequency").selectOption("weekly");
      await page.getByRole("button", { name: "Join newsletter" }).click();
      await expect(page.getByRole("heading", { name: "You are subscribed to the Kicker News newsletter." })).toBeVisible({
        timeout: 30_000,
      });

      // /newsletter has no format control.
      const settings = await openAccountSettings(page);
      await settings.getByLabel("Email format").selectOption("compact");
      await saveAccountSettings(page);
    });

    await step("04-persisted", "Reload and confirm the preferences persisted", async () => {
      await page.goto("/newsletter");
      await page.reload();
      await expect(page.getByRole("heading", { name: "You are subscribed to the Kicker News newsletter." })).toBeVisible();
      const settings = await openAccountSettings(page);
      await page.reload();
      await expect(settings.getByLabel("Receive newsletter emails")).toBeChecked();
      await expect(settings.getByLabel("Preferred frequency")).toHaveValue("weekly");
      await expect(settings.getByLabel("Email format")).toHaveValue("compact");
      expect(await subscriptionRow(email)).toMatchObject({ frequency: "weekly", email_format: "compact", is_active: true });
    });

    await step("05-send", "Trigger the send and inspect the one captured email", async () => {
      const before = capturedEmails().length;
      const response = await send();
      expect(response.status()).toBe(200);
      expect(await response.json()).toMatchObject({ attempted: 1, sent: 1, failed: 0, partial: 0 });

      const sent = capturedEmails().slice(before);
      expect(sent).toHaveLength(1);
      const [{ headers, body, receivedAt }] = sent;
      const html = String(body.html);
      // Evidence first, so a failed assertion below still leaves the email to read.
      writeFileSync(`${EVIDENCE_DIR}/email.html`, html);
      writeFileSync(
        `${EVIDENCE_DIR}/request.json`,
        `${JSON.stringify(
          {
            receivedAt,
            headers: { ...headers, authorization: "[redacted]" },
            from: body.from,
            to: body.to,
            subject: body.subject,
            emailHeaders: body.headers,
          },
          null,
          2,
        )}\n`,
      );

      expect(body.to).toEqual([email]);
      expect(body.cc).toBeUndefined();
      expect(body.bcc).toBeUndefined();

      const links = [...html.matchAll(/href="([^"]+)"/g)].map((match) => match[1].replaceAll("&amp;", "&"));
      const storyLinks = links.filter(
        (link) =>
          link.startsWith(`${BACKEND_URL}/api/newsletter/click?`) &&
          new URL(link).searchParams.get("url")!.startsWith(STORY_PREFIX),
      );
      expect(storyLinks.length).toBeGreaterThan(0);
      expect(storyLinks.length).toBeLessThanOrEqual(40);
      expect(body.subject).toBe(
        `Kicker News: this week's ${storyLinks.length} ${storyLinks.length === 1 ? "story" : "stories"}`,
      );
      // Only the grid format has these buttons.
      expect(html).not.toContain(">Read more<");

      const emailHeaders = body.headers as Record<string, string>;
      expect(emailHeaders["List-Unsubscribe-Post"]).toBe("List-Unsubscribe=One-Click");
      expect(emailHeaders["List-Unsubscribe"]).toMatch(/^<.+\/api\/unsubscribe\?token=.+>$/);
      unsubscribeUrl = emailHeaders["List-Unsubscribe"].slice(1, -1);
      expect(Buffer.byteLength(html, "utf8")).toBeLessThan(100_000);
      expect(links).toContain(unsubscribeUrl);

      trackedLink = storyLinks[0];
      const params = new URL(trackedLink).searchParams;
      sendLogId = params.get("sendLogId")!;
      destination = params.get("url")!;
      return { html };
    });

    await step("06-tracked-link", "Open a tracked article link", async () => {
      expect(await clickRows(sendLogId)).toEqual([]);
      // Not followed: the fixture's article addresses lead nowhere.
      const response = await page.request.get(trackedLink, { maxRedirects: 0 });
      expect(response.status()).toBe(302);
      expect(response.headers().location).toBe(destination);
      const rows = await clickRows(sendLogId);
      expect(rows).toEqual([{ article_link: destination, email }]);
      return card("Tracked link", { status: response.status(), location: destination, clickRows: rows.length });
    });

    await step("07-tampered-link", "Open a tracked link changed to a foreign URL", async () => {
      const tampered = new URL(trackedLink);
      tampered.searchParams.set("url", "https://foreign.example.test/story");
      const response = await page.request.get(tampered.href, { maxRedirects: 0 });
      expect(response.status()).toBe(302);
      expect(response.headers().location).toBe(HOMEPAGE);
      await page.goto(tampered.href);
      await expect(page).toHaveURL(HOMEPAGE);
      expect(await clickRows(sendLogId)).toHaveLength(1);
    });

    await step("08-second-send", "Trigger a second send the same day", async () => {
      const before = capturedEmails().length;
      const response = await send();
      expect(response.status()).toBe(200);
      const summary = await response.json();
      expect(summary).toMatchObject({ attempted: 0, sent: 0, skipped: 1 });
      expect(capturedEmails()).toHaveLength(before);
      return card("Second send", summary);
    });

    await step("09-change-to-daily", "Change to Daily in account settings", async () => {
      const settings = await openAccountSettings(page);
      await settings.getByLabel("Preferred frequency").selectOption("daily");
      await saveAccountSettings(page);
      await page.reload();
      await expect(settings.getByLabel("Preferred frequency")).toHaveValue("daily");
      expect(await subscriptionRow(email)).toMatchObject({ frequency: "daily", email_format: "compact", is_active: true });
    });

    await step("10a-unsubscribe-page", "Open the unsubscribe link", async () => {
      const before = await subscriptionRow(email);
      await page.goto(unsubscribeUrl);
      await expect(page.getByRole("heading", { name: "Unsubscribe from Kicker News emails?" })).toBeVisible();
      expect(await subscriptionRow(email)).toEqual(before);
    });

    await step("10b-unsubscribed", "Confirm the unsubscribe", async () => {
      await page.getByRole("button", { name: "Unsubscribe", exact: true }).click();
      await expect(page.getByRole("heading", { name: "You have been unsubscribed" })).toBeVisible({ timeout: 30_000 });
      expect((await subscriptionRow(email)).is_active).toBe(false);

      // `next dev` may redirect to "localhost", where the browser blocks the styles.
      const result = new URL(page.url());
      await page.goto(`${BACKEND_URL}${result.pathname}${result.search}`);
    });

    await step("11-resubscribe", "Resubscribe and check the format is still compact", async () => {
      await page.goto(`${BACKEND_URL}/newsletter`);
      await page.waitForLoadState("networkidle");
      await page.getByRole("button", { name: "Resubscribe" }).click();
      await expect(page.getByText("You have been resubscribed.")).toBeVisible({ timeout: 30_000 });
      expect(await subscriptionRow(email)).toMatchObject({ frequency: "daily", email_format: "compact", is_active: true });
      const settings = await openAccountSettings(page);
      await expect(settings.getByLabel("Email format")).toHaveValue("compact");
    });

    await step("12-cleanup", "Run the identity cleanup", async () => {
      await removeIdentity(email);
      const left = await identityRecords(email);
      expect(left.userIds).toEqual([]);
      expect(Object.values(left.tables).flat()).toEqual([]);
      // The inventory cannot reach rows through a send log that is already gone.
      expect(await clickRows(sendLogId)).toEqual([]);
      return card("Rows left for the identity", { userIds: left.userIds, tables: left.tables });
    });
  } finally {
    writeManifest(captures);
    await removeIdentity(email);
  }
});
