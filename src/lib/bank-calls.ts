/**
 * "Bank trades": what the big banks are saying about currencies and rates, picked out
 * of the free InvestingLive and FinancialJuice headline feeds. A headline counts when
 * it names a bank and is about FX, rates or gold (not a stock call). When it names a
 * pair and a direction ("Goldman goes long EUR/USD", "MS recommends selling USD/JPY")
 * it is marked as a trade with that side.
 */
import { currenciesIn } from "./rss";

const BANKS: [string, RegExp][] = [
  ["Goldman Sachs", /\bgoldman\b/i],
  ["JPMorgan", /\b(j\.?\s?p\.?\s?morgan|jpmorgan|jpm)\b/i],
  ["Morgan Stanley", /\bmorgan stanley\b/i],
  ["Citi", /\bciti(group|bank)?\b/i],
  ["Bank of America", /\b(bofa|bank of america|boa merrill|merrill lynch)\b/i],
  ["UBS", /\bUBS\b/],
  ["Barclays", /\bbarclays\b/i],
  ["Deutsche Bank", /\bdeutsche bank\b/i],
  ["HSBC", /\bHSBC\b/i],
  ["ING", /\bING\b/],
  ["Nomura", /\bnomura\b/i],
  ["MUFG", /\bMUFG\b/i],
  ["Societe Generale", /\b(socgen|soci[eé]t[eé] g[eé]n[eé]rale|SocGen)\b/i],
  ["BNP Paribas", /\bBNP\b/i],
  ["Credit Agricole", /\bcr[eé]dit agricole\b/i],
  ["Danske Bank", /\bdanske\b/i],
  ["Rabobank", /\brabobank\b/i],
  ["Commerzbank", /\bcommerzbank\b/i],
  ["Scotiabank", /\bscotiabank\b/i],
  ["TD Securities", /\b(TD Securities|TD)\b/],
  ["RBC", /\bRBC\b/],
  ["BMO", /\bBMO\b/],
  ["CIBC", /\bCIBC\b/],
  ["Westpac", /\bwestpac\b/i],
  ["ANZ", /\bANZ\b/],
  ["NAB", /\bNAB\b/],
  ["CBA", /\b(CBA|commonwealth bank)\b/],
  ["Wells Fargo", /\bwells fargo\b/i],
  ["Standard Chartered", /\b(standard chartered|stanchart)\b/i],
  ["Nordea", /\bnordea\b/i],
  ["SEB", /\bSEB\b/],
  ["Natixis", /\bnatixis\b/i],
  ["Mizuho", /\bmizuho\b/i],
  ["Jefferies", /\bjefferies\b/i],
  ["Macquarie", /\bmacquarie\b/i],
  ["Julius Baer", /\bjulius b[aä]er\b/i],
];

const MACRO = /\b(fed|fomc|ecb|boe|boj|rba|rbnz|boc|snb|rate (hike|cut)s?|hikes?|cuts?|rates?|inflation|dollar|euro|yen|sterling|pound|aussie|kiwi|loonie|franc|gold|fx|forex|currenc(y|ies)|recession|gdp|treasur(y|ies)|yields?)\b/i;
const STOCKS = /\b(shares|stocks?|earnings|price target|target price|overweight|underweight|upgrade[sd]?|downgrade[sd]?|equit(y|ies)|ipo|s&p|nasdaq|dow)\b/i;
/** Stock-call words that also rule out a headline with no currency in it ("cuts Micron target"). */
const STOCK_TARGET = /\b(cuts?|raises?|lifts?|lowers?|trims?)\s+(\S+\s+){1,3}target\b/i;
const CCY = "(EUR|GBP|USD|JPY|AUD|NZD|CAD|CHF|XAU)";
const PAIR = new RegExp(`\\b${CCY}\\s?\\/?\\s?${CCY}\\b`, "i");
const LONG = /\b(long|buy|buys|buying|bought|bullish|go(es)? long|upside)\b/i;
const SHORT = /\b(short|sell|sells|selling|sold|bearish|go(es)? short|downside)\b/i;
const TRADE = /\b(long|short|buy|sell|trade|recommend\w*|enter\w*|position|target|stop)\b/i;

export interface BankCall {
  id: string;
  bank: string;
  text: string;
  link: string;
  source: string;
  date: string; // ISO
  currencies: string[];
  /** Set when the headline is a trade on a pair, e.g. "EURUSD". */
  pair: string | null;
  side: "long" | "short" | null;
}

/** The first bank named in a headline, or null. */
export function bankIn(text: string): string | null {
  let best: { name: string; at: number } | null = null;
  for (const [name, re] of BANKS) {
    const m = re.exec(text);
    if (m && (!best || m.index < best.at)) best = { name, at: m.index };
  }
  return best?.name ?? null;
}

/** A bank call from a headline, or null when it isn't one about FX, rates or gold. */
export function toBankCall(it: { id: string; text: string; link: string; source: string; date: string | null }): BankCall | null {
  if (!it.date) return null;
  const bank = bankIn(it.text);
  if (!bank) return null;
  const currencies = currenciesIn(it.text);
  if (currencies.length === 0 && (!MACRO.test(it.text) || STOCKS.test(it.text) || STOCK_TARGET.test(it.text))) return null;
  if (STOCKS.test(it.text) && !PAIR.test(it.text)) return null;
  const m = PAIR.exec(it.text);
  const pair = m && m[1].toUpperCase() !== m[2].toUpperCase() ? `${m[1]}${m[2]}`.toUpperCase() : null;
  const long = LONG.test(it.text);
  const short = SHORT.test(it.text);
  const side = pair && TRADE.test(it.text) && long !== short ? (long ? "long" : "short") : null;
  return { id: it.id, bank, text: it.text, link: it.link, source: it.source, date: it.date, currencies, pair: side ? pair : null, side };
}
