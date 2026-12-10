"use client";

import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { CURRENCY_FLAGS, MAJORS, type Ccy } from "@/lib/market";
import { Card, Segmented } from "./dashboard/ui";
import { T, useLang, useLocale, useT, useTimeZone } from "./prefs";
import { offsetLabel, wallTimeToMs, zoneCity, zonedParts } from "@/lib/timezone";
import "./dashboard/dashboard.css";

/** TradingView country codes for each currency's economy. */
const COUNTRY: Record<Ccy, string> = { USD: "us", EUR: "eu", GBP: "gb", JPY: "jp", AUD: "au", NZD: "nz", CAD: "ca", CHF: "ch" };
const IMPACT = { High: "1", "High + Medium": "0,1", All: "-1,0,1" } as const;
type Impact = keyof typeof IMPACT;
const IMPACTS = Object.keys(IMPACT) as Impact[];

/** TradingView's free economic calendar widget, filtered to the currencies you trade. */
export function EconomicCalendar({ favorites }: { favorites: string[] }) {
  const __t = useT();
  const lang = useLang();
  const initial = favorites.filter((c): c is Ccy => (MAJORS as readonly string[]).includes(c));
  const [currencies, setCurrencies] = useState<Ccy[]>(initial.length ? initial : [...MAJORS]);
  const [impact, setImpact] = useState<Impact>("High + Medium");
  const box = useRef<HTMLDivElement>(null);
  const [blocked, setBlocked] = useState(false);

  // TradingView's loader only puts its iframe inside the script's parent when that parent
  // has the "tradingview-widget-container" class, replacing the "__widget" div. With any
  // other parent it adds a second div that our layout hid, so the calendar looked blank.
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    el.innerHTML = "";
    const widget = document.createElement("div");
    widget.className = "tradingview-widget-container__widget";
    el.appendChild(widget);
    const script = document.createElement("script");
    script.src = "https://s3.tradingview.com/external-embedding/embed-widget-events.js";
    script.async = true;
    script.type = "text/javascript";
    script.innerHTML = JSON.stringify({
      colorTheme: "dark",
      isTransparent: true,
      width: "100%",
      height: "100%",
      locale: lang,
      importanceFilter: IMPACT[impact],
      countryFilter: (currencies.length ? currencies : MAJORS).map((c) => COUNTRY[c]).join(","),
    });
    el.appendChild(script);
    // If no calendar appeared (ad blocker, offline), offer a link instead of an empty box.
    const check = setTimeout(() => setBlocked(!el.querySelector("iframe")), 10_000);
    return () => clearTimeout(check);
  }, [currencies, impact, lang]);

  const toggle = (c: Ccy) => setCurrencies((cur) => (cur.includes(c) ? cur.filter((x) => x !== c) : [...cur, c]));

  return (
    <Card
      title={__t("Economic calendar")}
      info={__t("Live economic events from TradingView, in your time zone. Filter by impact and currency.")}
      right={<Segmented label={__t("Impact")} options={IMPACTS} value={impact} onChange={setImpact} />}
    >
      <div className="pl-chips pl-cal-filters">
        {MAJORS.map((c) => (
          <button key={c} type="button" className={`pl-chip-toggle ${currencies.includes(c) ? "is-on" : ""}`} onClick={() => toggle(c)} aria-pressed={currencies.includes(c)}>
            <span aria-hidden>{CURRENCY_FLAGS[c]}</span> {c}
          </button>
        ))}
      </div>
      <div className="pl-tv">
        <div ref={box} className="tradingview-widget-container pl-tv-inner" />
        {blocked && (
          <p className="pl-tv-blocked">
            <T>{"The TradingView calendar didn't load. A content blocker may be stopping it."}</T>{" "}
            <a href="https://www.tradingview.com/economic-calendar/" target="_blank" rel="noopener noreferrer"><T>{"Open it on TradingView"}</T></a>{" "}
            <T>{"or use the PipLedger view."}</T>
          </p>
        )}
        <div className="tradingview-widget-copyright">
          <a href="https://www.tradingview.com/" rel="noopener nofollow" target="_blank"><T>{"Track all markets on TradingView"}</T></a>
        </div>
      </div>
    </Card>
  );
}

const SESSIONS = [
  { name: "Sydney", tz: "Australia/Sydney", open: 7, close: 16 },
  { name: "Tokyo", tz: "Asia/Tokyo", open: 9, close: 18 },
  { name: "London", tz: "Europe/London", open: 8, close: 17 },
  { name: "New York", tz: "America/New_York", open: 8, close: 17 },
];

function localParts(now: Date, tz: string) {
  const parts = new Intl.DateTimeFormat("en-US", { timeZone: tz, weekday: "short", hour: "numeric", minute: "numeric", hourCycle: "h23" }).formatToParts(now);
  const get = (t: string) => parts.find((p) => p.type === t)?.value ?? "";
  return { weekday: get("weekday"), hour: Number(get("hour")), minute: Number(get("minute")) };
}

/** Forex is closed from Friday 17:00 to Sunday 17:00 New York time. */
export function forexOpen(now: Date): boolean {
  const ny = localParts(now, "America/New_York");
  if (ny.weekday === "Sat") return false;
  if (ny.weekday === "Fri" && ny.hour >= 17) return false;
  if (ny.weekday === "Sun" && ny.hour < 17) return false;
  return true;
}

const subscribeClock = (cb: () => void) => {
  const id = setInterval(cb, 30_000);
  return () => clearInterval(id);
};
const minuteNow = () => Math.floor(Date.now() / 60_000);

/** Which trading sessions are open right now, DST-correct via each city's time zone. */
export function SessionClock() {
  const __t = useT();
  const minute = useSyncExternalStore(subscribeClock, minuteNow, () => 0);
  const tz = useTimeZone();
  const t = useT();
  const locale = useLocale();
  if (!minute) return <Card title={__t("Market sessions")}><div className="pl-sessions-clock" style={{ minHeight: 180 }} /></Card>;
  const now = new Date(minute * 60_000);
  const market = forexOpen(now);
  const hm = (ms: number) => new Date(ms).toLocaleTimeString(locale, { hour: "2-digit", minute: "2-digit", timeZone: tz });
  return (
    <Card title={__t("Market sessions")} info={__t("Main forex sessions in local market hours. Overlaps (London + New York) are usually the most liquid.")}
      right={<span className={`pl-pill ${market ? "pl-up" : "pl-down"}`}>{market ? <T>{"Forex open"}</T> : <T>{"Weekend: closed"}</T>}</span>}>
      <div className="pl-session-you">
        <span>{t("Your time")} · {zoneCity(tz)} ({offsetLabel(now.getTime(), tz)})</span>
        <b>{hm(now.getTime())}</b>
      </div>
      <ul className="pl-sessions-clock">
        {SESSIONS.map((s) => {
          const p = localParts(now, s.tz);
          const day = zonedParts(now.getTime(), s.tz);
          const openAt = wallTimeToMs(day.y, day.m, day.d, s.open, 0, s.tz);
          const closeAt = wallTimeToMs(day.y, day.m, day.d, s.close, 0, s.tz);
          const h = p.hour + p.minute / 60;
          const open = market && h >= s.open && h < s.close && p.weekday !== "Sat" && p.weekday !== "Sun";
          const progress = open ? (h - s.open) / (s.close - s.open) : 0;
          return (
            <li key={s.name} className={open ? "is-open" : ""}>
              <div className="pl-session-row">
                <span className="pl-session-dot" />
                <b>{<T>{s.name}</T>}</b>
                <em>{String(p.hour).padStart(2, "0")}:{String(p.minute).padStart(2, "0")} <T>{"local"}</T></em>
                <span className="pl-session-state">{open ? <T>{"Open"}</T> : <T>{"Closed"}</T>}</span>
              </div>
              <div className="pl-session-track"><span style={{ width: `${progress * 100}%` }} /></div>
              <small className="pl-session-hours">{hm(openAt)} – {hm(closeAt)} {t("your time")}</small>
            </li>
          );
        })}
      </ul>
    </Card>
  );
}
