"use client";

// Trading on the live chart: an order ticket, open positions and orders, on PipLedger's practice
// accounts (simulated) or on the trader's real broker account (cTrader) once linked.

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { BtInstrument } from "@/lib/backtest";
import { START_BALANCES, lotsForRisk, pendingType, pnlUsd, tradable, type PaperPos, type PaperSide, type PaperType } from "@/lib/paper";
import { T, useT, useTimeZone } from "./prefs";
import { Portal } from "./portal";
import { BrokerDialog } from "./broker-connect";
import { instrument } from "@/lib/instruments";
import type { BrokerTrade } from "./broker-trade";
import { askConfirm } from "@/lib/popups";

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
/** Money in the broker account's currency. */
const moneyIn = (cur: string) => (v: number, sign = false) => {
  let s: string;
  try { s = Math.abs(v).toLocaleString("en-US", { style: "currency", currency: cur, minimumFractionDigits: 2, maximumFractionDigits: 2 }); }
  catch { s = `${Math.abs(v).toFixed(2)} ${cur}`; }
  return `${sign && v > 0 ? "+" : v < 0 ? "−" : ""}${s}`;
};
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
  p.status !== "open" ? null
    : p.pnl != null ? p.pnl // the broker's own figure, in its account currency
    : p.entry != null && price != null ? pnlUsd(p.symbol, p.side, p.lots, p.entry, price, rate) : null;

type Paper = ReturnType<typeof usePaper>;

export function PaperTradePanel({ paper, broker = null, mode = "paper", onMode, inst, price, marketOpen, waiting = false, prefill, onClose, onShow }: {
  paper: Paper;
  /** The linked broker account, when there is one. */
  broker?: BrokerTrade | null;
  /** Which account the ticket trades on. */
  mode?: "paper" | "broker";
  onMode?: (m: "paper" | "broker") => void;
  inst: BtInstrument;
  price: number | null;
  marketOpen: boolean;
  /** Trading hours say open, but the feed has no fresh prices yet (e.g. just after the weekly open). */
  waiting?: boolean;
  prefill: PaperPrefill | null;
  onClose: () => void;
  onShow: (symbol: string) => void;
}) {
  const tr = useT();
  const tz = useTimeZone();
  const binfo = mode === "broker" ? broker?.info ?? null : null;
  const isBroker = binfo != null;
  const src = isBroker && broker ? broker : paper;
  const { data, err, busy, act } = src;
  const money = isBroker ? moneyIn(binfo.account.currency) : usd;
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
  // Limit or stop follows the price typed: sell above the market = sell limit, below = sell stop (and the reverse for buys).
  const eff: PaperType = type === "market" || at == null || price == null ? type : pendingType(side, at, price);
  const sl = slOn ? Number(slText) || null : null;
  const tp = tpOn ? Number(tpText) || null : null;
  const rate = data?.chartRate ?? null;
  const bal = data?.summary.balance ?? 0;
  // A broker's lot can differ from PipLedger's contract (indices, oil…): risk figures follow the broker's.
  const contract = instrument(inst.id).contract;
  const lotScale = isBroker && binfo.market.lotUnits && contract ? binfo.market.lotUnits / contract : 1;
  const stepLots = isBroker ? binfo.market.stepLots ?? 0.01 : 0.01;
  const minLots = isBroker ? binfo.market.minLots ?? 0.01 : 0.01;
  const onStep = (v: number) => Math.round(v / stepLots) * stepLots;
  const riskPct = Number(riskText);
  const lots = sizeMode === "lots"
    ? Number(lotsText)
    : at != null && sl != null && riskPct > 0 ? onStep((lotsForRisk(inst.id, side, at, sl, (bal * riskPct) / 100, rate) ?? 0) / lotScale) : 0;
  const scaled = (v: number | null) => (v == null ? null : Math.round(v * lotScale * 100) / 100);
  const riskUsd = at != null && sl != null && lots > 0 ? scaled(pnlUsd(inst.id, side, lots, at, sl, rate)) : null;
  const rewardUsd = at != null && tp != null && lots > 0 ? scaled(pnlUsd(inst.id, side, lots, at, tp, rate)) : null;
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
  const canTrade = isBroker ? binfo.market.listed && binfo.canTrade : tradable(inst.id);

  const submit = async () => {
    if (!(lots > 0)) return flash(false, tr(sizeMode === "risk" && sl == null ? "Set a stop to size by risk." : "Enter a size."));
    if (isBroker) {
      if (lots < minLots - 1e-9) return flash(false, `${tr("The smallest size is")} ${minLots} ${tr("lots")}.`);
      // Real money: say exactly what will be sent, and ask.
      const what = `${kindLabel(side, eff)} ${lots.toFixed(2)} ${tr("lots")} ${inst.id}${type === "market" ? ` ${tr("at market")}` : ` @ ${at != null ? fmt(at) : "—"}`}`;
      const levels = `${tr("Stop")} ${sl != null ? fmt(sl) : "—"} · ${tr("Target")} ${tp != null ? fmt(tp) : "—"}`;
      if (!(await askConfirm(`${tr(binfo.account.live ? "REAL MONEY order" : "Order on your broker's demo account")}\n${binfo.account.label}\n\n${what}\n${levels}\n\n${tr("Send this order?")}`, { ok: "Send order", danger: binfo.account.live }))) return;
    }
    const e = await act({ action: "order", symbol: inst.id, side, type: eff, lots, price: type === "market" ? undefined : at, sl, tp, ...(isBroker ? { ref: price, real: true } : {}) });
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
              <span className={`pl-pt-demo ${isBroker && binfo.account.live ? "is-live" : ""}`}><T>{isBroker ? (binfo.account.live ? "Live" : "Demo") : "Practice"}</T></span>
              <span className="pl-pt-chip-name">{isBroker ? binfo.account.label : acc?.name ?? tr("Practice account")}</span>
              <svg viewBox="0 0 12 12" width="10" height="10" aria-hidden><path d="M2 4l4 4 4-4" fill="none" stroke="currentColor" strokeWidth="1.6" /></svg>
            </button>
            {menu && (
              <div className="pl-pt-menu" role="menu">
                {broker && (
                  <>
                    <small><T>{"Broker account"}</T></small>
                    {broker.info ? (
                      <button type="button" role="menuitemradio" aria-checked={isBroker} className={isBroker ? "is-on" : ""} onClick={() => { onMode?.("broker"); setMenu(false); }}>
                        <span className={`pl-pt-demo ${broker.info.account.live ? "is-live" : ""}`}><T>{broker.info.account.live ? "Live" : "Demo"}</T></span>
                        <span className="pl-pt-menu-name">{broker.info.account.label}</span>
                        <em>{moneyIn(broker.info.account.currency)(broker.info.account.balance)}</em>
                      </button>
                    ) : <p className="pl-pt-menu-note">{broker.err ? tr(broker.err) : tr("Loading…")}</p>}
                  </>
                )}
                <small><T>{"Practice accounts"}</T></small>
                {paper.data?.accounts.map((a) => (
                  <button key={a.id} type="button" role="menuitemradio" aria-checked={!isBroker && a.id === paper.data?.account} className={!isBroker && a.id === paper.data?.account ? "is-on" : ""} onClick={() => { onMode?.("paper"); paper.switchAccount(a.id); setMenu(false); }}>
                    <span className="pl-pt-demo"><T>{"Practice"}</T></span>
                    <span className="pl-pt-menu-name">{a.name}</span>
                    <em>{usd(a.balance)}</em>
                  </button>
                ))}
                <button type="button" role="menuitem" className="is-add" onClick={() => { setDialog("new"); setMenu(false); }}>＋ <T>{"New practice account"}</T></button>
                {!isBroker && <>
                <hr />
                <button type="button" role="menuitem" onClick={() => { setDialog("rename"); setMenu(false); }}><T>{"Rename account"}</T></button>
                <button type="button" role="menuitem" onClick={async () => {
                  setMenu(false);
                  if (!(await askConfirm(tr("Reset this practice account? Its positions and history are removed and the balance goes back to the start."), { ok: "Reset account", danger: true }))) return;
                  const e = await act({ action: "reset" });
                  flash(!e, e ? tr(e) : tr("Account reset."));
                }}><T>{"Reset account"}</T></button>
                <button type="button" role="menuitem" className="is-danger" disabled={(data?.accounts.length ?? 0) <= 1} onClick={async () => {
                  setMenu(false);
                  if (!(await askConfirm(tr("Delete this practice account and its history?"), { ok: "Delete account", danger: true }))) return;
                  const e = await act({ action: "delete" });
                  if (e) flash(false, tr(e));
                }}><T>{"Delete account"}</T></button>
                </>}
                <hr />
                <button type="button" role="menuitem" className="is-broker" onClick={() => { setDialog("broker"); setMenu(false); }}>
                  <svg viewBox="0 0 20 20" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" aria-hidden><path d="M8 12l4-4M7 9l-2 2a3 3 0 0 0 4 4l2-2M13 11l2-2a3 3 0 0 0-4-4L9 7" /></svg>
                  <T>{broker ? "Broker connection" : "Connect a broker"}</T>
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
              <b>{data ? money(equity) : "—"}</b>
              {acc && !isBroker && <em className={tone(net)}>{usd(net, true)} ({((net / acc.startBalance) * 100).toFixed(2)}%)</em>}
              {isBroker && <em className="pl-pt-live-note">{binfo.account.label}</em>}
            </div>
            <dl>
              <div><dt><T>{"Balance"}</T></dt><dd>{data ? money(bal) : "—"}</dd></div>
              <div><dt><T>{"Open P&L"}</T></dt><dd className={tone(openNow)}>{data ? money(openNow, true) : "—"}</dd></div>
              {isBroker
                ? <div><dt><T>{"Leverage"}</T></dt><dd>{binfo.account.leverage ? `1:${binfo.account.leverage}` : "—"}</dd></div>
                : <div><dt><T>{"Today (UTC)"}</T></dt><dd className={tone(today)}>{data ? usd(today, true) : "—"}</dd></div>}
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
                <div><b>{inst.id}</b><small className={marketOpen ? "is-open" : waiting ? "is-wait" : ""}><i aria-hidden /> <T>{marketOpen ? "Market open" : waiting ? "Market open · waiting for prices" : "Market closed"}</T></small></div>
                <strong>{price != null ? fmt(price) : "—"}</strong>
              </div>
              {!canTrade ? (
                isBroker && !binfo.canTrade ? (
                  <div className="pl-pt-allow">
                    <p><T>{"Your cTrader link is view only. To send orders from PipLedger, reconnect and allow trading."}</T></p>
                    <a className="pl-btn pl-btn-primary" href={`/api/broker/ctrader/connect?scope=trading&next=${encodeURIComponent(typeof window !== "undefined" ? window.location.pathname + window.location.search : "/chart")}`}><T>{"Allow trading"}</T></a>
                  </div>
                ) : <p className="pl-pt-msg"><T>{isBroker ? "Your broker doesn't list this market." : "This market can't be traded on a practice account yet."}</T></p>
              ) : <>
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
                      <button key={v} type="button" role="tab" aria-selected={eff === v} className={eff === v ? "is-on" : ""}
                        onClick={() => { setType(v); if (v !== "market" && !priceText && price != null) setPriceText(fmt(price)); }}>
                        <T>{v === "market" ? "Market" : v === "limit" ? "Limit" : "Stop"}</T>
                      </button>
                    ))}
                  </div>
                </div>
                {type !== "market" && (
                  <div className="pl-pt-row">
                    <span className="pl-pt-lab"><T>{"Order price"}</T></span>
                    <input className="pl-pt-in" inputMode="decimal" value={priceText} onChange={(e) => setPriceText(e.target.value)} aria-label={tr("Order price")} />
                  </div>
                )}
                {type !== "market" && at != null && price != null && (
                  <p className="pl-pt-hint">{tr(eff === "limit"
                    ? (side === "buy" ? "Below the current price: it waits as a buy limit." : "Above the current price: it waits as a sell limit.")
                    : (side === "buy" ? "Above the current price: it waits as a buy stop." : "Below the current price: it waits as a sell stop."))}</p>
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
                    ? setLotsText(Math.max(minLots, +((Number(lotsText) || 0) - stepLots).toFixed(2)).toFixed(2))
                    : setRiskText(Math.max(0.1, +((riskPct || 0) - 0.25).toFixed(2)).toString())}>−</button>
                  <label>
                    <input inputMode="decimal" value={sizeMode === "lots" ? lotsText : riskText} onChange={(e) => (sizeMode === "lots" ? setLotsText : setRiskText)(e.target.value)} aria-label={tr(sizeMode === "lots" ? "Size (lots)" : "Risk %")} />
                    <small>{sizeMode === "lots" ? tr("lots") : "%"}</small>
                  </label>
                  <button type="button" aria-label={tr("More")} onClick={() => sizeMode === "lots"
                    ? setLotsText(Math.min(isBroker ? binfo.market.maxLots ?? 100 : 100, +((Number(lotsText) || 0) + stepLots).toFixed(2)).toFixed(2))
                    : setRiskText(Math.min(10, +((riskPct || 0) + 0.25).toFixed(2)).toString())}>+</button>
                </div>
                <p className="pl-pt-hint">
                  {sizeMode === "risk"
                    ? (sl == null ? <T>{"Set a stop to size by risk."}</T> : <>= <b>{lots > 0 ? lots.toFixed(2) : "—"}</b> {tr("lots")}</>)
                    : <>{lots > 0 ? `${Math.round(lots * (isBroker && binfo.market.lotUnits ? binfo.market.lotUnits : contract ?? 100_000)).toLocaleString("en-US")} ${tr("units")}` : ""}{riskUsd != null && bal > 0 ? ` · ${((-riskUsd / bal) * 100).toFixed(2)}% ${tr("of the account at risk")}` : ""}</>}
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
                  <div><span><T>{"Risk"}</T></span><b className="pl-down">{riskUsd != null ? `${isBroker && binfo.account.currency !== "USD" ? "≈ " : ""}${usd(riskUsd)}` : "—"}</b></div>
                  <div><span><T>{"Reward"}</T></span><b className="pl-up">{rewardUsd != null ? `${isBroker && binfo.account.currency !== "USD" ? "≈ " : ""}${usd(rewardUsd, true)}` : "—"}</b></div>
                  <div><span>R:R</span><b>{riskUsd && rewardUsd ? `1 : ${(rewardUsd / -riskUsd).toFixed(2)}` : "—"}</b></div>
                </div>

                <button type="button" className={`pl-pt-go is-${side} ${isBroker && binfo.account.live ? "is-real" : ""}`} disabled={busy || !(lots > 0) || (type === "market" && !marketOpen && !isBroker)} onClick={submit}>
                  <b>{busy && isBroker ? tr("Sending to your broker…") : type === "market" ? tr(side === "buy" ? "Place buy order" : "Place sell order") : `${tr("Place")} ${kindLabel(side, eff).toLowerCase()}`}</b>
                  <small>{lots > 0 ? lots.toFixed(2) : "—"} {tr("lots")} · {inst.id}{type !== "market" && at != null ? ` @ ${fmt(at)}` : ""}</small>
                </button>
                {type === "market" && !marketOpen && <p className="pl-pt-hint is-center"><T>{waiting ? "The market is open, but the price feed hasn't sent new prices yet. Try again in a few minutes, or place a limit or stop order." : "The market is closed. Place a limit or stop order instead."}</T></p>}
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
                      <b className={tone(v)}>{p.status === "pending" ? <T>{"Waiting"}</T> : v != null ? money(v, true) : "—"}</b>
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
                        ? <button type="button" className="pl-pt-close" disabled={busy} onClick={async () => {
                          if (isBroker && !(await askConfirm(`${tr("Close this position on your broker account?")}\n${p.symbol} ${p.lots.toFixed(2)} ${tr("lots")}`, { ok: "Close position", danger: true }))) return;
                          const e = await act({ action: "close", id: p.id }); flash(!e, e ? tr(e) : tr("Position closed."));
                        }}><T>{"Close position"}</T></button>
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
              {(data?.history.length ?? 0) === 0 && <p className="pl-pt-empty"><T>{isBroker ? "Your broker account's history is in cTrader." : "No closed trades yet."}</T></p>}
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
          {isBroker
            ? <p className={`pl-pt-foot ${binfo.account.live ? "is-real" : ""}`}><svg viewBox="0 0 16 16" width="12" height="12" aria-hidden><circle cx="8" cy="8" r="6.5" fill="none" stroke="currentColor" /><path d="M8 4.5v4.5M8 11v.5" stroke="currentColor" strokeLinecap="round" /></svg> <T>{binfo.account.live ? "Real account: orders go to your broker with real money, at its prices, spread and commission." : "Your broker's demo account: orders go to cTrader, without real money."}</T></p>
            : <p className="pl-pt-foot"><svg viewBox="0 0 16 16" width="12" height="12" aria-hidden><circle cx="8" cy="8" r="6.5" fill="none" stroke="currentColor" /><path d="M8 7v4M8 5v.5" stroke="currentColor" strokeLinecap="round" /></svg> <T>{"Practice account: no real money. Fills use the chart price, without spread or commission."}</T></p>}
        </div>

        {dialog === "new" && <NewAccount onClose={() => setDialog(null)} onCreate={async (name, balance) => { const e = await act({ action: "account", name, balance }); if (e) flash(false, tr(e)); else setDialog(null); }} busy={busy} />}
        {dialog === "rename" && acc && <Rename name={acc.name} onClose={() => setDialog(null)} onSave={async (name) => { const e = await act({ action: "rename", name }); if (e) flash(false, tr(e)); else setDialog(null); }} busy={busy} />}
        {dialog === "broker" && <BrokerDialog onClose={() => setDialog(null)} />}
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
