import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";

/** Writes the fixture feed with every story moved forward so its reference time is now. */
export function writeCurrentNewsFixture(file: string) {
  const { referenceTime, articles } = JSON.parse(readFileSync(path.resolve("e2e/fixtures/news.json"), "utf8")) as {
    referenceTime: string;
    articles: { publishedAt: string }[];
  };
  const shift = Date.now() - Date.parse(referenceTime);
  const current = articles.map((article) => ({
    ...article,
    publishedAt: new Date(Date.parse(article.publishedAt) + shift).toISOString(),
  }));
  mkdirSync(path.dirname(file), { recursive: true });
  writeFileSync(file, JSON.stringify({ articles: current }));
}
