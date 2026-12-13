"use client";

// Paper trading by PipLedger on the live chart: an order ticket, open positions and orders,
// several simulated accounts, and where broker connections will go.

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { BtInstrument } from "@/lib/backtest";
import { START_BALANCES, lotsForRisk, pnlUsd, tradable, type PaperPos, type PaperSide, type PaperType } from "@/lib/paper";
import { T, useT, useTimeZone } from "./prefs";

export interface PaperAccountLite { id: string; name: string; startBalance: number; balance: number }
export interface PaperState {
  accounts: PaperAccountLite[];
  account: string;
  positions: PaperPos[];
  history: PaperPos[];
  prices: Record<string, number>;
  rates: Record<string, number>;
  summary: { balance: number; equity: number; open: number; today: number };
  chartRate: number | null;
}
/** A ticket filled in from the chart's long/short tool. */
export interface PaperPrefill { side: PaperSide; type: PaperType; price: number | null; sl: number; tp: number; lots: number | null; key: number }

const usd = (v: number, sign = false) => `${sign && v > 0 ? "+" : v < 0 ? "−" : ""}$${Math.abs(v).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const tone = (v: number | null | undefined) => (v == null || v === 0 ? "" : v > 0 ? "pl-up" : "pl-down");

/** Paper account state for the live chart, refreshed while the page is open. */
export function usePaper(symbol: string, fast: boolean) {
  const [data, setData] = useState<PaperState | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const acct = useRef<string | null>(null);
  const load = useCallback(async () => {
    try {
      const r = await fetch(`/api/paper?symbol=${symbol}${acct.current ? `&account=${acct.current}` : ""}`, { cache: "no-store" });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(j.error ?? "Paper trading is unavailable right now.");
      acct.current = j.account;
      setData(j);
      setErr(null);
    } catch (e) {
      setErr((e as Error).message);
    }
  }, [symbol]);
  useEffect(() => {
    let alive = true;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const tick = async () => {
      await load();
      if (alive) timer = setTimeout(tick, document.hidden ? 60_000 : fast ? 8_000 : 20_000);
    };
    void tick();
    return () => { alive = false; clearTimeout(timer); };
  }, [load, fast]);
  /** Run an action; returns an error message or null. */
  const act = useCallback(async (body: Record<string, unknown>): Promise<string | null> => {
    setBusy(true);
    try {
      const r = await fetch("/api/paper", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ account: acct.current, ...body }) });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) return j.error ?? "Something went wrong. Try again.";
      acct.current = j.account;
      setData((d) => ({ ...j, chartRate: d?.chartRate ?? null }));
      return null;
    } catch {
      return "Something went wrong. Try again.";
    } finally {
      setBusy(false);
    }
  }, []);
  const switchAccount = useCallback((id: string) => { acct.current = id; void load(); }, [load]);
  return { data, err, busy, act, switchAccount, reload: load };
}

/** Open P&L of a position at a price. */
export const openPnl = (p: PaperPos, price: number | null, rate: number | null) =>
  p.status === "open" && p.entry != null && price != null ? pnlUsd(p.symbol, p.side, p.lots, p.entry, price, rate) : null;

type Paper = ReturnType<typeof usePaper>;

export function PaperTradePanel({ paper, inst, price, marketOpen, prefill, onClose, onShow }: {
  paper: Paper;
  inst: BtInstrument;
  price: number | null;
  marketOpen: boolean;
  prefill: PaperPrefill | null;
  onClose: () => void;
  onShow: (symbol: string) => void;
}) {
  const tr = useT();
  const tz = useTimeZone();
  const { data, err, busy, act } = paper;
  const [tab, setTab] = useState<"order" | "positions">("order");
  const [menu, setMenu] = useState<null | "accounts" | "more">(null);
  const [dialog, setDialog] = useState<null | "new" | "broker" | "rename">(null);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const flash = (ok: boolean, text: string) => { setMsg({ ok, text }); setTimeout(() => setMsg(null), 3500); };

  // Ticket
  const [side, setSide] = useState<PaperSide>("buy");
  const [type, setType] = useState<PaperType>("market");
  const [lotsText, setLotsText] = useState("0.10");
  const [priceText, setPriceText] = useState("");
  const [slOn, setSlOn] = useState(false);
  const [tpOn, setTpOn] = useState(false);
  const [slText, setSlText] = useState("");
  const [tpText, setTpText] = useState("");
  const fmt = (v: number) => v.toFixed(inst.digits);
  const lastPrefill = useRef<number | null>(null);
  useEffect(() => {
    if (!prefill || prefill.key === lastPrefill.current) return;
    lastPrefill.current = prefill.key;
    const id = setTimeout(() => {
      setTab("order");
      setSide(prefill.side);
      setType(prefill.type);
      if (prefill.price != null) setPriceText(fmt(prefill.price));
      setSlOn(true); setSlText(fmt(prefill.sl));
      setTpOn(true); setTpText(fmt(prefill.tp));
      if (prefill.lots) setLotsText(prefill.lots.toFixed(2));
    }, 0);
    return () => clearTimeout(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [prefill]);

  const lots = Number(lotsText);
  const at = type === "market" ? price : Number(priceText) || null;
  const sl = slOn ? Number(slText) || null : null;
  const tp = tpOn ? Number(tpText) || null : null;
  const rate = data?.chartRate ?? null;
  const riskUsd = at != null && sl != null && lots > 0 ? pnlUsd(inst.id, side, lots, at, sl, rate) : null;
  const rewardUsd = at != null && tp != null && lots > 0 ? pnlUsd(inst.id, side, lots, at, tp, rate) : null;
  const pipsTo = (v: number | null) => (v != null && at != null ? Math.abs(v - at) / inst.pip : null);
  const setPips = (which: "sl" | "tp", pipsV: number) => {
    if (at == null || !Number.isFinite(pipsV) || pipsV <= 0) return;
    const dir = (side === "buy" ? 1 : -1) * (which === "sl" ? -1 : 1);
    (which === "sl" ? setSlText : setTpText)(fmt(at + dir * pipsV * inst.pip));
  };
  const turnOn = (which: "sl" | "tp", on: boolean) => {
    (which === "sl" ? setSlOn : setTpOn)(on);
    if (on && at != null && !(which === "sl" ? slText : tpText)) setPips(which, which === "sl" ? 20 : 40);
  };
  const acc = data?.accounts.find((a) => a.id === data.account);
  const canTrade = tradable(inst.id);
  const units = lots > 0 ? Math.round(lots * 100_000) : 0;

  const submit = async () => {
    if (!(lots > 0)) return flash(false, tr("Enter a size."));
    const e = await act({ action: "order", symbol: inst.id, side, type, lots, price: type === "market" ? undefined : at, sl, tp });
    if (e) flash(false, tr(e));
    else { flash(true, tr(type === "market" ? "Order filled." : "Order placed.")); setTab("positions"); }
  };

  const positions = data?.positions ?? [];
  const priceOf = (sym: string) => (sym === inst.id && price != null ? price : data?.prices[sym] ?? null);
  const rateOf = (sym: string) => (sym === inst.id ? rate : data?.rates[sym] ?? null);
  const openNow = useMemo(() => positions.reduce((sum, p) => sum + (openPnl(p, priceOf(p.symbol), rateOf(p.symbol)) ?? 0), 0),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [positions, price, data]);
  const bal = data?.summary.balance ?? 0;
  const when = (t: number) => new Date(t * 1000).toLocaleString("en-US", { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit", hour12: false, timeZone: tz });

  return (
    <div className="pl-pt-back" onClick={onClose}>
      <aside className="pl-pt" role="dialog" aria-label={tr("Trade")} onClick={(e) => e.stopPropagation()}>
        <i className="pl-pt-grab" aria-hidden />
        <header className="pl-pt-head">
          <div className="pl-pt-tabs" role="tablist">
            <button type="button" role="tab" aria-selected={tab === "order"} className={tab === "order" ? "is-on" : ""} onClick={() => setTab("order")}><T>{"Order"}</T></button>
            <button type="button" role="tab" aria-selected={tab === "positions"} className={tab === "positions" ? "is-on" : ""} onClick={() => setTab("positions")}>
              <T>{"Positions"}</T>{positions.length ? <em>{positions.length}</em> : null}
            </button>
          </div>
          <button type="button" className="pl-pt-x" onClick={onClose} aria-label={tr("Close")}>✕</button>
        </header>

        <div className="pl-pt-body">
          <div className="pl-pt-acct">
            <button type="button" className="pl-pt-acct-btn" aria-expanded={menu === "accounts"} onClick={() => setMenu((m) => (m === "accounts" ? null : "accounts"))}>
              <span className="pl-pt-logo" aria-hidden>PL</span>
              <b>{acc?.name ?? tr("Paper Trading")}</b>
              <span aria-hidden>{menu === "accounts" ? "▴" : "▾"}</span>
            </button>
            <button type="button" className="pl-pt-more" aria-label={tr("Account options")} aria-expanded={menu === "more"} onClick={() => setMenu((m) => (m === "more" ? null : "more"))}>⋯</button>
            {menu === "accounts" && (
              <div className="pl-pt-menu" role="menu">
                <small><T>{"Trade on"}</T></small>
                {data?.accounts.map((a) => (
                  <button key={a.id} type="button" role="menuitemradio" aria-checked={a.id === data.account} onClick={() => { paper.switchAccount(a.id); setMenu(null); }}>
                    <span className="pl-pt-logo" aria-hidden>PL</span>
                    <span className="pl-pt-menu-name">{a.name} <small><T>{"by PipLedger"}</T></small></span>
                    <span className="pl-pt-pill"><T>{"Paper"}</T></span>
                    {a.id === data.account && <b aria-hidden>✓</b>}
                  </button>
                ))}
                <hr />
                <button type="button" role="menuitem" onClick={() => { setDialog("new"); setMenu(null); }}>＋ <T>{"New paper account…"}</T></button>
                <button type="button" role="menuitem" onClick={() => { setDialog("broker"); setMenu(null); }}>＋ <T>{"Connect a broker"}</T></button>
              </div>
            )}
            {menu === "more" && (
              <div className="pl-pt-menu is-right" role="menu">
                <button type="button" role="menuitem" onClick={() => { setDialog("rename"); setMenu(null); }}><T>{"Rename account"}</T></button>
                <button type="button" role="menuitem" onClick={async () => {
                  setMenu(null);
                  if (!window.confirm(tr("Reset this paper account? Its positions and history are removed and the balance goes back to the start."))) return;
                  const e = await act({ action: "reset" });
                  flash(!e, e ? tr(e) : tr("Account reset."));
                }}><T>{"Reset account"}</T></button>
                <button type="button" role="menuitem" className="is-danger" disabled={(data?.accounts.length ?? 0) <= 1} onClick={async () => {
                  setMenu(null);
                  if (!window.confirm(tr("Delete this paper account and its history?"))) return;
                  const e = await act({ action: "delete" });
                  if (e) flash(false, tr(e));
                }}><T>{"Delete account"}</T></button>
              </div>
            )}
          </div>
          <p className="pl-pt-paper"><span className="pl-pt-pill"><T>{"Paper"}</T></span> <T>{"Simulated, not real money"}</T></p>

          <div className="pl-pt-stats">
            <div><span><T>{"Balance"}</T></span><b>{data ? usd(bal) : "—"}</b></div>
            <div><span><T>{"Equity"}</T></span><b>{data ? usd(bal + openNow) : "—"}</b></div>
            <div><span><T>{"Open P&L"}</T></span><b className={tone(openNow)}>{data ? usd(openNow, true) : "—"}</b></div>
            <div><span><T>{"Today (UTC)"}</T></span><b className={tone(data ? data.summary.today - data.summary.open + openNow : 0)}>{data ? usd(data.summary.today - data.summary.open + openNow, true) : "—"}</b></div>
          </div>
          {acc && <p className="pl-pt-start"><T>{"Started with"}</T> {usd(acc.startBalance)} · <T>{"Net"}</T> <span className={tone(bal + openNow - acc.startBalance)}>{usd(bal + openNow - acc.startBalance, true)}</span></p>}
          {err && !data && <p className="pl-pt-msg is-bad"><T>{err}</T></p>}

          {tab === "order" ? (
            <div className="pl-pt-ticket">
              <div className="pl-pt-sym">
                <b>{inst.id}</b>
                <span className={marketOpen ? "is-open" : "is-closed"}><i aria-hidden /> <T>{marketOpen ? "Market open" : "Market closed"}</T></span>
                <strong>{price != null ? fmt(price) : "—"}</strong>
              </div>
              {!canTrade ? <p className="pl-pt-msg"><T>{"This market can't be paper traded yet."}</T></p> : <>
                <div className="pl-pt-sides">
                  <button type="button" className={`is-sell ${side === "sell" ? "is-on" : ""}`} aria-pressed={side === "sell"} onClick={() => setSide("sell")}><T>{"Sell"}</T>{price != null && <small>{fmt(price)}</small>}</button>
                  <button type="button" className={`is-buy ${side === "buy" ? "is-on" : ""}`} aria-pressed={side === "buy"} onClick={() => setSide("buy")}><T>{"Buy"}</T>{price != null && <small>{fmt(price)}</small>}</button>
                </div>
                <div className="pl-pt-types" role="tablist">
                  {(["market", "limit", "stop"] as const).map((v) => (
                    <button key={v} type="button" role="tab" aria-selected={type === v} className={type === v ? "is-on" : ""}
                      onClick={() => { setType(v); if (v !== "market" && !priceText && price != null) setPriceText(fmt(price)); }}>
                      <T>{v === "market" ? "Market" : v === "limit" ? "Limit" : "Stop"}</T>
                    </button>
                  ))}
                </div>
                {type !== "market" && (
                  <label className="pl-pt-field"><span><T>{type === "limit" ? "Limit price" : "Stop price"}</T></span>
                    <input inputMode="decimal" value={priceText} onChange={(e) => setPriceText(e.target.value)} aria-label={tr(type === "limit" ? "Limit price" : "Stop price")} />
                  </label>
                )}
                <label className="pl-pt-field"><span><T>{"Size (lots)"}</T> <small>{units ? `= ${units.toLocaleString("en-US")} ${tr("units")}` : ""}</small></span>
                  <div className="pl-pt-step">
                    <button type="button" onClick={() => setLotsText(Math.max(0.01, +(lots - 0.01).toFixed(2)).toFixed(2))} aria-label={tr("Less")}>−</button>
                    <input inputMode="decimal" value={lotsText} onChange={(e) => setLotsText(e.target.value)} aria-label={tr("Size (lots)")} />
                    <button type="button" onClick={() => setLotsText(Math.min(100, +((lots || 0) + 0.01).toFixed(2)).toFixed(2))} aria-label={tr("More")}>+</button>
                  </div>
                </label>
                <div className="pl-pt-chips">
                  {[0.01, 0.05, 0.1, 0.5, 1, 2].map((v) => <button key={v} type="button" className={lots === v ? "is-on" : ""} onClick={() => setLotsText(v.toFixed(2))}>{v}</button>)}
                  {sl != null && at != null && [0.5, 1, 2].map((pct) => (
                    <button key={`r${pct}`} type="button" title={tr("Size for this risk")} onClick={() => {
                      const l = lotsForRisk(inst.id, side, at, sl, (bal * pct) / 100, rate);
                      if (l) setLotsText(l.toFixed(2));
                    }}>{pct}% <T>{"risk"}</T></button>
                  ))}
                </div>
                {(["sl", "tp"] as const).map((which) => {
                  const on = which === "sl" ? slOn : tpOn;
                  const val = which === "sl" ? slText : tpText;
                  const p = pipsTo(which === "sl" ? sl : tp);
                  return (
                    <div key={which} className={`pl-pt-level ${on ? "is-on" : ""} is-${which}`}>
                      <label className="pl-pt-check"><input type="checkbox" checked={on} onChange={(e) => turnOn(which, e.target.checked)} /><span><T>{which === "sl" ? "Stop loss" : "Take profit"}</T></span></label>
                      {on && (
                        <div className="pl-pt-pair">
                          <label><small><T>{"Price"}</T></small><input inputMode="decimal" value={val} onChange={(e) => (which === "sl" ? setSlText : setTpText)(e.target.value)} aria-label={tr(which === "sl" ? "Stop loss price" : "Take profit price")} /></label>
                          <label><small><T>{"Pips"}</T></small><input inputMode="decimal" value={p != null ? p.toFixed(1) : ""} onChange={(e) => setPips(which, Number(e.target.value))} aria-label={tr(which === "sl" ? "Stop loss pips" : "Take profit pips")} /></label>
                        </div>
                      )}
                    </div>
                  );
                })}
                <div className="pl-pt-sum">
                  <span><T>{"Risk"}</T> <b className="pl-down">{riskUsd != null ? usd(-riskUsd) : "—"}</b>{riskUsd != null && bal > 0 ? <small> ({((-riskUsd / bal) * 100).toFixed(2)}%)</small> : null}</span>
                  <span><T>{"Reward"}</T> <b className="pl-up">{rewardUsd != null ? usd(rewardUsd) : "—"}</b></span>
                  <span>R:R <b>{riskUsd && rewardUsd ? (rewardUsd / -riskUsd).toFixed(2) : "—"}</b></span>
                </div>
                <button type="button" className={`pl-pt-go is-${side}`} disabled={busy || !(lots > 0) || (type === "market" && !marketOpen)} onClick={submit}>
                  {type === "market"
                    ? `${tr(side === "buy" ? "Buy" : "Sell")} ${lots > 0 ? lots.toFixed(2) : "—"} ${tr("lot")} ${inst.id} ${tr("at market")}`
                    : `${tr(side === "buy" ? (type === "limit" ? "Buy limit" : "Buy stop") : (type === "limit" ? "Sell limit" : "Sell stop"))} ${lots > 0 ? lots.toFixed(2) : "—"} ${tr("lot")} @ ${at != null ? fmt(at) : "—"}`}
                </button>
                {type === "market" && !marketOpen && <p className="pl-pt-note"><T>{"The market is closed. Place a limit or stop order instead."}</T></p>}
                <p className="pl-pt-note"><T>{"Paper · fills are estimates at the chart price, without spread or commission."}</T></p>
              </>}
            </div>
          ) : (
            <div className="pl-pt-list">
              {positions.length === 0 && <p className="pl-pt-empty"><T>{"No open positions or orders."}</T></p>}
              {positions.map((p) => {
                const now = priceOf(p.symbol);
                const v = openPnl(p, now, rateOf(p.symbol));
                const dg = p.symbol === inst.id ? inst.digits : 5;
                return (
                  <div key={p.id} className="pl-pt-pos">
                    <div className="pl-pt-pos-top">
                      <span className={`pl-pt-side is-${p.side}`}>{tr(p.status === "pending" ? (p.side === "buy" ? (p.type === "limit" ? "Buy limit" : "Buy stop") : (p.type === "limit" ? "Sell limit" : "Sell stop")) : p.side === "buy" ? "Buy" : "Sell")}</span>
                      <button type="button" className="pl-pt-pos-sym" onClick={() => onShow(p.symbol)}>{p.symbol}</button>
                      <span>{p.lots.toFixed(2)} {tr("lot")}</span>
                      <b className={tone(v)}>{p.status === "pending" ? <T>{"Waiting"}</T> : v != null ? usd(v, true) : "—"}</b>
                    </div>
                    <div className="pl-pt-pos-mid">
                      <span>{p.status === "pending" ? <><T>{"At"}</T> {p.price?.toFixed(dg)}</> : <>{p.entry?.toFixed(dg)} → {now?.toFixed(dg) ?? "—"}</>}</span>
                      <span><T>{"SL"}</T> {p.sl?.toFixed(dg) ?? "—"} · <T>{"TP"}</T> {p.tp?.toFixed(dg) ?? "—"}</span>
                    </div>
                    <div className="pl-pt-pos-act">
                      <small>{when(p.openedAt ?? p.createdAt)}</small>
                      {p.status === "open"
                        ? <button type="button" className="pl-btn" disabled={busy} onClick={async () => { const e = await act({ action: "close", id: p.id }); flash(!e, e ? tr(e) : tr("Position closed.")); }}><T>{"Close"}</T></button>
                        : <button type="button" className="pl-btn" disabled={busy} onClick={async () => { const e = await act({ action: "cancel", id: p.id }); flash(!e, e ? tr(e) : tr("Order cancelled.")); }}><T>{"Cancel"}</T></button>}
                    </div>
                  </div>
                );
              })}
              {(data?.history.length ?? 0) > 0 && (
                <details className="pl-pt-hist">
                  <summary><T>{"History"}</T> <em>{data!.history.length}</em></summary>
                  {data!.history.map((p) => (
                    <div key={p.id} className="pl-pt-hrow">
                      <span className={`pl-pt-side is-${p.side}`}>{tr(p.side === "buy" ? "Buy" : "Sell")}</span>
                      <span>{p.symbol} · {p.lots.toFixed(2)}</span>
                      <small>{p.status === "cancelled" ? tr("Cancelled") : tr(p.reason === "tp" ? "Target hit" : p.reason === "sl" ? "Stop hit" : "Closed")}</small>
                      <b className={tone(p.pnl)}>{p.pnl != null ? usd(p.pnl, true) : "—"}</b>
                    </div>
                  ))}
                </details>
              )}
            </div>
          )}
          {msg && <p className={`pl-pt-msg ${msg.ok ? "is-ok" : "is-bad"}`} role="status">{msg.text}</p>}
        </div>

        {dialog === "new" && <NewAccount onClose={() => setDialog(null)} onCreate={async (name, balance) => { const e = await act({ action: "account", name, balance }); if (e) flash(false, tr(e)); else setDialog(null); }} busy={busy} />}
        {dialog === "rename" && acc && <Rename name={acc.name} onClose={() => setDialog(null)} onSave={async (name) => { const e = await act({ action: "rename", name }); if (e) flash(false, tr(e)); else setDialog(null); }} busy={busy} />}
        {dialog === "broker" && <Brokers onClose={() => setDialog(null)} />}
      </aside>
    </div>
  );
}

function NewAccount({ onClose, onCreate, busy }: { onClose: () => void; onCreate: (name: string, balance: number) => void; busy: boolean }) {
  const tr = useT();
  const [name, setName] = useState("");
  const [bal, setBal] = useState(100_000);
  return (
    <div className="pl-pt-dlg" role="dialog" aria-label={tr("New paper account")}>
      <h3><T>{"New paper account"}</T></h3>
      <label className="pl-pt-field"><span><T>{"Name"}</T></span><input value={name} maxLength={40} onChange={(e) => setName(e.target.value)} placeholder={tr("e.g. Prop challenge practice")} /></label>
      <label className="pl-pt-field"><span><T>{"Starting balance"}</T></span>
        <select value={bal} onChange={(e) => setBal(Number(e.target.value))}>{START_BALANCES.map((b) => <option key={b} value={b}>${b.toLocaleString("en-US")}</option>)}</select>
      </label>
      <div className="pl-pt-dlg-act">
        <button type="button" className="pl-btn" onClick={onClose}><T>{"Cancel"}</T></button>
        <button type="button" className="pl-btn pl-btn-primary" disabled={busy} onClick={() => onCreate(name, bal)}><T>{"Create account"}</T></button>
      </div>
    </div>
  );
}

function Rename({ name, onClose, onSave, busy }: { name: string; onClose: () => void; onSave: (n: string) => void; busy: boolean }) {
  const tr = useT();
  const [v, setV] = useState(name);
  return (
    <div className="pl-pt-dlg" role="dialog" aria-label={tr("Rename account")}>
      <h3><T>{"Rename account"}</T></h3>
      <label className="pl-pt-field"><span><T>{"Name"}</T></span><input value={v} maxLength={40} onChange={(e) => setV(e.target.value)} /></label>
      <div className="pl-pt-dlg-act">
        <button type="button" className="pl-btn" onClick={onClose}><T>{"Cancel"}</T></button>
        <button type="button" className="pl-btn pl-btn-primary" disabled={busy || !v.trim()} onClick={() => onSave(v)}><T>{"Save"}</T></button>
      </div>
    </div>
  );
}

const BROKERS: { name: string; note: string }[] = [
  { name: "MetaTrader 5", note: "Most forex brokers (Fusion Markets, IC Markets, Pepperstone…)" },
  { name: "MetaTrader 4", note: "Older MT4 accounts" },
  { name: "cTrader", note: "cTrader brokers" },
];
function Brokers({ onClose }: { onClose: () => void }) {
  const tr = useT();
  return (
    <div className="pl-pt-dlg" role="dialog" aria-label={tr("Connect a broker")}>
      <h3><T>{"Connect a broker"}</T></h3>
      <p className="pl-pt-note"><T>{"Trading a real broker account from the PipLedger chart is coming. Until then, practice with paper accounts and import your broker's trades into the journal."}</T></p>
      <div className="pl-pt-brokers">
        {BROKERS.map((b) => (
          <div key={b.name} className="pl-pt-broker">
            <span className="pl-pt-logo is-broker" aria-hidden>{b.name === "cTrader" ? "cT" : b.name.endsWith("5") ? "M5" : "M4"}</span>
            <span><b>{b.name}</b><small><T>{b.note}</T></small></span>
            <em><T>{"Coming soon"}</T></em>
          </div>
        ))}
      </div>
      <div className="pl-pt-dlg-act">
        <a className="pl-btn" href="/trades/import"><T>{"Import trades"}</T></a>
        <button type="button" className="pl-btn pl-btn-primary" onClick={onClose}><T>{"OK"}</T></button>
      </div>
    </div>
  );
}
