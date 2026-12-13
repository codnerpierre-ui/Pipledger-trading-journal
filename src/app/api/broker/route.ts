import { connection } from "next/server";
import { db } from "@/lib/db";
import { getUser } from "@/lib/auth";
import { brokerStatus, selectAccount } from "@/lib/broker-run";

const fail = (status: number, error: string) => Response.json({ error }, { status });

/** The trader's linked broker for chart prices. */
export async function GET() {
  await connection();
  const user = await getUser();
  if (!user) return fail(401, "Please sign in again.");
  return Response.json(await brokerStatus(user.id), { headers: { "Cache-Control": "private, no-store" } });
}

/** { action: "select", accountId } | { action: "use", on } | { action: "disconnect" } */
export async function POST(req: Request) {
  await connection();
  const user = await getUser();
  if (!user) return fail(401, "Please sign in again.");
  let b: Record<string, unknown>;
  try { b = await req.json(); } catch { return fail(400, "Invalid request."); }
  const where = { userId_provider: { userId: user.id, provider: "ctrader" } };
  if (b.action === "select" && typeof b.accountId === "string") {
    try {
      if (!(await selectAccount(user.id, b.accountId))) return fail(404, "Account not found.");
    } catch (e) {
      console.error("ctrader select", e);
      return fail(502, "cTrader didn't answer. Try again in a minute.");
    }
  } else if (b.action === "use" && typeof b.on === "boolean") {
    await db.brokerConnection.updateMany({ where: { userId: user.id, provider: "ctrader" }, data: { useForChart: b.on } });
  } else if (b.action === "disconnect") {
    await db.brokerConnection.deleteMany({ where: where.userId_provider });
  } else return fail(400, "Invalid request.");
  return Response.json(await brokerStatus(user.id));
}
