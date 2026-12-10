"use client";

import { useEffect, useMemo, useState } from "react";
import { crowdHint, pairLong, type CotRow } from "@/lib/cot";
import { CURRENCY_FLAGS, type Ccy } from "@/lib/market";
import { Card, Empty, Segmented } from "./dashboard/ui";
import "./dashboard/dashboard.css";
import { T, useT } from "./prefs";

type Load = { state: "loading" } | { state: "error" } | { state: "ready"; rows: CotRow[] };
const WHO = ["Small traders", "Speculators"] as const;
type Who = (typeof WHO)[number];

const fmtDate = (d: string) => new Date(`${d}T12:00:00Z`).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });
const flag = (k: string) => (k === "XAU" ? "🥇" : CURRENCY_FLAGS[k as Ccy] ?? "");

/** 12-week line of the long share, 50% dashed. */
function Spark({ values }: { values: number[] }) {
  const w = 96;
  const h = 26;
  if (values.length < 2) return null;
  const lo = Math.min(30, ...values);
  const hi = Math.max(70, ...values);
  const x = (i: number) => (i / (values.length - 1)) * w;
  const y = (v: number) => h - ((v - lo) / (hi - lo)) * h;
  const last = values[values.length - 1];
  return (
    <svg width={w} height={h} className="pl-cot-spark" aria-hidden>
      <line x1={0} x2={w} y1={y(50)} y2={y(50)} className="pl-cot-mid" />
      <path d={values.map((v, i) => `${i ? "L" : "M"}${x(i).toFixed(1)},${y(v).toFixed(1)}`).join(" ")} fill="none" stroke={last >= 50 ? "#4ade80" : "#fb7185"} strokeWidth="1.6" />
      <circle cx={x(values.length - 1)} cy={y(last)} r="2.4" fill={last >= 50 ? "#4ade80" : "#fb7185"} />
    </svg>
  );
}

/**
 * Weekly positioning from the CFTC Commitments of Traders report. Small traders
 * (non-reportable positions) are the closest public measure of retail.
 */
export function CotSentiment({ favorites }: { favorites: string[] }) {
  const __t = useT();
  const [load, setLoad] = useState<Load>({ state: "loading" });
  const [who, setWho] = useState<Who>("Small traders");
  useEffect(() => {
    let alive = true;
    fetch("/api/sentiment/cot")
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

  const rows = useMemo(() => (load.state === "ready" ? load.rows : []), [load]);
  const key = who === "Small traders" ? "small" : "spec";
  const latestDate = rows[0]?.weeks[rows[0].weeks.length - 1]?.date;
  const crowded = rows
    .map((r) => ({ r, h: crowdHint(r) }))
    .filter((x) => x.h && x.r.key !== "USD")
    .sort((a, b) => (b.h?.pct ?? 0) - (a.h?.pct ?? 0));

  if (load.state === "loading") return <div className="pl-card pl-shimmer" style={{ height: 420 }} />;
  if (load.state === "error" || rows.length === 0) return <div className="pl-tip is-warn"><T>{"Positioning data is unavailable right now. Try again later."}</T></div>;

  return (
    <>
      <div className="pl-grid pl-grid-3 pl-sent-top">
        <Card title={__t("Crowd most long")} info={__t("Pairs where small traders are most heavily long. Contrarians lean bearish here.")} glow="down">
          <ul className="pl-sent-mini">
            {crowded.filter((x) => x.h?.side === "long").slice(0, 3).map(({ r, h }) => (
              <li key={r.key}><b>{r.pair}</b><span className="pl-up">{Math.round(h!.pct)}<T>{"% long"}</T></span></li>
            ))}
            {crowded.every((x) => x.h?.side !== "long") && <li><span className="pl-flat"><T>{"No crowded longs"}</T></span></li>}
          </ul>
        </Card>
        <Card title={__t("Crowd most short")} info={__t("Pairs where small traders are most heavily short. Contrarians lean bullish here.")} glow="up">
          <ul className="pl-sent-mini">
            {crowded.filter((x) => x.h?.side === "short").slice(0, 3).map(({ r, h }) => (
              <li key={r.key}><b>{r.pair}</b><span className="pl-down">{Math.round(h!.pct)}<T>{"% short"}</T></span></li>
            ))}
            {crowded.every((x) => x.h?.side !== "short") && <li><span className="pl-flat"><T>{"No crowded shorts"}</T></span></li>}
          </ul>
        </Card>
        <Card title={__t("How to read it")}>
          <p className="pl-sent-help">
            <T>{"Small traders are the CFTC's non-reportable positions, the closest public view of retail. Most of them lose, so 60%+ on one side is a contrarian clue. Speculators (funds) are the opposite: they tend to ride trends. Weekly data, so use it for bias, not timing."}</T>
          </p>
        </Card>
      </div>

      <Card
        title={__t("Positioning by pair")}
        info={__t("Share of positions long vs short on each pair, from CME currency futures in the CFTC Commitments of Traders report. Yen, Canadian dollar and franc futures are flipped to USD/JPY, USD/CAD and USD/CHF. The line shows the last 12 weeks.")}
        right={<Segmented label={__t("Who")} options={WHO} value={who} onChange={setWho} />}
      >
        {rows.length === 0 ? (
          <Empty><T>{"No data."}</T></Empty>
        ) : (
          <ul className="pl-sent-list">
            {rows.map((r) => {
              const weeks = r.weeks;
              const now = weeks[weeks.length - 1];
              const prev = weeks[weeks.length - 2];
              const long = pairLong(r, now, key);
              const change = prev ? long - pairLong(r, prev, key) : null;
              const h = who === "Small traders" ? crowdHint(r) : null;
              const fav = favorites.includes(r.key);
              return (
                <li key={r.key} className={`${h ? `is-extreme-${h.side}` : ""} ${fav ? "is-fav" : ""}`}>
                  <div className="pl-sent-row pl-cot-row">
                    <b className="pl-sent-sym"><span aria-hidden>{flag(r.key)}</span> {r.pair}</b>
                    <div className="pl-sent-bar" role="img" aria-label={__t(`${Math.round(long)}% long, ${Math.round(100 - long)}% short`)}>
                      <span className="is-long" style={{ width: `${long}%` }}>{long >= 12 && `${Math.round(long)}%`}</span>
                      <span className="is-short" style={{ width: `${100 - long}%` }}>{100 - long >= 12 && `${Math.round(100 - long)}%`}</span>
                    </div>
                    <Spark values={weeks.map((w) => pairLong(r, w, key))} />
                    <span className={`pl-pill ${h ? (h.bias === "bullish" ? "pl-up" : "pl-down") : "pl-flat"}`}>
                      {h ? (h.bias === "bullish" ? <T>{"Contrarian ▲"}</T> : <T>{"Contrarian ▼"}</T>) : who === "Speculators" ? (long >= 50 ? <T>{"Funds long"}</T> : <T>{"Funds short"}</T>) : <T>{"Balanced"}</T>}
                    </span>
                  </div>
                  <div className="pl-sent-meta">
                    <span>
                      {who === "Small traders" ? <T>{"Small traders"}</T> : <T>{"Speculators"}</T>} {Math.round(long)}<T>{"% long"}</T>
                      {change != null && <T>{` · ${change >= 0 ? "+" : ""}${change.toFixed(1)} pts vs last week`}</T>}
                    </span>
                    <span>{<T>{r.name}</T>} <T>{"futures"}</T></span>
                    <span><T>{"Open interest"}</T>{" "}{Math.round(now.openInterest).toLocaleString("en-US")}</span>
                  </div>
                </li>
              );
            })}
          </ul>
        )}
        <p className="pl-news-foot">
          <T>{"Data:"}</T>{" "}<a href="https://www.cftc.gov/MarketReports/CommitmentsofTraders/index.htm" target="_blank" rel="noopener noreferrer"><T>{"CFTC Commitments of Traders"}</T></a> <T>{"(legacy, futures only), positions as of"}</T>{" "}{latestDate ? fmtDate(latestDate) : "–"}<T>{", published the following Friday. Not investment advice."}</T>
        </p>
      </Card>
    </>
  );
}
