"use client";

import { useEffect, useMemo, useState, type CSSProperties } from "react";
import {
  CORRELATION_PAIRS,
  CURRENCY_FLAGS,
  MAJORS,
  correlationLabel,
  correlationMatrix,
  currencyIndex,
  currencyStrength,
  pairChange,
  splitPair,
  type Ccy,
  type RateDay,
} from "@/lib/market";
import { niceTicks } from "./dashboard/charts";
import { Card, Empty, Segmented, useSize } from "./dashboard/ui";
import "./dashboard/dashboard.css";

export const CCY_COLORS: Record<Ccy, string> = {
  USD: "#60a5fa", EUR: "#a78bfa", GBP: "#f472b6", JPY: "#f87171", AUD: "#fbbf24", NZD: "#34d399", CAD: "#fb923c", CHF: "#22d3ee",
};

const STRENGTH_PERIODS = { "1D": 1, "1W": 5, "1M": 21, "3M": 63 } as const;
const INDEX_WINDOWS = { "1M": 21, "3M": 63, "6M": 126 } as const;
const CORR_WINDOWS = { "20D": 20, "60D": 60, "120D": 120 } as const;

type Load = { state: "loading" } | { state: "error"; message: string } | { state: "ready"; days: RateDay[]; source: string };

const pct = (v: number | null, dp = 2) => (v == null ? "–" : `${v > 0 ? "+" : ""}${v.toFixed(dp)}%`);
const fmtDate = (d: string) => new Date(`${d}T12:00:00Z`).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });

export function MarketTools({ favorites }: { favorites: string[] }) {
  const [load, setLoad] = useState<Load>({ state: "loading" });
  useEffect(() => {
    let alive = true;
    fetch("/api/market/rates")
      .then(async (r) => {
        const json = await r.json();
        if (!r.ok) throw new Error(json.error ?? "Market data is unavailable right now.");
        if (alive) setLoad({ state: "ready", days: json.days, source: json.source });
      })
      .catch((e: Error) => alive && setLoad({ state: "error", message: e.message }));
    return () => {
      alive = false;
    };
  }, []);

  if (load.state === "loading") {
    return (
      <div className="pl-grid pl-grid-main">
        <div className="pl-card pl-shimmer" style={{ height: 420 }} />
        <div className="pl-card pl-shimmer" style={{ height: 420 }} />
      </div>
    );
  }
  if (load.state === "error") return <div className="pl-tip is-warn">{load.message} Try again in a few minutes.</div>;
  return <Tools days={load.days} source={load.source} favorites={favorites} />;
}

function Tools({ days, source, favorites }: { days: RateDay[]; source: string; favorites: string[] }) {
  const last = days[days.length - 1];
  return (
    <>
      <div className="pl-market-meta">
        Daily close {fmtDate(last.date)} · {source}
      </div>
      <div className="pl-grid pl-grid-main">
        <StrengthCard days={days} favorites={favorites} />
        <PairsCard days={days} />
      </div>
      <div className="pl-grid">
        <IndexCard days={days} favorites={favorites} />
      </div>
      <div className="pl-grid">
        <CorrelationCard days={days} />
      </div>
    </>
  );
}

function StrengthCard({ days, favorites }: { days: RateDay[]; favorites: string[] }) {
  const [period, setPeriod] = useState<keyof typeof STRENGTH_PERIODS>("1W");
  const rows = useMemo(() => currencyStrength(days, STRENGTH_PERIODS[period]), [days, period]);
  const maxAbs = Math.max(0.01, ...rows.map((r) => Math.abs(r.change)));
  const strong = rows[0];
  const weak = rows[rows.length - 1];
  const pair = strong && weak ? orderPair(strong.ccy, weak.ccy) : null;
  return (
    <Card title="Currency strength" info="Average % move of each currency against the other seven majors over the period. Score 0–10, 5 is neutral."
      right={<Segmented label="Period" options={Object.keys(STRENGTH_PERIODS) as (keyof typeof STRENGTH_PERIODS)[]} value={period} onChange={setPeriod} />}>
      <ul className="pl-strength">
        {rows.map((r) => {
          const w = (Math.abs(r.change) / maxAbs) * 50;
          return (
            <li key={r.ccy} className={favorites.includes(r.ccy) ? "is-fav" : ""}>
              <span className="pl-strength-ccy"><span aria-hidden>{CURRENCY_FLAGS[r.ccy]}</span> {r.ccy}</span>
              <div className="pl-strength-track">
                <span className="pl-strength-mid" />
                <span className={`pl-strength-bar ${r.change >= 0 ? "is-up" : "is-down"}`}
                  style={r.change >= 0 ? { left: "50%", width: `${w}%` } : { right: "50%", width: `${w}%` }} />
              </div>
              <span className={`pl-strength-score ${r.change >= 0 ? "pl-up" : "pl-down"}`}>{r.score.toFixed(1)}</span>
              <span className="pl-strength-chg">{pct(r.change)}</span>
            </li>
          );
        })}
      </ul>
      {pair && (
        <div className="pl-tip">
          Biggest divergence: <b>{strong.ccy}</b> strongest, <b>{weak.ccy}</b> weakest → watch <b>{pair.pair}</b>{" "}
          ({pair.flip ? "bias down" : "bias up"} on strength). Not a signal on its own: confirm with your setup.
        </div>
      )}
    </Card>
  );
}

/** Standard market quoting order, so EUR/USD not USD/EUR. */
const PRIORITY: Ccy[] = ["EUR", "GBP", "AUD", "NZD", "USD", "CAD", "CHF", "JPY"];
function orderPair(a: Ccy, b: Ccy): { pair: string; flip: boolean } {
  return PRIORITY.indexOf(a) < PRIORITY.indexOf(b) ? { pair: `${a}${b}`, flip: false } : { pair: `${b}${a}`, flip: true };
}

function PairsCard({ days }: { days: RateDay[] }) {
  const rows = CORRELATION_PAIRS.map((p) => ({ pair: p, d1: pairChange(days, p, 1), w1: pairChange(days, p, 5), m1: pairChange(days, p, 21) }));
  const tone = (v: number | null) => (v == null ? "" : v > 0 ? "pl-up" : v < 0 ? "pl-down" : "");
  return (
    <Card title="Major pairs" info="Daily-close % change of each pair.">
      <div className="pl-table-wrap">
        <table className="pl-table">
          <thead><tr><th>Pair</th><th>1D</th><th>1W</th><th>1M</th></tr></thead>
          <tbody>
            {rows.map((r) => {
              const [b, q] = splitPair(r.pair);
              return (
                <tr key={r.pair}>
                  <td><span className="pl-pair-flags" aria-hidden>{CURRENCY_FLAGS[b]}{CURRENCY_FLAGS[q]}</span> {b}/{q}</td>
                  <td className={tone(r.d1)}>{pct(r.d1)}</td>
                  <td className={tone(r.w1)}>{pct(r.w1)}</td>
                  <td className={tone(r.m1)}>{pct(r.m1)}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </Card>
  );
}

function IndexCard({ days, favorites }: { days: RateDay[]; favorites: string[] }) {
  const [win, setWin] = useState<keyof typeof INDEX_WINDOWS>("3M");
  const favs = MAJORS.filter((c) => favorites.includes(c));
  const [shown, setShown] = useState<Ccy[]>(favs.length >= 2 ? favs : [...MAJORS]);
  const idx = useMemo(() => currencyIndex(days, INDEX_WINDOWS[win]), [days, win]);
  const [ref, size] = useSize<HTMLDivElement>();
  const [hover, setHover] = useState<number | null>(null);

  const height = 320;
  const padL = 46;
  const padR = 56;
  const padT = 14;
  const padB = 26;
  const w = Math.max(0, size.width - padL - padR);
  const h = height - padT - padB;
  const vals = shown.flatMap((c) => idx.series[c]);
  const ticks = niceTicks(Math.min(...vals, 100), Math.max(...vals, 100), 4);
  const lo = ticks[0];
  const hi = ticks[ticks.length - 1];
  const n = idx.dates.length;
  const x = (i: number) => padL + (n <= 1 ? 0 : (w * i) / (n - 1));
  const y = (v: number) => padT + h - ((v - lo) / (hi - lo || 1)) * h;
  const toggle = (c: Ccy) => setShown((s) => (s.includes(c) ? (s.length > 1 ? s.filter((v) => v !== c) : s) : [...s, c]));
  const labelEvery = Math.max(1, Math.ceil(n / Math.max(2, Math.floor(w / 90))));

  return (
    <Card title="Currency index" info="Each currency against an equal-weight basket of the other seven majors, rebased to 100. Rising line = the currency is strengthening."
      right={<Segmented label="Window" options={Object.keys(INDEX_WINDOWS) as (keyof typeof INDEX_WINDOWS)[]} value={win} onChange={setWin} />}>
      <div className="pl-chips pl-index-legend">
        {MAJORS.map((c) => {
          const last = idx.series[c][n - 1];
          return (
            <button key={c} type="button" onClick={() => toggle(c)} aria-pressed={shown.includes(c)}
              className={`pl-chip-toggle ${shown.includes(c) ? "is-on" : ""}`} style={{ "--c": CCY_COLORS[c] } as CSSProperties}>
              <i className="pl-legend-dot" /> {c} <em className={last >= 100 ? "pl-up" : "pl-down"}>{(last - 100).toFixed(2)}%</em>
            </button>
          );
        })}
      </div>
      <div ref={ref} className="pl-chart" style={{ height }}>
        {size.width > 0 && (
          <svg width={size.width} height={height} role="img" aria-label="Currency index chart">
            {ticks.map((t) => (
              <g key={t}>
                <line x1={padL} x2={padL + w} y1={y(t)} y2={y(t)} className={t === 100 ? "pl-axis-zero" : "pl-gridline"} />
                <text x={padL - 8} y={y(t)} dy="0.32em" textAnchor="end" className="pl-tick">{t.toFixed(1)}</text>
              </g>
            ))}
            {idx.dates.map((d, i) =>
              i % labelEvery === 0 ? (
                <text key={d} x={x(i)} y={height - 6} textAnchor="middle" className="pl-tick">
                  {new Date(`${d}T12:00:00Z`).toLocaleDateString("en-US", { month: "short", day: "numeric" })}
                </text>
              ) : null,
            )}
            {shown.map((c) => {
              const d = idx.series[c].map((v, i) => `${i ? "L" : "M"}${x(i).toFixed(1)},${y(v).toFixed(1)}`).join(" ");
              const lastY = y(idx.series[c][n - 1]);
              return (
                <g key={c}>
                  <path d={d} fill="none" stroke={CCY_COLORS[c]} strokeWidth="4" opacity="0.18" />
                  <path d={d} fill="none" stroke={CCY_COLORS[c]} strokeWidth="1.8" strokeLinejoin="round" />
                  <circle cx={x(n - 1)} cy={lastY} r="3" fill={CCY_COLORS[c]} />
                  <text x={x(n - 1) + 8} y={lastY} dy="0.32em" className="pl-index-end" fill={CCY_COLORS[c]}>{c}</text>
                </g>
              );
            })}
            {hover != null && <line x1={x(hover)} x2={x(hover)} y1={padT} y2={padT + h} className="pl-crosshair" />}
            <rect x={padL} y={padT} width={w} height={h} fill="transparent"
              onPointerMove={(e) => {
                const r = e.currentTarget.getBoundingClientRect();
                setHover(Math.max(0, Math.min(n - 1, Math.round(((e.clientX - r.left) / (w || 1)) * (n - 1)))));
              }}
              onPointerLeave={() => setHover(null)} />
          </svg>
        )}
        {hover != null && (
          <div className="pl-tooltip" style={{ left: Math.min(x(hover) + 14, size.width - 180), top: 10 }}>
            <div className="pl-tooltip-date">{fmtDate(idx.dates[hover])}</div>
            {[...shown].sort((a, b) => idx.series[b][hover] - idx.series[a][hover]).map((c) => (
              <div key={c} className="pl-tooltip-row">
                <i style={{ background: CCY_COLORS[c] }} />{c}<b>{idx.series[c][hover].toFixed(2)}</b>
              </div>
            ))}
          </div>
        )}
      </div>
    </Card>
  );
}

function corrColor(r: number | null): string {
  if (r == null) return "rgba(255,255,255,0.04)";
  const a = Math.min(1, Math.abs(r));
  return r >= 0 ? `rgba(34,197,94,${0.08 + a * 0.75})` : `rgba(244,63,94,${0.08 + a * 0.75})`;
}

function CorrelationCard({ days }: { days: RateDay[] }) {
  const [win, setWin] = useState<keyof typeof CORR_WINDOWS>("60D");
  const [focus, setFocus] = useState<string>("EURUSD");
  const pairs = CORRELATION_PAIRS;
  const m = useMemo(() => correlationMatrix(days, pairs, CORR_WINDOWS[win]), [days, pairs, win]);
  const fi = pairs.indexOf(focus as (typeof pairs)[number]);
  const ranked = pairs
    .map((p, j) => ({ pair: p, r: m[fi][j] }))
    .filter((x) => x.pair !== focus)
    .sort((a, b) => Math.abs(b.r ?? 0) - Math.abs(a.r ?? 0));
  if (days.length < 25) return <Card title="Correlation"><Empty>Not enough history yet.</Empty></Card>;
  return (
    <Card title="Pair correlation" info="Correlation of daily returns. +1 = pairs move together, −1 = they move opposite. Avoid stacking risk on highly correlated pairs."
      right={<Segmented label="Lookback" options={Object.keys(CORR_WINDOWS) as (keyof typeof CORR_WINDOWS)[]} value={win} onChange={setWin} />}>
      <div className="pl-corr-wrap">
        <div className="pl-table-wrap">
          <table className="pl-corr">
            <thead>
              <tr>
                <th />
                {pairs.map((p) => <th key={p} className={p === focus ? "is-focus" : ""}><span>{p.slice(0, 3)}<br />{p.slice(3)}</span></th>)}
              </tr>
            </thead>
            <tbody>
              {pairs.map((p, i) => (
                <tr key={p}>
                  <th className={p === focus ? "is-focus" : ""}>
                    <button type="button" onClick={() => setFocus(p)}>{p}</button>
                  </th>
                  {pairs.map((q, j) => {
                    const r = m[i][j];
                    return (
                      <td key={q} style={{ background: corrColor(r) }} className={i === j ? "is-diag" : p === focus || q === focus ? "is-cross" : ""}
                        title={`${p} vs ${q}: ${r == null ? "–" : r.toFixed(2)} (${correlationLabel(r)})`} onClick={() => setFocus(p)}>
                        {r == null ? "–" : Math.round(r * 100)}
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <div className="pl-corr-side">
          <div className="pl-corr-focus">
            <span>FOCUS PAIR</span>
            <b>{focus.slice(0, 3)}/{focus.slice(3)}</b>
            <em>Tap a row to change</em>
          </div>
          <ul className="pl-corr-list">
            {ranked.slice(0, 8).map((x) => (
              <li key={x.pair}>
                <span>{x.pair.slice(0, 3)}/{x.pair.slice(3)}</span>
                <div className="pl-corr-bar">
                  <span style={{ width: `${Math.abs(x.r ?? 0) * 100}%`, background: (x.r ?? 0) >= 0 ? "#22c55e" : "#f43f5e" }} />
                </div>
                <b className={(x.r ?? 0) >= 0 ? "pl-up" : "pl-down"}>{x.r == null ? "–" : x.r.toFixed(2)}</b>
                <em>{correlationLabel(x.r)}</em>
              </li>
            ))}
          </ul>
        </div>
      </div>
    </Card>
  );
}
