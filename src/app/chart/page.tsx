import { DEFAULT_WATCHLIST, cleanWatchlist } from "@/lib/alerts";
import { loadWatchlists } from "@/lib/watchlists";
import type { Metadata } from "next";
import { Suspense } from "react";
import { T } from "@/components/prefs";
import { db } from "@/lib/db";
import { requireUser } from "@/lib/auth";
import { isPremium } from "@/lib/plan";
import { cleanDrawings } from "@/lib/drawings";
import { isTimeframe } from "@/lib/backtest";
import { chartInstrument, pickTimeframe, type JournalTradeLite } from "@/lib/live-chart";
import { LiveChartView } from "@/components/live-chart-view";
import "@/components/dashboard/dashboard.css";

export const metadata: Metadata = { title: "Live chart · PipLedger" };

export default function ChartPage({ searchParams }: PageProps<"/chart">) {
  return (
    <main className="pl-dash pl-page pl-live-page">
      <Suspense fallback={<div className="pl-shimmer" style={{ height: 520, borderRadius: 16 }} />}>
        <ChartLoader searchParams={searchParams} />
      </Suspense>
      <p className="pl-live-foot"><T>{"Prices from Yahoo Finance; they can differ slightly from your broker's feed."}</T></p>
    </main>
  );
}

const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v);

async function ChartLoader({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const user = await requireUser("/chart");
  const sp = await searchParams;
  const rows = await db.trade.findMany({
    where: { userId: user.id },
    orderBy: { openedAt: "desc" },
    take: 500,
    select: { id: true, pair: true, direction: true, status: true, entryPrice: true, exitPrice: true, stopLoss: true, takeProfit: true, openedAt: true, closedAt: true, pnl: true },
  });
  const trades: JournalTradeLite[] = rows.map((t) => ({ ...t, openedAt: t.openedAt.toISOString(), closedAt: t.closedAt?.toISOString() ?? null }));

  // ?trade=<id> opens that trade's market on a timeframe that suits it.
  const focus = trades.find((t) => t.id === one(sp.trade)) ?? null;
  const asked = chartInstrument(one(sp.symbol) ?? "");
  const usual = trades.map((t) => chartInstrument(t.pair)).find(Boolean);
  const inst = (focus && chartInstrument(focus.pair)) || asked || usual || chartInstrument("EURUSD")!;
  const nowSec = Math.floor(Date.now() / 1000);
  const tfParam = one(sp.tf);
  const tf = isTimeframe(tfParam) ? tfParam
    : focus ? pickTimeframe(Date.parse(focus.openedAt) / 1000, focus.closedAt ? Date.parse(focus.closedAt) / 1000 : null, nowSec)
    : "H1";

  const saved = await db.chartDrawing.findUnique({ where: { userId_symbol: { userId: user.id, symbol: inst.id } }, select: { drawings: true } });
  const watchlists = loadWatchlists(user.watchlists, cleanWatchlist(user.watchlist ?? []) ?? [], DEFAULT_WATCHLIST);
  return <LiveChartView trades={trades} initialSymbol={inst.id} initialTf={tf} focusId={focus?.id ?? null} initialDrawings={cleanDrawings(saved?.drawings ?? []) ?? []} premium={isPremium(user)} watchlists={watchlists} />;
}
