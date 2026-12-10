import { describe, expect, it } from "vitest";
import { DEFAULT_STUDIES, atr, bollinger, cleanStudies, ema, heikinAshi, macd, rsi, sma, stochastic } from "./indicators";

const close = [44.34, 44.09, 44.15, 43.61, 44.33, 44.83, 45.1, 45.42, 45.84, 46.08, 45.89, 46.03, 45.61, 46.28, 46.28, 46.0, 46.03, 46.41, 46.22, 45.64];
const r2 = (v: number | null) => (v == null ? null : Math.round(v * 100) / 100);

describe("indicators", () => {
  it("moving averages", () => {
    expect(sma([1, 2, 3, 4, 5], 3)).toEqual([null, null, 2, 3, 4]);
    const e = ema([1, 2, 3, 4, 5], 3);
    expect(e.slice(0, 3)).toEqual([null, null, 2]);
    expect(e[3]).toBe(3);
    expect(e[4]).toBe(4);
    expect(ema([null, 2, 4, 6], 2)).toEqual([null, null, 3, 5]);
  });

  it("RSI (Wilder) matches the textbook example", () => {
    const r = rsi(close, 14);
    expect(r[13]).toBeNull();
    expect(r2(r[14])).toBe(70.46);
    expect(r2(r[15])).toBe(66.25);
    expect(rsi([1, 1, 1, 1], 2)[3]).toBe(50);
  });

  it("Bollinger bands and MACD", () => {
    const b = bollinger([2, 4, 4, 4, 5, 5, 7, 9], 8, 2);
    expect(b.mid[7]).toBe(5);
    expect(b.upper[7]).toBe(9);
    expect(b.lower[7]).toBe(1);
    const m = macd(close.concat(close), 3, 6, 3);
    expect(m.macd[4]).toBeNull();
    expect(m.macd[5]).not.toBeNull();
    expect(m.hist[7]).toBe(m.macd[7]! - m.signal[7]!);
  });

  it("stochastic, ATR and Heikin Ashi", () => {
    const c = close.map((v, i) => ({ t: i, o: v, h: v + 0.5, l: v - 0.5, c: v }));
    const s = stochastic(c, 5, 1, 1);
    expect(s.k[3]).toBeNull();
    expect(s.k[4]! >= 0 && s.k[4]! <= 100).toBe(true);
    const a = atr(c, 3);
    expect(a[2]).toBeNull();
    expect(a[3]! > 0).toBe(true);
    const ha = heikinAshi([{ t: 0, o: 1, h: 3, l: 0, c: 2 }, { t: 1, o: 2, h: 4, l: 1, c: 3 }]);
    expect(ha[0]).toEqual({ t: 0, o: 1.5, h: 3, l: 0, c: 1.5 });
    expect(ha[1]).toEqual({ t: 1, o: 1.5, h: 4, l: 1, c: 2.5 });
  });

  it("cleans stored settings", () => {
    expect(cleanStudies(null)).toEqual(DEFAULT_STUDIES);
    const s = cleanStudies({ style: "heikin", rsi: { on: true, n: 9000 }, ema1: { on: "yes", n: 9 } });
    expect(s.style).toBe("heikin");
    expect(s.rsi).toEqual({ on: true, n: 100 });
    expect(s.ema1).toEqual({ on: false, n: 9 });
  });
});
