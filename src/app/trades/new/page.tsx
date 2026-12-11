import type { Metadata } from "next";
import Link from "next/link";
import { T } from "@/components/prefs";
import { Suspense } from "react";
import { io } from "next/cache";
import { db } from "@/lib/db";
import { requireUser } from "@/lib/auth";
import { isSymbol } from "@/lib/instruments";
import { createTrade } from "../actions";
import { TradeForm, emptyTrade } from "../trade-form";

export const metadata: Metadata = { title: "New trade · PipLedger" };

export default function NewTradePage({ searchParams }: PageProps<"/trades/new">) {
  return (
    <main className="mx-auto w-full max-w-3xl px-6 py-12">
      <h1 className="mb-2 text-2xl font-semibold tracking-tight"><T>Log a trade</T></h1>
      <p className="mb-8 text-sm text-zinc-500"><T>{"Not in yet?"}</T> <Link href="/check" className="text-emerald-500 underline underline-offset-2"><T>{"Run a pre-trade check first"}</T></Link></p>
      <Suspense fallback={<p className="text-sm text-zinc-500"><T>{"Loading…"}</T></p>}>
        <NewTradeForm searchParams={searchParams} />
      </Suspense>
    </main>
  );
}

// Suggest the accounts you've set up in the Account field.
// ?pair=EURUSD&direction=SHORT&setup=Breakout prefills the form (from the pre-trade check).
async function NewTradeForm({ searchParams }: { searchParams: PageProps<"/trades/new">["searchParams"] }) {
  await io();
  const user = await requireUser("/trades/new");
  const q = await searchParams;
  const one = (v: string | string[] | undefined) => (typeof v === "string" ? v.slice(0, 80) : "");
  const initial = {
    ...emptyTrade,
    pair: isSymbol(one(q.pair).toUpperCase()) ? one(q.pair).toUpperCase() : "",
    direction: one(q.direction) === "SHORT" ? ("SHORT" as const) : ("LONG" as const),
    setup: one(q.setup),
  };
  const accounts = await db.account.findMany({ where: { userId: user.id }, select: { name: true }, orderBy: { name: "asc" } });
  return <TradeForm action={createTrade} initial={initial} submitLabel="Save trade" accountOptions={accounts.map((a) => a.name)} />;
}
