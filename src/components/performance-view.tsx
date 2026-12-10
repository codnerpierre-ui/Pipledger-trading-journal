"use client";

import { useEffect, useMemo, useState, type CSSProperties } from "react";
import { CURRENCY_FLAGS, MAJORS, type Ccy } from "@/lib/market";
import { BY_ID, CATALOG, PRESETS, RANGES, TIMEFRAMES, applyQuotes, defaultTf, timeframesFor, type Tf, currencyLines, performance, ranking, spread, type Aligned, type Quote, type Range } from "@/lib/perf";
import { niceTicks } from "./dashboard/charts";
import { useT, T } from "./prefs";
import { Card, Empty, Segmented, useSize } from "./dashboard/ui";
import { CCY_COLORS } from "./markets";
import "./dashboard/dashboard.css";

const PALETTE = ["#2dd4bf", "#60a5fa", "#f472b6", "#facc15", "#a78bfa", "#fb923c", "#4ade80", "#f87171", "#22d3ee", "#e879f9", "#a3e635", "#fda4af"];
const GROUPS = [...new Set(CATALOG.map((m) => m.group))];

type Load = { state: "idle" | "loading" } | { state: "error"; message: string } | { state: "ready"; data: Aligned & { missing: string[] } };
interface Line { id: string; label: string; short: string; color: string; values: (number | null)[] }

const QUOTE_MS = 5_000;
const fmtVal = (v: number, unit: string) => `${v > 0 ? "+" : ""}${v.toFixed(unit === "bp" ? 1 : 2)}${unit === "bp" ? " bp" : "%"}`;

const clip = (s: string, n: number) => (s.length <= n ? s : `${s.slice(0, Math.max(1, n - 1))}…`);

function tickLabel(t: number, range: Range) {
  const d = new Date(t * 1000);
  if (range === "1D") return d.toLocaleTimeString("en-US", { hour: "2-digit", minute: "2-digit", hour12: false });
  if (range === "5D") return `${d.toLocaleDateString("en-US", { weekday: "short" })} ${d.toLocaleTimeString("en-US", { hour: "2-digit", minute: "2-digit", hour12: false })}`;
  if (range === "5Y") return d.toLocaleDateString("en-US", { month: "short", year: "2-digit" });
  return d.toLocaleDateString("en-US", { month: "short", day: "numeric" });
}

export function PerformanceView() {
  const __t = useT();
  const [preset, setPreset] = useState<string>("ccy");
  const [custom, setCustom] = useState<string[]>(["^GSPC", "GC=F", "CL=F", "BTC-USD"]);
  const [spreads, setSpreads] = useState<{ a: string; b: string }[]>([]);
  const [range, setRange] = useState<Range>("1M");
  const [tf, setTf] = useState<"Auto" | Tf>("Auto");
  const allowed = useMemo(() => timeframesFor(range, new Date()), [range]);
  const effTf: Tf = tf !== "Auto" && allowed.includes(tf) ? tf : defaultTf(range);
  const step = TIMEFRAMES[effTf].step;
  const [load, setLoad] = useState<Load>({ state: "idle" });
  const [hidden, setHidden] = useState<Set<string>>(new Set());
  const [focus, setFocus] = useState<string | null>(null);
  const [pinned, setPinned] = useState<string | null>(null);
  const p = PRESETS.find((x) => x.id === preset);
  const tr = useT();

  const symbols = useMemo(() => {
    if (p) return p.symbols;
    return [...new Set([...custom, ...spreads.flatMap((s) => [s.a, s.b])])];
  }, [p, custom, spreads]);
  const key = `${symbols.join(",")}|${range}|${effTf}`;

  useEffect(() => {
    let alive = true;
    const go = async () => {
      if (symbols.length === 0) return;
      setLoad((l) => (l.state === "ready" ? l : { state: "loading" }));
      try {
        const r = await fetch(`/api/market/series?symbols=${encodeURIComponent(symbols.join(","))}&range=${range}&tf=${effTf}`);
        const json = await r.json();
        if (!r.ok) throw new Error(json.error ?? "Prices are unavailable right now.");
        if (alive) setLoad({ state: "ready", data: json });
      } catch (e) {
        if (alive) setLoad({ state: "error", message: (e as Error).message });
      }
    };
    const first = setTimeout(go, 0);
    // Fresh bars now and then; live quotes below fill the time in between.
    const intraday = step < 86_400;
    const id = setInterval(go, intraday ? 60_000 : 300_000);
    return () => {
      alive = false;
      clearTimeout(first);
      clearInterval(id);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);

  // Live prices every few seconds while the page is visible.
  const [quotes, setQuotes] = useState<{ key: string; q: Record<string, Quote> }>({ key: "", q: {} });
  const [now, setNow] = useState(() => Math.floor(Date.now() / 1000));
  const quoteKey = symbols.join(",");
  useEffect(() => {
    let alive = true;
    let busy = false;
    const poll = async () => {
      if (busy || !quoteKey || document.visibilityState !== "visible") return;
      busy = true;
      try {
        const r = await fetch(`/api/market/quotes?symbols=${encodeURIComponent(quoteKey)}`);
        if (r.ok) {
          const json = (await r.json()) as { quotes: Record<string, Quote> };
          if (alive) setQuotes((prev) => ({ key: quoteKey, q: prev.key === quoteKey ? { ...prev.q, ...json.quotes } : json.quotes }));
        }
      } catch {
        // Keep the last prices; the next poll tries again.
      } finally {
        busy = false;
      }
    };
    const first = setTimeout(poll, 400);
    const id = setInterval(poll, QUOTE_MS);
    const vis = () => document.visibilityState === "visible" && poll();
    document.addEventListener("visibilitychange", vis);
    return () => {
      alive = false;
      clearTimeout(first);
      clearInterval(id);
      document.removeEventListener("visibilitychange", vis);
    };
  }, [quoteKey]);
  useEffect(() => {
    const id = setInterval(() => setNow(Math.floor(Date.now() / 1000)), 1000);
    return () => clearInterval(id);
  }, []);
  const liveQuotes = quotes.key === quoteKey ? quotes.q : {};
  const newestQuote = Math.max(0, ...Object.values(liveQuotes).map((q) => q.time));
  const isLive = newestQuote > now - 120;
  const data = useMemo(
    () => (load.state === "ready" ? applyQuotes(load.data, liveQuotes, step) : null),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [load, quotes, step],
  );

  const { lines, unit } = useMemo(() => {
    if (!data) return { lines: [] as Line[], unit: "%" };
    const d = data;
    if (p?.currencies) {
      const c = currencyLines(d);
      return { unit: "%", lines: MAJORS.map((x) => ({ id: x, label: `${CURRENCY_FLAGS[x as Ccy]} ${x}`, short: x, color: CCY_COLORS[x as Ccy], values: c[x as Ccy] })) };
    }
    const ids = (p ? p.symbols : custom).filter((s) => d.cols[s]);
    const kinds = new Set(ids.map((s) => BY_ID.get(s)?.kind));
    const allYields = kinds.size === 1 && kinds.has("yield");
    const perf = (s: string) => performance(d.cols[s] ?? [], BY_ID.get(s)?.kind ?? "price", !allYields);
    const out: Line[] = ids.map((s, i) => ({ id: s, label: BY_ID.get(s)?.label ?? s, short: BY_ID.get(s)?.short ?? s, color: PALETTE[i % PALETTE.length], values: perf(s) }));
    if (!p) {
      spreads.forEach((sp, i) => {
        if (!d.cols[sp.a] || !d.cols[sp.b]) return;
        out.push({ id: `${sp.a}−${sp.b}`, label: `${BY_ID.get(sp.a)?.label} − ${BY_ID.get(sp.b)?.label}`, short: `${BY_ID.get(sp.a)?.short}−${BY_ID.get(sp.b)?.short}`, color: PALETTE[(ids.length + i + 3) % PALETTE.length], values: spread(perf(sp.a), perf(sp.b)) });
      });
    }
    return { lines: out, unit: allYields ? "bp" : "%" };
  }, [data, p, custom, spreads]);

  const t = data?.t ?? [];
  const shown = lines.filter((l) => !hidden.has(l.id));
  const rank = ranking(Object.fromEntries(lines.map((l) => [l.id, l.values])));
  const active = pinned ?? focus;
  const toggle = (id: string) => setHidden((h) => {
    const n = new Set(h);
    if (n.has(id)) n.delete(id);
    else n.add(id);
    return n;
  });

  return (
    <>
      <div className="pl-perf-bar">
        <div className="pl-perf-presets" role="tablist" aria-label={__t("Presets")}>
          {PRESETS.map((x) => (
            <button key={x.id} type="button" role="tab" aria-selected={preset === x.id} className={preset === x.id ? "is-on" : ""} onClick={() => { setPreset(x.id); setHidden(new Set()); setPinned(null); }}>{tr(x.label)}</button>
          ))}
          <button type="button" role="tab" aria-selected={!p} className={`is-custom ${!p ? "is-on" : ""}`} onClick={() => { setPreset("custom"); setHidden(new Set()); setPinned(null); }}>✦ {tr("Custom")}</button>
        </div>
        <div className="pl-perf-time">
          <Segmented label={__t("Range")} options={Object.keys(RANGES) as Range[]} value={range} onChange={setRange} />
          <Segmented label={__t("Timeframe")} options={["Auto", ...allowed] as ("Auto" | Tf)[]} value={tf !== "Auto" && allowed.includes(tf) ? tf : "Auto"} onChange={setTf} />
        </div>
      </div>

      {!p && <CustomBuilder custom={custom} setCustom={setCustom} spreads={spreads} setSpreads={setSpreads} />}

      <div className="pl-grid pl-perf-layout">
        <Card title={p ? p.label : __t("Custom comparison")} info={__t(`Change since the first bar on screen${unit === "bp" ? ", in basis points" : ", in %"}. Hover a line or a market to highlight it, tap to pin it, tap the eye to hide it.${p?.currencies ? " Currency strength = each currency against the other seven majors." : ""}`)}
          right={load.state === "ready" ? (
            <span className={`pl-perf-live ${isLive ? "is-on" : ""}`}>
              <span className="pl-live-dot is-on" aria-hidden={!isLive} hidden={!isLive} />
              {isLive ? <><T>{"LIVE ·"}</T>{" "}{Math.max(0, now - newestQuote) < 3 ? tr("just now") : `${now - newestQuote}s`}</> : newestQuote ? <>{tr("Market closed")} · {new Date(newestQuote * 1000).toLocaleString("en-US", { weekday: "short", hour: "2-digit", minute: "2-digit", hour12: false })}</> : <>{t.length} <T>{"bars"}</T></>}
              <em><T>{"· Yahoo Finance"}</T></em>
            </span>
          ) : undefined}>
          {load.state === "error" ? (
            <Empty>{<T>{load.message}</T>}</Empty>
          ) : load.state !== "ready" ? (
            <div className="pl-shimmer" style={{ height: 420, borderRadius: 14 }} />
          ) : shown.length === 0 ? (
            <Empty>{tr("Nothing to show. Add a market or unhide one.")}</Empty>
          ) : (
            <PerfChart t={t} lines={shown} unit={unit} range={range} step={step} live={isLive} active={active} onFocus={setFocus} onPin={(id) => setPinned((x) => (x === id ? null : id))} />
          )}
          {load.state === "ready" && load.data.missing.length > 0 && (
            <p className="pl-news-foot">{tr("No data right now for")} {load.data.missing.map((s) => BY_ID.get(s)?.label ?? s).join(", ")}.</p>
          )}
        </Card>

        <Card title={__t("Leaderboard")} info={__t("Every line ranked by its change over the range. Tap a row to pin it on the chart; the eye shows or hides it.")}>
          {rank.length === 0 ? (
            <Empty>{tr("Loading…")}</Empty>
          ) : (
            <ol className="pl-perf-rank">
              {rank.map((r, i) => {
                const l = lines.find((x) => x.id === r.id)!;
                const max = Math.max(0.01, ...rank.map((x) => Math.abs(x.last)));
                const off = hidden.has(r.id);
                return (
                  <li key={r.id} className={`${active === r.id ? "is-focus" : ""} ${off ? "is-off" : ""}`} style={{ "--c": l.color } as CSSProperties}
                    onPointerEnter={(e) => e.pointerType === "mouse" && setFocus(r.id)} onPointerLeave={() => setFocus(null)}>
                    <span className="pl-perf-pos">{i + 1}</span>
                    <button type="button" className="pl-perf-name" onClick={() => setPinned((x) => (x === r.id ? null : r.id))}>
                      <i /> {<T>{l.label}</T>}
                    </button>
                    <b className={r.last >= 0 ? "pl-up" : "pl-down"}>{fmtVal(r.last, unit)}</b>
                    <button type="button" className="pl-perf-eye" onClick={() => toggle(r.id)} aria-label={off ? __t(`Show ${l.label}`) : __t(`Hide ${l.label}`)}>{off ? "◌" : "◉"}</button>
                    <span className="pl-perf-meter"><span className={r.last >= 0 ? "is-up" : "is-down"} style={{ width: `${(Math.abs(r.last) / max) * 100}%` }} /></span>
                  </li>
                );
              })}
            </ol>
          )}
        </Card>
      </div>
    </>
  );
}

function CustomBuilder({ custom, setCustom, spreads, setSpreads }: {
  custom: string[];
  setCustom: (f: (c: string[]) => string[]) => void;
  spreads: { a: string; b: string }[];
  setSpreads: (f: (s: { a: string; b: string }[]) => { a: string; b: string }[]) => void;
}) {
  const __t = useT();
  const [a, setA] = useState("USDCAD=X");
  const [b, setB] = useState("CL=F");
  const tr = useT();
  const options = (
    <>
      {GROUPS.map((g) => (
        <optgroup key={g} label={tr(g)}>
          {CATALOG.filter((m) => m.group === g).map((m) => <option key={m.id} value={m.id}>{tr(m.label)}</option>)}
        </optgroup>
      ))}
    </>
  );
  return (
    <div className="pl-perf-custom">
      <div className="pl-perf-chips">
        {custom.map((s) => (
          <span key={s} className="pl-perf-chip"><T>{BY_ID.get(s)?.label ?? s}</T><button type="button" aria-label={__t("Remove")} onClick={() => setCustom((c) => c.filter((x) => x !== s))}>×</button></span>
        ))}
        {spreads.map((sp, i) => (
          <span key={`${sp.a}-${sp.b}-${i}`} className="pl-perf-chip is-spread">{<T>{BY_ID.get(sp.a)?.label}</T>} − {<T>{BY_ID.get(sp.b)?.label}</T>}<button type="button" aria-label={__t("Remove")} onClick={() => setSpreads((s) => s.filter((_, j) => j !== i))}>×</button></span>
        ))}
        {custom.length < 10 && (
          <select className="pl-perf-add" value="" onChange={(e) => { const v = e.target.value; if (v) setCustom((c) => (c.includes(v) ? c : [...c, v])); }} aria-label={__t("Add a market")}>
            <option value="">＋ {tr("Add market")}</option>
            {options}
          </select>
        )}
      </div>
      <div className="pl-perf-spread">
        <span>{tr("Spread")}</span>
        <select value={a} onChange={(e) => setA(e.target.value)} aria-label={__t("First market")}>{options}</select>
        <em>−</em>
        <select value={b} onChange={(e) => setB(e.target.value)} aria-label={__t("Second market")}>{options}</select>
        <button type="button" className="pl-btn" disabled={a === b || spreads.length >= 4} onClick={() => setSpreads((s) => [...s, { a, b }])}>{tr("Add spread")}</button>
      </div>
    </div>
  );
}

function PerfChart({ t, lines, unit, range, step, live, active, onFocus, onPin }: {
  t: number[];
  lines: Line[];
  unit: string;
  range: Range;
  step: number;
  live: boolean;
  active: string | null;
  onFocus: (id: string | null) => void;
  onPin: (id: string) => void;
}) {
  const __t = useT();
  const [ref, size] = useSize<HTMLDivElement>();
  const [hover, setHover] = useState<number | null>(null);
  const compact = size.width > 0 && size.width < 560;
  const height = compact ? 380 : 460;
  const padL = compact ? 40 : 52;
  const tagW = compact ? 66 : 122;
  const padR = tagW + 10;
  const padT = 14;
  const padB = 28;
  const w = Math.max(0, size.width - padL - padR);
  const h = height - padT - padB;
  const n = t.length;
  const vals = lines.flatMap((l) => l.values.filter((v): v is number => v != null));
  const ticks = niceTicks(Math.min(0, ...vals), Math.max(0, ...vals), 6);
  const lo = ticks[0];
  const hi = ticks[ticks.length - 1];
  const x = (i: number) => padL + (n <= 1 ? 0 : (w * i) / (n - 1));
  const y = (v: number) => padT + h - ((v - lo) / (hi - lo || 1)) * h;
  const path = (arr: (number | null)[]) => arr.reduce<string>((d, v, i) => (v == null ? d : `${d}${d && arr[i - 1] != null ? "L" : "M"}${x(i).toFixed(1)},${y(v).toFixed(1)}`), "");
  const lastOf = (l: Line) => [...l.values].reverse().find((v) => v != null) ?? 0;
  // End tags, nudged apart so they don't overlap.
  const tags = lines.map((l) => ({ l, v: lastOf(l), y: y(lastOf(l)) })).sort((a, b) => a.y - b.y);
  for (let i = 1; i < tags.length; i++) tags[i].y = Math.max(tags[i].y, tags[i - 1].y + 17);
  const overflow = tags.length ? tags[tags.length - 1].y - (padT + h) : 0;
  if (overflow > 0) for (const tg of tags) tg.y -= overflow;
  const order = active ? [...lines.filter((l) => l.id !== active), ...lines.filter((l) => l.id === active)] : lines;
  const labelEvery = Math.max(1, Math.ceil(n / Math.max(2, Math.floor(w / 92))));
  const at = (e: { clientX: number; clientY: number; currentTarget: Element }) => {
    const r = e.currentTarget.getBoundingClientRect();
    const i = Math.max(0, Math.min(n - 1, Math.round(((e.clientX - r.left) / (w || 1)) * (n - 1))));
    const py = e.clientY - r.top + padT;
    let best: string | null = null;
    let dist = 16;
    for (const l of lines) {
      const v = l.values[i];
      if (v == null) continue;
      const d = Math.abs(y(v) - py);
      if (d < dist) { dist = d; best = l.id; }
    }
    return { i, best };
  };

  return (
    <div ref={ref} className="pl-chart pl-perf-chart" style={{ height }}>
      {size.width > 0 && (
        <svg width={size.width} height={height} role="img" aria-label={__t("Performance comparison chart")}>
          {ticks.map((tk) => (
            <g key={tk}>
              <line x1={padL} x2={padL + w} y1={y(tk)} y2={y(tk)} className={tk === 0 ? "pl-axis-zero" : "pl-gridline"} />
              <text x={padL - 8} y={y(tk)} dy="0.32em" textAnchor="end" className="pl-tick">{tk > 0 ? "+" : ""}{tk}{unit === "bp" ? "" : "%"}</text>
            </g>
          ))}
          {t.map((tm, i) => (i % labelEvery === 0 ? <text key={tm} x={x(i)} y={height - 8} textAnchor="middle" className="pl-tick">{tickLabel(tm, range)}</text> : null))}
          {order.map((l) => {
            const on = active === l.id;
            const dim = active != null && !on;
            const d = path(l.values);
            return (
              <g key={l.id} className={`pl-index-line ${on ? "is-on" : ""} ${dim ? "is-dim" : ""}`}>
                <path d={d} fill="none" stroke={l.color} strokeWidth={on ? 9 : 4} opacity={on ? 0.25 : 0.12} />
                <path d={d} fill="none" stroke={l.color} strokeWidth={on ? 3 : 1.7} strokeLinejoin="round" />
              </g>
            );
          })}
          {live && lines.map((l) => {
            const i = l.values.length - 1;
            const v = l.values[i];
            if (v == null) return null;
            return (
              <g key={l.id} className={active && active !== l.id ? "pl-perf-end is-dim" : "pl-perf-end"}>
                <circle cx={x(i)} cy={y(v)} r={7} fill={l.color} className="pl-perf-ping" />
                <circle cx={x(i)} cy={y(v)} r={3} fill={l.color} />
              </g>
            );
          })}
          {tags.map(({ l, v, y: ty }) => (
            <g key={l.id} transform={`translate(${padL + w + 6},${ty})`} className={active && active !== l.id ? "pl-perf-tag is-dim" : "pl-perf-tag"} onClick={() => onPin(l.id)}>
              <rect x="0" y="-9" width={tagW} height="18" rx="5" fill={l.color} />
              {!compact && <text x="6" y="4" className="pl-perf-tag-name">{clip(l.short, 16 - fmtVal(v, unit).length)}</text>}
              <text x={tagW - 6} y="4" textAnchor="end" className="pl-perf-tag-val">{compact ? fmtVal(v, unit).replace(" bp", "") : fmtVal(v, unit)}</text>
            </g>
          ))}
          {hover != null && <line x1={x(hover)} x2={x(hover)} y1={padT} y2={padT + h} className="pl-crosshair" />}
          <rect x={padL} y={padT} width={w} height={h} fill="transparent"
            onPointerMove={(e) => {
              const { i, best } = at(e);
              setHover(i);
              if (e.pointerType === "mouse") onFocus(best);
            }}
            onPointerLeave={() => { setHover(null); onFocus(null); }}
            onClick={(e) => { const { best } = at(e); if (best) onPin(best); }} />
        </svg>
      )}
      {hover != null && (
        <div className="pl-tooltip" style={x(hover) > padL + w * 0.5 ? { left: x(hover) - 14, top: 10, transform: "translateX(-100%)" } : { left: x(hover) + 14, top: 10 }}>
          <div className="pl-tooltip-date">{new Date(t[hover] * 1000).toLocaleString("en-US", { month: "short", day: "numeric", year: range === "5Y" ? "numeric" : undefined, hour: step < 86_400 ? "2-digit" : undefined, minute: step < 86_400 ? "2-digit" : undefined, hour12: false })}</div>
          {[...lines].filter((l) => l.values[hover] != null).sort((a, b) => (b.values[hover] ?? 0) - (a.values[hover] ?? 0)).map((l) => (
            <div key={l.id} className={`pl-tooltip-row ${active === l.id ? "is-focus" : ""}`}>
              <i style={{ background: l.color }} />{<T>{l.label}</T>}<b>{fmtVal(l.values[hover]!, unit)}</b>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
