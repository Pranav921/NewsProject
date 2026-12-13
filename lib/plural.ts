/** The noun that agrees with a count: `1 story`, but `0 stories` and `2 stories`. */
export function pluralWord(count: number, one: string, many = `${one}s`): string {
  return count === 1 ? one : many;
}

/** The count with its noun, for example "1 source" or "3 sources". */
export function countLabel(count: number, one: string, many?: string): string {
  return `${count} ${pluralWord(count, one, many)}`;
}
