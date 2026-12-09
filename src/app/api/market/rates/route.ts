import { connection } from "next/server";
import { MAJORS, parseRates } from "@/lib/market";

/**
 * ~9 months of daily reference rates for the 8 majors from Frankfurter (ECB data,
 * free, commercial use allowed). Cached on the CDN for an hour; rates update once a day.
 */
export async function GET() {
  await connection();
  const start = new Date(Date.now() - 280 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
  const symbols = MAJORS.filter((c) => c !== "EUR").join(",");
  try {
    const res = await fetch(`https://api.frankfurter.dev/v1/${start}..?symbols=${symbols}`, { cache: "no-store" });
    if (!res.ok) throw new Error(`Frankfurter ${res.status}`);
    const days = parseRates(await res.json());
    if (days.length < 30) throw new Error("Not enough rate history");
    return Response.json(
      { source: "Frankfurter (European Central Bank reference rates)", days },
      { headers: { "Cache-Control": "public, s-maxage=3600, stale-while-revalidate=86400" } },
    );
  } catch (e) {
    console.error(e);
    return Response.json({ error: "Market data is unavailable right now." }, { status: 502 });
  }
}
