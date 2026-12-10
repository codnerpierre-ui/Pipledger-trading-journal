"use client";

import { useCallback, useEffect, useMemo, useState, useSyncExternalStore } from "react";
import type { NewsItem } from "@/app/api/news/route";
import type { SquawkItem } from "@/lib/squawk";
import { CURRENCY_FLAGS, MAJORS, type Ccy } from "@/lib/market";
import type { NewsGroup } from "@/lib/news-sources";
import { Card, Empty, Segmented } from "./dashboard/ui";
import "./dashboard/dashboard.css";
import { T, useT } from "./prefs";

type Load = { state: "loading" } | { state: "error" } | { state: "ready"; items: NewsItem[]; sources: { id: string; name: string; ok: boolean; count: number }[]; fetchedAt: string };

const TABS = ["All", "Live news", "Central banks", "Research"] as const;
type Tab = (typeof TABS)[number];
const TAB_GROUP: Record<Tab, NewsGroup | null> = { All: null, "Live news": "news", "Central banks": "centralbank", Research: "research" };
const FILTERS = [...MAJORS, "XAU"] as const;

const subscribeMinute = (cb: () => void) => {
  const id = setInterval(cb, 30_000);
  return () => clearInterval(id);
};
const nowMinute = () => Math.floor(Date.now() / 60_000);

function ago(iso: string | null, nowMin: number): string {
  if (!iso || !nowMin) return "";
  const m = nowMin - Math.floor(Date.parse(iso) / 60_000);
  if (m < 1) return "just now";
  if (m < 60) return `${m}m ago`;
  if (m < 24 * 60) return `${Math.floor(m / 60)}h ago`;
  return new Date(iso).toLocaleDateString("en-US", { month: "short", day: "numeric" });
}

/** Live headlines from InvestingLive, FXStreet, central banks and bank research, refreshed every 2 minutes. */
export function NewsFeed({ favorites }: { favorites: string[] }) {
  const __t = useT();
  const [load, setLoad] = useState<Load>({ state: "loading" });
  const [tab, setTab] = useState<Tab>("All");
  const [ccy, setCcy] = useState<string[]>([]);
  const [query, setQuery] = useState("");
  const [limit, setLimit] = useState(40);
  const nowMin = useSyncExternalStore(subscribeMinute, nowMinute, () => 0);

  const refresh = useCallback(async () => {
    try {
      const r = await fetch("/api/news");
      if (!r.ok) throw new Error(String(r.status));
      const json = await r.json();
      setLoad({ state: "ready", ...json });
    } catch {
      setLoad((l) => (l.state === "ready" ? l : { state: "error" }));
    }
  }, []);

  useEffect(() => {
    // Defer the first load to a timer so it isn't a synchronous setState in the effect body.
    const first = setTimeout(refresh, 0);
    const id = setInterval(refresh, 120_000);
    return () => {
      clearTimeout(first);
      clearInterval(id);
    };
  }, [refresh]);

  const items = useMemo(() => (load.state === "ready" ? load.items : []), [load]);
  const filtered = useMemo(() => {
    const g = TAB_GROUP[tab];
    const q = query.trim().toLowerCase();
    return items.filter(
      (it) =>
        (!g || it.group === g) &&
        (ccy.length === 0 || it.currencies.some((c) => ccy.includes(c))) &&
        (!q || it.title.toLowerCase().includes(q) || it.summary.toLowerCase().includes(q)),
    );
  }, [items, tab, ccy, query]);

  const toggle = (c: string) => setCcy((cur) => (cur.includes(c) ? cur.filter((x) => x !== c) : [...cur, c]));
  const cb = items.filter((i) => i.group === "centralbank").slice(0, 6);
  const research = items.filter((i) => i.group === "research").slice(0, 6);

  return (
    <div className="pl-grid pl-news-layout">
      <div className="pl-stack">
      <LiveSquawk favorites={favorites} />
      <Card
        title={__t("Market news")}
        info={__t("Headlines from InvestingLive, FXStreet, the Fed, ECB and Bank of England, and ING research. Tap a headline to read it on the source's site. Refreshes every 2 minutes.")}
        right={<Segmented label={__t("Type")} options={TABS} value={tab} onChange={setTab} />}
      >
        <div className="pl-news-tools">
          <input className="pl-input" placeholder={__t("Search headlines…")} value={query} onChange={(e) => setQuery(e.target.value)} aria-label={__t("Search headlines")} />
          <div className="pl-chips">
            {FILTERS.map((c) => (
              <button key={c} type="button" className={`pl-chip-toggle ${ccy.includes(c) ? "is-on" : ""}`} onClick={() => toggle(c)} aria-pressed={ccy.includes(c)}>
                {c in CURRENCY_FLAGS ? <span aria-hidden>{CURRENCY_FLAGS[c as Ccy]}</span> : <span aria-hidden>🥇</span>} {c}
              </button>
            ))}
            {favorites.length > 0 && ccy.join() !== favorites.join() && (
              <button type="button" className="pl-chip-toggle" onClick={() => setCcy(favorites)}><T>{"★ My currencies"}</T></button>
            )}
            {ccy.length > 0 && <button type="button" className="pl-chip-toggle" onClick={() => setCcy([])}><T>{"Clear"}</T></button>}
          </div>
        </div>

        {load.state === "loading" ? (
          <div className="pl-news-list">{Array.from({ length: 6 }, (_, i) => <div key={i} className="pl-news-skel pl-shimmer" />)}</div>
        ) : load.state === "error" ? (
          <Empty><T>{"News is unavailable right now. Try again in a minute."}</T></Empty>
        ) : filtered.length === 0 ? (
          <Empty><T>{"No headlines match these filters."}</T></Empty>
        ) : (
          <>
            <ul className="pl-news-list">
              {filtered.slice(0, limit).map((it) => {
                const fresh = it.date && nowMin && nowMin - Date.parse(it.date) / 60_000 < 30;
                return (
                  <li key={it.id} className={`pl-news-item is-${it.group} ${fresh ? "is-fresh" : ""}`}>
                    <a href={it.link} target="_blank" rel="noopener noreferrer">
                      <div className="pl-news-meta">
                        <span className={`pl-news-src is-${it.group}`}>{it.sourceName}</span>
                        {fresh && <span className="pl-news-new"><T>{"NEW"}</T></span>}
                        <time dateTime={it.date ?? undefined}>{ago(it.date, nowMin)}</time>
                      </div>
                      <h3>{it.title}</h3>
                      {it.summary && <p>{<T>{it.summary}</T>}</p>}
                      {it.currencies.length > 0 && (
                        <div className="pl-news-ccy">
                          {it.currencies.map((c) => <span key={c}>{c}</span>)}
                        </div>
                      )}
                    </a>
                  </li>
                );
              })}
            </ul>
            {filtered.length > limit && (
              <button type="button" className="pl-btn pl-btn-block pl-news-more" onClick={() => setLimit((l) => l + 40)}><T>{"Show more"}</T></button>
            )}
          </>
        )}
        {load.state === "ready" && (
          <div className="pl-news-foot">
            <T>{"Sources:"}</T>{" "}{load.sources.map((s) => `${s.name}${s.ok ? "" : " (offline)"}`).join(" · ")}<T>{". Headlines belong to their publishers."}</T>
          </div>
        )}
      </Card>
      </div>

      <div className="pl-stack">
        <SideList title={__t("Central bank watch")} info={__t("Latest from the Fed, ECB, Bank of England and InvestingLive's central bank desk.")} items={cb} nowMin={nowMin} />
        <SideList title={__t("Bank research")} info={__t("FX and macro research from ING THINK and FXStreet analysis.")} items={research} nowMin={nowMin} />
      </div>
    </div>
  );
}

function SideList({ title, info, items, nowMin }: { title: string; info: string; items: NewsItem[]; nowMin: number }) {
  return (
    <Card title={title} info={info}>
      {items.length === 0 ? (
        <Empty><T>{"Nothing yet."}</T></Empty>
      ) : (
        <ul className="pl-side-news">
          {items.map((it) => (
            <li key={it.id}>
              <a href={it.link} target="_blank" rel="noopener noreferrer">
                <b>{it.title}</b>
                <em>{it.sourceName} · {ago(it.date, nowMin)}</em>
              </a>
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}


type Wire = { state: "loading" } | { state: "error" } | { state: "ready"; items: SquawkItem[]; sources: { id: string; name: string; home: string; ok: boolean }[]; at: number };

const subscribeSecond = (cb: () => void) => {
  const id = setInterval(cb, 1000);
  return () => clearInterval(id);
};
const nowSecond = () => Math.floor(Date.now() / 1000);
const clock = (iso: string | null) => (iso ? new Date(iso).toLocaleTimeString(undefined, { hour: "2-digit", minute: "2-digit", second: "2-digit", hour12: false }) : "");

/** A short two-tone chime for new headlines (Web Audio, no file to download). */
function chime(ctx: AudioContext) {
  const t = ctx.currentTime;
  [880, 1320].forEach((f, i) => {
    const o = ctx.createOscillator();
    const g = ctx.createGain();
    o.frequency.value = f;
    g.gain.setValueAtTime(0.0001, t + i * 0.12);
    g.gain.exponentialRampToValueAtTime(0.12, t + i * 0.12 + 0.01);
    g.gain.exponentialRampToValueAtTime(0.0001, t + i * 0.12 + 0.25);
    o.connect(g).connect(ctx.destination);
    o.start(t + i * 0.12);
    o.stop(t + i * 0.12 + 0.3);
  });
}

/** FinancialJuice-style real-time wire, polled every 15 seconds while the tab is visible. */
function LiveSquawk({ favorites }: { favorites: string[] }) {
  const __t = useT();
  const [wire, setWire] = useState<Wire>({ state: "loading" });
  const [mine, setMine] = useState(false);
  const [onlyKey, setOnlyKey] = useState(false);
  const [audio, setAudio] = useState<AudioContext | null>(null);
  const [seen, setSeen] = useState<{ ids: Set<string>; fresh: Set<string> }>({ ids: new Set(), fresh: new Set() });
  const now = useSyncExternalStore(subscribeSecond, nowSecond, () => 0);

  const refresh = useCallback(async () => {
    if (document.visibilityState !== "visible") return;
    try {
      const r = await fetch("/api/news/live");
      if (!r.ok) throw new Error(String(r.status));
      const json = await r.json();
      setWire({ state: "ready", items: json.items, sources: json.sources, at: Date.now() });
    } catch {
      setWire((w) => (w.state === "ready" ? w : { state: "error" }));
    }
  }, []);

  useEffect(() => {
    const first = setTimeout(refresh, 0);
    const id = setInterval(refresh, 15_000);
    const onShow = () => document.visibilityState === "visible" && refresh();
    document.addEventListener("visibilitychange", onShow);
    return () => {
      clearTimeout(first);
      clearInterval(id);
      document.removeEventListener("visibilitychange", onShow);
    };
  }, [refresh]);

  // Work out which headlines arrived since the last refresh (none on the first load).
  const items = useMemo(() => (wire.state === "ready" ? wire.items : []), [wire]);
  if (wire.state === "ready" && items.some((it) => !seen.ids.has(it.id))) {
    const first = seen.ids.size === 0;
    const fresh = new Set(first ? [] : items.filter((it) => !seen.ids.has(it.id)).map((it) => it.id));
    setSeen({ ids: new Set([...seen.ids, ...items.map((it) => it.id)]), fresh });
  }

  const shown = items.filter((it) => (!mine || favorites.length === 0 || it.currencies.some((c) => favorites.includes(c))) && (!onlyKey || it.important || it.release));
  const freshCount = shown.filter((it) => seen.fresh.has(it.id)).length;

  // Chime once per batch of new headlines.
  useEffect(() => {
    if (audio && freshCount > 0) chime(audio);
  }, [audio, freshCount, seen]);

  const age = wire.state === "ready" && now ? Math.max(0, now - Math.floor(wire.at / 1000)) : null;
  const toggleSound = () => {
    if (audio) {
      audio.close();
      setAudio(null);
    } else {
      const ctx = new AudioContext();
      chime(ctx);
      setAudio(ctx);
    }
  };

  return (
    <Card
      title={__t("Live squawk")}
      info={__t("Real-time market headlines from FinancialJuice and InvestingLive, checked every 15 seconds. Data releases show the actual vs forecast and the usual reading for the currency. Tap a line to open it on the source's site.")}
      right={
        <span className="pl-squawk-status">
          <span className={`pl-live-dot ${wire.state === "ready" ? "is-on" : ""}`} aria-hidden />
          {wire.state === "ready" ? (age != null && age < 3 ? <T>{"LIVE"}</T> : <T>{`LIVE · ${age}s`}</T>) : wire.state === "error" ? <T>{"OFFLINE"}</T> : "…"}
        </span>
      }
    >
      <div className="pl-chips pl-squawk-tools">
        {favorites.length > 0 && (
          <button type="button" className={`pl-chip-toggle ${mine ? "is-on" : ""}`} onClick={() => setMine((v) => !v)} aria-pressed={mine}><T>{"★ My currencies"}</T></button>
        )}
        <button type="button" className={`pl-chip-toggle ${onlyKey ? "is-on" : ""}`} onClick={() => setOnlyKey((v) => !v)} aria-pressed={onlyKey}><T>{"Key only"}</T></button>
        <button type="button" className={`pl-chip-toggle ${audio ? "is-on" : ""}`} onClick={toggleSound} aria-pressed={Boolean(audio)}>{audio ? <T>{"🔔 Sound on"}</T> : <T>{"🔕 Sound off"}</T>}</button>
      </div>
      {wire.state === "loading" ? (
        <div className="pl-squawk">{Array.from({ length: 6 }, (_, i) => <div key={i} className="pl-news-skel pl-shimmer" style={{ height: 34 }} />)}</div>
      ) : wire.state === "error" ? (
        <Empty><T>{"The live wire is unavailable right now. Retrying every 15 seconds."}</T></Empty>
      ) : shown.length === 0 ? (
        <Empty><T>{"No headlines match these filters."}</T></Empty>
      ) : (
        <ol className="pl-squawk" aria-live="polite">
          {shown.slice(0, 80).map((it) => {
            const o = it.release?.outlook;
            return (
              <li key={it.id} className={`${it.important ? "is-key" : ""} ${seen.fresh.has(it.id) ? "is-fresh" : ""}`}>
                <a href={it.link} target="_blank" rel="noopener noreferrer">
                  <time dateTime={it.date ?? undefined}>{clock(it.date)}</time>
                  <span className="pl-squawk-src" title={it.source}>{it.sourceShort}</span>
                  <span className="pl-squawk-text">
                    {it.release ? (
                      <>
                        <b>{it.release.event}</b>
                        <span className="pl-squawk-nums">
                          <em className={o ? `is-${o.bias}` : ""}><T>{"Actual"}</T>{" "}{it.release.actual}{o?.dir === "higher" ? " ▲" : o?.dir === "lower" ? " ▼" : ""}</em>
                          {it.release.forecast && <span><T>{"Fcst"}</T>{" "}{it.release.forecast}</span>}
                          {it.release.previous && <span><T>{"Prev"}</T>{" "}{it.release.previous}</span>}
                          {o && o.bias !== "neutral" && it.currencies[0] && <i className={`is-${o.bias}`}>{it.currencies[0]} {o.bias}</i>}
                        </span>
                      </>
                    ) : (
                      <T>{it.text}</T>
                    )}
                  </span>
                  {it.currencies.length > 0 && !it.release && <span className="pl-squawk-ccy">{it.currencies.slice(0, 3).join(" ")}</span>}
                </a>
              </li>
            );
          })}
        </ol>
      )}
      {wire.state === "ready" && (
        <div className="pl-news-foot">
          {wire.sources.map((s, i) => (
            <span key={s.id}>{i > 0 && " · "}<a href={s.home} target="_blank" rel="noopener noreferrer">{<T>{s.name}</T>}</a>{s.ok ? "" : <T>{" (offline)"}</T>}</span>
          ))}
          <T>{". Headlines belong to their publishers."}</T>
        </div>
      )}
    </Card>
  );
}
