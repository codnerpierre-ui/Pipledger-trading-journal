import { describe, expect, it } from "vitest";
import { verify } from "node:crypto";
import { alertTitle, changeOver, cleanAlert, cleanWatchlist, crossing, dayChange, directionFor } from "./alerts";
import { isPushEndpoint, newVapid, vapidAuth, vapidPublicKeyObject } from "./webpush";

const k = (t: number, l: number, h: number) => ({ t, o: l, h, l, c: h });

describe("alerts", () => {
  it("fires when price reaches the level from its side", () => {
    expect(directionFor(1.1, 1.09)).toBe("above");
    expect(directionFor(1.08, 1.09)).toBe("below");
    const bars = [k(100, 1.085, 1.089), k(160, 1.088, 1.0905), k(220, 1.07, 1.08)];
    expect(crossing("above", 1.09, bars, 100)?.t).toBe(160);
    expect(crossing("above", 1.09, bars, 300)).toBeNull(); // bars before the alert don't count
    expect(crossing("below", 1.075, bars, 0)?.t).toBe(220);
    expect(crossing("below", 1.05, bars, 0)).toBeNull();
  });

  it("cleans input", () => {
    expect(cleanWatchlist(["eurusd", "EURUSD", "NAS100", "nope", 5])).toEqual(["EURUSD", "NAS100"]);
    expect(cleanWatchlist("x")).toBeNull();
    expect(cleanAlert({ symbol: "xauusd", price: "2400.456", note: "  ATH  " })).toEqual({ symbol: "XAUUSD", price: 2400.46, note: "ATH" });
    expect(cleanAlert({ symbol: "EURUSD", price: -1 })).toBeNull();
    expect(alertTitle({ symbol: "EURUSD", direction: "above", price: 1.09 })).toBe("EURUSD rose to 1.09000");
    expect(dayChange([k(1000, 1.0, 1.0), k(90000, 1.1, 1.1)], 1.21, 90000 + 3600)).toBeCloseTo(0.1, 6);
  });

  it("signs VAPID tokens that verify", () => {
    const v = newVapid();
    expect(Buffer.from(v.publicKey, "base64url").length).toBe(65);
    const h = vapidAuth("https://fcm.googleapis.com/fcm/send/abc", v, "mailto:a@b.c", 1000);
    const m = /^vapid t=([^.]+)\.([^.]+)\.([^,]+), k=(.+)$/.exec(h)!;
    expect(JSON.parse(Buffer.from(m[2], "base64url").toString())).toEqual({ aud: "https://fcm.googleapis.com", exp: 1000 + 43200, sub: "mailto:a@b.c" });
    const ok = verify("sha256", Buffer.from(`${m[1]}.${m[2]}`), { key: vapidPublicKeyObject(v), dsaEncoding: "ieee-p1363" }, Buffer.from(m[3], "base64url"));
    expect(ok).toBe(true);
    expect(isPushEndpoint("https://web.push.apple.com/abc")).toBe(true);
    expect(isPushEndpoint("https://updates.push.services.mozilla.com/wpush/v2/x")).toBe(true);
    expect(isPushEndpoint("https://evil.example.com/x")).toBe(false);
    expect(isPushEndpoint("http://fcm.googleapis.com/x")).toBe(false);
  });
});

describe("change over a span", () => {
  it("measures from the close that far back", () => {
    const cs = [0, 300, 600, 900, 3900].map((t, i) => ({ t, o: 1, h: 1, l: 1, c: 1 + i / 100 }));
    expect(changeOver(cs, 1.05, 3900, 300)!).toBeCloseTo((1.05 - 1.03) / 1.03, 6);
    expect(changeOver(cs, 1.05, 3900, 3600)!).toBeCloseTo((1.05 - 1.01) / 1.01, 6);
    expect(changeOver(cs, 1.05, 3900, 4 * 3600)).toBe(null);
  });
});

