import { getArticleCategory } from "./news-categories.ts";
import type { NewsCategory, NewsItem, SavedArticle } from "./types.ts";

export function toSavedArticle(article: NewsItem): SavedArticle {
  return {
    category: getArticleCategory(article),
    title: article.title,
    link: article.link,
    source: article.source,
    summary: article.summary,
    publishedAt: article.publishedAt,
  };
}

type SavedToggle = {
  article: SavedArticle;
  wasSaved: boolean;
  update: (change: (current: SavedArticle[]) => SavedArticle[]) => void;
  write: () => PromiseLike<{ error: unknown }>;
};

export type SavedToggleResult =
  | { status: "locked" | "ok" }
  | { status: "failed"; message: string };

/**
 * Optimistic save and unsave, locked per article: different stories never block
 * each other, and a failure reverts only its own story.
 */
export function createSavedToggler() {
  const locked = new Set<string>();

  return async function toggleSaved({ article, wasSaved, update, write }: SavedToggle): Promise<SavedToggleResult> {
    const { link } = article;
    if (locked.has(link)) return { status: "locked" };
    locked.add(link);

    const without = (list: SavedArticle[]) => list.filter((saved) => saved.link !== link);
    let previousIndex = 0;
    let previous = article;

    update((current) => {
      if (!wasSaved) return [article, ...without(current)];
      previousIndex = Math.max(0, current.findIndex((saved) => saved.link === link));
      previous = current[previousIndex] ?? article;
      return without(current);
    });

    try {
      const { error } = await write();
      if (error) throw error;
      return { status: "ok" };
    } catch {
      update((current) => {
        const rest = without(current);
        return wasSaved
          ? [...rest.slice(0, previousIndex), previous, ...rest.slice(previousIndex)]
          : rest;
      });
      return {
        status: "failed",
        message: wasSaved
          ? `Couldn't remove "${article.title}" from your saved stories. Please try again.`
          : `Couldn't save "${article.title}". Please try again.`,
      };
    } finally {
      locked.delete(link);
    }
  };
}

type SavedArticleRow = {
  category?: NewsCategory | null;
  article_link: string;
  published_at: string | null;
  source: string | null;
  summary: string | null;
  title: string;
};

export function fromSavedArticleRows(rows: SavedArticleRow[] | null): SavedArticle[] {
  if (!rows) {
    return [];
  }

  return rows.map((row) => ({
    category: getArticleCategory({ category: row.category ?? undefined }),
    title: row.title,
    link: row.article_link,
    source: row.source ?? "",
    summary: row.summary,
    publishedAt: row.published_at,
  }));
}
