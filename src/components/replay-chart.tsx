"use client";

import { useEffect, useMemo, useRef, useState, type Dispatch, type PointerEvent as ReactPointerEvent, type ReactNode, type SetStateAction } from "react";
import { BT_TIMEFRAMES, TF_LABEL, isDayTf, orderKind, rMultiple, type BtInstrument, type BtTimeframe, type BtTrade, type Candle } from "@/lib/backtest";
import { CLASSIC_TYPES, DRAW_COLORS, FIB_LEVELS, barPos, barTime, fibPrice, isPosition, twoPoint, type Drawing, type DrawingType, type Pt } from "@/lib/drawings";
import { DEFAULT_STUDIES, atr, bollinger, cleanStudies, ema, heikinAshi, macd, rsi, sma, stochastic, type ChartStyle, type Series, type Studies } from "@/lib/indicators";
import { niceTicks } from "./dashboard/charts";
import { useSize } from "./dashboard/ui";
import { useT, T } from "./prefs";
import { askText } from "@/lib/popups";

/** "Oct 9 21:00" (or "Oct 9, 2025" on daily charts), in UTC unless a time zone is given. Daily bars are UTC days. */
export function when(t: number, tf: BtTimeframe, withYear = false, timeZone = "UTC", hour12 = false) {
  const d = new Date(t * 1000);
  const day = isDayTf(tf);
  const tz = day ? "UTC" : timeZone;
  const date = d.toLocaleDateString("en-US", { month: "short", day: tf === "MN" ? undefined : "numeric", year: withYear || day ? "numeric" : undefined, timeZone: tz });
  if (day) return date;
  return `${date} ${d.toLocaleTimeString("en-US", { hour: "2-digit", minute: "2-digit", hour12, timeZone: tz })}`;
}

export type Tool = "cursor" | DrawingType;
export type Level = "sl" | "tp";
export type HandleId = "a" | "b" | "c" | "sl" | "tp" | "c1" | "c2" | "ea" | "eb" | "pa" | "pb";
export interface PlannedOrder { side: "buy" | "sell"; entry: number; sl: number; tp: number; risk?: number }
type Drag =
  | { kind: "pan"; x0: number; off0: number; moved: boolean; touch: boolean; X: number; Y: number }
  | { kind: "draft"; x0: number; y0: number }
  | { kind: "level"; id: string; which: Level }
  | { kind: "handle"; id: string; which: HandleId }
  | { kind: "note"; x0: number; y0: number }
  | { kind: "move"; id: string; pos0: number; p0: number; orig: Drawing }
  | { kind: "pinch"; d0: number; bars0: number };

export const ic = (d: ReactNode) => <svg viewBox="0 0 20 20" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden>{d}</svg>;
export const TOOLS: { id: Tool; label: string; icon: ReactNode }[] = [
  { id: "cursor", label: "Move / pan", icon: ic(<path d="M5 3l10 6-4.5 1.2L8.5 15z" />) },
  { id: "trend", label: "Trend line", icon: ic(<><path d="M4 16L16 4" /><circle cx="4" cy="16" r="1.6" /><circle cx="16" cy="4" r="1.6" /></>) },
  { id: "ray", label: "Ray", icon: ic(<><path d="M4 15L18 5" /><circle cx="4" cy="15" r="1.6" /><circle cx="10" cy="10.7" r="1.6" /></>) },
  { id: "hline", label: "Horizontal line", icon: ic(<><path d="M2 10h16" /><circle cx="10" cy="10" r="1.6" /></>) },
  { id: "vline", label: "Vertical line", icon: ic(<><path d="M10 2v16" /><circle cx="10" cy="10" r="1.6" /></>) },
  { id: "rect", label: "Rectangle", icon: ic(<rect x="3.5" y="5" width="13" height="10" rx="1" />) },
  { id: "fib", label: "Fibonacci retracement", icon: ic(<><path d="M3 4h14M3 8h14M3 11h14M3 16h14" /><path d="M4 16L16 4" strokeDasharray="2 2" /></>) },
  { id: "long", label: "Long position", icon: ic(<><rect x="3" y="3" width="14" height="8" rx="1.2" fill="#22c55e" fillOpacity="0.35" stroke="#22c55e" /><rect x="3" y="11" width="14" height="5.5" rx="1.2" fill="#ef4444" fillOpacity="0.3" stroke="#ef4444" /><path d="M10 9V5M8 7l2-2 2 2" /></>) },
  { id: "short", label: "Short position", icon: ic(<><rect x="3" y="3.5" width="14" height="5.5" rx="1.2" fill="#ef4444" fillOpacity="0.3" stroke="#ef4444" /><rect x="3" y="9" width="14" height="8" rx="1.2" fill="#22c55e" fillOpacity="0.35" stroke="#22c55e" /><path d="M10 11v4M8 13l2 2 2-2" /></>) },
  { id: "measure", label: "Measure", icon: ic(<><path d="M3 14L14 3l3 3L6 17z" /><path d="M6.5 10.5l1.5 1.5M9 8l1.5 1.5M11.5 5.5l1.5 1.5" /></>) },
  { id: "text", label: "Text note", icon: ic(<path d="M4 5h12M10 5v11M7.5 16h5" />) },
];

export const newId = () => Math.random().toString(36).slice(2, 10);
export const STUDIES_KEY = "pl-chart-studies";
export const STUDY_COLORS = { ema1: "#f59e0b", ema2: "#a78bfa", sma: "#38bdf8", bb: "#94a3b8", rsi: "#a78bfa", macd: "#38bdf8", signal: "#f59e0b", stochK: "#38bdf8", stochD: "#f59e0b", atr: "#f472b6" };
export const STYLES: { id: ChartStyle; label: string }[] = [
  { id: "candles", label: "Candles" },
  { id: "hollow", label: "Hollow candles" },
  { id: "heikin", label: "Heikin Ashi" },
  { id: "bars", label: "Bars" },
  { id: "line", label: "Line" },
  { id: "area", label: "Area" },
  { id: "baseline", label: "Baseline" },
];
type PaneId = "rsi" | "macd" | "stoch" | "atr";

function distToSegment(px: number, py: number, ax: number, ay: number, bx: number, by: number) {
  const dx = bx - ax;
  const dy = by - ay;
  const len = dx * dx + dy * dy;
  const k = len ? Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / len)) : 0;
  return Math.hypot(px - (ax + k * dx), py - (ay + k * dy));
}

export function ReplayChart({ candles, ci, trades, inst, tf, startT, drawings: allDrawings, setDrawings, onLevel, onPlaceOrder, fill = false, onFullscreen, focus, timeZone = "UTC" }: {
  candles: Candle[];
  ci: number;
  trades: BtTrade[];
  inst: BtInstrument;
  tf: BtTimeframe;
  startT: number;
  drawings: Drawing[];
  setDrawings: Dispatch<SetStateAction<Drawing[]>>;
  /** Dragging an open trade's stop or target. Without it the levels are fixed. */
  onLevel?: (id: string, which: Level, price: number) => void;
  /** Turns a long/short position drawing into a real order. */
  onPlaceOrder?: (o: PlannedOrder) => void;
  /** Fill the parent's height (full-screen mode) instead of a fixed height. */
  fill?: boolean;
  onFullscreen?: () => void;
  /** Bring this stretch of time into view (a trade); changes when `key` does. */
  focus?: { key: string; t0: number; t1: number } | null;
  /** Time zone for the time axis and legend (intraday). */
  timeZone?: string;
}) {
  const __t = useT();
  const tr = useT();
  // Tools only the TradingView-engine chart draws are kept but not shown here.
  const drawings = useMemo(() => allDrawings.filter((d) => CLASSIC_TYPES.has(d.type)), [allDrawings]);
  const [ref, size] = useSize<HTMLDivElement>();
  const svgRef = useRef<SVGSVGElement | null>(null);
  const [bars, setBars] = useState(120);
  const [offset, setOffset] = useState(0);
  const [tool, setTool] = useState<Tool>("cursor");
  const [color, setColor] = useState(DRAW_COLORS[0]);
  const [selected, setSelected] = useState<string | null>(null);
  const [draft, setDraft] = useState<Drawing | null>(null);
  const [hover, setHover] = useState<{ X: number; Y: number } | null>(null);
  const [confirmClear, setConfirmClear] = useState(false);
  const [dragging, setDragging] = useState(false);
  const drag = useRef<Drag | null>(null);
  const pointers = useRef(new Map<number, { X: number; Y: number }>());
  const [studies, setStudiesState] = useState<Studies>(DEFAULT_STUDIES);
  const [studiesOpen, setStudiesOpen] = useState(false);
  // Indicator settings are kept on this device and shared by every chart.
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
  const paneH = compact ? 66 : 86;
  const paneTotal = panes.length * paneH;
  const height = fill && size.height > 200 ? size.height : (compact ? 380 : 480) + paneTotal;
  const padL = 4;
  const padR = compact ? 64 : 78;
  const padT = 34;
  const padB = 24;
  const w = Math.max(0, size.width - padL - padR);
  const h = Math.max(80, height - padT - padB - paneTotal);
  const ahead = Math.max(4, Math.round(bars * 0.12));
  const slots = bars + ahead;
  const slot = w / slots;
  const maxOffset = Math.max(0, ci + ahead - 12);
  const minOffset = -Math.round(bars * 0.6);
  const clampOff = (v: number) => Math.min(maxOffset, Math.max(minOffset, v));
  const off = clampOff(offset);
  const R = ci + ahead - off; // bar position at the right edge
  const x = (pos: number) => padL + w - (R - pos + 0.5) * slot;
  const posAt = (X: number) => R + 0.5 - (padL + w - X) / (slot || 1);
  const first = Math.max(0, Math.ceil(R - slots + 0.5));
  const lastIdx = Math.min(ci, Math.floor(R));
  // Indicators use revealed candles only, so a replay never sees the future.
  const shown = useMemo(() => candles.slice(0, ci + 1), [candles, ci]);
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
  // Some feeds (Yahoo's 1-minute forex) give one price per bar; candles would be flat dashes, so draw a line.
  const flatFeed = useMemo(() => {
    const n = Math.min(shown.length, 200);
    let flat = 0;
    for (let i = shown.length - n; i < shown.length; i++) if (shown[i].h === shown[i].l) flat++;
    return n >= 20 && flat / n > 0.6;
  }, [shown]);
  // The classic chart draws candles or a line: the other styles fall back to the nearest of the two.
  const style: ChartStyle = flatFeed || studies.style === "area" || studies.style === "baseline" ? "line" : studies.style;
  const display = useMemo(() => (style === "heikin" ? heikinAshi(shown) : shown), [shown, style]);
  const view = first <= lastIdx ? display.slice(first, lastIdx + 1) : [];
  const live = candles[ci];
  const open = trades.filter((t) => t.exit == null);

  let lo = view.length ? Math.min(...view.map((k) => k.l)) : live.l;
  let hi = view.length ? Math.max(...view.map((k) => k.h)) : live.h;
  for (const t of open) {
    lo = Math.min(lo, t.sl, t.entry, t.tp ?? lo);
    hi = Math.max(hi, t.sl, t.entry, t.tp ?? hi);
  }
  // Price overlays (moving averages, bands) stay inside the scale.
  for (const key of ["ema1", "ema2", "sma", "bbUp", "bbLo"]) {
    const sr = ind[key];
    if (!sr) continue;
    for (let i = first; i <= lastIdx; i++) { const v = sr[i]; if (v != null) { lo = Math.min(lo, v); hi = Math.max(hi, v); } }
  }
  const pad = (hi - lo) * 0.07 || hi * 0.001;
  lo -= pad;
  hi += pad;
  const y = (v: number) => padT + h - ((v - lo) / (hi - lo || 1)) * h;
  const priceAt = (Y: number) => lo + ((padT + h - Y) / (h || 1)) * (hi - lo);
  const xOf = (p: Pt) => x(barPos(times, p.t, step));
  const fmt = (v: number) => v.toFixed(inst.digits);
  /** SVG path through a series over the visible bars, with gaps where it has no value. */
  const pathOf = (sr: Series | undefined, yf: (v: number) => number = y) => {
    if (!sr) return "";
    let d = "";
    let pen = false;
    for (let i = first; i <= lastIdx; i++) {
      const v = sr[i];
      if (v == null) { pen = false; continue; }
      d += `${pen ? "L" : "M"}${x(i).toFixed(1)},${yf(v).toFixed(1)}`;
      pen = true;
    }
    return d;
  };
  const rnd = (v: number) => +v.toFixed(inst.digits);
  const pips = (v: number) => {
    const n = Math.abs(v) / inst.pip;
    return n >= 100 ? n.toFixed(0) : n.toFixed(1);
  };
  const ticks = niceTicks(lo, hi, compact ? 5 : 8).filter((v) => v >= lo && v <= hi);
  const bodyW = Math.max(1, Math.min(16, slot * 0.7));
  const labelEvery = Math.max(1, Math.ceil(slots / Math.max(2, Math.floor(w / 112))));

  // Latest geometry for listeners attached outside React (wheel, keys).
  const geo = useRef({ slot, bars, off, selected, clampOff });
  geo.current = { slot, bars, off, selected, clampOff };

  useEffect(() => {
    const el = svgRef.current;
    if (!el) return;
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      const g = geo.current;
      if (Math.abs(e.deltaX) > Math.abs(e.deltaY) && !e.ctrlKey) setOffset(g.clampOff(g.off - e.deltaX / (g.slot || 1)));
      else setBars(Math.round(Math.min(500, Math.max(20, g.bars * (e.deltaY > 0 ? 1.12 : 1 / 1.12)))));
    };
    el.addEventListener("wheel", onWheel, { passive: false });
    return () => el.removeEventListener("wheel", onWheel);
  }, [size.width]);

  // Bring a trade into view: zoom so it fills about a third of the chart, then centre it.
  const focusKey = focus?.key;
  const focusDone = useRef<string | null>(null);
  useEffect(() => {
    if (!focus || !focusKey || focusDone.current === focusKey || times.length === 0) return;
    focusDone.current = focusKey;
    const p0 = barPos(times, focus.t0, step);
    const p1 = barPos(times, focus.t1, step);
    const nb = Math.round(Math.min(500, Math.max(60, (p1 - p0) * 3)));
    const ah = Math.max(4, Math.round(nb * 0.12));
    const center = (p0 + p1) / 2;
    const target = ci + ah - (center + (nb + ah) / 2);
    const id = setTimeout(() => { setBars(nb); setOffset(target); }, 0);
    return () => clearTimeout(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [focusKey, times]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement)?.tagName;
      if (tag === "INPUT" || tag === "SELECT" || tag === "TEXTAREA") return;
      if (e.key === "Escape") { setDraft(null); setTool("cursor"); setSelected(null); }
      if ((e.key === "Delete" || e.key === "Backspace") && geo.current.selected) {
        e.preventDefault();
        const id = geo.current.selected;
        setDrawings((ds) => ds.filter((d) => d.id !== id));
        setSelected(null);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [setDrawings]);

  const local = (e: ReactPointerEvent) => {
    const r = svgRef.current!.getBoundingClientRect();
    return { X: e.clientX - r.left, Y: e.clientY - r.top };
  };
  const ptAt = (X: number, Y: number): Pt => ({ t: barTime(times, posAt(X), step), p: priceAt(Y) });

  const finish = (d: Drawing) => {
    setDrawings((ds) => [...ds, d]);
    setDraft(null);
    setSelected(d.id);
    setTool("cursor");
  };

  const hitDrawing = (d: Drawing, X: number, Y: number, tol: number): boolean => {
    const xa = xOf(d.a);
    const ya = y(d.a.p);
    if (d.type === "hline") return Math.abs(ya - Y) < tol && X <= padL + w;
    if (d.type === "vline") return Math.abs(xa - X) < tol;
    if (d.type === "text") return X > xa - tol && X < xa + (d.text?.length ?? 4) * 7.2 + tol && Y > ya - 16 - tol / 2 && Y < ya + 4 + tol / 2;
    if (isPosition(d.type)) {
      const xb = xOf(d.b!);
      const [l, r] = [Math.min(xa, xb), Math.max(xa, xb, Math.min(xa, xb) + 24)];
      const [t, b] = [Math.min(y(d.sl!), y(d.tp!)), Math.max(y(d.sl!), y(d.tp!))];
      return X > l - tol / 2 && X < r + tol / 2 && Y > t - tol / 2 && Y < b + tol / 2;
    }
    const xb = xOf(d.b!);
    const yb = y(d.b!.p);
    if (d.type === "trend") return distToSegment(X, Y, xa, ya, xb, yb) < tol;
    if (d.type === "ray") {
      const [ex, ey] = rayEnd(xa, ya, xb, yb);
      return distToSegment(X, Y, xa, ya, ex, ey) < tol;
    }
    const [l, r] = [Math.min(xa, xb), Math.max(xa, xb)];
    const [t, b] = [Math.min(ya, yb), Math.max(ya, yb)];
    return X > l - tol && X < r + tol && Y > t - tol && Y < b + tol;
  };
  const rayEnd = (xa: number, ya: number, xb: number, yb: number): [number, number] => {
    if (Math.abs(xb - xa) < 0.01) return [xa, yb >= ya ? padT + h : padT];
    const edge = xb > xa ? padL + w : padL;
    const k = (edge - xa) / (xb - xa);
    return [edge, ya + (yb - ya) * k];
  };

  /** Drag handles of a drawing, in screen coordinates. */
  const handlesOf = (d: Drawing): [HandleId, number, number][] => {
    const xa = xOf(d.a);
    const ya = y(d.a.p);
    if (d.type === "hline") return [["a", Math.min(Math.max(xa, padL + 12), padL + w - 12), ya]];
    if (d.type === "vline") return [["a", xa, padT + h / 2]];
    if (d.type === "text") return [["a", xa, ya]];
    const xb = xOf(d.b!);
    if (isPosition(d.type)) {
      const l = Math.min(xa, xb);
      return [["a", l, ya], ["b", Math.max(xb, xa, l + 24), ya], ["sl", l, y(d.sl!)], ["tp", l, y(d.tp!)]];
    }
    return [["a", xa, ya], ["b", xb, y(d.b!.p)]];
  };

  /** A long or short position box: 1R stop and 2R target sized to what's on screen. */
  const newPosition = (type: "long" | "short", X: number, Y: number): Drawing => {
    const pos = Math.round(posAt(X));
    const p = rnd(priceAt(Y));
    const risk = Math.max(1, Math.round(((hi - lo) * 0.08) / inst.pip)) * inst.pip; // whole pips
    const dir = type === "long" ? 1 : -1;
    const span = Math.max(8, Math.round(bars * 0.15));
    return {
      id: newId(), type, color: type === "long" ? "#22c55e" : "#ef4444",
      a: { t: barTime(times, pos, step), p },
      b: { t: barTime(times, pos + span, step), p },
      sl: rnd(p - dir * risk),
      tp: rnd(p + dir * risk * 2),
    };
  };

  const editNote = async (d?: Drawing) => {
    const text = await askText(tr("Note text"), d?.text ?? "");
    if (text == null) return null;
    return text.trim().slice(0, 120);
  };

  const onDown = (e: ReactPointerEvent<SVGSVGElement>) => {
    if (e.button > 0) return;
    const { X, Y } = local(e);
    e.currentTarget.setPointerCapture(e.pointerId);
    pointers.current.set(e.pointerId, { X, Y });
    if (pointers.current.size === 2) {
      const [p1, p2] = [...pointers.current.values()];
      drag.current = { kind: "pinch", d0: Math.hypot(p1.X - p2.X, p1.Y - p2.Y) || 1, bars0: bars };
      return;
    }
    if (pointers.current.size > 2) return;
    const touch = e.pointerType !== "mouse";
    const pt = ptAt(X, Y);
    setDragging(true);

    if (tool !== "cursor") {
      if (tool === "long" || tool === "short") { finish(newPosition(tool, X, Y)); return; }
      if (tool === "text") { drag.current = { kind: "note", x0: X, y0: Y }; return; }
      if (!twoPoint(tool)) { finish({ id: newId(), type: tool, a: pt, color }); return; }
      if (draft) { finish({ ...draft, b: pt }); return; }
      setDraft({ id: newId(), type: tool, a: pt, b: pt, color });
      drag.current = { kind: "draft", x0: X, y0: Y };
      return;
    }

    const tol = touch ? 16 : 8;
    // Stop and target lines of open trades can be dragged.
    for (const t of onLevel ? open : []) {
      for (const which of ["sl", "tp"] as const) {
        const v = which === "sl" ? t.sl : t.tp;
        if (v != null && Math.abs(y(v) - Y) < tol && X <= padL + w + padR) {
          drag.current = { kind: "level", id: t.id, which };
          setSelected(null);
          return;
        }
      }
    }
    const sel = drawings.find((d) => d.id === selected);
    if (sel) {
      for (const [which, hx, hy] of handlesOf(sel)) {
        if (Math.hypot(hx - X, hy - Y) < tol + 6) { drag.current = { kind: "handle", id: sel.id, which }; return; }
      }
    }
    const hit = [...drawings].reverse().find((d) => hitDrawing(d, X, Y, tol));
    if (hit) {
      setSelected(hit.id);
      drag.current = { kind: "move", id: hit.id, pos0: posAt(X), p0: priceAt(Y), orig: hit };
      return;
    }
    setSelected(null);
    drag.current = { kind: "pan", x0: X, off0: off, moved: false, touch, X, Y };
  };

  const onMove = (e: ReactPointerEvent<SVGSVGElement>) => {
    const { X, Y } = local(e);
    if (pointers.current.has(e.pointerId)) pointers.current.set(e.pointerId, { X, Y });
    const d = drag.current;
    if (e.pointerType === "mouse" && (!d || d.kind !== "pan")) setHover({ X, Y });
    if (!d) {
      if (draft && e.pointerType === "mouse") setDraft({ ...draft, b: ptAt(X, Y) });
      return;
    }
    if (d.kind === "pinch") {
      if (pointers.current.size < 2) return;
      const [p1, p2] = [...pointers.current.values()];
      const dist = Math.hypot(p1.X - p2.X, p1.Y - p2.Y) || 1;
      setBars(Math.round(Math.min(500, Math.max(20, (d.bars0 * d.d0) / dist))));
      return;
    }
    if (d.kind === "pan") {
      const dx = X - d.x0;
      if (Math.abs(dx) > 4 || Math.abs(Y - d.Y) > 4) d.moved = true;
      if (d.moved) setHover(null);
      setOffset(clampOff(d.off0 + dx / (slot || 1)));
      return;
    }
    const pt = ptAt(X, Y);
    if (d.kind === "draft") setDraft((dr) => (dr ? { ...dr, b: pt } : dr));
    else if (d.kind === "level") onLevel?.(d.id, d.which, pt.p);
    else if (d.kind === "handle") setDrawings((ds) => ds.map((x) => (x.id === d.id ? dragHandle(x, d.which, pt) : x)));
    else if (d.kind === "move") {
      const dPos = Math.round(posAt(X) - d.pos0);
      const dp = priceAt(Y) - d.p0;
      const o = d.orig;
      const pos = isPosition(o.type);
      const shift = (p: Pt): Pt => ({ t: barTime(times, barPos(times, p.t, step) + dPos, step), p: pos ? rnd(p.p + dp) : p.p + dp });
      setDrawings((ds) => ds.map((x) => (x.id === d.id ? {
        ...x, a: shift(o.a), ...(o.b ? { b: shift(o.b) } : {}),
        ...(pos ? { sl: rnd(o.sl! + dp), tp: rnd(o.tp! + dp) } : {}),
      } : x)));
    }
  };

  /** Move one handle. A position's stop and target stay on their own side of the entry. */
  const dragHandle = (x: Drawing, which: HandleId, pt: Pt): Drawing => {
    if (!isPosition(x.type)) return which === "a" || which === "b" ? { ...x, [which]: pt } : x;
    const long = x.type === "long";
    const gap = inst.pip / 10;
    if (which === "b") return { ...x, b: { t: pt.t, p: x.a.p } };
    if (which === "a") {
      const p = rnd(long ? Math.min(Math.max(pt.p, x.sl! + gap), x.tp! - gap) : Math.min(Math.max(pt.p, x.tp! + gap), x.sl! - gap));
      return { ...x, a: { t: pt.t, p }, b: { ...x.b!, p } };
    }
    const below = long === (which === "sl");
    const v = rnd(below ? Math.min(pt.p, x.a.p - gap) : Math.max(pt.p, x.a.p + gap));
    return { ...x, [which]: v };
  };

  const onUp = (e: ReactPointerEvent<SVGSVGElement>) => {
    const { X, Y } = local(e);
    pointers.current.delete(e.pointerId);
    const d = drag.current;
    if (d?.kind === "pinch") {
      if (pointers.current.size === 0) drag.current = null;
      setDragging(false);
      return;
    }
    if (d?.kind === "draft" && draft) {
      // Dragged out a shape: done. A tap leaves the first point down; the next tap finishes it.
      if (Math.hypot(X - d.x0, Y - d.y0) > 8) finish({ ...draft, b: ptAt(X, Y) });
    }
    if (d?.kind === "pan" && !d.moved && d.touch) setHover((hv) => (hv ? null : { X, Y }));
    drag.current = null;
    setDragging(false);
    if (d?.kind === "note") {
      const a = ptAt(d.x0, d.y0);
      // Let the pointer finish before the dialog opens.
      setTimeout(async () => {
        const text = await editNote();
        if (text) finish({ id: newId(), type: "text", a, text, color });
        else setTool("cursor");
      }, 0);
    }
  };

  const zoom = (f: number) => setBars((b) => Math.round(Math.min(500, Math.max(20, b * f))));
  const sel = drawings.find((d) => d.id === selected);
  const hoverPos = hover ? Math.round(posAt(hover.X)) : null;
  const legendBar = hoverPos != null && hoverPos >= 0 && hoverPos <= ci ? candles[hoverPos] : live;
  const prev = candles[Math.max(0, ci - 1)];
  const chg = live.c - prev.c;
  const startPos = barPos(times, startT, step);

  const renderDrawing = (d: Drawing, ghost = false) => {
    const isSel = !ghost && d.id === selected;
    const xa = xOf(d.a);
    const ya = y(d.a.p);
    const xb = d.b ? xOf(d.b) : xa;
    const yb = d.b ? y(d.b.p) : ya;
    const common = { stroke: d.color, strokeWidth: isSel ? 2.2 : 1.6, fill: "none" };
    let body: ReactNode = null;
    if (d.type === "hline") body = <line x1={padL} x2={padL + w} y1={ya} y2={ya} {...common} />;
    else if (d.type === "vline") body = <line x1={xa} x2={xa} y1={padT} y2={padT + h} {...common} />;
    else if (d.type === "trend") body = <line x1={xa} y1={ya} x2={xb} y2={yb} {...common} />;
    else if (d.type === "ray") { const [ex, ey] = rayEnd(xa, ya, xb, yb); body = <line x1={xa} y1={ya} x2={ex} y2={ey} {...common} />; }
    else if (d.type === "rect") body = <rect x={Math.min(xa, xb)} y={Math.min(ya, yb)} width={Math.abs(xb - xa)} height={Math.abs(yb - ya)} {...common} fill={d.color} fillOpacity={0.12} />;
    else if (d.type === "text") body = <text x={xa} y={ya} className="pl-rc-note" fill={d.color} fontSize={isSel ? 14 : 13}>{d.text}</text>;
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
      const lx = Math.min(Math.max(mx, padL + 70), padL + w - 70);
      body = (
        <g className={`pl-rc-measure ${up ? "is-up" : "is-down"}`}>
          <rect x={l} y={t} width={r - l} height={b - t} className="pl-rc-measure-box" />
          <line x1={mx} x2={mx} y1={ya} y2={yb} markerEnd="url(#pl-rc-arrow)" />
          <line x1={xa} x2={xb} y1={my} y2={my} markerEnd="url(#pl-rc-arrow)" />
          <g transform={`translate(${lx},${Math.max(padT + 2, Math.min(padT + h - 30, ly))})`}>
            <rect x={-68} width={136} height={28} rx={6} className="pl-rc-measure-tag" />
            <text y={11} textAnchor="middle" className="pl-rc-measure-a">{label}</text>
            <text y={23} textAnchor="middle" className="pl-rc-measure-b">{sub}</text>
          </g>
        </g>
      );
    }
    else if (isPosition(d.type) && d.b) {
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
          <rect x={l} width={r - l} y={Math.min(yt, ya)} height={Math.abs(yt - ya)} className="pl-rc-pos-tp" />
          <rect x={l} width={r - l} y={Math.min(ys, ya)} height={Math.abs(ys - ya)} className="pl-rc-pos-sl" />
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
    }
    else if (d.type === "fib" && d.b) {
      const l = Math.min(xa, xb);
      const r = Math.max(xa, xb, l + 40);
      body = (
        <>
          {FIB_LEVELS.slice(0, -1).map((lv, i) => {
            const y1 = y(fibPrice(d.a, d.b!, lv));
            const y2 = y(fibPrice(d.a, d.b!, FIB_LEVELS[i + 1]));
            return <rect key={lv} x={l} width={r - l} y={Math.min(y1, y2)} height={Math.abs(y2 - y1)} fill={d.color} fillOpacity={i % 2 ? 0.05 : 0.1} />;
          })}
          {FIB_LEVELS.map((lv) => {
            const yy = y(fibPrice(d.a, d.b!, lv));
            return (
              <g key={lv}>
                <line x1={l} x2={r} y1={yy} y2={yy} stroke={d.color} strokeWidth={lv === 0.5 || lv === 0.618 ? 1.5 : 1} />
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
        {(isSel || ghost) && handles.map(([which, hx, hy]) => <circle key={which} cx={hx} cy={hy} r={isPosition(d.type) && which !== "a" ? 4.5 : 5} className="pl-rc-handle" stroke={which === "sl" ? "#ef4444" : which === "tp" ? "#22c55e" : isPosition(d.type) ? "#94a3b8" : d.color} />)}
      </g>
    );
  };

  const levelTags: { v: number; cls: string; text: string; drag?: boolean }[] = [];
  for (const t of open) {
    const r = rMultiple(t, live.c);
    levelTags.push({
      v: t.entry,
      cls: `is-entry is-${t.side} ${t.pending ? "is-pending" : ""}`,
      text: t.pending ? `${t.side === "buy" ? "BUY" : "SELL"} ${t.pending.toUpperCase()}` : `${t.side === "buy" ? "▲" : "▼"} ${r >= 0 ? "+" : ""}${r.toFixed(2)}R`,
    });
    levelTags.push({ v: t.sl, cls: t.sl === t.entry ? "is-be" : "is-sl", text: `SL ${fmt(t.sl)}`, drag: !!onLevel });
    if (t.tp != null) levelTags.push({ v: t.tp, cls: "is-tp", text: `TP ${fmt(t.tp)}`, drag: !!onLevel });
  }
  // Indicator values at the hovered bar (or the latest one).
  const legIdx = Math.min(ci, Math.max(0, hoverPos ?? ci));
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

  // Indicator panes under the price chart, each with its own scale.
  const paneEls = panes.map((id, pi) => {
    const top = padT + h + pi * paneH;
    const t0 = top + 16;
    const b0 = top + paneH - 6;
    const lines: { sr: Series; color: string; label: string }[] =
      id === "rsi" ? [{ sr: ind.rsi, color: STUDY_COLORS.rsi, label: `RSI ${studies.rsi.n}` }]
        : id === "macd" ? [{ sr: ind.macd, color: STUDY_COLORS.macd, label: "MACD" }, { sr: ind.signal, color: STUDY_COLORS.signal, label: "Signal" }]
        : id === "stoch" ? [{ sr: ind.stochK, color: STUDY_COLORS.stochK, label: "%K" }, { sr: ind.stochD, color: STUDY_COLORS.stochD, label: "%D" }]
        : [{ sr: ind.atr, color: STUDY_COLORS.atr, label: `ATR ${studies.atr.n}` }];
    let pmin = Infinity;
    let pmax = -Infinity;
    if (id === "rsi" || id === "stoch") { pmin = 0; pmax = 100; }
    else {
      for (const l of [...lines.map((q) => q.sr), id === "macd" ? ind.hist : undefined]) {
        if (!l) continue;
        for (let i = first; i <= lastIdx; i++) { const v = l[i]; if (v != null) { pmin = Math.min(pmin, v); pmax = Math.max(pmax, v); } }
      }
      if (!Number.isFinite(pmin)) { pmin = 0; pmax = 1; }
      if (id === "macd") { const m = Math.max(Math.abs(pmin), Math.abs(pmax)) || 1; pmin = -m; pmax = m; }
      if (id === "atr") pmin = Math.min(pmin, 0);
    }
    const py = (v: number) => b0 - ((v - pmin) / (pmax - pmin || 1)) * (b0 - t0);
    const guides = id === "rsi" ? [30, 70] : id === "stoch" ? [20, 80] : id === "macd" ? [0] : [];
    const digits = id === "atr" ? inst.digits : id === "macd" ? inst.digits + 1 : 1;
    const lastVal = lines[0].sr?.[legIdx] ?? null;
    return (
      <g key={id} className="pl-rc-pane">
        <line x1={padL} x2={padL + w + padR} y1={top} y2={top} className="pl-rc-pane-sep" />
        {guides.map((g) => <line key={g} x1={padL} x2={padL + w} y1={py(g)} y2={py(g)} className="pl-rc-pane-guide" />)}
        {id === "rsi" && <rect x={padL} width={w} y={py(70)} height={py(30) - py(70)} className="pl-rc-pane-band" />}
        <g clipPath="url(#pl-rc-plotx)">
          {id === "macd" && ind.hist && Array.from({ length: Math.max(0, lastIdx - first + 1) }, (_, j) => {
            const i = first + j;
            const v = ind.hist[i];
            if (v == null) return null;
            return <rect key={i} x={x(i) - bodyW / 2} width={bodyW} y={Math.min(py(v), py(0))} height={Math.max(0.5, Math.abs(py(v) - py(0)))} className={v >= 0 ? "pl-rc-hist is-up" : "pl-rc-hist is-down"} />;
          })}
          {lines.map((l) => <path key={l.label} d={pathOf(l.sr, py)} stroke={l.color} className="pl-rc-ma" />)}
        </g>
        <text x={padL + 6} y={top + 12} className="pl-rc-pane-label">
          {lines.map((l) => {
            const v = l.sr?.[legIdx];
            return <tspan key={l.label} fill={l.color}>{l.label} {v == null ? "—" : v.toFixed(digits)}{"   "}</tspan>;
          })}
        </text>
        {lastVal != null && (
          <g>
            <rect x={padL + w + 2} y={Math.min(b0 - 8, Math.max(t0 - 8, py(lastVal) - 8))} width={padR - 4} height={16} rx={4} fill={lines[0].color} />
            <text x={padL + w + 6} y={Math.min(b0, Math.max(t0, py(lastVal)))} dy="0.34em" className="pl-rc-tagtext">{lastVal.toFixed(digits)}</text>
          </g>
        )}
      </g>
    );
  });

  // "Place order" for the selected long/short position.
  let placeBtn: ReactNode = null;
  if (sel && isPosition(sel.type) && sel.b && onPlaceOrder && size.width > 0) {
    const side = sel.type === "long" ? "buy" : "sell";
    const kind = orderKind(side, sel.a.p, live.c, inst.pip);
    const l = Math.min(xOf(sel.a), xOf(sel.b));
    const top = Math.min(y(sel.sl!), y(sel.tp!));
    const bottom = Math.max(y(sel.sl!), y(sel.tp!));
    // Under the box (clear of its labels), or over it when there's no room below.
    const below = bottom + 58 < padT + h;
    placeBtn = (
      <div className="pl-rc-place" style={{ left: Math.min(Math.max(padL + 4, l), Math.max(padL + 4, padL + w - 190)), top: below ? bottom + 22 : Math.max(padT + 4, top - 58) }}>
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

  const hlineTags = drawings.filter((d) => d.type === "hline").map((d) => ({ v: d.a.p, color: d.color, id: d.id }));
  const busyY = [live.c, ...levelTags.map((l) => l.v), ...hlineTags.map((l) => l.v)].map(y);

  return (
    <div className={`pl-rc ${fill ? "is-fill" : ""}`}>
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
            onClick={async () => { const text = await editNote(sel); if (text) setDrawings((ds) => ds.map((d) => (d.id === sel.id ? { ...d, text } : d))); }}>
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

      <div ref={ref} className="pl-chart pl-rc-chart" style={fill ? undefined : { height }}>
        <div className="pl-bt-legend">
          <b>{inst.id}</b><span>{TF_LABEL[tf]}</span>
          <strong className={chg >= 0 ? "pl-up" : "pl-down"}>{fmt(live.c)}</strong>
          <span className={chg >= 0 ? "pl-up" : "pl-down"}>{chg >= 0 ? "+" : ""}{((chg / prev.c) * 100).toFixed(2)}%</span>
          <em>{when(legendBar.t, tf, true, timeZone)}</em>
          <span>O <i>{fmt(legendBar.o)}</i></span><span>H <i>{fmt(legendBar.h)}</i></span><span>L <i>{fmt(legendBar.l)}</i></span><span>C <i>{fmt(legendBar.c)}</i></span>
          {flatFeed && <span className="pl-rc-flat">{tr("Line: this feed has one price per bar")}</span>}
          {overlayLegend.map((o) => <span key={o.label} className="pl-rc-study-leg" style={{ color: o.color }}>{o.label} <i>{o.value == null ? "—" : fmt(o.value)}</i></span>)}
        </div>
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
        {size.width > 0 && (
          <svg ref={svgRef} width={size.width} height={height} role="img" aria-label={__t("Replay candlestick chart")}
            className={`pl-rc-svg ${tool !== "cursor" ? "is-drawing" : ""} ${dragging ? "is-dragging" : ""}`}
            onPointerDown={onDown} onPointerMove={onMove} onPointerUp={onUp} onPointerCancel={onUp}
            onPointerLeave={(e) => { if (e.pointerType === "mouse") setHover(null); }}>
            <defs>
              <marker id="pl-rc-arrow" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">
                <path d="M0,0L10,5L0,10z" fill="context-stroke" />
              </marker>
              <clipPath id="pl-rc-plot"><rect x={padL} y={padT} width={w} height={h} /></clipPath>
              <clipPath id="pl-rc-plotx"><rect x={padL} y={padT} width={w} height={h + paneTotal} /></clipPath>
              <linearGradient id="pl-rc-future" x1="0" x2="1">
                <stop offset="0" stopColor="rgb(var(--pl-ink))" stopOpacity="0" />
                <stop offset="1" stopColor="rgb(var(--pl-ink))" stopOpacity="0.05" />
              </linearGradient>
            </defs>
            {x(ci) + slot / 2 < padL + w && <rect x={Math.max(padL, x(ci) + slot / 2)} y={padT} width={padL + w - Math.max(padL, x(ci) + slot / 2)} height={h} fill="url(#pl-rc-future)" />}
            {ticks.map((v) => (
              <g key={v}>
                <line x1={padL} x2={padL + w} y1={y(v)} y2={y(v)} className="pl-gridline" />
                {!busyY.some((by) => Math.abs(by - y(v)) < 13) && <text x={padL + w + 6} y={y(v)} dy="0.32em" className="pl-tick">{v.toFixed(inst.digits > 3 ? 4 : inst.digits)}</text>}
              </g>
            ))}
            {view.map((k, j) => ((j + first) % labelEvery === 0 && x(j + first) > padL + 36 && x(j + first) < padL + w - 30 ? <text key={k.t} x={x(j + first)} y={height - 6} textAnchor="middle" className="pl-tick">{when(k.t, tf, false, timeZone)}</text> : null))}
            <g clipPath="url(#pl-rc-plot)">
              {startPos > 0 && (
                <g>
                  <line x1={x(startPos) - slot / 2} x2={x(startPos) - slot / 2} y1={padT} y2={padT + h} className="pl-bt-startline" />
                  <text x={x(startPos) - slot / 2 + 4} y={padT + 12} className="pl-bt-starttext"><T>{"START"}</T></text>
                </g>
              )}
              {studies.bb.on && ind.bbUp && (
                <g className="pl-rc-bb">
                  <path d={`${pathOf(ind.bbUp)}${pathOf(ind.bbLo).replace(/^M/, "L").split("L").filter(Boolean).reverse().map((p) => `L${p}`).join("")}Z`} className="pl-rc-bb-fill" />
                  <path d={pathOf(ind.bbUp)} stroke={STUDY_COLORS.bb} />
                  <path d={pathOf(ind.bbLo)} stroke={STUDY_COLORS.bb} />
                  <path d={pathOf(ind.bbMid)} stroke={STUDY_COLORS.bb} strokeDasharray="4 3" />
                </g>
              )}
              {style === "line" ? (
                <path d={pathOf(display.map((k) => k.c))} className="pl-rc-line" />
              ) : view.map((k, j) => {
                const i = j + first;
                const up = k.c >= k.o;
                if (style === "bars") {
                  const tick = Math.max(2, bodyW / 2);
                  return (
                    <g key={k.t} className={`pl-rc-ohlc ${up ? "is-up" : "is-down"}`}>
                      <line x1={x(i)} x2={x(i)} y1={y(k.h)} y2={y(k.l)} />
                      <line x1={x(i) - tick} x2={x(i)} y1={y(k.o)} y2={y(k.o)} />
                      <line x1={x(i)} x2={x(i) + tick} y1={y(k.c)} y2={y(k.c)} />
                    </g>
                  );
                }
                const top = y(Math.max(k.o, k.c));
                const bh = Math.max(1, Math.abs(y(k.o) - y(k.c)));
                return (
                  <g key={k.t} className={up ? "pl-bt-up" : "pl-bt-down"}>
                    <line x1={x(i)} x2={x(i)} y1={y(k.h)} y2={y(k.l)} />
                    <rect x={x(i) - bodyW / 2} y={top} width={bodyW} height={bh} rx={bodyW > 5 ? 1.5 : 0} />
                  </g>
                );
              })}
              {(["ema1", "ema2", "sma"] as const).map((key) => studies[key].on && ind[key] ? <path key={key} d={pathOf(ind[key])} className="pl-rc-ma" stroke={STUDY_COLORS[key]} /> : null)}
              {trades.filter((t) => t.exit != null && t.closeT! <= live.t).map((t) => {
                const xa = x(barPos(times, t.openT, step));
                const xb = x(barPos(times, t.closeT!, step));
                if (xb < padL || xa > padL + w) return null;
                const win = rMultiple(t, t.exit!) > 0;
                return (
                  <g key={t.id} className={`pl-bt-done ${win ? "is-win" : "is-loss"}`}>
                    <line x1={xa} y1={y(t.entry)} x2={xb} y2={y(t.exit!)} />
                    <path d={t.side === "buy" ? `M${xa - 5},${y(t.entry) + 9}l5,-7l5,7z` : `M${xa - 5},${y(t.entry) - 9}l5,7l5,-7z`} className={`pl-bt-arrow is-${t.side}`} />
                    <circle cx={xb} cy={y(t.exit!)} r={3.5} />
                  </g>
                );
              })}
              {open.map((t) => {
                const xa = Math.max(padL, x(barPos(times, t.openT, step)));
                const end = padL + w;
                const win = rMultiple(t, live.c) >= 0;
                return (
                  <g key={t.id} className={t.pending ? "is-pending" : ""}>
                    {t.tp != null && <rect x={xa} width={Math.max(0, end - xa)} y={Math.min(y(t.tp), y(t.entry))} height={Math.abs(y(t.tp) - y(t.entry))} className="pl-bt-zone is-tp" />}
                    <rect x={xa} width={Math.max(0, end - xa)} y={Math.min(y(t.sl), y(t.entry))} height={Math.abs(y(t.sl) - y(t.entry))} className="pl-bt-zone is-sl" />
                    {!t.pending && <line x1={xa} x2={x(ci)} y1={y(t.entry)} y2={y(live.c)} className={`pl-bt-run ${win ? "is-win" : "is-loss"}`} />}
                  </g>
                );
              })}
              {drawings.map((d) => renderDrawing(d))}
              {draft && renderDrawing(draft, true)}
            </g>
            {levelTags.map((l, i) => (
              <g key={i} className={`pl-bt-level ${l.cls} ${l.drag ? "is-draggable" : ""}`}>
                <line x1={padL} x2={padL + w} y1={y(l.v)} y2={y(l.v)} />
                <rect x={padL + w + 2} y={y(l.v) - 8} width={padR - 4} height={16} rx={4} />
                <text x={padL + w + 6} y={y(l.v)} dy="0.34em">{compact && l.drag ? fmt(l.v) : <T>{l.text}</T>}</text>
                {l.drag && <text x={padL + w - 4} y={y(l.v)} dy="0.34em" textAnchor="end" className="pl-rc-grip">⇕</text>}
              </g>
            ))}
            {hlineTags.map((l) => (
              <g key={l.id}>
                <rect x={padL + w + 2} y={y(l.v) - 8} width={padR - 4} height={16} rx={4} fill={l.color} />
                <text x={padL + w + 6} y={y(l.v)} dy="0.34em" className="pl-rc-tagtext">{fmt(l.v)}</text>
              </g>
            ))}
            <g className={`pl-bt-last ${live.c >= live.o ? "is-up" : "is-down"}`}>
              <line x1={padL} x2={padL + w} y1={y(live.c)} y2={y(live.c)} />
              <rect x={padL + w + 2} y={y(live.c) - 9} width={padR - 4} height={18} rx={4} />
              <text x={padL + w + 6} y={y(live.c)} dy="0.34em">{fmt(live.c)}</text>
            </g>
            {paneEls}
            {hover && hover.X >= padL && hover.X <= padL + w && hover.Y >= padT && hover.Y <= padT + h + paneTotal && (
              <g className="pl-rc-cross">
                {hover.Y <= padT + h && <line x1={padL} x2={padL + w} y1={hover.Y} y2={hover.Y} />}
                <line x1={x(Math.round(posAt(hover.X)))} x2={x(Math.round(posAt(hover.X)))} y1={padT} y2={padT + h + paneTotal} />
                {hover.Y <= padT + h && <rect x={padL + w + 2} y={hover.Y - 9} width={padR - 4} height={18} rx={4} />}
                {hover.Y <= padT + h && <text x={padL + w + 6} y={hover.Y} dy="0.34em">{fmt(priceAt(hover.Y))}</text>}
                {Math.round(posAt(hover.X)) <= ci && (
                  <>
                    <rect x={x(Math.round(posAt(hover.X))) - 52} y={height - padB + 2} width={104} height={18} rx={4} />
                    <text x={x(Math.round(posAt(hover.X)))} y={height - padB + 11} dy="0.34em" textAnchor="middle">{when(barTime(times, posAt(hover.X), step), tf, false, timeZone)}</text>
                  </>
                )}
              </g>
            )}
          </svg>
        )}
        <div className="pl-rc-zoom" style={{ right: padR + 8, bottom: padB + paneTotal + 8 }}>
          <button type="button" onClick={() => zoom(1.25)} aria-label={tr("Zoom out")}>−</button>
          <button type="button" onClick={() => zoom(0.8)} aria-label={tr("Zoom in")}>+</button>
          {Math.abs(off) > 0.5 && <button type="button" className="is-latest" onClick={() => setOffset(0)} aria-label={tr("Go to the latest candle")}>⇥</button>}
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
