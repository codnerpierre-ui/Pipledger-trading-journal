import Link from "next/link";
import { Suspense } from "react";
import { io } from "next/cache";
import { db } from "@/lib/db";

export default function Home() {
  return (
    <main className="mx-auto flex w-full max-w-3xl flex-1 flex-col gap-6 px-6 py-24">
      <h1 className="text-4xl font-semibold tracking-tight">PipLedger</h1>
      <p className="text-lg text-zinc-600 dark:text-zinc-400">
        Track trades, build discipline, grow your edge.
      </p>
      <Link href="/trades" className="w-fit rounded-md bg-emerald-600 px-4 py-2 text-sm font-medium text-white hover:bg-emerald-700">
        Open trade log
      </Link>
      <Link href="/stats" className="w-fit text-sm text-emerald-700 hover:underline dark:text-emerald-400">
        See your stats and discipline
      </Link>
      <Suspense fallback={<p className="text-sm text-zinc-500">Loading…</p>}>
        <TradeCount />
      </Suspense>
    </main>
  );
}

async function TradeCount() {
  await io();
  const count = await db.trade.count();
  return (
    <p className="text-sm text-zinc-500">
      {count === 0
        ? "No trades logged yet."
        : `${count} trade${count === 1 ? "" : "s"} logged.`}
    </p>
  );
}
