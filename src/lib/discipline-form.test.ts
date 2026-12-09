import { describe, expect, it } from "vitest";
import { parseChecklist, parseDiscipline, parseRecordedChecklist } from "./discipline-form";

const fd = (entries: [string, string][]) => {
  const f = new FormData();
  for (const [k, v] of entries) f.append(k, v);
  return f;
};

describe("parseChecklist", () => {
  it("maps ticked boxes to true and the rest to false", () => {
    const a = parseChecklist(fd([["checklist.setup", "on"], ["checklist.stop", "on"]]));
    expect(a.setup).toBe(true);
    expect(a.stop).toBe(true);
    expect(a.risk).toBe(false);
  });
});

describe("parseDiscipline", () => {
  it("reads followed", () => {
    expect(parseDiscipline(fd([["followedPlan", "yes"], ["ruleBreaks", "oversized"]]))).toEqual({
      followedPlan: true,
      ruleBreaks: [],
    });
  });
  it("reads broken with known, de-duplicated reasons", () => {
    expect(
      parseDiscipline(
        fd([["followedPlan", "no"], ["ruleBreaks", "oversized"], ["ruleBreaks", "oversized"], ["ruleBreaks", "bogus"]]),
      ),
    ).toEqual({ followedPlan: false, ruleBreaks: ["oversized"] });
  });
  it("treats blank as untagged", () => {
    expect(parseDiscipline(fd([]))).toEqual({ followedPlan: null, ruleBreaks: [] });
  });
});

describe("parseRecordedChecklist", () => {
  it("is null when the form didn't record a checklist", () => {
    expect(parseRecordedChecklist(fd([]))).toBeNull();
  });
  it("records an all-unticked checklist when marked as recorded", () => {
    const a = parseRecordedChecklist(fd([["checklistRecorded", "1"]]));
    expect(a && Object.values(a).every((v) => v === false)).toBe(true);
  });
  it("records ticks even without the marker", () => {
    expect(parseRecordedChecklist(fd([["checklist.stop", "on"]]))?.stop).toBe(true);
  });
});
