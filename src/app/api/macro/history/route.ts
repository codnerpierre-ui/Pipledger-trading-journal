import { connection } from "next/server";
import { macroData } from "@/lib/macro-fetch";

export const maxDuration = 60;

/**
 * Ten years of the macro series for the eight majors, for the economic data charts.
 * History hardly changes, so it is cached for 12 hours (the charts add the latest
 * readings from /api/macro on top).
 */
export async function GET() {
  await connection();
  const { data } = await macroData({ months: 126, history: true });
  const any = Object.values(data).some((d) => Object.keys(d).length > 0);
  if (!any) return Response.json({ error: "Macro history is unavailable right now." }, { status: 502 });
  return Response.json({ data, fetchedAt: new Date().toISOString() }, { headers: { "Cache-Control": "public, s-maxage=43200, stale-while-revalidate=86400" } });
}
