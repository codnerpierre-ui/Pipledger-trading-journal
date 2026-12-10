/**
 * Fill in actual figures for Forex Factory calendar events from FinancialJuice's
 * public RSS, which posts each release as
 * "US Initial Jobless Claims Actual 218K (Forecast 225K, Previous 221K)".
 * A release is matched to an event of the same currency released at about the
 * same time whose forecast or previous figure is the same (and whose name agrees,
 * when several events share a figure).
 */

import { numeric, type CalEvent } from "./econ-calendar";
import { releaseCurrency, type Release } from "./squawk";

export interface TimedRelease extends Release {
  date: string; // ISO time FinancialJuice posted it
  currencies: string[];
}

const SYNONYMS: [RegExp, string][] = [
  [/\bm\/m\b|\bmom\b|month[- ]on[- ]month/g, " mom "],
  [/\by\/y\b|\byoy\b|year[- ]on[- ]year/g, " yoy "],
  [/\bq\/q\b|\bqoq\b|quarter[- ]on[- ]quarter/g, " qoq "],
  [/\binflation rate\b|\bconsumer prices?\b|\bcpi\b/g, " cpi "],
  [/\bproducer prices?\b|\bppi\b/g, " ppi "],
  [/\bjobless claims\b|\bunemployment claims\b|\binitial claims\b/g, " claims "],
  [/\bnon[- ]?farm (payrolls|employment change)\b|\bnfp\b/g, " nfp "],
  [/\bgross domestic product\b|\bgdp\b/g, " gdp "],
  [/\bpurchasing managers'? index\b|\bpmi\b/g, " pmi "],
  [/\bbusiness survey index\b|\bbsi\b/g, " bsi "],
  [/\bhouse price balance\b|\bhousing survey\b/g, " housing "],
];
const STOP = new Set(["us", "uk", "the", "of", "and", "a", "s", "sa", "nsa", "prelim", "final", "flash", "rate", "index", "change",
  "eurozone", "euro", "area", "germany", "german", "france", "french", "italy", "italian", "spain", "spanish", "japan", "japanese",
  "australia", "australian", "new", "zealand", "canada", "canadian", "switzerland", "swiss", "united", "states", "kingdom"]);

export function tokens(title: string): Set<string> {
  let s = ` ${title.toLowerCase()} `;
  for (const [re, to] of SYNONYMS) s = s.replace(re, to);
  return new Set(s.split(/[^a-z0-9]+/).filter((w) => w && !STOP.has(w)));
}

const same = (a: string | null, b: string | null) => {
  const x = numeric(a);
  const y = numeric(b);
  return x != null && y != null && Math.abs(x - y) < 1e-9;
};

function score(e: CalEvent, r: TimedRelease): number {
  const fc = same(e.forecast, r.forecast);
  const pv = same(e.previous, r.previous);
  if (!fc && !pv) return 0; // a number must agree, names alone are too loose
  const a = tokens(e.title);
  const b = tokens(r.event);
  let s = (fc ? 2 : 0) + (pv ? 2 : 0);
  for (const w of a) if (b.has(w)) s += 1;
  // "Core CPI" is a different release from "CPI"; m/m is different from y/y.
  for (const w of ["core", "mom", "yoy", "qoq"]) if (a.has(w) !== b.has(w)) s -= 3;
  return s;
}

/**
 * For each release, the best-matching event id. Releases are posted at or just
 * after the scheduled time, so only events from 3 minutes before to 30 minutes
 * before the post are considered. Ties are skipped rather than guessed.
 */
export function matchActuals(events: CalEvent[], releases: TimedRelease[]): Map<string, { actual: string; at: string }> {
  const out = new Map<string, { actual: string; at: string }>();
  for (const r of releases) {
    const at = Date.parse(r.date);
    const ccy = releaseCurrency(r.event) ?? r.currencies[0] ?? null;
    if (!Number.isFinite(at) || !ccy) continue;
    const ranked = events
      .filter((e) => !e.allDay && e.currency === ccy && !out.has(e.id))
      .filter((e) => {
        const t = Date.parse(e.time);
        return at >= t - 3 * 60_000 && at <= t + 30 * 60_000;
      })
      .map((e) => ({ e, s: score(e, r) }))
      .filter((x) => x.s > 0)
      .sort((x, y) => y.s - x.s);
    // A figure must agree plus the name, unless it's the only event a figure agrees with.
    if (ranked.length > 1 && ranked[0].s < 3) continue;
    if (ranked.length === 0 || (ranked[1] && ranked[1].s === ranked[0].s)) continue;
    out.set(ranked[0].e.id, { actual: r.actual, at: r.date });
  }
  return out;
}
