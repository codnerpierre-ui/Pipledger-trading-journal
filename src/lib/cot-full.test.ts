import { describe, expect, it } from "vitest";
import { buildCot, categoryRows, cotIndexOf, cotQuery, nextCotRelease, overview, pairCot, type CotMarketData, type CotWeek } from "./cot-full";

const legacy = (code: string, d: string, spec: [number, number], comm: [number, number]) => ({
  cftc_contract_market_code: code,
  report_date_as_yyyy_mm_dd: `${d}T00:00:00.000`,
  open_interest_all: "911914",
  traders_tot_all: "260",
  noncomm_positions_long_all: String(spec[0]),
  noncomm_positions_short_all: String(spec[1]),
  comm_positions_long_all: String(comm[0]),
  comm_positions_short_all: String(comm[1]),
  nonrept_positions_long_all: "96537",
  nonrept_positions_short_all: "71929",
  traders_noncomm_long_all: "80",
  traders_noncomm_short_all: "95",
  traders_comm_long_all: "60",
  traders_comm_short_all: "70",
});

describe("buildCot", () => {
  it("merges the legacy and detailed reports per market, oldest first", () => {
    const L = [legacy("099741", "2026-12-08", [216989, 299505], [547453, 489545]), legacy("099741", "2026-12-01", [220000, 290000], [540000, 495000])];
    const T = [{ cftc_contract_market_code: "099741", report_date_as_yyyy_mm_dd: "2026-12-08T00:00:00.000", dealer_positions_long_all: "100", dealer_positions_short_all: "300", lev_money_positions_long: "125459", lev_money_positions_short: "188160", traders_lev_money_long_all: "40", traders_lev_money_short_all: "55" }];
    const D = [{ cftc_contract_market_code: "088691", report_date_as_yyyy_mm_dd: "2026-12-08T00:00:00.000", m_money_positions_long_all: "120824", m_money_positions_short_all: "28530" }];
    const out = buildCot(L, T, D);
    expect(out.map((m) => m.key)).toEqual(["EUR"]);
    const eur = out[0];
    expect(eur.weeks.map((w) => w.d)).toEqual(["2026-12-01", "2026-12-08"]);
    expect(eur.weeks[1].spec).toEqual([216989, 299505]);
    expect(eur.weeks[1].cats?.lev).toEqual([125459, 188160]);
    expect(eur.weeks[0].cats).toBe(undefined);
    expect(eur.traders.lev).toEqual([40, 55]);
    expect(eur.traders.spec).toEqual([80, 95]);
    expect(eur.total).toBe(260);
  });
  it("survives bad input", () => {
    expect(buildCot(null, { x: 1 }, undefined)).toEqual([]);
  });
});

const wk = (i: number, spec: number, comm: number): CotWeek => ({ d: `2026-01-${String(i + 1).padStart(2, "0")}`, oi: 1000 + i, spec: spec >= 0 ? [spec, 0] : [0, -spec], comm: comm >= 0 ? [comm, 0] : [0, -comm], small: [10, 5] });
const market = (key: string, specs: number[], comms: number[]): CotMarketData => ({ key, weeks: specs.map((s, i) => wk(i, s, comms[i])), traders: {}, total: null });

describe("overview and signals", () => {
  it("computes nets, changes and indexes", () => {
    const m = market("EUR", [-100, -50, 0, 50, 100, 20, 40, 60], [100, 50, 0, -50, -100, -20, -40, -60]);
    const o = overview(m, 52)!;
    expect(o.spec).toBe(60);
    expect(o.specChg).toBe(20);
    expect(o.specIdx).toBe(80);
    expect(o.commIdx).toBe(20);
    expect(o.signal).toBe("bear-risk");
    expect(o.oiChg).toBe(1);
  });
  it("flags the bullish reversal setup and crowded specs", () => {
    expect(overview(market("X", [100, 50, 0, -50, -100, -20, -40, -90], [-100, -50, 0, 50, 100, 20, 40, 90]), 52)?.signal).toBe("bull-setup");
    expect(overview(market("X", [-100, -50, 0, 50, 100, 20, 40, 100], [0, 0, 0, 0, 0, 0, 0, 0]), 52)?.signal).toBe("spec-ext-long");
    expect(overview(market("X", [10, 60, 30, 40, 50, 20, 40, 45], [-1, -2, -3, -4, -5, -6, -50, -5]), 52)?.signal).toBe("bullish");
  });
  it("uses only the lookback window", () => {
    expect(cotIndexOf([1000, 0, 1, 2, 3, 4, 5, 6, 7, 8], 9)).toBe(100);
    expect(cotIndexOf([1, 2, 3], 52)).toBe(null);
  });
});

describe("categoryRows", () => {
  it("lists specs, commercials and the detailed groups with shares of open interest", () => {
    const m: CotMarketData = { key: "EUR", weeks: [{ d: "2026-12-08", oi: 1000, spec: [300, 100], comm: [400, 500], small: [50, 70], cats: { lev: [200, 100], small: [50, 70] } }], traders: { lev: [40, 55] }, total: 100 };
    const rows = categoryRows(m);
    expect(rows.map((r) => r.key)).toEqual(["spec", "comm", "lev", "small"]);
    const lev = rows.find((r) => r.key === "lev")!;
    expect(lev.net).toBe(100);
    expect(lev.pctLong).toBe(20);
    expect(lev.longShare).toBe(67);
    expect(lev.traders).toEqual([40, 55]);
    expect(lev.chg).toBe(null);
  });
});

describe("pairCot", () => {
  it("compares the specs index of both sides", () => {
    const eur = market("EUR", [-100, -50, 0, 50, 100, 20, 40, 90], [0, 0, 0, 0, 0, 0, 0, 0]);
    const usd = market("USD", [100, 50, 0, -50, -100, -20, -40, -90], [0, 0, 0, 0, 0, 0, 0, 0]);
    const p = pairCot(eur, usd, 52)!;
    expect(p.diff).toBe(90);
    expect(p.bias).toBe("bullish");
  });
});

describe("cotQuery and nextCotRelease", () => {
  it("asks only for each report's markets and fields", () => {
    const q = decodeURIComponent(cotQuery("disagg", "2023-12-01"));
    expect(q.includes("'088691'") && q.includes("'067651'")).toBe(true);
    expect(q.includes("'099741'")).toBe(false);
    expect(q.includes("swap__positions_short_all")).toBe(true);
  });
  it("finds Friday 3:30 pm New York", () => {
    // Saturday 12 Dec 2026 → Friday 18 Dec 2026, 15:30 EST = 20:30 UTC
    expect(nextCotRelease(new Date("2026-12-12T12:00:00Z")).toISOString()).toBe("2026-12-18T20:30:00.000Z");
    // Friday before the release → the same day
    expect(nextCotRelease(new Date("2026-12-18T15:00:00Z")).toISOString()).toBe("2026-12-18T20:30:00.000Z");
    // Summer (EDT): Friday 10 Jul 2026, 15:30 = 19:30 UTC
    expect(nextCotRelease(new Date("2026-07-08T12:00:00Z")).toISOString()).toBe("2026-07-10T19:30:00.000Z");
  });
});
