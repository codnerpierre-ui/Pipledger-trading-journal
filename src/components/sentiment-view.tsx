"use client";

import { useMemo, useState } from "react";
import { byExtremity, contrarian, crowd, type SentimentRow } from "@/lib/sentiment";
import { Card, Empty, Segmented } from "./dashboard/ui";
import "./dashboard/dashboard.css";

const MAJOR_SET = new Set(["EURUSD", "GBPUSD", "USDJPY", "AUDUSD", "NZDUSD", "USDCAD", "USDCHF", "XAUUSD"]);
const VIEWS = ["Majors & gold", "My currencies", "All"] as const;
const SORTS = ["Most crowded", "A–Z"] as const;

const fmtSym = (s: string) => (s.length === 6 ? `${s.slice(0, 3)}/${s.slice(3)}` : s);
const fmtNum = (v: number | null) => (v == null ? "–" : v.toLocaleString("en-US"));
const fmtPrice = (v: number | null) => (v == null ? "–" : v >= 100 ? v.toFixed(2) : v.toFixed(4));

export function SentimentView({ rows, favorites, fetchedAt }: { rows: SentimentRow[]; favorites: string[]; fetchedAt: string }) {
  const [view, setView] = useState<(typeof VIEWS)[number]>("Majors & gold");
  const [sort, setSort] = useState<(typeof SORTS)[number]>("Most crowded");
  const shown = useMemo(() => {
    const list = rows.filter((r) =>
      view === "All" ? true : view === "Majors & gold" ? MAJOR_SET.has(r.symbol) : favorites.some((c) => r.symbol.includes(c)),
    );
    return [...list].sort(sort === "A–Z" ? (a, b) => a.symbol.localeCompare(b.symbol) : byExtremity);
  }, [rows, view, sort, favorites]);
  const extremeLong = [...rows].sort((a, b) => b.longPct - a.longPct).slice(0, 3);
  const extremeShort = [...rows].sort((a, b) => a.longPct - b.longPct).slice(0, 3);

  return (
    <>
      <div className="pl-grid pl-grid-3 pl-sent-top">
        <Card title="Retail most long" info="Symbols where the biggest share of retail traders are buying. Contrarians lean bearish here." glow="down">
          <ul className="pl-sent-mini">
            {extremeLong.map((r) => <li key={r.symbol}><b>{fmtSym(r.symbol)}</b><span className="pl-up">{Math.round(r.longPct)}% long</span></li>)}
          </ul>
        </Card>
        <Card title="Retail most short" info="Symbols where the biggest share of retail traders are selling. Contrarians lean bullish here." glow="up">
          <ul className="pl-sent-mini">
            {extremeShort.map((r) => <li key={r.symbol}><b>{fmtSym(r.symbol)}</b><span className="pl-down">{Math.round(r.shortPct)}% short</span></li>)}
          </ul>
        </Card>
        <Card title="How to read it">
          <p className="pl-sent-help">
            Most retail traders lose money, so when 60%+ of them sit on one side, price often moves the other way.
            Use it as a filter: prefer longs when the crowd is short and shorts when the crowd is long. Never trade on it alone.
          </p>
        </Card>
      </div>

      <Card
        title="Retail positioning"
        info="Share of Myfxbook community traders long vs short on each symbol, with their average entry prices."
        right={
          <div className="pl-toggles">
            <Segmented label="Symbols" options={VIEWS} value={view} onChange={setView} />
            <Segmented label="Sort" options={SORTS} value={sort} onChange={setSort} />
          </div>
        }
      >
        {shown.length === 0 ? (
          <Empty>No symbols in this view. Set the currencies you trade in Settings.</Empty>
        ) : (
          <ul className="pl-sent-list">
            {shown.map((r) => {
              const c = contrarian(r);
              const level = crowd(r);
              return (
                <li key={r.symbol} className={`is-${level}`}>
                  <div className="pl-sent-row">
                    <b className="pl-sent-sym">{fmtSym(r.symbol)}</b>
                    <div className="pl-sent-bar" role="img" aria-label={`${Math.round(r.longPct)}% long, ${Math.round(r.shortPct)}% short`}>
                      <span className="is-long" style={{ width: `${r.longPct}%` }}>{r.longPct >= 12 && `${Math.round(r.longPct)}%`}</span>
                      <span className="is-short" style={{ width: `${r.shortPct}%` }}>{r.shortPct >= 12 && `${Math.round(r.shortPct)}%`}</span>
                    </div>
                    <span className={`pl-pill ${c.bias === "bullish" ? "pl-up" : c.bias === "bearish" ? "pl-down" : "pl-flat"}`}>
                      {c.bias === "neutral" ? "Neutral" : c.bias === "bullish" ? "Contrarian ▲" : "Contrarian ▼"}
                    </span>
                  </div>
                  <div className="pl-sent-meta">
                    <span>{c.label}</span>
                    <span>Long {fmtNum(r.longPositions)} pos · avg {fmtPrice(r.avgLongPrice)}</span>
                    <span>Short {fmtNum(r.shortPositions)} pos · avg {fmtPrice(r.avgShortPrice)}</span>
                  </div>
                </li>
              );
            })}
          </ul>
        )}
        <p className="pl-news-foot">
          Data: Myfxbook Community Outlook, updated {new Date(fetchedAt).toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" })}. Retail positioning reflects Myfxbook users only and is not investment advice.
        </p>
      </Card>
    </>
  );
}
