import { describe, expect, it } from "vitest";
import { barPos, barTime, cleanDrawings, cleanTradeLook, fibPrice, levelText, tradeLook, type TradeLook } from "./drawings";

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

describe("drawing look and settings", () => {
  const base = { id: "d1", type: "rect", a: { t: 100, p: 1.1 }, b: { t: 200, p: 1.2 }, color: "#38bdf8" };
  it("keeps valid style, lock and timeframe visibility", async () => {
    const { cleanDrawings } = await import("./drawings");
    const out = cleanDrawings([{ ...base, locked: true, hideOn: ["m", "x", "d"], ds: { fill: "#ff0000", fillOp: 3, fs: 99, bold: true, txt: "red", levels: [{ v: 0.5, on: true }, { v: 99 }, { v: 1.618, on: false }] } }])!;
    expect(out[0].locked).toBe(true);
    expect(out[0].hideOn).toEqual(["m", "d"]);
    expect(out[0].ds).toEqual({ fill: "#ff0000", fillOp: 1, fs: 28, bold: true, levels: [{ v: 0.5, on: true }, { v: 1.618, on: false }] });
    const plain = cleanDrawings([{ ...base, ds: { txt: "nope" }, hideOn: "m", locked: "yes" }])!;
    expect(plain[0].ds).toBe(undefined);
    expect(plain[0].hideOn).toBe(undefined);
    expect(plain[0].locked).toBe(undefined);
  });
  it("shows a drawing only on the timeframes picked", async () => {
    const { shownOn, tfGroupOf } = await import("./drawings");
    expect(tfGroupOf(60)).toBe("m");
    expect(tfGroupOf(3600)).toBe("h");
    expect(tfGroupOf(86_400)).toBe("d");
    expect(tfGroupOf(604_800)).toBe("w");
    const d = { ...base, type: "rect" as const, hideOn: ["m" as const] };
    expect(shownOn(d, 300)).toBe(false);
    expect(shownOn(d, 3600)).toBe(true);
    expect(shownOn({ ...d, hidden: true, hideOn: undefined }, 3600)).toBe(false);
  });
  it("draws the Fibonacci levels that are switched on, in order", async () => {
    const { levelsOf, FIB_LEVELS } = await import("./drawings");
    expect(levelsOf({ ...base, type: "fib" })).toEqual(FIB_LEVELS);
    expect(levelsOf({ ...base, type: "fib", ds: { levels: [{ v: 1, on: true }, { v: 0.5, on: false }, { v: 0, on: true }] } })).toEqual([0, 1]);
  });
  it("applies a tool's saved look to new drawings", async () => {
    const { cleanToolDefaults, withToolDefault } = await import("./drawings");
    const defs = cleanToolDefaults({ rect: { color: "#123456", width: 3, dash: "dotted", ds: { noFill: true } }, long: { color: "#000000" }, nope: {}, trend: { color: "bad" } });
    expect(Object.keys(defs)).toEqual(["rect"]);
    const d = withToolDefault({ ...base, type: "rect" }, defs);
    expect(d.color).toBe("#123456");
    expect(d.width).toBe(3);
    expect(d.ds).toEqual({ noFill: true });
    expect(withToolDefault({ ...base, type: "trend" }, defs).color).toBe("#38bdf8");
  });
  it("reads and writes dates in the chart's time zone", async () => {
    const { zonedInput, fromZonedInput } = await import("./drawings");
    const t = Date.UTC(2026, 6, 1, 14, 30) / 1000;
    expect(zonedInput(t, "UTC")).toBe("2026-07-01T14:30");
    expect(zonedInput(t, "America/New_York")).toBe("2026-07-01T10:30");
    expect(fromZonedInput("2026-07-01T10:30", "America/New_York")).toBe(t);
    const w = Date.UTC(2026, 0, 15, 15, 0) / 1000;
    expect(fromZonedInput("2026-01-15T10:00", "America/New_York")).toBe(w);
    expect(fromZonedInput("nope", "UTC")).toBe(null);
  });
});

describe("Fibonacci labels", () => {
  it("puts the level and price left or right, above, on or under the line", async () => {
    const { fibLabel, cleanDrawStyle } = await import("./drawings");
    expect(fibLabel(undefined, 0.618, "1.1000", 10, 200, 50)).toEqual({ text: "0.618 (1.1000)", x: 14, y: 47, anchor: "start" });
    expect(fibLabel({ lblH: "right", lblV: "bottom" }, 0.5, "1.2", 10, 200, 50)).toEqual({ text: "0.5 (1.2)", x: 196, y: 62, anchor: "end" });
    expect(fibLabel({ noPrices: true }, 1, "1.2", 0, 100, 0).text).toBe("1");
    expect(fibLabel({ noValues: true }, 1, "1.2", 0, 100, 0).text).toBe("1.2");
    expect(cleanDrawStyle({ lblH: "right", lblV: "middle", noPrices: true, x: 1 })).toEqual({ lblH: "right", lblV: "middle", noPrices: true });
    expect(cleanDrawStyle({ lblH: "up" })).toBe(undefined);
  });
});

describe("more tools", () => {
  it("knows the new tools' points and levels", async () => {
    const { threePoint, twoPoint, defaultLevels, levelsOf, cleanDrawings } = await import("./drawings");
    expect(threePoint("pitchfork")).toBe(true);
    expect(twoPoint("gannfan")).toBe(true);
    expect(threePoint("gannfan")).toBe(false);
    expect(defaultLevels("fibarcs")).toEqual([0.382, 0.5, 0.618, 1]);
    expect(levelsOf({ id: "x", type: "fibfan", a: { t: 1, p: 1 }, color: "#fff" })).toEqual([0, 0.236, 0.382, 0.5, 0.618, 0.786, 1]);
    const d = cleanDrawings([{ id: "p", type: "pitchfork", a: { t: 1, p: 1 }, b: { t: 2, p: 2 }, c: { t: 3, p: 1.5 }, color: "#38bdf8" }])!;
    expect(d[0].c).toEqual({ t: 3, p: 1.5 });
  });
  it("fits a regression line", async () => {
    const { regression } = await import("./drawings");
    const r = regression([1, 2, 3, 4])!;
    expect(r.slope).toBeCloseTo(1, 9);
    expect(r.start).toBeCloseTo(1, 9);
    expect(r.dev).toBeCloseTo(0, 9);
    expect(regression([1])).toBe(null);
  });
});

describe("tool settings like advanced charts", () => {
  it("keeps line ends, stats, text placement and names", async () => {
    const { cleanDrawStyle, cleanDrawings, statsOf } = await import("./drawings");
    expect(cleanDrawStyle({ capL: "circle", capR: "none", stats: ["pct", "bogus", "range"], statsPos: "right", statsHover: true, mid: true, plabels: true, txtV: "above", txtH: "left", name: "  Key level " }))
      .toEqual({ capL: "circle", stats: ["range", "pct"], statsPos: "right", statsHover: true, mid: true, plabels: true, txtV: "above", txtH: "left", name: "Key level" });
    const [r] = cleanDrawings([{ id: "r", type: "rect", a: { t: 1, p: 1 }, b: { t: 2, p: 2 }, color: "#38bdf8", text: "Supply zone" }])!;
    expect(r.text).toBe("Supply zone");
    const [b] = cleanDrawings([{ id: "b", type: "brush", a: { t: 1, p: 1 }, b: { t: 2, p: 2 }, pts: [{ t: 1, p: 1 }, { t: 2, p: 2 }], color: "#38bdf8", text: "x" }])!;
    expect(b.text).toBe(undefined);
    expect(statsOf({ id: "i", type: "info", a: { t: 1, p: 1 }, color: "#fff" }).length).toBe(7);
    expect(statsOf({ id: "t", type: "trend", a: { t: 1, p: 1 }, color: "#fff" })).toEqual([]);
  });
  it("places a box's text and resizes a box by any handle", async () => {
    const { boxTextAt, resizeBox } = await import("./drawings");
    const box = { l: 10, t: 20, r: 110, b: 70 };
    expect(boxTextAt(box)).toEqual({ x: 60, y: 45 + 13 * 0.35, anchor: "middle" });
    expect(boxTextAt(box, "above", "left")).toEqual({ x: 16, y: 14, anchor: "start" });
    expect(boxTextAt(box, "below", "right", 10)).toEqual({ x: 104, y: 82, anchor: "end" });
    const d = { id: "r", type: "rect" as const, a: { t: 100, p: 1.1 }, b: { t: 200, p: 1.2 }, color: "#fff" };
    expect(resizeBox(d, "c1", { t: 90, p: 1.25 })).toMatchObject({ a: { t: 90, p: 1.1 }, b: { t: 200, p: 1.25 } });
    expect(resizeBox(d, "c2", { t: 210, p: 1.05 })).toMatchObject({ a: { t: 100, p: 1.05 }, b: { t: 210, p: 1.2 } });
    expect(resizeBox(d, "ea", { t: 50, p: 9 })).toMatchObject({ a: { t: 50, p: 1.1 }, b: d.b });
    expect(resizeBox(d, "pb", { t: 50, p: 1.3 })).toMatchObject({ a: d.a, b: { t: 200, p: 1.3 } });
  });
});

describe("trade look on the chart", () => {
  it("defaults to lines with price, % and amount", () => {
    const l = tradeLook(null);
    expect(l.view).toBe("lines");
    expect(levelText("tp", { price: "3808.98", pips: "1048", pct: "2.83%", amount: "$209.66" }, l)).toBe("TP · 3808.98 · 2.83% · $209.66");
  });
  it("hides what the trader turns off and drops bad values", () => {
    const l = tradeLook({ amount: false, pct: false, pips: true, view: "nope" } as unknown as TradeLook);
    expect(l.view).toBe("lines");
    expect(levelText("sl", { price: "3656.32", pips: "478", pct: "1.29%", amount: "$95.66" }, l)).toBe("SL · 3656.32 · 478 pips");
    expect(levelText("sl", { price: "1", pips: "2", pct: "3%", amount: null }, tradeLook({ price: false, pct: false }))).toBe("SL");
    expect(cleanTradeLook({ view: "box", pnl: "yes" })).toEqual({ view: "box" });
  });
});
