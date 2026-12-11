import { describe, expect, it } from "vitest";
import { addMonth, paypalPrice, paypalState, priceString, subscriptionIdOf } from "./paypal";

const NOW = Date.parse("2026-12-11T12:00:00Z");

describe("paypal", () => {
  it("reads the price", () => {
    expect(paypalPrice("9.99", undefined)).toEqual({ amount: 9.99, currency: "USD", interval: "month" });
    expect(paypalPrice("$19", "eur")).toEqual({ amount: 19, currency: "EUR", interval: "month" });
    expect(paypalPrice("", "USD")).toBeNull();
    expect(paypalPrice("abc", "USD")).toBeNull();
    expect(paypalPrice("0.5", "USD")).toBeNull();
    expect(priceString(9.9)).toBe("9.90");
  });

  it("maps subscription states to the account", () => {
    expect(paypalState({ id: "I-1", status: "ACTIVE", billing_info: { next_billing_time: "2027-01-11T10:00:00Z" } }, NOW))
      .toEqual({ status: "active", periodEnd: new Date("2027-01-11T10:00:00Z"), cancelAtPeriodEnd: false });
    expect(paypalState({ id: "I-1", status: "SUSPENDED" }, NOW).status).toBe("past_due");
    expect(paypalState({ id: "I-1", status: "APPROVAL_PENDING" }, NOW).status).toBe("incomplete");
    // cancelled: Premium until the paid month ends
    const cancelled = paypalState({ id: "I-1", status: "CANCELLED", billing_info: { last_payment: { time: "2026-12-01T10:00:00Z" } } }, NOW);
    expect(cancelled).toEqual({ status: "active", periodEnd: new Date("2027-01-01T10:00:00Z"), cancelAtPeriodEnd: true });
    expect(paypalState({ id: "I-1", status: "CANCELLED", billing_info: { last_payment: { time: "2026-10-01T10:00:00Z" } } }, NOW).status).toBe("canceled");
    expect(paypalState({ id: "I-1", status: "CANCELLED" }, NOW).status).toBe("canceled");
  });

  it("adds a calendar month", () => {
    expect(addMonth("2026-01-31T00:00:00Z").toISOString()).toBe("2026-02-28T00:00:00.000Z");
    expect(addMonth("2026-12-15T08:00:00Z").toISOString()).toBe("2027-01-15T08:00:00.000Z");
  });

  it("finds the subscription in webhook events", () => {
    expect(subscriptionIdOf({ event_type: "BILLING.SUBSCRIPTION.CANCELLED", resource: { id: "I-BW452GLLEP1G" } })).toBe("I-BW452GLLEP1G");
    expect(subscriptionIdOf({ event_type: "PAYMENT.SALE.COMPLETED", resource: { id: "80021663DE681814L", billing_agreement_id: "I-BW452GLLEP1G" } })).toBe("I-BW452GLLEP1G");
    expect(subscriptionIdOf({ event_type: "PAYMENT.SALE.COMPLETED", resource: { id: "X" } })).toBeNull();
    expect(subscriptionIdOf({ event_type: "BILLING.SUBSCRIPTION.ACTIVATED", resource: { id: "../../x" } })).toBeNull();
  });
});
