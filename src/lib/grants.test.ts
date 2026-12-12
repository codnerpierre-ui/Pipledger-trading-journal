import { describe, expect, it } from "vitest";
import { daysLeft, grantActive, grantEnd, isEmail, normalizeEmail } from "./grants";
import { isPremium } from "./plan";

const now = new Date("2026-12-10T12:00:00Z");
const day = 86_400_000;

describe("premium grants", () => {
  it("checks emails", () => {
    expect(normalizeEmail("  Friend@Gmail.COM ")).toBe("friend@gmail.com");
    expect(isEmail("friend@gmail.com")).toBe(true);
    expect(isEmail("friend@gmail")).toBe(false);
    expect(isEmail("a@b.com,c@d.com")).toBe(false);
  });

  it("knows when a grant is active", () => {
    expect(grantActive({ expiresAt: null }, now)).toBe(true);
    expect(grantActive({ expiresAt: new Date(now.getTime() + day) }, now)).toBe(true);
    expect(grantActive({ expiresAt: new Date(now.getTime() - 1) }, now)).toBe(false);
    expect(grantActive(null, now)).toBe(false);
  });

  it("works out end dates and extends from the current end", () => {
    expect(grantEnd("30d", now)?.toISOString()).toBe("2027-01-09T12:00:00.000Z");
    expect(grantEnd("forever", now)).toBeNull();
    expect(grantEnd("nope", now)).toBeUndefined();
    const current = { expiresAt: new Date(now.getTime() + 5 * day) };
    expect(grantEnd("7d", now, current)?.getTime()).toBe(now.getTime() + 12 * day);
    expect(grantEnd("7d", now, { expiresAt: new Date(now.getTime() - day) })?.getTime()).toBe(now.getTime() + 7 * day);
    expect(daysLeft(current, now)).toBe(5);
  });

  it("gives Premium to a user with an active grant", () => {
    const user = { email: "f@x.com", plan: "free", subscriptionStatus: null };
    expect(isPremium(user, "")).toBe(false);
    expect(isPremium({ ...user, grant: { expiresAt: null } }, "")).toBe(true);
    expect(isPremium({ ...user, grant: { expiresAt: new Date(Date.now() - 1000) } }, "")).toBe(false);
  });
});

describe("free trial", () => {
  it("treats the 7-day grant as the trial and everything else as a gift", async () => {
    const { kindFor, isTrial, TRIAL_DAYS } = await import("./grants");
    expect(TRIAL_DAYS).toBe(7);
    expect(kindFor("7d")).toBe("trial");
    expect(kindFor("30d")).toBe("gift");
    expect(isTrial({ expiresAt: new Date(), kind: "trial" })).toBe(true);
    expect(isTrial({ expiresAt: null })).toBe(false);
    expect(isTrial(null)).toBe(false);
  });
});
