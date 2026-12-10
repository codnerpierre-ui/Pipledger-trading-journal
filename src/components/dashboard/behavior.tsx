"use client";

import { useState } from "react";
import type { BehaviorMetric, GapBucket, Pulse, Revenge, Tilt, TradeQuality } from "@/lib/dashboard";
import { TiltGauge } from "./charts";
import { Bar, Card, Empty, compact, money, pct, plural, signed, tone } from "./ui";
import { T, useT } from "../prefs";

export function TiltCard({ t }: { t: Tilt }) {
  const __t = useT();
  const cls = t.state === "CALM" ? "pl-up" : t.state === "WARMING" ? "pl-amber" : "pl-down";
  return (
    <Card title={__t("Tilt meter")} info={__t("Today's session: losses, revenge trades, losing streak and pace push the needle toward tilt.")}
      glow={t.state === "CALM" ? "up" : t.state === "WARMING" ? "amber" : "down"}>
      <div className={`pl-tilt-status ${cls}`}>
        <span><T>{"SESSION STATUS"}</T></span>
        <b>{t.state}</b>
      </div>
      <TiltGauge level={t.level} label={t.state === "CALM" ? __t("Calm") : t.state === "WARMING" ? __t("Warming up") : __t("On tilt")} />
      <div className="pl-mini-grid">
        <div><span><T>{"LOSSES"}</T></span><b>{t.lossesToday}</b></div>
        <div><span><T>{"REVENGE"}</T></span><b className={t.revengeToday ? "pl-down" : ""}>{t.revengeToday}</b></div>
        <div><span><T>{"TODAY P/L"}</T></span><b className={tone(t.pnlToday)}>{signed(t.pnlToday)}</b></div>
        <div><span><T>{"PACE"}</T></span><b>{t.paceMin == null ? "–" : `${Math.round(t.paceMin)}m`}</b></div>
      </div>
      <div className={`pl-tip ${t.state === "CALM" ? "" : "is-warn"}`}>{<T>{t.message}</T>}</div>
    </Card>
  );
}

export function RevengeCard({ r, closed }: { r: Revenge; closed: number }) {
  const __t = useT();
  return (
    <Card title={__t("Revenge trades")} info={__t("Trades tagged as revenge, or opened within 15 minutes of a losing trade closing.")}>
      <div className="pl-revenge-hero">
        <span><T>{"REVENGE TRADES"}</T></span>
        <b className={r.count ? "pl-down" : "pl-up"}>{r.count}</b>
        <em>{r.count} <T>{"of"}</T>{" "}{closed} ({pct(r.pct, 1)})</em>
      </div>
      <div className="pl-vs">
        <div className="is-down">
          <span><T>{"REVENGE"}</T></span>
          <b className={tone(r.revengeAvg)}>{signed(r.revengeAvg)}</b>
          <em><T>{"avg ·"}</T>{" "}{pct(r.revengeWinRate)} <T>{"win"}</T></em>
        </div>
        <div className="is-up">
          <span><T>{"NORMAL"}</T></span>
          <b className={tone(r.normalAvg)}>{signed(r.normalAvg)}</b>
          <em><T>{"avg ·"}</T>{" "}{pct(r.normalWinRate)} <T>{"win"}</T></em>
        </div>
      </div>
      <div className={`pl-tip ${r.cost < 0 ? "is-warn" : ""}`}>
        {r.count === 0
          ? <T>{"No revenge trades. Keep waiting after a loss."}</T>
          : r.cost < 0
            ? <T>{`Revenge trades cost you ${money(Math.abs(r.cost))} versus your normal trades.`}</T>
            : <T>{`Revenge trades netted ${signed(r.revengeNet)}. Don't let that build the habit.`}</T>}
      </div>
    </Card>
  );
}

const gapTone = (b: GapBucket) => (b.avgPnl == null ? "is-flat" : b.avgPnl > 0 ? (b.winRate ?? 0) >= 0.5 ? "is-up" : "is-teal" : b.avgPnl < 0 ? "is-down" : "is-amber");

export function TimeBetweenCard({ data }: { data: { buckets: GapBucket[]; best: GapBucket | null; worst: GapBucket | null } }) {
  const __t = useT();
  const max = Math.max(1, ...data.buckets.map((b) => Math.abs(b.avgPnl ?? 0)));
  const quick = data.buckets.slice(0, 2).reduce((a, b) => a + b.trades, 0);
  const total = data.buckets.reduce((a, b) => a + b.trades, 0);
  return (
    <Card title={__t("Time between trades")} info={__t("Average result grouped by how long you waited after your previous trade closed.")}>
      {total === 0 ? (
        <Empty><T>{"Needs at least two closed trades."}</T></Empty>
      ) : (
        <>
          <div className="pl-gap-chart">
            {data.buckets.map((b) => (
              <div key={b.label} className={`pl-gap ${gapTone(b)}`} title={__t(`${plural(b.trades, "trade")} · ${pct(b.winRate)} win · ${signed(b.net)} net`)}>
                <em>{b.avgPnl == null ? "–" : compact(b.avgPnl)}</em>
                <span style={{ height: `${b.avgPnl == null ? 3 : Math.max(8, (Math.abs(b.avgPnl) / max) * 100)}%` }} />
                <i>{<T>{b.label}</T>}</i>
              </div>
            ))}
          </div>
          <div className="pl-mini-grid pl-mini-2">
            <div><span><T>{"BEST WINDOW"}</T></span><b className="pl-up"><T>{data.best?.label ?? "–"}</T></b></div>
            <div><span><T>{"QUICK RE-ENTRY"}</T></span><b className={quick / total > 0.3 ? "pl-down" : ""}>{pct(quick / total)}</b></div>
          </div>
        </>
      )}
    </Card>
  );
}

export function PulseCard({ p }: { p: Pulse }) {
  const __t = useT();
  const [hover, setHover] = useState<number | null>(null);
  const max = Math.max(1, ...p.bars.map((b) => Math.abs(b.pnl)));
  const h = hover == null ? null : p.bars[hover];
  const stateCls = p.state === "ZEN" ? "pl-up" : p.state === "STEADY" ? "pl-blue" : p.state === "CHOPPY" ? "pl-amber" : "pl-down";
  return (
    <Card title={__t("Trading pulse")} info={__t("Your last 30 closed trades. ZEN = 60%+ wins in the last 10 and net positive.")}>
      <div className="pl-pulse-head">
        <div>
          <b className={stateCls}>{p.state}</b>
          <em>
            {h ? `${h.pair} · ${new Date(h.closedAt).toLocaleDateString("en-US", { month: "short", day: "numeric" })}` : <T>{`${plural(p.bars.length, "trade")} · ${pct(p.winRate)} winning`}</T>}
          </em>
        </div>
        <strong className={tone(h ? h.pnl : p.net)}>{signed(h ? h.pnl : p.net)}</strong>
      </div>
      {p.bars.length === 0 ? (
        <Empty><T>{"No closed trades yet."}</T></Empty>
      ) : (
        <div className="pl-pulse" onPointerLeave={() => setHover(null)}>
          {p.bars.map((b, i) => (
            <div key={b.id} className="pl-pulse-col" onPointerEnter={() => setHover(i)}>
              <span className={`${b.pnl >= 0 ? "is-up" : "is-down"} ${hover === i ? "is-hover" : ""}`}
                style={{ height: `${Math.max(6, (Math.abs(b.pnl) / max) * 100)}%` }} />
            </div>
          ))}
        </div>
      )}
      <div className="pl-pulse-foot">
        <span><T>{"AVG WIN"}</T>{" "}<b className="pl-up">{signed(p.avgWin)}</b></span>
        <span><T>{"AVG LOSS"}</T>{" "}<b className="pl-down">{signed(p.avgLoss)}</b></span>
      </div>
    </Card>
  );
}

const metricIcon: Record<BehaviorMetric["key"], string> = {
  discipline: "D",
  risk: "R",
  strategy: "S",
  consistency: "C",
  profitFactor: "P",
};

export function BehaviorCard({ metrics }: { metrics: BehaviorMetric[] }) {
  const __t = useT();
  return (
    <Card title={__t("Behavioral metrics")} info={__t("0–100 scores. The change compares your last 20 trades with everything before.")}>
      <ul className="pl-behavior">
        {metrics.map((m) => (
          <li key={m.key}>
            <span className="pl-behavior-icon">{metricIcon[m.key]}</span>
            <span className="pl-behavior-name">{<T>{m.label}</T>}</span>
            {m.delta != null && m.delta !== 0 ? (
              <span className={`pl-behavior-delta ${m.delta > 0 ? "pl-up" : "pl-down"}`}>{m.delta > 0 ? "+" : ""}{m.delta}</span>
            ) : (
              <span className="pl-behavior-delta" />
            )}
            <b>{m.score ?? "–"}</b>
            <div className="pl-behavior-bar">
              <Bar value={(m.score ?? 0) / 100} height={3} toneClass={(m.score ?? 0) >= 70 ? "pl-up" : (m.score ?? 0) >= 45 ? "pl-amber" : "pl-down"} />
            </div>
          </li>
        ))}
      </ul>
    </Card>
  );
}

export function QualityCard({ q }: { q: TradeQuality }) {
  const __t = useT();
  const cls = q.score == null ? "" : q.score >= 75 ? "pl-up" : q.score >= 50 ? "pl-amber" : "pl-down";
  return (
    <Card title={__t("Trade quality")} info={__t("Average of reward-to-risk (2R = 100), win rate and plan adherence.")}>
      <div className="pl-quality-head">
        <b className={cls}>{q.score ?? "–"}</b>
        <div>
          <strong className={cls}>{<T>{q.label}</T>}</strong>
          <em>
            {q.score == null
              ? <T>{"Log stops and tag your rules to score quality."}</T>
              : q.score >= 75
                ? <T>{"Clean execution. Protect it."}</T>
                : <T>{"Avg R:R is solid, but tighten the main leak below."}</T>}
          </em>
        </div>
      </div>
      <div className="pl-quality-segs">
        {Array.from({ length: 20 }, (_, i) => (
          <span key={i} className={q.score != null && i < Math.round(q.score / 5) ? cls : ""} />
        ))}
      </div>
      <ul className="pl-quality-rows">
        <li><span><T>{"Avg R:R"}</T></span><Bar value={q.parts[0].value == null ? 0 : q.parts[0].value / 100} /><b>{q.avgRR == null ? "–" : `${q.avgRR.toFixed(1)}R`}</b></li>
        <li><span><T>{"Win rate"}</T></span><Bar value={q.winRate ?? 0} toneClass="pl-blue" /><b>{pct(q.winRate)}</b></li>
        <li><span><T>{"Followed plan"}</T></span><Bar value={q.planRate ?? 0} toneClass="pl-amber" /><b>{pct(q.planRate)}</b></li>
      </ul>
    </Card>
  );
}
