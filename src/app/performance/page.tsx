import type { Metadata } from "next";
import { Suspense } from "react";
import { io } from "next/cache";
import { T } from "@/components/prefs";
import { requirePremium } from "@/lib/auth";
import { MarketTabs } from "@/components/market-tabs";
import { PerformanceView } from "@/components/performance-view";
import "@/components/dashboard/dashboard.css";

export const metadata: Metadata = { title: "Performance · PipLedger" };

export default function PerformancePage() {
  return (
    <main className="pl-dash pl-page pl-wide">
      <header className="pl-dash-head">
        <div>
          <div className="pl-eyebrow"><T>{"PipLedger · Markets · Premium"}</T></div>
          <h1><T>Performance compare</T></h1>
          <p className="pl-dash-date"><T>Forex, indices, yields, commodities and crypto on one chart, all starting from zero.</T></p>
        </div>
      </header>
      <MarketTabs active="/performance" />
      <Suspense fallback={<div className="pl-card pl-shimmer" style={{ height: 480 }} />}>
        <PerformanceContent />
      </Suspense>
    </main>
  );
}

async function PerformanceContent() {
  await io();
  await requirePremium("/performance");
  return <PerformanceView />;
}
