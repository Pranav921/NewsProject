import type { NewsCategory, NewsItem } from "./types.ts";

// The homepage serializes every story into its HTML, so each one travels as a
// short tuple of only the fields the client renders, filters, sorts or saves.

/** The longest summary a card displays. Feed summaries are cut to 220 plus "...". */
export const CARD_SUMMARY_LENGTH = 220;

export type ClientArticle = [
  title: string,
  link: string,
  source: string,
  summary: string | null,
  publishedAt: string | null,
  imageUrl?: string | null,
  category?: NewsCategory,
];

function truncateForCard(summary: string | null): string | null {
  if (!summary || summary.length <= CARD_SUMMARY_LENGTH + 3) return summary;
  const cut = summary.slice(0, CARD_SUMMARY_LENGTH);
  const lastSpace = cut.lastIndexOf(" ");
  return `${(lastSpace > 0 ? cut.slice(0, lastSpace) : cut).trim()}...`;
}

export function toClientArticles(articles: NewsItem[]): ClientArticle[] {
  return articles.map(({ title, link, source, summary, publishedAt, imageUrl, category }) => {
    const row: ClientArticle = [title, link, source, truncateForCard(summary), publishedAt];
    // "general" is what a missing category already means.
    if (category && category !== "general") row.push(imageUrl ?? null, category);
    else if (imageUrl) row.push(imageUrl);
    return row;
  });
}

/** Full objects pass through, for callers that render the views directly. */
export function fromClientArticles(rows: Array<ClientArticle | NewsItem>): NewsItem[] {
  return rows.map((row) => {
    if (!Array.isArray(row)) return row;
    const [title, link, source, summary, publishedAt, imageUrl = null, category] = row;
    return { title, link, source, summary, publishedAt, imageUrl, ...(category ? { category } : {}) };
  });
}
