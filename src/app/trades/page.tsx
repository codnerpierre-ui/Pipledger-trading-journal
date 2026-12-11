import { EXIT_LABELS, EXIT_SHORT, isExitReason, type ExitReason } from "@/lib/exit-reason";
import type { Metadata } from "next";
import { T } from "@/components/prefs";
import Link from "next/link";
import { Suspense } from "react";
import { db } from "@/lib/db";
import { requireUser } from "@/lib/auth";
import { nextSortHref, orderBy, parseSort, type SortKey } from "@/lib/trade-sort";
import { LocalDate } from "./local-date";
import { reasonLabel } from "@/lib/discipline-form";
import { ScreenshotStrip } from "@/components/screenshot-field";

export const metadata: Metadata = { title: "Trades · PipLedger" };

export default function TradesPage({ searchParams }: PageProps<"/trades">) {
  return (
    <main className="mx-auto w-full max-w-6xl px-6 py-12">
      <div className="mb-8 flex items-center justify-between gap-4">
        <div>
          <Link href="/" className="text-sm text-zinc-500 hover:underline"><T>{"PipLedger"}</T></Link>
          <h1 className="text-2xl font-semibold tracking-tight"><T>Trades</T></h1>
        </div>
        <div className="flex items-center gap-4">
        <Link href="/stats" className="text-sm text-zinc-600 hover:underline dark:text-zinc-400"><T>{"Stats"}</T></Link>
        <Link href="/trades/import" className="rounded-md border border-zinc-300 px-4 py-2 text-sm font-medium hover:bg-zinc-50 dark:border-zinc-700 dark:hover:bg-zinc-900">
          <T>{"Import MT4/MT5"}</T>
        </Link>
        <Link href="/trades/new" className="rounded-md bg-emerald-600 px-4 py-2 text-sm font-medium text-white hover:bg-emerald-700">
          <T>{"Log a trade"}</T>
        </Link>
        </div>
      </div>
      <Suspense fallback={<p className="text-sm text-zinc-500"><T>{"Loading trades…"}</T></p>}>
        <TradeTable searchParams={searchParams} />
      </Suspense>
    </main>
  );
}

const COLUMNS: { key: SortKey | null; label: string; align?: "right" }[] = [
  { key: "openedAt", label: "Opened" },
  { key: "pair", label: "Pair" },
  { key: "direction", label: "Side" },
  { key: "lotSize", label: "Lots", align: "right" },
  { key: "entryPrice", label: "Entry", align: "right" },
  { key: null, label: "SL / TP", align: "right" },
  { key: "exitPrice", label: "Exit", align: "right" },
  { key: "pnlPips", label: "Pips", align: "right" },
  { key: "pnl", label: "P&L ($)", align: "right" },
  { key: null, label: "Rules" },
  { key: null, label: "Tags" },
  { key: null, label: "Charts" },
];

async function TradeTable({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const user = await requireUser("/trades");
  const current = parseSort(await searchParams);
  const trades = await db.trade.findMany({
    where: { userId: user.id },
    orderBy: orderBy(current.sort, current.dir),
    include: { screenshots: { select: { id: true, caption: true, stage: true }, orderBy: [{ position: "asc" }, { createdAt: "asc" }] } },
  });

  if (trades.length === 0) {
    return (
      <div className="rounded-lg border border-dashed border-zinc-300 p-10 text-center text-sm text-zinc-500 dark:border-zinc-700">
        <T>{"No trades yet."}</T>{" "}<Link href="/trades/new" className="text-emerald-700 hover:underline dark:text-emerald-400"><T>{"Log your first trade"}</T></Link>{" "}<T>{"or"}</T>{" "}<Link href="/trades/import" className="text-emerald-700 hover:underline dark:text-emerald-400"><T>{"import them from MT4/MT5"}</T></Link>.
      </div>
    );
  }

  const fmt = (n: number | null, dp?: number) =>
    n == null ? "—" : dp == null ? String(n) : n.toLocaleString("en-US", { minimumFractionDigits: dp, maximumFractionDigits: dp });
  const tone = (n: number | null) => (n == null ? "text-zinc-400" : n > 0 ? "text-emerald-600" : n < 0 ? "text-red-600" : "");

  return (
    <div className="relative overflow-x-auto rounded-lg border border-zinc-200 dark:border-zinc-800">
      <table className="w-full text-sm">
        <thead className="bg-zinc-50 text-left text-xs uppercase tracking-wide text-zinc-500 dark:bg-zinc-900">
          <tr>
            {COLUMNS.map((c) => {
              const active = c.key === current.sort;
              return (
                <th key={c.label} scope="col" aria-sort={active ? (current.dir === "asc" ? "ascending" : "descending") : undefined}
                  className={`px-3 py-2 font-medium ${c.align === "right" ? "text-right" : ""}`}>
                  {c.key ? (
                    <Link href={nextSortHref(current, c.key)} className={`hover:text-zinc-900 dark:hover:text-zinc-100 ${active ? "text-zinc-900 dark:text-zinc-100" : ""}`}>
                      <T>{c.label}</T>{active ? (current.dir === "asc" ? " ▲" : " ▼") : ""}
                    </Link>
                  ) : <T>{c.label}</T>}
                </th>
              );
            })}
            <th className="px-3 py-2"><span className="sr-only"><T>{"Edit"}</T></span></th>
          </tr>
        </thead>
        <tbody className="divide-y divide-zinc-100 dark:divide-zinc-800">
          {trades.map((t) => (
            <tr key={t.id} className="hover:bg-zinc-50 dark:hover:bg-zinc-900/50">
              <td className="whitespace-nowrap px-3 py-2"><LocalDate iso={t.openedAt.toISOString()} /></td>
              <td className="px-3 py-2 font-medium">{t.pair}</td>
              <td className={`px-3 py-2 ${t.direction === "LONG" ? "text-emerald-700 dark:text-emerald-400" : "text-red-700 dark:text-red-400"}`}>
                {t.direction === "LONG" ? <T>{"Long"}</T> : <T>{"Short"}</T>}
              </td>
              <td className="px-3 py-2 text-right tabular-nums">{fmt(t.lotSize)}</td>
              <td className="px-3 py-2 text-right tabular-nums">{fmt(t.entryPrice)}</td>
              <td className="whitespace-nowrap px-3 py-2 text-right tabular-nums text-zinc-500">{fmt(t.stopLoss)} / {fmt(t.takeProfit)}</td>
              <td className="px-3 py-2 text-right tabular-nums">
                {t.status === "OPEN" ? <span className="rounded bg-sky-100 px-1.5 py-0.5 text-xs text-sky-800 dark:bg-sky-950 dark:text-sky-300"><T>{"Open"}</T></span> : (
                  <span className="inline-flex items-center justify-end gap-1.5">
                    {isExitReason(t.exitReason) && <ExitBadge reason={t.exitReason} />}
                    {fmt(t.exitPrice)}
                  </span>
                )}
              </td>
              <td className={`px-3 py-2 text-right tabular-nums ${tone(t.pnlPips)}`}>{fmt(t.pnlPips, 1)}</td>
              <td className={`px-3 py-2 text-right tabular-nums font-medium ${tone(t.pnl)}`}>{fmt(t.pnl, 2)}</td>
              <td className="px-3 py-2 text-xs">
                {t.followedPlan === true && <span className="text-emerald-700 dark:text-emerald-400"><T>{"Followed"}</T></span>}
                {t.followedPlan === false && (
                  <span className="text-red-700 dark:text-red-400" title={t.ruleBreaks.map(reasonLabel).join(", ") || undefined}><T>{"Broken"}</T></span>
                )}
                {t.followedPlan == null && <span className="text-zinc-400">—</span>}
              </td>
              <td className="px-3 py-2">
                <div className="flex flex-wrap gap-1">
                  {t.tags.map((tag) => (
                    <span key={tag} className="rounded bg-zinc-100 px-1.5 py-0.5 text-xs text-zinc-700 dark:bg-zinc-800 dark:text-zinc-300">{<T>{tag}</T>}</span>
                  ))}
                </div>
              </td>
              <td className="px-3 py-2">
                {t.screenshots.length > 0 ? <ScreenshotStrip shots={t.screenshots} /> : <span className="text-xs text-zinc-400">—</span>}
              </td>
              <td className="px-3 py-2 text-right">
                <span className="inline-flex items-center gap-3 whitespace-nowrap">
                  <Link href={`/chart?trade=${t.id}`} className="text-zinc-600 hover:underline dark:text-zinc-400"><T>{"Chart"}</T></Link>
                  <Link href={`/trades/${t.id}/edit`} className="text-emerald-700 hover:underline dark:text-emerald-400"><T>{"Edit"}</T></Link>
                </span>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

const EXIT_BADGE: Record<ExitReason, string> = {
  TP: "bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300",
  SL: "bg-red-100 text-red-800 dark:bg-red-950 dark:text-red-300",
  BE: "bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-300",
  MANUAL: "bg-violet-100 text-violet-800 dark:bg-violet-950 dark:text-violet-300",
};

function ExitBadge({ reason }: { reason: ExitReason }) {
  return <span title={EXIT_LABELS[reason]} className={`rounded px-1.5 py-0.5 text-[11px] font-semibold ${EXIT_BADGE[reason]}`}>{EXIT_SHORT[reason]}</span>;
}
