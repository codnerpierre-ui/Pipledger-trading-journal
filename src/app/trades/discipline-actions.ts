"use server";

import { refresh, revalidatePath } from "next/cache";
import { db } from "@/lib/db";
import { getUser } from "@/lib/auth";
import { parseDiscipline } from "@/lib/discipline-form";

export type DisciplineState = { ok: boolean; error?: string };

/** Tag a trade as rules followed or broken, with optional broken-rule reasons. */
export async function setTradeDiscipline(
  tradeId: string,
  _prev: DisciplineState,
  form: FormData,
): Promise<DisciplineState> {
  const user = await getUser();
  if (!user) return { ok: false, error: "Sign in again to save." };
  const { followedPlan, ruleBreaks } = parseDiscipline(form);
  try {
    await db.trade.updateMany({ where: { id: tradeId, userId: user.id }, data: { followedPlan, ruleBreaks } });
  } catch {
    return { ok: false, error: "Couldn't save the tag. Try again." };
  }
  revalidatePath("/trades");
  refresh();
  return { ok: true };
}
