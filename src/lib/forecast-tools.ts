// Maths for the chart's forecasting and volume-based tools: anchored VWAP, volume profiles,
// position forecasts and the ghost feed's sketched candles.

import type { Candle } from "./backtest";

/** True when the bars carry volume (Yahoo has none for forex): otherwise every bar counts the same. */
export const hasVolume = (candles: Candle[], i0: number, i1: number): boolean => {
  for (let i = Math.max(0, i0); i <= Math.min(i1, candles.length - 1); i++) if ((candles[i].v ?? 0) > 0) return true;
  return false;
};

/**
 * Anchored VWAP from bar i0 to bar i1 (inclusive): the running average of each bar's typical
 * price (high + low + close) / 3, weighted by volume when there is any. One value per bar.
 */
export function anchoredVwap(candles: Candle[], i0: number, i1: number): number[] {
  const out: number[] = [];
  const vol = hasVolume(candles, i0, i1);
  let pv = 0;
  let vv = 0;
  for (let i = Math.max(0, i0); i <= Math.min(i1, candles.length - 1); i++) {
    const k = candles[i];
    const wgt = vol ? k.v ?? 0 : 1;
    pv += ((k.h + k.l + k.c) / 3) * wgt;
    vv += wgt;
    out.push(vv > 0 ? pv / vv : (k.h + k.l + k.c) / 3);
  }
  return out;
}

export interface ProfileRow { lo: number; hi: number; up: number; down: number }
export interface Profile {
  rows: ProfileRow[];
  poc: number; // index of the row with the most volume (point of control)
  vaLo: number; // value area (70% of the volume around the POC): lowest row index
  vaHi: number; // … highest row index
  volume: boolean; // false: bars weighted equally (time at price)
}

/**
 * Volume profile of bars i0..i1: the price range cut into `count` rows, each bar's volume spread
 * evenly over the rows its high–low range covers, split into up (close ≥ open) and down bars.
 */
export function volumeProfile(candles: Candle[], i0: number, i1: number, count = 24): Profile | null {
  const a = Math.max(0, Math.min(i0, i1));
  const b = Math.min(candles.length - 1, Math.max(i0, i1));
  if (b < a) return null;
  let lo = Infinity;
  let hi = -Infinity;
  for (let i = a; i <= b; i++) { lo = Math.min(lo, candles[i].l); hi = Math.max(hi, candles[i].h); }
  if (!(hi > lo)) hi = lo + Math.abs(lo) * 1e-6 + 1e-9;
  const vol = hasVolume(candles, a, b);
  const step = (hi - lo) / count;
  const rows: ProfileRow[] = Array.from({ length: count }, (_, r) => ({ lo: lo + r * step, hi: lo + (r + 1) * step, up: 0, down: 0 }));
  for (let i = a; i <= b; i++) {
    const k = candles[i];
    const wgt = vol ? k.v ?? 0 : 1;
    if (!(wgt > 0)) continue;
    const r0 = Math.min(count - 1, Math.max(0, Math.floor((k.l - lo) / step)));
    const r1 = Math.min(count - 1, Math.max(0, Math.floor((k.h - lo) / step)));
    const share = wgt / (r1 - r0 + 1);
    for (let r = r0; r <= r1; r++) {
      if (k.c >= k.o) rows[r].up += share;
      else rows[r].down += share;
    }
  }
  const tot = (r: ProfileRow) => r.up + r.down;
  let poc = 0;
  for (let r = 1; r < count; r++) if (tot(rows[r]) > tot(rows[poc])) poc = r;
  // Value area: grow from the POC towards the bigger neighbour until 70% of the volume is in.
  const all = rows.reduce((s, r) => s + tot(r), 0);
  let vaLo = poc;
  let vaHi = poc;
  let inside = tot(rows[poc]);
  while (inside < all * 0.7 && (vaLo > 0 || vaHi < count - 1)) {
    const below = vaLo > 0 ? tot(rows[vaLo - 1]) : -1;
    const above = vaHi < count - 1 ? tot(rows[vaHi + 1]) : -1;
    if (above >= below) { vaHi++; inside += above; } else { vaLo--; inside += below; }
  }
  return { rows, poc, vaLo, vaHi, volume: vol };
}

/**
 * A position forecast from bar `from` at `price` to a target `target` by bar `until`: did price
 * reach the target in time? "pending" while the replay hasn't got there.
 */
export function forecastOutcome(candles: Candle[], ci: number, from: number, price: number, target: number, until: number): { state: "success" | "failure" | "pending"; at?: number } {
  const up = target >= price;
  const last = Math.min(ci, until, candles.length - 1);
  for (let i = Math.max(0, from + 1); i <= last; i++) {
    const k = candles[i];
    if (up ? k.h >= target : k.l <= target) return { state: "success", at: i };
  }
  return { state: ci >= until ? "failure" : "pending" };
}

/**
 * Ghost feed: candles that follow a sketched path. `path` holds bar positions and prices in
 * drawing order; one candle per whole bar from the first point to the last, each opening at the
 * previous close, with small wicks (`wick`, a price distance).
 */
export function ghostCandles(path: { x: number; p: number }[], wick: number): { pos: number; o: number; h: number; l: number; c: number }[] {
  if (path.length < 2) return [];
  const pts = [...path].sort((a, b) => a.x - b.x);
  const x0 = Math.round(pts[0].x);
  const x1 = Math.round(pts[pts.length - 1].x);
  const at = (x: number) => {
    if (x <= pts[0].x) return pts[0].p;
    for (let i = 1; i < pts.length; i++) {
      if (x <= pts[i].x) {
        const a = pts[i - 1];
        const b = pts[i];
        return b.x === a.x ? b.p : a.p + ((b.p - a.p) * (x - a.x)) / (b.x - a.x);
      }
    }
    return pts[pts.length - 1].p;
  };
  const out: { pos: number; o: number; h: number; l: number; c: number }[] = [];
  let prev = at(x0);
  for (let x = x0 + 1; x <= x1; x++) {
    const c = at(x);
    const o = prev;
    const body = Math.abs(c - o);
    const wk = Math.max(wick, body * 0.35);
    // Alternate the wick sizes a little so the candles don't look stamped out.
    const f = 0.5 + 0.5 * Math.abs(Math.sin(x * 12.9898));
    out.push({ pos: x, o, c, h: Math.max(o, c) + wk * f, l: Math.min(o, c) - wk * (1.5 - f) });
    prev = c;
  }
  return out;
}
