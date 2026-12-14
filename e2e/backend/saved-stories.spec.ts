import type { Locator } from "@playwright/test";
import { removeIdentity, signInNewReader, testIdentity } from "./helpers";
import { expect, test } from "./test";

const WIDTHS = [320, 390, 768, 1024, 1279];

/** A real click at the control's centre, after checking nothing covers it. */
async function tapCentre(control: Locator) {
  await control.scrollIntoViewIfNeeded();
  const point = await control.evaluate((element) => {
    const { left, top, width, height } = element.getBoundingClientRect();
    const x = left + width / 2;
    const y = top + height / 2;
    return { x, y, hit: element.contains(document.elementFromPoint(x, y)) };
  });
  expect(point.hit, "the control is what a tap would hit").toBe(true);
  await control.page().mouse.click(point.x, point.y);
}

test("a signed-in reader can open Saved stories at every width", async ({ page }) => {
  test.setTimeout(120_000);
  const email = testIdentity("saved");

  try {
    await signInNewReader(page, email);
    const scope = page.getByRole("group", { name: "Article list scope" });
    const saved = scope.getByRole("button", { name: "Saved", exact: true });
    const cards = page.locator("article").filter({ visible: true });

    for (const width of WIDTHS) {
      await page.setViewportSize({ width, height: 900 });
      await tapCentre(saved);
      await expect(page.getByRole("heading", { name: "No saved stories yet" }), `${width}px`).toBeVisible();
      await page.getByRole("button", { name: "Browse all articles" }).click();
      await expect(cards.first()).toBeVisible();
      await expect(saved).toHaveAttribute("aria-pressed", "false");
    }

    // Three quick taps on different stories all save.
    for (const index of [1, 2, 3]) {
      await cards.nth(index).getByRole("button", { name: /^Save article:/ }).click();
    }
    for (const width of WIDTHS) {
      await page.setViewportSize({ width, height: 900 });
      await tapCentre(saved);
      // The lead card is repeated per layout, but only one copy is shown.
      await expect(cards.getByRole("button", { name: /^Remove saved article:/ }), `${width}px`).toHaveCount(3);
      await tapCentre(scope.getByRole("button", { name: "All articles" }));
    }
  } finally {
    await removeIdentity(email);
  }
});
