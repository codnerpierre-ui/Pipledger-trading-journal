import { describe, expect, it } from "vitest";
import { pipSize, pipsBetween } from "./pips";

describe("pips", () => {
  it("uses 0.01 for JPY pairs and 0.0001 otherwise", () => {
    expect(pipSize("USDJPY")).toBe(0.01);
    expect(pipSize("EURUSD")).toBe(0.0001);
  });

  it("counts pips in the trade's favour", () => {
    expect(pipsBetween("EURUSD", "LONG", 1.1, 1.1025)).toBe(25);
    expect(pipsBetween("EURUSD", "SHORT", 1.1, 1.1025)).toBe(-25);
    expect(pipsBetween("USDJPY", "SHORT", 150.5, 150)).toBe(50);
  });
});
