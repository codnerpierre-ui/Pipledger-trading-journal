// Chart drawings for the backtest replay: lines, boxes and Fibonacci levels,
// anchored to (time, price) so they stay put while the chart scrolls and zooms.

export type DrawingType =
  | "trend" | "ray" | "hline" | "vline" | "rect" | "fib" | "long" | "short" | "measure" | "text"
  // More TradingView-style tools
  | "extended" | "hray" | "cross" | "info" | "arrow" | "channel" | "fibext" | "ellipse" | "triangle" | "brush"
  | "pricelabel" | "arrowup" | "arrowdown" | "daterange" | "datepricerange";
export interface Pt { t: number; p: number }
export interface Drawing {
  id: string;
  type: DrawingType;
  a: Pt; // entry for long/short positions
  b?: Pt; // right edge for positions
  c?: Pt; // third point (channel width, fib extension, triangle)
  pts?: Pt[]; // brush strokes
  color: string;
  sl?: number; // positions
  tp?: number; // positions
  text?: string; // text notes
  width?: LineWidth; // line thickness, px
  dash?: LineDash;
  risk?: number; // positions: $ risked, when set by hand
}

export type LineWidth = 1 | 2 | 3 | 4;
export type LineDash = "solid" | "dashed" | "dotted";
export const LINE_WIDTHS: LineWidth[] = [1, 2, 3, 4];
export const LINE_DASHES: LineDash[] = ["solid", "dashed", "dotted"];
/** SVG dash pattern for a line style at a given width. */
export const dashArray = (dash: LineDash | undefined, width: number) =>
  dash === "dashed" ? `${width * 4} ${width * 3}` : dash === "dotted" ? `${width} ${width * 2.5}` : undefined;

export const DRAWING_TYPES: DrawingType[] = [
  "trend", "ray", "hline", "vline", "rect", "fib", "long", "short", "measure", "text",
  "extended", "hray", "cross", "info", "arrow", "channel", "fibext", "ellipse", "triangle", "brush",
  "pricelabel", "arrowup", "arrowdown", "daterange", "datepricerange",
];
/** The tools the classic chart knows how to draw. */
export const CLASSIC_TYPES = new Set<DrawingType>(["trend", "ray", "hline", "vline", "rect", "fib", "long", "short", "measure", "text"]);
export const FIB_EXT_LEVELS = [0, 0.618, 1, 1.272, 1.618, 2, 2.618];
export const MAX_BRUSH_POINTS = 600;
export const isPosition = (t: DrawingType) => t === "long" || t === "short";
export const DRAW_COLORS = ["#38bdf8", "#facc15", "#f472b6", "#4ade80", "#f87171", "#a78bfa", "#e2e8f0"];
export const FIB_LEVELS = [0, 0.236, 0.382, 0.5, 0.618, 0.786, 1];
export const MAX_DRAWINGS = 300;

const ONE_POINT = new Set<DrawingType>(["hline", "vline", "text", "hray", "cross", "pricelabel", "arrowup", "arrowdown"]);
const THREE_POINT = new Set<DrawingType>(["channel", "fibext", "triangle"]);
/** Lines, rays, boxes and Fibonacci need two points; horizontal and vertical lines one. */
export const twoPoint = (t: DrawingType) => !ONE_POINT.has(t) && !isPosition(t) && t !== "brush";
/** Channels, Fibonacci extensions and triangles take a third point. */
export const threePoint = (t: DrawingType) => THREE_POINT.has(t);
/** Price of a trend-based Fibonacci extension level: projects the a→b move from c. */
export const fibExtPrice = (a: Pt, b: Pt, c: Pt, level: number) => c.p + (b.p - a.p) * level;

/** Price of a Fibonacci level: 0 at the end point (b), 1 at the start point (a). */
export const fibPrice = (a: Pt, b: Pt, level: number) => b.p - (b.p - a.p) * level;

/**
 * Fractional bar position of a time on the chart. Between bars it interpolates;
 * before the first or after the last bar it steps by the timeframe.
 */
export function barPos(times: number[], t: number, step: number): number {
  const n = times.length;
  if (n === 0) return 0;
  if (t <= times[0]) return (t - times[0]) / step;
  if (t >= times[n - 1]) return n - 1 + (t - times[n - 1]) / step;
  let lo = 0;
  let hi = n - 1;
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1;
    if (times[mid] <= t) lo = mid;
    else hi = mid;
  }
  return lo + (t - times[lo]) / (times[hi] - times[lo]);
}

/** Time of the bar at a position (rounded to the nearest bar; past the ends it steps by the timeframe). */
export function barTime(times: number[], pos: number, step: number): number {
  const n = times.length;
  const i = Math.round(pos);
  if (n === 0) return i * step;
  if (i < 0) return times[0] + i * step;
  if (i >= n) return times[n - 1] + (i - (n - 1)) * step;
  return times[i];
}

/** Keep only well-formed drawings from a saved session (it comes back from the client). */
export function cleanDrawings(raw: unknown): Drawing[] | null {
  if (!Array.isArray(raw) || raw.length > MAX_DRAWINGS) return null;
  const num = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);
  const pt = (v: unknown): Pt | null => {
    const o = v as Record<string, unknown> | null;
    return o && num(o.t) && num(o.p) ? { t: o.t, p: o.p } : null;
  };
  const out: Drawing[] = [];
  for (const r of raw as Record<string, unknown>[]) {
    if (!r || typeof r !== "object" || typeof r.id !== "string" || r.id.length > 40) return null;
    if (!DRAWING_TYPES.includes(r.type as DrawingType)) return null;
    const type = r.type as DrawingType;
    const a = pt(r.a);
    const b = pt(r.b);
    if (!a || ((twoPoint(type) || isPosition(type)) && !b)) return null;
    const c = pt(r.c);
    if (threePoint(type) && !c) return null;
    const color = typeof r.color === "string" && /^#[0-9a-f]{6}$/i.test(r.color) ? r.color : DRAW_COLORS[0];
    const d: Drawing = twoPoint(type) || isPosition(type) ? { id: r.id, type, a, b: b!, color } : { id: r.id, type, a, color };
    if (threePoint(type)) d.c = c!;
    if (type === "brush") {
      if (!Array.isArray(r.pts) || r.pts.length < 2 || r.pts.length > MAX_BRUSH_POINTS) return null;
      const pts = r.pts.map(pt);
      if (pts.some((q) => !q)) return null;
      d.pts = pts as Pt[];
    }
    if (isPosition(type)) {
      if (!num(r.sl) || !num(r.tp)) return null;
      d.sl = r.sl;
      d.tp = r.tp;
    }
    if (type === "text") {
      if (typeof r.text !== "string" || !r.text.trim()) return null;
      d.text = r.text.slice(0, 120);
    }
    if (LINE_WIDTHS.includes(r.width as LineWidth)) d.width = r.width as LineWidth;
    if (isPosition(type) && num(r.risk) && r.risk > 0 && r.risk < 1e9) d.risk = r.risk;
    if (LINE_DASHES.includes(r.dash as LineDash)) d.dash = r.dash as LineDash;
    out.push(d);
  }
  return out;
}
