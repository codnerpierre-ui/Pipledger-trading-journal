"use client";

import { useEffect, useMemo, useRef, useState, type Dispatch, type PointerEvent as ReactPointerEvent, type ReactNode, type SetStateAction } from "react";
import { BT_TIMEFRAMES, rMultiple, type BtInstrument, type BtTimeframe, type BtTrade, type Candle } from "@/lib/backtest";
import { DRAW_COLORS, FIB_LEVELS, barPos, barTime, fibPrice, twoPoint, type Drawing, type DrawingType, type Pt } from "@/lib/drawings";
import { niceTicks } from "./dashboard/charts";
import { useSize } from "./dashboard/ui";
import { useT, T } from "./prefs";

/** "Oct 9 21:00" (or "Oct 9, 2025" on daily charts), in UTC. */
export function when(t: number, tf: BtTimeframe, withYear = false) {
  const d = new Date(t * 1000);
  const date = d.toLocaleDateString("en-US", { month: "short", day: "numeric", year: withYear || tf === "D1" ? "numeric" : undefined, timeZone: "UTC" });
  if (tf === "D1") return date;
  return `${date} ${d.toLocaleTimeString("en-US", { hour: "2-digit", minute: "2-digit", hour12: false, timeZone: "UTC" })}`;
}

type Tool = "cursor" | DrawingType;
type Level = "sl" | "tp";
type Drag =
  | { kind: "pan"; x0: number; off0: number; moved: boolean; touch: boolean; X: number; Y: number }
  | { kind: "draft"; x0: number; y0: number }
  | { kind: "level"; id: string; which: Level }
  | { kind: "handle"; id: string; which: "a" | "b" }
  | { kind: "move"; id: string; pos0: number; p0: number; orig: Drawing }
  | { kind: "pinch"; d0: number; bars0: number };

const ic = (d: ReactNode) => <svg viewBox="0 0 20 20" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden>{d}</svg>;
const TOOLS: { id: Tool; label: string; icon: ReactNode }[] = [
  { id: "cursor", label: "Move / pan", icon: ic(<path d="M5 3l10 6-4.5 1.2L8.5 15z" />) },
  { id: "trend", label: "Trend line", icon: ic(<><path d="M4 16L16 4" /><circle cx="4" cy="16" r="1.6" /><circle cx="16" cy="4" r="1.6" /></>) },
  { id: "ray", label: "Ray", icon: ic(<><path d="M4 15L18 5" /><circle cx="4" cy="15" r="1.6" /><circle cx="10" cy="10.7" r="1.6" /></>) },
  { id: "hline", label: "Horizontal line", icon: ic(<><path d="M2 10h16" /><circle cx="10" cy="10" r="1.6" /></>) },
  { id: "vline", label: "Vertical line", icon: ic(<><path d="M10 2v16" /><circle cx="10" cy="10" r="1.6" /></>) },
  { id: "rect", label: "Rectangle", icon: ic(<rect x="3.5" y="5" width="13" height="10" rx="1" />) },
  { id: "fib", label: "Fibonacci retracement", icon: ic(<><path d="M3 4h14M3 8h14M3 11h14M3 16h14" /><path d="M4 16L16 4" strokeDasharray="2 2" /></>) },
];

const newId = () => Math.random().toString(36).slice(2, 10);

function distToSegment(px: number, py: number, ax: number, ay: number, bx: number, by: number) {
  const dx = bx - ax;
  const dy = by - ay;
  const len = dx * dx + dy * dy;
  const k = len ? Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / len)) : 0;
  return Math.hypot(px - (ax + k * dx), py - (ay + k * dy));
}

export function ReplayChart({ candles, ci, trades, inst, tf, startT, drawings, setDrawings, onLevel }: {
  candles: Candle[];
  ci: number;
  trades: BtTrade[];
  inst: BtInstrument;
  tf: BtTimeframe;
  startT: number;
  drawings: Drawing[];
  setDrawings: Dispatch<SetStateAction<Drawing[]>>;
  onLevel: (id: string, which: Level, price: number) => void;
}) {
  const __t = useT();
  const tr = useT();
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

  const step = BT_TIMEFRAMES[tf].seconds;
  const times = useMemo(() => candles.map((k) => k.t), [candles]);
  const compact = size.width > 0 && size.width < 560;
  const height = compact ? 380 : 480;
  const padL = 4;
  const padR = compact ? 64 : 78;
  const padT = 34;
  const padB = 24;
  const w = Math.max(0, size.width - padL - padR);
  const h = height - padT - padB;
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
  const view = first <= lastIdx ? candles.slice(first, lastIdx + 1) : [];
  const live = candles[ci];
  const open = trades.filter((t) => t.exit == null);

  let lo = view.length ? Math.min(...view.map((k) => k.l)) : live.l;
  let hi = view.length ? Math.max(...view.map((k) => k.h)) : live.h;
  for (const t of open) {
    lo = Math.min(lo, t.sl, t.tp ?? lo);
    hi = Math.max(hi, t.sl, t.tp ?? hi);
  }
  const pad = (hi - lo) * 0.07 || hi * 0.001;
  lo -= pad;
  hi += pad;
  const y = (v: number) => padT + h - ((v - lo) / (hi - lo || 1)) * h;
  const priceAt = (Y: number) => lo + ((padT + h - Y) / (h || 1)) * (hi - lo);
  const xOf = (p: Pt) => x(barPos(times, p.t, step));
  const fmt = (v: number) => v.toFixed(inst.digits);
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
      if (!twoPoint(tool)) { finish({ id: newId(), type: tool, a: pt, color }); return; }
      if (draft) { finish({ ...draft, b: pt }); return; }
      setDraft({ id: newId(), type: tool, a: pt, b: pt, color });
      drag.current = { kind: "draft", x0: X, y0: Y };
      return;
    }

    const tol = touch ? 16 : 8;
    // Stop and target lines of open trades can be dragged.
    for (const t of open) {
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
      for (const which of ["a", "b"] as const) {
        const p = sel[which];
        if (!p) continue;
        const hx = sel.type === "hline" ? Math.min(Math.max(xOf(p), padL), padL + w) : xOf(p);
        const hy = sel.type === "vline" ? padT + h / 2 : y(p.p);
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
    else if (d.kind === "level") onLevel(d.id, d.which, pt.p);
    else if (d.kind === "handle") setDrawings((ds) => ds.map((x) => (x.id === d.id ? { ...x, [d.which]: pt } : x)));
    else if (d.kind === "move") {
      const dPos = Math.round(posAt(X) - d.pos0);
      const dp = priceAt(Y) - d.p0;
      const shift = (p: Pt): Pt => ({ t: barTime(times, barPos(times, p.t, step) + dPos, step), p: p.p + dp });
      setDrawings((ds) => ds.map((x) => (x.id === d.id ? { ...x, a: shift(d.orig.a), ...(d.orig.b ? { b: shift(d.orig.b) } : {}) } : x)));
    }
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
    const handles: [number, number][] = d.type === "hline" ? [[Math.min(Math.max(xa, padL + 12), padL + w - 12), ya]] : d.type === "vline" ? [[xa, padT + h / 2]] : [[xa, ya], [xb, yb]];
    return (
      <g key={d.id + (ghost ? "-draft" : "")} className={`pl-rc-drawing ${ghost ? "is-ghost" : ""}`}>
        {body}
        {(isSel || ghost) && handles.map(([hx, hy], i) => <circle key={i} cx={hx} cy={hy} r={5} className="pl-rc-handle" stroke={d.color} />)}
      </g>
    );
  };

  const levelTags: { v: number; cls: string; text: string; drag?: boolean }[] = [];
  for (const t of open) {
    const r = rMultiple(t, live.c);
    levelTags.push({ v: t.entry, cls: `is-entry is-${t.side}`, text: `${t.side === "buy" ? "▲" : "▼"} ${r >= 0 ? "+" : ""}${r.toFixed(2)}R` });
    levelTags.push({ v: t.sl, cls: t.sl === t.entry ? "is-be" : "is-sl", text: `SL ${fmt(t.sl)}`, drag: true });
    if (t.tp != null) levelTags.push({ v: t.tp, cls: "is-tp", text: `TP ${fmt(t.tp)}`, drag: true });
  }
  const hlineTags = drawings.filter((d) => d.type === "hline").map((d) => ({ v: d.a.p, color: d.color, id: d.id }));
  const busyY = [live.c, ...levelTags.map((l) => l.v), ...hlineTags.map((l) => l.v)].map(y);

  return (
    <div className="pl-rc">
      <div className="pl-rc-tools" role="toolbar" aria-label={tr("Drawing tools")}>
        {TOOLS.map((t) => (
          <button key={t.id} type="button" className={tool === t.id ? "is-on" : ""} aria-pressed={tool === t.id} title={tr(t.label)} aria-label={tr(t.label)}
            onClick={() => { setTool(t.id); setDraft(null); if (t.id !== "cursor") setSelected(null); }}>
            {t.icon}
          </button>
        ))}
        <span className="pl-rc-sep" />
        <div className="pl-rc-colors">
          {DRAW_COLORS.map((c) => (
            <button key={c} type="button" className={`pl-rc-color ${(sel?.color ?? color) === c ? "is-on" : ""}`} style={{ background: c }} aria-label={c}
              onClick={() => { setColor(c); if (sel) setDrawings((ds) => ds.map((d) => (d.id === sel.id ? { ...d, color: c } : d))); }} />
          ))}
        </div>
        <span className="pl-rc-sep" />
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

      <div ref={ref} className="pl-chart pl-rc-chart" style={{ height }}>
        <div className="pl-bt-legend">
          <b>{inst.id}</b><span>{tf}</span>
          <strong className={chg >= 0 ? "pl-up" : "pl-down"}>{fmt(live.c)}</strong>
          <span className={chg >= 0 ? "pl-up" : "pl-down"}>{chg >= 0 ? "+" : ""}{((chg / prev.c) * 100).toFixed(2)}%</span>
          <em>{when(legendBar.t, tf, true)}</em>
          <span>O <i>{fmt(legendBar.o)}</i></span><span>H <i>{fmt(legendBar.h)}</i></span><span>L <i>{fmt(legendBar.l)}</i></span><span>C <i>{fmt(legendBar.c)}</i></span>
        </div>
        {tool !== "cursor" && <div className="pl-rc-hint">{draft ? tr("Tap the second point") : twoPoint(tool) ? tr("Tap or drag on the chart to draw") : tr("Tap on the chart to place the line")}</div>}
        {size.width > 0 && (
          <svg ref={svgRef} width={size.width} height={height} role="img" aria-label={__t("Replay candlestick chart")}
            className={`pl-rc-svg ${tool !== "cursor" ? "is-drawing" : ""} ${dragging ? "is-dragging" : ""}`}
            onPointerDown={onDown} onPointerMove={onMove} onPointerUp={onUp} onPointerCancel={onUp}
            onPointerLeave={(e) => { if (e.pointerType === "mouse") setHover(null); }}>
            <defs>
              <clipPath id="pl-rc-plot"><rect x={padL} y={padT} width={w} height={h} /></clipPath>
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
            {view.map((k, j) => ((j + first) % labelEvery === 0 && x(j + first) > padL + 36 && x(j + first) < padL + w - 30 ? <text key={k.t} x={x(j + first)} y={height - 6} textAnchor="middle" className="pl-tick">{when(k.t, tf)}</text> : null))}
            <g clipPath="url(#pl-rc-plot)">
              {startPos > 0 && (
                <g>
                  <line x1={x(startPos) - slot / 2} x2={x(startPos) - slot / 2} y1={padT} y2={padT + h} className="pl-bt-startline" />
                  <text x={x(startPos) - slot / 2 + 4} y={padT + 12} className="pl-bt-starttext"><T>{"START"}</T></text>
                </g>
              )}
              {view.map((k, j) => {
                const i = j + first;
                const up = k.c >= k.o;
                const top = y(Math.max(k.o, k.c));
                const bh = Math.max(1, Math.abs(y(k.o) - y(k.c)));
                return (
                  <g key={k.t} className={up ? "pl-bt-up" : "pl-bt-down"}>
                    <line x1={x(i)} x2={x(i)} y1={y(k.h)} y2={y(k.l)} />
                    <rect x={x(i) - bodyW / 2} y={top} width={bodyW} height={bh} rx={bodyW > 5 ? 1.5 : 0} />
                  </g>
                );
              })}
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
                  <g key={t.id}>
                    {t.tp != null && <rect x={xa} width={Math.max(0, end - xa)} y={Math.min(y(t.tp), y(t.entry))} height={Math.abs(y(t.tp) - y(t.entry))} className="pl-bt-zone is-tp" />}
                    <rect x={xa} width={Math.max(0, end - xa)} y={Math.min(y(t.sl), y(t.entry))} height={Math.abs(y(t.sl) - y(t.entry))} className="pl-bt-zone is-sl" />
                    <line x1={xa} x2={x(ci)} y1={y(t.entry)} y2={y(live.c)} className={`pl-bt-run ${win ? "is-win" : "is-loss"}`} />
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
            {hover && hover.X >= padL && hover.X <= padL + w && hover.Y >= padT && hover.Y <= padT + h && (
              <g className="pl-rc-cross">
                <line x1={padL} x2={padL + w} y1={hover.Y} y2={hover.Y} />
                <line x1={x(Math.round(posAt(hover.X)))} x2={x(Math.round(posAt(hover.X)))} y1={padT} y2={padT + h} />
                <rect x={padL + w + 2} y={hover.Y - 9} width={padR - 4} height={18} rx={4} />
                <text x={padL + w + 6} y={hover.Y} dy="0.34em">{fmt(priceAt(hover.Y))}</text>
                {Math.round(posAt(hover.X)) <= ci && (
                  <>
                    <rect x={x(Math.round(posAt(hover.X))) - 52} y={height - padB + 2} width={104} height={18} rx={4} />
                    <text x={x(Math.round(posAt(hover.X)))} y={height - padB + 11} dy="0.34em" textAnchor="middle">{when(barTime(times, posAt(hover.X), step), tf)}</text>
                  </>
                )}
              </g>
            )}
          </svg>
        )}
        <div className="pl-rc-zoom" style={{ right: padR + 8, bottom: padB + 8 }}>
          <button type="button" onClick={() => zoom(1.25)} aria-label={tr("Zoom out")}>−</button>
          <button type="button" onClick={() => zoom(0.8)} aria-label={tr("Zoom in")}>+</button>
          {Math.abs(off) > 0.5 && <button type="button" className="is-latest" onClick={() => setOffset(0)} aria-label={tr("Go to the latest candle")}>⇥</button>}
        </div>
      </div>
    </div>
  );
}
