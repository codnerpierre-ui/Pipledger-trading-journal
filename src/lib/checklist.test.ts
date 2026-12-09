import { describe, expect, it } from "vitest";
import { DEFAULT_CHECKLIST, evaluateChecklist } from "./checklist";

describe("evaluateChecklist", () => {
  it("passes when all required items are ticked", () => {
    const answers = Object.fromEntries(DEFAULT_CHECKLIST.filter((i) => i.required).map((i) => [i.id, true]));
    const r = evaluateChecklist(answers);
    expect(r.passed).toBe(true);
    expect(r.ticked).toBe(4);
  });
  it("lists missing required items", () => {
    const r = evaluateChecklist({ setup: true, rr: true });
    expect(r.passed).toBe(false);
    expect(r.missingRequired.map((i) => i.id)).toEqual(["stop", "risk", "state"]);
  });
});
