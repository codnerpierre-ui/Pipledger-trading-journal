import { describe, expect, it } from "vitest";
import { cleanHeadline, parseRelease, releaseCurrency, toSquawk, SQUAWK_SOURCES } from "./squawk";

describe("squawk", () => {
  it("strips the source prefix", () => {
    expect(cleanHeadline("FinancialJuice: China PBOC forecast to fix yuan midpoint at 6.6665")).toBe("China PBOC forecast to fix yuan midpoint at 6.6665");
  });

  it("parses data releases and reads the surprise", () => {
    const r = parseRelease("UK RICS Housing Survey Actual -41 (Forecast -38, Previous -36)");
    expect(r?.event).toBe("UK RICS Housing Survey");
    expect(r?.actual).toBe("-41");
    expect(r?.forecast).toBe("-38");
    expect(r?.previous).toBe("-36");
    expect(r?.outlook).toEqual({ kind: "result", dir: "lower", bias: "bearish" });
  });

  it("handles a missing forecast and inverted releases", () => {
    const r = parseRelease("Foreign Investment Japanese Stocks Actual -260.8B (Forecast -, Previous -468.4B)");
    expect(r?.forecast).toBeNull();
    expect(r?.outlook?.dir).toBe("higher");
    expect(parseRelease("US Initial Jobless Claims Actual 240K (Forecast 225K, Previous 221K)")?.outlook?.bias).toBe("bearish");
    expect(parseRelease("Gold rises to a record high")).toBeNull();
    expect(parseRelease("New Zealand Visitor Arrivals Actual 2,810 (Forecast -, Previous 2,290 ,Revision 2,700)")?.previous).toBe("2,290");
  });

  it("maps releases to currencies and flags important headlines", () => {
    expect(releaseCurrency("UK RICS Housing Survey")).toBe("GBP");
    expect(releaseCurrency("Australia Employment Change")).toBe("AUD");
    const it = toSquawk(SQUAWK_SOURCES[0], { title: "FinancialJuice: Fed's Powell: rates are in a good place", link: "https://www.financialjuice.com/News/1", date: "2026-12-10T00:58:29.000Z", summary: "" });
    expect(it.important).toBe(true);
    expect(it.currencies).toContain("USD");
    expect(it.sourceShort).toBe("FJ");
  });
});
