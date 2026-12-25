import { db } from "./db";

export type CheckoutKind = "pricing" | "start" | "cancel" | "fail" | "paid";

/**
 * Note a step toward paying for the owner's report. Never throws (a missing table or a slow
 * database must not stop someone paying). "pricing" visits count once every 12 hours.
 */
export async function logCheckout(userId: string, kind: CheckoutKind, provider?: "paypal" | "stripe", detail?: string): Promise<void> {
  try {
    if (kind === "pricing") {
      const recent = await db.checkoutEvent.findFirst({ where: { userId, kind, createdAt: { gt: new Date(Date.now() - 12 * 3_600_000) } }, select: { id: true } });
      if (recent) return;
    }
    await db.checkoutEvent.create({ data: { userId, kind, provider: provider ?? null, detail: detail ? detail.slice(0, 300) : null } });
  } catch (e) {
    console.error("checkout event", e);
  }
}

/** Remember the visit, at most once an hour per account. Never throws. */
export async function touchLastSeen(user: { id: string; lastSeenAt?: Date | null }): Promise<void> {
  if (user.lastSeenAt && user.lastSeenAt.getTime() > Date.now() - 3_600_000) return;
  try {
    await db.user.update({ where: { id: user.id }, data: { lastSeenAt: new Date() } });
  } catch (e) {
    console.error("last seen", e);
  }
}
