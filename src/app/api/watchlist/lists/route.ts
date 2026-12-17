import { connection } from "next/server";
import { db } from "@/lib/db";
import { getUser } from "@/lib/auth";
import { MAX_WATCHLIST } from "@/lib/alerts";
import { cleanWatchlists, symbolsOf } from "@/lib/watchlists";

/**
 * Save the chart panel's watchlists: { lists: [{ id, name, items }], active }.
 * The active list's markets also become the Watchlist page's list, so both stay the same.
 */
export async function PUT(req: Request) {
  await connection();
  const user = await getUser();
  if (!user) return Response.json({ error: "Please sign in again." }, { status: 401 });
  const w = cleanWatchlists(await req.json().catch(() => null));
  if (!w) return Response.json({ error: "Invalid watchlists." }, { status: 400 });
  const active = w.lists.find((l) => l.id === w.active)!;
  await db.user.update({ where: { id: user.id }, data: { watchlists: JSON.parse(JSON.stringify(w)), watchlist: symbolsOf(active).slice(0, MAX_WATCHLIST) } });
  return Response.json(w);
}
