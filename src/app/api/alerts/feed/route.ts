import { connection, type NextRequest } from "next/server";
import { db } from "@/lib/db";
import { getUser } from "@/lib/auth";
import { sweepAlerts } from "@/lib/alert-check";
import { alertTitle } from "@/lib/alerts";

/**
 * Alerts that fired and you haven't seen yet (the app polls this; the service
 * worker reads it when a push arrives, with ?peek=1). Polling also runs a check.
 */
export async function GET(request: NextRequest) {
  await connection();
  const user = await getUser();
  if (!user) return Response.json({ alerts: [] }, { status: 401 });
  if (!request.nextUrl.searchParams.has("peek")) await sweepAlerts().catch(() => null);
  const rows = await db.priceAlert.findMany({
    where: { userId: user.id, triggeredAt: { not: null }, seenAt: null },
    orderBy: { triggeredAt: "desc" },
    take: 10,
    select: { id: true, symbol: true, price: true, direction: true, note: true, triggeredAt: true, triggeredPrice: true },
  });
  const notices = await db.notice.findMany({
    where: { userId: user.id, seenAt: null, createdAt: { gte: new Date(Date.now() - 2 * 86_400_000) } },
    orderBy: { createdAt: "desc" },
    take: 10,
    select: { id: true, title: true, body: true, url: true, createdAt: true },
  });
  const alerts = [
    ...notices.map((n) => ({ id: `n:${n.id}`, symbol: null, title: n.title, note: n.body, url: n.url ?? "/", triggeredAt: n.createdAt })),
    ...rows.map((a) => ({ ...a, title: alertTitle(a), url: `/chart?symbol=${encodeURIComponent(a.symbol)}` })),
  ];
  return Response.json({ alerts }, { headers: { "Cache-Control": "private, no-store" } });
}

/** Mark alerts and notices ("n:<id>") as seen: { ids: [...] }. */
export async function POST(req: Request) {
  await connection();
  const user = await getUser();
  if (!user) return Response.json({ error: "Please sign in again." }, { status: 401 });
  const body = await req.json().catch(() => null);
  const ids = Array.isArray(body?.ids) ? body.ids.filter((x: unknown): x is string => typeof x === "string").slice(0, 50) : [];
  const noticeIds = ids.filter((i: string) => i.startsWith("n:")).map((i: string) => i.slice(2));
  const alertIds = ids.filter((i: string) => !i.startsWith("n:"));
  if (alertIds.length) await db.priceAlert.updateMany({ where: { id: { in: alertIds }, userId: user.id, seenAt: null }, data: { seenAt: new Date() } });
  if (noticeIds.length) await db.notice.updateMany({ where: { id: { in: noticeIds }, userId: user.id, seenAt: null }, data: { seenAt: new Date() } });
  return new Response(null, { status: 204 });
}
