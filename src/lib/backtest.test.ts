import { describe, expect, it } from "vitest";
import { trimSpikes, aggregate, fillInBar, orderKind, backtestStats, cleanTrades, hitInBar, parseYahooOhlc, pipsOf, pnlOf, rMultiple, splitTrade, type BtTrade } from "./backtest";

const buy: BtTrade = { id: "a", side: "buy", entry: 1.1, sl: 1.095, sl0: 1.095, tp: 1.11, risk: 100, openT: 0 };
const sell: BtTrade = { id: "b", side: "sell", entry: 1.1, sl: 1.105, sl0: 1.105, tp: 1.09, risk: 100, openT: 0 };

describe("backtest", () => {
  it("parses Yahoo OHLC and skips empty bars", () => {
    const json = { chart: { result: [{ timestamp: [1, 2, 3, 3], indicators: { quote: [{ open: [1, null, 2, 2], high: [1.2, 1, 2.5, 2], low: [0.9, 1, 1.8, 2], close: [1.1, 1, 2.2, 2] }] } }] } };
    expect(parseYahooOhlc(json)).toEqual([{ t: 1, o: 1, h: 1.2, l: 0.9, c: 1.1 }, { t: 3, o: 2, h: 2.5, l: 1.8, c: 2.2 }]);
    expect(parseYahooOhlc(null)).toEqual([]);
  });
  it("makes intraday bars continuous and folds the forming bar into its hour", () => {
    const H = 3600;
    // 10:00, 11:00, then a 6h gap (session break), then 18:00 and a live quote stamped 18:59.
    const json = { chart: { result: [{ timestamp: [10 * H, 11 * H, 18 * H, 18 * H + 3540], indicators: { quote: [{
      open: [1.25, 1.2504, 1.26, 1.2615], high: [1.252, 1.2525, 1.2612, 1.2615], low: [1.249, 1.2502, 1.2598, 1.2615], close: [1.2510, 1.2520, 1.2611, 1.2615] }] } }] } };
    expect(parseYahooOhlc(json, H)).toEqual([
      { t: 10 * H, o: 1.25, h: 1.252, l: 1.249, c: 1.251 },
      { t: 11 * H, o: 1.251, h: 1.2525, l: 1.2502, c: 1.252 }, // opens at the previous close
      { t: 18 * H, o: 1.26, h: 1.2615, l: 1.2598, c: 1.2615 }, // after a gap: own open; 18:59 quote folded in
    ]);
  });

  it("opens daily forex bars at the previous close when asked (chain)", () => {
    const D = 86400;
    // Yahoo's daily forex bars often carry the close as their open.
    const json = { chart: { result: [{ timestamp: [D, 2 * D, 5 * D], indicators: { quote: [{
      open: [1.1, 1.105, 1.098], high: [1.106, 1.108, 1.101], low: [1.098, 1.097, 1.095], close: [1.1, 1.105, 1.098] }] } }] } };
    expect(parseYahooOhlc(json, D, true)).toEqual([
      { t: D, o: 1.1, h: 1.106, l: 1.098, c: 1.1 },
      { t: 2 * D, o: 1.1, h: 1.108, l: 1.097, c: 1.105 },
      { t: 5 * D, o: 1.105, h: 1.105, l: 1.095, c: 1.098 }, // across the weekend too; the high takes in the open
    ]);
    // Without chain (stocks, indices): the feed's own opens.
    expect(parseYahooOhlc(json, D)[1].o).toBe(1.105);
  });

  it("aggregates H1 bars into H4", () => {
    const h = 3600;
    const bars = [0, 1, 2, 3, 4].map((i) => ({ t: i * h, o: i + 1, h: i + 2, l: i, c: i + 1.5 }));
    const h4 = aggregate(bars, 4 * h);
    expect(h4.length).toBe(2);
    expect(h4[0]).toEqual({ t: 0, o: 1, h: 5, l: 0, c: 4.5 });
    expect(h4[1].t).toBe(4 * h);
  });

  it("measures R and pips", () => {
    expect(rMultiple(buy, 1.11)).toBeCloseTo(2);
    expect(rMultiple(sell, 1.105)).toBeCloseTo(-1);
    expect(pipsOf(buy, 1.101, 0.0001)).toBeCloseTo(10);
    expect(pnlOf({ ...buy, exit: 1.11 })).toBe(200);
  });

  it("closes on stop first when a bar touches both levels, and fills gaps at the open", () => {
    expect(hitInBar(buy, { t: 1, o: 1.1, h: 1.12, l: 1.09, c: 1.1 })).toEqual({ exit: 1.095, result: "sl" });
    expect(hitInBar(buy, { t: 1, o: 1.1, h: 1.115, l: 1.099, c: 1.11 })).toEqual({ exit: 1.11, result: "tp" });
    expect(hitInBar(buy, { t: 1, o: 1.09, h: 1.1, l: 1.08, c: 1.09 })).toEqual({ exit: 1.09, result: "sl" });
    expect(hitInBar(sell, { t: 1, o: 1.1, h: 1.101, l: 1.085, c: 1.09 })).toEqual({ exit: 1.09, result: "tp" });
    expect(hitInBar({ ...buy, sl: 1.1 }, { t: 1, o: 1.101, h: 1.102, l: 1.099, c: 1.1 })).toEqual({ exit: 1.1, result: "be" });
    expect(hitInBar(buy, { t: 1, o: 1.1, h: 1.105, l: 1.097, c: 1.1 })).toBeNull();
  });

  it("builds stats from closed trades", () => {
    const s = backtestStats([
      { ...buy, id: "1", exit: 1.11, closeT: 10, result: "tp" },
      { ...sell, id: "2", exit: 1.105, closeT: 20, result: "sl" },
      { ...buy, id: "3" },
    ], 10_000);
    expect(s.trades).toBe(2);
    expect(s.wins).toBe(1);
    expect(s.net).toBe(100);
    expect(s.profitFactor).toBeCloseTo(2);
    expect(s.avgR).toBeCloseTo(0.5);
    expect(s.maxDrawdown).toBeCloseTo(100 / 10_200);
    expect(s.equity.map((e) => e.v)).toEqual([10_000, 10_200, 10_100]);
  });

  it("cleans saved trades", () => {
    expect(cleanTrades([{ id: "x", side: "buy", entry: 1, sl: 0.9, tp: null, risk: 10, openT: 5 }])?.[0].sl0).toBe(0.9);
    expect(cleanTrades([{ id: "x", side: "long", entry: 1, sl: 0.9, risk: 10, openT: 5 }])).toBeNull();
    expect(cleanTrades("nope")).toBeNull();
  });

  it("fills pending limit and stop orders, including gaps", () => {
    const bar = { t: 1, o: 1.1, h: 1.105, l: 1.095, c: 1.1 };
    expect(fillInBar({ side: "buy", entry: 1.097, pending: "limit" }, bar)).toBe(1.097);
    expect(fillInBar({ side: "buy", entry: 1.09, pending: "limit" }, bar)).toBeNull();
    expect(fillInBar({ side: "buy", entry: 1.102, pending: "stop" }, bar)).toBe(1.102);
    expect(fillInBar({ side: "sell", entry: 1.104, pending: "limit" }, bar)).toBe(1.104);
    expect(fillInBar({ side: "sell", entry: 1.096, pending: "stop" }, bar)).toBe(1.096);
    // gap below a buy limit fills at the (better) open; gap above a buy stop fills at the (worse) open
    expect(fillInBar({ side: "buy", entry: 1.12, pending: "limit" }, bar)).toBe(1.1);
    expect(fillInBar({ side: "buy", entry: 1.09, pending: "stop" }, bar)).toBe(1.1);
    expect(fillInBar({ side: "buy", entry: 1.1 }, bar)).toBeNull();
  });

  it("picks market, limit or stop", () => {
    expect(orderKind("buy", 1.10002, 1.1, 0.0001)).toBe("market");
    expect(orderKind("buy", 1.095, 1.1, 0.0001)).toBe("limit");
    expect(orderKind("buy", 1.105, 1.1, 0.0001)).toBe("stop");
    expect(orderKind("sell", 1.105, 1.1, 0.0001)).toBe("limit");
    expect(orderKind("sell", 1.095, 1.1, 0.0001)).toBe("stop");
  });
});


describe("trimSpikes", () => {
  it("cuts a bad-tick wick back to the bar and leaves normal bars alone", () => {
    const c = Array.from({ length: 30 }, (_, i) => ({ t: i, o: 77, h: 77.3, l: 76.8, c: 77.1 }));
    c[10] = { t: 10, o: 77, h: 128, l: 76.9, c: 77.2 };
    c[12] = { t: 12, o: 77, h: 77.2, l: 40, c: 77.1 };
    const out = trimSpikes(c.map((k) => ({ ...k })));
    expect(out[10].h).toBe(77.2);
    expect(out[12].l).toBe(77);
    expect(out[0]).toEqual({ t: 0, o: 77, h: 77.3, l: 76.8, c: 77.1 });
  });
});

describe("partial close", () => {
  const t: BtTrade = { id: "a", side: "buy", entry: 1.1, sl: 1.09, sl0: 1.09, tp: 1.13, risk: 100, openT: 10 };
  it("splits off a closed piece and keeps the rest open", () => {
    const [rest, closed] = splitTrade(t, 25, 1.12, 50, "b");
    expect(rest).toEqual({ ...t, risk: 75, part: 0.75 });
    expect(closed).toEqual({ ...t, id: "b", risk: 25, part: 0.25, exit: 1.12, closeT: 50, result: "manual" });
    expect(pnlOf(closed)).toBeCloseTo(50);
  });
  it("takes shares of what is left", () => {
    const [rest] = splitTrade(t, 50, 1.12, 50, "b");
    const [rest2, closed2] = splitTrade(rest, 50, 1.12, 60, "c");
    expect(rest2.part).toBe(0.25);
    expect(closed2.part).toBe(0.25);
    expect(rest2.risk + closed2.risk).toBe(50);
  });
  it("closes everything at 100%, and leaves closed or pending trades alone", () => {
    expect(splitTrade(t, 100, 1.12, 50, "b")).toEqual([{ ...t, exit: 1.12, closeT: 50, result: "manual" }]);
    expect(splitTrade({ ...t, pending: "limit" }, 50, 1.12, 50, "b").length).toBe(1);
    expect(cleanTrades([{ ...t, part: 0.5 }])?.[0].part).toBe(0.5);
  });
});
