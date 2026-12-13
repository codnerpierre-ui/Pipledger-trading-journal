// How the PipLedger chart looks: TradingView's chart settings (Symbol, Status line, Scales and
// lines, Canvas, Events), kept on this device, plus named templates.

export type LineStyleName = "solid" | "dashed" | "dotted";
export type TzChoice = string | null; // null = the time zone in the trader's settings

export interface Look {
  // Symbol
  bodyOn: boolean; upBody: string; downBody: string;
  borderOn: boolean; upBorder: string; downBorder: string;
  wickOn: boolean; upWick: string; downWick: string;
  spacing: number; // bar spacing, px
  tz: TzChoice;
  clock: "24" | "12";
  watermark: boolean;
  // Status line
  slSymbol: boolean; slOhlc: boolean; slChange: boolean; slStudies: boolean; slBg: boolean;
  // Scales and lines
  lastLabel: boolean; lastLine: boolean; lastStyle: LineStyleName;
  scale: "normal" | "log" | "percent";
  crossMode: "normal" | "magnet";
  crossColor: string | null; crossStyle: LineStyleName;
  // Canvas
  bgMode: "theme" | "solid" | "gradient"; bg: string | null; bg2: string | null;
  text: string | null; textSize: number;
  sep: string | null;
  vgrid: boolean; vgridColor: string | null; hgrid: boolean; hgridColor: string | null;
  mTop: number; mBottom: number; right: number;
  theme: "auto" | "dark" | "light";
  // Events
  events: boolean; evHigh: boolean; evMed: boolean; evLow: boolean; closed: boolean;
}

export const DEFAULT_LOOK: Look = {
  bodyOn: true, upBody: "#089981", downBody: "#f23645",
  borderOn: true, upBorder: "#089981", downBorder: "#f23645",
  wickOn: true, upWick: "#089981", downWick: "#f23645",
  spacing: 8, tz: null, clock: "24", watermark: false,
  slSymbol: true, slOhlc: true, slChange: true, slStudies: true, slBg: false,
  lastLabel: true, lastLine: true, lastStyle: "dotted", scale: "normal",
  crossMode: "normal", crossColor: null, crossStyle: "dashed",
  bgMode: "theme", bg: null, bg2: null, text: null, textSize: 11, sep: null,
  vgrid: true, vgridColor: null, hgrid: true, hgridColor: null,
  mTop: 10, mBottom: 8, right: 12, theme: "auto",
  events: true, evHigh: true, evMed: true, evLow: false, closed: true,
};

/** Time zones offered in the settings (null: the one in the trader's settings). */
export const TZ_CHOICES: { id: TzChoice; label: string }[] = [
  { id: null, label: "My settings" },
  { id: "UTC", label: "UTC" },
  { id: "America/New_York", label: "New York" },
  { id: "America/Chicago", label: "Chicago" },
  { id: "America/Santo_Domingo", label: "Santo Domingo" },
  { id: "America/Sao_Paulo", label: "São Paulo" },
  { id: "Europe/London", label: "London" },
  { id: "Europe/Paris", label: "Paris" },
  { id: "Africa/Lagos", label: "Lagos" },
  { id: "Asia/Dubai", label: "Dubai" },
  { id: "Asia/Singapore", label: "Singapore" },
  { id: "Asia/Tokyo", label: "Tokyo" },
  { id: "Australia/Sydney", label: "Sydney" },
];

const HEX = /^#[0-9a-f]{6}$/i;
const isHex = (v: unknown): v is string => typeof v === "string" && HEX.test(v);
const STYLES: LineStyleName[] = ["solid", "dashed", "dotted"];

/** A valid look from storage (also reads the older, smaller format). */
export function cleanLook(raw: unknown): Look {
  const o = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  const out: Look = { ...DEFAULT_LOOK };
  for (const k of ["upBody", "downBody", "upBorder", "downBorder", "upWick", "downWick"] as const) if (isHex(o[k])) out[k] = o[k] as string;
  for (const k of ["bg", "bg2", "text", "sep", "vgridColor", "hgridColor", "crossColor"] as const) out[k] = isHex(o[k]) ? (o[k] as string) : null;
  for (const k of ["bodyOn", "borderOn", "wickOn", "watermark", "slSymbol", "slOhlc", "slChange", "slStudies", "slBg", "lastLabel", "lastLine",
    "vgrid", "hgrid", "events", "evHigh", "evMed", "evLow", "closed"] as const) if (typeof o[k] === "boolean") out[k] = o[k] as boolean;
  const num = (k: "spacing" | "textSize" | "mTop" | "mBottom" | "right", lo: number, hi: number) => {
    if (typeof o[k] === "number" && Number.isFinite(o[k]) && (o[k] as number) >= lo && (o[k] as number) <= hi) out[k] = Math.round(o[k] as number);
  };
  num("spacing", 2, 40); num("textSize", 8, 14); num("mTop", 0, 40); num("mBottom", 0, 40); num("right", 0, 100);
  if (o.tz === null || (typeof o.tz === "string" && TZ_CHOICES.some((z) => z.id === o.tz))) out.tz = (o.tz as TzChoice) ?? null;
  if (o.clock === "12" || o.clock === "24") out.clock = o.clock;
  if (STYLES.includes(o.lastStyle as LineStyleName)) out.lastStyle = o.lastStyle as LineStyleName;
  if (STYLES.includes(o.crossStyle as LineStyleName)) out.crossStyle = o.crossStyle as LineStyleName;
  if (o.scale === "normal" || o.scale === "log" || o.scale === "percent") out.scale = o.scale;
  if (o.crossMode === "normal" || o.crossMode === "magnet") out.crossMode = o.crossMode;
  if (o.theme === "auto" || o.theme === "dark" || o.theme === "light") out.theme = o.theme;
  if (o.bgMode === "theme" || o.bgMode === "solid" || o.bgMode === "gradient") out.bgMode = o.bgMode;
  else out.bgMode = out.bg ? "solid" : "theme"; // older format: a colour meant a solid background
  if (out.bgMode !== "theme" && !out.bg) out.bgMode = "theme";
  if (out.bgMode === "gradient" && !out.bg2) out.bg2 = out.bg;
  if (o.grid === false && o.vgrid === undefined && o.hgrid === undefined) { out.vgrid = false; out.hgrid = false; }
  return out;
}

/** Lightweight Charts' line style number. */
export const lineStyleOf = (s: LineStyleName) => (s === "solid" ? 0 : s === "dotted" ? 1 : 2);

/** Is a colour light (then the scales need dark text)? */
export const isLight = (hex: string) => {
  const n = parseInt(hex.slice(1), 16);
  return 0.299 * ((n >> 16) & 255) + 0.587 * ((n >> 8) & 255) + 0.114 * (n & 255) > 150;
};

/** Named looks the trader saved ("Template" in the settings). */
export interface LookTemplate { name: string; look: Look }
export const MAX_TEMPLATES = 8;
export function cleanTemplates(raw: unknown): LookTemplate[] {
  if (!Array.isArray(raw)) return [];
  const out: LookTemplate[] = [];
  for (const t of raw) {
    const r = (t ?? {}) as Record<string, unknown>;
    const name = typeof r.name === "string" ? r.name.trim().slice(0, 30) : "";
    if (!name || out.some((x) => x.name === name)) continue;
    out.push({ name, look: cleanLook(r.look) });
    if (out.length >= MAX_TEMPLATES) break;
  }
  return out;
}
/** Add or replace a template by name (newest first). */
export const saveTemplate = (list: LookTemplate[], name: string, look: Look): LookTemplate[] =>
  [{ name: name.trim().slice(0, 30), look }, ...list.filter((t) => t.name !== name.trim().slice(0, 30))].slice(0, MAX_TEMPLATES);

/**
 * Undo/redo for drawings: snapshots are taken once the drawings stop changing (a drag makes
 * many small changes but is one step), at most `max` steps back.
 */
export interface History<T> { past: T[]; future: T[] }
export const pushHistory = <T,>(h: History<T>, prev: T, max = 50): History<T> => ({ past: [...h.past, prev].slice(-max), future: [] });
export function undoHistory<T>(h: History<T>, current: T): { h: History<T>; value: T } | null {
  if (!h.past.length) return null;
  return { h: { past: h.past.slice(0, -1), future: [current, ...h.future] }, value: h.past[h.past.length - 1] };
}
export function redoHistory<T>(h: History<T>, current: T): { h: History<T>; value: T } | null {
  if (!h.future.length) return null;
  return { h: { past: [...h.past, current], future: h.future.slice(1) }, value: h.future[0] };
}
