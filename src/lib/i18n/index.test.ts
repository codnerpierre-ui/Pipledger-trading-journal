import { describe, expect, it } from "vitest";
import { isLang, translate } from "./index";
import fr from "./fr.json";
import es from "./es.json";

describe("i18n", () => {
  it("translates known text and keeps the rest in English", () => {
    expect(translate(fr, "Dashboard")).toBe("Tableau de bord");
    expect(translate(es, "Economic calendar")).toBe("Calendario económico");
    expect(translate(fr, "Something new")).toBe("Something new");
    expect(translate(null, "Dashboard")).toBe("Dashboard");
  });
  it("translates titles part by part", () => {
    expect(translate(es, "Currency strength · H1")).toBe("Fuerza de divisas · H1");
  });
  it("fills numbers and named holes into translated phrases", () => {
    const d = { "{0} closed trades": "{0} trades clôturés", "Keep sizing up your A-grade setup: {name}.": "Continuez sur votre setup A : {name}.", "Breakout": "Cassure", "MTD {0} across {1} closed trades.": "Mois en cours {0} sur {1} trades clôturés." };
    expect(translate(d, "313 closed trades")).toBe("313 trades clôturés");
    expect(translate(d, " 1,204 closed trades ")).toBe(" 1,204 trades clôturés ");
    expect(translate(d, "MTD +$1,003 across 313 closed trades.")).toBe("Mois en cours +$1,003 sur 313 trades clôturés.");
    expect(translate(d, "Keep sizing up your A-grade setup: Breakout.")).toBe("Continuez sur votre setup A : Cassure.");
    expect(translate(d, "Keep sizing up your A-grade setup: (x+y).")).toBe("Continuez sur votre setup A : (x+y).");
    expect(translate(d, "nothing 12 here")).toBe("nothing 12 here");
    expect(translate({ "@Mon": "lun.", "@Jun": "juin", "{0} trades": "{0} trades" }, "Mon, Jun 22, 2026 · 3 trades")).toBe("lun., juin 22, 2026 · 3 trades");
    expect(translate({ "@Mon": "lun." }, "Mon")).toBe("Mon");
  });
  it("checks language codes", () => {
    expect(isLang("fr")).toBe(true);
    expect(isLang("de")).toBe(false);
  });
});
