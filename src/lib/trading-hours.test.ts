import { describe, expect, it } from "vitest";
import { BT_BY_ID, historyOldest } from "./backtest";
import { sessionOpen } from "./live-chart";

const at = (iso: string) => Date.parse(iso) / 1000;

describe("trading hours", () => {
  it("opens forex at 17:00 New York on Sunday and metals at 18:00", () => {
    const eur = BT_BY_ID.get("EURUSD")!;
    const gold = BT_BY_ID.get("XAUUSD")!;
    // Sunday 13 Dec 2026; New York is UTC-5.
    expect(sessionOpen(eur, at("2026-12-13T22:42:00Z"))).toBe(true);
    expect(sessionOpen(gold, at("2026-12-13T22:42:00Z"))).toBe(false);
    expect(sessionOpen(gold, at("2026-12-13T23:05:00Z"))).toBe(true);
    expect(sessionOpen(eur, at("2026-12-13T21:30:00Z"))).toBe(false);
    expect(sessionOpen(eur, at("2026-12-12T12:00:00Z"))).toBe(false); // Saturday
    expect(sessionOpen(eur, at("2026-12-11T21:59:00Z"))).toBe(true); // Friday 16:59
    expect(sessionOpen(gold, at("2026-12-15T22:30:00Z"))).toBe(false); // daily break
    expect(sessionOpen(BT_BY_ID.get("AAPL")!, at("2026-12-15T15:00:00Z"))).toBe(null);
    expect(sessionOpen(BT_BY_ID.get("BTCUSD")!, at("2026-12-12T12:00:00Z"))).toBe(true);
  });
  it("uses New York summer time", () => {
    const eur = BT_BY_ID.get("EURUSD")!;
    // Sunday 14 Jun 2026; New York is UTC-4, so forex opens at 21:00 UTC.
    expect(sessionOpen(eur, at("2026-06-14T21:10:00Z"))).toBe(true);
    expect(sessionOpen(eur, at("2026-06-14T20:50:00Z"))).toBe(false);
  });
});

describe("replay history start", () => {
  const now = at("2026-12-13T00:00:00Z");
  it("goes back two years for 1-hour bars on the free feed, to 2015 with a broker", () => {
    expect(historyOldest("H1", false, now)).toBe(now - 729 * 86400);
    expect(historyOldest("H1", true, now)).toBe(at("2015-01-01T00:00:00Z"));
    expect(historyOldest("M5", true, now)).toBe(at("2015-01-01T00:00:00Z"));
    expect(historyOldest("D1", true, now)).toBe(now - 365 * 25 * 86400);
  });
});
