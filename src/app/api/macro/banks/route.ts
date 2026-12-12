import { connection } from "next/server";
import { latestBankCalls } from "@/lib/bank-calls-run";

/** Bank views and trades from the last 30 days (filled by the background job). */
export async function GET() {
  await connection();
  try {
    const calls = await latestBankCalls();
    return Response.json({ calls }, { headers: { "Cache-Control": "public, s-maxage=120, stale-while-revalidate=600" } });
  } catch (e) {
    console.error(e);
    return Response.json({ error: "Bank calls are unavailable right now." }, { status: 502 });
  }
}
