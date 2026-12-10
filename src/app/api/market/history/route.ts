import { connection, type NextRequest } from "next/server";
import { SEASONAL_PAIRS } from "@/lib/seasonality";

const FIRST_YEAR = 1999; // ECB reference rates start in January 1999

async function year(y: number, symbols: string): Promise<Record<string, Record<string, number>>> {
  const end = y === new Date().getUTCFullYear() ? "" : `${y}-12-31`;
  const res = await fetch(`https://api.frankfurter.dev/v1/${y}-01-01..${end}?symbols=${symbols}`, {
    signal: AbortSignal.timeout(10_000),
    cache: "no-store",
  });
  if (!res.ok) throw new Error(`Frankfurter ${y} ${res.status}`);
  return ((await res.json()) as { rates?: Record<string, Record<string, number>> }).rates ?? {};
}

/**
 * Daily closes for one major pair since 1999 (ECB reference rates via Frankfurter),
 * fetched a year at a time and cached on the CDN for 12 hours.
 */
export async function GET(request: NextRequest) {
  await connection();
  const pair = (request.nextUrl.searchParams.get("pair") ?? "").toUpperCase();
  if (!SEASONAL_PAIRS.includes(pair)) return Response.json({ error: "Unknown pair" }, { status: 400 });
  const base = pair.slice(0, 3);
  const quote = pair.slice(3, 6);
  const symbols = [base, quote].filter((c) => c !== "EUR").join(",");

  const years: number[] = [];
  for (let y = FIRST_YEAR; y <= new Date().getUTCFullYear(); y++) years.push(y);
  const merged: Record<string, Record<string, number>> = {};
  try {
    // A few years at a time, to be polite to the free API.
    for (let i = 0; i < years.length; i += 6) {
      const chunk = await Promise.all(years.slice(i, i + 6).map((y) => year(y, symbols)));
      for (const r of chunk) Object.assign(merged, r);
    }
  } catch (e) {
    console.error(e);
    return Response.json({ error: "Price history is unavailable right now." }, { status: 502 });
  }

  const dates: string[] = [];
  const closes: number[] = [];
  for (const d of Object.keys(merged).sort()) {
    const row = { ...merged[d], EUR: 1 } as Record<string, number>;
    const b = row[base];
    const q = row[quote];
    if (b > 0 && q > 0) {
      dates.push(d);
      closes.push(Math.round((q / b) * 1e6) / 1e6);
    }
  }
  if (dates.length < 500) return Response.json({ error: "Not enough history for this pair." }, { status: 502 });
  return Response.json(
    { pair, source: "European Central Bank reference rates via Frankfurter", dates, closes },
    { headers: { "Cache-Control": "public, s-maxage=43200, stale-while-revalidate=86400" } },
  );
}
