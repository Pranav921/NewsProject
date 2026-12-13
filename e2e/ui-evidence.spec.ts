import type { Page } from "@playwright/test";
import { mkdir, writeFile } from "node:fs/promises";
import { openWithPendingStories, showPendingStories, updatePill } from "./support/new-updates";
import { axeViolations, expect, fixture, isolate, openHome, test } from "./support/test";

type Capture = {
  state: string;
  label: string;
  width: number;
  height: number;
  journey: string;
  action: string;
  /** Defaults to true. False shows what the reader sees after the focus scroll. */
  fullPage?: boolean;
  open: (page: Page) => Promise<void | Record<string, unknown>>;
};

const CAPTURES: Capture[] = [
  { state: "home-desktop", label: "Homepage, desktop", width: 1440, height: 900, journey: "browse", action: "Open /", open: openHome },
  { state: "home-tablet", label: "Homepage, tablet", width: 820, height: 1180, journey: "browse", action: "Open /", open: openHome },
  { state: "home-mobile", label: "Homepage, phone", width: 390, height: 844, journey: "browse", action: "Open /", open: openHome },
  {
    state: "lead-tablet",
    label: "Lead story, tablet",
    width: 820,
    height: 1180,
    journey: "browse",
    action: "Open / and check what a tap on the lead headline would hit",
    fullPage: false,
    open: async (page) => {
      await openHome(page);
      // A screenshot cannot show what is clickable, so record what a tap on the headline would hit.
      const headline = page.locator("article").filter({ visible: true }).first().getByRole("link", { name: /^Open article:/ });
      const leadHeadlineHitsLink = await headline.evaluate((element) => {
        const { left, top, width, height } = element.getBoundingClientRect();
        return element.contains(document.elementFromPoint(left + width / 2, top + height / 2));
      });
      return { leadHeadlineHitsLink };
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
  {
    state: "newsletter-page-mobile",
    label: "Newsletter page, phone",
    width: 390,
    height: 844,
    journey: "newsletter",
    action: "Open /newsletter",
    open: async (page) => {
      await page.goto("/newsletter");
      await expect(page.getByRole("button", { name: "Join newsletter" })).toBeVisible();
      await page.waitForLoadState("networkidle");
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
];

test("saves screenshots and a manifest for UI review", async ({ browser, contextOptions, baseURL }) => {
  // One test drives every capture, which outgrows the per-test default. A slow
  // dev server can take 45 s per capture, so allow that for all ten.
  test.setTimeout(450_000);
  await mkdir("ui-evidence", { recursive: true });
  const captures = [];

  for (const { open, width, height, fullPage = true, ...capture } of CAPTURES) {
    const touch = width < 1024;
    const context = await browser.newContext({
      ...contextOptions,
      baseURL,
      locale: "en-US",
      timezoneId: "UTC",
      viewport: { width, height },
      hasTouch: touch,
      isMobile: touch,
    });
    await isolate(context);
    const page = await context.newPage();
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
    await context.close();
  }

  await writeFile("ui-evidence/manifest.json", `${JSON.stringify({ captures }, null, 2)}\n`);
});
