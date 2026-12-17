/**
 * Myfxbook Community Outlook client. Needs a Myfxbook account: MYFXBOOK_EMAIL and
 * MYFXBOOK_PASSWORD. The free API allows 100 outlook requests a day, so the cron keeps a
 * snapshot in the database every 30 minutes and pages read that.
 */
import { db } from "./db";
import { parseOutlook, type SentimentRow } from "./sentiment";

const API = "https://www.myfxbook.com/api";

export function myfxbookConfigured(): boolean {
  return Boolean(process.env.MYFXBOOK_EMAIL && process.env.MYFXBOOK_PASSWORD);
}

let session: string | null = null;
let cache: { rows: SentimentRow[]; fetchedAt: string; expires: number } | null = null;

async function call(path: string, params: Record<string, string>) {
  const qs = new URLSearchParams(params).toString();
  const res = await fetch(`${API}/${path}?${qs}`, {
    headers: { "User-Agent": "PipLedger/1.0", Accept: "application/json" },
    signal: AbortSignal.timeout(10_000),
    cache: "no-store",
  });
  if (!res.ok) throw new Error(`Myfxbook ${path} ${res.status}`);
  return res.json();
}

async function login(): Promise<string> {
  const j = (await call("login.json", { email: process.env.MYFXBOOK_EMAIL ?? "", password: process.env.MYFXBOOK_PASSWORD ?? "" })) as {
    error?: boolean;
    message?: string;
    session?: string;
  };
  if (j.error || !j.session) throw new Error(`Myfxbook login failed: ${j.message ?? "no session"}`);
  // Sessions come URL-encoded; store them decoded so URLSearchParams encodes once.
  try {
    return decodeURIComponent(j.session);
  } catch {
    return j.session;
  }
}

const SNAP_KEY = "myfxbook-outlook";
type Snap = { rows: SentimentRow[]; fetchedAt: string };

async function readSnap(): Promise<Snap | null> {
  try {
    const v = (await db.appSetting.findUnique({ where: { key: SNAP_KEY } }))?.value;
    const j = v ? (JSON.parse(v) as Snap) : null;
    return j && Array.isArray(j.rows) && j.rows.length && typeof j.fetchedAt === "string" ? j : null;
  } catch {
    return null;
  }
}

/**
 * The retail positioning to show: the snapshot the cron keeps (refreshed every 30 minutes,
 * well inside Myfxbook's 100 requests a day), a live call if it is missing or old, and the
 * last snapshot (with its time) if Myfxbook is unreachable.
 */
export async function communityOutlook(): Promise<{ rows: SentimentRow[]; fetchedAt: string }> {
  if (cache && cache.expires > Date.now()) return cache;
  const snap = await readSnap();
  if (snap && Date.now() - Date.parse(snap.fetchedAt) < 40 * 60_000) {
    cache = { ...snap, expires: Date.now() + 5 * 60_000 };
    return snap;
  }
  try {
    return await liveOutlook();
  } catch (e) {
    if (snap) return snap;
    throw e;
  }
}

/** For the cron: a fresh snapshot every 30 minutes when Myfxbook is set up. */
export async function refreshOutlook(): Promise<{ configured: boolean; ran?: boolean; rows?: number; at?: string }> {
  if (!myfxbookConfigured()) return { configured: false };
  const snap = await readSnap();
  if (snap && Date.now() - Date.parse(snap.fetchedAt) < 28 * 60_000) return { configured: true, ran: false, at: snap.fetchedAt };
  const r = await liveOutlook();
  return { configured: true, ran: true, rows: r.rows.length, at: r.fetchedAt };
}

async function liveOutlook(): Promise<{ rows: SentimentRow[]; fetchedAt: string }> {
  for (let attempt = 0; attempt < 2; attempt++) {
    if (!session) session = await login();
    try {
      const rows = parseOutlook(await call("get-community-outlook.json", { session }));
      cache = { rows, fetchedAt: new Date().toISOString(), expires: Date.now() + 20 * 60 * 1000 };
      if (rows.length) {
        const value = JSON.stringify({ rows, fetchedAt: cache.fetchedAt });
        await db.appSetting.upsert({ where: { key: SNAP_KEY }, create: { key: SNAP_KEY, value }, update: { value } }).catch(() => {});
      }
      return cache;
    } catch (e) {
      // Sessions are tied to the caller's IP; log in again once if it was rejected.
      session = null;
      if (attempt === 1) throw e;
    }
  }
  throw new Error("Myfxbook outlook unavailable");
}
