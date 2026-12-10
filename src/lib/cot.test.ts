import { describe, expect, it } from "vitest";
import { crowdHint, pairLong, parseCot } from "./cot";

const row = (code: string, date: string, nl: number, ns: number, cl: number, cs: number) => ({
  cftc_contract_market_code: code, report_date_as_yyyy_mm_dd: `${date}T00:00:00.000`,
  nonrept_positions_long_all: String(nl), nonrept_positions_short_all: String(ns),
  noncomm_positions_long_all: String(cl), noncomm_positions_short_all: String(cs), open_interest_all: "914133",
});

describe("COT", () => {
  // Real Euro FX figures for Dec 1, 2026: small traders 89,259 long / 56,973 short; specs 237,157 / 332,251.
  const json = [
    row("099741", "2026-12-01", 89259, 56973, 237157, 332251),
    row("099741", "2026-11-24", 87142, 58062, 233159, 356063),
    row("097741", "2026-12-01", 30000, 70000, 50000, 50000),
  ];
  it("computes long shares per market, oldest first", () => {
    const rows = parseCot(json);
    const eur = rows.find((r) => r.key === "EUR")!;
    expect(eur.weeks.map((w) => w.date)).toEqual(["2026-11-24", "2026-12-01"]);
    expect(eur.weeks[1].smallLong).toBeCloseTo(61.04, 1);
    expect(eur.weeks[1].specLong).toBeCloseTo(41.65, 1);
  });
  it("flips USD/XXX pairs and flags crowded sides", () => {
    const rows = parseCot(json);
    const eur = rows.find((r) => r.key === "EUR")!;
    const jpy = rows.find((r) => r.key === "JPY")!;
    expect(pairLong(jpy, jpy.weeks[0])).toBeCloseTo(70, 6); // 30% long yen = 70% long USD/JPY
    expect(crowdHint(eur)).toEqual({ side: "long", pct: eur.weeks[1].smallLong, bias: "bearish" });
    expect(crowdHint(jpy)?.side).toBe("long");
  });
  it("ignores junk", () => {
    expect(parseCot({ error: true })).toEqual([]);
  });
});
