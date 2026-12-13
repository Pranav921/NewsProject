import { axeViolations, expect, openHome, test } from "./support/test";

// Violations that already exist, each tracked in docs/readiness/AUDIT_LEDGER.md.
// Remove an entry when its ledger item is fixed. Do not add one without a ledger entry.
const KNOWN_VIOLATIONS = new Set([
  "color-contrast", // KN-27: muted text is 2.84:1 on white.
  "select-name", // KN-28: the newsletter frequency select has no label.
]);

for (const width of [390, 1440]) {
  test.describe(`${width}px`, () => {
    test.use({ viewport: { width, height: 900 } });

    test("the open auth panel has no serious or critical violations", async ({ page }) => {
      await page.goto("/#public-auth-panel-login");
      await expect(page.locator("#public-auth-panel").getByLabel("Email address")).toBeFocused();

      const serious = (await axeViolations(page, "#public-auth-panel"))
        .filter((violation) => violation.impact === "serious" || violation.impact === "critical")
        .map((violation) => ({ id: violation.id, targets: violation.nodes.slice(0, 5).map((node) => node.target.join(" ")) }));

      expect(serious).toEqual([]);
    });

    for (const route of ["/", "/newsletter", "/privacy"]) {
      test(`${route} has no new accessibility violation types`, async ({ page }) => {
        if (route === "/") await openHome(page);
        else await page.goto(route);
        await expect(page.locator("main")).toBeVisible();

        const unexpected = (await axeViolations(page))
          .filter((violation) => !KNOWN_VIOLATIONS.has(violation.id))
          .map((violation) => ({ id: violation.id, targets: violation.nodes.slice(0, 5).map((node) => node.target.join(" ")) }));

        expect(unexpected).toEqual([]);
      });
    }
  });
}
