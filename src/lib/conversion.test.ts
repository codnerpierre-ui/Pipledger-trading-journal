import { describe, expect, it } from "vitest";
import { ago, bucketOf, latest, tally, type Facts } from "./conversion";
import { canSubscribe } from "./plan";

const now = new Date("2026-12-25T12:00:00Z");
const d = (s: string) => new Date(s);
const base: Facts = { createdAt: d("2026-12-01T10:00:00Z"), lastActive: null, trialEnds: d("2026-12-08T10:00:00Z"), trades: 0, pricingViews: 0, starts: 0, cancels: 0, fails: 0, paid: 0 };

describe("why sign-ups haven't paid", () => {
  it("leaves accounts on the trial alone", () => {
    expect(bucketOf({ ...base, createdAt: d("2026-12-22T10:00:00Z"), trialEnds: d("2026-12-29T10:00:00Z") }, now)).toBe("trial");
  });
  it("puts payment problems first, then unfinished checkouts, then price-page visits", () => {
    expect(bucketOf({ ...base, starts: 1, fails: 1 }, now)).toBe("payfail");
    expect(bucketOf({ ...base, starts: 2, cancels: 1 }, now)).toBe("abandoned");
    expect(bucketOf({ ...base, pricingViews: 3 }, now)).toBe("pricing");
  });
  it("tells apart one-day visitors, people who stopped and people still on Free", () => {
    expect(bucketOf({ ...base, lastActive: d("2026-12-01T18:00:00Z") }, now)).toBe("gone");
    expect(bucketOf({ ...base, lastActive: null }, now)).toBe("gone");
    expect(bucketOf({ ...base, lastActive: d("2026-12-10T09:00:00Z"), trades: 4 }, now)).toBe("stopped");
    expect(bucketOf({ ...base, lastActive: d("2026-12-23T09:00:00Z"), trades: 9 }, now)).toBe("free");
  });
  it("counts and dates", () => {
    expect(tally(["gone", "gone", "free"]).find((t) => t.id === "gone")?.n).toBe(2);
    expect(latest(null, d("2026-12-02T00:00:00Z"), undefined, d("2026-12-05T00:00:00Z"))?.toISOString()).toBe("2026-12-05T00:00:00.000Z");
    expect(latest(null, undefined)).toBe(null);
    expect(ago(d("2026-12-25T01:00:00Z"), now)).toBe("today");
    expect(ago(d("2026-12-20T12:00:00Z"), now)).toBe("5 days ago");
    expect(ago(d("2026-11-20T12:00:00Z"), now)).toBe("5 weeks ago");
    expect(ago(null, now)).toBe("never");
  });
});

describe("who can start a subscription", () => {
  const u = { email: "a@b.co", plan: "free", subscriptionStatus: null };
  const soon = new Date(Date.now() + 3 * 86_400_000);
  it("lets free users and trial users subscribe", () => {
    expect(canSubscribe(u, "")).toBe(true);
    expect(canSubscribe({ ...u, grant: { expiresAt: soon, kind: "trial" } }, "")).toBe(true);
  });
  it("stops payers, gifts and the owner", () => {
    expect(canSubscribe({ ...u, plan: "premium", subscriptionStatus: "active" }, "")).toBe(false);
    expect(canSubscribe({ ...u, grant: { expiresAt: soon, kind: "gift" } }, "")).toBe(false);
    expect(canSubscribe(u, "a@b.co")).toBe(false);
  });
});
