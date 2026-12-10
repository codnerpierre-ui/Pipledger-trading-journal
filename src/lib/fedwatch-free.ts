/**
 * Our own FedWatch: FOMC rate probabilities computed from 30-Day Fed Funds
 * futures prices with the method CME publishes for its FedWatch tool. Each
 * contract settles at 100 minus the month's average effective fed funds rate,
 * so the prices give the rate the market expects after each meeting; the
 * expected change is then split between the two nearest 25 bp outcomes and
 * chained meeting by meeting. Pure, so it is tested and can run anywhere.
 */

import type { Forecast, RateBucket, Target } from "./fedwatch-math";

/** FOMC policy decision days (second day of each meeting). Source: federalreserve.gov, 2027 schedule as revised Nov 12, 2026. */
export const FOMC_DECISIONS = [
  "2026-01-28", "2026-03-18", "2026-04-29", "2026-06-17", "2026-07-29", "2026-09-16", "2026-10-28", "2026-12-09",
  // Oct 26–27, 2027 is a strategy meeting with no policy decision, so it isn't listed.
  "2027-01-27", "2027-03-17", "2027-04-28", "2027-06-09", "2027-07-28", "2027-09-15", "2027-11-17",
  "2028-01-26",
];

const MONTH_CODES = "FGHJKMNQUVXZ";

/** "2027-01" → Yahoo's CBOT symbol "ZQF27.CBT". */
export function zqSymbol(ym: string): string {
  const y = Number(ym.slice(0, 4));
  const m = Number(ym.slice(5, 7));
  return `ZQ${MONTH_CODES[m - 1]}${String(y % 100).padStart(2, "0")}.CBT`;
}

const ymOf = (date: string) => date.slice(0, 7);
function addMonths(ym: string, n: number): string {
  const d = new Date(Date.UTC(Number(ym.slice(0, 4)), Number(ym.slice(5, 7)) - 1 + n, 1));
  return d.toISOString().slice(0, 7);
}
const daysIn = (ym: string) => new Date(Date.UTC(Number(ym.slice(0, 4)), Number(ym.slice(5, 7)), 0)).getUTCDate();

/** The decision is announced at 2:00 PM New York time. */
export function decisionTime(date: string): number {
  const m = Number(date.slice(5, 7));
  const dst = m >= 4 && m <= 10; // close enough for FOMC dates (none fall in the DST switch weeks)
  return Date.parse(`${date}T${dst ? "18" : "19"}:00:00Z`);
}

/** Contract months needed to price every meeting from `now` on: this month through the month after the last meeting. */
export function contractMonths(now: Date, meetings = FOMC_DECISIONS): string[] {
  const upcoming = meetings.filter((d) => decisionTime(d) > now.getTime());
  const first = now.toISOString().slice(0, 7);
  const last = upcoming.length ? addMonths(ymOf(upcoming[upcoming.length - 1]), 1) : first;
  const out: string[] = [];
  for (let ym = first; ym <= last; ym = addMonths(ym, 1)) out.push(ym);
  return out;
}

export interface MeetingPath {
  meetingDt: string;
  /** Expected rate going into and coming out of the meeting, percent. */
  start: number;
  end: number;
}

/**
 * Expected rate after each meeting. For a meeting month, the average rate is
 * (d days at the old rate + the rest at the new one) / days in month; when the
 * following month has no meeting its contract gives the post-meeting rate
 * directly, which is less noisy for meetings late in the month.
 */
export function meetingPath(meetings: string[], price: (ym: string) => number | null, spot: number, allMeetings = FOMC_DECISIONS): MeetingPath[] {
  // Months with any meeting (past ones too): their contracts mix two rates.
  const meetingMonths = new Set([...allMeetings, ...meetings].map(ymOf));
  const out: MeetingPath[] = [];
  let rate: number | null = null;
  for (const dt of meetings) {
    const ym = ymOf(dt);
    if (rate == null) {
      // Going into the first meeting: the previous month's contract if that month had no meeting, otherwise today's rate.
      const prev = addMonths(ym, -1);
      const p = meetingMonths.has(prev) ? null : price(prev);
      rate = p != null ? 100 - p : spot;
    }
    const next = addMonths(ym, 1);
    const pNext = meetingMonths.has(next) ? null : price(next);
    const pThis = price(ym);
    let end: number | null = null;
    if (pNext != null) end = 100 - pNext;
    else if (pThis != null) {
      const n = daysIn(ym);
      const d = Number(dt.slice(8, 10)); // new rate takes effect the next day
      end = ((100 - pThis) * n - rate * d) / (n - d);
    }
    if (end == null) break; // no price this far out
    out.push({ meetingDt: dt, start: rate, end });
    rate = end;
  }
  return out;
}

/**
 * Probability of each target range after each meeting. A meeting's expected
 * change Δ (bp) is split between the two 25 bp outcomes around it
 * (e.g. −10 bp → 40% cut 25, 60% hold), and the outcomes compound.
 */
export function probabilityTree(path: MeetingPath[], target: Target, reportingDt: string): Forecast[] {
  let dist = new Map<number, number>([[0, 1]]); // steps of 25 bp from the current target → probability
  const out: Forecast[] = [];
  for (const m of path) {
    const steps = (m.end - m.start) * 4; // percent → 25 bp steps
    const k = Math.floor(steps + 1e-9);
    const frac = Math.min(1, Math.max(0, steps - k));
    const next = new Map<number, number>();
    for (const [s, p] of dist) {
      next.set(s + k, (next.get(s + k) ?? 0) + p * (1 - frac));
      if (frac > 1e-9) next.set(s + k + 1, (next.get(s + k + 1) ?? 0) + p * frac);
    }
    dist = next;
    const rateRange: RateBucket[] = [...dist]
      .filter(([, p]) => p > 1e-6)
      .map(([s, p]) => ({ lowerRt: target.lowerRt + s * 25, upperRt: target.upperRt + s * 25, probability: p }))
      .sort((a, b) => a.lowerRt - b.lowerRt);
    out.push({ meetingDt: m.meetingDt, reportingDt, rateRange });
  }
  return out;
}

export interface Effr {
  date: string; // YYYY-MM-DD
  rate: number; // percent
  target: Target; // basis points
}

/**
 * The target range now. The New York Fed publishes it a day late, so a decision
 * announced since then is read from that month's futures (rounded to 25 bp).
 */
export function currentTarget(effr: Effr, meetings: string[], price: (ym: string) => number | null, now: Date): { target: Target; spot: number; lastMeeting: string | null } {
  const past = meetings.filter((d) => decisionTime(d) <= now.getTime());
  const lastMeeting = past.length ? past[past.length - 1] : null;
  if (!lastMeeting || lastMeeting < effr.date) return { target: effr.target, spot: effr.rate, lastMeeting };
  const [m] = meetingPath([lastMeeting], price, effr.rate);
  if (!m) return { target: effr.target, spot: effr.rate, lastMeeting };
  const move = Math.round((m.end - m.start) * 4) * 25;
  return {
    target: { lowerRt: effr.target.lowerRt + move, upperRt: effr.target.upperRt + move },
    spot: effr.rate + move / 100,
    lastMeeting,
  };
}
