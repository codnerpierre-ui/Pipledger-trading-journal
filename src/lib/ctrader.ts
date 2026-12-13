// cTrader Open API (Spotware): the trader's own broker prices for the chart.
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
  HEARTBEAT: 51,
} as const;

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

export function ctAuthorizeUrl(clientId: string, redirectUri: string, state: string): string {
  const u = new URL(CT_AUTH_URL);
  u.searchParams.set("client_id", clientId);
  u.searchParams.set("redirect_uri", redirectUri);
  // View-only: prices and account details, no trading.
  u.searchParams.set("scope", "accounts");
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

type Send = (payloadType: number, payload: Record<string, unknown>, expect: number) => Promise<Record<string, unknown>>;

/**
 * One short Open API session on the live or demo server: the application is authorised, then
 * `run` makes its requests. Closed when `run` ends or after `timeoutMs`.
 */
export async function ctSession<T>(live: boolean, run: (send: Send) => Promise<T>, timeoutMs = 20_000): Promise<T> {
  const cfg = ctraderConfig();
  if (!cfg) throw new Error("cTrader is not configured.");
  const WS = (globalThis as { WebSocket?: typeof WebSocket }).WebSocket;
  if (!WS) throw new Error("WebSocket is not available on this server.");
  const ws = new WS(live ? HOST.live : HOST.demo);
  const waiting = new Map<string, { expect: number; ok: (p: Record<string, unknown>) => void; fail: (e: Error) => void }>();
  let seq = 0;
  let dead: Error | null = null;
  const failAll = (e: Error) => { dead = e; for (const w of waiting.values()) w.fail(e); waiting.clear(); };
  ws.onmessage = (ev) => {
    let m: { clientMsgId?: string; payloadType?: number; payload?: Record<string, unknown> };
    try { m = JSON.parse(String(ev.data)); } catch { return; }
    if (m.payloadType === PT.HEARTBEAT) return;
    const w = m.clientMsgId ? waiting.get(m.clientMsgId) : undefined;
    if (!w) return;
    waiting.delete(m.clientMsgId!);
    if (m.payloadType === PT.ERROR_RES) w.fail(new Error(`cTrader: ${String(m.payload?.errorCode ?? "error")} ${String(m.payload?.description ?? "")}`.trim()));
    else w.ok(m.payload ?? {});
  };
  ws.onerror = () => failAll(new Error("cTrader connection failed."));
  ws.onclose = () => failAll(new Error("cTrader closed the connection."));
  await new Promise<void>((res, rej) => {
    const t = setTimeout(() => rej(new Error("cTrader did not answer.")), 10_000);
    ws.onopen = () => { clearTimeout(t); res(); };
    const prevErr = ws.onerror;
    ws.onerror = (e) => { clearTimeout(t); rej(new Error("cTrader connection failed.")); prevErr?.call(ws, e); };
  });
  const send: Send = (payloadType, payload, expect) => new Promise((ok, fail) => {
    if (dead) return fail(dead);
    const clientMsgId = `pl${++seq}`;
    waiting.set(clientMsgId, { expect, ok, fail });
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
export const ctWithAccount = <T,>(acc: { id: number; live: boolean }, accessToken: string, run: (send: Send) => Promise<T>) =>
  ctSession(acc.live, async (send) => {
    await send(PT.ACCOUNT_AUTH_REQ, { ctidTraderAccountId: acc.id, accessToken }, PT.ACCOUNT_AUTH_RES);
    return run(send);
  });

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
