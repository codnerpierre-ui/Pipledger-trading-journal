import { connection } from "next/server";
import { db } from "@/lib/db";
import { getUser } from "@/lib/auth";
import { cleanWatchlist } from "@/lib/alerts";

const fail = (status: number, error: string) => Response.json({ error }, { status });

/** Save the watchlist: { symbols: ["EURUSD", …] } in display order. */
export async function PUT(req: Request) {
  await connection();
  const user = await getUser();
  if (!user) return fail(401, "Please sign in again.");
  const body = await req.json().catch(() => null);
  const symbols = cleanWatchlist(body?.symbols);
  if (!symbols) return fail(400, "Invalid watchlist.");
  await db.user.update({ where: { id: user.id }, data: { watchlist: symbols } });
  return Response.json({ symbols });
}
