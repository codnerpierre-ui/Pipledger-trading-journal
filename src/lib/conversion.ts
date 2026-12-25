/**
 * Why sign-ups haven't paid: put every account that isn't paying (and has no gift) in one bucket,
 * from what PipLedger knows about it. Pure, so the admin page and the tests share it.
 */

export type Bucket = "trial" | "payfail" | "abandoned" | "pricing" | "gone" | "stopped" | "free";

export const BUCKETS: { id: Bucket; label: string; hint: string }[] = [
  { id: "trial", label: "Still on the free trial", hint: "Not asked to pay yet." },
  { id: "payfail", label: "Payment failed", hint: "They tried to pay and PayPal or the card failed: fix this first." },
  { id: "abandoned", label: "Started paying, didn't finish", hint: "Opened PayPal or card checkout and left or cancelled." },
  { id: "pricing", label: "Saw the price, didn't pay", hint: "Opened the pricing page after the trial and stopped there." },
  { id: "gone", label: "Never came back after signing up", hint: "No visit after the first day: the first minutes didn't convince them." },
  { id: "stopped", label: "Used it, then stopped", hint: "Came back for a while, nothing in the last 7 days." },
  { id: "free", label: "Still uses the Free plan", hint: "Active this week: Free is enough for them so far." },
];

export interface Facts {
  createdAt: Date;
  /** Latest visit we know of: last seen, last sign-in, last trade, backtest or journal entry. */
  lastActive: Date | null;
  trialEnds: Date | null; // the 7-day trial's end, if they had one
  trades: number;
  pricingViews: number; // after the trial ended (or without a trial)
  starts: number;
  cancels: number;
  fails: number;
  paid: number;
}

const DAY = 86_400_000;

export function bucketOf(f: Facts, now = new Date()): Bucket {
  if (f.trialEnds && f.trialEnds > now) return "trial";
  if (f.fails > 0 && f.paid === 0) return "payfail";
  if (f.starts > 0 && f.paid === 0) return "abandoned";
  if (f.pricingViews > 0) return "pricing";
  const last = f.lastActive ?? f.createdAt;
  if (last.getTime() - f.createdAt.getTime() < DAY) return "gone";
  if (now.getTime() - last.getTime() > 7 * DAY) return "stopped";
  return "free";
}

/** The latest of several dates (null when none). */
export function latest(...ds: (Date | null | undefined)[]): Date | null {
  let best: Date | null = null;
  for (const d of ds) if (d && (!best || d > best)) best = d;
  return best;
}

/** "today", "yesterday", "5 days ago", "3 weeks ago". */
export function ago(d: Date | null, now = new Date()): string {
  if (!d) return "never";
  const days = Math.floor((now.getTime() - d.getTime()) / DAY);
  if (days <= 0) return "today";
  if (days === 1) return "yesterday";
  if (days < 14) return `${days} days ago`;
  return `${Math.floor(days / 7)} weeks ago`;
}

/** Count accounts per bucket, in BUCKETS order. */
export function tally(buckets: Bucket[]): { id: Bucket; n: number }[] {
  return BUCKETS.map((b) => ({ id: b.id, n: buckets.filter((x) => x === b.id).length }));
}
