import { connection } from "next/server";
import { loadCalendar } from "@/lib/calendar-feed";

/**
 * This week's and next week's economic events with actual figures (see loadCalendar).
 * Cached for a minute so actuals appear soon after each release.
 */
export async function GET() {
  await connection();
  const feed = await loadCalendar();
  if (!feed) return Response.json({ error: "The economic calendar is unavailable right now." }, { status: 502 });
  return Response.json(feed, { headers: { "Cache-Control": "public, s-maxage=60, stale-while-revalidate=600" } });
}
