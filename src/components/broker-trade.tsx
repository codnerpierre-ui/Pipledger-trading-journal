"use client";

// The trader's real broker account (cTrader) in the trade panel and on the chart: balance,
// equity, positions and orders, and real orders once trading is allowed. Shaped like the
// practice account (usePaper) so the panel and the chart work the same way with either.

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { PaperPos } from "@/lib/paper";
import type { PaperState } from "./paper-trade";

export interface BrokerTradeInfo {
  account: { id: number; live: boolean; label: string; currency: string; balance: number; equity: number; openPnl: number; leverage: number | null };
  canTrade: boolean;
  market: { listed: boolean; lotUnits: number | null; minLots: number | null; stepLots: number | null; maxLots: number | null };
  positions: PaperPos[];
}

export const BROKER_ACCOUNT = "broker";

/**
 * The broker account, refreshed while `enabled` (every few seconds while the panel is open).
 * `chartRate` (USD per unit of the chart's quote currency) is passed on for risk estimates.
 */
export function useBrokerTrade(symbol: string, enabled: boolean, fast: boolean, chartRate: number | null) {
  const [info, setInfo] = useState<BrokerTradeInfo | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const busyRef = useRef(false);
  const load = useCallback(async () => {
    if (busyRef.current) return; // an order is on its way: its answer brings the new state
    try {
      const r = await fetch(`/api/broker/trade?symbol=${encodeURIComponent(symbol)}`, { cache: "no-store" });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(j.error ?? "Your broker account is unavailable right now.");
      setInfo(j);
      setErr(null);
    } catch (e) {
      setErr((e as Error).message);
    }
  }, [symbol]);
  useEffect(() => {
    if (!enabled) return;
    let alive = true;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const tick = async () => {
      await load();
      if (alive) timer = setTimeout(tick, document.hidden ? 60_000 : fast ? 8_000 : 20_000);
    };
    void tick();
    return () => { alive = false; clearTimeout(timer); };
  }, [load, enabled, fast]);

  /** Run an action on the broker account; returns an error message or null. */
  const act = useCallback(async (body: Record<string, unknown>): Promise<string | null> => {
    setBusy(true);
    busyRef.current = true;
    try {
      const r = await fetch("/api/broker/trade", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ symbol, ...body }) });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) return j.error ?? "Something went wrong. Check your positions in cTrader before trying again.";
      if (j?.account) setInfo(j);
      return null;
    } catch {
      return "The connection dropped. Check your positions in cTrader before trying again.";
    } finally {
      busyRef.current = false;
      setBusy(false);
      // The state from cTrader can lag a moment behind a fill.
      setTimeout(() => void load(), 1500);
    }
  }, [symbol, load]);

  const data = useMemo<PaperState | null>(() => {
    if (!info) return null;
    const a = info.account;
    return {
      accounts: [{ id: BROKER_ACCOUNT, name: a.label, startBalance: a.balance, balance: a.balance }],
      account: BROKER_ACCOUNT,
      positions: info.positions,
      history: [],
      prices: {},
      rates: {},
      summary: { balance: a.balance, equity: a.equity, open: a.openPnl, today: 0 },
      chartRate,
    };
  }, [info, chartRate]);

  const switchAccount = useCallback(() => {}, []);
  return { data, err, busy, act, switchAccount, reload: load, info };
}

export type BrokerTrade = ReturnType<typeof useBrokerTrade>;
