// Server side of price alerts: check prices, mark alerts that fired, notify devices.
import { db } from "./db";
import { parseYahooOhlc } from "./backtest";
import { chartInstrument } from "./live-chart";
import { crossing } from "./alerts";
import { yahooChart } from "./yahoo";
import { newVapid, sendPush, type Vapid } from "./webpush";

const MIN_GAP_MS = 45_000; // at most one sweep this often, however many callers
// Push services want a contact for the sender: the site address.
const PUSH_SUBJECT = process.env.APP_URL || "https://pipledger-trading-journal.vercel.app";

/** Web Push keys, made once and kept in the database (nothing to configure). */
export async function getVapid(): Promise<Vapid> {
  const row = await db.appSetting.findUnique({ where: { key: "vapid" } });
  if (row) return JSON.parse(row.value) as Vapid;
  const fresh = newVapid();
  try {
    await db.appSetting.create({ data: { key: "vapid", value: JSON.stringify(fresh) } });
    return fresh;
  } catch {
    // Another request made them first.
    const again = await db.appSetting.findUnique({ where: { key: "vapid" } });
    return JSON.parse(again!.value) as Vapid;
  }
}

/** Claim the next sweep; false if one ran moments ago. */
async function claimSweep(now: Date): Promise<boolean> {
  const cutoff = new Date(now.getTime() - MIN_GAP_MS);
  const updated = await db.appSetting.updateMany({ where: { key: "alerts-sweep", updatedAt: { lt: cutoff } }, data: { value: now.toISOString() } });
  if (updated.count > 0) return true;
  try {
    await db.appSetting.create({ data: { key: "alerts-sweep", value: now.toISOString() } });
    return true;
  } catch {
    return false;
  }
}

/** Check every waiting alert against recent 1-minute prices. */
export async function sweepAlerts(): Promise<{ ran: boolean; checked: number; fired: number }> {
  const now = new Date();
  if (!(await claimSweep(now))) return { ran: false, checked: 0, fired: 0 };
  const waiting = await db.priceAlert.findMany({ where: { triggeredAt: null }, take: 2000, orderBy: { createdAt: "asc" } });
  if (waiting.length === 0) return { ran: true, checked: 0, fired: 0 };

  const bySymbol = new Map<string, typeof waiting>();
  for (const a of waiting) bySymbol.set(a.symbol, [...(bySymbol.get(a.symbol) ?? []), a]);
  const nowSec = Math.floor(now.getTime() / 1000);
  const firedUsers = new Set<string>();
  let fired = 0;

  await Promise.all([...bySymbol.entries()].map(async ([symbol, alerts]) => {
    const inst = chartInstrument(symbol);
    if (!inst) return;
    const since = Math.min(...alerts.map((a) => Math.floor((a.checkedAt ?? a.createdAt).getTime() / 1000)));
    let candles;
    try {
      candles = parseYahooOhlc(await yahooChart(inst.yahoo, "1m", Math.max(since - 120, nowSec - 86400), nowSec + 60));
    } catch (e) {
      console.error("alert prices", symbol, e);
      return;
    }
    for (const a of alerts) {
      const from = Math.floor((a.checkedAt ?? a.createdAt).getTime() / 1000);
      const hit = crossing(a.direction === "below" ? "below" : "above", a.price, candles, from);
      if (hit) {
        const done = await db.priceAlert.updateMany({ where: { id: a.id, triggeredAt: null }, data: { triggeredAt: now, triggeredPrice: a.direction === "below" ? hit.l : hit.h, checkedAt: now } });
        if (done.count) { fired++; firedUsers.add(a.userId); }
      }
    }
    // Everything up to (nearly) now has been looked at for the rest.
    if (candles.length) await db.priceAlert.updateMany({ where: { id: { in: alerts.map((a) => a.id) }, triggeredAt: null }, data: { checkedAt: new Date((candles[candles.length - 1].t - 60) * 1000) } });
  }));

  if (firedUsers.size) await notify([...firedUsers]);
  return { ran: true, checked: waiting.length, fired };
}

/** Wake every device of these users; the service worker fetches the details. */
async function notify(userIds: string[]) {
  const subs = await db.pushSubscription.findMany({ where: { userId: { in: userIds } } });
  if (subs.length === 0) return;
  const vapid = await getVapid();
  await Promise.all(subs.map(async (s) => {
    try {
      const status = await sendPush(s.endpoint, vapid, PUSH_SUBJECT);
      if (status === 404 || status === 410 || status === 400) await db.pushSubscription.deleteMany({ where: { id: s.id } });
    } catch (e) {
      console.error("push", e);
    }
  }));
}
