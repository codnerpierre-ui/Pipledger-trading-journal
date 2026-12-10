import type { Metadata } from "next";
import { T } from "@/components/prefs";
import { Suspense } from "react";
import { io } from "next/cache";
import { requirePremium } from "@/lib/auth";
import { fedwatchConfigured, fedwatchData } from "@/lib/fedwatch";
import { freeFedwatchData } from "@/lib/fedwatch-futures";
import { FedWatchView } from "@/components/fedwatch-view";
import { MarketTabs } from "@/components/market-tabs";
import "@/components/dashboard/dashboard.css";

export const metadata: Metadata = { title: "Fed watch · PipLedger" };

export default function FedWatchPage() {
  return (
    <main className="pl-dash pl-page pl-wide">
      <header className="pl-dash-head">
        <div>
          <div className="pl-eyebrow"><T>{"PipLedger · Fundamentals · Premium"}</T></div>
          <h1><T>Fed rate probabilities</T></h1>
          <p className="pl-dash-date"><T>What the market expects the Federal Reserve to do at each FOMC meeting.</T></p>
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
  // CME's API when keys are set, otherwise our own calculation from free futures prices.
  if (fedwatchConfigured()) {
    try {
      const data = await fedwatchData();
      return <FedWatchView data={{ ...data, source: "cme" }} now={new Date().toISOString()} />;
    } catch (e) {
      console.error("CME FedWatch failed, using futures", e);
    }
  }
  try {
    const data = await freeFedwatchData();
    return <FedWatchView data={{ ...data, source: "futures" }} now={new Date().toISOString()} />;
  } catch (e) {
    console.error(e);
    return (
      <div className="pl-card pl-fw-setup">
        <div className="pl-card-head"><div className="pl-card-title"><T>{"Rate probabilities are unavailable right now"}</T></div></div>
        <p><T>{"The fed funds futures prices couldn't be loaded. Try again in a few minutes, or check these free tools:"}</T></p>
        <div className="pl-chips">
          <a className="pl-btn" href="https://www.cmegroup.com/markets/interest-rates/cme-fedwatch-tool.html" target="_blank" rel="noopener noreferrer"><T>{"CME FedWatch"}</T></a>
          <a className="pl-btn" href="https://rateprobability.com/fed" target="_blank" rel="noopener noreferrer"><T>{"RateProbability"}</T></a>
        </div>
      </div>
    );
  }
}
