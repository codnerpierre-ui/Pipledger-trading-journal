import { describe, expect, it } from "vitest";
import { barPos, barTime, cleanDrawings, fibPrice } from "./drawings";

describe("chart drawings", () => {
  const times = [100, 200, 300, 600];
  it("maps times to bar positions and back", () => {
    expect(barPos(times, 200, 100)).toBe(1);
    expect(barPos(times, 450, 100)).toBe(2.5);
    expect(barPos(times, 800, 100)).toBe(5);
    expect(barPos(times, 0, 100)).toBe(-1);
    expect(barTime(times, 2.4, 100)).toBe(300);
    expect(barTime(times, 5, 100)).toBe(800);
    expect(barTime(times, -2, 100)).toBe(-100);
  });

  it("prices Fibonacci levels from the end point back to the start", () => {
    const a = { t: 0, p: 1.1 };
    const b = { t: 1, p: 1.2 };
    expect(fibPrice(a, b, 0)).toBeCloseTo(1.2);
    expect(fibPrice(a, b, 0.5)).toBeCloseTo(1.15);
    expect(fibPrice(a, b, 1)).toBeCloseTo(1.1);
  });

  it("cleans saved drawings", () => {
    expect(cleanDrawings([{ id: "a", type: "hline", a: { t: 1, p: 2 }, color: "#ffffff" }])).toEqual([{ id: "a", type: "hline", a: { t: 1, p: 2 }, color: "#ffffff" }]);
    expect(cleanDrawings([{ id: "a", type: "trend", a: { t: 1, p: 2 }, color: "red" }])).toBeNull();
    expect(cleanDrawings([{ id: "w", type: "hline", a: { t: 1, p: 2 }, color: "#ffffff", width: 3, dash: "dotted" }])).toEqual([{ id: "w", type: "hline", a: { t: 1, p: 2 }, color: "#ffffff", width: 3, dash: "dotted" }]);
    expect(cleanDrawings([{ id: "w", type: "hline", a: { t: 1, p: 2 }, color: "#ffffff", width: 9, dash: "wavy" }])).toEqual([{ id: "w", type: "hline", a: { t: 1, p: 2 }, color: "#ffffff" }]);
    expect(cleanDrawings([{ id: "a", type: "fib", a: { t: 1, p: 2 }, b: { t: 2, p: 3 }, color: "javascript:" }])?.[0].color).toBe("#38bdf8");
    expect(cleanDrawings({})).toBeNull();
    expect(cleanDrawings([{ id: "p", type: "long", a: { t: 1, p: 1.1 }, b: { t: 9, p: 1.1 }, sl: 1.09, tp: 1.12, color: "#ffffff" }])?.[0]).toMatchObject({ sl: 1.09, tp: 1.12 });
    expect(cleanDrawings([{ id: "p", type: "short", a: { t: 1, p: 1.1 }, b: { t: 9, p: 1.1 }, color: "#ffffff" }])).toBeNull();
    expect(cleanDrawings([{ id: "x", type: "text", a: { t: 1, p: 1.1 }, text: "Asia high", color: "#ffffff" }])?.[0].text).toBe("Asia high");
    expect(cleanDrawings([{ id: "x", type: "text", a: { t: 1, p: 1.1 }, color: "#ffffff" }])).toBeNull();
  });
});
