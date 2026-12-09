"use client";

import { useState } from "react";
import type { BehaviorMetric, GapBucket, Pulse, Revenge, Tilt, TradeQuality } from "@/lib/dashboard";
import { TiltGauge } from "./charts";
import { Bar, Card, Empty, compact, money, pct, plural, signed, tone } from "./ui";

export function TiltCard({ t }: { t: Tilt }) {
  const cls = t.state === "CALM" ? "pl-up" : t.state === "WARMING" ? "pl-amber" : "pl-down";
  return (
    <Card title="Tilt meter" info="Today's session: losses, revenge trades, losing streak and pace push the needle toward tilt."
      glow={t.state === "CALM" ? "up" : t.state === "WARMING" ? "amber" : "down"}>
      <div className={`pl-tilt-status ${cls}`}>
        <span>SESSION STATUS</span>
        <b>{t.state}</b>
      </div>
      <TiltGauge level={t.level} label={t.state === "CALM" ? "Calm" : t.state === "WARMING" ? "Warming up" : "On tilt"} />
      <div className="pl-mini-grid">
        <div><span>LOSSES</span><b>{t.lossesToday}</b></div>
        <div><span>REVENGE</span><b className={t.revengeToday ? "pl-down" : ""}>{t.revengeToday}</b></div>
        <div><span>TODAY P/L</span><b className={tone(t.pnlToday)}>{signed(t.pnlToday)}</b></div>
        <div><span>PACE</span><b>{t.paceMin == null ? "–" : `${Math.round(t.paceMin)}m`}</b></div>
      </div>
      <div className={`pl-tip ${t.state === "CALM" ? "" : "is-warn"}`}>{t.message}</div>
    </Card>
  );
}

export function RevengeCard({ r, closed }: { r: Revenge; closed: number }) {
  return (
    <Card title="Revenge trades" info="Trades tagged as revenge, or opened within 15 minutes of a losing trade closing.">
      <div className="pl-revenge-hero">
        <span>REVENGE TRADES</span>
        <b className={r.count ? "pl-down" : "pl-up"}>{r.count}</b>
        <em>{r.count} of {closed} ({pct(r.pct, 1)})</em>
      </div>
      <div className="pl-vs">
        <div className="is-down">
          <span>REVENGE</span>
          <b className={tone(r.revengeAvg)}>{signed(r.revengeAvg)}</b>
          <em>avg · {pct(r.revengeWinRate)} win</em>
        </div>
        <div className="is-up">
          <span>NORMAL</span>
          <b className={tone(r.normalAvg)}>{signed(r.normalAvg)}</b>
          <em>avg · {pct(r.normalWinRate)} win</em>
        </div>
      </div>
      <div className={`pl-tip ${r.cost < 0 ? "is-warn" : ""}`}>
        {r.count === 0
          ? "No revenge trades. Keep waiting after a loss."
          : r.cost < 0
            ? `Revenge trades cost you ${money(Math.abs(r.cost))} versus your normal trades.`
            : `Revenge trades netted ${signed(r.revengeNet)}. Don't let that build the habit.`}
      </div>
    </Card>
  );
}

const gapTone = (b: GapBucket) => (b.avgPnl == null ? "is-flat" : b.avgPnl > 0 ? (b.winRate ?? 0) >= 0.5 ? "is-up" : "is-teal" : b.avgPnl < 0 ? "is-down" : "is-amber");

export function TimeBetweenCard({ data }: { data: { buckets: GapBucket[]; best: GapBucket | null; worst: GapBucket | null } }) {
  const max = Math.max(1, ...data.buckets.map((b) => Math.abs(b.avgPnl ?? 0)));
  const quick = data.buckets.slice(0, 2).reduce((a, b) => a + b.trades, 0);
  const total = data.buckets.reduce((a, b) => a + b.trades, 0);
  return (
    <Card title="Time between trades" info="Average result grouped by how long you waited after your previous trade closed.">
      {total === 0 ? (
        <Empty>Needs at least two closed trades.</Empty>
      ) : (
        <>
          <div className="pl-gap-chart">
            {data.buckets.map((b) => (
              <div key={b.label} className={`pl-gap ${gapTone(b)}`} title={`${plural(b.trades, "trade")} · ${pct(b.winRate)} win · ${signed(b.net)} net`}>
                <em>{b.avgPnl == null ? "–" : compact(b.avgPnl)}</em>
                <span style={{ height: `${b.avgPnl == null ? 3 : Math.max(8, (Math.abs(b.avgPnl) / max) * 100)}%` }} />
                <i>{b.label}</i>
              </div>
            ))}
          </div>
          <div className="pl-mini-grid pl-mini-2">
            <div><span>BEST WINDOW</span><b className="pl-up">{data.best?.label ?? "–"}</b></div>
            <div><span>QUICK RE-ENTRY</span><b className={quick / total > 0.3 ? "pl-down" : ""}>{pct(quick / total)}</b></div>
          </div>
        </>
      )}
    </Card>
  );
}

export function PulseCard({ p }: { p: Pulse }) {
  const [hover, setHover] = useState<number | null>(null);
  const max = Math.max(1, ...p.bars.map((b) => Math.abs(b.pnl)));
  const h = hover == null ? null : p.bars[hover];
  const stateCls = p.state === "ZEN" ? "pl-up" : p.state === "STEADY" ? "pl-blue" : p.state === "CHOPPY" ? "pl-amber" : "pl-down";
  return (
    <Card title="Trading pulse" info="Your last 30 closed trades. ZEN = 60%+ wins in the last 10 and net positive.">
      <div className="pl-pulse-head">
        <div>
          <b className={stateCls}>{p.state}</b>
          <em>
            {h ? `${h.pair} · ${new Date(h.closedAt).toLocaleDateString("en-US", { month: "short", day: "numeric" })}` : `${plural(p.bars.length, "trade")} · ${pct(p.winRate)} winning`}
          </em>
        </div>
        <strong className={tone(h ? h.pnl : p.net)}>{signed(h ? h.pnl : p.net)}</strong>
      </div>
      {p.bars.length === 0 ? (
        <Empty>No closed trades yet.</Empty>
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
        <span>AVG WIN <b className="pl-up">{signed(p.avgWin)}</b></span>
        <span>AVG LOSS <b className="pl-down">{signed(p.avgLoss)}</b></span>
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
  return (
    <Card title="Behavioral metrics" info="0–100 scores. The change compares your last 20 trades with everything before.">
      <ul className="pl-behavior">
        {metrics.map((m) => (
          <li key={m.key}>
            <span className="pl-behavior-icon">{metricIcon[m.key]}</span>
            <span className="pl-behavior-name">{m.label}</span>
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
  const cls = q.score == null ? "" : q.score >= 75 ? "pl-up" : q.score >= 50 ? "pl-amber" : "pl-down";
  return (
    <Card title="Trade quality" info="Average of reward-to-risk (2R = 100), win rate and plan adherence.">
      <div className="pl-quality-head">
        <b className={cls}>{q.score ?? "–"}</b>
        <div>
          <strong className={cls}>{q.label}</strong>
          <em>
            {q.score == null
              ? "Log stops and tag your rules to score quality."
              : q.score >= 75
                ? "Clean execution. Protect it."
                : "Avg R:R is solid, but tighten the main leak below."}
          </em>
        </div>
      </div>
      <div className="pl-quality-segs">
        {Array.from({ length: 20 }, (_, i) => (
          <span key={i} className={q.score != null && i < Math.round(q.score / 5) ? cls : ""} />
        ))}
      </div>
      <ul className="pl-quality-rows">
        <li><span>Avg R:R</span><Bar value={q.parts[0].value == null ? 0 : q.parts[0].value / 100} /><b>{q.avgRR == null ? "–" : `${q.avgRR.toFixed(1)}R`}</b></li>
        <li><span>Win rate</span><Bar value={q.winRate ?? 0} toneClass="pl-blue" /><b>{pct(q.winRate)}</b></li>
        <li><span>Followed plan</span><Bar value={q.planRate ?? 0} toneClass="pl-amber" /><b>{pct(q.planRate)}</b></li>
      </ul>
    </Card>
  );
}
