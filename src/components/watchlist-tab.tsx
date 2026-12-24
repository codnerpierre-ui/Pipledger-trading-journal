"use client";

import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { BT_INSTRUMENTS } from "@/lib/backtest";
import { MAX_WATCHLIST, type WatchQuote } from "@/lib/alerts";
import { chartInstrument } from "@/lib/live-chart";
import { WATCH_SORTS, fmtWatch, groupWatch, sortWatch, type WatchSort } from "@/lib/watch-panel";
import {
  CHANGE_LABEL, CHANGE_OVER, COL_LABEL, MAX_LISTS, MAX_LIST_ITEMS, SECTION, WATCH_COLS, cleanCols, isSection, listToText, moveItem, parseListFile, sectionsOf, symbolsOf,
  type ChangeOver, type WatchCol, type Watchlist, type Watchlists,
} from "@/lib/watchlists";
import { MarketIcon, MarketSearch } from "./chart-pickers";
import { T, useT } from "./prefs";
import { askConfirm, askText, tell } from "@/lib/popups";

const SORT_KEY = "pl-wp-sort";
const FOLD_KEY = "pl-wp-fold";
const COLS_KEY = "pl-wp-cols";
const OVER_KEY = "pl-wp-over";
const REFRESH_MS = 15_000;
const SORT_LABEL: Record<WatchSort, string> = { custom: "My order", az: "A–Z", chg: "Biggest gain", chgdown: "Biggest loss" };

const ic = (d: ReactNode) => <svg viewBox="0 0 20 20" width="17" height="17" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden>{d}</svg>;
const I = {
  close: ic(<path d="M5 5l10 10M15 5L5 15" />),
  plus: ic(<path d="M10 4v12M4 10h12" />),
  sort: ic(<><path d="M6 4v12M3.5 13.5L6 16l2.5-2.5" /><path d="M14 16V4M11.5 6.5L14 4l2.5 2.5" /></>),
  edit: ic(<><path d="M4 16l1-4 8-8 3 3-8 8z" /><path d="M11.5 5.5l3 3" /></>),
  more: <svg viewBox="0 0 20 20" width="17" height="17" fill="currentColor" aria-hidden><circle cx="4.5" cy="10" r="1.5" /><circle cx="10" cy="10" r="1.5" /><circle cx="15.5" cy="10" r="1.5" /></svg>,
  caret: <svg viewBox="0 0 10 10" width="9" height="9" aria-hidden><path d="M2 3.5l3 3 3-3" fill="none" stroke="currentColor" strokeWidth="1.5" /></svg>,
};

type Menu = "lists" | "more" | "sort" | null;
const newId = () => `l${Date.now().toString(36)}${Math.floor(Math.random() * 1e4).toString(36)}`;

/**
 * The watchlist tab: several named lists, the trader's own sections, the columns they choose
 * (last, change, change % over 5m / 1h / 4h / 24h, the day's high, low and range), import and
 * export (TradingView's .txt format), sorting, editing, and the market on the chart.
 */
export function WatchlistTab({ initial, current, livePrice, extras, onPick, onClose, onWidth }: {
  initial: Watchlists;
  current: string;
  livePrice: number | null;
  extras: string[];
  onPick: (id: string) => void;
  onClose: () => void;
  onWidth: (px: number) => void;
}) {
  const tr = useT();
  const [w, setW] = useState(initial);
  const [quotes, setQuotes] = useState<Record<string, WatchQuote>>({});
  const [at, setAt] = useState<number | null>(null);
  const [flash, setFlash] = useState<Record<string, "up" | "down">>({});
  const [sort, setSort] = useState<WatchSort>("custom");
  const [fold, setFold] = useState<string[]>([]);
  const [cols, setCols] = useState<WatchCol[]>(["last", "chg", "pct"]);
  const [over, setOver] = useState<ChangeOver>("d1");
  const [edit, setEdit] = useState(false);
  const [adding, setAdding] = useState(false);
  const [menu, setMenu] = useState<Menu>(null);
  const [saveErr, setSaveErr] = useState(false);
  const prev = useRef<Record<string, number>>({});
  const saveTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const fileRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    const id = setTimeout(() => {
      try {
        const s = localStorage.getItem(SORT_KEY) as WatchSort | null;
        if (s && WATCH_SORTS.includes(s)) setSort(s);
        const f = JSON.parse(localStorage.getItem(FOLD_KEY) ?? "[]");
        if (Array.isArray(f)) setFold(f.filter((x) => typeof x === "string"));
        setCols(cleanCols(JSON.parse(localStorage.getItem(COLS_KEY) ?? "null")));
        const o = localStorage.getItem(OVER_KEY) as ChangeOver | null;
        if (o && CHANGE_OVER.includes(o)) setOver(o);
      } catch { /* private mode */ }
    }, 0);
    return () => clearTimeout(id);
  }, []);

  // Wider panel for more columns.
  useEffect(() => { onWidth(Math.min(470, Math.max(276, 150 + cols.length * 66))); }, [cols, onWidth]);

  const list: Watchlist = w.lists.find((l) => l.id === w.active) ?? w.lists[0];
  const symbols = useMemo(() => symbolsOf(list), [list]);

  const save = (next: Watchlists) => {
    setW(next);
    clearTimeout(saveTimer.current);
    saveTimer.current = setTimeout(() => {
      fetch("/api/watchlist/lists", { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify(next) })
        .then((r) => setSaveErr(!r.ok))
        .catch(() => setSaveErr(true));
    }, 600);
  };
  const setItems = (items: string[]) => save({ ...w, lists: w.lists.map((l) => (l.id === list.id ? { ...l, items: items.slice(0, MAX_LIST_ITEMS) } : l)) });

  // Live prices, every 15 seconds (30 markets per request).
  const load = useCallback(async () => {
    if (!symbols.length || document.visibilityState === "hidden") return;
    try {
      const chunks: string[][] = [];
      for (let i = 0; i < symbols.length; i += MAX_WATCHLIST) chunks.push(symbols.slice(i, i + MAX_WATCHLIST));
      const parts = await Promise.all(chunks.map(async (c) => {
        const r = await fetch(`/api/watchlist/quotes?symbols=${c.join(",")}`, { cache: "no-store" });
        return r.ok ? ((await r.json()) as { quotes: Record<string, WatchQuote> }).quotes : {};
      }));
      const got: Record<string, WatchQuote> = Object.assign({}, ...parts);
      const fl: Record<string, "up" | "down"> = {};
      for (const [s, q] of Object.entries(got)) {
        const p = prev.current[s];
        if (p != null && q.price !== p) fl[s] = q.price > p ? "up" : "down";
        prev.current[s] = q.price;
      }
      setQuotes((old) => ({ ...old, ...got }));
      setAt(Math.floor(Date.now() / 1000));
      if (Object.keys(fl).length) { setFlash(fl); setTimeout(() => setFlash({}), 900); }
    } catch { /* keep the last prices */ }
  }, [symbols]);
  useEffect(() => {
    const first = setTimeout(() => void load(), 0);
    const id = setInterval(() => void load(), REFRESH_MS);
    return () => { clearTimeout(first); clearInterval(id); };
  }, [load]);

  // The chart's own price is newer than the list's for the market on screen.
  const priceOf = (s: string) => (s === current && livePrice != null ? livePrice : quotes[s]?.price ?? null);
  const fracOf = (s: string, span: ChangeOver): number | null => {
    const q = quotes[s];
    if (!q) return null;
    const f = q.chg ? q.chg[span] : span === "d1" ? q.change : null;
    if (f == null) return null;
    if (s !== current || livePrice == null) return f;
    const ref = q.price / (1 + f);
    return ref ? (livePrice - ref) / ref : f;
  };
  const pctOf = (s: string, span: ChangeOver) => { const f = fracOf(s, span); return f == null ? null : f * 100; };
  const absOf = (s: string) => { const f = fracOf(s, over); const p = priceOf(s); return f == null || p == null ? null : p - p / (1 + f); };

  const cell = (s: string, c: WatchCol) => {
    const q = quotes[s];
    const p = priceOf(s);
    const pct = (v: number | null) => <span className={`pl-wp-num ${v == null ? "" : v >= 0 ? "pl-up" : "pl-down"}`}>{v == null ? "—" : `${v >= 0 ? "+" : ""}${v.toFixed(2)}%`}</span>;
    switch (c) {
      case "last": return <span className="pl-wp-num pl-wp-lastv">{p != null ? fmtWatch(s, p) : "—"}</span>;
      case "chg": { const a = absOf(s); const d = chartInstrument(s)?.digits ?? 2; return <span className={`pl-wp-num ${a == null ? "" : a >= 0 ? "pl-up" : "pl-down"}`}>{a == null ? "—" : `${a >= 0 ? "+" : ""}${a.toFixed(d)}`}</span>; }
      case "pct": return pct(pctOf(s, over));
      case "pct1h": return pct(pctOf(s, "h1"));
      case "pct4h": return pct(pctOf(s, "h4"));
      case "pct24h": return pct(pctOf(s, "d1"));
      case "high": return <span className="pl-wp-num">{q ? fmtWatch(s, q.high) : "—"}</span>;
      case "low": return <span className="pl-wp-num">{q ? fmtWatch(s, q.low) : "—"}</span>;
      case "range": { const inst = chartInstrument(s); return <span className="pl-wp-num">{q && inst ? `${((q.high - q.low) / inst.pip).toFixed(0)}p` : "—"}</span>; }
    }
  };
  // While editing, the move/remove buttons take the place of all but the first column.
  const shownCols = edit ? cols.slice(0, 1) : cols;
  const gridCols = `22px minmax(66px, 1fr) ${shownCols.map((c) => (c === "last" || c === "high" || c === "low" ? "minmax(62px, auto)" : "58px")).join(" ")}`;
  const gridStyle = { gridTemplateColumns: gridCols } as CSSProperties;

  const toggleFold = (g: string) => setFold((f) => {
    const next = f.includes(g) ? f.filter((x) => x !== g) : [...f, g];
    try { localStorage.setItem(FOLD_KEY, JSON.stringify(next)); } catch { /* private mode */ }
    return next;
  });
  const pickSort = (s: WatchSort) => { setSort(s); setMenu(null); try { localStorage.setItem(SORT_KEY, s); } catch { /* private mode */ } };
  const pickOver = (o: ChangeOver) => { setOver(o); try { localStorage.setItem(OVER_KEY, o); } catch { /* private mode */ } };
  const toggleCol = (c: WatchCol) => setCols((cs) => {
    const next = cleanCols(cs.includes(c) ? cs.filter((x) => x !== c) : [...cs, c]);
    try { localStorage.setItem(COLS_KEY, JSON.stringify(next)); } catch { /* private mode */ }
    return next;
  });

  const add = (id: string) => { if (!symbols.includes(id) && list.items.length < MAX_LIST_ITEMS) setItems([...list.items, id]); };
  const remove = (id: string) => setItems(list.items.filter((s) => s !== id));
  const ask = async (q: string, v = "") => { const a = await askText(tr(q), v, 40); return a == null ? null : a.trim().slice(0, 40) || null; };
  const newList = (name: string, items: string[] = []) => {
    if (w.lists.length >= MAX_LISTS) { void tell(tr(`You can keep up to ${MAX_LISTS} watchlists.`)); return; }
    const id = newId();
    save({ lists: [...w.lists, { id, name, items }], active: id });
  };
  const listActions = {
    create: async () => { setMenu(null); const n = await ask("Name of the new list", `Watchlist ${w.lists.length + 1}`); if (n) newList(n); },
    rename: async () => { setMenu(null); const n = await ask("New name for this list", list.name); if (n) save({ ...w, lists: w.lists.map((l) => (l.id === list.id ? { ...l, name: n } : l)) }); },
    remove: async () => {
      setMenu(null);
      if (w.lists.length < 2 || !(await askConfirm(`${tr("Delete this list?")} ${list.name}`, { ok: "Delete", danger: true }))) return;
      const rest = w.lists.filter((l) => l.id !== list.id);
      save({ lists: rest, active: rest[0].id });
    },
    section: async () => { setMenu(null); const n = await ask("Name of the new section", `${tr("Section")} ${list.items.filter(isSection).length + 1}`); if (n) setItems([...list.items, SECTION + n]); },
    exportTxt: () => {
      setMenu(null);
      const blob = new Blob([listToText(list)], { type: "text/plain" });
      const a = document.createElement("a");
      a.href = URL.createObjectURL(blob);
      a.download = `${list.name.replace(/[^\w\- ]+/g, "").trim() || "watchlist"}.txt`;
      document.body.appendChild(a);
      a.click();
      setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 0);
    },
    importFile: () => { setMenu(null); fileRef.current?.click(); },
  };
  const onFile = async (f: File | undefined) => {
    if (!f) return;
    const items = parseListFile(await f.text());
    if (!items.some((x) => !isSection(x))) { void tell(tr("No markets found in that file.")); return; }
    newList(f.name.replace(/\.[^.]+$/, "").slice(0, 40) || tr("Imported list"), items);
  };

  // Sections: the trader's own when the list has any, otherwise by market type.
  const own = list.items.some(isSection);
  const groups = own
    ? sectionsOf(list.items).map((g) => ({ key: g.name == null ? "·" : `#${g.at}`, name: g.name, at: g.at, symbols: sortWatch(g.symbols, sort, (s) => pctOf(s, over)) }))
    : groupWatch(symbols, sort, (s) => pctOf(s, over)).map((g) => ({ key: g.group, name: g.group, at: -1, symbols: g.symbols }));
  const liveCount = symbols.filter((s) => quotes[s] && Date.now() / 1000 - quotes[s].time < 3 * 3600).length;
  const inList = symbols.includes(current);
  const cq = quotes[current];
  const cInst = chartInstrument(current);

  return (
    <>
      <div className="pl-wp-head">
        <button type="button" className="pl-wp-listbtn" aria-expanded={menu === "lists"} onClick={() => setMenu(menu === "lists" ? null : "lists")}>
          <b>{list.name}</b>{I.caret}
        </button>
        <div className="pl-wp-tools">
          <button type="button" title={tr("Add a market")} aria-label={tr("Add a market")} onClick={() => setAdding(true)} disabled={list.items.length >= MAX_LIST_ITEMS}>{I.plus}</button>
          <button type="button" className={menu === "sort" ? "is-on" : ""} title={tr("Sort")} aria-label={tr("Sort")} aria-expanded={menu === "sort"} onClick={() => setMenu(menu === "sort" ? null : "sort")}>{I.sort}</button>
          <button type="button" className={menu === "more" ? "is-on" : ""} title={tr("Columns and change")} aria-label={tr("Columns and change")} aria-expanded={menu === "more"} onClick={() => setMenu(menu === "more" ? null : "more")}>{I.more}</button>
          <button type="button" className={edit ? "is-on" : ""} title={tr("Edit list")} aria-label={tr("Edit list")} aria-pressed={edit} onClick={() => setEdit((v) => !v)}>{I.edit}</button>
          <button type="button" title={tr("Close")} aria-label={tr("Close")} onClick={onClose}>{I.close}</button>
        </div>
        {menu === "lists" && (
          <div className="pl-wp-menu is-left" role="menu">
            <div className="pl-wp-mlabel"><T>{"My lists"}</T></div>
            {w.lists.map((l) => (
              <button key={l.id} type="button" role="menuitemradio" aria-checked={l.id === list.id} className={l.id === list.id ? "is-on" : ""} onClick={() => { save({ ...w, active: l.id }); setMenu(null); }}>
                <span>{l.name}</span><em>{symbolsOf(l).length}</em>
              </button>
            ))}
            <i className="pl-wp-msep" />
            <button type="button" onClick={listActions.create} disabled={w.lists.length >= MAX_LISTS}>＋ <T>{"New list"}</T></button>
            <button type="button" onClick={listActions.rename}>✎ <T>{"Rename list"}</T></button>
            <button type="button" onClick={listActions.section}>§ <T>{"Add section"}</T></button>
            {w.lists.length > 1 && <button type="button" className="is-danger" onClick={listActions.remove}>🗑 <T>{"Delete list"}</T></button>}
            <i className="pl-wp-msep" />
            <button type="button" onClick={listActions.importFile}>↑ <T>{"Import list (.txt, .csv)"}</T></button>
            <button type="button" onClick={listActions.exportTxt}>↓ <T>{"Export list (.txt)"}</T></button>
          </div>
        )}
        {menu === "sort" && (
          <div className="pl-wp-menu" role="menu">
            {WATCH_SORTS.map((s) => (
              <button key={s} type="button" role="menuitemradio" aria-checked={sort === s} className={sort === s ? "is-on" : ""} onClick={() => pickSort(s)}><T>{SORT_LABEL[s]}</T></button>
            ))}
          </div>
        )}
        {menu === "more" && (
          <div className="pl-wp-menu pl-wp-colmenu" role="menu">
            <div className="pl-wp-mlabel"><T>{"Change over"}</T></div>
            <div className="pl-seg pl-wp-over">
              {CHANGE_OVER.map((o) => <button key={o} type="button" className={over === o ? "is-on" : ""} aria-pressed={over === o} onClick={() => pickOver(o)}>{CHANGE_LABEL[o]}</button>)}
            </div>
            <div className="pl-wp-mlabel"><T>{"Columns"}</T></div>
            {WATCH_COLS.map((c) => (
              <label key={c} className="pl-rc-study pl-wp-colopt">
                <input type="checkbox" checked={cols.includes(c)} onChange={() => toggleCol(c)} />
                <span><T>{COL_LABEL[c]}</T>{c === "pct" || c === "chg" ? <small> ({CHANGE_LABEL[over]})</small> : null}</span>
              </label>
            ))}
          </div>
        )}
        <input ref={fileRef} type="file" accept=".txt,.csv,text/plain,text/csv" hidden onChange={(e) => { void onFile(e.target.files?.[0]); e.target.value = ""; }} />
      </div>
      <div className="pl-wp-cols" style={gridStyle}>
        <span /><span><T>{"Symbol"}</T></span>
        {shownCols.map((c) => <span key={c}><T>{COL_LABEL[c]}</T>{c === "pct" || c === "chg" ? ` ${CHANGE_LABEL[over]}` : ""}</span>)}
      </div>
      <div className="pl-wp-list" onClick={() => menu && setMenu(null)}>
        {symbols.length === 0 && !own && <p className="pl-wp-empty"><T>{"This list is empty. Tap + to add markets."}</T></p>}
        {groups.map((g) => (
          <div key={g.key} className="pl-wp-group">
            {g.name != null && (
              <div className="pl-wp-ghrow">
                <button type="button" className="pl-wp-gh" aria-expanded={!fold.includes(g.key + list.id)} onClick={() => toggleFold(g.key + list.id)}>
                  <svg viewBox="0 0 10 10" width="9" height="9" aria-hidden className={fold.includes(g.key + list.id) ? "is-folded" : ""}><path d="M2 3.5l3 3 3-3" fill="none" stroke="currentColor" strokeWidth="1.5" /></svg>
                  {own ? g.name : <T>{g.name}</T>}<em>{g.symbols.length}</em>
                </button>
                {edit && own && g.at >= 0 && (
                  <span className="pl-wp-edit">
                    <button type="button" aria-label={`${tr("Rename section")} ${g.name}`} onClick={async () => { const n = await ask("New name for this section", g.name ?? ""); if (n) setItems(list.items.map((it, i) => (i === g.at ? SECTION + n : it))); }}>✎</button>
                    <button type="button" aria-label={`${tr("Move up")} ${g.name}`} onClick={() => setItems(moveItem(list.items, g.at, -1))}>↑</button>
                    <button type="button" className="is-danger" aria-label={`${tr("Delete section")} ${g.name}`} onClick={() => setItems(list.items.filter((_, i) => i !== g.at))}>✕</button>
                  </span>
                )}
              </div>
            )}
            {!fold.includes(g.key + list.id) && g.symbols.map((s) => {
              const idx = list.items.indexOf(s);
              return (
                <div key={s} className={`pl-wp-row ${s === current ? "is-current" : ""} ${flash[s] ? `is-flash-${flash[s]}` : ""}`}>
                  <button type="button" className="pl-wp-pick" style={gridStyle} onClick={() => !edit && onPick(s)} aria-current={s === current || undefined}>
                    <MarketIcon id={s} size={22} group={chartInstrument(s)?.group} />
                    <span className="pl-wp-sym"><b>{s}</b></span>
                    {shownCols.map((c) => <span key={c} className="pl-wp-c">{cell(s, c)}</span>)}
                  </button>
                  {edit && (
                    <span className="pl-wp-edit">
                      {sort === "custom" && <>
                        <button type="button" aria-label={`${tr("Move up")} ${s}`} onClick={() => setItems(moveItem(list.items, idx, -1))}>↑</button>
                        <button type="button" aria-label={`${tr("Move down")} ${s}`} onClick={() => setItems(moveItem(list.items, idx, 1))}>↓</button>
                      </>}
                      <button type="button" className="is-danger" aria-label={`${tr("Remove")} ${s}`} onClick={() => remove(s)}>✕</button>
                    </span>
                  )}
                </div>
              );
            })}
          </div>
        ))}
        {edit && <button type="button" className="pl-wp-addsec" onClick={listActions.section}>＋ <T>{"Add section"}</T></button>}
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
              {pctOf(current, over) != null && <span className={pctOf(current, over)! >= 0 ? "pl-up" : "pl-down"}>{pctOf(current, over)! >= 0 ? "+" : ""}{pctOf(current, over)!.toFixed(2)}% <small>{CHANGE_LABEL[over]}</small></span>}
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
  );
}
