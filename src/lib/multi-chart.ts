import { BT_TIMEFRAMES, type BtTimeframe } from "./backtest";

/**
 * Chart layouts for the live chart: one chart, two side by side, two stacked, one large with two
 * beside it, or a 2×2 grid. The first chart is the main one (trading, watchlist, replay); the
 * others each keep their own market and timeframe.
 */
export const LAYOUTS = ["1", "2v", "2h", "3", "4"] as const;
export type Layout = (typeof LAYOUTS)[number];
export const LAYOUT_LABEL: Record<Layout, string> = { "1": "1 chart", "2v": "2 charts side by side", "2h": "2 charts stacked", "3": "3 charts", "4": "4 charts" };
export const paneCount = (l: Layout): number => (l === "1" ? 1 : l === "2v" || l === "2h" ? 2 : l === "3" ? 3 : 4);

export interface Pane { symbol: string; tf: BtTimeframe }
export interface MultiState { layout: Layout; panes: Pane[] } // panes: the charts after the main one

const DEFAULT_SYMBOLS = ["XAUUSD", "GBPUSD", "USDJPY"];
const SYMBOL = /^[A-Z0-9.#_-]{2,20}$/;

/** Saved layout, checked: unknown layouts fall back to one chart; bad panes are replaced. */
export function cleanMulti(raw: unknown, fallbackTf: BtTimeframe = "H1"): MultiState {
  const o = (raw && typeof raw === "object" ? raw : {}) as { layout?: unknown; panes?: unknown };
  const layout: Layout = (LAYOUTS as readonly unknown[]).includes(o.layout) ? (o.layout as Layout) : "1";
  const given = Array.isArray(o.panes) ? o.panes : [];
  const panes: Pane[] = [];
  for (let i = 0; i < 3; i++) {
    const p = (given[i] && typeof given[i] === "object" ? given[i] : {}) as { symbol?: unknown; tf?: unknown };
    const symbol = typeof p.symbol === "string" && SYMBOL.test(p.symbol) ? p.symbol : DEFAULT_SYMBOLS[i];
    const tf = typeof p.tf === "string" && p.tf in BT_TIMEFRAMES ? (p.tf as BtTimeframe) : fallbackTf;
    panes.push({ symbol, tf });
  }
  return { layout, panes };
}

/** Swap a side chart with the main one (the side chart becomes the one to trade on). */
export function swapWithMain(state: MultiState, i: number, main: Pane): { state: MultiState; main: Pane } {
  const p = state.panes[i];
  if (!p) return { state, main };
  const panes = state.panes.map((q, k) => (k === i ? { ...main } : q));
  return { state: { ...state, panes }, main: { ...p } };
}
