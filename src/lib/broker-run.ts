// A trader's linked broker (cTrader) in the database: tokens kept sealed, refreshed before they
// expire, and the chart candles read from the broker for the account they picked.
import { db } from "./db";
import { BT_TIMEFRAMES, aggregate, type BtTimeframe, type Candle } from "./backtest";
import { chartInstrument } from "./live-chart";
import { CT_BASE, CT_PERIOD, ctCandles, ctSymbolMap, ctTokens, ctraderConfig, type CtAccount, type CtTokens } from "./ctrader";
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
  };
}

/** Store a new link (or replace it): tokens, accounts, the account to use and its symbols. */
export async function saveConnection(userId: string, t: CtTokens, accounts: CtAccount[]): Promise<void> {
  const pick = accounts.find((a) => a.live) ?? accounts[0];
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
    useForChart: true,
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
