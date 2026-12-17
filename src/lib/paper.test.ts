import { describe, expect, it } from "vitest";
import { advance, cleanLots, levelsOk, lotsForRisk, pendingType, pnlUsd, quoteNeedingRate, summary, triggerOk, type PaperPos } from "./paper";

const base: PaperPos = {
  id: "p", symbol: "EURUSD", side: "buy", lots: 1, type: "market", price: null, entry: 1.1, sl: 1.099, tp: 1.102,
  status: "open", createdAt: 0, openedAt: 0, closedAt: null, exit: null, pnl: null, reason: null,
};
const k = (t: number, o: number, h: number, l: number, c: number) => ({ t, o, h, l, c });

describe("paper trading", () => {
  it("values P&L in USD", () => {
    expect(pnlUsd("EURUSD", "buy", 1, 1.1, 1.101)).toBe(100);
    expect(pnlUsd("EURUSD", "sell", 0.5, 1.1, 1.101)).toBe(-50);
    expect(pnlUsd("USDJPY", "buy", 1, 150, 151)).toBe(662.25);
    expect(pnlUsd("EURGBP", "buy", 1, 0.85, 0.851)).toBe(null);
    expect(pnlUsd("EURGBP", "buy", 1, 0.85, 0.851, 1.27)).toBe(127);
    expect(pnlUsd("XAUUSD", "buy", 0.1, 2000, 2010)).toBe(100);
    expect(quoteNeedingRate("EURGBP")).toBe("GBP");
    expect(quoteNeedingRate("USDJPY")).toBe(null);
    expect(quoteNeedingRate("GER40")).toBe("EUR");
  });
  it("checks sizes, levels and triggers", () => {
    expect(cleanLots("0.105")).toBe(0.11);
    expect(cleanLots(0)).toBe(null);
    expect(cleanLots(500)).toBe(null);
    expect(levelsOk("buy", 1.1, 1.09, 1.12)).toBe(null);
    expect(levelsOk("buy", 1.1, 1.11, null)?.includes("below")).toBe(true);
    expect(levelsOk("sell", 1.1, null, 1.12)?.includes("below")).toBe(true);
    expect(triggerOk("buy", "limit", 1.09, 1.1)).toBe(null);
    expect(triggerOk("buy", "stop", 1.09, 1.1)?.includes("above")).toBe(true);
  });
  it("fills pending orders and closes at the stop or target", () => {
    const pend: PaperPos = { ...base, type: "limit", price: 1.099, entry: null, status: "pending", openedAt: null, sl: 1.098, tp: 1.101 };
    const filled = advance(pend, [k(60, 1.1, 1.1005, 1.0995, 1.1), k(120, 1.1, 1.1, 1.0989, 1.0992)], 60);
    expect(filled).toMatchObject({ status: "open", entry: 1.099, openedAt: 120 });
    const won = advance(filled, [k(180, 1.0992, 1.1012, 1.0991, 1.101)], 180);
    expect(won).toMatchObject({ status: "closed", exit: 1.101, reason: "tp", closedAt: 240 });
    // Both levels in one candle: the stop.
    expect(advance(base, [k(60, 1.1, 1.103, 1.098, 1.1)], 0)).toMatchObject({ status: "closed", reason: "sl", exit: 1.099 });
    // Candles before `since` are ignored.
    expect(advance(base, [k(60, 1.1, 1.103, 1.098, 1.1)], 120).status).toBe("open");
    // A gap through a buy stop fills at the open.
    const stop: PaperPos = { ...base, type: "stop", price: 1.101, entry: null, status: "pending", sl: null, tp: null };
    expect(advance(stop, [k(60, 1.102, 1.103, 1.1015, 1.102)], 0).entry).toBe(1.102);
  });
  it("sums an account and sizes by risk", () => {
    const s = summary(10_000, [base, { ...base, id: "c", status: "closed", pnl: -25, closedAt: 500 }], () => 1.1005, () => null, 400);
    expect(s).toEqual({ balance: 10_000, equity: 10_050, open: 50, today: 25 });
    expect(lotsForRisk("EURUSD", "buy", 1.1, 1.099, 100)).toBe(1);
    expect(lotsForRisk("EURUSD", "buy", 1.1, 1.099, 0.5)).toBe(null);
  });
});

describe("pending order type", () => {
  it("waits as a limit on the better side of the market and as a stop on the other", () => {
    expect(pendingType("sell", 1.06784, 1.06781)).toBe("limit");
    expect(pendingType("sell", 1.06784, 1.0679)).toBe("stop");
    expect(pendingType("buy", 1.09, 1.1)).toBe("limit");
    expect(pendingType("buy", 1.11, 1.1)).toBe("stop");
    expect(pendingType("buy", 1.1, 1.1)).toBe("limit");
  });
});
