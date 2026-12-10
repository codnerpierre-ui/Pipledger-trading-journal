/**
 * Turn CME FedWatch forecasts (probability per target-rate range) into the
 * numbers traders read: cut / hold / hike odds, the most likely range and the
 * implied rate. Pure so it can be tested and run in the browser.
 */

export interface RateBucket {
  lowerRt: number; // basis points
  upperRt: number;
  probability: number | null;
}

export interface Forecast {
  meetingDt: string; // YYYY-MM-DD
  reportingDt: string;
  rateRange: RateBucket[];
}

export interface Target {
  lowerRt: number;
  upperRt: number;
}

export interface MeetingOdds {
  meetingDt: string;
  reportingDt: string;
  buckets: { lowerRt: number; upperRt: number; probability: number; moveBps: number }[];
  cut: number; // 0..1
  hold: number;
  hike: number;
  mostLikely: { lowerRt: number; upperRt: number; probability: number } | null;
  /** Probability-weighted midpoint of the target range, in percent. */
  impliedRate: number | null;
  /** Implied change from the current target midpoint, in basis points. */
  impliedMoveBps: number | null;
}

/** CME publishes probabilities as fractions; accept percentages too. */
export function normalize(buckets: RateBucket[]): { lowerRt: number; upperRt: number; probability: number }[] {
  const clean = buckets.map((b) => ({ lowerRt: b.lowerRt, upperRt: b.upperRt, probability: Math.max(0, b.probability ?? 0) }));
  const sum = clean.reduce((a, b) => a + b.probability, 0);
  const scale = sum > 1.5 ? 100 : 1;
  return clean.map((b) => ({ ...b, probability: b.probability / scale })).sort((a, b) => a.lowerRt - b.lowerRt);
}

export function meetingOdds(f: Forecast, target: Target | null): MeetingOdds {
  const buckets = normalize(f.rateRange).map((b) => ({ ...b, moveBps: target ? b.lowerRt - target.lowerRt : 0 }));
  const sum = (pred: (m: number) => boolean) => buckets.filter((b) => pred(b.moveBps)).reduce((a, b) => a + b.probability, 0);
  const total = buckets.reduce((a, b) => a + b.probability, 0);
  const mostLikely = buckets.length ? buckets.reduce((a, b) => (b.probability > a.probability ? b : a)) : null;
  const implied = total > 0 ? buckets.reduce((a, b) => a + ((b.lowerRt + b.upperRt) / 2) * b.probability, 0) / total : null;
  return {
    meetingDt: f.meetingDt,
    reportingDt: f.reportingDt,
    buckets,
    cut: target ? sum((m) => m < 0) : 0,
    hold: target ? sum((m) => m === 0) : 0,
    hike: target ? sum((m) => m > 0) : 0,
    mostLikely: mostLikely ? { lowerRt: mostLikely.lowerRt, upperRt: mostLikely.upperRt, probability: mostLikely.probability } : null,
    impliedRate: implied == null ? null : implied / 100,
    impliedMoveBps: implied == null || !target ? null : implied - (target.lowerRt + target.upperRt) / 2,
  };
}

export const rangeLabel = (r: { lowerRt: number; upperRt: number }) => `${(r.lowerRt / 100).toFixed(2)}–${(r.upperRt / 100).toFixed(2)}%`;

export function moveLabel(bps: number): string {
  if (bps === 0) return "Hold";
  return `${bps < 0 ? "Cut" : "Hike"} ${Math.abs(bps)}bp`;
}

/** Weekdays going back from `from` (exclusive of today when before CME's 01:45 UTC update). */
export function recentBusinessDays(from: Date, count: number): string[] {
  const out: string[] = [];
  const d = new Date(Date.UTC(from.getUTCFullYear(), from.getUTCMonth(), from.getUTCDate()));
  while (out.length < count) {
    const wd = d.getUTCDay();
    if (wd !== 0 && wd !== 6) out.push(d.toISOString().slice(0, 10));
    d.setUTCDate(d.getUTCDate() - 1);
  }
  return out.reverse();
}

export function daysUntil(meetingDt: string, now: Date): number {
  const m = Date.UTC(Number(meetingDt.slice(0, 4)), Number(meetingDt.slice(5, 7)) - 1, Number(meetingDt.slice(8, 10)));
  const t = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate());
  return Math.round((m - t) / 86_400_000);
}
