"use client";

import Link from "next/link";
import { useEffect, useMemo, useRef, useState } from "react";
import { reasonLabel } from "@/lib/discipline-form";
import type { CalEvent } from "@/lib/econ-calendar";
import { GRADES, MOODS, addDays, dayKey, tradeDay, weekDays, weekStart, weekStats, type DayEntry, type EntryKind, type ReviewTrade, type WeekEntry } from "@/lib/review";
import { T, useLocale, useT, useTimeZone } from "./prefs";

type Entries = Record<string, Record<string, unknown>>; // "day:2026-12-10" → data
type Save = "idle" | "saving" | "saved" | "error";

const money = (v: number) => `${v > 0 ? "+" : v < 0 ? "−" : ""}$${Math.abs(v).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const tone = (v: number | null | undefined) => (v == null ? "" : v > 0 ? "pl-up" : v < 0 ? "pl-down" : "");
const MOOD_ICON: Record<string, string> = { calm: "😌", focused: "🎯", confident: "💪", tired: "😴", anxious: "😟", frustrated: "😤", overconfident: "🚀" };

function Field({ label, hint, value, onChange, rows = 3 }: { label: string; hint?: string; value: string; onChange: (v: string) => void; rows?: number }) {
  const tr = useT();
  return (
    <label className="pl-rv-field">
      <span>{tr(label)}</span>
      <textarea className="pl-input" rows={rows} value={value} placeholder={hint ? tr(hint) : undefined} onChange={(e) => onChange(e.target.value)} maxLength={4000} />
    </label>
  );
}

export function ReviewView({ trades }: { trades: ReviewTrade[] }) {
  const tr = useT();
  const tz = useTimeZone();
  const locale = useLocale();
  const [view, setView] = useState<EntryKind>("day");
  const [date, setDate] = useState<string | null>(null);
  const [entries, setEntries] = useState<Entries>({});
  const [loadedWeek, setLoadedWeek] = useState<string | null>(null);
  const [save, setSave] = useState<Save>("idle");
  const [events, setEvents] = useState<CalEvent[] | null>(null);
  const timers = useRef(new Map<string, ReturnType<typeof setTimeout>>());
  // The latest entries, for saving without side effects inside state updates.
  const current = useRef<Entries>({});
  const putEntries = (next: Entries) => { current.current = next; setEntries(next); };

  // Start on today (or the day in the URL), in the trader's time zone.
  useEffect(() => {
    const q = new URLSearchParams(window.location.search);
    const d = q.get("d");
    const id = setTimeout(() => {
      setDate(d && /^\d{4}-\d{2}-\d{2}$/.test(d) ? d : dayKey(Date.now(), tz));
      if (q.get("view") === "week") setView("week");
    }, 0);
    return () => clearTimeout(id);
  }, [tz]);
  useEffect(() => {
    if (date) window.history.replaceState(null, "", `/review?view=${view}&d=${date}`);
  }, [view, date]);

  const monday = date ? weekStart(date) : null;
  // Everything saved for the week on screen (its days and the week itself).
  useEffect(() => {
    if (!monday || loadedWeek === monday) return;
    let alive = true;
    fetch(`/api/review?from=${monday}&to=${addDays(monday, 6)}`)
      .then((r) => (r.ok ? r.json() : { entries: [] }))
      .then((j) => {
        if (!alive) return;
        const next: Entries = {};
        for (const e of j.entries ?? []) next[`${e.kind}:${e.date}`] = e.data ?? {};
        putEntries({ ...current.current, ...next });
        setLoadedWeek(monday);
      })
      .catch(() => {});
    return () => { alive = false; };
  }, [monday, loadedWeek]);

  // This week's and next week's releases, for "News today".
  useEffect(() => {
    if (view !== "day" || events) return;
    fetch("/api/calendar").then((r) => (r.ok ? r.json() : { events: [] })).then((j) => setEvents(j.events ?? [])).catch(() => setEvents([]));
  }, [view, events]);

  const update = (kind: EntryKind, d: string, patch: Record<string, unknown>) => {
    const key = `${kind}:${d}`;
    const data = { ...(current.current[key] ?? {}), ...patch };
    putEntries({ ...current.current, [key]: data });
    const prev = timers.current.get(key);
    if (prev) clearTimeout(prev);
    setSave("saving");
    timers.current.set(key, setTimeout(async () => {
      timers.current.delete(key);
      try {
        const r = await fetch("/api/review", { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ kind, date: d, data }) });
        setSave(r.ok ? "saved" : "error");
      } catch {
        setSave("error");
      }
    }, 900));
  };

  // Leaving the page: send anything still waiting to be saved.
  useEffect(() => {
    const flush = () => {
      for (const [key, id] of timers.current) {
        clearTimeout(id);
        const [kind, d] = key.split(":");
        fetch("/api/review", { method: "PUT", keepalive: true, headers: { "Content-Type": "application/json" }, body: JSON.stringify({ kind, date: d, data: current.current[key] ?? {} }) });
      }
      timers.current.clear();
    };
    window.addEventListener("pagehide", flush);
    return () => { window.removeEventListener("pagehide", flush); flush(); };
  }, []);

  const label = (key: string, opts: Intl.DateTimeFormatOptions) => new Date(`${key}T12:00:00Z`).toLocaleDateString(locale ?? "en-US", { ...opts, timeZone: "UTC" });
  const today = dayKey(Date.now(), tz);
  const byDay = useMemo(() => {
    const m = new Map<string, ReviewTrade[]>();
    for (const t of trades) { const k = tradeDay(t, tz); m.set(k, [...(m.get(k) ?? []), t]); }
    return m;
  }, [trades, tz]);

  if (!date || !monday) return <div className="pl-shimmer" style={{ height: 520, borderRadius: 16 }} />;

  const step = (n: number) => { setDate(addDays(date, view === "week" ? n * 7 : n)); setSave("idle"); };
  const saveNote = save === "saving" ? tr("Saving…") : save === "saved" ? `✓ ${tr("Saved")}` : save === "error" ? tr("Not saved — check your connection") : "";

  const bar = (
    <div className="pl-rv-bar">
      <div className="pl-live-mode" role="tablist" aria-label={tr("View")}>
        <button type="button" role="tab" aria-selected={view === "day"} className={view === "day" ? "is-on" : ""} onClick={() => setView("day")}><T>{"Day"}</T></button>
        <button type="button" role="tab" aria-selected={view === "week"} className={view === "week" ? "is-on" : ""} onClick={() => setView("week")}><T>{"Week"}</T></button>
      </div>
      <div className="pl-rv-nav">
        <button type="button" className="pl-btn" onClick={() => step(-1)} aria-label={tr("Previous")}>‹</button>
        <b>{view === "day" ? label(date, { weekday: "long", month: "long", day: "numeric" }) : `${label(monday, { month: "short", day: "numeric" })} – ${label(addDays(monday, 6), { month: "short", day: "numeric", year: "numeric" })}`}</b>
        <button type="button" className="pl-btn" onClick={() => step(1)} aria-label={tr("Next")}>›</button>
        {(view === "day" ? date !== today : monday !== weekStart(today)) && <button type="button" className="pl-btn" onClick={() => setDate(today)}>{view === "day" ? tr("Today") : tr("This week")}</button>}
      </div>
      <span className={`pl-rv-save is-${save}`} aria-live="polite">{saveNote}</span>
    </div>
  );

  if (view === "day") {
    const e = (entries[`day:${date}`] ?? {}) as DayEntry;
    const set = (patch: Partial<DayEntry>) => update("day", date, patch);
    const dayTrades = byDay.get(date) ?? [];
    const closed = dayTrades.filter((t) => t.status === "CLOSED");
    const net = closed.reduce((a, t) => a + (t.pnl ?? 0), 0);
    const todays = (events ?? []).filter((ev) => (ev.impact === "high" || ev.impact === "medium") && dayKey(ev.time, tz) === date).slice(0, 14);
    const time = (iso: string) => new Date(iso).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit", timeZone: tz });
    return (
      <div className="pl-rv">
        {bar}
        <section className="pl-card">
          <div className="pl-card-head"><div className="pl-card-title">☀️ <T>{"Before the session"}</T></div></div>
          <div className="pl-rv-chips" role="group" aria-label={tr("How do you feel?")}>
            <span>{tr("How do you feel?")}</span>
            {MOODS.map((m) => (
              <button key={m} type="button" className={e.mood === m ? "is-on" : ""} aria-pressed={e.mood === m} onClick={() => set({ mood: e.mood === m ? undefined : m })}>
                {MOOD_ICON[m]} {tr(m[0].toUpperCase() + m.slice(1))}
              </button>
            ))}
          </div>
          <div className="pl-rv-grid">
            <Field label="Market bias" hint="e.g. USD strong after CPI; looking for EURUSD shorts" value={e.bias ?? ""} onChange={(v) => set({ bias: v })} />
            <Field label="Key levels" hint="e.g. EURUSD 1.0850 support, 1.0920 weekly high" value={e.levels ?? ""} onChange={(v) => set({ levels: v })} />
          </div>
          <div className="pl-rv-news">
            <span className="pl-rv-label"><T>{"News today"}</T></span>
            {events == null ? <p className="pl-rv-muted"><T>{"Loading…"}</T></p>
              : todays.length === 0 ? <p className="pl-rv-muted"><T>{"No high or medium impact releases on the calendar for this day."}</T></p>
              : (
                <ul>
                  {todays.map((ev) => (
                    <li key={ev.id}>
                      <i className={`pl-rv-impact is-${ev.impact}`} aria-label={tr(ev.impact)} />
                      <b>{ev.allDay ? tr("All day") : time(ev.time)}</b>
                      <em>{ev.currency}</em>
                      <span><T>{ev.title}</T></span>
                      {ev.forecast && <small>{tr("F")}: {ev.forecast}</small>}
                    </li>
                  ))}
                </ul>
              )}
            <Field label="News notes" hint="What could move your pairs, and when to stay out" value={e.news ?? ""} onChange={(v) => set({ news: v })} rows={2} />
          </div>
          <Field label="Plan and rules for today" hint="Setups you'll take, max trades, max loss, when you stop" value={e.plan ?? ""} onChange={(v) => set({ plan: v })} />
        </section>

        <section className="pl-card">
          <div className="pl-card-head">
            <div className="pl-card-title">📒 <T>{"Trades"}</T></div>
            {closed.length > 0 && <b className={tone(net)}>{money(net)}</b>}
          </div>
          {dayTrades.length === 0 ? (
            <p className="pl-rv-muted"><T>{"No trades on this day."}</T> <Link href="/trades/new" className="pl-link"><T>{"Log a trade"}</T></Link></p>
          ) : (
            <ul className="pl-rv-trades">
              {dayTrades.map((t) => (
                <li key={t.id}>
                  <span className={`pl-imp-side is-${String(t.direction).toLowerCase()}`}>{String(t.direction).toUpperCase() === "LONG" ? tr("Buy") : tr("Sell")}</span>
                  <b>{t.pair}</b>
                  <span className="pl-rv-muted">{t.setup ? t.setup : ""}{t.ruleBreaks?.length ? ` · ${t.ruleBreaks.map((r) => tr(reasonLabel(r))).join(", ")}` : ""}</span>
                  <b className={tone(t.pnl)}>{t.status === "OPEN" ? tr("Open") : money(t.pnl ?? 0)}</b>
                  <Link href={`/chart?trade=${t.id}`} className="pl-link"><T>{"Chart"}</T></Link>
                </li>
              ))}
            </ul>
          )}
        </section>

        <section className="pl-card">
          <div className="pl-card-head"><div className="pl-card-title">🌙 <T>{"After the session"}</T></div></div>
          <div className="pl-rv-grid">
            <Field label="What went well" value={e.went ?? ""} onChange={(v) => set({ went: v })} />
            <Field label="Mistakes" value={e.mistakes ?? ""} onChange={(v) => set({ mistakes: v })} />
          </div>
          <Field label="Lessons for tomorrow" value={e.lessons ?? ""} onChange={(v) => set({ lessons: v })} />
          <div className="pl-rv-chips" role="group" aria-label={tr("Grade your day")}>
            <span>{tr("Grade your day")}</span>
            {GRADES.map((g) => (
              <button key={g} type="button" className={`is-grade ${e.grade === g ? "is-on" : ""}`} aria-pressed={e.grade === g} onClick={() => set({ grade: e.grade === g ? undefined : g })}>{g}</button>
            ))}
            <small className="pl-rv-muted"><T>{"Grade how well you followed your plan, not the P/L."}</T></small>
          </div>
        </section>
      </div>
    );
  }

  // Week
  const w = (entries[`week:${monday}`] ?? {}) as WeekEntry;
  const setW = (patch: Partial<WeekEntry>) => update("week", monday, patch);
  const stats = weekStats(trades, monday, tz);
  const s = stats.summary;
  const maxAbs = Math.max(1, ...stats.byDay.map((d) => Math.abs(d.net)));
  const dayNotes = weekDays(monday).map((d) => ({ d, e: (entries[`day:${d}`] ?? {}) as DayEntry })).filter((x) => x.e.lessons || x.e.mistakes || x.e.grade);

  return (
    <div className="pl-rv">
      {bar}
      <section className="pl-card">
        <div className="pl-imp-kpis pl-rv-kpis">
          <span><em><T>{"Trades"}</T></em><b>{s.closedTrades}</b></span>
          <span><em><T>{"Win rate"}</T></em><b>{s.winRate == null ? "—" : `${Math.round(s.winRate * 100)}%`}</b></span>
          <span><em><T>{"Net P/L"}</T></em><b className={tone(s.netPnl)}>{money(s.netPnl)}</b></span>
          <span><em><T>{"Profit factor"}</T></em><b>{s.profitFactor == null ? (s.wins ? "∞" : "—") : s.profitFactor.toFixed(2)}</b></span>
          <span><em><T>{"Avg R"}</T></em><b className={tone(s.avgR)}>{s.avgR == null ? "—" : `${s.avgR > 0 ? "+" : ""}${s.avgR.toFixed(2)}`}</b></span>
          <span><em><T>{"Followed plan"}</T></em><b>{stats.followedPlan == null ? "—" : `${Math.round(stats.followedPlan * 100)}%`}</b></span>
        </div>
        <div className="pl-rv-days">
          {stats.byDay.map((d) => {
            const e = (entries[`day:${d.day}`] ?? {}) as DayEntry;
            return (
              <button key={d.day} type="button" className="pl-rv-day" onClick={() => { setDate(d.day); setView("day"); }}>
                <span className="pl-rv-day-bar"><i className={d.net >= 0 ? "is-up" : "is-down"} style={{ height: `${(Math.abs(d.net) / maxAbs) * 100}%` }} /></span>
                <b className={tone(d.net)}>{d.trades ? money(d.net) : "—"}</b>
                <small>{label(d.day, { weekday: "short" })}</small>
                <span className="pl-rv-day-tags">{e.mood ? MOOD_ICON[e.mood] : ""}{e.grade ? <em>{e.grade}</em> : null}</span>
              </button>
            );
          })}
        </div>
      </section>

      <div className="pl-rv-cols">
        <section className="pl-card">
          <div className="pl-card-head"><div className="pl-card-title"><T>{"Highlights"}</T></div></div>
          <dl className="pl-rv-dl">
            <div><dt><T>{"Best trade"}</T></dt><dd>{stats.best ? <><b>{stats.best.pair}</b> <span className="pl-up">{money(stats.best.pnl ?? 0)}</span></> : "—"}</dd></div>
            <div><dt><T>{"Worst trade"}</T></dt><dd>{stats.worst ? <><b>{stats.worst.pair}</b> <span className="pl-down">{money(stats.worst.pnl ?? 0)}</span></> : "—"}</dd></div>
            <div><dt><T>{"By pair"}</T></dt><dd>{stats.byPair.length ? stats.byPair.slice(0, 5).map((p) => <span key={p.pair} className="pl-rv-pill"><b>{p.pair}</b> <span className={tone(p.net)}>{money(p.net)}</span></span>) : "—"}</dd></div>
            <div><dt><T>{"Broken rules"}</T></dt><dd>{stats.ruleBreaks.length ? stats.ruleBreaks.map((r) => <span key={r.slug} className="pl-rv-pill is-warn">{tr(reasonLabel(r.slug))} ×{r.count}</span>) : <span className="pl-up">✓ <T>{"None"}</T></span>}</dd></div>
          </dl>
        </section>
        <section className="pl-card">
          <div className="pl-card-head"><div className="pl-card-title"><T>{"From your days"}</T></div></div>
          {dayNotes.length === 0 ? <p className="pl-rv-muted"><T>{"Lessons and mistakes you write in your daily reviews show up here."}</T></p> : (
            <ul className="pl-rv-notes">
              {dayNotes.map(({ d, e }) => (
                <li key={d}>
                  <b>{label(d, { weekday: "short", month: "short", day: "numeric" })}{e.grade ? ` · ${e.grade}` : ""}</b>
                  {e.mistakes && <p><em><T>{"Mistakes"}</T>:</em> {e.mistakes}</p>}
                  {e.lessons && <p><em><T>{"Lessons"}</T>:</em> {e.lessons}</p>}
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>

      <section className="pl-card">
        <div className="pl-card-head"><div className="pl-card-title">🗓️ <T>{"Weekly review"}</T></div></div>
        <div className="pl-rv-grid">
          <Field label="What worked" value={w.worked ?? ""} onChange={(v) => setW({ worked: v })} />
          <Field label="What didn't" value={w.didnt ?? ""} onChange={(v) => setW({ didnt: v })} />
          <Field label="Lessons" value={w.lessons ?? ""} onChange={(v) => setW({ lessons: v })} />
          <Field label="Focus for next week" hint="One or two things to do better" value={w.focus ?? ""} onChange={(v) => setW({ focus: v })} />
        </div>
        <div className="pl-rv-chips" role="group" aria-label={tr("Rate your week")}>
          <span>{tr("Rate your week")}</span>
          {[1, 2, 3, 4, 5].map((n) => (
            <button key={n} type="button" className={`is-star ${(w.rating ?? 0) >= n ? "is-on" : ""}`} aria-pressed={w.rating === n} aria-label={`${n}/5`} onClick={() => setW({ rating: w.rating === n ? undefined : n })}>★</button>
          ))}
        </div>
      </section>
    </div>
  );
}
