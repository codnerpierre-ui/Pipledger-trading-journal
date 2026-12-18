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

const NUM = String.raw`[+-]?\d[\d,]*(?:\.\d+)?\s?(?:%|[kmbt]\b)?`;

/**
 * InvestingLive data headlines: "US November existing home sales 3.49m vs 3.65m expected",
 * "US Wholesale inventories 1.0% vs 0.9% estimate. Prior 0.9%". Null for anything else.
 */
export function parseVsHeadline(title: string): Omit<Release, "outlook"> | null {
  const m = title.match(new RegExp(String.raw`^(.*?)\s+(${NUM})\s+vs\.?\s+(${NUM})\s*(?:expected|estimate|est\.?|exp\.?|consensus|forecast)\b`, "i"));
  if (!m) return null;
  const prior = title.match(new RegExp(String.raw`\bprior(?:\s+was)?\s+(${NUM})`, "i"));
  const clean = (v: string) => v.replace(/\s+/g, "").replace(/^\+/, "").replace(/[kmbt]$/, (c) => c.toUpperCase());
  return { event: m[1].replace(/[:,-]\s*$/, "").trim(), actual: clean(m[2]), forecast: clean(m[3]), previous: prior ? clean(prior[1]) : null };
}

/** Each central bank's rate event on Forex Factory, and how headlines name the bank. */
/**
 * early: minutes before the listed time a decision headline still counts. The BoJ has no fixed time: Forex
 * Factory lists a placeholder (03:30 UTC) and the statement can land from about 02:30 UTC.
 */
const RATE_EVENTS: { ccy: string; title: RegExp; bank: RegExp; early?: number }[] = [
  { ccy: "USD", title: /federal funds rate/i, bank: /\b(fed|fomc|federal reserve)\b/i },
  { ccy: "EUR", title: /main refinancing rate|deposit facility rate/i, bank: /\b(ecb|european central bank)\b/i },
  { ccy: "GBP", title: /official bank rate/i, bank: /\b(boe|bank of england)\b/i },
  { ccy: "JPY", title: /boj policy rate/i, bank: /\b(boj|bank of japan)\b/i, early: 150 },
  { ccy: "CAD", title: /overnight rate/i, bank: /\b(boc|bank of canada)\b/i },
  { ccy: "AUD", title: /^cash rate/i, bank: /\b(rba|reserve bank of australia)\b/i },
  { ccy: "NZD", title: /official cash rate/i, bank: /\b(rbnz|reserve bank of new zealand)\b/i },
  { ccy: "CHF", title: /snb policy rate/i, bank: /\b(snb|swiss national bank)\b/i },
];

function fmtLike(value: number, like: string): string {
  const dp = (like.split(".")[1] ?? "").replace(/\D/g, "").length;
  return `${value.toFixed(dp)}${like.trim().endsWith("%") ? "%" : ""}`;
}
/** Forex Factory writes the BoJ's rate as "<1.25%" ("around"): keep the figure only. */
const bare = (v: string) => v.trim().replace(/^[<>~]\s*/, "");

/**
 * The new policy rate from a decision headline such as "Fed hikes rates by 25 basis points
 * to 4.25%", "Bank of Canada leaves rates unchanged, as expected" or
 * "RBA cuts the cash rate by 25 bps". Needs the event's previous (and, for
 * "as expected", its forecast). Null when the headline isn't a decision for this event.
 */
export function rateFromHeadline(e: Pick<CalEvent, "title" | "currency" | "forecast" | "previous">, headline: string): string | null {
  const ev = RATE_EVENTS.find((r) => r.ccy === e.currency && r.title.test(e.title));
  if (!ev || !ev.bank.test(headline)) return null;
  const h = headline.toLowerCase();
  if (!/\brates?\b|\bbps\b|basis points?|\bunchanged\b|\bon hold\b/.test(h)) return null;
  // A preview or comment ("BoJ expected to hike…") is skipped, but words after the decision itself
  // ("BoJ raises rates to 1.5%, says it will keep raising") don't undo it.
  const verb = h.search(/\b(hikes?|raises?|increases?|lifts?|cuts?|lowers?|reduces?|trims?|slashes?|holds?|leaves?|keeps?|pauses?)\b/);
  const lead = verb >= 0 ? h.slice(0, verb) : h;
  if (/\b(expected to|expects?|seen|likely|set to|poised|will|could|may|might|would|preview|bets?|pricing|odds|minutes|speaks?|says|sources?|reportedly|report)\b/.test(lead)) return null;
  if (verb < 0 && /\b(expected to|will|could|may|might|preview|bets?|pricing|odds|minutes|speaks?|says)\b/.test(h)) return null;
  const to = headline.match(/\bto\s+(?:around\s+)?(\d+(?:\.\d+)?)\s*%/i);
  const prev = numeric(e.previous);
  if (to && e.previous) return fmtLike(Number(to[1]), bare(e.previous));
  if (/\bas expected\b/.test(h) && e.forecast) return bare(e.forecast);
  if (prev == null || !e.previous) return null;
  if (/\b(holds?|leaves?|keeps?|unchanged|on hold|pauses?)\b/.test(h)) return bare(e.previous);
  const bps = Number(h.match(/(\d+)\s*(?:basis points?|bps?)\b/)?.[1] ?? 25);
  if (/\b(hikes?|raises?|increases?|lifts?)\b/.test(h)) return fmtLike(prev + bps / 100, bare(e.previous));
  if (/\b(cuts?|lowers?|reduces?|trims?|slashes?)\b/.test(h)) return fmtLike(prev - bps / 100, bare(e.previous));
  return null;
}

/**
 * Rate decisions: match decision headlines posted from the scheduled time (earlier for a bank with no fixed
 * time) to three hours after (a feed can be slow).
 */
export function matchRateDecisions(events: CalEvent[], headlines: { text: string; date: string }[]): Map<string, { actual: string; at: string }> {
  const out = new Map<string, { actual: string; at: string }>();
  for (const e of events) {
    if (e.allDay) continue;
    const t = Date.parse(e.time);
    const early = (RATE_EVENTS.find((r) => r.ccy === e.currency && r.title.test(e.title))?.early ?? 1) * 60_000;
    for (const h of headlines) {
      const at = Date.parse(h.date);
      if (!(at >= t - early && at <= t + 180 * 60_000)) continue;
      const actual = rateFromHeadline(e, h.text);
      if (actual) {
        out.set(e.id, { actual, at: h.date });
        break;
      }
    }
  }
  return out;
}
