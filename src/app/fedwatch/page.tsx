import type { Metadata } from "next";
import { Suspense } from "react";
import { io } from "next/cache";
import { requirePremium } from "@/lib/auth";
import { fedwatchConfigured, fedwatchData } from "@/lib/fedwatch";
import { FedWatchView } from "@/components/fedwatch-view";
import { MarketTabs } from "@/components/market-tabs";
import "@/components/dashboard/dashboard.css";

export const metadata: Metadata = { title: "Fed watch · PipLedger" };

export default function FedWatchPage() {
  return (
    <main className="pl-dash pl-page pl-wide">
      <header className="pl-dash-head">
        <div>
          <div className="pl-eyebrow">PipLedger · Fundamentals · Premium</div>
          <h1>Fed rate probabilities</h1>
          <p className="pl-dash-date">What the market expects the Federal Reserve to do at each FOMC meeting.</p>
        </div>
      </header>
      <MarketTabs active="/fedwatch" />
      <Suspense fallback={<div className="pl-card pl-shimmer" style={{ height: 320 }} />}>
        <FedWatchContent />
      </Suspense>
    </main>
  );
}

async function FedWatchContent() {
  await io();
  await requirePremium("/fedwatch");
  if (!fedwatchConfigured()) {
    return (
      <div className="pl-card pl-fw-setup">
        <div className="pl-card-head"><div className="pl-card-title">Connect CME FedWatch</div></div>
        <p>Rate probabilities come from the CME FedWatch API. Add <code>CME_API_ID</code> and <code>CME_API_SECRET</code> in your hosting settings to switch this page on.</p>
        <a className="pl-btn" href="https://www.cmegroup.com/markets/interest-rates/cme-fedwatch-tool.html" target="_blank" rel="noopener noreferrer">Open the CME FedWatch Tool</a>
      </div>
    );
  }
  try {
    const data = await fedwatchData();
    return <FedWatchView data={data} now={new Date().toISOString()} />;
  } catch (e) {
    console.error(e);
    return <div className="pl-tip is-warn">CME FedWatch data is unavailable right now. Check the CME API keys and subscription, then try again.</div>;
  }
}
