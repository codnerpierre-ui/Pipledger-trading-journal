/**
 * Myfxbook Community Outlook client. Needs a Myfxbook account: MYFXBOOK_EMAIL and
 * MYFXBOOK_PASSWORD. The free API allows 100 outlook requests a day, so results are
 * cached in memory for 20 minutes.
 */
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

export async function communityOutlook(): Promise<{ rows: SentimentRow[]; fetchedAt: string }> {
  if (cache && cache.expires > Date.now()) return cache;
  for (let attempt = 0; attempt < 2; attempt++) {
    if (!session) session = await login();
    try {
      const rows = parseOutlook(await call("get-community-outlook.json", { session }));
      cache = { rows, fetchedAt: new Date().toISOString(), expires: Date.now() + 20 * 60 * 1000 };
      return cache;
    } catch (e) {
      // Sessions are tied to the caller's IP; log in again once if it was rejected.
      session = null;
      if (attempt === 1) throw e;
    }
  }
  throw new Error("Myfxbook outlook unavailable");
}
