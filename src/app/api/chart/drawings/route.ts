import { connection, type NextRequest } from "next/server";
import { db } from "@/lib/db";
import { getUser } from "@/lib/auth";
import { cleanDrawings } from "@/lib/drawings";
import { chartInstrument } from "@/lib/live-chart";

const fail = (status: number, error: string) => Response.json({ error }, { status });

/** The signed-in user's drawings for one market: ?symbol=EURUSD. */
export async function GET(request: NextRequest) {
  await connection();
  const user = await getUser();
  if (!user) return fail(401, "Please sign in again.");
  const inst = chartInstrument(request.nextUrl.searchParams.get("symbol") ?? "");
  if (!inst) return fail(400, "Unknown market.");
  const row = await db.chartDrawing.findUnique({ where: { userId_symbol: { userId: user.id, symbol: inst.id } }, select: { drawings: true } });
  return Response.json({ symbol: inst.id, drawings: cleanDrawings(row?.drawings ?? []) ?? [] }, { headers: { "Cache-Control": "private, no-store" } });
}

/** Save them: { symbol, drawings }. */
export async function PUT(req: Request) {
  await connection();
  const user = await getUser();
  if (!user) return fail(401, "Please sign in again.");
  let body: Record<string, unknown>;
  try {
    body = await req.json();
  } catch {
    return fail(400, "Invalid request.");
  }
  const inst = chartInstrument(String(body.symbol ?? ""));
  if (!inst) return fail(400, "Unknown market.");
  const drawings = cleanDrawings(body.drawings);
  if (!drawings) return fail(400, "Invalid drawings.");
  await db.chartDrawing.upsert({
    where: { userId_symbol: { userId: user.id, symbol: inst.id } },
    create: { userId: user.id, symbol: inst.id, drawings: drawings as unknown as object[] },
    update: { drawings: drawings as unknown as object[] },
  });
  return new Response(null, { status: 204 });
}
