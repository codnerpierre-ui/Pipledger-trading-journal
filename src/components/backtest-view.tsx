"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  BT_BY_ID, BT_INSTRUMENTS, BT_TIMEFRAMES, CONTEXT_BARS, backtestStats, hitInBar, pipsOf, pnlOf, rMultiple,
  type BtInstrument, type BtTimeframe, type BtTrade, type Candle, type Side,
} from "@/lib/backtest";
import { niceTicks } from "./dashboard/charts";
import { Card, Empty, Segmented, useSize } from "./dashboard/ui";
import { useT } from "./prefs";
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
  updatedAt: string;
}

const DAY = 86400;
const GROUPS = [...new Set(BT_INSTRUMENTS.map((i) => i.group))];
const money = (v: number, sign = false) => `${sign && v > 0 ? "+" : v < 0 ? "−" : ""}$${Math.abs(v).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const signed = (v: number, d = 1) => `${v > 0 ? "+" : ""}${v.toFixed(d)}`;
const tone = (v: number) => (v > 0 ? "pl-up" : v < 0 ? "pl-down" : "");

function when(t: number, tf: BtTimeframe, withYear = false) {
  const d = new Date(t * 1000);
  const date = d.toLocaleDateString("en-US", { month: "short", day: "numeric", year: withYear || tf === "D1" ? "numeric" : undefined, timeZone: "UTC" });
  if (tf === "D1") return date;
  return `${date} ${d.toLocaleTimeString("en-US", { hour: "2-digit", minute: "2-digit", hour12: false, timeZone: "UTC" })}`;
}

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
  const tr = useT();
  const [confirm, setConfirm] = useState<string | null>(null);
  return (
    <div className="pl-bt-home">
      <NewSession onCreated={(s) => { onChange(); onOpen(s); }} />
      <Card title="Your sessions" info="Each session keeps its own replay position, trades and results. Pick up where you left off at any time.">
        {error ? <Empty>{error}</Empty> : !sessions ? <div className="pl-shimmer" style={{ height: 160, borderRadius: 14 }} /> : sessions.length === 0 ? (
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

function NewSession({ onCreated }: { onCreated: (s: Session) => void }) {
  const tr = useT();
  const [symbol, setSymbol] = useState("EURUSD");
  const [tf, setTf] = useState<BtTimeframe>("H1");
  const [date, setDate] = useState(() => new Date(Date.now() - 45 * DAY * 1000).toISOString().slice(0, 10));
  const [balance, setBalance] = useState("10000");
  const [risk, setRisk] = useState("1");
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const oldest = new Date(Date.now() - BT_TIMEFRAMES[tf].maxAgeDays * DAY * 1000).toISOString().slice(0, 10);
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
    <Card title="New replay session" className="pl-bt-new" info="Pick where to start. The chart opens at that date and hides everything after it; you reveal one candle at a time and trade as if it were live.">
      <form onSubmit={submit} className="pl-bt-form">
        <label>
          <span>{tr("Market")}</span>
          <select value={symbol} onChange={(e) => setSymbol(e.target.value)}>
            {GROUPS.map((g) => (
              <optgroup key={g} label={tr(g)}>
                {BT_INSTRUMENTS.filter((i) => i.group === g).map((i) => <option key={i.id} value={i.id}>{i.label}</option>)}
              </optgroup>
            ))}
          </select>
        </label>
        <div className="pl-bt-field">
          <span>{tr("Timeframe")}</span>
          <Segmented label="Timeframe" options={Object.keys(BT_TIMEFRAMES) as BtTimeframe[]} value={tf} onChange={(v) => { setTf(v); const o = new Date(Date.now() - BT_TIMEFRAMES[v].maxAgeDays * DAY * 1000).toISOString().slice(0, 10); if (date < o) setDate(o); }} />
        </div>
        <label>
          <span>{tr("Start date")}</span>
          <input type="date" value={date} min={oldest} max={latest} onChange={(e) => setDate(e.target.value)} required />
          <small>{tf} · {tr("history from")} {oldest}</small>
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
        {error && <p className="pl-form-error">{error}</p>}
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

/** Reveal `n` more bars, closing trades whose stop or target is hit. */
function advance(candles: Candle[], ci: number, trades: BtTrade[], n: number): { ci: number; trades: BtTrade[] } {
  let i = ci;
  let out = trades;
  for (let k = 0; k < n && i < candles.length - 1; k++) {
    i++;
    const bar = candles[i];
    if (!out.some((t) => t.exit == null)) continue;
    out = out.map((t) => {
      if (t.exit != null || t.openT >= bar.t) return t;
      const hit = hitInBar(t, bar);
      return hit ? { ...t, exit: hit.exit, closeT: bar.t, result: hit.result } : t;
    });
  }
  return { ci: i, trades: out };
}

function Replay({ session, onExit }: { session: Session; onExit: () => void }) {
  const tr = useT();
  const inst = BT_BY_ID.get(session.symbol) as BtInstrument;
  const tf = session.timeframe;
  const spec = BT_TIMEFRAMES[tf];
  const startT = Math.floor(new Date(session.startAt).getTime() / 1000);

  const [candles, setCandles] = useState<Candle[]>([]);
  const [loadErr, setLoadErr] = useState<string | null>(null);
  const [state, setState] = useState<{ ci: number; trades: BtTrade[] }>({ ci: -1, trades: session.trades });
  const [riskPct, setRiskPct] = useState(session.riskPct);
  const [slPips, setSlPips] = useState(() => (inst.pip >= 1 ? 50 : inst.pip === 0.1 ? 100 : 20));
  const [tpPips, setTpPips] = useState(() => (inst.pip >= 1 ? 100 : inst.pip === 0.1 ? 200 : 40));
  const [useTp, setUseTp] = useState(true);
  const [playing, setPlaying] = useState(false);
  const [speed, setSpeed] = useState<"1×" | "2×" | "4×" | "8×">("2×");
  const [zoom, setZoom] = useState<"60" | "120" | "240">("120");
  const [save, setSave] = useState<SaveState>("saved");
  const exhausted = useRef(false);
  const loadingMore = useRef(false);
  const { ci, trades } = state;
  const bar = ci >= 0 ? candles[ci] : undefined;

  // First load: some history before the start for context, and a stretch after it.
  useEffect(() => {
    let alive = true;
    const from = Math.min(startT, session.cursorT) - Math.ceil(CONTEXT_BARS * spec.seconds * (tf === "D1" ? 1.5 : 1.6));
    const to = Math.max(startT, session.cursorT) + spec.spanDays * DAY;
    api<{ candles: Candle[] }>(`/api/backtest/candles?symbol=${inst.id}&tf=${tf}&from=${from}&to=${to}`)
      .then(({ candles: c }) => {
        if (!alive) return;
        if (c.length === 0) { setLoadErr(tr("No candles for this date. Try a later start date.")); return; }
        let idx = -1;
        for (let i = 0; i < c.length; i++) if (c[i].t <= session.cursorT) idx = i;
        setCandles(c);
        setState((s) => ({ ...s, ci: Math.max(idx, Math.min(c.length - 1, 1)) }));
      })
      .catch((e) => alive && setLoadErr((e as Error).message));
    return () => { alive = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Keep data ahead of the replay.
  useEffect(() => {
    if (ci < 0 || exhausted.current || loadingMore.current || ci < candles.length - 30) return;
    loadingMore.current = true;
    const last = candles[candles.length - 1].t;
    api<{ candles: Candle[] }>(`/api/backtest/candles?symbol=${inst.id}&tf=${tf}&from=${last + 1}&to=${last + spec.spanDays * DAY}`)
      .then(({ candles: more }) => {
        const fresh = more.filter((k) => k.t > last);
        if (fresh.length === 0) exhausted.current = true;
        else setCandles((c) => [...c, ...fresh]);
      })
      .catch(() => {})
      .finally(() => { loadingMore.current = false; });
  }, [ci, candles, inst.id, tf, spec.spanDays]);

  const atEnd = ci >= candles.length - 1 && exhausted.current;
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
  const payload = useMemo(() => (bar ? JSON.stringify({ cursorT: bar.t, trades, riskPct }) : null), [bar, trades, riskPct]);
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
  const openTrades = trades.filter((t) => t.exit == null);
  const floating = bar ? openTrades.reduce((a, t) => a + pnlOf(t, bar.c), 0) : 0;
  const riskAmount = Math.round(stats.balance * riskPct) / 100;

  const place = (side: Side) => {
    if (!bar || !(slPips > 0)) return;
    const dir = side === "buy" ? 1 : -1;
    const entry = bar.c;
    const sl = +(entry - dir * slPips * inst.pip).toFixed(inst.digits);
    const tp = useTp && tpPips > 0 ? +(entry + dir * tpPips * inst.pip).toFixed(inst.digits) : null;
    const t: BtTrade = { id: `${bar.t.toString(36)}${Math.random().toString(36).slice(2, 7)}`, side, entry, sl, sl0: sl, tp, risk: riskAmount, openT: bar.t };
    setState((s) => ({ ...s, trades: [...s.trades, t] }));
  };
  const closeTrade = (id: string) => bar && setState((s) => ({ ...s, trades: s.trades.map((t) => (t.id === id && t.exit == null ? { ...t, exit: bar.c, closeT: bar.t, result: "manual" as const } : t)) }));
  const breakEven = (id: string) => setState((s) => ({ ...s, trades: s.trades.map((t) => (t.id === id && t.exit == null ? { ...t, sl: t.entry } : t)) }));
  const removeTrade = (id: string) => setState((s) => ({ ...s, trades: s.trades.filter((t) => t.id !== id) }));

  const progress = candles.length && bar ? Math.max(0, bar.t - startT) : 0;

  return (
    <div className="pl-bt-replay">
      <div className="pl-bt-top">
        <button type="button" className="pl-btn" onClick={onExit}>← {tr("Sessions")}</button>
        <div className="pl-bt-title">
          <b>{session.name}</b>
          <span className="pl-bt-tag">{inst.id} · {tf}</span>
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
          <div className="pl-card pl-bt-chart-card">
            {loadErr ? <Empty>{loadErr}</Empty> : !bar ? <div className="pl-shimmer" style={{ height: 460, borderRadius: 14 }} /> : (
              <CandleChart candles={candles} ci={ci} trades={trades} inst={inst} tf={tf} bars={Number(zoom)} startT={startT} />
            )}
            <div className="pl-bt-controls">
              <button type="button" className={`pl-bt-play ${playing ? "is-on" : ""}`} onClick={() => setPlaying((p) => !p)} disabled={!bar || atEnd} aria-label={playing ? tr("Pause") : tr("Play")}>{playing ? "❚❚" : "▶"}</button>
              <button type="button" className="pl-bt-ctl" onClick={() => step(1)} disabled={!bar || atEnd}>+1 {tr("bar")}</button>
              <button type="button" className="pl-bt-ctl" onClick={() => step(10)} disabled={!bar || atEnd}>+10</button>
              <button type="button" className="pl-bt-ctl" onClick={() => step(Math.max(1, Math.round(DAY / spec.seconds)))} disabled={!bar || atEnd || tf === "D1"}>+1 {tr("day")}</button>
              <Segmented label="Speed" options={["1×", "2×", "4×", "8×"] as const} value={speed} onChange={setSpeed} />
              <span className="pl-bt-spacer" />
              <Segmented label="Zoom" options={["60", "120", "240"] as const} value={zoom} onChange={setZoom} />
            </div>
            <div className="pl-bt-timeline">
              <span>{bar ? when(bar.t, tf, true) : "—"}</span>
              <em>{progress ? `${tr("Day")} ${Math.floor(progress / DAY) + 1} ${tr("of the replay")}` : tr("Start")}</em>
              {atEnd && <b>{tr("End of available data")}</b>}
            </div>
          </div>
        </div>

        <div className="pl-bt-side-col">
          <Card title="Order ticket" info="Market orders fill at the close of the last candle. Stops are checked before targets when one candle touches both, so results stay honest.">
            <div className="pl-bt-price">
              <span>{inst.label}</span>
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
              <button type="button" className="pl-bt-sell" onClick={() => place("sell")} disabled={!bar || !(slPips > 0)}>
                <span>{tr("Sell")}</span><b>{bar?.c.toFixed(inst.digits)}</b>
              </button>
              <button type="button" className="pl-bt-buy" onClick={() => place("buy")} disabled={!bar || !(slPips > 0)}>
                <span>{tr("Buy")}</span><b>{bar?.c.toFixed(inst.digits)}</b>
              </button>
            </div>
            {openTrades.length > 0 && bar && (
              <div className="pl-bt-open">
                <div className="pl-bt-open-head">{tr("Open positions")} <b className={tone(floating)}>{money(floating, true)}</b></div>
                {openTrades.map((t) => {
                  const r = rMultiple(t, bar.c);
                  return (
                    <div key={t.id} className="pl-bt-pos">
                      <div>
                        <span className={`pl-bt-side is-${t.side}`}>{t.side === "buy" ? tr("Buy") : tr("Sell")}</span>
                        <em>@ {t.entry.toFixed(inst.digits)}</em>
                        <b className={tone(r)}>{signed(r, 2)}R · {money(pnlOf(t, bar.c), true)}</b>
                      </div>
                      <div className="pl-bt-pos-actions">
                        <small>SL {t.sl.toFixed(inst.digits)}{t.tp != null && ` · TP ${t.tp.toFixed(inst.digits)}`}</small>
                        <button type="button" className="pl-btn" disabled={t.sl === t.entry || r <= 0} onClick={() => breakEven(t.id)}>{tr("Break-even")}</button>
                        <button type="button" className="pl-btn" onClick={() => closeTrade(t.id)}>{tr("Close")}</button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </Card>

          <Card title="Session stats">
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
          <Card title="Trades" right={<span className="pl-perf-meta">{trades.length}</span>}>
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
                        <tr key={t.id} className={t.exit == null ? "is-open" : ""}>
                          <td>{trades.length - i}</td>
                          <td><span className={`pl-bt-side is-${t.side}`}>{t.side === "buy" ? tr("Buy") : tr("Sell")}</span></td>
                          <td>{when(t.openT, tf)}</td>
                          <td>{t.entry.toFixed(inst.digits)}</td>
                          <td>{t.exit != null ? t.exit.toFixed(inst.digits) : <em>{tr("open")}</em>}</td>
                          <td>{t.result ? <span className={`pl-bt-res is-${t.result}`}>{t.result === "tp" ? "TP" : t.result === "sl" ? "SL" : t.result === "be" ? "BE" : tr("Manual")}</span> : "—"}</td>
                          <td className={tone(pipsOf(t, px, inst.pip))}>{signed(pipsOf(t, px, inst.pip))}</td>
                          <td className={tone(rMultiple(t, px))}>{signed(rMultiple(t, px), 2)}</td>
                          <td className={tone(p)}><b>{money(p, true)}</b></td>
                          <td>{t.exit != null && <button type="button" className="pl-bt-icon" aria-label={tr("Delete")} onClick={() => removeTrade(t.id)}>×</button>}</td>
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

/* ── Candlestick chart ────────────────────────────────────────────── */

function CandleChart({ candles, ci, trades, inst, tf, bars, startT }: { candles: Candle[]; ci: number; trades: BtTrade[]; inst: BtInstrument; tf: BtTimeframe; bars: number; startT: number }) {
  const [ref, size] = useSize<HTMLDivElement>();
  const [hover, setHover] = useState<number | null>(null);
  const compact = size.width > 0 && size.width < 560;
  const height = compact ? 360 : 460;
  const padL = 8;
  const padR = compact ? 62 : 76;
  const padT = 30;
  const padB = 24;
  const ahead = Math.max(4, Math.round(bars * 0.08)); // empty space on the right, where the future is
  const first = Math.max(0, ci + 1 - bars);
  const view = candles.slice(first, ci + 1);
  const slots = bars + ahead;
  const w = Math.max(0, size.width - padL - padR);
  const h = height - padT - padB;
  const slot = w / slots;
  const open = trades.filter((t) => t.exit == null);
  let lo = Math.min(...view.map((k) => k.l));
  let hi = Math.max(...view.map((k) => k.h));
  for (const t of open) {
    lo = Math.min(lo, t.sl, t.tp ?? lo);
    hi = Math.max(hi, t.sl, t.tp ?? hi);
  }
  const pad = (hi - lo) * 0.06 || hi * 0.001;
  lo -= pad;
  hi += pad;
  const ticks = niceTicks(lo, hi, compact ? 5 : 7).filter((v) => v >= lo && v <= hi);
  const x = (i: number) => padL + (i - first + 0.5) * slot;
  const y = (v: number) => padT + h - ((v - lo) / (hi - lo || 1)) * h;
  const bodyW = Math.max(1, Math.min(14, slot * 0.68));
  const last = candles[ci];
  const shown = hover != null && candles[hover] ? candles[hover] : last;
  const indexOf = (t: number) => {
    for (let i = ci; i >= first; i--) if (candles[i].t <= t) return i;
    return -1;
  };
  const closedInView = trades.filter((t) => t.exit != null && t.closeT! >= (view[0]?.t ?? 0) && t.closeT! <= last.t);
  const startIdx = indexOf(startT);
  const labelEvery = Math.max(1, Math.ceil(slots / Math.max(2, Math.floor(w / 110))));
  const fmt = (v: number) => v.toFixed(inst.digits);
  const chg = shown.c - shown.o;

  const levels: { v: number; cls: string; text: string }[] = [];
  for (const t of open) {
    levels.push({ v: t.entry, cls: `is-entry is-${t.side}`, text: `${t.side === "buy" ? "▲" : "▼"} ${fmt(t.entry)}` });
    levels.push({ v: t.sl, cls: t.sl === t.entry ? "is-be" : "is-sl", text: `SL ${fmt(t.sl)}` });
    if (t.tp != null) levels.push({ v: t.tp, cls: "is-tp", text: `TP ${fmt(t.tp)}` });
  }

  return (
    <div ref={ref} className="pl-chart pl-bt-chart" style={{ height }}>
      <div className="pl-bt-legend">
        <b>{inst.id}</b><span>{tf}</span>
        <em>{when(shown.t, tf, true)}</em>
        <span>O <i>{fmt(shown.o)}</i></span><span>H <i>{fmt(shown.h)}</i></span><span>L <i>{fmt(shown.l)}</i></span><span>C <i className={tone(chg)}>{fmt(shown.c)}</i></span>
      </div>
      {size.width > 0 && (
        <svg width={size.width} height={height} role="img" aria-label="Replay candlestick chart">
          <defs>
            <linearGradient id="pl-bt-future" x1="0" x2="1">
              <stop offset="0" stopColor="rgb(var(--pl-ink))" stopOpacity="0" />
              <stop offset="1" stopColor="rgb(var(--pl-ink))" stopOpacity="0.05" />
            </linearGradient>
            <clipPath id="pl-bt-plot"><rect x={padL} y={padT} width={w} height={h} /></clipPath>
          </defs>
          <rect x={x(ci) + slot / 2} y={padT} width={Math.max(0, padL + w - (x(ci) + slot / 2))} height={h} fill="url(#pl-bt-future)" />
          {ticks.map((v) => (
            <g key={v}>
              <line x1={padL} x2={padL + w} y1={y(v)} y2={y(v)} className="pl-gridline" />
              {![last.c, ...levels.map((l) => l.v)].some((lv) => Math.abs(y(lv) - y(v)) < 13) && (
                <text x={padL + w + 6} y={y(v)} dy="0.32em" className="pl-tick">{v.toFixed(inst.digits > 3 ? 4 : inst.digits)}</text>
              )}
            </g>
          ))}
          {view.map((k, j) => (j + first) % labelEvery === 0 && x(j + first) > padL + 36 ? <text key={k.t} x={x(j + first)} y={height - 6} textAnchor="middle" className="pl-tick">{when(k.t, tf).replace(/, \d{4}$/, "")}</text> : null)}
          {startIdx >= first && startIdx > 0 && (
            <g>
              <line x1={x(startIdx) - slot / 2} x2={x(startIdx) - slot / 2} y1={padT} y2={padT + h} className="pl-bt-startline" />
              <text x={x(startIdx) - slot / 2 + 4} y={padT + 12} className="pl-bt-starttext">START</text>
            </g>
          )}
          {view.map((k, j) => {
            const i = j + first;
            const up = k.c >= k.o;
            const top = y(Math.max(k.o, k.c));
            const bh = Math.max(1, Math.abs(y(k.o) - y(k.c)));
            return (
              <g key={k.t} className={up ? "pl-bt-up" : "pl-bt-down"} opacity={hover != null && hover !== i ? 0.75 : 1}>
                <line x1={x(i)} x2={x(i)} y1={y(k.h)} y2={y(k.l)} />
                <rect x={x(i) - bodyW / 2} y={top} width={bodyW} height={bh} rx={bodyW > 5 ? 1.5 : 0} />
              </g>
            );
          })}
          <g clipPath="url(#pl-bt-plot)">
          {closedInView.map((t) => {
            const a = indexOf(t.openT);
            const b = indexOf(t.closeT!);
            const win = pnlOf(t) > 0;
            if (b < 0) return null;
            const ax = a >= 0 ? x(a) : padL;
            return (
              <g key={t.id} className={`pl-bt-done ${win ? "is-win" : "is-loss"}`}>
                <line x1={ax} y1={y(t.entry)} x2={x(b)} y2={y(t.exit!)} />
                {a >= 0 && <path d={t.side === "buy" ? `M${ax - 5},${y(t.entry) + 9}l5,-7l5,7z` : `M${ax - 5},${y(t.entry) - 9}l5,7l5,-7z`} className={`pl-bt-arrow is-${t.side}`} />}
                <circle cx={x(b)} cy={y(t.exit!)} r={3.5} />
              </g>
            );
          })}
          {open.map((t) => {
            const a = indexOf(t.openT);
            const ax = a >= 0 ? x(a) : padL;
            const end = padL + w;
            const win = rMultiple(t, last.c) >= 0;
            return (
              <g key={t.id}>
                {t.tp != null && <rect x={ax} width={end - ax} y={Math.min(y(t.tp), y(t.entry))} height={Math.abs(y(t.tp) - y(t.entry))} className="pl-bt-zone is-tp" />}
                <rect x={ax} width={end - ax} y={Math.min(y(t.sl), y(t.entry))} height={Math.abs(y(t.sl) - y(t.entry))} className="pl-bt-zone is-sl" />
                <line x1={ax} x2={x(ci)} y1={y(t.entry)} y2={y(last.c)} className={`pl-bt-run ${win ? "is-win" : "is-loss"}`} />
                {a >= 0 && <path d={t.side === "buy" ? `M${ax - 5},${y(t.entry) + 9}l5,-7l5,7z` : `M${ax - 5},${y(t.entry) - 9}l5,7l5,-7z`} className={`pl-bt-arrow is-${t.side}`} />}
              </g>
            );
          })}
          </g>
          {levels.map((l, i) => (
            <g key={i} className={`pl-bt-level ${l.cls}`}>
              <line x1={padL} x2={padL + w} y1={y(l.v)} y2={y(l.v)} />
              <rect x={padL + w + 2} y={y(l.v) - 8} width={padR - 4} height={16} rx={4} />
              <text x={padL + w + 6} y={y(l.v)} dy="0.34em">{compact ? fmt(l.v) : l.text}</text>
            </g>
          ))}
          <g className={`pl-bt-last ${last.c >= last.o ? "is-up" : "is-down"}`}>
            <line x1={padL} x2={padL + w} y1={y(last.c)} y2={y(last.c)} />
            <rect x={padL + w + 2} y={y(last.c) - 9} width={padR - 4} height={18} rx={4} />
            <text x={padL + w + 6} y={y(last.c)} dy="0.34em">{fmt(last.c)}</text>
          </g>
          {hover != null && <line x1={x(hover)} x2={x(hover)} y1={padT} y2={padT + h} className="pl-crosshair" />}
          <rect x={padL} y={padT} width={w} height={h} fill="transparent"
            onPointerMove={(e) => {
              const r = e.currentTarget.getBoundingClientRect();
              const i = first + Math.floor((e.clientX - r.left) / (slot || 1));
              setHover(i >= first && i <= ci ? i : null);
            }}
            onPointerLeave={() => setHover(null)} />
        </svg>
      )}
    </div>
  );
}
