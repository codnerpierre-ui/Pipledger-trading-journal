// Chart drawings for the backtest replay: lines, boxes and Fibonacci levels,
// anchored to (time, price) so they stay put while the chart scrolls and zooms.

export type DrawingType =
  | "trend" | "ray" | "hline" | "vline" | "rect" | "fib" | "long" | "short" | "measure" | "text"
  // More TradingView-style tools
  | "extended" | "hray" | "cross" | "info" | "arrow" | "channel" | "fibext" | "ellipse" | "triangle" | "brush"
  | "pricelabel" | "arrowup" | "arrowdown" | "daterange" | "datepricerange"
  // Forecasting and volume-based tools
  | "forecast" | "barspattern" | "ghost" | "sector" | "avwap" | "vprofile" | "avprofile"
  // Angles, channels and pitchforks
  | "trendangle" | "disjoint" | "flatchannel" | "regression" | "pitchfork" | "schiff"
  // Fibonacci and Gann
  | "fibchannel" | "fibtime" | "fibtrendtime" | "fibfan" | "fibspeedfan" | "fibcircles" | "fibarcs" | "fibwedge" | "fibspiral"
  | "gannbox" | "gannsquare" | "gannfan"
  // Cycles and measuring
  | "cyclelines" | "timecycles" | "sineline" | "projection" | "magnifier";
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
  riskPct?: number; // positions: % of the account risked (used when no $ amount is set)
  acct?: number; // positions: account size for the % risk and the stats
  ps?: PosStyle; // positions: TradingView-style look
  hidden?: boolean; // kept but not drawn (object tree eye)
  ds?: DrawStyle; // fill, text, extension and level settings (any drawing)
  locked?: boolean; // can't be moved or reshaped by accident
  hideOn?: TfGroup[]; // timeframe groups it is hidden on (none: shown everywhere)
}

/** Timeframe groups for a drawing's visibility. */
export type TfGroup = "m" | "h" | "d" | "w";
export const TF_GROUPS: TfGroup[] = ["m", "h", "d", "w"];
/** The group of a timeframe, from its length in seconds. */
export const tfGroupOf = (seconds: number): TfGroup => (seconds < 3600 ? "m" : seconds < 86_400 ? "h" : seconds < 604_800 ? "d" : "w");
/** Whether a drawing shows on a timeframe of this length. */
export const shownOn = (d: Drawing, seconds: number) => !d.hidden && !(d.hideOn ?? []).includes(tfGroupOf(seconds));

/** A drawing's look beyond its line: anything left out keeps the tool's usual look. */
export interface DrawStyle {
  fill?: string; // background colour (shapes, channels, ranges, Fibonacci bands)
  fillOp?: number; // background opacity, 0–1
  noFill?: boolean; // no background
  txt?: string; // text colour
  fs?: number; // text size, 9–28
  bold?: boolean;
  italic?: boolean;
  extL?: boolean; // extend the line to the left
  extR?: boolean; // extend the line to the right
  labels?: boolean; // show the level / stats labels (default on)
  levels?: { v: number; on: boolean }[]; // Fibonacci levels
  lblH?: "left" | "right"; // where the level labels sit along the line (default left)
  lblV?: "top" | "middle" | "bottom"; // above, on or under the line (default top)
  noPrices?: boolean; // hide the price in the level labels
  noValues?: boolean; // hide the level (0.618…) in the labels
  capL?: LineCap; // line ends
  capR?: LineCap;
  mid?: boolean; // mark the middle point
  plabels?: boolean; // price labels at the ends
  stats?: StatKey[]; // what an info / trend line shows (info line: all when unset)
  statsPos?: "left" | "center" | "right"; // near the first point, the middle or the second point
  statsHover?: boolean; // show the stats only while the line is selected
  txtV?: "inside" | "above" | "below"; // where a shape's or line's text sits
  txtH?: "left" | "center" | "right";
  name?: string; // the drawing's own name (object tree, settings title)
}

export type LineCap = "none" | "arrow" | "circle";
export const LINE_CAPS: LineCap[] = ["none", "arrow", "circle"];
export type StatKey = "range" | "pct" | "pips" | "bars" | "time" | "dist" | "angle";
export const STAT_KEYS: StatKey[] = ["range", "pct", "pips", "bars", "time", "dist", "angle"];
export const STAT_LABEL: Record<StatKey, string> = { range: "Price range", pct: "Percent change", pips: "Change in pips", bars: "Bars range", time: "Date/time range", dist: "Distance", angle: "Angle" };
/** Lines with ends, a middle point, price labels and stats. */
export const LINE_TOOLS = new Set<DrawingType>(["trend", "ray", "info", "trendangle", "arrow", "extended"]);
export const STATS_TOOLS = new Set<DrawingType>(["trend", "info", "trendangle"]);
/** Boxes with eight handles (corners and sides). */
export const BOX_TOOLS = new Set<DrawingType>(["rect", "ellipse", "gannbox", "gannsquare", "datepricerange"]);
/** Every drawing can carry a text, except these. */
const NO_TEXT = new Set<DrawingType>(["long", "short", "brush", "ghost", "vprofile", "avprofile", "avwap", "barspattern", "forecast", "magnifier"]);
export const canHaveText = (t: DrawingType) => !NO_TEXT.has(t);
/** The stats an info / trend line shows. */
export const statsOf = (d: Drawing): StatKey[] => d.ds?.stats ?? (d.type === "info" ? STAT_KEYS : []);

/**
 * Where a box's text goes: inside (top / middle by alignment… centred vertically), above or below,
 * at the left, centre or right. Returns the anchor point and SVG text anchor.
 */
export function boxTextAt(box: { l: number; t: number; r: number; b: number }, v: DrawStyle["txtV"] = "inside", hz: DrawStyle["txtH"] = "center", fs = 13): { x: number; y: number; anchor: "start" | "middle" | "end" } {
  const x = hz === "left" ? box.l + 6 : hz === "right" ? box.r - 6 : (box.l + box.r) / 2;
  const anchor = hz === "left" ? "start" : hz === "right" ? "end" : "middle";
  const y = v === "above" ? box.t - 6 : v === "below" ? box.b + fs + 2 : (box.t + box.b) / 2 + fs * 0.35;
  return { x, y, anchor };
}

/** Move one corner or side of a box (the eight handles: a, b, c1, c2 corners; ea, eb, pa, pb sides). */
export function resizeBox(d: Drawing, which: string, pt: Pt): Drawing {
  if (!d.b) return d;
  switch (which) {
    case "c1": return { ...d, a: { t: pt.t, p: d.a.p }, b: { t: d.b.t, p: pt.p } };
    case "c2": return { ...d, a: { t: d.a.t, p: pt.p }, b: { t: pt.t, p: d.b.p } };
    case "ea": return { ...d, a: { ...d.a, t: pt.t } };
    case "eb": return { ...d, b: { ...d.b, t: pt.t } };
    case "pa": return { ...d, a: { ...d.a, p: pt.p } };
    case "pb": return { ...d, b: { ...d.b, p: pt.p } };
    default: return d;
  }
}

/** Which settings make sense for a tool. */
export const FILLABLE = new Set<DrawingType>(["rect", "ellipse", "triangle", "channel", "fib", "fibext", "sector", "disjoint", "flatchannel", "regression", "pitchfork", "schiff", "fibchannel", "gannbox", "projection"]);
export const TEXTY = new Set<DrawingType>(["text", "fib", "fibext", "fibchannel", "fibfan", "fibtrendtime", "fibcircles", "fibarcs", "fibwedge", "gannfan", "trendangle", "projection"]);
export const EXTENDABLE = new Set<DrawingType>(["trend", "info", "trendangle"]);
export const HAS_LEVELS = new Set<DrawingType>(["fib", "fibext", "fibchannel", "fibfan", "fibtrendtime", "fibcircles", "fibarcs", "fibwedge"]);

/** Each Fibonacci tool's usual levels. */
const TOOL_LEVELS: Partial<Record<DrawingType, number[]>> = {
  fibchannel: [0, 0.236, 0.382, 0.5, 0.618, 0.786, 1, 1.618],
  fibfan: [0, 0.236, 0.382, 0.5, 0.618, 0.786, 1],
  fibtrendtime: [0, 0.382, 0.5, 0.618, 1, 1.382, 1.618, 2, 2.618],
  fibcircles: [0.236, 0.382, 0.5, 0.618, 0.786, 1, 1.618],
  fibarcs: [0.382, 0.5, 0.618, 1],
  fibwedge: [0.236, 0.382, 0.5, 0.618, 0.786, 1],
};
export const defaultLevels = (t: DrawingType): number[] => TOOL_LEVELS[t] ?? (t === "fibext" ? FIB_EXT_LEVELS : FIB_LEVELS);
/** Fibonacci numbers for time zones. */
export const FIB_TIME_SEQ = [0, 1, 2, 3, 5, 8, 13, 21, 34, 55, 89, 144];
/** Gann fan angles: price per time against the 1x1 line, and their names. */
export const GANN_FAN: [number, string][] = [[8, "8x1"], [4, "4x1"], [3, "3x1"], [2, "2x1"], [1, "1x1"], [1 / 2, "1x2"], [1 / 3, "1x3"], [1 / 4, "1x4"], [1 / 8, "1x8"]];

/** Least-squares line through closes, with the standard deviation of what's left: for the regression channel. */
export function regression(values: number[]): { slope: number; start: number; dev: number } | null {
  const n = values.length;
  if (n < 2) return null;
  let sx = 0, sy = 0, sxy = 0, sxx = 0;
  values.forEach((v, i) => { sx += i; sy += v; sxy += i * v; sxx += i * i; });
  const slope = (n * sxy - sx * sy) / (n * sxx - sx * sx || 1);
  const start = (sy - slope * sx) / n;
  const dev = Math.sqrt(values.reduce((a, v, i) => a + (v - (start + slope * i)) ** 2, 0) / n);
  return { slope, start, dev };
}

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
/** Keep only valid style fields. */
export function cleanDrawStyle(raw: unknown): DrawStyle | undefined {
  if (!raw || typeof raw !== "object") return undefined;
  const r = raw as Record<string, unknown>;
  const out: DrawStyle = {};
  for (const k of ["fill", "txt"] as const) if (typeof r[k] === "string" && HEX.test(r[k] as string)) out[k] = r[k] as string;
  if (typeof r.fillOp === "number" && Number.isFinite(r.fillOp)) out.fillOp = Math.round(clamp(r.fillOp, 0, 1) * 100) / 100;
  if (typeof r.fs === "number" && Number.isFinite(r.fs)) out.fs = Math.round(clamp(r.fs, 9, 28));
  if (r.lblH === "left" || r.lblH === "right") out.lblH = r.lblH;
  for (const k of ["capL", "capR"] as const) if (LINE_CAPS.includes(r[k] as LineCap) && r[k] !== "none") out[k] = r[k] as LineCap;
  if (Array.isArray(r.stats)) out.stats = STAT_KEYS.filter((k) => (r.stats as unknown[]).includes(k));
  if (r.statsPos === "left" || r.statsPos === "center" || r.statsPos === "right") out.statsPos = r.statsPos;
  if (r.txtV === "inside" || r.txtV === "above" || r.txtV === "below") out.txtV = r.txtV;
  if (r.txtH === "left" || r.txtH === "center" || r.txtH === "right") out.txtH = r.txtH;
  if (typeof r.name === "string" && r.name.trim()) out.name = r.name.replace(/[\u0000-\u001f]/g, "").trim().slice(0, 40);
  if (r.lblV === "top" || r.lblV === "middle" || r.lblV === "bottom") out.lblV = r.lblV;
  for (const k of ["noFill", "bold", "italic", "extL", "extR", "labels", "noPrices", "noValues", "mid", "plabels", "statsHover"] as const) if (typeof r[k] === "boolean") out[k] = r[k] as boolean;
  if (Array.isArray(r.levels) && r.levels.length <= 24) {
    const lv = r.levels.flatMap((x) => {
      const o = x as Record<string, unknown> | null;
      return o && typeof o.v === "number" && Number.isFinite(o.v) && o.v >= -10 && o.v <= 10 ? [{ v: Math.round(o.v * 10000) / 10000, on: o.on !== false }] : [];
    });
    if (lv.length) out.levels = lv;
  }
  return Object.keys(out).length ? out : undefined;
}

/** A Fibonacci level's label text and where it goes along a line from l to r at height y. */
export function fibLabel(ds: DrawStyle | undefined, lv: number, price: string, l: number, r: number, y: number): { text: string; x: number; y: number; anchor: "start" | "end" } {
  const parts = [ds?.noValues ? "" : String(lv), ds?.noPrices ? "" : ds?.noValues ? price : `(${price})`].filter(Boolean);
  const right = ds?.lblH === "right";
  const dy = ds?.lblV === "middle" ? 4 : ds?.lblV === "bottom" ? 12 : -3;
  return { text: parts.join(" "), x: right ? r - 4 : l + 4, y: y + dy, anchor: right ? "end" : "start" };
}

/** The Fibonacci levels to draw: the drawing's own, or the tool's usual ones. */
export const levelsOf = (d: Drawing): number[] =>
  d.ds?.levels ? d.ds.levels.filter((l) => l.on).map((l) => l.v).sort((a, b) => a - b) : defaultLevels(d.type);

/** How a long/short position looks (its settings dialog). Anything left out uses POS_DEFAULT. */
export interface PosStyle {
  tp?: string; // target zone and tag colour
  sl?: string; // stop zone and tag colour
  op?: number; // zone opacity, 0.05–0.8
  line?: string; // entry line colour
  lw?: LineWidth; // entry line width
  txt?: string; // label text colour
  fs?: number; // label font size, 9–18
  labels?: "always" | "selected" | "never";
  compact?: boolean; // one-line stats
  tagOp?: number; // target and stop label opacity, 0.2–1
  // The P&L label in the middle (Open/Closed P&L, Qty, R:R)
  win?: string; // its colour on a win / in profit
  loss?: string; // its colour on a loss / in drawdown
  idle?: string; // its colour before the trade starts
  pop?: number; // its opacity, 0.2–1
  ptxt?: string; // its text colour
  pfs?: number; // its font size, 9–18
  pnl?: boolean; // show the P&L line
  qty?: boolean; // show the quantity
  rr?: boolean; // show the risk/reward ratio
  shade?: boolean; // shade the move from entry to exit
}
export const POS_DEFAULT: Required<PosStyle> = {
  tp: "#089981", sl: "#f23645", op: 0.2, line: "#787b86", lw: 1, txt: "#ffffff", fs: 11, labels: "always", compact: false,
  tagOp: 1, win: "#089981", loss: "#f23645", idle: "#1e222d", pop: 0.92, ptxt: "#ffffff", pfs: 11, pnl: true, qty: true, rr: true, shade: true,
};
/** A position's full style: its own settings over the defaults (and the trader's saved defaults). */
export const posStyle = (ps?: PosStyle, saved?: PosStyle | null): Required<PosStyle> => ({ ...POS_DEFAULT, ...(saved ?? {}), ...(ps ?? {}) });
/** "#rrggbb" with an alpha, as rgba(). */
export function hexA(hex: string, a: number): string {
  const m = /^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(hex);
  if (!m) return `rgba(128,128,128,${a})`;
  return `rgba(${parseInt(m[1], 16)},${parseInt(m[2], 16)},${parseInt(m[3], 16)},${Math.round(a * 100) / 100})`;
}
const HEX = /^#[0-9a-f]{6}$/i;
/** Keep only valid style fields (from storage or a request). */
export function cleanPosStyle(raw: unknown): PosStyle | undefined {
  if (!raw || typeof raw !== "object") return undefined;
  const r = raw as Record<string, unknown>;
  const out: PosStyle = {};
  for (const k of ["tp", "sl", "line", "txt", "win", "loss", "idle", "ptxt"] as const) if (typeof r[k] === "string" && HEX.test(r[k] as string)) out[k] = r[k] as string;
  if (typeof r.op === "number" && r.op >= 0.05 && r.op <= 0.8) out.op = Math.round(r.op * 100) / 100;
  if ([1, 2, 3, 4].includes(r.lw as number)) out.lw = r.lw as LineWidth;
  if (typeof r.fs === "number" && r.fs >= 9 && r.fs <= 18) out.fs = Math.round(r.fs);
  if (r.labels === "always" || r.labels === "selected" || r.labels === "never") out.labels = r.labels;
  for (const k of ["compact", "pnl", "qty", "rr", "shade"] as const) if (typeof r[k] === "boolean") out[k] = r[k] as boolean;
  for (const k of ["tagOp", "pop"] as const) if (typeof r[k] === "number" && (r[k] as number) >= 0.2 && (r[k] as number) <= 1) out[k] = Math.round((r[k] as number) * 100) / 100;
  if (typeof r.pfs === "number" && r.pfs >= 9 && r.pfs <= 18) out.pfs = Math.round(r.pfs);
  return Object.keys(out).length ? out : undefined;
}

/**
 * How open trades and orders show on the chart. "lines": an entry line and stop/target lines across the chart
 * (the long/short position tool already shows the full box); "box": the full position box.
 */
export interface TradeLook {
  view?: "lines" | "box";
  price?: boolean; // stop/target price in their labels
  pips?: boolean; // distance in pips
  pct?: boolean; // distance in %
  amount?: boolean; // money at the stop / at the target
  pnl?: boolean; // open P&L on the entry label
  lots?: boolean; // lots on the entry label
  labels?: boolean; // stop/target labels at all
}
export const TRADE_LOOK_DEFAULT: Required<TradeLook> = { view: "lines", price: true, pips: false, pct: true, amount: true, pnl: true, lots: true, labels: true };
export function cleanTradeLook(raw: unknown): TradeLook {
  if (!raw || typeof raw !== "object") return {};
  const r = raw as Record<string, unknown>;
  const out: TradeLook = {};
  if (r.view === "lines" || r.view === "box") out.view = r.view;
  for (const k of ["price", "pips", "pct", "amount", "pnl", "lots", "labels"] as const) if (typeof r[k] === "boolean") out[k] = r[k] as boolean;
  return out;
}
export const tradeLook = (raw?: TradeLook | null): Required<TradeLook> => ({ ...TRADE_LOOK_DEFAULT, ...cleanTradeLook(raw) });
/** A stop or target label from the parts the trader keeps: "TP 3808.98 · 2.83% · $209.66". */
export function levelText(which: "sl" | "tp", parts: { price: string; pips: string; pct: string; amount: string | null }, look: Required<TradeLook>): string {
  return [
    which === "tp" ? "TP" : "SL",
    look.price ? parts.price : "",
    look.pips ? `${parts.pips} pips` : "",
    look.pct ? parts.pct : "",
    look.amount && parts.amount ? parts.amount : "",
  ].filter(Boolean).join(" · ");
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
  "forecast", "barspattern", "ghost", "sector", "avwap", "vprofile", "avprofile",
  "trendangle", "disjoint", "flatchannel", "regression", "pitchfork", "schiff",
  "fibchannel", "fibtime", "fibtrendtime", "fibfan", "fibspeedfan", "fibcircles", "fibarcs", "fibwedge", "fibspiral",
  "gannbox", "gannsquare", "gannfan", "cyclelines", "timecycles", "sineline", "projection", "magnifier",
];
/** The tools the classic chart knows how to draw. */
export const CLASSIC_TYPES = new Set<DrawingType>(["trend", "ray", "hline", "vline", "rect", "fib", "long", "short", "measure", "text"]);
export const FIB_EXT_LEVELS = [0, 0.618, 1, 1.272, 1.618, 2, 2.618];
export const MAX_BRUSH_POINTS = 600;
export const isPosition = (t: DrawingType) => t === "long" || t === "short";
export const DRAW_COLORS = ["#38bdf8", "#facc15", "#f472b6", "#4ade80", "#f87171", "#a78bfa", "#e2e8f0"];
export const FIB_LEVELS = [0, 0.236, 0.382, 0.5, 0.618, 0.786, 1];
export const MAX_DRAWINGS = 300;

const ONE_POINT = new Set<DrawingType>(["hline", "vline", "text", "hray", "cross", "pricelabel", "arrowup", "arrowdown", "avwap", "avprofile"]);
const THREE_POINT = new Set<DrawingType>(["channel", "fibext", "triangle", "barspattern", "sector", "disjoint", "flatchannel", "pitchfork", "schiff", "fibchannel", "fibtrendtime", "fibwedge", "projection"]);
/** Freehand tools: a stroke of points (the brush, and the ghost feed's sketched path). */
export const isStroke = (t: DrawingType) => t === "brush" || t === "ghost";
/** Lines, rays, boxes and Fibonacci need two points; horizontal and vertical lines one. */
export const twoPoint = (t: DrawingType) => !ONE_POINT.has(t) && !isPosition(t) && !isStroke(t);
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
    if (isStroke(type)) {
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
    } else if (typeof r.text === "string" && r.text.trim() && canHaveText(type)) d.text = r.text.slice(0, 120); // a shape's or line's own text
    if (LINE_WIDTHS.includes(r.width as LineWidth)) d.width = r.width as LineWidth;
    if (isPosition(type) && num(r.risk) && r.risk > 0 && r.risk < 1e9) d.risk = r.risk;
    if (isPosition(type) && num(r.riskPct) && r.riskPct > 0 && r.riskPct <= 100) d.riskPct = r.riskPct;
    if (isPosition(type) && num(r.acct) && r.acct > 0 && r.acct < 1e10) d.acct = r.acct;
    if (isPosition(type)) {
      const ps = cleanPosStyle(r.ps);
      if (ps) d.ps = ps;
    }
    if (LINE_DASHES.includes(r.dash as LineDash)) d.dash = r.dash as LineDash;
    if (r.hidden === true) d.hidden = true;
    const ds = cleanDrawStyle(r.ds);
    if (ds) d.ds = ds;
    if (r.locked === true) d.locked = true;
    if (Array.isArray(r.hideOn)) {
      const ho = TF_GROUPS.filter((g) => (r.hideOn as unknown[]).includes(g));
      if (ho.length) d.hideOn = ho;
    }
    out.push(d);
  }
  return out;
}

/** A tool's saved default look ("Template → Save as default"). */
export interface ToolDefault { color?: string; width?: LineWidth; dash?: LineDash; ds?: DrawStyle }
export type ToolDefaults = Partial<Record<DrawingType, ToolDefault>>;

/** Keep only valid saved tool defaults. */
export function cleanToolDefaults(raw: unknown): ToolDefaults {
  const out: ToolDefaults = {};
  if (!raw || typeof raw !== "object") return out;
  for (const [k, v] of Object.entries(raw as Record<string, unknown>)) {
    if (!DRAWING_TYPES.includes(k as DrawingType) || isPosition(k as DrawingType) || !v || typeof v !== "object") continue;
    const o = v as Record<string, unknown>;
    const t: ToolDefault = {};
    if (typeof o.color === "string" && HEX.test(o.color)) t.color = o.color;
    if (LINE_WIDTHS.includes(o.width as LineWidth)) t.width = o.width as LineWidth;
    if (LINE_DASHES.includes(o.dash as LineDash)) t.dash = o.dash as LineDash;
    const ds = cleanDrawStyle(o.ds);
    if (ds) t.ds = ds;
    if (Object.keys(t).length) out[k as DrawingType] = t;
  }
  return out;
}

/** The look of a drawing as a tool default. */
export const styleOf = (d: Drawing): ToolDefault => ({ color: d.color, width: d.width, dash: d.dash, ds: d.ds ? { ...d.ds } : undefined });

/** A new drawing with its tool's saved look (arrows and positions keep their own colours). */
export function withToolDefault(d: Drawing, defs: ToolDefaults): Drawing {
  const t = defs[d.type];
  if (!t || isPosition(d.type)) return d;
  const out: Drawing = { ...d };
  if (t.color && d.type !== "arrowup" && d.type !== "arrowdown") out.color = t.color;
  if (t.width) out.width = t.width;
  if (t.dash) out.dash = t.dash;
  if (t.ds) out.ds = { ...t.ds };
  return out;
}

/** "YYYY-MM-DDTHH:mm" for a time in a time zone (for a datetime-local field). */
export function zonedInput(t: number, timeZone: string): string {
  const parts = Object.fromEntries(new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23" })
    .formatToParts(new Date(t * 1000)).map((p) => [p.type, p.value]));
  return `${parts.year}-${parts.month}-${parts.day}T${parts.hour}:${parts.minute}`;
}

/** The time of a "YYYY-MM-DDTHH:mm" value read in a time zone, or null if it isn't one. */
export function fromZonedInput(v: string, timeZone: string): number | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})/.exec(v);
  if (!m) return null;
  const wall = Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4], +m[5]) / 1000;
  let t = wall;
  // The zone's offset at that moment, refined twice so daylight-saving changes land right.
  for (let i = 0; i < 2; i++) {
    const shown = zonedInput(t, timeZone);
    const s = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})/.exec(shown)!;
    const shownSec = Date.UTC(+s[1], +s[2] - 1, +s[3], +s[4], +s[5]) / 1000;
    t += wall - shownSec;
  }
  return Number.isFinite(t) ? t : null;
}
