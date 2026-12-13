import { describe, expect, it } from "vitest";
import { DEFAULT_LOOK, cleanLook, cleanTemplates, pushHistory, redoHistory, saveTemplate, undoHistory } from "./chart-look";

describe("chart look", () => {
  it("reads the older format and drops bad values", () => {
    const old = cleanLook({ bg: "#131722", grid: false, upBody: "#ffffff", downBody: "red" });
    expect(old.bgMode).toBe("solid");
    expect(old.bg).toBe("#131722");
    expect(old.vgrid).toBe(false);
    expect(old.hgrid).toBe(false);
    expect(old.upBody).toBe("#ffffff");
    expect(old.downBody).toBe(DEFAULT_LOOK.downBody);
    const bad = cleanLook({ spacing: 400, textSize: 9, tz: "Mars/Base", scale: "log", clock: "12", bgMode: "gradient" });
    expect(bad.spacing).toBe(DEFAULT_LOOK.spacing);
    expect(bad.textSize).toBe(9);
    expect(bad.tz).toBe(null);
    expect(bad.scale).toBe("log");
    expect(bad.clock).toBe("12");
    expect(bad.bgMode).toBe("theme"); // a gradient needs a colour
    expect(cleanLook(null)).toEqual(DEFAULT_LOOK);
  });
  it("keeps templates by name, newest first", () => {
    let list = saveTemplate([], "Clean", DEFAULT_LOOK);
    list = saveTemplate(list, "Dark", { ...DEFAULT_LOOK, bgMode: "solid", bg: "#000000" });
    list = saveTemplate(list, "Clean", { ...DEFAULT_LOOK, watermark: true });
    expect(list.map((t) => t.name)).toEqual(["Clean", "Dark"]);
    expect(list[0].look.watermark).toBe(true);
    expect(cleanTemplates([{ name: " ", look: {} }, { name: "A", look: { upBody: "#00ff00" } }, { name: "A" }])).toEqual([{ name: "A", look: { ...DEFAULT_LOOK, upBody: "#00ff00" } }]);
  });
  it("undoes and redoes", () => {
    let h = pushHistory<number>({ past: [], future: [] }, 1);
    h = pushHistory(h, 2);
    const u = undoHistory(h, 3)!;
    expect(u.value).toBe(2);
    const r = redoHistory(u.h, 2)!;
    expect(r.value).toBe(3);
    expect(undoHistory({ past: [], future: [] }, 1)).toBe(null);
  });
});
