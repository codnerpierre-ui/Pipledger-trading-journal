"use server";

import { revalidatePath } from "next/cache";
import { db } from "@/lib/db";
import { requireUser } from "@/lib/auth";
import { FREE_ACCOUNT_LIMIT, isPremium } from "@/lib/plan";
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
  const user = await requireUser("/accounts");
  const attempt = (prev.attempt ?? 0) + 1;
  const parsed = parseAccountForm(fd);
  if (!parsed.ok) return { errors: parsed.errors, values: values(fd), message: "Please fix the highlighted fields.", attempt };
  const data = parsed.data;

  const clash = await db.account.findFirst({ where: { userId: user.id, name: data.name } });
  if (clash && clash.id !== id) {
    return { errors: { name: "You already have an account with this name" }, values: values(fd), attempt };
  }

  if (id) {
    const before = await db.account.findFirst({ where: { id, userId: user.id } });
    if (!before) return { message: "That account no longer exists.", attempt };
    await db.account.update({ where: { id }, data });
    if (before.name !== data.name) {
      await db.trade.updateMany({ where: { userId: user.id, account: before.name }, data: { account: data.name } });
    }
  } else {
    const count = await db.account.count({ where: { userId: user.id } });
    if (count >= FREE_ACCOUNT_LIMIT && !isPremium(user)) {
      return { values: values(fd), message: `The free plan includes ${FREE_ACCOUNT_LIMIT} account. Upgrade to Premium for unlimited accounts.`, attempt };
    }
    await db.account.create({ data: { ...data, userId: user.id } });
  }
  revalidatePath("/accounts");
  revalidatePath("/");
  return { ok: true, attempt };
}

/** Remove an account's settings. Its trades keep their account name. */
export async function deleteAccount(id: string): Promise<void> {
  const user = await requireUser("/accounts");
  await db.account.deleteMany({ where: { id, userId: user.id } });
  revalidatePath("/accounts");
  revalidatePath("/");
}
