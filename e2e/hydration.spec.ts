import { expect, openHome, test } from "./support/test";

test("text typed into search before hydration is kept and filters the list", async ({ page }) => {
  let release = () => {};
  const held = new Promise<void>((resolve) => (release = resolve));
  await page.route(/\/_next\/.*\.js/, async (route) => {
    await held;
    await route.fallback();
  });

  await page.goto("/", { waitUntil: "commit" });
  const search = page.getByLabel("Search articles");
  await search.pressSequentially("harbor");
  release();

  await expect(page.getByText(/^3 stories( ·|$)/).filter({ visible: true })).toBeVisible();
  await expect(page.locator("article").filter({ visible: true })).toHaveCount(3);
  await expect(search).toHaveValue("harbor");
});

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
