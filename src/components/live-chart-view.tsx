"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { BT_INSTRUMENTS, BT_TIMEFRAMES, TF_LABEL, orderKind, type BtTimeframe, type BtTrade, type Candle } from "@/lib/backtest";
import { rangeStart, rangeTf, type RangeId } from "@/lib/chart-range";
import { LAYOUTS, LAYOUT_LABEL, cleanMulti, paneCount, swapWithMain, type Layout, type MultiState } from "@/lib/multi-chart";
import { MultiChartPane } from "./multi-chart-pane";
import type { Drawing } from "@/lib/drawings";
import { LIVE_TF, chartInstrument, historyFrom, keepLive, mergeTick, pickTimeframe, sessionOpen, toChartTrade, type JournalTradeLite } from "@/lib/live-chart";
import { lotsForRisk, pnlUsd } from "@/lib/paper";
import { PaperTradePanel, usePaper, type PaperPrefill } from "./paper-trade";
import { BrokerDialog, useBroker } from "./broker-connect";
import { useBrokerTrade } from "./broker-trade";
import { instrument as instrumentInfo } from "@/lib/instruments";
import { ChartStylePicker, MarketButton, MarketSearch, TimeframePicker } from "./chart-pickers";
import { cleanStudies, type ChartStyle } from "@/lib/indicators";
import { ReplayChart, STUDIES_KEY, when } from "./replay-chart";
import { ReplayChartTV } from "./replay-chart-tv";
import { ChartBoundary } from "./chart-boundary";
import { PairMacroPanel } from "./pair-macro-panel";
import { EconCharts } from "./econ-charts";
import { eventCurrencies, pairSides, type ChartEvent } from "@/lib/pair-macro";
import { T, useLang, useT, useTheme, useTimeZone } from "./prefs";
import { TradingViewWidget } from "./tradingview-widget";
import { WatchPanel, savedWatchTab, saveWatchTab, type WatchTab } from "./watch-panel";
import type { Watchlists } from "@/lib/watchlists";
import { askConfirm, tell } from "@/lib/popups";

const sec = (iso: string) => Math.floor(Date.parse(iso) / 1000);
const money = (v: number) => `${v > 0 ? "+" : v < 0 ? "−" : ""}$${Math.abs(v).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const tone = (v: number | null) => (v == null ? "" : v > 0 ? "pl-up" : v < 0 ? "pl-down" : "");

/** soft: show the chart without waiting for history back to t0 (a feed may not reach that far). */
type Focus = { key: string; t0: number; t1: number; range?: RangeId; soft?: boolean };

export function LiveChartView({ trades, initialSymbol, initialTf, focusId, initialDrawings, premium = false, watchlists }: {
  watchlists: Watchlists;
  trades: JournalTradeLite[];
  initialSymbol: string;
  initialTf: BtTimeframe;
  focusId: string | null;
  initialDrawings: Drawing[];
  premium?: boolean;
}) {
  const tr = useT();
  const tz = useTimeZone();
  const [symbol, setSymbol] = useState(initialSymbol);
  // Watchlist / alerts side panel; opens where it was left (open by default on wide screens).
  const [wpTab, setWpTabState] = useState<WatchTab | null>(null);
  const [hoverBar, setHoverBar] = useState<number | null>(null);
  useEffect(() => { const id = setTimeout(() => setWpTabState(savedWatchTab()), 0); return () => clearTimeout(id); }, []);
  const setWpTab = (t: WatchTab | null) => { setWpTabState(t); saveWatchTab(t); };
  const [tf, setTf] = useState<BtTimeframe>(initialTf);
  const [candles, setCandles] = useState<Candle[]>([]);
  const [err, setErr] = useState<string | null>(null);
  const [updated, setUpdated] = useState<number | null>(null);
  // Journal trades and economic events show on the chart only once turned on (⋯ menu); the choice is kept.
  const [showTrades, setShowTradesState] = useState(false);
  const [showEvents, setShowEventsState] = useState(false);
  useEffect(() => {
    let t = false, e = false;
    try { t = localStorage.getItem("pl-live-show-trades") === "1"; e = localStorage.getItem("pl-live-show-events") === "1"; } catch {}
    if (focusId) t = true; // opened from a journal trade: show it
    const id = setTimeout(() => { setShowTradesState(t); setShowEventsState(e); }, 0);
    return () => clearTimeout(id);
  }, [focusId]);
  const setShowTrades = (f: (v: boolean) => boolean) => setShowTradesState((v) => { const n = f(v); try { localStorage.setItem("pl-live-show-trades", n ? "1" : "0"); } catch {} return n; });
  const setShowEvents = (f: (v: boolean) => boolean) => setShowEventsState((v) => { const n = f(v); try { localStorage.setItem("pl-live-show-events", n ? "1" : "0"); } catch {} return n; });
  const [events, setEvents] = useState<ChartEvent[]>([]);
  const [full, setFull] = useState(false);
  const [mode, setMode] = useState<"pl" | "tv">("pl");
  const theme = useTheme();
  const lang = useLang();
  const [drawings, setDrawings] = useState<Drawing[]>(initialDrawings);
  const [drawingsFor, setDrawingsFor] = useState<string | null>(initialSymbol);
  const savedJson = useRef(JSON.stringify(initialDrawings));
  const [save, setSave] = useState<"saved" | "saving" | "error">("saved");
  const [tradeOpen, setTradeOpen] = useState(false);
  const [prefill, setPrefill] = useState<PaperPrefill | null>(null);
  const practice = usePaper(symbol, tradeOpen);
  // Prices from the trader's own broker (cTrader) when linked, otherwise the public feed.
  const broker = useBroker();
  // Which account trades: a practice account, or the linked broker account (kept on this device).
  const [tradeSrc, setTradeSrc] = useState<"paper" | "broker">("paper");
  useEffect(() => {
    let v: string | null = null;
    try { v = window.localStorage.getItem("pl-trade-src"); } catch {}
    const id = setTimeout(() => setTradeSrc(v === "broker" ? "broker" : "paper"), 0);
    return () => clearTimeout(id);
  }, []);
  const pickTradeSrc = (m: "paper" | "broker") => { setTradeSrc(m); try { window.localStorage.setItem("pl-trade-src", m); } catch {} };
  const brokerOn = !!broker?.connected;
  const brokerAcc = useBrokerTrade(symbol, brokerOn && (tradeOpen || tradeSrc === "broker"), tradeOpen, practice.data?.chartRate ?? null);
  const tradeMode: "paper" | "broker" = brokerOn && tradeSrc === "broker" && brokerAcc.info ? "broker" : "paper";
  const paper: ReturnType<typeof usePaper> = tradeMode === "broker" ? brokerAcc : practice;
  const realLive = tradeMode === "broker" && !!brokerAcc.info?.account.live;
  const useBrokerFeed = !!broker?.connected && broker.useForChart;
  const [feed, setFeed] = useState<string | null>(null); // the broker's name while its prices show
  const [brokerOpen, setBrokerOpen] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  useEffect(() => {
    const r = new URLSearchParams(window.location.search).get("broker");
    if (!r) return;
    const text: Record<string, string> = {
      connected: "cTrader is connected: the chart now uses your broker's prices.",
      cancelled: "cTrader wasn't connected.",
      expired: "The cTrader sign-in expired. Try again.",
      failed: "cTrader couldn't be connected. Try again in a minute.",
      "no-accounts": "No trading account was found on that cTrader ID.",
      "not-configured": "cTrader is being set up for PipLedger. It will be available soon.",
    };
    // Connected: the dialog opens on its new state; anything else is a short notice.
    const id = setTimeout(() => (r === "connected" ? setBrokerOpen(true) : setNotice(text[r] ?? null)), 0);
    return () => clearTimeout(id);
  }, []);
  // Stop / target being dragged on the chart: shown at once, saved when the drag settles.
  const [levelEdits, setLevelEdits] = useState<Record<string, { sl?: number; tp?: number }>>({});
  const levelTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);

  const initialFocus = useMemo<Focus | null>(() => {
    const t = trades.find((x) => x.id === focusId);
    return t ? { key: `${t.id}:0`, t0: sec(t.openedAt), t1: t.closedAt ? sec(t.closedAt) : sec(t.openedAt) } : null;
  }, [trades, focusId]);
  const [focus, setFocus] = useState<Focus | null>(initialFocus);
  // Reach back far enough to show the focused trade.
  const [reach, setReach] = useState<number | null>(initialFocus?.t0 ?? null);

  const inst = chartInstrument(symbol)!;
  const spec = LIVE_TF[tf];

  // The URL follows the market and timeframe, so the page can be bookmarked or shared.
  useEffect(() => {
    const url = `/chart?symbol=${symbol}&tf=${tf}`;
    if (window.location.pathname + window.location.search !== url) window.history.replaceState(null, "", url);
  }, [symbol, tf]);

  // Candles: load, then refresh while the page is open (slower when the tab is hidden).
  useEffect(() => {
    let alive = true;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const from = reach != null ? historyFrom(tf, Math.floor(Date.now() / 1000), reach) : null;
    const load = async () => {
      try {
        const q = `symbol=${symbol}&tf=${tf}${from ? `&from=${from}` : ""}`;
        let j: { candles?: Candle[]; error?: string; source?: string; fallback?: boolean } = {};
        if (useBrokerFeed) {
          const b = await fetch(`/api/broker/candles?${q}`, { cache: "no-store" });
          j = await b.json().catch(() => ({ fallback: true }));
          if (!b.ok) j = { fallback: true };
        }
        if (!useBrokerFeed || j.fallback || !j.candles?.length) {
          const r = await fetch(`/api/chart/candles?${q}`);
          j = await r.json().catch(() => ({}));
          if (!r.ok) throw new Error(j.error ?? "Prices are unavailable right now. Try again in a minute.");
          j.source = undefined;
        }
        if (!alive) return;
        setFeed(j.source ?? null);
        // Keep the bar the live ticks are building if this refresh is a little behind it.
        const got = Array.isArray(j.candles) ? j.candles : [];
        if (got.length) setCandles((prev) => keepLive(got, prev));
        setErr(null);
        setUpdated(Date.now());
      } catch (e) {
        if (alive) setErr((e as Error).message);
      } finally {
        if (alive) timer = setTimeout(load, document.hidden ? spec.refreshMs * 4 : spec.refreshMs);
      }
    };
    load();
    return () => { alive = false; clearTimeout(timer); };
  }, [symbol, tf, reach, spec.refreshMs, useBrokerFeed]);

  // The broker's prices tick by tick (like its own platform), streamed from the server; the
  // polling below only fills in when the stream is quiet.
  const lastTick = useRef(0);
  const [streamTry, setStreamTry] = useState(0);
  const [ticking, setTicking] = useState(false);
  useEffect(() => {
    if (mode !== "pl" || !feed || typeof EventSource === "undefined") return;
    const step = tf === "W1" || tf === "MN" || tf === "D1" ? 0 : BT_TIMEFRAMES[tf].seconds;
    const es = new EventSource(`/api/broker/stream?symbol=${symbol}`);
    let retry: ReturnType<typeof setTimeout> | undefined;
    es.onmessage = (ev) => {
      try {
        const m = JSON.parse(ev.data) as { b: number | null; a: number | null; t: number };
        const p = m.b ?? null; // charts show the bid, like MT5 and cTrader
        if (p == null) return;
        if (!lastTick.current || Date.now() - lastTick.current > 15_000) setTicking(true);
        lastTick.current = Date.now();
        setCandles((cs) => mergeTick(cs, { t: m.t, o: p, h: p, l: p, c: p }, step));
      } catch { /* skip a bad message */ }
    };
    const giveUp = () => { es.close(); setTicking(false); };
    es.addEventListener("end", giveUp); // the broker doesn't list this market: polling only
    es.addEventListener("fail", () => { es.close(); setTicking(false); retry = setTimeout(() => setStreamTry((n) => n + 1), 10_000); });
    return () => { es.close(); clearTimeout(retry); setTicking(false); lastTick.current = 0; };
  }, [symbol, tf, mode, feed, streamTry]);

  // Between full refreshes, the latest 1-minute candle moves the last bar (every 5 seconds).
  useEffect(() => {
    if (mode !== "pl") return;
    let alive = true;
    const step = BT_TIMEFRAMES[tf].seconds;
    const id = setInterval(async () => {
      if (document.hidden) return;
      if (feed && Date.now() - lastTick.current < 15_000) return; // the stream is live
      try {
        const r = await fetch(feed ? `/api/broker/candles?symbol=${symbol}&tf=M1&recent=1` : `/api/chart/candles?symbol=${symbol}&tf=M1&recent=1`, feed ? { cache: "no-store" } : undefined);
        if (!r.ok) return;
        const j = await r.json();
        const m = Array.isArray(j.candles) ? (j.candles as Candle[]) : [];
        if (alive && m.length) setCandles((cs) => mergeTick(cs, m[m.length - 1], tf === "W1" || tf === "MN" ? 0 : step));
      } catch { /* the next full refresh catches up */ }
    }, feed ? 8000 : 4000);
    return () => { alive = false; clearInterval(id); };
  }, [symbol, tf, mode, feed]);

  // Economic events for the pair's currencies, marked on the chart and listed under it.
  const sides = pairSides(symbol);
  const evCcys = eventCurrencies(symbol);
  useEffect(() => {
    let alive = true;
    setEvents([]);
    if (eventCurrencies(symbol).length === 0) return;
    const load = () =>
      fetch(`/api/chart/events?symbol=${symbol}`)
        .then((r) => (r.ok ? r.json() : { events: [] }))
        .then((j) => alive && setEvents(Array.isArray(j.events) ? j.events : []))
        .catch(() => {});
    load();
    const id = setInterval(load, 5 * 60_000);
    return () => { alive = false; clearInterval(id); };
  }, [symbol]);

  // Drawings belong to a market: fetch them when it changes, save a moment after they change.
  useEffect(() => {
    if (drawingsFor === symbol) return;
    let alive = true;
    fetch(`/api/chart/drawings?symbol=${symbol}`)
      .then((r) => (r.ok ? r.json() : { drawings: [] }))
      .then((j) => {
        if (!alive) return;
        const ds = Array.isArray(j.drawings) ? j.drawings : [];
        savedJson.current = JSON.stringify(ds);
        setDrawings(ds);
        setDrawingsFor(symbol);
      })
      .catch(() => alive && (setDrawings([]), setDrawingsFor(symbol)));
    return () => { alive = false; };
  }, [symbol, drawingsFor]);
  useEffect(() => {
    if (drawingsFor !== symbol) return;
    const json = JSON.stringify(drawings);
    if (json === savedJson.current) return;
    const id = setTimeout(async () => {
      setSave("saving");
      try {
        const r = await fetch("/api/chart/drawings", { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ symbol, drawings }) });
        if (!r.ok) throw new Error();
        savedJson.current = json;
        setSave("saved");
      } catch {
        setSave("error");
      }
    }, 1200);
    return () => clearTimeout(id);
  }, [drawings, drawingsFor, symbol]);

  // Full screen: lock the page behind it, Esc leaves.
  useEffect(() => {
    if (!full) return;
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") setFull(false); };
    window.addEventListener("keydown", onKey);
    return () => { document.body.style.overflow = prev; window.removeEventListener("keydown", onKey); };
  }, [full]);

  const changeMarket = (s: string) => {
    if (s === symbol) return;
    setCandles([]);
    setFocus(null);
    setReach(null);
    setSymbol(s);
  };
  const changeTf = (v: BtTimeframe) => {
    if (v === tf) return;
    setCandles([]);
    setTf(v);
    // Keep the trade in view if the new timeframe still has data for it.
    if (focus && focus.t0 < Math.floor(Date.now() / 1000) - (BT_TIMEFRAMES[v].maxAgeDays - 1) * 86400) { setFocus(null); setReach(null); }
    else if (focus) setFocus({ ...focus, key: `${focus.key}:${v}` });
  };
  const showTrade = (t: JournalTradeLite) => {
    const t0 = sec(t.openedAt);
    const t1 = t.closedAt ? sec(t.closedAt) : Math.floor(Date.now() / 1000);
    const next = pickTimeframe(t0, t.closedAt ? t1 : null, Math.floor(Date.now() / 1000));
    if (next !== tf) setCandles([]);
    if (t.pair !== symbol) { setCandles([]); setSymbol(chartInstrument(t.pair)?.id ?? symbol); }
    setTf(next);
    setReach(t0);
    setShowTrades(() => true);
    setFocus({ key: `${t.id}:${Date.now()}`, t0, t1 });
    window.scrollTo({ top: 0, behavior: "smooth" });
  };

  // Markets: the usual list, plus any other pair from the journal.
  const extraPairs = useMemo(() => {
    const known = new Set(BT_INSTRUMENTS.map((i) => i.id));
    return [...new Set(trades.map((t) => chartInstrument(t.pair)?.id).filter((p): p is string => !!p && !known.has(p)))].sort();
  }, [trades]);
  const mine = useMemo(() => trades.filter((t) => chartInstrument(t.pair)?.id === symbol), [trades, symbol]);
  // A broker's lot can differ from PipLedger's contract (indices, oil…): risk on the chart follows the broker's.
  const contractSize = instrumentInfo(symbol).contract;
  const lotScale = tradeMode === "broker" && brokerAcc.info?.market.lotUnits && contractSize ? brokerAcc.info.market.lotUnits / contractSize : 1;
  // Positions and orders on this market (practice or broker), drawn like the backtest's trades (stop and target can be dragged).
  const paperTrades = useMemo<BtTrade[]>(() => {
    const d = paper.data;
    if (!d) return [];
    const now = candles[candles.length - 1]?.c ?? null;
    return d.positions.filter((p) => p.symbol === symbol).map((p) => {
      const edit = levelEdits[p.id] ?? {};
      const entry = p.entry ?? p.price ?? 0;
      const slv = edit.sl ?? p.sl;
      const tpv = edit.tp ?? p.tp;
      const sl = slv ?? entry;
      const risk = slv != null ? -(pnlUsd(p.symbol, p.side, p.lots, entry, slv, d.chartRate) ?? 0) * lotScale : 0;
      const usd = p.status !== "open" ? undefined : p.pnl ?? (now != null ? pnlUsd(p.symbol, p.side, p.lots, entry, now, d.chartRate) ?? undefined : undefined);
      return {
        id: `paper:${p.id}`, side: p.side, entry, sl, sl0: sl, tp: tpv, risk: Math.max(0, risk), openT: p.openedAt ?? p.createdAt,
        noStop: slv == null, lots: p.lots, usd,
        ...(p.status === "pending" ? { pending: p.type === "stop" ? "stop" as const : "limit" as const } : {}),
      };
    });
  }, [paper.data, symbol, levelEdits, candles, lotScale]);
  // Multi-chart layouts: the main chart plus up to three side charts, kept on this device.
  const [multi, setMultiState] = useState<MultiState>(() => cleanMulti(null, initialTf));
  const [layoutOpen, setLayoutOpen] = useState(false);
  const [moreOpen, setMoreOpen] = useState(false);
  // Chart type (candles, hollow, Heikin Ashi, bars, line, area, baseline), shared by every chart on the page.
  const [chartStyle, setChartStyleState] = useState<ChartStyle>("candles");
  useEffect(() => {
    let v: ChartStyle = "candles";
    try { v = cleanStudies(JSON.parse(localStorage.getItem(STUDIES_KEY) ?? "null")).style; } catch {}
    const id = setTimeout(() => setChartStyleState(v), 0);
    return () => clearTimeout(id);
  }, []);
  const setChartStyle = (st: ChartStyle) => {
    setChartStyleState(st);
    try { const cur = JSON.parse(localStorage.getItem(STUDIES_KEY) ?? "{}"); localStorage.setItem(STUDIES_KEY, JSON.stringify({ ...cur, style: st })); } catch {}
  };
  // Where the bar's menus open (fixed on the page: the bar scrolls sideways and would clip them).
  const [menuAt, setMenuAt] = useState<{ top: number; left: number }>({ top: 0, left: 0 });
  const placeMenu = (el: HTMLElement, w = 258) => {
    const r = el.getBoundingClientRect();
    setMenuAt({ top: r.bottom + 6, left: Math.max(8, Math.min(r.left, window.innerWidth - w)) });
  };
  useEffect(() => {
    let v: MultiState | null = null;
    try { v = cleanMulti(JSON.parse(localStorage.getItem("pl-multi") ?? "null"), initialTf); } catch {}
    if (!v) return;
    const id = setTimeout(() => setMultiState(v), 0);
    return () => clearTimeout(id);
  }, [initialTf]);
  const setMulti = (next: MultiState) => {
    setMultiState(next);
    try { localStorage.setItem("pl-multi", JSON.stringify(next)); } catch {}
  };
  const multiOn = multi.layout !== "1";
  const [replay, setReplay] = useState<{ picking: boolean; t: number | null; playing: boolean; speed: 1 | 2 | 4 | 8 } | null>(null);
  // The replay buttons float over the chart: drag the grip to move them (kept on this device).
  const [rpPos, setRpPos] = useState<{ x: number; y: number }>({ x: 0.5, y: 0.85 });
  const rpRef = useRef<HTMLDivElement | null>(null);
  const rpDrag = useRef<{ dx: number; dy: number } | null>(null);
  useEffect(() => {
    let v: { x: number; y: number } | null = null;
    try { const j = JSON.parse(localStorage.getItem("pl-live-replay-pos") ?? "null"); if (j && typeof j.x === "number" && typeof j.y === "number") v = { x: Math.min(1, Math.max(0, j.x)), y: Math.min(1, Math.max(0, j.y)) }; } catch {}
    if (!v) return;
    const id = setTimeout(() => setRpPos(v), 0);
    return () => clearTimeout(id);
  }, []);
  const placeRp = (cx: number, cy: number) => {
    const host = rpRef.current?.offsetParent as HTMLElement | null;
    const card = host?.getBoundingClientRect();
    const box = rpRef.current?.getBoundingClientRect();
    const d = rpDrag.current;
    if (!card || !box || !d) return null;
    const maxX = Math.max(1, card.width - box.width);
    const maxY = Math.max(1, card.height - box.height);
    return { x: Math.min(maxX, Math.max(0, cx - card.left - d.dx)) / maxX, y: Math.min(maxY, Math.max(0, cy - card.top - d.dy)) / maxY };
  };
  const candlesRef = useRef(candles);
  candlesRef.current = candles;
  const replayStep = (n: number) => setReplay((r) => {
    if (!r || r.t == null) return r;
    const cs = candlesRef.current;
    let i = cs.length - 1;
    while (i > 0 && cs[i].t > r.t) i--;
    const j = Math.min(cs.length - 1, Math.max(1, i + n));
    return { ...r, t: cs[j].t, playing: j >= cs.length - 1 ? false : r.playing };
  });
  useEffect(() => {
    if (!replay?.playing) return;
    const id = setInterval(() => replayStep(1), 1000 / replay.speed);
    return () => clearInterval(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [replay?.playing, replay?.speed]);
  // A new market or timeframe ends the replay.
  useEffect(() => { const id = setTimeout(() => setReplay(null), 0); return () => clearTimeout(id); }, [symbol, tf]);
  const chartTrades = useMemo(() => [...(showTrades ? mine.map((t) => toChartTrade(t, inst.pip)) : []), ...paperTrades], [showTrades, mine, inst.pip, paperTrades]);

  const ci = candles.length - 1;
  // Bar replay: pick a past candle, then step or play forward; the bars after it stay hidden.
  const rci = replay?.t != null ? Math.max(1, (() => { let i = ci; while (i > 0 && candles[i].t > replay.t!) i--; return i; })()) : ci;
  const inReplay = !!replay && replay.t != null;
  const last = candles[ci];
  const prev = candles[ci - 1];
  const stale = last ? Date.now() / 1000 - last.t > Math.max(3 * BT_TIMEFRAMES[tf].seconds, 15 * 60) + BT_TIMEFRAMES[tf].seconds : false;
  // Trading hours say open but the feed has nothing new yet (Yahoo is often late after the weekly open).
  const waiting = stale && sessionOpen(inst, Date.now() / 1000) === true;
  const ready = candles.length > 1 && (!focus || !!focus.range || !!focus.soft || candles[0].t <= focus.t0);
  // Drag a practice position's stop or target on the chart; saved once the drag settles.
  const saveLevel = (pid: string, which: "sl" | "tp", price: number | null) => paper.act({ action: "modify", id: pid, [which]: price }).then((e) => {
    setLevelEdits((m) => { const n = { ...m }; delete n[pid]; return n; });
    if (e) void tell(tr(e));
  });
  const onLevel = (id: string, which: "sl" | "tp", price: number) => {
    if (!id.startsWith("paper:")) return;
    const pid = id.slice(6);
    const v = +price.toFixed(inst.digits);
    setLevelEdits((m) => ({ ...m, [pid]: { ...m[pid], [which]: v } }));
    clearTimeout(levelTimer.current);
    levelTimer.current = setTimeout(() => void saveLevel(pid, which, v), 700);
  };
  const tradeActions = {
    editable: (id: string) => id.startsWith("paper:"),
    close: async (id: string) => {
      const p = paper.data?.positions.find((q) => `paper:${q.id}` === id);
      if (!p) return;
      if (realLive && !(await askConfirm(`${tr(p.status === "pending" ? "Cancel this order on your broker account?" : "Close this position on your broker account?")}\n${p.symbol} ${p.lots.toFixed(2)} ${tr("lots")}`, { ok: p.status === "pending" ? "Cancel order" : "Close position", danger: true }))) return;
      void paper.act({ action: p.status === "pending" ? "cancel" : "close", id: p.id }).then((e) => { if (e) void tell(tr(e)); });
    },
    setLevel: (id: string, which: "sl" | "tp", price: number | null) => { if (id.startsWith("paper:")) void saveLevel(id.slice(6), which, price); },
    closeAll: () => { void paper.act({ action: "closeall", symbol: inst.id }).then((e) => { if (e) void tell(tr(e)); }); },
    partial: async (id: string, pct: number) => {
      if (!id.startsWith("paper:")) return;
      if (realLive && !(await askConfirm(`${tr("Close part of this position on your broker account?")} (${pct}%)`, { ok: "Close position", danger: true }))) return;
      void paper.act({ action: "close", id: id.slice(6), pct }).then((e) => { if (e) void tell(tr(e)); });
    },
  };
  // The long/short tool's order button fills the ticket.
  const onPlaceOrder = (o: { side: "buy" | "sell"; entry: number; sl: number; tp: number; risk?: number }) => {
    const kind = last ? orderKind(o.side, o.entry, last.c, inst.pip) : "limit";
    const bal = paper.data?.summary.balance ?? 0;
    const riskUsd = o.risk ?? (bal ? bal * 0.01 : 100);
    const lots = lotsForRisk(symbol, o.side, kind === "market" && last ? last.c : o.entry, o.sl, riskUsd, paper.data?.chartRate);
    setPrefill({ side: o.side, type: kind, price: kind === "market" ? null : o.entry, sl: o.sl, tp: o.tp, lots, key: Date.now() });
    setTradeOpen(true);
  };

  // The main chart (also the first cell of a multi-chart layout).
  // The same TradingView-style chart as the backtest; the classic chart takes over if it fails.
  const renderMain = () => (
            <ChartBoundary fallback={
              <ReplayChart
                key={`${symbol}:${tf}`}
                candles={candles} ci={ci} trades={chartTrades} inst={inst} tf={tf} startT={0}
                drawings={drawingsFor === symbol ? drawings : []} setDrawings={setDrawings}
                fill={full || multiOn} onFullscreen={() => setFull((f) => !f)} focus={focus} timeZone={tz}
              />
            }>
              <ReplayChartTV
                key={`${symbol}:${tf}`}
                candles={candles} ci={rci} trades={inReplay ? chartTrades.filter((t) => t.openT <= candles[rci].t) : chartTrades} inst={inst} tf={tf} startT={0}
                pickBar={replay?.picking ? { active: true, onPick: (t) => setReplay((r) => ({ picking: false, t, playing: false, speed: r?.speed ?? 1 })) } : undefined}
                overlay={replay ? replayBar : undefined}
                drawings={drawingsFor === symbol ? drawings : []} setDrawings={setDrawings}
                fill={full || multiOn} onFullscreen={() => setFull((f) => !f)} focus={focus} timeZone={tz}
                chartStyle={chartStyle} onChartStyle={setChartStyle}
                events={showEvents ? events : undefined}
                onHover={wpTab === "data" ? setHoverBar : undefined}
                countdown={!stale && !inReplay} onLevel={inReplay ? undefined : onLevel} onPlaceOrder={inReplay ? undefined : onPlaceOrder} tradeActions={inReplay ? undefined : tradeActions}
                clock
                onRange={(r) => {
                  // A date-range button: the timeframe that fits, history back to the range's start, then frame it.
                  const now = Math.floor(Date.now() / 1000);
                  const next = rangeTf(r);
                  if (next !== tf) { setCandles([]); setTf(next); }
                  setReach(rangeStart(r, now) - 7 * 86_400);
                  setFocus({ key: `range:${r}:${Date.now()}`, t0: rangeStart(r, now), t1: now, range: r });
                }}
                onGoTo={(t) => {
                  setReach(t - 3 * 86_400);
                  setFocus({ key: `goto:${t}:${Date.now()}`, t0: t, t1: t, soft: true });
                }}
                onAlert={async (price) => {
                  const r = await fetch("/api/alerts", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ symbol, price: +price.toFixed(inst.digits) }) });
                  const j = (await r.json().catch(() => ({}))) as { error?: string };
                  return r.ok ? `${tr("Alert set at")} ${price.toFixed(inst.digits)}` : tr(j.error ?? "The alert could not be saved.");
                }}
                accountSize={paper.data?.summary.balance} riskAmount={paper.data ? Math.round(paper.data.summary.balance) / 100 : undefined}
              />
            </ChartBoundary>
  );
  const replayBar = replay && (
    <div ref={rpRef} className="pl-bt-controls is-floating pl-live-replay" role="toolbar" aria-label={tr("Bar replay")}
      style={{ left: `${rpPos.x * 100}%`, top: `${rpPos.y * 100}%`, transform: `translate(${-rpPos.x * 100}%, ${-rpPos.y * 100}%)` }}>
      <span className="pl-bt-grip" role="button" tabIndex={0} aria-label={tr("Drag to move the replay buttons")} title={tr("Drag to move the replay buttons")}
        onPointerDown={(e) => {
          const box = rpRef.current?.getBoundingClientRect();
          if (!box) return;
          e.currentTarget.setPointerCapture(e.pointerId);
          rpDrag.current = { dx: e.clientX - box.left, dy: e.clientY - box.top };
        }}
        onPointerMove={(e) => { if (!rpDrag.current) return; const p = placeRp(e.clientX, e.clientY); if (p) setRpPos(p); }}
        onPointerUp={(e) => {
          const p = placeRp(e.clientX, e.clientY);
          rpDrag.current = null;
          if (p) { setRpPos(p); try { localStorage.setItem("pl-live-replay-pos", JSON.stringify(p)); } catch {} }
        }}
        onPointerCancel={() => { rpDrag.current = null; }}>
        <svg viewBox="0 0 12 20" width="10" height="18" aria-hidden><g fill="currentColor"><circle cx="3" cy="4" r="1.6" /><circle cx="9" cy="4" r="1.6" /><circle cx="3" cy="10" r="1.6" /><circle cx="9" cy="10" r="1.6" /><circle cx="3" cy="16" r="1.6" /><circle cx="9" cy="16" r="1.6" /></g></svg>
      </span>
      {replay.picking ? (
        <span className="pl-live-replay-hint">⟲ {tr(replay.t == null ? "Tap a candle to start the replay" : "Tap a candle to start again from it")}</span>
      ) : <>
        <button type="button" className="pl-bt-ctl" onClick={() => setReplay((r) => r && { ...r, picking: true, playing: false })} title={tr("Pick another start")} aria-label={tr("Pick another start")}>⟲</button>
        <button type="button" className="pl-bt-ctl" onClick={() => replayStep(-1)} disabled={rci <= 1} title={tr("One bar back")} aria-label={tr("One bar back")}>−1</button>
        <button type="button" className={`pl-bt-play ${replay.playing ? "is-on" : ""}`} disabled={rci >= ci} onClick={() => setReplay((r) => r && { ...r, playing: !r.playing })} aria-label={replay.playing ? tr("Pause") : tr("Play")}>{replay.playing ? "❚❚" : "▶"}</button>
        <button type="button" className="pl-bt-ctl" onClick={() => replayStep(1)} disabled={rci >= ci} title={`+1 ${tr("bar")}`} aria-label={`+1 ${tr("bar")}`}>+1</button>
        <button type="button" className="pl-bt-ctl" onClick={() => replayStep(10)} disabled={rci >= ci}>+10</button>
        <button type="button" className="pl-bt-ctl pl-bt-speed" onClick={() => setReplay((r) => r && { ...r, speed: r.speed === 1 ? 2 : r.speed === 2 ? 4 : r.speed === 4 ? 8 : 1 })} title={tr("Speed")} aria-label={`${tr("Speed")} ${replay.speed}×`}>{replay.speed}×</button>
      </>}
      <button type="button" className="pl-bt-ctl pl-live-replay-x" onClick={() => setReplay(null)} title={tr("Back to live")} aria-label={tr("Back to live")}>✕ {tr("Live")}</button>
    </div>
  );
  const controls = (
    <div className="pl-live-bar">
      <MarketButton inst={inst} onClick={() => setSearchOpen(true)} />
      <TimeframePicker value={tf} onChange={changeTf} />
      {mode === "tv" ? (
        <button type="button" className="pl-btn pl-live-fs" onClick={() => setFull((f) => !f)} aria-label={full ? tr("Exit full screen") : tr("Full screen")}>{full ? "✕" : "⤢"}</button>
      ) : <>
      <span className="pl-live-icons" role="toolbar" aria-label={tr("Chart type")}>
        <ChartStylePicker value={chartStyle} onChange={setChartStyle} />
      </span>
      <span className="pl-live-icons" role="toolbar" aria-label={tr("Chart tools")}>
        <button type="button" className={`pl-live-ico ${replay ? "is-on" : ""}`} aria-pressed={!!replay} title={tr("Bar replay: pick a past candle and play the market forward")} aria-label={tr("Bar replay")}
          onClick={() => setReplay((r) => (r ? null : { picking: true, t: null, playing: false, speed: 1 }))}>
          <svg viewBox="0 0 20 20" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden><path d="M5 4v12" /><path d="M15.5 4.5L8 10l7.5 5.5z" /></svg>
        </button>
        <span className="pl-multi-pick">
          <button type="button" className={`pl-live-ico ${multiOn ? "is-on" : ""}`} aria-expanded={layoutOpen} title={tr("Chart layout")} aria-label={tr("Chart layout")} onClick={(e) => { placeMenu(e.currentTarget, 238); setLayoutOpen((o) => !o); setMoreOpen(false); }}>
            <LayoutIcon layout={multi.layout} />{multiOn && <small>{paneCount(multi.layout)}</small>}
          </button>
          {layoutOpen && <>
            <div className="pl-tvc-fly-back" onClick={() => setLayoutOpen(false)} />
            <div className="pl-multi-menu" style={menuAt} role="menu" aria-label={tr("Chart layout")}>
              {LAYOUTS.map((l) => (
                <button key={l} type="button" role="menuitemradio" aria-checked={multi.layout === l} className={multi.layout === l ? "is-on" : ""}
                  onClick={() => { setMulti({ ...multi, layout: l }); setLayoutOpen(false); }}>
                  <LayoutIcon layout={l} /><span><T>{LAYOUT_LABEL[l]}</T></span>
                </button>
              ))}
            </div>
          </>}
        </span>
        <span className="pl-multi-pick">
          <button type="button" className={`pl-live-ico ${moreOpen ? "is-on" : ""}`} aria-expanded={moreOpen} title={tr("More")} aria-label={tr("More")} onClick={(e) => { placeMenu(e.currentTarget); setMoreOpen((o) => !o); setLayoutOpen(false); }}>
            <svg viewBox="0 0 20 20" width="18" height="18" fill="currentColor" aria-hidden><circle cx="4.5" cy="10" r="1.6" /><circle cx="10" cy="10" r="1.6" /><circle cx="15.5" cy="10" r="1.6" /></svg>
          </button>
          {moreOpen && <>
            <div className="pl-tvc-fly-back" onClick={() => setMoreOpen(false)} />
            <div className="pl-multi-menu pl-live-more" style={menuAt} role="menu" aria-label={tr("More")}>
              <button type="button" role="menuitemcheckbox" aria-checked={showTrades} className={showTrades ? "is-on" : ""} onClick={() => setShowTrades((v) => !v)}>
                <span className="pl-live-more-ic" aria-hidden>◆</span><span><T>{"My trades"}</T>{mine.length ? ` (${mine.length})` : ""}</span><i>{showTrades ? "✓" : ""}</i>
              </button>
              {evCcys.length > 0 && (
                <button type="button" role="menuitemcheckbox" aria-checked={showEvents} className={showEvents ? "is-on" : ""} onClick={() => setShowEvents((v) => !v)}>
                  <span className="pl-live-more-ic" aria-hidden>⚑</span><span><T>{"Events"}</T></span><i>{showEvents ? "✓" : ""}</i>
                </button>
              )}
              <button type="button" role="menuitem" onClick={() => { setMoreOpen(false); setBrokerOpen(true); }}>
                <span className="pl-live-more-ic" aria-hidden>{feed ? "⛓" : "◎"}</span><span>{tr("Price feed")}: {feed ?? tr("Yahoo Finance")}</span><i />
              </button>
              <button type="button" role="menuitem" onClick={() => { setMoreOpen(false); setMode("tv"); }}>
                <span className="pl-live-more-ic" aria-hidden>↗</span><span><T>{"TradingView chart"}</T></span><i />
              </button>
            </div>
          </>}
        </span>
      </span>
      <span className="pl-live-spacer" />
      <span className={`pl-live-status is-compact ${err ? "is-error" : waiting ? "is-wait" : stale ? "is-closed" : "is-live"}`}
        title={err ? tr(err) : !last ? tr("Loading…") : waiting ? `${tr("Market open · waiting for prices from")} ${feed ?? "Yahoo"}` : stale ? `${tr("Market closed")} · ${tr("last candle")} ${when(last.t, tf, false, tz)}` : `${tr(ticking ? "Live ticks" : "Live")} · ${feed ?? tr("Yahoo Finance")}`}>
        {err ? <T>{"Prices unavailable"}</T>
          : !last ? <T>{"Loading…"}</T>
          : waiting ? <><i aria-hidden /> <T>{"Waiting"}</T></>
          : stale ? <T>{"Market closed"}</T>
          : <><i aria-hidden />{updated ? new Date(updated).toLocaleTimeString("en-GB", { timeZone: tz }) : tr("Live")}</>}
      </span>
      {save === "error" && <span className="pl-live-status is-error"><T>{"Drawings not saved"}</T></span>}
      </>}
      {mode === "pl" && (
        <button type="button" className={`pl-live-wlbtn ${wpTab ? "is-on" : ""}`} aria-pressed={!!wpTab} onClick={() => setWpTab(wpTab ? null : "watch")} aria-label={tr("Watchlist")}>
          <svg viewBox="0 0 20 20" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" aria-hidden><rect x="3.5" y="3" width="13" height="14" rx="2.5" /><path d="M7 7.5h6M7 10.5h6M7 13.5h4" /></svg>
          <span><T>{"Watchlist"}</T></span>
        </button>
      )}
      {mode === "pl" && (
        <button type="button" className={`pl-live-trade ${tradeOpen ? "is-on" : ""}`} aria-pressed={tradeOpen} onClick={() => setTradeOpen((v) => !v)}>
          <span aria-hidden>⇄</span> <T>{"Trade"}</T>{paper.data?.positions.length ? <em>{paper.data.positions.length}</em> : null}
        </button>
      )}
      {full && mode === "pl" && <button type="button" className="pl-btn pl-bt-fs-close" onClick={() => setFull(false)} aria-label={tr("Exit full screen")}>✕</button>}
    </div>
  );

  return (
    <div className={`pl-live ${full ? "has-full" : ""}`}>
      {!full && (
        <header className={`pl-live-head ${mode === "pl" ? "is-pl" : ""}`}>
          <div>
            <div className="pl-eyebrow"><T>{"PipLedger · Live chart"}</T></div>
            <h1>{inst.id} <small><T>{inst.label}</T></small></h1>
          </div>
          <div className="pl-live-mode" role="tablist" aria-label={tr("Chart")}>
            <button type="button" role="tab" aria-selected={mode === "pl"} className={mode === "pl" ? "is-on" : ""} onClick={() => setMode("pl")}><T>{"PipLedger chart"}</T></button>
            <button type="button" role="tab" aria-selected={mode === "tv"} className={mode === "tv" ? "is-on" : ""} onClick={() => setMode("tv")}>TradingView</button>
          </div>
          {last && prev && mode === "pl" && (
            <div className="pl-live-price">
              <b className={last.c >= prev.c ? "pl-up" : "pl-down"}>{last.c.toFixed(inst.digits)}</b>
              <span className={last.c >= prev.c ? "pl-up" : "pl-down"}>{last.c >= prev.c ? "+" : ""}{(((last.c - prev.c) / prev.c) * 100).toFixed(2)}%</span>
            </div>
          )}
        </header>
      )}

      <div className={`pl-card pl-bt-chart-card pl-live-card ${full ? "is-full" : ""}`} role={full ? "dialog" : undefined} aria-modal={full || undefined} aria-label={full ? `${inst.id} ${TF_LABEL[tf]}` : undefined}>
        {controls}
        {mode === "tv" ? (
          <TradingViewWidget symbol={symbol} tf={tf} theme={theme} timeZone={tz} locale={lang} />
        ) : !ready ? (
          err && !candles.length ? <div className="pl-live-empty"><T>{err}</T></div> : <div className="pl-shimmer" style={{ height: full ? "100%" : 460, borderRadius: 14, flex: full ? 1 : undefined }} />
        ) : (
          <div className={`pl-live-split ${wpTab ? "has-panel" : ""} ${full ? "is-full" : ""}`}>
          <div className={full ? "pl-bt-fs-chart" : "pl-live-chartcol"}>
            {multiOn ? (
              <div className={`pl-multi is-l${multi.layout} ${full ? "is-full" : ""}`}>
                <div className="pl-multi-cell is-main">{renderMain()}</div>
            {multiOn && multi.panes.slice(0, paneCount(multi.layout) - 1).map((p, i) => (
              <div key={i} className="pl-multi-cell">
                <MultiChartPane symbol={p.symbol} tf={p.tf} chartStyle={chartStyle} onChartStyle={setChartStyle} brokerFeed={useBrokerFeed} timeZone={tz} extras={extraPairs}
                  onSymbol={(sym) => setMulti({ ...multi, panes: multi.panes.map((q, k) => (k === i ? { ...q, symbol: sym } : q)) })}
                  onTf={(t) => setMulti({ ...multi, panes: multi.panes.map((q, k) => (k === i ? { ...q, tf: t } : q)) })}
                  onMain={() => {
                    const r = swapWithMain(multi, i, { symbol, tf });
                    setMulti(r.state);
                    setCandles([]);
                    setFocus(null);
                    setReach(null);
                    setSymbol(r.main.symbol);
                    setTf(r.main.tf);
                  }} />
              </div>
            ))}
              </div>
            ) : renderMain()}
          </div>
          <WatchPanel initial={watchlists} current={symbol} livePrice={last && !stale ? last.c : null} extras={extraPairs} onPick={changeMarket} tab={wpTab} onTab={setWpTab}
            drawings={drawingsFor === symbol ? drawings : []} setDrawings={setDrawings} candles={candles} dataIndex={hoverBar ?? ci} inst={inst} tf={tf} timeZone={tz} currencies={sides ? [sides[0], sides[1]] : evCcys} />
          </div>
        )}
      </div>

      {mode === "tv" && !full && <p className="pl-live-none"><T>{"TradingView's chart uses TradingView data and keeps its own drawings. Your journal trades show on the PipLedger chart."}</T></p>}

      {!full && mode === "pl" && sides && <PairMacroPanel key={symbol} base={sides[0]} quote={sides[1]} events={events} premium={premium} timeZone={tz} />}
      {!full && mode === "pl" && premium && evCcys.length > 0 && <EconCharts a={sides ? sides[0] : evCcys[0]} b={sides ? sides[1] : evCcys[0] === "USD" ? "EUR" : "USD"} />}

      {!full && mode === "pl" && (
        <section className="pl-card pl-live-trades">
          <div className="pl-card-head">
            <div className="pl-card-title"><T>{`Your ${inst.id} trades`}</T></div>
            <span className="pl-perf-meta">{mine.length}</span>
          </div>
          {mine.length === 0 ? (
            <p className="pl-live-none"><T>{"No trades on this market yet. Trades you log or import show up on the chart with their entry, exit, stop and target."}</T></p>
          ) : (
            <div className="pl-imp-table-wrap">
              <table className="pl-imp-table">
                <thead><tr><th><T>{"Opened"}</T></th><th><T>{"Side"}</T></th><th><T>{"Entry"}</T></th><th><T>{"Exit"}</T></th><th><T>{"P/L"}</T></th><th /></tr></thead>
                <tbody>
                  {mine.slice(0, 40).map((t) => (
                    <tr key={t.id} className={focus?.key.startsWith(`${t.id}:`) ? "is-focus" : ""}>
                      <td>{when(sec(t.openedAt), "H1", true, tz)}</td>
                      <td><span className={`pl-imp-side is-${t.direction.toLowerCase()}`}>{t.direction === "LONG" ? tr("Buy") : tr("Sell")}</span></td>
                      <td>{t.entryPrice}</td>
                      <td>{t.status === "OPEN" ? <em><T>{"Open"}</T></em> : t.exitPrice ?? "—"}</td>
                      <td className={tone(t.pnl)}>{t.pnl == null ? "—" : money(t.pnl)}</td>
                      <td><button type="button" className="pl-btn pl-live-show" onClick={() => showTrade(t)}><T>{"Show on chart"}</T></button></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      )}

      {brokerOpen && <BrokerDialog onClose={() => setBrokerOpen(false)} />}
      {searchOpen && <MarketSearch markets={BT_INSTRUMENTS} extras={extraPairs} current={symbol} onPick={changeMarket} onClose={() => setSearchOpen(false)} />}
      {notice && (
        <div className="pl-live-notice" role="status">
          <span><T>{notice}</T></span>
          <button type="button" onClick={() => setNotice(null)} aria-label={tr("Close")}>✕</button>
        </div>
      )}
      {tradeOpen && mode === "pl" && (
        <PaperTradePanel paper={practice} broker={brokerOn ? brokerAcc : null} mode={tradeMode} onMode={pickTradeSrc} inst={inst} price={last?.c ?? null} marketOpen={!!last && !stale} waiting={waiting} prefill={prefill}
          onClose={() => setTradeOpen(false)} onShow={(s) => changeMarket(chartInstrument(s)?.id ?? symbol)} />
      )}
    </div>
  );
}

/** A small picture of a chart layout. */
function LayoutIcon({ layout }: { layout: Layout }) {
  const r = (x: number, y: number, w: number, h: number, k: number) => <rect key={k} x={x} y={y} width={w} height={h} rx={1.5} />;
  const cells: Record<Layout, [number, number, number, number][]> = {
    "1": [[2, 3, 16, 14]],
    "2v": [[2, 3, 7.5, 14], [10.5, 3, 7.5, 14]],
    "2h": [[2, 3, 16, 6.5], [2, 10.5, 16, 6.5]],
    "3": [[2, 3, 9, 14], [12, 3, 6, 6.5], [12, 10.5, 6, 6.5]],
    "4": [[2, 3, 7.5, 6.5], [10.5, 3, 7.5, 6.5], [2, 10.5, 7.5, 6.5], [10.5, 10.5, 7.5, 6.5]],
  };
  return <svg viewBox="0 0 20 20" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="1.4" aria-hidden>{cells[layout].map((c, k) => r(c[0], c[1], c[2], c[3], k))}</svg>;
}
