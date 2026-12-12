import { expect, openHome, test } from "./support/test";

for (const timezoneId of ["America/Los_Angeles", "Asia/Tokyo"]) {
  test.describe(`browser in ${timezoneId}`, () => {
    test.use({ timezoneId });

    test("homepage hydrates without errors and shows Eastern times", async ({ page }) => {
      const errors: string[] = [];
      page.on("console", (message) => {
        if (message.type() === "error") errors.push(message.text());
      });
      page.on("pageerror", (error) => errors.push(error.message));

      await openHome(page);

      // The lead story was published at 11:48 UTC. Its <time> holds one span per width.
      await expect(
        page.locator("article").filter({ visible: true }).first().locator("time span").filter({ visible: true }),
      ).toHaveText("Dec 1, 2026, 6:48 AM ET");
      expect(errors, "hydration errors and page errors").toEqual([]);
    });
  });
}
