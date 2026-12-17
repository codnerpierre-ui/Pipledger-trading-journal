/** Fetching for the backtest's historical calendar (see calendar-history.ts). */
import { db } from "./db";
import type { CalEvent, Impact } from "./econ-calendar";
import { AREAS, MACRO_CCYS, parseSdmxCsv, type MacroCcy } from "./macro";
import { US_RELEASES, historyWindow, parseAlfred, rateChangeEvents, usReleaseEvents } from "./calendar-history";

const UA = "PipLedger/1.0 (+https://pipledger.app)";
const SINCE = "2010-01-01";
let rebuilt: { at: number; events: CalEvent[]; notes: string[] } | null = null;

async function get(url: string, accept: string): Promise<Response> {
  const res = await fetch(url, { headers: { "User-Agent": UA, Accept: accept }, signal: AbortSignal.timeout(20_000), cache: "no-store" });
  if (!res.ok) throw new Error(`${new URL(url).host} ${res.status}`);
  return res;
}

/** Rate changes (BIS) and US releases (ALFRED, when FRED_API_KEY is set), rebuilt twice a day. */
async function rebuiltEvents(): Promise<{ events: CalEvent[]; notes: string[] }> {
  if (rebuilt && Date.now() - rebuilt.at < 12 * 3600_000) return rebuilt;
  const notes: string[] = [];
  const events: CalEvent[] = [];
  const areas = MACRO_CCYS.map((c) => AREAS[c].bis).join("+");
  try {
    const csv = await (await get(`https://stats.bis.org/api/v1/data/WS_CBPOL/D.${areas}/all?startPeriod=${SINCE}&format=csv`, "text/csv")).text();
    const byArea = parseSdmxCsv(csv);
    // The BIS euro-area series moves from the refinancing rate to the deposit rate in Sep 2024,
    // which would look like a 0.75-point cut: use the ECB's own main refinancing rate instead
    // (the rate the economic calendar quotes).
    try {
      const ecb = parseSdmxCsv(await (await get(`https://data-api.ecb.europa.eu/service/data/FM/D.U2.EUR.4F.KR.MRR_FR.LEV?startPeriod=${SINCE}&format=csvdata`, "text/csv")).text());
      const dfr = ecb.get("U2") ?? [...ecb.values()][0];
      if (dfr?.length) byArea.set(AREAS.EUR.bis, dfr);
      else byArea.delete(AREAS.EUR.bis);
    } catch (e) { byArea.delete(AREAS.EUR.bis); notes.push(`ECB: ${e instanceof Error ? e.message : "failed"}`); }
    events.push(...rateChangeEvents(byArea));
  } catch (e) { notes.push(`BIS: ${e instanceof Error ? e.message : "failed"}`); }
  const key = process.env.FRED_API_KEY;
  if (key) {
    const got = await Promise.all(US_RELEASES.map(async (spec) => {
      try {
        const q = new URLSearchParams({ series_id: spec.series, api_key: key, file_type: "json", output_type: "1", realtime_start: SINCE, realtime_end: "9999-12-31", observation_start: "2008-01-01" });
        const rows = parseAlfred(await (await get(`https://api.stlouisfed.org/fred/series/observations?${q}`, "application/json")).json());
        return usReleaseEvents(spec, rows, "2010-03-01");
      } catch (e) { notes.push(`FRED ${spec.series}: ${e instanceof Error ? e.message.replace(key, "…") : "failed"}`); return []; }
    }));
    events.push(...got.flat());
  } else notes.push("US releases need FRED_API_KEY");
  if (events.length) rebuilt = { at: Date.now(), events, notes };
  return { events, notes };
}

/** PipLedger's own record of the calendar in a window, with the actual figures it captured. */
async function archived(from: number, to: number): Promise<CalEvent[]> {
  const rows = await db.calendarEvent.findMany({ where: { time: { gte: new Date(from * 1000), lt: new Date(to * 1000) } }, orderBy: { time: "asc" }, take: 2000 });
  const actuals = rows.length ? await db.calendarActual.findMany({ where: { eventId: { in: rows.map((r) => r.id) } }, select: { eventId: true, actual: true } }) : [];
  const byId = new Map(actuals.map((a) => [a.eventId, a.actual]));
  // Where the record starts matters even outside the window (rebuilt sources stop there).
  const first = await db.calendarEvent.findFirst({ orderBy: { time: "asc" }, select: { time: true } });
  const list: CalEvent[] = rows.map((r) => ({ id: r.id, title: r.title, currency: r.currency, time: r.time.toISOString(), allDay: r.allDay, impact: r.impact as Impact, forecast: r.forecast, previous: r.previous, actual: byId.get(r.id) ?? null, unit: null, url: null }));
  if (first && !list.length) list.push({ id: "record-start", title: "", currency: "", time: first.time.toISOString(), allDay: false, impact: "low", forecast: null, previous: null, actual: null, unit: null, url: null });
  return list;
}

export async function historyEvents(from: number, to: number, ccys: string[] | null) {
  const [arch, rb] = await Promise.all([archived(from, to).catch(() => [] as CalEvent[]), rebuiltEvents()]);
  const events = historyWindow({ archive: arch, rebuilt: rb.events }, from, to, ccys as MacroCcy[] | null, to).filter((e) => e.id !== "record-start");
  return { events, notes: rb.notes };
}
