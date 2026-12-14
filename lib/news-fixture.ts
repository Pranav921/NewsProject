import { readFile } from "node:fs/promises";
import type { FeedStatus, NewsItem } from "./types.ts";

type ServerEnvironment = Record<string, string | undefined>;

// Fixture news is for local runs and the browser tests only. Any other NODE_ENV,
// production included, ignores the variable.
export function getNewsFixturePath(env: ServerEnvironment): string | null {
  if (env.NODE_ENV !== "test" && env.NODE_ENV !== "development") return null;
  return env.KICKER_NEWS_FIXTURE_PATH?.trim() || null;
}

export async function readNewsFixtureSnapshot(env: ServerEnvironment) {
  const fixturePath = getNewsFixturePath(env);
  if (!fixturePath) return null;

  // The path is only known at run time, so the bundler must not trace it.
  const { articles } = JSON.parse(await readFile(/* turbopackIgnore: true */ fixturePath, "utf8")) as { articles: NewsItem[] };
  const feedStatus: FeedStatus = { failedFeeds: 0, staleFeeds: 0, issues: [] };
  return { articles, feedStatus };
}
