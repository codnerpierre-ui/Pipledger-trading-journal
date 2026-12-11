import type { Metadata } from "next";
import { T } from "@/components/prefs";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { db } from "@/lib/db";
import { requireUser } from "@/lib/auth";
import { updateTrade } from "../../actions";
import { DeleteTradeButton } from "../../delete-button";
import { DisciplineTagger } from "@/components/discipline-tagger";
import type { ChecklistAnswers } from "@/lib/checklist";
import { isCaption } from "@/lib/screenshots";
import { isExitReason } from "@/lib/exit-reason";
import { TradeForm, type TradeFormValues } from "../../trade-form";

export const metadata: Metadata = { title: "Edit trade · PipLedger" };

export default function EditTradePage({ params }: PageProps<"/trades/[id]/edit">) {
  return (
    <main className="mx-auto w-full max-w-3xl px-6 py-12">
      <h1 className="mb-8 text-2xl font-semibold tracking-tight"><T>Edit trade</T></h1>
      <Suspense fallback={<p className="text-sm text-zinc-500"><T>{"Loading…"}</T></p>}>
        <EditTrade params={params} />
      </Suspense>
    </main>
  );
}

async function EditTrade({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const user = await requireUser(`/trades/${id}/edit`);
  const [t, accounts] = await Promise.all([
    db.trade.findFirst({
      where: { id, userId: user.id },
      include: { screenshots: { select: { id: true, caption: true, stage: true, width: true, height: true }, orderBy: [{ position: "asc" }, { createdAt: "asc" }] } },
    }),
    db.account.findMany({ where: { userId: user.id }, select: { name: true }, orderBy: { name: "asc" } }),
  ]);
  if (!t) notFound();

  const str = (n: number | null) => (n == null ? "" : String(n));
  const pipsOnlyPnl = t.pnl == null ? "" : String(t.pnl + t.fees);
  const initial: TradeFormValues = {
    pair: t.pair,
    direction: t.direction,
    entryPrice: str(t.entryPrice),
    exitPrice: str(t.exitPrice),
    exitReason: isExitReason(t.exitReason) ? t.exitReason : "",
    stopLoss: str(t.stopLoss),
    takeProfit: str(t.takeProfit),
    lotSize: str(t.lotSize),
    openedAt: t.openedAt.toISOString(),
    closedAt: t.closedAt?.toISOString() ?? null,
    fees: t.fees ? String(t.fees) : "",
    // Only prefill the override when we couldn't have calculated it ourselves.
    pnl: isUsdPair(t.pair) ? "" : pipsOnlyPnl,
    setup: t.setup ?? "",
    tags: t.tags.join(", "),
    notes: t.notes ?? "",
    account: t.account ?? "",
    checklist: t.checklist && typeof t.checklist === "object" && !Array.isArray(t.checklist) ? (t.checklist as ChecklistAnswers) : null,
    screenshots: t.screenshots.map((s) => ({ ...s, caption: isCaption(s.caption) ? s.caption : null })),
  };

  return (
    <div className="flex flex-col gap-10">
      <TradeForm action={updateTrade.bind(null, t.id)} initial={initial} submitLabel="Save changes" accountOptions={accounts.map((a) => a.name)} />
      {t.status === "CLOSED" && (
        <section className="flex flex-col gap-3 border-t border-zinc-200 pt-6 dark:border-zinc-800">
          <h2 className="text-sm font-medium"><T>{"Did you follow your rules on this trade?"}</T></h2>
          <DisciplineTagger tradeId={t.id} followedPlan={t.followedPlan} ruleBreaks={t.ruleBreaks} />
        </section>
      )}
      <DeleteTradeButton id={t.id} />
    </div>
  );
}

function isUsdPair(pair: string) {
  return pair.startsWith("USD") || pair.endsWith("USD");
}
