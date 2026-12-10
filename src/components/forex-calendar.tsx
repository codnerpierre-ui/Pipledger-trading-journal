"use client";

import { useEffect, useMemo, useState, useSyncExternalStore } from "react";
import { nextEvent, outlook, surprise, type CalEvent, type Impact, type Outlook } from "@/lib/econ-calendar";
import { CURRENCY_FLAGS, MAJORS, type Ccy } from "@/lib/market";
import { EconomicCalendar } from "./economic-calendar";
import { Card, Empty, Segmented } from "./dashboard/ui";
import { TimeZoneSelect, useTimeZone } from "./prefs";
import { addDays, dayKeyIn, offsetLabel, weekStartKey, zoneCity } from "@/lib/timezone";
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

/** Is the event in the range, counting days in the trader's time zone? */
function inRange(e: CalEvent, range: Range, nowMs: number, tz: string): boolean {
  const k = dayKeyIn(Date.parse(e.time), tz);
  const today = dayKeyIn(nowMs, tz);
  if (range === "Today") return k === today;
  if (range === "Tomorrow") return k === addDays(today, 1);
  const start = range === "This week" ? weekStartKey(nowMs, tz) : addDays(weekStartKey(nowMs, tz), 7);
  return k >= start && k < addDays(start, 7);
}

const IMPACT_LABEL: Record<Impact, string> = { high: "High", medium: "Medium", low: "Low", holiday: "Holiday" };

const DIR_TEXT: Record<Outlook["kind"], Record<Outlook["dir"], string>> = {
  expected: { higher: "Exp. higher", lower: "Exp. lower", unchanged: "Exp. unchanged" },
  result: { higher: "Above fcst", lower: "Below fcst", unchanged: "In line" },
};
const ARROW: Record<Outlook["dir"], string> = { higher: "▲", lower: "▼", unchanged: "=" };

/** "▲ Exp. higher · USD bullish": what the forecast implies, or how the release came in. */
function OutlookTag({ o, currency }: { o: Outlook | null; currency: string }) {
  if (!o) return null;
  const why = o.kind === "expected"
    ? `Forecast is ${o.dir === "unchanged" ? "the same as" : `${o.dir} than`} the previous release`
    : `Actual came in ${o.dir === "unchanged" ? "in line with" : `${o.dir === "higher" ? "above" : "below"}`} the forecast`;
  const reading = o.bias === "neutral" ? "no clear reading for the currency" : `usually ${o.bias} for ${currency}`;
  return (
    <span className={`pl-outlook is-${o.bias} is-${o.kind}`} title={`${why}: ${reading}.`}>
      <span className="pl-outlook-dir">{ARROW[o.dir]} {DIR_TEXT[o.kind][o.dir]}</span>
      {o.bias !== "neutral" && <b>{currency} {o.bias === "bullish" ? "bullish" : "bearish"}</b>}
    </span>
  );
}

function countdown(ms: number): string {
  const m = Math.max(0, Math.round(ms / 60_000));
  if (m < 60) return `${m}m`;
  const h = Math.floor(m / 60);
  if (h < 24) return `${h}h ${m % 60}m`;
  return `${Math.floor(h / 24)}d ${h % 24}h`;
}

/** Forex Factory–style weekly calendar, in the trader's time zone (device or picked). */
export function ForexCalendar({ favorites }: { favorites: string[] }) {
  const tz = useTimeZone();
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
    // Every minute, so actual figures appear soon after each release.
    const id = setInterval(load, 60_000);
    return () => {
      alive = false;
      clearTimeout(first);
      clearInterval(id);
    };
  }, []);

  const now = useMemo(() => new Date(nowMs || 0), [nowMs]);
  const events = useMemo(() => (load.state === "ready" ? load.events : []), [load]);
  const shown = useMemo(
    () => events.filter((e) => impacts.includes(e.impact) && (ccys.length === 0 || ccys.includes(e.currency)) && (nowMs ? inRange(e, range, nowMs, tz) : true)),
    [events, impacts, ccys, range, nowMs, tz],
  );
  const days = useMemo(() => {
    const map = new Map<string, CalEvent[]>();
    for (const e of shown) {
      const k = dayKeyIn(Date.parse(e.time), tz);
      map.set(k, [...(map.get(k) ?? []), e]);
    }
    return [...map.entries()];
  }, [shown, tz]);
  const upcoming = nowMs ? nextEvent(events.filter((e) => ccys.length === 0 || ccys.includes(e.currency)), now) : null;

  const toggleImpact = (k: Impact) => setImpacts((cur) => (cur.includes(k) ? cur.filter((x) => x !== k) : [...cur, k]));
  const toggleCcy = (c: string) => setCcys((cur) => (cur.includes(c) ? cur.filter((x) => x !== c) : [...cur, c]));
  const fmtTime = (iso: string) => new Date(iso).toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit", timeZone: tz });

  return (
    <>
      {upcoming && (
        <div className="pl-cal-next">
          <span className={`pl-impact is-${upcoming.impact}`} aria-hidden />
          <span className="pl-cal-next-label">NEXT HIGH IMPACT</span>
          <b>{upcoming.currency} · {upcoming.title}</b>
          <span className="pl-cal-next-time">{fmtTime(upcoming.time)} · in {countdown(Date.parse(upcoming.time) - nowMs)}</span>
          {upcoming.forecast && (
            <span className="pl-cal-next-fcst">
              Fcst {upcoming.forecast}{upcoming.previous ? ` vs ${upcoming.previous} prev` : ""}
              <OutlookTag o={outlook(upcoming)} currency={upcoming.currency} />
            </span>
          )}
        </div>
      )}
      <div className="pl-ffcal-tools">
        <div className="pl-ffcal-tz">
          <Segmented label="Range" options={RANGES} value={range} onChange={setRange} />
          <label className="pl-tz-field" title="Times on this calendar are shown in this time zone">
            <span aria-hidden>🕒</span>
            <TimeZoneSelect />
          </label>
        </div>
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
            <span role="columnheader">Outlook</span>
          </div>
          {days.map(([key, list]) => {
            const d = new Date(`${key}T12:00:00Z`);
            const isToday = key === dayKeyIn(nowMs, tz);
            let markerShown = false;
            return (
              <section key={key} className={`pl-ffcal-day ${isToday ? "is-today" : ""}`}>
                <h3>
                  {d.toLocaleDateString(undefined, { weekday: "short", timeZone: "UTC" })} <span>{d.toLocaleDateString(undefined, { month: "short", day: "numeric", timeZone: "UTC" })}</span>
                  {isToday && <em>Today</em>}
                </h3>
                {list.map((e, i) => {
                  const past = Date.parse(e.time) < nowMs;
                  const showMarker = isToday && !past && !markerShown;
                  if (showMarker) markerShown = true;
                  const prevSameTime = i > 0 && list[i - 1].time === e.time && !list[i - 1].allDay && !e.allDay;
                  const s = surprise(e);
                  const o = outlook(e);
                  // Show all three figures (with a dash when missing) for any event that has numbers.
                  const figures = Boolean(e.actual || e.forecast || e.previous);
                  return (
                    <div key={e.id} style={{ display: "contents" }}>
                      {showMarker && <div className="pl-ffcal-now" role="row"><span>now {fmtTime(new Date(nowMs).toISOString())}</span></div>}
                      <div className={`pl-ffcal-row ${past ? "is-past" : ""} is-${e.impact}`} role="row">
                        <span className="pl-ffcal-time" role="cell">{e.allDay ? "All day" : prevSameTime ? "" : fmtTime(e.time)}</span>
                        <span className="pl-ffcal-ccy" role="cell"><span aria-hidden>{CURRENCY_FLAGS[e.currency as Ccy] ?? ""}</span> {e.currency}</span>
                        <span role="cell" className={`pl-impact-tag is-${e.impact}`} title={`${IMPACT_LABEL[e.impact]} impact`}>
                          <span className={`pl-impact is-${e.impact}`} aria-hidden /><b>{IMPACT_LABEL[e.impact]}</b>
                        </span>
                        <span className="pl-ffcal-title" role="cell">
                          {e.url ? <a href={e.url} target="_blank" rel="noopener noreferrer">{e.title}</a> : e.title}
                          <span className="pl-outlook-inline"><OutlookTag o={o} currency={e.currency} /></span>
                        </span>
                        <span className="pl-ffcal-nums">
                          <span className={`pl-ffcal-num pl-ffcal-impact-m is-${e.impact}`} data-label="Impact">{IMPACT_LABEL[e.impact]}</span>
                          <span className={`pl-ffcal-num is-actual ${o?.kind === "result" ? `is-${o.bias}` : ""} ${!e.actual && figures ? "is-missing" : ""}`} role="cell" data-label="Actual"
                            title={!e.actual && figures ? (past ? "Not published by our sources yet" : "Not released yet") : undefined}>
                            {e.actual ?? (figures ? "—" : "")}{s === "above" ? " ▲" : s === "below" ? " ▼" : ""}
                          </span>
                          <span className={`pl-ffcal-num ${!e.forecast && figures ? "is-missing" : ""}`} role="cell" data-label="Forecast">{e.forecast ?? (figures ? "—" : "")}</span>
                          <span className={`pl-ffcal-num ${!e.previous && figures ? "is-missing" : ""}`} role="cell" data-label="Previous">{e.previous ?? (figures ? "—" : "")}</span>
                          <span className="pl-ffcal-outcell" role="cell"><OutlookTag o={o} currency={e.currency} /></span>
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
          Times in {zoneCity(tz)} time ({offsetLabel(nowMs || Date.now(), tz)}). {load.attribution}.{load.hasActuals ? " Actuals usually appear within a minute or two of the release; a few smaller releases may stay blank (see the TradingView view)." : " Actual figures are unavailable right now; see the TradingView view."} ▲/▼ compare the actual with the forecast; green is good for the currency, red is bad. Outlook shows whether the forecast is above or below the previous figure (after release: the actual vs the forecast) and the usual reading for the currency; for unemployment and jobless claims a higher number is bearish. A guide, not a trade signal.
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
        <Card title="Economic calendar" info="High, medium and low impact releases for the currencies you pick, in your time zone, with previous, forecast and actual figures. Refreshes every minute.">
          <ForexCalendar favorites={favorites} />
        </Card>
      ) : (
        <EconomicCalendar favorites={favorites} />
      )}
    </div>
  );
}
