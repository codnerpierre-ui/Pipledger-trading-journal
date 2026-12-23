"use client";

// The live chart's market search and timeframe picker, in PipLedger's own style:
// favourite timeframes as quick chips with every timeframe one tap away, and a market search
// with recent markets, categories and keyboard control.

import { useEffect, useMemo, useRef, useState, type KeyboardEvent as ReactKeyboardEvent } from "react";
import { TF_LABEL, type BtInstrument, type BtTimeframe } from "@/lib/backtest";
import { CHART_STYLES, type ChartStyle } from "@/lib/indicators";
import { T, useT } from "./prefs";
import { Portal } from "./portal";

/* ── Timeframes ─────────────────────────────────────────────────────── */

const TF_GROUPS: { label: string; tfs: BtTimeframe[] }[] = [
  { label: "Minutes", tfs: ["M1", "M3", "M5", "M15", "M30", "M45"] },
  { label: "Hours", tfs: ["H1", "H2", "H3", "H4"] },
  { label: "Days", tfs: ["D1", "W1", "MN"] },
];
const TF_NAME: Record<BtTimeframe, string> = {
  M1: "1 minute", M3: "3 minutes", M5: "5 minutes", M15: "15 minutes", M30: "30 minutes", M45: "45 minutes",
  H1: "1 hour", H2: "2 hours", H3: "3 hours", H4: "4 hours", D1: "1 day", W1: "1 week", MN: "1 month",
};
const FAV_KEY = "pl-tf-favs";
const DEFAULT_FAVS: BtTimeframe[] = ["M5", "M15", "H1", "H4", "D1"];
const ALL_TFS = TF_GROUPS.flatMap((g) => g.tfs);

export function TimeframePicker({ value, onChange, unavailable }: {
  value: BtTimeframe;
  onChange: (tf: BtTimeframe) => void;
  /** Why a timeframe can't be picked right now (e.g. no candles that far back), or null. */
  unavailable?: (tf: BtTimeframe) => string | null;
}) {
  const tr = useT();
  const [open, setOpen] = useState(false);
  const [favs, setFavsState] = useState<BtTimeframe[]>(DEFAULT_FAVS);
  const box = useRef<HTMLDivElement | null>(null);
  const popRef = useRef<HTMLDivElement | null>(null);
  // The list opens on the page (fixed), so a scrolling or full-screen toolbar can't clip it.
  const [at, setAt] = useState<{ top: number; left: number } | null>(null);
  const toggle = () => {
    if (open) { setOpen(false); return; }
    const r = box.current?.getBoundingClientRect();
    if (r) setAt({ top: r.bottom + 8, left: Math.max(8, Math.min(r.left, window.innerWidth - 338)) });
    setOpen(true);
  };
  useEffect(() => {
    try {
      const v = JSON.parse(localStorage.getItem(FAV_KEY) ?? "null");
      if (Array.isArray(v)) { const ok = ALL_TFS.filter((t) => v.includes(t)); const id = setTimeout(() => setFavsState(ok), 0); return () => clearTimeout(id); }
    } catch { /* defaults */ }
  }, []);
  const setFavs = (list: BtTimeframe[]) => {
    const ordered = ALL_TFS.filter((t) => list.includes(t));
    setFavsState(ordered);
    try { localStorage.setItem(FAV_KEY, JSON.stringify(ordered)); } catch { /* private mode */ }
  };
  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent | TouchEvent) => {
      const n = e.target as Node;
      if (box.current?.contains(n) || popRef.current?.contains(n)) return;
      setOpen(false);
    };
    const key = (e: KeyboardEvent) => { if (e.key === "Escape") setOpen(false); };
    document.addEventListener("mousedown", close);
    document.addEventListener("touchstart", close);
    window.addEventListener("keydown", key);
    return () => { document.removeEventListener("mousedown", close); document.removeEventListener("touchstart", close); window.removeEventListener("keydown", key); };
  }, [open]);
  const chips = favs.includes(value) ? favs : ALL_TFS.filter((t) => favs.includes(t) || t === value);

  return (
    <div className="pl-tfp" ref={box}>
      <div className="pl-tfp-chips" role="tablist" aria-label={tr("Timeframe")}>
        {chips.map((t) => (
          <button key={t} type="button" role="tab" aria-selected={t === value} className={t === value ? "is-on" : ""} disabled={t !== value && !!unavailable?.(t)} title={(t !== value && unavailable?.(t)) || undefined} onClick={() => onChange(t)}>{TF_LABEL[t]}</button>
        ))}
        <button type="button" className={`pl-tfp-more ${open ? "is-open" : ""}`} aria-expanded={open} aria-label={tr("All timeframes")} title={tr("All timeframes")} onClick={toggle}>
          <svg viewBox="0 0 16 16" width="14" height="14" aria-hidden><path d="M4 6l4 4 4-4" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" /></svg>
        </button>
      </div>
      {open && (
        <Portal>
        <div ref={popRef} className="pl-tfp-pop is-fixed" style={at ? { top: at.top, left: at.left } : undefined} role="dialog" aria-label={tr("Timeframes")}>
          <div className="pl-tfp-head">
            <b><T>{"Timeframes"}</T></b>
            <small><T>{"Tap ★ to pin a timeframe to the bar"}</T></small>
          </div>
          {TF_GROUPS.map((g) => (
            <section key={g.label}>
              <h5><T>{g.label}</T></h5>
              <div className="pl-tfp-grid">
                {g.tfs.map((t) => {
                  const fav = favs.includes(t);
                  return (
                    <div key={t} className={`pl-tfp-item ${t === value ? "is-on" : ""}`}>
                      <button type="button" className="pl-tfp-pick" disabled={t !== value && !!unavailable?.(t)} title={(t !== value && unavailable?.(t)) || undefined} onClick={() => { onChange(t); setOpen(false); }}>
                        <b>{TF_LABEL[t]}</b><small>{t !== value && unavailable?.(t) ? unavailable(t) : tr(TF_NAME[t])}</small>
                      </button>
                      <button type="button" className={`pl-tfp-star ${fav ? "is-fav" : ""}`} aria-pressed={fav} aria-label={tr(fav ? "Unpin from the bar" : "Pin to the bar")}
                        onClick={() => setFavs(fav ? favs.filter((x) => x !== t) : [...favs, t])}>★</button>
                    </div>
                  );
                })}
              </div>
            </section>
          ))}
        </div>
        </Portal>
      )}
    </div>
  );
}

/* ── Chart types ────────────────────────────────────────────────────── */

const STYLE_NAME: Record<ChartStyle, string> = { candles: "Candles", hollow: "Hollow candles", heikin: "Heikin Ashi", bars: "Bars", line: "Line", area: "Area", baseline: "Baseline" };
export function ChartStyleIcon({ style }: { style: ChartStyle }) {
  const p = { fill: "none", stroke: "currentColor", strokeWidth: 1.6, strokeLinecap: "round" as const, strokeLinejoin: "round" as const };
  const body = (() => {
    switch (style) {
      case "candles": return <><path d="M6 3v14M14 4v12" {...p} /><rect x="4" y="6" width="4" height="7" rx="0.8" fill="currentColor" /><rect x="12" y="7" width="4" height="6" rx="0.8" {...p} /></>;
      case "hollow": return <><path d="M6 3v3M6 13v4M14 4v3M14 13v3" {...p} /><rect x="4" y="6" width="4" height="7" rx="0.8" {...p} /><rect x="12" y="7" width="4" height="6" rx="0.8" {...p} /></>;
      case "heikin": return <><path d="M6 3v14M14 4v12" {...p} /><rect x="4" y="5" width="4" height="8" rx="2" fill="currentColor" /><rect x="12" y="7" width="4" height="7" rx="2" fill="currentColor" opacity="0.55" /></>;
      case "bars": return <path d="M6 3v14M3.5 6H6M6 13h2.5M14 4v12M11.5 12H14M14 7h2.5" {...p} />;
      case "line": return <path d="M3 14l4.5-5 3.5 3 6-7" {...p} />;
      case "area": return <><path d="M3 14l4.5-5 3.5 3 6-7V17H3z" fill="currentColor" opacity="0.25" /><path d="M3 14l4.5-5 3.5 3 6-7" {...p} /></>;
      case "baseline": return <><path d="M2.5 10.5h15" {...p} strokeDasharray="2 2" opacity="0.6" /><path d="M3 13l4-6 4 5 6-8" {...p} /></>;
    }
  })();
  return <svg viewBox="0 0 20 20" width="18" height="18" aria-hidden>{body}</svg>;
}

const STYLE_FAV_KEY = "pl-style-favs";
/** The chart type: favourite types as icons on the bar, every type one tap away (★ pins one). */
export function ChartStylePicker({ value, onChange }: { value: ChartStyle; onChange: (s: ChartStyle) => void }) {
  const tr = useT();
  const [open, setOpen] = useState(false);
  const [favs, setFavsState] = useState<ChartStyle[]>(["candles"]);
  const [at, setAt] = useState<{ top: number; left: number } | null>(null);
  const box = useRef<HTMLSpanElement | null>(null);
  useEffect(() => {
    try {
      const v = JSON.parse(localStorage.getItem(STYLE_FAV_KEY) ?? "null");
      if (Array.isArray(v)) { const ok = CHART_STYLES.filter((t) => v.includes(t)); const id = setTimeout(() => setFavsState(ok), 0); return () => clearTimeout(id); }
    } catch { /* defaults */ }
  }, []);
  const setFavs = (list: ChartStyle[]) => {
    const ordered = CHART_STYLES.filter((t) => list.includes(t));
    setFavsState(ordered);
    try { localStorage.setItem(STYLE_FAV_KEY, JSON.stringify(ordered)); } catch { /* private mode */ }
  };
  const chips = favs.includes(value) ? favs : CHART_STYLES.filter((t) => favs.includes(t) || t === value);
  return (
    <span className="pl-csp" ref={box}>
      {chips.map((st) => (
        <button key={st} type="button" className={`pl-live-ico ${st === value ? "is-on" : ""}`} aria-pressed={st === value} title={tr(STYLE_NAME[st])} aria-label={tr(STYLE_NAME[st])} onClick={() => onChange(st)}>
          <ChartStyleIcon style={st} />
        </button>
      ))}
      <button type="button" className={`pl-live-ico pl-csp-more ${open ? "is-on" : ""}`} aria-expanded={open} title={tr("Chart type")} aria-label={tr("Chart type")}
        onClick={() => {
          const r = box.current?.getBoundingClientRect();
          if (r) setAt({ top: r.bottom + 8, left: Math.max(8, Math.min(r.left, window.innerWidth - 250)) });
          setOpen((o) => !o);
        }}>
        <svg viewBox="0 0 16 16" width="12" height="12" aria-hidden><path d="M4 6l4 4 4-4" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" /></svg>
      </button>
      {open && (
        <Portal>
          <div className="pl-tvc-fly-back" onClick={() => setOpen(false)} />
          <div className="pl-csp-pop" role="menu" aria-label={tr("Chart type")} style={at ?? undefined}>
            <small><T>{"Tap ★ to keep a chart type on the bar"}</T></small>
            {CHART_STYLES.map((st) => {
              const fav = favs.includes(st);
              return (
                <div key={st} className={`pl-csp-item ${st === value ? "is-on" : ""}`}>
                  <button type="button" role="menuitemradio" aria-checked={st === value} onClick={() => { onChange(st); setOpen(false); }}>
                    <ChartStyleIcon style={st} /><span><T>{STYLE_NAME[st]}</T></span>
                  </button>
                  <button type="button" className={`pl-tfp-star ${fav ? "is-fav" : ""}`} aria-pressed={fav} aria-label={tr(fav ? "Unpin from the bar" : "Pin to the bar")}
                    onClick={() => setFavs(fav ? favs.filter((x) => x !== st) : [...favs, st])}>★</button>
                </div>
              );
            })}
          </div>
        </Portal>
      )}
    </span>
  );
}

/* ── Markets ────────────────────────────────────────────────────────── */

const FLAG_CC: Record<string, string> = { EUR: "EU", USD: "US", GBP: "GB", JPY: "JP", AUD: "AU", NZD: "NZ", CAD: "CA", CHF: "CH", CNH: "CN", HKD: "HK", SGD: "SG", NOK: "NO", SEK: "SE", DKK: "DK", PLN: "PL", ZAR: "ZA", MXN: "MX", TRY: "TR", HUF: "HU", CZK: "CZ", ILS: "IL", THB: "TH" };
const flag = (ccy: string) => {
  const cc = FLAG_CC[ccy];
  return cc ? String.fromCodePoint(...[...cc].map((ch) => 0x1f1e6 + ch.charCodeAt(0) - 65)) : null;
};
const ICONS: Record<string, { text: string; cls: string }> = {
  XAUUSD: { text: "Au", cls: "is-gold" }, XAGUSD: { text: "Ag", cls: "is-silver" }, XPTUSD: { text: "Pt", cls: "is-silver" }, COPPER: { text: "Cu", cls: "is-copper" },
  USOIL: { text: "Oil", cls: "is-oil" }, UKOIL: { text: "Brt", cls: "is-oil" }, NATGAS: { text: "Gas", cls: "is-gas" },
  DXY: { text: "$", cls: "is-dxy" }, VIX: { text: "VIX", cls: "is-vix" },
  SPX500: { text: "500", cls: "is-index" }, NAS100: { text: "100", cls: "is-index" }, US30: { text: "30", cls: "is-index" }, US2000: { text: "2K", cls: "is-index" },
  GER40: { text: "DE", cls: "is-index" }, UK100: { text: "UK", cls: "is-index" }, FRA40: { text: "FR", cls: "is-index" }, EU50: { text: "EU", cls: "is-index" },
  JP225: { text: "JP", cls: "is-index" }, HK50: { text: "HK", cls: "is-index" }, AUS200: { text: "AU", cls: "is-index" },
  BTCUSD: { text: "₿", cls: "is-btc" }, ETHUSD: { text: "Ξ", cls: "is-eth" }, SOLUSD: { text: "SOL", cls: "is-sol" }, XRPUSD: { text: "XRP", cls: "is-xrp" },
  DOGEUSD: { text: "Ð", cls: "is-doge" }, SHIBUSD: { text: "SHIB", cls: "is-doge" }, PEPEUSD: { text: "🐸", cls: "is-pepe" },
};
const GROUP_ICON: Record<string, string> = { Stocks: "is-stock", ETFs: "is-etf", Futures: "is-fut", Crypto: "is-coin", Memecoins: "is-doge", Indices: "is-index", Commodities: "is-gold" };

/** A market's icon: two currency flags for a forex pair, a badge otherwise. */
export function MarketIcon({ id, size = 30, group }: { id: string; size?: number; group?: string }) {
  const fx = /^[A-Z]{6}$/.test(id) && FLAG_CC[id.slice(0, 3)] && FLAG_CC[id.slice(3)];
  if (fx) {
    return (
      <span className="pl-mkt-ico is-fx" style={{ width: size, height: size, fontSize: size * 0.58 }} aria-hidden>
        <i>{flag(id.slice(0, 3))}</i><i>{flag(id.slice(3))}</i>
      </span>
    );
  }
  const ic = ICONS[id] ?? { text: id.replace(/USD$/, "").slice(0, 4), cls: GROUP_ICON[group ?? ""] ?? "is-other" };
  const n = [...ic.text].length;
  return <span className={`pl-mkt-ico ${ic.cls}`} style={{ width: size, height: size, fontSize: size * (n > 3 ? 0.26 : n > 2 ? 0.3 : 0.38) }} aria-hidden>{ic.text}</span>;
}

const RECENT_KEY = "pl-recent-markets";
type Row = { id: string; label: string; group: string };

export function MarketButton({ inst, onClick }: { inst: BtInstrument; onClick: () => void }) {
  const tr = useT();
  return (
    <button type="button" className="pl-mkt-btn" onClick={onClick} aria-label={`${tr("Market")}: ${inst.id}. ${tr("Search markets")}`}>
      <MarketIcon id={inst.id} size={26} group={inst.group} />
      <span><b>{inst.id}</b><small><T>{inst.label}</T></small></span>
      <svg viewBox="0 0 16 16" width="14" height="14" aria-hidden><circle cx="7" cy="7" r="4.5" fill="none" stroke="currentColor" strokeWidth="1.6" /><path d="M10.5 10.5L14 14" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" /></svg>
    </button>
  );
}

export function MarketSearch({ markets, extras, current, onPick, onClose }: {
  markets: BtInstrument[];
  extras: string[]; // pairs only in the trader's journal
  current: string;
  onPick: (id: string) => void;
  onClose: () => void;
}) {
  const tr = useT();
  const [q, setQ] = useState("");
  const [cat, setCat] = useState("All");
  const [cursor, setCursor] = useState(0);
  const [recent, setRecent] = useState<string[]>([]);
  const input = useRef<HTMLInputElement | null>(null);
  const list = useRef<HTMLDivElement | null>(null);
  useEffect(() => {
    const id = setTimeout(() => {
      try { const v = JSON.parse(localStorage.getItem(RECENT_KEY) ?? "[]"); if (Array.isArray(v)) setRecent(v.filter((x) => typeof x === "string").slice(0, 8)); } catch { /* none */ }
    }, 0);
    return () => clearTimeout(id);
  }, []);
  const rows: Row[] = useMemo(() => [
    ...markets.map((m) => ({ id: m.id, label: m.label, group: m.group })),
    ...extras.map((p) => ({ id: p, label: /^[A-Z]{6}$/.test(p) ? `${p.slice(0, 3)}/${p.slice(3)}` : p, group: "From your journal" })),
  ], [markets, extras]);
  const cats = ["All", ...new Set(rows.map((r) => r.group))];
  const needle = q.trim().toUpperCase().replace(/[\s/._-]/g, "");
  const shown = rows.filter((r) => (cat === "All" || r.group === cat) && (!needle || r.id.includes(needle) || r.label.toUpperCase().replace(/[\s/._-]/g, "").includes(needle) || tr(r.label).toUpperCase().includes(q.trim().toUpperCase())));
  const pick = (id: string) => {
    const next = [id, ...recent.filter((x) => x !== id)].slice(0, 8);
    try { localStorage.setItem(RECENT_KEY, JSON.stringify(next)); } catch { /* private mode */ }
    onPick(id);
    onClose();
  };
  useEffect(() => {
    list.current?.querySelector<HTMLElement>(`[data-i="${cursor}"]`)?.scrollIntoView({ block: "nearest" });
  }, [cursor]);
  const onKey = (e: ReactKeyboardEvent) => {
    if (e.key === "Escape") onClose();
    else if (e.key === "ArrowDown") { e.preventDefault(); setCursor((c) => Math.min(shown.length - 1, c + 1)); }
    else if (e.key === "ArrowUp") { e.preventDefault(); setCursor((c) => Math.max(0, c - 1)); }
    else if (e.key === "Enter" && shown[cursor]) pick(shown[cursor].id);
  };
  const recentRows = recent.map((id) => rows.find((r) => r.id === id)).filter((r): r is Row => !!r);
  let lastGroup = "";

  return (
    <Portal>
      <div className="pl-mkt-back" onClick={onClose}>
        <div className="pl-mkt" role="dialog" aria-label={tr("Search markets")} onClick={(e) => e.stopPropagation()} onKeyDown={onKey}>
          <div className="pl-mkt-top">
            <label className="pl-mkt-search">
              <svg viewBox="0 0 16 16" width="16" height="16" aria-hidden><circle cx="7" cy="7" r="4.5" fill="none" stroke="currentColor" strokeWidth="1.6" /><path d="M10.5 10.5L14 14" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" /></svg>
              <input ref={input} autoFocus value={q} onChange={(e) => { setQ(e.target.value); setCursor(0); }} placeholder={tr("Search a market: EURUSD, gold, Nasdaq…")} aria-label={tr("Search markets")} autoComplete="off" spellCheck={false} />
              {q && <button type="button" onClick={() => { setQ(""); input.current?.focus(); }} aria-label={tr("Clear")}>✕</button>}
            </label>
            <button type="button" className="pl-pt-x" onClick={onClose} aria-label={tr("Close")}>✕</button>
          </div>
          <div className="pl-mkt-cats" role="tablist">
            {cats.map((c) => (
              <button key={c} type="button" role="tab" aria-selected={cat === c} className={cat === c ? "is-on" : ""} onClick={() => { setCat(c); setCursor(0); input.current?.focus(); }}>
                <T>{c}</T> <em>{c === "All" ? rows.length : rows.filter((r) => r.group === c).length}</em>
              </button>
            ))}
          </div>
          {!needle && cat === "All" && recentRows.length > 0 && (
            <div className="pl-mkt-recent">
              <small><T>{"Recent"}</T></small>
              <div>
                {recentRows.map((r) => (
                  <button key={r.id} type="button" className={r.id === current ? "is-on" : ""} onClick={() => pick(r.id)}><MarketIcon id={r.id} size={18} group={r.group} /> {r.id}</button>
                ))}
              </div>
            </div>
          )}
          <div className="pl-mkt-list" ref={list} role="listbox" aria-label={tr("Markets")}>
            {shown.length === 0 && <p className="pl-mkt-none"><T>{"No market matches. Try a symbol like GBPJPY or a name like gold."}</T></p>}
            {shown.map((r, i) => {
              const head = cat === "All" && !needle && r.group !== lastGroup ? r.group : null;
              lastGroup = r.group;
              return (
                <div key={r.id}>
                  {head && <h5 className="pl-mkt-group"><T>{head}</T></h5>}
                  <button type="button" role="option" aria-selected={r.id === current} data-i={i}
                    className={`pl-mkt-row ${i === cursor ? "is-cursor" : ""} ${r.id === current ? "is-current" : ""}`}
                    onMouseEnter={() => setCursor(i)} onClick={() => pick(r.id)}>
                    <MarketIcon id={r.id} group={r.group} />
                    <span className="pl-mkt-name"><b>{r.id}</b><small><T>{r.label}</T></small></span>
                    <span className={`pl-mkt-tag is-${r.group.toLowerCase().replace(/\s+/g, "-")}`}><T>{r.group}</T></span>
                    {r.id === current ? <span className="pl-mkt-on" aria-hidden>●</span> : <span className="pl-mkt-go" aria-hidden>↵</span>}
                  </button>
                </div>
              );
            })}
          </div>
          <p className="pl-mkt-foot"><kbd>↑</kbd><kbd>↓</kbd> <T>{"to move"}</T> · <kbd>↵</kbd> <T>{"to open"}</T> · <kbd>Esc</kbd> <T>{"to close"}</T></p>
        </div>
      </div>
    </Portal>
  );
}
