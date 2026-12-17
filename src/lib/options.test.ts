import { describe, expect, it } from "vitest";
import { parseCboeChain, parseOcc, summarizeChain, underlyingFor } from "./options";

describe("options chains", () => {
  it("reads OCC option symbols", () => {
    expect(parseOcc("SPY261218C00600000")).toEqual({ expiry: "2026-12-18", type: "C", strike: 600 });
    expect(parseOcc("FXE270115P00101500")).toEqual({ expiry: "2027-01-15", type: "P", strike: 101.5 });
    expect(parseOcc("nope")).toBe(null);
  });
  it("reads Cboe's delayed quotes and sums up a chain", () => {
    const raw = { timestamp: "2026-12-17 10:00:00", data: { current_price: 101, iv30: 8.2, options: [
      { option: "FXE261218C00100000", open_interest: 500, volume: 40, iv: 0.07, bid: 1.1, ask: 1.2 },
      { option: "FXE261218C00102000", open_interest: 900, volume: 10, iv: 0.08 },
      { option: "FXE261218P00100000", open_interest: 700, volume: 60, iv: 0.09 },
      { option: "FXE261218P00098000", open_interest: 200, volume: 0, iv: null },
      { option: "FXE270115C00105000", open_interest: 300, volume: 5 },
      { option: "FXE261120C00100000", open_interest: 999, volume: 999 }, // expired
      { option: "junk" },
    ] } };
    const c = parseCboeChain(raw);
    expect(c.price).toBe(101);
    expect(c.options.length).toBe(6);
    const s = summarizeChain(c.options, c.price, "2026-12-17");
    expect(s.expiries).toEqual(["2026-12-18", "2027-01-15"]);
    expect(s.expiry).toBe("2026-12-18");
    expect(s.pcrVolume).toBe(1.09); // 60 / 55
    expect(s.pcrOi).toBe(0.53); // 900 / 1700
    expect(s.topCalls[0]).toEqual({ strike: 102, oi: 900 });
    expect(s.rows.map((r) => r.strike)).toEqual([98, 100, 102]);
    expect(s.maxPain).toBe(100);
    expect(summarizeChain(c.options, 101, "2026-12-17", "2027-01-15").rows).toEqual([{ strike: 105, callOi: 300, putOi: 0, callVol: 5, putVol: 0, callIv: null, putIv: null }]);
  });
  it("maps chart markets to option underlyings", () => {
    expect(underlyingFor("XAUUSD")).toBe("GLD");
    expect(underlyingFor("BTCUSD")).toBe(null);
  });
});
