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
    expect(chartInstrument("AAPL")).toBeNull();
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
});
