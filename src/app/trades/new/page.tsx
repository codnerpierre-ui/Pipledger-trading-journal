import type { Metadata } from "next";
import Link from "next/link";
import { T } from "@/components/prefs";
import { Suspense } from "react";
import { io } from "next/cache";
import { db } from "@/lib/db";
import { requireUser } from "@/lib/auth";
import { createTrade } from "../actions";
import { NewTradeFormClient } from "../trade-form";

export const metadata: Metadata = { title: "New trade · PipLedger" };

export default function NewTradePage() {
  return (
    <main className="mx-auto w-full max-w-3xl px-6 py-12">
      <h1 className="mb-2 text-2xl font-semibold tracking-tight"><T>Log a trade</T></h1>
      <p className="mb-8 text-sm text-zinc-500"><T>{"Not in yet?"}</T> <Link href="/check" className="text-emerald-500 underline underline-offset-2"><T>{"Run a pre-trade check first"}</T></Link></p>
      <Suspense fallback={<p className="text-sm text-zinc-500"><T>{"Loading…"}</T></p>}>
        <NewTradeForm />
      </Suspense>
    </main>
  );
}

// Suggest the accounts you've set up in the Account field. ?pair=&direction=&setup=
// (from the pre-trade check) are applied in the browser by NewTradeFormClient.
async function NewTradeForm() {
  await io();
  const user = await requireUser("/trades/new");
  const accounts = await db.account.findMany({ where: { userId: user.id }, select: { name: true }, orderBy: { name: "asc" } });
  return <NewTradeFormClient action={createTrade} accountOptions={accounts.map((a) => a.name)} />;
}
