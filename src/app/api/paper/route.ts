import { connection, type NextRequest } from "next/server";
import { db } from "@/lib/db";
import { getUser } from "@/lib/auth";
import { chartInstrument } from "@/lib/live-chart";
import { MAX_ACCOUNTS, MAX_OPEN, START_BALANCES, cleanLots, levelsOk, pendingType, summary, tradable, type PaperSide, type PaperType } from "@/lib/paper";
import { accountsOf, closeAt, closePart, lastPrice, rateFor, syncRows, toPos } from "@/lib/paper-run";

const fail = (status: number, error: string) => Response.json({ error }, { status });
const num = (v: unknown) => (typeof v === "number" && Number.isFinite(v) && v > 0 ? v : null);

/** The account's state: positions brought up to date, prices and totals. ?account=<id> */
async function state(userId: string, accountId: string | null) {
  const accounts = await accountsOf(userId);
  const acc = accounts.find((a) => a.id === accountId) ?? accounts[0];
  const findLive = () => db.paperPosition.findMany({ where: { accountId: acc.id, status: { in: ["pending", "open"] } }, orderBy: { createdAt: "desc" } });
  let live = await findLive();
  // Check fills and stops at most every 10 seconds per position.
  if (live.length && (await syncRows(live, 10)) > 0) live = await findLive();
  const [fresh, history] = await Promise.all([
    db.paperAccount.findUnique({ where: { id: acc.id } }),
    db.paperPosition.findMany({ where: { accountId: acc.id, status: { in: ["closed", "cancelled"] } }, orderBy: { createdAt: "desc" }, take: 30 }),
  ]);
  const symbols = [...new Set(live.filter((p) => p.status === "open").map((p) => p.symbol))];
  const prices: Record<string, number> = {};
  const rates: Record<string, number> = {};
  await Promise.all(symbols.map(async (sym) => {
    const [p, r] = await Promise.all([lastPrice(sym, userId), rateFor(sym)]);
    if (p) prices[sym] = p.price;
    if (r) rates[sym] = r;
  }));
  const positions = live.map(toPos);
  const todayStart = Math.floor(new Date().setUTCHours(0, 0, 0, 0) / 1000);
  const hist = history.map(toPos);
  return {
    accounts: accounts.map((a) => ({ id: a.id, name: a.name, startBalance: a.startBalance, balance: a.id === acc.id && fresh ? fresh.balance : a.balance })),
    account: acc.id,
    positions,
    history: hist,
    prices,
    rates,
    summary: summary(fresh?.balance ?? acc.balance, [...positions, ...hist], (sym) => prices[sym] ?? null, (sym) => rates[sym] ?? null, todayStart),
  };
}

export async function GET(request: NextRequest) {
  await connection();
  const user = await getUser();
  if (!user) return fail(401, "Please sign in again.");
  const q = request.nextUrl.searchParams;
  const out = await state(user.id, q.get("account"));
  // The USD rate of the market on the chart, so its open P&L can follow the chart's price.
  const sym = chartInstrument(q.get("symbol") ?? "")?.id;
  const rate = sym ? await rateFor(sym) : null;
  return Response.json({ ...out, chartRate: rate }, { headers: { "Cache-Control": "private, no-store" } });
}

/**
 * Actions: { action: "order" | "close" | "cancel" | "modify" | "account" | "reset" | "rename" | "delete", … }
 * ("close" takes an optional pct to close part of a position; "closeall" an optional symbol.)
 */
export async function POST(req: Request) {
  await connection();
  const user = await getUser();
  if (!user) return fail(401, "Please sign in again.");
  let b: Record<string, unknown>;
  try { b = await req.json(); } catch { return fail(400, "Invalid request."); }
  const accounts = await accountsOf(user.id);
  const acc = accounts.find((a) => a.id === b.account) ?? accounts[0];
  const mine = async (id: unknown) => (typeof id === "string" ? db.paperPosition.findFirst({ where: { id, account: { userId: user.id } } }) : null);

  switch (b.action) {
    case "order": {
      const inst = chartInstrument(String(b.symbol ?? ""));
      if (!inst || !tradable(inst.id)) return fail(400, "This market can't be traded on a practice account.");
      const side: PaperSide | null = b.side === "buy" || b.side === "sell" ? b.side : null;
      let type: PaperType | null = b.type === "market" || b.type === "limit" || b.type === "stop" ? b.type : null;
      const lots = cleanLots(b.lots);
      if (!side || !type) return fail(400, "Invalid order.");
      if (!lots) return fail(400, "Size must be between 0.01 and 100 lots.");
      const sl = num(b.sl);
      const tp = num(b.tp);
      const open = await db.paperPosition.count({ where: { accountId: acc.id, status: { in: ["pending", "open"] } } });
      if (open >= MAX_OPEN) return fail(400, "Too many open orders in this account.");
      const now = await lastPrice(inst.id, user.id);
      if (!now) return fail(502, "Prices are unavailable right now. Try again in a minute.");
      if (Date.now() / 1000 - now.t > 30 * 60 && type === "market") return fail(400, "The market is closed. Place a limit or stop order instead.");
      let at = now.price;
      if (type !== "market") {
        const p = num(b.price);
        if (!p) return fail(400, "Enter the order price.");
        // The price may have moved since the ticket was filled in: the order waits as a limit
        // or a stop depending on which side of the market it now is, rather than being refused.
        type = pendingType(side, p, now.price);
        at = p;
      }
      const badLv = levelsOk(side, at, sl, tp);
      if (badLv) return fail(400, badLv);
      const round = (v: number) => +v.toFixed(inst.digits);
      await db.paperPosition.create({
        data: {
          accountId: acc.id, symbol: inst.id, side, lots, type, sl: sl == null ? null : round(sl), tp: tp == null ? null : round(tp),
          ...(type === "market"
            ? { status: "open", entry: at, openedAt: new Date(), checkedAt: new Date() }
            : { status: "pending", price: round(at), checkedAt: new Date() }),
        },
      });
      break;
    }
    case "close": {
      const r = await mine(b.id);
      if (!r || r.status !== "open") return fail(404, "Position not found.");
      // Stops and targets hit in the meantime count first.
      // Part of it ({ pct: 25 | 50 | 75 … }) or all of it.
      const pct = num(b.pct);
      if (pct != null && pct > 100) return fail(400, "Pick how much of the position to close.");
      if ((await syncRows([r])) === 0) {
        const now = await lastPrice(r.symbol, user.id);
        if (!now) return fail(502, "Prices are unavailable right now. Try again in a minute.");
        if (pct != null && pct < 100) {
          if (!(await closePart(r, now.price, pct))) return fail(409, "The position changed. Try again.");
        } else await closeAt(r, now.price);
      }
      break;
    }
    case "closeall": {
      // Every open position closed at the market and every pending order cancelled (one market, or all).
      const symbol = typeof b.symbol === "string" ? b.symbol : null;
      const rows = await db.paperPosition.findMany({ where: { accountId: acc.id, status: { in: ["open", "pending"] }, ...(symbol ? { symbol } : {}) } });
      const pending = rows.filter((r) => r.status === "pending").map((r) => r.id);
      if (pending.length) await db.paperPosition.updateMany({ where: { id: { in: pending }, status: "pending" }, data: { status: "cancelled", closedAt: new Date() } });
      let open = rows.filter((r) => r.status === "open");
      if (open.length && (await syncRows(open)) > 0) open = await db.paperPosition.findMany({ where: { id: { in: open.map((r) => r.id) }, status: "open" } });
      const prices = new Map<string, number>();
      for (const sym of new Set(open.map((r) => r.symbol))) {
        const p = await lastPrice(sym, user.id);
        if (!p) return fail(502, "Prices are unavailable right now. Try again in a minute.");
        prices.set(sym, p.price);
      }
      for (const r of open) await closeAt(r, prices.get(r.symbol)!);
      break;
    }
    case "cancel": {
      const r = await mine(b.id);
      if (!r || r.status !== "pending") return fail(404, "Order not found.");
      await db.paperPosition.updateMany({ where: { id: r.id, status: "pending" }, data: { status: "cancelled", closedAt: new Date() } });
      break;
    }
    case "modify": {
      const r = await mine(b.id);
      if (!r || (r.status !== "open" && r.status !== "pending")) return fail(404, "Position not found.");
      const sl = b.sl === null ? null : num(b.sl) ?? r.sl;
      const tp = b.tp === null ? null : num(b.tp) ?? r.tp;
      const now = r.status === "open" ? await lastPrice(r.symbol, user.id) : null;
      const bad = levelsOk(r.side as PaperSide, r.status === "open" ? now?.price ?? r.entry! : r.price!, sl, tp);
      if (bad) return fail(400, bad);
      const inst = chartInstrument(r.symbol)!;
      await db.paperPosition.update({ where: { id: r.id }, data: { sl: sl == null ? null : +sl.toFixed(inst.digits), tp: tp == null ? null : +tp.toFixed(inst.digits) } });
      break;
    }
    case "account": {
      if (accounts.length >= MAX_ACCOUNTS) return fail(400, `You can have up to ${MAX_ACCOUNTS} practice accounts.`);
      const bal = START_BALANCES.includes(b.balance as number) ? (b.balance as number) : 100_000;
      const name = typeof b.name === "string" && b.name.trim() ? b.name.trim().slice(0, 40) : `Practice account ${accounts.length + 1}`;
      const created = await db.paperAccount.create({ data: { userId: user.id, name, startBalance: bal, balance: bal } });
      return Response.json(await state(user.id, created.id));
    }
    case "reset": {
      await db.paperPosition.deleteMany({ where: { accountId: acc.id } });
      await db.paperAccount.update({ where: { id: acc.id }, data: { balance: acc.startBalance } });
      break;
    }
    case "rename": {
      const name = typeof b.name === "string" ? b.name.trim().slice(0, 40) : "";
      if (!name) return fail(400, "Enter a name.");
      await db.paperAccount.update({ where: { id: acc.id }, data: { name } });
      break;
    }
    case "delete": {
      if (accounts.length <= 1) return fail(400, "Keep at least one practice account.");
      await db.paperAccount.delete({ where: { id: acc.id } });
      return Response.json(await state(user.id, null));
    }
    default:
      return fail(400, "Invalid request.");
  }
  return Response.json(await state(user.id, acc.id));
}
