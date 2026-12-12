"use client";

import { useEffect, useMemo, useState } from "react";
import { INDICATORS, MACRO_CCYS, mergeSeries, periodLabel, periodTime, type IndicatorKey, type MacroCcy, type MacroData, type Point } from "@/lib/macro";
import { CURRENCY_FLAGS } from "@/lib/market";
import { niceTicks } from "./dashboard/charts";
import { useSize } from "./dashboard/ui";
import { T, useT } from "./prefs";

const KEYS: IndicatorKey[] = ["cpi", "rate", "gdp", "unemployment", "coreCpi", "corePce", "ppi", "nfp", "retail", "claims"];
const US_ONLY = new Set<IndicatorKey>(["coreCpi", "corePce", "ppi", "nfp", "retail", "claims"]);
const DEFAULT_PANELS: IndicatorKey[] = ["cpi", "rate", "gdp", "unemployment", "nfp", "ppi"];
const RANGES = [{ id: "1Y", years: 1 }, { id: "3Y", years: 3 }, { id: "5Y", years: 5 }, { id: "10Y", years: 10 }] as const;
type RangeId = (typeof RANGES)[number]["id"];
const COLORS = ["#f97316", "#60a5fa"] as const; // first currency orange, second blue
const PANELS_KEY = "pl-econ-panels";

type Load = { state: "loading" } | { state: "error" } | { state: "ready"; data: MacroData };

/** /api/macro/history (ten years) with /api/macro's latest readings on top. */
function useMacroHistory(): Load {
  const [load, setLoad] = useState<Load>({ state: "loading" });
  useEffect(() => {
    let alive = true;
    const get = (u: string) => fetch(u).then((r) => (r.ok ? r.json() : null)).catch(() => null);
    Promise.all([get("/api/macro/history?v=2"), get("/api/macro")]).then(([h, l]) => {
      if (!alive) return;
      const hist = (h?.data ?? null) as MacroData | null;
      const latest = (l?.data ?? null) as MacroData | null;
      if (!hist && !latest) return setLoad({ state: "error" });
      const data = Object.fromEntries(MACRO_CCYS.map((c) => {
        const keys = new Set([...Object.keys(hist?.[c] ?? {}), ...Object.keys(latest?.[c] ?? {})]) as Set<IndicatorKey>;
        return [c, Object.fromEntries([...keys].map((k) => {
          const a = hist?.[c]?.[k];
          const b = latest?.[c]?.[k];
          return [k, { key: k, source: b?.source ?? a?.source ?? "", points: mergeSeries(a?.points, b?.points) }];
        }))];
      })) as MacroData;
      setLoad({ state: "ready", data });
    });
    return () => {
      alive = false;
    };
  }, []);
  return load;
}

const fmtV = (key: IndicatorKey, v: number) => (INDICATORS[key].unit === "K" ? `${Math.round(v).toLocaleString("en-US")}K` : `${v.toFixed(key === "rate" ? 2 : 1)}%`);

function Panel({ k, setK, series, from }: { k: IndicatorKey; setK: (k: IndicatorKey) => void; series: { ccy: string; color: string; points: Point[] }[]; from: number }) {
  const __t = useT();
  const [ref, size] = useSize<HTMLDivElement>();
  const [hover, setHover] = useState<number | null>(null);
  const lines = series
    .map((s) => ({ ...s, pts: s.points.map((p) => ({ ...p, t: periodTime(p.period)! })).filter((p) => p.t != null && p.t >= from) }))
    .filter((s) => s.pts.length > 1);
  const height = 210;
  const padL = 44;
  const padR = 10;
  const padT = 10;
  const padB = 22;
  const w = Math.max(0, size.width - padL - padR);
  const h = height - padT - padB;
  const all = lines.flatMap((s) => s.pts);
  const now = Date.now();
  const t0 = Math.min(from, ...all.map((p) => p.t));
  const bars = INDICATORS[k].chart === "bars";
  const vals = all.map((p) => p.value);
  const ticks = vals.length ? niceTicks(Math.min(...vals, bars ? 0 : Infinity), Math.max(...vals, bars ? 0 : -Infinity), 4) : [0, 1];
  const lo = ticks[0];
  const hi = ticks[ticks.length - 1];
  const x = (t: number) => padL + ((t - t0) / Math.max(1, now - t0)) * w;
  const y = (v: number) => padT + h - ((v - lo) / (hi - lo || 1)) * h;
  const years: number[] = [];
  for (let yr = new Date(t0).getUTCFullYear() + 1; yr <= new Date(now).getUTCFullYear(); yr++) years.push(yr);
  const yearEvery = Math.max(1, Math.ceil(years.length / Math.max(2, Math.floor(w / 60))));
  const hoverT = hover == null ? null : t0 + ((hover - padL) / Math.max(1, w)) * (now - t0);
  const nearest = (pts: { t: number; value: number; period: string }[]) => (hoverT == null ? null : pts.reduce((b, p) => (Math.abs(p.t - hoverT) < Math.abs(b.t - hoverT) ? p : b), pts[0]));
  const usOnly = US_ONLY.has(k);

  return (
    <div className="pl-econ-panel">
      <div className="pl-econ-head">
        <select className="pl-econ-select" value={k} onChange={(e) => setK(e.target.value as IndicatorKey)} aria-label={__t("Indicator")}>
          {KEYS.map((key) => <option key={key} value={key}>{__t(INDICATORS[key].label)}{US_ONLY.has(key) ? " · US" : ""}</option>)}
        </select>
        <div className="pl-econ-legend">
          {series.map((s) => {
            const last = s.points.at(-1);
            return (
              <span key={s.ccy} style={{ color: s.color }}>
                <i style={{ background: s.color }} /> {s.ccy} {last ? <b>{fmtV(k, last.value)}</b> : <em>–</em>}
              </span>
            );
          })}
        </div>
      </div>
      <div ref={ref} className="pl-chart pl-econ-chart" style={{ height }}>
        {lines.length === 0 ? (
          <div className="pl-econ-empty"><T>{usOnly ? "This series is published for the US only." : "No data for this range."}</T></div>
        ) : size.width > 0 && (
          <svg width={size.width} height={height} role="img" aria-label={__t(INDICATORS[k].label)}
            onPointerMove={(e) => { const r = e.currentTarget.getBoundingClientRect(); const X = e.clientX - r.left; setHover(X >= padL && X <= padL + w ? X : null); }}
            onPointerLeave={() => setHover(null)}>
            <defs>
              {lines.map((s, i) => (
                <linearGradient key={s.ccy} id={`pl-econ-fill-${k}-${i}`} x1="0" x2="0" y1="0" y2="1">
                  <stop offset="0%" stopColor={s.color} stopOpacity="0.32" />
                  <stop offset="100%" stopColor={s.color} stopOpacity="0" />
                </linearGradient>
              ))}
            </defs>
            {ticks.map((t) => (
              <g key={t}>
                <line x1={padL} x2={padL + w} y1={y(t)} y2={y(t)} className={t === 0 ? "pl-axis-zero" : "pl-gridline"} />
                <text x={padL - 6} y={y(t)} dy="0.32em" textAnchor="end" className="pl-tick">{INDICATORS[k].unit === "K" ? `${t}` : t.toFixed(Math.abs(hi - lo) < 3 ? 1 : 0)}</text>
              </g>
            ))}
            {years.map((yr, i) => (i % yearEvery === 0 ? <text key={yr} x={x(Date.UTC(yr, 0, 1))} y={height - 6} textAnchor="middle" className="pl-tick">{yr}</text> : null))}
            {lines.map((s, i) => {
              const d = s.pts.map((p, j) => `${j ? "L" : "M"}${x(p.t).toFixed(1)},${y(p.value).toFixed(1)}`).join(" ");
              const base = y(Math.max(lo, Math.min(0, hi)));
              return (
                <g key={s.ccy}>
                  {!bars && <path d={`${d} L${x(s.pts.at(-1)!.t).toFixed(1)},${base} L${x(s.pts[0].t).toFixed(1)},${base} Z`} fill={`url(#pl-econ-fill-${k}-${i})`} />}
                  <path d={d} fill="none" stroke={s.color} strokeWidth="1.8" strokeLinejoin="round" />
                </g>
              );
            })}
            {hover != null && <line x1={hover} x2={hover} y1={padT} y2={padT + h} className="pl-crosshair" />}
            {hover != null && lines.map((s) => { const p = nearest(s.pts); return p ? <circle key={s.ccy} cx={x(p.t)} cy={y(p.value)} r="3.5" fill={s.color} stroke="#0b0d12" strokeWidth="1.5" /> : null; })}
          </svg>
        )}
        {hover != null && lines.length > 0 && (
          <div className="pl-tooltip" style={{ left: Math.min(hover + 12, size.width - 160), top: 8 }}>
            {lines.map((s) => { const p = nearest(s.pts); return p ? <div key={s.ccy} className="pl-tooltip-row"><span style={{ color: s.color }}>{s.ccy}</span> <b>{fmtV(k, p.value)}</b> <em>{periodLabel(p.period)}</em></div> : null; })}
          </div>
        )}
      </div>
    </div>
  );
}

/**
 * Economic data charts: two currencies' series over time, panel by panel, each panel's
 * indicator picked from its title. Fixed currencies (the live chart's pair) or pickers (Macro page).
 */
export function EconCharts({ a, b, onA, onB }: { a: string; b: string; onA?: (c: MacroCcy) => void; onB?: (c: MacroCcy) => void }) {
  const __t = useT();
  const load = useMacroHistory();
  const [range, setRange] = useState<RangeId>("5Y");
  const [panels, setPanelsState] = useState<IndicatorKey[]>(DEFAULT_PANELS);
  useEffect(() => {
    try {
      const saved = JSON.parse(localStorage.getItem(PANELS_KEY) ?? "null");
      if (Array.isArray(saved) && saved.length === 6 && saved.every((k) => (KEYS as string[]).includes(k))) setPanelsState(saved);
    } catch {}
  }, []);
  const setPanel = (i: number, k: IndicatorKey) =>
    setPanelsState((p) => {
      const next = p.map((x, j) => (j === i ? k : x));
      try { localStorage.setItem(PANELS_KEY, JSON.stringify(next)); } catch {}
      return next;
    });
  const years = RANGES.find((r) => r.id === range)!.years;
  const from = useMemo(() => Date.now() - years * 365.25 * 86_400_000, [years]);
  const ccys = [a, b].filter((c, i, arr) => (MACRO_CCYS as readonly string[]).includes(c) && arr.indexOf(c) === i) as MacroCcy[];
  const picker = (value: string, on: ((c: MacroCcy) => void) | undefined, color: string) =>
    on ? (
      <select className="pl-econ-ccy" value={value} onChange={(e) => on(e.target.value as MacroCcy)} style={{ borderColor: color }}>
        {MACRO_CCYS.map((c) => <option key={c} value={c}>{CURRENCY_FLAGS[c]} {c}</option>)}
      </select>
    ) : (MACRO_CCYS as readonly string[]).includes(value) ? <b className="pl-econ-fixed" style={{ color }}>{CURRENCY_FLAGS[value as MacroCcy]} {value}</b> : null;

  return (
    <section className="pl-card pl-econ">
      <div className="pl-card-head pl-econ-top">
        <div className="pl-card-title"><T>{"Economic data charts"}</T></div>
        <div className="pl-econ-tools">
          {picker(a, onA, COLORS[0])}
          {onA || onB ? <span className="pl-flat">vs</span> : null}
          {picker(b, onB, COLORS[1])}
          <div className="pl-seg" role="tablist" aria-label={__t("Range")}>
            {RANGES.map((r) => <button key={r.id} type="button" role="tab" aria-selected={range === r.id} className={range === r.id ? "is-on" : ""} onClick={() => setRange(r.id)}>{r.id}</button>)}
          </div>
        </div>
      </div>
      {load.state === "loading" ? (
        <div className="pl-econ-grid">{Array.from({ length: 6 }, (_, i) => <div key={i} className="pl-shimmer" style={{ height: 250, borderRadius: 12 }} />)}</div>
      ) : load.state === "error" ? (
        <p className="pl-live-none"><T>{"Macro data is unavailable right now. Try again in a few minutes."}</T></p>
      ) : (
        <div className="pl-econ-grid">
          {panels.map((k, i) => (
            <Panel key={i} k={k} setK={(nk) => setPanel(i, nk)} from={from}
              series={ccys.map((c) => ({ ccy: c, color: COLORS[c === a ? 0 : 1], points: load.data[c]?.[k]?.points ?? [] })).filter((s) => s.points.length > 0 || !US_ONLY.has(k))} />
          ))}
        </div>
      )}
      <p className="pl-news-foot">
        <T>{"Official statistics (BIS, Eurostat, ONS, Statistics Canada, ABS, OECD and FRED), with the latest releases from the economic calendar. Pick each chart's indicator from its title. Core CPI, core PCE, PPI, payrolls, retail sales and jobless claims are US series."}</T>
      </p>
    </section>
  );
}
