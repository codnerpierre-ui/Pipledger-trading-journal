import { connection } from "next/server";
import { sweepAlerts } from "@/lib/alert-check";

/**
 * Check every waiting alert. Safe to call from anywhere (a scheduler, the app):
 * it does nothing if a check ran in the last 45 seconds.
 */
async function run() {
  await connection();
  try {
    return Response.json(await sweepAlerts(), { headers: { "Cache-Control": "no-store" } });
  } catch (e) {
    console.error("alert sweep", e);
    return Response.json({ error: "Check failed." }, { status: 500 });
  }
}
export const GET = run;
export const POST = run;
