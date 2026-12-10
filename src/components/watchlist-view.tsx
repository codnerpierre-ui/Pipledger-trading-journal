"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { BT_INSTRUMENTS } from "@/lib/backtest";
import { chartInstrument } from "@/lib/live-chart";
import { MAX_WATCHLIST, type WatchQuote } from "@/lib/alerts";
import { disablePush, enablePush, pushState, type PushState } from "@/lib/push-client";
import { T, useT, useTimeZone } from "./prefs";

export interface AlertRow {
  id: string;
  symbol: string;
  price: number;
  direction: string;
  note: string | null;
  createdAt: string;
  triggeredAt: string | null;
  triggeredPrice: number | null;
  seenAt: string | null;
}

const GROUPS = [...new Set(BT_INSTRUMENTS.map((i) => i.group))];
const REFRESH_MS = 15_000;

function Spark({ values, up }: { values: number[]; up: boolean }) {
  if (values.length < 2) return <svg className="pl-wl-spark" aria-hidden />;
  const lo = Math.min(...values);
  const hi = Math.max(...values);
  const d = values.map((v, i) => `${i ? "L" : "M"}${((i / (values.length - 1)) * 100).toFixed(1)},${(28 - ((v - lo) / (hi - lo || 1)) * 26).toFixed(1)}`).join("");
  return (
    <svg className={`pl-wl-spark ${up ? "is-up" : "is-down"}`} viewBox="0 0 100 30" preserveAspectRatio="none" aria-hidden>
      <path d={d} fill="none" strokeWidth="1.6" vectorEffect="non-scaling-stroke" />
    </svg>
  );
}

export function WatchlistView({ initialSymbols, initialWaiting, initialFired }: {
  initialSymbols: string[];
  initialWaiting: AlertRow[];
  initialFired: AlertRow[];
}) {
  const tr = useT();
  const tz = useTimeZone();
  const [symbols, setSymbols] = useState(initialSymbols);
  const [quotes, setQuotes] = useState<Record<string, WatchQuote>>({});
  const [waiting, setWaiting] = useState(initialWaiting);
  const [fired, setFired] = useState(initialFired);
  const [adding, setAdding] = useState("");
  const [form, setForm] = useState<{ symbol: string; price: string; note: string } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [push, setPush] = useState<PushState | "loading">("loading");

  useEffect(() => { pushState().then(setPush).catch(() => setPush("unsupported")); }, []);

  // Prices refresh while the page is open.
  const key = symbols.join(",");
  useEffect(() => {
    let alive = true;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const load = async () => {
      try {
        const r = await fetch(`/api/watchlist/quotes?symbols=${key}`);
        if (r.ok) { const j = await r.json(); if (alive) setQuotes((q) => ({ ...q, ...j.quotes })); }
      } catch {}
      if (alive) timer = setTimeout(load, document.hidden ? REFRESH_MS * 4 : REFRESH_MS);
    };
    if (key) load();
    return () => { alive = false; clearTimeout(timer); };
  }, [key]);

  // Alerts that fire while you're here move to the history.
  const refreshAlerts = useCallback(async () => {
    try {
      const r = await fetch("/api/alerts", { cache: "no-store" });
      if (r.ok) { const j = await r.json(); setWaiting(j.waiting); setFired(j.fired); }
    } catch {}
  }, []);
  useEffect(() => {
    const id = setInterval(refreshAlerts, 60_000);
    return () => clearInterval(id);
  }, [refreshAlerts]);

  const saveSymbols = (next: string[]) => {
    setSymbols(next);
    fetch("/api/watchlist", { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ symbols: next }) }).catch(() => {});
  };
  const add = (s: string) => {
    const inst = chartInstrument(s);
    setAdding("");
    if (!inst || symbols.includes(inst.id) || symbols.length >= MAX_WATCHLIST) return;
    saveSymbols([...symbols, inst.id]);
  };
  const move = (s: string, d: -1 | 1) => {
    const i = symbols.indexOf(s);
    const j = i + d;
    if (j < 0 || j >= symbols.length) return;
    const next = [...symbols];
    [next[i], next[j]] = [next[j], next[i]];
    saveSymbols(next);
  };

  const openForm = (s: string) => {
    const inst = chartInstrument(s)!;
    const q = quotes[s];
    setError(null);
    setForm({ symbol: s, price: q ? q.price.toFixed(inst.digits) : "", note: "" });
  };
  const createAlert = async () => {
    if (!form) return;
    setBusy(true);
    setError(null);
    try {
      const r = await fetch("/api/alerts", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ symbol: form.symbol, price: Number(form.price), note: form.note }) });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(j.error ?? "Something went wrong. Try again.");
      setWaiting((w) => [{ ...j.alert, createdAt: j.alert.createdAt, triggeredAt: null, seenAt: null }, ...w]);
      setForm(null);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };
  const removeAlert = (id: string) => {
    setWaiting((w) => w.filter((a) => a.id !== id));
    setFired((f) => f.filter((a) => a.id !== id));
    fetch(`/api/alerts/${id}`, { method: "DELETE" }).catch(() => {});
  };

  const togglePush = async () => {
    try {
      setPush("loading");
      setPush(push === "on" ? await disablePush() : await enablePush());
    } catch (e) {
      setError((e as Error).message);
      setPush(await pushState().catch(() => "unsupported" as const));
    }
  };

  const fmt = (s: string, v: number) => v.toFixed(chartInstrument(s)?.digits ?? 5);
  const when = (iso: string) => new Date(iso).toLocaleString("en-GB", { timeZone: tz, day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });

  return (
    <div className="pl-wl">
      <section className={`pl-card pl-wl-push is-${push}`}>
        <div>
          <b><T>{"Notifications on this device"}</T></b>
          <p>
            {push === "on" ? <T>{"On. Alerts reach this device even when PipLedger is closed."}</T>
              : push === "install" ? <T>{"On iPhone and iPad: tap Share → Add to Home Screen, open PipLedger from the home screen, then turn notifications on here."}</T>
              : push === "denied" ? <T>{"Notifications are blocked for this site. Allow them in your browser's site settings, then come back."}</T>
              : push === "unsupported" ? <T>{"This browser can't receive notifications. Alerts still show inside PipLedger while it's open."}</T>
              : <T>{"Turn them on to get alerts even when PipLedger is closed. While it's open, alerts also pop up in the app."}</T>}
          </p>
        </div>
        {(push === "on" || push === "off" || push === "loading") && (
          <button type="button" className={`pl-btn ${push === "on" ? "" : "pl-btn-primary"}`} disabled={push === "loading"} onClick={togglePush}>
            {push === "on" ? tr("Turn off") : push === "loading" ? tr("Loading…") : `🔔 ${tr("Turn on")}`}
          </button>
        )}
      </section>

      <section className="pl-card">
        <div className="pl-card-head">
          <div className="pl-card-title"><T>{"Watchlist"}</T></div>
          <label className="pl-wl-add">
            <span className="sr-only"><T>{"Add a market"}</T></span>
            <select className="pl-input" value={adding} onChange={(e) => add(e.target.value)} disabled={symbols.length >= MAX_WATCHLIST}>
              <option value="">{`+ ${tr("Add a market")}`}</option>
              {GROUPS.map((g) => (
                <optgroup key={g} label={tr(g)}>
                  {BT_INSTRUMENTS.filter((i) => i.group === g && !symbols.includes(i.id)).map((i) => <option key={i.id} value={i.id}>{i.id} · {tr(i.label)}</option>)}
                </optgroup>
              ))}
            </select>
          </label>
        </div>
        {symbols.length === 0 ? <p className="pl-live-none"><T>{"Add the markets you trade."}</T></p> : (
          <div className="pl-wl-list">
            {symbols.map((s, i) => {
              const inst = chartInstrument(s);
              const q = quotes[s];
              const up = (q?.change ?? 0) >= 0;
              const count = waiting.filter((a) => a.symbol === s).length;
              return (
                <div key={s} className="pl-wl-row">
                  <Link href={`/chart?symbol=${s}`} className="pl-wl-name">
                    <b>{s}</b>
                    <span>{inst ? tr(inst.label) : ""}</span>
                  </Link>
                  <Spark values={q?.spark ?? []} up={up} />
                  <div className="pl-wl-price">
                    <b>{q ? fmt(s, q.price) : "—"}</b>
                    <span className={q?.change == null ? "" : up ? "pl-up" : "pl-down"}>{q?.change == null ? "—" : `${up ? "+" : ""}${(q.change * 100).toFixed(2)}%`}</span>
                  </div>
                  <div className="pl-wl-range">
                    {q && <><span>H {fmt(s, q.high)}</span><span>L {fmt(s, q.low)}</span></>}
                  </div>
                  <div className="pl-wl-actions">
                    <button type="button" className={`pl-btn ${count ? "has-alerts" : ""}`} onClick={() => openForm(s)} aria-label={`${tr("Set an alert")} ${s}`}>🔔{count ? ` ${count}` : ""}</button>
                    <button type="button" className="pl-btn pl-wl-move" onClick={() => move(s, -1)} disabled={i === 0} aria-label={tr("Move up")}>↑</button>
                    <button type="button" className="pl-btn pl-wl-move" onClick={() => move(s, 1)} disabled={i === symbols.length - 1} aria-label={tr("Move down")}>↓</button>
                    <button type="button" className="pl-btn" onClick={() => saveSymbols(symbols.filter((x) => x !== s))} aria-label={`${tr("Remove")} ${s}`}>✕</button>
                  </div>
                  {form?.symbol === s && (
                    <div className="pl-wl-form">
                      <label>
                        <span><T>{"Alert when price reaches"}</T></span>
                        <input className="pl-input" type="number" inputMode="decimal" step="any" value={form.price} onChange={(e) => setForm({ ...form, price: e.target.value })} autoFocus />
                      </label>
                      <label>
                        <span><T>{"Note"}</T> <small>({tr("optional")})</small></span>
                        <input className="pl-input" value={form.note} maxLength={120} placeholder={tr("e.g. London high, look for a short")} onChange={(e) => setForm({ ...form, note: e.target.value })} />
                      </label>
                      {q && Number(form.price) > 0 && (
                        <p className="pl-wl-hint">{tr(Number(form.price) >= q.price ? "Fires when price rises to this level." : "Fires when price falls to this level.")}</p>
                      )}
                      {error && <p className="pl-form-error" role="alert"><T>{error}</T></p>}
                      <div className="pl-wl-form-actions">
                        <button type="button" className="pl-btn" onClick={() => setForm(null)}><T>{"Cancel"}</T></button>
                        <button type="button" className="pl-btn pl-btn-primary" disabled={busy || !(Number(form.price) > 0)} onClick={createAlert}>{busy ? tr("Saving…") : tr("Create alert")}</button>
                      </div>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </section>

      <section className="pl-card">
        <div className="pl-card-head">
          <div className="pl-card-title"><T>{"Alerts"}</T></div>
          <span className="pl-perf-meta">{waiting.length}</span>
        </div>
        {waiting.length === 0 ? <p className="pl-live-none"><T>{"No alerts yet. Tap 🔔 next to a market to set one."}</T></p> : (
          <ul className="pl-wl-alerts">
            {waiting.map((a) => {
              const q = quotes[a.symbol];
              const inst = chartInstrument(a.symbol);
              const away = q && inst ? Math.abs(a.price - q.price) / inst.pip : null;
              return (
                <li key={a.id}>
                  <span className={`pl-wl-dir is-${a.direction}`}>{a.direction === "above" ? "▲" : "▼"}</span>
                  <div>
                    <b>{a.symbol} {tr(a.direction === "above" ? "rises to" : "falls to")} {fmt(a.symbol, a.price)}</b>
                    <small>{away != null ? `${away.toFixed(1)} ${tr("pips away")}` : ""}{a.note ? ` · ${a.note}` : ""}</small>
                  </div>
                  <button type="button" className="pl-btn" onClick={() => removeAlert(a.id)} aria-label={tr("Delete")}>✕</button>
                </li>
              );
            })}
          </ul>
        )}
        {fired.length > 0 && (
          <>
            <div className="pl-wl-sub"><T>{"Fired"}</T></div>
            <ul className="pl-wl-alerts is-fired">
              {fired.map((a) => (
                <li key={a.id}>
                  <span className="pl-wl-dir is-done">✓</span>
                  <div>
                    <b>{a.symbol} {tr(a.direction === "above" ? "rose to" : "fell to")} {fmt(a.symbol, a.price)}</b>
                    <small>{a.triggeredAt ? when(a.triggeredAt) : ""}{a.note ? ` · ${a.note}` : ""}</small>
                  </div>
                  <button type="button" className="pl-btn" onClick={() => removeAlert(a.id)} aria-label={tr("Delete")}>✕</button>
                </li>
              ))}
            </ul>
          </>
        )}
      </section>
    </div>
  );
}
