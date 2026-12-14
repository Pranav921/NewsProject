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

/** Longest values written, in characters. The database has the same limits. */
export const SAVED_ARTICLE_LIMITS = { title: 500, link: 2048, source: 200, summary: 2000 } as const;

// By code point, as Postgres counts, so an emoji is never cut in half.
function capped(value: string, limit: number) {
  return value.length <= limit ? value : Array.from(value).slice(0, limit).join("");
}

/**
 * The `saved_articles` row for a story. Long text is cut; a link over the limit
 * gives null, because a cut link would point somewhere else.
 */
export function toSavedArticleRow(article: NewsItem, userId: string) {
  if (article.link.length > SAVED_ARTICLE_LIMITS.link) return null;

  return {
    article_link: article.link,
    category: getArticleCategory(article),
    published_at: article.publishedAt,
    source: capped(article.source, SAVED_ARTICLE_LIMITS.source),
    summary: article.summary === null ? null : capped(article.summary, SAVED_ARTICLE_LIMITS.summary),
    title: capped(article.title, SAVED_ARTICLE_LIMITS.title),
    user_id: userId,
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
