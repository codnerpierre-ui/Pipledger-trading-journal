"use client";

import { useCallback, useEffect, useMemo, useState, useSyncExternalStore, type CSSProperties } from "react";
import {
  CORRELATION_PAIRS,
  CURRENCY_FLAGS,
  MAJORS,
  correlationLabel,
  correlationMatrix,
  currencyIndex,
  currencyStrength,
  pairChange,
  pairPrice,
  splitPair,
  type Ccy,
  type RateDay,
} from "@/lib/market";
import {
  CORR_WINDOW,
  FEEDS,
  INDEX_WINDOW,
  MTF_LOOKBACK,
  STRENGTH_LOOKBACK,
  TF_FEED,
  TIMEFRAMES,
  latest,
  toBars,
  withLive,
  type Feed,
  type FeedData,
  type Timeframe,
} from "@/lib/live-market";
import { createPortal } from "react-dom";
import { niceTicks } from "./dashboard/charts";
import { Card, Empty, Segmented, useSize } from "./dashboard/ui";
import "./dashboard/dashboard.css";
import { T, useT } from "./prefs";

export const CCY_COLORS: Record<Ccy, string> = {
  USD: "#60a5fa", EUR: "#a78bfa", GBP: "#f472b6", JPY: "#f87171", AUD: "#fbbf24", NZD: "#34d399", CAD: "#fb923c", CHF: "#22d3ee",
};

type Load = { state: "loading" } | { state: "error"; message: string } | { state: "ready"; days: RateDay[]; source: string };
type FeedState = { data: FeedData | null; error: boolean; at: number };

const pct = (v: number | null, dp = 2) => (v == null ? "–" : `${v > 0 ? "+" : ""}${v.toFixed(dp)}%`);
/** "Dec 9, 2026" for daily bars, "Dec 9, 14:05" for intraday ones (viewer's time zone). */
const fmtDate = (d: string) =>
  d.length <= 10
    ? new Date(`${d}T12:00:00Z`).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" })
    : new Date(d).toLocaleString("en-US", { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit", hour12: false });
const fmtTick = (d: string, tf: Timeframe) => {
  const date = new Date(d.length <= 10 ? `${d}T12:00:00Z` : d);
  if (tf === "M5" || tf === "M15" || tf === "H1") return date.toLocaleTimeString("en-US", { hour: "2-digit", minute: "2-digit", hour12: false });
  return date.toLocaleDateString("en-US", { month: "short", day: "numeric" });
};
const keys = (o: Record<string, number>) => Object.keys(o);

const visible = () => typeof document === "undefined" || document.visibilityState === "visible";

/** Poll one Yahoo feed while the tab is visible. */
function useFeed(feed: Feed): FeedState {
  const [st, setSt] = useState<FeedState>({ data: null, error: false, at: 0 });
  const load = useCallback(async () => {
    if (!visible()) return;
    try {
      const r = await fetch(`/api/market/live?feed=${feed}`);
      const json = await r.json();
      if (!r.ok) throw new Error(json.error);
      setSt({ data: { t: json.t, pairs: json.pairs }, error: false, at: Date.now() });
    } catch {
      setSt((s) => ({ ...s, error: true }));
    }
  }, [feed]);
  useEffect(() => {
    const first = setTimeout(load, 0);
    const id = setInterval(load, FEEDS[feed].refreshMs);
    const onShow = () => visible() && load();
    document.addEventListener("visibilitychange", onShow);
    return () => {
      clearTimeout(first);
      clearInterval(id);
      document.removeEventListener("visibilitychange", onShow);
    };
  }, [feed, load]);
  return st;
}

const subscribeSecond = (cb: () => void) => {
  const id = setInterval(cb, 1000);
  return () => clearInterval(id);
};
const nowSecond = () => Math.floor(Date.now() / 1000);

/** ECB daily closes, used for D1 when Yahoo is unavailable. */
function useEcbDays(enabled: boolean): Load {
  const [load, setLoad] = useState<Load>({ state: "loading" });
  useEffect(() => {
    if (!enabled) return;
    let alive = true;
    fetch("/api/market/rates")
      .then(async (r) => {
        const json = await r.json();
        if (!r.ok) throw new Error(json.error ?? "Market data is unavailable right now.");
        if (alive) setLoad({ state: "ready", days: json.days, source: json.source });
      })
      .catch((e: Error) => alive && setLoad({ state: "error", message: e.message }));
    return () => {
      alive = false;
    };
  }, [enabled]);
  return load;
}

export function MarketTools({ favorites }: { favorites: string[] }) {
  const __t = useT();
  const [tf, setTf] = useState<Timeframe>("H1");
  const fast = useFeed("5m");
  const hourly = useFeed("1h");
  const daily = useFeed("1d");
  const ecb = useEcbDays(daily.error && !daily.data);
  const now = useSyncExternalStore(subscribeSecond, nowSecond, () => 0);
  const live = useMemo(() => (fast.data ? latest(fast.data) : null), [fast.data]);

  const barsFor = useCallback(
    (t: Timeframe): RateDay[] | null => {
      const feed = TF_FEED[t];
      const st = feed === "5m" ? fast : feed === "1h" ? hourly : daily;
      if (st.data) {
        const bars = toBars(st.data, t);
        return feed === "5m" ? bars : withLive(bars, live, t);
      }
      if (t === "D1" && ecb.state === "ready") return ecb.days;
      return null;
    },
    [fast, hourly, daily, live, ecb],
  );
  const bars = useMemo(() => barsFor(tf), [barsFor, tf]);
  const all = useMemo(() => Object.fromEntries(TIMEFRAMES.map((t) => [t, barsFor(t)])) as Record<Timeframe, RateDay[] | null>, [barsFor]);

  const feedState = TF_FEED[tf] === "5m" ? fast : TF_FEED[tf] === "1h" ? hourly : daily;
  const usingEcb = tf === "D1" && !daily.data && ecb.state === "ready";
  const failed = !bars && (feedState.error && (tf !== "D1" || ecb.state === "error"));
  const age = fast.at && now ? Math.max(0, now - Math.floor(fast.at / 1000)) : null;
  const isLive = Boolean(fast.data) && !fast.error;

  return (
    <>
      <div className="pl-live-bar">
        <Segmented label={__t("Timeframe")} options={TIMEFRAMES} value={tf} onChange={setTf} />
        <span className={`pl-live-dot ${isLive ? "is-on" : ""}`} aria-hidden />
        <span className="pl-live-text">
          {isLive ? <><T>{"LIVE · updated"}</T>{" "}{age == null ? <T>{"now"}</T> : age < 2 ? <T>{"just now"}</T> : <T>{`${age}s ago`}</T>}</> : fast.error ? <T>{"Live prices offline"}</T> : <T>{"Connecting…"}</T>}
        </span>
        <span className="pl-market-meta">
          {usingEcb ? <T>{"Daily closes · Frankfurter (ECB reference rates)"}</T> : <T>{"Yahoo Finance · may lag by a few seconds"}</T>}
          {bars && bars.length > 0 && <T>{` · last bar ${fmtDate(bars[bars.length - 1].date)}`}</T>}
        </span>
      </div>

      {failed ? (
        <div className="pl-tip is-warn"><T>{"Prices for"}</T>{" "}{tf} <T>{"are unavailable right now. Try another timeframe or check back in a minute."}</T></div>
      ) : !bars ? (
        <div className="pl-grid pl-grid-main">
          <div className="pl-card pl-shimmer" style={{ height: 420 }} />
          <div className="pl-card pl-shimmer" style={{ height: 420 }} />
        </div>
      ) : (
        <>
          <div className="pl-grid pl-grid-main">
            <StrengthCard key={`s-${tf}`} days={bars} tf={tf} favorites={favorites} />
            <PairsCard days={bars} tf={tf} />
          </div>
          <div className="pl-grid">
            <MultiTimeframeCard all={all} favorites={favorites} onPick={setTf} active={tf} />
          </div>
          <div className="pl-grid">
            <IndexCard key={`i-${tf}`} days={bars} tf={tf} favorites={favorites} />
          </div>
          <div className="pl-grid">
            <CorrelationCard key={`c-${tf}`} days={bars} tf={tf} />
          </div>
        </>
      )}
    </>
  );
}

function StrengthCard({ days, tf, favorites }: { days: RateDay[]; tf: Timeframe; favorites: string[] }) {
  const __t = useT();
  const periods = STRENGTH_LOOKBACK[tf];
  const [period, setPeriod] = useState<string>(keys(periods)[1] ?? keys(periods)[0]);
  const rows = useMemo(() => currencyStrength(days, periods[period]), [days, periods, period]);
  const maxAbs = Math.max(0.01, ...rows.map((r) => Math.abs(r.change)));
  const strong = rows[0];
  const weak = rows[rows.length - 1];
  const pair = strong && weak ? orderPair(strong.ccy, weak.ccy) : null;
  return (
    <Card title={__t(`Currency strength · ${tf}`)} info={__t("Average % move of each currency against the other seven majors over the period, on this timeframe's bars. Score 0–10, 5 is neutral. Updates live.")}
      right={<Segmented label={__t("Period")} options={keys(periods)} value={period} onChange={setPeriod} />}>
      <ul className="pl-strength">
        {rows.map((r) => {
          const w = (Math.abs(r.change) / maxAbs) * 50;
          return (
            <li key={r.ccy} className={favorites.includes(r.ccy) ? "is-fav" : ""}>
              <span className="pl-strength-ccy"><span aria-hidden>{CURRENCY_FLAGS[r.ccy]}</span> {r.ccy}</span>
              <div className="pl-strength-track">
                <span className="pl-strength-mid" />
                <span className={`pl-strength-bar ${r.change >= 0 ? "is-up" : "is-down"}`}
                  style={r.change >= 0 ? { left: "50%", width: `${w}%` } : { right: "50%", width: `${w}%` }} />
              </div>
              <span className={`pl-strength-score ${r.change >= 0 ? "pl-up" : "pl-down"}`}>{r.score.toFixed(1)}</span>
              <span className="pl-strength-chg">{pct(r.change)}</span>
            </li>
          );
        })}
      </ul>
      {pair && (
        <div className="pl-tip">
          <T>{"Biggest divergence:"}</T>{" "}<b>{strong.ccy}</b> <T>{"strongest,"}</T>{" "}<b>{weak.ccy}</b> <T>{"weakest → watch"}</T>{" "}<b>{pair.pair}</b>{" "}
          ({pair.flip ? <T>{"bias down"}</T> : <T>{"bias up"}</T>} <T>{"on strength). Not a signal on its own: confirm with your setup."}</T>
        </div>
      )}
    </Card>
  );
}

/** Standard market quoting order, so EUR/USD not USD/EUR. */
const PRIORITY: Ccy[] = ["EUR", "GBP", "AUD", "NZD", "USD", "CAD", "CHF", "JPY"];
function orderPair(a: Ccy, b: Ccy): { pair: string; flip: boolean } {
  return PRIORITY.indexOf(a) < PRIORITY.indexOf(b) ? { pair: `${a}${b}`, flip: false } : { pair: `${b}${a}`, flip: true };
}

function PairsCard({ days, tf }: { days: RateDay[]; tf: Timeframe }) {
  const __t = useT();
  const periods = STRENGTH_LOOKBACK[tf];
  const cols = keys(periods);
  const last = days[days.length - 1];
  const prices = useMemo(() => Object.fromEntries(CORRELATION_PAIRS.map((p) => [p, pairPrice(last, p)])) as Record<string, number>, [last]);
  // Remember the previous prices to flash the ones that just moved.
  const [tick, setTick] = useState<{ prices: Record<string, number>; dir: Record<string, number> }>({ prices, dir: {} });
  if (tick.prices !== prices) {
    const dir: Record<string, number> = {};
    for (const p of CORRELATION_PAIRS) dir[p] = Math.sign(prices[p] - (tick.prices[p] ?? prices[p]));
    setTick({ prices, dir });
  }
  const tone = (v: number | null) => (v == null ? "" : v > 0 ? "pl-up" : v < 0 ? "pl-down" : "");
  return (
    <Card title={__t("Major pairs")} info={__t(`Live price and % change over ${cols.join(", ")} on ${tf} bars. Prices flash when they tick.`)}>
      <div className="pl-table-wrap">
        <table className="pl-table pl-pairs-live">
          <thead><tr><th><T>{"Pair"}</T></th><th><T>{"Price"}</T></th>{cols.map((c) => <th key={c}>{c}</th>)}</tr></thead>
          <tbody>
            {CORRELATION_PAIRS.map((p) => {
              const [b, q] = splitPair(p);
              const d = tick.dir[p] ?? 0;
              const px = prices[p];
              const txt = px.toFixed(q === "JPY" ? 3 : 5);
              return (
                <tr key={p}>
                  <td><span className="pl-pair-flags" aria-hidden>{CURRENCY_FLAGS[b]}{CURRENCY_FLAGS[q]}</span> {b}/{q}</td>
                  <td key={txt} className={`pl-px ${d > 0 ? "is-tick-up" : d < 0 ? "is-tick-down" : ""}`}>{txt}</td>
                  {cols.map((c) => {
                    const v = pairChange(days, p, periods[c]);
                    return <td key={c} className={tone(v)}>{pct(v)}</td>;
                  })}
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </Card>
  );
}

const heat = (score: number) => {
  const t = Math.max(-1, Math.min(1, (score - 5) / 5));
  return t >= 0 ? `rgba(34,197,94,${0.1 + t * 0.7})` : `rgba(244,63,94,${0.1 - t * 0.7})`;
};

/** Strength on every timeframe at once, higher timeframe on the left, so traders can see when they line up. */
function MultiTimeframeCard({ all, favorites, onPick, active }: {
  all: Record<Timeframe, RateDay[] | null>;
  favorites: string[];
  onPick: (tf: Timeframe) => void;
  active: Timeframe;
}) {
  const __t = useT();
  const scores = useMemo(() => {
    const out = {} as Record<Timeframe, Partial<Record<Ccy, number>>>;
    for (const tf of TIMEFRAMES) {
      const bars = all[tf];
      out[tf] = {};
      if (bars && bars.length > 2) for (const r of currencyStrength(bars, MTF_LOOKBACK[tf])) out[tf][r.ccy] = r.score;
    }
    return out;
  }, [all]);
  const tfs = TIMEFRAMES.filter((tf) => Object.keys(scores[tf]).length > 0);
  const rows = MAJORS.map((ccy) => {
    const vals = tfs.map((tf) => scores[tf][ccy] as number);
    const avg = vals.length ? vals.reduce((a, v) => a + v, 0) / vals.length : 5;
    const up = vals.filter((v) => v >= 6).length;
    const down = vals.filter((v) => v <= 4).length;
    const bias = vals.length && up === vals.length ? "Strong on all" : vals.length && down === vals.length ? "Weak on all" : up >= vals.length - 1 && vals.length > 2 ? "Mostly strong" : down >= vals.length - 1 && vals.length > 2 ? "Mostly weak" : "Mixed";
    return { ccy, vals, avg, bias };
  }).sort((a, b) => b.avg - a.avg);
  const top = rows[0];
  const bottom = rows[rows.length - 1];
  const pair = top && bottom ? orderPair(top.ccy, bottom.ccy) : null;
  const aligned = top && bottom && /all|Mostly/.test(top.bias) && /all|Mostly/.test(bottom.bias);

  return (
    <Card title={__t("Multi-timeframe strength")} info={__t("Strength score (0–10) of each currency on every timeframe, from the higher timeframe (D1) down to the lower (M5). Green across the row means the trend lines up from higher to lower timeframe. Tap a timeframe to open it.")}>
      {tfs.length === 0 ? (
        <Empty><T>{"Loading timeframes…"}</T></Empty>
      ) : (
        <>
          <div className="pl-table-wrap">
            <table className="pl-mtf">
              <thead>
                <tr>
                  <th><T>{"Currency"}</T></th>
                  {tfs.map((tf) => (
                    <th key={tf}>
                      <button type="button" className={tf === active ? "is-on" : ""} onClick={() => onPick(tf)}>{tf}</button>
                    </th>
                  ))}
                  <th><T>{"Higher → lower TF"}</T></th>
                </tr>
              </thead>
              <tbody>
                {rows.map((r) => (
                  <tr key={r.ccy} className={favorites.includes(r.ccy) ? "is-fav" : ""}>
                    <th scope="row"><span aria-hidden>{CURRENCY_FLAGS[r.ccy]}</span> {r.ccy}</th>
                    {r.vals.map((v, i) => (
                      <td key={tfs[i]} style={{ background: heat(v) }} title={__t(`${r.ccy} on ${tfs[i]}: ${v.toFixed(1)} / 10`)}>{v.toFixed(1)}</td>
                    ))}
                    <td className={`pl-mtf-bias ${/strong/i.test(r.bias) ? "pl-up" : /weak/i.test(r.bias) ? "pl-down" : ""}`}>{r.bias}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {pair && (
            <div className={`pl-tip ${aligned ? "" : "is-warn"}`}>
              {aligned ? (
                <><T>{"Timeframes line up:"}</T>{" "}<b>{top.ccy}</b> {top.bias.toLowerCase()}, <b>{bottom.ccy}</b> {bottom.bias.toLowerCase()} → <b>{pair.pair}</b> {pair.flip ? <T>{"bias down"}</T> : <T>{"bias up"}</T>} <T>{"from"}</T>{" "}{tfs[0]} <T>{"to"}</T>{" "}{tfs[tfs.length - 1]}.</>
              ) : (
                <><T>{"No clean alignment right now. Strongest overall:"}</T>{" "}<b>{top.ccy}</b><T>{", weakest:"}</T>{" "}<b>{bottom.ccy}</b> ({pair.pair}<T>{"), but lower timeframes disagree with the higher ones."}</T></>
              )}{" "}
              <T>{"Not a signal on its own: confirm with your setup."}</T>
            </div>
          )}
        </>
      )}
    </Card>
  );
}

function IndexCard({ days, tf, favorites }: { days: RateDay[]; tf: Timeframe; favorites: string[] }) {
  const __t = useT();
  const windows = INDEX_WINDOW[tf];
  const [win, setWin] = useState<string>(keys(windows)[1] ?? keys(windows)[0]);
  const favs = MAJORS.filter((c) => favorites.includes(c));
  const [shown, setShown] = useState<Ccy[]>(favs.length >= 2 ? favs : [...MAJORS]);
  const idx = useMemo(() => currencyIndex(days, windows[win]), [days, windows, win]);
  const [ref, size] = useSize<HTMLDivElement>();
  const [hover, setHover] = useState<number | null>(null);
  // Like mataf: hovering a line or its chip makes it stand out; a tap pins it (for touch screens).
  const [hoverCcy, setHoverCcy] = useState<Ccy | null>(null);
  const [pinned, setPinned] = useState<Ccy | null>(null);
  const [big, setBig] = useState<number | null>(null); // expanded chart height, or null
  const focus = hoverCcy ?? pinned;

  useEffect(() => {
    if (big == null) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setBig(null);
    document.addEventListener("keydown", onKey);
    const overflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.removeEventListener("keydown", onKey);
      document.body.style.overflow = overflow;
    };
  }, [big]);

  const height = big ?? 320;
  const padL = 46;
  const padR = 56;
  const padT = 14;
  const padB = 26;
  const w = Math.max(0, size.width - padL - padR);
  const h = height - padT - padB;
  const vals = shown.flatMap((c) => idx.series[c]);
  const ticks = niceTicks(Math.min(...vals, 100), Math.max(...vals, 100), big ? 6 : 4);
  const lo = ticks[0];
  const hi = ticks[ticks.length - 1];
  const n = idx.dates.length;
  const x = (i: number) => padL + (n <= 1 ? 0 : (w * i) / (n - 1));
  const y = (v: number) => padT + h - ((v - lo) / (hi - lo || 1)) * h;
  const toggle = (c: Ccy) => {
    setShown((s) => (s.includes(c) ? (s.length > 1 ? s.filter((v) => v !== c) : s) : [...s, c]));
    if (pinned === c) setPinned(null);
  };
  const labelEvery = Math.max(1, Math.ceil(n / Math.max(2, Math.floor(w / 90))));
  // Draw the focused line last so it sits on top.
  const order = focus && shown.includes(focus) ? [...shown.filter((c) => c !== focus), focus] : shown;

  /** The shown currency whose line is closest to the pointer, if within 18px. */
  const nearest = (i: number, py: number): Ccy | null => {
    let best: Ccy | null = null;
    let dist = 18;
    for (const c of shown) {
      const d = Math.abs(y(idx.series[c][i]) - py);
      if (d < dist) {
        dist = d;
        best = c;
      }
    }
    return best;
  };
  const at = (e: { clientX: number; clientY: number; currentTarget: Element }) => {
    const r = e.currentTarget.getBoundingClientRect();
    const i = Math.max(0, Math.min(n - 1, Math.round(((e.clientX - r.left) / (w || 1)) * (n - 1))));
    return { i, py: e.clientY - r.top + padT };
  };

  const card = (
    <Card className={big ? "pl-index-big" : ""} title={__t(`Currency index · ${tf}`)} info={__t("Each currency against an equal-weight basket of the other seven majors, rebased to 100. Rising line = the currency is strengthening. Hover a line or a currency to highlight it, tap to pin it, tap a currency to show or hide it. The last point moves with live prices.")}
      right={
        <span className="pl-chips">
          <Segmented label={__t("Window")} options={keys(windows)} value={win} onChange={setWin} />
          <button type="button" className="pl-chip-toggle" onClick={() => setBig(big ? null : Math.max(420, window.innerHeight - 260))} aria-pressed={big != null}>
            {big ? <T>{"✕ Close"}</T> : <T>{"⤢ Expand"}</T>}
          </button>
        </span>
      }>
      <div className="pl-chips pl-index-legend">
        {MAJORS.map((c) => {
          const last = idx.series[c][n - 1];
          return (
            <button key={c} type="button" onClick={() => toggle(c)} onDoubleClick={() => { setShown([c]); setPinned(c); }}
              onPointerEnter={(e) => e.pointerType === "mouse" && shown.includes(c) && setHoverCcy(c)}
              onPointerLeave={() => setHoverCcy(null)}
              aria-pressed={shown.includes(c)} title={__t("Tap to show or hide · double-tap to show only this one")}
              className={`pl-chip-toggle ${shown.includes(c) ? "is-on" : ""} ${focus === c ? "is-focus" : ""}`} style={{ "--c": CCY_COLORS[c] } as CSSProperties}>
              <i className="pl-legend-dot" /> {c} <em className={last >= 100 ? "pl-up" : "pl-down"}>{(last - 100).toFixed(2)}%</em>
            </button>
          );
        })}
        {shown.length < MAJORS.length && (
          <button type="button" className="pl-chip-toggle" onClick={() => { setShown([...MAJORS]); setPinned(null); }}><T>{"Show all"}</T></button>
        )}
        {pinned && <button type="button" className="pl-chip-toggle" onClick={() => setPinned(null)}><T>{"Unpin"}</T>{" "}{pinned}</button>}
      </div>
      <div ref={ref} className="pl-chart" style={{ height }}>
        {size.width > 0 && (
          <svg width={size.width} height={height} role="img" aria-label={__t("Currency index chart")}>
            {ticks.map((t) => (
              <g key={t}>
                <line x1={padL} x2={padL + w} y1={y(t)} y2={y(t)} className={t === 100 ? "pl-axis-zero" : "pl-gridline"} />
                <text x={padL - 8} y={y(t)} dy="0.32em" textAnchor="end" className="pl-tick">{t.toFixed(1)}</text>
              </g>
            ))}
            {idx.dates.map((d, i) =>
              i % labelEvery === 0 ? (
                <text key={d} x={x(i)} y={height - 6} textAnchor="middle" className="pl-tick">{fmtTick(d, tf)}</text>
              ) : null,
            )}
            {order.map((c) => {
              const d = idx.series[c].map((v, i) => `${i ? "L" : "M"}${x(i).toFixed(1)},${y(v).toFixed(1)}`).join(" ");
              const lastY = y(idx.series[c][n - 1]);
              const on = focus === c;
              const dim = focus != null && !on;
              return (
                <g key={c} className={`pl-index-line ${on ? "is-on" : ""} ${dim ? "is-dim" : ""}`}>
                  <path d={d} fill="none" stroke={CCY_COLORS[c]} strokeWidth={on ? 9 : 4} opacity={on ? 0.28 : 0.18} />
                  <path d={d} fill="none" stroke={CCY_COLORS[c]} strokeWidth={on ? 3.2 : 1.8} strokeLinejoin="round" />
                  <circle cx={x(n - 1)} cy={lastY} r={on ? 4.5 : 3} fill={CCY_COLORS[c]} />
                  <text x={x(n - 1) + 8} y={lastY} dy="0.32em" className="pl-index-end" fill={CCY_COLORS[c]}>{c}</text>
                </g>
              );
            })}
            {hover != null && <line x1={x(hover)} x2={x(hover)} y1={padT} y2={padT + h} className="pl-crosshair" />}
            <rect x={padL} y={padT} width={w} height={h} fill="transparent" style={{ cursor: hoverCcy ? "pointer" : "crosshair" }}
              onPointerMove={(e) => {
                const { i, py } = at(e);
                setHover(i);
                if (e.pointerType === "mouse") setHoverCcy(nearest(i, py));
              }}
              onPointerLeave={() => {
                setHover(null);
                setHoverCcy(null);
              }}
              onClick={(e) => {
                const { i, py } = at(e);
                const c = nearest(i, py);
                setPinned((p) => (c == null || p === c ? null : c));
              }} />
          </svg>
        )}
        {hover != null && (
          <div className="pl-tooltip" style={{ left: Math.min(x(hover) + 14, size.width - 180), top: 10 }}>
            <div className="pl-tooltip-date">{fmtDate(idx.dates[hover])}</div>
            {[...shown].sort((a, b) => idx.series[b][hover] - idx.series[a][hover]).map((c) => (
              <div key={c} className={`pl-tooltip-row ${focus === c ? "is-focus" : ""}`}>
                <i style={{ background: CCY_COLORS[c] }} />{c}<b>{idx.series[c][hover].toFixed(2)}</b>
              </div>
            ))}
          </div>
        )}
      </div>
    </Card>
  );
  // Expanded: show it in a full-screen layer on top of the page (a portal, so no parent can clip or cover it).
  if (big == null) return card;
  return (
    <>
      <div className="pl-card" style={{ height: 120 }} aria-hidden />
      {createPortal(<div className="pl-dash pl-index-overlay" onClick={(e) => e.target === e.currentTarget && setBig(null)}>{card}</div>, document.body)}
    </>
  );
}

function corrColor(r: number | null): string {
  if (r == null) return "rgba(255,255,255,0.04)";
  const a = Math.min(1, Math.abs(r));
  return r >= 0 ? `rgba(34,197,94,${0.08 + a * 0.75})` : `rgba(244,63,94,${0.08 + a * 0.75})`;
}

function CorrelationCard({ days, tf }: { days: RateDay[]; tf: Timeframe }) {
  const __t = useT();
  const windows = CORR_WINDOW[tf];
  const [win, setWin] = useState<string>(keys(windows)[keys(windows).length > 2 ? 1 : 0]);
  const [focus, setFocus] = useState<string>("EURUSD");
  const pairs = CORRELATION_PAIRS;
  const m = useMemo(() => correlationMatrix(days, pairs, windows[win]), [days, pairs, windows, win]);
  const fi = pairs.indexOf(focus as (typeof pairs)[number]);
  const ranked = pairs
    .map((p, j) => ({ pair: p, r: m[fi][j] }))
    .filter((x) => x.pair !== focus)
    .sort((a, b) => Math.abs(b.r ?? 0) - Math.abs(a.r ?? 0));
  if (days.length < 25) return <Card title={__t("Correlation")}><Empty><T>{"Not enough history yet."}</T></Empty></Card>;
  return (
    <Card title={__t(`Pair correlation · ${tf}`)} info={__t(`Correlation of ${tf} bar returns over the lookback. +1 = pairs move together, −1 = they move opposite. Short timeframes are noisier. Avoid stacking risk on highly correlated pairs.`)}
      right={<Segmented label={__t("Lookback")} options={keys(windows)} value={win} onChange={setWin} />}>
      <div className="pl-corr-wrap">
        <div className="pl-table-wrap">
          <table className="pl-corr">
            <thead>
              <tr>
                <th />
                {pairs.map((p) => <th key={p} className={p === focus ? "is-focus" : ""}><span>{p.slice(0, 3)}<br />{p.slice(3)}</span></th>)}
              </tr>
            </thead>
            <tbody>
              {pairs.map((p, i) => (
                <tr key={p}>
                  <th className={p === focus ? "is-focus" : ""}>
                    <button type="button" onClick={() => setFocus(p)}>{p}</button>
                  </th>
                  {pairs.map((q, j) => {
                    const r = m[i][j];
                    return (
                      <td key={q} style={{ background: corrColor(r) }} className={i === j ? "is-diag" : p === focus || q === focus ? "is-cross" : ""}
                        title={__t(`${p} vs ${q}: ${r == null ? "–" : r.toFixed(2)} (${correlationLabel(r)})`)} onClick={() => setFocus(p)}>
                        {r == null ? "–" : Math.round(r * 100)}
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <div className="pl-corr-side">
          <div className="pl-corr-focus">
            <span><T>{"FOCUS PAIR"}</T></span>
            <b>{focus.slice(0, 3)}/{focus.slice(3)}</b>
            <em><T>{"Tap a row to change"}</T></em>
          </div>
          <ul className="pl-corr-list">
            {ranked.slice(0, 8).map((x) => (
              <li key={x.pair}>
                <span>{x.pair.slice(0, 3)}/{x.pair.slice(3)}</span>
                <div className="pl-corr-bar">
                  <span style={{ width: `${Math.abs(x.r ?? 0) * 100}%`, background: (x.r ?? 0) >= 0 ? "#22c55e" : "#f43f5e" }} />
                </div>
                <b className={(x.r ?? 0) >= 0 ? "pl-up" : "pl-down"}>{x.r == null ? "–" : x.r.toFixed(2)}</b>
                <em>{correlationLabel(x.r)}</em>
              </li>
            ))}
          </ul>
        </div>
      </div>
    </Card>
  );
}
