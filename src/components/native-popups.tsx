"use client";

import { useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore, type CSSProperties, type KeyboardEvent as ReactKeyboardEvent, type ReactNode } from "react";
import { createRoot } from "react-dom/client";
import { useLang, useLocale, useT } from "@/components/prefs";
import {
  addMonths, cleanHex, currentDialog, formatDateValue, hexToHsv, hsvToHex, monthGrid, parseDateValue, placePanel, setDialogsReady, subscribeDialogs,
  type DateParts, type DialogRequest, type Hsv,
} from "@/lib/popups";

/**
 * Lists, calendars, colour pickers, suggestions and messages drawn by PipLedger instead of the
 * phone or browser, on every page. The fields stay ordinary <select>, <input type="date"> and so
 * on: this listens for the tap that would open the device's own picker, opens ours, and writes the
 * choice back with the same events, so forms and React handlers work unchanged.
 *
 * It lives in its own host outside the page, and its taps and keys don't reach the page: menus and
 * settings panels that close on an outside tap stay open while one of their lists is used.
 */

type DateInput = HTMLInputElement;
type Menu =
  | { id: number; kind: "select"; el: HTMLSelectElement }
  | { id: number; kind: "date"; el: DateInput }
  | { id: number; kind: "color"; el: HTMLInputElement }
  | { id: number; kind: "suggest"; el: HTMLInputElement; list: string }
  | { id: number; kind: "invalid"; el: HTMLElement; text: string };

let menu: Menu | null = null;
let menuId = 1;
const listeners = new Set<() => void>();
const subscribe = (l: () => void) => { listeners.add(l); return () => { listeners.delete(l); }; };
type NewMenu = Menu extends infer M ? (M extends Menu ? Omit<M, "id"> : never) : never;
const setMenu = (m: NewMenu | null) => {
  menu = m ? ({ ...m, id: menuId++ } as Menu) : null;
  listeners.forEach((l) => l());
};

/** Write a value the way the browser does, so React's onChange runs. */
function writeInput(el: HTMLInputElement, value: string, final = true) {
  if (!el.isConnected) return;
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(el, value);
  el.dispatchEvent(new Event("input", { bubbles: true }));
  if (final) el.dispatchEvent(new Event("change", { bubbles: true }));
}
function pickOption(el: HTMLSelectElement, index: number) {
  if (!el.isConnected || el.selectedIndex === index) return;
  el.selectedIndex = index;
  el.dispatchEvent(new Event("input", { bubbles: true }));
  el.dispatchEvent(new Event("change", { bubbles: true }));
}

const asSelect = (t: EventTarget | null) => {
  const el = t instanceof Element ? t.closest("select") : null;
  return el && !el.multiple && el.size <= 1 && !el.disabled ? el : null;
};
const asInput = (t: EventTarget | null, types: string[]) =>
  t instanceof HTMLInputElement && types.includes(t.type) && !t.disabled && !t.readOnly ? t : null;
const DATES = ["date", "datetime-local"];

/** Listens on the page for taps and keys that would open one of the device's own pickers. */
function watchPage(host: HTMLElement) {
  let touch = false;
  const off = new AbortController();
  const on = <K extends keyof DocumentEventMap>(type: K, fn: (e: DocumentEventMap[K]) => void) =>
    document.addEventListener(type, fn, { capture: true, signal: off.signal });
  const ours = (e: Event) => host.contains(e.target as Node);

  on("pointerdown", (e) => { touch = e.pointerType !== "mouse"; });
  // The device opens a list on the press itself, before the click.
  on("mousedown", (e) => {
    if (ours(e) || e.button !== 0) return;
    const sel = asSelect(e.target);
    if (sel) { e.preventDefault(); if (!touch) sel.focus({ preventScroll: true }); return; }
    // On touch screens a date field has no typing: keep the keyboard and the device's picker away.
    if (touch && asInput(e.target, DATES)) e.preventDefault();
  });
  on("click", (e) => {
    if (ours(e)) return;
    const sel = asSelect(e.target);
    if (sel) { e.preventDefault(); setMenu({ kind: "select", el: sel }); return; }
    const date = asInput(e.target, DATES);
    if (date) {
      e.preventDefault();
      // With a mouse the numbers can still be typed over; the calendar icon opens ours.
      const onIcon = date.getBoundingClientRect().right - e.clientX < 44;
      if (touch || onIcon) setMenu({ kind: "date", el: date });
      return;
    }
    const color = asInput(e.target, ["color"]);
    if (color) { e.preventDefault(); setMenu({ kind: "color", el: color }); return; }
    if (e.target instanceof HTMLInputElement) suggest(e.target);
  });
  on("keydown", (e) => {
    if (ours(e)) return;
    if (menu && menu.kind !== "suggest" && e.key === "Escape") { e.preventDefault(); e.stopImmediatePropagation(); setMenu(null); return; }
    const sel = asSelect(e.target);
    if (sel && [" ", "Enter", "ArrowDown", "ArrowUp"].includes(e.key)) { e.preventDefault(); e.stopImmediatePropagation(); setMenu({ kind: "select", el: sel }); return; }
    const date = asInput(e.target, DATES);
    if (date && (e.key === " " || e.key === "F4" || (e.altKey && e.key === "ArrowDown"))) { e.preventDefault(); e.stopImmediatePropagation(); setMenu({ kind: "date", el: date }); }
  });

  // Suggestions (<input list>): take the list over from the browser and show it our way.
  const suggest = (el: HTMLInputElement) => {
    const id = el.getAttribute("list") ?? el.dataset.plList;
    if (!id || el.disabled || el.readOnly) return;
    if (el.hasAttribute("list")) { el.dataset.plList = id; el.removeAttribute("list"); el.setAttribute("autocomplete", "off"); }
    if (document.activeElement === el && !(menu?.kind === "suggest" && menu.el === el)) setMenu({ kind: "suggest", el, list: id });
  };
  on("focusin", (e) => { if (!ours(e) && e.target instanceof HTMLInputElement) suggest(e.target); });
  on("input", (e) => {
    if (e.target instanceof HTMLInputElement && !ours(e)) suggest(e.target);
    if (menu?.kind === "invalid" && menu.el === e.target) setMenu(null);
  });
  on("focusout", (e) => { if ((menu?.kind === "suggest" || menu?.kind === "invalid") && menu.el === e.target) setMenu(null); });

  // "Please fill out this field": the first field with a problem gets our note.
  let told = false;
  on("invalid", (e) => {
    e.preventDefault();
    if (told || !(e.target instanceof HTMLElement)) return;
    told = true;
    setTimeout(() => { told = false; }, 0);
    const el = e.target as HTMLInputElement;
    if (!asInput(el, DATES)) el.focus({ preventScroll: true });
    el.scrollIntoView({ block: "center" });
    setMenu({ kind: "invalid", el, text: el.validationMessage });
  });
  return () => off.abort();
}

/** Mounted once in the root layout. */
export function NativePopups() {
  useEffect(() => {
    const host = document.createElement("div");
    host.className = "pl-np-host";
    const inner = document.createElement("div");
    host.append(inner);
    document.body.append(host);
    // Nothing done in here is an "outside tap" or a shortcut for the page.
    const stop = (e: Event) => e.stopPropagation();
    const types = ["pointerdown", "pointerup", "mousedown", "mouseup", "touchstart", "touchend", "click", "keydown", "keyup", "wheel", "contextmenu", "input", "change", "submit"];
    types.forEach((t) => host.addEventListener(t, stop));
    // Over a chart in the device's full screen, only what is inside it shows.
    const place = () => {
      const full = document.fullscreenElement;
      const parent = full && full !== document.documentElement ? full : document.body;
      if (host.parentElement !== parent) parent.append(host);
    };
    document.addEventListener("fullscreenchange", place);
    const root = createRoot(inner);
    root.render(<Layer />);
    const unwatch = watchPage(host);
    setDialogsReady(true);
    return () => {
      setDialogsReady(false);
      unwatch();
      document.removeEventListener("fullscreenchange", place);
      setMenu(null);
      setTimeout(() => { root.unmount(); host.remove(); }, 0);
    };
  }, []);
  return null;
}

function Layer() {
  const m = useSyncExternalStore(subscribe, () => menu, () => null);
  const dialog = useSyncExternalStore(subscribeDialogs, currentDialog, () => null);
  return (
    <>
      {m?.kind === "select" && <SelectMenu key={m.id} el={m.el} />}
      {m?.kind === "date" && <DateMenu key={m.id} el={m.el} />}
      {m?.kind === "color" && <ColorMenu key={m.id} el={m.el} />}
      {m?.kind === "suggest" && <SuggestMenu key={m.id} el={m.el} list={m.list} />}
      {m?.kind === "invalid" && <InvalidNote key={m.id} el={m.el} text={m.text} />}
      {dialog && <Dialog key={dialog.id} req={dialog} />}
    </>
  );
}

/** Android's back button or gesture (and Esc) closes what's open instead of leaving the page. */
function useBackCloses(close: () => void) {
  const latest = useRef(close);
  useEffect(() => { latest.current = close; });
  useEffect(() => {
    type Watcher = { onclose: (() => void) | null; destroy: () => void };
    const Ctor = (window as unknown as { CloseWatcher?: new () => Watcher }).CloseWatcher;
    if (!Ctor) return;
    let w: Watcher | null = null;
    try { w = new Ctor(); w.onclose = () => latest.current(); } catch { /* not allowed here */ }
    return () => { if (w) { w.onclose = null; w.destroy(); } };
  }, []);
}

const viewport = () => {
  const v = window.visualViewport;
  return { width: v?.width ?? window.innerWidth, height: v?.height ?? window.innerHeight, top: v?.offsetTop ?? 0 };
};

/** A panel next to its field, kept on screen; `modal` ones close on a tap outside. */
function Panel({ el, className, label, modal = true, matchWidth, whole, onKeyDown, children }: {
  el: HTMLElement; className: string; label: string; modal?: boolean; matchWidth?: boolean; whole?: boolean;
  onKeyDown?: (e: ReactKeyboardEvent) => void; children: ReactNode;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const [at, setAt] = useState<CSSProperties>({ opacity: 0, top: 0, left: 0 });
  const back = useRef<Element | null>(null);
  useLayoutEffect(() => {
    const place = () => {
      const p = ref.current;
      if (!p) return;
      if (!el.isConnected) { setMenu(null); return; }
      const r = el.getBoundingClientRect();
      p.style.maxHeight = "none";
      const minWidth = matchWidth ? Math.min(r.width, window.innerWidth - 16) : undefined;
      if (minWidth) p.style.minWidth = `${minWidth}px`;
      const pos = placePanel(r, { width: p.offsetWidth, height: p.offsetHeight }, viewport(), whole);
      p.style.maxHeight = `${pos.maxHeight}px`;
      setAt({ top: pos.top, left: pos.left, maxHeight: pos.maxHeight, minWidth });
    };
    place();
    const ro = new ResizeObserver(place);
    if (ref.current?.firstElementChild) ro.observe(ref.current.firstElementChild);
    window.addEventListener("resize", place);
    window.addEventListener("scroll", place, true);
    window.visualViewport?.addEventListener("resize", place);
    return () => {
      ro.disconnect();
      window.removeEventListener("resize", place);
      window.removeEventListener("scroll", place, true);
      window.visualViewport?.removeEventListener("resize", place);
    };
  }, [el, matchWidth, whole]);
  // Keys go to the panel while it's open, then back to where they were.
  useEffect(() => {
    if (!modal) return;
    back.current = document.activeElement;
    if (!ref.current?.contains(document.activeElement)) ref.current?.focus({ preventScroll: true });
    const from = back.current;
    return () => { if (from instanceof HTMLElement && from !== document.body && from.isConnected) from.focus({ preventScroll: true }); };
  }, [modal]);
  const panel = (
    <div ref={ref} className={`pl-np ${className}`} role="dialog" aria-label={label} tabIndex={-1} style={at}
      onKeyDown={(e) => { if (e.key === "Escape") { e.preventDefault(); setMenu(null); } else onKeyDown?.(e); }}>
      {children}
    </div>
  );
  if (!modal) return panel;
  return <><div className="pl-np-back" onClick={() => setMenu(null)} />{panel}</>;
}

const fieldLabel = (el: HTMLElement) => el.getAttribute("aria-label") ?? (el as HTMLInputElement).labels?.[0]?.innerText.split("\n")[0] ?? "";
const check = <svg className="pl-np-check" viewBox="0 0 16 16" width="16" height="16" aria-hidden><path d="M3.5 8.5l3 3 6-7" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" /></svg>;

/* Lists -------------------------------------------------------------------- */

function SelectMenu({ el }: { el: HTMLSelectElement }) {
  const t = useT();
  const close = () => setMenu(null);
  useBackCloses(close);
  const options = useMemo(() => [...el.options].map((o, index) => ({
    index, text: o.label || o.text, off: o.disabled || (o.parentElement instanceof HTMLOptGroupElement && o.parentElement.disabled), hide: o.hidden,
    group: o.parentElement instanceof HTMLOptGroupElement ? o.parentElement.label : "",
  })).filter((o) => !o.hide), [el]);
  const [q, setQ] = useState("");
  const [on, setOn] = useState(el.selectedIndex);
  const listRef = useRef<HTMLDivElement>(null);
  const typed = useRef({ s: "", at: 0 });
  const search = options.length > 14;
  const words = q.trim().toLowerCase().split(/\s+/).filter(Boolean);
  const shown = options.filter((o) => words.every((w) => `${o.group} ${o.text}`.toLowerCase().includes(w)));
  const pick = (i: number) => { close(); pickOption(el, i); };
  useLayoutEffect(() => {
    const list = listRef.current;
    const row = list?.querySelector<HTMLElement>(`[data-i="${on}"]`);
    if (!list || !row) return;
    const top = row.offsetTop - list.offsetTop;
    if (top < list.scrollTop || top + row.offsetHeight > list.scrollTop + list.clientHeight) list.scrollTop = top - (list.clientHeight - row.offsetHeight) / 2;
  }, [on]);
  const keys = (e: ReactKeyboardEvent) => {
    const live = shown.filter((o) => !o.off);
    const at = live.findIndex((o) => o.index === on);
    const go = (i: number) => { const o = live[Math.max(0, Math.min(live.length - 1, i))]; if (o) setOn(o.index); };
    const typing = e.target instanceof HTMLInputElement;
    if (e.key === "ArrowDown") { e.preventDefault(); go(at + 1); }
    else if (e.key === "ArrowUp") { e.preventDefault(); go(at < 0 ? 0 : at - 1); }
    else if (e.key === "Home" && !typing) { e.preventDefault(); go(0); }
    else if (e.key === "End" && !typing) { e.preventDefault(); go(live.length - 1); }
    else if (e.key === "Enter" || (e.key === " " && !typing)) { e.preventDefault(); if (at >= 0) pick(on); else if (live.length === 1) pick(live[0].index); }
    else if (e.key === "Tab") { e.preventDefault(); close(); }
    else if (!typing && e.key.length === 1 && !e.ctrlKey && !e.metaKey && !e.altKey) {
      const now = e.timeStamp;
      typed.current = { s: (now - typed.current.at < 900 ? typed.current.s : "") + e.key.toLowerCase(), at: now };
      const hit = live.find((o) => o.text.toLowerCase().startsWith(typed.current.s));
      if (hit) setOn(hit.index);
    }
  };
  const label = fieldLabel(el);
  return (
    <Panel el={el} className="pl-np-list" label={label} matchWidth onKeyDown={keys}>
      {search && (
        <div className="pl-np-search">
          <svg viewBox="0 0 16 16" width="15" height="15" aria-hidden><circle cx="7" cy="7" r="4.5" fill="none" stroke="currentColor" strokeWidth="1.6" /><path d="M10.5 10.5L14 14" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" /></svg>
          <input type="text" value={q} onChange={(e) => setQ(e.target.value)} placeholder={t("Search")} aria-label={t("Search")} autoComplete="off" autoCorrect="off" spellCheck={false} enterKeyHint="search" />
        </div>
      )}
      <div className="pl-np-opts" role="listbox" aria-label={label} ref={listRef}>
        {shown.map((o, i) => (
          <div key={o.index} role="presentation">
            {o.group && o.group !== shown[i - 1]?.group && <div className="pl-np-group" role="presentation">{o.group}</div>}
            <button type="button" role="option" tabIndex={-1} data-i={o.index} aria-selected={o.index === el.selectedIndex} disabled={o.off}
              className={`pl-np-opt ${o.index === el.selectedIndex ? "is-sel" : ""} ${o.index === on ? "is-on" : ""}`} onClick={() => pick(o.index)}>
              <span>{o.text || "—"}</span>{o.index === el.selectedIndex && check}
            </button>
          </div>
        ))}
        {!shown.length && <p className="pl-np-none">{t("No results")}</p>}
      </div>
    </Panel>
  );
}

/** Suggestions under a text field; the field keeps the keyboard. */
function SuggestMenu({ el, list }: { el: HTMLInputElement; list: string }) {
  const t = useT();
  const [value, setValue] = useState(el.value);
  const [on, setOn] = useState(-1);
  // On a first tap show everything; filter once something is typed.
  const [typed, setTyped] = useState(false);
  const all = useMemo(() => [...((document.getElementById(list) as HTMLDataListElement | null)?.options ?? [])].map((o) => ({ value: o.value, text: o.label || o.value })), [list]);
  const q = value.trim().toLowerCase();
  const hits = (q && typed ? all.filter((o) => `${o.value} ${o.text}`.toLowerCase().includes(q)) : all)
    .sort((a, b) => (q && typed ? Number(b.value.toLowerCase().startsWith(q)) - Number(a.value.toLowerCase().startsWith(q)) : 0)).slice(0, 60);
  const pick = (v: string) => { writeInput(el, v); setMenu(null); };
  const state = useRef({ hits, on, pick });
  useEffect(() => { state.current = { hits, on, pick }; });
  useEffect(() => {
    const input = () => { setValue(el.value); setTyped(true); setOn(-1); };
    const key = (e: KeyboardEvent) => {
      const s = state.current;
      if (e.key === "ArrowDown" || e.key === "ArrowUp") { e.preventDefault(); setOn(Math.max(-1, Math.min(s.hits.length - 1, s.on + (e.key === "ArrowDown" ? 1 : -1)))); }
      else if (e.key === "Enter" && s.on >= 0) { e.preventDefault(); s.pick(s.hits[s.on].value); }
      else if (e.key === "Escape" && s.hits.length) { e.stopPropagation(); setMenu(null); }
    };
    el.addEventListener("input", input);
    el.addEventListener("keydown", key);
    return () => { el.removeEventListener("input", input); el.removeEventListener("keydown", key); };
  }, [el]);
  if (!hits.length || (hits.length === 1 && hits[0].value.toLowerCase() === q)) return null;
  return (
    <Panel el={el} className="pl-np-list is-suggest" label={t("Suggestions")} modal={false} matchWidth>
      {/* Pressing a suggestion must not take the keyboard away from the field. */}
      <div className="pl-np-opts" role="listbox" onMouseDown={(e) => e.preventDefault()}>
        {hits.map((o, i) => (
          <button key={o.value} type="button" role="option" tabIndex={-1} aria-selected={i === on} className={`pl-np-opt ${i === on ? "is-on" : ""}`} onClick={() => pick(o.value)}>
            <span>{o.value}{o.text !== o.value && <small>{o.text}</small>}</span>
          </button>
        ))}
      </div>
    </Panel>
  );
}

/* Calendar ----------------------------------------------------------------- */

const arrow = (d: string) => <svg viewBox="0 0 16 16" width="16" height="16" aria-hidden><path d={d} fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" /></svg>;
const LEFT = arrow("M10 3.5L5.5 8l4.5 4.5");
const RIGHT = arrow("M6 3.5L10.5 8 6 12.5");

const nowParts = (): DateParts => { const d = new Date(); return { y: d.getFullYear(), m: d.getMonth() + 1, d: d.getDate(), h: d.getHours(), min: d.getMinutes() }; };

function DateMenu({ el }: { el: DateInput }) {
  const t = useT();
  const locale = useLocale();
  const lang = useLang();
  const close = () => setMenu(null);
  useBackCloses(close);
  const withTime = el.type === "datetime-local";
  const [p, setP] = useState<DateParts>(() => {
    const v = parseDateValue(el.value) ?? nowParts();
    const s = formatDateValue(v, withTime);
    return (el.max && s > el.max && parseDateValue(el.max)) || (el.min && s < el.min && parseDateValue(el.min)) || v;
  });
  const [view, setView] = useState({ y: p.y, m: p.m });
  const [months, setMonths] = useState(false);
  const today = nowParts();
  const weekStart = lang === "en" ? 0 : 1;
  const fmt = (o: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat(locale, { ...o, timeZone: "UTC" });
  const utc = (y: number, m: number, d = 1) => new Date(Date.UTC(y, m - 1, d));
  const h12 = useMemo(() => new Intl.DateTimeFormat(locale, { hour: "numeric" }).resolvedOptions().hour12 ?? false, [locale]);
  const dayOk = (y: number, m: number, d: number) => {
    const s = formatDateValue({ y, m, d, h: 0, min: 0 }, false);
    return (!el.min || s >= el.min.slice(0, 10)) && (!el.max || s <= el.max.slice(0, 10));
  };
  const out = formatDateValue(p, withTime);
  const okay = (!el.min || out >= el.min) && (!el.max || out <= el.max);
  const save = (v: string) => { close(); if (v !== el.value) writeInput(el, v); };
  const move = (n: number) => setView((v) => { const q = addMonths({ ...v, d: 1, h: 0, min: 0 }, n); return { y: q.y, m: q.m }; });
  const pickDay = (y: number, m: number, d: number) => {
    const next = { ...p, y, m, d };
    setP(next);
    setView({ y, m });
    if (!withTime) save(formatDateValue(next, false));
  };
  const keys = (e: ReactKeyboardEvent) => {
    if (e.target !== e.currentTarget) return;
    const step = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -7, ArrowDown: 7 }[e.key];
    if (step) {
      e.preventDefault();
      const n = new Date(Date.UTC(p.y, p.m - 1, p.d + step));
      const q = { ...p, y: n.getUTCFullYear(), m: n.getUTCMonth() + 1, d: n.getUTCDate() };
      if (dayOk(q.y, q.m, q.d)) { setP(q); setView({ y: q.y, m: q.m }); }
    } else if (e.key === "Enter" && okay) { e.preventDefault(); save(out); }
  };
  const hour12 = p.h % 12 === 0 ? 12 : p.h % 12;
  return (
    <Panel el={el} whole className={`pl-np-date ${withTime ? "has-time" : ""}`} label={fieldLabel(el) || t("Date")} onKeyDown={keys}>
      <div className="pl-np-date-in">
        <div className="pl-np-cal">
          <div className="pl-np-calhead">
            <button type="button" onClick={() => (months ? setView((v) => ({ ...v, y: v.y - 1 })) : move(-1))} aria-label={t(months ? "Previous year" : "Previous month")}>{LEFT}</button>
            <button type="button" className="pl-np-month" aria-expanded={months} onClick={() => setMonths((v) => !v)}>
              {months ? view.y : fmt({ month: "long", year: "numeric" }).format(utc(view.y, view.m))}
            </button>
            <button type="button" onClick={() => (months ? setView((v) => ({ ...v, y: v.y + 1 })) : move(1))} aria-label={t(months ? "Next year" : "Next month")}>{RIGHT}</button>
          </div>
          {months ? (
            <div className="pl-np-months">
              {Array.from({ length: 12 }, (_, i) => (
                <button key={i} type="button" className={view.y === p.y && i + 1 === p.m ? "is-sel" : ""} onClick={() => { setView((v) => ({ ...v, m: i + 1 })); setMonths(false); }}>
                  {fmt({ month: "short" }).format(utc(2026, i + 1))}
                </button>
              ))}
            </div>
          ) : (
            <div className="pl-np-days" role="grid">
              {Array.from({ length: 7 }, (_, i) => <span key={i} aria-hidden>{fmt({ weekday: "short" }).format(utc(2026, 11, 1 + weekStart + i)).replace(".", "").slice(0, 2)}</span>)}
              {monthGrid(view.y, view.m, weekStart).map((c) => {
                const sel = c.y === p.y && c.m === p.m && c.d === p.d;
                const now = c.y === today.y && c.m === today.m && c.d === today.d;
                return (
                  <button key={`${c.m}-${c.d}`} type="button" disabled={!dayOk(c.y, c.m, c.d)} aria-pressed={sel} aria-label={fmt({ dateStyle: "full" }).format(utc(c.y, c.m, c.d))}
                    className={`${c.out ? "is-out" : ""} ${sel ? "is-sel" : ""} ${now ? "is-today" : ""}`} onClick={() => pickDay(c.y, c.m, c.d)}>{c.d}</button>
                );
              })}
            </div>
          )}
        </div>
        {withTime && (
          <div className="pl-np-time" role="group" aria-label={t("Time")}>
            {h12
              ? <Wheel label={t("Hour")} values={HOURS_12} value={hour12 % 12} onChange={(v) => setP((q) => ({ ...q, h: v + (q.h >= 12 ? 12 : 0) }))} />
              : <Wheel label={t("Hour")} values={HOURS_24} value={p.h} onChange={(v) => setP((q) => ({ ...q, h: v }))} />}
            <b aria-hidden>:</b>
            <Wheel label={t("Minute")} values={MINUTES} value={p.min} onChange={(v) => setP((q) => ({ ...q, min: v }))} />
            {h12 && (
              <div className="pl-np-ampm">
                {["AM", "PM"].map((x, i) => <button key={x} type="button" aria-pressed={(p.h >= 12) === !!i} className={(p.h >= 12) === !!i ? "is-sel" : ""} onClick={() => setP((q) => ({ ...q, h: (q.h % 12) + 12 * i }))}>{x}</button>)}
              </div>
            )}
          </div>
        )}
        <div className="pl-np-foot">
          {!el.required && <button type="button" className="pl-np-btn is-quiet" onClick={() => save("")}>{t("Clear")}</button>}
          {dayOk(today.y, today.m, today.d) && <button type="button" className="pl-np-btn is-quiet" onClick={() => { setMonths(false); pickDay(today.y, today.m, today.d); }}>{t("Today")}</button>}
          <i />
          <button type="button" className="pl-np-btn" onClick={close}>{t("Cancel")}</button>
          {withTime && <button type="button" className="pl-np-btn is-main" disabled={!okay} onClick={() => save(out)}>{t("Done")}</button>}
        </div>
      </div>
    </Panel>
  );
}

const two = (n: number) => String(n).padStart(2, "0");
const HOURS_12 = Array.from({ length: 12 }, (_, i) => two(i === 0 ? 12 : i));
const HOURS_24 = Array.from({ length: 24 }, (_, i) => two(i));
const MINUTES = Array.from({ length: 60 }, (_, i) => two(i));
const ROW = 40;

/** A column of numbers to flick through; the one in the middle is picked. */
function Wheel({ values, value, onChange, label }: { values: string[]; value: number; onChange: (i: number) => void; label: string }) {
  const ref = useRef<HTMLDivElement>(null);
  const shown = useRef(-1);
  useLayoutEffect(() => {
    // Only when the value came from outside the wheel, so a flick in progress isn't fought.
    if (ref.current && shown.current !== value) { shown.current = value; ref.current.scrollTop = value * ROW; }
  }, [value]);
  const set = (i: number) => { const n = Math.max(0, Math.min(values.length - 1, i)); if (n !== shown.current) { shown.current = n; onChange(n); } };
  return (
    <div className="pl-np-wheel" ref={ref} role="spinbutton" tabIndex={0} aria-label={label} aria-valuenow={Number(values[value])} aria-valuetext={values[value]}
      onScroll={(e) => set(Math.round(e.currentTarget.scrollTop / ROW))}
      onKeyDown={(e) => {
        const d = e.key === "ArrowDown" ? 1 : e.key === "ArrowUp" ? -1 : 0;
        if (d) { e.preventDefault(); e.currentTarget.scrollTop = Math.max(0, Math.min(values.length - 1, value + d)) * ROW; }
      }}>
      {values.map((v, i) => <span key={v} className={i === value ? "is-sel" : ""} onClick={() => ref.current?.scrollTo({ top: i * ROW, behavior: "smooth" })}>{v}</span>)}
    </div>
  );
}

/* Colour ------------------------------------------------------------------- */

const PRESETS = ["#22c55e", "#14b8a6", "#38bdf8", "#60a5fa", "#8b5cf6", "#ec4899", "#ef4444", "#f97316", "#f59e0b", "#eab308", "#ffffff", "#9ca3af", "#4b5563", "#0b0d10"];

function ColorMenu({ el }: { el: HTMLInputElement }) {
  const t = useT();
  const [first] = useState(el.value);
  const [hsv, setHsv] = useState<Hsv>(() => hexToHsv(el.value));
  const [text, setText] = useState(el.value);
  const hex = hsvToHex(hsv);
  const last = useRef(hex);
  useEffect(() => { last.current = hex; });
  const cancel = () => { if (last.current !== first) writeInput(el, first); setMenu(null); };
  const done = () => { writeInput(el, last.current); setMenu(null); };
  useBackCloses(cancel);
  const set = (c: Hsv) => { setHsv(c); const h = hsvToHex(c); last.current = h; setText(h); writeInput(el, h, false); };
  const drag = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.type === "pointerdown") e.currentTarget.setPointerCapture(e.pointerId);
    else if (!e.currentTarget.hasPointerCapture(e.pointerId)) return;
    const r = e.currentTarget.getBoundingClientRect();
    const f = (v: number) => Math.max(0, Math.min(1, v));
    set({ h: hsv.h, s: f((e.clientX - r.left) / r.width), v: 1 - f((e.clientY - r.top) / r.height) });
  };
  return (
    <Panel el={el.closest<HTMLElement>("label, .pl-tvc-colorpick") ?? el} whole className="pl-np-color" label={fieldLabel(el) || t("Colour")} onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); done(); } }}>
      <div className="pl-np-color-in">
        <div className="pl-np-sv" style={{ backgroundColor: `hsl(${hsv.h} 100% 50%)` }} onPointerDown={drag} onPointerMove={drag}>
          <i style={{ left: `${hsv.s * 100}%`, top: `${(1 - hsv.v) * 100}%`, background: hex }} />
        </div>
        <input className="pl-np-hue" type="range" min={0} max={359} value={Math.round(hsv.h)} aria-label={t("Hue")} onChange={(e) => set({ ...hsv, h: Number(e.target.value) })} />
        <div className="pl-np-presets">
          {PRESETS.map((c) => <button key={c} type="button" aria-label={c} className={c === hex ? "is-sel" : ""} style={{ background: c }} onClick={() => set(hexToHsv(c))} />)}
        </div>
        <div className="pl-np-foot">
          <span className="pl-np-swatch" style={{ background: hex }} aria-hidden />
          <input className="pl-np-hex" type="text" value={text} maxLength={7} spellCheck={false} autoComplete="off" aria-label={t("Colour code")}
            onChange={(e) => { setText(e.target.value); const c = cleanHex(e.target.value); if (c && e.target.value.replace("#", "").length === 6) set(hexToHsv(c)); }} />
          <i />
          <button type="button" className="pl-np-btn" onClick={cancel}>{t("Cancel")}</button>
          <button type="button" className="pl-np-btn is-main" onClick={done}>{t("Done")}</button>
        </div>
      </div>
    </Panel>
  );
}

/* Messages ----------------------------------------------------------------- */

function InvalidNote({ el, text }: { el: HTMLElement; text: string }) {
  useEffect(() => { const id = setTimeout(() => setMenu(null), 5000); return () => clearTimeout(id); }, []);
  return <Panel el={el} className="pl-np-note" label={text} modal={false}><p role="alert"><b aria-hidden>!</b>{text}</p></Panel>;
}

function Dialog({ req }: { req: DialogRequest }) {
  const t = useT();
  const [value, setValue] = useState(req.value ?? "");
  const box = useRef<HTMLFormElement>(null);
  const field = useRef<HTMLInputElement>(null);
  const opened = useRef(0);
  const cancel = () => req.done(req.kind === "tell" ? "" : null);
  useBackCloses(cancel);
  useEffect(() => {
    opened.current = performance.now();
    const from = document.activeElement;
    if (field.current) { field.current.focus(); field.current.select(); }
    // Keys start on the safe answer when something would be lost or sent.
    else box.current?.querySelector<HTMLElement>(req.danger ? ".is-cancel" : ".is-ok")?.focus({ preventScroll: true });
    return () => { if (from instanceof HTMLElement && from !== document.body && from.isConnected) from.focus({ preventScroll: true }); };
  }, [req]);
  // A double tap on the button that opened this must not answer it.
  const settled = () => performance.now() - opened.current > 350;
  const [title, ...rest] = req.message.split("\n");
  const body = rest.join("\n").trim();
  const trap = (e: ReactKeyboardEvent) => {
    if (e.key === "Escape") { e.preventDefault(); cancel(); return; }
    if (e.key !== "Tab") return;
    const all = [...(box.current?.querySelectorAll<HTMLElement>("input, button") ?? [])];
    const i = all.indexOf(document.activeElement as HTMLElement);
    e.preventDefault();
    all[(i + (e.shiftKey ? -1 : 1) + all.length) % all.length]?.focus();
  };
  return (
    <div className="pl-np-shade" onClick={(e) => { if (e.target === e.currentTarget && settled()) cancel(); }}>
      <form ref={box} className={`pl-np-dialog ${req.danger ? "is-danger" : ""}`} role={req.kind === "text" ? "dialog" : "alertdialog"} aria-modal aria-label={title} onKeyDown={trap}
        onSubmit={(e) => { e.preventDefault(); if (settled()) req.done(req.kind === "text" ? value : ""); }}>
        <p className={body ? "is-title" : ""}>{title}</p>
        {body && <p className="pl-np-body">{body}</p>}
        {req.kind === "text" && <input ref={field} type="text" value={value} maxLength={req.max} onChange={(e) => setValue(e.target.value)} aria-label={title} autoComplete="off" />}
        <div className="pl-np-foot">
          <i />
          {req.kind !== "tell" && <button type="button" className="pl-np-btn is-cancel" onClick={() => { if (settled()) cancel(); }}>{t("Cancel")}</button>}
          <button type="submit" className={`pl-np-btn is-ok ${req.danger ? "is-danger" : "is-main"}`}>{t(req.ok)}</button>
        </div>
      </form>
    </div>
  );
}
