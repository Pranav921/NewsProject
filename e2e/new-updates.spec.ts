import { NEW_STORIES, newsRequests, openWithPendingStories, showPendingStories, updatePill } from "./support/new-updates";
import { expect, fixture, openHome, test } from "./support/test";

const VIEWPORTS = [
  { name: "desktop", use: { viewport: { width: 1440, height: 900 } } },
  { name: "mobile", use: { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true } },
];

for (const { name, use } of VIEWPORTS) {
  test.describe(name, () => {
    test.use(use);

    test("the pill shows the polled stories without another request", async ({ page }) => {
      const requests = newsRequests(page);
      await openWithPendingStories(page);
      const announcement = page.getByRole("status").filter({ hasText: "new stories" });
      await expect(announcement).toHaveText("3 new stories available");
      const before = requests.length;

      await showPendingStories(page);

      for (const { title } of NEW_STORIES) {
        const card = page.locator("article").filter({ visible: true, hasText: title });
        await expect(card).toBeVisible();
        await expect(card.getByText("New", { exact: true }).filter({ visible: true })).toBeVisible();
      }
      await expect(page.locator("[data-new-story]").filter({ visible: true })).toHaveCount(3);
      await expect(updatePill(page)).toHaveCount(0);
      await expect(announcement).toHaveText("3 new stories added");
      expect(await page.evaluate(() => [
        sessionStorage.getItem("breaking-news-previous-links"),
        sessionStorage.getItem("breaking-news-pending-new-links"),
      ])).toEqual([null, null]);
      await page.waitForLoadState("networkidle");
      expect(requests.length).toBe(before);
    });

    test("cards already on screen are left alone and only the new ones enter", async ({ page }) => {
      await openWithPendingStories(page);
      const cards = page.locator("article").filter({ visible: true });
      await cards.evaluateAll((elements) => {
        const changed: (string | null)[] = [];
        const note = (records: MutationRecord[]) => changed.push(...records.map((record) => record.attributeName));
        const observer = new MutationObserver(note);
        for (const element of elements) observer.observe(element, { attributes: true });
        Object.assign(window, {
          cardChanges: () => {
            note(observer.takeRecords());
            return { changed, kept: elements.filter((element) => element.isConnected).length };
          },
        });
      });

      await showPendingStories(page);

      await expect(page.locator("[data-new-story]").filter({ visible: true })).toHaveCount(NEW_STORIES.length);
      for (const { title } of NEW_STORIES) {
        await expect(cards.filter({ hasText: title })).toHaveClass(/(^| )fade-up( |$)/);
      }
      const { changed, kept } = await page.evaluate(() =>
        (window as unknown as { cardChanges: () => { changed: string[]; kept: number } }).cardChanges());
      expect(kept).toBeGreaterThan(20);
      expect(changed).not.toContain("class");
    });

    test("a quietly merged recovered feed keeps the loaded cards", async ({ page }) => {
      const recovered = { ...NEW_STORIES[0], title: "Recovered feed files a late report", source: "Recovered Gazette" };
      await page.route((url) => url.pathname === "/api/news", (route) => route.fulfill({
        json: { articles: [recovered, ...fixture.articles], feedStatus: { failedFeeds: 0, staleFeeds: 0, issues: [] } },
      }));
      await openHome(page);
      const cards = page.locator("article").filter({ visible: true });
      await page.getByRole("button", { name: "Show more stories" }).click();
      await expect(cards).toHaveCount(60);

      // The prompt checks at most once per 30 s.
      await page.clock.setFixedTime(new Date(Date.parse(fixture.referenceTime) + 31_000));
      await page.evaluate(() => document.dispatchEvent(new Event("visibilitychange")));

      await expect(page.getByText("Showing 60 of 61 stories")).toBeVisible();
      await expect(cards).toHaveCount(60);
      await expect(cards.filter({ hasText: recovered.title })).toBeVisible();
      await expect(page.getByRole("button", { name: /new updates?$/ })).toHaveCount(0);
      await expect(page.locator("[data-new-story]")).toHaveCount(0);
    });

    test("an active category filter is preserved", async ({ page }) => {
      const requests = newsRequests(page);
      await openWithPendingStories(page, "technology");
      const before = requests.length;

      await showPendingStories(page);

      await expect(page.getByLabel("Filter by category")).toHaveValue("technology");
      await expect(page.locator("[data-new-story]").filter({ visible: true })).toHaveCount(2);
      await expect(page.locator("article").filter({ visible: true, hasText: NEW_STORIES[1].title })).toHaveCount(0);
      expect(requests.length).toBe(before);
    });
  });
}
