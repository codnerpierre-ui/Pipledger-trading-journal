import type { Metadata } from "next";
import { Suspense } from "react";
import { io } from "next/cache";
import { T } from "@/components/prefs";
import { db } from "@/lib/db";
import { requirePremium } from "@/lib/auth";
import { PreTradeView } from "@/components/pretrade-view";
import "@/components/dashboard/dashboard.css";

export const metadata: Metadata = { title: "Pre-trade check · PipLedger" };

export default function CheckPage() {
  return (
    <main className="pl-dash pl-page">
      <header className="pl-dash-head">
        <div>
          <div className="pl-eyebrow"><T>{"PipLedger · Journal · Premium"}</T></div>
          <h1><T>Pre-trade check</T></h1>
          <p className="pl-dash-date"><T>Before you enter: your own record on this symbol, session and setup, your state today, upcoming news and what the market is doing, in one light.</T></p>
        </div>
      </header>
      <Suspense fallback={<div className="pl-card pl-shimmer" style={{ height: 260 }} />}>
        <Content />
      </Suspense>
    </main>
  );
}

async function Content() {
  await io();
  const user = await requirePremium("/check");
  const [rows, accounts] = await Promise.all([
    db.trade.findMany({ where: { userId: user.id }, select: { pair: true, setup: true }, orderBy: { openedAt: "desc" }, take: 2000 }),
    db.account.findMany({ where: { userId: user.id, OR: [{ dailyLossLimit: { not: null } }, { maxDrawdown: { not: null } }] }, select: { name: true }, orderBy: { createdAt: "asc" } }),
  ]);
  // Most traded first.
  const rank = (xs: (string | null)[]) => {
    const n = new Map<string, number>();
    for (const x of xs) if (x?.trim()) n.set(x.trim(), (n.get(x.trim()) ?? 0) + 1);
    return [...n.entries()].sort((a, b) => b[1] - a[1]).map(([k]) => k);
  };
  return <PreTradeView pairs={rank(rows.map((r) => r.pair)).slice(0, 20)} setups={rank(rows.map((r) => r.setup)).slice(0, 30)} accounts={accounts.map((a) => a.name)} />;
}
