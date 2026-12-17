import { connection, type NextRequest } from "next/server";
import { historyEvents } from "@/lib/calendar-history-fetch";

export const maxDuration = 60;

/**
 * Economic events of a past window, for the backtest replay: ?from=<unix>&to=<unix>&ccy=EUR,USD
 * (at most 31 days). PipLedger's own calendar record, central bank rate changes and US releases.
 * The replay hides figures it hasn't reached yet.
 */
export async function GET(request: NextRequest) {
  await connection();
  const sp = request.nextUrl.searchParams;
  const from = Math.floor(Number(sp.get("from")));
  const to = Math.floor(Number(sp.get("to")));
  if (!Number.isFinite(from) || !Number.isFinite(to) || to <= from || to - from > 31 * 86_400) return Response.json({ error: "Pick a window of up to 31 days." }, { status: 400 });
  const ccys = (sp.get("ccy") ?? "").split(",").map((c) => c.trim().toUpperCase()).filter((c) => /^[A-Z]{3}$/.test(c));
  try {
    const { events, notes } = await historyEvents(from, to, ccys.length ? ccys : null);
    const past = to < Date.now() / 1000 - 2 * 86_400;
    return Response.json({ events, notes }, { headers: { "Cache-Control": past ? "public, s-maxage=43200, stale-while-revalidate=86400" : "public, s-maxage=300" } });
  } catch (e) {
    console.error("calendar history", e);
    return Response.json({ error: "The historical calendar is unavailable right now." }, { status: 502 });
  }
}
