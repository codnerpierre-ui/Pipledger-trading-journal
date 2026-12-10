import { connection } from "next/server";
import { db } from "@/lib/db";
import { getUser } from "@/lib/auth";
import { ALERT_SELECT, MAX_ALERTS, cleanAlert, directionFor } from "@/lib/alerts";
import { chartInstrument } from "@/lib/live-chart";
import { parseYahooOhlc } from "@/lib/backtest";
import { yahooChart } from "@/lib/yahoo";

const fail = (status: number, error: string) => Response.json({ error }, { status });

/** Your alerts: waiting ones, then the latest that fired. */
export async function GET() {
  await connection();
  const user = await getUser();
  if (!user) return fail(401, "Please sign in again.");
  const [waiting, fired] = await Promise.all([
    db.priceAlert.findMany({ where: { userId: user.id, triggeredAt: null }, orderBy: { createdAt: "desc" }, select: ALERT_SELECT }),
    db.priceAlert.findMany({ where: { userId: user.id, triggeredAt: { not: null } }, orderBy: { triggeredAt: "desc" }, take: 20, select: ALERT_SELECT }),
  ]);
  return Response.json({ waiting, fired }, { headers: { "Cache-Control": "private, no-store" } });
}

/** New alert: { symbol, price, note? }. Its direction comes from the current price. */
export async function POST(req: Request) {
  await connection();
  const user = await getUser();
  if (!user) return fail(401, "Please sign in again.");
  const input = cleanAlert(await req.json().catch(() => null));
  if (!input) return fail(400, "Pick a market and a price.");
  const count = await db.priceAlert.count({ where: { userId: user.id, triggeredAt: null } });
  if (count >= MAX_ALERTS) return fail(409, `You can have up to ${MAX_ALERTS} alerts waiting. Delete one first.`);
  const inst = chartInstrument(input.symbol)!;
  let current: number | null = null;
  try {
    const now = Math.floor(Date.now() / 1000);
    const c = parseYahooOhlc(await yahooChart(inst.yahoo, "1m", now - 3 * 86400, now + 60));
    current = c.length ? c[c.length - 1].c : null;
  } catch {}
  if (current == null) return fail(502, "Prices are unavailable right now. Try again in a minute.");
  if (Math.abs(current - input.price) < inst.pip / 10) return fail(400, "That's the current price. Pick a level above or below it.");
  const alert = await db.priceAlert.create({
    data: { userId: user.id, symbol: input.symbol, price: input.price, note: input.note, direction: directionFor(input.price, current) },
    select: ALERT_SELECT,
  });
  return Response.json({ alert }, { status: 201 });
}
