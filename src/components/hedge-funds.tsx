"use client";

import { useEffect, useState } from "react";
import { net, summarize, type FundRow, type FundSummary } from "@/lib/cot-funds";
import { CURRENCY_FLAGS, type Ccy } from "@/lib/market";
import { niceTicks } from "./dashboard/charts";
import { Card, Empty, useSize } from "./dashboard/ui";
import { T, useT } from "./prefs";

export type FundsLoad = { state: "loading" } | { state: "error" } | { state: "ready"; rows: FundRow[] };

/** Hedge fund positioning from /api/macro/cot, loaded once. */
export function useFunds(): FundsLoad {
  const [load, setLoad] = useState<FundsLoad>({ state: "loading" });
  useEffect(() => {
    let alive = true;
    fetch("/api/macro/cot")
      .then(async (r) => {
        const json = await r.json();
        if (!r.ok) throw new Error(json.error);
        if (alive) setLoad({ state: "ready", rows: json.rows });
      })
      .catch(() => alive && setLoad({ state: "error" }));
    return () => {
      alive = false;
    };
  }, []);
  return load;
}

const flag = (k: string) => (k === "XAU" ? "🥇" : CURRENCY_FLAGS[k as Ccy] ?? "");
const label = (k: string) => (k === "XAU" ? "Gold" : k === "USD" ? "DXY" : k);
const signed = (n: number) => `${n > 0 ? "+" : n < 0 ? "−" : ""}${Math.abs(Math.round(n)).toLocaleString("en-US")}`;
const fmtDate = (d: string) => new Date(`${d}T12:00:00Z`).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });

function reading(s: FundSummary): { text: string; tone: "up" | "down" | "flat" } {
  if (s.extreme === "long") return { text: "Bullish extreme", tone: "up" };
  if (s.extreme === "short") return { text: "Bearish extreme", tone: "down" };
  if (s.change != null && s.change !== 0 && Math.sign(s.change) === Math.sign(s.net || s.change)) return { text: s.net >= 0 ? "Adding longs" : "Adding shorts", tone: s.net >= 0 ? "up" : "down" };
  if (s.change != null && s.change !== 0) return { text: s.net >= 0 ? "Trimming longs" : "Covering shorts", tone: "flat" };
  return { text: s.net >= 0 ? "Net long" : "Net short", tone: s.net >= 0 ? "up" : "down" };
}

/** 12-week line of the net position, zero dashed. */
function NetSpark({ values }: { values: number[] }) {
  const w = 92;
  const h = 26;
  if (values.length < 2) return null;
  const lo = Math.min(0, ...values);
  const hi = Math.max(0, ...values);
  const x = (i: number) => (i / (values.length - 1)) * w;
  const y = (v: number) => (hi === lo ? h / 2 : h - ((v - lo) / (hi - lo)) * h);
  const last = values[values.length - 1];
  const c = last >= 0 ? "#4ade80" : "#fb7185";
  return (
    <svg width={w} height={h} className="pl-cot-spark" aria-hidden>
      <line x1={0} x2={w} y1={y(0)} y2={y(0)} className="pl-cot-mid" />
      <path d={values.map((v, i) => `${i ? "L" : "M"}${x(i).toFixed(1)},${y(v).toFixed(1)}`).join(" ")} fill="none" stroke={c} strokeWidth="1.6" />
      <circle cx={x(values.length - 1)} cy={y(last)} r="2.4" fill={c} />
    </svg>
  );
}

/** Where the net position sits in its one-year range. */
function RangeBar({ index }: { index: number | null }) {
  const __t = useT();
  if (index == null) return <span className="pl-flat">–</span>;
  return (
    <span className="pl-fund-range" role="img" aria-label={__t(`${Math.round(index)} out of 100 in the one-year range`)}>
      <span className="pl-fund-range-track"><i style={{ left: `${index}%` }} className={index >= 80 ? "is-hi" : index <= 20 ? "is-lo" : ""} /></span>
      <b>{Math.round(index)}</b>
    </span>
  );
}

/** Table of hedge fund positioning for the majors and gold. */
export function HedgeFundTable({ load, selected, onSelect }: { load: FundsLoad; selected: string; onSelect: (k: string) => void }) {
  const __t = useT();
  const info = __t(
    "Weekly CFTC Commitments of Traders data. Hedge funds = Leveraged Funds in currency futures (Managed Money for gold), shown from the currency's side: long the yen future = bullish JPY. 1-year range: 0 = their most bearish net position of the past year, 100 = the most bullish; 80+ or 20- is an extreme, where trends often continue but sharp reversals become more likely.",
  );
  if (load.state === "loading") return <div className="pl-card pl-shimmer" style={{ height: 320 }} />;
  if (load.state === "error" || load.rows.length === 0) {
    return (
      <Card title={__t("Hedge fund positioning (COT)")} info={info} className="pl-funds-card">
        <Empty><T>{"Positioning data is unavailable right now. Try again later."}</T></Empty>
      </Card>
    );
  }
  const date = load.rows.map((r) => r.weeks.at(-1)?.date ?? "").sort().at(-1) ?? "";
  return (
    <Card title={__t("Hedge fund positioning (COT)")} info={info} className="pl-funds-card">
      <div className="pl-table-wrap">
        <table className="pl-table pl-macro-table pl-funds-table">
          <thead>
            <tr>
              <th><T>{"Market"}</T></th>
              <th><T>{"Net contracts"}</T></th>
              <th className="pl-funds-opt2"><T>{"Week change"}</T></th>
              <th className="pl-funds-opt"><T>{"Long share"}</T></th>
              <th><T>{"1-year range"}</T></th>
              <th className="pl-funds-opt"><T>{"12 weeks"}</T></th>
              <th><T>{"Reading"}</T></th>
            </tr>
          </thead>
          <tbody>
            {load.rows.map((r) => {
              const s = summarize(r);
              if (!s) return null;
              const rd = reading(s);
              const clickable = r.key !== "XAU";
              return (
                <tr key={r.key} className={`${r.key === selected ? "is-sel" : ""} ${clickable ? "" : "is-static"}`} onClick={clickable ? () => onSelect(r.key) : undefined}>
                  <td><span aria-hidden>{flag(r.key)}</span> <b>{<T>{label(r.key)}</T>}</b></td>
                  <td className={s.net >= 0 ? "pl-up" : "pl-down"}>{signed(s.net)}</td>
                  <td className={`pl-funds-opt2 ${s.change == null || s.change === 0 ? "" : s.change > 0 ? "pl-up" : "pl-down"}`}>{s.change == null ? "–" : signed(s.change)}</td>
                  <td className="pl-funds-opt">{Math.round(s.longPct)}%</td>
                  <td><RangeBar index={s.index} /></td>
                  <td className="pl-funds-opt"><NetSpark values={r.weeks.slice(-12).map(net)} /></td>
                  <td><span className={`pl-pill pl-${rd.tone}`}>{<T>{rd.text}</T>}</span></td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <p className="pl-news-foot">
        <T>{"Data:"}</T>{" "}<a href="https://www.cftc.gov/MarketReports/CommitmentsofTraders/index.htm" target="_blank" rel="noopener noreferrer"><T>{"CFTC Commitments of Traders"}</T></a>{" "}
        <T>{"(Traders in Financial Futures and Disaggregated, futures only), positions as of"}</T>{" "}{date ? fmtDate(date) : "–"}<T>{", published the following Friday. Not investment advice."}</T>
      </p>
    </Card>
  );
}

/** One year of weekly net positions for one market: hedge funds as bars, asset managers as a line. */
export function HedgeFundChart({ row }: { row: FundRow }) {
  const __t = useT();
  const [ref, size] = useSize<HTMLDivElement>();
  const [hover, setHover] = useState<number | null>(null);
  const weeks = row.weeks;
  const s = summarize(row);
  const height = 240;
  const padL = 56;
  const padR = 12;
  const padT = 12;
  const padB = 26;
  const w = Math.max(0, size.width - padL - padR);
  const h = height - padT - padB;
  const nets = weeks.map(net);
  const am = weeks.map((wk) => wk.assetNet);
  const amVals = am.filter((v): v is number => v != null);
  const ticks = niceTicks(Math.min(0, ...nets, ...amVals), Math.max(0, ...nets, ...amVals), 4);
  const lo = ticks[0];
  const hi = ticks[ticks.length - 1];
  const n = weeks.length;
  const slot = w / Math.max(1, n);
  const x = (i: number) => padL + slot * (i + 0.5);
  const y = (v: number) => padT + h - ((v - lo) / (hi - lo || 1)) * h;
  const kfmt = (v: number) => (Math.abs(v) >= 1000 ? `${Math.round(v / 1000)}k` : `${Math.round(v)}`);
  // A month label where the month changes, if there's room since the last one.
  const minGap = Math.max(1, Math.ceil(n / Math.max(2, Math.floor(w / 46))));
  const labels: number[] = [];
  weeks.forEach((wk, i) => {
    const m = wk.date.slice(0, 7);
    if ((i === 0 || m !== weeks[i - 1].date.slice(0, 7)) && (labels.length === 0 || i - labels[labels.length - 1] >= minGap)) labels.push(i);
  });
  const amPath = am.map((v, i) => (v == null ? "" : `${i && am[i - 1] != null ? "L" : "M"}${x(i).toFixed(1)},${y(v).toFixed(1)}`)).join(" ");
  if (!s || n < 2) return <Empty><T>{"No positioning data for this market."}</T></Empty>;

  return (
    <>
      <p className="pl-fund-sum">
        <T>{`Hedge funds are net ${s.net >= 0 ? "long" : "short"} ${Math.abs(s.net).toLocaleString("en-US")} contracts${s.change != null ? ` (${signed(s.change)} on the week)` : ""}${s.index != null ? `, ${Math.round(s.index)} out of 100 in their one-year range.` : "."}`}</T>{" "}
        {s.extreme === "long" && <T>{"That's near their most bullish of the year: a crowded trade, so the risk of a pullback is building."}</T>}
        {s.extreme === "short" && <T>{"That's near their most bearish of the year: a crowded trade, so the risk of a rebound is building."}</T>}
      </p>
      <div ref={ref} className="pl-chart" style={{ height }}>
        {size.width > 0 && (
          <svg width={size.width} height={height} role="img" aria-label={__t("Net positions over the past year")}>
            {ticks.map((t) => (
              <g key={t}>
                <line x1={padL} x2={padL + w} y1={y(t)} y2={y(t)} className={t === 0 ? "pl-axis-zero" : "pl-gridline"} />
                <text x={padL - 8} y={y(t)} dy="0.32em" textAnchor="end" className="pl-tick">{kfmt(t)}</text>
              </g>
            ))}
            {weeks.map((wk, i) => (labels.includes(i) ? <text key={wk.date} x={x(i)} y={height - 6} textAnchor="middle" className="pl-tick">{new Date(`${wk.date}T12:00:00Z`).toLocaleDateString("en-US", { month: "short" })}</text> : null))}
            {nets.map((v, i) => (
              <rect key={weeks[i].date} x={x(i) - slot * 0.36} width={Math.max(1, slot * 0.72)} y={Math.min(y(v), y(0))} height={Math.max(1, Math.abs(y(v) - y(0)))} rx="2"
                fill={v >= 0 ? "#4ade80" : "#fb7185"} opacity={hover == null || hover === i ? 0.88 : 0.4} />
            ))}
            {amVals.length > 1 && <path d={amPath} fill="none" stroke="#60a5fa" strokeWidth="2" strokeLinejoin="round" />}
            {hover != null && <line x1={x(hover)} x2={x(hover)} y1={padT} y2={padT + h} className="pl-crosshair" />}
            <rect x={padL} y={padT} width={w} height={h} fill="transparent"
              onPointerMove={(e) => {
                const r = e.currentTarget.getBoundingClientRect();
                setHover(Math.max(0, Math.min(n - 1, Math.floor(((e.clientX - r.left) / (w || 1)) * n))));
              }}
              onPointerLeave={() => setHover(null)} />
          </svg>
        )}
        {hover != null && (
          <div className="pl-tooltip" style={{ left: Math.min(x(hover) + 12, size.width - 170), top: 8 }}>
            <div className="pl-tooltip-date">{fmtDate(weeks[hover].date)}</div>
            <div className="pl-tooltip-row"><T>{"Hedge funds"}</T>{" "}<b>{signed(nets[hover])}</b></div>
            {am[hover] != null && <div className="pl-tooltip-row"><T>{"Asset managers"}</T>{" "}<b>{signed(am[hover]!)}</b></div>}
          </div>
        )}
      </div>
      <div className="pl-fund-legend">
        <span><i className="is-bar" /> <T>{"Hedge funds (net)"}</T></span>
        {amVals.length > 1 && <span><i className="is-line" /> <T>{"Asset managers (net)"}</T></span>}
      </div>
    </>
  );
}
