import type { DashAccount, DashTrade } from "@/lib/dashboard";

/**
 * Sample journal for previewing the dashboard. Generated from a fixed seed so
 * it looks the same on every render (and on the server and the client).
 */

function rng(seed: number) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const SETUPS: { name: string; weight: number; winRate: number; rr: number }[] = [
  { name: "Trend Continuation", weight: 22, winRate: 0.68, rr: 2.3 },
  { name: "Liquidity Sweep", weight: 20, winRate: 0.62, rr: 2.0 },
  { name: "BOS + FVG", weight: 14, winRate: 0.6, rr: 2.1 },
  { name: "DS Flip / SD Flip", weight: 9, winRate: 0.56, rr: 2.0 },
  { name: "Supply/Demand", weight: 7, winRate: 0.55, rr: 1.8 },
  { name: "Order Block", weight: 7, winRate: 0.58, rr: 1.7 },
  { name: "Reversal", weight: 6, winRate: 0.5, rr: 2.2 },
  { name: "Breaker Block", weight: 5, winRate: 0.36, rr: 1.6 },
];
const PAIRS = ["XAUUSD", "XAUUSD", "XAUUSD", "EURUSD", "GBPUSD", "USDJPY", "GBPJPY"];

export const DEMO_ACCOUNTS: DashAccount[] = [
  { name: "Prop Challenge 100K", kind: "Prop challenge", startingBalance: 100000, profitTarget: 10000, maxDrawdown: 10000 },
  { name: "Funded 200K", kind: "Funded account", startingBalance: 200000, profitTarget: 16000, maxDrawdown: 16000 },
  { name: "Evaluation 50K", kind: "Prop challenge", startingBalance: 50000, profitTarget: 4000, maxDrawdown: 2500 },
  { name: "Personal Account", kind: "Personal", startingBalance: 15000, profitTarget: null, maxDrawdown: null },
];

export function demoTrades(nowIso: string): DashTrade[] {
  const r = rng(20261209);
  const now = new Date(nowIso);
  const pick = <T,>(xs: T[]) => xs[Math.floor(r() * xs.length)];
  const totalW = SETUPS.reduce((a, s) => a + s.weight, 0);
  const pickSetup = () => {
    let x = r() * totalW;
    for (const s of SETUPS) if ((x -= s.weight) <= 0) return s;
    return SETUPS[0];
  };
  const trades: DashTrade[] = [];
  let id = 0;
  const start = new Date(now);
  start.setDate(start.getDate() - 350);
  start.setHours(0, 0, 0, 0);
  let lastLossClose = 0;

  const add = (open: Date, setup: (typeof SETUPS)[number], force?: number) => {
    const risk = 100 + Math.round(r() * 6) * 20;
    const revengeWindow = open.getTime() - lastLossClose < 15 * 60_000;
    const win = force != null ? force > 0 : r() < (revengeWindow ? 0.25 : setup.winRate * 0.92);
    const rMult = win ? setup.rr * (0.55 + r() * 0.9) : -(0.7 + r() * 0.35);
    const fees = Math.round((3 + r() * 9) * 100) / 100;
    const pnl = Math.round((force ?? risk * rMult) - fees);
    const close = new Date(open.getTime() + (12 + r() * 160) * 60_000);
    const followedPlan = revengeWindow ? false : r() < 0.84 ? true : r() < 0.5 ? null : false;
    const pair = pick(PAIRS);
    const entry = pair.startsWith("XAU") ? 2300 + r() * 300 : pair.endsWith("JPY") ? 140 + r() * 50 : 1 + r() * 0.4;
    const t: DashTrade = {
      id: `demo-${++id}`,
      pair,
      direction: r() < 0.55 ? "LONG" : "SHORT",
      entryPrice: entry,
      exitPrice: entry,
      stopLoss: r() < 0.93 ? entry * 0.995 : null,
      lotSize: 1,
      openedAt: open.toISOString(),
      closedAt: close.toISOString(),
      pnl,
      initialRisk: risk,
      fees,
      setup: setup.name,
      followedPlan,
      emotion: revengeWindow ? "revenge" : null,
      ruleBreaks: followedPlan === false ? [revengeWindow ? "revenge-trade" : pick(["moved-stop", "early-exit", "fomo-entry", "oversized"])] : [],
      checklistPassed: r() < 0.7 ? followedPlan !== false : null,
      account: pick(DEMO_ACCOUNTS).name,
    };
    if (pnl < 0) lastLossClose = close.getTime();
    trades.push(t);
    return t;
  };

  const todayStart = new Date(now);
  todayStart.setHours(0, 0, 0, 0);
  for (const d = new Date(start); d < todayStart; d.setDate(d.getDate() + 1)) {
    const wd = d.getDay();
    if (wd === 0 || wd === 6) continue;
    if (r() < 0.3) continue; // days off
    const count = 1 + Math.floor(r() * (r() < 0.2 ? 4 : 2.4));
    let t = new Date(d);
    t.setHours(r() < 0.55 ? 3 + Math.floor(r() * 3) : 8 + Math.floor(r() * 3), Math.floor(r() * 60));
    for (let i = 0; i < count; i++) {
      if (t >= now) break;
      const placed = add(new Date(t), pickSetup());
      const gap = placed.pnl! < 0 && r() < 0.4 ? 3 + r() * 9 : 20 + r() * 120;
      t = new Date(Date.parse(placed.closedAt!) + gap * 60_000);
    }
  }

  // A calm session today so the tilt meter has something to read.
  lastLossClose = 0;
  const today = new Date(todayStart);
  today.setHours(Math.max(0, Math.min(now.getHours() - 3, 8)), 15, 0, 0);
  for (const [offset, result] of [[0, 512], [95, -168], [190, 382]] as const) {
    const open = new Date(today.getTime() + offset * 60_000);
    if (open < now) add(open, SETUPS[offset === 95 ? 1 : 0], result);
  }
  return trades;
}
