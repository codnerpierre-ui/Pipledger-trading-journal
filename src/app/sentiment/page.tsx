import type { Metadata } from "next";
import { T } from "@/components/prefs";
import { Suspense, type ReactNode } from "react";
import { io } from "next/cache";
import { requirePremium } from "@/lib/auth";
import { communityOutlook, myfxbookConfigured } from "@/lib/myfxbook";
import { SentimentView } from "@/components/sentiment-view";
import { DukascopySentiment } from "@/components/dukascopy-sentiment";
import { CotSentiment } from "@/components/cot-sentiment";
import { MarketTabs } from "@/components/market-tabs";
import "@/components/dashboard/dashboard.css";

export const metadata: Metadata = { title: "Retail sentiment · PipLedger" };

export default function SentimentPage() {
  return (
    <main className="pl-dash pl-page pl-wide">
      <header className="pl-dash-head">
        <div>
          <div className="pl-eyebrow"><T>{"PipLedger · Markets · Premium"}</T></div>
          <h1><T>Retail sentiment</T></h1>
          <p className="pl-dash-date"><T>Are retail traders mostly buying or selling? Most of them lose, so a crowded side is a contrarian clue.</T></p>
        </div>
      </header>
      <MarketTabs active="/sentiment" />
      <Suspense fallback={<div className="pl-card pl-shimmer" style={{ height: 420 }} />}>
        <SentimentContent />
      </Suspense>
    </main>
  );
}

async function SentimentContent() {
  await io();
  const user = await requirePremium("/sentiment");
  // CFTC positioning (free, official) is the main view. Myfxbook shows underneath only if its login is set.
  let myfxbook: ReactNode = null;
  if (myfxbookConfigured()) {
    try {
      const { rows, fetchedAt } = await communityOutlook();
      myfxbook = <SentimentView rows={rows} favorites={user.favoriteCurrencies} fetchedAt={fetchedAt} />;
    } catch (e) {
      console.error(e);
    }
  }
  return (
    <div className="pl-stack">
      <CotSentiment favorites={user.favoriteCurrencies} />
      <DukascopySentiment />
      {myfxbook}
    </div>
  );
}
