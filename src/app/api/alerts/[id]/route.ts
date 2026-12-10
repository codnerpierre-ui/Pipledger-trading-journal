import { connection } from "next/server";
import { db } from "@/lib/db";
import { getUser } from "@/lib/auth";

/** Delete one of your alerts. */
export async function DELETE(_req: Request, ctx: { params: Promise<{ id: string }> }) {
  await connection();
  const user = await getUser();
  if (!user) return Response.json({ error: "Please sign in again." }, { status: 401 });
  const { id } = await ctx.params;
  await db.priceAlert.deleteMany({ where: { id, userId: user.id } });
  return new Response(null, { status: 204 });
}
