import { describe, expect, it } from "vitest";
import { cotIndex, fundsQuery, parseFunds, summarize, type FundWeek } from "./cot-funds";

const tffRow = (code: string, date: string, long: number, short: number) => ({
  cftc_contract_market_code: code,
  report_date_as_yyyy_mm_dd: `${date}T00:00:00.000`,
  open_interest_all: "914133",
  lev_money_positions_long: String(long),
  lev_money_positions_short: String(short),
  asset_mgr_positions_long: "482677",
  asset_mgr_positions_short: "294440",
});

describe("parseFunds", () => {
  it("reads leveraged funds for currencies and managed money for gold, oldest first", () => {
    const tff = [tffRow("099741", "2026-12-01", 125459, 188160), tffRow("099741", "2026-11-24", 125272, 181495), tffRow("099741", "2026-11-24", 1, 1)];
    const disagg = [{ cftc_contract_market_code: "088691", report_date_as_yyyy_mm_dd: "2026-12-01T00:00:00.000", open_interest_all: "349733", m_money_positions_long_all: "120824", m_money_positions_short_all: "28530" }];
    const rows = parseFunds(tff, disagg);
    expect(rows.map((r) => r.key)).toEqual(["EUR", "XAU"]);
    const eur = rows[0];
    expect(eur.weeks.map((w) => w.date)).toEqual(["2026-11-24", "2026-12-01"]);
    expect(eur.weeks[1].long).toBe(125459);
    expect(eur.weeks[1].assetNet).toBe(482677 - 294440);
    expect(rows[1].weeks[0].long - rows[1].weeks[0].short).toBe(120824 - 28530);
    expect(rows[1].weeks[0].assetNet).toBe(null);
  });

  it("ignores bad input", () => {
    expect(parseFunds(null, { error: true })).toEqual([]);
  });
});

const wk = (n: number, i: number): FundWeek => ({ date: `2026-01-${String(i + 1).padStart(2, "0")}`, long: n > 0 ? n : 0, short: n < 0 ? -n : 0, assetNet: null, openInterest: 1 });

describe("cotIndex and summarize", () => {
  it("places this week's net position in the range", () => {
    const weeks = [-100, -50, 0, 50, 100, 20, 40, 60].map(wk);
    expect(cotIndex(weeks)).toBe(80);
    expect(cotIndex(weeks.slice(0, 5))).toBe(null);
  });

  it("flags crowded positioning and the weekly change", () => {
    const s = summarize({ key: "EUR", name: "Euro FX", weeks: [-100, -50, 0, 50, 100, 20, 40, 95].map(wk) });
    expect(s?.net).toBe(95);
    expect(s?.change).toBe(55);
    expect(s?.extreme).toBe("long");
    const t = summarize({ key: "EUR", name: "Euro FX", weeks: [-100, -50, 0, 50, 100, 20, 40, -90].map(wk) });
    expect(t?.extreme).toBe("short");
    expect(t?.longPct).toBe(0);
  });
});

describe("fundsQuery", () => {
  it("asks only for that report's markets", () => {
    const q = decodeURIComponent(fundsQuery("disagg"));
    expect(q.includes("'088691'")).toBe(true);
    expect(q.includes("'099741'")).toBe(false);
    expect(q.includes("$limit=54")).toBe(true);
  });
});
