/** Locale-independent code-unit comparator for stable IDs. */
export function compareStableIds(a: string, b: string): number {
  if (a < b) return -1;
  if (a > b) return 1;
  return 0;
}
