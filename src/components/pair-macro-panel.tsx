"use client";

import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { summarize, type FundRow } from "@/lib/cot-funds";
import type { MacroData } from "@/lib/macro";
import { SCAN_PAIRS, smartBias, type PairScan, type TrendState } from "@/lib/momentum";
import { pairLean, pairRows, type ChartEvent, type PairRow } from "@/lib/pair-macro";
import { CURRENCY_FLAGS, type Ccy } from "@/lib/market";
import { T } from "./prefs";

const ROW_LABEL: Record<PairRow["key"], string> = {
  rate: "Policy rate",
  cpi: "Inflation (CPI y/y)",
  real: "Real rate",
  unemployment: "Unemployment rate",
  gdp: "GDP growth q/q",
  cot: "Hedge funds (1-year range)",
};
const STATE: Record<TrendState, string> = { "strong-bull": "Strong bull", bull: "Bull", range: "Range", bear: "Bear", "strong-bear": "Strong bear" };
const flag = (c: string) => (c === "XAU" ? "🥇" : CURRENCY_FLAGS[c as Ccy] ?? "");

function cell(key: PairRow["key"], v: number | null): string {
  if (v == null) return "–";
  if (key === "cot") return String(Math.round(v));
  const s = key === "rate" ? v.toFixed(2) : v.toFixed(1);
  return `${(key === "real" || key === "gdp") && v > 0 ? "+" : ""}${s}%`;
}

async function getJson<T>(url: string): Promise<T | null> {
  try {
    const r = await fetch(url);
    return r.ok ? ((await r.json()) as T) : null;
  } catch {
    return null;
  }
}

/** Fundamentals for the pair on the chart: macro side by side, hedge funds, momentum and the next events. */
export function PairMacroPanel({ base, quote, events, premium, timeZone }: { base: string; quote: string; events: ChartEvent[]; premium: boolean; timeZone: string }) {
  const [macro, setMacro] = useState<MacroData | null>(null);
  const [funds, setFunds] = useState<FundRow[] | null>(null);
  const [scan, setScan] = useState<PairScan[] | null>(null);
  const [loaded, setLoaded] = useState(false);
  const pair = `${base}${quote}`;

  useEffect(() => {
    if (!premium) return;
    let alive = true;
    Promise.all([
      getJson<{ data: MacroData }>("/api/macro"),
      getJson<{ rows: FundRow[] }>("/api/macro/cot"),
      SCAN_PAIRS.includes(pair) ? getJson<{ pairs: PairScan[] }>("/api/macro/scanner") : Promise.resolve(null),
    ]).then(([m, f, s]) => {
      if (!alive) return;
      setMacro(m?.data ?? null);
      setFunds(f?.rows ?? null);
      setScan(s?.pairs ?? null);
      setLoaded(true);
    });
    return () => {
      alive = false;
    };
  }, [premium, pair]);

  const cot = useMemo(() => Object.fromEntries((funds ?? []).map((r) => [r.key, summarize(r)?.index ?? null])), [funds]);
  const rows = useMemo(() => pairRows(base, quote, macro, cot), [base, quote, macro, cot]);
  const lean = pairLean(rows);
  const ps = scan?.find((p) => p.id === pair) ?? null;
  const bias = ps ? smartBias(ps, cot) : null;
  const now = Math.floor(Date.now() / 1000);
  const upcoming = events.filter((e) => e.t > now - 3600).slice(0, 6);
  const recent = events.filter((e) => e.t <= now && e.actual != null).slice(-4).reverse();
  const label = `${base}/${quote}`;

  if (!premium) {
    return (
      <section className="pl-card pl-pm">
        <div className="pl-card-head"><div className="pl-card-title"><T>{`${label} fundamentals`}</T></div><span className="pl-pill pl-flat">Premium</span></div>
        <p className="pl-live-none">
          <T>{"See both currencies' rates, inflation, jobs and growth side by side, hedge fund positioning, the momentum scanner's bias and the next releases for this pair."}</T>{" "}
          <Link href="/pricing"><T>{"Upgrade to Premium"}</T></Link>
        </p>
      </section>
    );
  }

  return (
    <section className="pl-card pl-pm">
      <div className="pl-card-head">
        <div className="pl-card-title"><T>{`${label} fundamentals`}</T></div>
        {loaded && (lean.base + lean.quote > 0) && (
          <span className={`pl-pill ${lean.bias === "bullish" ? "pl-up" : lean.bias === "bearish" ? "pl-down" : "pl-flat"}`}>
            {lean.bias === "mixed" ? <T>{"Mixed"}</T> : <T>{`Leans ${lean.bias === "bullish" ? base : quote} (${Math.max(lean.base, lean.quote)} of ${lean.base + lean.quote})`}</T>}
          </span>
        )}
      </div>
      {!loaded ? (
        <div className="pl-shimmer" style={{ height: 220, borderRadius: 12 }} />
      ) : (
        <div className="pl-pm-grid">
          <div className="pl-table-wrap">
            <table className="pl-table pl-pm-table">
              <thead>
                <tr>
                  <th><T>{"Indicator"}</T></th>
                  <th>{flag(base)} {base}</th>
                  <th>{flag(quote)} {quote}</th>
                  <th><T>{"Favours"}</T></th>
                </tr>
              </thead>
              <tbody>
                {rows.filter((r) => r.base != null || r.quote != null).map((r) => (
                  <tr key={r.key}>
                    <td><T>{ROW_LABEL[r.key]}</T></td>
                    <td className={r.edge === "base" ? "pl-pm-win" : ""}>{cell(r.key, r.base)}</td>
                    <td className={r.edge === "quote" ? "pl-pm-win" : ""}>{cell(r.key, r.quote)}</td>
                    <td>{r.edge ? <span className={`pl-pill ${r.edge === "base" ? "pl-up" : "pl-down"}`}>{r.edge === "base" ? base : quote}</span> : <span className="pl-flat">–</span>}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            <p className="pl-news-foot">
              <T>{"Higher rates, real rates, growth and hedge fund positioning favour a currency; higher unemployment counts against it. Inflation cuts both ways, so it isn't scored. Green favours a rise in the pair, red a fall."}</T>
            </p>
          </div>

          <div className="pl-pm-side">
            {bias && ps && (
              <div className="pl-pm-box">
                <b><T>{"Momentum"}</T></b>
                <div className="pl-pm-mom">
                  <span className={`pl-pill ${bias.score >= 20 ? "pl-up" : bias.score <= -20 ? "pl-down" : "pl-flat"}`}><T>{"Smart bias"}</T> {bias.score > 0 ? "+" : ""}{bias.score}</span>
                  {(["h1", "h4", "d1"] as const).map((k) => ps[k] && (
                    <span key={k} className={`pl-mom-chip is-${ps[k]!.state.includes("bull") ? "up" : ps[k]!.state.includes("bear") ? "down" : "flat"}`}>{k.toUpperCase()} <T>{STATE[ps[k]!.state]}</T></span>
                  ))}
                </div>
              </div>
            )}
            <div className="pl-pm-box">
              <b><T>{"Next releases"}</T></b>
              {upcoming.length === 0 ? (
                <p className="pl-live-none"><T>{"No high or medium impact releases for this pair this week."}</T></p>
              ) : (
                <ul className="pl-pm-events">
                  {upcoming.map((e) => (
                    <li key={e.id}>
                      <span className={`pl-impact is-${e.impact}`} aria-hidden />
                      <div>
                        <b>{e.currency} · <T>{e.title}</T></b>
                        <em>
                          {new Date(e.t * 1000).toLocaleString(undefined, { weekday: "short", hour: "numeric", minute: "2-digit", timeZone })}
                          {e.forecast ? <T>{` · Fcst ${e.forecast}`}</T> : ""}{e.previous ? <T>{` · Prev ${e.previous}`}</T> : ""}
                        </em>
                      </div>
                    </li>
                  ))}
                </ul>
              )}
              {recent.length > 0 && (
                <>
                  <b className="pl-pm-sub"><T>{"Latest results"}</T></b>
                  <ul className="pl-pm-events">
                    {recent.map((e) => (
                      <li key={e.id}>
                        <span className={`pl-impact is-${e.impact}`} aria-hidden />
                        <div>
                          <b>{e.currency} · <T>{e.title}</T></b>
                          <em><T>{`Actual ${e.actual}`}</T>{e.forecast ? <T>{` · Fcst ${e.forecast}`}</T> : ""}{e.previous ? <T>{` · Prev ${e.previous}`}</T> : ""}</em>
                        </div>
                      </li>
                    ))}
                  </ul>
                </>
              )}
              <p className="pl-news-foot"><T>{"The releases are also marked on the chart: tap a badge for the figures."}</T></p>
            </div>
          </div>
        </div>
      )}
    </section>
  );
}
