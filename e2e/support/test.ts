import AxeBuilder from "@axe-core/playwright";
import { expect, test as base, type BrowserContext, type Page } from "@playwright/test";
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

/** The visible "N stories" counter beside the filters. Hidden from 768 to 1279 px. */
export function storyCount(page: Page) {
  return page.getByText(/^\d+ stories( ·|$)/).filter({ visible: true });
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
