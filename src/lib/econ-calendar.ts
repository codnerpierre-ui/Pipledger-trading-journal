/**
 * Economic calendar events from either the Forex Factory weekly feed (free,
 * forecast + previous only) or the Finance Calendar API (with a key: actual,
 * consensus and prior), normalized to one shape for the calendar page.
 */

export type Impact = "high" | "medium" | "low" | "holiday";

export interface CalEvent {
  id: string;
  title: string;
  currency: string; // USD, EUR…
  time: string; // ISO instant
  allDay: boolean;
  impact: Impact;
  actual: string | null;
  forecast: string | null;
  previous: string | null;
  unit: string | null;
  url: string | null;
}

const blank = (v: unknown): string | null => {
  if (v == null) return null;
  const s = String(v).trim();
  return s ? s : null;
};

export function normalizeImpact(raw: unknown): Impact {
  const s = String(raw ?? "").toLowerCase();
  if (s.startsWith("high")) return "high";
  if (s.startsWith("med")) return "medium";
  if (s.includes("holiday")) return "holiday";
  return "low";
}

function slug(s: string) {
  return s.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
}

interface FfRow {
  title?: string;
  country?: string;
  date?: string;
  impact?: string;
  forecast?: string;
  previous?: string;
  actual?: string;
}

/** Forex Factory weekly JSON: [{ title, country: "USD", date: "2026-12-09T14:00:00-05:00", impact, forecast, previous }]. */
export function fromForexFactory(rows: unknown): CalEvent[] {
  if (!Array.isArray(rows)) return [];
  const out: CalEvent[] = [];
  for (const r of rows as FfRow[]) {
    const t = Date.parse(r.date ?? "");
    if (!r.title || !r.country || !Number.isFinite(t)) continue;
    const impact = normalizeImpact(r.impact);
    // FF marks all-day items (holidays, some tentative releases) at local midnight.
    const local = (r.date ?? "").slice(11, 16);
    out.push({
      id: `${r.country}-${slug(r.title)}-${new Date(t).toISOString()}`,
      title: r.title,
      currency: r.country.toUpperCase(),
      time: new Date(t).toISOString(),
      allDay: impact === "holiday" || local === "00:00",
      impact,
      actual: blank(r.actual),
      forecast: blank(r.forecast),
      previous: blank(r.previous),
      unit: null,
      url: null,
    });
  }
  return out;
}

const COUNTRY_CCY: Record<string, string> = {
  US: "USD", GB: "GBP", UK: "GBP", EU: "EUR", EA: "EUR", EZ: "EUR", DE: "EUR", FR: "EUR", IT: "EUR", ES: "EUR", NL: "EUR",
  JP: "JPY", AU: "AUD", NZ: "NZD", CA: "CAD", CH: "CHF", CN: "CNY",
};

interface FcRow {
  id?: string;
  title?: string;
  name?: string;
  country?: string;
  impact?: string;
  release_at_utc?: string;
  time_utc?: string;
  date?: string;
  all_day?: boolean;
  consensus?: string | null;
  prior?: string | null;
  actual?: string | null;
  unit?: string | null;
  url?: string | null;
  category?: string;
}

/** Finance Calendar API /calendar response ({ events: [...] }). */
export function fromFinanceCalendar(json: unknown): CalEvent[] {
  const rows = (json as { events?: FcRow[] } | null)?.events;
  if (!Array.isArray(rows)) return [];
  const out: CalEvent[] = [];
  for (const r of rows) {
    const when = r.release_at_utc ?? r.time_utc ?? (r.date ? `${r.date}T00:00:00Z` : null);
    const t = when ? Date.parse(when) : NaN;
    const ccy = COUNTRY_CCY[(r.country ?? "").toUpperCase()];
    if (!Number.isFinite(t) || !ccy) continue;
    const title = r.name ?? r.title ?? "";
    if (!title) continue;
    out.push({
      id: r.id ?? `${ccy}-${slug(title)}-${new Date(t).toISOString()}`,
      title,
      currency: ccy,
      time: new Date(t).toISOString(),
      allDay: Boolean(r.all_day) || !(r.release_at_utc ?? r.time_utc),
      impact: r.category === "holidays" ? "holiday" : normalizeImpact(r.impact),
      actual: blank(r.actual),
      forecast: blank(r.consensus),
      previous: blank(r.prior),
      unit: blank(r.unit),
      url: r.url ?? null,
    });
  }
  return out;
}

/** Parse "4.25%", "-0.3%", "215K", "1.2M", "56.1" into a number for comparisons. */
export function numeric(v: string | null): number | null {
  if (!v) return null;
  const m = v.replace(/,/g, "").match(/^([<>]?)(-?\d+(?:\.\d+)?)\s*([KMBT%])?/i);
  if (!m) return null;
  const mult = { K: 1e3, M: 1e6, B: 1e9, T: 1e12 }[(m[3] ?? "").toUpperCase() as "K"] ?? 1;
  return Number(m[2]) * mult;
}

/** "above" / "below" / "inline" vs the forecast (or previous when there is no forecast). */
export function surprise(e: Pick<CalEvent, "actual" | "forecast" | "previous">): "above" | "below" | "inline" | null {
  const a = numeric(e.actual);
  const ref = numeric(e.forecast) ?? numeric(e.previous);
  if (a == null || ref == null) return null;
  if (Math.abs(a - ref) < 1e-9) return "inline";
  return a > ref ? "above" : "below";
}

export function dedupeSort(events: CalEvent[]): CalEvent[] {
  const seen = new Map<string, CalEvent>();
  for (const e of events) if (!seen.has(e.id)) seen.set(e.id, e);
  return [...seen.values()].sort((a, b) => a.time.localeCompare(b.time) || a.currency.localeCompare(b.currency));
}

/** The next timed event at or after `now`, for the countdown. */
export function nextEvent(events: CalEvent[], now: Date, impacts: Impact[] = ["high"]): CalEvent | null {
  const t = now.getTime();
  return events.find((e) => !e.allDay && impacts.includes(e.impact) && Date.parse(e.time) >= t) ?? null;
}

/** Releases where a higher number is bad for the currency (more people out of work). */
const INVERTED = /unemployment|jobless|claimant count|\bclaims\b/i;
/** Releases with no usual currency reading: commodity stocks, auctions, speeches, minutes… */
const NO_BIAS = /crude oil|natural gas|inventor|auction|speaks|testif|minutes|press conference|statement|holiday|cftc|rig count|treasury currency report/i;

/** +1 when a higher figure usually lifts the currency, -1 when it usually weighs on it, 0 when there's no usual reading. */
export function higherIsBullish(title: string): 1 | -1 | 0 {
  if (NO_BIAS.test(title)) return 0;
  return INVERTED.test(title) ? -1 : 1;
}

export type Bias = "bullish" | "bearish" | "neutral";

export interface Outlook {
  /** "expected": forecast vs previous, before the release. "result": actual vs forecast (or previous). */
  kind: "expected" | "result";
  dir: "higher" | "lower" | "unchanged";
  /** The usual reading for the event's currency. */
  bias: Bias;
}

function compare(a: number | null, b: number | null): Outlook["dir"] | null {
  if (a == null || b == null) return null;
  if (Math.abs(a - b) < 1e-9) return "unchanged";
  return a > b ? "higher" : "lower";
}

/**
 * What the market expects from a release, and once it's out, how it came in.
 * Before the release: is the forecast above or below the previous figure, and
 * is that usually bullish or bearish for the currency? After: did the actual
 * beat or miss the forecast? Null when the numbers aren't comparable.
 */
export function outlook(e: Pick<CalEvent, "title" | "actual" | "forecast" | "previous">): Outlook | null {
  const actual = numeric(e.actual);
  const ref = numeric(e.forecast) ?? numeric(e.previous);
  const kind: Outlook["kind"] = actual != null ? "result" : "expected";
  const dir = actual != null ? compare(actual, ref) : compare(numeric(e.forecast), numeric(e.previous));
  if (!dir) return null;
  const sign = higherIsBullish(e.title) * (dir === "higher" ? 1 : dir === "lower" ? -1 : 0);
  return { kind, dir, bias: sign > 0 ? "bullish" : sign < 0 ? "bearish" : "neutral" };
}
