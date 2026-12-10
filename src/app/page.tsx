import type { Metadata } from "next";
import { T } from "@/components/prefs";
import Link from "next/link";
import { Suspense } from "react";
import { io } from "next/cache";
import { db } from "@/lib/db";
import { getUser } from "@/lib/auth";
import { isPremium } from "@/lib/plan";
import { premiumPrice } from "@/lib/stripe";
import { toDashTrade } from "@/lib/dash-trade";
import { Dashboard } from "@/components/dashboard/dashboard";
import { Landing } from "@/components/landing";
import "@/components/dashboard/dashboard.css";

export const metadata: Metadata = { title: "PipLedger · Trading journal" };

const actions = (
  <>
    <Link href="/trades" className="pl-btn"><T>{"Trade log"}</T></Link>
    <Link href="/accounts" className="pl-btn"><T>{"Accounts"}</T></Link>
  </>
);

export default function Home() {
  return (
    <main className="flex w-full flex-1 flex-col">
      <Suspense fallback={<DashboardFallback />}>
        <HomeContent />
      </Suspense>
    </main>
  );
}

/** Signed out: the landing page. Signed in: your dashboard. */
async function HomeContent() {
  await io();
  const user = await getUser();
  if (!user) return <Landing now={new Date().toISOString()} price={await premiumPrice()} />;

  const [trades, accounts] = await Promise.all([
    db.trade.findMany({ where: { userId: user.id }, orderBy: { openedAt: "asc" } }),
    db.account.findMany({ where: { userId: user.id }, orderBy: { createdAt: "asc" } }),
  ]);
  const first = (user.displayName ?? user.name ?? "").split(" ")[0];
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
      premium={isPremium(user)}
      greeting={first ? `Welcome back, ${first}` : undefined}
    />
  );
}

function DashboardFallback() {
  return (
    <div className="pl-dash">
      <header className="pl-dash-head">
        <div>
          <div className="pl-eyebrow"><T>{"PipLedger · Trading journal"}</T></div>
          <h1><T>Dashboard</T></h1>
          <p className="pl-dash-date"><T>Loading…</T></p>
        </div>
      </header>
      <div className="pl-kpis">
        {Array.from({ length: 6 }, (_, i) => <div key={i} className="pl-kpi pl-shimmer" />)}
      </div>
    </div>
  );
}
