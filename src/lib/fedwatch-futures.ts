/**
 * Free FedWatch data: 30-Day Fed Funds futures from Yahoo Finance (CBOT,
 * delayed ~10 minutes) and the effective fed funds rate and target range from
 * the New York Fed's public Markets API. No keys needed.
 */

import { recentBusinessDays, type Forecast } from "./fedwatch-math";
import { FOMC_DECISIONS, contractMonths, currentTarget, decisionTime, meetingPath, probabilityTree, zqSymbol, type Effr } from "./fedwatch-free";
import { parseYahooChart, type Series } from "./live-market";
import type { FedWatchData } from "./fedwatch";

const UA = { "User-Agent": "Mozilla/5.0 (compatible; PipLedger/1.0)", Accept: "application/json" };

async function futures(ym: string, from: number): Promise<Series | null> {
  const qs = `interval=1d&period1=${from}&period2=${Math.floor(Date.now() / 1000) + 3600}`;
  for (const host of ["https://query1.finance.yahoo.com", "https://query2.finance.yahoo.com"]) {
    try {
      const res = await fetch(`${host}/v8/finance/chart/${encodeURIComponent(zqSymbol(ym))}?${qs}`, { headers: UA, signal: AbortSignal.timeout(6000), cache: "no-store" });
      if (!res.ok) continue;
      return parseYahooChart(await res.json());
    } catch {
      // try the mirror
    }
  }
  return null;
}

async function effrHistory(): Promise<Effr[]> {
  const res = await fetch("https://markets.newyorkfed.org/api/rates/unsecured/effr/last/45.json", { headers: UA, signal: AbortSignal.timeout(6000), cache: "no-store" });
  if (!res.ok) throw new Error(`NY Fed ${res.status}`);
  const json = (await res.json()) as { refRates?: { effectiveDate: string; percentRate: number; targetRateFrom: number; targetRateTo: number }[] };
  return (json.refRates ?? [])
    .map((r) => ({ date: r.effectiveDate, rate: r.percentRate, target: { lowerRt: Math.round(r.targetRateFrom * 100), upperRt: Math.round(r.targetRateTo * 100) } }))
    .sort((a, b) => a.date.localeCompare(b.date));
}

/** Price of each contract on a day: that day's close, or the latest before it. */
function priceOn(series: Map<string, Series | null>, day: string | null) {
  const cutoff = day ? Date.parse(`${day}T23:59:59Z`) / 1000 : Infinity;
  return (ym: string): number | null => {
    const s = series.get(ym);
    if (!s) return null;
    let v: number | null = null;
    for (let i = 0; i < s.t.length && s.t[i] <= cutoff; i++) v = s.c[i];
    return v;
  };
}

let cache: { data: FedWatchData; expires: number } | null = null;

/** Same shape as the CME API data, so the page can show either. Cached for 15 minutes. */
export async function freeFedwatchData(now = new Date()): Promise<FedWatchData> {
  if (cache && cache.expires > Date.now()) return cache.data;
  const months = [...new Set([...contractMonths(new Date(now.getTime() - 45 * 86_400_000)), ...contractMonths(now)])];
  const from = Math.floor(now.getTime() / 1000) - 60 * 86_400;
  const [effr, ...list] = await Promise.all([effrHistory(), ...months.map((m) => futures(m, from))]);
  const series = new Map(months.map((m, i) => [m, list[i]]));
  if (!effr.length) throw new Error("No effective fed funds rate");
  if ([...series.values()].filter(Boolean).length < 4) throw new Error("Fed funds futures unavailable");

  // Latest forecast for every upcoming meeting.
  const live = priceOn(series, null);
  const { target, spot, lastMeeting } = currentTarget(effr[effr.length - 1], FOMC_DECISIONS, live, now);
  const upcoming = FOMC_DECISIONS.filter((d) => decisionTime(d) > now.getTime());
  const today = now.toISOString().slice(0, 10);
  const forecasts = probabilityTree(meetingPath(upcoming, live, spot), target, today).slice(0, 8);
  const nextMeeting = forecasts[0]?.meetingDt;

  // How the odds for the next meeting moved over the last 30 business days.
  const history: Forecast[] = [];
  if (nextMeeting) {
    for (const day of recentBusinessDays(now, 30)) {
      const e = [...effr].reverse().find((r) => r.date <= day);
      if (!e) continue;
      const atClose = new Date(`${day}T21:00:00Z`);
      const p = priceOn(series, day);
      const t = currentTarget(e, FOMC_DECISIONS, p, atClose);
      const meetings = FOMC_DECISIONS.filter((d) => decisionTime(d) > atClose.getTime() && d <= nextMeeting);
      const f = probabilityTree(meetingPath(meetings, p, t.spot), t.target, day).find((x) => x.meetingDt === nextMeeting);
      if (f) history.push(f);
    }
  }

  const data: FedWatchData = { target, lastMeeting, meetings: upcoming.slice(0, 8), forecasts, history, fetchedAt: now.toISOString() };
  cache = { data, expires: Date.now() + 15 * 60 * 1000 };
  return data;
}
