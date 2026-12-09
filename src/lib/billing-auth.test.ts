import { createHmac } from "node:crypto";
import { describe, expect, it } from "vitest";
import { isAdmin, isPremium, planForStatus } from "./plan";
import { hashToken, newToken, pkceChallenge, safeNext } from "./session-token";
import { formEncode, periodEnd, verifyStripeSignature } from "./stripe";

describe("plans", () => {
  const user = { email: "Trader@Example.com", plan: "premium", subscriptionStatus: "active" };
  it("grants premium for active, trialing and past-due subscriptions", () => {
    expect(isPremium(user, "")).toBe(true);
    expect(isPremium({ ...user, subscriptionStatus: "trialing" }, "")).toBe(true);
    expect(isPremium({ ...user, subscriptionStatus: "canceled" }, "")).toBe(false);
    expect(isPremium({ ...user, plan: "free", subscriptionStatus: null }, "")).toBe(false);
    expect(planForStatus("past_due")).toBe("premium");
    expect(planForStatus("incomplete_expired")).toBe("free");
  });
  it("gives admins premium for free, case-insensitively", () => {
    expect(isAdmin("trader@example.com", " owner@x.com, TRADER@example.com ")).toBe(true);
    expect(isPremium({ ...user, plan: "free", subscriptionStatus: null }, "trader@example.com")).toBe(true);
  });
});

describe("session tokens", () => {
  it("makes unique url-safe tokens and stable hashes", () => {
    const a = newToken();
    expect(a).not.toBe(newToken());
    expect(/^[A-Za-z0-9_-]+$/.test(a)).toBe(true);
    expect(hashToken("x")).toBe(hashToken("x"));
    expect(hashToken("x")).not.toBe("x");
  });
  it("builds the RFC 7636 PKCE challenge", () => {
    expect(pkceChallenge("dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk")).toBe("E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM");
  });
  it("only allows relative post-login paths", () => {
    expect(safeNext("/trades")).toBe("/trades");
    expect(safeNext("https://evil.com")).toBe("/");
    expect(safeNext("//evil.com")).toBe("/");
    expect(safeNext(null, "/x")).toBe("/x");
  });
});

describe("stripe", () => {
  it("form-encodes nested params", () => {
    const s = formEncode({ mode: "subscription", line_items: [{ price: "p_1", quantity: 1 }], metadata: { userId: "u" }, skip: undefined }).toString();
    expect(decodeURIComponent(s)).toBe("mode=subscription&line_items[0][price]=p_1&line_items[0][quantity]=1&metadata[userId]=u");
  });
  it("verifies webhook signatures", () => {
    const body = '{"id":"evt_1"}';
    const t = 1_700_000_000;
    const sig = createHmac("sha256", "whsec_test").update(`${t}.${body}`).digest("hex");
    expect(verifyStripeSignature(body, `t=${t},v1=${sig}`, "whsec_test", t + 10)).toBe(true);
    expect(verifyStripeSignature(body, `t=${t},v1=${sig}`, "whsec_other", t + 10)).toBe(false);
    expect(verifyStripeSignature(body + " ", `t=${t},v1=${sig}`, "whsec_test", t + 10)).toBe(false);
    expect(verifyStripeSignature(body, `t=${t},v1=${sig}`, "whsec_test", t + 1000)).toBe(false);
    expect(verifyStripeSignature(body, null, "whsec_test")).toBe(false);
  });
  it("reads the period end from either API shape", () => {
    expect(periodEnd({ id: "s", status: "active", customer: "c", cancel_at_period_end: false, current_period_end: 1 })?.getTime()).toBe(1000);
    expect(periodEnd({ id: "s", status: "active", customer: "c", cancel_at_period_end: false, items: { data: [{ current_period_end: 2 }] } })?.getTime()).toBe(2000);
  });
});
