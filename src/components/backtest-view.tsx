"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  BT_BY_ID, BT_INSTRUMENTS, BT_TIMEFRAMES, CONTEXT_BARS, TF_LABEL, historyOldest, isDayTf, splitTrade, backtestStats, fillInBar, hitInBar, orderKind, pipsOf, pnlOf, rMultiple,
  type BtInstrument, type BtTimeframe, type BtTrade, type Candle, type Side,
} from "@/lib/backtest";
import { Card, Empty, Segmented } from "./dashboard/ui";
import { TimeframePicker } from "./chart-pickers";
import { useT, T } from "./prefs";
import { ReplayChart, when, type PlannedOrder } from "./replay-chart";
import { ReplayChartTV } from "./replay-chart-tv";
import { ChartBoundary } from "./chart-boundary";
import { BrokerDialog, useBroker, useBrokerState } from "./broker-connect";
import type { Drawing } from "@/lib/drawings";
import { WatchPanel, savedWatchTab, saveWatchTab, type WatchTab } from "./watch-panel";
import type { CalEvent } from "@/lib/econ-calendar";
import { eventCurrencies, type ChartEvent } from "@/lib/pair-macro";
import { askConfirm } from "@/lib/popups";

// The replay's side panel: tools that don't look at today's markets.
const BT_TABS: WatchTab[] = ["tree", "data", "calendar"];
const BT_CAL_KEY = "pl-bt-cal-chart";
const BT_TAB_KEY = "pl-bt-panel";
import "./dashboard/dashboard.css";

interface Session {
  id: string;
  name: string;
  symbol: string;
  timeframe: BtTimeframe;
  startAt: string;
  cursorT: number;
  startBalance: number;
  riskPct: number;
  trades: BtTrade[];
  drawings?: Drawing[];
  updatedAt: string;
}

const DAY = 86400;
const GROUPS = [...new Set(BT_INSTRUMENTS.map((i) => i.group))];
const money = (v: number, sign = false) => `${sign && v > 0 ? "+" : v < 0 ? "−" : ""}$${Math.abs(v).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const signed = (v: number, d = 1) => `${v > 0 ? "+" : ""}${v.toFixed(d)}`;
const tone = (v: number) => (v > 0 ? "pl-up" : v < 0 ? "pl-down" : "");

async function api<T>(url: string, init?: RequestInit): Promise<T> {
  const r = await fetch(url, { ...init, headers: { "Content-Type": "application/json", ...init?.headers } });
  if (r.status === 204) return undefined as T;
  const json = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(json.error ?? "Something went wrong. Try again.");
  return json as T;
}

export function BacktestView() {
  const [sessions, setSessions] = useState<Session[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [open, setOpen] = useState<Session | null>(null);

  const reload = useCallback(async () => {
    try {
      setSessions((await api<{ sessions: Session[] }>("/api/backtest/sessions")).sessions);
    } catch (e) {
      setError((e as Error).message);
    }
  }, []);
  useEffect(() => {
    const id = setTimeout(reload, 0);
    return () => clearTimeout(id);
  }, [reload]);

  if (open) return <Replay key={open.id} session={open} onExit={() => { setOpen(null); reload(); }} />;
  return <SessionList sessions={sessions} error={error} onOpen={setOpen} onChange={reload} />;
}

/* ── Session list ─────────────────────────────────────────────────── */

function SessionList({ sessions, error, onOpen, onChange }: { sessions: Session[] | null; error: string | null; onOpen: (s: Session) => void; onChange: () => void }) {
  const __t = useT();
  const tr = useT();
  const [confirm, setConfirm] = useState<string | null>(null);
  return (
    <div className="pl-bt-home">
      <NewSession onCreated={(s) => { onChange(); onOpen(s); }} />
      <Card title={__t("Your sessions")} info={__t("Each session keeps its own replay position, trades and results. Pick up where you left off at any time.")}>
        {error ? <Empty>{<T>{error}</T>}</Empty> : !sessions ? <div className="pl-shimmer" style={{ height: 160, borderRadius: 14 }} /> : sessions.length === 0 ? (
          <Empty>{tr("No sessions yet. Start one on the left: pick a market, a timeframe and a date in the past.")}</Empty>
        ) : (
          <div className="pl-bt-sessions">
            {sessions.map((s) => {
              const st = backtestStats(s.trades, s.startBalance);
              const inst = BT_BY_ID.get(s.symbol);
              return (
                <div key={s.id} className="pl-bt-session">
                  <button type="button" className="pl-bt-session-main" onClick={() => onOpen(s)}>
                    <div className="pl-bt-session-top">
                      <b>{s.name}</b>
                      <span className="pl-bt-tag">{inst?.id ?? s.symbol} · {s.timeframe}</span>
                    </div>
                    <div className="pl-bt-session-when">{tr("Replay at")} {when(s.cursorT, s.timeframe, true)}</div>
                    <div className="pl-bt-session-stats">
                      <span><em>{tr("Net")}</em><b className={tone(st.net)}>{money(st.net, true)}</b></span>
                      <span><em>{tr("Trades")}</em><b>{st.trades}</b></span>
                      <span><em>{tr("Win rate")}</em><b>{st.trades ? `${Math.round(st.winRate * 100)}%` : "—"}</b></span>
                      <span><em>R</em><b className={tone(st.totalR)}>{signed(st.totalR)}</b></span>
                    </div>
                    <EquitySpark points={st.equity.map((e) => e.v)} />
                  </button>
                  <div className="pl-bt-session-foot">
                    {confirm === s.id ? (
                      <>
                        <span>{tr("Delete this session?")}</span>
                        <button type="button" className="pl-btn pl-btn-ghost-danger" onClick={async () => { await api(`/api/backtest/sessions/${s.id}`, { method: "DELETE" }).catch(() => {}); setConfirm(null); onChange(); }}>{tr("Delete")}</button>
                        <button type="button" className="pl-btn" onClick={() => setConfirm(null)}>{tr("Cancel")}</button>
                      </>
                    ) : (
                      <>
                        <button type="button" className="pl-btn pl-btn-primary" onClick={() => onOpen(s)}>{tr("Continue")} →</button>
                        <button type="button" className="pl-bt-icon" aria-label={tr("Delete")} onClick={() => setConfirm(s.id)}>🗑</button>
                      </>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </Card>
    </div>
  );
}

const OLD_MSG = "These candles are older than the free price feed keeps (about two years for 1-hour bars, a few weeks for minutes). Connect your cTrader account to replay them, or use the D1 timeframe.";

function NewSession({ onCreated }: { onCreated: (s: Session) => void }) {
  const __t = useT();
  const tr = useT();
  const [symbol, setSymbol] = useState("EURUSD");
  const [tf, setTf] = useState<BtTimeframe>("H1");
  const [date, setDate] = useState(() => new Date(Date.now() - 45 * DAY * 1000).toISOString().slice(0, 10));
  const [balance, setBalance] = useState("10000");
  const [risk, setRisk] = useState("1");
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // A linked broker (cTrader) has years of intraday history; the free feed keeps about two years of 1-hour bars.
  const broker = useBroker();
  const deep = !!broker?.connected;
  const [brokerOpen, setBrokerOpen] = useState(false);
  const oldestOf = (t: BtTimeframe) => new Date(historyOldest(t, deep) * 1000).toISOString().slice(0, 10);
  const oldest = oldestOf(tf);
  const latest = new Date(Date.now() - 2 * DAY * 1000).toISOString().slice(0, 10);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const { session } = await api<{ session: Session }>("/api/backtest/sessions", {
        method: "POST",
        body: JSON.stringify({ name, symbol, timeframe: tf, startAt: `${date}T00:00:00Z`, startBalance: Number(balance), riskPct: Number(risk) }),
      });
      onCreated(session);
    } catch (err) {
      setError((err as Error).message);
      setBusy(false);
    }
  };

  return (
    <Card title={__t("New replay session")} className="pl-bt-new" info={__t("Pick where to start. The chart opens at that date and hides everything after it; you reveal one candle at a time and trade as if it were live.")}>
      <form onSubmit={submit} className="pl-bt-form">
        <label>
          <span>{tr("Market")}</span>
          <select value={symbol} onChange={(e) => setSymbol(e.target.value)}>
            {GROUPS.map((g) => (
              <optgroup key={g} label={tr(g)}>
                {BT_INSTRUMENTS.filter((i) => i.group === g).map((i) => <option key={i.id} value={i.id}>{tr(i.label)}</option>)}
              </optgroup>
            ))}
          </select>
        </label>
        <div className="pl-bt-field">
          <span>{tr("Timeframe")}</span>
          <TimeframePicker value={tf} onChange={(v) => { setTf(v); const o = oldestOf(v); if (date < o) setDate(o); }} />
        </div>
        <label>
          <span>{tr("Start date")}</span>
          <input type="date" value={date} min={oldest} max={latest} onChange={(e) => setDate(e.target.value)} required />
          <small>{tf} · {tr("history from")} {oldest}{deep ? ` · ${tr("from your broker")}` : ""}</small>
          {!deep && BT_TIMEFRAMES[tf].seconds < DAY && (
            <button type="button" className="pl-bt-deep" onClick={() => setBrokerOpen(true)}>
              <span aria-hidden>⛓</span> {tr("Older candles (e.g. 2022)? Connect your cTrader account")}
            </button>
          )}
          {brokerOpen && <BrokerDialog onClose={() => setBrokerOpen(false)} />}
        </label>
        <div className="pl-bt-row2">
          <label>
            <span>{tr("Starting balance")} ($)</span>
            <input type="number" inputMode="decimal" min={100} step="any" value={balance} onChange={(e) => setBalance(e.target.value)} required />
          </label>
          <label>
            <span>{tr("Risk per trade")} (%)</span>
            <input type="number" inputMode="decimal" min={0.01} max={10} step="any" value={risk} onChange={(e) => setRisk(e.target.value)} required />
          </label>
        </div>
        <label>
          <span>{tr("Name")} <small>({tr("optional")})</small></span>
          <input value={name} maxLength={60} placeholder={`${symbol} ${tf} · ${tr("London breakout")}`} onChange={(e) => setName(e.target.value)} />
        </label>
        {error && <p className="pl-form-error">{<T>{error}</T>}</p>}
        <button type="submit" className="pl-btn pl-btn-primary pl-btn-lg pl-btn-block" disabled={busy}>{busy ? tr("Starting…") : `▶ ${tr("Start replay")}`}</button>
      </form>
    </Card>
  );
}

function EquitySpark({ points, height = 34 }: { points: number[]; height?: number }) {
  if (points.length < 2) return <div className="pl-bt-spark is-empty" style={{ height }} />;
  const lo = Math.min(...points);
  const hi = Math.max(...points);
  const w = 100;
  const d = points.map((v, i) => `${i ? "L" : "M"}${((i / (points.length - 1)) * w).toFixed(2)},${(height - 3 - ((v - lo) / (hi - lo || 1)) * (height - 6)).toFixed(2)}`).join("");
  const up = points[points.length - 1] >= points[0];
  return (
    <svg className="pl-bt-spark" viewBox={`0 0 ${w} ${height}`} preserveAspectRatio="none" style={{ height }} aria-hidden>
      <path d={`${d}L${w},${height}L0,${height}Z`} className={up ? "is-up" : "is-down"} opacity={0.18} />
      <path d={d} fill="none" className={up ? "is-up" : "is-down"} strokeWidth={1.6} vectorEffect="non-scaling-stroke" />
    </svg>
  );
}

/* ── Replay ───────────────────────────────────────────────────────── */

type SaveState = "saved" | "saving" | "dirty" | "error";

/** Reveal `n` more bars: fill pending orders price reaches, close trades whose stop or target is hit. */
function advance(candles: Candle[], ci: number, trades: BtTrade[], n: number): { ci: number; trades: BtTrade[] } {
  let i = ci;
  let out = trades;
  for (let k = 0; k < n && i < candles.length - 1; k++) {
    i++;
    const bar = candles[i];
    if (!out.some((t) => t.exit == null)) continue;
    out = out.map((t) => {
      if (t.exit != null || t.openT >= bar.t) return t;
      if (t.pending) {
        const fill = fillInBar(t, bar);
        if (fill == null) return t;
        // Filled on this bar. The stop is still checked on the same bar (worst case); the target waits for the next one.
        const filled: BtTrade = { ...t, entry: fill, pending: undefined, openT: bar.t };
        delete filled.pending;
        const stopped = t.side === "buy" ? bar.l <= t.sl : bar.h >= t.sl;
        return stopped ? { ...filled, exit: t.sl, closeT: bar.t, result: "sl" } : filled;
      }
      const hit = hitInBar(t, bar);
      return hit ? { ...t, exit: hit.exit, closeT: bar.t, result: hit.result } : t;
    });
  }
  return { ci: i, trades: out };
}

function Replay({ session, onExit }: { session: Session; onExit: () => void }) {
  const __t = useT();
  const tr = useT();
  const inst = BT_BY_ID.get(session.symbol) as BtInstrument;
  // The timeframe can be changed during the replay (kept with the session).
  const [tf, setTfNow] = useState<BtTimeframe>(session.timeframe);
  const spec = BT_TIMEFRAMES[tf];
  const startT = Math.floor(new Date(session.startAt).getTime() / 1000);
  const { status: broker, loaded: brokerLoaded } = useBrokerState();
  const deepHistory = !!broker?.connected;
  // A linked broker: the whole replay (every timeframe and date) uses its prices.
  const src = deepHistory ? "&src=broker" : "";
  const [tfBusy, setTfBusy] = useState(false);
  const [tfMsg, setTfMsg] = useState<string | null>(null);

  const [candles, setCandles] = useState<Candle[]>([]);
  const [loadErr, setLoadErr] = useState<string | null>(null);
  const [state, setState] = useState<{ ci: number; trades: BtTrade[] }>({ ci: -1, trades: session.trades });
  const [riskPct, setRiskPct] = useState(session.riskPct);
  const [slPips, setSlPips] = useState(() => (inst.pip >= 1 ? 50 : inst.pip === 0.1 ? 100 : 20));
  const [tpPips, setTpPips] = useState(() => (inst.pip >= 1 ? 100 : inst.pip === 0.1 ? 200 : 40));
  const [useTp, setUseTp] = useState(true);
  const [playing, setPlaying] = useState(false);
  const [speed, setSpeed] = useState<"1×" | "2×" | "4×" | "8×">("2×");
  const [drawings, setDrawings] = useState<Drawing[]>(session.drawings ?? []);
  // Object tree / data window panel beside the replay chart (the data window never shows bars past the replay).
  const [panel, setPanelState] = useState<WatchTab | null>(null);
  const [hoverBar, setHoverBar] = useState<number | null>(null);
  useEffect(() => { const id = setTimeout(() => setPanelState(savedWatchTab(BT_TAB_KEY, BT_TABS, null)), 0); return () => clearTimeout(id); }, []);
  const setPanel = (t: WatchTab | null) => { setPanelState(t); saveWatchTab(t, BT_TAB_KEY); };
  const [save, setSave] = useState<SaveState>("saved");
  const [full, setFull] = useState(false);
  // Replay buttons float over the chart and can be dragged anywhere on it (position kept on this device).
  const cardRef = useRef<HTMLDivElement | null>(null);
  const ctlRef = useRef<HTMLDivElement | null>(null);
  const [floatCtl, setFloatCtl] = useState(true);
  const [ctlPos, setCtlPos] = useState({ x: 0.4, y: 0.92 });
  const [ctlHidden, setCtlHidden] = useState(false); // floating buttons tucked away into a small tab
  useEffect(() => {
    try {
      const raw = window.localStorage.getItem("pl-bt-controls");
      // On a phone the buttons start a little higher, clear of the zoom buttons at the bottom.
      if (!raw) {
        if (window.innerWidth < 640) { const id = setTimeout(() => setCtlPos({ x: 0.4, y: 0.78 }), 0); return () => clearTimeout(id); }
        return;
      }
      const v = JSON.parse(raw) as { float?: boolean; x?: number; y?: number; hidden?: boolean };
      const id = setTimeout(() => {
        if (typeof v.float === "boolean") setFloatCtl(v.float);
        if (typeof v.hidden === "boolean") setCtlHidden(v.hidden);
        if (typeof v.x === "number" && typeof v.y === "number") setCtlPos({ x: Math.min(1, Math.max(0, v.x)), y: Math.min(1, Math.max(0, v.y)) });
      }, 0);
      return () => clearTimeout(id);
    } catch {}
  }, []);
  const saveCtl = (next: { float?: boolean; x?: number; y?: number; hidden?: boolean }) => {
    try {
      const cur = JSON.parse(window.localStorage.getItem("pl-bt-controls") ?? "{}");
      window.localStorage.setItem("pl-bt-controls", JSON.stringify({ ...cur, ...next }));
    } catch {}
  };
  const ctlDrag = useRef<{ dx: number; dy: number } | null>(null);
  const placeCtl = (clientX: number, clientY: number) => {
    const host = (ctlRef.current?.offsetParent as HTMLElement | null) ?? cardRef.current;
    const card = host?.getBoundingClientRect();
    const box = ctlRef.current?.getBoundingClientRect();
    const d = ctlDrag.current;
    if (!card || !box || !d) return null;
    const maxX = Math.max(1, card.width - box.width);
    const maxY = Math.max(1, card.height - box.height);
    const nx = Math.min(maxX, Math.max(0, clientX - card.left - d.dx));
    const ny = Math.min(maxY, Math.max(0, clientY - card.top - d.dy));
    return { x: nx / maxX, y: ny / maxY };
  };
  const exhausted = useRef(false);
  const loadingMore = useRef(false);
  const { ci, trades } = state;
  const bar = ci >= 0 ? candles[ci] : undefined;
  // Only the bars the replay has reached, for the data window.
  const pastCandles = useMemo(() => candles.slice(0, Math.max(0, ci + 1)), [candles, ci]);

  // The calendar of the replayed dates: three weeks around the replay's time, loaded again when it moves on.
  // Figures after the replay's time stay hidden.
  const calCcys = useMemo(() => eventCurrencies(inst.id), [inst.id]);
  const [calOnChart, setCalOnChartState] = useState(true);
  useEffect(() => { const id = setTimeout(() => { try { setCalOnChartState(localStorage.getItem(BT_CAL_KEY) !== "0"); } catch { /* private mode */ } }, 0); return () => clearTimeout(id); }, []);
  const setCalOnChart = (v: boolean) => { setCalOnChartState(v); try { localStorage.setItem(BT_CAL_KEY, v ? "1" : "0"); } catch { /* private mode */ } };
  const [cal, setCal] = useState<{ from: number; to: number; events: CalEvent[] | null; error: string | null } | null>(null);
  const calWanted = !!bar && calCcys.length > 0 && (calOnChart || panel === "calendar");
  const barT = bar?.t ?? 0;
  useEffect(() => {
    if (!calWanted) return;
    if (cal && barT >= cal.from + DAY && barT <= cal.to - 3 * DAY) return;
    const day0 = Math.floor(barT / DAY) * DAY;
    const from = day0 - 7 * DAY, to = day0 + 14 * DAY;
    let off = false;
    const id = setTimeout(async () => {
      setCal({ from, to, events: cal?.events ?? null, error: null });
      try {
        const r = await fetch(`/api/calendar/history?from=${from}&to=${to}&ccy=${calCcys.join(",")}`);
        const j = await r.json();
        if (off) return;
        setCal({ from, to, events: r.ok ? (j.events as CalEvent[]) : [], error: r.ok ? null : j.error ?? "The historical calendar is unavailable right now." });
      } catch { if (!off) setCal({ from, to, events: [], error: "The historical calendar is unavailable right now." }); }
    }, 0);
    return () => { off = true; clearTimeout(id); };
  }, [calWanted, barT, calCcys]); // eslint-disable-line react-hooks/exhaustive-deps
  const calEvents = useMemo(() => (cal?.events ?? null) && cal!.events!.map((e) => (Date.parse(e.time) > barT * 1000 ? { ...e, actual: null } : e)), [cal, barT]);
  const chartEvents: ChartEvent[] | undefined = useMemo(() => (calOnChart && calEvents ? calEvents.filter((e) => e.impact !== "holiday").map((e) => ({ id: e.id, t: Math.floor(Date.parse(e.time) / 1000), currency: e.currency, title: e.title, impact: e.impact, actual: e.actual, forecast: e.forecast, previous: e.previous })) : undefined), [calOnChart, calEvents]);

  // First load: some history before the start for context, and a stretch after it
  // (once we know whether the trader has linked a broker, so the replay uses its prices).
  useEffect(() => {
    if (!brokerLoaded) return;
    let alive = true;
    const from = Math.min(startT, session.cursorT) - Math.ceil(CONTEXT_BARS * spec.seconds * (isDayTf(tf) ? 1.5 : 1.6));
    const to = Math.max(startT, session.cursorT) + spec.spanDays * DAY;
    api<{ candles: Candle[]; needsBroker?: boolean }>(`/api/backtest/candles?symbol=${inst.id}&tf=${tf}&from=${from}&to=${to}${src}`)
      .then(({ candles: c, needsBroker }) => {
        if (!alive) return;
        if (c.length === 0) { setLoadErr(tr(needsBroker ? OLD_MSG : "No candles for this date. Try a later start date.")); return; }
        let idx = -1;
        for (let i = 0; i < c.length; i++) if (c[i].t <= session.cursorT) idx = i;
        setCandles(c);
        setState((s) => ({ ...s, ci: Math.max(idx, Math.min(c.length - 1, 1)) }));
      })
      .catch((e) => alive && setLoadErr((e as Error).message));
    return () => { alive = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [brokerLoaded]);

  // Keep data ahead of the replay.
  useEffect(() => {
    if (ci < 0 || exhausted.current || loadingMore.current || ci < candles.length - 30) return;
    loadingMore.current = true;
    const last = candles[candles.length - 1].t;
    api<{ candles: Candle[] }>(`/api/backtest/candles?symbol=${inst.id}&tf=${tf}&from=${last + 1}&to=${last + spec.spanDays * DAY}${src}`)
      .then(({ candles: more }) => {
        const fresh = more.filter((k) => k.t > last);
        if (fresh.length === 0) exhausted.current = true;
        else setCandles((c) => [...c, ...fresh]);
      })
      .catch(() => {})
      .finally(() => { loadingMore.current = false; });
  }, [ci, candles, inst.id, tf, spec.spanDays, src]);

  const atEnd = ci >= candles.length - 1 && exhausted.current;

  // Switch timeframe at the same moment of the replay: the new bars up to the close of the
  // current one (a longer bar only once it has closed, so nothing ahead is shown).
  const tfUnavailable = (t: BtTimeframe): string | null => {
    if (!bar) return null;
    return bar.t + spec.seconds < historyOldest(t, deepHistory) ? tr("Too far back") : null;
  };
  const changeTf = async (next: BtTimeframe) => {
    if (next === tf || !bar || tfBusy) return;
    const ns = BT_TIMEFRAMES[next];
    const now = bar.t + spec.seconds;
    setPlaying(false);
    setTfBusy(true);
    setTfMsg(null);
    try {
      const from = now - Math.ceil(CONTEXT_BARS * ns.seconds * (isDayTf(next) ? 1.5 : 1.6));
      const { candles: c, needsBroker } = await api<{ candles: Candle[]; needsBroker?: boolean }>(`/api/backtest/candles?symbol=${inst.id}&tf=${next}&from=${from}&to=${now + ns.spanDays * DAY}${src}`);
      if (!c.length) { setTfMsg(tr(needsBroker ? OLD_MSG : "No candles for this timeframe at this date.")); return; }
      let idx = 0;
      for (let i = 0; i < c.length; i++) if (c[i].t + ns.seconds <= now) idx = i;
      exhausted.current = false;
      setCandles(c);
      setTfNow(next);
      setState((s) => ({ ...s, ci: idx }));
    } catch (e) {
      setTfMsg((e as Error).message);
    } finally {
      setTfBusy(false);
    }
  };
  const tfPicker = (
    <div className={`pl-bt-tfbar ${tfBusy ? "is-busy" : ""}`}>
      <TimeframePicker value={tf} onChange={(t) => void changeTf(t)} unavailable={tfUnavailable} />
      {tfBusy && <span className="pl-bt-tfbar-note">{tr("Loading…")}</span>}
      {tfMsg && <span className="pl-bt-tfbar-note is-warn">{tfMsg}</span>}
    </div>
  );

  // Rewind: go back to an earlier candle (picked on the chart, a date, or one bar back).
  // Trades opened after that moment are removed; trades closed after it are open again.
  const [picking, setPicking] = useState(false);
  const [rewindDate, setRewindDate] = useState("");
  const [rewindMsg, setRewindMsg] = useState<string | null>(null);
  const rewindTo = async (t: number): Promise<boolean> => {
    let idx = -1;
    for (let i = 0; i < candles.length; i++) if (candles[i].t <= t) idx = i;
    if (idx < 0 || idx >= ci) return false;
    const target = candles[idx].t;
    const removed = trades.filter((x) => x.openT > target).length;
    const reopened = trades.filter((x) => x.openT <= target && x.closeT != null && x.closeT > target).length;
    setPlaying(false); // the replay waits while the question is open
    if ((removed || reopened) && !(await askConfirm(tr("Go back to {when}? {n} trade(s) taken after it will be removed and {m} will be open again.").replace("{when}", when(target, tf, true)).replace("{n}", String(removed)).replace("{m}", String(reopened)), { ok: "Go back", danger: true }))) return false;
    setState((st) => ({
      ci: idx,
      trades: st.trades.filter((x) => x.openT <= target).map((x) => {
        if (x.closeT == null || x.closeT <= target) return x;
        const open: BtTrade = { ...x };
        delete open.exit; delete open.closeT; delete open.result;
        return open;
      }),
    }));
    return true;
  };
  const stepBack = (n = 1) => { if (ci > 0) void rewindTo(candles[Math.max(0, ci - n)].t); };
  const goToDate = async () => {
    if (!rewindDate) return;
    const t = Math.floor(new Date(`${rewindDate}T00:00:00Z`).getTime() / 1000);
    if (!Number.isFinite(t)) return;
    if (bar && t >= bar.t) { setRewindMsg(tr("That date is ahead of the replay. Use Play or +1 day to move forward.")); return; }
    setRewindMsg(null);
    if (candles.length && t < candles[0].t) {
      // Load the earlier stretch first, with some context before it.
      try {
        const from = t - Math.ceil(CONTEXT_BARS * spec.seconds * 1.6);
        const { candles: older, needsBroker } = await api<{ candles: Candle[]; needsBroker?: boolean }>(`/api/backtest/candles?symbol=${inst.id}&tf=${tf}&from=${from}&to=${candles[0].t - 1}${src}`);
        const fresh = older.filter((k) => k.t < candles[0].t);
        if (!fresh.length) { setRewindMsg(tr(needsBroker ? OLD_MSG : "No candles that far back for this timeframe.")); return; }
        const all = [...fresh, ...candles];
        let idx = -1;
        for (let i = 0; i < all.length; i++) if (all[i].t <= t) idx = i;
        const target = all[Math.max(0, idx)].t;
        const removed = trades.filter((x) => x.openT > target).length;
        setPlaying(false);
        if (removed && !(await askConfirm(tr("Go back to {when}? {n} trade(s) taken after it will be removed and {m} will be open again.").replace("{when}", when(target, tf, true)).replace("{n}", String(removed)).replace("{m}", "0"), { ok: "Go back", danger: true }))) return;
        setCandles(all);
        setState((st) => ({ ci: Math.max(0, idx), trades: st.trades.filter((x) => x.openT <= target) }));
        setPicking(false);
      } catch (e) {
        setRewindMsg((e as Error).message);
      }
      return;
    }
    if (await rewindTo(t)) setPicking(false);
  };
  const step = useCallback((n = 1) => setState((s) => advance(candles, s.ci, s.trades, n)), [candles]);

  useEffect(() => {
    if (!playing) return;
    const ms = 1000 / Number(speed.replace("×", ""));
    const id = setInterval(() => step(1), ms);
    return () => clearInterval(id);
  }, [playing, speed, step]);
  useEffect(() => {
    if (atEnd && playing) {
      const id = setTimeout(() => setPlaying(false), 0);
      return () => clearTimeout(id);
    }
  }, [atEnd, playing]);

  // Full screen: lock the page behind it, Esc leaves.
  useEffect(() => {
    if (!full) return;
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") setFull(false); };
    window.addEventListener("keydown", onKey);
    // The device's own full screen too (hides the browser bars on phones and tablets), where allowed.
    const root = document.documentElement;
    if (!document.fullscreenElement && root.requestFullscreen) root.requestFullscreen({ navigationUI: "hide" }).catch(() => {});
    // Leaving the device's full screen (back gesture, Esc) leaves the chart's too.
    const onFs = () => { if (!document.fullscreenElement) setFull(false); };
    document.addEventListener("fullscreenchange", onFs);
    return () => {
      document.body.style.overflow = prev;
      window.removeEventListener("keydown", onKey);
      document.removeEventListener("fullscreenchange", onFs);
      if (document.fullscreenElement === root) document.exitFullscreen?.().catch(() => {});
    };
  }, [full]);

  // Keyboard: space plays/pauses, → reveals the next bar.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement)?.tagName;
      if (tag === "INPUT" || tag === "SELECT" || tag === "TEXTAREA") return;
      if (e.key === " ") { e.preventDefault(); setPlaying((p) => !p); }
      if (e.key === "ArrowRight") { e.preventDefault(); step(e.shiftKey ? 10 : 1); }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [step]);

  // Save progress a moment after it changes.
  const payload = useMemo(() => (bar ? JSON.stringify({ cursorT: bar.t, timeframe: tf, trades, riskPct, drawings }) : null), [bar, tf, trades, riskPct, drawings]);
  const savedPayload = useRef<string | null>(null);
  useEffect(() => {
    if (!payload) return;
    if (savedPayload.current === null) { savedPayload.current = payload; return; }
    if (payload === savedPayload.current) return;
    const mark = setTimeout(() => setSave("dirty"), 0);
    const id = setTimeout(async () => {
      setSave("saving");
      try {
        await api(`/api/backtest/sessions/${session.id}`, { method: "PATCH", body: payload });
        savedPayload.current = payload;
        setSave("saved");
      } catch {
        setSave("error");
      }
    }, 1500);
    return () => { clearTimeout(mark); clearTimeout(id); };
  }, [payload, session.id]);
  // Last-chance save when leaving the page.
  useEffect(() => {
    const flush = () => {
      if (payload && payload !== savedPayload.current) fetch(`/api/backtest/sessions/${session.id}`, { method: "PATCH", body: payload, keepalive: true, headers: { "Content-Type": "application/json" } });
    };
    window.addEventListener("pagehide", flush);
    return () => window.removeEventListener("pagehide", flush);
  }, [payload, session.id]);

  const stats = backtestStats(trades, session.startBalance);
  const openTrades = trades.filter((t) => t.exit == null && !t.pending);
  const pendingTrades = trades.filter((t) => t.exit == null && t.pending);
  const floating = bar ? openTrades.reduce((a, t) => a + pnlOf(t, bar.c), 0) : 0;
  const riskAmount = Math.round(stats.balance * riskPct) / 100;

  /** A long/short position drawn on the chart that covers the current bar, for that side. */
  const drawnPosition = (side: Side) =>
    bar ? [...drawings].reverse().find((d) => d.type === (side === "buy" ? "long" : "short") && d.b && d.sl != null && d.tp != null && d.b.t >= bar.t) : undefined;
  const place = (side: Side) => {
    if (!bar) return;
    // Like TradingView/FX Replay: with a long/short position on the chart, Buy/Sell uses its stop and
    // target and the drawing becomes the trade, so there aren't two positions on the chart.
    const drawn = drawnPosition(side);
    if (drawn && (side === "buy" ? drawn.sl! < bar.c && drawn.tp! > bar.c : drawn.sl! > bar.c && drawn.tp! < bar.c)) {
      // The position's own risk (its $, or its % of the account) when set in its settings.
      const risk = drawn.risk ?? (drawn.riskPct ? Math.round((drawn.acct ?? stats.balance) * drawn.riskPct) / 100 : riskAmount);
      const t: BtTrade = { id: `${bar.t.toString(36)}${Math.random().toString(36).slice(2, 7)}`, side, entry: bar.c, sl: drawn.sl!, sl0: drawn.sl!, tp: drawn.tp!, risk, openT: bar.t };
      setState((s) => ({ ...s, trades: [...s.trades, t] }));
      setDrawings((ds) => ds.filter((d) => d.id !== drawn.id));
      return;
    }
    if (!(slPips > 0)) return;
    const dir = side === "buy" ? 1 : -1;
    const entry = bar.c;
    const sl = +(entry - dir * slPips * inst.pip).toFixed(inst.digits);
    const tp = useTp && tpPips > 0 ? +(entry + dir * tpPips * inst.pip).toFixed(inst.digits) : null;
    const t: BtTrade = { id: `${bar.t.toString(36)}${Math.random().toString(36).slice(2, 7)}`, side, entry, sl, sl0: sl, tp, risk: riskAmount, openT: bar.t };
    setState((s) => ({ ...s, trades: [...s.trades, t] }));
  };
  /** From a long/short position on the chart: a market order at the price, or a pending limit/stop. */
  const placeOrder = (o: PlannedOrder) => {
    if (!bar) return;
    const kind = orderKind(o.side, o.entry, bar.c, inst.pip);
    const entry = kind === "market" ? bar.c : o.entry;
    const below = (v: number) => v < entry;
    // A stop or target that price has already passed would fill at once; refuse it.
    if (o.side === "buy" ? !(below(o.sl) && !below(o.tp)) : !(!below(o.sl) && below(o.tp))) return;
    const t: BtTrade = {
      id: `${bar.t.toString(36)}${Math.random().toString(36).slice(2, 7)}`,
      side: o.side, entry, sl: o.sl, sl0: o.sl, tp: o.tp, risk: o.risk ?? riskAmount, openT: bar.t,
      ...(kind === "market" ? {} : { pending: kind }),
    };
    setState((s) => ({ ...s, trades: [...s.trades, t] }));
  };
  const cancelOrder = (id: string) => setState((s) => ({ ...s, trades: s.trades.filter((t) => !(t.id === id && t.pending)) }));
  const closeTrade = (id: string) => bar && setState((s) => ({ ...s, trades: s.trades.map((t) => (t.id === id && t.exit == null ? { ...t, exit: bar.c, closeT: bar.t, result: "manual" as const } : t)) }));
  const partialClose = (id: string, pct: number) => bar && setState((s) => ({
    ...s,
    trades: s.trades.flatMap((t) => (t.id === id ? splitTrade(t, pct, bar.c, bar.t, `${bar.t.toString(36)}${Math.random().toString(36).slice(2, 7)}`) : [t])),
  }));
  // Every open position closed at the last price, every pending order cancelled.
  const closeAll = () => bar && setState((s) => ({
    ...s,
    trades: s.trades.filter((t) => !t.pending).map((t) => (t.exit == null ? { ...t, exit: bar.c, closeT: bar.t, result: "manual" as const } : t)),
  }));
  const breakEven = (id: string) => setState((s) => ({ ...s, trades: s.trades.map((t) => (t.id === id && t.exit == null ? { ...t, sl: t.entry } : t)) }));
  // Dragging a stop or target on the chart. It stays on the right side of the price so it can't fill instantly.
  const moveLevel = (id: string, which: "sl" | "tp", price: number) => {
    if (!bar) return;
    const gap = inst.pip / 10;
    setState((s) => ({
      ...s,
      trades: s.trades.map((t) => {
        if (t.id !== id || t.exit != null) return t;
        const below = (t.side === "buy") === (which === "sl");
        const ref = t.pending ? t.entry : bar.c; // a pending order's levels are measured from its entry
        const v = +(below ? Math.min(price, ref - gap) : Math.max(price, ref + gap)).toFixed(inst.digits);
        return which === "sl" ? { ...t, sl: v } : { ...t, tp: v };
      }),
    }));
  };
  const removeTrade = (id: string) => setState((s) => ({ ...s, trades: s.trades.filter((t) => t.id !== id) }));
  // Tap a trade on the chart: close it (or cancel the order), add or remove its target, move the stop to break-even.
  const tradeActions = {
    editable: () => true,
    keepStop: true,
    breakEven,
    partial: partialClose,
    closeAll,
    close: (id: string) => (trades.find((t) => t.id === id)?.pending ? cancelOrder(id) : closeTrade(id)),
    setLevel: (id: string, which: "sl" | "tp", price: number | null) => {
      if (price != null) moveLevel(id, which, price);
      else if (which === "tp") setState((s) => ({ ...s, trades: s.trades.map((t) => (t.id === id && t.exit == null ? { ...t, tp: null } : t)) }));
    },
  };

  const progress = candles.length && bar ? Math.max(0, bar.t - startT) : 0;

  const controls = (
    <div ref={ctlRef} className={`pl-bt-controls ${floatCtl ? "is-floating" : ""}`}
      style={floatCtl ? { left: `${ctlPos.x * 100}%`, top: `${ctlPos.y * 100}%`, transform: `translate(${-ctlPos.x * 100}%, ${-ctlPos.y * 100}%)` } : undefined}>
      {floatCtl && (
        <span className="pl-bt-grip" role="button" tabIndex={0} aria-label={tr("Drag to move the replay buttons")} title={tr("Drag to move the replay buttons")}
          onPointerDown={(e) => {
            const box = ctlRef.current?.getBoundingClientRect();
            if (!box) return;
            e.currentTarget.setPointerCapture(e.pointerId);
            ctlDrag.current = { dx: e.clientX - box.left, dy: e.clientY - box.top };
          }}
          onPointerMove={(e) => { if (!ctlDrag.current) return; const p = placeCtl(e.clientX, e.clientY); if (p) setCtlPos(p); }}
          onPointerUp={(e) => { const p = placeCtl(e.clientX, e.clientY); ctlDrag.current = null; if (p) { setCtlPos(p); saveCtl(p); } }}
          onPointerCancel={() => { ctlDrag.current = null; }}>
          <svg viewBox="0 0 12 20" width="10" height="18" aria-hidden><g fill="currentColor"><circle cx="3" cy="4" r="1.6" /><circle cx="9" cy="4" r="1.6" /><circle cx="3" cy="10" r="1.6" /><circle cx="9" cy="10" r="1.6" /><circle cx="3" cy="16" r="1.6" /><circle cx="9" cy="16" r="1.6" /></g></svg>
        </span>
      )}
      <button type="button" className={`pl-bt-ctl pl-bt-rew ${picking ? "is-on" : ""}`} onClick={() => { setPicking((p) => !p); setPlaying(false); setRewindMsg(null); }} disabled={!bar}
        aria-pressed={picking} title={tr("Go back in time: pick a candle or a date")} aria-label={tr("Go back in time: pick a candle or a date")}>⟲</button>
      <button type="button" className="pl-bt-ctl" onClick={() => stepBack(1)} disabled={!bar || ci <= 0} title={tr("One bar back")} aria-label={tr("One bar back")}>−1</button>
      <button type="button" className={`pl-bt-play ${playing ? "is-on" : ""}`} onClick={() => setPlaying((p) => !p)} disabled={!bar || atEnd} aria-label={playing ? tr("Pause") : tr("Play")}>{playing ? "❚❚" : "▶"}</button>
      <button type="button" className="pl-bt-ctl" onClick={() => step(1)} disabled={!bar || atEnd} title={`+1 ${tr("bar")}`} aria-label={`+1 ${tr("bar")}`}>{floatCtl ? "+1" : `+1 ${tr("bar")}`}</button>
      <button type="button" className="pl-bt-ctl" onClick={() => step(10)} disabled={!bar || atEnd}>+10</button>
      <button type="button" className="pl-bt-ctl" onClick={() => step(Math.max(1, Math.round(DAY / spec.seconds)))} disabled={!bar || atEnd || isDayTf(tf)} title={`+1 ${tr("day")}`} aria-label={`+1 ${tr("day")}`}>{floatCtl ? `+1${tr("d")}` : `+1 ${tr("day")}`}</button>
      {floatCtl
        ? <button type="button" className="pl-bt-ctl pl-bt-speed" onClick={() => setSpeed((s) => (s === "1×" ? "2×" : s === "2×" ? "4×" : s === "4×" ? "8×" : "1×"))} title={tr("Speed")} aria-label={`${tr("Speed")} ${speed}`}>{speed}</button>
        : <Segmented label={__t("Speed")} options={["1×", "2×", "4×", "8×"] as const} value={speed} onChange={setSpeed} />}
      {floatCtl && (
        <button type="button" className="pl-bt-dock" onClick={() => { setCtlHidden(true); saveCtl({ hidden: true }); }} title={tr("Hide the replay buttons")} aria-label={tr("Hide the replay buttons")}>
          <svg viewBox="0 0 20 20" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden><path d="M5 8l5 5 5-5" /></svg>
        </button>
      )}
      <button type="button" className="pl-bt-dock" onClick={() => { const f = !floatCtl; setFloatCtl(f); saveCtl({ float: f }); }}
        title={floatCtl ? tr("Put the replay buttons under the chart") : tr("Float the replay buttons over the chart")} aria-label={floatCtl ? tr("Put the replay buttons under the chart") : tr("Float the replay buttons over the chart")}>
        {floatCtl
          ? <svg viewBox="0 0 20 20" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" aria-hidden><rect x="3" y="3" width="14" height="14" rx="2" /><path d="M3 13h14" /></svg>
          : <svg viewBox="0 0 20 20" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" aria-hidden><rect x="3" y="3" width="14" height="14" rx="2" /><rect x="6" y="9" width="8" height="4" rx="1" /></svg>}
      </button>
    </div>
  );

  const showCtl = (
    <button type="button" className={`pl-bt-ctl-show ${playing ? "is-playing" : ""}`} onClick={() => { setCtlHidden(false); saveCtl({ hidden: false }); }}
      title={tr("Show the replay buttons")} aria-label={tr("Show the replay buttons")}>
      <span aria-hidden>{playing ? "❚❚" : "▶"}</span> {tr("Replay")}
      <svg viewBox="0 0 20 20" width="12" height="12" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden><path d="M5 12l5-5 5 5" /></svg>
    </button>
  );

  return (
    <div className="pl-bt-replay">
      <div className="pl-bt-top">
        <button type="button" className="pl-btn" onClick={onExit}>← {tr("Sessions")}</button>
        <div className="pl-bt-title">
          <b>{session.name}</b>
          <span className="pl-bt-tag">{inst.id} · {TF_LABEL[tf]}</span>
          <span className={`pl-bt-save is-${save}`}>{save === "saved" ? `✓ ${tr("Saved")}` : save === "saving" ? tr("Saving…") : save === "dirty" ? "•" : tr("Not saved — check your connection")}</span>
        </div>
        <div className="pl-bt-kpis">
          <span><em>{tr("Balance")}</em><b>{money(stats.balance)}</b></span>
          <span><em>{tr("Equity")}</em><b className={tone(floating)}>{money(stats.balance + floating)}</b></span>
          <span><em>{tr("Net")}</em><b className={tone(stats.net)}>{money(stats.net, true)}</b></span>
        </div>
      </div>

      <div className="pl-bt-layout">
        <div className="pl-bt-stage">
          <div className={`pl-card pl-bt-chart-card ${full ? "is-full" : ""} ${floatCtl ? "has-float" : ""}`} role={full ? "dialog" : undefined} aria-modal={full || undefined} aria-label={full ? `${inst.id} ${tf}` : undefined}>
            {full && bar && (
              <div className="pl-bt-fs-bar">
                <b>{inst.id}</b>
                {tfPicker}
                <span className={tone(floating)}>{tr("Equity")} {money(stats.balance + floating)}</span>
                <button type="button" className="pl-btn pl-bt-fs-close" onClick={() => setFull(false)} aria-label={tr("Exit full screen")}>✕</button>
              </div>
            )}
            {!full && bar && tfPicker}
            {picking && bar && (
              <div className="pl-bt-rewind" role="region" aria-label={tr("Go back in time")}>
                <span className="pl-bt-rewind-ico" aria-hidden>⟲</span>
                <span className="pl-bt-rewind-txt"><b>{tr("Go back in time")}</b><small>{tr("Tap a candle on the chart to restart the replay from it, or pick a date.")}</small></span>
                <form className="pl-bt-rewind-date" onSubmit={(e) => { e.preventDefault(); void goToDate(); }}>
                  <input type="date" value={rewindDate} max={new Date(bar.t * 1000).toISOString().slice(0, 10)} onChange={(e) => setRewindDate(e.target.value)} aria-label={tr("Date")} />
                  <button type="submit" className="pl-btn" disabled={!rewindDate}>{tr("Go")}</button>
                </form>
                <button type="button" className="pl-bt-rewind-x" onClick={() => setPicking(false)} aria-label={tr("Cancel")}>✕</button>
                {rewindMsg && <p className="pl-bt-rewind-msg">{rewindMsg}</p>}
              </div>
            )}
            {loadErr ? <Empty>{loadErr}</Empty> : !bar ? <div className="pl-shimmer" style={{ height: 460, borderRadius: 14 }} /> : (
              <div ref={cardRef} className={`pl-bt-chart-wrap ${full ? "pl-bt-fs-chart" : ""}`}>
                <div className={`pl-live-split ${panel ? "has-panel" : ""} ${full ? "is-full" : ""}`}>
                <div className={full ? "pl-bt-fs-chart" : "pl-live-chartcol"}>
                <ChartBoundary fallback={
                  <ReplayChart candles={candles} ci={ci} trades={trades} inst={inst} tf={tf} startT={startT} drawings={drawings} setDrawings={setDrawings} onLevel={moveLevel}
                    onPlaceOrder={placeOrder} fill={full} onFullscreen={() => setFull((f) => !f)} />
                }>
                  <ReplayChartTV candles={candles} ci={ci} trades={trades} inst={inst} tf={tf} startT={startT} drawings={drawings} setDrawings={setDrawings} onLevel={moveLevel}
                    onPlaceOrder={placeOrder} fill={full} onFullscreen={() => setFull((f) => !f)} riskAmount={riskAmount} accountSize={stats.balance}
                    overlay={floatCtl ? (ctlHidden ? showCtl : controls) : undefined}
                    onHover={panel === "data" ? setHoverBar : undefined} events={chartEvents}
                    tradeActions={tradeActions} pickBar={{ active: picking, onPick: (t) => { void rewindTo(t).then((ok) => { if (ok) setPicking(false); }); } }} quickTrade={{ buy: () => place("buy"), sell: () => place("sell"), disabled: !bar || (!(slPips > 0) && !drawnPosition("buy") && !drawnPosition("sell")), note: `${riskPct}% · SL ${slPips}${useTp && tpPips > 0 ? ` · TP ${tpPips}` : ""}` }} />
                </ChartBoundary>
                </div>
                <WatchPanel tabs={BT_TABS} tab={panel} onTab={setPanel} current={inst.id} livePrice={null} extras={[]} onPick={() => {}}
                  drawings={drawings} setDrawings={setDrawings} candles={pastCandles} dataIndex={Math.min(hoverBar ?? ci, ci)} inst={inst} tf={tf} timeZone="UTC" currencies={calCcys}
                  replayCalendar={{ events: calEvents, at: barT, error: cal?.error ?? null, onChart: calOnChart, setOnChart: setCalOnChart }} />
                </div>
              </div>
            )}
            {!floatCtl && controls}
            <div className="pl-bt-timeline">
              <span>{bar ? when(bar.t, tf, true) : "—"}</span>
              <em>{progress ? `${tr("Day")} ${Math.floor(progress / DAY) + 1} ${tr("of the replay")}` : tr("Start")}</em>
              {atEnd && <b>{tr("End of available data")}</b>}
            </div>
          </div>
        </div>

        <div className="pl-bt-side-col">
          <Card title={__t("Order ticket")} info={__t("Market orders fill at the close of the last candle. Stops are checked before targets when one candle touches both, so results stay honest.")}>
            <div className="pl-bt-price">
              <span>{<T>{inst.label}</T>}</span>
              <b>{bar ? bar.c.toFixed(inst.digits) : "—"}</b>
            </div>
            <div className="pl-bt-ticket">
              <label><span>{tr("Risk")} %</span><input type="number" inputMode="decimal" min={0.01} max={10} step={0.25} value={riskPct} onChange={(e) => setRiskPct(Math.min(10, Math.max(0.01, Number(e.target.value) || 0.01)))} /></label>
              <label><span>{tr("Stop")} ({tr("pips")})</span><input type="number" inputMode="decimal" min={0.1} step="any" value={slPips} onChange={(e) => setSlPips(Number(e.target.value))} /></label>
              <label className={useTp ? "" : "is-off"}>
                <span><input type="checkbox" checked={useTp} onChange={(e) => setUseTp(e.target.checked)} /> {tr("Target")} ({tr("pips")})</span>
                <input type="number" inputMode="decimal" min={0.1} step="any" value={tpPips} disabled={!useTp} onChange={(e) => setTpPips(Number(e.target.value))} />
              </label>
            </div>
            <div className="pl-bt-rr">
              <span>{tr("Risking")} <b>{money(riskAmount)}</b></span>
              {useTp && slPips > 0 && <span>R:R <b>1 : {(tpPips / slPips).toFixed(2)}</b></span>}
              {useTp && <span>{tr("Target")} <b className="pl-up">{money(riskAmount * (tpPips / (slPips || 1)), true)}</b></span>}
            </div>
            <div className="pl-bt-buttons">
              <button type="button" className="pl-bt-sell" onClick={() => place("sell")} disabled={!bar || (!(slPips > 0) && !drawnPosition("sell"))}>
                <span>{tr("Sell")}</span><b>{bar?.c.toFixed(inst.digits)}</b>
              </button>
              <button type="button" className="pl-bt-buy" onClick={() => place("buy")} disabled={!bar || (!(slPips > 0) && !drawnPosition("buy"))}>
                <span>{tr("Buy")}</span><b>{bar?.c.toFixed(inst.digits)}</b>
              </button>
            </div>
            {pendingTrades.length > 0 && bar && (
              <div className="pl-bt-open">
                <div className="pl-bt-open-head">{tr("Pending orders")} <b>{pendingTrades.length}</b></div>
                {pendingTrades.map((t) => (
                  <div key={t.id} className="pl-bt-pos is-pending">
                    <div>
                      <span className={`pl-bt-side is-${t.side}`}>{tr(`${t.side === "buy" ? "Buy" : "Sell"} ${t.pending}`)}</span>
                      <em>@ {t.entry.toFixed(inst.digits)}</em>
                      <b>{(Math.abs(t.entry - bar.c) / inst.pip).toFixed(1)} {tr("pips away")}</b>
                    </div>
                    <div className="pl-bt-pos-actions">
                      <small><T>{"SL"}</T>{" "}{t.sl.toFixed(inst.digits)}{t.tp != null && <T>{` · TP ${t.tp.toFixed(inst.digits)}`}</T>}</small>
                      <button type="button" className="pl-btn" onClick={() => cancelOrder(t.id)}>{tr("Cancel")}</button>
                    </div>
                  </div>
                ))}
              </div>
            )}
            {openTrades.length > 0 && bar && (
              <div className="pl-bt-open">
                <div className="pl-bt-open-head">
                  {tr("Open positions")} <b className={tone(floating)}>{money(floating, true)}</b>
                  {openTrades.length + pendingTrades.length >= 2 && (
                    <button type="button" className="pl-btn pl-bt-closeall" onClick={() => {
                      void askConfirm(tr("Close all {n} positions and orders on this chart?").replace("{n}", String(openTrades.length + pendingTrades.length)), { ok: "Close all", danger: true }).then((ok) => { if (ok) closeAll(); });
                    }}>{tr("Close all")}</button>
                  )}
                </div>
                {openTrades.map((t) => {
                  const r = rMultiple(t, bar.c);
                  return (
                    <div key={t.id} className="pl-bt-pos">
                      <div>
                        <span className={`pl-bt-side is-${t.side}`}>{t.side === "buy" ? tr("Buy") : tr("Sell")}{t.part != null ? ` ${Math.round(t.part * 100)}%` : ""}</span>
                        <em>@ {t.entry.toFixed(inst.digits)}</em>
                        <b className={tone(r)}>{signed(r, 2)}R · {money(pnlOf(t, bar.c), true)}</b>
                      </div>
                      <div className="pl-bt-pos-actions">
                        <small><T>{"SL"}</T>{" "}{t.sl.toFixed(inst.digits)}{t.tp != null && <T>{` · TP ${t.tp.toFixed(inst.digits)}`}</T>}</small>
                        <button type="button" className="pl-btn" disabled={t.sl === t.entry || r <= 0} onClick={() => breakEven(t.id)}>{tr("Break-even")}</button>
                        <button type="button" className="pl-btn" onClick={() => partialClose(t.id, 50)}>{tr("Close")} 50%</button>
                        <button type="button" className="pl-btn" onClick={() => closeTrade(t.id)}>{tr("Close")}</button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </Card>

          <Card title={__t("Session stats")}>
            <div className="pl-bt-stats">
              <span><em>{tr("Trades")}</em><b>{stats.trades}</b></span>
              <span><em>{tr("Win rate")}</em><b>{stats.trades ? `${Math.round(stats.winRate * 100)}%` : "—"}</b></span>
              <span><em>{tr("Profit factor")}</em><b>{stats.trades ? (stats.profitFactor == null ? "∞" : stats.profitFactor.toFixed(2)) : "—"}</b></span>
              <span><em>{tr("Avg R")}</em><b className={tone(stats.avgR)}>{stats.trades ? signed(stats.avgR, 2) : "—"}</b></span>
              <span><em>{tr("Total R")}</em><b className={tone(stats.totalR)}>{signed(stats.totalR, 1)}</b></span>
              <span><em>{tr("Max drawdown")}</em><b className={stats.maxDrawdown > 0 ? "pl-down" : ""}>{(stats.maxDrawdown * 100).toFixed(1)}%</b></span>
              <span><em>{tr("Best")}</em><b className="pl-up">{money(stats.best, true)}</b></span>
              <span><em>{tr("Worst")}</em><b className={stats.worst < 0 ? "pl-down" : ""}>{money(stats.worst, true)}</b></span>
            </div>
            <div className="pl-bt-equity">
              <em>{tr("Equity curve")}</em>
              <EquitySpark points={stats.equity.map((e) => e.v)} height={70} />
            </div>
            <p className="pl-bt-hint">{tr("Tip: Space plays or pauses, → reveals the next candle (Shift+→ for 10).")}</p>
          </Card>
        </div>

        <div className="pl-bt-trades">
          <Card title={__t("Trades")} right={<span className="pl-perf-meta">{trades.length}</span>}>
            {trades.length === 0 ? <Empty>{tr("No trades yet. Read the chart, then Buy or Sell from the ticket.")}</Empty> : (
              <div className="pl-bt-table-wrap">
                <table className="pl-bt-table">
                  <thead>
                    <tr><th>#</th><th>{tr("Side")}</th><th>{tr("Opened")}</th><th>{tr("Entry")}</th><th>{tr("Exit")}</th><th>{tr("Result")}</th><th>{tr("Pips")}</th><th>R</th><th>P&amp;L</th><th /></tr>
                  </thead>
                  <tbody>
                    {[...trades].reverse().map((t, i) => {
                      const px = t.exit ?? bar?.c ?? t.entry;
                      const p = pnlOf(t, px);
                      return (
                        <tr key={t.id} className={t.exit == null ? (t.pending ? "is-pending" : "is-open") : ""}>
                          <td>{trades.length - i}</td>
                          <td><span className={`pl-bt-side is-${t.side}`}>{t.side === "buy" ? tr("Buy") : tr("Sell")}{t.part != null ? ` ${Math.round(t.part * 100)}%` : ""}</span></td>
                          <td>{when(t.openT, tf)}</td>
                          <td>{t.entry.toFixed(inst.digits)}</td>
                          <td>{t.exit != null ? t.exit.toFixed(inst.digits) : <em>{t.pending ? tr(`${t.pending} order`) : tr("open")}</em>}</td>
                          <td>{t.result ? <span className={`pl-bt-res is-${t.result}`}>{t.result === "tp" ? <T>{"TP"}</T> : t.result === "sl" ? <T>{"SL"}</T> : t.result === "be" ? <T>{"BE"}</T> : tr("Manual")}</span> : "—"}</td>
                          {t.pending ? <><td>—</td><td>—</td><td>—</td></> : (
                            <>
                              <td className={tone(pipsOf(t, px, inst.pip))}>{signed(pipsOf(t, px, inst.pip))}</td>
                              <td className={tone(rMultiple(t, px))}>{signed(rMultiple(t, px), 2)}</td>
                              <td className={tone(p)}><b>{money(p, true)}</b></td>
                            </>
                          )}
                          <td>{(t.exit != null || t.pending) && <button type="button" className="pl-bt-icon" aria-label={tr("Delete")} onClick={() => removeTrade(t.id)}>×</button>}</td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </Card>
        </div>
      </div>
    </div>
  );
}
