import { connection } from "next/server";
import { sweepAlerts } from "@/lib/alert-check";
import { captureActuals } from "@/lib/calendar-feed";
import { sendNewsAlerts } from "@/lib/news-alerts-run";
import { moveScreenshotsToStore } from "@/lib/screenshot-store";
import { captureBankCalls } from "@/lib/bank-calls-run";
import { trialReminders } from "@/lib/trial";
import { sweepPaper } from "@/lib/paper-run";
import { keepMacro } from "@/lib/macro-fetch";
import { refreshOutlook } from "@/lib/myfxbook";

/**
 * The background jobs, for an outside scheduler to call every few minutes:
 * price alerts, paper trading orders and stops, actual figures for the economic calendar, news warnings for open trades,
 * bank views and trades from the headlines, moving old screenshots into object storage,
 * the Macro page figures (every half hour) and the retail sentiment snapshot (every 30 minutes).
 * Public and safe to call often: each job skips itself if it ran moments ago.
 */
async function run() {
  await connection();
  const [alerts, calendar, news, files, banks, trials, paper, macro, sentiment] = await Promise.allSettled([sweepAlerts(), captureActuals(), sendNewsAlerts(), moveScreenshotsToStore(), captureBankCalls(), trialReminders(), sweepPaper(), keepMacro(), refreshOutlook()]);
  const out = (r: PromiseSettledResult<unknown>) => (r.status === "fulfilled" ? r.value : { error: String(r.reason).slice(0, 200) });
  return Response.json({ alerts: out(alerts), calendar: out(calendar), news: out(news), files: out(files), banks: out(banks), trials: out(trials), paper: out(paper), macro: out(macro), sentiment: out(sentiment) }, { headers: { "Cache-Control": "no-store" } });
}
export const maxDuration = 60;
export const GET = run;
export const POST = run;
