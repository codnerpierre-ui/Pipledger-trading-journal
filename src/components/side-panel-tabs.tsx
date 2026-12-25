"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useState, type Dispatch, type SetStateAction } from "react";
import { BT_INSTRUMENTS, type BtInstrument, type BtTimeframe, type Candle } from "@/lib/backtest";
import type { Drawing } from "@/lib/drawings";
import type { CalEvent } from "@/lib/econ-calendar";
import { atr, ema, rsi, sma } from "@/lib/indicators";
import type { WatchQuote } from "@/lib/alerts";
import { chartInstrument } from "@/lib/live-chart";
import { OPTION_UNDERLYINGS, underlyingFor, type ChainSummary } from "@/lib/options";
import { fmtWatch } from "@/lib/watch-panel";
import { MarketIcon } from "./chart-pickers";
import { when } from "./replay-chart";
import { TOOL_LABEL } from "./replay-chart-tv";
import { T, useT } from "./prefs";
import { askConfirm } from "@/lib/popups";

/* ── Object tree ─────────────────────────────────────────────────────── */

/** Every drawing on the chart: show/hide, lock, delete, bring to front; hide or clear all. */
export function ObjectTreeTab({ drawings, setDrawings }: { drawings: Drawing[]; setDrawings: Dispatch<SetStateAction<Drawing[]>> }) {
  const tr = useT();
  const upd = (id: string, patch: Partial<Drawing>) => setDrawings((ds) => ds.map((d) => (d.id === id ? { ...d, ...patch } : d)));
  const allHidden = drawings.length > 0 && drawings.every((d) => d.hidden);
  const list = [...drawings].reverse(); // top of the stack first
  const count = (type: string) => drawings.filter((d) => d.type === type).length;
  const seen: Record<string, number> = {};
  const names = new Map(drawings.map((d) => {
    seen[d.type] = (seen[d.type] ?? 0) + 1;
    const base = tr((TOOL_LABEL as Record<string, string>)[d.type] ?? d.type);
    return [d.id, d.ds?.name ?? (count(d.type) > 1 ? `${base} ${seen[d.type]}` : base)];
  }));
  return (
    <>
      <div className="pl-wp-sub">
        <span>{drawings.length} {tr(drawings.length === 1 ? "drawing" : "drawings")}</span>
        {drawings.length > 0 && <>
          <button type="button" onClick={() => setDrawings((ds) => ds.map((d) => ({ ...d, hidden: allHidden ? undefined : true })))}><T>{allHidden ? "Show all" : "Hide all"}</T></button>
          <button type="button" className="is-danger" onClick={() => { void askConfirm(tr("Delete every drawing on this chart?"), { ok: "Delete all", danger: true }).then((ok) => { if (ok) setDrawings([]); }); }}><T>{"Delete all"}</T></button>
        </>}
      </div>
      <div className="pl-wp-list">
        {drawings.length === 0 && <p className="pl-wp-empty"><T>{"No drawings on this chart yet. Pick a tool on the left to draw."}</T></p>}
        {list.map((d, i) => (
          <div key={d.id} className={`pl-wp-row pl-wp-obj ${d.hidden ? "is-hidden" : ""}`}>
            <span className="pl-wp-swatch" style={{ background: d.color }} aria-hidden />
            <span className="pl-wp-objname">{names.get(d.id)}{d.text ? <small>{d.text}</small> : null}</span>
            <span className="pl-wp-edit">
              {i > 0 && <button type="button" title={tr("Bring to front")} aria-label={`${tr("Bring to front")}: ${names.get(d.id)}`} onClick={() => setDrawings((ds) => [...ds.filter((x) => x.id !== d.id), d])}>⤒</button>}
              <button type="button" className={d.hidden ? "is-off" : ""} aria-pressed={!d.hidden} title={tr(d.hidden ? "Show" : "Hide")} aria-label={`${tr(d.hidden ? "Show" : "Hide")}: ${names.get(d.id)}`} onClick={() => upd(d.id, { hidden: d.hidden ? undefined : true })}>{d.hidden ? "◌" : "◉"}</button>
              <button type="button" className={d.locked ? "is-on" : ""} aria-pressed={!!d.locked} title={tr(d.locked ? "Unlock" : "Lock")} aria-label={`${tr(d.locked ? "Unlock" : "Lock")}: ${names.get(d.id)}`} onClick={() => upd(d.id, { locked: d.locked ? undefined : true })}>{d.locked ? "🔒" : "🔓"}</button>
              <button type="button" className="is-danger" title={tr("Delete")} aria-label={`${tr("Delete")}: ${names.get(d.id)}`} onClick={() => setDrawings((ds) => ds.filter((x) => x.id !== d.id))}>✕</button>
            </span>
          </div>
        ))}
      </div>
    </>
  );
}

/* ── Data window ─────────────────────────────────────────────────────── */

/** The bar under the crosshair (or the latest): prices, change, range and common indicator values. */
export function DataWindowTab({ candles, index, inst, tf, timeZone }: { candles: Candle[]; index: number; inst: BtInstrument; tf: BtTimeframe; timeZone: string }) {
  const tr = useT();
  const ind = useMemo(() => {
    const closes = candles.map((k) => k.c);
    return { e20: ema(closes, 20), e50: ema(closes, 50), s200: sma(closes, 200), rsi: rsi(closes, 14), atr: atr(candles, 14) };
  }, [candles]);
  const i = Math.max(0, Math.min(candles.length - 1, index));
  const k = candles[i];
  if (!k) return <p className="pl-wp-empty"><T>{"Loading…"}</T></p>;
  const prev = candles[i - 1];
  const f = (v: number | null | undefined) => (v == null ? "—" : v.toFixed(inst.digits));
  const pips = (v: number) => (v / inst.pip).toFixed(1);
  const ch = prev ? k.c - prev.c : null;
  const rows: [string, string, string?][] = [
    ["Open", f(k.o)],
    ["High", f(k.h)],
    ["Low", f(k.l)],
    ["Close", f(k.c), k.c >= k.o ? "pl-up" : "pl-down"],
    ["Change", ch == null ? "—" : `${ch >= 0 ? "+" : ""}${ch.toFixed(inst.digits)} (${((ch / prev!.c) * 100).toFixed(2)}%)`, ch == null ? undefined : ch >= 0 ? "pl-up" : "pl-down"],
    ["Range", `${pips(k.h - k.l)} ${tr("pips")}`],
    ["Body", `${pips(Math.abs(k.c - k.o))} ${tr("pips")}`],
    ...(k.v ? [["Volume", Math.round(k.v).toLocaleString("en-US")] as [string, string]] : []),
  ];
  const r = ind.rsi[i];
  const studies: [string, string, string?][] = [
    ["EMA 20", f(ind.e20[i]), ind.e20[i] == null ? undefined : k.c >= ind.e20[i]! ? "pl-up" : "pl-down"],
    ["EMA 50", f(ind.e50[i]), ind.e50[i] == null ? undefined : k.c >= ind.e50[i]! ? "pl-up" : "pl-down"],
    ["SMA 200", f(ind.s200[i]), ind.s200[i] == null ? undefined : k.c >= ind.s200[i]! ? "pl-up" : "pl-down"],
    ["RSI 14", r == null ? "—" : r.toFixed(1), r == null ? undefined : r >= 70 ? "pl-down" : r <= 30 ? "pl-up" : undefined],
    ["ATR 14", ind.atr[i] == null ? "—" : `${pips(ind.atr[i]!)} ${tr("pips")}`],
  ];
  return (
    <div className="pl-wp-list pl-wp-data">
      <div className="pl-wp-dtime">
        <MarketIcon id={inst.id} size={22} group={inst.group} />
        <b>{inst.id}</b>
        <span>{when(k.t, tf, true, timeZone)}</span>
      </div>
      <dl>{rows.map(([l, v, c]) => <div key={l}><dt><T>{l}</T></dt><dd className={c}>{v}</dd></div>)}</dl>
      <div className="pl-wp-gh is-static"><T>{"Indicators"}</T></div>
      <dl>{studies.map(([l, v, c]) => <div key={l}><dt>{l}</dt><dd className={c}>{v}</dd></div>)}</dl>
      <p className="pl-wp-note"><T>{"Move over the chart to read any candle; otherwise this shows the latest."}</T></p>
    </div>
  );
}

/* ── Economic calendar ───────────────────────────────────────────────── */

const IMPACT_RANK: Record<string, number> = { high: 3, medium: 2, low: 1, holiday: 0 };

/** This week's and next week's events: this pair's currencies or all, high impact only or all. */
/** The backtest's calendar: events of the replayed dates, loaded by the replay (figures only up to its time). */
export interface ReplayCalendar { events: CalEvent[] | null; at: number; error: string | null; onChart: boolean; setOnChart: (v: boolean) => void }

export function CalendarTab({ currencies, timeZone, replay }: { currencies: string[]; timeZone: string; replay?: ReplayCalendar }) {
  const tr = useT();
  const [events, setEvents] = useState<CalEvent[] | null>(null);
  const [err, setErr] = useState(false);
  const [scope, setScope] = useState<"pair" | "all">(currencies.length ? "pair" : "all");
  const [minImpact, setMinImpact] = useState(2);
  const load = useCallback(async () => {
    try {
      const r = await fetch("/api/calendar", { cache: "no-store" });
      if (!r.ok) throw new Error();
      const j = (await r.json()) as { events: CalEvent[] };
      setEvents(j.events);
      setErr(false);
    } catch { setErr(true); setEvents((e) => e ?? []); }
  }, []);
  useEffect(() => {
    if (replay) return;
    const first = setTimeout(() => void load(), 0);
    const id = setInterval(() => void load(), 60_000);
    return () => { clearTimeout(first); clearInterval(id); };
  }, [load, replay]);
  const list = replay ? replay.events : events;
  const failed = replay ? !!replay.error : err;
  const now = replay ? replay.at * 1000 : Date.now();
  const shown = (list ?? [])
    .filter((e) => (scope === "all" || currencies.includes(e.currency)) && (IMPACT_RANK[e.impact] ?? 0) >= minImpact && Date.parse(e.time) >= now - (replay ? 4 * 86_400_000 : 36 * 3600_000))
    .sort((a, b) => Date.parse(a.time) - Date.parse(b.time));
  const day = (iso: string) => new Date(iso).toLocaleDateString("en-GB", { timeZone, weekday: "short", day: "numeric", month: "short" });
  let lastDay = "";
  const nextIdx = shown.findIndex((e) => Date.parse(e.time) >= now);
  return (
    <>
      <div className="pl-wp-sub">
        <div className="pl-seg">
          {currencies.length > 0 && <button type="button" className={scope === "pair" ? "is-on" : ""} onClick={() => setScope("pair")}>{currencies.join("/")}</button>}
          <button type="button" className={scope === "all" ? "is-on" : ""} onClick={() => setScope("all")}><T>{"All"}</T></button>
        </div>
        <div className="pl-seg">
          {[3, 2, 1].map((n) => (
            <button key={n} type="button" className={minImpact === n ? "is-on" : ""} title={tr(n === 3 ? "High impact only" : n === 2 ? "Medium and high" : "All impacts")} aria-label={tr(n === 3 ? "High impact only" : n === 2 ? "Medium and high" : "All impacts")} onClick={() => setMinImpact(n)}>
              <i className={`pl-wp-imp is-${n === 3 ? "high" : n === 2 ? "medium" : "low"}`} />{n < 3 ? "+" : ""}
            </button>
          ))}
        </div>
      </div>
      <div className="pl-wp-list">
        {list === null ? <p className="pl-wp-empty"><T>{"Loading…"}</T></p>
          : failed && !list.length ? <p className="pl-wp-empty"><T>{replay?.error ?? "The economic calendar is unavailable right now."}</T></p>
          : shown.length === 0 ? <p className="pl-wp-empty"><T>{replay ? "No events found around this date for these filters." : "No events for these filters this week."}</T></p>
          : shown.map((e, i) => {
            const d = day(e.time);
            const head = d !== lastDay ? <div className="pl-wp-gh is-static" key={`d${d}`}>{d}</div> : null;
            lastDay = d;
            const past = Date.parse(e.time) < now;
            return [head, (
              <div key={e.id} className={`pl-wp-ev ${past ? "is-past" : ""} ${i === nextIdx ? "is-next" : ""}`}>
                <span className="pl-wp-evtime">{e.allDay ? tr("All day") : new Date(e.time).toLocaleTimeString("en-GB", { timeZone, hour: "2-digit", minute: "2-digit" })}</span>
                <i className={`pl-wp-imp is-${e.impact}`} aria-label={tr(`${e.impact} impact`)} />
                <span className="pl-wp-evccy">{e.currency}</span>
                <span className="pl-wp-evtitle">{e.title}</span>
                {(e.actual || e.forecast || e.previous) && (
                  <span className="pl-wp-evnums">
                    {e.actual && <b>{tr("A")} {e.actual}</b>}
                    {e.forecast && <span>{tr("F")} {e.forecast}</span>}
                    {e.previous && <span>{tr("P")} {e.previous}</span>}
                  </span>
                )}
              </div>
            )];
          })}
      </div>
      {replay ? (
        <div className="pl-wp-foot pl-wp-rfoot">
          <label className="pl-rc-study"><input type="checkbox" checked={replay.onChart} onChange={(e) => replay.setOnChart(e.target.checked)} /><span><T>{"Show events on the chart"}</T></span></label>
          <small><T>{"Figures show once the replay reaches them. Rate changes are dated the day they took effect."}</T></small>
        </div>
      ) : (
        <div className="pl-wp-foot"><Link href="/calendar"><T>{"Open the full calendar →"}</T></Link></div>
      )}
    </>
  );
}

/* ── Screener ────────────────────────────────────────────────────────── */

type ScreenCol = "sym" | "chg" | "pos" | "vol";
const SCREEN_GROUPS = [...new Set(BT_INSTRUMENTS.map((i) => i.group))];

/** One market group at a time: price, day change, where it sits in the day's range, and how wide that range is. */
export function ScreenerTab({ current, onPick }: { current: string; onPick: (id: string) => void }) {
  const tr = useT();
  const [group, setGroup] = useState(chartInstrument(current)?.group ?? "Forex");
  const [quotes, setQuotes] = useState<Record<string, WatchQuote>>({});
  const [loading, setLoading] = useState(false);
  const [sort, setSort] = useState<{ col: ScreenCol; dir: 1 | -1 }>({ col: "chg", dir: -1 });
  const [filter, setFilter] = useState<"all" | "up" | "down">("all");
  const ids = useMemo(() => BT_INSTRUMENTS.filter((i) => i.group === group).map((i) => i.id), [group]);
  const load = useCallback(async () => {
    if (document.visibilityState === "hidden") return;
    setLoading(true);
    try {
      const chunks: string[][] = [];
      for (let i = 0; i < ids.length; i += 30) chunks.push(ids.slice(i, i + 30));
      const parts = await Promise.all(chunks.map(async (c) => {
        const r = await fetch(`/api/watchlist/quotes?symbols=${c.join(",")}`, { cache: "no-store" });
        return r.ok ? ((await r.json()) as { quotes: Record<string, WatchQuote> }).quotes : {};
      }));
      setQuotes((q) => Object.assign({}, q, ...parts));
    } catch { /* keep what we have */ } finally { setLoading(false); }
  }, [ids]);
  useEffect(() => {
    const first = setTimeout(() => void load(), 0);
    const id = setInterval(() => void load(), 30_000);
    return () => { clearTimeout(first); clearInterval(id); };
  }, [load]);
  const rows = ids.map((id) => {
    const q = quotes[id];
    return {
      id,
      q,
      chg: q?.change == null ? null : q.change * 100,
      pos: q && q.high > q.low ? ((q.price - q.low) / (q.high - q.low)) * 100 : null,
      vol: q && q.price ? ((q.high - q.low) / q.price) * 100 : null,
    };
  }).filter((r) => filter === "all" || (r.chg != null && (filter === "up" ? r.chg > 0 : r.chg < 0)));
  rows.sort((a, b) => {
    if (sort.col === "sym") return sort.dir * a.id.localeCompare(b.id);
    const x = a[sort.col], y = b[sort.col];
    if (x == null && y == null) return 0;
    if (x == null) return 1;
    if (y == null) return -1;
    return sort.dir * (x - y);
  });
  const head = (col: ScreenCol, label: string, help: string) => (
    <button type="button" className={sort.col === col ? "is-on" : ""} title={tr(help)} onClick={() => setSort((s) => ({ col, dir: s.col === col ? (s.dir === 1 ? -1 : 1) : col === "sym" ? 1 : -1 }))}>
      <T>{label}</T>{sort.col === col ? (sort.dir === 1 ? " ↑" : " ↓") : ""}
    </button>
  );
  return (
    <>
      <div className="pl-wp-sub">
        <select className="pl-wp-select" value={group} onChange={(e) => setGroup(e.target.value)} aria-label={tr("Market group")}>
          {SCREEN_GROUPS.map((g) => <option key={g} value={g}>{tr(g)}</option>)}
        </select>
        <div className="pl-seg">
          {(["all", "up", "down"] as const).map((f) => <button key={f} type="button" className={filter === f ? "is-on" : ""} onClick={() => setFilter(f)}><T>{f === "all" ? "All" : f === "up" ? "Up" : "Down"}</T></button>)}
        </div>
      </div>
      <div className="pl-wp-cols pl-wp-scols">
        {head("sym", "Symbol", "Sort by name")}
        {head("chg", "Chg%", "Day change")}
        {head("pos", "In range", "Where the price sits in the day's range: 0% at the low, 100% at the high")}
        {head("vol", "Range%", "The day's range as a share of the price")}
      </div>
      <div className="pl-wp-list">
        {rows.map((r) => (
          <div key={r.id} className={`pl-wp-row ${r.id === current ? "is-current" : ""}`}>
            <button type="button" className="pl-wp-pick pl-wp-spick" onClick={() => onPick(r.id)}>
              <span className="pl-wp-sym"><b>{r.id}</b><small>{r.q ? fmtWatch(r.id, r.q.price) : loading ? "…" : "—"}</small></span>
              <span className={`pl-wp-chg ${r.chg == null ? "" : r.chg >= 0 ? "pl-up" : "pl-down"}`}>{r.chg == null ? "—" : `${r.chg >= 0 ? "+" : ""}${r.chg.toFixed(2)}%`}</span>
              <span className="pl-wp-pos">{r.pos == null ? "—" : <i><em style={{ width: `${Math.max(3, Math.min(100, r.pos))}%` }} /></i>}</span>
              <span className="pl-wp-chg">{r.vol == null ? "—" : `${r.vol.toFixed(2)}%`}</span>
            </button>
          </div>
        ))}
      </div>
      <div className="pl-wp-foot"><span>{rows.length} <T>{"markets"}</T> · <T>{"tap one to open it"}</T></span></div>
    </>
  );
}

/* ── Options screener ────────────────────────────────────────────────── */

type OptionsData = ChainSummary & { symbol: string; label: string; price: number | null; iv30: number | null; time: string | null; source: string };

/** Options positioning on ETFs that track the chart's market (Cboe, 15-minute delay). */
export function OptionsTab({ current }: { current: string }) {
  const tr = useT();
  const [sym, setSym] = useState(underlyingFor(current) ?? "SPY");
  const [expiry, setExpiry] = useState<string | null>(null);
  const [data, setData] = useState<OptionsData | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  useEffect(() => {
    let off = false;
    const id = setTimeout(async () => {
      setLoading(true);
      try {
        const r = await fetch(`/api/market/options?symbol=${sym}${expiry ? `&expiry=${expiry}` : ""}`);
        const j = await r.json();
        if (off) return;
        if (!r.ok || j.error) { setErr(j.error ?? "Options data is unavailable right now."); setData(null); }
        else { setData(j as OptionsData); setErr(null); }
      } catch { if (!off) setErr("Options data is unavailable right now."); }
      finally { if (!off) setLoading(false); }
    }, 0);
    return () => { off = true; clearTimeout(id); };
  }, [sym, expiry]);
  const big = Math.max(1, ...(data?.rows ?? []).flatMap((r) => [r.callOi, r.putOi]));
  const k = (v: number) => (v >= 1000 ? `${(v / 1000).toFixed(v >= 10_000 ? 0 : 1)}k` : String(v));
  const tone = (v: number | null) => (v == null ? "" : v > 1.2 ? "pl-down" : v < 0.8 ? "pl-up" : "");
  return (
    <>
      <div className="pl-wp-sub">
        <select className="pl-wp-select" value={sym} onChange={(e) => { setSym(e.target.value); setExpiry(null); }} aria-label={tr("Underlying")}>
          {OPTION_UNDERLYINGS.map((u) => <option key={u.id} value={u.id}>{u.id} · {tr(u.label)}</option>)}
        </select>
        {data && data.expiries.length > 0 && (
          <select className="pl-wp-select" value={data.expiry ?? ""} onChange={(e) => setExpiry(e.target.value)} aria-label={tr("Expiry")}>
            {data.expiries.slice(0, 16).map((x) => <option key={x} value={x}>{x}</option>)}
          </select>
        )}
      </div>
      <div className="pl-wp-list">
        {loading && !data && <p className="pl-wp-empty"><T>{"Loading…"}</T></p>}
        {err && <p className="pl-wp-empty"><T>{err}</T></p>}
        {data && (
          <>
            <dl className="pl-wp-ostats">
              <div><dt><T>{"Price"}</T></dt><dd>{data.price?.toFixed(2) ?? "—"}</dd></div>
              <div><dt>IV 30</dt><dd>{data.iv30 != null ? `${data.iv30.toFixed(1)}%` : "—"}</dd></div>
              <div><dt title={tr("Put volume ÷ call volume. Above 1: more puts traded (hedging or bearish bets).")}><T>{"Put/call (volume)"}</T></dt><dd className={tone(data.pcrVolume)}>{data.pcrVolume ?? "—"}</dd></div>
              <div><dt title={tr("Put open interest ÷ call open interest.")}><T>{"Put/call (open interest)"}</T></dt><dd className={tone(data.pcrOi)}>{data.pcrOi ?? "—"}</dd></div>
              <div><dt title={tr("The expiry price at which option holders would get the least; prices often drift toward it near expiry.")}><T>{"Max pain"}</T></dt><dd>{data.maxPain ?? "—"}</dd></div>
              <div><dt><T>{"Busiest call strikes"}</T></dt><dd>{data.topCalls.map((t) => t.strike).join(" · ") || "—"}</dd></div>
              <div><dt><T>{"Busiest put strikes"}</T></dt><dd>{data.topPuts.map((t) => t.strike).join(" · ") || "—"}</dd></div>
            </dl>
            <div className="pl-wp-gh is-static"><T>{"Open interest by strike"}</T> · {data.expiry}</div>
            <div className="pl-wp-oi">
              <div className="pl-wp-oihead"><span><T>{"Calls"}</T></span><span><T>{"Strike"}</T></span><span><T>{"Puts"}</T></span></div>
              {data.rows.map((r) => {
                const atm = data.price != null && data.rows.reduce((b, x) => (Math.abs(x.strike - data.price!) < Math.abs(b.strike - data.price!) ? x : b), data.rows[0]).strike === r.strike;
                return (
                  <div key={r.strike} className={`pl-wp-oirow ${atm ? "is-atm" : ""}`}>
                    <span className="is-call"><i style={{ width: `${(r.callOi / big) * 100}%` }} /><b>{k(r.callOi)}</b></span>
                    <span className="pl-wp-strike">{r.strike}</span>
                    <span className="is-put"><i style={{ width: `${(r.putOi / big) * 100}%` }} /><b>{k(r.putOi)}</b></span>
                  </div>
                );
              })}
            </div>
            <p className="pl-wp-note">{data.label} · {tr(data.source)}{data.time ? ` · ${data.time}` : ""}</p>
          </>
        )}
      </div>
    </>
  );
}
