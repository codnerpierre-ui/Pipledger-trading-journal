import type { Metadata } from "next";
import { createTrade } from "../actions";
import { TradeForm, emptyTrade } from "../trade-form";

export const metadata: Metadata = { title: "New trade · PipLedger" };

export default function NewTradePage() {
  return (
    <main className="mx-auto w-full max-w-3xl px-6 py-12">
      <h1 className="mb-8 text-2xl font-semibold tracking-tight">Log a trade</h1>
      <TradeForm action={createTrade} initial={emptyTrade} submitLabel="Save trade" />
    </main>
  );
}
