import { connection, type NextRequest } from "next/server";
import { db } from "@/lib/db";
import { getUser } from "@/lib/auth";
import { Prisma } from "@/generated/prisma/client";
import { cleanEntry, isDateKey, isEntryKind } from "@/lib/review";

const fail = (status: number, error: string) => Response.json({ error }, { status });

/** Entries between two days: ?from=2026-12-07&to=2026-12-13 (both kinds), newest first. Or ?recent=1 for the last 30. */
export async function GET(request: NextRequest) {
  await connection();
  const user = await getUser();
  if (!user) return fail(401, "Please sign in again.");
  const q = request.nextUrl.searchParams;
  const from = q.get("from");
  const to = q.get("to");
  const where = isDateKey(from) && isDateKey(to) ? { userId: user.id, date: { gte: from, lte: to } } : { userId: user.id };
  const entries = await db.journalEntry.findMany({ where, orderBy: [{ date: "desc" }, { kind: "asc" }], take: q.get("recent") ? 30 : 40, select: { kind: true, date: true, data: true, updatedAt: true } });
  return Response.json({ entries }, { headers: { "Cache-Control": "private, no-store" } });
}

/** Save one entry: { kind: "day" | "week", date, data }. Empty data deletes it. */
export async function PUT(req: Request) {
  await connection();
  const user = await getUser();
  if (!user) return fail(401, "Please sign in again.");
  const body = await req.json().catch(() => null);
  if (!isEntryKind(body?.kind) || !isDateKey(body?.date)) return fail(400, "Invalid entry.");
  const data = cleanEntry(body.kind, body.data);
  if (!data) return fail(400, "Invalid entry.");
  const key = { userId_kind_date: { userId: user.id, kind: body.kind, date: body.date } };
  if (Object.keys(data).length === 0) {
    await db.journalEntry.deleteMany({ where: { userId: user.id, kind: body.kind, date: body.date } });
    return new Response(null, { status: 204 });
  }
  // Prisma's JSON input type wants an index signature; the cleaned entry is plain JSON.
  const json = data as Prisma.InputJsonObject;
  await db.journalEntry.upsert({ where: key, create: { userId: user.id, kind: body.kind, date: body.date, data: json }, update: { data: json } });
  return new Response(null, { status: 204 });
}
