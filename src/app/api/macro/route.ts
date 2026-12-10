import { connection } from "next/server";
import { macroData } from "@/lib/macro-fetch";

/** Macro indicators for the eight majors (BIS, OECD, FRED). Data is monthly/quarterly, so cache for 6 hours. */
export async function GET() {
  await connection();
  const { data, sources } = await macroData();
  const any = Object.values(data).some((d) => Object.keys(d).length > 0);
  if (!any) return Response.json({ error: "Macro data is unavailable right now." }, { status: 502, headers: { "Cache-Control": "public, s-maxage=60" } });
  return Response.json(
    { data, sources, fetchedAt: new Date().toISOString() },
    { headers: { "Cache-Control": "public, s-maxage=21600, stale-while-revalidate=86400" } },
  );
}
