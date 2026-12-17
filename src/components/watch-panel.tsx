"use client";

import { useCallback, useEffect, useState, type CSSProperties, type ReactNode } from "react";
import { chartInstrument } from "@/lib/live-chart";
import { fmtWatch } from "@/lib/watch-panel";
import type { Watchlists } from "@/lib/watchlists";
import { WatchlistTab } from "./watchlist-tab";
import { MarketIcon } from "./chart-pickers";
import type { AlertRow } from "./watchlist-view";
import { T, useT } from "./prefs";
import { CalendarTab, DataWindowTab, ObjectTreeTab, OptionsTab, ScreenerTab, type ReplayCalendar } from "./side-panel-tabs";
import type { Dispatch, SetStateAction } from "react";
import type { BtInstrument, BtTimeframe, Candle } from "@/lib/backtest";
import type { Drawing } from "@/lib/drawings";

export type WatchTab = "watch" | "alerts" | "tree" | "data" | "calendar" | "screener" | "options";
const TABS: WatchTab[] = ["watch", "alerts", "tree", "data", "calendar", "screener", "options"];
const TAB_LABEL: Record<WatchTab, string> = { watch: "Watchlist", alerts: "Price alerts", tree: "Object tree", data: "Data window", calendar: "Economic calendar", screener: "Screener", options: "Options screener" };
const TAB_KEY = "pl-wp-tab";

const ic = (d: ReactNode) => <svg viewBox="0 0 20 20" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden>{d}</svg>;
const ICON = {
  watch: ic(<><rect x="3.5" y="3" width="13" height="14" rx="2.5" /><path d="M7 7.5h6M7 10.5h6M7 13.5h4" /></>),
  alerts: ic(<><path d="M10 3.5a4.5 4.5 0 00-4.5 4.5v3l-1.5 2.5h12L14.5 11V8A4.5 4.5 0 0010 3.5z" /><path d="M8.3 16a1.8 1.8 0 003.4 0" /></>),
  close: ic(<path d="M5 5l10 10M15 5L5 15" />),
  plus: ic(<path d="M10 4v12M4 10h12" />),
  sort: ic(<><path d="M6 4v12M3.5 13.5L6 16l2.5-2.5" /><path d="M14 16V4M11.5 6.5L14 4l2.5 2.5" /></>),
  edit: ic(<><path d="M4 16l1-4 8-8 3 3-8 8z" /><path d="M11.5 5.5l3 3" /></>),
  tree: ic(<><path d="M10 3l7 3.5-7 3.5-7-3.5z" /><path d="M3 10l7 3.5 7-3.5" /><path d="M3 13.5L10 17l7-3.5" /></>),
  data: ic(<><rect x="3" y="3.5" width="14" height="13" rx="2" /><path d="M3 8h14M8 8v8.5" /></>),
  calendar: ic(<><rect x="3" y="4.5" width="14" height="12.5" rx="2" /><path d="M3 8.5h14M7 3v3M13 3v3" /><circle cx="7" cy="12" r=".6" fill="currentColor" /><circle cx="10" cy="12" r=".6" fill="currentColor" /><circle cx="13" cy="12" r=".6" fill="currentColor" /></>),
  screener: ic(<><path d="M3 5h14M5.5 10h9M8 15h4" /></>),
  options: ic(<><path d="M3 16l4.5-6 3 3.5L17 5" /><path d="M13 5h4v4" /></>),
};

/**
 * The live chart's side panel (PipLedger style): watchlists, price alerts, the object tree,
 * the data window, the economic calendar, a screener and an options screener, each a tap
 * away on the rail.
 */
export function WatchPanel({ initial, current, livePrice, extras, onPick, tab, onTab, drawings, setDrawings, candles, dataIndex, inst, tf, timeZone, currencies, tabs = TABS, replayCalendar }: {
  replayCalendar?: ReplayCalendar; // the backtest's calendar of the replayed dates
  tabs?: WatchTab[]; // the backtest only offers what fits a replay (no live markets)
  drawings: Drawing[];
  setDrawings: Dispatch<SetStateAction<Drawing[]>>;
  candles: Candle[];
  dataIndex: number;
  inst: BtInstrument;
  tf: BtTimeframe;
  timeZone: string;
  currencies: string[];
  initial?: Watchlists;
  current: string;
  livePrice: number | null;
  extras: string[];
  onPick: (id: string) => void;
  tab: WatchTab | null;
  onTab: (t: WatchTab | null) => void;
}) {
  const tr = useT();
  const [listWidth, setListWidth] = useState(276);
  const onWidth = useCallback((px: number) => setListWidth(px), []);
  const width = tab === "watch" ? listWidth : tab === "screener" || tab === "options" ? 330 : 276;
  return (
    <aside className={`pl-wp ${tab ? "is-open" : ""} ${tabs.length <= 3 ? "has-few" : ""}`} style={{ "--wp-w": `${width}px` } as CSSProperties} aria-label={tr("Side panel")}>
      {tab && (
        <div className="pl-wp-panel">
          <div className="pl-wp-mtabs" role="tablist" aria-label={tr("Side panel")}>
            {tabs.map((t) => <button key={t} type="button" role="tab" aria-selected={tab === t} className={tab === t ? "is-on" : ""} title={tr(TAB_LABEL[t])} aria-label={tr(TAB_LABEL[t])} onClick={() => onTab(t)}>{ICON[t]}</button>)}
          </div>
          {tab === "watch" && initial ? (
            <WatchlistTab initial={initial} current={current} livePrice={livePrice} extras={extras} onPick={onPick} onClose={() => onTab(null)} onWidth={onWidth} />
          ) : tab === "alerts" ? (
            <AlertsTab current={current} livePrice={livePrice} onPick={onPick} onClose={() => onTab(null)} />
          ) : (
            <>
              <div className="pl-wp-head">
                <b><T>{TAB_LABEL[tab]}</T></b>
                <div className="pl-wp-tools"><button type="button" title={tr("Close")} aria-label={tr("Close")} onClick={() => onTab(null)}>{ICON.close}</button></div>
              </div>
              {tab === "tree" && <ObjectTreeTab drawings={drawings} setDrawings={setDrawings} />}
              {tab === "data" && <DataWindowTab candles={candles} index={dataIndex} inst={inst} tf={tf} timeZone={timeZone} />}
              {tab === "calendar" && <CalendarTab currencies={currencies} timeZone={timeZone} replay={replayCalendar} />}
              {tab === "screener" && <ScreenerTab current={current} onPick={onPick} />}
              {tab === "options" && <OptionsTab current={current} />}
            </>
          )}
        </div>
      )}
      <nav className="pl-wp-rail" aria-label={tr("Side panel")}>
        {tabs.map((t, i) => [
          i > 0 && (t === "tree" || t === "calendar") ? <i key={`s${t}`} className="pl-wp-railsep" aria-hidden /> : null,
          <button key={t} type="button" className={tab === t ? "is-on" : ""} aria-pressed={tab === t} title={tr(TAB_LABEL[t])} aria-label={tr(TAB_LABEL[t])} onClick={() => onTab(tab === t ? null : t)}>{ICON[t]}</button>,
        ])}
      </nav>
    </aside>
  );
}

/** Price alerts: waiting ones (tap to open the market), a quick alert for the market on screen, and the latest that fired. */
function AlertsTab({ current, livePrice, onPick, onClose }: { current: string; livePrice: number | null; onPick: (id: string) => void; onClose: () => void }) {
  const tr = useT();
  const [waiting, setWaiting] = useState<AlertRow[] | null>(null);
  const [fired, setFired] = useState<AlertRow[]>([]);
  const [price, setPrice] = useState("");
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const load = useCallback(async () => {
    try {
      const r = await fetch("/api/alerts", { cache: "no-store" });
      if (!r.ok) throw new Error();
      const j = (await r.json()) as { waiting: AlertRow[]; fired: AlertRow[] };
      setWaiting(j.waiting);
      setFired(j.fired.slice(0, 6));
    } catch { setWaiting((w) => w ?? []); setMsg("Alerts are unavailable right now."); }
  }, []);
  useEffect(() => {
    const first = setTimeout(() => void load(), 0);
    const id = setInterval(() => void load(), 30_000);
    return () => { clearTimeout(first); clearInterval(id); };
  }, [load]);
  const inst = chartInstrument(current);
  const shown = price || (livePrice != null ? fmtWatch(current, livePrice).replace(/,/g, "") : "");
  const create = async () => {
    const v = Number(shown);
    if (!(v > 0)) { setMsg("Type a price."); return; }
    setBusy(true); setMsg(null);
    try {
      const r = await fetch("/api/alerts", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ symbol: current, price: v }) });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) setMsg(j.error ?? "Couldn't add the alert.");
      else { setPrice(""); setMsg(null); await load(); }
    } finally { setBusy(false); }
  };
  const del = async (id: string) => {
    setWaiting((w) => (w ?? []).filter((a) => a.id !== id));
    await fetch(`/api/alerts/${id}`, { method: "DELETE" }).catch(() => {});
  };
  return (
    <>
      <div className="pl-wp-head">
        <b><T>{"Price alerts"}</T></b>
        <div className="pl-wp-tools"><button type="button" title={tr("Close")} aria-label={tr("Close")} onClick={onClose}>{ICON.close}</button></div>
      </div>
      <div className="pl-wp-alertnew">
        <span><T>{"New alert on"}</T> <b>{current}</b></span>
        <div>
          <input inputMode="decimal" value={shown} onChange={(e) => setPrice(e.target.value)} aria-label={`${tr("Alert price")} ${current}`} step={inst?.pip} />
          <button type="button" className="pl-btn pl-btn-primary" disabled={busy} onClick={() => void create()}><T>{"Add"}</T></button>
        </div>
        <small><T>{"You get a notification when the price crosses it."}</T></small>
      </div>
      {msg && <p className="pl-wp-msg"><T>{msg}</T></p>}
      <div className="pl-wp-list">
        {waiting === null ? <p className="pl-wp-empty"><T>{"Loading…"}</T></p>
          : waiting.length === 0 ? <p className="pl-wp-empty"><T>{"No alerts waiting."}</T></p>
          : waiting.map((a) => (
            <div key={a.id} className={`pl-wp-row pl-wp-alert ${a.symbol === current ? "is-current" : ""}`}>
              <button type="button" className="pl-wp-pick" onClick={() => onPick(a.symbol)}>
                <MarketIcon id={a.symbol} size={22} group={chartInstrument(a.symbol)?.group} />
                <span className="pl-wp-sym"><b>{a.symbol}</b>{a.note && <small>{a.note}</small>}</span>
                <span className={`pl-wp-last ${a.direction === "above" ? "pl-up" : "pl-down"}`}>{a.direction === "above" ? "▲" : "▼"} {fmtWatch(a.symbol, a.price)}</span>
              </button>
              <span className="pl-wp-edit"><button type="button" className="is-danger" aria-label={`${tr("Delete alert")} ${a.symbol}`} onClick={() => void del(a.id)}>✕</button></span>
            </div>
          ))}
        {fired.length > 0 && <>
          <div className="pl-wp-gh is-static"><T>{"Recently triggered"}</T></div>
          {fired.map((a) => (
            <div key={a.id} className="pl-wp-row pl-wp-alert is-fired">
              <button type="button" className="pl-wp-pick" onClick={() => onPick(a.symbol)}>
                <MarketIcon id={a.symbol} size={22} group={chartInstrument(a.symbol)?.group} />
                <span className="pl-wp-sym"><b>{a.symbol}</b><small>{a.triggeredAt ? new Date(a.triggeredAt).toLocaleString("en-GB", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }) : ""}</small></span>
                <span className="pl-wp-last">{fmtWatch(a.symbol, a.price)}</span>
              </button>
            </div>
          ))}
        </>}
      </div>
    </>
  );
}

/** Which side panel tab was open last time (none on phones by default). */
export function savedWatchTab(key = TAB_KEY, allowed: WatchTab[] = TABS, wide: WatchTab | null = "watch"): WatchTab | null {
  try {
    const v = localStorage.getItem(key);
    if (allowed.includes(v as WatchTab)) return v as WatchTab;
    if (v === "none") return null;
  } catch { /* private mode */ }
  return typeof window !== "undefined" && window.innerWidth >= 1100 ? wide : null;
}
export function saveWatchTab(t: WatchTab | null, key = TAB_KEY) {
  try { localStorage.setItem(key, t ?? "none"); } catch { /* private mode */ }
}
