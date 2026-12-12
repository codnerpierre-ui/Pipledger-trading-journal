"use client";

import { useEffect, useMemo, useState, type CSSProperties } from "react";
import { outlook, type CalEvent } from "@/lib/econ-calendar";
import { AREAS, INDICATORS, MACRO_CCYS, isStale, periodLabel, snapshot, type Indicator, type IndicatorKey, type MacroCcy, type MacroData, type Point } from "@/lib/macro";
import { CURRENCY_FLAGS } from "@/lib/market";
import { niceTicks } from "./dashboard/charts";
import { Card, Empty, useSize } from "./dashboard/ui";
import { HedgeFundChart, HedgeFundTable, useFunds } from "./hedge-funds";
import { MomentumScanner } from "./momentum-scanner";
import { BankTrades } from "./bank-trades";
import { EconCharts } from "./econ-charts";
import { summarize } from "@/lib/cot-funds";
import "./dashboard/dashboard.css";
import { T, useT } from "./prefs";

type Load = { state: "loading" } | { state: "error" } | { state: "ready"; data: MacroData; sources: { name: string; ok: boolean }[]; fetchedAt: string };

const ORDER: IndicatorKey[] = ["rate", "cpi", "coreCpi", "corePce", "ppi", "unemployment", "gdp", "nfp", "retail", "claims"];

const fmt = (key: IndicatorKey, v: number) => {
  const u = INDICATORS[key].unit;
  if (u === "K") return `${v >= 0 ? "" : "−"}${Math.abs(v).toLocaleString("en-US", { maximumFractionDigits: 0 })}K`;
  return `${v.toFixed(key === "rate" ? 2 : 1)}%`;
};

/** Is a rise good for the currency? Rate/inflation up = hawkish, growth up = good, jobless up = bad. */
const supportive = (key: IndicatorKey, change: number) => {
  const h = INDICATORS[key].higherIs;
  return h === "bad" ? change < 0 : change > 0;
};

/** Axis labels: "Oct '26", "Q3 '26", "Nov 29". */
function shortLabel(p: string): string {
  if (/^\d{4}-Q\d$/.test(p)) return `${p.slice(5)} '${p.slice(2, 4)}`;
  if (/^\d{4}-\d{2}$/.test(p)) return `${new Date(`${p}-15T12:00:00Z`).toLocaleDateString("en-US", { month: "short" })} '${p.slice(2, 4)}`;
  return new Date(`${p}T12:00:00Z`).toLocaleDateString("en-US", { month: "short", day: "numeric" });
}

function Spark({ points, bars }: { points: Point[]; bars: boolean }) {
  const pts = points.slice(-16);
  const w = 120;
  const h = 34;
  if (pts.length < 2) return null;
  const vals = pts.map((p) => p.value);
  const lo = Math.min(...vals, bars ? 0 : Infinity);
  const hi = Math.max(...vals, bars ? 0 : -Infinity);
  const y = (v: number) => h - 2 - ((v - lo) / (hi - lo || 1)) * (h - 4);
  const x = (i: number) => (i / (pts.length - 1)) * w;
  if (bars) {
    const bw = Math.max(2, w / pts.length - 2);
    return (
      <svg width={w} height={h} className="pl-macro-spark" aria-hidden>
        {pts.map((p, i) => (
          <rect key={p.period} x={(i / pts.length) * w} y={Math.min(y(p.value), y(0))} width={bw} height={Math.max(1, Math.abs(y(p.value) - y(0)))} rx="1.5" fill={p.value >= 0 ? "#4ade80" : "#fb7185"} opacity={i === pts.length - 1 ? 1 : 0.55} />
        ))}
      </svg>
    );
  }
  return (
    <svg width={w} height={h} className="pl-macro-spark" aria-hidden>
      <path d={pts.map((p, i) => `${i ? "L" : "M"}${x(i).toFixed(1)},${y(p.value).toFixed(1)}`).join(" ")} fill="none" stroke="#60a5fa" strokeWidth="1.8" />
      <circle cx={x(pts.length - 1)} cy={y(vals[vals.length - 1])} r="2.6" fill="#60a5fa" />
    </svg>
  );
}

function BigChart({ ind }: { ind: Indicator }) {
  const __t = useT();
  const meta = INDICATORS[ind.key];
  const pts = ind.points.slice(-26);
  const [ref, size] = useSize<HTMLDivElement>();
  const [hover, setHover] = useState<number | null>(null);
  const height = 260;
  const padL = 46;
  const padR = 14;
  const padT = 12;
  const padB = 26;
  const w = Math.max(0, size.width - padL - padR);
  const h = height - padT - padB;
  const vals = pts.map((p) => p.value);
  const bars = meta.chart === "bars";
  const ticks = niceTicks(Math.min(...vals, bars ? 0 : Infinity), Math.max(...vals, bars ? 0 : -Infinity), 4);
  const lo = ticks[0];
  const hi = ticks[ticks.length - 1];
  const n = pts.length;
  const slot = w / Math.max(1, n);
  const x = (i: number) => padL + (bars ? slot * (i + 0.5) : n <= 1 ? 0 : (w * i) / (n - 1));
  const y = (v: number) => padT + h - ((v - lo) / (hi - lo || 1)) * h;
  const labelEvery = Math.max(1, Math.ceil(n / Math.max(2, Math.floor(w / 70))));
  return (
    <div ref={ref} className="pl-chart" style={{ height }}>
      {size.width > 0 && (
        <svg width={size.width} height={height} role="img" aria-label={__t(`${meta.label} chart`)}>
          {ticks.map((t) => (
            <g key={t}>
              <line x1={padL} x2={padL + w} y1={y(t)} y2={y(t)} className={t === 0 ? "pl-axis-zero" : "pl-gridline"} />
              <text x={padL - 8} y={y(t)} dy="0.32em" textAnchor="end" className="pl-tick">{meta.unit === "K" ? `${t}` : t.toFixed(1)}</text>
            </g>
          ))}
          {pts.map((p, i) => (i % labelEvery === 0 ? <text key={p.period} x={x(i)} y={height - 6} textAnchor="middle" className="pl-tick">{shortLabel(p.period)}</text> : null))}
          {bars
            ? pts.map((p, i) => (
                <rect key={p.period} x={x(i) - slot * 0.35} width={slot * 0.7} y={Math.min(y(p.value), y(0))} height={Math.max(1, Math.abs(y(p.value) - y(0)))} rx="3"
                  fill={p.value >= 0 ? "#4ade80" : "#fb7185"} opacity={hover == null || hover === i ? 0.9 : 0.4} />
              ))
            : (
              <>
                <path d={`${pts.map((p, i) => `${i ? "L" : "M"}${x(i).toFixed(1)},${y(p.value).toFixed(1)}`).join(" ")} L${x(n - 1)},${padT + h} L${x(0)},${padT + h} Z`} fill="url(#pl-macro-fill)" />
                <path d={pts.map((p, i) => `${i ? "L" : "M"}${x(i).toFixed(1)},${y(p.value).toFixed(1)}`).join(" ")} fill="none" stroke="#60a5fa" strokeWidth="2.2" strokeLinejoin="round" />
                <defs>
                  <linearGradient id="pl-macro-fill" x1="0" x2="0" y1="0" y2="1">
                    <stop offset="0%" stopColor="#60a5fa" stopOpacity="0.28" />
                    <stop offset="100%" stopColor="#60a5fa" stopOpacity="0" />
                  </linearGradient>
                </defs>
                {hover != null && <circle cx={x(hover)} cy={y(pts[hover].value)} r="4" fill="#60a5fa" stroke="#0b0d12" strokeWidth="2" />}
              </>
            )}
          {hover != null && <line x1={x(hover)} x2={x(hover)} y1={padT} y2={padT + h} className="pl-crosshair" />}
          <rect x={padL} y={padT} width={w} height={h} fill="transparent"
            onPointerMove={(e) => {
              const r = e.currentTarget.getBoundingClientRect();
              const rel = (e.clientX - r.left) / (w || 1);
              setHover(Math.max(0, Math.min(n - 1, bars ? Math.floor(rel * n) : Math.round(rel * (n - 1)))));
            }}
            onPointerLeave={() => setHover(null)} />
        </svg>
      )}
      {hover != null && (
        <div className="pl-tooltip" style={{ left: Math.min(x(hover) + 12, size.width - 150), top: 8 }}>
          <div className="pl-tooltip-date">{periodLabel(pts[hover].period)}</div>
          <div className="pl-tooltip-row"><b>{fmt(ind.key, pts[hover].value)}</b></div>
        </div>
      )}
    </div>
  );
}

export function MacroView({ favorites }: { favorites: string[] }) {
  const __t = useT();
  const [load, setLoad] = useState<Load>({ state: "loading" });
  const [events, setEvents] = useState<CalEvent[]>([]);
  const first = (MACRO_CCYS.find((c) => favorites.includes(c)) ?? "USD") as MacroCcy;
  const [ccy, setCcy] = useState<MacroCcy>(first);
  const [sel, setSel] = useState<IndicatorKey>("cpi");
  const funds = useFunds();
  // The economic data charts compare the selected currency with another (USD, or EUR for the dollar).
  const [econB, setEconB] = useState<MacroCcy>(first === "USD" ? "EUR" : "USD");
  const fundRow = funds.state === "ready" ? funds.rows.find((r) => r.key === ccy) : undefined;
  // Each currency's COT index (0–100), for the scanner's smart bias.
  const cotIndex = useMemo(
    () => (funds.state === "ready" ? Object.fromEntries(funds.rows.map((r) => [r.key, summarize(r)?.index ?? null])) : {}),
    [funds],
  );

  useEffect(() => {
    let alive = true;
    fetch("/api/macro")
      .then(async (r) => {
        const json = await r.json();
        if (!r.ok) throw new Error(json.error);
        if (alive) setLoad({ state: "ready", data: json.data, sources: json.sources, fetchedAt: json.fetchedAt });
      })
      .catch(() => alive && setLoad({ state: "error" }));
    fetch("/api/calendar")
      .then((r) => (r.ok ? r.json() : null))
      .then((json) => alive && json?.events && setEvents(json.events))
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, []);

  const data = load.state === "ready" ? load.data : null;
  const inds = useMemo(() => (data ? ORDER.map((k) => data[ccy]?.[k]).filter((x): x is Indicator => Boolean(x)) : []), [data, ccy]);
  const chosen = inds.find((i) => i.key === sel) ?? inds[0];
  const upcoming = useMemo(
    () => events.filter((e) => e.currency === ccy && (e.impact === "high" || e.impact === "medium") && !e.allDay && Date.parse(e.time) > Date.now() - 6 * 3600_000).slice(0, 8),
    [events, ccy],
  );

  if (load.state === "loading") return <div className="pl-card pl-shimmer" style={{ height: 420 }} />;
  if (load.state === "error" || !data) return <div className="pl-tip is-warn"><T>{"Macro data is unavailable right now. Try again in a few minutes."}</T></div>;

  const last = (c: MacroCcy, k: IndicatorKey) => data[c]?.[k]?.points.at(-1)?.value ?? null;
  const area = AREAS[ccy];

  return (
    <>
      <Card title={__t("Major economies at a glance")} info={__t("Latest reading for each currency. Real rate = policy rate minus inflation: higher real rates tend to support a currency. Tap a row to open it.")}>
        <div className="pl-table-wrap">
          <table className="pl-table pl-macro-table">
            <thead>
              <tr><th><T>{"Currency"}</T></th><th><T>{"Policy rate"}</T></th><th><T>{"Inflation"}</T></th><th><T>{"Real rate"}</T></th><th><T>{"Unemployment"}</T></th><th><T>{"GDP q/q"}</T></th></tr>
            </thead>
            <tbody>
              {MACRO_CCYS.map((c) => {
                const rate = last(c, "rate");
                const cpi = last(c, "cpi");
                const real = rate != null && cpi != null ? rate - cpi : null;
                const un = last(c, "unemployment");
                const g = last(c, "gdp");
                return (
                  <tr key={c} className={c === ccy ? "is-sel" : ""} onClick={() => setCcy(c)}>
                    <td><span aria-hidden>{CURRENCY_FLAGS[c]}</span> <b>{c}</b> <em>{<T>{AREAS[c].name}</T>}</em></td>
                    <td>{rate == null ? "–" : `${rate.toFixed(2)}%`}</td>
                    <td>{cpi == null ? "–" : `${cpi.toFixed(1)}%`}</td>
                    <td className={real == null ? "" : real >= 0 ? "pl-up" : "pl-down"}>{real == null ? "–" : `${real >= 0 ? "+" : ""}${real.toFixed(1)}%`}</td>
                    <td>{un == null ? "–" : `${un.toFixed(1)}%`}</td>
                    <td className={g == null ? "" : g >= 0 ? "pl-up" : "pl-down"}>{g == null ? "–" : `${g >= 0 ? "+" : ""}${g.toFixed(1)}%`}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </Card>

      <HedgeFundTable load={funds} selected={ccy} onSelect={(k) => (MACRO_CCYS as readonly string[]).includes(k) && setCcy(k as MacroCcy)} />

      <MomentumScanner cotIndex={cotIndex} focus={ccy} />

      <BankTrades focus={ccy} />

      <div className="pl-chips pl-macro-ccys" role="tablist" aria-label={__t("Currency")}>
        {MACRO_CCYS.map((c) => (
          <button key={c} type="button" role="tab" aria-selected={c === ccy} className={`pl-chip-toggle ${c === ccy ? "is-on" : ""}`} onClick={() => setCcy(c)}>
            <span aria-hidden>{CURRENCY_FLAGS[c]}</span> {c}
          </button>
        ))}
      </div>

      <div className="pl-macro-head">
        <span className="pl-macro-flag" aria-hidden>{CURRENCY_FLAGS[ccy]}</span>
        <div>
          <h2>{<T>{area.name}</T>} · {ccy}</h2>
          <em>{area.bank}</em>
        </div>
      </div>

      {inds.length === 0 ? (
        <Empty><T>{"No data for"}</T>{" "}{ccy} <T>{"right now."}</T></Empty>
      ) : (
        <div className="pl-macro-tiles">
          {inds.map((ind) => {
            const s = snapshot(ind.points);
            if (!s) return null;
            const meta = INDICATORS[ind.key];
            const good = s.change != null && s.change !== 0 ? supportive(ind.key, s.change) : null;
            return (
              <button key={ind.key} type="button" className={`pl-macro-tile ${chosen?.key === ind.key ? "is-on" : ""}`} onClick={() => setSel(ind.key)} title={meta.help}>
                <span className="pl-macro-label">{<T>{meta.label}</T>}</span>
                <b>{fmt(ind.key, s.latest.value)}</b>
                <span className="pl-macro-sub">
                  {periodLabel(s.latest.period)}
                  {isStale(ind.points) && <span className="pl-macro-stale" title={__t(`Latest figure available from ${ind.source}; newer releases haven't reached it yet.`)}> <T>{"· older data"}</T></span>}
                  {s.change != null && (
                    <i className={good == null ? "" : good ? "pl-up" : "pl-down"} style={{ fontStyle: "normal" } as CSSProperties}>
                      {" "}{s.change > 0 ? "▲" : s.change < 0 ? "▼" : "="} {s.previous ? <T>{`from ${fmt(ind.key, s.previous.value)}`}</T> : ""}
                    </i>
                  )}
                </span>
                <Spark points={ind.points} bars={meta.chart === "bars"} />
              </button>
            );
          })}
        </div>
      )}

      <div className="pl-grid pl-grid-main">
        {chosen ? (
          <Card title={`${INDICATORS[chosen.key].label} · ${ccy}`} info={__t(`${INDICATORS[chosen.key].help} Source: ${chosen.source}.`)}>
            <BigChart key={`${ccy}-${chosen.key}`} ind={chosen} />
          </Card>
        ) : <div />}
        <Card title={__t(`Next ${ccy} releases`)} info={__t("High and medium impact events for this currency from the economic calendar, with the forecast and what it would usually mean.")}>
          {upcoming.length === 0 ? (
            <Empty><T>{"No high or medium impact"}</T>{" "}{ccy} <T>{"releases in the next two weeks."}</T></Empty>
          ) : (
            <ul className="pl-macro-next">
              {upcoming.map((e) => {
                const o = outlook(e);
                return (
                  <li key={e.id}>
                    <span className={`pl-impact is-${e.impact}`} aria-hidden />
                    <div>
                      <b>{<T>{e.title}</T>}</b>
                      <em>
                        {new Date(e.time).toLocaleString(undefined, { weekday: "short", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" })}
                        {e.actual ? <T>{` · Actual ${e.actual}`}</T> : ""}{e.forecast ? <T>{` · Fcst ${e.forecast}`}</T> : ""}{e.previous ? <T>{` · Prev ${e.previous}`}</T> : ""}
                      </em>
                    </div>
                    {o && o.bias !== "neutral" && <span className={`pl-pill ${o.bias === "bullish" ? "pl-up" : "pl-down"}`}>{ccy} {o.bias}</span>}
                  </li>
                );
              })}
            </ul>
          )}
        </Card>
      </div>

      <EconCharts a={ccy} b={econB === ccy ? (ccy === "USD" ? "EUR" : "USD") : econB} onA={setCcy} onB={setEconB} />

      {fundRow && (
        <Card title={__t(`Hedge funds · ${ccy}`)} info={__t("Weekly net positions over the past year from the CFTC Commitments of Traders report: hedge funds (Leveraged Funds) as bars and asset managers (pension and mutual funds) as the line. Funds tend to ride trends; extremes warn of crowded trades.")}>
          <HedgeFundChart key={ccy} row={fundRow} />
        </Card>
      )}

      <p className="pl-news-foot">
        <T>{"Sources:"}</T>{" "}<a href="https://data.bis.org" target="_blank" rel="noopener noreferrer"><T>{"BIS"}</T></a> <T>{"(policy rates, consumer prices),"}</T>{" "}
        <a href="https://ec.europa.eu/eurostat" target="_blank" rel="noopener noreferrer"><T>{"Eurostat"}</T></a><T>{", ONS, Statistics Canada, ABS and"}</T>{" "}
        <a href="https://data-explorer.oecd.org" target="_blank" rel="noopener noreferrer"><T>{"OECD"}</T></a> <T>{"(unemployment, GDP),"}</T>{" "}
        <a href="https://fred.stlouisfed.org" target="_blank" rel="noopener noreferrer"><T>{"FRED"}</T></a> <T>{"(US series)"}</T>
        {load.sources.some((s) => !s.ok) && <T>{` · offline right now: ${load.sources.filter((s) => !s.ok).map((s) => s.name).join(", ")}`}</T>}<T>{". Official statistics are published with a lag of a few weeks. Not investment advice."}</T>
      </p>
    </>
  );
}
