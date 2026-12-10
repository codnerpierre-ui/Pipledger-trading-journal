import { connection } from "next/server";
import { db } from "@/lib/db";
import { getUser } from "@/lib/auth";
import { getVapid } from "@/lib/alert-check";
import { isPushEndpoint } from "@/lib/webpush";

const fail = (status: number, error: string) => Response.json({ error }, { status });

/** The public key browsers need to subscribe. */
export async function GET() {
  await connection();
  const vapid = await getVapid();
  return Response.json({ publicKey: vapid.publicKey }, { headers: { "Cache-Control": "no-store" } });
}

/** Save this device's subscription: { endpoint }. */
export async function POST(req: Request) {
  await connection();
  const user = await getUser();
  if (!user) return fail(401, "Please sign in again.");
  const body = await req.json().catch(() => null);
  const endpoint = typeof body?.endpoint === "string" ? body.endpoint : "";
  if (!isPushEndpoint(endpoint) || endpoint.length > 1000) return fail(400, "This browser's push service isn't supported.");
  await db.pushSubscription.upsert({ where: { endpoint }, create: { userId: user.id, endpoint }, update: { userId: user.id } });
  return new Response(null, { status: 204 });
}

/** Stop notifications on this device: { endpoint }. */
export async function DELETE(req: Request) {
  await connection();
  const user = await getUser();
  if (!user) return fail(401, "Please sign in again.");
  const body = await req.json().catch(() => null);
  if (typeof body?.endpoint === "string") await db.pushSubscription.deleteMany({ where: { endpoint: body.endpoint, userId: user.id } });
  return new Response(null, { status: 204 });
}
