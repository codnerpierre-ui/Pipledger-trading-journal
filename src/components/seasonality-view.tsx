"use client";

import { useEffect, useMemo, useRef, useState, useSyncExternalStore, type PointerEvent } from "react";
import {
  MONTHS,
  SEASONAL_PAIRS,
  completeYears,
  dayIndex,
  indexLabel,
  monthlyReturns,
  patternStats,
  seasonalCurve,
  upcomingPatterns,
  yearGrid,
  yearPath,
  type PatternStats,
  type Series,
} from "@/lib/seasonality";
import { niceTicks } from "./dashboard/charts";
import { Card, Empty, Segmented, useSize } from "./dashboard/ui";
import "./dashboard/dashboard.css";

const LOOKBACKS = { "5Y": 5, "10Y": 10, "15Y": 15, "20Y": 20, All: 99 } as const;
type Lookback = keyof typeof LOOKBACKS;

type Load = { state: "loading" } | { state: "error"; message: string } | { state: "ready"; series: Series; source: string };

const noop = () => () => {};
const pctS = (v: number, dp = 2) => `${v > 0 ? "+" : ""}${v.toFixed(dp)}%`;
const fmtPair = (p: string) => `${p.slice(0, 3)}/${p.slice(3)}`;

export function SeasonalityView({ initialPair = "EURUSD", now }: { initialPair?: string; now: string }) {
  const isClient = useSyncExternalStore(noop, () => true, () => false);
  const today = useMemo(() => dayIndex(now.slice(0, 10)), [now]);
  const thisYear = Number(now.slice(0, 4));
  const [pair, setPair] = useState(initialPair);
  const [lookback, setLookback] = useState<Lookback>("15Y");
  const [load, setLoad] = useState<Load>({ state: "loading" });
  const [sel, setSel] = useState<{ start: number; end: number }>({ start: today, end: Math.min(364, today + 20) });
  const cache = useRef(new Map<string, { series: Series; source: string }>());

  useEffect(() => {
    let alive = true;
    const hit = cache.current.get(pair);
    const go = async () => {
      if (hit) {
        setLoad({ state: "ready", ...hit });
        return;
      }
      setLoad({ state: "loading" });
      try {
        const r = await fetch(`/api/market/history?pair=${pair}`);
        const json = await r.json();
        if (!r.ok) throw new Error(json.error ?? "Price history is unavailable right now.");
        const value = { series: { dates: json.dates, closes: json.closes }, source: json.source };
        cache.current.set(pair, value);
        if (alive) setLoad({ state: "ready", ...value });
      } catch (e) {
        if (alive) setLoad({ state: "error", message: (e as Error).message });
      }
    };
    const t = setTimeout(go, 0);
    return () => {
      alive = false;
      clearTimeout(t);
    };
  }, [pair]);

  const model = useMemo(() => {
    if (load.state !== "ready") return null;
    const grid = yearGrid(load.series);
    const all = completeYears(grid).filter((y) => y < thisYear);
    const years = all.slice(-LOOKBACKS[lookback]);
    const curve = seasonalCurve(grid, years);
    const current = grid.get(thisYear);
    const currentPath = current ? yearPath(current).map((v, i) => (i <= today ? v : null)) : null;
    const months = monthlyReturns(load.series);
    return { grid, years, curve, currentPath, months, upcoming: upcomingPatterns(grid, years, today) };
  }, [load, lookback, thisYear, today]);

  const stats = useMemo(() => (model ? patternStats(model.grid, model.years, sel.start, sel.end) : null), [model, sel]);

  return (
    <>
      <div className="pl-season-tools">
        <label className="pl-field pl-season-pair">
          <span className="pl-field-label">Market</span>
          <select className="pl-input" value={pair} onChange={(e) => setPair(e.target.value)}>
            {SEASONAL_PAIRS.map((p) => <option key={p} value={p}>{fmtPair(p)}</option>)}
          </select>
        </label>
        <div className="pl-field">
          <span className="pl-field-label">Years</span>
          <Segmented label="Lookback" options={Object.keys(LOOKBACKS) as Lookback[]} value={lookback} onChange={setLookback} />
        </div>
        {model && <div className="pl-season-meta">{model.years.length} years · {model.years[0]}–{model.years[model.years.length - 1]}</div>}
      </div>

      {load.state === "error" ? (
        <div className="pl-tip is-warn">{load.message}</div>
      ) : !model || !isClient ? (
        <div className="pl-card pl-shimmer" style={{ height: 420 }} />
      ) : (
        <>
          <div className="pl-grid pl-grid-main pl-season-top">
            <Card title={`${fmtPair(pair)} seasonal chart`} info="Average path of the market through the calendar year, across the selected years. Drag across the chart to pick a window.">
              <SeasonChart curve={model.curve} current={model.currentPath} today={today} sel={sel} onSelect={setSel} />
              <div className="pl-season-legend">
                <span><i className="is-avg" /> Seasonal average</span>
                {model.currentPath && <span><i className="is-cur" /> {thisYear}</span>}
                <span><i className="is-sel" /> Selected window</span>
              </div>
            </Card>
            <PatternCard stats={stats} pair={pair} />
          </div>
          <div className="pl-grid pl-grid-main">
            <MonthlyCard months={model.months} years={model.years} />
            <UpcomingCard list={model.upcoming} onPick={(p) => setSel({ start: p.start, end: p.end })} pair={pair} />
          </div>
          <p className="pl-fw-source">
            Daily closes from {load.state === "ready" ? load.source : ""}. Past seasonality doesn&apos;t guarantee future moves; use it with your own analysis.
          </p>
        </>
      )}
    </>
  );
}

function SeasonChart({ curve, current, today, sel, onSelect }: {
  curve: number[];
  current: (number | null)[] | null;
  today: number;
  sel: { start: number; end: number };
  onSelect: (s: { start: number; end: number }) => void;
}) {
  const [ref, size] = useSize<HTMLDivElement>();
  const [hover, setHover] = useState<number | null>(null);
  const drag = useRef<number | null>(null);
  const height = 340;
  const padL = 48;
  const padR = 14;
  const padT = 14;
  const padB = 26;
  const w = Math.max(0, size.width - padL - padR);
  const h = height - padT - padB;
  const vals = [...curve, ...(current ?? []).filter((v): v is number => v != null)];
  const ticks = niceTicks(Math.min(0, ...vals), Math.max(0, ...vals), 4);
  const lo = ticks[0];
  const hi = ticks[ticks.length - 1];
  const x = (i: number) => padL + (w * i) / 364;
  const y = (v: number) => padT + h - ((v - lo) / (hi - lo || 1)) * h;
  const path = (arr: (number | null)[]) =>
    arr.reduce<string>((d, v, i) => (v == null ? d : `${d}${d && arr[i - 1] != null ? "L" : "M"}${x(i).toFixed(1)},${y(v).toFixed(1)}`), "");
  const idxAt = (e: PointerEvent<SVGRectElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    return Math.max(0, Math.min(364, Math.round(((e.clientX - r.left) / (w || 1)) * 364)));
  };
  const avgArea = `${path(curve)} L${x(364)},${y(0)} L${x(0)},${y(0)} Z`;

  return (
    <div ref={ref} className="pl-chart" style={{ height }}>
      {size.width > 0 && (
        <svg width={size.width} height={height} role="img" aria-label="Seasonal chart">
          <defs>
            <linearGradient id="season-fill" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="#22c55e" stopOpacity="0.28" />
              <stop offset="100%" stopColor="#22c55e" stopOpacity="0" />
            </linearGradient>
          </defs>
          <rect x={x(sel.start)} y={padT} width={Math.max(2, x(Math.min(364, sel.end)) - x(sel.start))} height={h} className="pl-season-band" />
          {sel.end > 364 && <rect x={x(0)} y={padT} width={Math.max(2, x(sel.end - 365) - x(0))} height={h} className="pl-season-band" />}
          {ticks.map((t) => (
            <g key={t}>
              <line x1={padL} x2={padL + w} y1={y(t)} y2={y(t)} className={t === 0 ? "pl-axis-zero" : "pl-gridline"} />
              <text x={padL - 8} y={y(t)} dy="0.32em" textAnchor="end" className="pl-tick">{t > 0 ? "+" : ""}{t}%</text>
            </g>
          ))}
          {MONTHS.map((m, i) => (
            <text key={m} x={x(dayIndex(`2026-${String(i + 1).padStart(2, "0")}-15`))} y={height - 6} textAnchor="middle" className="pl-tick">{m}</text>
          ))}
          <path d={avgArea} fill="url(#season-fill)" />
          <path d={path(curve)} fill="none" stroke="#4ade80" strokeWidth="5" opacity="0.18" />
          <path d={path(curve)} fill="none" stroke="#4ade80" strokeWidth="2" strokeLinejoin="round" />
          {current && <path d={path(current)} fill="none" stroke="#93c5fd" strokeWidth="1.6" strokeDasharray="4 3" />}
          <line x1={x(today)} x2={x(today)} y1={padT} y2={padT + h} className="pl-season-today" />
          <text x={x(today) + 4} y={padT + 10} className="pl-season-today-label">today</text>
          {hover != null && (
            <>
              <line x1={x(hover)} x2={x(hover)} y1={padT} y2={padT + h} className="pl-crosshair" />
              <circle cx={x(hover)} cy={y(curve[hover])} r="4" fill="#0b0c0f" stroke="#4ade80" strokeWidth="2" />
            </>
          )}
          <rect x={padL} y={padT} width={w} height={h} fill="transparent" style={{ touchAction: "none", cursor: "crosshair" }}
            onPointerDown={(e) => {
              e.currentTarget.setPointerCapture(e.pointerId);
              drag.current = idxAt(e);
            }}
            onPointerMove={(e) => {
              const i = idxAt(e);
              setHover(i);
              if (drag.current != null && Math.abs(i - drag.current) >= 2) onSelect({ start: Math.min(drag.current, i), end: Math.max(drag.current, i) });
            }}
            onPointerUp={() => (drag.current = null)}
            onPointerLeave={() => setHover(null)} />
        </svg>
      )}
      {hover != null && (
        <div className="pl-tooltip" style={{ left: Math.min(x(hover) + 14, size.width - 170), top: 10 }}>
          <div className="pl-tooltip-date">{indexLabel(hover)}</div>
          <div className={`pl-tooltip-val ${curve[hover] >= 0 ? "pl-up" : "pl-down"}`}>{pctS(curve[hover])}</div>
          <div className="pl-tooltip-sub">avg since Jan 1{current?.[hover] != null ? ` · this year ${pctS(current[hover]!)}` : ""}</div>
        </div>
      )}
    </div>
  );
}

function PatternCard({ stats, pair }: { stats: PatternStats | null; pair: string }) {
  if (!stats) return <Card title="Pattern"><Empty>Drag across the chart to pick a window.</Empty></Card>;
  const bull = stats.direction === "bullish";
  const maxAbs = Math.max(0.01, ...stats.years.map((r) => Math.abs(r.ret)));
  return (
    <Card title="Selected pattern" info="Return from the start to the end of the window in each year. Hit rate counts years that moved in the pattern's direction." glow={bull ? "up" : "down"}>
      <div className="pl-season-head">
        <div>
          <span className="pl-fw-label">{fmtPair(pair)} · {stats.end - stats.start} DAYS</span>
          <b>{indexLabel(stats.start)} → {indexLabel(stats.end)}</b>
        </div>
        <span className={`pl-pill ${bull ? "pl-up" : "pl-down"}`}>{bull ? "Bullish" : "Bearish"}</span>
      </div>
      <div className="pl-season-hit">
        <b className={bull ? "pl-up" : "pl-down"}>{Math.round(stats.hitRate * 100)}%</b>
        <span>hit rate · {Math.round(stats.hitRate * stats.years.length)} of {stats.years.length} years</span>
      </div>
      <div className="pl-mini-grid">
        <div><span>AVG</span><b className={bull ? "pl-up" : "pl-down"}>{pctS(stats.avg)}</b></div>
        <div><span>MEDIAN</span><b>{pctS(stats.median)}</b></div>
        <div><span>BEST</span><b className={stats.best >= 0 ? "pl-up" : "pl-down"}>{pctS(stats.best)}</b></div>
        <div><span>WORST</span><b className={stats.worst >= 0 ? "pl-up" : "pl-down"}>{pctS(stats.worst)}</b></div>
      </div>
      <div className="pl-season-years" aria-label="Return in each year">
        {stats.years.map((r) => (
          <div key={r.year} title={`${r.year}: ${pctS(r.ret)}`}>
            <span className={r.ret >= 0 ? "is-up" : "is-down"} style={{ height: `${Math.max(4, (Math.abs(r.ret) / maxAbs) * 100)}%` }} />
            <em>{String(r.year).slice(2)}</em>
          </div>
        ))}
      </div>
    </Card>
  );
}

function MonthlyCard({ months, years }: { months: ReturnType<typeof monthlyReturns>; years: number[] }) {
  const set = new Set(years);
  const rows = [...months.years].filter((y) => set.has(y)).reverse();
  const maxAbs = Math.max(0.5, ...months.cells.filter((c) => set.has(c.year) && c.ret != null).map((c) => Math.abs(c.ret!)));
  const color = (v: number | null) =>
    v == null ? undefined : { background: v >= 0 ? `rgba(34,197,94,${0.1 + 0.7 * Math.min(1, v / maxAbs)})` : `rgba(244,63,94,${0.1 + 0.7 * Math.min(1, -v / maxAbs)})` };
  // Average and win rate over the selected years only.
  const avg = MONTHS.map((_, m) => {
    const xs = months.cells.filter((c) => c.month === m && set.has(c.year) && c.ret != null).map((c) => c.ret!);
    return xs.length ? { avg: xs.reduce((a, b) => a + b, 0) / xs.length, win: xs.filter((x) => x > 0).length / xs.length } : null;
  });
  return (
    <Card title="Monthly returns" info="% change of each calendar month, by year. The bottom rows show the average and the share of up months.">
      <div className="pl-table-wrap">
        <table className="pl-season-table">
          <thead>
            <tr><th />{MONTHS.map((m) => <th key={m}>{m}</th>)}</tr>
          </thead>
          <tbody>
            <tr className="is-sum">
              <th>Avg</th>
              {avg.map((a, m) => <td key={m} style={color(a?.avg ?? null)}>{a ? a.avg.toFixed(1) : "–"}</td>)}
            </tr>
            <tr className="is-sum">
              <th>Up %</th>
              {avg.map((a, m) => <td key={m} className={a && a.win >= 0.65 ? "pl-up" : a && a.win <= 0.35 ? "pl-down" : ""}>{a ? Math.round(a.win * 100) : "–"}</td>)}
            </tr>
            {rows.map((y) => (
              <tr key={y}>
                <th>{y}</th>
                {MONTHS.map((_, m) => {
                  const c = months.cells.find((x) => x.year === y && x.month === m);
                  return <td key={m} style={color(c?.ret ?? null)}>{c?.ret == null ? "" : c.ret.toFixed(1)}</td>;
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </Card>
  );
}

function UpcomingCard({ list, onPick, pair }: { list: PatternStats[]; onPick: (p: PatternStats) => void; pair: string }) {
  return (
    <Card title="Upcoming seasonal patterns" info="The most reliable windows starting in the next 30 days, by hit rate (70%+). Tap one to load it into the chart.">
      {list.length === 0 ? (
        <Empty>No strong patterns start in the next 30 days for {fmtPair(pair)}.</Empty>
      ) : (
        <ul className="pl-season-up">
          {list.map((p) => (
            <li key={`${p.start}-${p.end}`}>
              <button type="button" onClick={() => onPick(p)}>
                <span className={`pl-pill ${p.direction === "bullish" ? "pl-up" : "pl-down"}`}>{p.direction === "bullish" ? "Long" : "Short"}</span>
                <span className="pl-season-up-body">
                  <b>{indexLabel(p.start)} → {indexLabel(p.end)}</b>
                  <em>{p.end - p.start} days · avg {pctS(p.avg)}</em>
                </span>
                <strong className={p.direction === "bullish" ? "pl-up" : "pl-down"}>{Math.round(p.hitRate * 100)}%</strong>
              </button>
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}
