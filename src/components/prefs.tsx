"use client";

import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { LANGS, isLang, translate, type Lang } from "@/lib/i18n";

/**
 * Theme and language, saved per device in localStorage. A small script in the
 * root layout applies them before the first paint (no flash); these hooks keep
 * the page in sync when they change.
 */

export type Theme = "dark" | "light";
const THEME_KEY = "pl-theme";
const LANG_KEY = "pl-lang";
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
const readLang = (): Lang => {
  try {
    const v = localStorage.getItem(LANG_KEY);
    return isLang(v) ? v : "en";
  } catch {
    return "en";
  }
};

export function setTheme(t: Theme) {
  const c = document.documentElement.classList;
  c.toggle("light", t === "light");
  c.toggle("dark", t === "dark");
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

export const useTheme = () => useSyncExternalStore(subscribe, readTheme, () => "dark" as Theme);
export const useLang = () => useSyncExternalStore(subscribe, readLang, () => "en" as Lang);

/** t("English text") → the text in the chosen language (English when not translated yet). */
export function useT() {
  const lang = useLang();
  return (text: string) => translate(lang, text);
}

/** For server components: <T>Dashboard</T>. */
export function T({ children }: { children: string }) {
  const t = useT();
  return <>{t(children)}</>;
}

/** Runs before the page paints: applies the saved theme and language. */
export const PREFS_SCRIPT = `try{var d=document.documentElement,t=localStorage.getItem("${THEME_KEY}");if(t==="light"){d.classList.remove("dark");d.classList.add("light")}var l=localStorage.getItem("${LANG_KEY}");if(l)d.lang=l}catch(e){}`;

function ThemeSwitch() {
  const theme = useTheme();
  const t = useT();
  return (
    <div className="pl-prefs-seg" role="radiogroup" aria-label={t("Theme")}>
      {(["dark", "light"] as const).map((v) => (
        <button key={v} type="button" role="radio" aria-checked={theme === v} className={theme === v ? "is-on" : ""} onClick={() => setTheme(v)}>
          {v === "dark" ? "🌙" : "☀️"} {t(v === "dark" ? "Dark" : "Light")}
        </button>
      ))}
    </div>
  );
}

function LangSwitch() {
  const lang = useLang();
  const t = useT();
  return (
    <div className="pl-prefs-seg" role="radiogroup" aria-label={t("Language")}>
      {LANGS.map((l) => (
        <button key={l.code} type="button" role="radio" aria-checked={lang === l.code} className={lang === l.code ? "is-on" : ""} onClick={() => setLang(l.code)}>
          {l.label}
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
        <b>{lang.toUpperCase()}</b>
      </button>
      {open && (
        <div className="pl-prefs-pop" role="dialog" aria-label={t("Preferences")}>
          <span className="pl-prefs-label">{t("Theme")}</span>
          <ThemeSwitch />
          <span className="pl-prefs-label">{t("Language")}</span>
          <LangSwitch />
        </div>
      )}
    </div>
  );
}
