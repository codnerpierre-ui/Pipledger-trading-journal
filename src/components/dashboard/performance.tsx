"use client";

import { useState, type CSSProperties } from "react";
import {
  dailyPnl,
  filterDays,
  monthCalendar,
  type DashTrade,
  type GroupStat,
  type Kpis,
  type RangeKey,
} from "@/lib/dashboard";
import { PnlChart, Sparkline } from "./charts";
import { Card, Empty, InfoDot, Segmented, compact, money, pct, plural, ratio, signed, tone } from "./ui";
import { T, useT } from "../prefs";

// ---------------------------------------------------------------------------
// Icons (inline, stroke-based, inherit color)

const icons = {
  trend: "M3 17l6-6 4 4 8-8M15 7h6v6",
  target: "M12 21a9 9 0 100-18 9 9 0 000 18zm0-4a5 5 0 100-10 5 5 0 000 10zm0-4a1 1 0 100-2 1 1 0 000 2z",
  bars: "M4 20V10M10 20V4M16 20v-7M22 20H2",
  gauge: "M12 14l4-4M3.3 17a9 9 0 1117.4 0",
  drop: "M7 7l10 10M17 9v8H9",
  pulse: "M3 12h4l3-8 4 16 3-8h4",
  cal: "M4 6h16v14H4zM4 10h16M8 3v4M16 3v4",
  chevL: "M15 6l-6 6 6 6",
  chevR: "M9 6l6 6-6 6",
};

export function Icon({ name, size = 16 }: { name: keyof typeof icons; size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      <path d={icons[name]} />
    </svg>
  );
}

// ---------------------------------------------------------------------------
// KPI row

function Kpi({ label, icon, value, valueTone, sub, accent, fill, spark }: {
  label: string;
  icon: keyof typeof icons;
  value: string;
  valueTone?: string;
  sub: string;
  accent: "up" | "down" | "flat" | "blue" | "amber";
  fill: number;
  spark?: number[];
}) {
  return (
    <div className={`pl-kpi pl-accent-${accent}`}>
      <div className="pl-kpi-top">
        <span className="pl-kpi-label">{<T>{label}</T>}</span>
        <span className="pl-kpi-icon"><Icon name={icon} /></span>
      </div>
      <div className="pl-kpi-row">
        <div className={`pl-kpi-value ${valueTone ?? ""}`}>{value}</div>
        {spark && spark.length > 2 && <Sparkline values={spark} width={72} height={26} />}
      </div>
      <div className="pl-kpi-sub">{<T>{sub}</T>}</div>
      <div className="pl-kpi-accent"><span style={{ width: `${Math.max(4, Math.min(1, fill) * 100)}%` }} /></div>
    </div>
  );
}

export function KpiRow({ k, equity }: { k: Kpis; equity: number[] }) {
  const __t = useT();
  const pfFill = k.profitFactor == null ? 0 : !Number.isFinite(k.profitFactor) ? 1 : Math.min(1, k.profitFactor / 3);
  const ddShare = k.grossProfit > 0 ? k.maxDrawdown / k.grossProfit : k.maxDrawdown > 0 ? 1 : 0;
  return (
    <div className="pl-kpis">
      <Kpi label={__t("Net P/L")} icon="trend" value={signed(k.netPnl)} valueTone={tone(k.netPnl)}
        sub={__t(`${k.closedTrades} closed trade${k.closedTrades === 1 ? "" : "s"}`)} accent={k.netPnl >= 0 ? "up" : "down"} fill={k.netPnl === 0 ? 0 : 1} spark={equity} />
      <Kpi label={__t("Win rate")} icon="target" value={pct(k.winRate, 1)} sub={__t(`${k.wins} wins · ${k.losses} losses · ${k.breakevens} BE`)}
        accent={(k.winRate ?? 0) >= 0.5 ? "up" : "down"} fill={k.winRate ?? 0} />
      <Kpi label={__t("Profit factor")} icon="bars" value={ratio(k.profitFactor)} sub="Gross profit / gross loss"
        accent={(k.profitFactor ?? 0) >= 1 ? "blue" : "down"} fill={pfFill} />
      <Kpi label={__t("Expectancy")} icon="gauge" value={signed(k.expectancy)} valueTone={tone(k.expectancy)} sub="Average result per trade"
        accent={(k.expectancy ?? 0) >= 0 ? "up" : "down"} fill={Math.min(1, Math.abs(k.expectancy ?? 0) / 500)} />
      <Kpi label={__t("Max drawdown")} icon="drop" value={k.maxDrawdown ? `-${money(k.maxDrawdown)}` : "$0"} valueTone={k.maxDrawdown ? "pl-down" : ""}
        sub="From cumulative P/L peak" accent="down" fill={ddShare} />
      <Kpi label={__t("Trades today")} icon="pulse" value={String(k.tradesToday)} sub={__t(`MTD ${signed(k.mtdPnl)}`)} accent="amber" fill={Math.min(1, k.tradesToday / 5)} />
    </div>
  );
}

// ---------------------------------------------------------------------------
// Daily P/L

const RANGES: readonly RangeKey[] = ["30D", "90D", "6M", "All"];
const MODES = ["Daily", "Equity"] as const;

export function PnlCard({ trades, now }: { trades: DashTrade[]; now: Date }) {
  const __t = useT();
  const [range, setRange] = useState<RangeKey>("All");
  const [mode, setMode] = useState<(typeof MODES)[number]>("Daily");
  const days = filterDays(dailyPnl(trades), range, now);
  const total = days.reduce((a, d) => a + d.pnl, 0);
  const green = days.filter((d) => d.pnl > 0).length;
  return (
    <Card
      className="pl-pnl-card"
      title={mode === "Daily" ? __t("Daily P/L") : __t("Equity curve")}
      info={__t("Realized P/L per trading day, net of fees. Equity shows the running total.")}
      right={
        <div className="pl-toggles">
          <Segmented label={__t("Range")} options={RANGES} value={range} onChange={setRange} />
          <Segmented label={__t("View")} options={MODES} value={mode} onChange={setMode} />
        </div>
      }
    >
      <div className="pl-headline">
        <div className={`pl-headline-value ${tone(total)}`}>{signed(total)}</div>
        <div className="pl-headline-sub">
          {days.length} <T>{days.length === 1 ? "trading day" : "trading days"}</T> <span className="pl-dot-sep" /> {green} <T>{"green ·"}</T>{" "}{days.length - green} <T>{"red"}</T>
          <span className="pl-dot-sep" /> {mode === "Daily" ? <T>{"Daily closed P/L"}</T> : <T>{"Cumulative P/L"}</T>}
        </div>
      </div>
      {days.length ? <PnlChart days={days} mode={mode} /> : <Empty><T>{"No closed trades in this range."}</T></Empty>}
    </Card>
  );
}

// ---------------------------------------------------------------------------
// Calendar

export function CalendarCard({ trades, now }: { trades: DashTrade[]; now: Date }) {
  const __t = useT();
  const [cursor, setCursor] = useState({ y: now.getFullYear(), m: now.getMonth() });
  const days = dailyPnl(trades);
  const { cells, total, tradingDays } = monthCalendar(cursor.y, cursor.m, days);
  const maxAbs = Math.max(1, ...cells.filter((c) => c.inMonth && c.pnl != null).map((c) => Math.abs(c.pnl!)));
  const title = new Date(cursor.y, cursor.m, 1).toLocaleDateString("en-US", { month: "long", year: "numeric" });
  const move = (delta: number) => setCursor(({ y, m }) => ({ y: m + delta < 0 ? y - 1 : m + delta > 11 ? y + 1 : y, m: (m + delta + 12) % 12 }));
  const todayKey = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
  return (
    <Card className="pl-cal-card">
      <div className="pl-card-head">
        <div className="pl-card-title pl-cal-title">
          {<T>{title}</T>}
          <InfoDot text="Each day shows realized P/L and the number of trades closed." />
        </div>
        <div className="pl-cal-nav">
          <button type="button" aria-label={__t("Previous month")} onClick={() => move(-1)}><Icon name="chevL" /></button>
          <button type="button" aria-label={__t("This month")} onClick={() => setCursor({ y: now.getFullYear(), m: now.getMonth() })}><Icon name="cal" /></button>
          <button type="button" aria-label={__t("Next month")} onClick={() => move(1)}><Icon name="chevR" /></button>
        </div>
      </div>
      <div className="pl-cal-summary">
        <span><T>{"Monthly result"}</T></span>
        <span className={`pl-cal-total ${tone(total)}`}>{signed(total)}</span>
      </div>
      <div className="pl-cal-meta">{tradingDays} <T>{tradingDays === 1 ? "trading day" : "trading days"}</T></div>
      <div className="pl-cal-grid">
        {["M", "T", "W", "T", "F", "S", "S"].map((d, i) => (
          <div key={i} className="pl-cal-dow">{d}</div>
        ))}
        {cells.map((c) => {
          const intensity = c.pnl == null ? 0 : 0.18 + 0.5 * (Math.abs(c.pnl) / maxAbs);
          const cls = c.pnl == null ? "" : c.pnl >= 0 ? "is-up" : "is-down";
          return (
            <div key={c.day} className={`pl-cal-cell ${cls} ${c.inMonth ? "" : "is-out"} ${c.day === todayKey ? "is-today" : ""}`}
              style={c.pnl == null ? undefined : ({ "--i": intensity } as CSSProperties)}
              title={c.pnl == null ? undefined : __t(`${c.day}: ${signed(c.pnl)} · ${c.trades} trade${c.trades === 1 ? "" : "s"}`)}>
              <span className="pl-cal-date">{c.date}</span>
              {c.pnl != null && c.inMonth && (
                <>
                  <span className="pl-cal-pnl">{compact(c.pnl)}</span>
                  <span className="pl-cal-trades">{c.trades} <T>{c.trades === 1 ? "trade" : "trades"}</T></span>
                </>
              )}
            </div>
          );
        })}
      </div>
    </Card>
  );
}

// ---------------------------------------------------------------------------
// Breakdowns

export function RankList({ rows, empty, sub }: { rows: GroupStat[]; empty: string; sub?: (r: GroupStat) => string }) {
  if (!rows.length) return <Empty>{<T>{empty}</T>}</Empty>;
  const maxAbs = Math.max(1, ...rows.map((r) => Math.abs(r.net)));
  return (
    <ul className="pl-rank">
      {rows.map((r) => (
        <li key={r.key}>
          <div className="pl-rank-top">
            <span className="pl-rank-name">{r.key}</span>
            <span className={`pl-rank-val ${tone(r.net)}`}>{signed(r.net)}</span>
          </div>
          <div className="pl-rank-bar">
            <span className={r.net >= 0 ? "pl-up" : "pl-down"} style={{ width: `${Math.max(3, (Math.abs(r.net) / maxAbs) * 100)}%` }} />
          </div>
          <div className="pl-rank-sub">{sub ? sub(r) : <T>{`${plural(r.trades, "trade")} · ${pct(r.winRate)} win`}</T>}</div>
        </li>
      ))}
    </ul>
  );
}

export function SessionCard({ rows }: { rows: GroupStat[] }) {
  const __t = useT();
  const active = rows.filter((r) => r.trades > 0);
  const best = active.length ? active.reduce((a, b) => (b.net > a.net ? b : a)) : null;
  return (
    <Card title={__t("Best time to trade")} info={__t("Sessions by the UTC hour you opened: London 07–13, New York 13–22, Asia otherwise.")}
      right={best ? <span className="pl-pill pl-up">{best.key}</span> : undefined}>
      {active.length === 0 ? (
        <Empty><T>{"Trade a few sessions to see where you perform."}</T></Empty>
      ) : (
        <ul className="pl-sessions">
          {rows.map((r) => (
            <li key={r.key} className={best?.key === r.key ? "is-best" : ""}>
              <div>
                <div className="pl-session-name">{r.key}</div>
                <div className="pl-session-sub"><T>{plural(r.trades, "trade")}</T> · {pct(r.winRate)} <T>{"win"}</T></div>
              </div>
              <div className={`pl-session-val ${tone(r.net)}`}>
                {signed(r.net)}
                <span>{r.trades ? <T>{`${signed(r.net / r.trades)} avg`}</T> : "–"}</span>
              </div>
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}

export function WeekdayCard({ rows }: { rows: GroupStat[] }) {
  const __t = useT();
  const shown = rows.filter((r, i) => i < 5 || r.trades > 0);
  const maxAbs = Math.max(1, ...shown.map((r) => Math.abs(r.net)));
  return (
    <Card title={__t("Days")} info={__t("Net P/L by the weekday you opened the trade.")}>
      <ul className="pl-days">
        {shown.map((r) => (
          <li key={r.key}>
            <span className="pl-days-name">{r.key}</span>
            <div className="pl-days-track">
              <span className={r.net >= 0 ? "pl-up" : "pl-down"} style={{ width: r.trades ? `${Math.max(4, (Math.abs(r.net) / maxAbs) * 100)}%` : 0 }} />
            </div>
            <span className={`pl-days-val ${tone(r.net)}`}>{r.trades ? signed(r.net) : "–"}</span>
          </li>
        ))}
      </ul>
    </Card>
  );
}
