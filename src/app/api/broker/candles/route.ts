import { connection, type NextRequest } from "next/server";
import { getUser } from "@/lib/auth";
import { isTimeframe } from "@/lib/backtest";
import { chartInstrument, historyFrom } from "@/lib/live-chart";
import { brokerCandles } from "@/lib/broker-run";

/**
 * Chart candles from the trader's own broker: ?symbol=EURUSD&tf=H1[&from=<unix>][&recent=1].
 * { fallback: true } when there is no broker for charts or it doesn't list the market.
 */
export async function GET(request: NextRequest) {
  await connection();
  const user = await getUser();
  if (!user) return Response.json({ error: "Please sign in again." }, { status: 401 });
  const q = request.nextUrl.searchParams;
  const inst = chartInstrument(q.get("symbol") ?? "");
  const tf = q.get("tf");
  if (!inst || !isTimeframe(tf)) return Response.json({ error: "Unknown market or timeframe." }, { status: 400 });
  const now = Math.floor(Date.now() / 1000);
  const asked = Number(q.get("from"));
  const from = q.get("recent") === "1" ? now - 1800 : historyFrom(tf, now, Number.isFinite(asked) && asked > 0 ? asked : null);
  const headers = { "Cache-Control": "private, no-store" };
  try {
    const out = await brokerCandles(user.id, inst.id, tf, from, now + 60);
    if (!out) return Response.json({ fallback: true }, { headers });
    return Response.json({ symbol: inst.id, tf, candles: q.get("recent") === "1" ? out.candles.slice(-30) : out.candles, from, source: out.source }, { headers });
  } catch (e) {
    console.error("broker candles", inst.id, tf, e);
    return Response.json({ fallback: true, error: "Your broker's prices are unavailable right now." }, { headers });
  }
}
