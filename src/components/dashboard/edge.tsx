"use client";

import type { EdgeScore, StrategyGrade } from "@/lib/dashboard";
import { Ring } from "./charts";
import { Bar, Card, Chip, Empty, GradeBadge, pct, plural, ratio, signed, tone } from "./ui";

const statusTone: Record<StrategyGrade["status"], string> = {
  READY: "pl-up",
  DEVELOPING: "pl-blue",
  EARLY: "pl-flat",
  "NEEDS WORK": "pl-down",
};

export function StrategyGradesCard({ grades }: { grades: StrategyGrade[] }) {
  const count = (s: StrategyGrade["status"][]) => grades.filter((g) => s.includes(g.status)).length;
  return (
    <Card title="Strategy grades" info="Each setup graded on profit factor (50%), win rate (30%) and sample size (20%). Ready = 20+ trades.">
      <div className="pl-counters">
        <div><span>READY</span><strong className="pl-up">{count(["READY"])}</strong></div>
        <div><span>DEVELOPING</span><strong className="pl-blue">{count(["DEVELOPING", "EARLY"])}</strong></div>
        <div><span>NEEDS WORK</span><strong className="pl-down">{count(["NEEDS WORK"])}</strong></div>
      </div>
      {grades.length === 0 ? (
        <Empty>Add a setup name to your trades to grade each strategy.</Empty>
      ) : (
        <ul className="pl-grades">
          {grades.slice(0, 6).map((g) => (
            <li key={g.key}>
              <GradeBadge grade={g.grade} />
              <div className="pl-grades-body">
                <div className="pl-grades-top">
                  <span className="pl-grades-name">{g.key}</span>
                  <Chip toneClass={statusTone[g.status]}>{g.status}</Chip>
                  <span className={`pl-grades-pnl ${tone(g.net)}`}>{signed(g.net)}</span>
                </div>
                <div className="pl-grades-sub">
                  {plural(g.trades, "trade")} · {pct(g.winRate)} WR · PF {ratio(g.profitFactor)}
                </div>
                <div className="pl-grades-bar">
                  <Bar value={g.score / 100} toneClass={g.score >= 58 ? "pl-up" : g.score >= 45 ? "pl-amber" : "pl-down"} />
                  <span className={`pl-grades-edge ${g.profitFactor != null && g.profitFactor < 1 ? "pl-down" : ""}`}>{g.edgeLabel}</span>
                </div>
              </div>
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}

export function SetupDistributionCard({ grades }: { grades: StrategyGrade[] }) {
  const byCount = [...grades].sort((a, b) => b.trades - a.trades);
  const total = grades.reduce((a, g) => a + g.trades, 0);
  const net = grades.reduce((a, g) => a + g.net, 0);
  return (
    <Card title="Setup distribution" info="How often you trade each setup, and what it made.">
      <div className="pl-counters pl-counters-wide">
        <div><span>CLOSED TRADES</span><strong>{total}</strong></div>
        <div><span>MOST TRADED</span><strong className="pl-ellipsis">{byCount[0]?.key ?? "–"}</strong></div>
        <div><span>NET P&L</span><strong className={tone(net)}>{signed(net)}</strong></div>
      </div>
      {byCount.length === 0 ? (
        <Empty>No setups yet.</Empty>
      ) : (
        <ol className="pl-dist">
          {byCount.slice(0, 8).map((g, i) => (
            <li key={g.key}>
              <span className="pl-dist-rank">{i + 1}.</span>
              <div className="pl-dist-body">
                <div className="pl-dist-top">
                  <span className="pl-dist-name">{g.key}</span>
                  <span className="pl-dist-share">{pct(g.share)}</span>
                  <span className="pl-dist-trades">{plural(g.trades, "trade")}</span>
                  <span className={`pl-dist-pnl ${tone(g.net)}`}>{signed(g.net)}</span>
                </div>
                <div className="pl-dist-bar">
                  <span className={g.net >= 0 ? "pl-up" : "pl-down"} style={{ width: `${Math.max(3, g.share * 100)}%` }} />
                </div>
              </div>
            </li>
          ))}
        </ol>
      )}
    </Card>
  );
}

export function EdgeScoreCard({ edge }: { edge: EdgeScore }) {
  const color = edge.score >= 65 ? "green" : edge.score >= 45 ? "amber" : "red";
  const tip =
    edge.score === 0
      ? "Close a few trades to unlock your edge score."
      : edge.best && edge.best.grade.startsWith("A") && edge.best.trades >= 5
        ? `Keep sizing up your A-grade setup: ${edge.best.key}.`
        : edge.weakest && edge.weakest.net < 0
          ? `Restrict ${edge.weakest.key} until it proves itself.`
          : "Build sample size on your best setup before sizing up.";
  return (
    <Card title="Edge score" info="0–100 blend of profit factor, win rate, green-day consistency and drawdown recovery." glow={color === "green" ? "up" : color === "amber" ? "amber" : "down"}>
      <div className="pl-edge">
        <Ring value={edge.score} color={color} size={128}>
          <span className="pl-edge-grade">{edge.score ? edge.grade : "–"}</span>
          <span className="pl-edge-score">{edge.score}/100</span>
        </Ring>
        <div className="pl-edge-side">
          <div className={`pl-edge-label pl-${color === "green" ? "up" : color === "amber" ? "amber" : "down"}`}>{edge.label}</div>
          <div className={`pl-edge-net ${tone(edge.netPnl)}`}>{signed(edge.netPnl)}</div>
          <div className="pl-edge-meta">
            <span>{pct(edge.winRate)} WR</span>
            <span>PF {ratio(edge.profitFactor)}</span>
          </div>
        </div>
      </div>
      <ul className="pl-edge-parts">
        {edge.parts.map((p) => (
          <li key={p.label}>
            <span>{p.label}</span>
            <Bar value={p.value / 100} toneClass={p.value >= 60 ? "pl-up" : p.value >= 40 ? "pl-amber" : "pl-down"} />
            <b>{p.value}</b>
          </li>
        ))}
      </ul>
      <dl className="pl-kv">
        <div><dt>Strategies graded</dt><dd>{edge.graded} / {edge.totalSetups}</dd></div>
        <div><dt>Best setup</dt><dd className="pl-up">{edge.best ? `${edge.best.grade} ${edge.best.key}` : "–"}</dd></div>
        <div><dt>Weakest</dt><dd className="pl-down">{edge.weakest ? `${edge.weakest.grade} ${edge.weakest.key}` : "–"}</dd></div>
      </dl>
      <div className="pl-tip">{tip}</div>
    </Card>
  );
}
