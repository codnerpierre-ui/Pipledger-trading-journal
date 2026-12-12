import { connection, type NextRequest } from "next/server";
import { loadCalendar, storedReleases } from "@/lib/calendar-feed";
import { chartEvents, pairSides } from "@/lib/pair-macro";

/**
 * Economic events to mark on the live chart for a pair (?symbol=EURUSD): this week's high and
 * medium impact events plus the major releases stored over the last months. Cached 5 minutes.
 */
export async function GET(request: NextRequest) {
  await connection();
  const sides = pairSides((request.nextUrl.searchParams.get("symbol") ?? "").toUpperCase());
  if (!sides) return Response.json({ events: [] });
  const ccys = sides.filter((c) => c !== "XAU");
  const [week, stored] = await Promise.allSettled([loadCalendar(), storedReleases(140)]);
  const events = chartEvents(ccys, week.status === "fulfilled" ? week.value?.events ?? [] : [], stored.status === "fulfilled" ? stored.value : []);
  return Response.json({ events }, { headers: { "Cache-Control": "public, s-maxage=300, stale-while-revalidate=900" } });
}
