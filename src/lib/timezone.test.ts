import { describe, expect, it } from "vitest";
import { addDays, dayKeyIn, isTimeZone, offsetLabel, wallTimeToMs, weekStartKey, zoneCity, zonedParts } from "./timezone";

// Thu 10 Dec 2026, 02:30 UTC
const t = Date.UTC(2026, 11, 10, 2, 30);

describe("time zones", () => {
  it("reads wall time in a zone", () => {
    expect(zonedParts(t, "America/Santo_Domingo")).toEqual({ y: 2026, m: 12, d: 9, h: 22, min: 30, wd: 2 });
    expect(zonedParts(t, "Asia/Tokyo")).toMatchObject({ d: 10, h: 11 });
  });

  it("groups by the zone's day and week", () => {
    expect(dayKeyIn(t, "America/Santo_Domingo")).toBe("2026-12-09");
    expect(dayKeyIn(t, "Europe/London")).toBe("2026-12-10");
    expect(weekStartKey(t, "America/Santo_Domingo")).toBe("2026-12-07");
    expect(addDays("2026-12-31", 1)).toBe("2027-01-01");
  });

  it("labels offsets, including half hours and DST", () => {
    expect(offsetLabel(t, "America/Santo_Domingo")).toBe("GMT-4");
    expect(offsetLabel(t, "Asia/Kolkata")).toBe("GMT+5:30");
    expect(offsetLabel(t, "UTC")).toBe("GMT");
    expect(offsetLabel(t, "America/New_York")).toBe("GMT-5");
    expect(offsetLabel(Date.UTC(2026, 6, 1), "America/New_York")).toBe("GMT-4");
  });

  it("turns a zone's wall time into an instant", () => {
    expect(new Date(wallTimeToMs(2026, 12, 10, 8, 0, "Europe/London")).toISOString()).toBe("2026-12-10T08:00:00.000Z");
    expect(new Date(wallTimeToMs(2026, 7, 1, 8, 0, "America/New_York")).toISOString()).toBe("2026-07-01T12:00:00.000Z");
  });

  it("validates zones and names cities", () => {
    expect(isTimeZone("America/Port-au-Prince")).toBe(true);
    expect(isTimeZone("Mars/Base")).toBe(false);
    expect(zoneCity("America/Santo_Domingo")).toBe("Santo Domingo");
  });
});
