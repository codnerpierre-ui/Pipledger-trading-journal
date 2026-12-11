import { connection } from "next/server";
import { sweepAlerts } from "@/lib/alert-check";
import { captureActuals } from "@/lib/calendar-feed";

/**
 * The background jobs, for an outside scheduler to call every few minutes:
 * price alerts, and actual figures for the economic calendar.
 * Public and safe to call often: each job skips itself if it ran moments ago.
 */
async function run() {
  await connection();
  const [alerts, calendar] = await Promise.allSettled([sweepAlerts(), captureActuals()]);
  const out = (r: PromiseSettledResult<unknown>) => (r.status === "fulfilled" ? r.value : { error: String(r.reason).slice(0, 200) });
  return Response.json({ alerts: out(alerts), calendar: out(calendar) }, { headers: { "Cache-Control": "no-store" } });
}
export const GET = run;
export const POST = run;
