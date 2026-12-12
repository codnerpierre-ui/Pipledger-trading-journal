import { describe, expect, it } from "vitest";
import { bankIn, toBankCall } from "./bank-calls";

const call = (text: string) => toBankCall({ id: text, text, link: "https://x", source: "InvestingLive", date: "2026-12-11T10:00:00Z" });

describe("bankIn", () => {
  it("finds banks by name and avoids common words", () => {
    expect(bankIn("Morgan Stanley now sees 3 back-to-back Fed hikes")).toBe("Morgan Stanley");
    expect(bankIn("ING: EUR/USD to drift lower")).toBe("ING");
    expect(bankIn("Trading is thin into the holidays")).toBe(null);
    expect(bankIn("The anz bank of something")).toBe(null);
  });
});

describe("toBankCall", () => {
  it("keeps rate and FX views", () => {
    const c = call("ICYMI: Barclays now sees 2 Fed hikes in early 2027, adding March, then a long pause");
    expect(c?.bank).toBe("Barclays");
    expect(c?.currencies).toEqual(["USD"]);
    expect(c?.side).toBe(null); // "long pause" without a pair is not a trade
  });

  it("drops stock calls", () => {
    expect(call("Deutsche Bank cuts Micron target 35% on AI risks, but says the downside is overblown")).toBe(null);
    expect(call("Private credit: Morgan Stanley fund's redemptions fall 20%")).toBe(null);
  });

  it("reads trades on a pair", () => {
    const l = call("Goldman Sachs recommends going long EUR/USD, target 1.20");
    expect(l?.pair).toBe("EURUSD");
    expect(l?.side).toBe("long");
    const s = call("MUFG: sell USDJPY into strength, stop 158.50");
    expect(s?.pair).toBe("USDJPY");
    expect(s?.side).toBe("short");
    const v = call("Citi sees EUR/USD at 1.15 by mid-2027");
    expect(v?.side).toBe(null);
    expect(v?.currencies.includes("EUR")).toBe(true);
  });
});
