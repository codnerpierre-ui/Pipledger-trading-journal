import { connection } from "next/server";
import { macroData } from "@/lib/macro-fetch";

/** Macro indicators for the eight majors (BIS, OECD, FRED…), topped up with the latest releases from the economic calendar. */
export async function GET() {
  await connection();
  const { data, sources, errors, fresh } = await macroData();
  const any = Object.values(data).some((d) => Object.keys(d).length > 0);
  if (!any) return Response.json({ error: "Macro data is unavailable right now." }, { status: 502, headers: { "Cache-Control": "public, s-maxage=60" } });
  return Response.json(
    // errors: which sources failed and why (short messages), for troubleshooting.
    // fresh: series brought up to date from the calendar (e.g. "USD rate" right after a Fed decision).
    { data, sources, errors, fresh, fetchedAt: new Date().toISOString() },
    // Half an hour, so a rate decision shows up soon after it's announced.
    { headers: { "Cache-Control": "public, s-maxage=1800, stale-while-revalidate=3600" } },
  );
}
