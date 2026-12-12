import type { Page } from "@playwright/test";
import { mkdir, writeFile } from "node:fs/promises";
import { axeViolations, expect, fixture, isolate, openHome, test } from "./support/test";

type Capture = {
  state: string;
  label: string;
  width: number;
  height: number;
  journey: string;
  action: string;
  open: (page: Page) => Promise<void>;
};

const CAPTURES: Capture[] = [
  { state: "home-desktop", label: "Homepage, desktop", width: 1440, height: 900, journey: "browse", action: "Open /", open: openHome },
  { state: "home-tablet", label: "Homepage, tablet", width: 820, height: 1180, journey: "browse", action: "Open /", open: openHome },
  { state: "home-mobile", label: "Homepage, phone", width: 390, height: 844, journey: "browse", action: "Open /", open: openHome },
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
];

test("saves screenshots and a manifest for UI review", async ({ browser, contextOptions, baseURL }) => {
  await mkdir("ui-evidence", { recursive: true });
  const captures = [];

  for (const { open, width, height, ...capture } of CAPTURES) {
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
    await open(page);

    const file = `ui-evidence/${capture.state}.png`;
    await page.screenshot({ path: file, fullPage: true, animations: "disabled", style: "nextjs-portal { display: none; }" });
    const violations = await axeViolations(page);
    captures.push({
      file,
      ...capture,
      viewport: `${width}x${height}`,
      measurements: { axeViolations: Object.fromEntries(violations.map((violation) => [violation.id, violation.nodes.length])) },
    });
    await context.close();
  }

  await writeFile("ui-evidence/manifest.json", `${JSON.stringify({ captures }, null, 2)}\n`);
});
