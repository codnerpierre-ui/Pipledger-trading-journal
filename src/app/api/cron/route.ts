import { connection } from "next/server";
import { sweepAlerts } from "@/lib/alert-check";
import { captureActuals } from "@/lib/calendar-feed";
import { sendNewsAlerts } from "@/lib/news-alerts-run";
import { moveScreenshotsToStore } from "@/lib/screenshot-store";

/**
 * The background jobs, for an outside scheduler to call every few minutes:
 * price alerts, actual figures for the economic calendar, news warnings for open trades,
 * and moving old screenshots from the database into object storage.
 * Public and safe to call often: each job skips itself if it ran moments ago.
 */
async function run() {
  await connection();
  const [alerts, calendar, news, files] = await Promise.allSettled([sweepAlerts(), captureActuals(), sendNewsAlerts(), moveScreenshotsToStore()]);
  const out = (r: PromiseSettledResult<unknown>) => (r.status === "fulfilled" ? r.value : { error: String(r.reason).slice(0, 200) });
  return Response.json({ alerts: out(alerts), calendar: out(calendar), news: out(news), files: out(files) }, { headers: { "Cache-Control": "no-store" } });
}
export const GET = run;
export const POST = run;
