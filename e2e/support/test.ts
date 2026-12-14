import AxeBuilder from "@axe-core/playwright";
import { expect, test as base, type BrowserContext, type Locator, type Page } from "@playwright/test";
import fixture from "../fixtures/news.json";
import { APP_HOST } from "./env";

export { expect, fixture };

/** Blocks every host but the app and freezes the clock at the fixture reference time. */
export async function isolate(context: BrowserContext) {
  await context.route((url) => url.host !== APP_HOST, (route) => route.abort("blockedbyclient"));
  await context.routeWebSocket((url) => url.host !== APP_HOST, (socket) => socket.close());
  await context.clock.setFixedTime(new Date(fixture.referenceTime));
}

export const test = base.extend({
  context: async ({ context }, provide) => {
    await isolate(context);
    await provide(context);
  },
});

/** Opens the homepage and waits until the filters respond to input. */
export async function openHome(page: Page) {
  await page.goto("/");
  const search = page.getByLabel("Search articles");
  const cards = page.locator("article").filter({ visible: true });

  // Input made before hydration commits is lost, so probe until a search takes effect.
  // The probe reads the cards because the story counter is hidden at some widths.
  await expect(async () => {
    await search.fill("");
    await search.fill("hydration probe");
    await expect(cards).toHaveCount(0, { timeout: 500 });
  }).toPass({ timeout: 20_000 });

  await search.fill("");
  await search.blur();
  await expect(cards.first()).toBeVisible();
}

/**
 * Filters to a category without the fixture's one breaking story, so the lead is
 * not breaking. Call after openHome. Returns the lead.
 */
export async function showNonBreakingLead(page: Page) {
  await page.getByLabel("Filter by category").selectOption("education");
  const lead = page.locator("article").filter({ visible: true }).first();
  // The newest education story in the fixture.
  await expect(lead).toContainText(fixture.articles[0]!.title);
  return lead;
}

/** The visible "N stories" counter, shown at every width. Its layout changes at 1280 px. */
export function storyCount(page: Page) {
  return page.getByText(/^\d+ stories( ·|$)/).filter({ visible: true });
}

/**
 * Lists the visible buttons and links whose hit area is under 44×44 px. It probes
 * what a tap 21.5 px from the centre lands on, so pseudo-element hit areas count
 * and overlapping neighbours are caught.
 */
export async function undersizedTargets(page: Page, scopes: Locator[]) {
  // The Next.js development indicator would cover the bottom-left corner.
  await page.addStyleTag({ content: "nextjs-portal { display: none; }" });
  const undersized: string[] = [];
  let measured = 0;
  for (const scope of scopes) {
    for (const target of await scope.locator("a, button").filter({ visible: true }).all()) {
      measured++;
      const miss = await target.evaluate((element) => {
        element.scrollIntoView({ block: "center", behavior: "instant" });
        const { left, top, width, height } = element.getBoundingClientRect();
        const reaches = [[-21.5, 0], [21.5, 0], [0, -21.5], [0, 21.5]].every(([dx, dy]) =>
          element.contains(document.elementFromPoint(left + width / 2 + dx!, top + height / 2 + dy!)),
        );
        const name = element.getAttribute("aria-label") ?? element.textContent?.trim();
        return reaches ? null : `${name} (${Math.round(width)}x${Math.round(height)})`;
      });
      if (miss) undersized.push(miss);
    }
  }
  return { measured, undersized };
}

export async function axeViolations(page: Page, within?: string) {
  const builder = new AxeBuilder({ page })
    .withTags(["wcag2a", "wcag2aa"])
    // The Next.js development indicator is not part of the app.
    .exclude("nextjs-portal");
  if (within) builder.include(within);
  const { violations } = await builder.analyze();
  return violations;
}
