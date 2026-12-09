"use client";

import { useMemo, useState, useSyncExternalStore, type ReactNode } from "react";
import {
  accountLenses,
  accountMoves,
  behavioralMetrics,
  byPair,
  bySession,
  bySetup,
  byWeekday,
  closedByTime,
  commissions,
  consistencyMap,
  edgeScore,
  equityCurveValues,
  hourHeatmap,
  kpis,
  revengeStats,
  strategyGrades,
  streaks,
  tiltMeter,
  timeBetweenTrades,
  tradeQuality,
  tradingPulse,
  type DashAccount,
  type DashTrade,
} from "@/lib/dashboard";
import { AccountLensCard, AccountMovesCard, SelectedLensCard } from "./accounts";
import { BehaviorCard, PulseCard, QualityCard, RevengeCard, TiltCard, TimeBetweenCard } from "./behavior";
import { DEMO_ACCOUNTS, demoTrades } from "./demo-data";
import { EdgeScoreCard, SetupDistributionCard, StrategyGradesCard } from "./edge";
import { CalendarCard, KpiRow, PnlCard, RankList, SessionCard, WeekdayCard } from "./performance";
import { CommissionCard, ConsistencyMapCard, HeatmapCard, StreaksCard } from "./rhythm";
import { Card, Section, pct, signed } from "./ui";
import "./dashboard.css";

const noopSubscribe = () => () => {};

/**
 * The PipLedger dashboard. Runs in the browser so days and hours are bucketed
 * in the viewer's own time zone; the server renders a skeleton.
 */
export function Dashboard({ trades, accounts, now: nowIso, actions }: {
  trades: DashTrade[];
  accounts: DashAccount[];
  now: string;
  /** Header buttons (e.g. links), rendered by the server page. */
  actions?: ReactNode;
}) {
  const isClient = useSyncExternalStore(noopSubscribe, () => true, () => false);
  const [demo, setDemo] = useState(false);
  const now = useMemo(() => new Date(nowIso), [nowIso]);
  const data = useMemo(() => (demo ? demoTrades(nowIso) : trades), [demo, nowIso, trades]);
  const accts = demo ? DEMO_ACCOUNTS : accounts;

  return (
    <div className="pl-dash">
      <header className="pl-dash-head">
        <div>
          <div className="pl-eyebrow">PipLedger · Trading journal</div>
          <h1>Dashboard</h1>
          <p className="pl-dash-date" suppressHydrationWarning>
            {isClient ? now.toLocaleDateString(undefined, { weekday: "long", month: "long", day: "numeric", year: "numeric" }) : ""}
          </p>
        </div>
        <div className="pl-dash-actions">
          <button type="button" className={`pl-demo ${demo ? "is-on" : ""}`} onClick={() => setDemo((d) => !d)} aria-pressed={demo}>
            <span className="pl-demo-dot" />
            {demo ? "Showing sample data" : "Preview sample data"}
          </button>
          {actions}
        </div>
      </header>

      {demo && <div className="pl-banner">You are looking at generated sample trades. Nothing here is saved. Turn it off to see your journal.</div>}
      {!demo && trades.length === 0 && (
        <div className="pl-banner is-cta">
          No trades yet. Log your first trade, or <button type="button" onClick={() => setDemo(true)}>preview the dashboard with sample data</button>.
        </div>
      )}

      {isClient ? <Panels trades={data} accounts={accts} now={now} key={demo ? "demo" : "live"} /> : <Skeleton />}
    </div>
  );
}

function Panels({ trades, accounts, now }: { trades: DashTrade[]; accounts: DashAccount[]; now: Date }) {
  const m = useMemo(() => {
    const grades = strategyGrades(trades);
    const lenses = accountLenses(trades, accounts);
    return {
      k: kpis(trades, now),
      equity: equityCurveValues(trades),
      pairs: byPair(trades),
      setups: bySetup(trades),
      sessions: bySession(trades),
      weekdays: byWeekday(trades),
      grades,
      edge: edgeScore(trades),
      cmap: consistencyMap(trades, now, 52),
      streaks: streaks(trades, 18),
      heat: hourHeatmap(trades),
      comm: commissions(trades, now),
      tilt: tiltMeter(trades, now),
      revenge: revengeStats(trades),
      gaps: timeBetweenTrades(trades),
      pulse: tradingPulse(trades),
      behavior: behavioralMetrics(trades),
      quality: tradeQuality(trades),
      lenses,
      moves: accountMoves(lenses),
      closed: closedByTime(trades).length,
    };
  }, [trades, accounts, now]);
  const [selected, setSelected] = useState<string | null>(null);
  const lens = m.lenses.find((l) => l.name === selected) ?? m.lenses[0] ?? null;

  const best = m.grades.find((g) => g.status === "READY" || g.status === "DEVELOPING") ?? m.grades[0];
  const leak = [...m.grades].reverse().find((g) => g.net < 0);
  const weakDay = m.weekdays.filter((d) => d.trades).sort((a, b) => a.net - b.net)[0];
  const worstBehavior = m.behavior.filter((b) => b.score != null).sort((a, b) => a.score! - b.score!)[0];

  return (
    <>
      <Section id="performance" label="Performance evidence"
        next={m.k.closedTrades ? `Use the calendar to review your red days. MTD ${signed(m.k.mtdPnl)} across ${m.k.closedTrades} closed trades.` : "Log trades to build your performance record."}>
        <KpiRow k={m.k} equity={m.equity} />
        <div className="pl-grid pl-grid-main">
          <PnlCard trades={trades} now={now} />
          <CalendarCard trades={trades} now={now} />
        </div>
        <div className="pl-grid pl-grid-4">
          <Card title="Instruments" info="Net P/L by pair.">
            <RankList rows={m.pairs.slice(0, 5)} empty="No closed trades yet." />
          </Card>
          <Card title="Setups" info="Net P/L by setup.">
            <RankList rows={m.setups.slice(0, 5)} empty="Name your setups when you log trades." />
          </Card>
          <SessionCard rows={m.sessions} />
          <WeekdayCard rows={m.weekdays} />
        </div>
      </Section>

      <Section id="edge" label="Setup / edge proof"
        next={leak ? `Restrict ${leak.key} until it proves itself (${signed(leak.net)}).` : best ? `Size up only on proven setups: ${best.key} is your ${best.grade}.` : "Grade setups by naming them on each trade."}>
        <div className="pl-grid pl-grid-3">
          <StrategyGradesCard grades={m.grades} />
          <SetupDistributionCard grades={m.grades} />
          <EdgeScoreCard edge={m.edge} />
        </div>
      </Section>

      <Section id="consistency" label="Consistency archive"
        next={m.cmap.activeDays ? `Use the streak gaps to decide which days need review. Best run: ${m.cmap.bestStreak} green days.` : "Trade consistently to fill the map."}>
        <ConsistencyMapCard map={m.cmap} />
      </Section>

      <Section id="rhythm" label="Execution rhythm"
        next={weakDay && weakDay.net < 0 ? `Your weakest day is ${weakDay.key} (${signed(weakDay.net)}). Cut size or sit it out.` : "Use this to tune session, timing rules and fee-aware execution."}>
        <div className="pl-grid pl-grid-rhythm">
          <StreaksCard s={m.streaks} />
          <HeatmapCard heat={m.heat} />
          <CommissionCard c={m.comm} />
        </div>
      </Section>

      <Section id="timing" label="Revenge / timing"
        next={m.revenge.count ? `Start a 15 minute cooldown after every loss. ${m.revenge.count} revenge trades so far.` : "Keep a cooldown after losses."}>
        <div className="pl-grid pl-grid-3">
          <TiltCard t={m.tilt} />
          <RevengeCard r={m.revenge} closed={m.closed} />
          <TimeBetweenCard data={m.gaps} />
        </div>
      </Section>

      <Section id="behavior" label="Behavior risk"
        next={worstBehavior ? `Your weakest habit is ${worstBehavior.label.toLowerCase()} (${worstBehavior.score}). Turn it into one concrete rule.` : "Tag rules followed or broken to score your behavior."}>
        <div className="pl-grid pl-grid-3">
          <PulseCard p={m.pulse} />
          <BehaviorCard metrics={m.behavior} />
          <QualityCard q={m.quality} />
        </div>
      </Section>

      <Section id="accounts" label="Account & costs"
        next={m.moves.nextMove}>
        <div className="pl-grid pl-grid-accounts">
          <AccountLensCard lenses={m.lenses} selected={lens?.name ?? null} onSelect={setSelected} />
          <div className="pl-stack">
            <SelectedLensCard lens={lens} />
            <AccountMovesCard moves={m.moves} />
          </div>
        </div>
      </Section>

      <footer className="pl-dash-foot">
        {m.closed} closed trades · win rate {pct(m.k.winRate)} · all figures in USD, net of fees
      </footer>
    </>
  );
}

function Skeleton() {
  return (
    <div className="pl-skeleton" aria-busy="true" aria-label="Loading dashboard">
      <div className="pl-kpis">{Array.from({ length: 6 }, (_, i) => <div key={i} className="pl-kpi pl-shimmer" />)}</div>
      <div className="pl-grid pl-grid-main">
        <div className="pl-card pl-shimmer" style={{ height: 420 }} />
        <div className="pl-card pl-shimmer" style={{ height: 420 }} />
      </div>
    </div>
  );
}
