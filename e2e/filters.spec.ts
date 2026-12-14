import { expect, fixture, openHome, test } from "./support/test";

type Article = (typeof fixture.articles)[number];

/** Card titles in display order: the breaking lead first, then newest first, 30 at most. */
function expectedTitles(matches: (article: Article) => boolean) {
  const titles = fixture.articles.filter(matches).map((article) => article.title);
  const lead = titles.find((title) => title.startsWith("Breaking:"));
  return (lead ? [lead, ...titles.filter((title) => title !== lead)] : titles).slice(0, 30);
}

const mentionsHarbor = (article: Article) =>
  `${article.title} ${article.source} ${article.summary}`.toLowerCase().includes("harbor");

test("a card that stays visible keeps its DOM and does not animate again", async ({ page }) => {
  await openHome(page);
  const title = expectedTitles(mentionsHarbor)[1]!;
  const card = page.locator("article").filter({ hasText: title });
  await card.evaluate((element) => element.setAttribute("data-kept", ""));

  await page.getByLabel("Search articles").fill("harbor");
  await expect(page.locator("article")).toHaveCount(3);

  await expect(card).toHaveAttribute("data-kept", "");
  await expect(page.locator("article.fade-up")).toHaveCount(0);
});

test("Show more stories animates only the cards it reveals", async ({ page }) => {
  await openHome(page);
  const cards = page.locator("article").filter({ visible: true });
  await page.getByRole("button", { name: "Show more stories" }).click();
  await expect(cards).toHaveCount(60);

  const entering = await cards.evaluateAll((elements) => elements.map((element) => element.classList.contains("fade-up")));
  expect(entering).toEqual([...Array(30).fill(false), ...Array(30).fill(true)]);
});

test("the list follows search, category and Clear filters", async ({ page }) => {
  await openHome(page);
  const search = page.getByLabel("Search articles");
  const category = page.getByLabel("Filter by category");
  const titles = page
    .locator("article")
    .filter({ visible: true })
    .getByRole("link", { name: /^Open article:/ });

  await search.pressSequentially("harbor");
  await expect(search).toHaveValue("harbor");
  await expect(titles).toHaveText(expectedTitles(mentionsHarbor));

  await category.selectOption("business");
  await expect(category).toHaveValue("business");
  await expect(titles).toHaveText(
    expectedTitles((article) => mentionsHarbor(article) && article.category === "business"),
  );

  await category.selectOption("science");
  await expect(titles).toHaveCount(0);
  await page.getByRole("button", { name: "Clear filters" }).click();

  await expect(search).toHaveValue("");
  await expect(category).toHaveValue("all");
  await expect(titles).toHaveText(expectedTitles(() => true));
});
