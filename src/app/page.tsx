import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { io } from "next/cache";
import { db } from "@/lib/db";
import { toDashTrade } from "@/lib/dash-trade";
import { Dashboard } from "@/components/dashboard/dashboard";
import "@/components/dashboard/dashboard.css";

export const metadata: Metadata = { title: "Dashboard · PipLedger" };

const actions = (
  <>
    <Link href="/trades" className="pl-btn">Trade log</Link>
    <Link href="/accounts" className="pl-btn">Accounts</Link>
  </>
);

export default function Home() {
  return (
    <main className="flex w-full flex-1 flex-col">
      <Suspense fallback={<DashboardFallback />}>
        <DashboardData />
      </Suspense>
    </main>
  );
}

async function DashboardData() {
  await io();
  const [trades, accounts] = await Promise.all([
    db.trade.findMany({ orderBy: { openedAt: "asc" } }),
    db.account.findMany({ orderBy: { createdAt: "asc" } }),
  ]);
  return (
    <Dashboard
      trades={trades.map(toDashTrade)}
      accounts={accounts.map((a) => ({
        name: a.name,
        kind: a.kind,
        startingBalance: a.startingBalance,
        profitTarget: a.profitTarget,
        maxDrawdown: a.maxDrawdown,
      }))}
      now={new Date().toISOString()}
      actions={actions}
    />
  );
}

function DashboardFallback() {
  return (
    <div className="pl-dash">
      <header className="pl-dash-head">
        <div>
          <div className="pl-eyebrow">PipLedger · Trading journal</div>
          <h1>Dashboard</h1>
          <p className="pl-dash-date">Loading your journal…</p>
        </div>
        <div className="pl-dash-actions">{actions}</div>
      </header>
      <div className="pl-kpis">
        {Array.from({ length: 6 }, (_, i) => <div key={i} className="pl-kpi pl-shimmer" />)}
      </div>
    </div>
  );
}
