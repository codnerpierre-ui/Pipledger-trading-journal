"use client";

import { useEffect, useRef, useState, type CSSProperties } from "react";
import { WEEKDAYS, type Commissions, type ConsistencyMap, type HeatCell, type Streaks } from "@/lib/dashboard";
import { Card, Empty, Segmented, compact, money, pct, plural, signed, tone } from "./ui";
import { T, useT } from "../prefs";

const fmtDay = (day: string) =>
  new Date(`${day}T12:00:00`).toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric", year: "numeric" });

function cellStyle(value: number, max: number): CSSProperties | undefined {
  if (!value || !max) return undefined;
  const i = 0.22 + 0.78 * Math.min(1, Math.abs(value) / max);
  return { "--i": i } as CSSProperties;
}

const MAP_MODES = ["Trades", "P&L"] as const;

export function ConsistencyMapCard({ map }: { map: ConsistencyMap }) {
  const __t = useT();
  const [mode, setMode] = useState<(typeof MAP_MODES)[number]>("P&L");
  const [hover, setHover] = useState<{ day: string; trades: number; pnl: number } | null>(null);
  const scroller = useRef<HTMLDivElement>(null);
  // On narrow screens the map scrolls; start at the most recent weeks.
  useEffect(() => {
    const el = scroller.current;
    if (el) el.scrollLeft = el.scrollWidth;
  }, []);
  const showWeekend = map.weeks.some((col) => col[5].trades > 0 || col[6].trades > 0);
  const rows = showWeekend ? WEEKDAYS : WEEKDAYS.slice(0, 5);
  return (
    <Card title={__t("Trading consistency map")} info={__t("Every trading day over the last six months. Streaks count green days in a row.")}
      right={<Segmented label={__t("Color by")} options={MAP_MODES} value={mode} onChange={setMode} />}>
      <div className="pl-cmap-wrap">
        <div className="pl-cmap-scroll" ref={scroller}>
          <div className="pl-cmap" style={{ gridTemplateColumns: `28px repeat(${map.weeks.length}, minmax(11px, 1fr))` }}>
            <div />
            {map.weeks.map((_, w) => {
              const m = map.monthLabels.find((l) => l.index === w);
              return <div key={`m${w}`} className="pl-cmap-month">{m?.label ?? ""}</div>;
            })}
            {rows.map((name, d) => (
              <div key={name} style={{ display: "contents" }}>
                <div className="pl-cmap-dow">{d % 2 === 0 ? name : ""}</div>
                {map.weeks.map((col) => {
                  const c = col[d];
                  const cls = c.future ? "is-future" : !c.trades ? "" : mode === "Trades" ? "is-up" : c.pnl >= 0 ? "is-up" : "is-down";
                  const style = mode === "Trades" ? cellStyle(c.trades, map.maxTrades) : cellStyle(c.pnl, map.maxAbsPnl);
                  return (
                    <div key={c.day} className={`pl-cmap-cell ${cls}`} style={style}
                      onPointerEnter={() => c.trades && setHover(c)} onPointerLeave={() => setHover(null)}
                      title={c.trades ? `${fmtDay(c.day)} · ${plural(c.trades, "trade")} · ${signed(c.pnl)}` : undefined} />
                  );
                })}
              </div>
            ))}
          </div>
          <div className="pl-cmap-foot">
            <span className="pl-cmap-hover">
              {hover ? (
                <>
                  {fmtDay(hover.day)} · {hover.trades} <T>{hover.trades === 1 ? "trade" : "trades"}</T> · <b className={tone(hover.pnl)}>{signed(hover.pnl)}</b>
                </>
              ) : (
                `${plural(map.activeDays, "active day")} · ${plural(map.trades, "trade")}`
              )}
            </span>
            <span className="pl-cmap-legend">
              <T>{"Low"}</T>
              {[0.25, 0.45, 0.65, 0.85, 1].map((i) => (
                <i key={i} className="pl-cmap-cell is-up" style={{ "--i": i } as CSSProperties} />
              ))}
              <T>{"High"}</T>
            </span>
          </div>
        </div>
        <div className="pl-cmap-stats">
          <div><b>{map.activeDays}</b><span><T>{"Active days"}</T></span></div>
          <div><b>{map.trades}</b><span><T>{"Trades"}</T></span></div>
          <div><b className={map.currentStreak ? "pl-up" : ""}>{map.currentStreak}</b><span><T>{"Current streak"}</T></span></div>
          <div><b className="pl-up">{map.bestStreak}</b><span><T>{"Best streak"}</T></span></div>
        </div>
      </div>
    </Card>
  );
}

export function StreaksCard({ s }: { s: Streaks }) {
  const __t = useT();
  return (
    <Card title={__t("Win/loss streaks")} info={__t("Your recent runs of consecutive wins and losses, oldest first. Breakevens are skipped.")}>
      {s.runs.length === 0 ? (
        <Empty><T>{"No closed trades yet."}</T></Empty>
      ) : (
        <>
          <div className="pl-streak-grid">
            {s.runs.map((r, i) => (
              <span key={i} className={`pl-streak ${r.type === "win" ? "is-up" : "is-down"} ${i === s.runs.length - 1 ? "is-current" : ""}`}
                title={__t(`${r.length} ${r.type === "win" ? "win" : "loss"}${r.length === 1 ? "" : r.type === "win" ? "s" : "es"} in a row`)}>
                {r.length}
              </span>
            ))}
          </div>
          <div className="pl-streak-stats">
            <div><span><T>{"BEST STREAK"}</T></span><b className="pl-up">{s.bestWin} <T>{s.bestWin === 1 ? "win" : "wins"}</T></b></div>
            <div><span><T>{"WORST STREAK"}</T></span><b className="pl-down">{s.worstLoss} <T>{"loss"}</T>{s.worstLoss === 1 ? "" : <T>{"es"}</T>}</b></div>
          </div>
          {s.current && (
            <div className="pl-tip">
              <T>{"Currently on"}</T>{" "}{s.current.length} {s.current.type === "win" ? <T>{"win"}</T> : <T>{"loss"}</T>}
              {s.current.length === 1 ? "" : s.current.type === "win" ? "s" : <T>{"es"}</T>} <T>{"in a row."}</T>
            </div>
          )}
        </>
      )}
    </Card>
  );
}

const HOURS = Array.from({ length: 24 }, (_, h) => h);
const hourLabel = (h: number) => `${String(h).padStart(2, "0")}:00`;

export function HeatmapCard({ heat }: { heat: { cells: HeatCell[]; maxAbsPnl: number; best: HeatCell | null; worst: HeatCell | null } }) {
  const __t = useT();
  const [hover, setHover] = useState<HeatCell | null>(null);
  const rows = WEEKDAYS.map((_, d) => heat.cells.slice(d * 24, d * 24 + 24));
  const showWeekend = rows.slice(5).some((r) => r.some((c) => c.trades));
  const shown = showWeekend ? rows : rows.slice(0, 5);
  return (
    <Card title={__t("Trading heatmap")} info={__t("Net P/L by weekday and the hour you opened, in your time zone.")}>
      <div className="pl-heat-wrap">
        <div className="pl-heat">
          <div />
          {HOURS.map((h) => (
            <div key={h} className="pl-heat-hour">{h % 3 === 0 ? h : ""}</div>
          ))}
          {shown.map((row, d) => (
            <div key={d} style={{ display: "contents" }}>
              <div className="pl-heat-dow">{WEEKDAYS[d]}</div>
              {row.map((c) => (
                <div key={c.hour} className={`pl-heat-cell ${!c.trades ? "" : c.pnl >= 0 ? "is-up" : "is-down"} ${hover === c ? "is-hover" : ""}`}
                  style={cellStyle(c.pnl || (c.trades ? 0.0001 : 0), heat.maxAbsPnl)}
                  onPointerEnter={() => setHover(c)} onPointerLeave={() => setHover(null)} />
              ))}
            </div>
          ))}
        </div>
      </div>
      <div className="pl-heat-foot">
        {hover ? (
          <span>
            <b>{WEEKDAYS[hover.weekday]} {hourLabel(hover.hour)}</b> · {hover.trades} <T>{hover.trades === 1 ? "trade" : "trades"}</T> ·{" "}
            <b className={tone(hover.pnl)}>{signed(hover.pnl)}</b>
          </span>
        ) : heat.best ? (
          <span>
            <T>{"Best"}</T>{" "}<b className="pl-up">{WEEKDAYS[heat.best.weekday]} {hourLabel(heat.best.hour)}</b> {compact(heat.best.pnl)}
            {heat.worst && heat.worst.pnl < 0 && (
              <>
                {" "}<T>{"· Worst"}</T>{" "}<b className="pl-down">{WEEKDAYS[heat.worst.weekday]} {hourLabel(heat.worst.hour)}</b> {compact(heat.worst.pnl)}
              </>
            )}
          </span>
        ) : (
          <span><T>{"Hover a cell for details."}</T></span>
        )}
        <span className="pl-heat-legend"><i className="is-down" /> <T>{"Loss"}</T>{" "}<i className="is-up" /> <T>{"Profit"}</T></span>
      </div>
    </Card>
  );
}

export function CommissionCard({ c }: { c: Commissions }) {
  const __t = useT();
  const max = Math.max(1, ...c.monthly.map((m) => m.fees));
  return (
    <Card title={__t("Commission tracker")} info={__t("Fees (commission and swap) logged on closed trades this month.")}>
      <div className="pl-comm-head">
        <span><T>{"MTD COMMISSIONS"}</T></span>
        <b>{money(c.mtdFees)}</b>
      </div>
      <div className="pl-comm-grid">
        <div><span><T>{"PER TRADE"}</T></span><b>{c.perTrade == null ? "–" : money(c.perTrade, 2)}</b></div>
        <div><span><T>{"MTD TRADES"}</T></span><b>{c.mtdTrades}</b></div>
        <div><span><T>{"% OF PROFIT"}</T></span><b className={(c.pctOfProfit ?? 0) > 0.15 ? "pl-down" : ""}>{pct(c.pctOfProfit)}</b></div>
      </div>
      <div className="pl-comm-bars" aria-label={__t("Fees in the last six months")}>
        {c.monthly.map((m) => (
          <div key={m.month}>
            <span style={{ height: `${Math.max(4, (m.fees / max) * 100)}%` }} className={m.fees ? "" : "is-zero"} />
            <em>{m.month}</em>
          </div>
        ))}
      </div>
      <div className="pl-comm-foot"><T>{"All time"}</T>{" "}{money(c.allTimeFees)}</div>
    </Card>
  );
}
