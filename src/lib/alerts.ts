// Price alerts and the watchlist. Pure helpers, shared by the API and the pages.
import type { Candle } from "./backtest";
import { chartInstrument } from "./live-chart";

export const MAX_ALERTS = 50;
export const MAX_WATCHLIST = 30;
export const DEFAULT_WATCHLIST = ["EURUSD", "GBPUSD", "USDJPY", "XAUUSD", "NAS100", "BTCUSD"];

export const ALERT_SELECT = { id: true, symbol: true, price: true, direction: true, note: true, createdAt: true, triggeredAt: true, triggeredPrice: true, seenAt: true } as const;

export interface WatchQuote {
  price: number;
  change: number | null; // over 24 hours, as a fraction
  high: number;
  low: number;
  spark: number[];
  time: number;
  chg?: { m5: number | null; h1: number | null; h4: number | null; d1: number | null }; // fractions over each span
}

export type AlertDirection = "above" | "below";

/** An alert fires when price reaches the level from the side it started on. */
export const directionFor = (level: number, current: number): AlertDirection => (level >= current ? "above" : "below");

/** Did any of these candles reach the level? Returns the first touching bar, or null. */
export function crossing(direction: AlertDirection, level: number, candles: Candle[], since: number): Candle | null {
  for (const k of candles) {
    if (k.t + 60 < since) continue; // allow the bar that was forming when the alert was set
    if (direction === "above" ? k.h >= level : k.l <= level) return k;
  }
  return null;
}

/** Watchlist symbols from the browser: known markets, no duplicates, capped. */
export function cleanWatchlist(raw: unknown): string[] | null {
  if (!Array.isArray(raw)) return null;
  const out: string[] = [];
  for (const s of raw) {
    const inst = typeof s === "string" ? chartInstrument(s) : null;
    if (inst && !out.includes(inst.id)) out.push(inst.id);
    if (out.length >= MAX_WATCHLIST) break;
  }
  return out;
}

export interface AlertInput { symbol: string; price: number; note: string | null }

export function cleanAlert(raw: unknown): AlertInput | null {
  const r = (raw ?? {}) as Record<string, unknown>;
  const inst = typeof r.symbol === "string" ? chartInstrument(r.symbol) : null;
  const price = typeof r.price === "number" ? r.price : Number(r.price);
  if (!inst || !Number.isFinite(price) || price <= 0 || price > 1e7) return null;
  const note = typeof r.note === "string" && r.note.trim() ? r.note.trim().slice(0, 120) : null;
  return { symbol: inst.id, price: +price.toFixed(inst.digits), note };
}

/** "EURUSD crossed above 1.09000" */
export function alertTitle(a: { symbol: string; direction: string; price: number }): string {
  const inst = chartInstrument(a.symbol);
  return `${a.symbol} ${a.direction === "above" ? "rose to" : "fell to"} ${inst ? a.price.toFixed(inst.digits) : a.price}`;
}

/** Close about 24 hours ago, for the change column. */
/** Change (a fraction) from the close `span` seconds before the latest candle. */
export function changeOver(candles: Candle[], price: number, lastT: number, span: number): number | null {
  let ref: Candle | null = null;
  for (const k of candles) { if (k.t <= lastT - span) ref = k; else break; }
  return ref && ref.c ? (price - ref.c) / ref.c : null;
}

export function dayChange(candles: Candle[], price: number, nowSec: number): number | null {
  const ref = candles.find((k) => k.t >= nowSec - 86400);
  return ref ? (price - ref.o) / ref.o : null;
}
