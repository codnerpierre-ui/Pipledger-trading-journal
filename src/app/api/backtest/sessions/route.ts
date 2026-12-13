import { connection } from "next/server";
import { db } from "@/lib/db";
import { BT_BY_ID, historyOldest, isTimeframe } from "@/lib/backtest";
import { brokerStatus } from "@/lib/broker-run";
import { MAX_BACKTEST_SESSIONS, SESSION_SELECT, backtestUser, fail } from "@/lib/backtest-api";

/** The user's backtest sessions, newest first. */
export async function GET() {
  await connection();
  const { user, error } = await backtestUser();
  if (error) return error;
  const sessions = await db.backtestSession.findMany({ where: { userId: user.id }, orderBy: { updatedAt: "desc" }, select: SESSION_SELECT });
  return Response.json({ sessions });
}

/** Start a new session: { name, symbol, timeframe, startAt (ISO date), startBalance, riskPct }. */
export async function POST(req: Request) {
  await connection();
  const { user, error } = await backtestUser();
  if (error) return error;
  let body: Record<string, unknown>;
  try {
    body = await req.json();
  } catch {
    return fail(400, "Invalid request.");
  }
  const inst = BT_BY_ID.get(String(body.symbol ?? ""));
  const tf = body.timeframe;
  if (!inst || !isTimeframe(tf)) return fail(400, "Pick a market and a timeframe.");
  const start = new Date(String(body.startAt ?? ""));
  if (Number.isNaN(start.getTime())) return fail(400, "Pick a start date.");
  const now = Date.now();
  const deep = await brokerStatus(user.id).then((s) => s.connected, () => false);
  const oldest = historyOldest(tf, deep, now / 1000) * 1000;
  if (start.getTime() < oldest) return fail(400, `${tf} history only goes back to ${new Date(oldest).toISOString().slice(0, 10)}. Pick a later date or a higher timeframe${deep ? "" : ", or connect your cTrader account for older candles"}.`);
  if (start.getTime() > now - 86400_000) return fail(400, "Pick a start date at least a day in the past.");
  const balance = Number(body.startBalance);
  const risk = Number(body.riskPct);
  if (!(balance >= 100 && balance <= 10_000_000)) return fail(400, "Starting balance must be between 100 and 10,000,000.");
  if (!(risk > 0 && risk <= 10)) return fail(400, "Risk per trade must be between 0.01% and 10%.");
  const name = String(body.name ?? "").trim().slice(0, 60) || `${inst.label} ${tf}`;

  const count = await db.backtestSession.count({ where: { userId: user.id } });
  if (count >= MAX_BACKTEST_SESSIONS) return fail(409, `You can keep up to ${MAX_BACKTEST_SESSIONS} sessions. Delete an old one first.`);
  const session = await db.backtestSession.create({
    data: { userId: user.id, name, symbol: inst.id, timeframe: tf, startAt: start, cursorT: Math.floor(start.getTime() / 1000), startBalance: balance, riskPct: risk },
    select: SESSION_SELECT,
  });
  return Response.json({ session }, { status: 201 });
}
