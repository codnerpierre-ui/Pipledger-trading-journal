"use client";

// A side chart for the live chart's multi-chart layouts: its own market and timeframe, its own
// candles (refreshed like the main chart, the last bar moved by the latest 1-minute candle) and
// the drawings saved for its market.

import { useEffect, useRef, useState } from "react";
import { BT_INSTRUMENTS, BT_TIMEFRAMES, type BtTimeframe, type Candle } from "@/lib/backtest";
import type { Drawing } from "@/lib/drawings";
import type { ChartStyle } from "@/lib/indicators";
import { LIVE_TF, chartInstrument, keepLive, mergeTick } from "@/lib/live-chart";
import { MarketButton, MarketSearch, TimeframePicker } from "./chart-pickers";
import { ReplayChartTV } from "./replay-chart-tv";
import { ChartBoundary } from "./chart-boundary";
import { T, useT } from "./prefs";

export function MultiChartPane({ symbol, tf, onSymbol, onTf, onMain, brokerFeed, timeZone, extras, chartStyle, onChartStyle }: {
  chartStyle?: ChartStyle;
  onChartStyle?: (s: ChartStyle) => void;
  symbol: string;
  tf: BtTimeframe;
  onSymbol: (s: string) => void;
  onTf: (t: BtTimeframe) => void;
  /** Make this the main chart (swaps places with it). */
  onMain: () => void;
  brokerFeed: boolean;
  timeZone: string;
  extras: string[];
}) {
  const tr = useT();
  const inst = chartInstrument(symbol) ?? chartInstrument("EURUSD")!;
  const [candles, setCandles] = useState<Candle[]>([]);
  const [err, setErr] = useState<string | null>(null);
  const [searchOpen, setSearchOpen] = useState(false);
  const [drawings, setDrawings] = useState<Drawing[]>([]);
  const [drawingsFor, setDrawingsFor] = useState<string | null>(null);
  const savedJson = useRef("[]");
  const [feed, setFeed] = useState<string | null>(null);

  // Candles: load, then refresh (slower when the tab is hidden).
  useEffect(() => {
    let alive = true;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const spec = LIVE_TF[tf];
    const load = async () => {
      try {
        const q = `symbol=${symbol}&tf=${tf}`;
        let j: { candles?: Candle[]; error?: string; source?: string; fallback?: boolean } = {};
        if (brokerFeed) {
          const b = await fetch(`/api/broker/candles?${q}`, { cache: "no-store" });
          j = await b.json().catch(() => ({ fallback: true }));
          if (!b.ok) j = { fallback: true };
        }
        if (!brokerFeed || j.fallback || !j.candles?.length) {
          const r = await fetch(`/api/chart/candles?${q}`);
          j = await r.json().catch(() => ({}));
          if (!r.ok) throw new Error(j.error ?? "Prices are unavailable right now. Try again in a minute.");
          j.source = undefined;
        }
        if (!alive) return;
        setFeed(j.source ?? null);
        const got = Array.isArray(j.candles) ? j.candles : [];
        if (got.length) setCandles((prev) => keepLive(got, prev));
        setErr(null);
      } catch (e) {
        if (alive) setErr((e as Error).message);
      } finally {
        if (alive) timer = setTimeout(load, document.hidden ? spec.refreshMs * 4 : spec.refreshMs);
      }
    };
    load();
    return () => { alive = false; clearTimeout(timer); };
  }, [symbol, tf, brokerFeed]);

  // The last bar moves with the latest 1-minute candle between full refreshes.
  useEffect(() => {
    let alive = true;
    const step = tf === "W1" || tf === "MN" ? 0 : BT_TIMEFRAMES[tf].seconds;
    const id = setInterval(async () => {
      if (document.hidden) return;
      try {
        const r = await fetch(feed ? `/api/broker/candles?symbol=${symbol}&tf=M1&recent=1` : `/api/chart/candles?symbol=${symbol}&tf=M1&recent=1`, feed ? { cache: "no-store" } : undefined);
        if (!r.ok) return;
        const j = await r.json();
        const m = Array.isArray(j.candles) ? (j.candles as Candle[]) : [];
        if (alive && m.length) setCandles((cs) => mergeTick(cs, m[m.length - 1], step));
      } catch { /* the next refresh catches up */ }
    }, feed ? 8000 : 6000);
    return () => { alive = false; clearInterval(id); };
  }, [symbol, tf, feed]);

  // Drawings for this market: fetched when it changes, saved a moment after they change.
  useEffect(() => {
    if (drawingsFor === symbol) return;
    let alive = true;
    fetch(`/api/chart/drawings?symbol=${symbol}`)
      .then((r) => (r.ok ? r.json() : { drawings: [] }))
      .then((j) => {
        if (!alive) return;
        const ds = Array.isArray(j.drawings) ? j.drawings : [];
        savedJson.current = JSON.stringify(ds);
        setDrawings(ds);
        setDrawingsFor(symbol);
      })
      .catch(() => alive && (setDrawings([]), setDrawingsFor(symbol)));
    return () => { alive = false; };
  }, [symbol, drawingsFor]);
  useEffect(() => {
    if (drawingsFor !== symbol) return;
    const json = JSON.stringify(drawings);
    if (json === savedJson.current) return;
    const id = setTimeout(() => {
      fetch("/api/chart/drawings", { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ symbol, drawings }) })
        .then((r) => { if (r.ok) savedJson.current = json; })
        .catch(() => {});
    }, 1200);
    return () => clearTimeout(id);
  }, [drawings, drawingsFor, symbol]);

  const ci = candles.length - 1;
  return (
    <div className="pl-multi-pane">
      <div className="pl-multi-head">
        <MarketButton inst={inst} onClick={() => setSearchOpen(true)} />
        <TimeframePicker value={tf} onChange={(t) => { if (t !== tf) { setCandles([]); onTf(t); } }} />
        <span className="pl-multi-fill" />
        <button type="button" className="pl-multi-main" onClick={onMain} title={tr("Make this the main chart (trading, watchlist, replay)")} aria-label={tr("Make this the main chart (trading, watchlist, replay)")}>
          <svg viewBox="0 0 20 20" width="15" height="15" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden><path d="M4 7h10l-3-3M16 13H6l3 3" /></svg>
          <span><T>{"Main"}</T></span>
        </button>
      </div>
      <div className="pl-multi-body">
        {candles.length > 1 ? (
          <ChartBoundary fallback={<div className="pl-live-empty"><T>{"This chart couldn't be drawn."}</T></div>}>
            <ReplayChartTV
              key={`${symbol}:${tf}`}
              candles={candles} ci={ci} trades={[]} inst={inst} tf={tf} startT={0}
              drawings={drawingsFor === symbol ? drawings : []} setDrawings={setDrawings}
              fill timeZone={timeZone} countdown chartStyle={chartStyle} onChartStyle={onChartStyle}
            />
          </ChartBoundary>
        ) : err ? <div className="pl-live-empty"><T>{err}</T></div> : <div className="pl-shimmer" style={{ height: "100%", borderRadius: 12 }} />}
      </div>
      {searchOpen && <MarketSearch markets={BT_INSTRUMENTS} extras={extras} current={symbol} onPick={(s) => { if (s !== symbol) { setCandles([]); onSymbol(s); } }} onClose={() => setSearchOpen(false)} />}
    </div>
  );
}
