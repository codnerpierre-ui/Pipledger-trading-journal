"use client";

import { useId, useState, type PointerEvent, type ReactNode } from "react";
import type { DayPnl } from "@/lib/dashboard";
import { compact, signed, useSize } from "./ui";
import { useT, T } from "../prefs";

const shortDate = (day: string) =>
  new Date(`${day}T12:00:00`).toLocaleDateString("en-US", { month: "short", day: "numeric" });
const longDate = (day: string) =>
  new Date(`${day}T12:00:00`).toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric", year: "numeric" });

/** Round axis ticks covering [min, max]. */
export function niceTicks(min: number, max: number, count = 4): number[] {
  if (min === max) {
    const pad = Math.abs(min) || 100;
    min -= pad;
    max += pad;
  }
  const raw = (max - min) / count;
  const mag = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 2.5, 5, 10].map((m) => m * mag).find((s) => s >= raw) ?? 10 * mag;
  const lo = Math.floor(min / step) * step;
  const hi = Math.ceil(max / step) * step;
  // Enough decimals for the step (forex prices need 4–5), never fewer than 2.
  const decimals = Math.max(2, 1 - Math.floor(Math.log10(step)));
  const ticks: number[] = [];
  for (let v = lo; v <= hi + step / 2; v += step) ticks.push(Number(v.toFixed(decimals)));
  return ticks;
}

/**
 * Daily P&L bars or a cumulative equity area, drawn as SVG at the container's
 * pixel width so text stays crisp. Hover any day for details.
 */
export function PnlChart({ days, mode, height: fixedHeight }: { days: DayPnl[]; mode: "Daily" | "Equity"; height?: number }) {
  const __t = useT();
  const [ref, size] = useSize<HTMLDivElement>();
  const width = size.width;
  const height = fixedHeight ?? Math.max(240, size.height);
  const [hover, setHover] = useState<number | null>(null);
  const uid = useId().replace(/:/g, "");

  const padL = 58;
  const padR = 12;
  const padT = 22;
  const padB = 28;
  const w = Math.max(0, width - padL - padR);
  const h = height - padT - padB;

  let equity = 0;
  const cum = days.map((d) => (equity += d.pnl));
  const values = mode === "Daily" ? days.map((d) => d.pnl) : [0, ...cum];
  const ticks = niceTicks(Math.min(0, ...values), Math.max(0, ...values));
  const yMin = ticks[0];
  const yMax = ticks[ticks.length - 1];
  const y = (v: number) => padT + h - ((v - yMin) / (yMax - yMin || 1)) * h;

  const n = days.length;
  const slot = n ? w / n : w;
  const barW = Math.max(3, Math.min(30, slot * 0.62));
  const x = (i: number) => padL + slot * i + slot / 2;
  const labelEvery = Math.max(1, Math.ceil(n / Math.max(2, Math.floor(w / 80))));
  const showValues = n > 0 && n <= 16 && slot > 44;

  const ex = (i: number) => padL + (n <= 1 ? w / 2 : (w * i) / (n - 1 || 1));
  const linePts = cum.map((v, i) => [ex(i), y(v)] as const);
  const line = linePts.map(([px, py], i) => `${i ? "L" : "M"}${px.toFixed(1)},${py.toFixed(1)}`).join(" ");
  const area = linePts.length
    ? `${line} L${linePts[linePts.length - 1][0].toFixed(1)},${y(yMin).toFixed(1)} L${linePts[0][0].toFixed(1)},${y(yMin).toFixed(1)} Z`
    : "";
  const up = (cum[cum.length - 1] ?? 0) >= 0;

  const hoverX = hover == null ? null : mode === "Daily" ? x(hover) : ex(hover);
  const hoverDay = hover == null ? null : days[hover];
  const hoverVal = hover == null ? null : mode === "Daily" ? days[hover].pnl : cum[hover];

  function onMove(e: PointerEvent<SVGRectElement>) {
    if (!n) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const px = e.clientX - rect.left;
    const i = mode === "Daily" ? Math.floor(px / slot) : Math.round((px / (w || 1)) * (n - 1));
    setHover(Math.max(0, Math.min(n - 1, i)));
  }

  return (
    <div ref={ref} className={`pl-chart ${fixedHeight ? "" : "pl-chart-fill"}`} style={fixedHeight ? { height: fixedHeight } : undefined}>
      {width > 0 && (
        <svg width={width} height={height} role="img" aria-label={mode === "Daily" ? __t("Daily profit and loss") : __t("Equity curve")}>
          <defs>
            <linearGradient id={`up-${uid}`} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="#5ef0a0" />
              <stop offset="55%" stopColor="#22c55e" stopOpacity="0.75" />
              <stop offset="100%" stopColor="#16a34a" stopOpacity="0.12" />
            </linearGradient>
            <linearGradient id={`dn-${uid}`} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="#e11d48" stopOpacity="0.12" />
              <stop offset="45%" stopColor="#f43f5e" stopOpacity="0.75" />
              <stop offset="100%" stopColor="#fb7185" />
            </linearGradient>
            <linearGradient id={`area-${uid}`} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor={up ? "#22c55e" : "#f43f5e"} stopOpacity="0.32" />
              <stop offset="100%" stopColor={up ? "#22c55e" : "#f43f5e"} stopOpacity="0" />
            </linearGradient>
            <linearGradient id={`hl-${uid}`} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="#ffffff" stopOpacity="0" />
              <stop offset="50%" stopColor="#ffffff" stopOpacity="0.045" />
              <stop offset="100%" stopColor="#ffffff" stopOpacity="0" />
            </linearGradient>
            <filter id={`glow-${uid}`} x="-50%" y="-50%" width="200%" height="200%">
              <feGaussianBlur stdDeviation="6" />
            </filter>
          </defs>

          {ticks.map((t) => (
            <g key={t}>
              <line x1={padL} x2={padL + w} y1={y(t)} y2={y(t)} className={t === 0 ? "pl-axis-zero" : "pl-gridline"} />
              <text x={padL - 10} y={y(t)} dy="0.32em" textAnchor="end" className="pl-tick">
                {t === 0 ? "$0" : compact(t)}
              </text>
            </g>
          ))}

          {hoverX != null && mode === "Daily" && (
            <rect x={hoverX - slot / 2} y={padT} width={slot} height={h} fill={`url(#hl-${uid})`} />
          )}

          {mode === "Daily" ? (
            <>
              <g filter={`url(#glow-${uid})`} opacity="0.55">
                {days.map((d, i) => {
                  const top = y(Math.max(0, d.pnl));
                  const bh = Math.max(2, Math.abs(y(d.pnl) - y(0)));
                  return <rect key={d.day} x={x(i) - barW / 2} y={top} width={barW} height={bh} rx={Math.min(6, barW / 2.5)} fill={d.pnl >= 0 ? "#22c55e" : "#f43f5e"} opacity={hover === i ? 0.9 : 0.35} />;
                })}
              </g>
              {days.map((d, i) => {
                const top = y(Math.max(0, d.pnl));
                const bh = Math.max(2, Math.abs(y(d.pnl) - y(0)));
                return (
                  <g key={d.day} className="pl-bar-g" opacity={hover == null || hover === i ? 1 : 0.55}>
                    <rect x={x(i) - barW / 2} y={top} width={barW} height={bh} rx={Math.min(6, barW / 2.5)} fill={`url(#${d.pnl >= 0 ? "up" : "dn"}-${uid})`} />
                    <rect x={x(i) - barW / 2} y={d.pnl >= 0 ? top : top + bh - 1.5} width={barW} height={1.5} rx={0.75} fill={d.pnl >= 0 ? "#b6ffd4" : "#ffc4cf"} opacity="0.85" />
                    {showValues && (
                      <text x={x(i)} y={d.pnl >= 0 ? top - 7 : top + bh + 13} textAnchor="middle" className={`pl-bar-val ${d.pnl >= 0 ? "pl-up" : "pl-down"}`}>
                        {compact(d.pnl)}
                      </text>
                    )}
                  </g>
                );
              })}
            </>
          ) : (
            <>
              <path d={area} fill={`url(#area-${uid})`} />
              <path d={line} fill="none" stroke={up ? "#22c55e" : "#f43f5e"} strokeWidth="5" opacity="0.35" filter={`url(#glow-${uid})`} />
              <path d={line} fill="none" stroke={up ? "#4ade80" : "#fb7185"} strokeWidth="2" strokeLinejoin="round" strokeLinecap="round" />
              {linePts.length > 0 && (
                <circle cx={linePts[linePts.length - 1][0]} cy={linePts[linePts.length - 1][1]} r="4" fill={up ? "#4ade80" : "#fb7185"} stroke="#0b0c0f" strokeWidth="2" />
              )}
              {hoverX != null && <line x1={hoverX} x2={hoverX} y1={padT} y2={padT + h} className="pl-crosshair" />}
              {hover != null && <circle cx={linePts[hover][0]} cy={linePts[hover][1]} r="5" fill="#0b0c0f" stroke={up ? "#4ade80" : "#fb7185"} strokeWidth="2" />}
            </>
          )}

          {days.map((d, i) =>
            i % labelEvery === 0 || (i === n - 1 && n < 4) ? (
              <text key={d.day} x={mode === "Daily" ? x(i) : ex(i)} y={height - 8} textAnchor="middle" className="pl-tick">
                {shortDate(d.day)}
              </text>
            ) : null,
          )}

          <rect x={padL} y={padT} width={w} height={h} fill="transparent" onPointerMove={onMove} onPointerLeave={() => setHover(null)} />
        </svg>
      )}
      {hoverDay && hoverX != null && hoverVal != null && (
        <div
          className="pl-tooltip"
          style={{ left: Math.min(Math.max(hoverX + 14, 8), width - 168), top: Math.max(8, y(Math.max(0, hoverVal)) - 10) }}
        >
          <div className="pl-tooltip-date">{longDate(hoverDay.day)}</div>
          <div className={`pl-tooltip-val ${hoverVal >= 0 ? "pl-up" : "pl-down"}`}>{signed(hoverVal)}</div>
          <div className="pl-tooltip-sub">
            {mode === "Daily"
              ? <T>{`${hoverDay.trades} trade${hoverDay.trades === 1 ? "" : "s"} · ${hoverDay.wins}W ${hoverDay.trades - hoverDay.wins}L`}</T>
              : <T>{`Day ${signed(hoverDay.pnl)} · ${hoverDay.trades} trade${hoverDay.trades === 1 ? "" : "s"}`}</T>}
          </div>
        </div>
      )}
    </div>
  );
}

/** Circular score gauge with a gradient arc and glow. value 0..100. */
export function Ring({ value, size = 132, stroke = 10, children, color = "green" }: {
  value: number;
  size?: number;
  stroke?: number;
  children?: ReactNode;
  color?: "green" | "amber" | "red";
}) {
  const uid = useId().replace(/:/g, "");
  const r = (size - stroke) / 2 - 4;
  const c = 2 * Math.PI * r;
  const v = Math.max(0, Math.min(100, value));
  const [a, b] = color === "green" ? ["#86efac", "#16a34a"] : color === "amber" ? ["#fde68a", "#d97706"] : ["#fda4af", "#e11d48"];
  return (
    <div className="pl-ring" style={{ width: size, height: size }}>
      <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`}>
        <defs>
          <linearGradient id={`ring-${uid}`} x1="0" y1="0" x2="1" y2="1">
            <stop offset="0%" stopColor={a} />
            <stop offset="100%" stopColor={b} />
          </linearGradient>
          <filter id={`rglow-${uid}`} x="-30%" y="-30%" width="160%" height="160%">
            <feGaussianBlur stdDeviation="4" />
          </filter>
        </defs>
        <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke="rgba(255,255,255,0.06)" strokeWidth={stroke} />
        {Array.from({ length: 40 }, (_, i) => {
          const ang = (i / 40) * Math.PI * 2 - Math.PI / 2;
          const r1 = r + stroke / 2 + 3;
          const r2 = r1 + 3;
          return (
            <line key={i} x1={size / 2 + Math.cos(ang) * r1} y1={size / 2 + Math.sin(ang) * r1} x2={size / 2 + Math.cos(ang) * r2} y2={size / 2 + Math.sin(ang) * r2}
              stroke={i / 40 <= v / 100 ? b : "rgba(255,255,255,0.08)"} strokeWidth="1.2" strokeLinecap="round" />
          );
        })}
        <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke={`url(#ring-${uid})`} strokeWidth={stroke} strokeLinecap="round"
          strokeDasharray={`${(c * v) / 100} ${c}`} transform={`rotate(-90 ${size / 2} ${size / 2})`} filter={`url(#rglow-${uid})`} opacity="0.6" />
        <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke={`url(#ring-${uid})`} strokeWidth={stroke} strokeLinecap="round"
          strokeDasharray={`${(c * v) / 100} ${c}`} transform={`rotate(-90 ${size / 2} ${size / 2})`} />
      </svg>
      <div className="pl-ring-center">{children}</div>
    </div>
  );
}

/** Half-circle meter from calm (green) to tilt (red). level 0..100. */
export function TiltGauge({ level, label }: { level: number; label: string }) {
  const __t = useT();
  const uid = useId().replace(/:/g, "");
  const W = 220;
  const H = 122;
  const cx = W / 2;
  const cy = 112;
  const r = 92;
  const v = Math.max(0, Math.min(100, level)) / 100;
  const pt = (t: number, rr = r) => [cx - Math.cos(Math.PI * t) * rr, cy - Math.sin(Math.PI * t) * rr] as const;
  const [sx, sy] = pt(0);
  const [exx, eyy] = pt(1);
  const [nx, ny] = pt(v, r - 2);
  const segs = 24;
  return (
    <svg className="pl-tilt" viewBox={`0 0 ${W} ${H}`} width="100%" role="img" aria-label={__t(`Tilt level ${Math.round(level)} of 100`)}>
      <defs>
        <linearGradient id={`tilt-${uid}`} x1="0" x2="1" y1="0" y2="0">
          <stop offset="0%" stopColor="#22c55e" />
          <stop offset="55%" stopColor="#f59e0b" />
          <stop offset="100%" stopColor="#f43f5e" />
        </linearGradient>
        <filter id={`tglow-${uid}`} x="-20%" y="-40%" width="140%" height="180%">
          <feGaussianBlur stdDeviation="5" />
        </filter>
      </defs>
      <path d={`M${sx},${sy} A${r},${r} 0 0 1 ${exx},${eyy}`} fill="none" stroke="rgba(255,255,255,0.06)" strokeWidth="12" strokeLinecap="round" />
      <path d={`M${sx},${sy} A${r},${r} 0 0 1 ${exx},${eyy}`} fill="none" stroke={`url(#tilt-${uid})`} strokeWidth="12" strokeLinecap="round" opacity="0.28" />
      {Array.from({ length: segs + 1 }, (_, i) => {
        const [x1, y1] = pt(i / segs, r - 16);
        const [x2, y2] = pt(i / segs, r - (i % 6 === 0 ? 24 : 20));
        return <line key={i} x1={x1} y1={y1} x2={x2} y2={y2} stroke="rgba(255,255,255,0.14)" strokeWidth="1" />;
      })}
      <circle cx={nx} cy={ny} r="9" fill={v < 0.3 ? "#22c55e" : v < 0.6 ? "#f59e0b" : "#f43f5e"} filter={`url(#tglow-${uid})`} />
      <circle cx={nx} cy={ny} r="6" fill="#0b0c0f" stroke="#fff" strokeWidth="2.5" />
      <text x={cx} y={cy - 22} textAnchor="middle" className="pl-tilt-label">{<T>{label}</T>}</text>
      <text x={cx} y={cy - 4} textAnchor="middle" className="pl-tilt-sub">{Math.round(level)} / 100</text>
    </svg>
  );
}

/** Tiny equity sparkline. With `fluid`, it stretches to its container's width. */
export function Sparkline({ values, width = 96, height = 28, fluid = false }: { values: number[]; width?: number; height?: number; fluid?: boolean }) {
  const uid = useId().replace(/:/g, "");
  if (values.length < 2) return <svg width={fluid ? "100%" : width} height={height} />;
  const min = Math.min(...values);
  const max = Math.max(...values);
  const pts = values.map((v, i) => [(i / (values.length - 1)) * width, height - 3 - ((v - min) / (max - min || 1)) * (height - 6)]);
  const d = pts.map(([px, py], i) => `${i ? "L" : "M"}${px.toFixed(1)},${py.toFixed(1)}`).join(" ");
  const up = values[values.length - 1] >= values[0];
  const col = up ? "#4ade80" : "#fb7185";
  return (
    <svg width={fluid ? "100%" : width} height={height} viewBox={`0 0 ${width} ${height}`} preserveAspectRatio="none" aria-hidden>
      <defs>
        <linearGradient id={`sp-${uid}`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor={col} stopOpacity="0.3" />
          <stop offset="100%" stopColor={col} stopOpacity="0" />
        </linearGradient>
      </defs>
      <path d={`${d} L${width},${height} L0,${height} Z`} fill={`url(#sp-${uid})`} />
      <path d={d} fill="none" stroke={col} strokeWidth="1.6" strokeLinejoin="round" vectorEffect="non-scaling-stroke" />
    </svg>
  );
}
