// Trade screenshots: limits, captions and checks shared by the browser and the server.

/** Most screenshots in each part of a trade (opening and closing), so 12 per trade. */
export const MAX_SCREENSHOTS = 6;
/** Largest upload the server accepts (Vercel functions cap request bodies at 4.5 MB). */
export const MAX_UPLOAD_BYTES = 4 * 1024 * 1024;
/** Longest side after the browser shrinks an image. 1920 keeps chart candles sharp. */
export const MAX_DIMENSION = 1920;
/**
 * Screenshots a single user can keep in total while images are stored in the
 * database, so one account can't fill it. With object storage there is no limit.
 */
export const MAX_SCREENSHOTS_PER_USER = 600;

export const CAPTIONS = [
  { value: "before", label: "Before entry" },
  { value: "entry", label: "Entry" },
  { value: "exit", label: "Exit" },
  { value: "after", label: "After exit" },
  { value: "htf", label: "Higher timeframe" },
  { value: "other", label: "Other" },
] as const;

export type Caption = (typeof CAPTIONS)[number]["value"];

export function captionLabel(value: string | null | undefined): string {
  return CAPTIONS.find((c) => c.value === value)?.label ?? "Screenshot";
}

export function isCaption(value: unknown): value is Caption {
  return typeof value === "string" && CAPTIONS.some((c) => c.value === value);
}

/** Screenshots are kept in two parts: when the position was opened and when it was closed. */
export const STAGES = [
  { value: "open", label: "Opening the position", hint: "Setup before entry, the entry, higher timeframe" },
  { value: "close", label: "Closing the position", hint: "The exit and how price moved after" },
] as const;
export type Stage = (typeof STAGES)[number]["value"];
export const isStage = (v: unknown): v is Stage => v === "open" || v === "close";

/** Labels offered in each part. */
export const STAGE_CAPTIONS: Record<Stage, Caption[]> = {
  open: ["before", "entry", "htf", "other"],
  close: ["exit", "after", "htf", "other"],
};

/** Which part a screenshot belongs to; older ones without a part go by their label. */
export function stageOf(s: { stage?: string | null; caption?: string | null }): Stage {
  if (isStage(s.stage)) return s.stage;
  return s.caption === "after" || s.caption === "exit" ? "close" : "open";
}

export interface ImageInfo {
  mime: "image/png" | "image/jpeg" | "image/webp";
  width: number | null;
  height: number | null;
}

/**
 * Identify an image from its first bytes (never trust the file name or the
 * browser's type) and read its size. Returns null for anything that isn't a
 * PNG, JPEG or WebP.
 */
export function imageInfo(b: Uint8Array): ImageInfo | null {
  const u16be = (i: number) => (b[i] << 8) | b[i + 1];
  const u16le = (i: number) => b[i] | (b[i + 1] << 8);
  const u24le = (i: number) => b[i] | (b[i + 1] << 8) | (b[i + 2] << 16);
  const u32be = (i: number) => ((b[i] << 24) >>> 0) + (b[i + 1] << 16) + (b[i + 2] << 8) + b[i + 3];
  const ascii = (i: number, n: number) => String.fromCharCode(...b.subarray(i, i + n));

  // PNG: 89 50 4E 47 0D 0A 1A 0A, then the IHDR chunk with width and height.
  if (b.length >= 24 && b[0] === 0x89 && ascii(1, 3) === "PNG" && b[4] === 0x0d && b[5] === 0x0a && b[6] === 0x1a && b[7] === 0x0a) {
    const ok = ascii(12, 4) === "IHDR";
    return { mime: "image/png", width: ok ? u32be(16) : null, height: ok ? u32be(20) : null };
  }

  // JPEG: FF D8 FF, size is in the first start-of-frame (SOFn) segment.
  if (b.length >= 4 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) {
    let i = 2;
    while (i + 9 < b.length) {
      if (b[i] !== 0xff) { i++; continue; }
      const marker = b[i + 1];
      if (marker === 0xff) { i++; continue; }
      if (marker === 0xd8 || marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) { i += 2; continue; }
      const isSof = marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc;
      if (isSof) return { mime: "image/jpeg", width: u16be(i + 7), height: u16be(i + 5) };
      if (marker === 0xd9 || marker === 0xda) break; // end of image / start of scan
      i += 2 + u16be(i + 2);
    }
    return { mime: "image/jpeg", width: null, height: null };
  }

  // WebP: "RIFF" <size> "WEBP" then a VP8 / VP8L / VP8X chunk.
  if (b.length >= 16 && ascii(0, 4) === "RIFF" && ascii(8, 4) === "WEBP") {
    const chunk = ascii(12, 4);
    if (chunk === "VP8X" && b.length >= 30) return { mime: "image/webp", width: u24le(24) + 1, height: u24le(27) + 1 };
    if (chunk === "VP8L" && b.length >= 25 && b[20] === 0x2f) {
      const bits = b[21] | (b[22] << 8) | (b[23] << 16) | (b[24] << 24);
      return { mime: "image/webp", width: (bits & 0x3fff) + 1, height: ((bits >>> 14) & 0x3fff) + 1 };
    }
    if (chunk === "VP8 " && b.length >= 30 && b[23] === 0x9d && b[24] === 0x01 && b[25] === 0x2a) {
      return { mime: "image/webp", width: u16le(26) & 0x3fff, height: u16le(28) & 0x3fff };
    }
    return { mime: "image/webp", width: null, height: null };
  }

  return null;
}

export interface ScreenshotRef {
  id: string;
  caption: Caption | null;
  stage: Stage;
}

const ID_RE = /^[a-z0-9]{10,40}$/i;

/**
 * Read the "screenshots" field the trade form sends: a JSON list of
 * { id, caption, stage } in display order. Bad entries are dropped, duplicates
 * removed, and each part (opening, closing) is capped at MAX_SCREENSHOTS.
 */
export function parseScreenshotRefs(raw: unknown): ScreenshotRef[] {
  if (typeof raw !== "string" || !raw) return [];
  let list: unknown;
  try { list = JSON.parse(raw); } catch { return []; }
  if (!Array.isArray(list)) return [];
  const seen = new Set<string>();
  const out: ScreenshotRef[] = [];
  const count: Record<Stage, number> = { open: 0, close: 0 };
  for (const item of list) {
    if (!item || typeof item !== "object") continue;
    const { id, caption, stage } = item as Record<string, unknown>;
    if (typeof id !== "string" || !ID_RE.test(id) || seen.has(id)) continue;
    const cap = isCaption(caption) ? caption : null;
    const st = stageOf({ stage: typeof stage === "string" ? stage : null, caption: cap });
    if (count[st] >= MAX_SCREENSHOTS) continue;
    seen.add(id);
    count[st]++;
    out.push({ id, caption: cap, stage: st });
  }
  return out;
}
