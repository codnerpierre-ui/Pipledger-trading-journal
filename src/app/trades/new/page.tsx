import type { Metadata } from "next";
import { T } from "@/components/prefs";
import { Suspense } from "react";
import { io } from "next/cache";
import { db } from "@/lib/db";
import { requireUser } from "@/lib/auth";
import { createTrade } from "../actions";
import { TradeForm, emptyTrade } from "../trade-form";

export const metadata: Metadata = { title: "New trade · PipLedger" };

export default function NewTradePage() {
  return (
    <main className="mx-auto w-full max-w-3xl px-6 py-12">
      <h1 className="mb-8 text-2xl font-semibold tracking-tight"><T>Log a trade</T></h1>
      <Suspense fallback={<p className="text-sm text-zinc-500"><T>{"Loading…"}</T></p>}>
        <NewTradeForm />
      </Suspense>
    </main>
  );
}

// Suggest the accounts you've set up in the Account field.
async function NewTradeForm() {
  await io();
  const user = await requireUser("/trades/new");
  const accounts = await db.account.findMany({ where: { userId: user.id }, select: { name: true }, orderBy: { name: "asc" } });
  return <TradeForm action={createTrade} initial={emptyTrade} submitLabel="Save trade" accountOptions={accounts.map((a) => a.name)} />;
}
