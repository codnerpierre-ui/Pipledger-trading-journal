import { describe, expect, it } from "vitest";
import { addMonths, cleanHex, formatDateValue, hexToHsv, hsvToHex, monthGrid, parseDateValue, placePanel } from "./popups";

describe("date picker", () => {
  it("reads and writes input values", () => {
    expect(parseDateValue("2026-12-24T16:43")).toEqual({ y: 2026, m: 12, d: 24, h: 16, min: 43 });
    expect(formatDateValue({ y: 2026, m: 3, d: 4, h: 5, min: 6 }, true)).toBe("2026-03-04T05:06");
    expect(formatDateValue(parseDateValue("2026-03-04")!, false)).toBe("2026-03-04");
    expect(parseDateValue("")).toBe(null);
    expect(parseDateValue("2026-02-30")).toBe(null);
  });
  it("moves between months, keeping the day when it exists", () => {
    const p = { y: 2027, m: 1, d: 31, h: 0, min: 0 };
    expect(formatDateValue(addMonths(p, 1), false)).toBe("2027-02-28");
    expect(formatDateValue(addMonths(p, -1), false)).toBe("2026-12-31");
    expect(formatDateValue(addMonths(p, -13), false)).toBe("2025-12-31");
  });
  it("lays out six weeks", () => {
    const g = monthGrid(2026, 12, 0); // 1 Dec 2026 is a Tuesday
    expect(g.length).toBe(42);
    expect(g[0]).toEqual({ y: 2026, m: 11, d: 29, out: true });
    expect(g[2]).toEqual({ y: 2026, m: 12, d: 1, out: false });
    expect(monthGrid(2026, 12, 1)[0].d).toBe(30);
  });
});

describe("colour picker", () => {
  it("converts both ways", () => {
    for (const c of ["#22c55e", "#ef4444", "#38bdf8", "#000000", "#ffffff", "#7f7f7f", "#0000ff", "#ff00aa"]) expect(hsvToHex(hexToHsv(c))).toBe(c);
  });
  it("accepts typed colours", () => {
    expect(cleanHex("ABC")).toBe("#aabbcc");
    expect(cleanHex("#22C55E")).toBe("#22c55e");
    expect(cleanHex("#22C5")).toBe(null);
  });
});

describe("panel placement", () => {
  const view = { width: 800, height: 1000 };
  it("goes under the field, or above when there's no room", () => {
    expect(placePanel({ top: 100, left: 30, width: 700, height: 48 }, { width: 700, height: 200 }, view).top).toBe(154);
    expect(placePanel({ top: 900, left: 30, width: 700, height: 48 }, { width: 700, height: 200 }, view).top).toBe(694);
  });
  it("puts a calendar over the field rather than cutting it", () => {
    const p = placePanel({ top: 300, left: 30, width: 300, height: 48 }, { width: 320, height: 540 }, { width: 360, height: 640 }, true);
    expect(p).toEqual({ top: 50, left: 20, maxHeight: 624 });
  });
  it("stays on screen", () => {
    const p = placePanel({ top: 500, left: 700, width: 80, height: 40 }, { width: 320, height: 2000 }, view);
    expect(p.left).toBe(472);
    expect(p.top + p.maxHeight <= 1000).toBe(true);
  });
});
