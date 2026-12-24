import { after, connection } from "next/server";
import { keepMacro, macroData, macroIsOld, savedMacro } from "@/lib/macro-fetch";

export const maxDuration = 60;

/**
 * Macro indicators for the eight majors. Serves the figures saved by the last update at once, with
 * the newest calendar releases added, so an outside source being slow or down never blocks the page.
 * When the saved figures are old (the cron missed its turn), this visit starts an update in the background.
 */
export async function GET() {
  await connection();
  let snap = await savedMacro();
  if (!snap) {
    // Nothing saved yet: do the update now.
    await keepMacro().catch((e) => console.error("macro update failed", e));
    snap = (await savedMacro()) ?? { ...(await macroData()), fetchedAt: new Date().toISOString() };
  } else if (macroIsOld(snap.fetchedAt)) {
    after(() => keepMacro().catch((e) => console.error("macro update failed", e)));
  }
  const { data, sources, errors, fresh, fetchedAt } = snap;
  const any = Object.values(data).some((d) => Object.keys(d).length > 0);
  if (!any) return Response.json({ error: "Macro data is unavailable right now." }, { status: 502, headers: { "Cache-Control": "public, s-maxage=60" } });
  return Response.json(
    // errors: which sources failed at the last update and why (short messages), for troubleshooting.
    // fresh: series brought up to date from the calendar (e.g. "USD rate" right after a Fed decision).
    { data, sources, errors, fresh, fetchedAt },
    // Five minutes: reading the saved figures is quick, and a new release shows up soon after it's out.
    { headers: { "Cache-Control": "public, s-maxage=300, stale-while-revalidate=600" } },
  );
}
