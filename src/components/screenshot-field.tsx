"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useT, T } from "./prefs";
import { CAPTIONS, MAX_DIMENSION, MAX_SCREENSHOTS, MAX_UPLOAD_BYTES, captionLabel, type Caption } from "@/lib/screenshots";

/** A screenshot in the trade form: already saved, uploading, or failed. */
export interface Shot {
  key: string;
  id?: string;
  caption: Caption | null;
  src: string; // object URL while uploading, then the image URL
  status: "uploading" | "done" | "error";
  error?: string;
  width?: number | null;
  height?: number | null;
}

export const shotUrl = (id: string) => `/api/screenshots/${id}`;

let seq = 0;
const nextKey = () => `s${Date.now().toString(36)}${(seq++).toString(36)}`;

/** Decode any image the browser can show (incl. iPad HEIC photos) and re-encode it smaller. */
async function compress(file: File): Promise<Blob> {
  const url = URL.createObjectURL(file);
  try {
    const img = new Image();
    img.src = url;
    await img.decode();
    const scale = Math.min(1, MAX_DIMENSION / Math.max(img.naturalWidth, img.naturalHeight));
    const w = Math.max(1, Math.round(img.naturalWidth * scale));
    const h = Math.max(1, Math.round(img.naturalHeight * scale));
    const canvas = document.createElement("canvas");
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("no canvas");
    ctx.drawImage(img, 0, 0, w, h);
    const encode = (type: string, q: number) => new Promise<Blob | null>((r) => canvas.toBlob(r, type, q));
    const webp = await encode("image/webp", 0.82);
    if (webp && webp.type === "image/webp") return webp;
    const jpeg = await encode("image/jpeg", 0.85);
    if (jpeg) return jpeg;
    throw new Error("encode failed");
  } finally {
    URL.revokeObjectURL(url);
  }
}

async function upload(file: File): Promise<{ id: string; width: number | null; height: number | null }> {
  let blob: Blob = file;
  try {
    blob = await compress(file);
  } catch {
    // Couldn't decode in the browser: send the original and let the server check it.
  }
  if (blob.size > MAX_UPLOAD_BYTES) throw new Error("Image is too large (max 4 MB).");
  const body = new FormData();
  body.append("file", blob, "screenshot");
  const res = await fetch("/api/screenshots", { method: "POST", body });
  const json = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(json.error ?? "Upload failed. Try again.");
  return json;
}

/**
 * Screenshot picker for the trade form. The list lives in the parent so it
 * survives the form re-rendering after a validation error.
 */
export function ScreenshotField({ shots, setShots }: {
  shots: Shot[];
  setShots: React.Dispatch<React.SetStateAction<Shot[]>>;
}) {
  const __t = useT();
  const inputRef = useRef<HTMLInputElement>(null);
  const t = useT();
  const [notice, setNotice] = useState<string | null>(null);
  const [open, setOpen] = useState<number | null>(null);
  const [dragging, setDragging] = useState(false);
  const room = MAX_SCREENSHOTS - shots.length;

  const addFiles = useCallback((files: File[]) => {
    const images = files.filter((f) => f.type.startsWith("image/") || f.type === "");
    if (images.length === 0) return;
    const take = images.slice(0, Math.max(0, MAX_SCREENSHOTS - shots.length));
    setNotice(images.length > take.length ? `Up to ${MAX_SCREENSHOTS} screenshots per trade.` : null);
    if (take.length === 0) return;
    const added: Shot[] = take.map((file) => ({ key: nextKey(), caption: null, src: URL.createObjectURL(file), status: "uploading" }));
    // A first screenshot is usually the setup before entry.
    if (shots.length === 0) added[0].caption = "before";
    setShots((cur) => [...cur, ...added]);
    added.forEach((shot, i) => {
      upload(take[i]).then(
        (r) => setShots((cur) => cur.map((x) => (x.key === shot.key ? { ...x, id: r.id, width: r.width, height: r.height, status: "done" } : x))),
        (e: Error) => setShots((cur) => cur.map((x) => (x.key === shot.key ? { ...x, status: "error", error: e.message } : x))),
      );
    });
  }, [shots.length, setShots]);

  // Paste an image from the clipboard anywhere on the page (text pastes are left alone).
  useEffect(() => {
    function onPaste(e: ClipboardEvent) {
      const files = Array.from(e.clipboardData?.files ?? []).filter((f) => f.type.startsWith("image/"));
      if (files.length === 0) return;
      e.preventDefault();
      addFiles(files);
    }
    document.addEventListener("paste", onPaste);
    return () => document.removeEventListener("paste", onPaste);
  }, [addFiles]);

  function remove(key: string) {
    setShots((s) => {
      const gone = s.find((x) => x.key === key);
      if (gone?.src.startsWith("blob:")) URL.revokeObjectURL(gone.src);
      return s.filter((x) => x.key !== key);
    });
    setNotice(null);
  }

  function move(key: string, by: -1 | 1) {
    setShots((s) => {
      const i = s.findIndex((x) => x.key === key);
      const j = i + by;
      if (i < 0 || j < 0 || j >= s.length) return s;
      const next = [...s];
      [next[i], next[j]] = [next[j], next[i]];
      return next;
    });
  }

  const setCaption = (key: string, caption: Caption | null) =>
    setShots((s) => s.map((x) => (x.key === key ? { ...x, caption } : x)));

  const viewable = shots.filter((s) => s.status !== "error");

  return (
    <section className="flex flex-col gap-3">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 className="text-sm font-medium">{t("Screenshots")}</h2>
        <span className="text-xs text-zinc-500">{shots.length}/{MAX_SCREENSHOTS} <T>{"· Chart before entry, at entry and after exit"}</T></span>
      </div>

      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
        {shots.map((s, i) => (
          <figure key={s.key} className="group relative flex flex-col overflow-hidden rounded-lg border border-zinc-200 bg-zinc-50 dark:border-zinc-800 dark:bg-zinc-900">
            <button
              type="button"
              onClick={() => s.status !== "error" && setOpen(viewable.indexOf(s))}
              className="relative block aspect-[16/10] w-full overflow-hidden bg-zinc-200 dark:bg-zinc-800"
              aria-label={__t("View screenshot")}
            >
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={s.src} alt={captionLabel(s.caption)} className={`h-full w-full object-cover transition ${s.status === "uploading" ? "opacity-50 blur-[1px]" : "group-hover:scale-[1.02]"}`} />
              {s.status === "uploading" && (
                <span className="absolute inset-0 flex items-center justify-center">
                  <span className="h-6 w-6 animate-spin rounded-full border-2 border-white/40 border-t-white" />
                </span>
              )}
              {s.status === "error" && (
                <span className="absolute inset-0 flex items-center justify-center bg-red-950/70 p-2 text-center text-xs text-red-100">{<T>{s.error}</T>}</span>
              )}
            </button>
            <button
              type="button"
              onClick={() => remove(s.key)}
              aria-label={__t("Remove screenshot")}
              className="absolute right-1.5 top-1.5 flex h-7 w-7 items-center justify-center rounded-full bg-black/60 text-sm text-white backdrop-blur hover:bg-red-600"
            >
              ×
            </button>
            <figcaption className="flex items-center gap-1 p-1.5">
              <select
                value={s.caption ?? ""}
                onChange={(e) => setCaption(s.key, (e.target.value || null) as Caption | null)}
                aria-label={__t("Screenshot label")}
                className="min-w-0 flex-1 rounded border border-zinc-300 bg-white px-1.5 py-1 text-xs dark:border-zinc-700 dark:bg-zinc-950"
              >
                <option value="">{t("No label")}</option>
                {CAPTIONS.map((c) => <option key={c.value} value={c.value}>{t(c.label)}</option>)}
              </select>
              {shots.length > 1 && (
                <>
                  <button type="button" onClick={() => move(s.key, -1)} disabled={i === 0} aria-label={__t("Move left")} className="hidden rounded px-1.5 sm:inline-block py-1 text-xs text-zinc-500 hover:bg-zinc-200 disabled:opacity-30 dark:hover:bg-zinc-800">◀</button>
                  <button type="button" onClick={() => move(s.key, 1)} disabled={i === shots.length - 1} aria-label={__t("Move right")} className="hidden rounded px-1.5 sm:inline-block py-1 text-xs text-zinc-500 hover:bg-zinc-200 disabled:opacity-30 dark:hover:bg-zinc-800">▶</button>
                </>
              )}
            </figcaption>
          </figure>
        ))}

        {room > 0 && (
          <button
            type="button"
            onClick={() => inputRef.current?.click()}
            onDragOver={(e) => { e.preventDefault(); setDragging(true); }}
            onDragLeave={() => setDragging(false)}
            onDrop={(e) => { e.preventDefault(); setDragging(false); addFiles(Array.from(e.dataTransfer.files)); }}
            className={`flex aspect-[16/10] flex-col items-center justify-center gap-1 rounded-lg border-2 border-dashed p-3 text-center text-zinc-500 transition hover:border-emerald-500 hover:text-emerald-700 dark:hover:text-emerald-400 ${dragging ? "border-emerald-500 bg-emerald-50 dark:bg-emerald-950/40" : "border-zinc-300 dark:border-zinc-700"} ${shots.length === 0 ? "col-span-2 sm:col-span-3 aspect-auto py-8" : ""}`}
          >
            <svg viewBox="0 0 24 24" className="h-7 w-7" fill="none" stroke="currentColor" strokeWidth="1.6" aria-hidden>
              <rect x="3" y="5" width="18" height="14" rx="2" />
              <path d="m3 16 5-5 4 4 3-3 6 6" />
              <circle cx="16" cy="9" r="1.5" />
            </svg>
            <span className="text-sm font-medium">{t("Add screenshot")}</span>
            <span className="text-xs"><T>{"Photos, files or paste ·"}</T>{" "}{room} <T>{"left"}</T></span>
          </button>
        )}
      </div>

      <input
        ref={inputRef}
        type="file"
        accept="image/*"
        multiple
        className="hidden"
        onChange={(e) => { addFiles(Array.from(e.target.files ?? [])); e.target.value = ""; }}
      />
      {notice && <p className="text-xs text-amber-700 dark:text-amber-400">{notice}</p>}

      {open != null && viewable[open] && (
        <Lightbox shots={viewable} index={open} onIndex={setOpen} onClose={() => setOpen(null)} />
      )}
    </section>
  );
}

/** Full-screen viewer with previous/next, arrow keys and swipe. */
export function Lightbox({ shots, index, onIndex, onClose }: {
  shots: { src: string; caption: string | null }[];
  index: number;
  onIndex: (i: number) => void;
  onClose: () => void;
}) {
  const __t = useT();
  const touchX = useRef<number | null>(null);
  const n = shots.length;
  const go = useCallback((by: number) => onIndex((index + by + n) % n), [index, n, onIndex]);

  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if (e.key === "Escape") onClose();
      else if (e.key === "ArrowLeft") go(-1);
      else if (e.key === "ArrowRight") go(1);
    }
    document.addEventListener("keydown", onKey);
    const overflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => { document.removeEventListener("keydown", onKey); document.body.style.overflow = overflow; };
  }, [go, onClose]);

  const shot = shots[index];
  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={__t("Screenshot viewer")}
      className="fixed inset-0 z-50 flex flex-col bg-black/90 backdrop-blur-sm"
      onClick={onClose}
      onTouchStart={(e) => { touchX.current = e.touches[0].clientX; }}
      onTouchEnd={(e) => {
        if (touchX.current == null) return;
        const dx = e.changedTouches[0].clientX - touchX.current;
        touchX.current = null;
        if (Math.abs(dx) > 50) go(dx < 0 ? 1 : -1);
      }}
    >
      <div className="flex items-center justify-between px-4 py-3 text-sm text-zinc-200">
        <span>{captionLabel(shot.caption)} · {index + 1} / {n}</span>
        <div className="flex items-center gap-2">
          <a href={shot.src} target="_blank" rel="noreferrer" onClick={(e) => e.stopPropagation()} className="rounded px-2 py-1 text-zinc-300 hover:bg-white/10"><T>{"Open full size"}</T></a>
          <button type="button" onClick={onClose} aria-label={__t("Close")} className="flex h-9 w-9 items-center justify-center rounded-full text-xl hover:bg-white/10">×</button>
        </div>
      </div>
      <div className="relative flex min-h-0 flex-1 items-center justify-center px-2 pb-4 sm:px-14">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={shot.src} alt={captionLabel(shot.caption)} onClick={(e) => e.stopPropagation()} className="max-h-full max-w-full rounded-md object-contain shadow-2xl" />
        {n > 1 && (
          <>
            <button type="button" aria-label={__t("Previous")} onClick={(e) => { e.stopPropagation(); go(-1); }} className="absolute left-2 top-1/2 hidden h-11 w-11 -translate-y-1/2 items-center justify-center rounded-full bg-white/10 text-xl text-white hover:bg-white/20 sm:flex">‹</button>
            <button type="button" aria-label={__t("Next")} onClick={(e) => { e.stopPropagation(); go(1); }} className="absolute right-2 top-1/2 hidden h-11 w-11 -translate-y-1/2 items-center justify-center rounded-full bg-white/10 text-xl text-white hover:bg-white/20 sm:flex">›</button>
          </>
        )}
      </div>
    </div>
  );
}

/** Up to `max` thumbnails (plus a "+N" chip) that open the viewer, for a saved trade's screenshots. */
export function ScreenshotStrip({ shots, max = 3 }: { shots: { id: string; caption: string | null }[]; max?: number }) {
  const __t = useT();
  const [open, setOpen] = useState<number | null>(null);
  const items = shots.map((s) => ({ src: shotUrl(s.id), caption: s.caption }));
  if (items.length === 0) return null;
  const extra = items.length - max;
  return (
    <>
      <div className="flex items-center gap-1">
        {items.slice(0, max).map((s, i) => (
          <button key={s.src} type="button" onClick={() => setOpen(i)} title={captionLabel(s.caption)} aria-label={__t(`View ${captionLabel(s.caption)}`)} className="h-9 w-14 shrink-0 overflow-hidden rounded border border-zinc-200 bg-zinc-100 transition hover:ring-2 hover:ring-emerald-500 dark:border-zinc-700 dark:bg-zinc-800">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={s.src} alt="" loading="lazy" className="h-full w-full object-cover" />
          </button>
        ))}
        {extra > 0 && (
          <button type="button" onClick={() => setOpen(max)} className="h-9 rounded bg-zinc-100 px-2 text-xs text-zinc-600 hover:bg-zinc-200 dark:bg-zinc-800 dark:text-zinc-300">+{extra}</button>
        )}
      </div>
      {open != null && <Lightbox shots={items} index={open} onIndex={setOpen} onClose={() => setOpen(null)} />}
    </>
  );
}
