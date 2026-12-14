import type { Page } from "@playwright/test";
import { expect, fixture, openHome } from "./test";

const BASE = { imageUrl: null, summary: "Added by the background poll." };

/** Three stories from sources already in the fixture feed, newer than all but the newest. */
export const NEW_STORIES = [
  { ...BASE, title: "Ferry timetable adds a late evening sailing", source: "BBC News", category: "technology", publishedAt: "2026-12-01T11:59:00.000Z", link: "http://127.0.0.1:9/story/new-1" },
  { ...BASE, title: "Weather station network reaches the highlands", source: "NPR", category: "science", publishedAt: "2026-12-01T11:58:00.000Z", link: "http://127.0.0.1:9/story/new-2" },
  { ...BASE, title: "Workshop shows a repairable laptop design", source: "Ars Technica", category: "technology", publishedAt: "2026-12-01T11:57:00.000Z", link: "http://127.0.0.1:9/story/new-3" },
];

export function newsRequests(page: Page) {
  const requests: string[] = [];
  page.on("request", (request) => {
    if (new URL(request.url()).pathname === "/api/news") requests.push(request.url());
  });
  return requests;
}

export function updatePill(page: Page) {
  return page.getByRole("button", { name: "Refresh to show 3 new updates" });
}

/** Opens the homepage and lets one background poll find the new stories. */
export async function openWithPendingStories(page: Page, category?: string) {
  await page.route((url) => url.pathname === "/api/news", (route) => route.fulfill({
    json: { articles: [...NEW_STORIES, ...fixture.articles], feedStatus: { failedFeeds: 0, staleFeeds: 0, issues: [] } },
  }));
  await openHome(page);
  if (category) await page.getByLabel("Filter by category").selectOption(category);
  // The prompt checks at most once per 30 s.
  await page.clock.setFixedTime(new Date(Date.parse(fixture.referenceTime) + 31_000));
  await page.evaluate(() => document.dispatchEvent(new Event("visibilitychange")));
  await expect(updatePill(page)).toBeVisible();
}

/** Uses the pill and waits for focus to land on the first new story. */
export async function showPendingStories(page: Page, firstTitle = NEW_STORIES[0].title) {
  await updatePill(page).click();
  const link = page.getByRole("link", { name: `Open article: ${firstTitle}` }).filter({ visible: true });
  await expect(link).toBeFocused();
  await expect(link).toBeInViewport();
}
