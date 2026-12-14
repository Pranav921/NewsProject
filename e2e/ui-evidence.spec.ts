import type { Page } from "@playwright/test";
import { mkdir, writeFile } from "node:fs/promises";
import { WRONG_CREDENTIALS_MESSAGE } from "../lib/auth-messages";
import { BACKEND_URL } from "./backend/env";
import { removeIdentity, signInNewReader, testIdentity } from "./backend/helpers";
import { isolateBackend } from "./backend/test";
import { openWithPendingStories, showPendingStories, updatePill } from "./support/new-updates";
import { axeViolations, expect, fixture, isolate, openHome, showNonBreakingLead, test, undersizedTargets } from "./support/test";

type Capture = {
  state: string;
  label: string;
  width: number;
  height: number;
  journey: string;
  action: string;
  /** Defaults to true. False shows what the reader sees after the focus scroll. */
  fullPage?: boolean;
  /** Opens as a new signed-in reader, against the local Supabase stack. */
  signedIn?: boolean;
  open: (page: Page) => Promise<void | Record<string, unknown>>;
};

const CAPTURES: Capture[] = [
  { state: "home-desktop", label: "Homepage, desktop", width: 1440, height: 900, journey: "browse", action: "Open /", open: openHome },
  { state: "home-tablet", label: "Homepage, tablet", width: 820, height: 1180, journey: "browse", action: "Open /", open: openHome },
  { state: "home-mobile", label: "Homepage, phone", width: 390, height: 844, journey: "browse", action: "Open /", open: openHome },
  {
    state: "not-found-mobile",
    label: "404 page, phone",
    width: 390,
    height: 844,
    journey: "errors",
    action: "Open an unknown address",
    open: async (page) => {
      await page.goto("/no-such-page");
      await expect(page.getByRole("heading", { name: "Page not found" })).toBeVisible();
    },
  },
  {
    state: "card-touch-targets-mobile",
    label: "First two cards with hit areas outlined, phone",
    width: 390,
    height: 844,
    journey: "accessibility",
    action: "Open /, outline the 44px hit areas",
    fullPage: false,
    open: async (page) => {
      await openHome(page);
      const cards = page.locator("article").filter({ visible: true });
      const result = await undersizedTargets(page, [cards.nth(0), cards.nth(1)]);
      await page.addStyleTag({ content: ".hit-target::after { outline: 1px dashed #ad0068; }" });
      await cards.nth(0).evaluate((element) => element.scrollIntoView({ block: "start", behavior: "instant" }));
      return result;
    },
  },
  {
    state: "lead-tablet",
    label: "Lead story, tablet",
    width: 820,
    height: 1180,
    journey: "browse",
    action: "Open /, check what a tap on the lead headline would hit, then Tab to it",
    fullPage: false,
    open: async (page) => {
      await openHome(page);
      // A screenshot cannot show what is clickable, so record what a tap on the headline would hit.
      const headline = page.locator("article").filter({ visible: true }).first().getByRole("link", { name: /^Open article:/ });
      const leadHeadlineHitsLink = await headline.evaluate((element) => {
        const { left, top, width, height } = element.getBoundingClientRect();
        return element.contains(document.elementFromPoint(left + width / 2, top + height / 2));
      });
      const focused = () => headline.evaluate((element) => element === document.activeElement);
      for (let tab = 0; tab < 60 && !(await focused()); tab++) await page.keyboard.press("Tab");
      await expect(headline).toBeFocused();
      return { leadHeadlineHitsLink };
    },
  },
  {
    state: "saved-open-mobile",
    label: "Saved stories open with two saved stories, phone",
    width: 390,
    height: 844,
    journey: "saving",
    action: "Save two stories, then tap Saved",
    signedIn: true,
    open: async (page) => {
      const cards = page.locator("article").filter({ visible: true });
      for (const index of [1, 2]) {
        await cards.nth(index).getByRole("button", { name: /^Save article:/ }).click();
      }
      await savedControl(page).click();
      await expect(cards).toHaveCount(2);
    },
  },
  {
    state: "saved-control-tablet",
    label: "Feed header with the Saved control, tablet",
    width: 768,
    height: 1024,
    journey: "saving",
    action: "Open the signed-in feed",
    fullPage: false,
    signedIn: true,
    open: async (page) => {
      await expect(savedControl(page)).toBeInViewport();
    },
  },
  {
    state: "share-menu-open-mobile",
    label: "Share menu on a card, phone",
    width: 390,
    height: 844,
    journey: "sharing",
    action: "Tap Share on the second story",
    fullPage: false,
    open: async (page) => {
      await openHome(page);
      await page.locator("article").filter({ visible: true }).nth(1).getByRole("button", { name: /^Share:/ }).click();
      await expect(page.getByRole("menu", { name: "Share options" })).toBeInViewport();
    },
  },
  {
    state: "lead-share-tray-tablet",
    label: "Lead share tray, tablet",
    width: 820,
    height: 1180,
    journey: "sharing",
    action: "Tap Share on the lead story",
    fullPage: false,
    open: async (page) => {
      await openHome(page);
      await page.locator("article").filter({ visible: true }).first().getByRole("button", { name: /^Share:/ }).click();
      await expect(page.getByRole("menu", { name: "Share options" })).toBeInViewport({ ratio: 1 });
    },
  },
  {
    state: "signin-to-save-mobile",
    label: "Sign-in prompt after a signed-out Save tap, phone",
    width: 390,
    height: 844,
    journey: "saving",
    action: "Tap Sign in to save on the fifth story",
    fullPage: false,
    open: async (page) => {
      await openHome(page);
      await page.locator("article").filter({ visible: true }).nth(4).getByRole("button", { name: /^Sign in to save/ }).click();
      await expect(page.getByText("Sign in to save articles.")).toBeInViewport();
    },
  },
  {
    state: "filters-active-mobile",
    label: "Category filter applied, phone",
    width: 390,
    height: 844,
    journey: "browse",
    action: "Choose the Technology category",
    open: async (page) => {
      await openHome(page);
      await page.getByLabel("Filter by category").selectOption("technology");
      const matches = fixture.articles.filter((article) => article.category === "technology").length;
      // The feed shows one page of 30 cards at a time.
      await expect(page.locator("article").filter({ visible: true })).toHaveCount(Math.min(matches, 30));
    },
  },
  { state: "newsletter-signed-out-mobile", label: "Newsletter page signed out, phone", width: 390, height: 844, journey: "newsletter", action: "Open /newsletter", open: openSignedOutNewsletter },
  { state: "newsletter-signed-out-desktop", label: "Newsletter page signed out, desktop", width: 1440, height: 900, journey: "newsletter", action: "Open /newsletter", open: openSignedOutNewsletter },
  {
    state: "newsletter-form-error-mobile",
    label: "Signed-in newsletter form after a failed save, phone",
    width: 390,
    height: 844,
    journey: "newsletter",
    action: "Tap Join newsletter; the save response is stubbed as a failure",
    signedIn: true,
    open: async (page) => {
      await page.route("**/api/newsletter/subscribe", (route) =>
        route.fulfill({ status: 500, json: { error: "Unable to save your newsletter sign-up right now." } }),
      );
      await page.goto("/newsletter");
      await page.waitForLoadState("networkidle");
      await page.getByRole("button", { name: "Join newsletter" }).click();
      await expect(page.getByText("Unable to save your newsletter sign-up right now.")).toBeVisible();
    },
  },
  {
    state: "account-newsletter-desktop",
    label: "Account newsletter settings, desktop",
    width: 1440,
    height: 900,
    journey: "newsletter",
    action: "Open /account and turn on newsletter emails",
    signedIn: true,
    open: async (page) => {
      await page.goto("/account#newsletter");
      // Input made before hydration is lost.
      await page.waitForLoadState("networkidle");
      const settings = page.locator("#newsletter");
      await settings.getByLabel("Receive newsletter emails").check();
      await expect(settings.getByLabel("Preferred frequency")).toBeEnabled();
      const articleMode = settings.locator("select").filter({ has: page.locator('option[value="all_missed"]') });
      return {
        frequencyOptions: await settings.getByLabel("Preferred frequency").locator("option").allTextContents(),
        articleModeOptions: await articleMode.locator("option").allTextContents(),
        // The line under the select.
        articleModeDescription: await articleMode.locator("xpath=following-sibling::p[1]").textContent(),
      };
    },
  },
  {
    state: "lead-nonbreaking-mobile",
    label: "Lead story that is not breaking, phone",
    width: 390,
    height: 844,
    journey: "browse",
    action: "Choose the Education category, which has no breaking story",
    fullPage: false,
    open: async (page) => {
      await openHome(page);
      const lead = await showNonBreakingLead(page);
      const link = lead.getByRole("link", { name: /^Read original article:/ }).filter({ visible: true });
      return { readArticleHeight: (await link.boundingBox())!.height };
    },
  },
  {
    state: "more-stories-revealed-mobile",
    label: "Right after Show more stories, phone",
    width: 390,
    height: 844,
    journey: "browse",
    action: "Tap Show more stories, then scroll to the first revealed card",
    fullPage: false,
    open: async (page) => {
      await openHome(page);
      const cards = page.locator("article").filter({ visible: true });
      await page.getByRole("button", { name: "Show more stories" }).click();
      await expect(cards).toHaveCount(60);
      await cards.nth(30).evaluate((element) => element.scrollIntoView({ block: "center", behavior: "instant" }));
      return {
        earlierCardsEntering: await cards.evaluateAll((elements) => elements.slice(0, 30).filter((element) => element.classList.contains("fade-up")).length),
      };
    },
  },
  {
    state: "pill-visible-desktop",
    label: "New updates pill, desktop",
    width: 1440,
    height: 900,
    journey: "new-updates",
    action: "Let a poll find 3 new stories",
    fullPage: false,
    open: (page) => openWithPendingStories(page),
  },
  {
    state: "pill-clicked-desktop",
    label: "After using the pill, desktop",
    width: 1440,
    height: 900,
    journey: "new-updates",
    action: "Click the 3 new updates pill",
    fullPage: false,
    open: async (page) => {
      await openWithPendingStories(page);
      await showPendingStories(page);
    },
  },
  {
    state: "pill-clicked-filtered-mobile",
    label: "After using the pill with a category filter, phone",
    width: 390,
    height: 844,
    journey: "new-updates",
    action: "Choose Technology, then tap the pill",
    fullPage: false,
    open: async (page) => {
      await openWithPendingStories(page, "technology");
      await showPendingStories(page);
    },
  },
  {
    state: "pill-visible-mobile",
    label: "New updates pill, phone",
    width: 390,
    height: 844,
    journey: "new-updates",
    action: "Let a poll find 3 new stories",
    fullPage: false,
    open: async (page) => {
      await openWithPendingStories(page);
      // Polled because the pill scales in.
      const height = async () => (await updatePill(page).boundingBox())!.height;
      await expect.poll(height).toBeGreaterThanOrEqual(44);
      return { pillHeight: await height() };
    },
  },
  {
    state: "auth-panel-signin-mobile",
    label: "Sign-in panel as opened, phone",
    width: 390,
    height: 844,
    journey: "auth",
    action: "Open /#public-auth-panel-login",
    fullPage: false,
    open: async (page) => {
      await openSignIn(page);
      await expect(page.getByRole("button", { name: "Forgot password?" })).toBeInViewport();
      return { emailFieldFocused: true, ...(await authPanelViolations(page)) };
    },
  },
  {
    state: "auth-panel-error-desktop",
    label: "Sign-in panel after wrong credentials, desktop",
    width: 1440,
    height: 900,
    journey: "auth",
    action: "Submit with Enter; the login response is stubbed as wrong credentials",
    fullPage: false,
    open: async (page) => {
      await page.route("**/api/auth/login", (route) =>
        route.fulfill({ status: 400, json: { error: WRONG_CREDENTIALS_MESSAGE } }),
      );
      await openSignIn(page);
      const panel = page.locator("#public-auth-panel");
      await panel.getByLabel("Email address").fill("reader@example.test");
      await panel.getByLabel("Password").fill("not-the-password");
      await panel.getByLabel("Password").press("Enter");
      await expect(page.getByText(WRONG_CREDENTIALS_MESSAGE)).toBeVisible();
      return authPanelViolations(page);
    },
  },
  {
    state: "auth-confirm-mobile",
    label: "Emailed sign-up link before confirming, phone",
    width: 390,
    height: 844,
    journey: "auth",
    action: "Open a signup-type /auth/confirm link",
    open: (page) => openEmailLink(page, "signup", "Confirm your email"),
  },
  {
    state: "auth-confirm-recovery-desktop",
    label: "Emailed password reset link before continuing, desktop",
    width: 1440,
    height: 900,
    journey: "auth",
    action: "Open a recovery-type /auth/confirm link",
    open: (page) => openEmailLink(page, "recovery", "Continue to reset your password"),
  },
  ...[
    { state: "lead-read-article-mobile", width: 390, height: 844 },
    { state: "lead-read-article-tablet", width: 820, height: 1180 },
  ].map((size) => ({
    ...size,
    label: `Lead story with its Read article link, ${size.width}px`,
    journey: "browse",
    action: "Open / and scroll to the lead's actions",
    fullPage: false,
    open: async (page: Page) => {
      await openHome(page);
      const link = page.getByRole("link", { name: /^Read article:/ }).filter({ visible: true }).first();
      await link.scrollIntoViewIfNeeded();
      return { readArticleHeight: (await link.boundingBox())!.height };
    },
  })),
  {
    state: "counts-singular-mobile",
    label: "A search that leaves one story from one source, phone",
    width: 390,
    height: 844,
    journey: "browse",
    action: "Search for floating library",
    fullPage: false,
    open: async (page) => {
      await openHome(page);
      await page.getByLabel("Search articles").fill("floating library");
      await expect(page.getByText("1 story · 1 source", { exact: true })).toBeVisible();
    },
  },
  ...[
    { state: "header-signin-mobile", width: 390, height: 844 },
    { state: "header-signin-desktop", width: 1440, height: 900 },
  ].map((size) => ({
    ...size,
    label: `Signed-out header, ${size.width}px`,
    journey: "auth",
    action: "Open /",
    fullPage: false,
    open: async (page: Page) => {
      await openHome(page);
      await expect(page.locator("header").getByRole("button", { name: "Sign in", exact: true }).filter({ visible: true })).toBeVisible();
    },
  })),
  ...[
    { state: "account-email-mobile", width: 390, height: 844 },
    { state: "account-email-desktop", width: 1440, height: 900 },
  ].map((size) => ({
    ...size,
    label: `Account email field and support link, ${size.width}px`,
    journey: "account",
    action: "Open /account and show a 32-character address in the email field",
    signedIn: true,
    open: async (page: Page) => {
      await page.goto("/account");
      await page.waitForLoadState("networkidle");
      await expect(page.getByRole("link", { name: "contact support" })).toBeVisible();
      // The test identity's address has its own length, so only the display is replaced.
      return page.locator("#newsletter-email").evaluate((element) => {
        const input = element as HTMLInputElement;
        input.value = "alexandra.reader-99@example.test";
        return { addressLength: input.value.length, fieldWidth: input.clientWidth, textWidth: input.scrollWidth };
      });
    },
  })),
  ...[
    { state: "advertise-mobile", path: "/advertise", width: 390, height: 844 },
    { state: "advertise-desktop", path: "/advertise", width: 1440, height: 900 },
    { state: "contact-desktop", path: "/contact", width: 1440, height: 900 },
    { state: "contact-mobile", path: "/contact", width: 390, height: 844 },
  ].map(({ path, ...size }) => ({
    ...size,
    label: `${path} page, ${size.width}px`,
    journey: "contact",
    action: `Open ${path}`,
    open: async (page: Page) => {
      await page.goto(path);
      await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
      await page.waitForLoadState("networkidle");
    },
  })),
  {
    state: "confirm-pending-mobile",
    label: "Emailed link right after the button is pressed, phone",
    width: 390,
    height: 844,
    journey: "auth",
    action: "Tap Confirm your email; the verify request is stubbed to leave the page waiting",
    open: async (page) => {
      await openEmailLink(page, "signup", "Confirm your email");
      await page.waitForLoadState("networkidle");
      // 204 keeps the page as the reader sees it while the response is on its way.
      await page.route("**/auth/confirm/verify**", (route) => route.fulfill({ status: 204 }));
      const button = page.locator('main button[type="submit"]');
      await button.click();
      await expect(button).toBeDisabled();
      return { buttonLabel: await button.textContent(), ariaBusy: await button.getAttribute("aria-busy") };
    },
  },
  ...[
    { state: "account-mobile", width: 390, height: 844 },
    { state: "account-desktop", width: 1440, height: 900 },
  ].map((size) => ({
    ...size,
    label: `Signed-in account page, ${size.width}px`,
    journey: "account",
    action: "Open /account",
    signedIn: true,
    open: async (page: Page) => {
      await page.goto("/account");
      await page.waitForLoadState("networkidle");
      const support = page.getByRole("link", { name: "contact support" });
      await expect(support).toBeVisible();
      // The "Saved alerts" button: one line is the 44px minimum height.
      const addKeyword = page.locator("#alerts").getByRole("button", { name: "Add keyword" });
      return {
        addKeywordHeight: (await addKeyword.boundingBox())!.height,
        supportLinkDecoration: await support.evaluate((element) => getComputedStyle(element).textDecorationLine),
        pageOverflow: await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth),
      };
    },
  })),
  {
    state: "pill-clicked-mobile",
    label: "After using the pill, phone",
    width: 390,
    height: 844,
    journey: "new-updates",
    action: "Tap the 3 new updates pill",
    fullPage: false,
    open: async (page) => {
      await openWithPendingStories(page);
      await showPendingStories(page);
    },
  },
];

// Opening the link verifies nothing, so a made-up token shows the real page.
async function openEmailLink(page: Page, type: "signup" | "recovery", buttonName: string) {
  await page.goto(`/auth/confirm?token_hash=evidence&type=${type}`);
  const button = page.getByRole("button", { name: buttonName, exact: true });
  await expect(button).toBeVisible();
  const buttonHeight = (await button.boundingBox())!.height;
  expect(buttonHeight).toBeGreaterThanOrEqual(44);
  return { buttonHeight };
}

function savedControl(page: Page) {
  return page.getByRole("group", { name: "Article list scope" }).getByRole("button", { name: "Saved", exact: true });
}

async function openSignedOutNewsletter(page: Page) {
  await page.goto("/newsletter");
  await expect(page.getByRole("link", { name: "Create a free account" })).toBeVisible();
  await page.waitForLoadState("networkidle");
}

async function openSignIn(page: Page) {
  await page.goto("/#public-auth-panel-login");
  // The panel renders only after hydration, and focuses its first field.
  await expect(page.locator("#public-auth-panel").getByLabel("Email address")).toBeFocused();
}

async function authPanelViolations(page: Page) {
  const violations = await axeViolations(page, "#public-auth-panel");
  return {
    authPanelSeriousViolations: violations
      .filter((violation) => violation.impact === "serious" || violation.impact === "critical")
      .map((violation) => violation.id),
  };
}

test("saves screenshots and a manifest for UI review", async ({ browser, contextOptions, baseURL }) => {
  // One test drives every capture, which outgrows the per-test default. A slow
  // dev server can take 45 s per capture, so allow that for all of them.
  test.setTimeout(1_500_000);
  await mkdir("ui-evidence", { recursive: true });
  const captures = [];

  for (const { open, width, height, fullPage = true, signedIn = false, ...capture } of CAPTURES) {
    // Only playwright.all.config.ts (`npm run ui-evidence`) starts the local Supabase stack.
    if (signedIn && !process.env.KICKER_E2E_RUN_ID) continue;
    const touch = width < 1024;
    const context = await browser.newContext({
      ...contextOptions,
      baseURL: signedIn ? BACKEND_URL : baseURL,
      locale: "en-US",
      timezoneId: "UTC",
      viewport: { width, height },
      hasTouch: touch,
      isMobile: touch,
    });
    await (signedIn ? isolateBackend(context) : isolate(context));
    const page = await context.newPage();
    const email = signedIn ? testIdentity(`ui${captures.length}`) : null;

    try {
      if (email) await signInNewReader(page, email);
      const measured = await open(page);

      const file = `ui-evidence/${capture.state}.png`;
      await page.screenshot({ path: file, fullPage, animations: "disabled", style: "nextjs-portal { display: none; }" });
      const violations = await axeViolations(page);
      captures.push({
        file,
        ...capture,
        viewport: `${width}x${height}`,
        measurements: { ...measured, axeViolations: Object.fromEntries(violations.map((violation) => [violation.id, violation.nodes.length])) },
      });
    } finally {
      if (email) await removeIdentity(email);
      await context.close();
    }
  }

  await writeFile("ui-evidence/manifest.json", `${JSON.stringify({ captures }, null, 2)}\n`);
});
