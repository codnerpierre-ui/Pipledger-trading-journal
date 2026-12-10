// Premium given by the owner (no payment), by email, with an optional end date.

export interface Grant { expiresAt: Date | null }

export const GRANT_DURATIONS = [
  { id: "7d", label: "7 days", days: 7 },
  { id: "30d", label: "30 days", days: 30 },
  { id: "90d", label: "90 days", days: 90 },
  { id: "1y", label: "1 year", days: 365 },
  { id: "forever", label: "No end date", days: null },
] as const;
export type GrantDuration = (typeof GRANT_DURATIONS)[number]["id"];

export const normalizeEmail = (v: string) => v.trim().toLowerCase();
export const isEmail = (v: string) => /^[^\s@,]+@[^\s@,]+\.[^\s@,]+$/.test(v) && v.length <= 254;

/** Still giving Premium at `now`? */
export function grantActive(g: Grant | null | undefined, now = new Date()): boolean {
  return !!g && (g.expiresAt == null || g.expiresAt > now);
}

/**
 * End date for a grant of `duration`. Extending an active grant adds the time
 * after its current end rather than from today.
 */
export function grantEnd(duration: string, now = new Date(), current?: Grant | null): Date | null | undefined {
  const d = GRANT_DURATIONS.find((x) => x.id === duration);
  if (!d) return undefined;
  if (d.days == null) return null;
  const from = current && grantActive(current, now) && current.expiresAt ? current.expiresAt : now;
  return new Date(from.getTime() + d.days * 86_400_000);
}

/** Whole days left, rounded up; null for no end date. */
export function daysLeft(g: Grant, now = new Date()): number | null {
  if (!g.expiresAt) return null;
  return Math.max(0, Math.ceil((g.expiresAt.getTime() - now.getTime()) / 86_400_000));
}
