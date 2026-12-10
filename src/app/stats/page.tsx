import type { Metadata } from "next";
import { T } from "@/components/prefs";
import Link from "next/link";
import { Suspense } from "react";
import { io } from "next/cache";
import { db } from "@/lib/db";
import { requireUser } from "@/lib/auth";
import { checklistBreakdown, disciplineBreakdown, equityCurve, isClosed, summarize, type Summary } from "@/lib/stats";
import { DisciplineTagger } from "@/components/discipline-tagger";
import { reasonLabel } from "@/lib/discipline-form";
import { EquityCurveChart } from "@/components/equity-curve-chart";
import { EXIT_LABELS, exitBreakdown, type ExitReason } from "@/lib/exit-reason";

export const metadata: Metadata = { title: "Stats · PipLedger" };

export default function StatsPage() {
  return (
    <main className="mx-auto flex w-full max-w-4xl flex-1 flex-col gap-8 px-6 py-12">
      <header className="flex items-baseline justify-between">
        <h1 className="text-3xl font-semibold tracking-tight"><T>Stats</T></h1>
        <Link href="/" className="text-sm text-zinc-500 hover:underline">
          <T>{"Back to journal"}</T>
        </Link>
      </header>
      <Suspense fallback={<p className="text-sm text-zinc-500"><T>{"Crunching numbers…"}</T></p>}>
        <StatsContent />
      </Suspense>
    </main>
  );
}

const pct = (v: number | null) => (v == null ? "–" : `${(v * 100).toFixed(0)}%`);
const r = (v: number | null) => (v == null ? "–" : `${v >= 0 ? "+" : ""}${v.toFixed(2)}R`);
const money = (v: number | null) =>
  v == null
    ? "–"
    : v.toLocaleString(undefined, { style: "currency", currency: "USD", maximumFractionDigits: 2 });
const ratio = (v: number | null) => (v == null ? "–" : v.toFixed(2));

async function StatsContent() {
  await io();
  const user = await requireUser("/stats");
  const trades = await db.trade.findMany({ where: { userId: user.id }, orderBy: { closedAt: "asc" } });
  const summary = summarize(trades);
  const curve = equityCurve(trades);
  const discipline = disciplineBreakdown(trades);
  const checklist = checklistBreakdown(trades);
  const exits = exitBreakdown(trades);
  const untagged = trades
    .filter((t) => isClosed(t) && t.followedPlan == null)
    .reverse()
    .slice(0, 10);

  return (
    <>
      <section className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <Tile label="Win rate" value={pct(summary.winRate)} hint={`${summary.wins}W · ${summary.losses}L · ${summary.breakevens}BE`} />
        <Tile label="Expectancy" value={r(summary.expectancyR)} hint={`${money(summary.expectancyUsd)} per trade`} />
        <Tile label="Average R" value={r(summary.avgR)} hint={`${summary.tradesWithR} of ${summary.closedTrades} trades have a stop`} />
        <Tile label="Net P&L" value={money(summary.netPnl)} hint={`${summary.closedTrades} closed trades`} />
        <Tile label="Profit factor" value={ratio(summary.profitFactor)} />
        <Tile label="Average win" value={money(summary.avgWin)} />
        <Tile label="Average loss" value={money(summary.avgLoss)} />
        <Tile label="Max drawdown" value={money(curve.maxDrawdown ? -curve.maxDrawdown : 0)} />
      </section>

      <section className="flex flex-col gap-3">
        <h2 className="text-lg font-medium"><T>{"Equity curve"}</T></h2>
        <EquityCurveChart points={curve.points} />
      </section>

      {exits.total > 0 && (
        <section className="flex flex-col gap-3">
          <h2 className="text-lg font-medium"><T>How your trades closed</T></h2>
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            {exits.rows.map((row) => (
              <div key={row.reason} className="rounded-lg border border-zinc-200 p-4 dark:border-zinc-800">
                <div className={`text-xs font-semibold uppercase tracking-wide ${EXIT_TONE[row.reason]}`}><T>{EXIT_LABELS[row.reason]}</T></div>
                <div className="mt-1 text-2xl font-semibold tabular-nums">{pct(row.share)}</div>
                <div className="mt-1 text-xs text-zinc-500">{row.count} · <span className={row.netPnl < 0 ? "text-red-600" : row.netPnl > 0 ? "text-green-600" : ""}>{money(row.netPnl)}</span></div>
                <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-zinc-100 dark:bg-zinc-800">
                  <div className={`h-full rounded-full ${EXIT_BAR[row.reason]}`} style={{ width: `${row.share * 100}%` }} />
                </div>
              </div>
            ))}
          </div>
        </section>
      )}

      <section className="flex flex-col gap-3">
        <h2 className="text-lg font-medium"><T>{"Discipline"}</T></h2>
        {discipline.tagged === 0 ? (
          <p className="text-sm text-zinc-500">
            <T>{"Tag closed trades as rules followed or broken to see how discipline affects your results."}</T>
          </p>
        ) : (
          <>
            <p className="text-sm text-zinc-600 dark:text-zinc-400">
              <T>{"You followed your rules on"}</T>{" "}<strong>{pct(discipline.adherenceRate)}</strong> <T>{"of tagged trades ("}</T>{discipline.followed} <T>{"of"}</T>{" "}{discipline.tagged}<T>{"). Broken-rule trades netted"}</T>{" "}
              <strong className={discipline.costOfBrokenRules < 0 ? "text-red-600" : "text-green-600"}>
                {money(discipline.costOfBrokenRules)}
              </strong>
              .
            </p>
            <div className="relative overflow-x-auto">
              <table className="w-full text-sm">
                <TableHead />
                <tbody>
                  <Row label="Rules followed" s={discipline.followedSummary} />
                  <Row label="Rules broken" s={discipline.brokenSummary} />
                </tbody>
              </table>
            </div>
            {discipline.topRuleBreaks.length > 0 && (
              <div className="flex flex-col gap-1">
                <h3 className="text-sm font-medium"><T>{"Rules you break most"}</T></h3>
                <ul className="flex flex-wrap gap-2">
                  {discipline.topRuleBreaks.map((b) => (
                    <li key={b.reason} className="rounded-full border border-zinc-200 px-3 py-1 text-xs dark:border-zinc-800">
                      {reasonLabel(b.reason)} × {b.count}
                      <span className={`ml-1 tabular-nums ${b.netPnl < 0 ? "text-red-600" : "text-zinc-500"}`}>
                        ({money(b.netPnl)})
                      </span>
                    </li>
                  ))}
                </ul>
              </div>
            )}
            {discipline.untagged > 0 && (
              <p className="text-xs text-zinc-500">{discipline.untagged} <T>{"trades are not tagged yet."}</T></p>
            )}
          </>
        )}
      </section>

      {checklist.recorded > 0 && (
        <section className="flex flex-col gap-3">
          <h2 className="text-lg font-medium"><T>{"Pre-trade checklist"}</T></h2>
          <p className="text-sm text-zinc-600 dark:text-zinc-400">
            <T>{"Every required check was ticked on"}</T>{" "}<strong>{pct(checklist.passRate)}</strong> <T>{"of trades with a checklist ("}</T>{checklist.passed} <T>{"of"}</T>{" "}{checklist.recorded}).
          </p>
          <div className="relative overflow-x-auto">
            <table className="w-full text-sm">
              <TableHead />
              <tbody>
                <Row label="All required checks" s={checklist.passedSummary} />
                <Row label="Skipped a check" s={checklist.skippedSummary} />
              </tbody>
            </table>
          </div>
        </section>
      )}

      {untagged.length > 0 && (
        <section className="flex flex-col gap-3">
          <h2 className="text-lg font-medium"><T>{"Tag recent trades"}</T></h2>
          <ul className="flex flex-col divide-y divide-zinc-200 dark:divide-zinc-800">
            {untagged.map((t) => (
              <li key={t.id} className="flex flex-col gap-2 py-3 sm:flex-row sm:items-start sm:justify-between">
                <div className="text-sm">
                  <span className="font-medium">{t.pair}</span>{" "}
                  <span className="text-zinc-500">{t.direction === "LONG" ? <T>{"Long"}</T> : <T>{"Short"}</T>}</span>
                  <span className={`ml-2 tabular-nums ${(t.pnl ?? 0) < 0 ? "text-red-600" : "text-green-600"}`}>
                    {money(t.pnl ?? null)}
                  </span>
                  <div className="text-xs text-zinc-500">{t.closedAt?.toLocaleDateString()}</div>
                </div>
                <DisciplineTagger tradeId={t.id} followedPlan={t.followedPlan} ruleBreaks={t.ruleBreaks} />
              </li>
            ))}
          </ul>
        </section>
      )}
    </>
  );
}

const EXIT_TONE: Record<ExitReason, string> = { TP: "text-emerald-600", SL: "text-red-600", BE: "text-amber-600", MANUAL: "text-violet-600" };
const EXIT_BAR: Record<ExitReason, string> = { TP: "bg-emerald-500", SL: "bg-red-500", BE: "bg-amber-500", MANUAL: "bg-violet-500" };

function TableHead() {
  return (
    <thead className="text-left text-zinc-500">
      <tr>
        <th className="py-2 font-normal" />
        <th className="py-2 font-normal"><T>{"Trades"}</T></th>
        <th className="py-2 font-normal"><T>{"Win rate"}</T></th>
        <th className="py-2 font-normal"><T>{"Expectancy"}</T></th>
        <th className="py-2 font-normal"><T>{"Net P&L"}</T></th>
      </tr>
    </thead>
  );
}

function Tile({ label, value, hint }: { label: string; value: string; hint?: string }) {
  return (
    <div className="rounded-lg border border-zinc-200 p-4 dark:border-zinc-800">
      <div className="text-xs uppercase tracking-wide text-zinc-500">{<T>{label}</T>}</div>
      <div className="mt-1 text-2xl font-semibold tabular-nums">{value}</div>
      {hint && <div className="mt-1 text-xs text-zinc-500">{<T>{hint}</T>}</div>}
    </div>
  );
}

function Row({ label, s }: { label: string; s: Summary }) {
  return (
    <tr className="border-t border-zinc-200 dark:border-zinc-800">
      <td className="py-2">{<T>{label}</T>}</td>
      <td className="py-2 tabular-nums">{s.closedTrades}</td>
      <td className="py-2 tabular-nums">{pct(s.winRate)}</td>
      <td className="py-2 tabular-nums">{r(s.expectancyR)}</td>
      <td className="py-2 tabular-nums">{money(s.netPnl)}</td>
    </tr>
  );
}
