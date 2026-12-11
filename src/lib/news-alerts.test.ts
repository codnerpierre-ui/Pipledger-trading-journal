import { describe, expect, it } from "vitest";
import type { CalEvent } from "./econ-calendar";
import { newsAlerts } from "./news-alerts";

const ev = (id: string, currency: string, title: string, at: string, impact: CalEvent["impact"] = "high"): CalEvent => ({
  id, title, currency, time: at, allDay: false, impact, actual: null, forecast: null, previous: null, unit: null, url: null,
});
const NOW = new Date("2026-12-15T13:15:00Z");

describe("news alerts for open trades", () => {
  it("warns each user once per release, naming their open symbols", () => {
    const out = newsAlerts(
      [{ userId: "a", pair: "EURUSD" }, { userId: "a", pair: "xauusd" }, { userId: "a", pair: "EURUSD" }, { userId: "b", pair: "GBPJPY" }],
      [ev("usd-cpi", "USD", "CPI y/y", "2026-12-15T13:30:00Z"), ev("jpy-x", "JPY", "Tankan", "2026-12-15T14:30:00Z")],
      NOW,
    );
    expect(out.length).toBe(1);
    expect(out[0].userId).toBe("a");
    expect(out[0].notice).toMatchObject({ key: "news:usd-cpi", title: "USD CPI y/y in 15 min", url: "/calendar" });
    expect(out[0].notice.body).toContain("open EURUSD, XAUUSD trades");
  });

  it("ignores medium impact, past and far releases", () => {
    const trades = [{ userId: "a", pair: "EURUSD" }];
    expect(newsAlerts(trades, [ev("1", "EUR", "PMI", "2026-12-15T13:25:00Z", "medium")], NOW).length).toBe(0);
    expect(newsAlerts(trades, [ev("2", "EUR", "ZEW", "2026-12-15T13:10:00Z")], NOW).length).toBe(0);
    expect(newsAlerts(trades, [ev("3", "EUR", "ZEW", "2026-12-15T14:10:00Z")], NOW).length).toBe(0);
    expect(newsAlerts(trades, [ev("4", "EUR", "ZEW", "2026-12-15T13:35:00Z")], NOW)[0].notice.title).toBe("EUR ZEW in 20 min");
  });
});
