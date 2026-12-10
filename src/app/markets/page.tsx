import type { Metadata } from "next";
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
          <div className="pl-eyebrow">PipLedger · Fundamentals · Premium</div>
          <h1>Currency strength & correlation</h1>
          <p className="pl-dash-date">Which currencies are leading, which are lagging, and which pairs move together.</p>
        </div>
      </header>
      <MarketTabs active="/markets" />
      <Suspense fallback={<p className="pl-dash-date">Loading…</p>}>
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
