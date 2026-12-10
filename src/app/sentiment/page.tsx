import type { Metadata } from "next";
import { Suspense } from "react";
import { io } from "next/cache";
import { requirePremium } from "@/lib/auth";
import { communityOutlook, myfxbookConfigured } from "@/lib/myfxbook";
import { SentimentView } from "@/components/sentiment-view";
import { MarketTabs } from "@/components/market-tabs";
import "@/components/dashboard/dashboard.css";

export const metadata: Metadata = { title: "Retail sentiment · PipLedger" };

export default function SentimentPage() {
  return (
    <main className="pl-dash pl-page pl-wide">
      <header className="pl-dash-head">
        <div>
          <div className="pl-eyebrow">PipLedger · Markets · Premium</div>
          <h1>Retail sentiment</h1>
          <p className="pl-dash-date">Are retail traders mostly buying or selling? Most of them lose, so a crowded side is a contrarian clue.</p>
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
  if (!myfxbookConfigured()) {
    return (
      <div className="pl-card pl-fw-setup">
        <div className="pl-card-head"><div className="pl-card-title">Connect Myfxbook</div></div>
        <p>Retail positioning comes from the Myfxbook Community Outlook API. Add <code>MYFXBOOK_EMAIL</code> and <code>MYFXBOOK_PASSWORD</code> (a Myfxbook account) in your hosting settings to switch this page on.</p>
      </div>
    );
  }
  try {
    const { rows, fetchedAt } = await communityOutlook();
    return <SentimentView rows={rows} favorites={user.favoriteCurrencies} fetchedAt={fetchedAt} />;
  } catch (e) {
    console.error(e);
    return <div className="pl-tip is-warn">Retail sentiment is unavailable right now. Check the Myfxbook login in your settings, then try again.</div>;
  }
}
