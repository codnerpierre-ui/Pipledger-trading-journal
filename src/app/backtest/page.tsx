import type { Metadata } from "next";
import { Suspense } from "react";
import { io } from "next/cache";
import { T } from "@/components/prefs";
import { requirePremium } from "@/lib/auth";
import { BacktestView } from "@/components/backtest-view";
import "@/components/dashboard/dashboard.css";

export const metadata: Metadata = { title: "Backtest · PipLedger" };

export default function BacktestPage() {
  return (
    <main className="pl-dash pl-page pl-wide">
      <header className="pl-dash-head">
        <div>
          <div className="pl-eyebrow"><T>{"PipLedger · Backtest · Premium"}</T></div>
          <h1><T>Backtesting replay</T></h1>
          <p className="pl-dash-date"><T>Go back to any date, reveal the market one candle at a time and trade it as if it were live.</T></p>
        </div>
      </header>
      <Suspense fallback={<div className="pl-card pl-shimmer" style={{ height: 480 }} />}>
        <BacktestContent />
      </Suspense>
    </main>
  );
}

async function BacktestContent() {
  await io();
  await requirePremium("/backtest");
  return <BacktestView />;
}
