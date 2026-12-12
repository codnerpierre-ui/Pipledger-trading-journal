"use server";

import { revalidatePath } from "next/cache";
import { db } from "@/lib/db";
import { requireOwner } from "@/lib/auth";
import { GRANT_DURATIONS, grantEnd, isEmail, kindFor, normalizeEmail } from "@/lib/grants";

export interface GrantFormState {
  ok?: boolean;
  message?: string;
  error?: string;
  attempt?: number;
}

/** Give (or extend) Premium for an email. */
export async function grantPremium(prev: GrantFormState, fd: FormData): Promise<GrantFormState> {
  const owner = await requireOwner();
  const attempt = (prev.attempt ?? 0) + 1;
  const email = normalizeEmail(String(fd.get("email") ?? ""));
  if (!isEmail(email)) return { error: "Enter one valid email address.", attempt };
  const duration = String(fd.get("duration") ?? "");
  const note = String(fd.get("note") ?? "").trim().slice(0, 200) || null;
  const current = await db.premiumGrant.findUnique({ where: { email }, select: { expiresAt: true } });
  const expiresAt = grantEnd(duration, new Date(), current);
  if (expiresAt === undefined) return { error: "Pick how long.", attempt };
  await db.premiumGrant.upsert({
    where: { email },
    create: { email, expiresAt, kind: kindFor(duration), note, grantedBy: owner.email },
    update: { expiresAt, kind: kindFor(duration), grantedBy: owner.email, ...(note ? { note } : {}) },
  });
  revalidatePath("/admin");
  const label = GRANT_DURATIONS.find((d) => d.id === duration)?.label ?? duration;
  return { ok: true, message: `${email} has Premium${expiresAt ? ` until ${expiresAt.toISOString().slice(0, 10)}` : " with no end date"} (${label}${current ? ", extended" : ""}).`, attempt };
}

/** Add 30 days to a grant (from its end if still running, otherwise from today). */
export async function extendGrant(email: string): Promise<void> {
  await requireOwner();
  const current = await db.premiumGrant.findUnique({ where: { email }, select: { expiresAt: true } });
  if (!current) return;
  await db.premiumGrant.update({ where: { email }, data: { kind: "gift", expiresAt: current.expiresAt === null ? null : grantEnd("30d", new Date(), current) } });
  revalidatePath("/admin");
}

/** Take gifted Premium away. Paid subscriptions are not touched. */
export async function revokeGrant(email: string): Promise<void> {
  await requireOwner();
  await db.premiumGrant.deleteMany({ where: { email } });
  revalidatePath("/admin");
}
