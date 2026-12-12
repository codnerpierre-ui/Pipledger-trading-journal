"use client";

/**
 * The backtest replay chart on TradingView's Lightweight Charts engine (Apache 2.0):
 * candles, price and time scales, crosshair, pan, zoom and pinch behave like TradingView.
 * Drawings, position tools and trade zones are an SVG layer on top, placed with the
 * chart's own coordinate conversions. Same props as the classic ReplayChart.
 */
import { useEffect, useMemo, useRef, useState, type Dispatch, type PointerEvent as ReactPointerEvent, type ReactNode, type SetStateAction } from "react";
import {
  BarSeries, CandlestickSeries, HistogramSeries, LineSeries, createChart, createSeriesMarkers,
  type IChartApi, type IPriceLine, type ISeriesApi, type MouseEventParams, type SeriesMarker, type SeriesType, type Time, type UTCTimestamp,
} from "lightweight-charts";
import { BT_TIMEFRAMES, orderKind, rMultiple, type BtInstrument, type BtTimeframe, type BtTrade, type Candle } from "@/lib/backtest";
import { DRAW_COLORS, FIB_LEVELS, LINE_DASHES, LINE_WIDTHS, barPos, barTime, dashArray, fibPrice, isPosition, twoPoint, type Drawing, type Pt } from "@/lib/drawings";
import { DEFAULT_STUDIES, atr, bollinger, cleanStudies, ema, heikinAshi, macd, rsi, sma, stochastic, type ChartStyle, type Series, type Studies } from "@/lib/indicators";
import { useSize } from "./dashboard/ui";
import { useT, useTheme } from "./prefs";
import { STUDIES_KEY, STUDY_COLORS, STYLES, TOOLS, ic, newId, when, type HandleId, type Level, type PlannedOrder, type Tool } from "./replay-chart";

type Drag =
  | { kind: "draft"; x0: number; y0: number }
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
function tickLabel(t: number, type: number, tf: BtTimeframe, timeZone: string) {
  const tz = tf === "D1" ? "UTC" : timeZone;
  const d = new Date(t * 1000);
  const f = (o: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat("en-US", { ...o, timeZone: tz }).format(d);
  if (type === TICK_YEAR) return f({ year: "numeric" });
  if (type === TICK_MONTH) return f({ month: "short" });
  if (type === TICK_DAY) return f({ day: "numeric", month: "short" });
  return f({ hour: "2-digit", minute: "2-digit", hour12: false });
}

export function ReplayChartTV({ candles, ci, trades, inst, tf, startT, drawings, setDrawings, onLevel, onPlaceOrder, fill = false, onFullscreen, focus, timeZone = "UTC" }: {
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
  focus?: { key: string; t0: number; t1: number } | null;
  timeZone?: string;
}) {
  const tr = useT();
  const mode = useTheme();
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
  const [confirmClear, setConfirmClear] = useState(false);
  const [dragging, setDragging] = useState(false);
  const [geoTick, setGeoTick] = useState(0);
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
  const style: ChartStyle = flatFeed ? "line" : studies.style;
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

  const dark = mode !== "light";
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
    const onCross = (p: MouseEventParams<Time>) => setHoverIdx(p.logical == null ? null : Math.round(p.logical));
    chart.subscribeCrosshairMove(onCross);
    const onClick = (p: MouseEventParams<Time>) => { if (!p.hoveredObjectId) setSelected(null); };
    chart.subscribeClick(onClick);
    // Redraw the SVG layer whenever the chart's mapping changes (scroll, zoom, autoscale, resize).
    let raf = 0;
    let last = "";
    const loop = () => {
      const m = mainRef.current;
      const ts = chart.timeScale();
      const key = m ? `${ts.logicalToCoordinate(0 as never)}|${ts.logicalToCoordinate(100 as never)}|${m.priceToCoordinate(1)}|${m.priceToCoordinate(2)}|${ts.width()}|${chart.paneSize(0).height}` : "";
      if (key !== last) {
        last = key;
        setPane({ w: ts.width(), h: chart.paneSize(0).height });
        setGeoTick((n) => (n + 1) % 1_000_000);
      }
      raf = requestAnimationFrame(loop);
    };
    raf = requestAnimationFrame(loop);
    return () => {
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

  // Colours, formats and time zone.
  useEffect(() => {
    const chart = chartRef.current;
    if (!chart) return;
    chart.applyOptions({
      layout: { textColor: colors.text },
      grid: { vertLines: { color: colors.grid }, horzLines: { color: colors.grid } },
      rightPriceScale: { borderColor: colors.border },
      timeScale: { borderColor: colors.border, tickMarkFormatter: (t: Time, type: number) => tickLabel(t as number, type, tf, timeZone) },
      crosshair: { vertLine: { color: colors.cross, labelBackgroundColor: dark ? "#363a45" : "#131722" }, horzLine: { color: colors.cross, labelBackgroundColor: dark ? "#363a45" : "#131722" } },
      localization: { timeFormatter: (t: Time) => when(t as number, tf, true, timeZone) },
    });
  }, [colors, dark, tf, timeZone]);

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
  const [seriesVersion, setSeriesVersion] = useState(0);
  const dataLen = useRef(-1);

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

  // Data: a new bar is added with update() (TradingView keeps the right edge pinned); anything else resets.
  useEffect(() => {
    const main = mainRef.current;
    if (!main || display.length === 0) return;
    const asBar = (k: Candle) => (style === "line" ? { time: utc(k.t), value: k.c } : { time: utc(k.t), open: k.o, high: k.h, low: k.l, close: k.c });
    if (dataLen.current >= 0 && display.length === dataLen.current + 1) main.update(asBar(display[display.length - 1]) as never);
    else main.setData(display.map(asBar) as never);
    dataLen.current = display.length;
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
        price: t.entry, color: sideColor, lineWidth: 1, lineStyle: t.pending ? LINE_DASHED : LINE_SOLID, axisLabelVisible: true,
        title: t.pending ? `${t.side === "buy" ? "BUY" : "SELL"} ${t.pending.toUpperCase()}` : `${t.side === "buy" ? "▲" : "▼"} ${r >= 0 ? "+" : ""}${r.toFixed(2)}R`,
      }));
      priceLines.current.push(main.createPriceLine({ price: t.sl, color: t.sl === t.entry ? "#94a3b8" : DOWN, lineWidth: 1, lineStyle: LINE_DASHED, axisLabelVisible: true, title: "SL" }));
      if (t.tp != null) priceLines.current.push(main.createPriceLine({ price: t.tp, color: UP, lineWidth: 1, lineStyle: LINE_DASHED, axisLabelVisible: true, title: "TP" }));
    }
    for (const d of drawings) {
      if (d.type === "hline") priceLines.current.push(main.createPriceLine({ price: d.a.p, color: d.color, lineWidth: 1, lineVisible: false, axisLabelVisible: true, title: "" }));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [trades, live.c, drawings, seriesVersion]);

  // Closed trades: arrows where they opened, a dot where they closed.
  useEffect(() => {
    const m = markersRef.current;
    if (!m) return;
    const marks: SeriesMarker<Time>[] = [];
    for (const t of trades) {
      if (t.exit == null || t.closeT == null || t.closeT > live.t) continue;
      const win = rMultiple(t, t.exit) > 0;
      marks.push({ time: utc(t.openT), position: t.side === "buy" ? "belowBar" : "aboveBar", shape: t.side === "buy" ? "arrowUp" : "arrowDown", color: t.side === "buy" ? "#2962ff" : DOWN });
      marks.push({ time: utc(t.closeT), position: "inBar", shape: "circle", color: win ? UP : DOWN });
    }
    marks.sort((a, b) => (a.time as number) - (b.time as number));
    m.setMarkers(marks);
  }, [trades, live.t, seriesVersion]);

  // Bring a trade into view.
  const focusKey = focus?.key;
  const focusDone = useRef<string | null>(null);
  useEffect(() => {
    const chart = chartRef.current;
    if (!chart || !focus || !focusKey || focusDone.current === focusKey || times.length === 0) return;
    focusDone.current = focusKey;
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
      if (e.key === "Escape") { setDraft(null); setTool("cursor"); setSelected(null); }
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

  /* ── Coordinates for the drawing layer ─────────────────────────────── */

  void geoTick; // re-render when the chart moves
  const chart = chartRef.current;
  const main = mainRef.current;
  const w = pane.w;
  const h = pane.h;
  const OFF = -10_000;
  const x = (pos: number) => (chart ? chart.timeScale().logicalToCoordinate(pos as never) ?? OFF : OFF);
  const y = (v: number) => (main ? main.priceToCoordinate(v) ?? OFF : OFF);
  const posAt = (X: number) => (chart ? (chart.timeScale().coordinateToLogical(X) as number | null) ?? 0 : 0);
  const priceAt = (Y: number) => (main ? (main.coordinateToPrice(Y) as number | null) ?? live.c : live.c);
  const xOf = (p: Pt) => x(barPos(times, p.t, step));
  const ptAt = (X: number, Y: number): Pt => ({ t: barTime(times, posAt(X), step), p: priceAt(Y) });
  const slot = Math.max(1, x(1) - x(0));
  const bars = Math.max(20, w / slot);

  const local = (e: ReactPointerEvent) => {
    const r = svgRef.current!.getBoundingClientRect();
    return { X: e.clientX - r.left, Y: e.clientY - r.top };
  };

  const finish = (d: Drawing) => {
    setDrawings((ds) => [...ds, d]);
    setDraft(null);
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
    if (d.type === "text") return [["a", xa, ya]];
    const xb = xOf(d.b!);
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
  const editNote = (d?: Drawing) => {
    const text = window.prompt(tr("Note text"), d?.text ?? "");
    if (text == null) return null;
    return text.trim().slice(0, 120);
  };
  const dragHandle = (xd: Drawing, which: HandleId, pt: Pt): Drawing => {
    if (!isPosition(xd.type)) return which === "a" || which === "b" ? { ...xd, [which]: pt } : xd;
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
      if (!twoPoint(tool)) { finish({ id: newId(), type: tool, a: pt, color }); return; }
      if (draft) { finish({ ...draft, b: pt }); return; }
      setDraft({ id: newId(), type: tool, a: pt, b: pt, color });
      drag.current = { kind: "draft", x0: X, y0: Y };
      return;
    }
    const el = (e.target as Element).closest("[data-hit]");
    if (!el) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    setDragging(true);
    const kind = el.getAttribute("data-hit");
    const id = el.getAttribute("data-id") ?? "";
    const which = el.getAttribute("data-which") ?? "";
    if (kind === "level") { drag.current = { kind: "level", id, which: which as Level }; setSelected(null); return; }
    if (kind === "handle") { drag.current = { kind: "handle", id, which: which as HandleId }; return; }
    const hit = drawings.find((d) => d.id === id);
    if (hit) {
      setSelected(hit.id);
      drag.current = { kind: "move", id: hit.id, pos0: posAt(X), p0: priceAt(Y), orig: hit };
    }
  };
  const onMove = (e: ReactPointerEvent<SVGSVGElement>) => {
    const { X, Y } = local(e);
    const d = drag.current;
    if (!d) {
      if (draft && e.pointerType === "mouse") setDraft({ ...draft, b: ptAt(X, Y) });
      return;
    }
    const pt = ptAt(X, Y);
    if (d.kind === "draft") setDraft((dr) => (dr ? { ...dr, b: pt } : dr));
    else if (d.kind === "level") onLevel?.(d.id, d.which, pt.p);
    else if (d.kind === "handle") setDrawings((ds) => ds.map((q) => (q.id === d.id ? dragHandle(q, d.which, pt) : q)));
    else if (d.kind === "move") {
      const dPos = Math.round(posAt(X) - d.pos0);
      const dp = priceAt(Y) - d.p0;
      const o = d.orig;
      const pos = isPosition(o.type);
      const shift = (p: Pt): Pt => ({ t: barTime(times, barPos(times, p.t, step) + dPos, step), p: pos ? rnd(p.p + dp) : p.p + dp });
      setDrawings((ds) => ds.map((q) => (q.id === d.id ? {
        ...q, a: shift(o.a), ...(o.b ? { b: shift(o.b) } : {}),
        ...(pos ? { sl: rnd(o.sl! + dp), tp: rnd(o.tp! + dp) } : {}),
      } : q)));
    }
  };
  const onUp = (e: ReactPointerEvent<SVGSVGElement>) => {
    const { X, Y } = local(e);
    const d = drag.current;
    if (d?.kind === "draft" && draft && Math.hypot(X - d.x0, Y - d.y0) > 8) finish({ ...draft, b: ptAt(X, Y) });
    drag.current = null;
    setDragging(false);
    if (d?.kind === "note") {
      const a = ptAt(d.x0, d.y0);
      setTimeout(() => {
        const text = editNote();
        if (text) finish({ id: newId(), type: "text", a, text, color });
        else setTool("cursor");
      }, 0);
    }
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

  /* ── Drawings ─────────────────────────────────────────────────────── */

  const hitAttrs = (d: Drawing, ghost: boolean) => (ghost ? {} : { "data-hit": "drawing", "data-id": d.id });
  const renderDrawing = (d: Drawing, ghost = false) => {
    const isSel = !ghost && d.id === selected;
    const xa = xOf(d.a);
    const ya = y(d.a.p);
    const xb = d.b ? xOf(d.b) : xa;
    const yb = d.b ? y(d.b.p) : ya;
    const lw = d.width ?? 1.6;
    const common = { stroke: d.color, strokeWidth: isSel ? lw + 0.6 : lw, strokeDasharray: dashArray(d.dash, lw), fill: "none" };
    const hitLine = (x1: number, y1: number, x2: number, y2: number) => <line x1={x1} y1={y1} x2={x2} y2={y2} className="pl-tvc-hitline" {...hitAttrs(d, ghost)} />;
    let body: ReactNode = null;
    if (d.type === "hline") body = <>{hitLine(0, ya, w, ya)}<line x1={0} x2={w} y1={ya} y2={ya} {...common} /></>;
    else if (d.type === "vline") body = <>{hitLine(xa, 0, xa, h)}<line x1={xa} x2={xa} y1={0} y2={h} {...common} /></>;
    else if (d.type === "trend") body = <>{hitLine(xa, ya, xb, yb)}<line x1={xa} y1={ya} x2={xb} y2={yb} {...common} /></>;
    else if (d.type === "ray") { const [ex, ey] = rayEnd(xa, ya, xb, yb); body = <>{hitLine(xa, ya, ex, ey)}<line x1={xa} y1={ya} x2={ex} y2={ey} {...common} /></>; }
    else if (d.type === "rect") body = <rect x={Math.min(xa, xb)} y={Math.min(ya, yb)} width={Math.abs(xb - xa)} height={Math.abs(yb - ya)} {...common} fill={d.color} fillOpacity={0.12} className="pl-tvc-hitfill" {...hitAttrs(d, ghost)} />;
    else if (d.type === "text") body = <text x={xa} y={ya} className="pl-rc-note pl-tvc-hitfill" fill={d.color} fontSize={isSel ? 14 : 13} {...hitAttrs(d, ghost)}>{d.text}</text>;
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
      const long = d.type === "long";
      const l = Math.min(xa, xb);
      const r = Math.max(xa, xb, l + 24);
      const ys = y(d.sl!);
      const yt = y(d.tp!);
      const risk = Math.abs(d.a.p - d.sl!);
      const reward = Math.abs(d.tp! - d.a.p);
      const rr = reward / (risk || 1);
      const pct = (v: number) => `${((Math.abs(v - d.a.p) / d.a.p) * 100).toFixed(2)}%`;
      const cx = (l + r) / 2;
      const tpText = compact ? `${tr("Target")} ${pips(reward)}` : tr(`Target ${fmt(d.tp!)} · ${pips(reward)} pips · ${pct(d.tp!)}`);
      const slText = compact ? `${tr("Stop")} ${pips(risk)}` : tr(`Stop ${fmt(d.sl!)} · ${pips(risk)} pips · ${pct(d.sl!)}`);
      body = (
        <g className="pl-rc-pos">
          <rect x={l} width={r - l} y={Math.min(yt, ya)} height={Math.abs(yt - ya)} className="pl-rc-pos-tp pl-tvc-hitfill" {...hitAttrs(d, ghost)} />
          <rect x={l} width={r - l} y={Math.min(ys, ya)} height={Math.abs(ys - ya)} className="pl-rc-pos-sl pl-tvc-hitfill" {...hitAttrs(d, ghost)} />
          <line x1={l} x2={r} y1={ya} y2={ya} className="pl-rc-pos-entry" />
          {(isSel || r - l > 90) && (
            <>
              <text x={cx} y={long ? yt - 6 : yt + 14} textAnchor="middle" className="pl-rc-pos-text is-tp">{tpText}</text>
              <text x={cx} y={long ? ys + 14 : ys - 6} textAnchor="middle" className="pl-rc-pos-text is-sl">{slText}</text>
            </>
          )}
          <text x={cx} y={ya + (long ? 13 : -5)} textAnchor="middle" className="pl-rc-pos-text is-rr">{`${long ? tr("Long") : tr("Short")} · R:R ${rr.toFixed(2)}`}</text>
        </g>
      );
    } else if (d.type === "fib" && d.b) {
      const l = Math.min(xa, xb);
      const r = Math.max(xa, xb, l + 40);
      body = (
        <>
          {FIB_LEVELS.slice(0, -1).map((lv, i) => {
            const y1 = y(fibPrice(d.a, d.b!, lv));
            const y2 = y(fibPrice(d.a, d.b!, FIB_LEVELS[i + 1]));
            return <rect key={lv} x={l} width={r - l} y={Math.min(y1, y2)} height={Math.abs(y2 - y1)} fill={d.color} fillOpacity={i % 2 ? 0.05 : 0.1} className="pl-tvc-hitfill" {...hitAttrs(d, ghost)} />;
          })}
          {FIB_LEVELS.map((lv) => {
            const yy = y(fibPrice(d.a, d.b!, lv));
            return (
              <g key={lv}>
                <line x1={l} x2={r} y1={yy} y2={yy} stroke={d.color} strokeWidth={(d.width ?? 1) * (lv === 0.5 || lv === 0.618 ? 1.5 : 1)} strokeDasharray={dashArray(d.dash, d.width ?? 1)} />
                <text x={l + 4} y={yy - 3} className="pl-rc-fibtext" fill={d.color}>{lv} ({fmt(fibPrice(d.a, d.b!, lv))})</text>
              </g>
            );
          })}
          <line x1={xa} y1={ya} x2={xb} y2={yb} stroke={d.color} strokeDasharray="3 4" strokeWidth={1} />
        </>
      );
    }
    const handles = handlesOf(d);
    return (
      <g key={d.id + (ghost ? "-draft" : "")} className={`pl-rc-drawing ${ghost ? "is-ghost" : ""}`}>
        {body}
        {(isSel || ghost) && handles.map(([which, hx, hy]) => (
          <circle key={which} cx={hx} cy={hy} r={compact ? 7 : 5.5} className="pl-rc-handle pl-tvc-hitfill" data-hit={ghost ? undefined : "handle"} data-id={d.id} data-which={which}
            stroke={which === "sl" ? "#ef4444" : which === "tp" ? "#22c55e" : isPosition(d.type) ? "#94a3b8" : d.color} />
        ))}
      </g>
    );
  };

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
            onPlaceOrder({ side, entry: sel.a.p, sl: sel.sl!, tp: sel.tp! });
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
  const restyle = (patch: Partial<Drawing>) => { if (sel) setDrawings((ds) => ds.map((d) => (d.id === sel.id ? { ...d, ...patch } : d))); };
  const lineLike = sel && !isPosition(sel.type) && sel.type !== "text" && sel.type !== "measure";
  // TradingView-style floating bar for the selected drawing: colour, thickness, style, delete.
  const editBar = sel && tool === "cursor" && !dragging ? (
    <div className="pl-tvc-edit" role="toolbar" aria-label={tr("Drawing settings")}>
      {!isPosition(sel.type) && sel.type !== "measure" && DRAW_COLORS.map((c) => (
        <button key={c} type="button" className={`pl-tvc-swatch ${sel.color === c ? "is-on" : ""}`} style={{ background: c }} aria-label={c} onClick={() => restyle({ color: c })} />
      ))}
      {lineLike && <span className="pl-rc-sep" />}
      {lineLike && LINE_WIDTHS.map((n) => (
        <button key={n} type="button" className={(sel.width ?? 1) === n ? "is-on" : ""} title={`${n}px`} aria-label={`${tr("Thickness")} ${n}`} onClick={() => restyle({ width: n })}>
          <svg viewBox="0 0 24 24" width="22" height="22" aria-hidden><line x1="4" x2="20" y1="12" y2="12" stroke="currentColor" strokeWidth={n} strokeLinecap="round" /></svg>
        </button>
      ))}
      {lineLike && <span className="pl-rc-sep" />}
      {lineLike && LINE_DASHES.map((ds) => (
        <button key={ds} type="button" className={(sel.dash ?? "solid") === ds ? "is-on" : ""} title={tr(ds === "solid" ? "Solid" : ds === "dashed" ? "Dashed" : "Dotted")} aria-label={tr(ds === "solid" ? "Solid" : ds === "dashed" ? "Dashed" : "Dotted")} onClick={() => restyle({ dash: ds })}>
          <svg viewBox="0 0 24 24" width="22" height="22" aria-hidden><line x1="3" x2="21" y1="12" y2="12" stroke="currentColor" strokeWidth="2" strokeDasharray={dashArray(ds, 2)} /></svg>
        </button>
      ))}
      {sel.type === "text" && (
        <button type="button" title={tr("Edit note")} aria-label={tr("Edit note")}
          onClick={() => { const text = editNote(sel); if (text) restyle({ text }); }}>
          {ic(<><path d="M4 16l1-4 8-8 3 3-8 8z" /><path d="M11.5 5.5l3 3" /></>)}
        </button>
      )}
      <span className="pl-rc-sep" />
      <button type="button" className="is-danger" title={tr("Delete drawing")} aria-label={tr("Delete drawing")} onClick={() => { setDrawings((ds) => ds.filter((d) => d.id !== sel.id)); setSelected(null); }}>
        {ic(<><path d="M4 6h12M8 6V4h4v2M6 6l1 10h6l1-10" /></>)}
      </button>
    </div>
  ) : null;
  const drawingLayer = tool !== "cursor" || dragging;

  return (
    <div className={`pl-rc pl-tvc ${fill ? "is-fill" : ""}`}>
      <div className="pl-rc-tools" role="toolbar" aria-label={tr("Drawing tools")} style={fill ? undefined : { maxHeight: height }}>
        {TOOLS.map((t) => (
          <button key={t.id} type="button" className={tool === t.id ? "is-on" : ""} aria-pressed={tool === t.id} title={tr(t.label)} aria-label={tr(t.label)}
            onClick={() => { setTool(t.id); setDraft(null); if (t.id !== "cursor") setSelected(null); }}>
            {t.icon}
          </button>
        ))}
        <button type="button" className={studiesOpen ? "is-on" : ""} aria-pressed={studiesOpen} title={tr("Indicators")} aria-label={tr("Indicators")} onClick={() => setStudiesOpen((o) => !o)}>
          <span className="pl-rc-fx">ƒx</span>
        </button>
        <span className="pl-rc-sep" />
        <div className="pl-rc-colors">
          {DRAW_COLORS.map((c) => (
            <button key={c} type="button" className={`pl-rc-color ${(sel?.color ?? color) === c ? "is-on" : ""}`} style={{ background: c }} aria-label={c}
              onClick={() => { setColor(c); if (sel) setDrawings((ds) => ds.map((d) => (d.id === sel.id ? { ...d, color: c } : d))); }} />
          ))}
        </div>
        <span className="pl-rc-sep" />
        {sel?.type === "text" && (
          <button type="button" title={tr("Edit note")} aria-label={tr("Edit note")}
            onClick={() => { const text = editNote(sel); if (text) setDrawings((ds) => ds.map((d) => (d.id === sel.id ? { ...d, text } : d))); }}>
            {ic(<><path d="M4 16l1-4 8-8 3 3-8 8z" /><path d="M11.5 5.5l3 3" /></>)}
          </button>
        )}
        <button type="button" disabled={!sel} title={tr("Delete drawing")} aria-label={tr("Delete drawing")} onClick={() => { if (sel) { setDrawings((ds) => ds.filter((d) => d.id !== sel.id)); setSelected(null); } }}>
          {ic(<><path d="M4 6h12M8 6V4h4v2M6 6l1 10h6l1-10" /></>)}
        </button>
        <button type="button" disabled={drawings.length === 0} className={confirmClear ? "is-danger" : ""} title={confirmClear ? tr("Tap again to clear all drawings") : tr("Clear all drawings")} aria-label={tr("Clear all drawings")}
          onClick={() => {
            if (!confirmClear) { setConfirmClear(true); setTimeout(() => setConfirmClear(false), 3000); return; }
            setDrawings([]);
            setSelected(null);
            setConfirmClear(false);
          }}>
          {confirmClear ? <b>✓</b> : ic(<><path d="M4 4l12 12M16 4L4 16" /></>)}
        </button>
      </div>

      <div ref={ref} className="pl-chart pl-rc-chart pl-tvc-chart" style={fill ? undefined : { height }}>
        <div ref={hostRef} className="pl-tvc-host" />
        <div className="pl-bt-legend pl-tvc-legend">
          <b>{inst.id}</b><span>{tf}</span>
          <strong className={chg >= 0 ? "pl-up" : "pl-down"}>{fmt(live.c)}</strong>
          <span className={chg >= 0 ? "pl-up" : "pl-down"}>{chg >= 0 ? "+" : ""}{((chg / prev.c) * 100).toFixed(2)}%</span>
          <em>{when(legendBar.t, tf, true, timeZone)}</em>
          <span>O <i>{fmt(legendBar.o)}</i></span><span>H <i>{fmt(legendBar.h)}</i></span><span>L <i>{fmt(legendBar.l)}</i></span><span>C <i>{fmt(legendBar.c)}</i></span>
          {flatFeed && <span className="pl-rc-flat">{tr("Line: this feed has one price per bar")}</span>}
          {overlayLegend.map((o) => <span key={o.label} className="pl-rc-study-leg" style={{ color: o.color }}>{o.label} <i>{o.value == null ? "—" : fmt(o.value)}</i></span>)}
        </div>
        {w > 0 && h > 0 && (
          <svg ref={svgRef} width={w} height={h} style={{ overflow: "hidden" }} className={`pl-tvc-layer ${drawingLayer ? "is-active" : ""} ${tool !== "cursor" ? "is-drawing" : ""}`}
            onPointerDown={onDown} onPointerMove={onMove} onPointerUp={onUp} onPointerCancel={onUp}>
            <defs>
              <marker id="pl-tvc-arrow" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">
                <path d="M0,0L10,5L0,10z" fill="context-stroke" />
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
            {trades.filter((t) => t.exit != null && t.closeT! <= live.t).map((t) => {
              const xa = x(barPos(times, t.openT, step));
              const xb = x(barPos(times, t.closeT!, step));
              if (xb < 0 || xa > w) return null;
              const win = rMultiple(t, t.exit!) > 0;
              return <line key={t.id} x1={xa} y1={y(t.entry)} x2={xb} y2={y(t.exit!)} className={`pl-tvc-done ${win ? "is-win" : "is-loss"}`} pointerEvents="none" />;
            })}
            {open.map((t) => {
              const xa = Math.max(0, x(barPos(times, t.openT, step)));
              return (
                <g key={t.id} className={t.pending ? "is-pending" : ""} pointerEvents="none">
                  {t.tp != null && <rect x={xa} width={Math.max(0, w - xa)} y={Math.min(y(t.tp), y(t.entry))} height={Math.abs(y(t.tp) - y(t.entry))} className="pl-bt-zone is-tp" />}
                  <rect x={xa} width={Math.max(0, w - xa)} y={Math.min(y(t.sl), y(t.entry))} height={Math.abs(y(t.sl) - y(t.entry))} className="pl-bt-zone is-sl" />
                </g>
              );
            })}
            {onLevel && tool === "cursor" && open.flatMap((t) => (["sl", "tp"] as const).map((which) => {
              const v = which === "sl" ? t.sl : t.tp;
              if (v == null) return null;
              return <line key={`${t.id}-${which}`} x1={0} x2={w} y1={y(v)} y2={y(v)} className="pl-tvc-hitline is-level" data-hit="level" data-id={t.id} data-which={which} />;
            }))}
            {drawings.map((d) => renderDrawing(d))}
            {draft && renderDrawing(draft, true)}
          </svg>
        )}
        {tool !== "cursor" && (
          <div className="pl-rc-hint">
            {draft ? tr("Tap the second point")
              : isPosition(tool) ? tr("Tap where you want to enter")
              : tool === "text" ? tr("Tap where the note goes")
              : twoPoint(tool) ? tr("Tap or drag on the chart to draw")
              : tr("Tap on the chart to place the line")}
          </div>
        )}
        {placeBtn}
        {editBar}
        {studiesOpen && (
          <div className="pl-rc-studies" role="dialog" aria-label={tr("Indicators")}>
            <div className="pl-rc-studies-head"><b>{tr("Chart type")}</b><button type="button" onClick={() => setStudiesOpen(false)} aria-label={tr("Close")}>✕</button></div>
            <div className="pl-rc-styles">
              {STYLES.map((st) => <button key={st.id} type="button" className={studies.style === st.id ? "is-on" : ""} aria-pressed={studies.style === st.id} onClick={() => setStudies((s) => ({ ...s, style: st.id }))}>{tr(st.label)}</button>)}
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
        <div className="pl-rc-zoom pl-tvc-zoom" style={{ right: Math.max(8, size.width - w + 8), bottom: Math.max(8, (fill ? size.height : height) - h + 8) }}>
          <button type="button" onClick={() => zoom(1.25)} aria-label={tr("Zoom out")}>−</button>
          <button type="button" onClick={() => zoom(0.8)} aria-label={tr("Zoom in")}>+</button>
          <button type="button" className="pl-tvc-auto" onClick={() => chartRef.current?.priceScale("right").applyOptions({ autoScale: true })} title={tr("Fit prices to the screen")} aria-label={tr("Fit prices to the screen")}>A</button>
          {scrolledBack && <button type="button" className="is-latest" onClick={() => chartRef.current?.timeScale().scrollToRealTime()} aria-label={tr("Go to the latest candle")}>⇥</button>}
          {onFullscreen && (
            <button type="button" onClick={onFullscreen} aria-label={fill ? tr("Exit full screen") : tr("Full screen")} title={fill ? tr("Exit full screen") : tr("Full screen")}>
              {fill
                ? <svg viewBox="0 0 20 20" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" aria-hidden><path d="M8 3v5H3M12 3v5h5M8 17v-5H3M12 17v-5h5" /></svg>
                : <svg viewBox="0 0 20 20" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" aria-hidden><path d="M3 8V3h5M17 8V3h-5M3 12v5h5M17 12v5h-5" /></svg>}
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
