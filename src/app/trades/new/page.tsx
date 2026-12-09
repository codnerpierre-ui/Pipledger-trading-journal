import type { Metadata } from "next";
import { Suspense } from "react";
import { io } from "next/cache";
import { db } from "@/lib/db";
import { createTrade } from "../actions";
import { TradeForm, emptyTrade } from "../trade-form";

export const metadata: Metadata = { title: "New trade · PipLedger" };

export default function NewTradePage() {
  return (
    <main className="mx-auto w-full max-w-3xl px-6 py-12">
      <h1 className="mb-8 text-2xl font-semibold tracking-tight">Log a trade</h1>
      <Suspense fallback={<p className="text-sm text-zinc-500">Loading…</p>}>
        <NewTradeForm />
      </Suspense>
    </main>
  );
}

// Suggest the accounts you've set up in the Account field.
async function NewTradeForm() {
  await io();
  const accounts = await db.account.findMany({ select: { name: true }, orderBy: { name: "asc" } });
  return <TradeForm action={createTrade} initial={emptyTrade} submitLabel="Save trade" accountOptions={accounts.map((a) => a.name)} />;
}
