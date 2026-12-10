/**
 * Real-time headline wire ("squawk") for the News page: FinancialJuice and
 * InvestingLive, newest first. Data releases like
 * "UK RICS Housing Survey Actual -41 (Forecast -38, Previous -36)" are parsed so
 * the page can show whether they beat or missed and what that usually means.
 */

import { outlook, type Outlook } from "./econ-calendar";
import { currenciesIn } from "./rss";

export const SQUAWK_SOURCES = [
  { id: "financialjuice", name: "FinancialJuice", short: "FJ", url: "https://www.financialjuice.com/feed.ashx?xy=rss", home: "https://www.financialjuice.com" },
  { id: "investinglive", name: "InvestingLive", short: "IL", url: "https://investinglive.com/feed/", home: "https://investinglive.com" },
] as const;

export interface Release {
  event: string;
  actual: string;
  forecast: string | null;
  previous: string | null;
  outlook: Outlook | null;
}

export interface SquawkItem {
  id: string;
  source: string;
  sourceShort: string;
  text: string;
  link: string;
  date: string | null;
  currencies: string[];
  important: boolean;
  release: Release | null;
}

/** "FinancialJuice: UK CPI…" → "UK CPI…" */
export function cleanHeadline(title: string): string {
  return title.replace(/^\s*(financialjuice|investinglive)\s*:\s*/i, "").trim();
}

const NA = (v: string | undefined) => (!v || v.trim() === "-" || v.trim() === "" ? null : v.trim());

/** "<event> Actual <a> (Forecast <f>, Previous <p>)" → parts, or null for an ordinary headline. */
export function parseRelease(text: string): Release | null {
  const m = text.match(/^(.*?)\s+Actual\s+([^\s(]+)\s*\(\s*Forecast\s+([^,)]*?)\s*,\s*Previous\s+([^)]*?)\s*\)/i);
  if (!m) return null;
  const [, event, actual, forecast, previous] = m;
  // "Previous 2,290 ,Revision 2,700" → "2,290"
  const prev = previous.split(/\s*,\s*revision\b/i)[0];
  const release = { event: event.trim(), actual: actual.trim(), forecast: NA(forecast), previous: NA(prev) };
  return { ...release, outlook: outlook({ title: release.event, actual: release.actual, forecast: release.forecast, previous: release.previous }) };
}

/** Which currency a release belongs to, from the country at the start of its name. */
const COUNTRY_CCY: [RegExp, string][] = [
  [/^(us|u\.s\.|united states)\b/i, "USD"], [/^(uk|britain|united kingdom)\b/i, "GBP"], [/^(eurozone|euro area|ez|germany|german|france|french|italy|italian|spain|spanish)\b/i, "EUR"],
  [/^(japan|japanese)\b/i, "JPY"], [/^(australia|australian)\b/i, "AUD"], [/^(new zealand)\b/i, "NZD"], [/^(canada|canadian)\b/i, "CAD"], [/^(switzerland|swiss)\b/i, "CHF"],
];

export function releaseCurrency(event: string): string | null {
  return COUNTRY_CCY.find(([re]) => re.test(event.trim()))?.[1] ?? null;
}

const IMPORTANT = /\b(breaking|fed|fomc|powell|ecb|lagarde|boe|bailey|boj|ueda|rba|boc|snb|rbnz|cpi|inflation|non-?farm|payrolls|nfp|gdp|rate decision|interest rate|tariffs?|white house|trump|intervention|unemployment rate|retail sales|pmi)\b/i;

export function toSquawk(source: (typeof SQUAWK_SOURCES)[number], it: { title: string; link: string; date: string | null; summary: string }): SquawkItem {
  const text = cleanHeadline(it.title);
  const release = parseRelease(text);
  const ccy = release ? releaseCurrency(release.event) : null;
  const currencies = [...new Set([...(ccy ? [ccy] : []), ...currenciesIn(text)])];
  return {
    id: `${source.id}:${it.link}`,
    source: source.name,
    sourceShort: source.short,
    text,
    link: it.link,
    date: it.date,
    currencies,
    important: IMPORTANT.test(text),
    release,
  };
}
