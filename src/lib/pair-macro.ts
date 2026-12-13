import { BT_BY_ID } from "./backtest";
/**
 * Fundamentals for one pair on the live chart: the two currencies' macro readings
 * side by side with which one each favours, and the economic events to mark on the chart.
 */
import type { CalEvent } from "./econ-calendar";
import { MACRO_CCYS, type MacroCcy, type MacroData } from "./macro";

export interface ChartEvent {
  id: string;
  t: number; // unix seconds
  currency: string;
  title: string;
  impact: "high" | "medium" | "low" | "holiday";
  actual: string | null;
  forecast: string | null;
  previous: string | null;
}

const isMacro = (c: string): c is MacroCcy => (MACRO_CCYS as readonly string[]).includes(c);

/** The two sides of a chart symbol, e.g. "EURUSD" → ["EUR", "USD"]; gold counts as "XAU". Null for indices etc. */
export function pairSides(symbol: string): [string, string] | null {
  if (!/^[A-Z]{6}$/.test(symbol)) return null;
  const a = symbol.slice(0, 3);
  const b = symbol.slice(3);
  if ((isMacro(a) || a === "XAU") && isMacro(b)) return [a, b];
  return null;
}

/** Currencies whose economic events move a market: both sides of a pair, USD for gold, oil, US indices and bitcoin, EUR for the DAX. */
export function eventCurrencies(symbol: string): string[] {
  const sides = pairSides(symbol);
  if (sides) return sides.filter((c) => isMacro(c));
  const local: Record<string, string> = { GER40: "EUR", FRA40: "EUR", EU50: "EUR", UK100: "GBP", JP225: "JPY", AUS200: "AUD" };
  if (local[symbol]) return [local[symbol]];
  if (symbol === "HK50") return [];
  // US indices, the dollar index, metals, energy, crypto, US stocks, ETFs and futures move on US data.
  const group = BT_BY_ID.get(symbol)?.group;
  if (group && group !== "Forex") return ["USD"];
  return [];
}

/** Releases important enough to mark on a chart, for stored releases that carry no impact rating. */
export const MAJOR_RELEASE = /\b(cpi|inflation|non-?farm|payrolls|unemployment rate|gdp|retail sales|interest rate|rate decision|rate statement|cash rate|bank rate|policy rate|official bank rate|pmi|employment change|claimant count|core pce|pce price)\b/i;

/**
 * Events for a chart: this week's calendar (high and medium impact) plus earlier stored
 * releases of the major data, for the given currencies, oldest first, without duplicates.
 */
export function chartEvents(
  ccys: string[],
  week: CalEvent[],
  stored: { id: string; title: string; currency: string; time: string; previous: string | null; actual: string }[],
): ChartEvent[] {
  const want = new Set(ccys);
  const out = new Map<string, ChartEvent>();
  for (const s of stored) {
    if (!want.has(s.currency) || !MAJOR_RELEASE.test(s.title)) continue;
    const t = Math.floor(Date.parse(s.time) / 1000);
    if (Number.isFinite(t)) out.set(s.id, { id: s.id, t, currency: s.currency, title: s.title, impact: "high", actual: s.actual, forecast: null, previous: s.previous });
  }
  for (const e of week) {
    if (!want.has(e.currency) || e.allDay || (e.impact !== "high" && e.impact !== "medium")) continue;
    const t = Math.floor(Date.parse(e.time) / 1000);
    if (Number.isFinite(t)) out.set(e.id, { id: e.id, t, currency: e.currency, title: e.title, impact: e.impact, actual: e.actual, forecast: e.forecast, previous: e.previous });
  }
  return [...out.values()].sort((a, b) => a.t - b.t);
}

export type Edge = "base" | "quote" | null;

export interface PairRow {
  key: "rate" | "cpi" | "real" | "unemployment" | "gdp" | "cot";
  base: number | null;
  quote: number | null;
  /** Which currency the reading favours; null when it can't be said (or for inflation, which cuts both ways). */
  edge: Edge;
}

const lastOf = (d: MacroData | null, c: string, k: "rate" | "cpi" | "unemployment" | "gdp") =>
  d && isMacro(c) ? d[c]?.[k]?.points.at(-1)?.value ?? null : null;

/** Side-by-side readings. Higher rates, real rates, growth and fund positioning favour a currency; higher unemployment counts against it. */
export function pairRows(base: string, quote: string, data: MacroData | null, cot: Partial<Record<string, number | null>>): PairRow[] {
  const cmp = (a: number | null, b: number | null, higherGood: boolean, minGap = 0): Edge => {
    if (a == null || b == null || Math.abs(a - b) <= minGap) return null;
    return (a > b) === higherGood ? "base" : "quote";
  };
  const row = (key: PairRow["key"], a: number | null, b: number | null, edge: Edge): PairRow => ({ key, base: a, quote: b, edge });
  const rA = lastOf(data, base, "rate");
  const rB = lastOf(data, quote, "rate");
  const iA = lastOf(data, base, "cpi");
  const iB = lastOf(data, quote, "cpi");
  const realA = rA != null && iA != null ? Math.round((rA - iA) * 100) / 100 : null;
  const realB = rB != null && iB != null ? Math.round((rB - iB) * 100) / 100 : null;
  const uA = lastOf(data, base, "unemployment");
  const uB = lastOf(data, quote, "unemployment");
  const gA = lastOf(data, base, "gdp");
  const gB = lastOf(data, quote, "gdp");
  const cA = cot[base] ?? null;
  const cB = cot[quote] ?? null;
  return [
    row("rate", rA, rB, cmp(rA, rB, true, 0.05)),
    row("cpi", iA, iB, null),
    row("real", realA, realB, cmp(realA, realB, true, 0.1)),
    row("unemployment", uA, uB, cmp(uA, uB, false, 0.1)),
    row("gdp", gA, gB, cmp(gA, gB, true, 0.05)),
    row("cot", cA, cB, cmp(cA, cB, true, 10)),
  ];
}

/** Overall lean: how many readings favour each side, and what that means for the pair. */
export function pairLean(rows: PairRow[]): { base: number; quote: number; bias: "bullish" | "bearish" | "mixed" } {
  const base = rows.filter((r) => r.edge === "base").length;
  const quote = rows.filter((r) => r.edge === "quote").length;
  return { base, quote, bias: base > quote ? "bullish" : quote > base ? "bearish" : "mixed" };
}
