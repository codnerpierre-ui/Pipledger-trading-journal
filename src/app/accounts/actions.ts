"use server";

import { revalidatePath } from "next/cache";
import { db } from "@/lib/db";
import { parseAccountForm, type AccountInput } from "@/lib/account-form";

export interface AccountFormState {
  ok?: boolean;
  errors?: Partial<Record<keyof AccountInput, string>>;
  message?: string;
  values?: Record<string, string>;
  attempt?: number;
}

function values(fd: FormData) {
  const out: Record<string, string> = {};
  for (const [k, v] of fd.entries()) if (typeof v === "string" && !k.startsWith("$")) out[k] = v;
  return out;
}

/**
 * Create or update an account's settings. Renaming an account also moves its
 * trades to the new name so they stay linked.
 */
export async function saveAccount(id: string | null, prev: AccountFormState, fd: FormData): Promise<AccountFormState> {
  const attempt = (prev.attempt ?? 0) + 1;
  const parsed = parseAccountForm(fd);
  if (!parsed.ok) return { errors: parsed.errors, values: values(fd), message: "Please fix the highlighted fields.", attempt };
  const data = parsed.data;

  const clash = await db.account.findUnique({ where: { name: data.name } });
  if (clash && clash.id !== id) {
    return { errors: { name: "You already have an account with this name" }, values: values(fd), attempt };
  }

  if (id) {
    const before = await db.account.findUnique({ where: { id } });
    await db.account.update({ where: { id }, data });
    if (before && before.name !== data.name) {
      await db.trade.updateMany({ where: { account: before.name }, data: { account: data.name } });
    }
  } else {
    await db.account.create({ data });
  }
  revalidatePath("/accounts");
  revalidatePath("/");
  return { ok: true, attempt };
}

/** Remove an account's settings. Its trades keep their account name. */
export async function deleteAccount(id: string): Promise<void> {
  await db.account.deleteMany({ where: { id } });
  revalidatePath("/accounts");
  revalidatePath("/");
}
