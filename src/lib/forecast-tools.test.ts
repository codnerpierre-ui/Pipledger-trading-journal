import { describe, expect, it } from "vitest";
import type { Candle } from "./backtest";
import { anchoredVwap, forecastOutcome, ghostCandles, hasVolume, volumeProfile } from "./forecast-tools";

const k = (t: number, o: number, h: number, l: number, c: number, v?: number): Candle => ({ t, o, h, l, c, ...(v ? { v } : {}) });

describe("anchored VWAP", () => {
  it("weights by volume when there is volume", () => {
    const c = [k(0, 1, 3, 0, 2, 10), k(1, 2, 6, 3, 3, 30)]; // typical 5/3 and 4
    const v = anchoredVwap(c, 0, 1);
    expect(v[0]).toBeCloseTo(5 / 3);
    expect(v[1]).toBeCloseTo((5 / 3 * 10 + 4 * 30) / 40);
  });
  it("counts every bar the same without volume (forex on Yahoo)", () => {
    const c = [k(0, 1, 3, 0, 2), k(1, 2, 6, 3, 3)];
    expect(hasVolume(c, 0, 1)).toBe(false);
    expect(anchoredVwap(c, 0, 1)[1]).toBeCloseTo((5 / 3 + 4) / 2);
  });
  it("starts at the anchor", () => {
    const c = [k(0, 1, 3, 0, 2), k(1, 2, 6, 3, 3), k(2, 3, 4, 2, 3)];
    expect(anchoredVwap(c, 1, 2).length).toBe(2);
  });
});

describe("volume profile", () => {
  it("finds the point of control and a value area holding 70%", () => {
    const c = [k(0, 10, 11, 9, 10.5, 5), k(1, 10.5, 10.6, 10.4, 10.5, 100), k(2, 10.5, 12, 10, 11, 5)];
    const p = volumeProfile(c, 0, 2, 10)!;
    expect(p.volume).toBe(true);
    const mid = (p.rows[p.poc].lo + p.rows[p.poc].hi) / 2;
    expect(Math.abs(mid - 10.5) < 0.35).toBe(true);
    const tot = p.rows.reduce((s, r) => s + r.up + r.down, 0);
    const va = p.rows.slice(p.vaLo, p.vaHi + 1).reduce((s, r) => s + r.up + r.down, 0);
    expect(va / tot >= 0.7).toBe(true);
    expect(tot).toBeCloseTo(110);
  });
  it("splits up and down bars", () => {
    const p = volumeProfile([k(0, 1, 2, 1, 2, 4), k(1, 2, 2, 1, 1, 6)], 0, 1, 2)!;
    expect(p.rows[0].up + p.rows[1].up).toBeCloseTo(4);
    expect(p.rows[0].down + p.rows[1].down).toBeCloseTo(6);
  });
});

describe("position forecast", () => {
  const c = [k(0, 1, 1.1, 0.9, 1), k(1, 1, 1.2, 0.95, 1.1), k(2, 1.1, 1.5, 1.05, 1.4)];
  it("succeeds when price reaches the target in time", () => {
    expect(forecastOutcome(c, 2, 0, 1, 1.45, 2)).toEqual({ state: "success", at: 2 });
  });
  it("fails once its time is up without the target", () => {
    expect(forecastOutcome(c, 2, 0, 1, 1.45, 1).state).toBe("failure");
  });
  it("waits while the replay hasn't got there", () => {
    expect(forecastOutcome(c, 1, 0, 1, 1.45, 5).state).toBe("pending");
  });
  it("works downwards", () => {
    expect(forecastOutcome(c, 2, 0, 1, 0.95, 5)).toEqual({ state: "success", at: 1 });
  });
});

describe("ghost feed", () => {
  it("makes one candle per bar along the path, each opening at the last close", () => {
    const g = ghostCandles([{ x: 10, p: 1 }, { x: 14, p: 2 }], 0.01);
    expect(g.length).toBe(4);
    expect(g[0].o).toBe(1);
    expect(g[0].c).toBeCloseTo(1.25);
    expect(g[1].o).toBeCloseTo(g[0].c);
    expect(g[3].c).toBeCloseTo(2);
    for (const q of g) expect(q.h >= Math.max(q.o, q.c) && q.l <= Math.min(q.o, q.c)).toBe(true);
  });
  it("needs two points", () => {
    expect(ghostCandles([{ x: 1, p: 1 }], 0.1)).toEqual([]);
  });
});
