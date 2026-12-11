import { describe, expect, it } from "vitest";
import type { DashTrade } from "./dashboard";
import type { CalEvent } from "./econ-calendar";
import { currenciesOf, preTradeCheck, verdict, type PreTradeInput } from "./pretrade";

const NOW = new Date("2026-12-14T09:30:00Z"); // Monday, London session

let n = 0;
function trade(p: Partial<DashTrade> & { pnl: number; openedAt: string }): DashTrade {
  n += 1;
  return {
    id: `t${n}`, pair: "EURUSD", direction: "LONG", entryPrice: 1.1, exitPrice: 1.101, stopLoss: null, lotSize: 1,
    closedAt: new Date(Date.parse(p.openedAt) + 3_600_000).toISOString(), initialRisk: null, fees: 0, setup: null,
    followedPlan: null, emotion: null, ruleBreaks: [], checklistPassed: null, account: null, ...p,
  };
}
// 10 winning EURUSD longs in London, 6 losing GBPJPY shorts in Asia (past days).
const history: DashTrade[] = [
  ...Array.from({ length: 10 }, (_, i) => trade({ pnl: i < 8 ? 120 : -60, openedAt: `2026-11-${10 + i}T08:00:00Z`, setup: "Breakout" })),
  ...Array.from({ length: 6 }, (_, i) => trade({ pair: "GBPJPY", direction: "SHORT", pnl: i < 1 ? 50 : -90, openedAt: `2026-11-${10 + i}T02:00:00Z`, setup: "Fade" })),
];
const ev = (currency: string, title: string, at: string, impact: CalEvent["impact"] = "high"): CalEvent => ({
  id: `${currency}-${title}`, title, currency, time: at, allDay: false, impact, actual: null, forecast: null, previous: null, unit: null, url: null,
});
const base = (over: Partial<PreTradeInput> = {}): PreTradeInput => ({
  plan: { pair: "EURUSD", direction: "LONG", setup: "Breakout" }, now: NOW, trades: history, events: [], strength: null, crowdLongPct: null, ...over,
});

describe("pre-trade check", () => {
  it("is green for a pair, session and setup that work, with no news", () => {
    const r = preTradeCheck(base());
    expect(r.light).toBe("green");
    expect(r.factors.find((f) => f.id === "pair")).toMatchObject({ tone: "good" });
    expect(r.factors.find((f) => f.id === "session")).toMatchObject({ tone: "good", title: "EURUSD in the London session" });
    expect(r.factors.find((f) => f.id === "setup")).toMatchObject({ tone: "good", title: "Setup: Breakout", extra: "Grade A+" });
    expect(r.factors.find((f) => f.id === "news")!.tone).toBe("good");
  });

  it("is red for a losing pair and setup", () => {
    const r = preTradeCheck(base({ plan: { pair: "gbpjpy.m", direction: "SHORT", setup: "fade" } }));
    expect(r.factors.find((f) => f.id === "pair")!.tone).toBe("bad");
    expect(r.factors.find((f) => f.id === "setup")!.tone).toBe("bad");
    expect(r.light).toBe("red");
  });

  it("stops before high impact news on either currency", () => {
    const r = preTradeCheck(base({ events: [ev("USD", "CPI y/y", "2026-12-14T09:40:00Z"), ev("JPY", "BoJ", "2026-12-14T09:35:00Z")] }));
    const news = r.factors.find((f) => f.id === "news")!;
    expect(news).toMatchObject({ tone: "bad", stop: true });
    expect(news.detail).toBe("High impact, in 10 min.");
    expect(news.extra).toBe("USD · CPI y/y");
    expect(r.light).toBe("red");
    // An hour away: a warning, not a stop.
    const later = preTradeCheck(base({ events: [ev("EUR", "German ZEW", "2026-12-14T10:30:00Z")] }));
    expect(later.factors.find((f) => f.id === "news")).toMatchObject({ tone: "warn" });
    expect(later.light).toBe("green");
  });

  it("reads currency strength for the direction", () => {
    const strength = [
      { ccy: "EUR", change: 0.5, score: 8.5, vs: [] },
      { ccy: "USD", change: -0.4, score: 3.1, vs: [] },
    ] as unknown as PreTradeInput["strength"];
    expect(preTradeCheck(base({ strength })).factors.find((f) => f.id === "strength")!.tone).toBe("good");
    expect(preTradeCheck(base({ strength, plan: { pair: "EURUSD", direction: "SHORT" } })).factors.find((f) => f.id === "strength")!.tone).toBe("bad");
  });

  it("turns red on tilt", () => {
    const today = [0, 1, 2].map((i) => trade({ pnl: -100, openedAt: `2026-12-14T0${7 + i}:00:00Z`, closedAt: `2026-12-14T0${7 + i}:05:00Z` }));
    const r = preTradeCheck(base({ trades: [...history, ...today] }));
    expect(r.factors.find((f) => f.id === "today")).toMatchObject({ tone: "bad", stop: true });
    expect(r.light).toBe("red");
  });

  it("warns about a crowded side and says when there is too little history", () => {
    const r = preTradeCheck(base({ plan: { pair: "AUDNZD", direction: "LONG" }, crowdLongPct: 78 }));
    expect(r.factors.find((f) => f.id === "pair")!.tone).toBe("info");
    expect(r.factors.find((f) => f.id === "crowd")!.tone).toBe("warn");
  });

  it("knows which currencies move a symbol", () => {
    expect(currenciesOf("EURUSD")).toEqual(["EUR", "USD"]);
    expect(currenciesOf("XAUUSD")).toEqual(["USD"]);
    expect(currenciesOf("GER40")).toEqual(["EUR"]);
    expect(currenciesOf("NAS100")).toEqual(["USD"]);
  });

  it("sets the light from the factors", () => {
    expect(verdict([{ id: "pair", title: "", tone: "bad", detail: "" }]).light).toBe("yellow");
    expect(verdict([{ id: "pair", title: "", tone: "warn", detail: "" }, { id: "news", title: "", tone: "warn", detail: "" }, { id: "crowd", title: "", tone: "warn", detail: "" }]).light).toBe("yellow");
    expect(verdict([]).light).toBe("green");
  });
});

describe("pre-trade check with prop rules", () => {
  const g = (level: "ok" | "caution" | "danger" | "breached") =>
    ({ level, message: "m", room: 1200, riskBudget: 500 }) as unknown as import("./prop-guard").Guard;
  it("adds the account's room and stops when a limit is hit", () => {
    const ok = preTradeCheck(base({ prop: { account: "FTMO 100K", guard: g("ok") } }));
    expect(ok.factors.find((f) => f.id === "prop")).toMatchObject({ tone: "good", title: "Prop rules: FTMO 100K", extra: "$1,200 room left · risk at most $500" });
    const hit = preTradeCheck(base({ prop: { account: "FTMO 100K", guard: g("breached") } }));
    expect(hit.factors.find((f) => f.id === "prop")).toMatchObject({ tone: "bad", stop: true });
    expect(hit.light).toBe("red");
  });
});
