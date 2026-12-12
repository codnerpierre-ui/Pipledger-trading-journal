"use client";

import { useEffect, useMemo, useState } from "react";
import { smartBias, type Bias, type PairScan, type TfState, type TrendState } from "@/lib/momentum";
import { Card, Empty, Segmented } from "./dashboard/ui";
import { T, useT } from "./prefs";

type Load = { state: "loading" } | { state: "error" } | { state: "ready"; pairs: PairScan[]; at: string };

const STATE_LABEL: Record<TrendState, string> = { "strong-bull": "Strong bull", bull: "Bull", range: "Range", bear: "Bear", "strong-bear": "Strong bear" };
const BIAS_LABEL: Record<Bias, string> = { "strong-long": "Strong long", long: "Long", neutral: "Neutral", short: "Short", "strong-short": "Strong short" };
const SHOW = ["All", "Long", "Short"] as const;
type Show = (typeof SHOW)[number];

const tone = (s: TrendState | Bias) => (s.includes("bull") || s.includes("long") ? "up" : s.includes("bear") || s.includes("short") ? "down" : "flat");
const label = (id: string) => `${id.slice(0, 3)}/${id.slice(3)}`;
const digits = (id: string) => (id.endsWith("JPY") ? 3 : 5);

function StateChip({ s }: { s: TfState | null }) {
  const __t = useT();
  if (!s) return <span className="pl-flat">–</span>;
  return (
    <span className={`pl-mom-chip is-${tone(s.state)} ${s.state.startsWith("strong") ? "is-strong" : ""}`} title={__t(`${STATE_LABEL[s.state]} · trend score ${Math.round(s.score * 100)} · RSI ${s.rsi ?? "–"}`)}>
      <b aria-hidden>{s.state === "strong-bull" ? "▲▲" : s.state === "bull" ? "▲" : s.state === "strong-bear" ? "▼▼" : s.state === "bear" ? "▼" : "◆"}</b>
      <span className="pl-mom-word">{<T>{STATE_LABEL[s.state]}</T>}</span>
    </span>
  );
}

/**
 * Momentum scanner for the 28 major pairs: H1, H4 and D1 trend state and a smart bias
 * (higher timeframes weigh more; hedge fund positioning adds a fifth when available).
 */
export function MomentumScanner({ cotIndex, focus }: { cotIndex: Partial<Record<string, number | null>>; focus: string }) {
  const __t = useT();
  const [load, setLoad] = useState<Load>({ state: "loading" });
  const [show, setShow] = useState<Show>("All");
  const [onlyFocus, setOnlyFocus] = useState(false);
  useEffect(() => {
    let alive = true;
    const get = () =>
      fetch("/api/macro/scanner")
        .then(async (r) => {
          const json = await r.json();
          if (!r.ok) throw new Error(json.error);
          if (alive) setLoad({ state: "ready", pairs: json.pairs, at: json.at });
        })
        .catch(() => alive && setLoad((l) => (l.state === "ready" ? l : { state: "error" })));
    get();
    const id = setInterval(get, 10 * 60_000);
    return () => {
      alive = false;
      clearInterval(id);
    };
  }, []);

  const rows = useMemo(() => {
    if (load.state !== "ready") return [];
    return load.pairs
      .map((p) => ({ p, b: smartBias(p, cotIndex) }))
      .filter(({ p }) => !onlyFocus || p.id.includes(focus))
      .filter(({ b }) => show === "All" || (show === "Long" ? b.score >= 20 : b.score <= -20))
      .sort((a, b) => Math.abs(b.b.score) - Math.abs(a.b.score));
  }, [load, cotIndex, show, onlyFocus, focus]);

  const info = __t(
    "Trend state of each pair from EMA 20/50, price vs EMA 50, the EMA's slope and RSI 14, on H1, H4 and D1. Smart bias weighs H4 most (40%), then D1 (35%) and H1 (25%); when COT data is in, hedge fund positioning in the two currencies counts for 20%. Refreshed every 10 minutes. A guide for direction, not a trade signal.",
  );
  if (load.state === "loading") return <div className="pl-card pl-shimmer" style={{ height: 360 }} />;
  if (load.state === "error") {
    return (
      <Card title={__t("Momentum scanner")} info={info}>
        <Empty><T>{"Prices are unavailable right now. Try again in a few minutes."}</T></Empty>
      </Card>
    );
  }

  return (
    <Card
      title={__t("Momentum scanner")}
      info={info}
      className="pl-funds-card"
      right={
        <div className="pl-mom-tools">
          <button type="button" className={`pl-chip-toggle ${onlyFocus ? "is-on" : ""}`} onClick={() => setOnlyFocus((v) => !v)}>{focus} <T>{"only"}</T></button>
          <Segmented label={__t("Show")} options={SHOW} value={show} onChange={setShow} />
        </div>
      }
    >
      {rows.length === 0 ? (
        <Empty><T>{"No pairs match."}</T></Empty>
      ) : (
        <div className="pl-table-wrap">
          <table className="pl-table pl-mom-table">
            <thead>
              <tr>
                <th><T>{"Pair"}</T></th>
                <th><T>{"Smart bias"}</T></th>
                <th><T>{"H1"}</T></th>
                <th><T>{"H4"}</T></th>
                <th className="pl-funds-opt2"><T>{"D1"}</T></th>
                <th className="pl-funds-opt"><T>{"Price"}</T></th>
                <th className="pl-funds-opt"><T>{"24h"}</T></th>
              </tr>
            </thead>
            <tbody>
              {rows.map(({ p, b }) => (
                <tr key={p.id}>
                  <td><b>{label(p.id)}</b></td>
                  <td>
                    <span className={`pl-pill pl-${tone(b.bias)} pl-mom-bias`} title={b.funds != null ? __t(`Hedge fund tilt ${b.funds > 0 ? "+" : ""}${Math.round(b.funds * 100)}`) : undefined}>
                      {<T>{BIAS_LABEL[b.bias]}</T>} <i>{b.score > 0 ? "+" : ""}{b.score}</i>
                    </span>
                  </td>
                  <td><StateChip s={p.h1} /></td>
                  <td><StateChip s={p.h4} /></td>
                  <td className="pl-funds-opt2"><StateChip s={p.d1} /></td>
                  <td className="pl-funds-opt">{p.price.toFixed(digits(p.id))}</td>
                  <td className={`pl-funds-opt ${p.change == null ? "" : p.change >= 0 ? "pl-up" : "pl-down"}`}>{p.change == null ? "–" : `${p.change >= 0 ? "+" : ""}${p.change.toFixed(2)}%`}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <p className="pl-news-foot">
        <T>{"Prices: Yahoo Finance hourly candles (H4 and D1 built from them), updated"}</T>{" "}{new Date(load.at).toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" })}.{" "}
        <T>{"Bias: + leans long, − leans short (−100 to +100). Not investment advice."}</T>
      </p>
    </Card>
  );
}
