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
    // three-point tools need c; brushes need their points
    const A = { t: 1, p: 2 }, B = { t: 2, p: 3 }, C = { t: 3, p: 2.5 };
    expect(cleanDrawings([{ id: "c", type: "channel", a: A, b: B, color: "#ffffff" }])).toBeNull();
    expect(cleanDrawings([{ id: "c", type: "channel", a: A, b: B, c: C, color: "#ffffff" }])).toEqual([{ id: "c", type: "channel", a: A, b: B, c: C, color: "#ffffff" }]);
    expect(cleanDrawings([{ id: "p", type: "brush", a: A, b: B, pts: [A, B, C], color: "#ffffff" }])![0].pts!.length).toBe(3);
    expect(cleanDrawings([{ id: "p", type: "brush", a: A, b: B, pts: [A], color: "#ffffff" }])).toBeNull();
    expect(cleanDrawings([{ id: "u", type: "arrowup", a: A, color: "#ffffff" }])).toEqual([{ id: "u", type: "arrowup", a: A, color: "#ffffff" }]);
    expect(cleanDrawings([{ id: "l", type: "long", a: A, b: B, sl: 1.5, tp: 3, risk: 250, color: "#ffffff" }])![0].risk).toBe(250);
    expect(cleanDrawings([{ id: "a", type: "fib", a: { t: 1, p: 2 }, b: { t: 2, p: 3 }, color: "javascript:" }])?.[0].color).toBe("#38bdf8");
    expect(cleanDrawings({})).toBeNull();
    expect(cleanDrawings([{ id: "p", type: "long", a: { t: 1, p: 1.1 }, b: { t: 9, p: 1.1 }, sl: 1.09, tp: 1.12, color: "#ffffff" }])?.[0]).toMatchObject({ sl: 1.09, tp: 1.12 });
    expect(cleanDrawings([{ id: "p", type: "short", a: { t: 1, p: 1.1 }, b: { t: 9, p: 1.1 }, color: "#ffffff" }])).toBeNull();
    expect(cleanDrawings([{ id: "x", type: "text", a: { t: 1, p: 1.1 }, text: "Asia high", color: "#ffffff" }])?.[0].text).toBe("Asia high");
    expect(cleanDrawings([{ id: "x", type: "text", a: { t: 1, p: 1.1 }, color: "#ffffff" }])).toBeNull();
  });
});

describe("position settings", () => {
  it("keeps valid style, risk % and account size, drops the rest", async () => {
    const { cleanDrawings, posStyle, hexA, POS_DEFAULT } = await import("./drawings");
    const out = cleanDrawings([{ id: "p", type: "long", a: { t: 1, p: 1.1 }, b: { t: 9, p: 1.1 }, sl: 1.09, tp: 1.12, color: "#22c55e",
      riskPct: 1.5, acct: 25000, ps: { tp: "#00ff00", sl: "red", op: 0.35, lw: 3, fs: 40, labels: "selected", compact: true, junk: 1 } }])!;
    expect(out[0].riskPct).toBe(1.5);
    expect(out[0].acct).toBe(25000);
    expect(out[0].ps).toEqual({ tp: "#00ff00", op: 0.35, lw: 3, labels: "selected", compact: true });
    expect(posStyle(out[0].ps).sl).toBe(POS_DEFAULT.sl);
    expect(posStyle(undefined, { fs: 14 }).fs).toBe(14);
    expect(hexA("#089981", 0.2)).toBe("rgba(8,153,129,0.2)");
  });
  it("keeps the P&L label style and the hidden flag", async () => {
    const { cleanDrawings, posStyle } = await import("./drawings");
    const out = cleanDrawings([{ id: "p", type: "short", a: { t: 1, p: 1.1 }, b: { t: 9, p: 1.1 }, sl: 1.11, tp: 1.08, color: "#22c55e", hidden: true,
      ps: { win: "#0000ff", loss: "nope", pop: 0.5, tagOp: 0.1, pfs: 13, qty: false, shade: false, ptxt: "#000000" } }])!;
    expect(out[0].hidden).toBe(true);
    expect(out[0].ps).toEqual({ win: "#0000ff", ptxt: "#000000", qty: false, shade: false, pop: 0.5, pfs: 13 });
    expect(posStyle(out[0].ps).rr).toBe(true);
    expect(cleanDrawings([{ id: "h", type: "hline", a: { t: 1, p: 1.1 }, color: "#ffffff", hidden: "yes" }])![0].hidden).toBeUndefined();
  });
});
