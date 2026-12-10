"use client";

import { useEffect, useMemo, useRef, useState, useSyncExternalStore, type PointerEvent } from "react";
import {
  MONTHS,
  SEASONAL_PAIRS,
  completeYears,
  dailyReturns,
  dayIndex,
  indexLabel,
  monthlyReturns,
  patternStats,
  seasonalCurve,
  upcomingPatterns,
  volatilityRatio,
  weekdayStats,
  windowMonths,
  windowRisk,
  yearGrid,
  yearPath,
  type PatternStats,
  type Series,
} from "@/lib/seasonality";
import { niceTicks } from "./dashboard/charts";
import { Card, Empty, Segmented, useSize } from "./dashboard/ui";
import "./dashboard/dashboard.css";
import { T, useT } from "./prefs";

const LOOKBACKS = { "5Y": 5, "10Y": 10, "15Y": 15, "20Y": 20, All: 99 } as const;
type Lookback = keyof typeof LOOKBACKS;

type Load = { state: "loading" } | { state: "error"; message: string } | { state: "ready"; series: Series; source: string };

const noop = () => () => {};
const pctS = (v: number, dp = 2) => `${v > 0 ? "+" : ""}${v.toFixed(dp)}%`;
const fmtPair = (p: string) => `${p.slice(0, 3)}/${p.slice(3)}`;

const historyCache = new Map<string, { series: Series; source: string }>();

/** Daily closes for a pair since 1999, cached for the session. Null pair = nothing to load. */
function useHistory(pair: string | null): Load {
  const [load, setLoad] = useState<Load>({ state: "loading" });
  useEffect(() => {
    if (!pair) return;
    let alive = true;
    const go = async () => {
      const hit = historyCache.get(pair);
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
        historyCache.set(pair, value);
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
  return load;
}

const d = (md: string) => dayIndex(`2026-${md}`);
/** Calendar presets for the window, like a seasonality terminal's period buttons. */
const PRESETS = {
  Full: { start: 0, end: 364 },
  H1: { start: 0, end: d("06-30") },
  H2: { start: d("07-01"), end: 364 },
  Q1: { start: 0, end: d("03-31") },
  Q2: { start: d("04-01"), end: d("06-30") },
  Q3: { start: d("07-01"), end: d("09-30") },
  Q4: { start: d("10-01"), end: 364 },
} as const;
type Preset = keyof typeof PRESETS;

export function SeasonalityView({ initialPair = "EURUSD", now }: { initialPair?: string; now: string }) {
  const __t = useT();
  const isClient = useSyncExternalStore(noop, () => true, () => false);
  const today = useMemo(() => dayIndex(now.slice(0, 10)), [now]);
  const thisYear = Number(now.slice(0, 4));
  const [pair, setPair] = useState(initialPair);
  const [lookback, setLookback] = useState<Lookback>("15Y");
  const [sel, setSel] = useState<{ start: number; end: number }>({ start: today, end: Math.min(364, today + 20) });
  const [compare, setCompare] = useState<string>("");
  const [showCurrent, setShowCurrent] = useState(true);
  const [indexMode, setIndexMode] = useState(false);
  const load = useHistory(pair);
  const cmpLoad = useHistory(compare || null);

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
  // The comparison market over the same years.
  const cmp = useMemo(() => {
    if (!compare || cmpLoad.state !== "ready" || !model) return null;
    const grid = yearGrid(cmpLoad.series);
    const have = new Set(completeYears(grid));
    const years = model.years.filter((y) => have.has(y));
    if (years.length < 3) return null;
    return { pair: compare, curve: seasonalCurve(grid, years), stats: patternStats(grid, years, sel.start, sel.end) };
  }, [compare, cmpLoad, model, sel]);
  const preset = (Object.keys(PRESETS) as Preset[]).find((k) => PRESETS[k].start === sel.start && PRESETS[k].end === sel.end) ?? null;
  const len = sel.end - sel.start;
  const shift = (dir: -1 | 1) => {
    const start = Math.max(0, Math.min(364 - Math.min(len, 364), sel.start + dir * (len + 1)));
    setSel({ start, end: start + len });
  };
  // Weekday edge, months touched and volatility for the selected window.
  const deep = useMemo(() => {
    if (load.state !== "ready" || !model) return null;
    const inside = dailyReturns(load.series, model.years, sel.start, sel.end);
    const all = dailyReturns(load.series, model.years);
    return { weekdays: weekdayStats(inside), months: windowMonths(sel.start, sel.end), volRatio: volatilityRatio(inside, all) };
  }, [load, model, sel]);

  return (
    <>
      <div className="pl-season-tools">
        <label className="pl-field pl-season-pair">
          <span className="pl-field-label"><T>{"Market"}</T></span>
          <select className="pl-input" value={pair} onChange={(e) => setPair(e.target.value)}>
            {SEASONAL_PAIRS.map((p) => <option key={p} value={p}>{fmtPair(p)}</option>)}
          </select>
        </label>
        <div className="pl-field">
          <span className="pl-field-label"><T>{"Years"}</T></span>
          <Segmented label={__t("Lookback")} options={Object.keys(LOOKBACKS) as Lookback[]} value={lookback} onChange={setLookback} />
        </div>
        {model && <div className="pl-season-meta">{model.years.length} <T>{"years ·"}</T>{" "}{model.years[0]}–{model.years[model.years.length - 1]}</div>}
      </div>
      <div className="pl-season-bar" role="toolbar" aria-label={__t("Seasonality tools")}>
        <div className="pl-season-group">
          <button type="button" className="pl-season-step" onClick={() => shift(-1)} aria-label={__t("Previous window")}>‹</button>
          <button type="button" className="pl-season-step" onClick={() => shift(1)} aria-label={__t("Next window")}>›</button>
        </div>
        <div className="pl-season-group" role="group" aria-label={__t("Period")}>
          {(Object.keys(PRESETS) as Preset[]).map((k) => (
            <button key={k} type="button" className={`pl-season-preset ${preset === k ? "is-on" : ""}`} onClick={() => setSel({ ...PRESETS[k] })}>{k}</button>
          ))}
          <button type="button" className={`pl-season-preset ${!preset && sel.start === today ? "is-on" : ""}`} onClick={() => setSel({ start: today, end: Math.min(364, today + 20) })}><T>{"Next 3W"}</T></button>
        </div>
        <label className={`pl-season-compare ${compare ? "is-on" : ""}`}>
          <span><T>{"Compare"}</T></span>
          <select value={compare} onChange={(e) => setCompare(e.target.value)} aria-label={__t("Compare with")}>
            <option value="">{__t("None")}</option>
            {SEASONAL_PAIRS.filter((p) => p !== pair).map((p) => <option key={p} value={p}>{fmtPair(p)}</option>)}
          </select>
        </label>
        <div className="pl-season-group">
          <button type="button" className={`pl-season-toggle ${showCurrent ? "is-on" : ""}`} aria-pressed={showCurrent} onClick={() => setShowCurrent((v) => !v)}>{thisYear} <T>{"actual"}</T></button>
          <button type="button" className={`pl-season-toggle ${indexMode ? "is-on" : ""}`} aria-pressed={indexMode} onClick={() => setIndexMode((v) => !v)}><T>{"Index (100)"}</T></button>
        </div>
      </div>

      {load.state === "error" ? (
        <div className="pl-tip is-warn">{<T>{load.message}</T>}</div>
      ) : !model || !isClient ? (
        <div className="pl-card pl-shimmer" style={{ height: 420 }} />
      ) : (
        <>
          <div className="pl-grid pl-season-hero">
            <Card className="pl-season-trend" title={__t(`Seasonal trend · ${fmtPair(pair)} · ${model.years.length}Y`)} info={__t("Average path of the market through the calendar year across the selected years (green above the year's start, red below). Drag across the chart to pick a window.")}>
              <WindowChip stats={stats} compare={cmp ? { pair: cmp.pair, stats: cmp.stats } : null} />
              <SeasonChart curve={model.curve} current={showCurrent ? model.currentPath : null} compare={cmp?.curve ?? null} base={indexMode ? 100 : 0}
                today={today} sel={sel} onSelect={setSel} label={fmtPair(pair)} compareLabel={cmp ? fmtPair(cmp.pair) : ""} />
              <div className="pl-season-legend">
                <span><i className="is-avg" /> {fmtPair(pair)} <T>{"seasonal average"}</T></span>
                {cmp && <span><i className="is-cmp" /> {fmtPair(cmp.pair)} <T>{"seasonal average"}</T></span>}
                {compare && cmpLoad.state === "loading" && <span><T>{"Loading"}</T>{" "}{fmtPair(compare)}…</span>}
                {showCurrent && model.currentPath && <span><i className="is-cur" /> {thisYear}</span>}
                <span><i className="is-sel" /> <T>{"Selected window"}</T></span>
              </div>
            </Card>
            <VerdictCard stats={stats} volRatio={deep?.volRatio ?? null} path={windowPath(model.curve, sel.start, sel.end)} compare={cmp ? { pair: cmp.pair, stats: cmp.stats } : null} />
          </div>
          {stats && deep && (
            <>
              <div className="pl-season-section"><span><T>{"Deep dive"}</T></span><em>{indexLabel(stats.start)} → {indexLabel(stats.end)} · {stats.years.length} <T>{"years"}</T></em></div>
              <div className="pl-grid pl-grid-3 pl-season-deep">
                <WeekdayCard rows={deep.weekdays} />
                <MonthRhythmCard months={model.months} years={model.years} active={deep.months} />
                <RiskCard stats={stats} />
              </div>
              <YearsCard stats={stats} />
            </>
          )}
          <div className="pl-grid pl-grid-main">
            <MonthlyCard months={model.months} years={model.years} />
            <UpcomingCard list={model.upcoming} onPick={(p) => setSel({ start: p.start, end: p.end })} pair={pair} />
          </div>
          <p className="pl-fw-source">
            <T>{"Daily closes from"}</T>{" "}{load.state === "ready" ? load.source : ""}<T>{". Past seasonality doesn't guarantee future moves; use it with your own analysis."}</T>
          </p>
        </>
      )}
    </>
  );
}

function SeasonChart({ curve, current, compare, base, label, compareLabel, today, sel, onSelect }: {
  curve: number[];
  current: (number | null)[] | null;
  /** A second market's seasonal average to overlay. */
  compare: number[] | null;
  /** 0 = % change from Jan 1; 100 = index starting at 100. */
  base: number;
  label: string;
  compareLabel: string;
  today: number;
  sel: { start: number; end: number };
  onSelect: (s: { start: number; end: number }) => void;
}) {
  const __t = useT();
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
  const vals = [...curve, ...(compare ?? []), ...(current ?? []).filter((v): v is number => v != null)];
  const fmtV = (v: number) => (base ? (base + v).toFixed(2) : pctS(v));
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
        <svg width={size.width} height={height} role="img" aria-label={__t("Seasonal chart")}>
          <defs>
            <linearGradient id="season-up" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="#2dd4bf" stopOpacity="0.45" />
              <stop offset="100%" stopColor="#22c55e" stopOpacity="0.02" />
            </linearGradient>
            <linearGradient id="season-down" x1="0" y1="1" x2="0" y2="0">
              <stop offset="0%" stopColor="#fb7185" stopOpacity="0.42" />
              <stop offset="100%" stopColor="#f43f5e" stopOpacity="0.02" />
            </linearGradient>
            <linearGradient id="season-stroke" x1="0" y1="0" x2="1" y2="0">
              <stop offset="0%" stopColor="#34d399" />
              <stop offset="55%" stopColor="#2dd4bf" />
              <stop offset="100%" stopColor="#60a5fa" />
            </linearGradient>
            <clipPath id="season-above"><rect x={padL} y={padT} width={w} height={Math.max(0, y(0) - padT)} /></clipPath>
            <clipPath id="season-below"><rect x={padL} y={y(0)} width={w} height={Math.max(0, padT + h - y(0))} /></clipPath>
          </defs>
          <rect x={x(sel.start)} y={padT} width={Math.max(2, x(Math.min(364, sel.end)) - x(sel.start))} height={h} className="pl-season-band" />
          {sel.end > 364 && <rect x={x(0)} y={padT} width={Math.max(2, x(sel.end - 365) - x(0))} height={h} className="pl-season-band" />}
          {ticks.map((t) => (
            <g key={t}>
              <line x1={padL} x2={padL + w} y1={y(t)} y2={y(t)} className={t === 0 ? "pl-axis-zero" : "pl-gridline"} />
              <text x={padL - 8} y={y(t)} dy="0.32em" textAnchor="end" className="pl-tick">{base ? base + t : `${t > 0 ? "+" : ""}${t}%`}</text>
            </g>
          ))}
          {MONTHS.map((m, i) => (
            <text key={m} x={x(dayIndex(`2026-${String(i + 1).padStart(2, "0")}-15`))} y={height - 6} textAnchor="middle" className="pl-tick">{m}</text>
          ))}
          <path d={avgArea} fill="url(#season-up)" clipPath="url(#season-above)" />
          <path d={avgArea} fill="url(#season-down)" clipPath="url(#season-below)" />
          <path d={path(curve)} fill="none" stroke="url(#season-stroke)" strokeWidth="7" opacity="0.16" />
          <path d={path(curve)} fill="none" stroke="url(#season-stroke)" strokeWidth="2.4" strokeLinejoin="round" />
          {compare && (
            <>
              <path d={path(compare)} fill="none" stroke="#c084fc" strokeWidth="6" opacity="0.14" />
              <path d={path(compare)} fill="none" stroke="#c084fc" strokeWidth="1.9" strokeLinejoin="round" />
            </>
          )}
          {current && <path d={path(current)} fill="none" stroke="#93c5fd" strokeWidth="1.6" strokeDasharray="4 3" />}
          <line x1={x(today)} x2={x(today)} y1={padT} y2={padT + h} className="pl-season-today" />
          <g transform={`translate(${Math.min(x(today) - 20, padL + w - 42)},${padT + 2})`}>
            <rect width="40" height="16" rx="8" className="pl-season-today-pill" />
            <text x="20" y="11.5" textAnchor="middle" className="pl-season-today-label"><T>{"today"}</T></text>
          </g>
          {hover != null && (
            <>
              <line x1={x(hover)} x2={x(hover)} y1={padT} y2={padT + h} className="pl-crosshair" />
              <circle cx={x(hover)} cy={y(curve[hover])} r="5" fill="var(--pl-card)" stroke="#2dd4bf" strokeWidth="2.5" />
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
          <div className={`pl-tooltip-val ${curve[hover] >= 0 ? "pl-up" : "pl-down"}`}>{fmtV(curve[hover])}</div>
          <div className="pl-tooltip-sub">{<T>{label}</T>} <T>{"avg"}</T>{" "}{base ? <T>{"index"}</T> : <T>{"since Jan 1"}</T>}{current?.[hover] != null ? <T>{` · this year ${fmtV(current[hover]!)}`}</T> : ""}</div>
          {compare && <div className="pl-tooltip-sub pl-tooltip-cmp">{compareLabel} {fmtV(compare[hover])}</div>}
        </div>
      )}
    </div>
  );
}

function MonthlyCard({ months, years }: { months: ReturnType<typeof monthlyReturns>; years: number[] }) {
  const __t = useT();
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
    <Card title={__t("Monthly returns")} info={__t("% change of each calendar month, by year. The bottom rows show the average and the share of up months.")}>
      <div className="pl-table-wrap">
        <table className="pl-season-table">
          <thead>
            <tr><th />{MONTHS.map((m) => <th key={m}>{m}</th>)}</tr>
          </thead>
          <tbody>
            <tr className="is-sum">
              <th><T>{"Avg"}</T></th>
              {avg.map((a, m) => <td key={m} style={color(a?.avg ?? null)}>{a ? a.avg.toFixed(1) : "–"}</td>)}
            </tr>
            <tr className="is-sum">
              <th><T>{"Up %"}</T></th>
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
  const __t = useT();
  return (
    <Card title={__t("Upcoming seasonal patterns")} info={__t("The most reliable windows starting in the next 30 days, by hit rate (70%+). Tap one to load it into the chart.")}>
      {list.length === 0 ? (
        <Empty><T>{"No strong patterns start in the next 30 days for"}</T>{" "}{fmtPair(pair)}.</Empty>
      ) : (
        <ul className="pl-season-up">
          {list.map((p) => (
            <li key={`${p.start}-${p.end}`}>
              <button type="button" onClick={() => onPick(p)}>
                <span className={`pl-pill ${p.direction === "bullish" ? "pl-up" : "pl-down"}`}>{p.direction === "bullish" ? <T>{"Long"}</T> : <T>{"Short"}</T>}</span>
                <span className="pl-season-up-body">
                  <b>{indexLabel(p.start)} → {indexLabel(p.end)}</b>
                  <em>{p.end - p.start} <T>{"days · avg"}</T>{" "}{pctS(p.avg)}</em>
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

/** Floating summary of the selected window over the chart. */
function WindowChip({ stats, compare }: { stats: PatternStats | null; compare: { pair: string; stats: PatternStats | null } | null }) {
  if (!stats) return <div className="pl-season-chip is-empty"><T>{"Drag across the chart to pick a window"}</T></div>;
  const bull = stats.direction === "bullish";
  return (
    <div className={`pl-season-chip ${bull ? "is-up" : "is-down"}`}>
      <span>{indexLabel(stats.start)} → {indexLabel(stats.end)}</span>
      <b>{pctS(stats.avg)}</b>
      <em>{Math.round(stats.hitRate * 100)}% {bull ? <T>{"up"}</T> : <T>{"down"}</T>}</em>
      {compare?.stats && <i className="pl-season-chip-cmp">{fmtPair(compare.pair)} {pctS(compare.stats.avg)}</i>}
    </div>
  );
}

/** The seasonal average inside the window, rebased to 0 at its start (wraps past Dec 31). */
function windowPath(curve: number[], start: number, end: number): number[] {
  const out: number[] = [];
  let offset = 0;
  for (let i = start; i <= end; i++) {
    if (i === 365) offset = curve[364] - curve[0]; // carry the year's end level into January
    out.push(curve[i % 365] + (i >= 365 ? offset : 0));
  }
  return out.map((v) => v - out[0]);
}

function PathSpark({ values, up }: { values: number[]; up: boolean }) {
  const w = 300;
  const h = 64;
  if (values.length < 2) return null;
  const lo = Math.min(0, ...values);
  const hi = Math.max(0, ...values);
  const x = (i: number) => (i / (values.length - 1)) * w;
  const y = (v: number) => 4 + (h - 8) - ((v - lo) / (hi - lo || 1)) * (h - 8);
  const line = values.map((v, i) => `${i ? "L" : "M"}${x(i).toFixed(1)},${y(v).toFixed(1)}`).join(" ");
  const c = up ? "#2dd4bf" : "#fb7185";
  return (
    <svg viewBox={`0 0 ${w} ${h}`} preserveAspectRatio="none" className="pl-verdict-path" aria-hidden>
      <defs>
        <linearGradient id="vp-fill" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor={c} stopOpacity="0.35" />
          <stop offset="1" stopColor={c} stopOpacity="0" />
        </linearGradient>
      </defs>
      <line x1="0" x2={w} y1={y(0)} y2={y(0)} className="pl-verdict-zero" />
      <path d={`${line} L${w},${h} L0,${h} Z`} fill="url(#vp-fill)" />
      <path d={line} fill="none" stroke={c} strokeWidth="2.2" vectorEffect="non-scaling-stroke" />
    </svg>
  );
}

/** Ring gauge of the hit rate, plus the window's key numbers. */
function VerdictCard({ stats, volRatio, path, compare }: {
  stats: PatternStats | null;
  volRatio: number | null;
  path: number[];
  compare: { pair: string; stats: PatternStats | null } | null;
}) {
  const __t = useT();
  if (!stats) return <Card title={__t("Window verdict")}><Empty><T>{"Drag across the chart to pick a window."}</T></Empty></Card>;
  const bull = stats.direction === "bullish";
  const up = stats.years.filter((r) => r.ret > 0).length;
  const down = stats.years.length - up;
  const r = 52;
  const c = 2 * Math.PI * r;
  const frac = stats.hitRate;
  const color = bull ? "url(#verdict-up)" : "url(#verdict-down)";
  return (
    <Card title={__t("Window verdict")} info={__t("How often the window moved in its usual direction, and by how much. Volatility ratio compares daily swings inside the window with the rest of the year.")} glow={bull ? "up" : "down"} className="pl-verdict">
      <div className="pl-verdict-top">
        <svg width="132" height="132" viewBox="0 0 132 132" className="pl-verdict-ring" role="img" aria-label={__t(`${Math.round(frac * 100)}% hit rate`)}>
          <defs>
            <linearGradient id="verdict-up" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stopColor="#5eead4" /><stop offset="1" stopColor="#22c55e" /></linearGradient>
            <linearGradient id="verdict-down" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stopColor="#fda4af" /><stop offset="1" stopColor="#e11d48" /></linearGradient>
          </defs>
          <circle cx="66" cy="66" r={r} className="pl-verdict-track" />
          <circle cx="66" cy="66" r={r} fill="none" stroke={color} strokeWidth="12" strokeLinecap="round"
            strokeDasharray={`${c * frac} ${c}`} transform="rotate(-90 66 66)" className="pl-verdict-arc" />
          <text x="66" y="64" textAnchor="middle" className="pl-verdict-pct">{Math.round(frac * 100)}%</text>
          <text x="66" y="84" textAnchor="middle" className="pl-verdict-sub"><T>{"hit rate"}</T></text>
        </svg>
        <div className="pl-verdict-side">
          <span className={`pl-pill ${bull ? "pl-up" : "pl-down"}`}>{bull ? <T>{"Bullish window"}</T> : <T>{"Bearish window"}</T>}</span>
          <b className={bull ? "pl-up" : "pl-down"}>{pctS(stats.avg)}</b>
          <em><T>{"average over"}</T>{" "}{stats.end - stats.start} <T>{"days"}</T></em>
          <div className="pl-verdict-split" aria-label={__t(`${up} up years, ${down} down years`)}>
            <span className="is-up" style={{ flexGrow: up || 0.0001 }}>{up}</span>
            <span className="is-down" style={{ flexGrow: down || 0.0001 }}>{down}</span>
          </div>
          <em>{up} <T>{"up ·"}</T>{" "}{down} <T>{"down years"}</T></em>
        </div>
      </div>
      {compare?.stats && (
        <div className="pl-verdict-cmp">
          <span><T>{"COMPARE ·"}</T>{" "}{fmtPair(compare.pair)}</span>
          <div>
            <b className={compare.stats.avg >= 0 ? "pl-up" : "pl-down"}>{pctS(compare.stats.avg)}</b>
            <em>{Math.round(compare.stats.hitRate * 100)}% {compare.stats.direction === "bullish" ? <T>{"up"}</T> : <T>{"down"}</T>} · {compare.stats.direction === stats.direction ? <T>{"same direction"}</T> : <T>{"opposite direction"}</T>}</em>
          </div>
        </div>
      )}
      <div className="pl-verdict-pathbox">
        <span><T>{"AVERAGE PATH IN THE WINDOW"}</T></span>
        <PathSpark values={path} up={bull} />
      </div>
      <div className="pl-mini-grid pl-verdict-grid">
        <div><span><T>{"MEDIAN"}</T></span><b>{pctS(stats.median)}</b></div>
        <div><span><T>{"BEST"}</T></span><b className={stats.best >= 0 ? "pl-up" : "pl-down"}>{pctS(stats.best)}</b></div>
        <div><span><T>{"WORST"}</T></span><b className={stats.worst >= 0 ? "pl-up" : "pl-down"}>{pctS(stats.worst)}</b></div>
        <div>
          <span><T>{"VOLATILITY RATIO"}</T></span>
          <b>{volRatio == null ? "–" : `${volRatio.toFixed(2)}×`}</b>
          {volRatio != null && <em>{volRatio < 0.9 ? <T>{"calmer than usual"}</T> : volRatio > 1.1 ? <T>{"busier than usual"}</T> : <T>{"normal swings"}</T>}</em>}
        </div>
      </div>
    </Card>
  );
}

/** Average daily move on each weekday inside the window, as diverging bars. */
function WeekdayCard({ rows }: { rows: { day: string; avg: number; win: number; n: number }[] }) {
  const __t = useT();
  const max = Math.max(0.005, ...rows.map((r) => Math.abs(r.avg)));
  const best = rows.reduce((a, b) => (Math.abs(b.avg) > Math.abs(a.avg) ? b : a), rows[0]);
  return (
    <Card title={__t("Weekday edge")} info={__t("Average daily % move on each weekday inside the window, across the selected years, and the share of up days.")}>
      <ul className="pl-wd">
        {rows.map((r) => (
          <li key={r.day} className={r === best ? "is-best" : ""}>
            <span className="pl-wd-day">{r.day}</span>
            <div className="pl-wd-track">
              <span className="pl-wd-mid" />
              <span className={`pl-wd-bar ${r.avg >= 0 ? "is-up" : "is-down"}`} style={r.avg >= 0 ? { left: "50%", width: `${(Math.abs(r.avg) / max) * 50}%` } : { right: "50%", width: `${(Math.abs(r.avg) / max) * 50}%` }} />
            </div>
            <b className={r.avg >= 0 ? "pl-up" : "pl-down"}>{pctS(r.avg, 3)}</b>
            <em>{Math.round(r.win * 100)}<T>{"% up"}</T></em>
          </li>
        ))}
      </ul>
    </Card>
  );
}

/** Average return of each calendar month, with the window's months lit up. */
function MonthRhythmCard({ months, years, active }: { months: ReturnType<typeof monthlyReturns>; years: number[]; active: Set<number> }) {
  const __t = useT();
  const set = new Set(years);
  const rows = MONTHS.map((m, i) => {
    const xs = months.cells.filter((c) => c.month === i && set.has(c.year) && c.ret != null).map((c) => c.ret!);
    return { m, i, avg: xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : 0, win: xs.length ? xs.filter((x) => x > 0).length / xs.length : 0 };
  });
  const max = Math.max(0.2, ...rows.map((r) => Math.abs(r.avg)));
  return (
    <Card title={__t("Month rhythm")} info={__t("Average % return of each calendar month over the selected years. The window's months are highlighted; dots show how often the month closed up.")}>
      <div className="pl-rhythm">
        {rows.map((r) => (
          <div key={r.m} className={`pl-rhythm-col ${active.has(r.i) ? "is-on" : ""}`} title={__t(`${r.m}: ${pctS(r.avg)} · ${Math.round(r.win * 100)}% up`)}>
            <div className="pl-rhythm-half is-top">{r.avg >= 0 && <span className="is-up" style={{ height: `${(r.avg / max) * 100}%` }} />}</div>
            <div className="pl-rhythm-half is-bottom">{r.avg < 0 && <span className="is-down" style={{ height: `${(-r.avg / max) * 100}%` }} />}</div>
            <i style={{ opacity: 0.25 + r.win * 0.75 }} className={r.win >= 0.5 ? "is-up" : "is-down"} />
            <em>{r.m.slice(0, 1)}</em>
          </div>
        ))}
      </div>
    </Card>
  );
}

/** Trading the window every year: compounded result, spread, return per unit of risk and worst drawdown. */
function RiskCard({ stats }: { stats: PatternStats }) {
  const __t = useT();
  const r = windowRisk(stats);
  const rr = r.returnRisk;
  return (
    <Card title={__t("Risk profile")} info={__t("If you had traded this window in its usual direction every year: the compounded result, how much the yearly results spread, average return per unit of that spread, and the deepest drawdown along the way.")}>
      <div className="pl-risk">
        <div className={r.compounded >= 0 ? "is-up" : "is-down"}><span><T>{"COMPOUNDED"}</T></span><b>{pctS(r.compounded, 1)}</b><em>{stats.years.length} <T>{"trades"}</T></em></div>
        <div><span><T>{"VOLATILITY"}</T></span><b>{r.volatility.toFixed(2)}%</b><em><T>{"spread of yearly results"}</T></em></div>
        <div className={rr != null && rr >= 0.5 ? "is-up" : ""}>
          <span><T>{"RETURN / RISK"}</T></span><b>{rr == null ? "–" : rr.toFixed(2)}</b>
          <i className="pl-risk-meter"><span style={{ width: `${Math.max(0, Math.min(1, (rr ?? 0) / 1.5)) * 100}%` }} /></i>
        </div>
        <div className="is-down"><span><T>{"MAX DRAWDOWN"}</T></span><b>{r.maxDrawdown.toFixed(1)}%</b><em><T>{"worst run of years"}</T></em></div>
      </div>
    </Card>
  );
}

/** Each year's window return as a lollipop, with the average dashed. */
function YearsCard({ stats }: { stats: PatternStats }) {
  const __t = useT();
  const [ref, size] = useSize<HTMLDivElement>();
  const rows = [...stats.years].sort((a, b) => a.year - b.year);
  const height = 190;
  const padL = 40;
  const padR = 10;
  const padT = 14;
  const padB = 24;
  const w = Math.max(0, size.width - padL - padR);
  const h = height - padT - padB;
  const ticks = niceTicks(Math.min(0, ...rows.map((r) => r.ret)), Math.max(0, ...rows.map((r) => r.ret)), 4);
  const lo = ticks[0];
  const hi = ticks[ticks.length - 1];
  const step = w / Math.max(1, rows.length);
  const x = (i: number) => padL + step * (i + 0.5);
  const y = (v: number) => padT + h - ((v - lo) / (hi - lo || 1)) * h;
  return (
    <Card title={__t("Year by year")} info={__t("Return of the selected window in each year. The dashed line is the average.")}>
      <div ref={ref} className="pl-chart" style={{ height }}>
        {size.width > 0 && (
          <svg width={size.width} height={height} role="img" aria-label={__t("Window return by year")}>
            {ticks.map((t) => (
              <g key={t}>
                <line x1={padL} x2={padL + w} y1={y(t)} y2={y(t)} className={t === 0 ? "pl-axis-zero" : "pl-gridline"} />
                <text x={padL - 6} y={y(t)} dy="0.32em" textAnchor="end" className="pl-tick">{t}%</text>
              </g>
            ))}
            <line x1={padL} x2={padL + w} y1={y(stats.avg)} y2={y(stats.avg)} className="pl-lolli-avg" />
            {rows.map((r, i) => (
              <g key={r.year} className={r.ret >= 0 ? "is-up" : "is-down"}>
                <title>{`${r.year}: ${pctS(r.ret)}`}</title>
                <line x1={x(i)} x2={x(i)} y1={y(0)} y2={y(r.ret)} className="pl-lolli-stem" />
                <circle cx={x(i)} cy={y(r.ret)} r={Math.min(7, Math.max(4, step * 0.22))} className="pl-lolli-dot" />
                <text x={x(i)} y={height - 6} textAnchor="middle" className="pl-tick">{rows.length > 16 ? String(r.year).slice(2) : r.year}</text>
              </g>
            ))}
          </svg>
        )}
      </div>
    </Card>
  );
}
