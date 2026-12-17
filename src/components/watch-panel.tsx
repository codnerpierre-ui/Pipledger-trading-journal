"use client";

import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { BT_INSTRUMENTS } from "@/lib/backtest";
import { MAX_WATCHLIST, type WatchQuote } from "@/lib/alerts";
import { chartInstrument } from "@/lib/live-chart";
import { WATCH_SORTS, fmtWatch, groupWatch, moveInGroup, type WatchSort } from "@/lib/watch-panel";
import { MarketIcon, MarketSearch } from "./chart-pickers";
import type { AlertRow } from "./watchlist-view";
import { T, useT } from "./prefs";
import { CalendarTab, DataWindowTab, ObjectTreeTab, OptionsTab, ScreenerTab } from "./side-panel-tabs";
import type { Dispatch, SetStateAction } from "react";
import type { BtInstrument, BtTimeframe, Candle } from "@/lib/backtest";
import type { Drawing } from "@/lib/drawings";

export type WatchTab = "watch" | "alerts" | "tree" | "data" | "calendar" | "screener" | "options";
const TABS: WatchTab[] = ["watch", "alerts", "tree", "data", "calendar", "screener", "options"];
const TAB_LABEL: Record<WatchTab, string> = { watch: "Watchlist", alerts: "Price alerts", tree: "Object tree", data: "Data window", calendar: "Economic calendar", screener: "Screener", options: "Options screener" };
const TAB_KEY = "pl-wp-tab";
const SORT_KEY = "pl-wp-sort";
const FOLD_KEY = "pl-wp-fold";
const REFRESH_MS = 15_000;
const SORT_LABEL: Record<WatchSort, string> = { custom: "My order", az: "A–Z", chg: "Biggest gain", chgdown: "Biggest loss" };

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
 * The live chart's side panel (PipLedger style): the trader's watchlist with live prices and
 * the day's change, grouped by market type, a tap away from the chart; and price alerts.
 * Shares the watchlist and alerts with the Watchlist page.
 */
export function WatchPanel({ initial, current, livePrice, extras, onPick, tab, onTab, drawings, setDrawings, candles, dataIndex, inst, tf, timeZone, currencies }: {
  drawings: Drawing[];
  setDrawings: Dispatch<SetStateAction<Drawing[]>>;
  candles: Candle[];
  dataIndex: number;
  inst: BtInstrument;
  tf: BtTimeframe;
  timeZone: string;
  currencies: string[];
  initial: string[];
  current: string;
  livePrice: number | null;
  extras: string[];
  onPick: (id: string) => void;
  tab: WatchTab | null;
  onTab: (t: WatchTab | null) => void;
}) {
  const tr = useT();
  const [symbols, setSymbols] = useState(initial);
  const [quotes, setQuotes] = useState<Record<string, WatchQuote>>({});
  const [at, setAt] = useState<number | null>(null);
  const [flash, setFlash] = useState<Record<string, "up" | "down">>({});
  const [sort, setSort] = useState<WatchSort>("custom");
  const [fold, setFold] = useState<string[]>([]);
  const [edit, setEdit] = useState(false);
  const [adding, setAdding] = useState(false);
  const [sortOpen, setSortOpen] = useState(false);
  const [saveErr, setSaveErr] = useState(false);
  const prev = useRef<Record<string, number>>({});
  const saveTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);

  useEffect(() => {
    const id = setTimeout(() => {
      try {
        const s = localStorage.getItem(SORT_KEY) as WatchSort | null;
        if (s && WATCH_SORTS.includes(s)) setSort(s);
        const f = JSON.parse(localStorage.getItem(FOLD_KEY) ?? "[]");
        if (Array.isArray(f)) setFold(f.filter((x) => typeof x === "string"));
      } catch { /* private mode */ }
    }, 0);
    return () => clearTimeout(id);
  }, []);

  const save = (next: string[]) => {
    setSymbols(next);
    clearTimeout(saveTimer.current);
    saveTimer.current = setTimeout(() => {
      fetch("/api/watchlist", { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ symbols: next }) })
        .then((r) => setSaveErr(!r.ok))
        .catch(() => setSaveErr(true));
    }, 600);
  };

  // Live prices for the list, every 15 seconds while the panel is open and the page is visible.
  const load = useCallback(async () => {
    if (!symbols.length || document.visibilityState === "hidden") return;
    try {
      const r = await fetch(`/api/watchlist/quotes?symbols=${symbols.join(",")}`, { cache: "no-store" });
      if (!r.ok) return;
      const j = (await r.json()) as { quotes: Record<string, WatchQuote>; at?: number };
      const fl: Record<string, "up" | "down"> = {};
      for (const [s, q] of Object.entries(j.quotes)) {
        const p = prev.current[s];
        if (p != null && q.price !== p) fl[s] = q.price > p ? "up" : "down";
        prev.current[s] = q.price;
      }
      setQuotes((old) => ({ ...old, ...j.quotes }));
      setAt(j.at ?? Math.floor(Date.now() / 1000));
      if (Object.keys(fl).length) {
        setFlash(fl);
        setTimeout(() => setFlash({}), 900);
      }
    } catch { /* keep the last prices */ }
  }, [symbols]);
  useEffect(() => {
    if (tab !== "watch") return;
    const first = setTimeout(() => void load(), 0);
    const id = setInterval(() => void load(), REFRESH_MS);
    return () => { clearTimeout(first); clearInterval(id); };
  }, [tab, load]);

  // The chart's own price is newer than the list's for the market on screen.
  const priceOf = (s: string) => (s === current && livePrice != null ? livePrice : quotes[s]?.price ?? null);
  const changeOf = (s: string): number | null => {
    const q = quotes[s];
    if (!q || q.change == null) return null; // the quotes give the day's change as a fraction
    if (s !== current || livePrice == null) return q.change * 100;
    // Re-base the day's change on the chart's latest price.
    const open = q.price / (1 + q.change);
    return open ? ((livePrice - open) / open) * 100 : q.change * 100;
  };
  const groups = useMemo(() => groupWatch(symbols, sort, changeOf), [symbols, sort, quotes, livePrice, current]); // eslint-disable-line react-hooks/exhaustive-deps
  const liveCount = symbols.filter((s) => quotes[s] && Date.now() / 1000 - quotes[s].time < 3 * 3600).length;
  const inList = symbols.includes(current);
  const cq = quotes[current];
  const cInst = chartInstrument(current);

  const setSortSaved = (s: WatchSort) => { setSort(s); setSortOpen(false); try { localStorage.setItem(SORT_KEY, s); } catch { /* private mode */ } };
  const toggleFold = (g: string) => setFold((f) => {
    const next = f.includes(g) ? f.filter((x) => x !== g) : [...f, g];
    try { localStorage.setItem(FOLD_KEY, JSON.stringify(next)); } catch { /* private mode */ }
    return next;
  });
  const add = (id: string) => { if (!symbols.includes(id) && symbols.length < MAX_WATCHLIST) save([...symbols, id]); };
  const remove = (id: string) => save(symbols.filter((s) => s !== id));

  return (
    <aside className={`pl-wp ${tab ? "is-open" : ""} ${tab === "screener" || tab === "options" ? "is-wide" : ""}`} aria-label={tr("Side panel")}>
      {tab && (
        <div className="pl-wp-panel">
          <div className="pl-wp-mtabs" role="tablist" aria-label={tr("Side panel")}>
            {TABS.map((t) => <button key={t} type="button" role="tab" aria-selected={tab === t} className={tab === t ? "is-on" : ""} title={tr(TAB_LABEL[t])} aria-label={tr(TAB_LABEL[t])} onClick={() => onTab(t)}>{ICON[t]}</button>)}
          </div>
          {tab !== "watch" && tab !== "alerts" ? (
            <>
              <div className="pl-wp-head">
                <b><T>{TAB_LABEL[tab]}</T></b>
                <div className="pl-wp-tools"><button type="button" title={tr("Close")} aria-label={tr("Close")} onClick={() => onTab(null)}>{ICON.close}</button></div>
              </div>
              {tab === "tree" && <ObjectTreeTab drawings={drawings} setDrawings={setDrawings} />}
              {tab === "data" && <DataWindowTab candles={candles} index={dataIndex} inst={inst} tf={tf} timeZone={timeZone} />}
              {tab === "calendar" && <CalendarTab currencies={currencies} timeZone={timeZone} />}
              {tab === "screener" && <ScreenerTab current={current} onPick={onPick} />}
              {tab === "options" && <OptionsTab current={current} />}
            </>
          ) : tab === "watch" ? (
            <>
              <div className="pl-wp-head">
                <b><T>{"Watchlist"}</T></b>
                <div className="pl-wp-tools">
                  <button type="button" title={tr("Add a market")} aria-label={tr("Add a market")} onClick={() => setAdding(true)} disabled={symbols.length >= MAX_WATCHLIST}>{ICON.plus}</button>
                  <button type="button" className={sortOpen ? "is-on" : ""} title={tr("Sort")} aria-label={tr("Sort")} aria-expanded={sortOpen} onClick={() => setSortOpen((o) => !o)}>{ICON.sort}</button>
                  <button type="button" className={edit ? "is-on" : ""} title={tr("Edit list")} aria-label={tr("Edit list")} aria-pressed={edit} onClick={() => setEdit((v) => !v)}>{ICON.edit}</button>
                  <button type="button" title={tr("Close")} aria-label={tr("Close")} onClick={() => onTab(null)}>{ICON.close}</button>
                </div>
                {sortOpen && (
                  <div className="pl-wp-menu" role="menu">
                    {WATCH_SORTS.map((s) => (
                      <button key={s} type="button" role="menuitemradio" aria-checked={sort === s} className={sort === s ? "is-on" : ""} onClick={() => setSortSaved(s)}><T>{SORT_LABEL[s]}</T></button>
                    ))}
                  </div>
                )}
              </div>
              <div className="pl-wp-cols"><span><T>{"Symbol"}</T></span><span><T>{"Last"}</T></span><span><T>{"Chg%"}</T></span></div>
              <div className="pl-wp-list">
                {symbols.length === 0 && <p className="pl-wp-empty"><T>{"Your watchlist is empty. Tap + to add markets."}</T></p>}
                {groups.map((g) => (
                  <div key={g.group} className="pl-wp-group">
                    <button type="button" className="pl-wp-gh" aria-expanded={!fold.includes(g.group)} onClick={() => toggleFold(g.group)}>
                      <svg viewBox="0 0 10 10" width="9" height="9" aria-hidden className={fold.includes(g.group) ? "is-folded" : ""}><path d="M2 3.5l3 3 3-3" fill="none" stroke="currentColor" strokeWidth="1.5" /></svg>
                      <T>{g.group}</T><em>{g.symbols.length}</em>
                    </button>
                    {!fold.includes(g.group) && g.symbols.map((s) => {
                      const p = priceOf(s);
                      const ch = changeOf(s);
                      const inst = chartInstrument(s);
                      return (
                        <div key={s} className={`pl-wp-row ${s === current ? "is-current" : ""} ${flash[s] ? `is-flash-${flash[s]}` : ""}`}>
                          <button type="button" className="pl-wp-pick" onClick={() => !edit && onPick(s)} aria-current={s === current || undefined} aria-label={`${s} ${p != null ? fmtWatch(s, p) : ""}`}>
                            <MarketIcon id={s} size={22} group={inst?.group} />
                            <span className="pl-wp-sym"><b>{s}</b></span>
                            <span className="pl-wp-last">{p != null ? fmtWatch(s, p) : "—"}</span>
                            <span className={`pl-wp-chg ${ch == null ? "" : ch >= 0 ? "pl-up" : "pl-down"}`}>{ch == null ? "—" : `${ch >= 0 ? "+" : ""}${ch.toFixed(2)}%`}</span>
                          </button>
                          {edit && (
                            <span className="pl-wp-edit">
                              {sort === "custom" && <>
                                <button type="button" aria-label={`${tr("Move up")} ${s}`} onClick={() => save(moveInGroup(symbols, s, -1))}>↑</button>
                                <button type="button" aria-label={`${tr("Move down")} ${s}`} onClick={() => save(moveInGroup(symbols, s, 1))}>↓</button>
                              </>}
                              <button type="button" className="is-danger" aria-label={`${tr("Remove")} ${s}`} onClick={() => remove(s)}>✕</button>
                            </span>
                          )}
                        </div>
                      );
                    })}
                  </div>
                ))}
              </div>
              {cInst && (
                <div className="pl-wp-detail">
                  <div className="pl-wp-dhead">
                    <MarketIcon id={current} size={28} group={cInst.group} />
                    <div><b>{current}</b><small><T>{cInst.label}</T></small></div>
                    <button type="button" className={`pl-wp-star ${inList ? "is-on" : ""}`} aria-pressed={inList} title={tr(inList ? "Remove from watchlist" : "Add to watchlist")} aria-label={tr(inList ? "Remove from watchlist" : "Add to watchlist")}
                      onClick={() => (inList ? remove(current) : add(current))}>{inList ? "★" : "☆"}</button>
                  </div>
                  {priceOf(current) != null && (
                    <div className="pl-wp-dprice">
                      <b>{fmtWatch(current, priceOf(current)!)}</b>
                      {changeOf(current) != null && <span className={changeOf(current)! >= 0 ? "pl-up" : "pl-down"}>{changeOf(current)! >= 0 ? "+" : ""}{changeOf(current)!.toFixed(2)}%</span>}
                    </div>
                  )}
                  {cq && (
                    <div className="pl-wp-range" aria-label={tr("Day range")}>
                      <span>{fmtWatch(current, cq.low)}</span>
                      <i><em style={{ left: `${Math.max(0, Math.min(100, (((priceOf(current) ?? cq.price) - cq.low) / (cq.high - cq.low || 1)) * 100))}%` }} /></i>
                      <span>{fmtWatch(current, cq.high)}</span>
                    </div>
                  )}
                </div>
              )}
              <div className="pl-wp-foot">
                {saveErr ? <span className="pl-down"><T>{"List not saved"}</T></span>
                  : <span>{liveCount} {tr("of")} {symbols.length} {tr("live")}{at ? ` · ${new Date(at * 1000).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit", second: "2-digit" })}` : ""}</span>}
              </div>
              {adding && <MarketSearch markets={BT_INSTRUMENTS} extras={extras} current={current} onPick={add} onClose={() => setAdding(false)} />}
            </>
          ) : (
            <AlertsTab current={current} livePrice={livePrice} onPick={onPick} onClose={() => onTab(null)} />
          )}
        </div>
      )}
      <nav className="pl-wp-rail" aria-label={tr("Side panel")}>
        {TABS.map((t, i) => [
          i === 2 || i === 4 ? <i key={`s${t}`} className="pl-wp-railsep" aria-hidden /> : null,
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
export function savedWatchTab(): WatchTab | null {
  try {
    const v = localStorage.getItem(TAB_KEY);
    if (TABS.includes(v as WatchTab)) return v as WatchTab;
    if (v === "none") return null;
  } catch { /* private mode */ }
  return typeof window !== "undefined" && window.innerWidth >= 1100 ? "watch" : null;
}
export function saveWatchTab(t: WatchTab | null) {
  try { localStorage.setItem(TAB_KEY, t ?? "none"); } catch { /* private mode */ }
}
