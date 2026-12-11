"use client";

import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { LANGS, isLang, loadDict, translate, type Dict, type Lang } from "@/lib/i18n";
import type { ReactNode } from "react";
import { POPULAR_ZONES, deviceTimeZone, isTimeZone, offsetLabel, zoneCity } from "@/lib/timezone";

/**
 * Theme and language, saved per device in localStorage. A small script in the
 * root layout applies them before the first paint (no flash); these hooks keep
 * the page in sync when they change.
 */

/** Light or dark: what charts and contrast rules follow. */
export type Theme = "dark" | "light";
/** The look the trader picked; each one is a light or dark mode plus its own surfaces. */
export type Palette = "dark" | "midnight" | "graphite" | "light" | "ivory";
export const PALETTES: { id: Palette; label: string; mode: Theme; swatch: [string, string, string] }[] = [
  { id: "dark", label: "Obsidian", mode: "dark", swatch: ["#060709", "#111418", "#22c55e"] },
  { id: "midnight", label: "Midnight", mode: "dark", swatch: ["#0a1020", "#15213b", "#60a5fa"] },
  { id: "graphite", label: "Graphite", mode: "dark", swatch: ["#151517", "#26262b", "#e4e4e7"] },
  { id: "light", label: "Daylight", mode: "light", swatch: ["#f4f6f9", "#ffffff", "#16a34a"] },
  { id: "ivory", label: "Ivory", mode: "light", swatch: ["#f3efe6", "#fffdf8", "#b45309"] },
];
const isPalette = (v: unknown): v is Palette => PALETTES.some((p) => p.id === v);
const THEME_KEY = "pl-theme";
const LANG_KEY = "pl-lang";
const TZ_KEY = "pl-tz";
const EVENT = "pl-prefs";

function subscribe(cb: () => void) {
  window.addEventListener(EVENT, cb);
  window.addEventListener("storage", cb);
  return () => {
    window.removeEventListener(EVENT, cb);
    window.removeEventListener("storage", cb);
  };
}

const readTheme = (): Theme => (document.documentElement.classList.contains("light") ? "light" : "dark");
const readPalette = (): Palette => {
  const v = document.documentElement.dataset.theme;
  return isPalette(v) ? v : readTheme();
};
const readLang = (): Lang => {
  try {
    const v = localStorage.getItem(LANG_KEY);
    return isLang(v) ? v : "en";
  } catch {
    return "en";
  }
};

export function setTheme(t: Palette) {
  const d = document.documentElement;
  const mode = PALETTES.find((p) => p.id === t)?.mode ?? "dark";
  d.classList.toggle("light", mode === "light");
  d.classList.toggle("dark", mode === "dark");
  d.dataset.theme = t;
  try {
    localStorage.setItem(THEME_KEY, t);
  } catch {
    // private mode: still applies for this visit
  }
  window.dispatchEvent(new Event(EVENT));
}

export function setLang(l: Lang) {
  document.documentElement.lang = l;
  try {
    localStorage.setItem(LANG_KEY, l);
  } catch {
    // private mode: still applies for this visit
  }
  window.dispatchEvent(new Event(EVENT));
}

/** "auto" follows the device; otherwise an IANA zone like "America/Santo_Domingo". */
const readTzSetting = (): string => {
  try {
    const v = localStorage.getItem(TZ_KEY);
    return v && isTimeZone(v) ? v : "auto";
  } catch {
    return "auto";
  }
};

export function setTimeZone(tz: string) {
  try {
    if (tz === "auto") localStorage.removeItem(TZ_KEY);
    else if (isTimeZone(tz)) localStorage.setItem(TZ_KEY, tz);
  } catch {
    // private mode
  }
  window.dispatchEvent(new Event(EVENT));
}

export const useTimeZoneSetting = () => useSyncExternalStore(subscribe, readTzSetting, () => "auto");
/** The zone to show times in: the one picked, else the device's. "UTC" while prerendering. */
export function useTimeZone(): string {
  const setting = useTimeZoneSetting();
  const device = useSyncExternalStore(subscribe, deviceTimeZone, () => "UTC");
  return setting === "auto" ? device : setting;
}

function allZones(): string[] {
  const intl = Intl as unknown as { supportedValuesOf?: (k: string) => string[] };
  try {
    return intl.supportedValuesOf ? intl.supportedValuesOf("timeZone") : POPULAR_ZONES;
  } catch {
    return POPULAR_ZONES;
  }
}

/** Picker for the time zone used by the calendar and session clock. */
export function TimeZoneSelect({ className = "" }: { className?: string }) {
  const t = useT();
  const setting = useTimeZoneSetting();
  const device = useSyncExternalStore(subscribe, deviceTimeZone, () => "UTC");
  const now = Date.now();
  const label = (tz: string) => `${zoneCity(tz)} (${offsetLabel(now, tz)})`;
  const others = allZones().filter((z) => !POPULAR_ZONES.includes(z));
  return (
    <select className={`pl-tz-select ${className}`} value={setting} onChange={(e) => setTimeZone(e.target.value)} aria-label={t("Time zone")}>
      <option value="auto">{t("Automatic")} · {label(device)}</option>
      <optgroup label={t("Popular")}>
        {POPULAR_ZONES.map((z) => <option key={z} value={z}>{label(z)}</option>)}
      </optgroup>
      <optgroup label={t("All time zones")}>
        {others.map((z) => <option key={z} value={z}>{z.replace(/_/g, " ")} ({offsetLabel(now, z)})</option>)}
      </optgroup>
    </select>
  );
}

export const useTheme = () => useSyncExternalStore(subscribe, readTheme, () => "dark" as Theme);
export const usePalette = () => useSyncExternalStore(subscribe, readPalette, () => "dark" as Palette);
export const useLang = () => useSyncExternalStore(subscribe, readLang, () => "en" as Lang);

/** t("English text") → the text in the chosen language (English when not translated yet). */
// Dictionaries are fetched once per language and shared by every component.
const dicts: Partial<Record<Lang, Dict>> = {};
const loading: Partial<Record<Lang, Promise<void>>> = {};
function ensureDict(lang: Lang) {
  if (lang === "en" || dicts[lang] || loading[lang]) return;
  loading[lang] = loadDict(lang)
    .then((d) => {
      dicts[lang] = d;
      window.dispatchEvent(new Event(EVENT));
    })
    .catch(() => {
      delete loading[lang];
    });
}

/** Translator for the current language (English until its dictionary has loaded). */
export function useT() {
  const lang = useLang();
  const dict = useSyncExternalStore(subscribe, () => (lang === "en" ? null : dicts[lang] ?? null), () => null);
  useEffect(() => ensureDict(lang), [lang]);
  return (text: string) => translate(dict, text);
}

/** Locale for dates and numbers in the chosen language (undefined = the device's). */
export function useLocale(): string | undefined {
  const lang = useLang();
  return lang === "fr" ? "fr-FR" : lang === "es" ? "es-ES" : undefined;
}

/** Translated text. Anything that isn't a string (numbers, elements) is shown as is. */
export function T({ children }: { children?: ReactNode }) {
  const t = useT();
  return <>{typeof children === "string" ? t(children) : children}</>;
}

export const PREFS_SCRIPT = `try{var d=document.documentElement,t=localStorage.getItem("${THEME_KEY}");if(t==="light"||t==="ivory"){d.classList.remove("dark");d.classList.add("light")}if(t)d.dataset.theme=t;var l=localStorage.getItem("${LANG_KEY}");if(l)d.lang=l}catch(e){}`;

function ThemeSwitch() {
  const palette = usePalette();
  const t = useT();
  return (
    <div className="pl-themes" role="radiogroup" aria-label={t("Theme")}>
      {PALETTES.map((p) => (
        <button key={p.id} type="button" role="radio" aria-checked={palette === p.id} className={palette === p.id ? "is-on" : ""} onClick={() => setTheme(p.id)}>
          <span className="pl-theme-swatch" style={{ background: p.swatch[0] }} aria-hidden>
            <i style={{ background: p.swatch[1] }} />
            <b style={{ background: p.swatch[2] }} />
          </span>
          <span>{t(p.label)}</span>
        </button>
      ))}
    </div>
  );
}

/** Small SVG flags (emoji flags don't show on every device). */
export function Flag({ lang }: { lang: Lang }) {
  if (lang === "fr")
    return (
      <svg className="pl-flag" viewBox="0 0 3 2" aria-hidden>
        <rect width="1" height="2" fill="#002654" /><rect x="1" width="1" height="2" fill="#fff" /><rect x="2" width="1" height="2" fill="#CE1126" />
      </svg>
    );
  if (lang === "es")
    return (
      <svg className="pl-flag" viewBox="0 0 3 2" aria-hidden>
        <rect width="3" height="2" fill="#AA151B" /><rect y="0.5" width="3" height="1" fill="#F1BF00" />
      </svg>
    );
  // English: United States
  return (
    <svg className="pl-flag" viewBox="0 0 19 10" preserveAspectRatio="none" aria-hidden>
      <rect width="19" height="10" fill="#B22234" />
      {[1, 3, 5, 7, 9].map((y) => <rect key={y} y={(y * 10) / 13} width="19" height={10 / 13} fill="#fff" />)}
      <rect y={(11 * 10) / 13} width="19" height={10 / 13} fill="#fff" />
      <rect width="7.6" height={(7 * 10) / 13} fill="#3C3B6E" />
    </svg>
  );
}

function LangSwitch() {
  const lang = useLang();
  const t = useT();
  return (
    <div className="pl-prefs-seg" role="radiogroup" aria-label={t("Language")}>
      {LANGS.map((l) => (
        <button key={l.code} type="button" role="radio" aria-checked={lang === l.code} className={lang === l.code ? "is-on" : ""} onClick={() => setLang(l.code)} title={l.label}>
          <Flag lang={l.code} /> <span>{l.label}</span>
        </button>
      ))}
    </div>
  );
}

/** The theme and language controls, for the Settings page. */
export function PrefsPanel() {
  const t = useT();
  return (
    <div className="pl-prefs-panel">
      <div><span>{t("Theme")}</span><ThemeSwitch /></div>
      <div><span>{t("Language")}</span><LangSwitch /></div>
      <div><span>{t("Time zone")}</span><TimeZoneSelect /></div>
    </div>
  );
}

/** Nav button that opens the theme and language menu. */
export function PrefsMenu() {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const theme = useTheme();
  const lang = useLang();
  const t = useT();
  useEffect(() => {
    if (!open) return;
    const close = (e: Event) => {
      if (e instanceof KeyboardEvent ? e.key === "Escape" : ref.current && !ref.current.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("pointerdown", close);
    document.addEventListener("keydown", close);
    return () => {
      document.removeEventListener("pointerdown", close);
      document.removeEventListener("keydown", close);
    };
  }, [open]);
  return (
    <div className="pl-prefs" ref={ref}>
      <button type="button" className="pl-prefs-btn" aria-expanded={open} aria-haspopup="dialog" aria-label={t("Preferences")} onClick={() => setOpen((v) => !v)}>
        <span aria-hidden>{theme === "light" ? "☀️" : "🌙"}</span>
        <Flag lang={lang} />
        <b>{lang.toUpperCase()}</b>
      </button>
      {open && (
        <div className="pl-prefs-pop" role="dialog" aria-label={t("Preferences")}>
          <span className="pl-prefs-label">{t("Theme")}</span>
          <ThemeSwitch />
          <span className="pl-prefs-label">{t("Language")}</span>
          <LangSwitch />
          <span className="pl-prefs-label">{t("Time zone")}</span>
          <TimeZoneSelect />
        </div>
      )}
    </div>
  );
}
