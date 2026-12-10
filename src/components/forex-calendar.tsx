"use client";

import { useEffect, useMemo, useState, useSyncExternalStore } from "react";
import { nextEvent, surprise, type CalEvent, type Impact } from "@/lib/econ-calendar";
import { CURRENCY_FLAGS, MAJORS, type Ccy } from "@/lib/market";
import { EconomicCalendar } from "./economic-calendar";
import { Card, Empty, Segmented } from "./dashboard/ui";
import "./dashboard/dashboard.css";

type Load = { state: "loading" } | { state: "error"; message: string } | { state: "ready"; events: CalEvent[]; attribution: string; hasActuals: boolean };

const RANGES = ["Today", "Tomorrow", "This week", "Next week"] as const;
type Range = (typeof RANGES)[number];
const IMPACTS: { key: Impact; label: string }[] = [
  { key: "high", label: "High" },
  { key: "medium", label: "Medium" },
  { key: "low", label: "Low" },
  { key: "holiday", label: "Holiday" },
];

const subscribe = (cb: () => void) => {
  const id = setInterval(cb, 15_000);
  return () => clearInterval(id);
};
const tick = () => Math.floor(Date.now() / 15_000) * 15_000;

const dayKey = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
const startOfWeek = (d: Date) => {
  const s = new Date(d.getFullYear(), d.getMonth(), d.getDate());
  s.setDate(s.getDate() - ((s.getDay() + 6) % 7));
  return s;
};

function inRange(e: CalEvent, range: Range, now: Date): boolean {
  const t = new Date(e.time);
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const day = 86_400_000;
  if (range === "Today") return dayKey(t) === dayKey(today);
  if (range === "Tomorrow") return dayKey(t) === dayKey(new Date(today.getTime() + day));
  const wk = startOfWeek(now).getTime();
  const start = range === "This week" ? wk : wk + 7 * day;
  return t.getTime() >= start && t.getTime() < start + 7 * day;
}

function countdown(ms: number): string {
  const m = Math.max(0, Math.round(ms / 60_000));
  if (m < 60) return `${m}m`;
  const h = Math.floor(m / 60);
  if (h < 24) return `${h}h ${m % 60}m`;
  return `${Math.floor(h / 24)}d ${h % 24}h`;
}

/** Forex Factory–style weekly calendar, in the viewer's time zone. */
export function ForexCalendar({ favorites }: { favorites: string[] }) {
  const [load, setLoad] = useState<Load>({ state: "loading" });
  const [range, setRange] = useState<Range>("This week");
  const [impacts, setImpacts] = useState<Impact[]>(["high", "medium", "low", "holiday"]);
  const favs = favorites.filter((c) => (MAJORS as readonly string[]).includes(c));
  const [ccys, setCcys] = useState<string[]>(favs);
  const nowMs = useSyncExternalStore(subscribe, tick, () => 0);

  useEffect(() => {
    let alive = true;
    const load = async () => {
      try {
        const r = await fetch("/api/calendar");
        const json = await r.json();
        if (!r.ok) throw new Error(json.error ?? "The economic calendar is unavailable right now.");
        if (alive) setLoad({ state: "ready", events: json.events, attribution: json.attribution, hasActuals: json.hasActuals });
      } catch (e) {
        if (alive) setLoad((l) => (l.state === "ready" ? l : { state: "error", message: (e as Error).message }));
      }
    };
    const first = setTimeout(load, 0);
    const id = setInterval(load, 5 * 60_000);
    return () => {
      alive = false;
      clearTimeout(first);
      clearInterval(id);
    };
  }, []);

  const now = useMemo(() => new Date(nowMs || 0), [nowMs]);
  const events = useMemo(() => (load.state === "ready" ? load.events : []), [load]);
  const shown = useMemo(
    () => events.filter((e) => impacts.includes(e.impact) && (ccys.length === 0 || ccys.includes(e.currency)) && (nowMs ? inRange(e, range, now) : true)),
    [events, impacts, ccys, range, now, nowMs],
  );
  const days = useMemo(() => {
    const map = new Map<string, CalEvent[]>();
    for (const e of shown) {
      const k = dayKey(new Date(e.time));
      map.set(k, [...(map.get(k) ?? []), e]);
    }
    return [...map.entries()];
  }, [shown]);
  const upcoming = nowMs ? nextEvent(events.filter((e) => ccys.length === 0 || ccys.includes(e.currency)), now) : null;

  const toggleImpact = (k: Impact) => setImpacts((cur) => (cur.includes(k) ? cur.filter((x) => x !== k) : [...cur, k]));
  const toggleCcy = (c: string) => setCcys((cur) => (cur.includes(c) ? cur.filter((x) => x !== c) : [...cur, c]));
  const fmtTime = (iso: string) => new Date(iso).toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" });

  return (
    <>
      {upcoming && (
        <div className="pl-cal-next">
          <span className={`pl-impact is-${upcoming.impact}`} aria-hidden />
          <span className="pl-cal-next-label">NEXT HIGH IMPACT</span>
          <b>{upcoming.currency} · {upcoming.title}</b>
          <span className="pl-cal-next-time">{fmtTime(upcoming.time)} · in {countdown(Date.parse(upcoming.time) - nowMs)}</span>
        </div>
      )}
      <div className="pl-ffcal-tools">
        <Segmented label="Range" options={RANGES} value={range} onChange={setRange} />
        <div className="pl-chips">
          {IMPACTS.map((i) => (
            <button key={i.key} type="button" className={`pl-chip-toggle ${impacts.includes(i.key) ? "is-on" : ""}`} onClick={() => toggleImpact(i.key)} aria-pressed={impacts.includes(i.key)}>
              <span className={`pl-impact is-${i.key}`} aria-hidden /> {i.label}
            </button>
          ))}
        </div>
        <div className="pl-chips">
          {MAJORS.map((c) => (
            <button key={c} type="button" className={`pl-chip-toggle ${ccys.includes(c) ? "is-on" : ""}`} onClick={() => toggleCcy(c)} aria-pressed={ccys.includes(c)}>
              <span aria-hidden>{CURRENCY_FLAGS[c as Ccy]}</span> {c}
            </button>
          ))}
          <button type="button" className={`pl-chip-toggle ${ccys.length === 0 ? "is-on" : ""}`} onClick={() => setCcys([])}>All</button>
        </div>
      </div>

      {load.state === "loading" || !nowMs ? (
        <div className="pl-ffcal">{Array.from({ length: 8 }, (_, i) => <div key={i} className="pl-news-skel pl-shimmer" style={{ height: 44 }} />)}</div>
      ) : load.state === "error" ? (
        <Empty>{load.message}</Empty>
      ) : days.length === 0 ? (
        <Empty>No events match these filters.</Empty>
      ) : (
        <div className="pl-ffcal" role="table" aria-label="Economic calendar">
          <div className="pl-ffcal-head" role="row">
            <span role="columnheader">Time</span>
            <span role="columnheader">Cur.</span>
            <span role="columnheader">Impact</span>
            <span role="columnheader">Event</span>
            <span role="columnheader">Actual</span>
            <span role="columnheader">Forecast</span>
            <span role="columnheader">Previous</span>
          </div>
          {days.map(([key, list]) => {
            const d = new Date(`${key}T12:00:00`);
            const isToday = key === dayKey(now);
            let markerShown = false;
            return (
              <section key={key} className={`pl-ffcal-day ${isToday ? "is-today" : ""}`}>
                <h3>
                  {d.toLocaleDateString(undefined, { weekday: "short" })} <span>{d.toLocaleDateString(undefined, { month: "short", day: "numeric" })}</span>
                  {isToday && <em>Today</em>}
                </h3>
                {list.map((e, i) => {
                  const past = Date.parse(e.time) < nowMs;
                  const showMarker = isToday && !past && !markerShown;
                  if (showMarker) markerShown = true;
                  const prevSameTime = i > 0 && list[i - 1].time === e.time && !list[i - 1].allDay && !e.allDay;
                  const s = surprise(e);
                  return (
                    <div key={e.id} style={{ display: "contents" }}>
                      {showMarker && <div className="pl-ffcal-now" role="row"><span>now {fmtTime(new Date(nowMs).toISOString())}</span></div>}
                      <div className={`pl-ffcal-row ${past ? "is-past" : ""} is-${e.impact}`} role="row">
                        <span className="pl-ffcal-time" role="cell">{e.allDay ? "All day" : prevSameTime ? "" : fmtTime(e.time)}</span>
                        <span className="pl-ffcal-ccy" role="cell"><span aria-hidden>{CURRENCY_FLAGS[e.currency as Ccy] ?? ""}</span> {e.currency}</span>
                        <span role="cell"><span className={`pl-impact is-${e.impact}`} title={`${e.impact} impact`} /></span>
                        <span className="pl-ffcal-title" role="cell">
                          {e.url ? <a href={e.url} target="_blank" rel="noopener noreferrer">{e.title}</a> : e.title}
                        </span>
                        <span className="pl-ffcal-nums">
                          <span className={`pl-ffcal-num is-actual ${s ? `is-${s}` : ""}`} role="cell" data-label="Actual">
                            {e.actual ?? ""}{s === "above" ? " ▲" : s === "below" ? " ▼" : ""}
                          </span>
                          <span className="pl-ffcal-num" role="cell" data-label="Forecast">{e.forecast ?? ""}</span>
                          <span className="pl-ffcal-num" role="cell" data-label="Previous">{e.previous ?? ""}</span>
                        </span>
                      </div>
                    </div>
                  );
                })}
              </section>
            );
          })}
        </div>
      )}
      {load.state === "ready" && (
        <p className="pl-news-foot">
          Times in your time zone. {load.attribution}.{!load.hasActuals && " Actual figures appear in the TradingView view."} ▲/▼ compare the actual with the forecast.
        </p>
      )}
    </>
  );
}

const VIEWS = ["PipLedger", "TradingView"] as const;

/** Our Forex Factory–style calendar, with TradingView's widget one tap away. */
export function CalendarSwitcher({ favorites }: { favorites: string[] }) {
  const [view, setView] = useState<(typeof VIEWS)[number]>("PipLedger");
  return (
    <div className="pl-stack">
      <div className="pl-cal-switch">
        <Segmented label="Calendar view" options={VIEWS} value={view} onChange={setView} />
      </div>
      {view === "PipLedger" ? (
        <Card title="Economic calendar" info="High, medium and low impact releases for the currencies you pick, in your time zone. Refreshes every 5 minutes.">
          <ForexCalendar favorites={favorites} />
        </Card>
      ) : (
        <EconomicCalendar favorites={favorites} />
      )}
    </div>
  );
}
