"use server";

import { revalidatePath } from "next/cache";
import { screenshotKeys } from "@/lib/screenshot-store";
import { deleteObjects } from "@/lib/object-store";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { requireUser } from "@/lib/auth";
import { db } from "@/lib/db";
import { parseProfileForm, type ProfileInput } from "@/lib/profile-form";
import { SESSION_COOKIE } from "@/lib/session-token";
import { stripe } from "@/lib/stripe";

export interface ProfileState {
  ok?: boolean;
  errors?: Partial<Record<keyof ProfileInput, string>>;
  attempt?: number;
}

export async function saveProfile(prev: ProfileState, fd: FormData): Promise<ProfileState> {
  const user = await requireUser("/settings");
  const attempt = (prev.attempt ?? 0) + 1;
  const parsed = parseProfileForm(fd);
  if (!parsed.ok) return { errors: parsed.errors, attempt };
  await db.user.update({ where: { id: user.id }, data: parsed.data });
  revalidatePath("/settings");
  revalidatePath("/");
  return { ok: true, attempt };
}

/** Delete the user and all their trades and accounts, cancelling any subscription first. */
export async function deleteMyAccount(confirm: string): Promise<{ error?: string }> {
  const user = await requireUser("/settings");
  if (confirm.trim().toUpperCase() !== "DELETE") return { error: 'Type DELETE to confirm.' };
  if (user.stripeSubscriptionId && user.subscriptionStatus && user.subscriptionStatus !== "canceled") {
    try {
      await stripe(`/subscriptions/${user.stripeSubscriptionId}`, { method: "DELETE" });
    } catch (e) {
      console.error(e);
      return { error: "Couldn't cancel your subscription. Cancel it under Manage billing, then try again." };
    }
  }
  const keys = await screenshotKeys({ userId: user.id });
  await db.user.delete({ where: { id: user.id } });
  await deleteObjects(keys);
  (await cookies()).delete(SESSION_COOKIE);
  redirect("/");
}
