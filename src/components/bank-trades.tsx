"use client";

import { useEffect, useMemo, useState } from "react";
import type { BankCall } from "@/lib/bank-calls";
import { Card, Empty, Segmented } from "./dashboard/ui";
import { T, useT } from "./prefs";

type Load = { state: "loading" } | { state: "error" } | { state: "ready"; calls: BankCall[] };
const KINDS = ["All", "Trades"] as const;
type Kind = (typeof KINDS)[number];

function ago(iso: string): string {
  const m = Math.max(0, Math.round((Date.now() - Date.parse(iso)) / 60_000));
  if (m < 60) return `${m}m`;
  const h = Math.round(m / 60);
  if (h < 48) return `${h}h`;
  return `${Math.round(h / 24)}d`;
}

/** What the big banks are calling on currencies, rates and gold, from the headline wires. */
export function BankTrades({ focus }: { focus: string }) {
  const __t = useT();
  const [load, setLoad] = useState<Load>({ state: "loading" });
  const [kind, setKind] = useState<Kind>("All");
  const [onlyFocus, setOnlyFocus] = useState(false);
  useEffect(() => {
    let alive = true;
    fetch("/api/macro/banks")
      .then(async (r) => {
        const json = await r.json();
        if (!r.ok) throw new Error(json.error);
        if (alive) setLoad({ state: "ready", calls: json.calls });
      })
      .catch(() => alive && setLoad({ state: "error" }));
    return () => {
      alive = false;
    };
  }, []);

  const calls = useMemo(
    () =>
      load.state === "ready"
        ? load.calls.filter((c) => (kind === "All" || c.side) && (!onlyFocus || c.currencies.includes(focus) || (c.pair ?? "").includes(focus))).slice(0, 25)
        : [],
    [load, kind, onlyFocus, focus],
  );
  const info = __t(
    "Bank views and trade ideas on currencies, rates and gold, picked out of the InvestingLive and FinancialJuice headline wires over the last 30 days. When a headline names a pair and a direction it shows as a trade. Headlines only: open the source for the full note. Not investment advice.",
  );

  return (
    <Card
      title={__t("Bank trades")}
      info={info}
      right={
        <div className="pl-mom-tools">
          <button type="button" className={`pl-chip-toggle ${onlyFocus ? "is-on" : ""}`} onClick={() => setOnlyFocus((v) => !v)}>{focus} <T>{"only"}</T></button>
          <Segmented label={__t("Show")} options={KINDS} value={kind} onChange={setKind} />
        </div>
      }
    >
      {load.state === "loading" ? (
        <div className="pl-news-skel pl-shimmer" style={{ height: 160 }} />
      ) : load.state === "error" ? (
        <Empty><T>{"Bank calls are unavailable right now."}</T></Empty>
      ) : calls.length === 0 ? (
        <Empty><T>{"No bank calls yet. New ones are collected from the headline wires every few minutes."}</T></Empty>
      ) : (
        <ul className="pl-bank-list">
          {calls.map((c) => (
            <li key={c.id}>
              <div className="pl-bank-top">
                <b className="pl-bank-name">{c.bank}</b>
                {c.side && c.pair && (
                  <span className={`pl-pill ${c.side === "long" ? "pl-up" : "pl-down"}`}>
                    {c.side === "long" ? <T>{"Long"}</T> : <T>{"Short"}</T>} {c.pair.slice(0, 3)}/{c.pair.slice(3)}
                  </span>
                )}
                {c.currencies.slice(0, 4).map((x) => <span key={x} className="pl-bank-ccy">{x}</span>)}
                <span className="pl-bank-time">{ago(c.date)}</span>
              </div>
              <a href={c.link} target="_blank" rel="noopener noreferrer" className="pl-bank-text">{c.text}</a>
              <span className="pl-bank-src">{c.source}</span>
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}
