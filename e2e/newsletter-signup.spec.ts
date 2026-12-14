import type { Page } from "@playwright/test";
import { NEWSLETTER_CADENCE_DESCRIPTION } from "../lib/newsletter-subscription-settings";
import { BACKEND_URL } from "./backend/env";
import { adminClient, removeIdentity, signInNewReader, testIdentity } from "./backend/helpers";
import { test as backendTest } from "./backend/test";
import { axeViolations, expect, test } from "./support/test";

async function seriousViolations(page: Page) {
  return (await axeViolations(page))
    .filter((violation) => violation.impact === "serious" || violation.impact === "critical")
    .map((violation) => ({ id: violation.id, targets: violation.nodes.slice(0, 5).map((node) => node.target.join(" ")) }));
}

/** Input made before hydration is lost, so wait for the page's scripts to settle. */
async function open(page: Page, path: string) {
  await page.goto(path);
  await page.waitForLoadState("networkidle");
}

for (const width of [390, 1440]) {
  test.describe(`signed out at ${width}px`, () => {
    test.use({ viewport: { width, height: 900 } });

    test("/newsletter offers an account instead of a form", async ({ page }) => {
      await page.goto("/newsletter");

      await expect(page.getByRole("link", { name: "Create a free account" })).toBeVisible();
      await expect(page.getByRole("link", { name: "Sign in", exact: true })).toBeVisible();
      await expect(page.locator("main")).toContainText(`received. ${NEWSLETTER_CADENCE_DESCRIPTION}`);
      await expect(page.locator("main form, main input, main select")).toHaveCount(0);
      expect(await seriousViolations(page)).toEqual([]);
    });

    for (const [action, heading] of [["Create a free account", "Create your account"], ["Sign in", "Welcome back"]]) {
      test(`"${action}" opens the auth panel`, async ({ page }) => {
        await page.goto("/newsletter");
        await page.getByRole("link", { name: action, exact: true }).click();

        await expect(page.locator("#public-auth-panel").getByRole("heading", { name: heading })).toBeVisible();
      });
    }
  });
}

backendTest.describe("signed in", () => {
  // Needs the local Supabase stack, which only playwright.all.config.ts starts.
  backendTest.skip(!process.env.KICKER_E2E_RUN_ID, "needs the local Supabase stack");
  backendTest.use({ baseURL: BACKEND_URL });

  let email = "";
  backendTest.afterEach(async () => {
    if (email) await removeIdentity(email);
    email = "";
  });

  async function storedSubscription() {
    const { data, error } = await adminClient()
      .from("newsletter_subscriptions")
      .select("frequency, custom_frequency, article_mode, email_format, is_active")
      .eq("email", email)
      .single();
    if (error) throw new Error(`Reading the subscription failed: ${error.message}`);
    return data;
  }

  backendTest("a legacy subscriber resubscribes and manages Daily or Weekly", async ({ page }) => {
    backendTest.setTimeout(180_000);
    email = testIdentity("legacy");
    const user = await signInNewReader(page, email);
    const { error } = await adminClient().from("newsletter_subscriptions").insert({
      user_id: user.id,
      email,
      frequency: "custom",
      article_mode: "personalized",
      email_format: "compact",
      is_active: false,
    });
    expect(error).toBeNull();

    await open(page, "/newsletter");
    await expect(page.getByLabel("Email", { exact: true })).toHaveValue(email);
    await expect(page.getByLabel("Email", { exact: true })).not.toBeEditable();
    await page.getByRole("button", { name: "Resubscribe" }).click();
    await expect(page.getByText("You have been resubscribed.")).toBeVisible({ timeout: 30_000 });
    expect(await storedSubscription()).toEqual({
      frequency: "daily",
      custom_frequency: null,
      article_mode: "personalized",
      email_format: "compact",
      is_active: true,
    });

    await open(page, "/account#newsletter");
    const settings = page.locator("#newsletter");
    const frequency = settings.getByLabel("Preferred frequency");
    await expect(frequency.locator("option")).toHaveText(["Daily", "Weekly"]);
    await expect(settings.getByLabel("Email", { exact: true })).toHaveValue(email);
    await expect(settings.getByLabel("Email", { exact: true })).not.toBeEditable();
    await expect(settings.getByText(/up to 40 stories.*latest headlines/)).toBeVisible();
    await expect(settings.getByRole("option", { name: "Recent stories not yet sent", exact: true })).toHaveCount(1);
    await expect(settings.getByText(/newsletters will send recent stories you have not been sent yet, up to 40 per email/)).toBeVisible();
    expect(await seriousViolations(page)).toEqual([]);

    await frequency.selectOption("weekly");
    await settings.getByRole("button", { name: "Save newsletter settings" }).click();
    await expect(settings.getByText("Newsletter settings updated.")).toBeVisible({ timeout: 30_000 });
    expect((await storedSubscription()).frequency).toBe("weekly");
  });

  backendTest("a failed save is announced, on a phone-sized form", async ({ page }) => {
    backendTest.setTimeout(180_000);
    await page.setViewportSize({ width: 390, height: 844 });
    email = testIdentity("failed-save");
    await signInNewReader(page, email);
    await page.route("**/api/newsletter/subscribe", (route) =>
      route.fulfill({ status: 500, json: { error: "Unable to save your newsletter sign-up right now." } }),
    );

    await open(page, "/newsletter");
    const frequency = page.getByLabel("Frequency");
    await expect(frequency.locator("option")).toHaveText(["Daily", "Weekly"]);
    for (const field of [page.getByLabel("Email", { exact: true }), frequency, page.getByLabel("Newsletter order")]) {
      await expect(field).toHaveCSS("font-size", "16px");
    }
    await page.getByRole("button", { name: "Join newsletter" }).click();

    await expect(page.locator('[aria-live="polite"]').filter({ hasText: "Error: Unable to save" })).toBeVisible();
    expect(await seriousViolations(page)).toEqual([]);
  });
});
