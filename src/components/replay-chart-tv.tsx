"use client";

/**
 * The backtest replay chart on TradingView's Lightweight Charts engine (Apache 2.0):
 * candles, price and time scales, crosshair, pan, zoom and pinch behave like TradingView.
 * Drawings, position tools and trade zones are an SVG layer on top, placed with the
 * chart's own coordinate conversions. Same props as the classic ReplayChart.
 */
import { useCallback, useEffect, useMemo, useRef, useState, type Dispatch, type PointerEvent as ReactPointerEvent, type ReactNode, type SetStateAction } from "react";
import {
  AreaSeries, BarSeries, BaselineSeries, CandlestickSeries, HistogramSeries, LineSeries, createChart, createSeriesMarkers, createTextWatermark,
  type IChartApi, type IPriceLine, type ISeriesApi, type MouseEventParams, type SeriesMarker, type SeriesType, type Time, type UTCTimestamp,
} from "lightweight-charts";
import { BT_TIMEFRAMES, TF_LABEL, isDayTf, orderKind, rMultiple, type BtInstrument, type BtTimeframe, type BtTrade, type Candle } from "@/lib/backtest";
import { anchoredVwap, forecastOutcome, ghostCandles, volumeProfile } from "@/lib/forecast-tools";
import { DRAW_COLORS, EXTENDABLE, FILLABLE, HAS_LEVELS, LINE_DASHES, LINE_WIDTHS, MAX_BRUSH_POINTS, TEXTY, barPos, barTime, BOX_TOOLS, LINE_TOOLS, LINE_CAPS, STATS_TOOLS, STAT_KEYS, STAT_LABEL, boxTextAt, canHaveText, resizeBox, statsOf, type StatKey, type LineCap, cleanPosStyle, cleanTradeLook, levelText, tradeLook as fullTradeLook, type TradeLook, dashArray, defaultLevels, fibExtPrice, fibLabel, regression, FIB_TIME_SEQ, GANN_FAN, fibPrice, hexA, isPosition, isStroke, levelsOf, posStyle, shownOn, styleOf, threePoint, twoPoint, cleanToolDefaults, withToolDefault, zonedInput, fromZonedInput, TF_GROUPS, type DrawStyle, type Drawing, type PosStyle, type Pt, type TfGroup, type ToolDefaults } from "@/lib/drawings";
import { pipValueUsd } from "@/lib/pips";
import { DEFAULT_STUDIES, atr, bollinger, cleanStudies, ema, heikinAshi, macd, rsi, sma, stochastic, type ChartStyle, type Series, type Studies } from "@/lib/indicators";
import { useSize } from "./dashboard/ui";
import { useT, useTheme } from "./prefs";
import { DEFAULT_LOOK, cleanLook, cleanTemplates, isLight, lineStyleOf, pushHistory, redoHistory, saveTemplate, undoHistory, type History, type Look, type LookTemplate } from "@/lib/chart-look";
import { ChartMenu, ChartSettings } from "./chart-settings";
import { Portal } from "./portal";
import { STUDIES_KEY, STUDY_COLORS, STYLES, ic, newId, when, type HandleId, type Level, type PlannedOrder, type Tool } from "./replay-chart";
import type { ChartEvent } from "@/lib/pair-macro";
import { RANGES, cleanScaleMode, rangeStart, rangeTf, utcOffsetLabel, type RangeId, type ScaleMode } from "@/lib/chart-range";
import { askConfirm, askText } from "@/lib/popups";
/** Height of the bar under the chart (date ranges, go to date, clock, price scale modes). */
const BOTTOM_H = 30;

type Drag =
  | { kind: "draft"; x0: number; y0: number }
  | { kind: "brush"; pts: Pt[]; X: number; Y: number }
  | { kind: "level"; id: string; which: Level }
  | { kind: "handle"; id: string; which: HandleId }
  | { kind: "note"; x0: number; y0: number }
  | { kind: "move"; id: string; pos0: number; p0: number; orig: Drawing };

type PaneId = "rsi" | "macd" | "stoch" | "atr";

// The library's enums are TypeScript const enums; their values, so nothing depends on how they're shipped.
const SOLID = "solid" as never; // ColorType.Solid
const CROSSHAIR_NORMAL = 0 as never; // CrosshairMode.Normal
const LINE_SOLID = 0 as never; // LINE_SOLID
const LINE_DASHED = 2 as never; // LINE_DASHED
const TICK_YEAR = 0; // TickMarkType.Year
const TICK_MONTH = 1;
const TICK_DAY = 2;

/* Toolbar: tools in groups, like TradingView's left panel. */
const tvi = (d: ReactNode) => <svg viewBox="0 0 28 28" width="24" height="24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden>{d}</svg>;
const TV_ICONS: Record<string, ReactNode> = {
  cursor: tvi(<><path d="M14 4v20M4 14h20" /><circle cx="14" cy="14" r="2.2" fill="currentColor" stroke="none" /></>),
  trend: tvi(<><path d="M6.5 21.5l15-15" /><circle cx="5.5" cy="22.5" r="2" /><circle cx="22.5" cy="5.5" r="2" /></>),
  ray: tvi(<><path d="M6.5 20.5L25 8" /><circle cx="5.5" cy="21.2" r="2" /><circle cx="13" cy="16.2" r="2" /></>),
  hline: tvi(<><path d="M3 14h8.5M16.5 14H25" /><circle cx="14" cy="14" r="2.2" /></>),
  vline: tvi(<><path d="M14 3v8.5M14 16.5V25" /><circle cx="14" cy="14" r="2.2" /></>),
  fib: tvi(<><path d="M3 6h22M3 11h22M3 15.5h22M3 22h22" /><path d="M5 22L23 6" strokeDasharray="2 2.5" /></>),
  rect: tvi(<><rect x="6" y="8" width="16" height="12" rx="1" /><circle cx="6" cy="8" r="1.8" fill="currentColor" stroke="none" /><circle cx="22" cy="20" r="1.8" fill="currentColor" stroke="none" /></>),
  long: tvi(<><rect x="5" y="5" width="18" height="9" fill="#089981" fillOpacity="0.35" stroke="#089981" /><rect x="5" y="14" width="18" height="7" fill="#f23645" fillOpacity="0.3" stroke="#f23645" /><path d="M14 12V7M11.5 9.5L14 7l2.5 2.5" /></>),
  short: tvi(<><rect x="5" y="6" width="18" height="7" fill="#f23645" fillOpacity="0.3" stroke="#f23645" /><rect x="5" y="13" width="18" height="9" fill="#089981" fillOpacity="0.35" stroke="#089981" /><path d="M14 15v5M11.5 17.5L14 20l2.5-2.5" /></>),
  measure: tvi(<><path d="M14 4v20M9 9l5-5 5 5M9 19l5 5 5-5" /></>),
  text: tvi(<><path d="M7 7h14M14 7v15M11 22h6" /></>),
  magnet: tvi(<><path d="M8 5v9a6 6 0 0 0 12 0V5" /><path d="M8 5h4v9a2 2 0 0 0 4 0V5h4" /><path d="M8 9h4M16 9h4" /></>),
  stay: tvi(<><path d="M6 22l2-6 10-10 4 4-10 10z" /><path d="M16 8l4 4" /><rect x="17" y="18" width="7" height="6" rx="1" /><path d="M18.5 18v-1.5a2 2 0 0 1 4 0V18" /></>),
  lock: tvi(<><rect x="7" y="13" width="14" height="10" rx="2" /><path d="M10 13V9.5a4 4 0 0 1 8 0V13" /></>),
  unlock: tvi(<><rect x="7" y="13" width="14" height="10" rx="2" /><path d="M10 13V9.5a4 4 0 0 1 7.6-1.6" /></>),
  eye: tvi(<><path d="M3 14s4-7 11-7 11 7 11 7-4 7-11 7S3 14 3 14z" /><circle cx="14" cy="14" r="3" /></>),
  eyeOff: tvi(<><path d="M3 14s4-7 11-7c2 0 3.8.6 5.3 1.5M25 14s-4 7-11 7c-2 0-3.8-.6-5.3-1.5" /><path d="M5 23L23 5" /></>),
  trash: tvi(<><path d="M6 8h16M11 8V5.5h6V8M8 8l1 15h10l1-15" /><path d="M12 12v7M16 12v7" /></>),
  extended: tvi(<><path d="M3 22L25 6" /><circle cx="10" cy="17" r="2" /><circle cx="18" cy="11.2" r="2" /></>),
  hray: tvi(<><path d="M9 14h16" /><circle cx="7" cy="14" r="2" /></>),
  cross: tvi(<><path d="M3 14h22M14 3v22" /><circle cx="14" cy="14" r="2" fill="currentColor" stroke="none" /></>),
  info: tvi(<><path d="M5 22L19 8" /><circle cx="5" cy="22" r="1.8" /><circle cx="19" cy="8" r="1.8" /><rect x="16" y="15" width="9" height="7" rx="1.5" /></>),
  arrow: tvi(<><path d="M5 23L22 6" /><path d="M14 6h8v8" /></>),
  channel: tvi(<><path d="M3 17L19 5M9 23L25 11" /><path d="M6 20L22 8" strokeDasharray="2 2.5" /></>),
  fibext: tvi(<><path d="M3 7h22M3 12h22M3 17h22M3 23h22" /><path d="M5 23l6-10 5 6" strokeDasharray="2 2" /></>),
  ellipse: tvi(<><ellipse cx="14" cy="14" rx="10" ry="7" /></>),
  triangle: tvi(<><path d="M5 22L13 6l10 13z" /></>),
  brush: tvi(<><path d="M4 21c3 0 3-4 6-4s2 3 5 3 4-6 9-11" /></>),
  pricelabel: tvi(<><path d="M5 9h13l5 5-5 5H5z" /><path d="M8 14h7" /></>),
  arrowup: tvi(<><path d="M14 5l7 8h-4v9h-6v-9H7z" fill="#089981" fillOpacity="0.4" stroke="#089981" /></>),
  arrowdown: tvi(<><path d="M14 23l7-8h-4V6h-6v9H7z" fill="#f23645" fillOpacity="0.4" stroke="#f23645" /></>),
  daterange: tvi(<><path d="M6 5v18M22 5v18M8 14h12M17 11l3 3-3 3" /></>),
  datepricerange: tvi(<><rect x="5" y="6" width="18" height="16" rx="1" /><path d="M14 9v10M11 16l3 3 3-3M9 14h10" /></>),
  forecast: tvi(<><circle cx="6" cy="20" r="2" /><path d="M7.5 18.5L20 8" /><path d="M14 8h6v6" /><path d="M20 22v-4M18 20h4" strokeWidth="1.2" /></>),
  barspattern: tvi(<><path d="M5 9v10M9 6v9M13 10v8" /><path d="M17 12v10M21 9v9M25 13v8" strokeDasharray="2 1.6" /></>),
  ghost: tvi(<><path d="M4 20c4 0 5-9 10-9s5 6 10-4" strokeDasharray="2.5 2" /><rect x="8" y="14" width="3" height="5" rx="0.6" /><rect x="15" y="10" width="3" height="5" rx="0.6" /><path d="M9.5 12v2M9.5 19v2M16.5 8v2M16.5 15v2" /></>),
  sector: tvi(<><path d="M6 22L22 22A16 16 0 0 0 17.3 10.7Z" /><circle cx="6" cy="22" r="1.8" fill="currentColor" stroke="none" /></>),
  avwap: tvi(<><path d="M5 9v8M9 7v10M13 11v7M17 9v9M21 13v8" strokeOpacity="0.45" /><path d="M4 18c5-1 8-6 20-7" /><path d="M4 22l2-3 2 3z" fill="currentColor" /></>),
  vprofile: tvi(<><path d="M6 5v18" /><path d="M6 7h7M6 10h11M6 13h16M6 16h10M6 19h6" strokeWidth="2.2" strokeOpacity="0.75" /><path d="M6 13h16" stroke="#f23645" /></>),
  avprofile: tvi(<><path d="M6 7h6M6 10h10M6 13h14M6 16h9M6 19h5" strokeWidth="2.2" strokeOpacity="0.75" /><path d="M24 4v20" strokeDasharray="2 2" /><path d="M4 24l2-3 2 3z" fill="currentColor" /></>),
  trendangle: tvi(<><path d="M5 21L22 8" /><path d="M5 21h17" strokeDasharray="2 2" /><path d="M12 21a7 7 0 0 0-1.4-4.2" /></>),
  disjoint: tvi(<><path d="M4 18L13 8M15 20l9-10" /><path d="M13 8l2 12" strokeDasharray="2 2" /></>),
  flatchannel: tvi(<><path d="M4 20L24 8M4 22h20" /></>),
  regression: tvi(<><path d="M4 18L24 9" /><path d="M4 13L24 4M4 23L24 14" strokeDasharray="2.5 2" /></>),
  pitchfork: tvi(<><path d="M4 22L14 14M14 14L25 5M10 8l15-3M18 23l7-18" /><circle cx="4" cy="22" r="1.6" /></>),
  schiff: tvi(<><path d="M4 17L25 6M10 8l15-2M16 22l9-14" /><path d="M4 23v-6" strokeDasharray="2 2" /></>),
  fibchannel: tvi(<><path d="M3 19L19 7M6 23L23 10M3 15L16 4" /><path d="M5 21l16-12" strokeDasharray="2 2" /></>),
  fibtime: tvi(<><path d="M4 4v20M7 4v20M10 4v20M14 4v20M20 4v20" /></>),
  fibtrendtime: tvi(<><path d="M12 4v20M16 4v20M22 4v20" /><path d="M3 20l4-8 4 5" strokeDasharray="2 2" /></>),
  fibfan: tvi(<><path d="M4 23L24 5M4 23l20-8M4 23l20-3M4 23h20" /></>),
  fibspeedfan: tvi(<><path d="M4 23L24 5M4 23l20-12M4 23L16 5" /><rect x="4" y="5" width="20" height="18" strokeDasharray="2 2" /></>),
  fibcircles: tvi(<><circle cx="14" cy="14" r="4" /><circle cx="14" cy="14" r="7" /><circle cx="14" cy="14" r="10" /></>),
  fibarcs: tvi(<><path d="M4 22L14 12" /><path d="M8 8a8 8 0 0 1 12 12M5 11a12 12 0 0 1 12-6" /></>),
  fibwedge: tvi(<><path d="M5 22L23 10M5 22L18 5" /><path d="M14 16a10 10 0 0 0-1-6M19 13a15 15 0 0 0-2-8" /></>),
  fibspiral: tvi(<><path d="M14 14a2 2 0 1 1 2-2 4 4 0 0 1-4 4 6 6 0 0 1-6-6 8 8 0 0 1 8-8 11 11 0 0 1 11 11" /></>),
  gannbox: tvi(<><rect x="4" y="5" width="20" height="18" /><path d="M4 5l20 18M4 23L24 5M14 5v18M4 14h20" strokeDasharray="2 2" /></>),
  gannsquare: tvi(<><rect x="5" y="5" width="18" height="18" /><path d="M5 23L23 5M5 23l18-6M5 23L11 5" /></>),
  gannfan: tvi(<><path d="M4 24L24 4M4 24l20-10M4 24l20-4M4 24L14 4M4 24L9 4" /></>),
  cyclelines: tvi(<><path d="M5 4v20M11 4v20M17 4v20M23 4v20" /></>),
  timecycles: tvi(<><path d="M3 20a5 5 0 0 1 10 0a5 5 0 0 1 10 0" /><path d="M3 20h22" strokeDasharray="2 2" /></>),
  sineline: tvi(<><path d="M3 14c3-8 5-8 7 0s4 8 7 0 4-8 8 0" /></>),
  projection: tvi(<><path d="M4 20l6-10 5 6" strokeDasharray="2 2" /><rect x="15" y="5" width="9" height="11" /><path d="M15 5h9" strokeWidth="2" /></>),
  magnifier: tvi(<><circle cx="12" cy="12" r="7" /><path d="M17 17l7 7M9 12h6M12 9v6" /></>),
  menu: tvi(<path d="M5 8h18M5 14h18M5 20h18" />),
  reset: tvi(<><path d="M6 14a8 8 0 1 0 2.4-5.7" /><path d="M6 5v4h4" /></>),
  tree: tvi(<><path d="M5 7h3M5 14h3M5 21h3M11 7h12M11 14h12M11 21h12" /></>),
  gear: tvi(<><circle cx="14" cy="14" r="3.2" /><path d="M14 3.5v3M14 21.5v3M3.5 14h3M21.5 14h3M6.6 6.6l2.1 2.1M19.3 19.3l2.1 2.1M6.6 21.4l2.1-2.1M19.3 8.7l2.1-2.1" /></>),
};
/** Names of the drawing tools (also used by the chart side panel's object tree). */
export const TOOL_LABEL: Record<Tool, string> = {
  cursor: "Cross", trend: "Trend line", ray: "Ray", hline: "Horizontal line", vline: "Vertical line", fib: "Fib retracement",
  rect: "Rectangle", long: "Long position", short: "Short position", measure: "Price range", text: "Text",
  extended: "Extended line", hray: "Horizontal ray", cross: "Cross line", info: "Info line", arrow: "Arrow",
  channel: "Parallel channel", fibext: "Trend-based Fib extension", ellipse: "Ellipse", triangle: "Triangle", brush: "Brush",
  pricelabel: "Price label", arrowup: "Arrow mark up", arrowdown: "Arrow mark down", daterange: "Date range", datepricerange: "Date and price range",
  forecast: "Position forecast", barspattern: "Bars pattern", ghost: "Ghost feed", sector: "Sector",
  avwap: "Anchored VWAP", vprofile: "Fixed range volume profile", avprofile: "Anchored volume profile",
  trendangle: "Trend angle", disjoint: "Disjoint channel", flatchannel: "Flat top/bottom", regression: "Regression trend",
  pitchfork: "Pitchfork", schiff: "Schiff pitchfork",
  fibchannel: "Fib channel", fibtime: "Fib time zone", fibtrendtime: "Trend-based Fib time", fibfan: "Fib speed resistance fan",
  fibspeedfan: "Speed resistance fan", fibcircles: "Fib circles", fibarcs: "Fib speed resistance arcs", fibwedge: "Fib wedge", fibspiral: "Fib spiral",
  gannbox: "Gann box", gannsquare: "Gann square", gannfan: "Gann fan",
  cyclelines: "Cyclic lines", timecycles: "Time cycles", sineline: "Sine line", projection: "Projection", magnifier: "Zoom in on an area",
};
const PREDICT_SECTIONS: { label: string; tools: Tool[] }[] = [
  { label: "Forecasting", tools: ["long", "short", "forecast", "barspattern", "ghost", "sector"] },
  { label: "Volume-based", tools: ["avwap", "vprofile", "avprofile"] },
  { label: "Measurers", tools: ["measure", "daterange", "datepricerange", "projection", "magnifier"] },
  { label: "Cycles", tools: ["cyclelines", "timecycles", "sineline"] },
];
const LINE_SECTIONS: { label: string; tools: Tool[] }[] = [
  { label: "Lines", tools: ["trend", "ray", "info", "trendangle", "extended", "arrow", "hline", "hray", "vline", "cross"] },
  { label: "Channels", tools: ["channel", "regression", "flatchannel", "disjoint"] },
  { label: "Pitchforks", tools: ["pitchfork", "schiff"] },
];
const FIB_SECTIONS: { label: string; tools: Tool[] }[] = [
  { label: "Fibonacci", tools: ["fib", "fibext", "fibchannel", "fibtime", "fibtrendtime", "fibfan", "fibcircles", "fibarcs", "fibwedge", "fibspiral"] },
  { label: "Gann", tools: ["gannbox", "gannsquare", "gannfan", "fibspeedfan"] },
];
const GROUPS: { id: string; label: string; tools: Tool[]; sections?: { label: string; tools: Tool[] }[] }[] = [
  { id: "lines", label: "Trend line tools", tools: LINE_SECTIONS.flatMap((s) => s.tools), sections: LINE_SECTIONS },
  { id: "fib", label: "Fibonacci and Gann tools", tools: FIB_SECTIONS.flatMap((s) => s.tools), sections: FIB_SECTIONS },
  { id: "shapes", label: "Geometric shapes", tools: ["brush", "rect", "ellipse", "triangle"] },
  { id: "predict", label: "Forecasting and measurement", tools: PREDICT_SECTIONS.flatMap((s) => s.tools), sections: PREDICT_SECTIONS },
  { id: "text", label: "Annotation tools", tools: ["text", "pricelabel", "arrowup", "arrowdown"] },
];

/** PipLedger's drawing palette: neutrals, bright, deep and dark rows. */
const PALETTE = [
  "#ffffff", "#e2e8f0", "#cbd5e1", "#94a3b8", "#64748b", "#475569", "#1e293b", "#000000",
  "#f87171", "#fb923c", "#facc15", "#4ade80", "#2dd4bf", "#38bdf8", "#818cf8", "#f472b6",
  "#dc2626", "#ea580c", "#ca8a04", "#16a34a", "#0d9488", "#2962ff", "#4f46e5", "#db2777",
  "#7f1d1d", "#7c2d12", "#713f12", "#14532d", "#134e4a", "#0c4a6e", "#312e81", "#831843",
];
const DEFS_KEY = "pl-draw-defaults";
const FAV_KEY = "pl-fav-tools";
const FAVBAR_KEY = "pl-fav-bar";
/** Where the floating favourites bar sits (share of the chart's width and height), and whether it shows. */
type FavBar = { fx?: number; fy?: number; hidden?: boolean; vert?: boolean };
const cleanFavBar = (v: unknown): FavBar => {
  const o = (v && typeof v === "object" ? v : {}) as Record<string, unknown>;
  const frac = (n: unknown) => (typeof n === "number" && Number.isFinite(n) ? Math.min(1, Math.max(0, n)) : undefined);
  return { fx: frac(o.fx), fy: frac(o.fy), hidden: o.hidden === true || undefined, vert: o.vert === true || undefined };
};
const TF_GROUP_LABEL: Record<TfGroup, string> = { m: "Minutes (1m–30m)", h: "Hours (1h–12h)", d: "Days", w: "Weeks and months" };
type EditPop = "line" | "fill" | "text" | "width" | "dash" | "more";
type DrawTab = "style" | "text" | "coords" | "vis";

/** How the chart looks (TradingView's chart settings), kept on this device. */
const LOOK_KEY = "pl-chart-look";
const TPL_KEY = "pl-chart-templates";

// TradingView's own colours.
const UP = "#089981";
const DOWN = "#f23645";

const utc = (t: number) => t as UTCTimestamp;
const lineData = (times: number[], sr: Series | undefined) => {
  const out: ({ time: UTCTimestamp; value: number } | { time: UTCTimestamp })[] = [];
  if (!sr) return out;
  for (let i = 0; i < times.length; i++) {
    const v = sr[i];
    out.push(v == null ? { time: utc(times[i]) } : { time: utc(times[i]), value: v });
  }
  return out;
};

/** Axis labels in the trader's time zone (daily bars stay in UTC days). */
function tickLabel(t: number, type: number, tf: BtTimeframe, timeZone: string, hour12 = false) {
  const tz = isDayTf(tf) ? "UTC" : timeZone;
  const d = new Date(t * 1000);
  const f = (o: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat("en-US", { ...o, timeZone: tz }).format(d);
  if (type === TICK_YEAR) return f({ year: "numeric" });
  if (type === TICK_MONTH) return f({ month: "short" });
  if (type === TICK_DAY) return f({ day: "numeric", month: "short" });
  return f({ hour: "2-digit", minute: "2-digit", hour12 });
}

/** A number box that lets the trader type freely and commits valid numbers; it follows the value when not being edited. */
function NumField({ value, onCommit, step, min, label }: { value: number | null; onCommit: (v: number | null) => void; step?: number; min?: number; label: string }) {
  const [text, setText] = useState(value == null ? "" : String(value));
  const [focus, setFocus] = useState(false);
  useEffect(() => { if (!focus) setText(value == null ? "" : String(value)); }, [value, focus]);
  return (
    <input type="number" inputMode="decimal" step={step ?? "any"} min={min} aria-label={label} value={text}
      onFocus={() => setFocus(true)} onBlur={() => setFocus(false)}
      onChange={(e) => {
        setText(e.target.value);
        const v = e.target.value.trim() === "" ? null : Number(e.target.value);
        if (v == null || Number.isFinite(v)) onCommit(v);
      }} />
  );
}

const POS_KEY = "pl-pos-style";
/** Drawings that mark one price, so an alert can sit on them. */
const ALERTABLE = new Set<string>(["hline", "hray", "pricelabel", "cross"]);

export function ReplayChartTV({ candles, ci, trades, inst, tf, startT, drawings, setDrawings: setDrawingsRaw, onLevel, onPlaceOrder, fill = false, onFullscreen, focus, timeZone: tzProp = "UTC", riskAmount, accountSize, events, countdown = false, tradeActions, quickTrade, pickBar, overlay, onHover, onAlert, onRange, onGoTo, clock = false, chartStyle, onChartStyle }: {
  /** The chart type chosen outside the chart (live chart top bar); the chart's own pickers then report changes. */
  chartStyle?: ChartStyle;
  onChartStyle?: (s: ChartStyle) => void;
  /** Live chart: a date-range button switches the timeframe and loads the span (the chart then shows it). */
  onRange?: (r: RangeId) => void;
  /** Live chart: go to a date before the loaded candles (the page loads them). */
  onGoTo?: (t: number) => void;
  /** Show a clock with the UTC offset under the chart (live chart). */
  clock?: boolean;
  onHover?: (index: number | null) => void; // the bar under the crosshair (data window)
  /** Live chart: set a price alert at a level drawn on the chart. Resolves to the message to show. */
  onAlert?: (price: number) => Promise<string>;
  candles: Candle[];
  ci: number;
  trades: BtTrade[];
  inst: BtInstrument;
  tf: BtTimeframe;
  startT: number;
  drawings: Drawing[];
  setDrawings: Dispatch<SetStateAction<Drawing[]>>;
  onLevel?: (id: string, which: Level, price: number) => void;
  onPlaceOrder?: (o: PlannedOrder) => void;
  fill?: boolean;
  onFullscreen?: () => void;
  focus?: { key: string; t0: number; t1: number; range?: RangeId } | null;
  timeZone?: string;
  /** $ the session risks per trade, for the position tools' amounts. */
  riskAmount?: number;
  /** Economic events to mark on the time axis (live chart). */
  events?: ChartEvent[];
  /** Account balance, for a position's % risk. */
  accountSize?: number;
  /** Show the time left in the current bar under the last price (live chart, market open). */
  countdown?: boolean;
  /** Trades the trader can manage on the chart (live practice positions): tap to close, add or remove stop and target. */
  tradeActions?: {
    editable: (id: string) => boolean;
    close: (id: string) => void;
    setLevel: (id: string, which: Level, price: number | null) => void;
    /** Trades that always keep a stop (backtest): a break-even button instead of removing it. */
    keepStop?: boolean;
    breakEven?: (id: string) => void;
    /** Close part of an open position (percent of what is left). */
    partial?: (id: string, pct: number) => void;
    /** Close every open position and cancel every pending order on this chart. */
    closeAll?: () => void;
  };
  /** One-tap Sell / Buy on the chart (backtest), with a short note of what an order uses. */
  quickTrade?: { buy: () => void; sell: () => void; note?: string; disabled?: boolean };
  /** Replay rewind: while active, tapping a candle picks it (its time is passed back). */
  pickBar?: { active: boolean; onPick: (t: number) => void };
  /** Floating controls drawn over the price area (not over the toolbar), e.g. the replay buttons. */
  overlay?: ReactNode;
}) {
  const tr = useT();
  const mode = useTheme();
  // Every drawing change made on this chart goes through here, so undo/redo can tell the
  // trader's own edits from drawings loaded from the server.
  const userEdit = useRef(false);
  const setDrawings: Dispatch<SetStateAction<Drawing[]>> = useCallback((v: SetStateAction<Drawing[]>) => { userEdit.current = true; setDrawingsRaw(v); }, [setDrawingsRaw]);
  const hist = useRef<History<Drawing[]>>({ past: [], future: [] });
  const committed = useRef<Drawing[] | null>(null);
  const pendingSnap = useRef<Drawing[] | null>(null);
  const snapTimer = useRef(0);
  const skipHist = useRef(false);
  useEffect(() => {
    const prev = committed.current;
    committed.current = drawings;
    const mine = userEdit.current;
    userEdit.current = false;
    if (!mine || prev === null) {
      // Loaded from outside (a session, another market): start a fresh history.
      window.clearTimeout(snapTimer.current);
      pendingSnap.current = null;
      hist.current = { past: [], future: [] };
      return;
    }
    if (skipHist.current) { skipHist.current = false; return; }
    if (pendingSnap.current == null) pendingSnap.current = prev;
    window.clearTimeout(snapTimer.current);
    // A drag makes many small changes; it becomes one step once the drawings settle.
    snapTimer.current = window.setTimeout(() => {
      if (pendingSnap.current) hist.current = pushHistory(hist.current, pendingSnap.current);
      pendingSnap.current = null;
    }, 400);
  }, [drawings]);
  const [ref, size] = useSize<HTMLDivElement>();
  const hostRef = useRef<HTMLDivElement | null>(null);
  const svgRef = useRef<SVGSVGElement | null>(null);
  const chartRef = useRef<IChartApi | null>(null);
  const mainRef = useRef<ISeriesApi<SeriesType> | null>(null);
  const studyRefs = useRef<Record<string, ISeriesApi<SeriesType>>>({});
  const markersRef = useRef<ReturnType<typeof createSeriesMarkers<Time>> | null>(null);
  const priceLines = useRef<IPriceLine[]>([]);
  const [tool, setTool] = useState<Tool>("cursor");
  const [color, setColor] = useState(DRAW_COLORS[0]);
  const [selected, setSelected] = useState<string | null>(null);
  const [draft, setDraft] = useState<Drawing | null>(null);
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);
  // The crosshair's height, kept a moment after it leaves so the "+" beside the price scale can be tapped.
  const [crossY, setCrossY] = useState<number | null>(null);
  const crossTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [plusMenu, setPlusMenu] = useState<{ price: number; y: number } | null>(null);
  const [scaleMode, setScaleModeState] = useState<ScaleMode>("normal");
  const [activeRange, setActiveRange] = useState<RangeId | null>(null);
  const [dateOpen, setDateOpen] = useState(false);
  const [dateVal, setDateVal] = useState("");
  const [nowMs, setNowMs] = useState(0);
  const onHoverRef = useRef(onHover);
  useEffect(() => { onHoverRef.current = onHover; });
  useEffect(() => { onHoverRef.current?.(hoverIdx); }, [hoverIdx]);
  const [confirmClear, setConfirmClear] = useState(false);
  const [flyout, setFlyout] = useState<string | null>(null);
  // Where a tool group's menu opens (on the page, so a scrolling toolbar can't cut it off).
  const [flyAt, setFlyAt] = useState<{ left: number; top: number; maxH: number }>({ left: 8, top: 8, maxH: 400 });
  const [groupTool, setGroupTool] = useState<Record<string, Tool>>({});
  const [magnet, setMagnet] = useState(false);
  const [stay, setStay] = useState(false);
  const [locked, setLocked] = useState(false);
  const [hidden, setHidden] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [evSel, setEvSel] = useState<string | null>(null);
  // Long/short position settings dialog (TradingView's Inputs / Style), and the trader's saved default look.
  const [posOpen, setPosOpen] = useState<string | null>(null);
  const [posTab, setPosTab] = useState<"inputs" | "style" | "pnl">("inputs");
  const [objsOpen, setObjsOpen] = useState(false);
  const [objSel, setObjSel] = useState<string[]>([]);
  const [objFilter, setObjFilter] = useState<"all" | "pos">("all");
  // Drawing edit bar (draggable), its pop-up menus, the drawing settings dialog and the tools sheet.
  const [editAt, setEditAt] = useState<{ x: number; y: number } | null>(null);
  const [popState, setPopState] = useState<{ id: string; kind: EditPop } | null>(null);
  const [drawSet, setDrawSet] = useState<{ id: string; tab: DrawTab; orig: Drawing } | null>(null);
  const [sheetOpen, setSheetOpen] = useState(false);
  const [sheetQ, setSheetQ] = useState("");
  const [sheetCat, setSheetCat] = useState("fav");
  const [favTools, setFavToolsState] = useState<Tool[]>([]);
  const [toolDefs, setToolDefsState] = useState<ToolDefaults>({});
  useEffect(() => {
    try {
      const defs = cleanToolDefaults(JSON.parse(localStorage.getItem(DEFS_KEY) ?? "{}"));
      const favs = JSON.parse(localStorage.getItem(FAV_KEY) ?? "[]");
      const id = setTimeout(() => {
        setToolDefsState(defs);
        if (Array.isArray(favs)) setFavToolsState(favs.filter((t): t is Tool => typeof t === "string" && t in TOOL_LABEL).slice(0, 40));
      }, 0);
      return () => clearTimeout(id);
    } catch {}
  }, []);
  const setToolDef = (type: Drawing["type"], d: Drawing | null) => setToolDefsState((m) => {
    const next = { ...m };
    if (d) next[type] = styleOf(d); else delete next[type];
    const clean = cleanToolDefaults(next);
    try { localStorage.setItem(DEFS_KEY, JSON.stringify(clean)); } catch {}
    return clean;
  });
  const [favBar, setFavBarState] = useState<FavBar>({});
  useEffect(() => {
    let v: FavBar = {};
    try { v = cleanFavBar(JSON.parse(localStorage.getItem(FAVBAR_KEY) ?? "{}")); } catch {}
    const id = setTimeout(() => setFavBarState(v), 0);
    return () => clearTimeout(id);
  }, []);
  const setFavBar = (patch: FavBar) => setFavBarState((b) => {
    const next = cleanFavBar({ ...b, ...patch });
    try { localStorage.setItem(FAVBAR_KEY, JSON.stringify(next)); } catch {}
    return next;
  });
  const toggleFav = (t: Tool) => setFavToolsState((f) => {
    const next = f.includes(t) ? f.filter((x) => x !== t) : [...f, t];
    try { localStorage.setItem(FAV_KEY, JSON.stringify(next)); } catch {}
    return next;
  });
  const [posDefault, setPosDefaultState] = useState<PosStyle | null>(null);
  useEffect(() => {
    try { setPosDefaultState(cleanPosStyle(JSON.parse(localStorage.getItem(POS_KEY) ?? "null")) ?? null); } catch {}
  }, []);
  const savePosDefault = (ps: PosStyle | null) => {
    setPosDefaultState(ps);
    try { if (ps) localStorage.setItem(POS_KEY, JSON.stringify(ps)); else localStorage.removeItem(POS_KEY); } catch {}
  };
  const [look, setLookState] = useState<Look>(DEFAULT_LOOK);
  useEffect(() => {
    try {
      const raw = window.localStorage.getItem(LOOK_KEY);
      if (raw) { const v = cleanLook(JSON.parse(raw)); const id = setTimeout(() => setLookState(v), 0); return () => clearTimeout(id); }
    } catch {}
  }, []);
  const setLook = (patch: Partial<Look> | null) => setLookState((l) => {
    const next = patch ? { ...l, ...patch } : DEFAULT_LOOK;
    try { window.localStorage.setItem(LOOK_KEY, JSON.stringify(next)); } catch {}
    return next;
  });
  const showClosed = look.closed;
  const setShowClosed = (v: boolean) => setLook({ closed: v });
  const timeZone = look.tz ?? tzProp;
  const h12 = look.clock === "12";
  const [templates, setTemplatesState] = useState<LookTemplate[]>([]);
  useEffect(() => {
    try { const v = cleanTemplates(JSON.parse(localStorage.getItem(TPL_KEY) ?? "[]")); const id = setTimeout(() => setTemplatesState(v), 0); return () => clearTimeout(id); } catch {}
  }, []);
  const setTemplates = (list: LookTemplate[]) => {
    setTemplatesState(list);
    try { localStorage.setItem(TPL_KEY, JSON.stringify(list)); } catch {}
  };
  const [menuOpen, setMenuOpen] = useState(false);
  const [tradeSel, setTradeSel] = useState<string | null>(null);
  const [closeMenu, setCloseMenu] = useState(false);
  // ✕ on a position pill asks once more before closing.
  const [closeArm, setCloseArm] = useState<string | null>(null);
  // How open trades show: entry + stop/target lines (default) or the full position box; which label parts show.
  const [lookRaw, setLookRaw] = useState<TradeLook>({});
  const [lookMenu, setLookMenu] = useState(false);
  useEffect(() => {
    let v: TradeLook = {};
    try { v = cleanTradeLook(JSON.parse(localStorage.getItem("pl-trade-look-2") ?? "{}")); } catch {}
    const id = setTimeout(() => setLookRaw(v), 0);
    return () => clearTimeout(id);
  }, []);
  const tLook = fullTradeLook(lookRaw);
  const setTLook = (patch: TradeLook) => setLookRaw((l) => {
    const next = cleanTradeLook({ ...l, ...patch });
    try { localStorage.setItem("pl-trade-look-2", JSON.stringify(next)); } catch {}
    return next;
  });
  const [posMenu, setPosMenu] = useState(false); // the list of positions on the chart
  // The one-tap Sell / Buy bar can be tucked into a small chip (kept on this device).
  const [quickHidden, setQuickHidden] = useState(false);
  useEffect(() => {
    let v = false;
    try { v = window.localStorage.getItem("pl-quick-hidden") === "1"; } catch {}
    const id = setTimeout(() => setQuickHidden(v), 0);
    return () => clearTimeout(id);
  }, []);
  const toggleQuick = () => setQuickHidden((q) => {
    try { window.localStorage.setItem("pl-quick-hidden", q ? "0" : "1"); } catch {}
    return !q;
  }); // the selected trade's "close how much" chips
  useEffect(() => { const id = setTimeout(() => { setCloseMenu(false); setLookMenu(false); }, 0); return () => clearTimeout(id); }, [tradeSel]);
  const [pickX, setPickX] = useState<number | null>(null);
  const [dragging, setDragging] = useState(false);
  const [geoTick, setGeoTick] = useState(0);
  const [autoFit, setAutoFit] = useState(true);
  const toolRef = useRef<Tool>("cursor");
  toolRef.current = tool;
  const [pane, setPane] = useState({ w: 0, h: 0 });
  const drag = useRef<Drag | null>(null);
  const [studies, setStudiesState] = useState<Studies>(DEFAULT_STUDIES);
  const [studiesOpen, setStudiesOpen] = useState(false);
  useEffect(() => {
    try {
      const raw = window.localStorage.getItem(STUDIES_KEY);
      if (raw) { const v = cleanStudies(JSON.parse(raw)); const id = setTimeout(() => setStudiesState(v), 0); return () => clearTimeout(id); }
    } catch {}
  }, []);
  const setStudies = (f: (s: Studies) => Studies) => setStudiesState((s) => {
    const next = f(s);
    try { window.localStorage.setItem(STUDIES_KEY, JSON.stringify(next)); } catch {}
    return next;
  });

  const step = BT_TIMEFRAMES[tf].seconds;
  const times = useMemo(() => candles.map((k) => k.t), [candles]);
  const compact = size.width > 0 && size.width < 560;
  const panes = (["rsi", "macd", "stoch", "atr"] as PaneId[]).filter((p) => studies[p].on);
  const paneH = compact ? 80 : 100;
  const height = fill && size.height > 200 ? size.height : (compact ? 400 : 500) + panes.length * paneH;

  // Indicators use revealed candles only, so a replay never sees the future.
  const shown = useMemo(() => candles.slice(0, ci + 1), [candles, ci]);
  const shownTimes = useMemo(() => shown.map((k) => k.t), [shown]);
  const ind = useMemo(() => {
    const c = shown.map((k) => k.c);
    const out: Record<string, Series> = {};
    if (studies.ema1.on) out.ema1 = ema(c, studies.ema1.n);
    if (studies.ema2.on) out.ema2 = ema(c, studies.ema2.n);
    if (studies.sma.on) out.sma = sma(c, studies.sma.n);
    if (studies.bb.on) { const b = bollinger(c, studies.bb.n, studies.bb.k); out.bbMid = b.mid; out.bbUp = b.upper; out.bbLo = b.lower; }
    if (studies.rsi.on) out.rsi = rsi(c, studies.rsi.n);
    if (studies.macd.on) { const m = macd(c); out.macd = m.macd; out.signal = m.signal; out.hist = m.hist; }
    if (studies.stoch.on) { const st = stochastic(shown); out.stochK = st.k; out.stochD = st.d; }
    if (studies.atr.on) out.atr = atr(shown, studies.atr.n);
    return out;
  }, [shown, studies]);
  const flatFeed = useMemo(() => {
    const n = Math.min(shown.length, 200);
    let flat = 0;
    for (let i = shown.length - n; i < shown.length; i++) if (shown[i].h === shown[i].l) flat++;
    return n >= 20 && flat / n > 0.6;
  }, [shown]);
  const curStyle: ChartStyle = chartStyle ?? studies.style;
  const setStyle = (st: ChartStyle) => (onChartStyle ? onChartStyle(st) : setStudies((x) => ({ ...x, style: st })));
  const style: ChartStyle = flatFeed ? "line" : curStyle;
  const display = useMemo(() => (style === "heikin" ? heikinAshi(shown) : shown), [shown, style]);
  const live = candles[ci];
  const open = trades.filter((t) => t.exit == null);
  const fmt = (v: number) => v.toFixed(inst.digits);
  const rnd = (v: number) => +v.toFixed(inst.digits);
  const pips = (v: number) => {
    const n = Math.abs(v) / inst.pip;
    return n >= 100 ? n.toFixed(0) : n.toFixed(1);
  };

  /* ── The chart itself ─────────────────────────────────────────────── */

  const [seriesVersion, setSeriesVersion] = useState(0);
  // Price scale mode (normal / log / %), kept per device.
  useEffect(() => {
    let v: ScaleMode = "normal";
    try { v = cleanScaleMode(localStorage.getItem("pl-chart-scale")); } catch {}
    const id = setTimeout(() => setScaleModeState(v), 0);
    return () => clearTimeout(id);
  }, []);
  const setScaleMode = (m: ScaleMode) => {
    setScaleModeState(m);
    try { localStorage.setItem("pl-chart-scale", m); } catch {}
  };
  useEffect(() => {
    // PriceScaleMode: 0 normal, 1 logarithmic, 2 percentage.
    chartRef.current?.priceScale("right").applyOptions({ mode: scaleMode === "log" ? 1 : scaleMode === "pct" ? 2 : 0 } as never);
  }, [scaleMode, seriesVersion]);
  // The clock under the chart.
  useEffect(() => {
    if (!clock) return;
    const tick = () => setNowMs(Date.now());
    const first = setTimeout(tick, 0);
    const id = setInterval(tick, 1000);
    return () => { clearTimeout(first); clearInterval(id); };
  }, [clock]);
  const dataLen = useRef(-1);
  const dataFirst = useRef<number | null>(null);

  const dark = look.theme === "auto" ? mode !== "light" : look.theme === "dark";
  const colors = useMemo(() => ({
    text: dark ? "#b2b5be" : "#131722",
    grid: dark ? "rgba(242, 242, 242, 0.06)" : "rgba(42, 46, 57, 0.06)",
    border: dark ? "rgba(242, 242, 242, 0.12)" : "rgba(42, 46, 57, 0.14)",
    cross: dark ? "#9598a1" : "#787b86",
  }), [dark]);

  // Create once; options follow below.
  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;
    const chart = createChart(host, {
      autoSize: true,
      layout: { background: { type: SOLID, color: "transparent" }, textColor: "#b2b5be", fontSize: 11, attributionLogo: true, panes: { separatorColor: "rgba(128,128,128,0.25)", enableResize: true } },
      crosshair: { mode: CROSSHAIR_NORMAL },
      rightPriceScale: { borderVisible: true, scaleMargins: { top: 0.1, bottom: 0.08 } },
      timeScale: { rightOffset: 12, barSpacing: 8, timeVisible: true, secondsVisible: false, borderVisible: true, shiftVisibleRangeOnNewBar: true },
      handleScale: { axisPressedMouseMove: true, mouseWheel: true, pinch: true },
      // Vertical touch drags must reach the chart, or the price scale can't be stretched on a tablet.
      handleScroll: { mouseWheel: true, pressedMouseMove: true, horzTouchDrag: true, vertTouchDrag: true },
    });
    chartRef.current = chart;
    if (process.env.NODE_ENV !== "production") (window as unknown as { __plChart?: IChartApi }).__plChart = chart;
    const onCross = (p: MouseEventParams<Time>) => {
      setHoverIdx(p.logical == null ? null : Math.round(p.logical));
      if (crossTimer.current) clearTimeout(crossTimer.current);
      if (p.point) setCrossY(p.point.y);
      else crossTimer.current = setTimeout(() => setCrossY(null), 2500);
    };
    chart.subscribeCrosshairMove(onCross);
    const onClick = (p: MouseEventParams<Time>) => { if (!p.hoveredObjectId) { setSelected(null); setTradeSel(null); } };
    chart.subscribeClick(onClick);
    // Redraw the SVG layer whenever the chart's mapping changes (scroll, zoom, autoscale, resize).
    let raf = 0;
    let last = "";
    const loop = () => {
      const m = mainRef.current;
      const ts = chart.timeScale();
      const auto = chart.priceScale("right").options().autoScale;
      const key = m ? `${ts.logicalToCoordinate(0 as never)}|${ts.logicalToCoordinate(100 as never)}|${m.priceToCoordinate(1)}|${m.priceToCoordinate(2)}|${ts.width()}|${chart.paneSize(0).height}|${auto}` : "";
      if (key !== last) {
        last = key;
        setAutoFit(auto);
        setPane({ w: ts.width(), h: chart.paneSize(0).height });
        setGeoTick((n) => (n + 1) % 1_000_000);
      }
      raf = requestAnimationFrame(loop);
    };
    raf = requestAnimationFrame(loop);

    // Drag up/down like TradingView: Lightweight Charts only moves prices once auto-fit is off,
    // so the first clearly vertical drag turns it off and moves the price scale with the finger
    // or mouse (time still pans as usual). After that the chart pans both ways by itself; the
    // "A" button (or a double-click on the price axis) brings auto-fit back.
    const paneHost = hostRef.current!;
    let vp: { id: number; x: number; y: number; range: { from: number; to: number } | null } | null = null;
    const onDown = (e: PointerEvent) => {
      if (toolRef.current !== "cursor" || e.button > 0) return;
      const t = e.target as Element | null;
      if (t?.closest?.("[data-hit], .pl-tvc-ev, button, input, select, textarea")) return;
      const ps = chart.priceScale("right");
      if (!ps.options().autoScale) return;
      const r = paneHost.getBoundingClientRect();
      if (e.clientX - r.left > r.width - ps.width() || e.clientY - r.top > chart.paneSize(0).height) return;
      vp = { id: e.pointerId, x: e.clientX, y: e.clientY, range: null };
    };
    const onMove = (e: PointerEvent) => {
      if (!vp || e.pointerId !== vp.id) return;
      const dy = e.clientY - vp.y;
      if (!vp.range) {
        if (Math.abs(dy) < 6 || Math.abs(dy) < Math.abs(e.clientX - vp.x) * 0.6) return;
        vp.range = chart.priceScale("right").getVisibleRange();
        if (!vp.range) { vp = null; return; }
      }
      const per = (vp.range.to - vp.range.from) / Math.max(1, chart.paneSize(0).height);
      chart.priceScale("right").setVisibleRange({ from: vp.range.from + dy * per, to: vp.range.to + dy * per });
    };
    const onUp = (e: PointerEvent) => { if (vp && e.pointerId === vp.id) vp = null; };
    paneHost.addEventListener("pointerdown", onDown, true);
    window.addEventListener("pointermove", onMove, true);
    window.addEventListener("pointerup", onUp, true);
    window.addEventListener("pointercancel", onUp, true);
    return () => {
      paneHost.removeEventListener("pointerdown", onDown, true);
      window.removeEventListener("pointermove", onMove, true);
      window.removeEventListener("pointerup", onUp, true);
      window.removeEventListener("pointercancel", onUp, true);
      cancelAnimationFrame(raf);
      chart.unsubscribeCrosshairMove(onCross);
      chart.unsubscribeClick(onClick);
      chart.remove();
      chartRef.current = null;
      mainRef.current = null;
      studyRefs.current = {};
      markersRef.current = null;
      priceLines.current = [];
    };
  }, []);

  // Colours, formats, time zone, scales, crosshair and margins (the chart settings).
  useEffect(() => {
    const chart = chartRef.current;
    if (!chart) return;
    // A custom background decides whether the scales need dark or light text.
    const bgLight = look.bgMode !== "theme" && look.bg ? isLight(look.bg) : !dark;
    const text = look.text ?? (look.bgMode !== "theme" && look.bg ? (bgLight ? "#131722" : "#b2b5be") : colors.text);
    const gridAuto = look.bgMode !== "theme" && look.bg ? (bgLight ? "rgba(42,46,57,0.07)" : "rgba(242,242,242,0.07)") : colors.grid;
    const cross = look.crossColor ?? colors.cross;
    const crossLine = { color: cross, style: lineStyleOf(look.crossStyle) as never, labelBackgroundColor: bgLight ? "#131722" : "#363a45" };
    chart.applyOptions({
      layout: {
        textColor: text,
        fontSize: look.textSize,
        background: look.bgMode === "gradient" && look.bg
          ? { type: "gradient" as never, topColor: look.bg, bottomColor: look.bg2 ?? look.bg }
          : { type: SOLID, color: look.bgMode === "solid" && look.bg ? look.bg : look.theme === "auto" ? "transparent" : dark ? "#131722" : "#ffffff" },
        panes: { separatorColor: look.sep ?? (dark ? "rgba(128,128,128,0.25)" : "rgba(42,46,57,0.15)") },
      } as never,
      grid: {
        vertLines: { visible: look.vgrid, color: look.vgridColor ?? gridAuto },
        horzLines: { visible: look.hgrid, color: look.hgridColor ?? gridAuto },
      },
      rightPriceScale: { borderColor: colors.border, mode: (look.scale === "log" ? 1 : look.scale === "percent" ? 2 : 0) as never, scaleMargins: { top: look.mTop / 100, bottom: look.mBottom / 100 } },
      timeScale: { borderColor: colors.border, rightOffset: look.right, tickMarkFormatter: (t: Time, type: number) => tickLabel(t as number, type, tf, timeZone, h12) },
      crosshair: { mode: (look.crossMode === "magnet" ? 1 : 0) as never, vertLine: crossLine, horzLine: crossLine },
      localization: { timeFormatter: (t: Time) => when(t as number, tf, true, timeZone, h12) },
    });
  }, [colors, dark, tf, timeZone, h12, look]);

  // Bar spacing (candle width) when the trader changes it.
  useEffect(() => {
    chartRef.current?.timeScale().applyOptions({ barSpacing: look.spacing });
  }, [look.spacing]);

  // Candle colours, borders, wicks and the last price label / line on the price series.
  useEffect(() => {
    const m = mainRef.current;
    if (!m) return;
    const last = { lastValueVisible: look.lastLabel, priceLineVisible: look.lastLine, priceLineStyle: lineStyleOf(look.lastStyle) };
    if (style === "hollow")
      // Hollow candles: rising bodies empty (outline only), falling ones filled.
      m.applyOptions({ ...last, upColor: "rgba(0,0,0,0)", downColor: look.downBody, borderVisible: true, borderUpColor: look.upBody, borderDownColor: look.downBody, wickVisible: look.wickOn, wickUpColor: look.upWick, wickDownColor: look.downWick } as never);
    else if (style === "candles" || style === "heikin")
      m.applyOptions({
        ...last,
        upColor: look.bodyOn ? look.upBody : "rgba(0,0,0,0)", downColor: look.bodyOn ? look.downBody : "rgba(0,0,0,0)",
        borderVisible: look.borderOn || !look.bodyOn, borderUpColor: look.borderOn ? look.upBorder : look.upBody, borderDownColor: look.borderOn ? look.downBorder : look.downBody,
        wickVisible: look.wickOn, wickUpColor: look.upWick, wickDownColor: look.downWick,
      } as never);
    else if (style === "bars") m.applyOptions({ ...last, upColor: look.upBody, downColor: look.downBody } as never);
    else m.applyOptions(last as never);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [look, seriesVersion]);

  // Symbol watermark in the middle of the chart.
  useEffect(() => {
    const chart = chartRef.current;
    if (!chart || !look.watermark) return;
    const color = dark ? "rgba(178,181,190,0.12)" : "rgba(19,23,34,0.08)";
    const wm = createTextWatermark(chart.panes()[0], {
      horzAlign: "center", vertAlign: "center",
      lines: [{ text: inst.id, color, fontSize: 64, fontStyle: "bold" }, { text: `${inst.label} · ${TF_LABEL[tf]}`, color, fontSize: 18 }],
    });
    return () => wm.detach();
  }, [look.watermark, inst.id, inst.label, tf, dark, seriesVersion]);

  // The price series and the studies: rebuilt when the style or the set of studies changes.
  const studyKey = `${style}|${["ema1", "ema2", "sma", "bb", "rsi", "macd", "stoch", "atr"].map((k) => (studies[k as keyof Studies] as { on: boolean }).on ? k : "").join(",")}|${inst.digits}`;
  useEffect(() => {
    const chart = chartRef.current;
    if (!chart) return;
    if (mainRef.current) { chart.removeSeries(mainRef.current); mainRef.current = null; }
    for (const s of Object.values(studyRefs.current)) chart.removeSeries(s);
    studyRefs.current = {};
    markersRef.current = null;
    priceLines.current = [];
    const priceFormat = { type: "price" as const, precision: inst.digits, minMove: Math.pow(10, -inst.digits) };
    const main =
      style === "line" ? chart.addSeries(LineSeries, { color: "#2962ff", lineWidth: 2, priceFormat })
        : style === "area" ? chart.addSeries(AreaSeries, { lineColor: "#38bdf8", topColor: "rgba(56,189,248,0.35)", bottomColor: "rgba(56,189,248,0.02)", lineWidth: 2, priceFormat })
        : style === "baseline" ? chart.addSeries(BaselineSeries, { baseValue: { type: "price", price: shown.length ? shown[Math.max(0, shown.length - 120)].c : 0 }, topLineColor: UP, bottomLineColor: DOWN, topFillColor1: "rgba(8,153,129,0.28)", topFillColor2: "rgba(8,153,129,0.03)", bottomFillColor1: "rgba(242,54,69,0.03)", bottomFillColor2: "rgba(242,54,69,0.28)", lineWidth: 2, priceFormat })
        : style === "bars" ? chart.addSeries(BarSeries, { upColor: UP, downColor: DOWN, thinBars: false, priceFormat })
        : chart.addSeries(CandlestickSeries, { upColor: UP, downColor: DOWN, borderUpColor: UP, borderDownColor: DOWN, wickUpColor: UP, wickDownColor: DOWN, priceFormat });
    mainRef.current = main as ISeriesApi<SeriesType>;
    markersRef.current = createSeriesMarkers(main as ISeriesApi<SeriesType>, []);
    const quiet = { lastValueVisible: false, priceLineVisible: false, crosshairMarkerVisible: false };
    const add = (key: string, color: string, paneIndex = 0, extra: Record<string, unknown> = {}) => {
      studyRefs.current[key] = chart.addSeries(LineSeries, { color, lineWidth: 1, ...quiet, priceFormat, ...extra }, paneIndex) as ISeriesApi<SeriesType>;
    };
    if (studies.ema1.on) add("ema1", STUDY_COLORS.ema1, 0, { lineWidth: 2 });
    if (studies.ema2.on) add("ema2", STUDY_COLORS.ema2, 0, { lineWidth: 2 });
    if (studies.sma.on) add("sma", STUDY_COLORS.sma, 0, { lineWidth: 2 });
    const fixed100 = { autoscaleInfoProvider: () => ({ priceRange: { minValue: 0, maxValue: 100 } }) };
    if (studies.bb.on) { add("bbUp", STUDY_COLORS.bb); add("bbLo", STUDY_COLORS.bb); add("bbMid", STUDY_COLORS.bb, 0, { lineStyle: LINE_DASHED }); }
    let pi = 1;
    for (const p of panes) {
      if (p === "rsi") {
        add("rsi", STUDY_COLORS.rsi, pi, { ...fixed100, lastValueVisible: true, priceFormat: { type: "price", precision: 1, minMove: 0.1 } });
        studyRefs.current.rsi.createPriceLine({ price: 70, color: "rgba(128,128,128,0.6)", lineStyle: LINE_DASHED, lineWidth: 1, axisLabelVisible: false, title: "" });
        studyRefs.current.rsi.createPriceLine({ price: 30, color: "rgba(128,128,128,0.6)", lineStyle: LINE_DASHED, lineWidth: 1, axisLabelVisible: false, title: "" });
      } else if (p === "macd") {
        studyRefs.current.hist = chart.addSeries(HistogramSeries, { ...quiet, priceFormat: { type: "price", precision: inst.digits + 1, minMove: Math.pow(10, -(inst.digits + 1)) } }, pi) as ISeriesApi<SeriesType>;
        add("macd", STUDY_COLORS.macd, pi, { lastValueVisible: true, priceFormat: { type: "price", precision: inst.digits + 1, minMove: Math.pow(10, -(inst.digits + 1)) } });
        add("signal", STUDY_COLORS.signal, pi);
      } else if (p === "stoch") {
        add("stochK", STUDY_COLORS.stochK, pi, { ...fixed100, lastValueVisible: true, priceFormat: { type: "price", precision: 1, minMove: 0.1 } });
        add("stochD", STUDY_COLORS.stochD, pi, fixed100);
        studyRefs.current.stochK.createPriceLine({ price: 80, color: "rgba(128,128,128,0.6)", lineStyle: LINE_DASHED, lineWidth: 1, axisLabelVisible: false, title: "" });
        studyRefs.current.stochK.createPriceLine({ price: 20, color: "rgba(128,128,128,0.6)", lineStyle: LINE_DASHED, lineWidth: 1, axisLabelVisible: false, title: "" });
      } else {
        add("atr", STUDY_COLORS.atr, pi, { lastValueVisible: true, priceFormat: { type: "price", precision: inst.digits, minMove: Math.pow(10, -inst.digits) } });
      }
      pi++;
    }
    dataLen.current = -1; // force a full setData below
    setSeriesVersion((v) => v + 1);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [studyKey, paneH]);

  // Study panes get a fixed height once the chart has its new size; the price pane takes the rest.
  useEffect(() => {
    const id = requestAnimationFrame(() => {
      const all = chartRef.current?.panes() ?? [];
      if (all.length < 2) return;
      // Stretch factors share the height out in proportion: study panes paneH each, the price pane the rest.
      const main = Math.max(paneH * 1.5, height - 30 - paneH * (all.length - 1));
      all[0].setStretchFactor(main);
      for (let i = 1; i < all.length; i++) all[i].setStretchFactor(paneH);
    });
    return () => cancelAnimationFrame(id);
  }, [seriesVersion, paneH, height]);

  // Data: a new bar, or the live bar ticking (same bars, same start), goes through update() so the
  // view stays where the trader left it; anything else resets.
  useEffect(() => {
    const main = mainRef.current;
    if (!main || display.length === 0) return;
    const asBar = (k: Candle) => (style === "line" || style === "area" || style === "baseline" ? { time: utc(k.t), value: k.c } : { time: utc(k.t), open: k.o, high: k.h, low: k.l, close: k.c });
    const sameStart = dataFirst.current === display[0].t;
    if (dataLen.current >= 0 && sameStart && (display.length === dataLen.current + 1 || display.length === dataLen.current)) main.update(asBar(display[display.length - 1]) as never);
    else main.setData(display.map(asBar) as never);
    dataLen.current = display.length;
    dataFirst.current = display[0].t;
    const s = studyRefs.current;
    for (const key of ["ema1", "ema2", "sma", "bbUp", "bbLo", "bbMid", "rsi", "macd", "signal", "stochK", "stochD", "atr"]) {
      if (s[key]) s[key].setData(lineData(shownTimes, ind[key]) as never);
    }
    if (s.hist && ind.hist) {
      s.hist.setData(shownTimes.map((t, i) => {
        const v = ind.hist[i];
        return v == null ? { time: utc(t) } : { time: utc(t), value: v, color: v >= 0 ? "rgba(8,153,129,0.6)" : "rgba(242,54,69,0.6)" };
      }) as never);
    }
  }, [display, ind, shownTimes, style, seriesVersion]);

  // Open trades: entry, stop and target as price lines on the scale.
  useEffect(() => {
    const main = mainRef.current;
    if (!main) return;
    for (const l of priceLines.current) main.removePriceLine(l);
    priceLines.current = [];
    for (const t of open) {
      const r = rMultiple(t, live.c);
      const sideColor = t.side === "buy" ? "#2962ff" : "#f23645";
      priceLines.current.push(main.createPriceLine({
        price: t.entry, color: sideColor, lineWidth: 1, lineStyle: t.pending ? LINE_DASHED : LINE_SOLID, lineVisible: false, axisLabelVisible: true,
        title: t.pending ? `${t.side === "buy" ? "BUY" : "SELL"} ${t.pending.toUpperCase()}` : `${t.side === "buy" ? "▲" : "▼"} ${r >= 0 ? "+" : ""}${r.toFixed(2)}R`,
      }));
      // The position box draws the levels; the price axis keeps their labels.
      if (!t.noStop) priceLines.current.push(main.createPriceLine({ price: t.sl, color: t.sl === t.entry ? "#94a3b8" : DOWN, lineWidth: 1, lineStyle: LINE_DASHED, lineVisible: false, axisLabelVisible: true, title: "SL" }));
      if (t.tp != null) priceLines.current.push(main.createPriceLine({ price: t.tp, color: UP, lineWidth: 1, lineStyle: LINE_DASHED, lineVisible: false, axisLabelVisible: true, title: "TP" }));
    }
    for (const d of drawings) {
      if (d.type === "hline" && shownOn(d, step) && !hidden) priceLines.current.push(main.createPriceLine({ price: d.a.p, color: d.color, lineWidth: 1, lineVisible: false, axisLabelVisible: true, title: "" }));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [trades, live.c, drawings, seriesVersion, hidden, step]);

  // Closed trades: arrows where they opened, a dot where they closed.
  useEffect(() => {
    const m = markersRef.current;
    if (!m) return;
    const marks: SeriesMarker<Time>[] = [];
    for (const t of showClosed ? trades : []) {
      if (t.exit == null || t.closeT == null || t.closeT > live.t) continue;
      const win = rMultiple(t, t.exit) > 0;
      marks.push({ time: utc(t.openT), position: t.side === "buy" ? "belowBar" : "aboveBar", shape: t.side === "buy" ? "arrowUp" : "arrowDown", color: t.side === "buy" ? "#2962ff" : DOWN });
      marks.push({ time: utc(t.closeT), position: "inBar", shape: "circle", color: win ? UP : DOWN });
    }
    marks.sort((a, b) => (a.time as number) - (b.time as number));
    m.setMarkers(marks);
  }, [trades, live.t, seriesVersion, showClosed]);

  // Bring a trade into view.
  const focusKey = focus?.key;
  const focusDone = useRef<string | null>(null);
  useEffect(() => {
    const chart = chartRef.current;
    if (!chart || !focus || !focusKey || focusDone.current === focusKey || times.length === 0) return;
    focusDone.current = focusKey;
    if (focus.range) {
      // A date-range button: from the range's start to the latest bar.
      const last = Math.min(ci, times.length - 1);
      const q0 = barPos(times, rangeStart(focus.range, times[last]), step);
      chart.timeScale().setVisibleLogicalRange({ from: Math.max(q0, -5), to: last + 5 } as never);
      return;
    }
    const p0 = barPos(times, focus.t0, step);
    const p1 = barPos(times, focus.t1, step);
    const span = Math.max(40, (p1 - p0) * 3);
    const c = (p0 + p1) / 2;
    chart.timeScale().setVisibleLogicalRange({ from: c - span / 2, to: c + span / 2 });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [focusKey, times, seriesVersion]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement)?.tagName;
      if (tag === "INPUT" || tag === "SELECT" || tag === "TEXTAREA") return;
      if (e.key === "Escape") { setDraft(null); setTool("cursor"); setSelected(null); setTradeSel(null); }
      if ((e.key === "Delete" || e.key === "Backspace") && selRef.current) {
        e.preventDefault();
        const id = selRef.current;
        setDrawings((ds) => ds.filter((d) => d.id !== id));
        setSelected(null);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [setDrawings]);
  const selRef = useRef<string | null>(null);
  selRef.current = selected;

  /** Undo / redo the last drawing change (Ctrl+Z / Ctrl+Y, or the chart menu). */
  const undo = () => {
    window.clearTimeout(snapTimer.current);
    if (pendingSnap.current) { hist.current = pushHistory(hist.current, pendingSnap.current); pendingSnap.current = null; }
    const r = undoHistory(hist.current, drawings);
    if (!r) return;
    hist.current = r.h;
    skipHist.current = true;
    setDrawings(r.value);
    setSelected(null);
  };
  const redo = () => {
    const r = redoHistory(hist.current, drawings);
    if (!r) return;
    hist.current = r.h;
    skipHist.current = true;
    setDrawings(r.value);
    setSelected(null);
  };
  const undoRef = useRef({ undo, redo });
  undoRef.current = { undo, redo };
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = (e.target as HTMLElement)?.tagName;
      if (t === "INPUT" || t === "SELECT" || t === "TEXTAREA" || !(e.ctrlKey || e.metaKey)) return;
      const k = e.key.toLowerCase();
      if (k === "z" && !e.shiftKey) { e.preventDefault(); undoRef.current.undo(); }
      else if (k === "y" || (k === "z" && e.shiftKey)) { e.preventDefault(); undoRef.current.redo(); }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  /** Back to the latest bars, the chosen bar spacing and prices fitted to the screen. */
  const resetView = () => {
    const c = chartRef.current;
    if (!c) return;
    c.priceScale("right").applyOptions({ autoScale: true });
    c.timeScale().applyOptions({ barSpacing: look.spacing, rightOffset: look.right });
    c.timeScale().scrollToRealTime();
    setActiveRange(null);
  };

  /** A PNG of the chart with its drawings and a title line, downloaded to the device. */
  const [shotMsg, setShotMsg] = useState<string | null>(null);
  const screenshot = async () => {
    const c = chartRef.current;
    const host = hostRef.current;
    if (!c || !host) return;
    try {
      const base = c.takeScreenshot(true, false);
      const k = base.width / Math.max(1, host.clientWidth);
      const head = Math.round(30 * k);
      const cv = document.createElement("canvas");
      cv.width = base.width;
      cv.height = base.height + head;
      const ctx = cv.getContext("2d")!;
      const themeBg = dark ? "#131722" : "#ffffff";
      if (look.bgMode === "gradient" && look.bg) {
        const g = ctx.createLinearGradient(0, 0, 0, cv.height);
        g.addColorStop(0, look.bg);
        g.addColorStop(1, look.bg2 ?? look.bg);
        ctx.fillStyle = g;
      } else ctx.fillStyle = look.bgMode === "solid" && look.bg ? look.bg : themeBg;
      ctx.fillRect(0, 0, cv.width, cv.height);
      ctx.drawImage(base, 0, head);
      // The drawings layer (SVG), with its styles copied inline so it renders on its own.
      const svg = svgRef.current;
      if (svg) {
        const clone = svg.cloneNode(true) as SVGSVGElement;
        const src = [svg, ...Array.from(svg.querySelectorAll("*"))];
        const dst = [clone, ...Array.from(clone.querySelectorAll("*"))];
        const props = ["fill", "fill-opacity", "stroke", "stroke-width", "stroke-dasharray", "stroke-opacity", "opacity", "font-size", "font-family", "font-weight", "display", "visibility"];
        src.forEach((el, i) => {
          const cs = getComputedStyle(el);
          const d = dst[i] as SVGElement;
          if (d) d.setAttribute("style", props.map((p) => `${p}:${cs.getPropertyValue(p)}`).join(";"));
        });
        clone.setAttribute("xmlns", "http://www.w3.org/2000/svg");
        const url = URL.createObjectURL(new Blob([new XMLSerializer().serializeToString(clone)], { type: "image/svg+xml" }));
        try {
          const img = new Image();
          await new Promise<void>((res, rej) => { img.onload = () => res(); img.onerror = () => rej(new Error("svg")); img.src = url; });
          ctx.drawImage(img, 0, head, svg.clientWidth * k, svg.clientHeight * k);
        } catch { /* drawings left out */ } finally { URL.revokeObjectURL(url); }
      }
      const textCol = look.text ?? (dark ? "#d1d4dc" : "#131722");
      ctx.fillStyle = textCol;
      ctx.font = `600 ${Math.round(13 * k)}px system-ui, sans-serif`;
      ctx.textBaseline = "middle";
      ctx.fillText(`${inst.id} · ${TF_LABEL[tf]} · ${when(live.t, tf, true, timeZone, h12)} · O ${fmt(live.o)} H ${fmt(live.h)} L ${fmt(live.l)} C ${fmt(live.c)}`, 10 * k, head / 2);
      ctx.textAlign = "right";
      ctx.globalAlpha = 0.6;
      ctx.fillText("PipLedger", cv.width - 10 * k, head / 2);
      const blob = await new Promise<Blob | null>((res) => cv.toBlob(res, "image/png"));
      if (!blob) throw new Error("png");
      const name = `PipLedger ${inst.id} ${TF_LABEL[tf]} ${new Date().toISOString().slice(0, 10)}.png`;
      const a = document.createElement("a");
      a.href = URL.createObjectURL(blob);
      a.download = name;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(a.href), 4000);
      setShotMsg(tr("Screenshot saved"));
    } catch {
      setShotMsg(tr("The screenshot could not be made."));
    }
    setTimeout(() => setShotMsg(null), 2500);
  };

  // Time left in the current bar, ticking every second, like TradingView's countdown.
  const [nowSec, setNowSec] = useState(() => Math.floor(Date.now() / 1000));
  useEffect(() => {
    if (!countdown) return;
    const id = setInterval(() => setNowSec(Math.floor(Date.now() / 1000)), 1000);
    return () => clearInterval(id);
  }, [countdown]);

  /* ── Coordinates for the drawing layer ─────────────────────────────── */

  void geoTick; // re-render when the chart moves
  const chart = chartRef.current;
  const main = mainRef.current;
  const w = pane.w;
  const h = pane.h;
  const OFF = -10_000;
  // The chart maps whole bar indexes only; positions between bars (a trade or event time) are interpolated.
  const xAt = (i: number) => (chart ? chart.timeScale().logicalToCoordinate(i as never) ?? OFF : OFF);
  const x = (pos: number) => {
    const i = Math.floor(pos);
    if (pos === i) return xAt(i);
    const a = xAt(i);
    const b = xAt(i + 1);
    return a === OFF || b === OFF ? OFF : a + (b - a) * (pos - i);
  };
  const y = (v: number) => (main ? main.priceToCoordinate(v) ?? OFF : OFF);
  const posAt = (X: number) => (chart ? (chart.timeScale().coordinateToLogical(X) as number | null) ?? 0 : 0);
  const priceAt = (Y: number) => (main ? (main.coordinateToPrice(Y) as number | null) ?? live.c : live.c);
  const xOf = (p: Pt) => x(barPos(times, p.t, step));
  /** Chart point under the pointer; with the magnet on, the price snaps to the bar's open, high, low or close. */
  const ptAt = (X: number, Y: number): Pt => {
    const pos = posAt(X);
    let p = priceAt(Y);
    const i = Math.round(pos);
    if (magnet && i >= 0 && i <= ci) {
      const k = candles[i];
      const best = [k.o, k.h, k.l, k.c].map((v) => ({ v, d: Math.abs(y(v) - Y) })).sort((a, b) => a.d - b.d)[0];
      if (best.d < 60) p = best.v;
    }
    return { t: barTime(times, pos, step), p };
  };
  const slot = Math.max(1, x(1) - x(0));
  const bars = Math.max(20, w / slot);

  const local = (e: ReactPointerEvent) => {
    const r = svgRef.current!.getBoundingClientRect();
    return { X: e.clientX - r.left, Y: e.clientY - r.top };
  };

  const finish = (d: Drawing) => {
    if (d.type === "magnifier" && d.b) {
      // Not a drawing: zoom the chart to the bars between the two points.
      const p0 = barPos(times, d.a.t, step), p1 = barPos(times, d.b.t, step);
      if (Math.abs(p1 - p0) >= 3) chartRef.current?.timeScale().setVisibleLogicalRange({ from: Math.min(p0, p1), to: Math.max(p0, p1) } as never);
      setDraft(null);
      setTool("cursor");
      return;
    }
    setDrawings((ds) => [...ds, withToolDefault(d, toolDefs)]);
    setDraft(null);
    if (stay) return; // keep drawing with the same tool
    setSelected(d.id);
    setTool("cursor");
  };
  const rayEnd = (xa: number, ya: number, xb: number, yb: number): [number, number] => {
    if (Math.abs(xb - xa) < 0.01) return [xa, yb >= ya ? h : 0];
    const edge = xb > xa ? w : 0;
    const k = (edge - xa) / (xb - xa);
    return [edge, ya + (yb - ya) * k];
  };
  const handlesOf = (d: Drawing): [HandleId, number, number][] => {
    const xa = xOf(d.a);
    const ya = y(d.a.p);
    if (d.type === "hline") return [["a", Math.min(Math.max(xa, 12), w - 12), ya]];
    if (d.type === "vline") return [["a", xa, h / 2]];
    if (isStroke(d.type)) return [];
    if (!d.b) return [["a", xa, ya]];
    const xb = xOf(d.b!);
    if (d.c) return [["a", xa, ya], ["b", xb, y(d.b.p)], ["c", xOf(d.c), y(d.c.p)]];
    if (BOX_TOOLS.has(d.type)) {
      // Eight handles: corners, and the middle of each side.
      const yb = y(d.b.p);
      return [["a", xa, ya], ["b", xb, yb], ["c1", xa, yb], ["c2", xb, ya], ["ea", xa, (ya + yb) / 2], ["eb", xb, (ya + yb) / 2], ["pa", (xa + xb) / 2, ya], ["pb", (xa + xb) / 2, yb]];
    }
    if (isPosition(d.type)) {
      const l = Math.min(xa, xb);
      return [["a", l, ya], ["b", Math.max(xb, xa, l + 24), ya], ["sl", l, y(d.sl!)], ["tp", l, y(d.tp!)]];
    }
    return [["a", xa, ya], ["b", xb, y(d.b!.p)]];
  };
  const newPosition = (type: "long" | "short", X: number, Y: number): Drawing => {
    const pos = Math.round(posAt(X));
    const p = rnd(priceAt(Y));
    const span = Math.abs(priceAt(0) - priceAt(h)) || live.c * 0.01;
    const risk = Math.max(1, Math.round((span * 0.08) / inst.pip)) * inst.pip;
    const dir = type === "long" ? 1 : -1;
    const width = Math.max(8, Math.round(bars * 0.15));
    return {
      id: newId(), type, color: type === "long" ? "#22c55e" : "#ef4444",
      a: { t: barTime(times, pos, step), p },
      b: { t: barTime(times, pos + width, step), p },
      sl: rnd(p - dir * risk),
      tp: rnd(p + dir * risk * 2),
    };
  };
  const editNote = async (d?: Drawing) => {
    const text = await askText(tr("Note text"), d?.text ?? "");
    if (text == null) return null;
    return text.trim().slice(0, 120);
  };
  const dragHandle = (xd: Drawing, which: HandleId, pt: Pt): Drawing => {
    if (!isPosition(xd.type)) return which === "a" || which === "b" || which === "c" ? { ...xd, [which]: pt } : BOX_TOOLS.has(xd.type) ? resizeBox(xd, which, pt) : xd;
    const long = xd.type === "long";
    const gap = inst.pip / 10;
    if (which === "b") return { ...xd, b: { t: pt.t, p: xd.a.p } };
    if (which === "a") {
      const p = rnd(long ? Math.min(Math.max(pt.p, xd.sl! + gap), xd.tp! - gap) : Math.min(Math.max(pt.p, xd.tp! + gap), xd.sl! - gap));
      return { ...xd, a: { t: pt.t, p }, b: { ...xd.b!, p } };
    }
    const below = long === (which === "sl");
    const v = rnd(below ? Math.min(pt.p, xd.a.p - gap) : Math.max(pt.p, xd.a.p + gap));
    return { ...xd, [which]: v };
  };

  // The layer only takes pointer events on drawings, handles and draggable levels (and
  // everywhere while a drawing tool is on); the rest goes to the chart for pan and zoom.
  const onDown = (e: ReactPointerEvent<SVGSVGElement>) => {
    if (e.button > 0) return;
    const { X, Y } = local(e);
    const pt = ptAt(X, Y);
    if (tool !== "cursor") {
      e.currentTarget.setPointerCapture(e.pointerId);
      setDragging(true);
      if (tool === "long" || tool === "short") { finish(newPosition(tool, X, Y)); return; }
      if (tool === "text") { drag.current = { kind: "note", x0: X, y0: Y }; return; }
      if (isStroke(tool)) {
        drag.current = { kind: "brush", pts: [pt], X, Y };
        setDraft({ id: newId(), type: tool, a: pt, b: pt, pts: [pt], color });
        return;
      }
      if (!twoPoint(tool)) { finish({ id: newId(), type: tool, a: pt, color: tool === "arrowup" ? "#089981" : tool === "arrowdown" ? "#f23645" : color }); return; }
      if (draft) {
        // Three-point tools: the second tap fixes b, the third c.
        if (threePoint(tool) && !draft.c) setDraft({ ...draft, b: pt, c: pt });
        else finish(draft.c ? { ...draft, c: pt } : { ...draft, b: pt });
        return;
      }
      setDraft({ id: newId(), type: tool, a: pt, b: pt, color });
      drag.current = { kind: "draft", x0: X, y0: Y };
      return;
    }
    const el = pickHit(e.currentTarget, e.clientX, e.clientY, X, Y) ?? (e.target as Element).closest("[data-hit]");
    if (!el) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    setDragging(true);
    const kind = el.getAttribute("data-hit");
    const id = el.getAttribute("data-id") ?? "";
    const which = el.getAttribute("data-which") ?? "";
    if (kind === "tradebtn") {
      const t = open.find((q) => q.id === id);
      const act = el.getAttribute("data-act");
      if (!t || !tradeActions) return;
      const long = t.side === "buy";
      const dir = long ? 1 : -1;
      const round = (v: number) => +v.toFixed(inst.digits);
      if (act === "close") {
        if (closeArm === id) { setCloseArm(null); tradeActions.close(id); }
        else { setCloseArm(id); setTimeout(() => setCloseArm((c) => (c === id ? null : c)), 3000); }
      } else if (act === "addtp") {
        const d = t.noStop ? t.entry * 0.004 : Math.abs(t.entry - t.sl) * 2;
        tradeActions.setLevel(id, "tp", round(t.entry + dir * d));
      } else if (act === "addsl") {
        const d = t.tp != null ? Math.abs(t.tp - t.entry) / 2 : t.entry * 0.004;
        tradeActions.setLevel(id, "sl", round(t.entry - dir * d));
      } else if (act === "rmtp") tradeActions.setLevel(id, "tp", null);
      else if (act === "rmsl") tradeActions.setLevel(id, "sl", null);
      return;
    }
    if (kind === "level") {
      // Several positions can share a stop or target line: move the selected one's if it is there.
      const here = hitsAt(e.clientX, e.clientY, "level");
      const mine = here.find((h) => h.id === tradeSel) ?? here[0] ?? { id, which };
      drag.current = { kind: "level", id: mine.id, which: mine.which as Level };
      setTradeSel(mine.id);
      setSelected(null);
      return;
    }
    if (kind === "trade") {
      // Positions stacked on the same spot: each tap moves on to the next one.
      // In the order they were opened (not drawing order, which puts the selected one on top).
      const under = new Set(hitsAt(e.clientX, e.clientY, "trade").map((h) => h.id));
      const ids = open.map((t) => t.id).filter((tid) => under.has(tid)).reverse();
      setTradeSel((s) => {
        if (!s || !ids.includes(s)) return ids[0] ?? id;
        return ids.length > 1 ? ids[(ids.indexOf(s) + 1) % ids.length] : null;
      });
      setSelected(null);
      return;
    }
    if (kind === "handle") { if (!drawings.find((d) => d.id === id)?.locked) drag.current = { kind: "handle", id, which: which as HandleId }; return; }
    const hit = drawings.find((d) => d.id === id);
    if (hit) {
      setSelected(hit.id);
      if (!hit.locked) drag.current = { kind: "move", id: hit.id, pos0: posAt(X), p0: priceAt(Y), orig: hit };
    }
  };
  /**
   * What a tap means when shapes overlap: a handle, then a stop/target line, then an open trade, then lines and
   * the edges of shapes, then position tools, and only last the inside of a filled box (a supply/demand zone must not swallow the
   * positions and lines drawn on it). Locked drawings come last of all.
   */
  const pickHit = (svg: SVGSVGElement, cx: number, cy: number, X: number, Y: number): Element | null => {
    const seen = new Set<Element>();
    const hits = (document.elementsFromPoint?.(cx, cy) ?? [])
      .map((el) => el.closest?.("[data-hit]"))
      .filter((el): el is Element => !!el && svg.contains(el) && !seen.has(el) && !!seen.add(el));
    if (hits.length < 2) return hits[0] ?? null;
    const tol = compact ? 9 : 6;
    const rank = (el: Element): [number, number] => {
      const kind = el.getAttribute("data-hit");
      if (kind === "tradebtn") return [-1, 0];
      if (kind === "handle") return [0, 0];
      if (kind === "level") return [1, 0];
      if (kind === "trade") return [2, 0];
      const d = drawings.find((q) => q.id === el.getAttribute("data-id"));
      if (!d) return [9, 0];
      if (d.locked) return [8, 0];
      if (isPosition(d.type)) return [5, 0];
      if (d.b && (FILLABLE.has(d.type) || BOX_TOOLS.has(d.type))) {
        const xs = [xOf(d.a), xOf(d.b), ...(d.c ? [xOf(d.c)] : [])], ys = [y(d.a.p), y(d.b.p), ...(d.c ? [y(d.c.p)] : [])];
        const l = Math.min(...xs), r = Math.max(...xs), t = Math.min(...ys), b = Math.max(...ys);
        if (X > l + tol && X < r - tol && Y > t + tol && Y < b - tol) return [6, (r - l) * (b - t)]; // inside: smallest zone first
      }
      return [4, 0];
    };
    let best = hits[0];
    let br = rank(best);
    for (const el of hits.slice(1)) {
      const r = rank(el);
      if (r[0] < br[0] || (r[0] === br[0] && r[1] < br[1])) { best = el; br = r; }
    }
    return best;
  };
  /** Every trade or level under a point, top first (positions often overlap). */
  const hitsAt = (cx: number, cy: number, kind: "trade" | "level") =>
    (document.elementsFromPoint?.(cx, cy) ?? [])
      .filter((el) => el.getAttribute("data-hit") === kind)
      .map((el) => ({ id: el.getAttribute("data-id") ?? "", which: el.getAttribute("data-which") ?? "" }))
      .filter((h) => h.id);
  const onMove = (e: ReactPointerEvent<SVGSVGElement>) => {
    const { X, Y } = local(e);
    const d = drag.current;
    if (!d) {
      if (draft && e.pointerType === "mouse") setDraft(draft.c ? { ...draft, c: ptAt(X, Y) } : { ...draft, b: ptAt(X, Y) });
      return;
    }
    const pt = ptAt(X, Y);
    if (d.kind === "brush") {
      if (Math.hypot(X - d.X, Y - d.Y) < 3 || d.pts.length >= MAX_BRUSH_POINTS) return;
      d.pts.push(pt);
      d.X = X;
      d.Y = Y;
      const pts = [...d.pts];
      setDraft((dr) => (dr ? { ...dr, pts, b: pt } : dr));
      return;
    }
    if (d.kind === "draft") setDraft((dr) => (dr ? (dr.c ? { ...dr, c: pt } : { ...dr, b: pt }) : dr));
    else if (d.kind === "level") onLevel?.(d.id, d.which, pt.p);
    else if (d.kind === "handle") setDrawings((ds) => ds.map((q) => (q.id === d.id ? dragHandle(q, d.which, pt) : q)));
    else if (d.kind === "move") {
      const dPos = Math.round(posAt(X) - d.pos0);
      const dp = priceAt(Y) - d.p0;
      const o = d.orig;
      const pos = isPosition(o.type);
      const shift = (p: Pt): Pt => ({ t: barTime(times, barPos(times, p.t, step) + dPos, step), p: pos ? rnd(p.p + dp) : p.p + dp });
      setDrawings((ds) => ds.map((q) => (q.id === d.id ? {
        ...q, a: shift(o.a), ...(o.b ? { b: shift(o.b) } : {}), ...(o.c ? { c: shift(o.c) } : {}), ...(o.pts ? { pts: o.pts.map(shift) } : {}),
        ...(pos ? { sl: rnd(o.sl! + dp), tp: rnd(o.tp! + dp) } : {}),
      } : q)));
    }
  };
  const onUp = (e: ReactPointerEvent<SVGSVGElement>) => {
    const { X, Y } = local(e);
    const d = drag.current;
    if (d?.kind === "draft" && draft && !draft.c && Math.hypot(X - d.x0, Y - d.y0) > 8) {
      // Dragged out the first leg: done, or on to the third point.
      if (threePoint(draft.type)) setDraft({ ...draft, b: ptAt(X, Y), c: ptAt(X, Y) });
      else finish({ ...draft, b: ptAt(X, Y) });
    }
    if (d?.kind === "brush") {
      if (d.pts.length >= 2) finish({ ...(draft ?? { id: newId(), type: "brush", color }), a: d.pts[0], b: d.pts[d.pts.length - 1], pts: d.pts } as Drawing);
      else setDraft(null);
    }
    drag.current = null;
    setDragging(false);
    if (d?.kind === "note") {
      const a = ptAt(d.x0, d.y0);
      setTimeout(async () => {
        const text = await editNote();
        if (text) finish({ id: newId(), type: "text", a, text, color });
        else setTool("cursor");
      }, 0);
    }
  };

  /** A date-range button: the live page changes the timeframe and loads the span; elsewhere it frames the loaded bars. */
  const pickRange = (r: RangeId) => {
    setActiveRange(r);
    if (onRange) { onRange(r); if (rangeTf(r) !== tf) return; }
    const c = chartRef.current;
    if (!c || !times.length) return;
    const last = Math.min(ci, times.length - 1);
    const q0 = barPos(times, rangeStart(r, times[last]), step);
    c.timeScale().setVisibleLogicalRange({ from: Math.max(q0, -5), to: last + 5 } as never);
    c.priceScale("right").applyOptions({ autoScale: true });
  };
  /** Go to a date: centre it (never past the replay's current bar); the live page loads older bars first. */
  const goToDate = () => {
    const t = fromZonedInput(dateVal, tzProp);
    setDateOpen(false);
    if (t == null || !times.length) return;
    const last = Math.min(ci, times.length - 1);
    if (onGoTo && t < times[0]) { onGoTo(t); return; }
    const p = barPos(times, Math.min(t, times[last]), step);
    const r = chartRef.current?.timeScale().getVisibleLogicalRange();
    const span = r ? Math.max(30, r.to - r.from) : 80;
    chartRef.current?.timeScale().setVisibleLogicalRange({ from: p - span / 2, to: p + span / 2 } as never);
    setActiveRange(null);
  };
  const zoom = (f: number) => {
    const ts = chartRef.current?.timeScale();
    const r = ts?.getVisibleLogicalRange();
    if (!ts || !r) return;
    const span = (r.to - r.from) * f;
    ts.setVisibleLogicalRange({ from: r.to - span, to: r.to });
  };
  const sel = drawings.find((d) => d.id === selected);
  const legendBar = hoverIdx != null && hoverIdx >= 0 && hoverIdx <= ci ? candles[hoverIdx] : live;
  const prev = candles[Math.max(0, ci - 1)];
  const chg = live.c - prev.c;
  const legIdx = Math.min(ci, Math.max(0, hoverIdx ?? ci));
  const startPos = barPos(times, startT, step);
  const scrolledBack = (() => {
    const r = chart?.timeScale().getVisibleLogicalRange();
    return r ? r.to < ci - 1 : false;
  })();

  // Economic events on the time axis: a line and a currency badge; several at one time stack up.
  const evMarks = (() => {
    if (!events?.length || !w || !look.events) return [];
    const out: { e: ChartEvent; X: number; stack: number }[] = [];
    for (const e of events) {
      if (e.impact === "high" ? !look.evHigh : e.impact === "medium" ? !look.evMed : !look.evLow) continue;
      const X = x(barPos(times, e.t, step));
      if (X < 4 || X > w - 4) continue;
      // Badges sit on the bottom edge, lifted above the zoom buttons at the right.
      const stack = out.filter((o) => Math.abs(o.X - X) < 30).length + (X > w - 170 ? 2.5 : 0);
      if (stack < 5) out.push({ e, X, stack });
    }
    return out;
  })();
  const evOpen = evMarks.find((m) => m.e.id === evSel);

  /* ── Drawings ─────────────────────────────────────────────────────── */

  /** A small filled label box, TradingView-style. */
  const tag = (cx: number, cy: number, lines: string[], bg: string, fg = "#fff", key?: string, fs = 11) => {
    const lh = fs + 3;
    const wTag = Math.max(...lines.map((l) => l.length)) * fs * 0.58 + 14;
    const hTag = lines.length * lh + 6;
    const lx = Math.min(Math.max(cx - wTag / 2, 2), Math.max(2, w - wTag - 2));
    return (
      <g key={key} pointerEvents="none">
        <rect x={lx} y={cy - hTag / 2} width={wTag} height={hTag} rx={4} fill={bg} />
        {lines.map((l, i) => <text key={i} x={lx + wTag / 2} y={cy - hTag / 2 + lh + i * lh} textAnchor="middle" className="pl-tvc-tagtext" fill={fg} style={{ fontSize: fs }}>{l}</text>)}
      </g>
    );
  };
  /** Money a position risks: its own $, else its % of the account, else the session's risk. */
  const amountOf = (d: Drawing): number | null =>
    d.risk ?? (d.riskPct && (d.acct ?? accountSize) ? Math.round(((d.acct ?? accountSize)! * d.riskPct) / 100 * 100) / 100 : null) ?? riskAmount ?? null;
  const barsBetween = (a: Pt, b: Pt) => Math.round(barPos(times, b.t, step) - barPos(times, a.t, step));
  const spanText = (n: number) => {
    const sec = Math.abs(n) * step;
    const dd = Math.floor(sec / 86400);
    const hh = Math.floor((sec % 86400) / 3600);
    const mm = Math.floor((sec % 3600) / 60);
    return [dd ? `${dd}d` : "", hh ? `${hh}h` : "", !dd && mm ? `${mm}m` : ""].filter(Boolean).join(" ") || "0m";
  };
  const money2 = (v: number) => `${v < 0 ? "-" : ""}${Math.abs(v).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

  /**
   * What a long/short position drawing did once the replay passed it: from its entry bar
   * to its right edge (or now), did price reach the target or the stop first?
   */
  const outcome = (d: Drawing) => {
    const long = d.type === "long";
    const i0 = Math.max(0, Math.ceil(barPos(times, d.a.t, step)));
    const i1 = Math.min(ci, Math.floor(barPos(times, d.b!.t, step)));
    if (i0 > ci) return null;
    for (let i = i0; i <= i1; i++) {
      const k = candles[i];
      const hitSl = long ? k.l <= d.sl! : k.h >= d.sl!;
      const hitTp = long ? k.h >= d.tp! : k.l <= d.tp!;
      if (hitSl) return { closed: true, win: false, i, price: d.sl! }; // a bar touching both counts as the stop
      if (hitTp) return { closed: true, win: true, i, price: d.tp! };
    }
    const last = candles[Math.max(i0, i1)];
    return { closed: false, win: long ? last.c >= d.a.p : last.c <= d.a.p, i: Math.max(i0, i1), price: last.c };
  };

  const hitAttrs = (d: Drawing, ghost: boolean) => (ghost || locked ? {} : { "data-hit": "drawing", "data-id": d.id });
  const renderDrawing = (d: Drawing, ghost = false) => {
    const isSel = !ghost && d.id === selected;
    const xa = xOf(d.a);
    const ya = y(d.a.p);
    const xb = d.b ? xOf(d.b) : xa;
    const yb = d.b ? y(d.b.p) : ya;
    const lw = d.width ?? 1.6;
    const common = { stroke: d.color, strokeWidth: isSel ? lw + 0.6 : lw, strokeDasharray: dashArray(d.dash, lw), fill: "none" };
    // The drawing's own look (settings dialog / edit bar) over the tool's usual one.
    const st = d.ds ?? {};
    const fillC = st.fill ?? d.color;
    const fo = (def: number) => (st.noFill ? 0 : st.fillOp ?? def);
    const txtC = st.txt ?? d.color;
    const showLabels = st.labels !== false;
    const ext = (x1: number, y1: number, x2: number, y2: number): [number, number, number, number] => {
      const s0 = st.extL ? rayEnd(x2, y2, x1, y1) : [x1, y1];
      const e0 = st.extR ? rayEnd(x1, y1, x2, y2) : [x2, y2];
      return [s0[0], s0[1], e0[0], e0[1]];
    };
    const hitLine = (x1: number, y1: number, x2: number, y2: number) => <line x1={x1} y1={y1} x2={x2} y2={y2} className="pl-tvc-hitline" {...hitAttrs(d, ghost)} />;
    let body: ReactNode = null;
    if (d.type === "hline") body = <>{hitLine(0, ya, w, ya)}<line x1={0} x2={w} y1={ya} y2={ya} {...common} /></>;
    else if (d.type === "vline") body = <>{hitLine(xa, 0, xa, h)}<line x1={xa} x2={xa} y1={0} y2={h} {...common} /></>;
    else if (d.type === "trend") { const [p1, q1, p2, q2] = ext(xa, ya, xb, yb); body = <>{hitLine(p1, q1, p2, q2)}<line x1={p1} y1={q1} x2={p2} y2={q2} {...common} /></>; }
    else if (d.type === "ray") { const [ex, ey] = rayEnd(xa, ya, xb, yb); body = <>{hitLine(xa, ya, ex, ey)}<line x1={xa} y1={ya} x2={ex} y2={ey} {...common} /></>; }
    else if (d.type === "rect") body = <rect x={Math.min(xa, xb)} y={Math.min(ya, yb)} width={Math.abs(xb - xa)} height={Math.abs(yb - ya)} {...common} fill={fillC} fillOpacity={fo(0.12)} className="pl-tvc-hitfill" {...hitAttrs(d, ghost)} />;
    else if (d.type === "text") body = <text x={xa} y={ya} className="pl-rc-note pl-tvc-hitfill" fill={txtC} fontSize={(st.fs ?? 13) + (isSel ? 1 : 0)} fontWeight={st.bold ? 700 : undefined} fontStyle={st.italic ? "italic" : undefined} {...hitAttrs(d, ghost)}>{d.text}</text>;
    else if (d.type === "extended" && d.b) {
      const [ex1, ey1] = rayEnd(xb, yb, xa, ya);
      const [ex2, ey2] = rayEnd(xa, ya, xb, yb);
      body = <>{hitLine(ex1, ey1, ex2, ey2)}<line x1={ex1} y1={ey1} x2={ex2} y2={ey2} {...common} /></>;
    }
    else if (d.type === "hray") body = <>{hitLine(xa, ya, w, ya)}<line x1={xa} x2={w} y1={ya} y2={ya} {...common} /></>;
    else if (d.type === "cross") body = <>{hitLine(0, ya, w, ya)}{hitLine(xa, 0, xa, h)}<line x1={0} x2={w} y1={ya} y2={ya} {...common} /><line x1={xa} x2={xa} y1={0} y2={h} {...common} /></>;
    else if (d.type === "arrow" && d.b) body = <>{hitLine(xa, ya, xb, yb)}<line x1={xa} y1={ya} x2={xb} y2={yb} {...common} markerEnd="url(#pl-tvc-arrowhead)" style={{ color: d.color }} /></>;
    else if (d.type === "info" && d.b) {
      body = (
        <>
          {(() => { const [p1, q1, p2, q2] = ext(xa, ya, xb, yb); return <>{hitLine(p1, q1, p2, q2)}<line x1={p1} y1={q1} x2={p2} y2={q2} {...common} /></>; })()}
        </>
      );
    }
    else if (d.type === "channel" && d.b && d.c) {
      // The c point sets the parallel line's offset from the a→b line.
      const slope = (yb - ya) / ((xb - xa) || 1);
      const off = y(d.c.p) - (ya + slope * (xOf(d.c) - xa));
      const pts = `${xa},${ya} ${xb},${yb} ${xb},${yb + off} ${xa},${ya + off}`;
      body = (
        <>
          <polygon points={pts} fill={fillC} fillOpacity={fo(0.1)} stroke="none" className="pl-tvc-hitfill" {...hitAttrs(d, ghost)} />
          <line x1={xa} y1={ya} x2={xb} y2={yb} {...common} />
          <line x1={xa} y1={ya + off} x2={xb} y2={yb + off} {...common} />
          <line x1={xa} y1={ya + off / 2} x2={xb} y2={yb + off / 2} stroke={d.color} strokeWidth={1} strokeDasharray="4 4" opacity={0.7} />
        </>
      );
    }
    else if (d.type === "fibext" && d.b) {
      const c = d.c ?? d.b;
      const xc = xOf(c);
      const r = st.extR ? w : Math.max(xc + 60, xb + 60);
      const lvs = levelsOf(d);
      body = (
        <>
          <polyline points={`${xa},${ya} ${xb},${yb} ${xc},${y(c.p)}`} fill="none" stroke={d.color} strokeDasharray="3 4" strokeWidth={1} />
          {d.c && lvs.map((lv, i) => {
            const yy = y(fibExtPrice(d.a, d.b!, c, lv));
            const y2 = i + 1 < lvs.length ? y(fibExtPrice(d.a, d.b!, c, lvs[i + 1])) : yy;
            return (
              <g key={lv}>
                {i + 1 < lvs.length && <rect x={xc} width={r - xc} y={Math.min(yy, y2)} height={Math.abs(y2 - yy)} fill={fillC} fillOpacity={fo(0.1) * (i % 2 ? 0.5 : 1)} className="pl-tvc-hitfill" {...hitAttrs(d, ghost)} />}
                <line x1={xc} x2={r} y1={yy} y2={yy} stroke={d.color} strokeWidth={d.width ?? 1} strokeDasharray={dashArray(d.dash, d.width ?? 1)} />
                {showLabels && (() => { const lb = fibLabel(d.ds, lv, fmt(fibExtPrice(d.a, d.b!, c, lv)), xc, r, yy); return <text x={lb.x} y={lb.y} textAnchor={lb.anchor} className="pl-rc-fibtext" fill={txtC} fontSize={st.fs}>{lb.text}</text>; })()}
              </g>
            );
          })}
        </>
      );
    }
    else if (d.type === "ellipse" && d.b) body = <ellipse cx={(xa + xb) / 2} cy={(ya + yb) / 2} rx={Math.abs(xb - xa) / 2} ry={Math.abs(yb - ya) / 2} {...common} fill={fillC} fillOpacity={fo(0.12)} className="pl-tvc-hitfill" {...hitAttrs(d, ghost)} />;
    else if (d.type === "triangle" && d.b) {
      const c = d.c ?? d.b;
      body = <polygon points={`${xa},${ya} ${xb},${yb} ${xOf(c)},${y(c.p)}`} {...common} fill={fillC} fillOpacity={fo(0.12)} className="pl-tvc-hitfill" {...hitAttrs(d, ghost)} />;
    }
    else if (d.type === "brush" && d.pts) {
      const path = d.pts.map((q, i) => `${i ? "L" : "M"}${xOf(q).toFixed(1)},${y(q.p).toFixed(1)}`).join("");
      body = <><path d={path} className="pl-tvc-hitline" {...hitAttrs(d, ghost)} /><path d={path} {...common} strokeLinejoin="round" strokeLinecap="round" /></>;
    }
    else if (d.type === "pricelabel") {
      const label = fmt(d.a.p);
      const tw = label.length * 7 + 14;
      body = (
        <g className="pl-tvc-hitfill" {...hitAttrs(d, ghost)}>
          <path d={`M${xa},${ya} l8,-12 h${tw} v-20 h${-tw} z`} fill={d.color} transform={`translate(0,0)`} opacity={0.95} />
          <text x={xa + 8 + tw / 2} y={ya - 18} textAnchor="middle" className="pl-tvc-tagtext" fill="#fff">{label}</text>
        </g>
      );
    }
    else if (d.type === "arrowup" || d.type === "arrowdown") {
      const up = d.type === "arrowup";
      const sz = 11;
      const path = up
        ? `M${xa},${ya} l${sz},${sz + 2} h${-sz / 2} v${sz} h${-sz} v${-sz} h${-sz / 2} z`
        : `M${xa},${ya} l${sz},${-sz - 2} h${-sz / 2} v${-sz} h${-sz} v${sz} h${-sz / 2} z`;
      body = <path d={path} fill={d.color} stroke={d.color} strokeWidth={1} className="pl-tvc-hitfill" {...hitAttrs(d, ghost)} />;
    }
    else if ((d.type === "daterange" || d.type === "datepricerange") && d.b) {
      const l = Math.min(xa, xb);
      const r = Math.max(xa, xb);
      const t = d.type === "daterange" ? 0 : Math.min(ya, yb);
      const b = d.type === "daterange" ? h : Math.max(ya, yb);
      const n = barsBetween(d.a, d.b);
      const dp = d.b.p - d.a.p;
      const lines = d.type === "daterange"
        ? [`${Math.abs(n)} bars, ${spanText(n)}`]
        : [`${dp >= 0 ? "+" : "−"}${fmt(Math.abs(dp))} (${((dp / d.a.p) * 100).toFixed(2)}%) ${pips(dp)} pips`, `${Math.abs(n)} bars, ${spanText(n)}`];
      body = (
        <>
          <rect x={l} y={t} width={r - l} height={b - t} fill="#2962ff" fillOpacity={0.12} stroke="#2962ff" strokeWidth={1} className="pl-tvc-hitfill" {...hitAttrs(d, ghost)} />
          <line x1={xa} x2={xb} y1={(t + b) / 2} y2={(t + b) / 2} stroke="#2962ff" strokeWidth={1.4} markerEnd="url(#pl-tvc-arrowhead)" style={{ color: "#2962ff" }} />
          {d.type === "datepricerange" && <line x1={(l + r) / 2} x2={(l + r) / 2} y1={ya} y2={yb} stroke="#2962ff" strokeWidth={1.4} markerEnd="url(#pl-tvc-arrowhead)" style={{ color: "#2962ff" }} />}
          {tag((l + r) / 2, Math.min(h - 20, b + 22), lines, "#2962ff")}
        </>
      );
    }
    else if (d.type === "forecast" && d.b) {
      // Where price should get to, and by when; once the replay passes, whether it did.
      const ia = Math.round(barPos(times, d.a.t, step));
      const ib = Math.round(barPos(times, d.b.t, step));
      const res = ghost ? { state: "pending" as const } : forecastOutcome(candles, ci, ia, d.a.p, d.b.p, ib);
      const col = res.state === "success" ? UP : res.state === "failure" ? DOWN : d.color;
      const dp = d.b.p - d.a.p;
      const n = ib - ia;
      const lines = [
        `${dp >= 0 ? "+" : "−"}${fmt(Math.abs(dp))} (${((dp / d.a.p) * 100).toFixed(2)}%) · ${pips(dp)} pips`,
        `${Math.abs(n)} bars, ${spanText(n)}`,
        ...(res.state === "pending" ? [] : [tr(res.state === "success" ? "Target reached" : "Target missed")]),
      ];
      body = (
        <>
          {hitLine(xa, ya, xb, yb)}
          <line x1={xa} x2={xb} y1={yb} y2={yb} stroke={col} strokeWidth={1} strokeDasharray="3 3" opacity={0.6} />
          <line x1={xa} y1={ya} x2={xb} y2={yb} {...common} stroke={col} markerEnd="url(#pl-tvc-arrowhead)" style={{ color: col }} />
          <circle cx={xa} cy={ya} r={4} fill={col} />
          {"at" in res && res.at != null && <circle cx={x(res.at)} cy={yb} r={5} fill="none" stroke={col} strokeWidth={2} />}
          {tag(xb, yb + (yb >= ya ? 26 + lines.length * 6 : -26 - lines.length * 6), lines, hexA(col.startsWith("#") && col.length === 7 ? col : "#2962ff", 0.92))}
        </>
      );
    }
    else if (d.type === "barspattern" && d.b) {
      // A copy of the bars between a and b, placed at c (time and price), to see if history repeats.
      const p0 = Math.max(0, Math.min(ci, Math.round(barPos(times, Math.min(d.a.t, d.b.t), step))));
      const p1 = Math.max(0, Math.min(ci, Math.round(barPos(times, Math.max(d.a.t, d.b.t), step))));
      const src = candles.slice(p0, p1 + 1);
      const bw = Math.max(1, slot * 0.6);
      const srcLo = Math.min(...src.map((k) => k.l));
      const srcHi = Math.max(...src.map((k) => k.h));
      body = (
        <>
          <rect x={x(p0) - slot / 2} width={x(p1) - x(p0) + slot} y={y(srcHi)} height={Math.max(2, y(srcLo) - y(srcHi))} fill={d.color} fillOpacity={0.06} stroke={d.color} strokeDasharray="4 3" strokeWidth={1} className="pl-tvc-hitfill" {...hitAttrs(d, ghost)} />
          {d.c && src.length > 0 && (() => {
            const shift = Math.round(barPos(times, d.c.t, step)) - p0;
            const dp = d.c.p - src[0].o;
            const xs = x(p0 + shift) - slot / 2;
            return (
              <g opacity={0.75}>
                <rect x={xs} width={x(p1) - x(p0) + slot} y={y(srcHi + dp)} height={Math.max(2, y(srcLo + dp) - y(srcHi + dp))} fill="transparent" className="pl-tvc-hitfill" {...hitAttrs(d, ghost)} />
                {src.map((k, j) => {
                  const cx = x(p0 + shift + j);
                  const yo = y(k.o + dp);
                  const yc = y(k.c + dp);
                  return (
                    <g key={j} pointerEvents="none">
                      <line x1={cx} x2={cx} y1={y(k.h + dp)} y2={y(k.l + dp)} stroke={d.color} strokeWidth={1} />
                      <rect x={cx - bw / 2} width={bw} y={Math.min(yo, yc)} height={Math.max(1, Math.abs(yc - yo))} fill={k.c >= k.o ? "transparent" : d.color} stroke={d.color} strokeWidth={1} />
                    </g>
                  );
                })}
              </g>
            );
          })()}
        </>
      );
    }
    else if (d.type === "ghost" && d.pts) {
      // A sketched path turned into candles: one per bar, each opening at the last close.
      const path = d.pts.map((q) => ({ x: barPos(times, q.t, step), p: q.p }));
      const rs = candles.slice(Math.max(0, ci - 60), ci + 1).map((k) => k.h - k.l).filter((v) => v > 0).sort((u, v) => u - v);
      const wick = (rs[rs.length >> 1] ?? inst.pip * 5) * 0.25;
      const gc = ghostCandles(path, wick);
      const bw = Math.max(1, slot * 0.6);
      const line = d.pts.map((q, i) => `${i ? "L" : "M"}${xOf(q).toFixed(1)},${y(q.p).toFixed(1)}`).join("");
      body = (
        <>
          <path d={line} className="pl-tvc-hitline" {...hitAttrs(d, ghost)} />
          {(isSel || ghost || gc.length === 0) && <path d={line} stroke={d.color} strokeWidth={1} strokeDasharray="3 3" fill="none" opacity={0.6} />}
          <g opacity={0.6} pointerEvents="none">
            {gc.map((k) => {
              const cx = x(k.pos);
              const yo = y(k.o);
              const yc = y(k.c);
              const col = k.c >= k.o ? UP : DOWN;
              return (
                <g key={k.pos}>
                  <line x1={cx} x2={cx} y1={y(k.h)} y2={y(k.l)} stroke={col} strokeWidth={1} />
                  <rect x={cx - bw / 2} width={bw} y={Math.min(yo, yc)} height={Math.max(1, Math.abs(yc - yo))} fill={col} />
                </g>
              );
            })}
          </g>
        </>
      );
    }
    else if (d.type === "sector" && d.b) {
      // A wedge around a (the centre), from the arm through b round to the direction of c.
      const r = Math.hypot(xb - xa, yb - ya);
      const c = d.c ?? d.b;
      const ang = Math.atan2(y(c.p) - ya, xOf(c) - xa);
      const ex = xa + r * Math.cos(ang);
      const ey = ya + r * Math.sin(ang);
      const a0 = Math.atan2(yb - ya, xb - xa);
      let sweep = ang - a0;
      while (sweep <= -Math.PI) sweep += 2 * Math.PI;
      while (sweep > Math.PI) sweep -= 2 * Math.PI;
      const path = `M${xa},${ya} L${xb},${yb} A${r},${r} 0 0 ${sweep >= 0 ? 1 : 0} ${ex},${ey} Z`;
      body = <path d={path} {...common} fill={fillC} fillOpacity={fo(0.12)} className="pl-tvc-hitfill" {...hitAttrs(d, ghost)} />;
    }
    else if (d.type === "avwap") {
      // Anchored VWAP: from the anchor bar to the current one.
      const i0 = Math.max(0, Math.min(ci, Math.round(barPos(times, d.a.t, step))));
      const vw = anchoredVwap(candles, i0, ci);
      const line = vw.map((v, j) => `${j ? "L" : "M"}${x(i0 + j).toFixed(1)},${y(v).toFixed(1)}`).join("");
      const lastV = vw[vw.length - 1];
      body = (
        <>
          <path d={line} className="pl-tvc-hitline" {...hitAttrs(d, ghost)} />
          <path d={line} {...common} strokeLinejoin="round" />
          <path d={`M${x(i0)},${y(candles[i0].l) + 6} l-5,9 h10 z`} fill={d.color} />
          {lastV != null && (isSel || ghost || vw.length > 1) && tag(Math.min(w - 50, x(i0 + vw.length - 1) + 40), y(lastV), [`VWAP ${fmt(lastV)}`], hexA(d.color.length === 7 ? d.color : "#2962ff", 0.9))}
        </>
      );
    }
    else if ((d.type === "vprofile" && d.b) || d.type === "avprofile") {
      // Volume (or, without volume, time) at each price for a stretch of bars: the bars grow from
      // the left, the point of control (most traded price) in red, the value area (70%) stronger.
      const ta = d.type === "avprofile" ? d.a.t : Math.min(d.a.t, d.b!.t);
      const tb = d.type === "avprofile" ? times[ci] : Math.max(d.a.t, d.b!.t);
      const i0 = Math.max(0, Math.min(ci, Math.round(barPos(times, ta, step))));
      const i1 = Math.max(0, Math.min(ci, Math.round(barPos(times, tb, step))));
      const prof = volumeProfile(candles, i0, i1, 24);
      if (prof) {
        const left = x(i0) - slot / 2;
        const right = Math.max(left + 40, x(i1) + slot / 2);
        const wMax = (right - left) * 0.7;
        const top = Math.max(...prof.rows.map((q) => q.up + q.down)) || 1;
        const yTop = y(prof.rows[prof.rows.length - 1].hi);
        const yBot = y(prof.rows[0].lo);
        const poc = prof.rows[prof.poc];
        const pocY = y((poc.lo + poc.hi) / 2);
        body = (
          <>
            <rect x={left} width={right - left} y={yTop} height={Math.max(2, yBot - yTop)} fill={d.color} fillOpacity={0.05} stroke={d.color} strokeOpacity={0.5} strokeWidth={1} className="pl-tvc-hitfill" {...hitAttrs(d, ghost)} />
            <g pointerEvents="none">
              {prof.rows.map((q, r) => {
                const y1 = y(q.hi);
                const hh = Math.max(1, y(q.lo) - y1 - 1);
                const inVa = r >= prof.vaLo && r <= prof.vaHi;
                const wu = (q.up / top) * wMax;
                const wd = (q.down / top) * wMax;
                return (
                  <g key={r}>
                    <rect x={left} width={wu} y={y1} height={hh} fill="#38bdf8" fillOpacity={inVa ? 0.55 : 0.25} />
                    <rect x={left + wu} width={wd} y={y1} height={hh} fill="#fbbf24" fillOpacity={inVa ? 0.55 : 0.25} />
                  </g>
                );
              })}
              <line x1={left} x2={right} y1={pocY} y2={pocY} stroke={DOWN} strokeWidth={1.5} />
              <line x1={left} x2={right} y1={y(prof.rows[prof.vaHi].hi)} y2={y(prof.rows[prof.vaHi].hi)} stroke={d.color} strokeDasharray="4 3" strokeWidth={1} opacity={0.7} />
              <line x1={left} x2={right} y1={y(prof.rows[prof.vaLo].lo)} y2={y(prof.rows[prof.vaLo].lo)} stroke={d.color} strokeDasharray="4 3" strokeWidth={1} opacity={0.7} />
            </g>
            {(isSel || ghost) && tag((left + right) / 2, Math.max(14, yTop - 16), [`POC ${fmt((poc.lo + poc.hi) / 2)}${prof.volume ? "" : ` · ${tr("time at price (no volume)")}`}`], "rgba(30,34,45,0.92)")}
          </>
        );
      }
    }
    else if (d.type === "measure" && d.b) {
      const up = d.b.p >= d.a.p;
      const l = Math.min(xa, xb);
      const r = Math.max(xa, xb);
      const t = Math.min(ya, yb);
      const b = Math.max(ya, yb);
      const mx = (l + r) / 2;
      const my = (t + b) / 2;
      const n = Math.round(barPos(times, d.b.t, step) - barPos(times, d.a.t, step));
      const dp = d.b.p - d.a.p;
      const label = `${dp >= 0 ? "+" : "−"}${fmt(Math.abs(dp))} (${dp >= 0 ? "+" : "−"}${Math.abs((dp / d.a.p) * 100).toFixed(2)}%)`;
      const sub = tr(`${pips(dp)} pips · ${Math.abs(n)} bars`);
      const ly = up ? t - 34 : b + 6;
      const lx = Math.min(Math.max(mx, 70), w - 70);
      body = (
        <g className={`pl-rc-measure ${up ? "is-up" : "is-down"}`}>
          <rect x={l} y={t} width={r - l} height={b - t} className="pl-rc-measure-box pl-tvc-hitfill" {...hitAttrs(d, ghost)} />
          <line x1={mx} x2={mx} y1={ya} y2={yb} markerEnd="url(#pl-tvc-arrow)" />
          <line x1={xa} x2={xb} y1={my} y2={my} markerEnd="url(#pl-tvc-arrow)" />
          <g transform={`translate(${lx},${Math.max(2, Math.min(h - 30, ly))})`}>
            <rect x={-68} width={136} height={28} rx={6} className="pl-rc-measure-tag" />
            <text y={11} textAnchor="middle" className="pl-rc-measure-a">{label}</text>
            <text y={23} textAnchor="middle" className="pl-rc-measure-b">{sub}</text>
          </g>
        </g>
      );
    } else if (isPosition(d.type) && d.b) {
      // TradingView's long/short position: target and stop zones, their prices, pips, % and
      // amount, and once the replay has run past it, what happened.
      const long = d.type === "long";
      const l = Math.min(xa, xb);
      const r = Math.max(xa, xb, l + 24);
      const ys = y(d.sl!);
      const yt = y(d.tp!);
      const risk = Math.abs(d.a.p - d.sl!);
      const reward = Math.abs(d.tp! - d.a.p);
      const rr = reward / (risk || 1);
      const pct = (v: number) => `${((Math.abs(v - d.a.p) / d.a.p) * 100).toFixed(2)}%`;
      const amount = amountOf(d);
      const st = posStyle(d.ps, posDefault);
      const perLotPip = pipValueUsd(inst.id, 1, d.a.p);
      const qty = amount && perLotPip ? Math.floor((amount / ((risk / inst.pip) * perLotPip)) * 100) / 100 : null;
      const res = ghost ? null : outcome(d);
      const cx = (l + r) / 2;
      const tpLines = [st.compact ? `TP ${fmt(d.tp!)} (${pips(reward)})${amount ? ` · ${money2(amount * rr)}` : ""}` : `Target: ${fmt(d.tp!)} (${pips(reward)}) ${pct(d.tp!)}${amount ? `, Amount: ${money2(amount * rr)}` : ""}`];
      const slLines = [st.compact ? `SL ${fmt(d.sl!)} (${pips(risk)})${amount ? ` · ${money2(amount)}` : ""}` : `Stop: ${fmt(d.sl!)} (${pips(risk)}) ${pct(d.sl!)}${amount ? `, Amount: ${money2(amount)}` : ""}`];
      const pnl = res && amount ? (res.closed ? (res.win ? amount * rr : -amount) : ((long ? res.price - d.a.p : d.a.p - res.price) / (risk || 1)) * amount) : null;
      const pnlText = res ? `${pnl != null ? money2(pnl) : `${(((long ? res.price - d.a.p : d.a.p - res.price) / (risk || 1))).toFixed(2)}R`}` : null;
      const midParts = st.compact
        ? [[st.pnl && pnlText ? `P&L ${pnlText}` : null, st.qty && qty != null ? `Qty ${qty}` : null, st.rr ? `R:R ${rr.toFixed(2)}` : null].filter(Boolean).join(" · ")].filter(Boolean)
        : ([
          st.pnl && res ? `${res.closed ? "Closed" : "Open"} P&L: ${pnlText}` : null,
          st.qty && qty != null ? `Qty: ${qty}` : null,
          st.rr ? `Risk/Reward Ratio: ${rr.toFixed(2)}` : null,
        ].filter(Boolean) as string[]);
      const rRes = res ? (res.closed ? (res.win ? rr : -1) : (long ? res.price - d.a.p : d.a.p - res.price) / (risk || 1)) : null;
      const midBg = hexA(rRes == null ? st.idle : rRes >= 0 ? st.win : st.loss, st.pop);
      const showTags = st.labels === "always" ? isSel || ghost || r - l > 70 : st.labels === "selected" ? isSel || ghost : isSel && ghost;
      const xe = res ? Math.min(r, x(res.i)) : l;
      const ye = res ? y(res.price) : ya;
      body = (
        <g className="pl-tvc-pos">
          <rect x={l} width={r - l} y={Math.min(yt, ya)} height={Math.abs(yt - ya)} fill={hexA(st.tp, st.op)} className="pl-tvc-hitfill" {...hitAttrs(d, ghost)} />
          <rect x={l} width={r - l} y={Math.min(ys, ya)} height={Math.abs(ys - ya)} fill={hexA(st.sl, st.op)} className="pl-tvc-hitfill" {...hitAttrs(d, ghost)} />
          {st.shade && res && xe > l && <rect x={l} width={xe - l} y={Math.min(ya, ye)} height={Math.abs(ye - ya)} fill={hexA(res.win ? st.tp : st.sl, Math.min(0.9, st.op + 0.15))} pointerEvents="none" />}
          {st.shade && res && xe > l && <line x1={l} y1={ya} x2={xe} y2={ye} stroke="#787b86" strokeWidth={1} strokeDasharray="4 3" pointerEvents="none" />}
          <line x1={l} x2={r} y1={ya} y2={ya} stroke={st.line} strokeWidth={st.lw} />
          {showTags && (
            <>
              {tag(cx, long ? yt - st.fs - 3 : yt + st.fs + 3, tpLines, hexA(st.tp, st.tagOp), st.txt, undefined, st.fs)}
              {tag(cx, long ? ys + st.fs + 3 : ys - st.fs - 3, slLines, hexA(st.sl, st.tagOp), st.txt, undefined, st.fs)}
              {midParts.length > 0 && tag(cx, ya, midParts, midBg, st.ptxt, undefined, st.pfs)}
            </>
          )}
        </g>
      );
    } else if (d.type === "fib" && d.b) {
      const l = st.extL ? 0 : Math.min(xa, xb);
      const r = st.extR ? w : Math.max(xa, xb, l + 40);
      const fibLv = levelsOf(d);
      body = (
        <>
          {fibLv.slice(0, -1).map((lv, i) => {
            const y1 = y(fibPrice(d.a, d.b!, lv));
            const y2 = y(fibPrice(d.a, d.b!, fibLv[i + 1]));
            return <rect key={lv} x={l} width={r - l} y={Math.min(y1, y2)} height={Math.abs(y2 - y1)} fill={fillC} fillOpacity={fo(0.1) * (i % 2 ? 0.5 : 1)} className="pl-tvc-hitfill" {...hitAttrs(d, ghost)} />;
          })}
          {fibLv.map((lv) => {
            const yy = y(fibPrice(d.a, d.b!, lv));
            return (
              <g key={lv}>
                <line x1={l} x2={r} y1={yy} y2={yy} stroke={d.color} strokeWidth={(d.width ?? 1) * (lv === 0.5 || lv === 0.618 ? 1.5 : 1)} strokeDasharray={dashArray(d.dash, d.width ?? 1)} />
                {showLabels && (() => { const lb = fibLabel(d.ds, lv, fmt(fibPrice(d.a, d.b!, lv)), l, r, yy); return <text x={lb.x} y={lb.y} textAnchor={lb.anchor} className="pl-rc-fibtext" fill={txtC} fontSize={st.fs}>{lb.text}</text>; })()}
              </g>
            );
          })}
          <line x1={xa} y1={ya} x2={xb} y2={yb} stroke={d.color} strokeDasharray="3 4" strokeWidth={1} />
        </>
      );
    }
    /* ── Angles, channels, pitchforks ── */
    else if (d.type === "trendangle" && d.b) {
      const [p1, q1, p2, q2] = ext(xa, ya, xb, yb);
      const ang = Math.atan2(ya - yb, xb - xa);
      const deg = (ang * 180) / Math.PI;
      const r = 34;
      const ex2 = xa + r * Math.cos(ang), ey2 = ya - r * Math.sin(ang);
      body = (
        <>
          {hitLine(p1, q1, p2, q2)}<line x1={p1} y1={q1} x2={p2} y2={q2} {...common} />
          <line x1={xa} y1={ya} x2={xa + r + 14} y2={ya} stroke={d.color} strokeWidth={1} strokeDasharray="3 3" opacity={0.8} />
          <path d={`M${xa + r},${ya} A${r},${r} 0 0 ${ang > 0 ? 0 : 1} ${ex2},${ey2}`} fill="none" stroke={d.color} strokeWidth={1} />
          {showLabels && <text x={xa + r + 6} y={ya + (ang > 0 ? -6 : 14)} className="pl-rc-fibtext" fill={txtC} fontSize={st.fs ?? 12}>{deg.toFixed(1)}°</text>}
        </>
      );
    }
    else if ((d.type === "disjoint" || d.type === "flatchannel") && d.b && d.c) {
      const xc = xOf(d.c), yc = y(d.c.p);
      // Disjoint: the second line starts at c and mirrors the first line's slope. Flat: a level line at c's price.
      const q1: [number, number] = d.type === "flatchannel" ? [xa, yc] : [xc, yc];
      const q2: [number, number] = d.type === "flatchannel" ? [xb, yc] : [xc + (xb - xa), yc - (yb - ya)];
      body = (
        <>
          <polygon points={`${xa},${ya} ${xb},${yb} ${q2[0]},${q2[1]} ${q1[0]},${q1[1]}`} fill={fillC} fillOpacity={fo(0.1)} stroke="none" className="pl-tvc-hitfill" {...hitAttrs(d, ghost)} />
          {hitLine(xa, ya, xb, yb)}{hitLine(q1[0], q1[1], q2[0], q2[1])}
          <line x1={xa} y1={ya} x2={xb} y2={yb} {...common} />
          <line x1={q1[0]} y1={q1[1]} x2={q2[0]} y2={q2[1]} {...common} />
        </>
      );
    }
    else if (d.type === "regression" && d.b) {
      // Least squares through the closes between the two points (only bars the chart has shown), ±2 standard deviations.
      let i0 = Math.round(barPos(times, d.a.t, step)), i1 = Math.round(barPos(times, d.b.t, step));
      if (i0 > i1) [i0, i1] = [i1, i0];
      i0 = Math.max(0, i0); i1 = Math.min(ci, i1);
      const fit = i1 - i0 >= 2 ? regression(candles.slice(i0, i1 + 1).map((k) => k.c)) : null;
      if (fit) {
        const n = i1 - i0;
        const X0 = x(i0), X1 = x(i1);
        const v0 = fit.start, v1 = fit.start + fit.slope * n;
        const up = 2 * fit.dev;
        body = (
          <>
            <polygon points={`${X0},${y(v0 + up)} ${X1},${y(v1 + up)} ${X1},${y(v1 - up)} ${X0},${y(v0 - up)}`} fill={fillC} fillOpacity={fo(0.08)} stroke="none" className="pl-tvc-hitfill" {...hitAttrs(d, ghost)} />
            <line x1={X0} y1={y(v0)} x2={X1} y2={y(v1)} {...common} />
            <line x1={X0} y1={y(v0 + up)} x2={X1} y2={y(v1 + up)} stroke={d.color} strokeWidth={1} strokeDasharray="5 4" />
            <line x1={X0} y1={y(v0 - up)} x2={X1} y2={y(v1 - up)} stroke={d.color} strokeWidth={1} strokeDasharray="5 4" />
          </>
        );
      } else body = <>{hitLine(xa, ya, xb, yb)}<line x1={xa} y1={ya} x2={xb} y2={yb} {...common} strokeDasharray="3 4" /></>;
    }
    else if ((d.type === "pitchfork" || d.type === "schiff") && d.b && d.c) {
      const xc = xOf(d.c), yc = y(d.c.p);
      const mx = (xb + xc) / 2, my = (yb + yc) / 2;
      // Schiff: the handle starts halfway between a and b in price.
      const ox = xa, oy = d.type === "schiff" ? (ya + yb) / 2 : ya;
      const dx = mx - ox, dy = my - oy;
      const [ex, ey] = rayEnd(ox, oy, mx, my);
      const [bx2, by2] = rayEnd(xb, yb, xb + dx, yb + dy);
      const [cx2, cy2] = rayEnd(xc, yc, xc + dx, yc + dy);
      body = (
        <>
          <polygon points={`${xb},${yb} ${bx2},${by2} ${cx2},${cy2} ${xc},${yc}`} fill={fillC} fillOpacity={fo(0.08)} stroke="none" className="pl-tvc-hitfill" {...hitAttrs(d, ghost)} />
          {hitLine(ox, oy, ex, ey)}
          <line x1={ox} y1={oy} x2={ex} y2={ey} {...common} />
          <line x1={xb} y1={yb} x2={bx2} y2={by2} {...common} />
          <line x1={xc} y1={yc} x2={cx2} y2={cy2} {...common} />
          <line x1={xb} y1={yb} x2={xc} y2={yc} stroke={d.color} strokeWidth={1} strokeDasharray="3 3" />
          {d.type === "schiff" && <line x1={xa} y1={ya} x2={ox} y2={oy} stroke={d.color} strokeWidth={1} strokeDasharray="2 3" />}
        </>
      );
    }
    /* ── Fibonacci ── */
    else if (d.type === "fibchannel" && d.b && d.c) {
      const slope = (yb - ya) / ((xb - xa) || 1);
      const off = y(d.c.p) - (ya + slope * (xOf(d.c) - xa));
      const lvs = levelsOf(d);
      const r = st.extR ? w : xb;
      const yr = ya + slope * (r - xa);
      body = (
        <>
          {lvs.slice(0, -1).map((lv, i) => (
            <polygon key={`f${lv}`} points={`${xa},${ya + off * lv} ${r},${yr + off * lv} ${r},${yr + off * lvs[i + 1]} ${xa},${ya + off * lvs[i + 1]}`} fill={fillC} fillOpacity={fo(0.08) * (i % 2 ? 0.5 : 1)} stroke="none" className="pl-tvc-hitfill" {...hitAttrs(d, ghost)} />
          ))}
          {lvs.map((lv) => (
            <g key={lv}>
              <line x1={xa} y1={ya + off * lv} x2={r} y2={yr + off * lv} stroke={d.color} strokeWidth={d.width ?? 1} strokeDasharray={dashArray(d.dash, d.width ?? 1)} />
              {showLabels && <text x={xa - 4} y={ya + off * lv + 4} textAnchor="end" className="pl-rc-fibtext" fill={txtC} fontSize={st.fs}>{lv}</text>}
            </g>
          ))}
        </>
      );
    }
    else if ((d.type === "fibtime" || d.type === "fibtrendtime" || d.type === "cyclelines") && d.b) {
      // Vertical lines in time: Fibonacci numbers of the a→b span (time zones), levels of it from c (trend-based), or every span (cycles).
      const na = barPos(times, d.a.t, step), nb = barPos(times, d.b.t, step);
      const span = nb - na;
      const from = d.type === "fibtrendtime" && d.c ? barPos(times, d.c.t, step) : na;
      const ks = d.type === "fibtime" ? FIB_TIME_SEQ : d.type === "fibtrendtime" ? levelsOf(d) : Array.from({ length: 80 }, (_, k) => k);
      if (d.type === "fibtrendtime" && !d.c) body = <>{hitLine(xa, ya, xb, yb)}<line x1={xa} y1={ya} x2={xb} y2={yb} {...common} strokeDasharray="3 4" /></>;
      else if (Math.abs(span) >= 0.5) {
        body = (
          <>
            {d.type === "fibtrendtime" && <polyline points={`${xa},${ya} ${xb},${yb} ${xOf(d.c!)},${y(d.c!.p)}`} fill="none" stroke={d.color} strokeDasharray="3 4" strokeWidth={1} />}
            {ks.map((k) => {
              const X = x(from + span * k);
              if (X < -2 || X > w + 2) return null;
              return (
                <g key={k}>
                  {hitLine(X, 0, X, h)}
                  <line x1={X} x2={X} y1={0} y2={h} {...common} />
                  {showLabels && d.type !== "cyclelines" && <text x={X + 4} y={14} className="pl-rc-fibtext" fill={txtC} fontSize={st.fs}>{k}</text>}
                </g>
              );
            })}
          </>
        );
      }
    }
    else if ((d.type === "fibfan" || d.type === "fibspeedfan" || d.type === "gannfan") && d.b) {
      // Rays from a: through b's time at levels of the a→b move (Fibonacci), thirds (speed fan), or Gann angles.
      const dx = xb - xa, dy = yb - ya;
      const rays: [number, number, string][] = d.type === "gannfan"
        ? GANN_FAN.map(([r, name]) => [xa + dx, ya + dy * r, name] as [number, number, string])
        : d.type === "fibspeedfan"
          ? [...[1 / 3, 2 / 3, 1].map((k) => [xb, ya + dy * k, k === 1 ? "1" : k < 0.5 ? "1/3" : "2/3"] as [number, number, string]), ...[1 / 3, 2 / 3].map((k) => [xa + dx * k, yb, k < 0.5 ? "1/3" : "2/3"] as [number, number, string])]
          : levelsOf(d).map((lv) => [xb, yb - dy * lv, String(lv)] as [number, number, string]);
      body = (
        <>
          {d.type === "fibspeedfan" && <rect x={Math.min(xa, xb)} y={Math.min(ya, yb)} width={Math.abs(dx)} height={Math.abs(dy)} fill="none" stroke={d.color} strokeWidth={0.8} strokeDasharray="2 3" opacity={0.7} />}
          {rays.map(([tx, ty, name], i) => {
            const [ex, ey] = rayEnd(xa, ya, tx, ty);
            return (
              <g key={i}>
                {hitLine(xa, ya, ex, ey)}
                <line x1={xa} y1={ya} x2={ex} y2={ey} stroke={d.color} strokeWidth={(d.width ?? 1) * (name === "1x1" || name === "0.618" ? 1.4 : 1)} strokeDasharray={dashArray(d.dash, d.width ?? 1)} />
                {showLabels && <text x={tx + 4} y={ty - 3} className="pl-rc-fibtext" fill={txtC} fontSize={st.fs}>{name}</text>}
              </g>
            );
          })}
        </>
      );
    }
    else if ((d.type === "fibcircles" || d.type === "fibarcs") && d.b) {
      const R = Math.hypot(xb - xa, yb - ya);
      const th = Math.atan2(yb - ya, xb - xa);
      const lvs = levelsOf(d);
      body = (
        <>
          {hitLine(xa, ya, xb, yb)}
          <line x1={xa} y1={ya} x2={xb} y2={yb} stroke={d.color} strokeWidth={1} strokeDasharray="3 4" />
          {lvs.map((lv) => {
            const r = R * lv;
            if (r < 1) return null;
            if (d.type === "fibcircles") return <g key={lv}><circle cx={xa} cy={ya} r={r} fill="none" stroke={d.color} strokeWidth={d.width ?? 1} />{showLabels && <text x={xa + r + 3} y={ya - 3} className="pl-rc-fibtext" fill={txtC} fontSize={st.fs}>{lv}</text>}</g>;
            // Speed resistance arcs: half circles around b, on the far side from a.
            const s0 = th - Math.PI / 2, s1 = th + Math.PI / 2;
            const p0 = [xb + r * Math.cos(s0), yb + r * Math.sin(s0)], p1 = [xb + r * Math.cos(s1), yb + r * Math.sin(s1)];
            return <g key={lv}><path d={`M${p0[0]},${p0[1]} A${r},${r} 0 0 1 ${p1[0]},${p1[1]}`} fill="none" stroke={d.color} strokeWidth={d.width ?? 1} />{showLabels && <text x={xb + r * Math.cos(th) + 3} y={yb + r * Math.sin(th) - 3} className="pl-rc-fibtext" fill={txtC} fontSize={st.fs}>{lv}</text>}</g>;
          })}
        </>
      );
    }
    else if (d.type === "fibwedge" && d.b && d.c) {
      const xc = xOf(d.c), yc = y(d.c.p);
      const R = Math.hypot(xb - xa, yb - ya);
      const t1 = Math.atan2(yb - ya, xb - xa), t2 = Math.atan2(yc - ya, xc - xa);
      const sweep = (((t2 - t1) % (2 * Math.PI)) + 2 * Math.PI) % (2 * Math.PI) < Math.PI ? 1 : 0;
      body = (
        <>
          {hitLine(xa, ya, xb, yb)}{hitLine(xa, ya, xa + R * Math.cos(t2), ya + R * Math.sin(t2))}
          <line x1={xa} y1={ya} x2={xb} y2={yb} {...common} />
          <line x1={xa} y1={ya} x2={xa + R * Math.cos(t2)} y2={ya + R * Math.sin(t2)} {...common} />
          {levelsOf(d).map((lv) => {
            const r = R * lv;
            if (r < 1) return null;
            return <g key={lv}><path d={`M${xa + r * Math.cos(t1)},${ya + r * Math.sin(t1)} A${r},${r} 0 0 ${sweep} ${xa + r * Math.cos(t2)},${ya + r * Math.sin(t2)}`} fill="none" stroke={d.color} strokeWidth={d.width ?? 1} />{showLabels && <text x={xa + r * Math.cos(t1) + 3} y={ya + r * Math.sin(t1) - 3} className="pl-rc-fibtext" fill={txtC} fontSize={st.fs}>{lv}</text>}</g>;
          })}
        </>
      );
    }
    else if (d.type === "fibspiral" && d.b) {
      // A golden spiral from b winding in toward a: the radius shrinks by φ every quarter turn.
      const R = Math.hypot(xb - xa, yb - ya);
      const t0 = Math.atan2(yb - ya, xb - xa);
      const phi = (1 + Math.sqrt(5)) / 2;
      const pts: string[] = [];
      for (let i = 0; i <= 240; i++) {
        const th = (i / 240) * 6 * Math.PI;
        const r = R * Math.pow(phi, (-2 * th) / Math.PI);
        if (r < 0.5) break;
        pts.push(`${xa + r * Math.cos(t0 + th)},${ya + r * Math.sin(t0 + th)}`);
      }
      body = <>{hitLine(xa, ya, xb, yb)}<line x1={xa} y1={ya} x2={xb} y2={yb} stroke={d.color} strokeWidth={1} strokeDasharray="3 4" /><polyline points={pts.join(" ")} {...common} /></>;
    }
    /* ── Gann ── */
    else if ((d.type === "gannbox" || d.type === "gannsquare") && d.b) {
      const l = Math.min(xa, xb), r = Math.max(xa, xb), tp = Math.min(ya, yb), bt = Math.max(ya, yb);
      const ww = r - l, hh = bt - tp;
      const lv = d.type === "gannbox" ? [0.25, 0.382, 0.5, 0.618, 0.75] : [1 / 3, 2 / 3];
      body = (
        <>
          <rect x={l} y={tp} width={ww} height={hh} {...common} fill={fillC} fillOpacity={fo(0.06)} className="pl-tvc-hitfill" {...hitAttrs(d, ghost)} />
          {lv.map((k) => (
            <g key={k} opacity={0.75}>
              <line x1={l + ww * k} x2={l + ww * k} y1={tp} y2={bt} stroke={d.color} strokeWidth={0.8} strokeDasharray="3 3" />
              <line x1={l} x2={r} y1={tp + hh * k} y2={tp + hh * k} stroke={d.color} strokeWidth={0.8} strokeDasharray="3 3" />
              {showLabels && d.type === "gannbox" && <text x={l + ww * k} y={bt + 12} textAnchor="middle" className="pl-rc-fibtext" fill={txtC} fontSize={st.fs ?? 10}>{+k.toFixed(3)}</text>}
            </g>
          ))}
          <line x1={l} y1={tp} x2={r} y2={bt} stroke={d.color} strokeWidth={1} />
          <line x1={l} y1={bt} x2={r} y2={tp} stroke={d.color} strokeWidth={1} />
          {d.type === "gannsquare" && [1 / 3, 2 / 3].flatMap((k) => [
            <line key={`a${k}`} x1={xa} y1={ya} x2={xb} y2={ya + (yb - ya) * k} stroke={d.color} strokeWidth={0.8} />,
            <line key={`b${k}`} x1={xa} y1={ya} x2={xa + (xb - xa) * k} y2={yb} stroke={d.color} strokeWidth={0.8} />,
          ])}
        </>
      );
    }
    /* ── Cycles ── */
    else if (d.type === "timecycles" && d.b) {
      const D = xb - xa;
      const ry = Math.max(8, Math.abs(yb - ya));
      const arcs: ReactNode[] = [];
      if (Math.abs(D) >= 3) {
        for (let k = 0, X = xa; k < 60 && (D > 0 ? X < w : X > 0); k++, X += D) {
          arcs.push(<path key={k} d={`M${X},${ya} A${Math.abs(D) / 2},${ry} 0 0 ${D > 0 ? 1 : 0} ${X + D},${ya}`} {...common} />);
        }
      }
      body = <>{hitLine(xa, ya, xb, ya)}{arcs}</>;
    }
    else if (d.type === "sineline" && d.b) {
      const half = xb - xa;
      if (Math.abs(half) >= 2) {
        const mid = (ya + yb) / 2, amp = (yb - ya) / 2;
        const pts: string[] = [];
        for (let X = 0; X <= w; X += 3) pts.push(`${X},${mid - amp * Math.cos((Math.PI * (X - xa)) / half)}`);
        body = <>{hitLine(xa, ya, xb, yb)}<polyline points={pts.join(" ")} {...common} /></>;
      }
    }
    /* ── Measuring ── */
    else if (d.type === "projection" && d.b && d.c) {
      const xc = xOf(d.c), yc = y(d.c.p);
      const move = d.b.p - d.a.p;
      const target = d.c.p + move;
      const yt = y(target);
      const x2 = xc + Math.max(30, Math.abs(xb - xa));
      const up = move >= 0;
      body = (
        <>
          <polyline points={`${xa},${ya} ${xb},${yb} ${xc},${yc}`} fill="none" stroke={d.color} strokeWidth={1} strokeDasharray="3 4" />
          <rect x={xc} y={Math.min(yc, yt)} width={x2 - xc} height={Math.abs(yt - yc)} fill={fillC} fillOpacity={fo(0.12)} stroke={up ? "#089981" : "#f23645"} strokeWidth={1} className="pl-tvc-hitfill" {...hitAttrs(d, ghost)} />
          <line x1={xc} y1={yt} x2={x2} y2={yt} stroke={up ? "#089981" : "#f23645"} strokeWidth={1.6} />
          {showLabels && tag((xc + x2) / 2, yt + (up ? -16 : 16), [`${fmt(target)} · ${up ? "+" : "−"}${pips(move)} pips (${((move / d.c.p) * 100).toFixed(2)}%)`], up ? "rgba(8,153,129,0.9)" : "rgba(242,54,69,0.9)")}
        </>
      );
    }
    else if (d.type === "magnifier" && d.b) body = <rect x={Math.min(xa, xb)} y={0} width={Math.abs(xb - xa)} height={h} fill="#38bdf8" fillOpacity={0.08} stroke="#38bdf8" strokeDasharray="4 3" />;
    // A three-point tool waiting for its third point: show the first leg.
    if (body == null && d.b && threePoint(d.type)) body = <>{hitLine(xa, ya, xb, yb)}<line x1={xa} y1={ya} x2={xb} y2={yb} {...common} strokeDasharray="3 4" /></>;
    // Line ends, middle point, price labels, stats and the drawing's own text (advanced-chart settings).
    const extra: ReactNode[] = [];
    if (d.b && LINE_TOOLS.has(d.type)) {
      const cap = (c: LineCap | undefined, x0: number, y0: number, x1: number, y1: number, key: string) => {
        if (!c || c === "none") return null;
        if (c === "circle") return <circle key={key} cx={x0} cy={y0} r={4} fill="none" stroke={d.color} strokeWidth={lw} />;
        const an = Math.atan2(y0 - y1, x0 - x1);
        const L = 10;
        return <path key={key} d={`M${x0 - L * Math.cos(an - 0.45)},${y0 - L * Math.sin(an - 0.45)} L${x0},${y0} L${x0 - L * Math.cos(an + 0.45)},${y0 - L * Math.sin(an + 0.45)}`} fill="none" stroke={d.color} strokeWidth={lw} strokeLinecap="round" strokeLinejoin="round" />;
      };
      extra.push(cap(st.capL, xa, ya, xb, yb, "capL"), cap(st.capR, xb, yb, xa, ya, "capR"));
      if (st.mid) extra.push(<circle key="mid" cx={(xa + xb) / 2} cy={(ya + yb) / 2} r={3.5} fill={d.color} />);
      if (st.plabels) extra.push(tag(xa, ya + (ya <= yb ? -14 : 14), [fmt(d.a.p)], d.color, "#fff", "pla", 10), tag(xb, yb + (yb < ya ? -14 : 14), [fmt(d.b.p)], d.color, "#fff", "plb", 10));
    }
    if (d.b && STATS_TOOLS.has(d.type)) {
      const keys = statsOf(d);
      if (keys.length && (!st.statsHover || isSel)) {
        const dp = d.b.p - d.a.p;
        const n = barsBetween(d.a, d.b);
        const has = (k: StatKey) => keys.includes(k);
        const price = [has("range") ? `${dp >= 0 ? "+" : "−"}${fmt(Math.abs(dp))}` : "", has("pips") ? `${pips(dp)} pips` : "", has("pct") ? `${((dp / d.a.p) * 100).toFixed(2)}%` : ""].filter(Boolean);
        const time = [has("bars") ? `${Math.abs(n)} ${tr("bars")}` : "", has("time") ? spanText(n) : "", has("dist") ? `${tr("distance")} ${Math.round(Math.hypot(xb - xa, yb - ya))}px` : ""].filter(Boolean);
        const angle = has("angle") ? `${Math.round((Math.atan2(ya - yb, xb - xa) * 180) / Math.PI)}°` : "";
        const lines = [price.join(" · "), [...time, angle].filter(Boolean).join(" · ")].filter(Boolean);
        const pos = st.statsPos ?? (d.type === "info" ? "right" : "center");
        const sx = pos === "left" ? xa : pos === "right" ? xb : (xa + xb) / 2;
        const sy = pos === "left" ? ya : pos === "right" ? yb : (ya + yb) / 2;
        const down = pos === "left" ? ya > yb : yb > ya;
        if (lines.length) extra.push(tag(sx, sy + (down ? 1 : -1) * (st.plabels && pos !== "center" ? 50 : 30), lines, "rgba(30,34,45,0.92)", "#fff", "stats"));
      }
    }
    if (d.text && d.type !== "text" && canHaveText(d.type)) {
      const fsz = st.fs ?? 13;
      const left = st.txtH === "left", right = st.txtH === "right";
      let tp: { x: number; y: number; anchor: "start" | "middle" | "end" };
      if (d.type === "hline" || d.type === "hray" || d.type === "cross" || d.type === "pricelabel") {
        tp = { x: left ? Math.max(8, d.type === "hray" ? xa + 8 : 8) : right ? w - 80 : w / 2, y: ya + (st.txtV === "below" ? fsz + 6 : -8), anchor: left ? "start" : right ? "end" : "middle" };
      } else if (d.type === "vline" || !d.b) {
        tp = { x: xa + 6, y: st.txtV === "below" ? h - 10 : st.txtV === "above" ? 16 : h / 2, anchor: "start" };
      } else if (LINE_TOOLS.has(d.type)) {
        const tx = left ? xa : right ? xb : (xa + xb) / 2, ty = left ? ya : right ? yb : (ya + yb) / 2;
        tp = { x: tx, y: ty + (st.txtV === "below" ? fsz + 6 : -8), anchor: left ? "start" : right ? "end" : "middle" };
      } else {
        const xs = [xa, xb, ...(d.c ? [xOf(d.c)] : [])], ys = [ya, yb, ...(d.c ? [y(d.c.p)] : [])];
        tp = boxTextAt({ l: Math.min(...xs), t: Math.min(...ys), r: Math.max(...xs), b: Math.max(...ys) }, st.txtV, st.txtH, fsz);
      }
      extra.push(<text key="txt" x={tp.x} y={tp.y} textAnchor={tp.anchor} fill={txtC} fontSize={fsz} fontWeight={st.bold ? 700 : undefined} fontStyle={st.italic ? "italic" : undefined} className="pl-tvc-dtext">{d.text}</text>);
    }
    const handles = handlesOf(d);
    return (
      <g key={d.id + (ghost ? "-draft" : "")} className={`pl-rc-drawing ${ghost ? "is-ghost" : ""}`}>
        {body}
        {extra}
        {(isSel || ghost) && handles.map(([which, hx, hy]) => (
          which === "ea" || which === "eb" || which === "pa" || which === "pb" ? (
            <rect key={which} x={hx - (compact ? 6.5 : 5)} y={hy - (compact ? 6.5 : 5)} width={compact ? 13 : 10} height={compact ? 13 : 10} rx={2} className="pl-rc-handle pl-tvc-hitfill" data-hit={ghost ? undefined : "handle"} data-id={d.id} data-which={which} stroke={d.color} />
          ) :
          <circle key={which} cx={hx} cy={hy} r={compact ? 7 : 5.5} className="pl-rc-handle pl-tvc-hitfill" data-hit={ghost ? undefined : "handle"} data-id={d.id} data-which={which}
            stroke={which === "sl" ? "#ef4444" : which === "tp" ? "#22c55e" : isPosition(d.type) ? "#94a3b8" : d.color} />
        ))}
      </g>
    );
  };

  /**
   * An open trade or pending order drawn exactly like TradingView's long/short position: from
   * where it opened to a little past the current bar, target and stop zones with their prices,
   * pips, % and amounts, the move so far shaded, and the open P&L in the middle.
   */
  const tradeBox = (t: BtTrade): [number, number] => {
    if (tLook.view === "lines") return [0, w];
    const xa = Math.max(0, x(barPos(times, t.openT, step)));
    const xNow = x(ci);
    return [xa, Math.min(w, Math.max(xNow + slot * 10, xa + 90))];
  };
  const renderTrade = (t: BtTrade) => {
    const [l, r] = tradeBox(t);
    if (r <= 0 || l >= w) return null;
    const long = t.side === "buy";
    const ya = y(t.entry);
    const ys = y(t.sl);
    const yt = t.tp != null ? y(t.tp) : null;
    const risk = Math.abs(t.entry - t.sl0) || inst.pip;
    const reward = t.tp != null ? Math.abs(t.tp - t.entry) : null;
    const rr = reward != null ? reward / risk : null;
    const pct = (v: number) => `${((Math.abs(v - t.entry) / t.entry) * 100).toFixed(2)}%`;
    const perLotPip = pipValueUsd(inst.id, 1, t.entry);
    // Journal trades on the live chart carry no risk amount: show pips and R instead of money.
    const money = t.risk > 0;
    const qty = money && perLotPip ? Math.floor((t.risk / ((risk / inst.pip) * perLotPip)) * 100) / 100 : null;
    const rNow = t.pending ? 0 : rMultiple(t, live.c);
    const pnl = rNow * t.risk;
    const cx = (l + r) / 2;
    const xNow = Math.min(r, x(ci));
    const yNow = y(live.c);
    const slMoney = ((long ? t.sl - t.entry : t.entry - t.sl) / risk) * t.risk;
    const st = posStyle(undefined, posDefault);
    const extra = [...(st.qty && qty != null ? [`Qty: ${qty}`] : []), ...(st.rr && rr != null ? [`Risk/Reward Ratio: ${rr.toFixed(2)}`] : [])];
    const editable = !!tradeActions?.editable(t.id);
    const isSel = editable && tradeSel === t.id;
    const pipsNow = `${(long ? live.c - t.entry : t.entry - live.c) >= 0 ? "+" : "-"}${pips(live.c - t.entry)} pips`;
    const extraLive = t.lots != null ? [...(st.qty ? [`${t.lots.toFixed(2)} lots`] : []), ...(st.rr && rr != null && !t.noStop ? [`R:R ${rr.toFixed(2)}`] : [])] : extra;
    const mid = t.pending
      ? [`${long ? "Buy" : "Sell"} ${t.pending} @ ${fmt(t.entry)}`, ...extraLive]
      : t.usd != null
        ? [...(st.pnl ? [`Open P&L: ${t.usd >= 0 ? "+" : ""}${money2(t.usd)} (${pipsNow})`] : []), ...extraLive]
        : [...(st.pnl ? [`Open P&L: ${money ? money2(pnl) : pipsNow} (${rNow >= 0 ? "+" : ""}${rNow.toFixed(2)}R)`] : []), ...extra];
    const lh = st.pfs + 3;
    const midW = Math.max(...mid.map((q) => q.length), 4) * st.pfs * 0.58 + 14;
    const midH = mid.length * lh + 6;
    const midUp = t.usd != null ? t.usd >= 0 : rNow >= 0;
    if (tLook.view === "lines") {
      // Position pills on the entry, stop and target lines (as on the big charting sites, in PipLedger's
      // colours): the side and size, the open P&L, buttons to add a missing stop or target, and ✕.
      const fs = Math.max(10, st.pfs);
      const ch = fs * 0.62;
      const PH = fs + 11;
      const segW = (txt: string, pad = 9) => txt.length * ch + pad * 2;
      const canEdit = editable && tool === "cursor" && !!tradeActions;
      const right = Math.max(120, w - 14);
      type Seg = { txt: string; bg: string; fg: string; act?: string; hit?: "trade" | "level"; which?: "sl" | "tp"; pad?: number; bold?: boolean };
      const pill = (key: string, yy: number, segs: Seg[], border: string, sel = false) => {
        const widths = segs.map((sg) => segW(sg.txt, sg.pad));
        const total = widths.reduce((a, b) => a + b, 0);
        const x0 = Math.max(4, right - total);
        let xx = x0;
        const top = yy - PH / 2;
        return (
          <g key={key} className="pl-tvc-pill">
            <rect x={x0} y={top} width={total} height={PH} rx={6} fill={hexA("#0b0f14", 0.92)} />
            {segs.map((sg, i) => {
              const sx = xx;
              xx += widths[i];
              return (
                <g key={i}>
                  {sg.bg !== "none" && <rect x={sx} y={top} width={widths[i]} height={PH} rx={i === 0 || i === segs.length - 1 ? 6 : 0} fill={sg.bg} />}
                  <text x={sx + widths[i] / 2} y={yy + fs * 0.36} textAnchor="middle" className="pl-tvc-pilltext" fill={sg.fg} style={{ fontSize: fs, fontWeight: sg.bold === false ? 500 : 700 }}>{sg.txt}</text>
                  {i > 0 && <line x1={sx} x2={sx} y1={top + 4} y2={top + PH - 4} stroke={hexA(border, 0.35)} strokeWidth={1} />}
                  {sg.act && canEdit && <rect x={sx} y={top} width={widths[i]} height={PH} fill="transparent" pointerEvents="all" data-hit="tradebtn" data-id={t.id} data-act={sg.act} style={{ cursor: "pointer" }}><title>{sg.act}</title></rect>}
                  {!sg.act && sg.hit === "level" && onLevel && tool === "cursor" && <rect x={sx} y={top} width={widths[i]} height={PH} fill="transparent" pointerEvents="all" data-hit="level" data-id={t.id} data-which={sg.which} style={{ cursor: "ns-resize" }} />}
                  {!sg.act && sg.hit === "trade" && canEdit && <rect x={sx} y={top} width={widths[i]} height={PH} fill="transparent" pointerEvents="all" data-hit="trade" data-id={t.id} style={{ cursor: "pointer" }} />}
                </g>
              );
            })}
            <rect x={x0 + 0.5} y={top + 0.5} width={total - 1} height={PH - 1} rx={6} fill="none" stroke={sel ? "#fff" : border} strokeWidth={sel ? 1.6 : 1.1} />
          </g>
        );
      };
      const sideCol = long ? "#38bdf8" : "#fb923c";
      const upCol = "#10b981", downCol = "#f43f5e";
      const lots = t.lots != null ? t.lots.toFixed(2).replace(/\.?0+$/, "") : qty != null ? String(qty) : null;
      const sideTxt = `${t.pending ? `${long ? "BUY" : "SELL"} ${t.pending.toUpperCase()}` : long ? "LONG" : "SHORT"}${tLook.lots && lots ? ` ${lots}` : ""}`;
      const pnlVal = t.usd != null ? t.usd : money ? pnl : null;
      const pctNow = ((long ? live.c - t.entry : t.entry - live.c) / t.entry) * 100;
      const pnlTxt = t.pending ? `@ ${fmt(t.entry)}`
        : pnlVal != null ? `${pnlVal >= 0 ? "+" : "-"}$${money2(Math.abs(pnlVal))} ${pctNow >= 0 ? "+" : ""}${pctNow.toFixed(2)}%`
        : `${pipsNow} ${rNow >= 0 ? "+" : ""}${rNow.toFixed(2)}R`;
      const entrySegs: Seg[] = [
        { txt: sideTxt, bg: "none", fg: sideCol, hit: "trade" },
        ...(tLook.pnl || t.pending ? [{ txt: pnlTxt, bg: t.pending ? hexA(st.idle, 0.9) : midUp ? upCol : downCol, fg: "#fff", hit: "trade" as const }] : []),
        ...(canEdit && t.tp == null ? [{ txt: "TP", bg: "none", fg: upCol, act: "addtp", pad: 7 }] : []),
        ...(canEdit && t.noStop ? [{ txt: "SL", bg: "none", fg: downCol, act: "addsl", pad: 7 }] : []),
        ...(canEdit ? [{ txt: closeArm === t.id ? "✓?" : "✕", bg: closeArm === t.id ? downCol : "none", fg: closeArm === t.id ? "#fff" : "#cbd5e1", act: "close", pad: 7 }] : []),
      ];
      const lvBody = (which: "sl" | "tp") => {
        const v = which === "tp" ? t.tp! : t.sl;
        const amt = which === "tp" ? (money && rr != null ? t.risk * rr : null) : money ? slMoney : null;
        return [
          tLook.amount && amt != null ? `${amt >= 0 ? "+" : "-"}$${money2(Math.abs(amt))}` : "",
          tLook.price ? fmt(v) : "",
          tLook.pips ? `${pips(Math.abs(v - t.entry))} pips` : "",
          tLook.pct ? pct(v) : "",
          which === "tp" && rr != null && !t.noStop ? `${rr.toFixed(1)}R` : "",
        ].filter(Boolean).join(" · ") || fmt(v);
      };
      const showLv = tLook.labels && st.labels !== "never" && (st.labels !== "selected" || isSel);
      const lvPill = (which: "sl" | "tp", yy: number) => {
        const col = which === "tp" ? upCol : t.sl === t.entry ? "#787b86" : downCol;
        const segs: Seg[] = [
          { txt: which === "tp" ? "TP" : "SL", bg: col, fg: "#fff", hit: "level", which, pad: 8 },
          { txt: lvBody(which), bg: "none", fg: col, hit: "level", which, bold: false },
          ...(canEdit && (which === "tp" || !tradeActions?.keepStop) ? [{ txt: "✕", bg: "none", fg: "#cbd5e1", act: which === "tp" ? "rmtp" : "rmsl", pad: 7 }] : []),
        ];
        return pill(`lv-${which}`, yy, segs, col);
      };
      return (
        <g key={t.id} className={`pl-tvc-pos is-trade is-lines ${t.pending ? "is-pending" : ""} ${isSel ? "is-sel" : ""}`} pointerEvents="none">
          {yt != null && <line x1={0} x2={w} y1={yt} y2={yt} stroke={upCol} strokeOpacity={0.75} strokeWidth={isSel ? 1.6 : 1.1} strokeDasharray="6 4" />}
          {!t.noStop && <line x1={0} x2={w} y1={ys} y2={ys} stroke={t.sl === t.entry ? "#787b86" : downCol} strokeOpacity={0.75} strokeWidth={isSel ? 1.6 : 1.1} strokeDasharray="6 4" />}
          <line x1={0} x2={w} y1={ya} y2={ya} stroke={midUp || t.pending ? upCol : downCol} strokeOpacity={0.8} strokeWidth={isSel ? 1.8 : 1.2} strokeDasharray={t.pending ? "5 4" : undefined} />
          {canEdit && <rect x={0} width={w} y={ya - 6} height={12} fill="transparent" pointerEvents="all" data-hit="trade" data-id={t.id} style={{ cursor: "pointer" }} />}
          {showLv && yt != null && lvPill("tp", yt)}
          {showLv && !t.noStop && lvPill("sl", ys)}
          {pill("entry", ya, entrySegs, t.pending ? st.idle : midUp ? upCol : downCol, isSel)}
        </g>
      );
    }
    return (
      <g key={t.id} className={`pl-tvc-pos is-trade ${t.pending ? "is-pending" : ""} ${isSel ? "is-sel" : ""}`} pointerEvents="none">
        {yt != null && <rect x={l} width={r - l} y={Math.min(yt, ya)} height={Math.abs(yt - ya)} fill={hexA(st.tp, st.op)} />}
        {!t.noStop && <rect x={l} width={r - l} y={Math.min(ys, ya)} height={Math.abs(ys - ya)} fill={hexA(st.sl, st.op)} />}
        {st.shade && !t.pending && xNow > l && <rect x={l} width={xNow - l} y={Math.min(ya, yNow)} height={Math.abs(yNow - ya)} fill={hexA(rNow >= 0 ? st.tp : st.sl, Math.min(0.9, st.op + 0.15))} />}
        {st.shade && !t.pending && xNow > l && <line x1={l} y1={ya} x2={xNow} y2={yNow} stroke="#787b86" strokeWidth={1} strokeDasharray="4 3" />}
        <line x1={l} x2={r} y1={ya} y2={ya} stroke={long ? "#2962ff" : "#f23645"} strokeWidth={1.2} strokeDasharray={t.pending ? "5 4" : undefined} />
        {st.labels !== "never" && yt != null && tag(cx, long ? yt - st.fs - 3 : yt + st.fs + 3, [`Target: ${fmt(t.tp!)} (${pips(reward!)}) ${pct(t.tp!)}${money ? `, Amount: ${money2(t.risk * rr!)}` : ""}`], hexA(st.tp, st.tagOp), st.txt, undefined, st.fs)}
        {st.labels !== "never" && !t.noStop && tag(cx, long ? ys + st.fs + 3 : ys - st.fs - 3, [`Stop: ${fmt(t.sl)} (${pips(Math.abs(t.entry - t.sl))}) ${pct(t.sl)}${money ? `, Amount: ${slMoney < 0 ? money2(-slMoney) : `+${money2(slMoney)}`}` : ""}`], t.sl === t.entry ? "#787b86" : hexA(st.sl, st.tagOp), st.txt, undefined, st.fs)}
        {mid.length > 0 && tag(cx, ya, mid, hexA(t.pending ? st.idle : midUp ? st.win : st.loss, st.pop), st.ptxt, undefined, st.pfs)}
        {isSel && <rect x={Math.min(Math.max(cx - midW / 2, 2), Math.max(2, w - midW - 2)) - 2} y={ya - midH / 2 - 2} width={midW + 4} height={midH + 4} rx={5} fill="none" stroke="#fff" strokeWidth={1.5} />}
        {editable && tool === "cursor" && (
          // Tap the position (its line or its P&L label) to manage it.
          <g pointerEvents="all">
            <rect x={l} width={r - l} y={ya - 9} height={18} fill="transparent" data-hit="trade" data-id={t.id} style={{ cursor: "pointer" }} />
            <rect x={Math.min(Math.max(cx - midW / 2, 2), Math.max(2, w - midW - 2))} y={ya - midH / 2} width={midW} height={midH} fill="transparent" data-hit="trade" data-id={t.id} style={{ cursor: "pointer" }} />
          </g>
        )}
        {isSel && tool === "cursor" && (["sl", "tp"] as const).map((which) => {
          const v = which === "sl" ? (t.noStop ? null : t.sl) : t.tp;
          if (v == null) return null;
          const yy = y(v);
          // A big handle at the right end: drag it to move the level.
          return (
            <g key={which} pointerEvents="all">
              <circle cx={r - 14} cy={yy} r={compact ? 11 : 8} fill={which === "sl" ? "#f23645" : "#089981"} stroke="#fff" strokeWidth={2} data-hit="level" data-id={t.id} data-which={which} style={{ cursor: "ns-resize" }} />
              <path d={`M${r - 17} ${yy - 2}l3 -3 3 3M${r - 17} ${yy + 2}l3 3 3 -3`} stroke="#fff" strokeWidth={1.4} fill="none" pointerEvents="none" />
            </g>
          );
        })}
      </g>
    );
  };

  /** What a stop or target added from the chart starts at: a few typical bar ranges away. */
  const typRange = (() => {
    const rs = candles.slice(-60).map((k) => k.h - k.l).filter((v) => v > 0).sort((a, b) => a - b);
    return rs[Math.floor(rs.length / 2)] ?? inst.pip * 10;
  })();
  // The selected position is drawn last, so its lines and handles are on top of the others.
  const openSelLast = tradeSel ? [...open.filter((t) => t.id !== tradeSel), ...open.filter((t) => t.id === tradeSel)] : open;
  const manageable = tradeActions ? open.filter((t) => tradeActions.editable(t.id)) : [];
  let tradeBar: ReactNode = null;
  const selTrade = tradeSel && tradeActions ? open.find((t) => t.id === tradeSel) : undefined;
  if (selTrade && tradeActions && w > 0) {
    const t = selTrade;
    const long = t.side === "buy";
    const [l, r] = tradeBox(t);
    const ya = y(t.entry);
    const ref = t.pending ? t.entry : live.c;
    const addLevel = (which: Level) => {
      const d = (long ? 1 : -1) * (which === "sl" ? -1 : 1);
      const base = which === "sl" ? (long ? Math.min(t.entry, ref) : Math.max(t.entry, ref)) : long ? Math.max(t.entry, ref) : Math.min(t.entry, ref);
      tradeActions.setLevel(t.id, which, rnd(base + d * typRange * (which === "sl" ? 3 : 6)));
    };
    const hasSl = !t.noStop;
    const hasTp = t.tp != null;
    // Put the bar on the side of the entry with more room (towards the farther level), so it
    // doesn't sit on the stop or target line that is being dragged.
    const roomUp = Math.min(ya, ...[hasSl ? y(t.sl) : null, hasTp ? y(t.tp!) : null].filter((v): v is number => v != null && v < ya).map((v) => ya - v));
    const roomDown = Math.min(h - ya, ...[hasSl ? y(t.sl) : null, hasTp ? y(t.tp!) : null].filter((v): v is number => v != null && v > ya).map((v) => v - ya));
    const below = ya + 22 < h - 80 && (roomDown >= roomUp || ya - 92 < 4);
    const barTop = below ? ya + 22 : Math.max(4, ya - 92);
    tradeBar = (
      <div className="pl-tvc-tradebar" style={{ left: Math.min(Math.max(4, (l + r) / 2 - 115), Math.max(4, w - 236)), top: barTop }}>
        <span className={`pl-tvc-tradebar-side is-${t.side}`}>{tr(t.pending ? (long ? "Buy" : "Sell") : long ? "Long" : "Short")}{t.lots != null ? ` ${t.lots.toFixed(2)}` : ""}</span>
        {tradeActions.keepStop
          ? (tradeActions.breakEven && !t.pending && <button type="button" className="is-on is-sl" disabled={t.sl === t.entry} onClick={() => tradeActions.breakEven!(t.id)} title={tr("Move the stop to the entry")}>BE</button>)
          : <button type="button" onClick={() => (hasSl ? tradeActions.setLevel(t.id, "sl", null) : addLevel("sl"))} className={hasSl ? "is-on is-sl" : ""}>{hasSl ? "✕ SL" : "+ SL"}</button>}
        <button type="button" onClick={() => (hasTp ? tradeActions.setLevel(t.id, "tp", null) : addLevel("tp"))} className={hasTp ? "is-on is-tp" : ""}>{hasTp ? "✕ TP" : "+ TP"}</button>
        <button type="button" className={`is-close ${closeMenu ? "is-open" : ""}`} aria-expanded={!t.pending && tradeActions.partial ? closeMenu : undefined}
          onClick={() => {
            if (!t.pending && tradeActions.partial) { setCloseMenu((m) => !m); setLookMenu(false); return; }
            tradeActions.close(t.id);
            setTradeSel(null);
          }}>
          {tr(t.pending ? "Cancel order" : "Close")}{!t.pending && tradeActions.partial ? " ▾" : ""}
        </button>
        <button type="button" className={`is-look ${lookMenu ? "is-open" : ""}`} aria-expanded={lookMenu} aria-label={tr("What the trade shows")} title={tr("What the trade shows")} onClick={() => { setLookMenu((m) => !m); setCloseMenu(false); }}>
          <svg viewBox="0 0 20 20" width="16" height="16" aria-hidden fill="none" stroke="currentColor" strokeWidth="1.5"><path d="M2 10s3-5.5 8-5.5S18 10 18 10s-3 5.5-8 5.5S2 10 2 10z" /><circle cx="10" cy="10" r="2.4" /></svg>
        </button>
        <button type="button" className="is-x" aria-label={tr("Done")} onClick={() => setTradeSel(null)}>✓</button>
        {lookMenu && (
          <div className={`pl-tvc-looks ${barTop > h / 2 ? "is-up" : ""}`} style={{ maxHeight: Math.max(160, barTop > h / 2 ? barTop - 8 : h - barTop - 56) }} role="menu" aria-label={tr("What the trade shows")}>
            <div className="pl-tvc-looks-seg" role="group" aria-label={tr("Show trades as")}>
              <button type="button" className={tLook.view === "lines" ? "is-on" : ""} aria-pressed={tLook.view === "lines"} onClick={() => setTLook({ view: "lines" })}>{tr("Lines")}</button>
              <button type="button" className={tLook.view === "box" ? "is-on" : ""} aria-pressed={tLook.view === "box"} onClick={() => setTLook({ view: "box" })}>{tr("Position box")}</button>
            </div>
            {tLook.view === "lines" && <>
              <b>{tr("Stop and target labels")}</b>
              {([["labels", "Show the labels"], ["price", "Price"], ["pips", "Pips"], ["pct", "Percentage"], ["amount", "Amount"]] as const).map(([k, label]) => (
                <label key={k} className={`pl-rc-study ${k !== "labels" && !tLook.labels ? "is-off" : ""}`}>
                  <input type="checkbox" checked={tLook[k]} disabled={k !== "labels" && !tLook.labels} onChange={(e) => setTLook({ [k]: e.target.checked })} /><span>{tr(label)}</span>
                </label>
              ))}
              <b>{tr("Entry label")}</b>
              {([["lots", "Lots"], ["pnl", "Open P&L"]] as const).map(([k, label]) => (
                <label key={k} className="pl-rc-study"><input type="checkbox" checked={tLook[k]} onChange={(e) => setTLook({ [k]: e.target.checked })} /><span>{tr(label)}</span></label>
              ))}
              <p className="pl-tvc-note">{tr("Drag a stop or target line, or its label, to move it.")}</p>
            </>}
          </div>
        )}
        {closeMenu && !t.pending && tradeActions.partial && (
          <div className="pl-tvc-partial" role="menu" aria-label={tr("Close part of the position")}>
            <span>{tr("Close")}</span>
            {[25, 50, 75].map((p) => (
              <button key={p} type="button" role="menuitem" onClick={() => { tradeActions.partial!(t.id, p); setCloseMenu(false); }}>{p}%</button>
            ))}
            <button type="button" role="menuitem" className="is-all" onClick={() => { tradeActions.close(t.id); setTradeSel(null); }}>{tr("All")}</button>
          </div>
        )}
      </div>
    );
  }

  // "Place order" for the selected long/short position.
  let placeBtn: ReactNode = null;
  if (sel && isPosition(sel.type) && sel.b && onPlaceOrder && w > 0) {
    const side = sel.type === "long" ? "buy" : "sell";
    const kind = orderKind(side, sel.a.p, live.c, inst.pip);
    const l = Math.min(xOf(sel.a), xOf(sel.b));
    const top = Math.min(y(sel.sl!), y(sel.tp!));
    const bottom = Math.max(y(sel.sl!), y(sel.tp!));
    const below = bottom + 58 < h;
    placeBtn = (
      <div className="pl-rc-place" style={{ left: Math.min(Math.max(4, l), Math.max(4, w - 190)), top: below ? bottom + 22 : Math.max(4, top - 58) }}>
        <button type="button" className={`is-${side}`}
          onClick={() => {
            onPlaceOrder({ side, entry: sel.a.p, sl: sel.sl!, tp: sel.tp!, risk: amountOf(sel) ?? undefined });
            setDrawings((ds) => ds.filter((d) => d.id !== sel.id));
            setSelected(null);
          }}>
          {tr(`${side === "buy" ? "Buy" : "Sell"} ${kind}`)} <b>{fmt(kind === "market" ? live.c : sel.a.p)}</b>
        </button>
      </div>
    );
  }

  const overlayLegend = [
    ...(["ema1", "ema2", "sma"] as const).filter((k) => studies[k].on).map((k) => ({ label: `${k === "sma" ? "SMA" : "EMA"} ${studies[k].n}`, color: STUDY_COLORS[k], value: ind[k]?.[legIdx] ?? null })),
    ...(studies.bb.on ? [{ label: `BB ${studies.bb.n}`, color: STUDY_COLORS.bb, value: ind.bbMid?.[legIdx] ?? null }] : []),
  ];
  const studyRow = (key: keyof Omit<Studies, "style">, label: string, period: boolean) => {
    const st = studies[key] as { on: boolean; n?: number };
    return (
      <label className="pl-rc-study">
        <input type="checkbox" checked={st.on} onChange={(e) => setStudies((s) => ({ ...s, [key]: { ...s[key], on: e.target.checked } }))} />
        <i style={{ background: STUDY_COLORS[key === "macd" ? "macd" : key === "stoch" ? "stochK" : key] }} />
        <span>{tr(label)}</span>
        {period && (
          <input type="number" inputMode="numeric" min={2} max={500} value={st.n} aria-label={`${tr(label)} ${tr("period")}`}
            onChange={(e) => { const n = Math.round(Number(e.target.value)); if (n >= 2 && n <= 500) setStudies((s) => ({ ...s, [key]: { ...s[key], n } })); }} />
        )}
      </label>
    );
  };

  const futureX = x(ci) + slot / 2;
  const restyle = (patch: Partial<Drawing>) => {
    if (patch.color) setColor(patch.color); // new drawings take the last colour picked
    if (sel) setDrawings((ds) => ds.map((d) => (d.id === sel.id ? { ...d, ...patch } : d)));
  };
  const posDraw = posOpen ? drawings.find((d) => d.id === posOpen && isPosition(d.type) && d.b) ?? null : null;
  const updatePos = (patch: Partial<Drawing>) => posOpen && setDrawings((ds) => ds.map((d) => (d.id === posOpen ? { ...d, ...patch } : d)));
  const lineLike = sel && !isPosition(sel.type) && !["text", "measure", "pricelabel", "arrowup", "arrowdown", "daterange", "datepricerange"].includes(sel.type);
  // The open edit-bar menu belongs to the drawing it was opened for.
  const pop = popState && sel && popState.id === sel.id ? popState.kind : null;
  const setPop = (v: null) => setPopState(v);
  const restyleDs = (patch: DrawStyle) => sel && restyle({ ds: { ...(sel.ds ?? {}), ...patch } });
  const shiftPt = (q: Pt, n: number): Pt => ({ t: q.t + n * step, p: q.p });
  const cloneDrawing = (d: Drawing) => {
    // A copy a few bars to the right, selected, like TradingView's Clone.
    const c: Drawing = { ...d, id: newId(), a: shiftPt(d.a, 5), locked: undefined };
    if (d.b) c.b = shiftPt(d.b, 5);
    if (d.c) c.c = shiftPt(d.c, 5);
    if (d.pts) c.pts = d.pts.map((q) => shiftPt(q, 5));
    if (d.ds) c.ds = { ...d.ds, levels: d.ds.levels?.map((l) => ({ ...l })) };
    setDrawings((ds) => [...ds, c]);
    setSelected(c.id);
  };
  const reorder = (id: string, front: boolean) => setDrawings((ds) => {
    const d = ds.find((x) => x.id === id);
    if (!d) return ds;
    const rest = ds.filter((x) => x.id !== id);
    return front ? [...rest, d] : [d, ...rest];
  });
  const setDraw = drawSet ? drawings.find((d) => d.id === drawSet.id) ?? null : null;
  const updDraw = (patch: Partial<Drawing>) => drawSet && setDrawings((ds) => ds.map((d) => (d.id === drawSet.id ? { ...d, ...patch } : d)));
  const updDs = (patch: DrawStyle) => setDraw && updDraw({ ds: { ...(setDraw.ds ?? {}), ...patch } });
  const openDrawSet = (d: Drawing, tab: DrawTab) => { setDrawSet({ id: d.id, tab, orig: d }); setPop(null); setPosOpen(null); setObjsOpen(false); setSettingsOpen(false); setStudiesOpen(false); };
  const togglePop = (p: EditPop) => sel && setPopState((cur) => (cur?.id === sel.id && cur.kind === p ? null : { id: sel.id, kind: p }));
  // The edit bar's grip: drag it anywhere over the chart; it stays there for the next drawings.
  const startEditDrag = (e: ReactPointerEvent<HTMLButtonElement>) => {
    const wrap = e.currentTarget.closest(".pl-tvc-editwrap") as HTMLElement | null;
    const box = wrap?.parentElement?.getBoundingClientRect();
    const r = wrap?.getBoundingClientRect();
    if (!wrap || !box || !r) return;
    e.preventDefault();
    const ox = e.clientX - r.left;
    const oy = e.clientY - r.top;
    const move = (ev: PointerEvent) => setEditAt({
      x: Math.max(0, Math.min(box.width - 60, ev.clientX - box.left - ox)),
      y: Math.max(0, Math.min(box.height - 40, ev.clientY - box.top - oy)),
    });
    const up = () => { window.removeEventListener("pointermove", move); window.removeEventListener("pointerup", up); };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
  };
  // Keep the favourites bar inside the chart when it turns into a column, gets more tools or the chart shrinks.
  const favRef = useRef<HTMLDivElement | null>(null);
  useEffect(() => {
    const el = favRef.current;
    const box = el?.parentElement;
    if (!el || !box || favBar.fx == null || favBar.fy == null) return;
    const pw = box.clientWidth, ph = box.clientHeight;
    if (pw <= 0 || ph <= 0) return;
    const maxX = Math.max(0, pw - el.offsetWidth) / pw, maxY = Math.max(0, ph - el.offsetHeight) / ph;
    if (favBar.fx > maxX + 0.002 || favBar.fy > maxY + 0.002) {
      const id = setTimeout(() => setFavBar({ fx: Math.min(favBar.fx!, maxX), fy: Math.min(favBar.fy!, maxY) }), 0);
      return () => clearTimeout(id);
    }
  });
  // The favourites bar's grip: drag it anywhere over the chart; it remembers the spot (as a share of the chart).
  const startFavDrag = (e: ReactPointerEvent<HTMLButtonElement>) => {
    const bar = e.currentTarget.closest(".pl-tvc-favbar") as HTMLElement | null;
    const box = bar?.parentElement?.getBoundingClientRect();
    const r = bar?.getBoundingClientRect();
    if (!bar || !box || !r || box.width <= 0 || box.height <= 0) return;
    e.preventDefault();
    const ox = e.clientX - r.left;
    const oy = e.clientY - r.top;
    const move = (ev: PointerEvent) => {
      const nx = Math.max(0, Math.min(box.width - r.width, ev.clientX - box.left - ox));
      const ny = Math.max(0, Math.min(box.height - r.height, ev.clientY - box.top - oy));
      setFavBar({ fx: nx / box.width, fy: ny / box.height });
    };
    const up = () => { window.removeEventListener("pointermove", move); window.removeEventListener("pointerup", up); };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
  };
  const colorGrid = (value: string | undefined, pick: (c: string) => void, label: string) => (
    <div className="pl-tvc-palette" role="group" aria-label={tr(label)}>
      {PALETTE.map((c) => (
        <button key={c} type="button" className={value?.toLowerCase() === c ? "is-on" : ""} style={{ background: c }} aria-label={c} aria-pressed={value?.toLowerCase() === c} onClick={() => pick(c)} />
      ))}
      <label className="pl-tvc-palette-custom" title={tr("Custom colour")}>
        <span aria-hidden>+</span>
        <input type="color" value={value ?? "#38bdf8"} onChange={(e) => pick(e.target.value)} aria-label={tr("Custom colour")} />
      </label>
    </div>
  );
  const caret = <svg viewBox="0 0 10 10" width="8" height="8" aria-hidden><path d="M2 3.5l3 3 3-3" fill="none" stroke="currentColor" strokeWidth="1.4" /></svg>;
  const canFill = !!sel && FILLABLE.has(sel.type);
  const canText = !!sel && (TEXTY.has(sel.type) || canHaveText(sel.type));
  const canColor = !!sel && !isPosition(sel.type) && !["measure", "daterange", "datepricerange"].includes(sel.type);
  // PipLedger's floating bar for the selected drawing: colours, thickness, style, settings, lock, more.
  const editBar = sel && tool === "cursor" && !dragging ? (
    <div className={`pl-tvc-editwrap ${editAt ? "is-moved" : ""}`} style={editAt ? { left: editAt.x, top: editAt.y } : undefined}>
    <div className="pl-tvc-edit" role="toolbar" aria-label={tr("Drawing settings")}>
      <button type="button" className="pl-tvc-grip" title={tr("Drag to move")} aria-label={tr("Drag to move")} onPointerDown={startEditDrag} onDoubleClick={() => setEditAt(null)}>
        <svg viewBox="0 0 10 18" width="8" height="16" aria-hidden fill="currentColor"><circle cx="3" cy="4" r="1.3" /><circle cx="7" cy="4" r="1.3" /><circle cx="3" cy="9" r="1.3" /><circle cx="7" cy="9" r="1.3" /><circle cx="3" cy="14" r="1.3" /><circle cx="7" cy="14" r="1.3" /></svg>
      </button>
      {isPosition(sel.type) && (
        <label className="pl-tvc-risk">
          <span>{tr("Risk $")}</span>
          <input type="number" inputMode="decimal" min={1} step="any" placeholder={riskAmount ? String(Math.round(riskAmount)) : "100"} value={sel.risk ?? ""}
            onChange={(e) => { const v = Number(e.target.value); restyle({ risk: v > 0 ? v : undefined }); }} />
        </label>
      )}
      {canColor && (
        <button type="button" className={`pl-tvc-cbtn ${pop === "line" ? "is-on" : ""}`} title={tr("Line colour")} aria-label={tr("Line colour")} aria-expanded={pop === "line"} onClick={() => togglePop("line")}>
          {ic(<><path d="M4 16l1-4 8-8 3 3-8 8z" /><path d="M11.5 5.5l3 3" /></>)}<i style={{ background: sel.color }} />
        </button>
      )}
      {canFill && (
        <button type="button" className={`pl-tvc-cbtn ${pop === "fill" ? "is-on" : ""}`} title={tr("Background")} aria-label={tr("Background")} aria-expanded={pop === "fill"} onClick={() => togglePop("fill")}>
          {ic(<><path d="M4 9l5-5 6 6-5 5z" /><path d="M16 12c0 1.4.9 2 .9 3a.9.9 0 01-1.8 0c0-1 .9-1.6.9-3z" /></>)}<i style={{ background: sel.ds?.noFill ? "transparent" : sel.ds?.fill ?? sel.color, opacity: sel.ds?.noFill ? 1 : 0.85, boxShadow: sel.ds?.noFill ? "inset 0 0 0 1px currentColor" : undefined }} />
        </button>
      )}
      {canText && (
        <button type="button" className={`pl-tvc-cbtn ${pop === "text" ? "is-on" : ""}`} title={tr("Text")} aria-label={tr("Text")} aria-expanded={pop === "text"} onClick={() => togglePop("text")}>
          <b className="pl-tvc-tglyph">T</b><i style={{ background: sel.ds?.txt ?? sel.color }} />
        </button>
      )}
      {lineLike && (
        <button type="button" className={`pl-tvc-dd ${pop === "width" ? "is-on" : ""}`} title={tr("Thickness")} aria-label={tr("Thickness")} aria-expanded={pop === "width"} onClick={() => togglePop("width")}>
          <span>{sel.width ?? 1}px</span>{caret}
        </button>
      )}
      {lineLike && (
        <button type="button" className={`pl-tvc-dd ${pop === "dash" ? "is-on" : ""}`} title={tr("Line style")} aria-label={tr("Line style")} aria-expanded={pop === "dash"} onClick={() => togglePop("dash")}>
          <svg viewBox="0 0 24 24" width="22" height="22" aria-hidden><line x1="3" x2="21" y1="12" y2="12" stroke="currentColor" strokeWidth="2" strokeDasharray={dashArray(sel.dash, 2)} /></svg>{caret}
        </button>
      )}
      {sel.type === "text" && (
        <button type="button" title={tr("Edit note")} aria-label={tr("Edit note")}
          onClick={async () => { const text = await editNote(sel); if (text) restyle({ text }); }}>
          {ic(<><path d="M4 16l1-4 8-8 3 3-8 8z" /><path d="M11.5 5.5l3 3" /></>)}
        </button>
      )}
      <span className="pl-rc-sep" />
      <button type="button" title={tr("Settings")} aria-label={tr(isPosition(sel.type) ? "Position settings" : "Drawing settings")}
        onClick={() => { if (isPosition(sel.type)) { setPosOpen(sel.id); setPosTab("inputs"); setPop(null); } else openDrawSet(sel, "style"); }}>
        {ic(<><circle cx="10" cy="10" r="2.6" /><path d="M10 2.5v2.2M10 15.3v2.2M2.5 10h2.2M15.3 10h2.2M4.7 4.7l1.6 1.6M13.7 13.7l1.6 1.6M4.7 15.3l1.6-1.6M13.7 6.3l1.6-1.6" /></>)}
      </button>
      <button type="button" className={sel.locked ? "is-on" : ""} aria-pressed={!!sel.locked} title={tr(sel.locked ? "Unlock" : "Lock")} aria-label={tr(sel.locked ? "Unlock" : "Lock")} onClick={() => restyle({ locked: sel.locked ? undefined : true })}>
        {sel.locked ? TV_ICONS.lock : TV_ICONS.unlock}
      </button>
      <button type="button" className="is-danger" title={tr("Delete drawing")} aria-label={tr("Delete drawing")} onClick={() => { setDrawings((ds) => ds.filter((d) => d.id !== sel.id)); setSelected(null); setPop(null); }}>
        {ic(<><path d="M4 6h12M8 6V4h4v2M6 6l1 10h6l1-10" /></>)}
      </button>
      <button type="button" className={pop === "more" ? "is-on" : ""} title={tr("More")} aria-label={tr("More")} aria-expanded={pop === "more"} onClick={() => togglePop("more")}>
        <svg viewBox="0 0 20 20" width="18" height="18" aria-hidden fill="currentColor"><circle cx="10" cy="4.5" r="1.5" /><circle cx="10" cy="10" r="1.5" /><circle cx="10" cy="15.5" r="1.5" /></svg>
      </button>
    </div>
    {pop && (
      <div className="pl-tvc-pop" role="dialog" aria-label={tr("Drawing settings")}>
        {pop === "line" && colorGrid(sel.color, (c) => restyle({ color: c }), "Line colour")}
        {pop === "fill" && <>
          {colorGrid(sel.ds?.fill ?? sel.color, (c) => restyleDs({ fill: c, noFill: undefined }), "Background")}
          <label className="pl-tvc-range"><span>{tr("Opacity")} <b>{Math.round((sel.ds?.fillOp ?? 0.12) * 100)}%</b></span>
            <input type="range" min={0} max={100} step={5} value={Math.round((sel.ds?.fillOp ?? 0.12) * 100)} onChange={(e) => restyleDs({ fillOp: Number(e.target.value) / 100, noFill: undefined })} />
          </label>
          <label className="pl-rc-study"><input type="checkbox" checked={!!sel.ds?.noFill} onChange={(e) => restyleDs({ noFill: e.target.checked || undefined })} /><span>{tr("No background")}</span></label>
        </>}
        {pop === "text" && <>
          {sel.type !== "text" && canHaveText(sel.type) && (
            <button type="button" className="pl-btn pl-tvc-edittext" onClick={async () => { const v = await askText(tr("Text"), sel.text ?? ""); if (v != null) restyle({ text: v.trim() ? v.trim().slice(0, 120) : undefined }); }}>
              ✎ {tr(sel.text ? "Edit text" : "Add text")}
            </button>
          )}
          {colorGrid(sel.ds?.txt ?? sel.color, (c) => restyleDs({ txt: c }), "Text colour")}
          {HAS_LEVELS.has(sel.type) && (
            <div className="pl-tvc-set-row">
              <span>{tr("Labels")}</span>
              <div className="pl-seg" role="group" aria-label={tr("Label position")}>
                {(["left", "right"] as const).map((v) => (
                  <button key={v} type="button" className={(sel.ds?.lblH ?? "left") === v ? "is-on" : ""} aria-pressed={(sel.ds?.lblH ?? "left") === v} onClick={() => restyleDs({ lblH: v === "left" ? undefined : v, labels: undefined })}>{tr(v === "left" ? "Left" : "Right")}</button>
                ))}
              </div>
            </div>
          )}
          <div className="pl-tvc-set-row">
            <select aria-label={tr("Font size")} value={sel.ds?.fs ?? (sel.type === "text" ? 13 : 11)} onChange={(e) => restyleDs({ fs: Number(e.target.value) })}>
              {[9, 10, 11, 12, 13, 14, 16, 18, 20, 24, 28].map((n) => <option key={n} value={n}>{n}</option>)}
            </select>
            {sel.type === "text" && <>
              <button type="button" className={`pl-tvc-wbtn ${sel.ds?.bold ? "is-on" : ""}`} aria-pressed={!!sel.ds?.bold} aria-label={tr("Bold")} onClick={() => restyleDs({ bold: !sel.ds?.bold || undefined })}><b>B</b></button>
              <button type="button" className={`pl-tvc-wbtn ${sel.ds?.italic ? "is-on" : ""}`} aria-pressed={!!sel.ds?.italic} aria-label={tr("Italic")} onClick={() => restyleDs({ italic: !sel.ds?.italic || undefined })}><i>I</i></button>
            </>}
          </div>
        </>}
        {pop === "width" && (
          <div className="pl-tvc-poplist">
            {LINE_WIDTHS.map((n) => (
              <button key={n} type="button" className={(sel.width ?? 1) === n ? "is-on" : ""} onClick={() => { restyle({ width: n }); setPop(null); }}>
                <svg viewBox="0 0 40 12" width="40" height="12" aria-hidden><line x1="2" x2="38" y1="6" y2="6" stroke="currentColor" strokeWidth={n} strokeLinecap="round" /></svg><span>{n}px</span>
              </button>
            ))}
          </div>
        )}
        {pop === "dash" && (
          <div className="pl-tvc-poplist">
            {LINE_DASHES.map((ds) => (
              <button key={ds} type="button" className={(sel.dash ?? "solid") === ds ? "is-on" : ""} onClick={() => { restyle({ dash: ds }); setPop(null); }}>
                <svg viewBox="0 0 40 12" width="40" height="12" aria-hidden><line x1="2" x2="38" y1="6" y2="6" stroke="currentColor" strokeWidth="2" strokeDasharray={dashArray(ds, 2)} /></svg><span>{tr(ds === "solid" ? "Solid" : ds === "dashed" ? "Dashed" : "Dotted")}</span>
              </button>
            ))}
          </div>
        )}
        {pop === "more" && (
          <div className="pl-tvc-poplist">
            <button type="button" onClick={() => { cloneDrawing(sel); setPop(null); }}>{tr("Clone")}</button>
            <button type="button" onClick={() => { reorder(sel.id, true); setPop(null); }}>{tr("Bring to front")}</button>
            <button type="button" onClick={() => { reorder(sel.id, false); setPop(null); }}>{tr("Send to back")}</button>
            <button type="button" onClick={() => { setDrawings((ds) => ds.map((d) => (d.id === sel.id ? { ...d, hidden: true } : d))); setSelected(null); setPop(null); }}>{tr("Hide")}</button>
            {onAlert && ALERTABLE.has(sel.type) && <>
              <i className="pl-tvc-popsep" />
              <button type="button" onClick={() => {
                setPop(null);
                const price = sel.a.p;
                onAlert(price).then((m) => setShotMsg(m), () => setShotMsg(tr("The alert could not be saved."))).finally(() => setTimeout(() => setShotMsg(null), 3000));
              }}>🔔 {tr("Add price alert")} · {fmt(sel.a.p)}</button>
            </>}
            {!isPosition(sel.type) && <>
              <i className="pl-tvc-popsep" />
              <button type="button" onClick={() => openDrawSet(sel, "coords")}>{tr("Coordinates…")}</button>
              <button type="button" onClick={() => openDrawSet(sel, "vis")}>{tr("Visibility on timeframes…")}</button>
              <i className="pl-tvc-popsep" />
              <button type="button" onClick={() => { setToolDef(sel.type, sel); setPop(null); }}>{tr("Save look as default for this tool")}</button>
              {toolDefs[sel.type] && <button type="button" onClick={() => { setToolDef(sel.type, null); setPop(null); }}>{tr("Forget this tool's default")}</button>}
              <button type="button" onClick={() => { restyle({ width: undefined, dash: undefined, ds: undefined }); setPop(null); }}>{tr("Reset look")}</button>
            </>}
          </div>
        )}
      </div>
    )}
    </div>
  ) : null;
  const drawingLayer = tool !== "cursor" || dragging;

  return (
    <div className={`pl-rc pl-tvc ${fill ? "is-fill" : ""}`}>
      <div className="pl-rc-tools pl-tvc-tools" role="toolbar" aria-label={tr("Drawing tools")} style={fill ? undefined : { maxHeight: height }}>
        <button type="button" className={tool === "cursor" ? "is-on" : ""} aria-pressed={tool === "cursor"} title={tr("Cross")} aria-label={tr("Cross")}
          onClick={() => { setTool("cursor"); setDraft(null); setFlyout(null); }}>
          {TV_ICONS.cursor}
        </button>
        {GROUPS.map((g) => {
          const current = groupTool[g.id] ?? g.tools[0];
          const active = g.tools.includes(tool);
          const shown = active ? tool : current;
          const multi = g.tools.length > 1;
          return (
            <div key={g.id} className="pl-tvc-group">
              <button type="button" className={`${active ? "is-on" : ""} ${multi ? "has-more" : ""}`} aria-pressed={active} aria-haspopup={multi ? "menu" : undefined} aria-expanded={multi ? flyout === g.id : undefined}
                title={tr(multi ? g.label : TOOL_LABEL[shown])} aria-label={tr(multi ? g.label : TOOL_LABEL[shown])}
                onClick={(e) => {
                  if (multi) {
                    const r = e.currentTarget.getBoundingClientRect();
                    const W = window.innerWidth;
                    const H = window.innerHeight;
                    // Beside the button when the tools are a column; under it when they are a row (phones).
                    const side = r.right + 230 < W && W > 640;
                    const left = side ? r.right + 8 : Math.max(8, Math.min(r.left, W - 258));
                    const top = side ? Math.max(8, Math.min(r.top - 4, H - 360)) : r.bottom + 6;
                    setFlyAt({ left, top, maxH: Math.max(180, H - top - 8) });
                    setFlyout((f) => (f === g.id ? null : g.id));
                    return;
                  }
                  setTool(shown); setDraft(null); setSelected(null); setFlyout(null);
                }}>
                {TV_ICONS[shown]}
              </button>
              {flyout === g.id && (
                <Portal>
                <div className="pl-tvc-fly-back" onClick={() => setFlyout(null)} aria-hidden />
                <div className="pl-tvc-flyout is-fixed" role="menu" aria-label={tr(g.label)} style={{ left: flyAt.left, top: flyAt.top, maxHeight: flyAt.maxH }}>
                  {(g.sections ?? [{ label: g.label, tools: g.tools }]).map((sec) => (
                    <div key={sec.label} className="pl-tvc-flyout-sec" role="group" aria-label={tr(sec.label)}>
                      <b>{tr(sec.label)}</b>
                      {sec.tools.flatMap((tl) => [
                        <button key={tl} type="button" role="menuitem" className={tool === tl ? "is-on" : ""}
                          onClick={() => { setTool(tl); setGroupTool((m) => ({ ...m, [g.id]: tl })); setDraft(null); setSelected(null); setFlyout(null); }}>
                          {TV_ICONS[tl]}<span>{tr(TOOL_LABEL[tl])}</span>
                        </button>,
                        <button key={`${tl}-star`} type="button" className={`pl-tvc-flystar ${favTools.includes(tl) ? "is-on" : ""}`} aria-pressed={favTools.includes(tl)}
                          title={tr(favTools.includes(tl) ? "Remove from favourites" : "Add to favourites")} aria-label={`${tr(favTools.includes(tl) ? "Remove from favourites" : "Add to favourites")}: ${tr(TOOL_LABEL[tl])}`}
                          onClick={() => toggleFav(tl)}>{favTools.includes(tl) ? "★" : "☆"}</button>,
                      ])}
                    </div>
                  ))}
                </div>
                </Portal>
              )}
            </div>
          );
        })}
        <button type="button" className={sheetOpen ? "is-on" : ""} aria-pressed={sheetOpen} title={tr("All drawing tools")} aria-label={tr("All drawing tools")}
          onClick={() => { setSheetOpen((o) => !o); setFlyout(null); setSheetQ(""); }}>
          {ic(<><rect x="3" y="3" width="5.5" height="5.5" rx="1.2" /><rect x="11.5" y="3" width="5.5" height="5.5" rx="1.2" /><rect x="3" y="11.5" width="5.5" height="5.5" rx="1.2" /><path d="M14.25 11.5v5.5M11.5 14.25h5.5" /></>)}
        </button>
        {sheetOpen && (() => {
          const q = sheetQ.trim().toLowerCase();
          const all = GROUPS.flatMap((g) => g.tools.map((t) => ({ t, g: g.id })));
          const cats = [{ id: "fav", label: "Favourites" }, ...GROUPS.map((g) => ({ id: g.id, label: g.label }))];
          const list = q
            ? all.filter(({ t }) => tr(TOOL_LABEL[t]).toLowerCase().includes(q) || TOOL_LABEL[t].toLowerCase().includes(q))
            : sheetCat === "fav" ? all.filter(({ t }) => favTools.includes(t)) : all.filter(({ g }) => g === sheetCat);
          const pickTool = (t: Tool, g: string) => { setTool(t); setGroupTool((m) => ({ ...m, [g]: t })); setDraft(null); setSelected(null); setSheetOpen(false); };
          return (
            <Portal>
              <div className="pl-tvc-sheet-back" onClick={() => setSheetOpen(false)} aria-hidden />
              <div className="pl-tvc-sheet" role="dialog" aria-label={tr("Drawing tools")}>
                <div className="pl-tvc-sheet-grab" aria-hidden />
                <div className="pl-rc-studies-head"><b>{tr("Drawing tools")}</b><button type="button" onClick={() => setSheetOpen(false)} aria-label={tr("Close")}>✕</button></div>
                <input type="search" className="pl-tvc-sheet-q" placeholder={tr("Search tools")} aria-label={tr("Search tools")} value={sheetQ} onChange={(e) => setSheetQ(e.target.value)} />
                {!q && (
                  <div className="pl-tvc-sheet-cats" role="tablist">
                    {cats.map((c) => (
                      <button key={c.id} type="button" role="tab" aria-selected={sheetCat === c.id} className={sheetCat === c.id ? "is-on" : ""} onClick={() => setSheetCat(c.id)}>
                        {c.id === "fav" ? "★ " : ""}{tr(c.label)}
                      </button>
                    ))}
                  </div>
                )}
                <div className="pl-tvc-sheet-grid">
                  {list.map(({ t, g }) => (
                    <div key={t} className={`pl-tvc-sheet-tool ${tool === t ? "is-on" : ""}`}>
                      <button type="button" className="pl-tvc-sheet-pick" onClick={() => pickTool(t, g)}>{TV_ICONS[t]}<span>{tr(TOOL_LABEL[t])}</span></button>
                      <button type="button" className={`pl-tvc-star ${favTools.includes(t) ? "is-on" : ""}`} aria-pressed={favTools.includes(t)} aria-label={tr(favTools.includes(t) ? "Remove from favourites" : "Add to favourites")} onClick={() => toggleFav(t)}>{favTools.includes(t) ? "★" : "☆"}</button>
                    </div>
                  ))}
                  {list.length === 0 && <p className="pl-tvc-note">{tr(q ? "No tool matches." : "Tap ☆ on a tool to keep it here.")}</p>}
                </div>
              </div>
            </Portal>
          );
        })()}
        {favTools.length > 0 && <>
          <span className="pl-rc-sep" />
          <button type="button" className={`pl-tvc-favtoggle ${!favBar.hidden ? "is-toggle" : ""}`} aria-pressed={!favBar.hidden}
            title={tr(favBar.hidden ? "Show favourites bar" : "Hide favourites bar")} aria-label={tr(favBar.hidden ? "Show favourites bar" : "Hide favourites bar")}
            onClick={() => setFavBar({ hidden: !favBar.hidden || undefined })}>
            <svg viewBox="0 0 28 28" width="24" height="24" aria-hidden fill={favBar.hidden ? "none" : "currentColor"} stroke="currentColor" strokeWidth="1.5" strokeLinejoin="round"><path d="M14 4.5l2.9 6 6.6.8-4.9 4.5 1.3 6.5L14 19l-5.9 3.3 1.3-6.5-4.9-4.5 6.6-.8z" /></svg>
          </button>
        </>}
        <span className="pl-rc-sep" />
        <button type="button" className={magnet ? "is-toggle" : ""} aria-pressed={magnet} title={tr("Magnet: snap to open, high, low, close")} aria-label={tr("Magnet: snap to open, high, low, close")} onClick={() => setMagnet((v) => !v)}>{TV_ICONS.magnet}</button>
        <button type="button" className={stay ? "is-toggle" : ""} aria-pressed={stay} title={tr("Stay in drawing mode")} aria-label={tr("Stay in drawing mode")} onClick={() => setStay((v) => !v)}>{TV_ICONS.stay}</button>
        <button type="button" className={locked ? "is-toggle" : ""} aria-pressed={locked} title={tr(locked ? "Unlock all drawings" : "Lock all drawings")} aria-label={tr(locked ? "Unlock all drawings" : "Lock all drawings")} onClick={() => { setLocked((v) => !v); setSelected(null); }}>{locked ? TV_ICONS.lock : TV_ICONS.unlock}</button>
        <button type="button" className={hidden ? "is-toggle" : ""} aria-pressed={hidden} title={tr(hidden ? "Show all drawings" : "Hide all drawings")} aria-label={tr(hidden ? "Show all drawings" : "Hide all drawings")} onClick={() => { setHidden((v) => !v); setSelected(null); }}>{hidden ? TV_ICONS.eyeOff : TV_ICONS.eye}</button>
        <button type="button" disabled={drawings.length === 0} className={confirmClear ? "is-danger" : ""} title={confirmClear ? tr("Tap again to clear all drawings") : tr("Clear all drawings")} aria-label={tr("Clear all drawings")}
          onClick={() => {
            if (!confirmClear) { setConfirmClear(true); setTimeout(() => setConfirmClear(false), 3000); return; }
            setDrawings([]);
            setSelected(null);
            setConfirmClear(false);
          }}>
          {confirmClear ? <b>✓</b> : TV_ICONS.trash}
        </button>
        <button type="button" className={objsOpen ? "is-on" : ""} aria-pressed={objsOpen} title={tr("Object tree")} aria-label={tr("Object tree")}
          onClick={() => { setObjsOpen((o) => !o); setObjSel([]); setPosOpen(null); setStudiesOpen(false); setSettingsOpen(false); }}>{TV_ICONS.tree}</button>
        <span className="pl-rc-sep" />
        <button type="button" className={studiesOpen ? "is-on" : ""} aria-pressed={studiesOpen} title={tr("Indicators")} aria-label={tr("Indicators")} onClick={() => { setStudiesOpen((o) => !o); setSettingsOpen(false); }}>
          <span className="pl-rc-fx">ƒx</span>
        </button>
        <button type="button" className={settingsOpen ? "is-on" : ""} aria-pressed={settingsOpen} title={tr("Chart settings")} aria-label={tr("Chart settings")} onClick={() => { setSettingsOpen((o) => !o); setStudiesOpen(false); }}>
          {TV_ICONS.gear}
        </button>
        <button type="button" className={menuOpen ? "is-on" : ""} aria-pressed={menuOpen} title={tr("Chart menu")} aria-label={tr("Chart menu")} onClick={() => { setMenuOpen((o) => !o); setStudiesOpen(false); setSettingsOpen(false); }}>
          {TV_ICONS.menu}
        </button>
      </div>

      <div ref={ref} className="pl-chart pl-rc-chart pl-tvc-chart has-bottom" style={fill ? undefined : { height: height + BOTTOM_H }}>
        <div ref={hostRef} className="pl-tvc-host" style={{ bottom: BOTTOM_H }} />
        <div className={`pl-bt-legend pl-tvc-legend ${look.slBg ? "has-bg" : ""} ${posMenu ? "is-raised" : ""}`}>
          {look.slSymbol && <><b>{inst.id}</b><span>{TF_LABEL[tf]}</span></>}
          {look.slChange && <>
            <strong className={chg >= 0 ? "pl-up" : "pl-down"}>{fmt(live.c)}</strong>
            <span className={chg >= 0 ? "pl-up" : "pl-down"}>{chg >= 0 ? "+" : ""}{((chg / prev.c) * 100).toFixed(2)}%</span>
          </>}
          {look.slOhlc && <>
            <em>{when(legendBar.t, tf, true, timeZone, h12)}</em>
            <span>O <i>{fmt(legendBar.o)}</i></span><span>H <i>{fmt(legendBar.h)}</i></span><span>L <i>{fmt(legendBar.l)}</i></span><span>C <i>{fmt(legendBar.c)}</i></span>
          </>}
          {flatFeed && <span className="pl-rc-flat">{tr("Line: this feed has one price per bar")}</span>}
          {quickTrade && (
            <><i className="pl-tvc-quick-br" aria-hidden />{quickHidden ? (
              <span className="pl-tvc-quick is-min">
                <button type="button" className="is-show" onClick={toggleQuick} title={tr("Show the Buy / Sell buttons")} aria-label={tr("Show the Buy / Sell buttons")}>
                  <i className="is-s" aria-hidden /><i className="is-b" aria-hidden />
                  <svg viewBox="0 0 12 12" width="10" height="10" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden><path d="M4.5 2.5L8 6l-3.5 3.5" /></svg>
                </button>
              </span>
            ) : (
              <span className="pl-tvc-quick">
                <button type="button" className="is-sell" disabled={quickTrade.disabled} onClick={quickTrade.sell}><small>{tr("Sell")}</small>{fmt(live.c)}</button>
                {quickTrade.note && <em>{quickTrade.note}</em>}
                <button type="button" className="is-buy" disabled={quickTrade.disabled} onClick={quickTrade.buy}><small>{tr("Buy")}</small>{fmt(live.c)}</button>
                <button type="button" className="is-hide" onClick={toggleQuick} title={tr("Hide the Buy / Sell buttons")} aria-label={tr("Hide the Buy / Sell buttons")}>
                  <svg viewBox="0 0 12 12" width="10" height="10" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden><path d="M7.5 2.5L4 6l3.5 3.5" /></svg>
                </button>
              </span>
            )}</>
          )}
          {manageable.length >= 2 && tradeActions && tLook.view !== "lines" && (
            <>{!quickTrade && <i className="pl-tvc-quick-br" aria-hidden />}<span className="pl-tvc-posbtn">
              <button type="button" className={posMenu ? "is-open" : ""} aria-expanded={posMenu} onClick={() => setPosMenu((m) => !m)}>
                <svg viewBox="0 0 14 14" width="12" height="12" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" aria-hidden><path d="M2 4h10M2 7h10M2 10h10" /></svg>
                {tr("Positions")} <b>{manageable.length}</b>
              </button>
              {posMenu && (
                <div className="pl-tvc-posmenu" role="menu" aria-label={tr("Positions")}>
                  {manageable.map((t) => {
                    const up = t.usd != null ? t.usd >= 0 : rMultiple(t, live.c) >= 0;
                    const pnl = t.pending ? tr("pending") : t.usd != null ? `${t.usd >= 0 ? "+" : ""}${money2(t.usd)}` : t.risk > 0 ? `${up ? "+" : ""}${money2(rMultiple(t, live.c) * t.risk)}` : `${rMultiple(t, live.c).toFixed(2)}R`;
                    return (
                      <button key={t.id} type="button" role="menuitem" className={tradeSel === t.id ? "is-on" : ""} onClick={() => { setTradeSel(t.id); setPosMenu(false); }}>
                        <span className={`pl-tvc-tradebar-side is-${t.side}`}>{tr(t.pending ? (t.side === "buy" ? "Buy" : "Sell") : t.side === "buy" ? "Long" : "Short")}{t.lots != null ? ` ${t.lots.toFixed(2)}` : t.part != null ? ` ${Math.round(t.part * 100)}%` : ""}</span>
                        <em>@ {fmt(t.entry)}</em>
                        <b className={t.pending ? "" : up ? "is-up" : "is-down"}>{pnl}</b>
                      </button>
                    );
                  })}
                  {tradeActions.closeAll && (
                    <button type="button" className="pl-tvc-posmenu-all" onClick={async () => {
                      const n = manageable.length;
                      if (!(await askConfirm(tr("Close all {n} positions and orders on this chart?").replace("{n}", String(n)), { ok: "Close all", danger: true }))) return;
                      tradeActions.closeAll!();
                      setTradeSel(null);
                      setPosMenu(false);
                    }}>{tr("Close all")} ({manageable.length})</button>
                  )}
                </div>
              )}
            </span></>
          )}
          {look.slStudies && overlayLegend.map((o) => <span key={o.label} className="pl-rc-study-leg" style={{ color: o.color }}>{o.label} <i>{o.value == null ? "—" : fmt(o.value)}</i></span>)}
        </div>
        {w > 0 && h > 0 && (
          <svg ref={svgRef} width={w} height={h} style={{ overflow: "hidden" }} className={`pl-tvc-layer ${drawingLayer ? "is-active" : ""} ${tool !== "cursor" ? "is-drawing" : ""}`}
            onPointerDown={onDown} onPointerMove={onMove} onPointerUp={onUp} onPointerCancel={onUp}
            onDoubleClick={(e) => {
              // Double-click a long/short position for its settings, like TradingView.
              const id = (e.target as Element).closest?.("[data-hit=drawing]")?.getAttribute("data-id") ?? selected;
              const d = id ? drawings.find((x) => x.id === id) : null;
              if (d && isPosition(d.type)) { setSelected(d.id); setPosOpen(d.id); setPosTab("inputs"); }
              else if (d) { setSelected(d.id); openDrawSet(d, "style"); }
            }}>
            <defs>
              <marker id="pl-tvc-arrow" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">
                <path d="M0,0L10,5L0,10z" fill="context-stroke" />
              </marker>
              <marker id="pl-tvc-arrowhead" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="8" markerHeight="8" orient="auto-start-reverse">
                <path d="M0,0L10,5L0,10z" fill="currentColor" />
              </marker>
              <linearGradient id="pl-tvc-future" x1="0" x2="1">
                <stop offset="0" stopColor="rgb(var(--pl-ink))" stopOpacity="0" />
                <stop offset="1" stopColor="rgb(var(--pl-ink))" stopOpacity="0.05" />
              </linearGradient>
            </defs>
            {tool !== "cursor" && <rect x={0} y={0} width={w} height={h} fill="transparent" />}
            {futureX < w && <rect x={Math.max(0, futureX)} y={0} width={w - Math.max(0, futureX)} height={h} fill="url(#pl-tvc-future)" pointerEvents="none" />}
            {startPos > 0 && x(startPos) > 0 && x(startPos) < w && (
              <g pointerEvents="none">
                <line x1={x(startPos) - slot / 2} x2={x(startPos) - slot / 2} y1={0} y2={h} className="pl-bt-startline" />
                <text x={x(startPos) - slot / 2 + 4} y={14} className="pl-bt-starttext">{tr("START")}</text>
              </g>
            )}
            {evMarks.map((m) => (
              <g key={m.e.id} className={`pl-tvc-ev is-${m.e.impact} ${evSel === m.e.id ? "is-on" : ""}`} onClick={() => setEvSel((s) => (s === m.e.id ? null : m.e.id))}>
                <line x1={m.X} x2={m.X} y1={0} y2={h - 22 - m.stack * 18} className="pl-tvc-evline" />
                <rect x={m.X - 15} y={h - 20 - m.stack * 18} width={30} height={15} rx={4} className="pl-tvc-evbox" />
                <text x={m.X} y={h - 9 - m.stack * 18} textAnchor="middle" className="pl-tvc-evtext">{m.e.currency}</text>
                <title>{`${m.e.currency} · ${m.e.title}`}</title>
              </g>
            ))}
            {showClosed && trades.filter((t) => t.exit != null && t.closeT! <= live.t).map((t) => {
              const xa = x(barPos(times, t.openT, step));
              const xb = x(barPos(times, t.closeT!, step));
              if (xb < 0 || xa > w) return null;
              const win = rMultiple(t, t.exit!) > 0;
              return <line key={t.id} x1={xa} y1={y(t.entry)} x2={xb} y2={y(t.exit!)} className={`pl-tvc-done ${win ? "is-win" : "is-loss"}`} pointerEvents="none" />;
            })}
            {openSelLast.map((t) => renderTrade(t))}
            {onLevel && tool === "cursor" && openSelLast.flatMap((t) => (["sl", "tp"] as const).map((which) => {
              const v = which === "sl" ? (t.noStop ? null : t.sl) : t.tp;
              if (v == null) return null;
              const [bx1, bx2] = tradeBox(t);
              return <line key={`${t.id}-${which}`} x1={bx1} x2={bx2} y1={y(v)} y2={y(v)} className="pl-tvc-hitline is-level" data-hit="level" data-id={t.id} data-which={which} />;
            }))}
            {!hidden && drawings.filter((d) => shownOn(d, step)).map((d) => renderDrawing(d))}
            {draft && renderDrawing(draft, true)}
          </svg>
        )}
        {evOpen && (
          <div className="pl-tvc-evtip" style={{ left: Math.min(Math.max(8, evOpen.X - 120), Math.max(8, w - 248)), bottom: Math.max(8, ((size.height > 0 ? size.height : height)) - h + 30 + evOpen.stack * 18) }}>
            <button type="button" className="pl-tvc-evclose" onClick={() => setEvSel(null)} aria-label={tr("Close")}>×</button>
            <b><span className={`pl-impact is-${evOpen.e.impact}`} aria-hidden /> {evOpen.e.currency} · {tr(evOpen.e.title)}</b>
            <em>{when(evOpen.e.t, "M15", true, timeZone, h12)}{evOpen.e.t > Math.floor(Date.now() / 1000) ? ` · ${tr("upcoming")}` : ""}</em>
            <span>
              {evOpen.e.actual != null && <>{tr("Actual")} <i>{evOpen.e.actual}</i> </>}
              {evOpen.e.forecast != null && <>{tr("Forecast")} <i>{evOpen.e.forecast}</i> </>}
              {evOpen.e.previous != null && <>{tr("Previous")} <i>{evOpen.e.previous}</i></>}
            </span>
          </div>
        )}
        {tool !== "cursor" && (
          <div className="pl-rc-hint">
            {draft?.c ? tr(tool === "barspattern" ? "Tap where the copy goes" : "Tap the third point") : tool === "ghost" ? tr("Sketch the path price could take") : tool === "brush" ? tr("Draw with your finger") : draft ? tr("Tap the second point")
              : isPosition(tool) ? tr("Tap where you want to enter")
              : tool === "text" ? tr("Tap where the note goes")
              : twoPoint(tool) ? tr("Tap or drag on the chart to draw")
              : tr("Tap on the chart to place the line")}
          </div>
        )}
        {placeBtn}
        {tradeBar}
        {pickBar?.active && w > 0 && (() => {
          const at = (x: number) => {
            const lg = chart?.timeScale().coordinateToLogical(x);
            if (lg == null) return null;
            const i = Math.min(shown.length - 1, Math.max(0, Math.round(lg)));
            return shown[i] ?? null;
          };
          const hov = pickX != null ? at(pickX) : null;
          const hx = hov ? x(barPos(times, hov.t, step)) : null;
          return (
            <div className="pl-tvc-pick" style={{ width: w, height: h }}
              onPointerMove={(e) => setPickX(e.clientX - e.currentTarget.getBoundingClientRect().left)}
              onPointerLeave={() => setPickX(null)}
              onClick={(e) => { const k = at(e.clientX - e.currentTarget.getBoundingClientRect().left); if (k) pickBar.onPick(k.t); }}>
              {hov && hx != null && (
                <>
                  <i className="pl-tvc-pick-line" style={{ left: hx }} />
                  <span className="pl-tvc-pick-tag" style={{ left: Math.min(Math.max(hx, 70), w - 70) }}>⟲ {when(hov.t, tf, true, timeZone, h12)}</span>
                  <i className="pl-tvc-pick-shade" style={{ left: hx, width: Math.max(0, w - hx) }} />
                </>
              )}
            </div>
          );
        })()}
        {favTools.length > 0 && !favBar.hidden && (
          <div ref={favRef} className={`pl-tvc-favbar ${favBar.vert ? "is-vert" : ""} ${favBar.fx != null ? "is-moved" : ""}`} role="toolbar" aria-label={tr("Favourite tools")}
            style={favBar.fx != null && favBar.fy != null ? { left: `${favBar.fx * 100}%`, top: `${favBar.fy * 100}%` } : undefined}>
            <button type="button" className="pl-tvc-grip" title={tr("Drag to move")} aria-label={tr("Drag to move")} onPointerDown={startFavDrag} onDoubleClick={() => setFavBar({ fx: undefined, fy: undefined })}>
              <svg viewBox="0 0 10 18" width="8" height="16" aria-hidden fill="currentColor"><circle cx="3" cy="4" r="1.3" /><circle cx="7" cy="4" r="1.3" /><circle cx="3" cy="9" r="1.3" /><circle cx="7" cy="9" r="1.3" /><circle cx="3" cy="14" r="1.3" /><circle cx="7" cy="14" r="1.3" /></svg>
            </button>
            {favTools.map((t) => {
              const g = GROUPS.find((x) => x.tools.includes(t));
              return (
                <button key={`fb-${t}`} type="button" className={tool === t ? "is-on" : ""} aria-pressed={tool === t} title={tr(TOOL_LABEL[t])} aria-label={tr(TOOL_LABEL[t])}
                  onClick={() => { if (tool === t) { setTool("cursor"); setDraft(null); return; } setTool(t); if (g) setGroupTool((m) => ({ ...m, [g.id]: t })); setDraft(null); setSelected(null); setFlyout(null); }}>
                  {TV_ICONS[t]}
                </button>
              );
            })}
            <i className="pl-tvc-favsep" />
            <button type="button" className="is-small" title={tr(favBar.vert ? "Lay out in a row" : "Lay out in a column")} aria-label={tr(favBar.vert ? "Lay out in a row" : "Lay out in a column")} onClick={() => setFavBar({ vert: !favBar.vert || undefined })}>
              <svg viewBox="0 0 20 20" width="16" height="16" aria-hidden fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round">{favBar.vert ? <path d="M3 10h14M13 6l4 4-4 4" /> : <path d="M10 3v14M6 13l4 4 4-4" />}</svg>
            </button>
            <button type="button" className="is-small" title={tr("Hide favourites bar")} aria-label={tr("Hide favourites bar")} onClick={() => setFavBar({ hidden: true })}>
              <svg viewBox="0 0 20 20" width="16" height="16" aria-hidden fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round"><path d="M5 5l10 10M15 5L5 15" /></svg>
            </button>
          </div>
        )}
        {editBar}
        {shotMsg && <div className="pl-tvc-toast" role="status">{shotMsg}</div>}
        {countdown && look.lastLabel && main && w > 0 && (() => {
          const left = tf === "MN" ? Math.floor(Date.UTC(new Date(live.t * 1000).getUTCFullYear(), new Date(live.t * 1000).getUTCMonth() + 1, 1) / 1000) - nowSec : live.t + step - nowSec;
          const yy = main.priceToCoordinate(live.c);
          if (left <= 0 || left > step * 1.2 || yy == null || yy < 0 || yy > h) return null;
          const dd = Math.floor(left / 86400);
          const hh = Math.floor((left % 86400) / 3600);
          const mm = Math.floor((left % 3600) / 60);
          const ss = left % 60;
          const txt = dd ? `${dd}d ${String(hh).padStart(2, "0")}h` : `${hh ? `${String(hh).padStart(2, "0")}:` : ""}${String(mm).padStart(2, "0")}:${String(ss).padStart(2, "0")}`;
          const up = live.c >= live.o;
          // The last price label's colour, with text that stays readable on it (white candles too).
          const bg = up ? (look.bodyOn ? look.upBody : look.upBorder) : (look.bodyOn ? look.downBody : look.downBorder);
          return (
            <div className="pl-tvc-countdown" title={tr("Time until this candle closes")}
              style={{ left: w + 1, top: yy + 10, width: Math.max(40, (chart?.priceScale("right").width() ?? 60) - 2), background: bg, color: isLight(bg) ? "#131722" : "#ffffff", boxShadow: isLight(bg) ? "inset 0 0 0 1px rgba(19,23,34,0.25)" : undefined }}>
              {txt}
            </div>
          );
        })()}
        {settingsOpen && (
          <ChartSettings look={look} setLook={setLook} style={curStyle} setStyle={setStyle} dark={dark}
            hasEvents={!!events} templates={templates}
            onSaveTemplate={(name) => setTemplates(saveTemplate(templates, name, look))}
            onDeleteTemplate={(name) => setTemplates(templates.filter((t) => t.name !== name))}
            onClose={() => setSettingsOpen(false)} onMenu={() => { setSettingsOpen(false); setMenuOpen(true); }} />
        )}
        {menuOpen && (
          <ChartMenu canUndo={hist.current.past.length > 0 || pendingSnap.current != null} canRedo={hist.current.future.length > 0} onUndo={undo} onRedo={redo}
            onShot={() => { setMenuOpen(false); void screenshot(); }}
            style={curStyle} setStyle={setStyle}
            onClose={() => setMenuOpen(false)}
            items={[
              { label: "Indicators", icon: <span className="pl-tvc-menu-fx">ƒx</span>, onClick: () => { setMenuOpen(false); setStudiesOpen(true); } },
              { label: "Object tree", icon: TV_ICONS.tree, value: String(drawings.length), onClick: () => { setMenuOpen(false); setObjSel([]); setObjsOpen(true); } },
              { label: hidden ? "Show all drawings" : "Hide all drawings", icon: hidden ? TV_ICONS.eyeOff : TV_ICONS.eye, onClick: () => { setHidden((v) => !v); setSelected(null); setMenuOpen(false); } },
              { label: locked ? "Unlock all drawings" : "Lock all drawings", icon: locked ? TV_ICONS.lock : TV_ICONS.unlock, onClick: () => { setLocked((v) => !v); setSelected(null); setMenuOpen(false); } },
              { label: "Reset chart view", icon: TV_ICONS.reset, onClick: () => { resetView(); setMenuOpen(false); } },
              { label: "Chart settings", icon: TV_ICONS.gear, onClick: () => { setMenuOpen(false); setSettingsOpen(true); } },
            ]} />
        )}
        {objsOpen && (() => {
          const list = drawings.filter((d) => objFilter === "all" || isPosition(d.type));
          const ids = list.map((d) => d.id);
          const allOn = ids.length > 0 && ids.every((id) => objSel.includes(id));
          const sel = objSel.filter((id) => drawings.some((d) => d.id === id));
          const when = (t: number) => new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit", hour12: h12, timeZone: isDayTf(tf) ? "UTC" : timeZone }).format(t * 1000);
          const remove = (rm: string[]) => {
            setDrawings((ds) => ds.filter((d) => !rm.includes(d.id)));
            setObjSel((s0) => s0.filter((id) => !rm.includes(id)));
            if (selected && rm.includes(selected)) setSelected(null);
          };
          const setHid = (hid: string[], v: boolean) => {
            setDrawings((ds) => ds.map((d) => (hid.includes(d.id) ? { ...d, hidden: v || undefined } : d)));
            if (v && selected && hid.includes(selected)) setSelected(null);
          };
          return (
            <div className="pl-rc-studies pl-tvc-settings pl-tvc-posset pl-tvc-objs" role="dialog" aria-label={tr("Object tree")}>
              <div className="pl-rc-studies-head"><b>{tr("Object tree")}</b><button type="button" onClick={() => setObjsOpen(false)} aria-label={tr("Close")}>✕</button></div>
              <div className="pl-seg">
                {(["all", "pos"] as const).map((f) => (
                  <button key={f} type="button" className={objFilter === f ? "is-on" : ""} aria-pressed={objFilter === f} onClick={() => { setObjFilter(f); setObjSel([]); }}>
                    {tr(f === "all" ? "All drawings" : "Positions")} ({f === "all" ? drawings.length : drawings.filter((d) => isPosition(d.type)).length})
                  </button>
                ))}
              </div>
              {list.length === 0 ? <p className="pl-tvc-empty">{tr(objFilter === "pos" ? "No positions on the chart." : "No drawings on the chart.")}</p> : (
                <>
                  <div className="pl-tvc-objbar">
                    <label className="pl-rc-study"><input type="checkbox" checked={allOn} onChange={(e) => setObjSel(e.target.checked ? ids : [])} aria-label={tr("Select all")} /><span>{tr("Select all")}</span></label>
                    <span className="pl-tvc-objact">
                      <button type="button" className="pl-btn" disabled={!sel.length} onClick={() => setHid(sel, true)}>{tr("Hide")}</button>
                      <button type="button" className="pl-btn" disabled={!sel.length} onClick={() => setHid(sel, false)}>{tr("Show")}</button>
                      <button type="button" className="pl-btn is-danger" disabled={!sel.length} onClick={() => remove(sel)}>{tr("Delete")}{sel.length ? ` (${sel.length})` : ""}</button>
                    </span>
                  </div>
                  <ul className="pl-tvc-objlist">
                    {list.slice().reverse().map((d) => {
                      const pos = isPosition(d.type) && d.b;
                      const res = pos ? outcome(d) : null;
                      return (
                        <li key={d.id} className={`${d.hidden ? "is-hidden" : ""} ${selected === d.id ? "is-sel" : ""}`}>
                          <input type="checkbox" checked={objSel.includes(d.id)} aria-label={tr("Select")} onChange={(e) => setObjSel((s0) => (e.target.checked ? [...s0, d.id] : s0.filter((id) => id !== d.id)))} />
                          <span className="pl-tvc-objicon" style={{ color: pos ? (d.type === "long" ? "#089981" : "#f23645") : d.color }}>{TV_ICONS[d.type as keyof typeof TV_ICONS] ?? TV_ICONS.trend}</span>
                          <button type="button" className="pl-tvc-objname" disabled={d.hidden} onClick={() => setSelected(d.id)}>
                            <b>{tr(TOOL_LABEL[d.type])}</b>
                            <small>{pos ? `${fmt(d.a.p)} · SL ${fmt(d.sl!)} · TP ${fmt(d.tp!)}` : `${fmt(d.a.p)} · ${when(d.a.t)}`}</small>
                          </button>
                          {res?.closed && <span className={`pl-tvc-objres ${res.win ? "is-win" : "is-loss"}`}>{tr(res.win ? "Target hit" : "Stop hit")}</span>}
                          {pos && <button type="button" className="pl-tvc-objbtn" title={tr("Position settings")} aria-label={tr("Position settings")} onClick={() => { setObjsOpen(false); setSelected(d.id); setPosOpen(d.id); }}>{TV_ICONS.gear}</button>}
                          <button type="button" className="pl-tvc-objbtn" title={tr(d.hidden ? "Show" : "Hide")} aria-label={tr(d.hidden ? "Show" : "Hide")} onClick={() => setHid([d.id], !d.hidden)}>{d.hidden ? TV_ICONS.eyeOff : TV_ICONS.eye}</button>
                          <button type="button" className="pl-tvc-objbtn is-danger" title={tr("Delete")} aria-label={tr("Delete")} onClick={() => remove([d.id])}>{TV_ICONS.trash}</button>
                        </li>
                      );
                    })}
                  </ul>
                </>
              )}
              <b className="pl-tvc-sub">{tr("Trades on the chart")}</b>
              <label className="pl-rc-study"><input type="checkbox" checked={showClosed} onChange={(e) => setShowClosed(e.target.checked)} /><span>{tr("Show closed trades (arrows and lines)")}</span></label>
            </div>
          );
        })()}
        {posDraw && (
          <div className="pl-rc-studies pl-tvc-settings pl-tvc-posset" role="dialog" aria-label={tr("Position settings")}>
            <div className="pl-rc-studies-head"><b>{tr(posDraw.type === "long" ? "Long position" : "Short position")}</b><button type="button" onClick={() => setPosOpen(null)} aria-label={tr("Close")}>✕</button></div>
            <div className="pl-tvc-tabs" role="tablist">
              {(["inputs", "style", "pnl"] as const).map((tb) => (
                <button key={tb} type="button" role="tab" aria-selected={posTab === tb} className={posTab === tb ? "is-on" : ""} onClick={() => setPosTab(tb)}>{tr(tb === "inputs" ? "Inputs" : tb === "style" ? "Style" : "P&L label")}</button>
              ))}
            </div>
            {posTab === "inputs" ? (() => {
              const d = posDraw;
              const long = d.type === "long";
              const dir = long ? 1 : -1;
              const unit = d.risk != null ? "$" : "%";
              const acct = d.acct ?? accountSize ?? null;
              const amt = amountOf(d);
              const riskPips = Math.abs(d.a.p - d.sl!) / inst.pip;
              const rewardPips = Math.abs(d.tp! - d.a.p) / inst.pip;
              const perLotPip = pipValueUsd(inst.id, 1, d.a.p);
              const qty = amt && perLotPip && riskPips ? Math.floor((amt / (riskPips * perLotPip)) * 100) / 100 : null;
              const r2 = (v: number) => +v.toFixed(inst.digits);
              return (
                <div className="pl-tvc-form">
                  <label><span>{tr("Account size")}</span><NumField label={tr("Account size")} value={acct} min={0} onCommit={(v) => updatePos({ acct: v && v > 0 ? v : undefined })} /></label>
                  <label>
                    <span>{tr("Risk")}</span>
                    <span className="pl-tvc-inline">
                      <NumField label={tr("Risk")} min={0} value={unit === "$" ? d.risk ?? null : d.riskPct ?? null}
                        onCommit={(v) => updatePos(unit === "$" ? { risk: v && v > 0 ? v : undefined, riskPct: undefined } : { riskPct: v && v > 0 && v <= 100 ? v : undefined, risk: undefined })} />
                      <select aria-label={tr("Risk unit")} value={unit} onChange={(e) => updatePos(e.target.value === "$" ? { risk: amt ?? undefined, riskPct: undefined } : { riskPct: acct && amt ? Math.round((amt / acct) * 10000) / 100 : 1, risk: undefined })}>
                        <option value="%">%</option><option value="$">$</option>
                      </select>
                    </span>
                  </label>
                  <label><span>{tr("Entry price")}</span><NumField label={tr("Entry price")} step={inst.pip / 10} value={d.a.p} onCommit={(v) => v && v > 0 && updatePos({ a: { ...d.a, p: r2(v) }, b: { ...d.b!, p: r2(v) } })} /></label>
                  <b className="pl-tvc-sub">{tr("Profit level")}</b>
                  <div className="pl-tvc-pair">
                    <label><span>{tr("Price")}</span><NumField label={tr("Target price")} step={inst.pip / 10} value={d.tp!} onCommit={(v) => v && (long ? v > d.a.p : v < d.a.p) && updatePos({ tp: r2(v) })} /></label>
                    <label><span>{tr("Pips")}</span><NumField label={tr("Target pips")} step={0.1} value={+rewardPips.toFixed(1)} onCommit={(v) => v && v > 0 && updatePos({ tp: r2(d.a.p + dir * v * inst.pip) })} /></label>
                  </div>
                  <b className="pl-tvc-sub">{tr("Stop level")}</b>
                  <div className="pl-tvc-pair">
                    <label><span>{tr("Price")}</span><NumField label={tr("Stop price")} step={inst.pip / 10} value={d.sl!} onCommit={(v) => v && (long ? v < d.a.p : v > d.a.p) && updatePos({ sl: r2(v) })} /></label>
                    <label><span>{tr("Pips")}</span><NumField label={tr("Stop pips")} step={0.1} value={+riskPips.toFixed(1)} onCommit={(v) => v && v > 0 && updatePos({ sl: r2(d.a.p - dir * v * inst.pip) })} /></label>
                  </div>
                  <div className="pl-tvc-summary">
                    <span>{tr("Risk")} <b>{amt != null ? `$${amt.toFixed(2)}` : "–"}</b></span>
                    <span>{tr("Reward")} <b>{amt != null ? `$${(amt * (rewardPips / (riskPips || 1))).toFixed(2)}` : "–"}</b></span>
                    <span>{tr("Qty")} <b>{qty ?? "–"}</b></span>
                    <span>R:R <b>{(rewardPips / (riskPips || 1)).toFixed(2)}</b></span>
                  </div>
                </div>
              );
            })() : posTab === "pnl" ? (() => {
              const st = posStyle(posDraw.ps, posDefault);
              const setPs = (patch: PosStyle) => updatePos({ ps: { ...(posDraw.ps ?? {}), ...patch } });
              const swatch = (k: "win" | "loss" | "idle", label: string) => (
                <label className="pl-tvc-swatch"><span>{tr(label)}</span><span className="pl-tvc-colorpick"><input type="color" value={st[k]} onChange={(e) => setPs({ [k]: e.target.value })} aria-label={tr(label)} /></span></label>
              );
              return (
                <div className="pl-tvc-form">
                  <div className="pl-tvc-pnlprev" style={{ background: hexA(st.win, st.pop), color: st.ptxt, fontSize: st.pfs }}>
                    {[st.pnl ? "Closed P&L: 1,500.00" : null, st.qty ? "Qty: 2.49" : null, st.rr ? "Risk/Reward Ratio: 3.00" : null].filter(Boolean).map((l) => <span key={l}>{l}</span>)}
                  </div>
                  <div className="pl-tvc-swatches">
                    {swatch("win", "In profit")}
                    {swatch("loss", "In loss")}
                    {swatch("idle", "Not started")}
                  </div>
                  <label className="pl-tvc-range"><span>{tr("Label opacity")} <b>{Math.round(st.pop * 100)}%</b></span>
                    <input type="range" min={20} max={100} step={5} value={Math.round(st.pop * 100)} onChange={(e) => setPs({ pop: Number(e.target.value) / 100 })} />
                  </label>
                  <div className="pl-tvc-set-row">
                    <span>{tr("Text")}</span>
                    <label className="pl-tvc-colorpick"><input type="color" value={st.ptxt} onChange={(e) => setPs({ ptxt: e.target.value })} aria-label={tr("P&L text colour")} /></label>
                    <select aria-label={tr("P&L font size")} value={st.pfs} onChange={(e) => setPs({ pfs: Number(e.target.value) })}>
                      {[9, 10, 11, 12, 13, 14, 16, 18].map((n) => <option key={n} value={n}>{n}</option>)}
                    </select>
                  </div>
                  <b className="pl-tvc-sub">{tr("Show")}</b>
                  <label className="pl-rc-study"><input type="checkbox" checked={st.pnl} onChange={(e) => setPs({ pnl: e.target.checked })} /><span>{tr("P&L (open / closed)")}</span></label>
                  <label className="pl-rc-study"><input type="checkbox" checked={st.qty} onChange={(e) => setPs({ qty: e.target.checked })} /><span>{tr("Quantity")}</span></label>
                  <label className="pl-rc-study"><input type="checkbox" checked={st.rr} onChange={(e) => setPs({ rr: e.target.checked })} /><span>{tr("Risk/reward ratio")}</span></label>
                  <label className="pl-rc-study"><input type="checkbox" checked={st.shade} onChange={(e) => setPs({ shade: e.target.checked })} /><span>{tr("Shade the move")}</span></label>
                  <div className="pl-tvc-set-row is-actions">
                    <button type="button" className="pl-btn" onClick={() => savePosDefault(cleanPosStyle(st) ?? null)}>{tr("Save as default")}</button>
                    <button type="button" className="pl-btn" onClick={() => updatePos({ ps: undefined })}>{tr("Reset")}</button>
                  </div>
                </div>
              );
            })() : (() => {
              const st = posStyle(posDraw.ps, posDefault);
              const setPs = (patch: PosStyle) => updatePos({ ps: { ...(posDraw.ps ?? {}), ...patch } });
              return (
                <div className="pl-tvc-form">
                  <div className="pl-tvc-set-row">
                    <span>{tr("Target")}</span>
                    <label className="pl-tvc-colorpick"><input type="color" value={st.tp} onChange={(e) => setPs({ tp: e.target.value })} aria-label={tr("Target colour")} /></label>
                    <span>{tr("Stop")}</span>
                    <label className="pl-tvc-colorpick"><input type="color" value={st.sl} onChange={(e) => setPs({ sl: e.target.value })} aria-label={tr("Stop colour")} /></label>
                  </div>
                  <label className="pl-tvc-range"><span>{tr("Opacity")} <b>{Math.round(st.op * 100)}%</b></span>
                    <input type="range" min={5} max={80} step={5} value={Math.round(st.op * 100)} onChange={(e) => setPs({ op: Number(e.target.value) / 100 })} />
                  </label>
                  <div className="pl-tvc-set-row">
                    <span>{tr("Entry line")}</span>
                    <label className="pl-tvc-colorpick"><input type="color" value={st.line} onChange={(e) => setPs({ line: e.target.value })} aria-label={tr("Entry line colour")} /></label>
                    {LINE_WIDTHS.map((n) => (
                      <button key={n} type="button" className={`pl-tvc-wbtn ${st.lw === n ? "is-on" : ""}`} aria-label={`${tr("Thickness")} ${n}`} onClick={() => setPs({ lw: n })}>
                        <svg viewBox="0 0 24 24" width="20" height="20" aria-hidden><line x1="4" x2="20" y1="12" y2="12" stroke="currentColor" strokeWidth={n} strokeLinecap="round" /></svg>
                      </button>
                    ))}
                  </div>
                  <div className="pl-tvc-set-row">
                    <span>{tr("Text")}</span>
                    <label className="pl-tvc-colorpick"><input type="color" value={st.txt} onChange={(e) => setPs({ txt: e.target.value })} aria-label={tr("Text colour")} /></label>
                    <select aria-label={tr("Font size")} value={st.fs} onChange={(e) => setPs({ fs: Number(e.target.value) })}>
                      {[9, 10, 11, 12, 13, 14, 16, 18].map((n) => <option key={n} value={n}>{n}</option>)}
                    </select>
                  </div>
                  <div className="pl-tvc-set-row">
                    <span>{tr("Labels")}</span>
                    <div className="pl-seg">
                      {(["always", "selected", "never"] as const).map((v) => (
                        <button key={v} type="button" className={st.labels === v ? "is-on" : ""} aria-pressed={st.labels === v} onClick={() => setPs({ labels: v })}>{tr(v === "always" ? "Always" : v === "selected" ? "When selected" : "Never")}</button>
                      ))}
                    </div>
                  </div>
                  <label className="pl-tvc-range"><span>{tr("Label opacity")} <b>{Math.round(st.tagOp * 100)}%</b></span>
                    <input type="range" min={20} max={100} step={5} value={Math.round(st.tagOp * 100)} onChange={(e) => setPs({ tagOp: Number(e.target.value) / 100 })} />
                  </label>
                  <label className="pl-rc-study"><input type="checkbox" checked={st.compact} onChange={(e) => setPs({ compact: e.target.checked })} /><span>{tr("Compact stats")}</span></label>
                  <div className="pl-tvc-set-row is-actions">
                    <button type="button" className="pl-btn" onClick={() => savePosDefault(cleanPosStyle(st) ?? null)}>{tr("Save as default")}</button>
                    <button type="button" className="pl-btn" onClick={() => updatePos({ ps: undefined })}>{tr("Reset")}</button>
                  </div>
                </div>
              );
            })()}
          </div>
        )}
        {setDraw && (() => {
          const d = setDraw;
          const tab = drawSet!.tab;
          const tabs: DrawTab[] = ["style", ...(TEXTY.has(d.type) || canHaveText(d.type) ? ["text" as const] : []), "coords", "vis"];
          const capSel = (k: "capL" | "capR", label: string) => (
            <select aria-label={tr(label)} value={ds[k] ?? "none"} onChange={(e) => updDs({ [k]: e.target.value === "none" ? undefined : (e.target.value as LineCap) })}>
              {LINE_CAPS.map((c) => <option key={c} value={c}>{tr(c === "none" ? "Plain" : c === "arrow" ? "Arrow" : "Circle")}</option>)}
            </select>
          );
          const ds = d.ds ?? {};
          const extVal = ds.extL && ds.extR ? "both" : ds.extL ? "left" : ds.extR ? "right" : "none";
          const lvDefault = defaultLevels(d.type);
          const levels = ds.levels ?? lvDefault.map((v) => ({ v, on: true }));
          const setLevels = (lv: { v: number; on: boolean }[]) => updDs({ levels: lv });
          const lineOnly = !["text", "pricelabel", "arrowup", "arrowdown"].includes(d.type);
          const pts: ["a" | "b" | "c", string][] = isStroke(d.type) ? [] : [["a", "Point 1"], ...(d.b ? [["b", "Point 2"] as ["b", string]] : []), ...(d.c ? [["c", "Point 3"] as ["c", string]] : [])];
          const r2 = (v: number) => +v.toFixed(inst.digits);
          const movePt = (k: "a" | "b" | "c", q: Pt) => updDraw({ [k]: q } as Partial<Drawing>);
          const closeSet = (keep: boolean) => {
            if (!keep) setDrawings((all) => all.map((x) => (x.id === drawSet!.id ? drawSet!.orig : x)));
            setDrawSet(null);
          };
          return (
            <div className="pl-rc-studies pl-tvc-settings pl-tvc-posset pl-tvc-drawset" role="dialog" aria-label={tr("Drawing settings")}>
              <div className="pl-rc-studies-head">
                <b className="pl-tvc-settitle">{ds.name ?? tr(TOOL_LABEL[d.type as Tool] ?? "Drawing")}
                  <button type="button" className="pl-tvc-rename" title={tr("Rename")} aria-label={tr("Rename")} onClick={async () => { const n = await askText(tr("Name of this drawing"), ds.name ?? tr(TOOL_LABEL[d.type as Tool] ?? ""), 40); if (n != null) updDs({ name: n.trim().slice(0, 40) || undefined }); }}>✎</button>
                </b>
                <button type="button" onClick={() => closeSet(false)} aria-label={tr("Close")}>✕</button>
              </div>
              <div className="pl-tvc-tabs" role="tablist">
                {tabs.map((tb) => (
                  <button key={tb} type="button" role="tab" aria-selected={tab === tb} className={tab === tb ? "is-on" : ""} onClick={() => setDrawSet((o) => (o ? { ...o, tab: tb } : o))}>
                    {tr(tb === "style" ? "Style" : tb === "text" ? "Text" : tb === "coords" ? "Coordinates" : "Visibility")}
                  </button>
                ))}
              </div>
              {tab === "style" && (
                <div className="pl-tvc-form">
                  <div className="pl-tvc-set-row">
                    <span>{tr(lineOnly ? "Line" : "Colour")}</span>
                    <label className="pl-tvc-colorpick"><input type="color" value={d.color} onChange={(e) => updDraw({ color: e.target.value })} aria-label={tr("Line colour")} /></label>
                    {lineOnly && <select aria-label={tr("Thickness")} value={d.width ?? 1} onChange={(e) => updDraw({ width: Number(e.target.value) as Drawing["width"] })}>
                      {LINE_WIDTHS.map((n) => <option key={n} value={n}>{n}px</option>)}
                    </select>}
                    {lineOnly && <select aria-label={tr("Line style")} value={d.dash ?? "solid"} onChange={(e) => updDraw({ dash: e.target.value as Drawing["dash"] })}>
                      {LINE_DASHES.map((x) => <option key={x} value={x}>{tr(x === "solid" ? "Solid" : x === "dashed" ? "Dashed" : "Dotted")}</option>)}
                    </select>}
                  </div>
                  {FILLABLE.has(d.type) && <>
                    <div className="pl-tvc-set-row">
                      <label className="pl-rc-study"><input type="checkbox" checked={!ds.noFill} onChange={(e) => updDs({ noFill: e.target.checked ? undefined : true })} /><span>{tr("Background")}</span></label>
                      <label className="pl-tvc-colorpick"><input type="color" value={ds.fill ?? d.color} onChange={(e) => updDs({ fill: e.target.value, noFill: undefined })} aria-label={tr("Background colour")} /></label>
                    </div>
                    <label className="pl-tvc-range"><span>{tr("Opacity")} <b>{Math.round((ds.fillOp ?? 0.12) * 100)}%</b></span>
                      <input type="range" min={0} max={100} step={5} value={Math.round((ds.fillOp ?? 0.12) * 100)} onChange={(e) => updDs({ fillOp: Number(e.target.value) / 100, noFill: undefined })} />
                    </label>
                  </>}
                  {LINE_TOOLS.has(d.type) && (
                    <div className="pl-tvc-set-row">
                      <span>{tr("Line ends")}</span>
                      {capSel("capL", "Left end")}
                      {capSel("capR", "Right end")}
                    </div>
                  )}
                  {(EXTENDABLE.has(d.type) || d.type === "fib") && (
                    <div className="pl-tvc-set-row">
                      <span>{tr("Extend")}</span>
                      <select aria-label={tr("Extend")} value={extVal} onChange={(e) => { const v = e.target.value; updDs({ extL: v === "left" || v === "both" || undefined, extR: v === "right" || v === "both" || undefined }); }}>
                        <option value="none">{tr("Don't extend")}</option>
                        <option value="left">{tr("Extend left")}</option>
                        <option value="right">{tr("Extend right")}</option>
                        <option value="both">{tr("Extend both ways")}</option>
                      </select>
                    </div>
                  )}
                  {LINE_TOOLS.has(d.type) && (
                    <div className="pl-tvc-set-row">
                      <label className="pl-rc-study"><input type="checkbox" checked={!!ds.mid} onChange={(e) => updDs({ mid: e.target.checked || undefined })} /><span>{tr("Middle point")}</span></label>
                      <label className="pl-rc-study"><input type="checkbox" checked={!!ds.plabels} onChange={(e) => updDs({ plabels: e.target.checked || undefined })} /><span>{tr("Price labels")}</span></label>
                    </div>
                  )}
                  {STATS_TOOLS.has(d.type) && <>
                    <b className="pl-tvc-sub">{tr("Info")}</b>
                    <div className="pl-tvc-stats">
                      {STAT_KEYS.map((k) => {
                        const on = statsOf(d).includes(k);
                        return (
                          <label key={k} className="pl-rc-study"><input type="checkbox" checked={on} onChange={(e) => { const cur = statsOf(d); updDs({ stats: e.target.checked ? STAT_KEYS.filter((x) => x === k || cur.includes(x)) : cur.filter((x) => x !== k) }); }} /><span>{tr(STAT_LABEL[k])}</span></label>
                        );
                      })}
                    </div>
                    <div className="pl-tvc-set-row">
                      <span>{tr("Stats position")}</span>
                      <select aria-label={tr("Stats position")} value={ds.statsPos ?? (d.type === "info" ? "right" : "center")} onChange={(e) => updDs({ statsPos: e.target.value as "left" | "center" | "right" })}>
                        <option value="left">{tr("Left")}</option>
                        <option value="center">{tr("Center")}</option>
                        <option value="right">{tr("Right")}</option>
                      </select>
                    </div>
                    <label className="pl-rc-study"><input type="checkbox" checked={!ds.statsHover} onChange={(e) => updDs({ statsHover: e.target.checked ? undefined : true })} /><span>{tr("Always show stats")}</span></label>
                  </>}
                  {d.type === "fibext" && <label className="pl-rc-study"><input type="checkbox" checked={!!ds.extR} onChange={(e) => updDs({ extR: e.target.checked || undefined })} /><span>{tr("Extend right")}</span></label>}
                  {HAS_LEVELS.has(d.type) && <>
                    <label className="pl-rc-study"><input type="checkbox" checked={ds.labels !== false} onChange={(e) => updDs({ labels: e.target.checked ? undefined : false })} /><span>{tr("Show level labels")}</span></label>
                    {ds.labels !== false && <>
                      <div className="pl-tvc-set-row">
                        <span>{tr("Labels")}</span>
                        <div className="pl-seg" role="group" aria-label={tr("Label position")}>
                          {(["left", "right"] as const).map((v) => (
                            <button key={v} type="button" className={(ds.lblH ?? "left") === v ? "is-on" : ""} aria-pressed={(ds.lblH ?? "left") === v} onClick={() => updDs({ lblH: v === "left" ? undefined : v })}>{tr(v === "left" ? "Left" : "Right")}</button>
                          ))}
                        </div>
                        <div className="pl-seg" role="group" aria-label={tr("Label height")}>
                          {(["top", "middle", "bottom"] as const).map((v) => (
                            <button key={v} type="button" className={(ds.lblV ?? "top") === v ? "is-on" : ""} aria-pressed={(ds.lblV ?? "top") === v} onClick={() => updDs({ lblV: v === "top" ? undefined : v })}>{tr(v === "top" ? "Above" : v === "middle" ? "On line" : "Below")}</button>
                          ))}
                        </div>
                      </div>
                      <div className="pl-tvc-set-row">
                        <label className="pl-rc-study"><input type="checkbox" checked={!ds.noValues} onChange={(e) => updDs({ noValues: e.target.checked ? undefined : true })} /><span>{tr("Levels")}</span></label>
                        <label className="pl-rc-study"><input type="checkbox" checked={!ds.noPrices} onChange={(e) => updDs({ noPrices: e.target.checked ? undefined : true })} /><span>{tr("Prices")}</span></label>
                      </div>
                    </>}
                    <b className="pl-tvc-sub">{tr("Levels")}</b>
                    <div className="pl-tvc-levels">
                      {levels.map((l, i) => (
                        <span key={i} className={`pl-tvc-level ${l.on ? "" : "is-off"}`}>
                          <input type="checkbox" checked={l.on} aria-label={`${tr("Level")} ${l.v}`} onChange={(e) => setLevels(levels.map((x, j) => (j === i ? { ...x, on: e.target.checked } : x)))} />
                          <NumField label={tr("Level")} step={0.001} value={l.v} onCommit={(v) => v != null && v >= -10 && v <= 10 && setLevels(levels.map((x, j) => (j === i ? { ...x, v } : x)))} />
                          <button type="button" aria-label={tr("Remove level")} onClick={() => setLevels(levels.filter((_, j) => j !== i))}>✕</button>
                        </span>
                      ))}
                    </div>
                    <div className="pl-tvc-set-row is-actions">
                      {levels.length < 24 && <button type="button" className="pl-btn" onClick={() => setLevels([...levels, { v: levels.length ? +(Math.max(...levels.map((l) => l.v)) + 0.5).toFixed(3) : 0, on: true }])}>{tr("Add level")}</button>}
                      <button type="button" className="pl-btn" onClick={() => updDs({ levels: undefined })}>{tr("Reset levels")}</button>
                    </div>
                  </>}
                </div>
              )}
              {tab === "text" && (
                <div className="pl-tvc-form">
                  {(d.type === "text" || canHaveText(d.type)) && (
                    <label><span>{tr("Text")}</span>
                      <textarea className="pl-tvc-textarea" rows={3} maxLength={120} placeholder={tr("Add text")} value={d.text ?? ""}
                        onChange={(e) => (d.type === "text" ? e.target.value.trim() && updDraw({ text: e.target.value }) : updDraw({ text: e.target.value.trim() ? e.target.value : undefined }))} />
                    </label>
                  )}
                  <div className="pl-tvc-set-row">
                    <span>{tr("Text colour")}</span>
                    <label className="pl-tvc-colorpick"><input type="color" value={ds.txt ?? d.color} onChange={(e) => updDs({ txt: e.target.value })} aria-label={tr("Text colour")} /></label>
                    <select aria-label={tr("Font size")} value={ds.fs ?? (d.type === "text" ? 13 : 11)} onChange={(e) => updDs({ fs: Number(e.target.value) })}>
                      {[9, 10, 11, 12, 13, 14, 16, 18, 20, 24, 28].map((n) => <option key={n} value={n}>{n}</option>)}
                    </select>
                    {(d.type === "text" || canHaveText(d.type)) && <>
                      <button type="button" className={`pl-tvc-wbtn ${ds.bold ? "is-on" : ""}`} aria-pressed={!!ds.bold} aria-label={tr("Bold")} onClick={() => updDs({ bold: !ds.bold || undefined })}><b>B</b></button>
                      <button type="button" className={`pl-tvc-wbtn ${ds.italic ? "is-on" : ""}`} aria-pressed={!!ds.italic} aria-label={tr("Italic")} onClick={() => updDs({ italic: !ds.italic || undefined })}><i>I</i></button>
                    </>}
                  </div>
                  {d.type !== "text" && canHaveText(d.type) && (
                    <div className="pl-tvc-set-row">
                      <span>{tr("Text alignment")}</span>
                      <select aria-label={tr("Text position")} value={ds.txtV ?? (BOX_TOOLS.has(d.type) || FILLABLE.has(d.type) ? "inside" : "above")} onChange={(e) => updDs({ txtV: e.target.value as "inside" | "above" | "below" })}>
                        {(BOX_TOOLS.has(d.type) || FILLABLE.has(d.type) ? ["inside", "above", "below"] : ["above", "below"]).map((v) => <option key={v} value={v}>{tr(v === "inside" ? "Inside" : v === "above" ? "Above" : "Below")}</option>)}
                      </select>
                      <select aria-label={tr("Text alignment")} value={ds.txtH ?? "center"} onChange={(e) => updDs({ txtH: e.target.value as "left" | "center" | "right" })}>
                        <option value="left">{tr("Left")}</option>
                        <option value="center">{tr("Center")}</option>
                        <option value="right">{tr("Right")}</option>
                      </select>
                    </div>
                  )}
                </div>
              )}
              {tab === "coords" && (
                <div className="pl-tvc-form">
                  {pts.length === 0 && <p className="pl-tvc-note">{tr("A brush stroke is moved by dragging it on the chart.")}</p>}
                  {pts.map(([k, label]) => {
                    const q = d[k]!;
                    return (
                      <div key={k} className="pl-tvc-coord">
                        <b className="pl-tvc-sub">{tr(label)}</b>
                        <div className="pl-tvc-pair">
                          {d.type !== "vline" && <label><span>{tr("Price")}</span><NumField label={`${tr(label)} ${tr("Price")}`} step={inst.pip / 10} value={r2(q.p)} onCommit={(v) => v != null && v > 0 && movePt(k, { ...q, p: r2(v) })} /></label>}
                          {d.type !== "hline" && <label><span>{tr("Date")}</span>
                            <input type="datetime-local" className="pl-tvc-date" aria-label={`${tr(label)} ${tr("Date")}`} value={zonedInput(q.t, timeZone)}
                              onChange={(e) => { const t = fromZonedInput(e.target.value, timeZone); if (t != null) movePt(k, { ...q, t }); }} />
                          </label>}
                        </div>
                      </div>
                    );
                  })}
                  {pts.length > 0 && <p className="pl-tvc-note">{tr("Times are in the chart's time zone")} ({timeZone}).</p>}
                </div>
              )}
              {tab === "vis" && (
                <div className="pl-tvc-form">
                  <p className="pl-tvc-note">{tr("Show this drawing on:")}</p>
                  {TF_GROUPS.map((g) => (
                    <label key={g} className="pl-rc-study">
                      <input type="checkbox" checked={!(d.hideOn ?? []).includes(g)} onChange={(e) => {
                        const cur = d.hideOn ?? [];
                        const next = e.target.checked ? cur.filter((x) => x !== g) : [...cur, g];
                        updDraw({ hideOn: next.length ? TF_GROUPS.filter((x) => next.includes(x)) : undefined });
                      }} />
                      <span>{tr(TF_GROUP_LABEL[g])}</span>
                    </label>
                  ))}
                </div>
              )}
              <div className="pl-tvc-setfoot">
                <select className="pl-tvc-tplsel" aria-label={tr("Template")} value="" onChange={(e) => {
                  const v = e.target.value;
                  if (v === "save") setToolDef(d.type, d);
                  else if (v === "apply" && toolDefs[d.type]) { const t = toolDefs[d.type]!; updDraw({ color: t.color ?? d.color, width: t.width, dash: t.dash, ds: t.ds ? { ...t.ds } : undefined }); }
                  else if (v === "reset") updDraw({ width: undefined, dash: undefined, ds: undefined });
                  else if (v === "forget") setToolDef(d.type, null);
                }}>
                  <option value="">{tr("Template")} ▾</option>
                  <option value="save">{tr("Save as default")}</option>
                  {toolDefs[d.type] && <option value="apply">{tr("Apply default")}</option>}
                  {toolDefs[d.type] && <option value="forget">{tr("Forget default")}</option>}
                  <option value="reset">{tr("Reset look")}</option>
                </select>
                <button type="button" className="pl-btn" onClick={() => closeSet(false)}>{tr("Cancel")}</button>
                <button type="button" className="pl-btn pl-btn-primary" onClick={() => closeSet(true)}>{tr("Ok")}</button>
              </div>
            </div>
          );
        })()}
        {studiesOpen && (
          <div className="pl-rc-studies" role="dialog" aria-label={tr("Indicators")}>
            <div className="pl-rc-studies-head"><b>{tr("Chart type")}</b><button type="button" onClick={() => setStudiesOpen(false)} aria-label={tr("Close")}>✕</button></div>
            <div className="pl-rc-styles">
              {STYLES.map((st) => <button key={st.id} type="button" className={curStyle === st.id ? "is-on" : ""} aria-pressed={curStyle === st.id} onClick={() => setStyle(st.id)}>{tr(st.label)}</button>)}
            </div>
            <b>{tr("On the price")}</b>
            {studyRow("ema1", "EMA", true)}
            {studyRow("ema2", "EMA", true)}
            {studyRow("sma", "SMA", true)}
            {studyRow("bb", "Bollinger Bands", true)}
            <b>{tr("Below the chart")}</b>
            {studyRow("rsi", "RSI", true)}
            {studyRow("macd", "MACD (12, 26, 9)", false)}
            {studyRow("stoch", "Stochastic (14, 3, 3)", false)}
            {studyRow("atr", "ATR", true)}
          </div>
        )}
        {/* Bottom centre, as on most charting sites; at the right when the replay buttons sit in the middle. */}
        <div className={`pl-rc-zoom pl-tvc-zoom ${overlay ? "" : "is-center"}`} style={overlay
          ? { right: Math.max(8, size.width - w + 8), bottom: Math.max(8, ((size.height > 0 ? size.height : height + BOTTOM_H)) - h + 8) }
          : { left: Math.max(60, w / 2), bottom: Math.max(8, ((size.height > 0 ? size.height : height + BOTTOM_H)) - h + 8) }}>
          <button type="button" onClick={() => zoom(1.25)} aria-label={tr("Zoom out")} title={tr("Zoom out")}>−</button>
          <button type="button" onClick={() => zoom(0.8)} aria-label={tr("Zoom in")} title={tr("Zoom in")}>+</button>
          <button type="button" onClick={resetView} aria-label={tr("Reset the chart view")} title={tr("Reset the chart view")}>
            <svg viewBox="0 0 20 20" width="15" height="15" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden><path d="M4.5 10a5.5 5.5 0 1 0 1.7-4" /><path d="M4 3.5v3.2h3.2" /></svg>
          </button>
          {scrolledBack && <button type="button" className="is-latest" onClick={() => chartRef.current?.timeScale().scrollToRealTime()} aria-label={tr("Go to the latest candle")}>⇥</button>}
          {onFullscreen && (
            <button type="button" onClick={onFullscreen} aria-label={fill ? tr("Exit full screen") : tr("Full screen")} title={fill ? tr("Exit full screen") : tr("Full screen")}>
              {fill
                ? <svg viewBox="0 0 20 20" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" aria-hidden><path d="M8 3v5H3M12 3v5h5M8 17v-5H3M12 17v-5h5" /></svg>
                : <svg viewBox="0 0 20 20" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" aria-hidden><path d="M3 8V3h5M17 8V3h-5M3 12v5h5M17 12v5h-5" /></svg>}
            </button>
          )}
        </div>
        {crossY != null && crossY > 12 && crossY < h - 6 && tool === "cursor" && !plusMenu && mainRef.current && (
          <button type="button" className="pl-tvc-plus" style={{ left: w - 30, top: crossY - 12 }} title={tr("Actions at this price")} aria-label={tr("Actions at this price")}
            onPointerDown={(e) => { e.stopPropagation(); const p = mainRef.current?.coordinateToPrice(crossY); if (p != null) setPlusMenu({ price: Number(p), y: crossY }); }}>+</button>
        )}
        {plusMenu && <>
          <div className="pl-tvc-fly-back" onPointerDown={() => setPlusMenu(null)} />
          <div className="pl-tvc-plusmenu" role="menu" aria-label={tr("Actions at this price")} style={{ right: Math.max(8, size.width - w + 6), top: Math.min(Math.max(8, plusMenu.y - 10), Math.max(8, h - 150)) }}>
            <small>{fmt(plusMenu.price)}</small>
            {onAlert && (
              <button type="button" role="menuitem" onClick={() => {
                const price = plusMenu.price;
                setPlusMenu(null);
                onAlert(price).then((m) => setShotMsg(m), () => setShotMsg(tr("The alert could not be saved."))).finally(() => setTimeout(() => setShotMsg(null), 3000));
              }}>🔔 {tr("Add price alert")}</button>
            )}
            <button type="button" role="menuitem" onClick={() => {
              const price = plusMenu.price;
              setPlusMenu(null);
              finish({ id: newId(), type: "hline", a: { t: times[Math.min(ci, times.length - 1)], p: price }, color });
            }}>— {tr("Horizontal line")}</button>
            <button type="button" role="menuitem" onClick={() => {
              const txt = fmt(plusMenu.price);
              setPlusMenu(null);
              navigator.clipboard?.writeText(txt).then(() => { setShotMsg(`${tr("Copied")} ${txt}`); setTimeout(() => setShotMsg(null), 2000); }, () => {});
            }}>⧉ {tr("Copy price")}</button>
          </div>
        </>}
        <div className="pl-tvc-bottom" role="toolbar" aria-label={tr("Chart range and scale")}>
          <div className="pl-tvc-ranges">
            {RANGES.map((r) => (
              <button key={r} type="button" className={(activeRange ?? focus?.range) === r ? "is-on" : ""} aria-pressed={(activeRange ?? focus?.range) === r} onClick={() => pickRange(r)} title={tr("Show the last")+ " " + r}>{r}</button>
            ))}
          </div>
          <i className="pl-tvc-bsep" />
          <span className="pl-tvc-goto">
            <button type="button" className={dateOpen ? "is-on" : ""} aria-expanded={dateOpen} title={tr("Go to a date")} aria-label={tr("Go to a date")} onClick={() => setDateOpen((o) => !o)}>
              <svg viewBox="0 0 20 20" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" aria-hidden><rect x="3" y="4.5" width="14" height="12" rx="2" /><path d="M3 8.5h14M7 3v3M13 3v3M10 11.5v2.5h2" /></svg>
            </button>
            {dateOpen && (
              <form className="pl-tvc-gotobox" onSubmit={(e) => { e.preventDefault(); goToDate(); }}>
                <b>{tr("Go to a date")}</b>
                <input type="datetime-local" value={dateVal} onChange={(e) => setDateVal(e.target.value)} aria-label={tr("Date and time")} />
                <div>
                  <button type="button" className="pl-btn" onClick={() => setDateOpen(false)}>{tr("Cancel")}</button>
                  <button type="submit" className="pl-btn pl-btn-primary" disabled={!dateVal}>{tr("Go")}</button>
                </div>
              </form>
            )}
          </span>
          <button type="button" title={tr("Undo") + " (Ctrl+Z)"} aria-label={tr("Undo")} onClick={() => undo()}>
            <svg viewBox="0 0 20 20" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden><path d="M7.5 5L4 8.5 7.5 12" /><path d="M4 8.5h8a4 4 0 0 1 0 8H9" /></svg>
          </button>
          <button type="button" title={tr("Redo") + " (Ctrl+Y)"} aria-label={tr("Redo")} onClick={() => redo()}>
            <svg viewBox="0 0 20 20" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden><path d="M12.5 5L16 8.5 12.5 12" /><path d="M16 8.5H8a4 4 0 0 0 0 8h3" /></svg>
          </button>
          <span className="pl-tvc-bfill" />
          {clock && nowMs > 0 && <span className="pl-tvc-clock" title={tzProp}>{new Date(nowMs).toLocaleTimeString("en-GB", { timeZone: tzProp })} {utcOffsetLabel(tzProp, new Date(nowMs))}</span>}
          <i className="pl-tvc-bsep" />
          <button type="button" className={scaleMode === "pct" ? "is-on" : ""} aria-pressed={scaleMode === "pct"} title={tr("Percent scale")} aria-label={tr("Percent scale")} onClick={() => setScaleMode(scaleMode === "pct" ? "normal" : "pct")}>%</button>
          <button type="button" className={scaleMode === "log" ? "is-on" : ""} aria-pressed={scaleMode === "log"} title={tr("Logarithmic scale")} aria-label={tr("Logarithmic scale")} onClick={() => setScaleMode(scaleMode === "log" ? "normal" : "log")}>log</button>
          <button type="button" className={autoFit ? "is-on" : ""} aria-pressed={autoFit} title={tr("Fit prices to the screen")} aria-label={tr("Fit prices to the screen")} onClick={() => chartRef.current?.priceScale("right").applyOptions({ autoScale: !autoFit })}>auto</button>
        </div>
        {overlay}
      </div>
    </div>
  );
}
