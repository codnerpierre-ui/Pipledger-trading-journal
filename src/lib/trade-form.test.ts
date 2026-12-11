import { describe, expect, it } from "vitest";
import { parseTags, parseTradeForm } from "./trade-form";

function form(values: Record<string, string>) {
  const fd = new FormData();
  for (const [k, v] of Object.entries(values)) fd.set(k, v);
  return fd;
}

const base = {
  pair: "eur/usd",
  direction: "LONG",
  entryPrice: "1.1000",
  lotSize: "1",
  openedAt: "2026-12-01T09:00:00.000Z",
};

describe("parseTradeForm", () => {
  it("accepts an open trade", () => {
    const r = parseTradeForm(form({ ...base, stopLoss: "1.0980" }));
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.data).toMatchObject({ pair: "EURUSD", status: "OPEN", pnl: null, pnlPips: null, initialRisk: 200 });
  });

  it("computes net P&L for a closed trade", () => {
    const r = parseTradeForm(form({ ...base, exitPrice: "1.1050", fees: "7", closedAt: "2026-12-01T12:00:00.000Z", tags: "London, breakout,london" }));
    expect(r.ok && r.data).toMatchObject({ status: "CLOSED", pnlPips: 50, pnl: 493, tags: ["london", "breakout"] });
  });

  it("uses a typed-in P&L for crosses", () => {
    const r = parseTradeForm(form({ ...base, pair: "EURGBP", entryPrice: "0.85", exitPrice: "0.851", pnl: "125" }));
    expect(r.ok && r.data).toMatchObject({ pnlPips: 10, pnl: 125 });
  });

  it("reports field errors", () => {
    const r = parseTradeForm(form({ pair: "  ", direction: "UP", entryPrice: "-1", lotSize: "", openedAt: "" }));
    expect(r.ok).toBe(false);
    if (r.ok) return;
    expect(Object.keys(r.errors).sort()).toEqual(["direction", "entryPrice", "lotSize", "openedAt", "pair"]);
  });

  it("takes any instrument: oil, indices, crypto, stocks", () => {
    const oil = parseTradeForm(form({ ...base, pair: "crude oil", direction: "SHORT", entryPrice: "83.131", stopLoss: "83.5", exitPrice: "81.198", closedAt: "2026-12-02T09:00:00.000Z" }));
    expect(oil.ok && oil.data.pair).toBe("USOIL");
    expect(oil.ok && oil.data.pnlPips).toBe(193.3);
    const stock = parseTradeForm(form({ ...base, pair: "aapl", entryPrice: "200", exitPrice: "210", pnl: "100", closedAt: "2026-12-02T09:00:00.000Z" }));
    expect(stock.ok && stock.data.pair).toBe("AAPL");
    expect(stock.ok && stock.data.pnl).toBe(100);
  });

  it("rejects a close before the open", () => {
    const r = parseTradeForm(form({ ...base, exitPrice: "1.11", closedAt: "2026-11-30T09:00:00.000Z" }));
    expect(!r.ok && r.errors.closedAt).toBeTruthy();
  });
});

it("parseTags dedupes and slugs", () => {
  expect(parseTags(" News Trade , ,news trade,A+")).toEqual(["news-trade", "a+"]);

  it("closes at the take profit or stop loss when that's how it ended", () => {
    const tp = parseTradeForm(form({ ...base, stopLoss: "1.0980", takeProfit: "1.1040", exitReason: "TP" }));
    expect(tp.ok && tp.data).toMatchObject({ status: "CLOSED", exitPrice: 1.104, exitReason: "TP", pnlPips: 40 });
    const sl = parseTradeForm(form({ ...base, stopLoss: "1.0980", exitReason: "SL" }));
    expect(sl.ok && sl.data).toMatchObject({ status: "CLOSED", exitPrice: 1.098, exitReason: "SL", pnlPips: -20 });
    const be = parseTradeForm(form({ ...base, exitReason: "BE" }));
    expect(be.ok && be.data).toMatchObject({ exitPrice: 1.1, exitReason: "BE", pnlPips: 0 });
    const noTp = parseTradeForm(form({ ...base, exitReason: "TP" }));
    expect(!noTp.ok && Object.keys(noTp.errors)).toEqual(["takeProfit"]);
    const manual = parseTradeForm(form({ ...base, exitReason: "MANUAL" }));
    expect(!manual.ok && Object.keys(manual.errors)).toEqual(["exitPrice"]);
  });

  it("guesses how a closed trade ended from the prices", () => {
    const at = (exitPrice: string) => {
      const r = parseTradeForm(form({ ...base, stopLoss: "1.0980", takeProfit: "1.1040", exitPrice }));
      return r.ok ? r.data.exitReason : null;
    };
    expect(at("1.10405")).toBe("TP");
    expect(at("1.0980")).toBe("SL");
    expect(at("1.1000")).toBe("BE");
    expect(at("1.1020")).toBe("MANUAL");
    const open = parseTradeForm(form({ ...base }));
    expect(open.ok && open.data.exitReason).toBe(null);
  });
});
