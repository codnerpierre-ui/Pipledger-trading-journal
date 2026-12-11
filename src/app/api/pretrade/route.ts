import { connection } from "next/server";
import { db } from "@/lib/db";
import { getUser } from "@/lib/auth";
import { isPremium } from "@/lib/plan";
import { toDashTrade } from "@/lib/dash-trade";
import { loadCalendar } from "@/lib/calendar-feed";
import { instrument, isSymbol } from "@/lib/instruments";
import { currencyStrength, type Strength } from "@/lib/market";
import { toBars, type FeedData } from "@/lib/live-market";
import { communityOutlook, myfxbookConfigured } from "@/lib/myfxbook";
import { preTradeCheck } from "@/lib/pretrade";
import { guardFor } from "@/lib/prop-guard-db";

const fail = (status: number, error: string) => Response.json({ error }, { status });

/** Currency strength over the last day, from the shared (CDN-cached) hourly feed. */
async function strength(origin: string): Promise<Strength[] | null> {
  try {
    const res = await fetch(`${origin}/api/market/live?feed=1h`, { signal: AbortSignal.timeout(8000) });
    if (!res.ok) return null;
    const bars = toBars((await res.json()) as FeedData, "H1");
    return bars.length > 25 ? currencyStrength(bars, 24) : null;
  } catch {
    return null;
  }
}

async function crowd(pair: string): Promise<number | null> {
  if (!myfxbookConfigured()) return null;
  try {
    const { rows } = await communityOutlook();
    return rows.find((r) => r.symbol === pair)?.longPct ?? null;
  } catch {
    return null;
  }
}

/** Score a planned trade: { pair, direction: "LONG" | "SHORT", setup? }. Premium. */
export async function POST(req: Request) {
  await connection();
  const user = await getUser();
  if (!user) return fail(401, "Please sign in again.");
  if (!isPremium(user)) return fail(402, "The pre-trade check is a Premium feature.");
  const body = (await req.json().catch(() => null)) as { pair?: unknown; direction?: unknown; setup?: unknown; account?: unknown } | null;
  const raw = typeof body?.pair === "string" ? body.pair.trim().toUpperCase() : "";
  if (!isSymbol(raw)) return fail(400, "Pick a symbol like EURUSD or XAUUSD.");
  if (body?.direction !== "LONG" && body?.direction !== "SHORT") return fail(400, "Pick long or short.");
  const setup = typeof body.setup === "string" ? body.setup.trim().slice(0, 80) || null : null;
  const pair = instrument(raw).symbol;

  const accountName = typeof body.account === "string" ? body.account.trim() : "";
  const origin = new URL(req.url).origin;
  const [rows, account, calendar, str, crowdLongPct] = await Promise.all([
    db.trade.findMany({ where: { userId: user.id }, orderBy: { openedAt: "asc" } }),
    accountName ? db.account.findFirst({ where: { userId: user.id, name: accountName } }) : null,
    loadCalendar().catch(() => null),
    strength(origin),
    crowd(pair),
  ]);
  const now = new Date();
  const result = preTradeCheck({
    plan: { pair, direction: body.direction, setup },
    now,
    trades: rows.map(toDashTrade),
    prop: account && (account.dailyLossLimit || account.maxDrawdown) ? { account: account.name, guard: guardFor(account, rows, now) } : null,
    events: calendar?.events ?? [],
    strength: str,
    crowdLongPct,
  });
  return Response.json({ pair, ...result, checkedAt: new Date().toISOString() }, { headers: { "Cache-Control": "private, no-store" } });
}
