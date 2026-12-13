import type { UserPreferences } from "@/lib/types";

export const DEFAULT_SOURCE_FILTER = "All Sources";
export const DEFAULT_TIME_FILTER = "all";
export const DEFAULT_VIEW_MODE = "standard";

export function getDefaultUserPreferences(): UserPreferences {
  return {
    defaultSourceFilter: DEFAULT_SOURCE_FILTER,
    defaultTimeFilter: DEFAULT_TIME_FILTER,
    defaultViewMode: DEFAULT_VIEW_MODE,
  };
}

/** "All Sources" has one representation; older spellings of it are folded in. */
export function normalizeSourceFilter(source: string | null | undefined): string {
  const value = source?.trim() ?? "";
  return ["", "all", "all sources"].includes(value.toLowerCase()) ? DEFAULT_SOURCE_FILTER : value;
}

/** What the source filter shows. A preferred source missing from the feed stays preferred. */
export function resolveDisplayedSource(preferred: string, options: string[]): string {
  return options.includes(preferred) ? preferred : DEFAULT_SOURCE_FILTER;
}

/** The source choices offered in account settings, with the value each one stores. */
export function sourcePreferenceOptions(sources: string[]) {
  return [DEFAULT_SOURCE_FILTER, ...new Set(sources)].map((source) => ({ label: source, value: source }));
}

/** The stored form of the feed's choices: the same for what was read and what is on screen. */
export function toPreferenceRow(
  preferences: { defaultSourceFilter: string; defaultTimeFilter: string; defaultViewMode: string },
  userId: string | null,
) {
  return {
    default_source_filter: preferences.defaultSourceFilter || DEFAULT_SOURCE_FILTER,
    default_time_filter: preferences.defaultTimeFilter || DEFAULT_TIME_FILTER,
    default_view_mode: preferences.defaultViewMode || DEFAULT_VIEW_MODE,
    user_id: userId,
  };
}

/** Writes preferences only when they differ from what is already stored. */
export function createPreferenceWriter<Row>(
  stored: Row,
  write: (row: Row) => PromiseLike<unknown> | undefined,
) {
  let last = JSON.stringify(stored);

  return function save(row: Row) {
    const next = JSON.stringify(row);
    if (next === last) return;
    last = next;
    // Supabase builders are lazy: the request is only sent once `then` is called.
    void write(row)?.then();
  };
}

export function normalizeUserPreferences(
  preferences: Partial<UserPreferences> | null | undefined,
): UserPreferences {
  const defaults = getDefaultUserPreferences();

  return {
    defaultSourceFilter: normalizeSourceFilter(preferences?.defaultSourceFilter),
    defaultTimeFilter: preferences?.defaultTimeFilter ?? defaults.defaultTimeFilter,
    defaultViewMode: preferences?.defaultViewMode ?? defaults.defaultViewMode,
  };
}
