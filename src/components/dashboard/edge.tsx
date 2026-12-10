"use client";

import type { EdgeScore, StrategyGrade } from "@/lib/dashboard";
import { Ring } from "./charts";
import { Bar, Card, Chip, Empty, GradeBadge, pct, plural, ratio, signed, tone } from "./ui";
import { T, useT } from "../prefs";

const statusTone: Record<StrategyGrade["status"], string> = {
  READY: "pl-up",
  DEVELOPING: "pl-blue",
  EARLY: "pl-flat",
  "NEEDS WORK": "pl-down",
};

export function StrategyGradesCard({ grades }: { grades: StrategyGrade[] }) {
  const __t = useT();
  const count = (s: StrategyGrade["status"][]) => grades.filter((g) => s.includes(g.status)).length;
  return (
    <Card title={__t("Strategy grades")} info={__t("Each setup graded on profit factor (50%), win rate (30%) and sample size (20%). Ready = 20+ trades.")}>
      <div className="pl-counters">
        <div><span><T>{"READY"}</T></span><strong className="pl-up">{count(["READY"])}</strong></div>
        <div><span><T>{"DEVELOPING"}</T></span><strong className="pl-blue">{count(["DEVELOPING", "EARLY"])}</strong></div>
        <div><span><T>{"NEEDS WORK"}</T></span><strong className="pl-down">{count(["NEEDS WORK"])}</strong></div>
      </div>
      {grades.length === 0 ? (
        <Empty><T>{"Add a setup name to your trades to grade each strategy."}</T></Empty>
      ) : (
        <ul className="pl-grades">
          {grades.slice(0, 6).map((g) => (
            <li key={g.key}>
              <GradeBadge grade={g.grade} />
              <div className="pl-grades-body">
                <div className="pl-grades-top">
                  <span className="pl-grades-name">{g.key}</span>
                  <Chip toneClass={statusTone[g.status]}>{<T>{g.status}</T>}</Chip>
                  <span className={`pl-grades-pnl ${tone(g.net)}`}>{signed(g.net)}</span>
                </div>
                <div className="pl-grades-sub">
                  <T>{plural(g.trades, "trade")}</T> · {pct(g.winRate)} <T>{"WR · PF"}</T>{" "}{ratio(g.profitFactor)}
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
  const __t = useT();
  const byCount = [...grades].sort((a, b) => b.trades - a.trades);
  const total = grades.reduce((a, g) => a + g.trades, 0);
  const net = grades.reduce((a, g) => a + g.net, 0);
  return (
    <Card title={__t("Setup distribution")} info={__t("How often you trade each setup, and what it made.")}>
      <div className="pl-counters pl-counters-wide">
        <div><span><T>{"CLOSED TRADES"}</T></span><strong>{total}</strong></div>
        <div><span><T>{"MOST TRADED"}</T></span><strong className="pl-ellipsis">{byCount[0]?.key ?? "–"}</strong></div>
        <div><span><T>{"NET P&L"}</T></span><strong className={tone(net)}>{signed(net)}</strong></div>
      </div>
      {byCount.length === 0 ? (
        <Empty><T>{"No setups yet."}</T></Empty>
      ) : (
        <ol className="pl-dist">
          {byCount.slice(0, 8).map((g, i) => (
            <li key={g.key}>
              <span className="pl-dist-rank">{i + 1}.</span>
              <div className="pl-dist-body">
                <div className="pl-dist-top">
                  <span className="pl-dist-name">{g.key}</span>
                  <span className="pl-dist-share">{pct(g.share)}</span>
                  <span className="pl-dist-trades"><T>{plural(g.trades, "trade")}</T></span>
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
  const __t = useT();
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
    <Card title={__t("Edge score")} info={__t("0–100 blend of profit factor, win rate, green-day consistency and drawdown recovery.")} glow={color === "green" ? "up" : color === "amber" ? "amber" : "down"}>
      <div className="pl-edge">
        <Ring value={edge.score} color={color} size={128}>
          <span className="pl-edge-grade">{edge.score ? edge.grade : "–"}</span>
          <span className="pl-edge-score">{edge.score}/100</span>
        </Ring>
        <div className="pl-edge-side">
          <div className={`pl-edge-label pl-${color === "green" ? "up" : color === "amber" ? "amber" : "down"}`}>{<T>{edge.label}</T>}</div>
          <div className={`pl-edge-net ${tone(edge.netPnl)}`}>{signed(edge.netPnl)}</div>
          <div className="pl-edge-meta">
            <span>{pct(edge.winRate)} <T>{"WR"}</T></span>
            <span><T>{"PF"}</T>{" "}{ratio(edge.profitFactor)}</span>
          </div>
        </div>
      </div>
      <ul className="pl-edge-parts">
        {edge.parts.map((p) => (
          <li key={p.label}>
            <span>{<T>{p.label}</T>}</span>
            <Bar value={p.value / 100} toneClass={p.value >= 60 ? "pl-up" : p.value >= 40 ? "pl-amber" : "pl-down"} />
            <b>{p.value}</b>
          </li>
        ))}
      </ul>
      <dl className="pl-kv">
        <div><dt><T>{"Strategies graded"}</T></dt><dd>{edge.graded} / {edge.totalSetups}</dd></div>
        <div><dt><T>{"Best setup"}</T></dt><dd className="pl-up">{edge.best ? `${edge.best.grade} ${edge.best.key}` : "–"}</dd></div>
        <div><dt><T>{"Weakest"}</T></dt><dd className="pl-down">{edge.weakest ? `${edge.weakest.grade} ${edge.weakest.key}` : "–"}</dd></div>
      </dl>
      <div className="pl-tip">{<T>{tip}</T>}</div>
    </Card>
  );
}
