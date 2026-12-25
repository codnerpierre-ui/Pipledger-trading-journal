/**
 * PipLedger's own pop-ups in place of the browser's: questions (confirm), messages (alert) and
 * text entry (prompt), plus the date and colour maths for the pickers. The drawing is done by
 * <NativePopups> in the root layout; see src/components/native-popups.tsx.
 */

export interface DialogRequest {
  id: number;
  kind: "confirm" | "tell" | "text";
  /** Already translated. A first line followed by others is shown as a title. */
  message: string;
  /** English label of the main button. */
  ok: string;
  danger?: boolean;
  value?: string;
  max?: number;
  done: (answer: string | null) => void;
}

let queue: DialogRequest[] = [];
let nextId = 1;
let ready = false;
const listeners = new Set<() => void>();
const changed = () => listeners.forEach((l) => l());

export const subscribeDialogs = (l: () => void) => { listeners.add(l); return () => { listeners.delete(l); }; };
export const currentDialog = () => queue[0] ?? null;
export const setDialogsReady = (on: boolean) => { ready = on; };

function ask(req: Omit<DialogRequest, "id" | "done">): Promise<string | null> {
  return new Promise((resolve) => {
    const id = nextId++;
    const done = (answer: string | null) => {
      if (!queue.some((q) => q.id === id)) return; // answered already
      queue = queue.filter((q) => q.id !== id);
      changed();
      resolve(answer);
    };
    queue = [...queue, { ...req, id, done }];
    changed();
  });
}

/** Ask yes or no. `message` is already translated; `ok` is the English label of the yes button. */
export async function askConfirm(message: string, opts: { ok?: string; danger?: boolean } = {}): Promise<boolean> {
  if (!ready) return window.confirm(message);
  return (await ask({ kind: "confirm", message, ok: opts.ok ?? "OK", danger: opts.danger })) != null;
}

/** Show a message with an OK button. */
export async function tell(message: string): Promise<void> {
  if (!ready) { window.alert(message); return; }
  await ask({ kind: "tell", message, ok: "OK" });
}

/** Ask for a line of text; null when cancelled. */
export async function askText(message: string, value = "", max = 120): Promise<string | null> {
  if (!ready) return window.prompt(message, value);
  return ask({ kind: "text", message, ok: "Save", value, max });
}

/* Dates ------------------------------------------------------------------- */

export interface DateParts { y: number; m: number; d: number; h: number; min: number }

const pad = (n: number, len = 2) => String(n).padStart(len, "0");

/** "2026-12-24" or "2026-12-24T16:43" → its parts (month 1–12). */
export function parseDateValue(v: string): DateParts | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})(?:T(\d{2}):(\d{2}))?/.exec(v);
  if (!m) return null;
  const p = { y: +m[1], m: +m[2], d: +m[3], h: +(m[4] ?? 0), min: +(m[5] ?? 0) };
  return p.m >= 1 && p.m <= 12 && p.d >= 1 && p.d <= daysInMonth(p.y, p.m) && p.h < 24 && p.min < 60 ? p : null;
}
export const formatDateValue = (p: DateParts, withTime: boolean) =>
  `${pad(p.y, 4)}-${pad(p.m)}-${pad(p.d)}${withTime ? `T${pad(p.h)}:${pad(p.min)}` : ""}`;
export const daysInMonth = (y: number, m: number) => new Date(Date.UTC(y, m, 0)).getUTCDate();

/** Move by whole months, keeping the day when the new month has it (31 Jan + 1 → 28 or 29 Feb). */
export function addMonths(p: DateParts, n: number): DateParts {
  const t = p.y * 12 + (p.m - 1) + n;
  const y = Math.floor(t / 12);
  const m = t - y * 12 + 1;
  return { ...p, y, m, d: Math.min(p.d, daysInMonth(y, m)) };
}

/** Six weeks of days covering a month, from `weekStart` (0 = Sunday). */
export function monthGrid(y: number, m: number, weekStart: number): { y: number; m: number; d: number; out: boolean }[] {
  const lead = (new Date(Date.UTC(y, m - 1, 1)).getUTCDay() - weekStart + 7) % 7;
  return Array.from({ length: 42 }, (_, i) => {
    const t = new Date(Date.UTC(y, m - 1, 1 - lead + i));
    const mm = t.getUTCMonth() + 1;
    return { y: t.getUTCFullYear(), m: mm, d: t.getUTCDate(), out: mm !== m };
  });
}

/* Colours ----------------------------------------------------------------- */

export interface Hsv { h: number; s: number; v: number }

export function hexToHsv(hex: string): Hsv {
  const m = /^#?([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(hex);
  if (!m) return { h: 0, s: 0, v: 0 };
  const [r, g, b] = m.slice(1).map((x) => parseInt(x, 16) / 255);
  const max = Math.max(r, g, b);
  const d = max - Math.min(r, g, b);
  const h = d === 0 ? 0 : max === r ? ((g - b) / d + 6) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return { h: h * 60, s: max === 0 ? 0 : d / max, v: max };
}
export function hsvToHex({ h, s, v }: Hsv): string {
  const f = (n: number) => {
    const k = (n + h / 60) % 6;
    return Math.round((v - v * s * Math.max(0, Math.min(k, 4 - k, 1))) * 255).toString(16).padStart(2, "0");
  };
  return `#${f(5)}${f(3)}${f(1)}`;
}
/** "#abc", "abc" or "#aabbcc" as typed → "#aabbcc", or null. */
export function cleanHex(s: string): string | null {
  const t = s.trim().replace(/^#/, "").toLowerCase();
  if (/^[0-9a-f]{3}$/.test(t)) return `#${[...t].map((c) => c + c).join("")}`;
  return /^[0-9a-f]{6}$/.test(t) ? `#${t}` : null;
}

/* Placement --------------------------------------------------------------- */

export interface Box { top: number; left: number; width: number; height: number }

/**
 * Where a panel goes: under its field, above it when there's more room there, always on screen.
 * `whole` panels (calendar, colours) are never cut short: with no room either side they go over the field.
 */
export function placePanel(anchor: Box, panel: { width: number; height: number }, view: { width: number; height: number; top?: number }, whole = false, gap = 6, edge = 8) {
  const vt = view.top ?? 0;
  const below = vt + view.height - edge - (anchor.top + anchor.height + gap);
  const above = anchor.top - gap - edge - vt;
  if (whole && panel.height > below && panel.height > above) {
    const maxHeight = view.height - edge * 2;
    return { top: vt + Math.max(edge, (view.height - panel.height) / 2), left: Math.max(edge, (view.width - panel.width) / 2), maxHeight };
  }
  const under = panel.height <= below || below >= above;
  const maxHeight = Math.max(120, Math.min(view.height - edge * 2, under ? below : above));
  const h = Math.min(panel.height, maxHeight);
  const top = under ? anchor.top + anchor.height + gap : anchor.top - gap - h;
  return {
    top: Math.max(vt + edge, Math.min(top, vt + view.height - edge - h)),
    left: Math.max(edge, Math.min(anchor.left, view.width - edge - panel.width)),
    maxHeight,
  };
}
