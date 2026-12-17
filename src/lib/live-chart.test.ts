import { describe, expect, it } from "vitest";
import { chartInstrument, mergeTick, historyFrom, pickTimeframe, toChartTrade } from "./live-chart";

const DAY = 86400;
const NOW = Date.UTC(2026, 11, 10, 15) / 1000;

describe("live chart", () => {
  it("finds markets", () => {
    expect(chartInstrument("NAS100")?.yahoo).toBe("^NDX");
    expect(chartInstrument("eurnzd")).toMatchObject({ id: "EURNZD", yahoo: "EURNZD=X", pip: 0.0001, digits: 5 });
    expect(chartInstrument("GBPJPY")?.pip).toBe(0.01);
    expect(chartInstrument("US100.cash")).toBeNull();
    expect(chartInstrument("ZZZZ")).toBeNull();
    expect(chartInstrument("aapl")?.yahoo).toBe("AAPL");
    expect(chartInstrument("DXY")?.yahoo).toBe("DX-Y.NYB");
  });

  it("loads whole days of history, reaching back to a trade", () => {
    const from = historyFrom("H1", NOW);
    expect(from % DAY).toBe(0);
    expect(NOW - from).toBeGreaterThan(110 * DAY - 1);
    const old = NOW - 300 * DAY;
    expect(historyFrom("H1", NOW, old)).toBeLessThan(old - DAY);
    // never older than the timeframe allows
    expect(historyFrom("M5", NOW, NOW - 400 * DAY) >= NOW - 60 * DAY).toBe(true);
  });

  it("picks a timeframe that fits the trade and still has data", () => {
    expect(pickTimeframe(NOW - 3 * 3600, NOW - 2 * 3600, NOW)).toBe("M5");
    expect(pickTimeframe(NOW - 2 * DAY, NOW - DAY - 3600, NOW)).toBe("M15");
    expect(pickTimeframe(NOW - 100 * DAY, NOW - 99 * DAY - 3600, NOW)).toBe("H1"); // M15 history doesn't go back that far
    expect(pickTimeframe(NOW - 900 * DAY, NOW - 899 * DAY, NOW)).toBe("D1");
    expect(pickTimeframe(NOW - 3 * DAY, null, NOW)).toBe("H1");
  });

  it("turns journal trades into chart trades", () => {
    const base = { id: "t", pair: "EURUSD", entryPrice: 1.1, takeProfit: 1.11, openedAt: "2026-12-01T10:00:00.000Z", pnl: 50 } as const;
    const closed = toChartTrade({ ...base, direction: "LONG", status: "CLOSED", exitPrice: 1.105, stopLoss: null, closedAt: "2026-12-01T12:00:00.000Z" }, 0.0001);
    expect(closed).toMatchObject({ side: "buy", entry: 1.1, exit: 1.105, sl: 1.099, tp: 1.11, openT: Date.UTC(2026, 11, 1, 10) / 1000, closeT: Date.UTC(2026, 11, 1, 12) / 1000 });
    const open = toChartTrade({ ...base, direction: "SHORT", status: "OPEN", exitPrice: null, stopLoss: 1.102, closedAt: null }, 0.0001);
    expect(open.exit).toBeUndefined();
    expect(open).toMatchObject({ side: "sell", sl: 1.102 });
  });
  it("folds the latest minute into the current bar or starts the next", () => {
    const H = 3600;
    const cs = [{ t: 0, o: 1, h: 1.2, l: 0.9, c: 1.1 }, { t: H, o: 1.1, h: 1.15, l: 1.05, c: 1.12 }];
    expect(mergeTick(cs, { t: H + 600, o: 1.12, h: 1.18, l: 1.11, c: 1.17 }, H).at(-1)).toEqual({ t: H, o: 1.1, h: 1.18, l: 1.05, c: 1.17 });
    expect(mergeTick(cs, { t: 2 * H + 60, o: 1.12, h: 1.13, l: 1.1, c: 1.13 }, H).at(-1)).toEqual({ t: 2 * H, o: 1.12, h: 1.13, l: 1.1, c: 1.13 });
    expect(mergeTick(cs, { t: 60, o: 1, h: 1, l: 1, c: 1 }, H)).toBe(cs);
    expect(mergeTick(cs, undefined, H)).toBe(cs);
  });
  it("has every timeframe on the live chart, merged from Yahoo bars where needed", async () => {
    const { BT_TIMEFRAMES, TF_LABEL, toTimeframe } = await import("./backtest");
    const { LIVE_TF, TV_INTERVAL } = await import("./live-chart");
    const keys = Object.keys(BT_TIMEFRAMES).sort();
    expect(Object.keys(LIVE_TF).sort()).toEqual(keys);
    expect(Object.keys(TV_INTERVAL).sort()).toEqual(keys);
    expect(Object.keys(TF_LABEL).sort()).toEqual(keys);
    const m15 = [0, 900, 1800, 2700, 3600].map((t, i) => ({ t, o: 1 + i, h: 2 + i, l: i, c: 1.5 + i }));
    expect(toTimeframe(m15, "M45")).toEqual([{ t: 0, o: 1, h: 4, l: 0, c: 3.5 }, { t: 2700, o: 4, h: 6, l: 3, c: 5.5 }]);
    expect(toTimeframe(m15, "W1")).toBe(m15);
    // Weekly / monthly: the latest minute only moves the current bar.
    const wk = [{ t: 0, o: 1, h: 2, l: 0.5, c: 1.5 }];
    expect(mergeTick(wk, { t: 900_000, o: 1.6, h: 2.5, l: 1.4, c: 2.2 }, 0)).toEqual([{ t: 0, o: 1, h: 2.5, l: 0.5, c: 2.2 }]);
  });
});

describe("keepLive", () => {
  it("keeps the forming bar and its live close through a refresh", async () => {
    const { keepLive } = await import("./live-chart");
    const k = (t: number, o: number, h: number, l: number, c: number) => ({ t, o, h, l, c });
    const fetched = [k(0, 1, 2, 0.5, 1.5), k(60, 1.5, 1.8, 1.4, 1.6)];
    expect(keepLive(fetched, [k(60, 1.5, 1.9, 1.4, 1.85), k(120, 1.85, 1.9, 1.8, 1.82)])).toEqual([fetched[0], k(60, 1.5, 1.8, 1.4, 1.6), k(120, 1.85, 1.9, 1.8, 1.82)]);
    expect(keepLive(fetched, [k(60, 1.5, 1.9, 1.3, 1.85)])).toEqual([fetched[0], k(60, 1.5, 1.9, 1.3, 1.85)]);
    expect(keepLive(fetched, [k(0, 1, 2, 0.5, 1.2)])).toBe(fetched);
    expect(keepLive(fetched, [])).toBe(fetched);
  });
});
