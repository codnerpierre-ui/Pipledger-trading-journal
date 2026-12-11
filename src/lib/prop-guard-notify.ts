// After a trade is saved: warn the trader (in the app and by push) when one of their
// prop accounts gets close to, or hits, a loss limit. Once per account, day and level.
import { db } from "./db";
import { guardDay } from "./prop-guard";
import { guardFor, rulesOf } from "./prop-guard-db";
import { postNotices } from "./notices";

const usd = (v: number) => `$${Math.max(0, Math.round(v)).toLocaleString("en-US")}`;

export async function checkPropRules(userId: string, accountName: string | null | undefined): Promise<void> {
  const name = accountName?.trim();
  if (!name) return;
  try {
    const account = await db.account.findFirst({ where: { userId, name } });
    if (!account || (!account.dailyLossLimit && !account.maxDrawdown)) return;
    const trades = await db.trade.findMany({ where: { userId, account: name }, select: { account: true, pnl: true, openedAt: true, closedAt: true, initialRisk: true } });
    const now = new Date();
    const g = guardFor(account, trades, now);
    if (g.level !== "danger" && g.level !== "breached" && g.level !== "caution") return;
    const day = guardDay(now, rulesOf(account).resetZone);
    const title =
      g.level === "breached" ? `${name}: loss limit reached` : g.level === "danger" ? `${name}: close to the loss limit` : `${name}: half the loss room used`;
    const room = g.room != null ? `${usd(g.room)} of room left. ` : "";
    await postNotices([{ userId, notice: { key: `guard:${account.id}:${day}:${g.level}`, title, body: `${room}${g.message}`, url: "/accounts" } }]);
  } catch (e) {
    console.error("prop rules check", e);
  }
}
