"use client";

import { useEffect, useMemo, useState } from "react";
import {
  CAT_LABEL, COT_MARKETS, DISAGG_CATS, TFF_CATS, categoryRows, net, nextCotRelease, overview, pairCot,
  type CatKey, type CotGroup, type CotMarketData, type CotOverview, type CotSignal,
} from "@/lib/cot-full";
import { CURRENCY_FLAGS, type Ccy } from "@/lib/market";
import { niceTicks } from "./dashboard/charts";
import { Card, Empty, Segmented, useSize } from "./dashboard/ui";
import { T, useT } from "./prefs";

type Load = { state: "loading" } | { state: "error" } | { state: "ready"; markets: CotMarketData[] };
const LOOKBACKS = ["26W", "1Y", "3Y"] as const;
type Lookback = (typeof LOOKBACKS)[number];
const LB_WEEKS: Record<Lookback, number> = { "26W": 26, "1Y": 52, "3Y": 156 };
const RANGES = ["1Y", "2Y", "3Y"] as const;
type Range = (typeof RANGES)[number];
const GROUPS: CotGroup[] = ["Currencies", "Commodities", "Indices", "Crypto"];

const SIGNAL: Record<CotSignal, { text: string; tone: "up" | "down" | "flat" }> = {
  "bull-setup": { text: "Bullish reversal setup", tone: "up" },
  "bear-risk": { text: "Bearish reversal risk", tone: "down" },
  "spec-ext-long": { text: "Specs extreme long", tone: "down" },
  "spec-ext-short": { text: "Specs extreme short", tone: "up" },
  bullish: { text: "Specs bullish", tone: "up" },
  bearish: { text: "Specs bearish", tone: "down" },
  neutral: { text: "Neutral", tone: "flat" },
};
const SERIES_COLOR: Record<string, string> = {
  spec: "#60a5fa", comm: "#f59e0b", small: "#a78bfa",
  dealer: "#f472b6", asset: "#34d399", lev: "#22d3ee", other: "#94a3b8", prod: "#fb923c", swap: "#f472b6", mm: "#22d3ee",
};
const SERIES_LABEL: Record<string, string> = { spec: "Large specs", comm: "Commercials", ...CAT_LABEL, small: "Small traders (retail)" };

const def = (k: string) => COT_MARKETS.find((m) => m.key === k)!;
const flag = (k: string) => (k === "XAU" ? "🥇" : k === "XAG" ? "🥈" : k === "WTI" ? "🛢️" : k === "BTC" ? "₿" : ["SPX", "NDX", "DJI"].includes(k) ? "📈" : CURRENCY_FLAGS[k as Ccy] ?? "");
const k = (n: number) => `${n > 0 ? "+" : n < 0 ? "−" : ""}${Math.abs(Math.round(n)).toLocaleString("en-US")}`;
const fmtDate = (d: string) => new Date(`${d}T12:00:00Z`).toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" });

function useCot(): Load {
  const [load, setLoad] = useState<Load>({ state: "loading" });
  useEffect(() => {
    let alive = true;
    fetch("/api/macro/cot/full")
      .then(async (r) => {
        const j = await r.json();
        if (!r.ok) throw new Error(j.error);
        if (alive) setLoad({ state: "ready", markets: j.markets });
      })
      .catch(() => alive && setLoad({ state: "error" }));
    return () => {
      alive = false;
    };
  }, []);
  return load;
}

function IndexBar({ v }: { v: number | null }) {
  if (v == null) return <span className="pl-flat">–</span>;
  return (
    <span className="pl-fund-range">
      <span className="pl-fund-range-track"><i style={{ left: `${v}%` }} className={v >= 80 ? "is-hi" : v <= 20 ? "is-lo" : ""} /></span>
      <b>{v}</b>
    </span>
  );
}

function Countdown({ to }: { to: Date }) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 60_000);
    return () => clearInterval(id);
  }, []);
  const mins = Math.max(0, Math.round((to.getTime() - now) / 60000));
  const d = Math.floor(mins / 1440);
  const h = Math.floor((mins % 1440) / 60);
  const m = mins % 60;
  return <b>{d > 0 ? `${d}d ` : ""}{h}h {m}m</b>;
}

/** Net positions over time for the chosen groups, with the market's price on the right axis. */
function HistoryChart({ m, series, range, price }: { m: CotMarketData; series: string[]; range: Range; price: { t: number; c: number }[] | null }) {
  const __t = useT();
  const [ref, size] = useSize<HTMLDivElement>();
  const [hover, setHover] = useState<number | null>(null);
  const weeks = m.weeks.slice(-({ "1Y": 52, "2Y": 104, "3Y": 156 } as const)[range]);
  const height = 300;
  const padL = 56;
  const padR = 56;
  const padT = 12;
  const padB = 26;
  const w = Math.max(0, size.width - padL - padR);
  const h = height - padT - padB;
  const val = (wk: (typeof weeks)[number], s: string) => (s === "spec" ? net(wk.spec) : s === "comm" ? net(wk.comm) : s === "small" ? net(wk.small) : wk.cats?.[s as CatKey] ? net(wk.cats[s as CatKey]) : null);
  const lines = series.map((s) => ({ s, pts: weeks.map((wk, i) => ({ i, v: val(wk, s) })).filter((p): p is { i: number; v: number } => p.v != null) })).filter((l) => l.pts.length > 1);
  const all = lines.flatMap((l) => l.pts.map((p) => p.v));
  const ticks = all.length ? niceTicks(Math.min(0, ...all), Math.max(0, ...all), 4) : [0, 1];
  const lo = ticks[0];
  const hi = ticks[ticks.length - 1];
  const n = weeks.length;
  const x = (i: number) => padL + (n > 1 ? (i / (n - 1)) * w : 0);
  const y = (v: number) => padT + h - ((v - lo) / (hi - lo || 1)) * h;
  const t0 = n ? Date.parse(`${weeks[0].d}T00:00:00Z`) / 1000 : 0;
  const t1 = n ? Date.parse(`${weeks[n - 1].d}T00:00:00Z`) / 1000 : 1;
  const pr = (price ?? []).filter((p) => p.t >= t0 - 7 * 86400 && p.t <= t1 + 7 * 86400);
  const pLo = pr.length ? Math.min(...pr.map((p) => p.c)) : 0;
  const pHi = pr.length ? Math.max(...pr.map((p) => p.c)) : 1;
  const px = (t: number) => padL + ((t - t0) / Math.max(1, t1 - t0)) * w;
  const py = (c: number) => padT + h - ((c - pLo) / (pHi - pLo || 1)) * h;
  const pDigits = pHi < 2 ? 4 : pHi < 200 ? 2 : 0;
  const kfmt = (v: number) => (Math.abs(v) >= 1000 ? `${Math.round(v / 1000)}k` : `${Math.round(v)}`);
  const months: number[] = [];
  weeks.forEach((wk, i) => { if (i === 0 || wk.d.slice(0, 7) !== weeks[i - 1].d.slice(0, 7)) months.push(i); });
  const every = Math.max(1, Math.ceil(months.length / Math.max(2, Math.floor(w / 56))));
  const hp = hover != null ? weeks[hover] : null;
  const hPrice = hp && pr.length ? pr.reduce((b, p) => (Math.abs(p.t - Date.parse(`${hp.d}T00:00:00Z`) / 1000) < Math.abs(b.t - Date.parse(`${hp.d}T00:00:00Z`) / 1000) ? p : b), pr[0]) : null;

  return (
    <div ref={ref} className="pl-chart" style={{ height }}>
      {size.width > 0 && n > 1 && (
        <svg width={size.width} height={height} role="img" aria-label={__t("Net positions over time")}
          onPointerMove={(e) => { const r = e.currentTarget.getBoundingClientRect(); const X = e.clientX - r.left; setHover(X < padL || X > padL + w ? null : Math.round(((X - padL) / (w || 1)) * (n - 1))); }}
          onPointerLeave={() => setHover(null)}>
          {ticks.map((t) => (
            <g key={t}>
              <line x1={padL} x2={padL + w} y1={y(t)} y2={y(t)} className={t === 0 ? "pl-axis-zero" : "pl-gridline"} />
              <text x={padL - 8} y={y(t)} dy="0.32em" textAnchor="end" className="pl-tick">{kfmt(t)}</text>
            </g>
          ))}
          {months.map((i, j) => (j % every === 0 ? <text key={i} x={x(i)} y={height - 6} textAnchor="middle" className="pl-tick">{new Date(`${weeks[i].d}T12:00:00Z`).toLocaleDateString(undefined, { month: "short", year: "2-digit" })}</text> : null))}
          {pr.length > 1 && (
            <>
              {[pLo, (pLo + pHi) / 2, pHi].map((c) => <text key={c} x={padL + w + 6} y={py(c)} dy="0.32em" className="pl-tick">{c.toFixed(pDigits)}</text>)}
              <path d={pr.map((p, j) => `${j ? "L" : "M"}${px(p.t).toFixed(1)},${py(p.c).toFixed(1)}`).join(" ")} fill="none" stroke="rgb(var(--pl-ink) / 0.55)" strokeWidth="1.4" strokeDasharray="1 0" />
            </>
          )}
          {lines.map((l) => (
            <path key={l.s} d={l.pts.map((p, j) => `${j ? "L" : "M"}${x(p.i).toFixed(1)},${y(p.v).toFixed(1)}`).join(" ")} fill="none" stroke={SERIES_COLOR[l.s]} strokeWidth="2" strokeLinejoin="round" />
          ))}
          {hover != null && <line x1={x(hover)} x2={x(hover)} y1={padT} y2={padT + h} className="pl-crosshair" />}
        </svg>
      )}
      {hp && (
        <div className="pl-tooltip" style={{ left: Math.min(x(hover!) + 12, size.width - 210), top: 8 }}>
          <div className="pl-tooltip-date">{fmtDate(hp.d)}</div>
          {lines.map((l) => { const v = val(hp, l.s); return v == null ? null : <div key={l.s} className="pl-tooltip-row"><span style={{ color: SERIES_COLOR[l.s] }}>●</span> <T>{SERIES_LABEL[l.s]}</T> <b>{k(v)}</b></div>; })}
          {hPrice && <div className="pl-tooltip-row"><T>{"Price"}</T> <b>{hPrice.c.toFixed(pDigits)}</b></div>}
          <div className="pl-tooltip-row"><T>{"Open interest"}</T> <b>{hp.oi.toLocaleString("en-US")}</b></div>
        </div>
      )}
    </div>
  );
}

/**
 * The Macro page's COT section: all 15 markets at a glance, every trader group for the
 * chosen market, its history against price, reversal signals and a pair read.
 */
export function CotSection({ selected, onSelect }: { selected: string; onSelect?: (k: string) => void }) {
  const __t = useT();
  const load = useCot();
  const [lookback, setLookback] = useState<Lookback>("3Y");
  const [range, setRange] = useState<Range>("3Y");
  const [own, setOwn] = useState(selected);
  const [series, setSeries] = useState<string[] | null>(null);
  const [showPrice, setShowPrice] = useState(true);
  const [price, setPrice] = useState<{ key: string; points: { t: number; c: number }[] } | null>(null);
  const [pairA, setPairA] = useState("EUR");
  const [pairB, setPairB] = useState("USD");
  useEffect(() => setOwn(selected), [selected]);
  const key = COT_MARKETS.some((m) => m.key === own) ? own : "EUR";
  const pick = (k: string) => {
    setOwn(k);
    setSeries(null);
    onSelect?.(k);
  };
  useEffect(() => {
    let alive = true;
    fetch(`/api/macro/cot/price?key=${key}`)
      .then((r) => (r.ok ? r.json() : { points: [] }))
      .then((j) => alive && setPrice({ key, points: j.points ?? [] }))
      .catch(() => alive && setPrice({ key, points: [] }));
    return () => {
      alive = false;
    };
  }, [key]);

  const lb = LB_WEEKS[lookback];
  const markets = load.state === "ready" ? load.markets : [];
  const rows = useMemo(() => markets.map((m) => overview(m, lb)).filter((o): o is CotOverview => o != null), [markets, lb]);
  const signals = rows.filter((r) => ["bull-setup", "bear-risk", "spec-ext-long", "spec-ext-short"].includes(r.signal));
  const m = markets.find((x) => x.key === key);
  const cats = def(key).report === "disagg" ? DISAGG_CATS : TFF_CATS;
  const defaultSeries = ["spec", "comm", "small", def(key).report === "disagg" ? "mm" : "lev"];
  const active = series ?? defaultSeries;
  const pair = pairCot(markets.find((x) => x.key === pairA), markets.find((x) => x.key === pairB), lb);
  const latest = rows.map((r) => r.date).sort().at(-1);
  const info = __t(
    "Commitments of Traders: the CFTC's weekly count of futures positions by type of trader. Large specs (funds) tend to follow trends; commercials (banks, producers, hedgers) trade against them and are often right at turning points; small traders are retail. COT index: where the net position sits in its range over the lookback (0 = most bearish, 100 = most bullish). Specs and commercials at opposite extremes is the classic reversal setup. Currencies are shown from the currency's side: long the yen future = bullish JPY. Not investment advice.",
  );

  if (load.state === "loading") return <div className="pl-card pl-shimmer" style={{ height: 420 }} />;
  if (load.state === "error" || rows.length === 0) {
    return (
      <Card title={__t("Commitments of Traders (COT)")} info={info}>
        <Empty><T>{"COT data is unavailable right now. Try again later."}</T></Empty>
      </Card>
    );
  }

  return (
    <>
      <Card
        title={__t("Commitments of Traders (COT)")}
        info={info}
        className="pl-funds-card"
        right={<Segmented label={__t("COT index lookback")} options={LOOKBACKS} value={lookback} onChange={setLookback} />}
      >
        <p className="pl-cot-meta">
          <T>{"Positions as of"}</T> <b>{latest ? fmtDate(latest) : "–"}</b> · <T>{"Next report in"}</T> <Countdown to={nextCotRelease()} />{" "}
          <span className="pl-flat">(<T>{"Fridays 3:30 pm New York"}</T>)</span>
        </p>
        {signals.length > 0 && (
          <div className="pl-cot-signals">
            {signals.map((s) => (
              <button key={s.key} type="button" className={`pl-cot-signal is-${SIGNAL[s.signal].tone}`} onClick={() => pick(s.key)}>
                {flag(s.key)} <b>{s.key}</b> <T>{SIGNAL[s.signal].text}</T>
              </button>
            ))}
          </div>
        )}
        <div className="pl-table-wrap">
          <table className="pl-table pl-macro-table pl-funds-table pl-cot-table">
            <thead>
              <tr>
                <th><T>{"Market"}</T></th>
                <th className="pl-funds-opt"><T>{"Open interest"}</T></th>
                <th><T>{"Large specs"}</T></th>
                <th className="pl-funds-opt2"><T>{"Commercials"}</T></th>
                <th className="pl-funds-opt"><T>{"Small traders"}</T></th>
                <th><T>{"Specs index"}</T></th>
                <th className="pl-funds-opt"><T>{"Comm. index"}</T></th>
                <th><T>{"Signal"}</T></th>
              </tr>
            </thead>
            {GROUPS.map((g) => {
              const list = rows.filter((r) => def(r.key).group === g);
              if (!list.length) return null;
              return (
                <tbody key={g}>
                  <tr className="pl-cot-group"><td colSpan={8}><T>{g}</T></td></tr>
                  {list.map((r) => (
                    <tr key={r.key} className={r.key === key ? "is-sel" : ""} onClick={() => pick(r.key)}>
                      <td><span aria-hidden>{flag(r.key)}</span> <b>{r.key}</b> <small className="pl-cot-name"><T>{def(r.key).name}</T></small></td>
                      <td className="pl-funds-opt">{r.oi.toLocaleString("en-US")} {r.oiChg != null && <small className={r.oiChg >= 0 ? "pl-up" : "pl-down"}>{k(r.oiChg)}</small>}</td>
                      <td><b className={r.spec >= 0 ? "pl-up" : "pl-down"}>{k(r.spec)}</b> {r.specChg != null && <small className={r.specChg >= 0 ? "pl-up" : "pl-down"}>{k(r.specChg)}</small>}</td>
                      <td className="pl-funds-opt2"><span className={r.comm >= 0 ? "pl-up" : "pl-down"}>{k(r.comm)}</span> {r.commChg != null && <small className={r.commChg >= 0 ? "pl-up" : "pl-down"}>{k(r.commChg)}</small>}</td>
                      <td className="pl-funds-opt"><span className={r.small >= 0 ? "pl-up" : "pl-down"}>{k(r.small)}</span></td>
                      <td><IndexBar v={r.specIdx} /></td>
                      <td className="pl-funds-opt"><IndexBar v={r.commIdx} /></td>
                      <td><span className={`pl-pill pl-${SIGNAL[r.signal].tone}`}><T>{SIGNAL[r.signal].text}</T></span></td>
                    </tr>
                  ))}
                </tbody>
              );
            })}
          </table>
        </div>
        <p className="pl-news-foot">
          <T>{"Net contracts (long − short) with the change on the week. Data:"}</T>{" "}
          <a href="https://www.cftc.gov/MarketReports/CommitmentsofTraders/index.htm" target="_blank" rel="noopener noreferrer">CFTC</a>{" "}
          <T>{"(Legacy, Traders in Financial Futures and Disaggregated reports, futures only). Not investment advice."}</T>
        </p>
      </Card>

      {m && (
        <Card title={__t(`${def(key).name} · every trader group`)} className="pl-funds-card">
          <div className="pl-table-wrap">
            <table className="pl-table pl-funds-table pl-cot-cats">
              <thead>
                <tr>
                  <th><T>{"Group"}</T></th>
                  <th className="pl-cot-ls"><T>{"Long"}</T></th>
                  <th className="pl-cot-ls"><T>{"Short"}</T></th>
                  <th><T>{"Net"}</T></th>
                  <th><T>{"Week change"}</T></th>
                  <th className="pl-funds-opt"><T>{"% of OI (L / S)"}</T></th>
                  <th><T>{"Long share"}</T></th>
                  <th className="pl-funds-opt"><T>{"Traders (L / S)"}</T></th>
                </tr>
              </thead>
              <tbody>
                {categoryRows(m).map((r, i) => (
                  <tr key={r.key} className={i === 2 ? "pl-cot-split" : ""}>
                    <td><span className="pl-cot-dot" style={{ background: SERIES_COLOR[r.key] }} /> <T>{SERIES_LABEL[r.key]}</T></td>
                    <td className="pl-cot-ls">{r.long.toLocaleString("en-US")}</td>
                    <td className="pl-cot-ls">{r.short.toLocaleString("en-US")}</td>
                    <td className={r.net >= 0 ? "pl-up" : "pl-down"}><b>{k(r.net)}</b></td>
                    <td className={r.chg == null || r.chg === 0 ? "" : r.chg > 0 ? "pl-up" : "pl-down"}>{r.chg == null ? "–" : k(r.chg)}</td>
                    <td className="pl-funds-opt">{r.pctLong}% / {r.pctShort}%</td>
                    <td>{r.longShare}%</td>
                    <td className="pl-funds-opt">{r.traders ? `${r.traders[0]} / ${r.traders[1]}` : "–"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="pl-news-foot">
            <T>{"The first two rows are the Legacy report's split; below them the detailed report's groups."}</T>{" "}
            <T>{`Open interest ${m.weeks.at(-1)!.oi.toLocaleString("en-US")} contracts`}</T>{m.total ? <T>{` · ${m.total} traders`}</T> : null}.
          </p>

          <div className="pl-cot-chart-head">
            <div className="pl-cot-toggles">
              {["spec", "comm", ...cats].map((s) => (
                <button key={s} type="button" className={`pl-chip-toggle ${active.includes(s) ? "is-on" : ""}`} style={active.includes(s) ? { borderColor: SERIES_COLOR[s], color: SERIES_COLOR[s] } : undefined}
                  onClick={() => setSeries(active.includes(s) ? active.filter((x) => x !== s) : [...active, s])}>
                  <T>{SERIES_LABEL[s]}</T>
                </button>
              ))}
              <button type="button" className={`pl-chip-toggle ${showPrice ? "is-on" : ""}`} onClick={() => setShowPrice((v) => !v)}><T>{"Price"}</T></button>
            </div>
            <Segmented label={__t("Range")} options={RANGES} value={range} onChange={setRange} />
          </div>
          <HistoryChart m={m} series={active} range={range} price={showPrice && price?.key === key ? price.points : null} />
          <p className="pl-news-foot"><T>{"Net positions by group (left axis) and the price (right axis, grey). Hover or tap for the week's figures."}</T></p>
        </Card>
      )}

      <Card title={__t("COT for a pair")} info={__t("Compares large speculators' COT index on both sides of a pair (USD from the dollar index futures). Specs favouring the base by 30 points or more lean the pair up; by −30 or less, down.")}>
        <div className="pl-cot-pair-pick">
          <select className="pl-econ-ccy" value={pairA} onChange={(e) => setPairA(e.target.value)} style={{ borderColor: "#f97316" }}>
            {COT_MARKETS.filter((x) => x.group === "Currencies" || x.key === "XAU" || x.key === "XAG").map((x) => <option key={x.key} value={x.key}>{flag(x.key)} {x.key}</option>)}
          </select>
          <span className="pl-flat">/</span>
          <select className="pl-econ-ccy" value={pairB} onChange={(e) => setPairB(e.target.value)} style={{ borderColor: "#60a5fa" }}>
            {COT_MARKETS.filter((x) => x.group === "Currencies").map((x) => <option key={x.key} value={x.key}>{flag(x.key)} {x.key}</option>)}
          </select>
        </div>
        {!pair || pairA === pairB ? (
          <Empty><T>{"Pick two different markets."}</T></Empty>
        ) : (
          <div className="pl-cot-pair">
            {[pair.base, pair.quote].map((o) => (
              <div key={o.key} className="pl-cot-pair-side">
                <b>{flag(o.key)} {o.key}</b>
                <span><T>{"Large specs"}</T> <b className={o.spec >= 0 ? "pl-up" : "pl-down"}>{k(o.spec)}</b> {o.specChg != null && <small className={o.specChg >= 0 ? "pl-up" : "pl-down"}>{k(o.specChg)}</small>}</span>
                <span><T>{"Specs index"}</T> <IndexBar v={o.specIdx} /></span>
              </div>
            ))}
            <div className="pl-cot-pair-verdict">
              <span className={`pl-pill ${pair.bias === "bullish" ? "pl-up" : pair.bias === "bearish" ? "pl-down" : "pl-flat"}`}>
                {pair.bias === "bullish" ? <T>{`Bullish ${pairA}/${pairB}`}</T> : pair.bias === "bearish" ? <T>{`Bearish ${pairA}/${pairB}`}</T> : <T>{"No clear edge"}</T>}
              </span>
              <p className="pl-field-hint">
                <T>{`Specs are ${pair.base.specIdx! >= 50 ? "bullish" : "bearish"} ${pairA} (${pair.base.specIdx}/100) and ${pair.quote.specIdx! >= 50 ? "bullish" : "bearish"} ${pairB} (${pair.quote.specIdx}/100): a gap of ${pair.diff > 0 ? "+" : ""}${pair.diff} points.`.replace(/\((\d+)\/100\)/g, "($1 of 100)")}</T>
              </p>
            </div>
          </div>
        )}
      </Card>
    </>
  );
}
