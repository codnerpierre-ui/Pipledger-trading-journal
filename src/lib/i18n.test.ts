import { describe, expect, it } from "vitest";
import { isLang, translate } from "./i18n";

describe("i18n", () => {
  it("translates known text and keeps the rest in English", () => {
    expect(translate("fr", "Dashboard")).toBe("Tableau de bord");
    expect(translate("es", "Economic calendar")).toBe("Calendario económico");
    expect(translate("fr", "Something new")).toBe("Something new");
    expect(translate("en", "Dashboard")).toBe("Dashboard");
  });
  it("translates titles part by part", () => {
    expect(translate("es", "Currency strength · H1")).toBe("Fuerza de divisas · H1");
  });
  it("checks language codes", () => {
    expect(isLang("fr")).toBe(true);
    expect(isLang("de")).toBe(false);
  });
});
