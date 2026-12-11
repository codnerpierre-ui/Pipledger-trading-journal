import { describe, expect, it } from "vitest";
import { normalizeAccountName, parseAccountForm } from "./account-form";

const form = (o: Record<string, string>) => {
  const fd = new FormData();
  for (const [k, v] of Object.entries(o)) fd.set(k, v);
  return fd;
};

describe("parseAccountForm", () => {
  it("parses a prop account with targets", () => {
    const r = parseAccountForm(form({ name: " FTMO  100K ", kind: "Prop challenge", startingBalance: "$100,000", profitTarget: "10000", maxDrawdown: "10,000" }));
    expect(r.ok).toBe(true);
    if (r.ok) {
      expect(r.data).toEqual({
        name: "FTMO 100K", kind: "Prop challenge", startingBalance: 100000, profitTarget: 10000, maxDrawdown: 10000,
        dailyLossLimit: null, drawdownMode: "static", resetZone: "Europe/Prague", riskPercent: null,
      });
    }
  });
  it("treats blank or zero targets as none", () => {
    const r = parseAccountForm(form({ name: "Personal", startingBalance: "5000", profitTarget: "", maxDrawdown: "0" }));
    expect(r.ok && r.data.profitTarget).toBeNull();
    expect(r.ok && r.data.maxDrawdown).toBeNull();
    expect(r.ok && r.data.kind).toBe("Personal");
  });
  it("rejects a missing name and bad amounts", () => {
    const r = parseAccountForm(form({ name: " ", startingBalance: "-5", profitTarget: "abc" }));
    expect(r.ok).toBe(false);
    if (!r.ok) expect(Object.keys(r.errors).sort()).toEqual(["name", "profitTarget", "startingBalance"]);
  });
  it("reads the prop guard rules", () => {
    const r = parseAccountForm(form({ name: "FN 50K", startingBalance: "50000", maxDrawdown: "5000", dailyLossLimit: "2,500", drawdownMode: "trailing", resetZone: "NY5PM", riskPercent: "0.5" }));
    expect(r.ok && r.data).toMatchObject({ dailyLossLimit: 2500, drawdownMode: "trailing", resetZone: "NY5PM", riskPercent: 0.5 });
    const bad = parseAccountForm(form({ name: "X", startingBalance: "1000", riskPercent: "50", drawdownMode: "weird", resetZone: "Mars" }));
    expect(!bad.ok && Object.keys(bad.errors)).toEqual(["riskPercent"]);
    const fixed = parseAccountForm(form({ name: "X", startingBalance: "1000", drawdownMode: "weird", resetZone: "Mars" }));
    expect(fixed.ok && fixed.data).toMatchObject({ drawdownMode: "static", resetZone: "Europe/Prague" });
  });
  it("normalizes names", () => {
    expect(normalizeAccountName("  The5ers   40K ")).toBe("The5ers 40K");
  });
});
