/**
 * CME FedWatch End-of-Day API client. Needs a CME OAuth API ID entitled for
 * FedWatch: CME_API_ID and CME_API_SECRET. Docs:
 * https://cmegroupclientsite.atlassian.net/wiki/spaces/EPICSANDBOX/pages/457320466
 */
import { randomUUID } from "node:crypto";
import { recentBusinessDays, type Forecast, type Target } from "./fedwatch-math";

const TOKEN_URL = "https://auth.cmegroup.com/as/token.oauth2";
const BASE = "https://markets.api.cmegroup.com/fedwatch/v1";

export function fedwatchConfigured(): boolean {
  return Boolean(process.env.CME_API_ID && process.env.CME_API_SECRET);
}

let token: { value: string; expires: number } | null = null;

async function accessToken(): Promise<string> {
  if (token && token.expires > Date.now() + 60_000) return token.value;
  const id = process.env.CME_API_ID ?? "";
  const secret = process.env.CME_API_SECRET ?? "";
  const res = await fetch(TOKEN_URL, {
    method: "POST",
    headers: {
      Authorization: `Basic ${Buffer.from(`${id}:${secret}`).toString("base64")}`,
      "Content-Type": "application/x-www-form-urlencoded",
    },
    body: new URLSearchParams({ grant_type: "client_credentials" }),
    cache: "no-store",
  });
  const json = (await res.json()) as { access_token?: string; expires_in?: number; error_description?: string };
  if (!res.ok || !json.access_token) throw new Error(`CME token failed: ${json.error_description ?? res.status}`);
  // CME tokens last 30 minutes.
  token = { value: json.access_token, expires: Date.now() + (json.expires_in ?? 1800) * 1000 };
  return token.value;
}

async function get<T>(path: string, params: Record<string, string> = {}): Promise<T> {
  const url = new URL(`${BASE}${path}`);
  for (const [k, v] of Object.entries(params)) url.searchParams.set(k, v);
  const res = await fetch(url, {
    headers: {
      Authorization: `Bearer ${await accessToken()}`,
      "CME-Application-Name": "PipLedger",
      "CME-Application-Vendor": "PipLedger",
      "CME-Application-Version": "1.0",
      "CME-Request-ID": randomUUID(),
      "User-Agent": "PipLedger/1.0",
      Accept: "application/json",
    },
    cache: "no-store",
  });
  if (!res.ok) throw new Error(`CME ${path} failed: ${res.status}`);
  return (await res.json()) as T;
}

interface Page<T> {
  payload?: T[];
}

export interface FedWatchData {
  target: Target | null;
  lastMeeting: string | null;
  meetings: string[];
  /** Latest forecast for each upcoming meeting. */
  forecasts: Forecast[];
  /** Forecasts for the next meeting, one per reporting day over the last ~30 business days. */
  history: Forecast[];
  fetchedAt: string;
}

let cache: { data: FedWatchData; expires: number } | null = null;

/** Everything the FedWatch page shows. Cached in memory for 30 minutes (the data updates once a day). */
export async function fedwatchData(now = new Date()): Promise<FedWatchData> {
  if (cache && cache.expires > Date.now()) return cache.data;
  const [future, past] = await Promise.all([
    get<Page<{ meetingDt: string }>>("/meetings/future"),
    get<Page<{ meetingDt: string; lowerRt?: number; upperRt?: number }>>("/meetings/history", { limit: "3" }),
  ]);
  const meetings = (future.payload ?? []).map((m) => m.meetingDt).sort().slice(0, 8);
  const decided = (past.payload ?? [])
    .filter((m) => m.lowerRt != null && m.upperRt != null)
    .sort((a, b) => b.meetingDt.localeCompare(a.meetingDt))[0];

  const [latest, history] = await Promise.all([
    meetings.length ? get<Page<Forecast>>("/forecasts", { meetingDt: meetings.join(",") }) : Promise.resolve({ payload: [] }),
    meetings.length
      ? get<Page<Forecast>>("/forecasts", { meetingDt: meetings[0], reportingDt: recentBusinessDays(now, 30).join(",") })
      : Promise.resolve({ payload: [] }),
  ]);

  const data: FedWatchData = {
    target: decided ? { lowerRt: decided.lowerRt!, upperRt: decided.upperRt! } : null,
    lastMeeting: decided?.meetingDt ?? null,
    meetings,
    forecasts: (latest.payload ?? []).sort((a, b) => a.meetingDt.localeCompare(b.meetingDt)),
    history: (history.payload ?? [])
      .filter((f) => f.meetingDt === meetings[0])
      .sort((a, b) => a.reportingDt.localeCompare(b.reportingDt)),
    fetchedAt: new Date().toISOString(),
  };
  cache = { data, expires: Date.now() + 30 * 60 * 1000 };
  return data;
}
