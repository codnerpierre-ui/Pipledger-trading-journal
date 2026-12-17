// A trader's linked broker (cTrader) in the database: tokens kept sealed, refreshed before they
// expire, and the chart candles read from the broker for the account they picked.
import { db } from "./db";
import { BT_TIMEFRAMES, aggregate, type BtTimeframe, type Candle } from "./backtest";
import { chartInstrument } from "./live-chart";
import { CT_BASE, CT_PERIOD, ctAccountState, ctCandles, ctExecute, ctStreamSpots, ctSymbolMap, ctTokens, ctraderConfig, type CtAccount, type CtAction, type CtScope, type CtTokens } from "./ctrader";
import { levelsOk, type PaperPos } from "./paper";
import { open, seal } from "./secret-box";

const key = () => process.env.BROKER_TOKEN_KEY || ctraderConfig()?.clientSecret || "";

export interface BrokerStatus {
  configured: boolean;
  connected: boolean;
  accounts: CtAccount[];
  accountId: string | null;
  useForChart: boolean;
  label: string | null; // e.g. "Fusion Markets · 123456 (live)"
  markets: number; // chart markets this account has prices for
  canTrade: boolean; // the trader allowed orders (scope "trading")
}

const accountsOf = (raw: unknown): CtAccount[] => (Array.isArray(raw) ? (raw as CtAccount[]).filter((a) => a && Number.isFinite(a.id)) : []);
const labelOf = (a: CtAccount | undefined) => (a ? `${a.broker || "cTrader"}${a.login ? ` · ${a.login}` : ""} (${a.live ? "live" : "demo"})` : null);

export async function brokerStatus(userId: string): Promise<BrokerStatus> {
  const c = await db.brokerConnection.findUnique({ where: { userId_provider: { userId, provider: "ctrader" } } });
  const accounts = accountsOf(c?.accounts);
  const acc = accounts.find((a) => String(a.id) === c?.accountId);
  return {
    configured: !!ctraderConfig(),
    connected: !!c,
    accounts,
    accountId: c?.accountId ?? null,
    useForChart: c?.useForChart ?? false,
    label: labelOf(acc),
    markets: Object.keys((c?.symbols ?? {}) as Record<string, number>).length,
    canTrade: c?.scope === "trading",
  };
}

/** Store a new link (or replace it): tokens, accounts, the account to use and its symbols. */
export async function saveConnection(userId: string, t: CtTokens, accounts: CtAccount[], scope: CtScope = "accounts"): Promise<void> {
  // Reconnecting (e.g. to allow trading) keeps the account and chart choice the trader made.
  const prev = await db.brokerConnection.findUnique({ where: { userId_provider: { userId, provider: "ctrader" } } });
  const pick = accounts.find((a) => String(a.id) === prev?.accountId) ?? accounts.find((a) => a.live) ?? accounts[0];
  let symbols: Record<string, number> = {};
  if (pick) {
    try { symbols = await ctSymbolMap(pick, t.accessToken); } catch (e) { console.error("ctrader symbols", e); }
  }
  const data = {
    accessToken: seal(t.accessToken, key()),
    refreshToken: seal(t.refreshToken, key()),
    expiresAt: new Date(Date.now() + t.expiresIn * 1000),
    accounts: accounts as unknown as object[],
    accountId: pick ? String(pick.id) : null,
    symbols,
    useForChart: prev?.useForChart ?? true,
    scope,
  };
  await db.brokerConnection.upsert({
    where: { userId_provider: { userId, provider: "ctrader" } },
    create: { userId, provider: "ctrader", ...data },
    update: data,
  });
}

/** The link with a usable access token (refreshed when close to expiry), or null. */
async function live(userId: string) {
  const c = await db.brokerConnection.findUnique({ where: { userId_provider: { userId, provider: "ctrader" } } });
  const cfg = ctraderConfig();
  if (!c || !cfg) return null;
  let token = open(c.accessToken, key());
  if (!token) return null;
  if (c.expiresAt.getTime() < Date.now() + 2 * 86400_000) {
    const refresh = open(c.refreshToken, key());
    if (refresh) {
      try {
        const t = await ctTokens({ grant_type: "refresh_token", refresh_token: refresh, client_id: cfg.clientId, client_secret: cfg.clientSecret });
        await db.brokerConnection.update({ where: { id: c.id }, data: { accessToken: seal(t.accessToken, key()), refreshToken: seal(t.refreshToken || refresh, key()), expiresAt: new Date(Date.now() + t.expiresIn * 1000) } });
        token = t.accessToken;
      } catch (e) {
        console.error("ctrader refresh", e);
      }
    }
  }
  const acc = accountsOf(c.accounts).find((a) => String(a.id) === c.accountId);
  return acc ? { c, token, acc } : null;
}

/** Use another of the linked accounts for prices (and load its symbols). */
export async function selectAccount(userId: string, accountId: string): Promise<boolean> {
  const l = await live(userId);
  if (!l) return false;
  const acc = accountsOf(l.c.accounts).find((a) => String(a.id) === accountId);
  if (!acc) return false;
  const symbols = await ctSymbolMap(acc, l.token);
  await db.brokerConnection.update({ where: { id: l.c.id }, data: { accountId, symbols } });
  return true;
}

/**
 * Chart candles from the broker for a market and timeframe, or null when the trader has no broker
 * for charts or the broker doesn't list the market (the chart then uses the public feed).
 */
export async function brokerCandles(userId: string, symbol: string, tf: BtTimeframe, fromSec: number, toSec: number, opts: { replay?: boolean } = {}): Promise<{ candles: Candle[]; source: string } | null> {
  const l = await live(userId);
  // The replay uses the broker's history whenever one is linked; the live chart only when the trader chose it.
  if (!l || (!opts.replay && !l.c.useForChart)) return null;
  const inst = chartInstrument(symbol);
  const symbolId = inst ? (l.c.symbols as Record<string, number>)[inst.id] : undefined;
  if (!inst || symbolId == null) return null;
  // The broker's own bars, daily ones on its trading day, like its platform shows them.
  const base = CT_PERIOD[tf] != null ? tf : CT_BASE[tf] ?? "H1";
  let candles = await ctCandles(l.acc, l.token, symbolId, base, fromSec, toSec, inst.digits, BT_TIMEFRAMES[base].seconds);
  if (base !== tf) candles = aggregate(candles, BT_TIMEFRAMES[tf].seconds);
  return { candles, source: labelOf(l.acc) ?? "cTrader" };
}

/**
 * Live prices from the trader's broker for the chart's market (bid and ask as they change),
 * for `forMs`. False when the chart doesn't use the broker's prices or it doesn't list the market.
 */
export async function brokerSpotStream(userId: string, symbol: string, onTick: (t: { bid: number | null; ask: number | null; time: number | null }) => void, forMs: number, signal?: AbortSignal): Promise<boolean> {
  const l = await live(userId);
  if (!l || !l.c.useForChart) return false;
  const inst = chartInstrument(symbol);
  const symbolId = inst ? (l.c.symbols as Record<string, number>)[inst.id] : undefined;
  if (!inst || symbolId == null) return false;
  await ctStreamSpots(l.acc, l.token, symbolId, onTick, forMs, signal);
  return true;
}

/* ── The broker account in the trade panel ─────────────────────────────── */

export interface BrokerTradeState {
  account: { id: number; live: boolean; label: string; currency: string; balance: number; equity: number; openPnl: number; leverage: number | null };
  canTrade: boolean;
  /** The chart's market as the broker lists it: its lot in units and size rules (in lots). */
  market: { listed: boolean; lotUnits: number | null; minLots: number | null; stepLots: number | null; maxLots: number | null };
  positions: PaperPos[];
}

/** Ids in the panel: "p<positionId>" for positions, "o<orderId>" for pending orders. */
const posKey = (id: number) => `p${id}`;
const orderKey = (id: number) => `o${id}`;

/** Balance, equity, positions and orders of the trader's broker account, shaped like the practice ones. */
export async function brokerTradeState(userId: string, symbol: string): Promise<BrokerTradeState | null> {
  const l = await live(userId);
  if (!l) return null;
  const map = (l.c.symbols ?? {}) as Record<string, number>;
  const ours = new Map(Object.entries(map).map(([k, v]) => [v, k]));
  const inst = chartInstrument(symbol);
  const symbolId = inst ? map[inst.id] : undefined;
  const st = await ctAccountState(l.acc, l.token, symbolId != null ? [symbolId] : []);
  const lots = (vol: number, sym: number) => { const s = st.symbols[sym]; return s ? Math.round((vol / s.lotSize) * 100) / 100 : vol / 10_000_000; };
  const positions: PaperPos[] = [
    ...st.positions.map((p): PaperPos => ({
      id: posKey(p.positionId), symbol: ours.get(p.symbolId) ?? `#${p.symbolId}`, side: p.side, lots: lots(p.volume, p.symbolId), type: "market", price: null,
      entry: p.entry, sl: p.sl, tp: p.tp, status: "open", createdAt: p.openedAt ?? 0, openedAt: p.openedAt, closedAt: null, exit: null,
      pnl: st.pnl[p.positionId] ?? null, reason: null,
    })),
    ...st.orders.map((o): PaperPos => ({
      id: orderKey(o.orderId), symbol: ours.get(o.symbolId) ?? `#${o.symbolId}`, side: o.side, lots: lots(o.volume, o.symbolId), type: o.type, price: o.price,
      entry: null, sl: o.sl, tp: o.tp, status: "pending", createdAt: o.createdAt ?? 0, openedAt: null, closedAt: null, exit: null, pnl: null, reason: null,
    })),
  ];
  const openPnl = Object.values(st.pnl).reduce((a, b) => a + b, 0);
  const sym = symbolId != null ? st.symbols[symbolId] : undefined;
  const per = (v: number | undefined) => (sym && v != null ? Math.round((v / sym.lotSize) * 1e6) / 1e6 : null);
  return {
    account: { id: l.acc.id, live: l.acc.live, label: labelOf(l.acc) ?? "cTrader", currency: st.currency, balance: st.balance, equity: Math.round((st.balance + openPnl) * 100) / 100, openPnl: Math.round(openPnl * 100) / 100, leverage: st.leverage },
    canTrade: l.c.scope === "trading",
    market: { listed: symbolId != null, lotUnits: sym ? sym.lotSize / 100 : null, minLots: per(sym?.minVolume), stepLots: per(sym?.stepVolume), maxLots: per(sym?.maxVolume) },
    positions,
  };
}

const idOf = (key: unknown, prefix: "p" | "o"): number | null => {
  const m = typeof key === "string" ? new RegExp(`^${prefix}(\\d+)$`).exec(key) : null;
  return m ? Number(m[1]) : null;
};
const price = (v: unknown): number | null => (typeof v === "number" && Number.isFinite(v) && v > 0 ? v : null);

/**
 * A trading request from the panel or the chart, in the practice account's shape:
 * order | close (pct) | closeall (symbol) | modify (sl, tp, price) | cancel. Returns an error
 * message for the trader, or null when cTrader confirmed it.
 */
export async function brokerTrade(userId: string, b: Record<string, unknown>): Promise<string | null> {
  const l = await live(userId);
  if (!l) return "Connect your broker first.";
  if (l.c.scope !== "trading") return "Allow trading on your cTrader link first (Broker connection → Allow trading).";
  const map = (l.c.symbols ?? {}) as Record<string, number>;
  let a: CtAction;
  switch (b.action) {
    case "order": {
      const inst = chartInstrument(String(b.symbol ?? ""));
      const symbolId = inst ? map[inst.id] : undefined;
      if (!inst || symbolId == null) return "Your broker doesn't list this market.";
      const side = b.side === "sell" ? "sell" : b.side === "buy" ? "buy" : null;
      const type = b.type === "limit" || b.type === "stop" ? b.type : b.type === "market" ? "market" : null;
      const lots = typeof b.lots === "number" ? b.lots : NaN;
      const ref = price(b.ref);
      if (!side || !type || !(lots > 0) || ref == null) return "Invalid order.";
      if (b.real !== true) return "Confirm the order first.";
      const at = type === "market" ? ref : price(b.price);
      if (at == null) return "Enter the order price.";
      const sl = price(b.sl);
      const tp = price(b.tp);
      const bad = levelsOk(side, at, sl, tp);
      if (bad) return bad;
      a = { kind: "order", symbolId, side, type, lots, price: type === "market" ? null : at, ref, sl, tp, clientOrderId: `pl${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}` };
      break;
    }
    case "close": {
      const id = idOf(b.id, "p");
      if (id == null) return "Position not found.";
      const pct = typeof b.pct === "number" && b.pct > 0 && b.pct < 100 ? b.pct : 100;
      a = { kind: "close", positionId: id, pct };
      break;
    }
    case "closeall": {
      const inst = typeof b.symbol === "string" ? chartInstrument(b.symbol) : null;
      const symbolId = inst ? map[inst.id] ?? -1 : null;
      a = { kind: "closeAll", symbolId };
      break;
    }
    case "modify": {
      const sl = b.sl === null ? null : price(b.sl);
      const tp = b.tp === null ? null : price(b.tp);
      const pid = idOf(b.id, "p");
      const oid = idOf(b.id, "o");
      if (pid != null) a = { kind: "modifyPosition", positionId: pid, sl, tp };
      else if (oid != null) a = { kind: "modifyOrder", orderId: oid, price: price(b.price), sl, tp };
      else return "Position not found.";
      break;
    }
    case "cancel": {
      const id = idOf(b.id, "o");
      if (id == null) return "Order not found.";
      a = { kind: "cancel", orderId: id };
      break;
    }
    default:
      return "Invalid request.";
  }
  try {
    await ctExecute(l.acc, l.token, a);
    return null;
  } catch (e) {
    console.error("ctrader trade", a.kind, e);
    const msg = (e as Error).message || "";
    if (msg.startsWith("cTrader:")) return msg.replace(/^cTrader:\s*/, "cTrader refused it: ");
    // The connection dropped or took too long: the request may still have gone through.
    if (!msg || /^cTrader (took too long|closed the connection|connection failed|did not answer)/.test(msg)) {
      return "cTrader didn't confirm in time. Check your positions in cTrader before trying again.";
    }
    return msg;
  }
}
