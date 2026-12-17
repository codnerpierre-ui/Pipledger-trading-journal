// Server side of paper trading: accounts and positions in the database, prices from the same
// feed as the trader's live chart (their broker's when the chart uses it, otherwise Yahoo's —
// whose gold, oil and index prices are futures, some way off the spot prices brokers quote). Orders fill and stops trigger against 1-minute candles, both when the
// trader looks (the API) and in the background job (the cron), so nothing is missed.
import { db } from "./db";
import { parseYahooOhlc, type Candle } from "./backtest";
import { chartInstrument } from "./live-chart";
import { yahooChart } from "./yahoo";
import { brokerCandles } from "./broker-run";
import { advance, pnlUsd, quoteNeedingRate, DEFAULT_BALANCE, type PaperPos, type PaperSide, type PaperStatus, type PaperType } from "./paper";

type Row = Awaited<ReturnType<typeof db.paperPosition.findMany>>[number];
const s = (d: Date | null) => (d ? Math.floor(d.getTime() / 1000) : null);

export function toPos(r: Row): PaperPos {
  return {
    id: r.id, symbol: r.symbol, side: r.side as PaperSide, lots: r.lots, type: r.type as PaperType, price: r.price, entry: r.entry,
    sl: r.sl, tp: r.tp, status: r.status as PaperStatus, createdAt: s(r.createdAt)!, openedAt: s(r.openedAt), closedAt: s(r.closedAt),
    exit: r.exit, pnl: r.pnl, reason: (r.reason as PaperPos["reason"]) ?? null,
  };
}

/** 1-minute candles of a market since `since` (at most 6 days back), as the trader's chart shows them. */
async function minuteCandles(symbol: string, since: number, nowSec: number, userId?: string | null): Promise<Candle[]> {
  const inst = chartInstrument(symbol);
  if (!inst) return [];
  if (userId) {
    try {
      const b = await brokerCandles(userId, inst.id, "M1", Math.max(since - 120, nowSec - 6 * 86400), nowSec + 60);
      if (b?.candles.length) return b.candles;
    } catch (e) {
      console.error("paper broker prices", inst.id, e);
    }
  }
  return parseYahooOhlc(await yahooChart(inst.yahoo, "1m", Math.max(since - 120, nowSec - 6 * 86400), nowSec + 60), 60);
}

/** Latest price of a market, or null. */
export async function lastPrice(symbol: string, userId?: string | null): Promise<{ price: number; t: number } | null> {
  const nowSec = Math.floor(Date.now() / 1000);
  try {
    const c = await minuteCandles(symbol, nowSec - 3 * 3600, nowSec, userId);
    const k = c[c.length - 1];
    if (k) return { price: k.c, t: k.t };
    // Weekend: the last close of the week.
    const d = parseYahooOhlc(await yahooChart(chartInstrument(symbol)!.yahoo, "15m", nowSec - 4 * 86400, nowSec + 60), 900);
    const z = d[d.length - 1];
    return z ? { price: z.c, t: z.t } : null;
  } catch {
    return null;
  }
}

/** USD price of one unit of a currency (for EURGBP, GER40… P&L), or null. */
const rateCache = new Map<string, { v: number; at: number }>();
export async function usdRate(ccy: string): Promise<number | null> {
  if (ccy === "USD") return 1;
  const hit = rateCache.get(ccy);
  if (hit && Date.now() - hit.at < 5 * 60_000) return hit.v;
  const nowSec = Math.floor(Date.now() / 1000);
  try {
    const c = parseYahooOhlc(await yahooChart(`${ccy}USD=X`, "15m", nowSec - 4 * 86400, nowSec + 60), 900);
    const v = c[c.length - 1]?.c;
    if (!v) return null;
    rateCache.set(ccy, { v, at: Date.now() });
    return v;
  } catch {
    return null;
  }
}
export async function rateFor(symbol: string): Promise<number | null> {
  const q = quoteNeedingRate(symbol);
  return q ? usdRate(q) : null;
}

/**
 * Bring pending and open positions up to date: fills, stops and targets from the candles since
 * each was last checked. Closed P&L goes to the account balance once (guarded by the status).
 */
export async function syncRows(rows: Row[], minGapSec = 0): Promise<number> {
  const nowSec = Math.floor(Date.now() / 1000);
  const due = rows.filter((r) => (r.status === "pending" || r.status === "open") && (s(r.checkedAt) ?? 0) <= nowSec - minGapSec);
  // Each trader's positions are checked against the prices their chart shows.
  const owners = due.length ? await db.paperAccount.findMany({ where: { id: { in: [...new Set(due.map((r) => r.accountId))] } }, select: { id: true, userId: true } }) : [];
  const ownerOf = new Map(owners.map((a) => [a.id, a.userId]));
  const groups = new Map<string, Row[]>();
  for (const r of due) { const k = `${ownerOf.get(r.accountId) ?? ""}|${r.symbol}`; groups.set(k, [...(groups.get(k) ?? []), r]); }
  let changed = 0;
  await Promise.all([...groups.entries()].map(async ([key, list]) => {
    const [userId, symbol] = key.split("|");
    const since = Math.min(...list.map((r) => s(r.checkedAt) ?? s(r.createdAt)!));
    let candles: Candle[];
    try {
      candles = await minuteCandles(symbol, since, nowSec, userId || null);
    } catch (e) {
      console.error("paper prices", symbol, e);
      return;
    }
    if (!candles.length) return;
    const lastT = candles[candles.length - 1].t;
    const rate = await rateFor(symbol);
    for (const r of list) {
      const before = toPos(r);
      const after = advance(before, candles, s(r.checkedAt) ?? s(r.createdAt)!);
      const data: { checkedAt: Date; status?: string; entry?: number | null; openedAt?: Date; exit?: number | null; closedAt?: Date; reason?: string | null; pnl?: number } = { checkedAt: new Date(lastT * 1000) };
      if (after.status !== before.status) {
        data.status = after.status;
        if (after.openedAt != null && before.status === "pending") { data.entry = after.entry; data.openedAt = new Date(after.openedAt * 1000); }
        if (after.status === "closed") {
          data.exit = after.exit;
          data.closedAt = new Date(after.closedAt! * 1000);
          data.reason = after.reason;
          data.pnl = pnlUsd(symbol, after.side, after.lots, after.entry!, after.exit!, rate) ?? 0;
        }
      }
      const done = await db.paperPosition.updateMany({ where: { id: r.id, status: r.status }, data });
      if (done.count && after.status === "closed") {
        await db.paperAccount.update({ where: { id: r.accountId }, data: { balance: { increment: data.pnl ?? 0 } } });
      }
      if (done.count && after.status !== before.status) changed++;
    }
  }));
  return changed;
}

/** The user's practice accounts (a $100,000 one is made the first time). */
export async function accountsOf(userId: string) {
  // The first accounts were called "Paper Trading"; they're "Practice account" now.
  await db.paperAccount.updateMany({ where: { userId, name: "Paper Trading" }, data: { name: "Practice account" } });
  let list = await db.paperAccount.findMany({ where: { userId }, orderBy: { createdAt: "asc" } });
  if (list.length === 0) {
    await db.paperAccount.create({ data: { userId, name: "Practice account", startBalance: DEFAULT_BALANCE, balance: DEFAULT_BALANCE } });
    list = await db.paperAccount.findMany({ where: { userId }, orderBy: { createdAt: "asc" } });
  }
  return list;
}

/** Close one open position at a price (manual close). */
export async function closeAt(r: Row, price: number): Promise<boolean> {
  const pnl = pnlUsd(r.symbol, r.side as PaperSide, r.lots, r.entry!, price, await rateFor(r.symbol)) ?? 0;
  const done = await db.paperPosition.updateMany({ where: { id: r.id, status: "open" }, data: { status: "closed", exit: price, closedAt: new Date(), reason: "manual", pnl } });
  if (!done.count) return false;
  await db.paperAccount.update({ where: { id: r.accountId }, data: { balance: { increment: pnl } } });
  return true;
}

/**
 * Close `pct` percent of an open position at `price`: the closed lots become their own closed
 * row (its P&L added to the balance) and the rest stays open. Closes it all when what would be
 * left, or the closed part, is under 0.01 lot.
 */
export async function closePart(r: Row, price: number, pct: number): Promise<boolean> {
  const part = Math.round(((r.lots * pct) / 100) * 100) / 100;
  const rest = Math.round((r.lots - part) * 100) / 100;
  if (pct >= 100 || part < 0.01 || rest < 0.01) return closeAt(r, price);
  const pnl = pnlUsd(r.symbol, r.side as PaperSide, part, r.entry!, price, await rateFor(r.symbol)) ?? 0;
  // Only if nothing else changed the position meanwhile (same lots, still open).
  const done = await db.paperPosition.updateMany({ where: { id: r.id, status: "open", lots: r.lots }, data: { lots: rest } });
  if (!done.count) return false;
  await db.$transaction([
    db.paperPosition.create({
      data: {
        accountId: r.accountId, symbol: r.symbol, side: r.side, lots: part, type: r.type, price: r.price, entry: r.entry, sl: r.sl, tp: r.tp,
        status: "closed", createdAt: r.createdAt, openedAt: r.openedAt, checkedAt: r.checkedAt, closedAt: new Date(), exit: price, pnl, reason: "manual",
      },
    }),
    db.paperAccount.update({ where: { id: r.accountId }, data: { balance: { increment: pnl } } }),
  ]);
  return true;
}

/** Background job: check every waiting order and open position (at most once a minute). */
export async function sweepPaper(): Promise<{ ran: boolean; checked: number; changed: number }> {
  const now = new Date();
  const cutoff = new Date(now.getTime() - 50_000);
  const claimed = await db.appSetting.updateMany({ where: { key: "paper-sweep", updatedAt: { lt: cutoff } }, data: { value: now.toISOString() } });
  if (!claimed.count) {
    try { await db.appSetting.create({ data: { key: "paper-sweep", value: now.toISOString() } }); } catch { return { ran: false, checked: 0, changed: 0 }; }
  }
  const rows = await db.paperPosition.findMany({ where: { status: { in: ["pending", "open"] } }, take: 3000, orderBy: { createdAt: "asc" } });
  const changed = rows.length ? await syncRows(rows) : 0;
  return { ran: true, checked: rows.length, changed };
}
