"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { db } from "@/lib/db";
import { Prisma } from "@/generated/prisma/client";
import { parseTradeForm, type FieldErrors, type TradeInput } from "@/lib/trade-form";

// No auth yet: PipLedger is single-user for now. Add a session check here when accounts land.

export interface TradeFormState {
  errors?: FieldErrors;
  message?: string;
  // What was submitted, so the form can be refilled after a validation error.
  values?: Record<string, string>;
  attempt?: number;
}

function invalid(prev: TradeFormState, formData: FormData, errors: FieldErrors): TradeFormState {
  const values: Record<string, string> = {};
  for (const [k, v] of formData.entries()) if (typeof v === "string" && !k.startsWith("$")) values[k] = v;
  return { errors, values, message: "Please fix the highlighted fields.", attempt: (prev.attempt ?? 0) + 1 };
}

// Prisma needs DbNull (not null) to clear a JSON column.
function toDb(data: TradeInput) {
  return { ...data, checklist: data.checklist ?? Prisma.DbNull };
}

export async function createTrade(prev: TradeFormState, formData: FormData): Promise<TradeFormState> {
  const parsed = parseTradeForm(formData);
  if (!parsed.ok) return invalid(prev, formData, parsed.errors);
  await db.trade.create({ data: toDb(parsed.data) });
  revalidatePath("/trades");
  revalidatePath("/stats");
  revalidatePath("/");
  redirect("/trades");
}

export async function updateTrade(id: string, prev: TradeFormState, formData: FormData): Promise<TradeFormState> {
  const parsed = parseTradeForm(formData);
  if (!parsed.ok) return invalid(prev, formData, parsed.errors);
  await db.trade.update({ where: { id }, data: toDb(parsed.data) });
  revalidatePath("/trades");
  revalidatePath("/");
  redirect("/trades");
}

export async function deleteTrade(id: string): Promise<void> {
  await db.trade.deleteMany({ where: { id } });
  revalidatePath("/trades");
  revalidatePath("/");
  redirect("/trades");
}
