// Time zone helpers (pure, Intl-based) so calendar times follow the trader's own zone.

/** Common zones listed first in the picker: the trading hubs and the Caribbean / Americas. */
export const POPULAR_ZONES = [
  "America/Santo_Domingo", "America/Port-au-Prince", "America/New_York", "America/Chicago", "America/Los_Angeles",
  "America/Toronto", "America/Mexico_City", "America/Bogota", "America/Sao_Paulo", "Europe/London", "Europe/Paris",
  "Europe/Berlin", "Africa/Lagos", "Africa/Johannesburg", "Asia/Dubai", "Asia/Kolkata", "Asia/Singapore", "Asia/Tokyo",
  "Australia/Sydney", "UTC",
];

export function isTimeZone(tz: unknown): tz is string {
  if (typeof tz !== "string" || !tz) return false;
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: tz });
    return true;
  } catch {
    return false;
  }
}

/** The device's zone, e.g. "America/Santo_Domingo"; UTC if unknown. */
export function deviceTimeZone(): string {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";
  } catch {
    return "UTC";
  }
}

export interface ZonedParts { y: number; m: number; d: number; h: number; min: number; wd: number } // m 1..12, wd 0=Mon..6=Sun

const WD: Record<string, number> = { Mon: 0, Tue: 1, Wed: 2, Thu: 3, Fri: 4, Sat: 5, Sun: 6 };
const fmtCache = new Map<string, Intl.DateTimeFormat>();
function partsFmt(tz: string) {
  let f = fmtCache.get(tz);
  if (!f) {
    f = new Intl.DateTimeFormat("en-US", { timeZone: tz, year: "numeric", month: "numeric", day: "numeric", hour: "numeric", minute: "numeric", weekday: "short", hourCycle: "h23" });
    fmtCache.set(tz, f);
  }
  return f;
}

/** Wall-clock date and time of an instant in a zone. */
export function zonedParts(ms: number, tz: string): ZonedParts {
  const p = partsFmt(tz).formatToParts(new Date(ms));
  const v = (t: string) => p.find((x) => x.type === t)?.value ?? "";
  return { y: Number(v("year")), m: Number(v("month")), d: Number(v("day")), h: Number(v("hour")) % 24, min: Number(v("minute")), wd: WD[v("weekday")] ?? 0 };
}

const pad = (n: number) => String(n).padStart(2, "0");

/** "2026-12-10": the calendar day of an instant in a zone. */
export function dayKeyIn(ms: number, tz: string): string {
  const p = zonedParts(ms, tz);
  return `${p.y}-${pad(p.m)}-${pad(p.d)}`;
}

/** Add days to a "YYYY-MM-DD" key. */
export function addDays(key: string, days: number): string {
  const d = new Date(`${key}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

/** Monday of the week containing an instant, in a zone, as a day key. */
export function weekStartKey(ms: number, tz: string): string {
  return addDays(dayKeyIn(ms, tz), -zonedParts(ms, tz).wd);
}

/** Minutes the zone is ahead of UTC at an instant (e.g. -240 for GMT-4). */
export function offsetMinutes(ms: number, tz: string): number {
  const p = zonedParts(ms, tz);
  const asUtc = Date.UTC(p.y, p.m - 1, p.d, p.h, p.min);
  return Math.round((asUtc - Math.floor(ms / 60_000) * 60_000) / 60_000);
}

/** "GMT-4", "GMT+5:30", "GMT". */
export function offsetLabel(ms: number, tz: string): string {
  const o = offsetMinutes(ms, tz);
  if (o === 0) return "GMT";
  const a = Math.abs(o);
  return `GMT${o < 0 ? "-" : "+"}${Math.floor(a / 60)}${a % 60 ? `:${pad(a % 60)}` : ""}`;
}

/** The instant when a zone's clock shows the given wall time (DST-safe for normal hours). */
export function wallTimeToMs(y: number, m: number, d: number, h: number, min: number, tz: string): number {
  const guess = Date.UTC(y, m - 1, d, h, min);
  const first = guess - offsetMinutes(guess, tz) * 60_000;
  return guess - offsetMinutes(first, tz) * 60_000;
}

/** "Santo Domingo" from "America/Santo_Domingo". */
export function zoneCity(tz: string): string {
  return tz === "UTC" ? "UTC" : (tz.split("/").pop() ?? tz).replace(/_/g, " ");
}
