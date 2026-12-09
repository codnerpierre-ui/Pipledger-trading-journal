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
    const r = parseTradeForm(form({ pair: "EUR", direction: "UP", entryPrice: "-1", lotSize: "", openedAt: "" }));
    expect(r.ok).toBe(false);
    if (r.ok) return;
    expect(Object.keys(r.errors).sort()).toEqual(["direction", "entryPrice", "lotSize", "openedAt", "pair"]);
  });

  it("rejects a close before the open", () => {
    const r = parseTradeForm(form({ ...base, exitPrice: "1.11", closedAt: "2026-11-30T09:00:00.000Z" }));
    expect(!r.ok && r.errors.closedAt).toBeTruthy();
  });
});

it("parseTags dedupes and slugs", () => {
  expect(parseTags(" News Trade , ,news trade,A+")).toEqual(["news-trade", "a+"]);
});
