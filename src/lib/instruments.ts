// What can be journaled: forex, metals, energy, index CFDs, crypto, futures, or any other symbol.
// Resolves what traders type ("crude oil", "US100.cash", "XAUUSDm", "NQZ6") to one symbol,
// with the pip size and the contract size used to value a move.

export type InstrumentKind = "forex" | "metal" | "energy" | "index" | "crypto" | "future" | "other";

export interface Instrument {
  /** The symbol stored on the trade, e.g. "EURUSD", "USOIL", "NAS100", "NQ". */
  symbol: string;
  kind: InstrumentKind;
  label: string;
  /** Price step counted as one "pip" (a point for indices and futures). */
  pip: number;
  /** Units per 1.0 lot (or $ per point for futures); null when we can't know it. */
  contract: number | null;
  /** What one unit of `contract` is, for the form's hint. */
  unit: string;
  /** Currency the price is quoted in. */
  quote: string;
}

const CCY = new Set(["USD", "EUR", "GBP", "JPY", "AUD", "NZD", "CAD", "CHF", "SGD", "HKD", "NOK", "SEK", "DKK", "PLN", "ZAR", "MXN", "TRY", "CNH", "HUF", "CZK", "ILS", "THB"]);

type Spec = Omit<Instrument, "symbol"> & { aliases: string[] };

const SPECS: Record<string, Spec> = {
  XAUUSD: { kind: "metal", label: "Gold", pip: 0.1, contract: 100, unit: "oz", quote: "USD", aliases: ["GOLD", "XAU"] },
  XAGUSD: { kind: "metal", label: "Silver", pip: 0.01, contract: 5000, unit: "oz", quote: "USD", aliases: ["SILVER", "XAG"] },
  XPTUSD: { kind: "metal", label: "Platinum", pip: 0.1, contract: 100, unit: "oz", quote: "USD", aliases: ["PLATINUM"] },
  USOIL: { kind: "energy", label: "WTI crude oil", pip: 0.01, contract: 1000, unit: "barrels", quote: "USD", aliases: ["WTI", "WTIUSD", "XTIUSD", "USOUSD", "CRUDE", "CRUDEOIL", "OIL", "USCRUDE", "WTICOUSD", "OILWTI"] },
  UKOIL: { kind: "energy", label: "Brent crude oil", pip: 0.01, contract: 1000, unit: "barrels", quote: "USD", aliases: ["BRENT", "XBRUSD", "UKOUSD", "BRENTOIL", "BCOUSD", "OILBRENT"] },
  NATGAS: { kind: "energy", label: "Natural gas", pip: 0.001, contract: 10000, unit: "MMBtu", quote: "USD", aliases: ["NGAS", "XNGUSD", "NATURALGAS", "NATGASUSD"] },
  US30: { kind: "index", label: "Dow Jones", pip: 1, contract: 1, unit: "$ per point", quote: "USD", aliases: ["DJ30", "DOW", "DOWJONES", "WS30", "DJI", "USA30", "US30USD", "DJIA"] },
  NAS100: { kind: "index", label: "Nasdaq 100", pip: 1, contract: 1, unit: "$ per point", quote: "USD", aliases: ["US100", "NDX", "USTEC", "NASDAQ", "NAS", "NASDAQ100", "USTECH", "NAS100USD", "TECH100"] },
  SPX500: { kind: "index", label: "S&P 500", pip: 1, contract: 1, unit: "$ per point", quote: "USD", aliases: ["US500", "SPX", "SP500", "SPX500USD", "USA500"] },
  US2000: { kind: "index", label: "Russell 2000", pip: 1, contract: 1, unit: "$ per point", quote: "USD", aliases: ["RUSSELL", "RUSSELL2000", "RUT", "US2000USD"] },
  GER40: { kind: "index", label: "DAX", pip: 1, contract: 1, unit: "€ per point", quote: "EUR", aliases: ["DE40", "DAX", "GER30", "DE30", "DAX40", "GER40EUR", "DE30EUR"] },
  UK100: { kind: "index", label: "FTSE 100", pip: 1, contract: 1, unit: "£ per point", quote: "GBP", aliases: ["FTSE", "FTSE100", "UK100GBP"] },
  FRA40: { kind: "index", label: "CAC 40", pip: 1, contract: 1, unit: "€ per point", quote: "EUR", aliases: ["CAC", "CAC40", "FR40"] },
  EU50: { kind: "index", label: "Euro Stoxx 50", pip: 1, contract: 1, unit: "€ per point", quote: "EUR", aliases: ["STOXX50", "EUSTX50", "SX5E", "EURO50"] },
  JP225: { kind: "index", label: "Nikkei 225", pip: 1, contract: 1, unit: "¥ per point", quote: "JPY", aliases: ["NIKKEI", "JPN225", "NI225", "NIKKEI225"] },
  AUS200: { kind: "index", label: "ASX 200", pip: 1, contract: 1, unit: "A$ per point", quote: "AUD", aliases: ["ASX200", "AU200"] },
  HK50: { kind: "index", label: "Hang Seng", pip: 1, contract: 1, unit: "HK$ per point", quote: "HKD", aliases: ["HSI", "HANGSENG", "HK33"] },
  BTCUSD: { kind: "crypto", label: "Bitcoin", pip: 1, contract: 1, unit: "BTC", quote: "USD", aliases: ["BTC", "BITCOIN", "BTCUSDT", "BTCUSDC", "XBTUSD"] },
  ETHUSD: { kind: "crypto", label: "Ethereum", pip: 0.1, contract: 1, unit: "ETH", quote: "USD", aliases: ["ETH", "ETHEREUM", "ETHUSDT", "ETHUSDC"] },
  SOLUSD: { kind: "crypto", label: "Solana", pip: 0.01, contract: 1, unit: "SOL", quote: "USD", aliases: ["SOL", "SOLANA", "SOLUSDT"] },
  XRPUSD: { kind: "crypto", label: "XRP", pip: 0.0001, contract: 1, unit: "XRP", quote: "USD", aliases: ["XRP", "RIPPLE", "XRPUSDT"] },
  LTCUSD: { kind: "crypto", label: "Litecoin", pip: 0.01, contract: 1, unit: "LTC", quote: "USD", aliases: ["LTC", "LITECOIN", "LTCUSDT"] },
  BNBUSD: { kind: "crypto", label: "BNB", pip: 0.1, contract: 1, unit: "BNB", quote: "USD", aliases: ["BNB", "BNBUSDT"] },
  ADAUSD: { kind: "crypto", label: "Cardano", pip: 0.0001, contract: 1, unit: "ADA", quote: "USD", aliases: ["ADA", "CARDANO", "ADAUSDT"] },
  DOGEUSD: { kind: "crypto", label: "Dogecoin", pip: 0.00001, contract: 1, unit: "DOGE", quote: "USD", aliases: ["DOGE", "DOGECOIN", "DOGEUSDT"] },
};

/** US futures: $ per 1.0 point for one contract. Month codes (NQZ6, ESH2027, CL1!) are dropped. */
const FUTURES: Record<string, { label: string; perPoint: number; pip: number }> = {
  ES: { label: "E-mini S&P 500 future", perPoint: 50, pip: 0.25 },
  MES: { label: "Micro E-mini S&P 500 future", perPoint: 5, pip: 0.25 },
  NQ: { label: "E-mini Nasdaq 100 future", perPoint: 20, pip: 0.25 },
  MNQ: { label: "Micro E-mini Nasdaq 100 future", perPoint: 2, pip: 0.25 },
  YM: { label: "E-mini Dow future", perPoint: 5, pip: 1 },
  MYM: { label: "Micro E-mini Dow future", perPoint: 0.5, pip: 1 },
  RTY: { label: "E-mini Russell 2000 future", perPoint: 50, pip: 0.1 },
  M2K: { label: "Micro E-mini Russell 2000 future", perPoint: 5, pip: 0.1 },
  CL: { label: "Crude oil future", perPoint: 1000, pip: 0.01 },
  MCL: { label: "Micro crude oil future", perPoint: 100, pip: 0.01 },
  GC: { label: "Gold future", perPoint: 100, pip: 0.1 },
  MGC: { label: "Micro gold future", perPoint: 10, pip: 0.1 },
  SI: { label: "Silver future", perPoint: 5000, pip: 0.005 },
  NG: { label: "Natural gas future", perPoint: 10000, pip: 0.001 },
};

const ALIAS = new Map<string, string>();
for (const [symbol, s] of Object.entries(SPECS)) {
  ALIAS.set(symbol, symbol);
  for (const a of s.aliases) ALIAS.set(a, symbol);
}

/** Uppercase, no spaces or slashes; keeps digits and the usual symbol marks. */
export function cleanSymbol(raw: string): string {
  return raw.toUpperCase().replace(/[\s/]+/g, "").replace(/[^A-Z0-9._!#+-]/g, "");
}

/** Symbols the journal accepts: 1–20 letters, digits and . _ ! - after cleaning. */
export const isSymbol = (s: string) => /^[A-Z0-9][A-Z0-9._!-]{0,19}$/.test(s);

const SUFFIX = /[._#+-]?(CASH|SPOT|PRO|ECN|RAW|STD|STANDARD|MICRO|MINI|ZERO|PLUS|CFD|C|M|I|X|Z|R|E|SB|\+)$/;

function fromSpec(symbol: string): Instrument {
  const { aliases: _aliases, ...s } = SPECS[symbol];
  return { symbol, ...s };
}

/** Everything we know about a symbol; unknown ones keep what was typed, with no contract size. */
export function instrument(raw: string): Instrument {
  const s = cleanSymbol(raw);
  // Exact names and aliases, then without a broker suffix ("US100.cash", "XAUUSDm", "GOLD#").
  for (const candidate of [s, s.replace(SUFFIX, ""), s.replace(/[._#!+-].*$/, "")]) {
    const hit = ALIAS.get(candidate) ?? ALIAS.get(candidate.replace(/[._#!+-]/g, ""));
    if (hit) return fromSpec(hit);
  }
  // Futures with or without a month code.
  const fut = /^(MES|MNQ|MYM|M2K|MCL|MGC|ES|NQ|YM|RTY|CL|GC|SI|NG)([FGHJKMNQUVXZ]\d{1,4}|\d!)?$/.exec(s);
  if (fut) {
    const f = FUTURES[fut[1]];
    return { symbol: fut[1], kind: "future", label: f.label, pip: f.pip, contract: f.perPoint, unit: "$ per point", quote: "USD" };
  }
  // Currency pairs, with any broker suffix after the six letters.
  const fx = /^([A-Z]{3})([A-Z]{3})(?:[._#+-]?[A-Z0-9]{0,6})?$/.exec(s);
  if (fx && CCY.has(fx[1]) && CCY.has(fx[2])) {
    const symbol = fx[1] + fx[2];
    const jpyLike = fx[2] === "JPY" || fx[2] === "HUF";
    return { symbol, kind: "forex", label: `${fx[1]}/${fx[2]}`, pip: jpyLike ? 0.01 : 0.0001, contract: 100_000, unit: fx[1], quote: fx[2] };
  }
  return { symbol: s, kind: "other", label: s, pip: 0.01, contract: null, unit: "units", quote: "USD" };
}

/** Symbols offered in symbol pickers. */
export const SYMBOL_SUGGESTIONS: readonly string[] = [
  "EURUSD", "GBPUSD", "USDJPY", "AUDUSD", "USDCAD", "USDCHF", "NZDUSD", "EURJPY", "GBPJPY", "EURGBP",
  "XAUUSD", "XAGUSD", "USOIL", "UKOIL", "NATGAS",
  "NAS100", "US30", "SPX500", "US2000", "GER40", "UK100", "JP225",
  "BTCUSD", "ETHUSD", "SOLUSD", "XRPUSD",
  "ES", "MES", "NQ", "MNQ", "YM", "CL", "GC",
];
