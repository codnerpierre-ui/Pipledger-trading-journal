import type { Metadata } from "next";
import { T } from "@/components/prefs";
import { Suspense } from "react";
import { io } from "next/cache";
import { requirePremium } from "@/lib/auth";
import { SeasonalityView } from "@/components/seasonality-view";
import { MarketTabs } from "@/components/market-tabs";
import "@/components/dashboard/dashboard.css";

export const metadata: Metadata = { title: "Seasonality · PipLedger" };

export default function SeasonalityPage() {
  return (
    <main className="pl-dash pl-page pl-wide">
      <header className="pl-dash-head">
        <div>
          <div className="pl-eyebrow"><T>{"PipLedger · Markets · Premium"}</T></div>
          <h1><T>Seasonality</T></h1>
          <p className="pl-dash-date"><T>How each pair has behaved through the calendar year, since 1999. Drag across the chart to test any window.</T></p>
        </div>
      </header>
      <MarketTabs active="/seasonality" />
      <Suspense fallback={<div className="pl-card pl-shimmer" style={{ height: 420 }} />}>
        <SeasonalityContent />
      </Suspense>
    </main>
  );
}

async function SeasonalityContent() {
  await io();
  await requirePremium("/seasonality");
  return <SeasonalityView now={new Date().toISOString()} />;
}
