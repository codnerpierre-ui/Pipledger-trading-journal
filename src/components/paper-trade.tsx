"use client";

// Practice (demo) trading by PipLedger on the live chart: an order ticket, open positions and
// orders, several simulated accounts, and where broker connections will go.

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { BtInstrument } from "@/lib/backtest";
import { START_BALANCES, lotsForRisk, pnlUsd, tradable, type PaperPos, type PaperSide, type PaperType } from "@/lib/paper";
import { T, useT, useTimeZone } from "./prefs";
import { Portal } from "./portal";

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
      if (!r.ok) throw new Error(j.error ?? "Practice trading is unavailable right now.");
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
  const [view, setView] = useState<"ticket" | "open" | "history">("ticket");
  const [menu, setMenu] = useState(false);
  const [dialog, setDialog] = useState<null | "new" | "broker" | "rename">(null);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const flash = (ok: boolean, text: string) => { setMsg({ ok, text }); setTimeout(() => setMsg(null), 3500); };

  // Ticket
  const [side, setSide] = useState<PaperSide>("buy");
  const [type, setType] = useState<PaperType>("market");
  const [sizeMode, setSizeMode] = useState<"lots" | "risk">("lots");
  const [lotsText, setLotsText] = useState("0.10");
  const [riskText, setRiskText] = useState("1");
  const [priceText, setPriceText] = useState("");
  const [slOn, setSlOn] = useState(true);
  const [tpOn, setTpOn] = useState(true);
  const [slText, setSlText] = useState("");
  const [tpText, setTpText] = useState("");
  const fmt = (v: number) => v.toFixed(inst.digits);
  const lastPrefill = useRef<number | null>(null);
  useEffect(() => {
    if (!prefill || prefill.key === lastPrefill.current) return;
    lastPrefill.current = prefill.key;
    const id = setTimeout(() => {
      setView("ticket");
      setSide(prefill.side);
      setType(prefill.type);
      if (prefill.price != null) setPriceText(fmt(prefill.price));
      setSlOn(true); setSlText(fmt(prefill.sl));
      setTpOn(true); setTpText(fmt(prefill.tp));
      if (prefill.lots) { setSizeMode("lots"); setLotsText(prefill.lots.toFixed(2)); }
    }, 0);
    return () => clearTimeout(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [prefill]);

  const at = type === "market" ? price : Number(priceText) || null;
  const sl = slOn ? Number(slText) || null : null;
  const tp = tpOn ? Number(tpText) || null : null;
  const rate = data?.chartRate ?? null;
  const bal = data?.summary.balance ?? 0;
  const riskPct = Number(riskText);
  const lots = sizeMode === "lots"
    ? Number(lotsText)
    : at != null && sl != null && riskPct > 0 ? lotsForRisk(inst.id, side, at, sl, (bal * riskPct) / 100, rate) ?? 0 : 0;
  const riskUsd = at != null && sl != null && lots > 0 ? pnlUsd(inst.id, side, lots, at, sl, rate) : null;
  const rewardUsd = at != null && tp != null && lots > 0 ? pnlUsd(inst.id, side, lots, at, tp, rate) : null;
  const pipsTo = (v: number | null) => (v != null && at != null ? Math.abs(v - at) / inst.pip : null);
  const setPips = (which: "sl" | "tp", pipsV: number) => {
    if (at == null || !Number.isFinite(pipsV) || pipsV <= 0) return;
    const dir = (side === "buy" ? 1 : -1) * (which === "sl" ? -1 : 1);
    (which === "sl" ? setSlText : setTpText)(fmt(at + dir * pipsV * inst.pip));
  };
  // Stop and target follow the side and price until the trader types them.
  const defPips = inst.pip >= 1 ? Math.max(20, Math.round((price ?? 0) * 0.002)) : 20;
  useEffect(() => {
    if (at == null) return;
    const id = setTimeout(() => {
      if (slOn && !slText) setPips("sl", defPips);
      if (tpOn && !tpText) setPips("tp", defPips * 2);
    }, 0);
    return () => clearTimeout(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [at == null, slOn, tpOn]);
  const flip = (s: PaperSide) => {
    if (s === side) return;
    setSide(s);
    // Keep the same distances on the other side.
    const sp = pipsTo(sl);
    const tpp = pipsTo(tp);
    setTimeout(() => {
      if (at == null) return;
      const d = s === "buy" ? 1 : -1;
      if (sp) setSlText(fmt(at - d * sp * inst.pip));
      if (tpp) setTpText(fmt(at + d * tpp * inst.pip));
    }, 0);
  };
  const acc = data?.accounts.find((a) => a.id === data.account);
  const canTrade = tradable(inst.id);

  const submit = async () => {
    if (!(lots > 0)) return flash(false, tr(sizeMode === "risk" && sl == null ? "Set a stop to size by risk." : "Enter a size."));
    const e = await act({ action: "order", symbol: inst.id, side, type, lots, price: type === "market" ? undefined : at, sl, tp });
    if (e) flash(false, tr(e));
    else { flash(true, tr(type === "market" ? "Order filled." : "Order placed.")); setView("open"); }
  };

  const positions = data?.positions ?? [];
  const priceOf = (sym: string) => (sym === inst.id && price != null ? price : data?.prices[sym] ?? null);
  const rateOf = (sym: string) => (sym === inst.id ? rate : data?.rates[sym] ?? null);
  const openNow = useMemo(() => positions.reduce((sum, p) => sum + (openPnl(p, priceOf(p.symbol), rateOf(p.symbol)) ?? 0), 0),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [positions, price, data]);
  const equity = bal + openNow;
  const today = data ? data.summary.today - data.summary.open + openNow : 0;
  const net = acc ? equity - acc.startBalance : 0;
  const when = (t: number) => new Date(t * 1000).toLocaleString("en-US", { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit", hour12: false, timeZone: tz });
  const kindLabel = (s: PaperSide, t: PaperType) => tr(t === "market" ? (s === "buy" ? "Buy" : "Sell") : s === "buy" ? (t === "limit" ? "Buy limit" : "Buy stop") : t === "limit" ? "Sell limit" : "Sell stop");

  return (
    <Portal>
    <div className="pl-pt-back">
      <aside className="pl-pt" role="dialog" aria-label={tr("Trade")}>
        <i className="pl-pt-grab" aria-hidden />
        <header className="pl-pt-head">
          <span className="pl-pt-mark" aria-hidden><svg viewBox="0 0 20 20" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="M3 14l4-4 3 3 7-7M13 6h4v4" /></svg></span>
          <div className="pl-pt-title"><b><T>{"Trade"}</T></b><small>{inst.id}</small></div>
          <div className="pl-pt-acct">
            <button type="button" className="pl-pt-chip" aria-expanded={menu} onClick={() => setMenu((m) => !m)}>
              <span className="pl-pt-demo"><T>{"Demo"}</T></span>
              <span className="pl-pt-chip-name">{acc?.name ?? tr("Practice account")}</span>
              <svg viewBox="0 0 12 12" width="10" height="10" aria-hidden><path d="M2 4l4 4 4-4" fill="none" stroke="currentColor" strokeWidth="1.6" /></svg>
            </button>
            {menu && (
              <div className="pl-pt-menu" role="menu">
                <small><T>{"Accounts"}</T></small>
                {data?.accounts.map((a) => (
                  <button key={a.id} type="button" role="menuitemradio" aria-checked={a.id === data.account} className={a.id === data.account ? "is-on" : ""} onClick={() => { paper.switchAccount(a.id); setMenu(false); }}>
                    <span className="pl-pt-demo"><T>{"Demo"}</T></span>
                    <span className="pl-pt-menu-name">{a.name}</span>
                    <em>{usd(a.balance)}</em>
                  </button>
                ))}
                <button type="button" role="menuitem" className="is-add" onClick={() => { setDialog("new"); setMenu(false); }}>＋ <T>{"New practice account"}</T></button>
                <hr />
                <button type="button" role="menuitem" onClick={() => { setDialog("rename"); setMenu(false); }}><T>{"Rename account"}</T></button>
                <button type="button" role="menuitem" onClick={async () => {
                  setMenu(false);
                  if (!window.confirm(tr("Reset this practice account? Its positions and history are removed and the balance goes back to the start."))) return;
                  const e = await act({ action: "reset" });
                  flash(!e, e ? tr(e) : tr("Account reset."));
                }}><T>{"Reset account"}</T></button>
                <button type="button" role="menuitem" className="is-danger" disabled={(data?.accounts.length ?? 0) <= 1} onClick={async () => {
                  setMenu(false);
                  if (!window.confirm(tr("Delete this practice account and its history?"))) return;
                  const e = await act({ action: "delete" });
                  if (e) flash(false, tr(e));
                }}><T>{"Delete account"}</T></button>
                <hr />
                <button type="button" role="menuitem" className="is-broker" onClick={() => { setDialog("broker"); setMenu(false); }}>
                  <svg viewBox="0 0 20 20" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" aria-hidden><path d="M8 12l4-4M7 9l-2 2a3 3 0 0 0 4 4l2-2M13 11l2-2a3 3 0 0 0-4-4L9 7" /></svg>
                  <T>{"Connect a broker"}</T>
                </button>
              </div>
            )}
          </div>
          <button type="button" className="pl-pt-x" onClick={onClose} aria-label={tr("Close")}>✕</button>
        </header>

        <div className="pl-pt-body">
          <section className="pl-pt-hero">
            <div className="pl-pt-hero-main">
              <span><T>{"Equity"}</T></span>
              <b>{data ? usd(equity) : "—"}</b>
              {acc && <em className={tone(net)}>{usd(net, true)} ({((net / acc.startBalance) * 100).toFixed(2)}%)</em>}
            </div>
            <dl>
              <div><dt><T>{"Balance"}</T></dt><dd>{data ? usd(bal) : "—"}</dd></div>
              <div><dt><T>{"Open P&L"}</T></dt><dd className={tone(openNow)}>{data ? usd(openNow, true) : "—"}</dd></div>
              <div><dt><T>{"Today (UTC)"}</T></dt><dd className={tone(today)}>{data ? usd(today, true) : "—"}</dd></div>
            </dl>
          </section>
          {err && !data && <p className="pl-pt-msg is-bad"><T>{err}</T></p>}

          <nav className="pl-pt-views" role="tablist">
            {(["ticket", "open", "history"] as const).map((v) => (
              <button key={v} type="button" role="tab" aria-selected={view === v} className={view === v ? "is-on" : ""} onClick={() => setView(v)}>
                <T>{v === "ticket" ? "New order" : v === "open" ? "Open" : "History"}</T>
                {v === "open" && positions.length > 0 && <em>{positions.length}</em>}
              </button>
            ))}
          </nav>

          {view === "ticket" && (
            <div className="pl-pt-ticket">
              <div className="pl-pt-quote">
                <div><b>{inst.id}</b><small className={marketOpen ? "is-open" : ""}><i aria-hidden /> <T>{marketOpen ? "Market open" : "Market closed"}</T></small></div>
                <strong>{price != null ? fmt(price) : "—"}</strong>
              </div>
              {!canTrade ? <p className="pl-pt-msg"><T>{"This market can't be traded on a practice account yet."}</T></p> : <>
                <div className="pl-pt-dir">
                  <button type="button" className={`is-buy ${side === "buy" ? "is-on" : ""}`} aria-pressed={side === "buy"} onClick={() => flip("buy")}>
                    <svg viewBox="0 0 20 20" width="18" height="18" aria-hidden><path d="M10 15V5M5 10l5-5 5 5" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" /></svg>
                    <span><b><T>{"Long"}</T></b><small><T>{"Buy"}</T></small></span>
                  </button>
                  <button type="button" className={`is-sell ${side === "sell" ? "is-on" : ""}`} aria-pressed={side === "sell"} onClick={() => flip("sell")}>
                    <svg viewBox="0 0 20 20" width="18" height="18" aria-hidden><path d="M10 5v10M5 10l5 5 5-5" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" /></svg>
                    <span><b><T>{"Short"}</T></b><small><T>{"Sell"}</T></small></span>
                  </button>
                </div>

                <div className="pl-pt-row">
                  <span className="pl-pt-lab"><T>{"Execution"}</T></span>
                  <div className="pl-pt-pills" role="tablist">
                    {(["market", "limit", "stop"] as const).map((v) => (
                      <button key={v} type="button" role="tab" aria-selected={type === v} className={type === v ? "is-on" : ""}
                        onClick={() => { setType(v); if (v !== "market" && !priceText && price != null) setPriceText(fmt(price)); }}>
                        <T>{v === "market" ? "Market" : v === "limit" ? "Limit" : "Stop"}</T>
                      </button>
                    ))}
                  </div>
                </div>
                {type !== "market" && (
                  <div className="pl-pt-row">
                    <span className="pl-pt-lab"><T>{type === "limit" ? "Limit price" : "Stop price"}</T></span>
                    <input className="pl-pt-in" inputMode="decimal" value={priceText} onChange={(e) => setPriceText(e.target.value)} aria-label={tr(type === "limit" ? "Limit price" : "Stop price")} />
                  </div>
                )}

                <div className="pl-pt-row">
                  <span className="pl-pt-lab"><T>{"Position size"}</T></span>
                  <div className="pl-pt-pills is-small" role="tablist">
                    <button type="button" role="tab" aria-selected={sizeMode === "lots"} className={sizeMode === "lots" ? "is-on" : ""} onClick={() => setSizeMode("lots")}><T>{"Lots"}</T></button>
                    <button type="button" role="tab" aria-selected={sizeMode === "risk"} className={sizeMode === "risk" ? "is-on" : ""} onClick={() => setSizeMode("risk")}><T>{"Risk %"}</T></button>
                  </div>
                </div>
                <div className="pl-pt-size">
                  <button type="button" aria-label={tr("Less")} onClick={() => sizeMode === "lots"
                    ? setLotsText(Math.max(0.01, +((Number(lotsText) || 0) - 0.01).toFixed(2)).toFixed(2))
                    : setRiskText(Math.max(0.1, +((riskPct || 0) - 0.25).toFixed(2)).toString())}>−</button>
                  <label>
                    <input inputMode="decimal" value={sizeMode === "lots" ? lotsText : riskText} onChange={(e) => (sizeMode === "lots" ? setLotsText : setRiskText)(e.target.value)} aria-label={tr(sizeMode === "lots" ? "Size (lots)" : "Risk %")} />
                    <small>{sizeMode === "lots" ? tr("lots") : "%"}</small>
                  </label>
                  <button type="button" aria-label={tr("More")} onClick={() => sizeMode === "lots"
                    ? setLotsText(Math.min(100, +((Number(lotsText) || 0) + 0.01).toFixed(2)).toFixed(2))
                    : setRiskText(Math.min(10, +((riskPct || 0) + 0.25).toFixed(2)).toString())}>+</button>
                </div>
                <p className="pl-pt-hint">
                  {sizeMode === "risk"
                    ? (sl == null ? <T>{"Set a stop to size by risk."}</T> : <>= <b>{lots > 0 ? lots.toFixed(2) : "—"}</b> {tr("lots")}</>)
                    : <>{lots > 0 ? `${Math.round(lots * 100_000).toLocaleString("en-US")} ${tr("units")}` : ""}{riskUsd != null && bal > 0 ? ` · ${((-riskUsd / bal) * 100).toFixed(2)}% ${tr("of the account at risk")}` : ""}</>}
                </p>

                <div className="pl-pt-protect">
                  {(["sl", "tp"] as const).map((which) => {
                    const on = which === "sl" ? slOn : tpOn;
                    const val = which === "sl" ? slText : tpText;
                    const p = pipsTo(which === "sl" ? sl : tp);
                    return (
                      <div key={which} className={`pl-pt-guard is-${which} ${on ? "is-on" : ""}`}>
                        <label className="pl-pt-guard-head">
                          <span><T>{which === "sl" ? "Stop loss" : "Take profit"}</T></span>
                          <span className="pl-tvc-switch"><input type="checkbox" role="switch" checked={on} aria-label={tr(which === "sl" ? "Stop loss" : "Take profit")} onChange={(e) => {
                            (which === "sl" ? setSlOn : setTpOn)(e.target.checked);
                            if (e.target.checked && !val) setPips(which, which === "sl" ? defPips : defPips * 2);
                          }} /><i /></span>
                        </label>
                        {on ? <>
                          <div className="pl-pt-pipstep">
                            <button type="button" aria-label={tr("Fewer pips")} onClick={() => p && setPips(which, Math.max(1, p - (inst.pip >= 1 ? 10 : 1)))}>−</button>
                            <span><input inputMode="decimal" value={p != null ? (inst.pip >= 1 ? p.toFixed(0) : p.toFixed(1)) : ""} onChange={(e) => setPips(which, Number(e.target.value))} aria-label={tr(which === "sl" ? "Stop loss pips" : "Take profit pips")} /><small>{tr(inst.pip >= 1 ? "pts" : "pips")}</small></span>
                            <button type="button" aria-label={tr("More pips")} onClick={() => setPips(which, (p ?? 0) + (inst.pip >= 1 ? 10 : 1))}>+</button>
                          </div>
                          <input className="pl-pt-in is-price" inputMode="decimal" value={val} onChange={(e) => (which === "sl" ? setSlText : setTpText)(e.target.value)} aria-label={tr(which === "sl" ? "Stop loss price" : "Take profit price")} />
                        </> : <p className="pl-pt-off"><T>{which === "sl" ? "No stop" : "No target"}</T></p>}
                      </div>
                    );
                  })}
                </div>

                <div className="pl-pt-preview">
                  <div><span><T>{"Entry"}</T></span><b>{at != null ? fmt(at) : "—"}{type === "market" && <small> · <T>{"market"}</T></small>}</b></div>
                  <div><span><T>{"Risk"}</T></span><b className="pl-down">{riskUsd != null ? usd(riskUsd) : "—"}</b></div>
                  <div><span><T>{"Reward"}</T></span><b className="pl-up">{rewardUsd != null ? usd(rewardUsd, true) : "—"}</b></div>
                  <div><span>R:R</span><b>{riskUsd && rewardUsd ? `1 : ${(rewardUsd / -riskUsd).toFixed(2)}` : "—"}</b></div>
                </div>

                <button type="button" className={`pl-pt-go is-${side}`} disabled={busy || !(lots > 0) || (type === "market" && !marketOpen)} onClick={submit}>
                  <b>{type === "market" ? tr(side === "buy" ? "Place buy order" : "Place sell order") : `${tr("Place")} ${kindLabel(side, type).toLowerCase()}`}</b>
                  <small>{lots > 0 ? lots.toFixed(2) : "—"} {tr("lots")} · {inst.id}{type !== "market" && at != null ? ` @ ${fmt(at)}` : ""}</small>
                </button>
                {type === "market" && !marketOpen && <p className="pl-pt-hint is-center"><T>{"The market is closed. Place a limit or stop order instead."}</T></p>}
              </>}
            </div>
          )}

          {view === "open" && (
            <div className="pl-pt-list">
              {positions.length === 0 && <p className="pl-pt-empty"><T>{"No open positions or orders."}</T></p>}
              {positions.map((p) => {
                const now = priceOf(p.symbol);
                const v = openPnl(p, now, rateOf(p.symbol));
                const dg = p.symbol === inst.id ? inst.digits : 5;
                return (
                  <article key={p.id} className={`pl-pt-pos is-${p.side}`}>
                    <div className="pl-pt-pos-top">
                      <button type="button" className="pl-pt-pos-sym" onClick={() => onShow(p.symbol)}>{p.symbol}</button>
                      <span className={`pl-pt-side is-${p.side}`}>{kindLabel(p.side, p.status === "pending" ? p.type : "market")}</span>
                      <span className="pl-pt-pos-lots">{p.lots.toFixed(2)}</span>
                      <b className={tone(v)}>{p.status === "pending" ? <T>{"Waiting"}</T> : v != null ? usd(v, true) : "—"}</b>
                    </div>
                    <div className="pl-pt-pos-grid">
                      <span><small><T>{p.status === "pending" ? "Trigger" : "Entry"}</T></small>{(p.status === "pending" ? p.price : p.entry)?.toFixed(dg)}</span>
                      <span><small><T>{"Now"}</T></small>{now?.toFixed(dg) ?? "—"}</span>
                      <span><small><T>{"Stop"}</T></small>{p.sl?.toFixed(dg) ?? "—"}</span>
                      <span><small><T>{"Target"}</T></small>{p.tp?.toFixed(dg) ?? "—"}</span>
                    </div>
                    <div className="pl-pt-pos-act">
                      <small>{when(p.openedAt ?? p.createdAt)}</small>
                      {p.status === "open"
                        ? <button type="button" className="pl-pt-close" disabled={busy} onClick={async () => { const e = await act({ action: "close", id: p.id }); flash(!e, e ? tr(e) : tr("Position closed.")); }}><T>{"Close position"}</T></button>
                        : <button type="button" className="pl-pt-close" disabled={busy} onClick={async () => { const e = await act({ action: "cancel", id: p.id }); flash(!e, e ? tr(e) : tr("Order cancelled.")); }}><T>{"Cancel order"}</T></button>}
                    </div>
                  </article>
                );
              })}
              {positions.some((p) => p.symbol === inst.id) && <p className="pl-pt-hint is-center"><T>{"Tip: tap a position on the chart to close it, or drag its stop and target lines."}</T></p>}
            </div>
          )}

          {view === "history" && (
            <div className="pl-pt-list">
              {(data?.history.length ?? 0) === 0 && <p className="pl-pt-empty"><T>{"No closed trades yet."}</T></p>}
              {data?.history.map((p) => (
                <div key={p.id} className="pl-pt-hrow">
                  <span className={`pl-pt-side is-${p.side}`}>{tr(p.side === "buy" ? "Buy" : "Sell")}</span>
                  <span><b>{p.symbol}</b> <small>{p.lots.toFixed(2)} · {when(p.closedAt ?? p.createdAt)}</small></span>
                  <small>{p.status === "cancelled" ? tr("Cancelled") : tr(p.reason === "tp" ? "Target hit" : p.reason === "sl" ? "Stop hit" : "Closed")}</small>
                  <b className={tone(p.pnl)}>{p.pnl != null ? usd(p.pnl, true) : "—"}</b>
                </div>
              ))}
            </div>
          )}
          {msg && <p className={`pl-pt-msg ${msg.ok ? "is-ok" : "is-bad"}`} role="status">{msg.text}</p>}
          <p className="pl-pt-foot"><svg viewBox="0 0 16 16" width="12" height="12" aria-hidden><circle cx="8" cy="8" r="6.5" fill="none" stroke="currentColor" /><path d="M8 7v4M8 5v.5" stroke="currentColor" strokeLinecap="round" /></svg> <T>{"Practice account: no real money. Fills use the chart price, without spread or commission."}</T></p>
        </div>

        {dialog === "new" && <NewAccount onClose={() => setDialog(null)} onCreate={async (name, balance) => { const e = await act({ action: "account", name, balance }); if (e) flash(false, tr(e)); else setDialog(null); }} busy={busy} />}
        {dialog === "rename" && acc && <Rename name={acc.name} onClose={() => setDialog(null)} onSave={async (name) => { const e = await act({ action: "rename", name }); if (e) flash(false, tr(e)); else setDialog(null); }} busy={busy} />}
        {dialog === "broker" && <Brokers onClose={() => setDialog(null)} />}
      </aside>
    </div>
    </Portal>
  );
}

function NewAccount({ onClose, onCreate, busy }: { onClose: () => void; onCreate: (name: string, balance: number) => void; busy: boolean }) {
  const tr = useT();
  const [name, setName] = useState("");
  const [bal, setBal] = useState(100_000);
  return (
    <div className="pl-pt-dlg" role="dialog" aria-label={tr("New practice account")}>
      <h3><T>{"New practice account"}</T></h3>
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
      <p className="pl-pt-hint"><T>{"Trading a real broker account from the PipLedger chart is coming. Until then, practice on a demo account and import your broker's trades into the journal."}</T></p>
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
