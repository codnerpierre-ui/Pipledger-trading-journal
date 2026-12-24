"use client";

// Linking a broker: cTrader now (Fusion Markets, IC Markets, Pepperstone…), MetaTrader later.
// The chart shows the broker's own candles, and with trading allowed, orders go to the account.

import { useEffect, useState } from "react";
import { T, useT } from "./prefs";
import { Portal } from "./portal";
import { askConfirm } from "@/lib/popups";

export interface BrokerAccount { id: number; live: boolean; login: number | null; broker: string }
export interface BrokerStatus {
  configured: boolean;
  connected: boolean;
  accounts: BrokerAccount[];
  accountId: string | null;
  useForChart: boolean;
  label: string | null;
  markets: number;
  canTrade: boolean;
}

/** The trader's broker link, kept fresh across the page (the dialog announces changes). */
export function useBroker() {
  return useBrokerState().status;
}

/** The trader's broker link, and whether the first check has finished (even if it failed). */
export function useBrokerState() {
  const [status, setStatus] = useState<BrokerStatus | null>(null);
  const [loaded, setLoaded] = useState(false);
  useEffect(() => {
    let alive = true;
    const load = () => fetch("/api/broker", { cache: "no-store" }).then((r) => (r.ok ? r.json() : null)).then((j) => alive && j && setStatus(j)).catch(() => {}).finally(() => alive && setLoaded(true));
    load();
    window.addEventListener("pl-broker", load);
    return () => { alive = false; window.removeEventListener("pl-broker", load); };
  }, []);
  return { status, loaded };
}

const accLabel = (a: BrokerAccount) => `${a.broker || "cTrader"}${a.login ? ` · ${a.login}` : ""}`;

export function BrokerDialog({ onClose }: { onClose: () => void }) {
  const tr = useT();
  const [s, setS] = useState<BrokerStatus | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  useEffect(() => {
    fetch("/api/broker", { cache: "no-store" }).then((r) => (r.ok ? r.json() : null)).then((j) => j && setS(j)).catch(() => setErr("Couldn't load your broker link."));
  }, []);
  const post = async (body: Record<string, unknown>) => {
    setBusy(true);
    setErr(null);
    try {
      const r = await fetch("/api/broker", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(j.error ?? "Something went wrong. Try again.");
      setS(j);
      window.dispatchEvent(new Event("pl-broker"));
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setBusy(false);
    }
  };
  const next = typeof window !== "undefined" ? window.location.pathname + window.location.search : "/chart";

  return (
    <Portal>
      <div className="pl-bk-back" onClick={onClose}>
        <div className="pl-bk" role="dialog" aria-label={tr("Connect a broker")} onClick={(e) => e.stopPropagation()}>
          <header>
            <b><T>{"Broker connection"}</T></b>
            <button type="button" className="pl-pt-x" onClick={onClose} aria-label={tr("Close")}>✕</button>
          </header>
          <p className="pl-bk-intro"><T>{"Link your broker to see its own prices on the PipLedger chart: the same candles as your trading platform."}</T></p>

          <section className={`pl-bk-card ${s?.connected ? "is-on" : ""}`}>
            <div className="pl-bk-head">
              <span className="pl-bk-logo is-ct" aria-hidden>cT</span>
              <span><b>cTrader</b><small><T>{"Fusion Markets, IC Markets, Pepperstone and other cTrader brokers"}</T></small></span>
              {s?.connected ? <em className="is-on"><T>{"Connected"}</T></em> : null}
            </div>
            {!s ? <p className="pl-bk-note"><T>{"Loading…"}</T></p>
              : !s.configured ? <p className="pl-bk-note"><T>{"cTrader is being set up for PipLedger. It will be available here soon."}</T></p>
              : !s.connected ? (
                <>
                  <p className="pl-bk-note"><T>{"You'll sign in on cTrader and allow PipLedger to read your accounts and prices (view only: it can't trade or move money)."}</T></p>
                  <a className="pl-bk-go" href={`/api/broker/ctrader/connect?next=${encodeURIComponent(next)}`}><T>{"Connect cTrader"}</T></a>
                </>
              ) : (
                <div className="pl-bk-body">
                  <label className="pl-pt-field"><span><T>{"Account for prices and trading"}</T></span>
                    <select value={s.accountId ?? ""} disabled={busy} onChange={(e) => post({ action: "select", accountId: e.target.value })}>
                      {s.accounts.map((a) => <option key={a.id} value={String(a.id)}>{accLabel(a)} · {tr(a.live ? "Live account" : "Demo account")}</option>)}
                    </select>
                  </label>
                  <label className="pl-bk-row">
                    <span><T>{"Use my broker's prices on the chart"}</T><small>{s.markets} <T>{"markets available"}</T></small></span>
                    <span className="pl-tvc-switch"><input type="checkbox" role="switch" checked={s.useForChart} disabled={busy} onChange={(e) => post({ action: "use", on: e.target.checked })} aria-label={tr("Use my broker's prices on the chart")} /><i /></span>
                  </label>
                  <div className={`pl-bk-trade ${s.canTrade ? "is-on" : ""}`}>
                    <span>
                      <b><T>{s.canTrade ? "Trading allowed" : "View only"}</T></b>
                      <small><T>{s.canTrade ? "PipLedger can send orders to this account. Each order asks you to confirm first." : "PipLedger reads your balance, positions and prices, but can't trade."}</T></small>
                    </span>
                    {!s.canTrade && (
                      <a className="pl-btn pl-btn-primary" href={`/api/broker/ctrader/connect?scope=trading&next=${encodeURIComponent(next)}`}
                        onClick={(e) => {
                          e.preventDefault();
                          const href = e.currentTarget.href;
                          void askConfirm(tr("Allow PipLedger to place and close trades on your cTrader account? You'll confirm it on cTrader, and every order still asks you first."), { ok: "Allow trading" }).then((ok) => { if (ok) window.location.assign(href); });
                        }}>
                        <T>{"Allow trading"}</T>
                      </a>
                    )}
                  </div>
                  <div className="pl-bk-act">
                    <a className="pl-btn" href={`/api/broker/ctrader/connect?${s.canTrade ? "scope=trading&" : ""}next=${encodeURIComponent(next)}`}><T>{"Reconnect"}</T></a>
                    <button type="button" className="pl-btn" disabled={busy} onClick={() => { void askConfirm(tr("Disconnect cTrader? The chart goes back to the public price feed."), { ok: "Disconnect", danger: true }).then((ok) => { if (ok) void post({ action: "disconnect" }); }); }}><T>{"Disconnect"}</T></button>
                  </div>
                </div>
              )}
          </section>

          {[["MetaTrader 5", "M5"], ["MetaTrader 4", "M4"]].map(([name, short]) => (
            <section key={name} className="pl-bk-card is-soon">
              <div className="pl-bk-head">
                <span className="pl-bk-logo" aria-hidden>{short}</span>
                <span><b>{name}</b><small><T>{"Coming soon"}</T></small></span>
              </div>
            </section>
          ))}
          {err && <p className="pl-pt-msg is-bad"><T>{err}</T></p>}
          <p className="pl-bk-foot"><T>{"Your broker account appears in the Trade panel's account menu. PipLedger never moves money in or out of it."}</T></p>
        </div>
      </div>
    </Portal>
  );
}
