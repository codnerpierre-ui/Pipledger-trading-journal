import { connection } from "next/server";
import { db } from "@/lib/db";
import { cleanTrades, isTimeframe } from "@/lib/backtest";
import { cleanDrawings } from "@/lib/drawings";
import { SESSION_SELECT, backtestUser, fail } from "@/lib/backtest-api";

type Ctx = { params: Promise<{ id: string }> };

async function own(ctx: Ctx) {
  const { user, error } = await backtestUser();
  if (error) return { error };
  const { id } = await ctx.params;
  const session = await db.backtestSession.findFirst({ where: { id, userId: user.id }, select: SESSION_SELECT });
  if (!session) return { error: fail(404, "Session not found.") };
  return { session };
}

export async function GET(_req: Request, ctx: Ctx) {
  await connection();
  const { session, error } = await own(ctx);
  return error ?? Response.json({ session });
}

/** Save progress: any of { name, timeframe, cursorT, riskPct, trades, drawings }. */
export async function PATCH(req: Request, ctx: Ctx) {
  await connection();
  const { session, error } = await own(ctx);
  if (error) return error;
  let body: Record<string, unknown>;
  try {
    body = await req.json();
  } catch {
    return fail(400, "Invalid request.");
  }
  const data: { name?: string; timeframe?: string; cursorT?: number; riskPct?: number; trades?: object[]; drawings?: object[] } = {};
  if (typeof body.name === "string" && body.name.trim()) data.name = body.name.trim().slice(0, 60);
  // The replay's timeframe can be changed along the way.
  if (body.timeframe !== undefined) {
    if (!isTimeframe(body.timeframe)) return fail(400, "Unknown timeframe.");
    data.timeframe = body.timeframe;
  }
  if (body.cursorT != null) {
    const c = Number(body.cursorT);
    if (!Number.isInteger(c) || c < 0 || c > Date.now() / 1000 + 86400) return fail(400, "Invalid replay position.");
    data.cursorT = c;
  }
  if (body.riskPct != null) {
    const r = Number(body.riskPct);
    if (!(r > 0 && r <= 10)) return fail(400, "Risk per trade must be between 0.01% and 10%.");
    data.riskPct = r;
  }
  if (body.trades !== undefined) {
    const trades = cleanTrades(body.trades);
    if (!trades) return fail(400, "Invalid trades.");
    data.trades = trades as unknown as object[];
  }
  if (body.drawings !== undefined) {
    const drawings = cleanDrawings(body.drawings);
    if (!drawings) return fail(400, "Invalid drawings.");
    data.drawings = drawings as unknown as object[];
  }
  const saved = await db.backtestSession.update({ where: { id: session.id }, data, select: { updatedAt: true } });
  return Response.json(saved);
}

export async function DELETE(_req: Request, ctx: Ctx) {
  await connection();
  const { session, error } = await own(ctx);
  if (error) return error;
  await db.backtestSession.delete({ where: { id: session.id } });
  return new Response(null, { status: 204 });
}
