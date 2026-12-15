import { connection } from "next/server";
import { getUser } from "@/lib/auth";
import { brokerTrade, brokerTradeState } from "@/lib/broker-run";

const fail = (status: number, error: string) => Response.json({ error }, { status, headers: { "Cache-Control": "private, no-store" } });

/** Orders can take a few seconds to be confirmed by cTrader. */
export const maxDuration = 60;

/** The trader's broker account: balance, equity, positions and orders (?symbol= the chart's market). */
export async function GET(req: Request) {
  await connection();
  const user = await getUser();
  if (!user) return fail(401, "Please sign in again.");
  const symbol = new URL(req.url).searchParams.get("symbol") ?? "";
  try {
    const st = await brokerTradeState(user.id, symbol);
    if (!st) return fail(404, "Connect your broker first.");
    return Response.json(st, { headers: { "Cache-Control": "private, no-store" } });
  } catch (e) {
    console.error("broker state", e);
    return fail(502, "cTrader didn't answer. Try again in a minute.");
  }
}

/**
 * Real orders on the broker account, in the practice account's shape:
 * { action: "order", symbol, side, type, lots, price?, ref, sl?, tp?, real: true }
 * | { action: "close", id, pct? } | { action: "closeall", symbol? } | { action: "modify", id, sl, tp, price? }
 * | { action: "cancel", id }. Answers with the account's new state.
 */
export async function POST(req: Request) {
  await connection();
  const user = await getUser();
  if (!user) return fail(401, "Please sign in again.");
  let b: Record<string, unknown>;
  try { b = await req.json(); } catch { return fail(400, "Invalid request."); }
  const err = await brokerTrade(user.id, b);
  if (err) return fail(400, err);
  try {
    const st = await brokerTradeState(user.id, typeof b.symbol === "string" ? b.symbol : "");
    return Response.json(st ?? {}, { headers: { "Cache-Control": "private, no-store" } });
  } catch {
    return Response.json({}, { headers: { "Cache-Control": "private, no-store" } });
  }
}
