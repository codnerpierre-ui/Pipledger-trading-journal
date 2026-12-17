// cTrader Open API (Spotware): the trader's own broker prices for the chart, the account's
// balance and positions, and (with the "trading" permission) orders on it.
// JSON messages over a WebSocket (port 5036). Each call opens a short session: authorise the
// application, then the trading account, run the requests, close. Server side only.
import type { BtTimeframe, Candle } from "./backtest";
import { instrument } from "./instruments";

export const CT_AUTH_URL = "https://id.ctrader.com/my/settings/openapi/grantingaccess/";
export const CT_TOKEN_URL = "https://openapi.ctrader.com/apps/token";
const HOST = { live: "wss://live.ctraderapi.com:5036", demo: "wss://demo.ctraderapi.com:5036" };

/** Message types (ProtoOAPayloadType) used here. */
export const PT = {
  APP_AUTH_REQ: 2100, APP_AUTH_RES: 2101,
  ACCOUNT_AUTH_REQ: 2102, ACCOUNT_AUTH_RES: 2103,
  SYMBOLS_LIST_REQ: 2114, SYMBOLS_LIST_RES: 2115,
  GET_TRENDBARS_REQ: 2137, GET_TRENDBARS_RES: 2138,
  ERROR_RES: 2142,
  ACCOUNTS_BY_TOKEN_REQ: 2149, ACCOUNTS_BY_TOKEN_RES: 2150,
  NEW_ORDER_REQ: 2106, CANCEL_ORDER_REQ: 2108, AMEND_ORDER_REQ: 2109, AMEND_POSITION_SLTP_REQ: 2110, CLOSE_POSITION_REQ: 2111,
  ASSET_LIST_REQ: 2112, ASSET_LIST_RES: 2113,
  SYMBOL_BY_ID_REQ: 2116, SYMBOL_BY_ID_RES: 2117,
  TRADER_REQ: 2121, TRADER_RES: 2122,
  RECONCILE_REQ: 2124, RECONCILE_RES: 2125,
  EXECUTION_EVENT: 2126, ORDER_ERROR_EVENT: 2132,
  UNREALIZED_PNL_REQ: 2187, UNREALIZED_PNL_RES: 2188,
  SUBSCRIBE_SPOTS_REQ: 2127, SUBSCRIBE_SPOTS_RES: 2128, SPOT_EVENT: 2131,
  HEARTBEAT: 51,
} as const;

/** ProtoOAExecutionType values used here. */
export const EXEC = { ACCEPTED: 2, FILLED: 3, REPLACED: 4, CANCELLED: 5, EXPIRED: 6, REJECTED: 7, CANCEL_REJECTED: 8, PARTIAL_FILL: 11 } as const;
/** ProtoOAOrderType / ProtoOATradeSide. */
export const ORDER_TYPE = { market: 1, limit: 2, stop: 3 } as const;
export const SIDE = { buy: 1, sell: 2 } as const;

/** ProtoOATrendbarPeriod for each chart timeframe. */
export const CT_PERIOD: Partial<Record<BtTimeframe, number>> = { M1: 1, M3: 3, M5: 5, M15: 7, M30: 8, H1: 9, H4: 10, D1: 12, W1: 13, MN: 14 };
/** Timeframes cTrader doesn't have: built from these. */
export const CT_BASE: Partial<Record<BtTimeframe, BtTimeframe>> = { M45: "M15", H2: "H1", H3: "H1" };

export function ctraderConfig(): { clientId: string; clientSecret: string } | null {
  const clientId = process.env.CTRADER_CLIENT_ID?.trim();
  const clientSecret = process.env.CTRADER_CLIENT_SECRET?.trim();
  return clientId && clientSecret ? { clientId, clientSecret } : null;
}

export const ctRedirectUri = (origin: string) => `${origin}/api/broker/ctrader/callback`;

export type CtScope = "accounts" | "trading";

export function ctAuthorizeUrl(clientId: string, redirectUri: string, state: string, scope: CtScope = "accounts"): string {
  const u = new URL(CT_AUTH_URL);
  u.searchParams.set("client_id", clientId);
  u.searchParams.set("redirect_uri", redirectUri);
  // "accounts": view only (prices, balance, positions). "trading": also orders, when the trader asks for it.
  u.searchParams.set("scope", scope);
  u.searchParams.set("product", "web");
  u.searchParams.set("state", state);
  return u.toString();
}

export interface CtTokens { accessToken: string; refreshToken: string; expiresIn: number }

/** Exchange an authorisation code, or refresh, for tokens. */
export async function ctTokens(params: Record<string, string>): Promise<CtTokens> {
  const u = new URL(CT_TOKEN_URL);
  for (const [k, v] of Object.entries(params)) u.searchParams.set(k, v);
  const res = await fetch(u, { method: "GET", headers: { Accept: "application/json" }, signal: AbortSignal.timeout(10_000), cache: "no-store" });
  const j = (await res.json().catch(() => ({}))) as Record<string, unknown>;
  if (!res.ok || j.errorCode || typeof j.accessToken !== "string") throw new Error(`cTrader token: ${String(j.errorCode ?? res.status)} ${String(j.description ?? "")}`.trim());
  return { accessToken: j.accessToken, refreshToken: String(j.refreshToken ?? ""), expiresIn: Number(j.expiresIn) || 2_628_000 };
}

export interface CtAccount { id: number; live: boolean; login: number | null; broker: string }

/** Accounts in the token's response. */
export function parseAccounts(payload: unknown): CtAccount[] {
  const list = (payload as { ctidTraderAccount?: unknown[] } | null)?.ctidTraderAccount;
  if (!Array.isArray(list)) return [];
  const out: CtAccount[] = [];
  for (const a of list) {
    const r = (a ?? {}) as Record<string, unknown>;
    const id = Number(r.ctidTraderAccountId);
    if (!Number.isFinite(id) || id <= 0) continue;
    out.push({ id, live: r.isLive === true, login: r.traderLogin != null ? Number(r.traderLogin) : null, broker: typeof r.brokerTitleShort === "string" ? r.brokerTitleShort : "" });
  }
  return out;
}

/**
 * The broker's symbol id for each chart market: broker names ("XTIUSD", "US500", "DE40"…) are
 * read with the same aliases as the journal, so they land on PipLedger's ids.
 */
export function mapSymbols(payload: unknown): Record<string, number> {
  const list = (payload as { symbol?: unknown[] } | null)?.symbol;
  if (!Array.isArray(list)) return {};
  const out: Record<string, number> = {};
  for (const s of list) {
    const r = (s ?? {}) as Record<string, unknown>;
    const name = typeof r.symbolName === "string" ? r.symbolName : "";
    const id = Number(r.symbolId);
    if (!name || !Number.isFinite(id) || r.enabled === false) continue;
    const ours = instrument(name).symbol;
    // The plain name wins over variants (EURUSD over EURUSD.m) when a broker lists both.
    if (out[ours] == null || name.toUpperCase() === ours) out[ours] = id;
  }
  return out;
}

/** Trendbars to candles. Prices come in 1/100000 of a unit; times in minutes. */
export function toCandles(payload: unknown, digits: number): Candle[] {
  const bars = (payload as { trendbar?: unknown[] } | null)?.trendbar;
  if (!Array.isArray(bars)) return [];
  const f = (v: number) => +(v / 100_000).toFixed(digits);
  const out: Candle[] = [];
  for (const b of bars) {
    const r = (b ?? {}) as Record<string, unknown>;
    const low = Number(r.low);
    const t = Number(r.utcTimestampInMinutes) * 60;
    if (!Number.isFinite(low) || !Number.isFinite(t) || low <= 0) continue;
    const o = f(low + Number(r.deltaOpen ?? 0));
    const h = f(low + Number(r.deltaHigh ?? 0));
    const c = f(low + Number(r.deltaClose ?? 0));
    out.push({ t, o, h, l: f(low), c });
  }
  out.sort((a, b) => a.t - b.t);
  return out.filter((k, i) => i === 0 || k.t > out[i - 1].t);
}

/**
 * Send a request and wait for its answer. `until` keeps waiting through several messages (an
 * order is first accepted, then filled) until it returns true; `orderKey` also catches order
 * events cTrader sends without the request's id, by the order's clientOrderId.
 */
type Send = (payloadType: number, payload: Record<string, unknown>, expect: number, opts?: { until?: (payloadType: number, payload: Record<string, unknown>) => boolean; orderKey?: string }) => Promise<Record<string, unknown>>;

/** The order id sent with an order (clientOrderId), as an event carries it. */
const orderKeyOf = (p: Record<string, unknown> | undefined): string | undefined => {
  const o = p?.order as Record<string, unknown> | undefined;
  return typeof o?.clientOrderId === "string" ? o.clientOrderId : undefined;
};

/**
 * One short Open API session on the live or demo server: the application is authorised, then
 * `run` makes its requests. Closed when `run` ends or after `timeoutMs`.
 */
export async function ctSession<T>(live: boolean, run: (send: Send) => Promise<T>, timeoutMs = 20_000, onEvent?: (payloadType: number, payload: Record<string, unknown>) => void): Promise<T> {
  const cfg = ctraderConfig();
  if (!cfg) throw new Error("cTrader is not configured.");
  const WS = (globalThis as { WebSocket?: typeof WebSocket }).WebSocket;
  if (!WS) throw new Error("WebSocket is not available on this server.");
  const ws = new WS(live ? HOST.live : HOST.demo);
  const waiting = new Map<string, { expect: number; ok: (p: Record<string, unknown>) => void; fail: (e: Error) => void; until?: (pt: number, p: Record<string, unknown>) => boolean; orderKey?: string }>();
  let seq = 0;
  let dead: Error | null = null;
  const failAll = (e: Error) => { dead = e; for (const w of waiting.values()) w.fail(e); waiting.clear(); };
  ws.onmessage = (ev) => {
    let m: { clientMsgId?: string; payloadType?: number; payload?: Record<string, unknown> };
    try { m = JSON.parse(String(ev.data)); } catch { return; }
    if (m.payloadType === PT.HEARTBEAT) return;
    let key = m.clientMsgId && waiting.has(m.clientMsgId) ? m.clientMsgId : undefined;
    if (!key && (m.payloadType === PT.EXECUTION_EVENT || m.payloadType === PT.ORDER_ERROR_EVENT)) {
      const ok = orderKeyOf(m.payload);
      if (ok) for (const [k, w] of waiting) if (w.orderKey === ok) { key = k; break; }
    }
    const w = key ? waiting.get(key) : undefined;
    if (!w || !key) { if (m.payloadType && onEvent) onEvent(m.payloadType, m.payload ?? {}); return; }
    const p = m.payload ?? {};
    if (m.payloadType === PT.ERROR_RES || m.payloadType === PT.ORDER_ERROR_EVENT) {
      waiting.delete(key);
      w.fail(new Error(`cTrader: ${String(p.errorCode ?? "error")} ${String(p.description ?? "")}`.trim()));
      return;
    }
    if (w.until) {
      let done = false;
      try { done = w.until(m.payloadType ?? 0, p); } catch (e) { waiting.delete(key); w.fail(e as Error); return; }
      if (!done) return;
    }
    waiting.delete(key);
    w.ok(p);
  };
  ws.onerror = () => failAll(new Error("cTrader connection failed."));
  ws.onclose = () => failAll(new Error("cTrader closed the connection."));
  await new Promise<void>((res, rej) => {
    const t = setTimeout(() => rej(new Error("cTrader did not answer.")), 10_000);
    ws.onopen = () => { clearTimeout(t); res(); };
    const prevErr = ws.onerror;
    ws.onerror = (e) => { clearTimeout(t); rej(new Error("cTrader connection failed.")); prevErr?.call(ws, e); };
  });
  const send: Send = (payloadType, payload, expect, opts) => new Promise((ok, fail) => {
    if (dead) return fail(dead);
    const clientMsgId = `pl${++seq}`;
    waiting.set(clientMsgId, { expect, ok, fail, until: opts?.until, orderKey: opts?.orderKey });
    ws.send(JSON.stringify({ clientMsgId, payloadType, payload }));
  });
  const timer = setTimeout(() => { failAll(new Error("cTrader took too long.")); try { ws.close(); } catch { /* closed */ } }, timeoutMs);
  try {
    await send(PT.APP_AUTH_REQ, { clientId: cfg.clientId, clientSecret: cfg.clientSecret }, PT.APP_AUTH_RES);
    return await run(send);
  } finally {
    clearTimeout(timer);
    try { ws.close(); } catch { /* closed */ }
  }
}

/** The trading accounts a token can see. */
export const ctAccounts = (accessToken: string) =>
  ctSession(true, async (send) => parseAccounts(await send(PT.ACCOUNTS_BY_TOKEN_REQ, { accessToken }, PT.ACCOUNTS_BY_TOKEN_RES)));

/** Authorise an account, then run more requests on it. */
export const ctWithAccount = <T,>(acc: { id: number; live: boolean }, accessToken: string, run: (send: Send) => Promise<T>, timeoutMs?: number) =>
  ctSession(acc.live, async (send) => {
    await send(PT.ACCOUNT_AUTH_REQ, { ctidTraderAccountId: acc.id, accessToken }, PT.ACCOUNT_AUTH_RES);
    return run(send);
  }, timeoutMs);

/** The account's symbol ids for PipLedger's markets. */
export const ctSymbolMap = (acc: { id: number; live: boolean }, accessToken: string) =>
  ctWithAccount(acc, accessToken, async (send) => mapSymbols(await send(PT.SYMBOLS_LIST_REQ, { ctidTraderAccountId: acc.id }, PT.SYMBOLS_LIST_RES)));

/** Merge candle lists by time (later lists win). */
export function mergeCandles(a: Candle[], b: Candle[]): Candle[] {
  const m = new Map<number, Candle>();
  for (const k of a) m.set(k.t, k);
  for (const k of b) m.set(k.t, k);
  return [...m.values()].sort((x, y) => x.t - y.t);
}

/**
 * Candles of one market from the broker, oldest first. A long range comes in chunks: the next
 * request goes back (or forward) from the chunk received, a few chunks at most.
 */
export const ctCandles = (acc: { id: number; live: boolean }, accessToken: string, symbolId: number, tf: BtTimeframe, fromSec: number, toSec: number, digits: number, stepSec: number) =>
  ctWithAccount(acc, accessToken, async (send) => {
    let from = fromSec;
    let to = toSec;
    let all: Candle[] = [];
    for (let i = 0; i < 5 && from < to; i++) {
      const res = await send(PT.GET_TRENDBARS_REQ, { ctidTraderAccountId: acc.id, symbolId, period: CT_PERIOD[tf] ?? CT_PERIOD[CT_BASE[tf] ?? "H1"], fromTimestamp: from * 1000, toTimestamp: to * 1000 }, PT.GET_TRENDBARS_RES);
      const chunk = toCandles(res, digits);
      all = mergeCandles(all, chunk);
      if (!res.hasMore || !chunk.length) break;
      // The chunk reaches the end of the window: fetch what is before it; otherwise what is after.
      if (to - chunk[chunk.length - 1].t <= 3 * stepSec + 7 * 86400) to = chunk[0].t - 1;
      else from = chunk[chunk.length - 1].t + 1;
    }
    return all;
  });

/* ── Account, positions and orders ─────────────────────────────────────── */

export interface CtSymbolInfo { symbolId: number; digits: number; lotSize: number; minVolume: number; maxVolume: number; stepVolume: number }
export interface CtPosition { positionId: number; symbolId: number; side: "buy" | "sell"; volume: number; entry: number; sl: number | null; tp: number | null; openedAt: number | null; swap: number; commission: number }
export interface CtOrder { orderId: number; symbolId: number; side: "buy" | "sell"; volume: number; type: "limit" | "stop"; price: number; sl: number | null; tp: number | null; createdAt: number | null }
export interface CtAccountState {
  balance: number;
  currency: string;
  leverage: number | null;
  moneyDigits: number;
  positions: CtPosition[];
  orders: CtOrder[];
  pnl: Record<number, number>; // positionId -> net unrealised P&L, in the account currency
  symbols: Record<number, CtSymbolInfo>;
}

const num = (v: unknown): number | null => {
  const n = typeof v === "string" ? Number(v) : typeof v === "number" ? v : NaN;
  return Number.isFinite(n) ? n : null;
};
const sideOf = (v: unknown): "buy" | "sell" => (num(v) === 2 || v === "SELL" ? "sell" : "buy");
const ms = (v: unknown) => { const n = num(v); return n ? Math.floor(n / 1000) : null; };

/** Balance and settings of the account (ProtoOATraderRes). Money comes in 10^-moneyDigits units. */
export function parseTrader(payload: unknown): { balance: number; moneyDigits: number; depositAssetId: number | null; leverage: number | null; broker: string } | null {
  const t = (payload as { trader?: Record<string, unknown> } | null)?.trader;
  const bal = num(t?.balance);
  if (!t || bal == null) return null;
  const md = num(t.moneyDigits) ?? 2;
  const lev = num(t.leverageInCents);
  return { balance: bal / 10 ** md, moneyDigits: md, depositAssetId: num(t.depositAssetId), leverage: lev ? lev / 100 : null, broker: typeof t.brokerName === "string" ? t.brokerName : "" };
}

/** Open positions and pending orders (ProtoOAReconcileRes); market orders still filling are left out. */
export function parseReconcile(payload: unknown, moneyDigits = 2): { positions: CtPosition[]; orders: CtOrder[] } {
  const r = (payload ?? {}) as { position?: Record<string, unknown>[]; order?: Record<string, unknown>[] };
  const positions: CtPosition[] = [];
  for (const p of r.position ?? []) {
    const td = (p.tradeData ?? {}) as Record<string, unknown>;
    const id = num(p.positionId);
    const sym = num(td.symbolId);
    const vol = num(td.volume);
    const price = num(p.price);
    if (id == null || sym == null || !vol || !price) continue;
    const md = num(p.moneyDigits) ?? moneyDigits;
    positions.push({
      positionId: id, symbolId: sym, side: sideOf(td.tradeSide), volume: vol, entry: price,
      sl: num(p.stopLoss) || null, tp: num(p.takeProfit) || null, openedAt: ms(td.openTimestamp),
      swap: (num(p.swap) ?? 0) / 10 ** md, commission: (num(p.commission) ?? 0) / 10 ** md,
    });
  }
  const orders: CtOrder[] = [];
  for (const o of r.order ?? []) {
    const td = (o.tradeData ?? {}) as Record<string, unknown>;
    const type = num(o.orderType);
    const id = num(o.orderId);
    const sym = num(td.symbolId);
    const vol = num(td.volume);
    if (id == null || sym == null || !vol || (type !== 2 && type !== 3)) continue;
    const price = num(type === 2 ? o.limitPrice : o.stopPrice);
    if (!price) continue;
    orders.push({ orderId: id, symbolId: sym, side: sideOf(td.tradeSide), volume: vol, type: type === 2 ? "limit" : "stop", price, sl: num(o.stopLoss) || null, tp: num(o.takeProfit) || null, createdAt: ms(td.openTimestamp) });
  }
  return { positions, orders };
}

/** Net unrealised P&L by position (ProtoOAGetPositionUnrealizedPnLRes). */
export function parseUnrealized(payload: unknown): Record<number, number> {
  const r = (payload ?? {}) as { positionUnrealizedPnL?: Record<string, unknown>[]; moneyDigits?: unknown };
  const md = num(r.moneyDigits) ?? 2;
  const out: Record<number, number> = {};
  for (const u of r.positionUnrealizedPnL ?? []) {
    const id = num(u.positionId);
    const net = num(u.netUnrealizedPnL) ?? num(u.grossUnrealizedPnL);
    if (id != null && net != null) out[id] = net / 10 ** md;
  }
  return out;
}

/** Symbol details (ProtoOASymbolByIdRes): digits and volume rules, volumes in cents of units. */
export function parseSymbolInfo(payload: unknown): Record<number, CtSymbolInfo> {
  const out: Record<number, CtSymbolInfo> = {};
  for (const s of ((payload as { symbol?: Record<string, unknown>[] } | null)?.symbol ?? [])) {
    const id = num(s.symbolId);
    if (id == null) continue;
    out[id] = {
      symbolId: id, digits: num(s.digits) ?? 5, lotSize: num(s.lotSize) ?? 10_000_000,
      minVolume: num(s.minVolume) ?? 100_000, maxVolume: num(s.maxVolume) ?? 10_000_000_000, stepVolume: num(s.stepVolume) ?? 100_000,
    };
  }
  return out;
}

/** The deposit currency's name (ProtoOAAssetListRes). */
export function assetName(payload: unknown, assetId: number | null): string {
  const list = (payload as { asset?: Record<string, unknown>[] } | null)?.asset ?? [];
  const a = list.find((x) => num(x.assetId) === assetId);
  return typeof a?.displayName === "string" && a.displayName ? a.displayName : typeof a?.name === "string" ? a.name : "USD";
}

/** Lots to the broker's volume (cents of units), on its step and within its limits; null when it can't be traded. */
export function lotsToVolume(lots: number, s: CtSymbolInfo): number | null {
  if (!(lots > 0)) return null;
  const raw = lots * s.lotSize;
  const step = s.stepVolume > 0 ? s.stepVolume : 1;
  const v = Math.round(raw / step) * step;
  return v >= s.minVolume && v <= s.maxVolume ? v : null;
}

/** A distance in price as cTrader's relative stop/target (1/100000 of a unit), on the symbol's tick. */
export function relativeDistance(distance: number, digits: number): number {
  const tick = 10 ** Math.max(0, 5 - digits);
  return Math.max(tick, Math.round(Math.round(Math.abs(distance) * 100_000) / tick) * tick);
}

/** Balance, positions, orders and P&L of an account, with the details of the symbols involved (plus `extra`). */
export const ctAccountState = (acc: { id: number; live: boolean }, accessToken: string, extraSymbols: number[] = []) =>
  ctWithAccount(acc, accessToken, async (send) => {
    const id = acc.id;
    const trader = parseTrader(await send(PT.TRADER_REQ, { ctidTraderAccountId: id }, PT.TRADER_RES));
    if (!trader) throw new Error("cTrader: no account details.");
    const { positions, orders } = parseReconcile(await send(PT.RECONCILE_REQ, { ctidTraderAccountId: id }, PT.RECONCILE_RES), trader.moneyDigits);
    const pnl = positions.length ? parseUnrealized(await send(PT.UNREALIZED_PNL_REQ, { ctidTraderAccountId: id }, PT.UNREALIZED_PNL_RES)) : {};
    const ids = [...new Set([...positions.map((p) => p.symbolId), ...orders.map((o) => o.symbolId), ...extraSymbols])];
    const symbols = ids.length ? parseSymbolInfo(await send(PT.SYMBOL_BY_ID_REQ, { ctidTraderAccountId: id, symbolId: ids }, PT.SYMBOL_BY_ID_RES)) : {};
    let currency = "USD";
    try { currency = assetName(await send(PT.ASSET_LIST_REQ, { ctidTraderAccountId: id }, PT.ASSET_LIST_RES), trader.depositAssetId); } catch { /* USD */ }
    return { balance: trader.balance, currency, leverage: trader.leverage, moneyDigits: trader.moneyDigits, positions, orders, pnl, symbols } satisfies CtAccountState;
  });

export type CtAction =
  | { kind: "order"; symbolId: number; side: "buy" | "sell"; type: "market" | "limit" | "stop"; lots: number; price: number | null; ref: number; sl: number | null; tp: number | null; clientOrderId: string }
  | { kind: "close"; positionId: number; pct: number }
  | { kind: "modifyPosition"; positionId: number; sl: number | null; tp: number | null }
  | { kind: "modifyOrder"; orderId: number; price: number | null; sl: number | null; tp: number | null }
  | { kind: "cancel"; orderId: number }
  | { kind: "closeAll"; symbolId: number | null };

const round = (v: number, digits: number) => +v.toFixed(digits);

/**
 * Carry out a trading request on the account, waiting each time for cTrader to confirm it
 * (filled, accepted, changed or cancelled). Throws with cTrader's reason when it refuses.
 */
export const ctExecute = (acc: { id: number; live: boolean }, accessToken: string, a: CtAction) =>
  ctWithAccount(acc, accessToken, async (send) => {
    const id = acc.id;
    const ev = (payloadType: number, payload: Record<string, unknown>, done: (e: number) => boolean, orderKey?: string) =>
      send(payloadType, { ctidTraderAccountId: id, ...payload }, PT.EXECUTION_EVENT, {
        orderKey,
        until: (pt, p) => {
          if (pt !== PT.EXECUTION_EVENT) return false;
          const e = num(p.executionType);
          if (e === EXEC.REJECTED || e === EXEC.CANCEL_REJECTED) throw new Error(`cTrader: ${String(p.errorCode ?? "rejected")}`);
          return e != null && done(e);
        },
      });
    const info = async (symbolIds: number[]) => parseSymbolInfo(await send(PT.SYMBOL_BY_ID_REQ, { ctidTraderAccountId: id, symbolId: symbolIds }, PT.SYMBOL_BY_ID_RES));
    const reconcile = async () => parseReconcile(await send(PT.RECONCILE_REQ, { ctidTraderAccountId: id }, PT.RECONCILE_RES));
    const closePos = async (p: CtPosition, volume: number) =>
      ev(PT.CLOSE_POSITION_REQ, { positionId: p.positionId, volume }, (e) => e === EXEC.FILLED);

    switch (a.kind) {
      case "order": {
        const s = (await info([a.symbolId]))[a.symbolId];
        if (!s) throw new Error("Your broker doesn't list this market.");
        const volume = lotsToVolume(a.lots, s);
        if (volume == null) throw new Error(`Size out of range: ${s.minVolume / s.lotSize}–${s.maxVolume / s.lotSize} lots, in steps of ${s.stepVolume / s.lotSize}.`);
        const body: Record<string, unknown> = { symbolId: a.symbolId, orderType: ORDER_TYPE[a.type], tradeSide: SIDE[a.side], volume, label: "PipLedger", clientOrderId: a.clientOrderId };
        if (a.type === "market") {
          // Market orders take the stop and target as distances from the fill.
          if (a.sl != null) body.relativeStopLoss = relativeDistance(a.ref - a.sl, s.digits);
          if (a.tp != null) body.relativeTakeProfit = relativeDistance(a.tp - a.ref, s.digits);
        } else {
          if (a.price == null) throw new Error("Enter the order price.");
          body[a.type === "limit" ? "limitPrice" : "stopPrice"] = round(a.price, s.digits);
          if (a.sl != null) body.stopLoss = round(a.sl, s.digits);
          if (a.tp != null) body.takeProfit = round(a.tp, s.digits);
        }
        await ev(PT.NEW_ORDER_REQ, body, (e) => (a.type === "market" ? e === EXEC.FILLED || e === EXEC.PARTIAL_FILL : e === EXEC.ACCEPTED), a.clientOrderId);
        return;
      }
      case "close": {
        const p = (await reconcile()).positions.find((x) => x.positionId === a.positionId);
        if (!p) throw new Error("This position is already closed.");
        let volume = p.volume;
        if (a.pct < 100) {
          const s = (await info([p.symbolId]))[p.symbolId];
          const step = s?.stepVolume || 1;
          const part = Math.round((p.volume * a.pct) / 100 / step) * step;
          if (part >= (s?.minVolume ?? step) && p.volume - part >= (s?.minVolume ?? step)) volume = part;
        }
        await closePos(p, volume);
        return;
      }
      case "modifyPosition": {
        const p = (await reconcile()).positions.find((x) => x.positionId === a.positionId);
        if (!p) throw new Error("This position is already closed.");
        const s = (await info([p.symbolId]))[p.symbolId];
        const dg = s?.digits ?? 5;
        // A level left out is removed.
        await ev(PT.AMEND_POSITION_SLTP_REQ, { positionId: a.positionId, ...(a.sl != null ? { stopLoss: round(a.sl, dg) } : {}), ...(a.tp != null ? { takeProfit: round(a.tp, dg) } : {}) }, () => true);
        return;
      }
      case "modifyOrder": {
        const o = (await reconcile()).orders.find((x) => x.orderId === a.orderId);
        if (!o) throw new Error("This order is no longer pending.");
        const s = (await info([o.symbolId]))[o.symbolId];
        const dg = s?.digits ?? 5;
        const price = a.price ?? o.price;
        await ev(PT.AMEND_ORDER_REQ, {
          orderId: a.orderId, volume: o.volume,
          [o.type === "limit" ? "limitPrice" : "stopPrice"]: round(price, dg),
          ...(a.sl != null ? { stopLoss: round(a.sl, dg) } : {}), ...(a.tp != null ? { takeProfit: round(a.tp, dg) } : {}),
        }, () => true);
        return;
      }
      case "cancel":
        await ev(PT.CANCEL_ORDER_REQ, { orderId: a.orderId }, (e) => e === EXEC.CANCELLED);
        return;
      case "closeAll": {
        const r = await reconcile();
        const mine = <T extends { symbolId: number }>(x: T) => a.symbolId == null || x.symbolId === a.symbolId;
        for (const o of r.orders.filter(mine)) await ev(PT.CANCEL_ORDER_REQ, { orderId: o.orderId }, (e) => e === EXEC.CANCELLED);
        for (const p of r.positions.filter(mine)) await closePos(p, p.volume);
        return;
      }
    }
  }, 45_000);

/** A spot price event: bid and ask in 1/100000 (either can be missing when only the other moved). */
export function parseSpot(payload: Record<string, unknown>, symbolId: number): { bid: number | null; ask: number | null; time: number | null } | null {
  if (Number(payload.symbolId) !== symbolId) return null;
  const px = (v: unknown) => (typeof v === "number" && v > 0 ? v / 100_000 : typeof v === "string" && Number(v) > 0 ? Number(v) / 100_000 : null);
  const ts = Number(payload.timestamp);
  const out = { bid: px(payload.bid), ask: px(payload.ask), time: Number.isFinite(ts) && ts > 0 ? Math.floor(ts / 1000) : null };
  return out.bid == null && out.ask == null ? null : out;
}

/**
 * Stream a symbol's prices (bid and ask, as they change) for `forMs`, then close.
 * Heartbeats keep the connection open; `signal` stops it early.
 */
export async function ctStreamSpots(acc: { id: number; live: boolean }, accessToken: string, symbolId: number, onTick: (t: { bid: number | null; ask: number | null; time: number | null }) => void, forMs: number, signal?: AbortSignal): Promise<void> {
  await ctSession(acc.live, async (send) => {
    await send(PT.ACCOUNT_AUTH_REQ, { ctidTraderAccountId: acc.id, accessToken }, PT.ACCOUNT_AUTH_RES);
    await send(PT.SUBSCRIBE_SPOTS_REQ, { ctidTraderAccountId: acc.id, symbolId: [symbolId] }, PT.SUBSCRIBE_SPOTS_RES);
    await new Promise<void>((done) => {
      const end = setTimeout(done, forMs);
      const beat = setInterval(() => { void send(PT.HEARTBEAT, {}, -1).catch(() => {}); }, 10_000);
      const stop = () => { clearTimeout(end); clearInterval(beat); done(); };
      signal?.addEventListener("abort", stop, { once: true });
      setTimeout(() => clearInterval(beat), forMs + 50);
    });
  }, forMs + 15_000, (pt, p) => {
    if (pt !== PT.SPOT_EVENT) return;
    const t = parseSpot(p, symbolId);
    if (t) onTick(t);
  });
}

