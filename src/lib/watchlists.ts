/**
 * Several named watchlists, each with the trader's own sections.
 * A list's items are symbols and section headers ("#Majors") in display order.
 */
import { chartInstrument } from "./live-chart";

export const MAX_LISTS = 12;
export const MAX_LIST_ITEMS = 60;
export const SECTION = "#";

export interface Watchlist { id: string; name: string; items: string[] }
export interface Watchlists { lists: Watchlist[]; active: string }

const cleanName = (v: unknown, fallback: string) => (typeof v === "string" ? v.replace(/[\u0000-\u001f]/g, "").trim().slice(0, 40) : "") || fallback;

/** Keep only valid lists: known markets, named sections, no repeats, within the limits. */
export function cleanWatchlists(raw: unknown): Watchlists | null {
  const r = raw as { lists?: unknown; active?: unknown } | null;
  if (!r || !Array.isArray(r.lists)) return null;
  const lists: Watchlist[] = [];
  const ids = new Set<string>();
  for (const l of r.lists.slice(0, MAX_LISTS)) {
    const o = (l ?? {}) as Record<string, unknown>;
    let id = typeof o.id === "string" && /^[a-z0-9-]{1,24}$/i.test(o.id) ? o.id : `l${lists.length + 1}`;
    while (ids.has(id)) id += "x";
    ids.add(id);
    const items: string[] = [];
    const seen = new Set<string>();
    for (const it of Array.isArray(o.items) ? o.items : []) {
      if (items.length >= MAX_LIST_ITEMS || typeof it !== "string") continue;
      if (it.startsWith(SECTION)) { items.push(SECTION + cleanName(it.slice(1), "Section")); continue; }
      const inst = chartInstrument(it);
      if (inst && !seen.has(inst.id)) { seen.add(inst.id); items.push(inst.id); }
    }
    lists.push({ id, name: cleanName(o.name, `Watchlist ${lists.length + 1}`), items });
  }
  if (!lists.length) return null;
  const active = typeof r.active === "string" && lists.some((l) => l.id === r.active) ? r.active : lists[0].id;
  return { lists, active };
}

/** The saved lists, or one list made from the old single watchlist. */
export function loadWatchlists(saved: unknown, legacy: string[], fallback: string[]): Watchlists {
  return cleanWatchlists(saved) ?? { lists: [{ id: "main", name: "Watchlist", items: legacy.length ? legacy : fallback }], active: "main" };
}

export const symbolsOf = (l: Watchlist) => l.items.filter((s) => !s.startsWith(SECTION));
export const isSection = (s: string) => s.startsWith(SECTION);

/** The list in sections: symbols before the first header go in an unnamed section. */
export function sectionsOf(items: string[]): { name: string | null; at: number; symbols: string[] }[] {
  const out: { name: string | null; at: number; symbols: string[] }[] = [];
  items.forEach((it, i) => {
    if (isSection(it)) out.push({ name: it.slice(1), at: i, symbols: [] });
    else {
      if (!out.length) out.push({ name: null, at: -1, symbols: [] });
      out[out.length - 1].symbols.push(it);
    }
  });
  return out;
}

/** Swap an item with its neighbour (a symbol can move into the next or previous section). */
export function moveItem(items: string[], index: number, step: -1 | 1): string[] {
  const j = index + step;
  if (index < 0 || j < 0 || j >= items.length) return items;
  const next = [...items];
  [next[index], next[j]] = [next[j], next[index]];
  return next;
}

/**
 * Symbols from a .txt or .csv file: commas, spaces or new lines between them, exchange prefixes
 * ("OANDA:EURUSD") dropped, "###Name" (TradingView's export) or "#Name" for a section.
 */
export function parseListFile(text: string): string[] {
  const out: string[] = [];
  const seen = new Set<string>();
  for (const raw of text.split(/[\n\r,;\t]+/)) {
    const t = raw.trim();
    if (!t) continue;
    if (t.startsWith("#")) { const n = t.replace(/^#+/, "").trim(); if (n) out.push(SECTION + n.slice(0, 40)); continue; }
    for (const word of t.split(/\s+/)) {
      const inst = chartInstrument(word.replace(/^[A-Z0-9_]+:/i, "").replace(/[^A-Za-z0-9]/g, ""));
      if (inst && !seen.has(inst.id)) { seen.add(inst.id); out.push(inst.id); }
    }
    if (out.length >= MAX_LIST_ITEMS) break;
  }
  return out.slice(0, MAX_LIST_ITEMS);
}

/** A list as text that TradingView and PipLedger both read: "###Majors,EURUSD,GBPUSD". */
export const listToText = (l: Watchlist) => l.items.map((it) => (isSection(it) ? `###${it.slice(1)}` : it)).join(",");

/* ── Columns ── */

export type ChangeOver = "m5" | "h1" | "h4" | "d1";
export const CHANGE_OVER: ChangeOver[] = ["m5", "h1", "h4", "d1"];
export const CHANGE_LABEL: Record<ChangeOver, string> = { m5: "5m", h1: "1h", h4: "4h", d1: "24h" };
export type WatchCol = "last" | "chg" | "pct" | "pct1h" | "pct4h" | "pct24h" | "high" | "low" | "range";
export const WATCH_COLS: WatchCol[] = ["last", "chg", "pct", "pct1h", "pct4h", "pct24h", "high", "low", "range"];
export const COL_LABEL: Record<WatchCol, string> = { last: "Last", chg: "Chg", pct: "Chg%", pct1h: "Chg% 1h", pct4h: "Chg% 4h", pct24h: "Chg% 24h", high: "24h high", low: "24h low", range: "24h range" };
export const DEFAULT_COLS: WatchCol[] = ["last", "chg", "pct"];

export function cleanCols(raw: unknown): WatchCol[] {
  const v = Array.isArray(raw) ? WATCH_COLS.filter((c) => raw.includes(c)) : [];
  return v.length ? v : DEFAULT_COLS;
}
