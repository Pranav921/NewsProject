import { expect, fixture, openHome, storyCount, test } from "./support/test";

const LEAD_TITLE = fixture.articles.find((article) => article.title.startsWith("Breaking:"))!.title;

let errors: string[] = [];

test.beforeEach(({ page }) => {
  errors = [];
  page.on("console", (message) => {
    if (message.type() === "error") errors.push(message.text());
  });
  page.on("pageerror", (error) => errors.push(error.message));
});

test.afterEach(() => {
  expect(errors, "console errors and page errors").toEqual([]);
});

test("homepage renders the fixture lead and cards", async ({ page }) => {
  await openHome(page);

  const cards = page.locator("article").filter({ visible: true });
  await expect(cards.first()).toContainText(LEAD_TITLE);
  await expect(cards).toHaveCount(30);
  await expect(page.getByText("Showing 30 of 60 stories")).toBeVisible();
  await expect(storyCount(page)).toHaveText(/^60 stories/);
});

test("filters narrow the list and Clear filters restores it", async ({ page }) => {
  await openHome(page);
  const search = page.getByLabel("Search articles");
  const category = page.getByLabel("Filter by category");
  const time = page.getByLabel("Filter by time");
  const cards = page.locator("article").filter({ visible: true });

  await search.fill("harbor");
  await expect(storyCount(page)).toHaveText(/^3 stories/);
  await expect(cards).toHaveCount(3);
  await search.fill("");

  await category.selectOption("science");
  await expect(storyCount(page)).toHaveText(/^6 stories/);
  await expect(cards).toHaveCount(6);
  await category.selectOption("all");

  await time.selectOption("1h");
  await expect(storyCount(page)).toHaveText(/^5 stories/);
  await expect(cards).toHaveCount(5);

  await search.fill("no story says this");
  await page.getByRole("button", { name: "Clear filters" }).click();

  await expect(storyCount(page)).toHaveText(/^60 stories/);
  await expect(cards).toHaveCount(30);
  await expect(search).toHaveValue("");
  await expect(time).toHaveValue("all");
});

for (const route of ["/about", "/privacy"]) {
  test(`${route} renders`, async ({ page }) => {
    const response = await page.goto(route);

    expect(response?.status()).toBe(200);
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
    await page.waitForLoadState("networkidle");
  });
}
