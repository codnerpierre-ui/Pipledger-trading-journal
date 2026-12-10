import type { Metadata } from "next";
import { Suspense } from "react";
import { T } from "@/components/prefs";
import { db } from "@/lib/db";
import { requireUser } from "@/lib/auth";
import type { ReviewTrade } from "@/lib/review";
import { ReviewView } from "@/components/review-view";
import "@/components/dashboard/dashboard.css";

export const metadata: Metadata = { title: "Daily plan & review · PipLedger" };

export default function ReviewPage() {
  return (
    <main className="pl-dash pl-page">
      <Suspense fallback={<div className="pl-shimmer" style={{ height: 520, borderRadius: 16 }} />}>
        <Loader />
      </Suspense>
    </main>
  );
}

async function Loader() {
  const user = await requireUser("/review");
  // About a year of trades: enough for any day or week you'd page back to.
  const since = new Date(Date.now() - 400 * 86400_000);
  const rows = await db.trade.findMany({
    where: { userId: user.id, OR: [{ openedAt: { gte: since } }, { closedAt: { gte: since } }] },
    orderBy: { openedAt: "asc" },
    select: { id: true, pair: true, direction: true, status: true, entryPrice: true, exitPrice: true, stopLoss: true, pnl: true, initialRisk: true, openedAt: true, closedAt: true, followedPlan: true, ruleBreaks: true, setup: true, emotion: true },
  });
  const trades: ReviewTrade[] = rows.map((t) => ({ ...t, openedAt: t.openedAt.toISOString(), closedAt: t.closedAt?.toISOString() ?? null }));
  return (
    <>
      <header className="pl-dash-head">
        <div>
          <div className="pl-eyebrow"><T>{"PipLedger · Journal"}</T></div>
          <h1><T>Daily plan & review</T></h1>
          <p className="pl-dash-date"><T>Plan the day before the open, review it after the close, and look back on the week.</T></p>
        </div>
      </header>
      <ReviewView trades={trades} />
    </>
  );
}
