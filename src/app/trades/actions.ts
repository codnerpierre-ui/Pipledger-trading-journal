"use server";

import { revalidatePath } from "next/cache";
import { checkPropRules } from "@/lib/prop-guard-notify";
import { isPremium } from "@/lib/plan";
import { redirect } from "next/navigation";
import { db } from "@/lib/db";
import { requireUser } from "@/lib/auth";
import { Prisma } from "@/generated/prisma/client";
import { parseTradeForm, type FieldErrors, type TradeInput } from "@/lib/trade-form";
import { syncTradeScreenshots, screenshotKeys } from "@/lib/screenshot-store";
import { deleteObjects } from "@/lib/object-store";

// Every action checks the signed-in user and only touches their own trades.

export interface TradeFormState {
  errors?: FieldErrors;
  message?: string;
  // What was submitted, so the form can be refilled after a validation error.
  values?: Record<string, string>;
  attempt?: number;
}

function invalid(prev: TradeFormState, formData: FormData, errors: FieldErrors): TradeFormState {
  const values: Record<string, string> = {};
  for (const [k, v] of formData.entries()) if (typeof v === "string" && !k.startsWith("$") && k !== "screenshots") values[k] = v;
  return { errors, values, message: "Please fix the highlighted fields.", attempt: (prev.attempt ?? 0) + 1 };
}

// Prisma needs DbNull (not null) to clear a JSON column.
function toDb(data: TradeInput) {
  return { ...data, checklist: data.checklist ?? Prisma.DbNull };
}

export async function createTrade(prev: TradeFormState, formData: FormData): Promise<TradeFormState> {
  const user = await requireUser("/trades/new");
  const parsed = parseTradeForm(formData);
  if (!parsed.ok) return invalid(prev, formData, parsed.errors);
  const trade = await db.trade.create({ data: { ...toDb(parsed.data), userId: user.id }, select: { id: true } });
  await syncTradeScreenshots(user.id, trade.id, formData.get("screenshots"));
  if (isPremium(user)) await checkPropRules(user.id, parsed.data.account);
  revalidatePath("/trades");
  revalidatePath("/stats");
  revalidatePath("/");
  redirect("/trades");
}

export async function updateTrade(id: string, prev: TradeFormState, formData: FormData): Promise<TradeFormState> {
  const user = await requireUser(`/trades/${id}/edit`);
  const parsed = parseTradeForm(formData);
  if (!parsed.ok) return invalid(prev, formData, parsed.errors);
  const { count } = await db.trade.updateMany({ where: { id, userId: user.id }, data: toDb(parsed.data) });
  if (count > 0) await syncTradeScreenshots(user.id, id, formData.get("screenshots"));
  if (count > 0 && isPremium(user)) await checkPropRules(user.id, parsed.data.account);
  revalidatePath("/trades");
  revalidatePath("/");
  redirect("/trades");
}

export async function deleteTrade(id: string): Promise<void> {
  const user = await requireUser("/trades");
  const keys = await screenshotKeys({ tradeId: id, userId: user.id });
  await db.trade.deleteMany({ where: { id, userId: user.id } });
  await deleteObjects(keys);
  revalidatePath("/trades");
  revalidatePath("/");
  redirect("/trades");
}
