import { describe, expect, it } from "vitest";
import { cleanScaleMode, isRange, rangeStart, rangeTf, utcOffsetLabel } from "./chart-range";

describe("chart ranges", () => {
  const end = Date.UTC(2026, 11, 22, 23, 0) / 1000; // Tue 22 Dec 2026 23:00 UTC
  it("counts back from the last bar by day, calendar month or year", () => {
    expect(rangeStart("1D", end)).toBe(end - 86_400);
    expect(rangeStart("5D", end)).toBe(end - 5 * 86_400);
    expect(rangeStart("1M", end)).toBe(Date.UTC(2026, 10, 22, 23, 0) / 1000);
    expect(rangeStart("YTD", end)).toBe(Date.UTC(2026, 0, 1) / 1000);
    expect(rangeStart("1Y", end)).toBe(Date.UTC(2025, 11, 22, 23, 0) / 1000);
    expect(rangeStart("5Y", end)).toBe(Date.UTC(2021, 11, 22, 23, 0) / 1000);
  });
  it("picks a timeframe that fits each range", () => {
    expect(rangeTf("1D")).toBe("M5");
    expect(rangeTf("3M")).toBe("H4");
    expect(rangeTf("All")).toBe("MN");
    expect(isRange("YTD")).toBe(true);
    expect(isRange("2Y")).toBe(false);
  });
  it("labels time zones by their UTC offset", () => {
    expect(utcOffsetLabel("America/Santo_Domingo", new Date(Date.UTC(2026, 11, 22)))).toBe("UTC-4");
    expect(utcOffsetLabel("Asia/Kolkata", new Date(Date.UTC(2026, 11, 22)))).toBe("UTC+5:30");
    expect(utcOffsetLabel("UTC")).toBe("UTC");
    expect(utcOffsetLabel("Not/AZone")).toBe("UTC");
  });
  it("keeps only known scale modes", () => {
    expect(cleanScaleMode("log")).toBe("log");
    expect(cleanScaleMode("weird")).toBe("normal");
  });
});
