import type { Metadata } from "next";
import { Suspense } from "react";
import { T } from "@/components/prefs";
import { db } from "@/lib/db";
import { requireUser } from "@/lib/auth";
import { ALERT_SELECT, DEFAULT_WATCHLIST, cleanWatchlist } from "@/lib/alerts";
import { WatchlistView, type AlertRow } from "@/components/watchlist-view";
import "@/components/dashboard/dashboard.css";

export const metadata: Metadata = { title: "Watchlist & alerts · PipLedger" };

export default function WatchlistPage() {
  return (
    <main className="pl-dash pl-page">
      <header className="pl-dash-head">
        <div>
          <div className="pl-eyebrow"><T>{"PipLedger · Watchlist"}</T></div>
          <h1><T>Watchlist & alerts</T></h1>
          <p className="pl-dash-date"><T>Live prices for the markets you follow, and a notification when price reaches your level.</T></p>
        </div>
      </header>
      <Suspense fallback={<div className="pl-shimmer" style={{ height: 420, borderRadius: 16 }} />}>
        <Loader />
      </Suspense>
    </main>
  );
}

const iso = (d: Date | null) => d?.toISOString() ?? null;

async function Loader() {
  const user = await requireUser("/watchlist");
  const [waiting, fired] = await Promise.all([
    db.priceAlert.findMany({ where: { userId: user.id, triggeredAt: null }, orderBy: { createdAt: "desc" }, select: ALERT_SELECT }),
    db.priceAlert.findMany({ where: { userId: user.id, triggeredAt: { not: null } }, orderBy: { triggeredAt: "desc" }, take: 20, select: ALERT_SELECT }),
  ]);
  const row = (a: (typeof waiting)[number]): AlertRow => ({ ...a, createdAt: a.createdAt.toISOString(), triggeredAt: iso(a.triggeredAt), seenAt: iso(a.seenAt) });
  const symbols = cleanWatchlist(user.watchlist ?? []) ?? [];
  return <WatchlistView initialSymbols={symbols.length ? symbols : DEFAULT_WATCHLIST} initialWaiting={waiting.map(row)} initialFired={fired.map(row)} />;
}
