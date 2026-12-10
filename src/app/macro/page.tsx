import type { Metadata } from "next";
import { T } from "@/components/prefs";
import { Suspense } from "react";
import { io } from "next/cache";
import { requirePremium } from "@/lib/auth";
import { MacroView } from "@/components/macro-view";
import { MarketTabs } from "@/components/market-tabs";
import "@/components/dashboard/dashboard.css";

export const metadata: Metadata = { title: "Macro · PipLedger" };

export default function MacroPage() {
  return (
    <main className="pl-dash pl-page pl-wide">
      <header className="pl-dash-head">
        <div>
          <div className="pl-eyebrow"><T>{"PipLedger · Fundamentals · Premium"}</T></div>
          <h1><T>Macro by currency</T></h1>
          <p className="pl-dash-date"><T>Rates, inflation, jobs and growth for each major currency, with the next releases to watch.</T></p>
        </div>
      </header>
      <MarketTabs active="/macro" />
      <Suspense fallback={<div className="pl-card pl-shimmer" style={{ height: 420 }} />}>
        <MacroContent />
      </Suspense>
    </main>
  );
}

async function MacroContent() {
  await io();
  const user = await requirePremium("/macro");
  return <MacroView favorites={user.favoriteCurrencies} />;
}
