// Sorting for the trade list, driven by ?sort=<key>&dir=asc|desc.
export const SORT_KEYS = ["openedAt", "closedAt", "pair", "direction", "lotSize", "entryPrice", "exitPrice", "pnlPips", "pnl"] as const;
export type SortKey = (typeof SORT_KEYS)[number];
export type SortDir = "asc" | "desc";

const NULLABLE: ReadonlySet<SortKey> = new Set(["closedAt", "exitPrice", "pnlPips", "pnl"]);

export function parseSort(sp: Record<string, string | string[] | undefined>): { sort: SortKey; dir: SortDir } {
  const s = typeof sp.sort === "string" ? sp.sort : "";
  const d = typeof sp.dir === "string" ? sp.dir : "";
  const sort = (SORT_KEYS as readonly string[]).includes(s) ? (s as SortKey) : "openedAt";
  const dir: SortDir = d === "asc" || d === "desc" ? d : "desc";
  return { sort, dir };
}

/** Prisma orderBy: nullable columns (open trades) always go last; newest first as a tiebreak. */
export function orderBy(sort: SortKey, dir: SortDir) {
  const primary = NULLABLE.has(sort) ? { [sort]: { sort: dir, nulls: "last" as const } } : { [sort]: dir };
  return sort === "openedAt" ? [primary] : [primary, { openedAt: "desc" as const }];
}

/** Clicking the active column flips it; a new column starts descending (text columns ascending). */
export function nextSortHref(current: { sort: SortKey; dir: SortDir }, key: SortKey): string {
  const firstDir: SortDir = key === "pair" || key === "direction" ? "asc" : "desc";
  const dir: SortDir = current.sort === key ? (current.dir === "asc" ? "desc" : "asc") : firstDir;
  return `/trades?sort=${key}&dir=${dir}`;
}
