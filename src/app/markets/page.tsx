import type { Metadata } from "next";
import { T } from "@/components/prefs";
import { Suspense } from "react";
import { io } from "next/cache";
import { requirePremium } from "@/lib/auth";
import { MarketTools } from "@/components/markets";
import { MarketTabs } from "@/components/market-tabs";
import "@/components/dashboard/dashboard.css";

export const metadata: Metadata = { title: "Markets · PipLedger" };

export default function MarketsPage() {
  return (
    <main className="pl-dash pl-page pl-wide">
      <header className="pl-dash-head">
        <div>
          <div className="pl-eyebrow"><T>{"PipLedger · Fundamentals · Premium"}</T></div>
          <h1><T>Currency strength & correlation</T></h1>
          <p className="pl-dash-date"><T>Which currencies are leading, which are lagging, and which pairs move together.</T></p>
        </div>
      </header>
      <MarketTabs active="/markets" />
      <Suspense fallback={<p className="pl-dash-date"><T>Loading…</T></p>}>
        <MarketsContent />
      </Suspense>
    </main>
  );
}

async function MarketsContent() {
  await io();
  const user = await requirePremium("/markets");
  return <MarketTools favorites={user.favoriteCurrencies} />;
}
