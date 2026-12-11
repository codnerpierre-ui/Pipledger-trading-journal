/**
 * Pre-trade check: before entering, score a planned trade against the trader's own
 * history, today's state of mind, upcoming news and what the market is doing.
 * Pure, so the API route and the tests share it.
 */
import { groupStats, sessionOf, strategyGrades, tiltMeter, type DashTrade, type GroupStat } from "./dashboard";
import type { CalEvent } from "./econ-calendar";
import { instrument } from "./instruments";
import type { Strength } from "./market";
import type { Guard } from "./prop-guard";

export type Light = "green" | "yellow" | "red";
export type FactorTone = "good" | "warn" | "bad" | "info";

export interface Factor {
  id: "pair" | "direction" | "session" | "setup" | "today" | "prop" | "news" | "strength" | "crowd";
  /** Short heading, e.g. "Your record on EURUSD". */
  title: string;
  tone: FactorTone;
  /** One line explaining the reading. */
  detail: string;
  /** Names and figures that go with it (not translated), e.g. "USD · Core Retail Sales m/m". */
  extra?: string;
  /** A red flag that turns the light red on its own. */
  stop?: boolean;
}

export interface PlannedTrade {
  pair: string;
  direction: "LONG" | "SHORT";
  setup?: string | null;
  account?: string | null;
}

export interface PreTradeInput {
  plan: PlannedTrade;
  now: Date;
  trades: DashTrade[];
  events: CalEvent[];
  /** Currency strength over the last day, strongest first (null when unavailable). */
  strength: Strength[] | null;
  /** Share of retail traders long on this symbol, 0..100 (null when unknown). */
  crowdLongPct: number | null;
  /** The prop rules guard of the account the trade would go on, if it has rules. */
  prop?: { account: string; guard: Guard } | null;
}

export interface PreTradeResult {
  light: Light;
  headline: string;
  factors: Factor[];
  /** Currencies whose news was checked. */
  currencies: string[];
}

/** Below this many closed trades a group says little. */
export const MIN_SAMPLE = 5;

const pct = (x: number) => `${Math.round(x * 100)}%`;
const money = (x: number) => `${x < 0 ? "-" : "+"}$${Math.abs(Math.round(x)).toLocaleString("en-US")}`;
const pfText = (pf: number | null) => (pf == null ? "–" : Number.isFinite(pf) ? pf.toFixed(2) : "∞");

/** Currencies a symbol reacts to: both legs of a forex pair, the quote currency of anything else. */
export function currenciesOf(pair: string): string[] {
  const ins = instrument(pair);
  if (ins.kind === "forex") return [ins.symbol.slice(0, 3), ins.symbol.slice(3, 6)];
  if (ins.kind === "metal" || ins.kind === "energy" || ins.kind === "crypto") return ["USD"];
  return ins.quote ? [ins.quote] : ["USD"];
}

/** Read a group's record: good, warn or bad. */
function record(g: GroupStat | undefined): { tone: FactorTone; text: string } | null {
  if (!g || g.trades < MIN_SAMPLE) return null;
  const pf = g.profitFactor;
  const tone: FactorTone = pf != null && pf >= 1.3 && g.net > 0 ? "good" : pf != null && pf < 0.8 && g.net < 0 ? "bad" : "warn";
  return { tone, text: `${g.wins} wins of ${g.trades} (${pct(g.winRate)}) · ${money(g.net)} · profit factor ${pfText(pf)}` };
}

export function preTradeCheck(input: PreTradeInput): PreTradeResult {
  const { plan, now, trades } = input;
  const pair = instrument(plan.pair).symbol;
  const mine = trades.filter((t) => instrument(t.pair).symbol === pair);
  const session = sessionOf(now);
  const factors: Factor[] = [];

  // 1. The trader's record on this symbol.
  const onPair = groupStats(mine, () => pair)[0];
  const pairRec = record(onPair);
  factors.push(
    pairRec
      ? { id: "pair", title: `Your record on ${pair}`, tone: pairRec.tone, detail: pairRec.text }
      : { id: "pair", title: `Your record on ${pair}`, tone: "info", detail: `Only ${onPair?.trades ?? 0} closed trades so far: not enough to judge yet.` },
  );

  // 2. This direction on this symbol.
  const dirLabel = plan.direction === "LONG" ? "Longs" : "Shorts";
  const dirRec = record(groupStats(mine.filter((t) => t.direction === plan.direction), () => "x")[0]);
  if (dirRec) factors.push({ id: "direction", title: `${dirLabel} on ${pair}`, tone: dirRec.tone, detail: dirRec.text });

  // 3. The session the trade would open in (on this pair if there is enough, else overall).
  const pairSession = record(groupStats(mine.filter((t) => sessionOf(new Date(t.openedAt)) === session), () => "x")[0]);
  const allSession = record(groupStats(trades.filter((t) => sessionOf(new Date(t.openedAt)) === session), () => "x")[0]);
  if (pairSession) factors.push({ id: "session", title: `${pair} in the ${session} session`, tone: pairSession.tone, detail: pairSession.text });
  else if (allSession) factors.push({ id: "session", title: `Your ${session} session`, tone: allSession.tone, detail: allSession.text });

  // 4. The setup's grade.
  if (plan.setup?.trim()) {
    const name = plan.setup.trim();
    const g = strategyGrades(trades).find((s) => s.key.toLowerCase() === name.toLowerCase());
    if (!g || g.trades < MIN_SAMPLE)
      factors.push({ id: "setup", title: `Setup: ${name}`, tone: "info", detail: `Only ${g?.trades ?? 0} closed trades so far: not enough to judge yet.` });
    else {
      const tone: FactorTone = g.grade === "D" || g.status === "NEEDS WORK" ? "bad" : g.grade === "C" ? "warn" : "good";
      factors.push({ id: "setup", title: `Setup: ${name}`, tone, detail: `${g.wins} wins of ${g.trades} (${pct(g.winRate)}) · ${money(g.net)} · profit factor ${pfText(g.profitFactor)}`, extra: `Grade ${g.grade}` });
    }
  }

  // 5. Today: losses, revenge trades, pace.
  const tilt = tiltMeter(trades, now);
  factors.push({
    id: "today",
    title: "Your state today",
    tone: tilt.state === "TILT" ? "bad" : tilt.state === "WARMING" ? "warn" : "good",
    stop: tilt.state === "TILT",
    detail: tilt.tradesToday === 0 ? "No trades yet today. Fresh start." : tilt.message,
    ...(tilt.tradesToday
      ? { extra: `Today: ${tilt.tradesToday} trades · ${tilt.lossesToday} lost · ${money(tilt.pnlToday)}${tilt.revengeToday ? ` · ${tilt.revengeToday} revenge` : ""}` }
      : {}),
  });

  // 6. Prop firm rules on the chosen account.
  if (input.prop && input.prop.guard.level !== "none") {
    const g = input.prop.guard;
    const usd = (v: number) => `$${Math.max(0, Math.round(v)).toLocaleString("en-US")}`;
    factors.push({
      id: "prop",
      title: `Prop rules: ${input.prop.account}`,
      tone: g.level === "ok" ? "good" : g.level === "caution" ? "warn" : "bad",
      stop: g.level === "breached",
      detail: g.message,
      extra: [g.room != null ? `${usd(g.room)} room left` : null, g.riskBudget != null ? `risk at most ${usd(g.riskBudget)}` : null].filter(Boolean).join(" · "),
    });
  }

  // 7. News on either currency: soon, or just out.
  const currencies = currenciesOf(pair);
  const t0 = now.getTime();
  const relevant = input.events
    .filter((e) => !e.allDay && currencies.includes(e.currency) && (e.impact === "high" || e.impact === "medium"))
    .map((e) => ({ e, min: (Date.parse(e.time) - t0) / 60_000 }))
    .filter(({ min }) => min >= -15 && min <= 120)
    .sort((a, b) => a.min - b.min);
  const high = relevant.filter(({ e }) => e.impact === "high");
  const next = high[0] ?? relevant[0];
  if (!next) factors.push({ id: "news", title: "News", tone: "good", detail: "No medium or high impact news in the next 2 hours.", extra: currencies.join(" · ") });
  else {
    const m = Math.round(next.min);
    const isHigh = next.e.impact === "high";
    const level = isHigh ? "High impact" : "Medium impact";
    const tone: FactorTone = isHigh && next.min <= 30 ? "bad" : isHigh || next.min <= 30 ? "warn" : "info";
    factors.push({
      id: "news",
      title: "News",
      tone,
      stop: isHigh && next.min >= -5 && next.min <= 15,
      detail: m < 0 ? `${level}, ${-m} min ago. Spreads and swings can still be wide.` : m === 0 ? `${level}, now.` : `${level}, in ${m} min.`,
      extra: `${next.e.currency} · ${next.e.title}`,
    });
  }

  // 8. Currency strength over the last day (forex majors only).
  if (input.strength && input.strength.length && currencies.length === 2) {
    const [b, q] = currencies.map((c) => input.strength!.find((s) => s.ccy === c));
    if (b && q) {
      const gap = (b.score - q.score) * (plan.direction === "LONG" ? 1 : -1);
      const tone: FactorTone = gap >= 2 ? "good" : gap <= -2 ? "bad" : "info";
      const lead = b.score >= q.score ? `${b.ccy} ${b.score.toFixed(1)} vs ${q.ccy} ${q.score.toFixed(1)}` : `${q.ccy} ${q.score.toFixed(1)} vs ${b.ccy} ${b.score.toFixed(1)}`;
      factors.push({
        id: "strength",
        title: "Currency strength (1 day)",
        tone,
        detail: tone === "good" ? "The stronger currency is on your side." : tone === "bad" ? "You'd be trading against the stronger currency." : "No clear lead between the two currencies.",
        extra: `${lead} (0–10)`,
      });
    }
  }

  // 9. Retail crowd: most retail traders on the same side is a contrarian warning.
  if (input.crowdLongPct != null) {
    const same = plan.direction === "LONG" ? input.crowdLongPct : 100 - input.crowdLongPct;
    if (same >= 70) factors.push({ id: "crowd", title: "Retail crowd", tone: "warn", detail: `${Math.round(same)}% of retail traders are already on your side. Crowded trades often reverse.` });
    else if (same <= 30) factors.push({ id: "crowd", title: "Retail crowd", tone: "good", detail: `Only ${Math.round(same)}% of retail traders are on your side: the crowd is leaning the other way.` });
  }

  return { ...verdict(factors), factors, currencies };
}

/** Red: a stop flag or two bad readings. Yellow: one bad or three warnings. Green otherwise. */
export function verdict(factors: Factor[]): { light: Light; headline: string } {
  const bad = factors.filter((f) => f.tone === "bad").length;
  const warn = factors.filter((f) => f.tone === "warn").length;
  if (factors.some((f) => f.stop) || bad >= 2) return { light: "red", headline: "Stand aside. The odds are against this trade right now." };
  if (bad === 1 || warn >= 3) return { light: "yellow", headline: "Proceed with care: reduce size or wait for a cleaner entry." };
  return { light: "green", headline: "Clear to trade. This fits what has worked for you." };
}
