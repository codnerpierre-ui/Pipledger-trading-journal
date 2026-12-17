/** The chart's watchlist panel: grouping, sorting and reordering (no React here, so it can be tested). */
import { BT_INSTRUMENTS } from "./backtest";
import { chartInstrument } from "./live-chart";

export type WatchSort = "custom" | "az" | "chg" | "chgdown";
export const WATCH_SORTS: WatchSort[] = ["custom", "az", "chg", "chgdown"];

/** The panel's sections, in the order markets appear in the market list. */
const GROUP_ORDER = [...new Set(BT_INSTRUMENTS.map((i) => i.group))];

export interface WatchGroup { group: string; symbols: string[] }

/** Symbols in sections (Forex, Metals, Indices, Crypto…), each sorted as asked. */
export function groupWatch(symbols: string[], sort: WatchSort, change: (s: string) => number | null): WatchGroup[] {
  const by = new Map<string, string[]>();
  for (const s of symbols) {
    const g = chartInstrument(s)?.group ?? "Other";
    by.set(g, [...(by.get(g) ?? []), s]);
  }
  const rank = (g: string) => { const i = GROUP_ORDER.indexOf(g); return i < 0 ? 999 : i; };
  return [...by.entries()]
    .sort((a, b) => rank(a[0]) - rank(b[0]))
    .map(([group, list]) => ({ group, symbols: sortWatch(list, sort, change) }));
}

export function sortWatch(list: string[], sort: WatchSort, change: (s: string) => number | null): string[] {
  if (sort === "custom") return list;
  if (sort === "az") return [...list].sort((a, b) => a.localeCompare(b));
  const dir = sort === "chg" ? -1 : 1; // chg: biggest gain first; chgdown: biggest loss first
  return [...list].sort((a, b) => {
    const x = change(a), y = change(b);
    if (x == null && y == null) return 0;
    if (x == null) return 1;
    if (y == null) return -1;
    return dir * (x - y);
  });
}

/** Move a symbol one place up or down within its own section (sections keep their order). */
export function moveInGroup(symbols: string[], id: string, step: -1 | 1): string[] {
  const g = chartInstrument(id)?.group ?? "Other";
  const same = symbols.filter((s) => (chartInstrument(s)?.group ?? "Other") === g);
  const i = same.indexOf(id);
  const j = i + step;
  if (i < 0 || j < 0 || j >= same.length) return symbols;
  const other = same[j];
  return symbols.map((s) => (s === id ? other : s === other ? id : s));
}

/** Price shown with the market's own number of decimals. */
export function fmtWatch(id: string, price: number): string {
  const d = chartInstrument(id)?.digits ?? (price < 10 ? 5 : 2);
  return price.toLocaleString("en-US", { minimumFractionDigits: d, maximumFractionDigits: d });
}
