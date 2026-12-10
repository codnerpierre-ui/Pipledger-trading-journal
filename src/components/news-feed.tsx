"use client";

import { useCallback, useEffect, useMemo, useState, useSyncExternalStore } from "react";
import type { NewsItem } from "@/app/api/news/route";
import { CURRENCY_FLAGS, MAJORS, type Ccy } from "@/lib/market";
import type { NewsGroup } from "@/lib/news-sources";
import { Card, Empty, Segmented } from "./dashboard/ui";
import "./dashboard/dashboard.css";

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
      <Card
        title="Market news"
        info="Headlines from InvestingLive, FXStreet, the Fed, ECB and Bank of England, and ING research. Tap a headline to read it on the source's site. Refreshes every 2 minutes."
        right={<Segmented label="Type" options={TABS} value={tab} onChange={setTab} />}
      >
        <div className="pl-news-tools">
          <input className="pl-input" placeholder="Search headlines…" value={query} onChange={(e) => setQuery(e.target.value)} aria-label="Search headlines" />
          <div className="pl-chips">
            {FILTERS.map((c) => (
              <button key={c} type="button" className={`pl-chip-toggle ${ccy.includes(c) ? "is-on" : ""}`} onClick={() => toggle(c)} aria-pressed={ccy.includes(c)}>
                {c in CURRENCY_FLAGS ? <span aria-hidden>{CURRENCY_FLAGS[c as Ccy]}</span> : <span aria-hidden>🥇</span>} {c}
              </button>
            ))}
            {favorites.length > 0 && ccy.join() !== favorites.join() && (
              <button type="button" className="pl-chip-toggle" onClick={() => setCcy(favorites)}>★ My currencies</button>
            )}
            {ccy.length > 0 && <button type="button" className="pl-chip-toggle" onClick={() => setCcy([])}>Clear</button>}
          </div>
        </div>

        {load.state === "loading" ? (
          <div className="pl-news-list">{Array.from({ length: 6 }, (_, i) => <div key={i} className="pl-news-skel pl-shimmer" />)}</div>
        ) : load.state === "error" ? (
          <Empty>News is unavailable right now. Try again in a minute.</Empty>
        ) : filtered.length === 0 ? (
          <Empty>No headlines match these filters.</Empty>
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
                        {fresh && <span className="pl-news-new">NEW</span>}
                        <time dateTime={it.date ?? undefined}>{ago(it.date, nowMin)}</time>
                      </div>
                      <h3>{it.title}</h3>
                      {it.summary && <p>{it.summary}</p>}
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
              <button type="button" className="pl-btn pl-btn-block pl-news-more" onClick={() => setLimit((l) => l + 40)}>Show more</button>
            )}
          </>
        )}
        {load.state === "ready" && (
          <div className="pl-news-foot">
            Sources: {load.sources.map((s) => `${s.name}${s.ok ? "" : " (offline)"}`).join(" · ")}. Headlines belong to their publishers.
          </div>
        )}
      </Card>

      <div className="pl-stack">
        <SideList title="Central bank watch" info="Latest from the Fed, ECB, Bank of England and InvestingLive's central bank desk." items={cb} nowMin={nowMin} />
        <SideList title="Bank research" info="FX and macro research from ING THINK and FXStreet analysis." items={research} nowMin={nowMin} />
      </div>
    </div>
  );
}

function SideList({ title, info, items, nowMin }: { title: string; info: string; items: NewsItem[]; nowMin: number }) {
  return (
    <Card title={title} info={info}>
      {items.length === 0 ? (
        <Empty>Nothing yet.</Empty>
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

