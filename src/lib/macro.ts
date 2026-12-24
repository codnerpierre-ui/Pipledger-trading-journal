/**
 * Macro data per currency, like Trading Economics' country pages, from free
 * official sources with no key:
 * - BIS: central bank policy rates (all eight) and CPI inflation (y/y).
 * - OECD: unemployment rate and real GDP growth (q/q).
 * - FRED (St. Louis Fed): US-only series (CPI, core CPI, core PCE, payrolls,
 *   retail sales, jobless claims) that come out sooner than the international sets.
 * Parsers are pure so they're tested; fetching lives in macro-fetch.ts.
 */

export const MACRO_CCYS = ["USD", "EUR", "GBP", "JPY", "AUD", "NZD", "CAD", "CHF"] as const;
export type MacroCcy = (typeof MACRO_CCYS)[number];

export const AREAS: Record<MacroCcy, { bis: string; oecd: string; name: string; bank: string }> = {
  USD: { bis: "US", oecd: "USA", name: "United States", bank: "Federal Reserve" },
  EUR: { bis: "XM", oecd: "EA20", name: "Euro area", bank: "ECB" },
  GBP: { bis: "GB", oecd: "GBR", name: "United Kingdom", bank: "Bank of England" },
  JPY: { bis: "JP", oecd: "JPN", name: "Japan", bank: "Bank of Japan" },
  AUD: { bis: "AU", oecd: "AUS", name: "Australia", bank: "Reserve Bank of Australia" },
  NZD: { bis: "NZ", oecd: "NZL", name: "New Zealand", bank: "Reserve Bank of New Zealand" },
  CAD: { bis: "CA", oecd: "CAN", name: "Canada", bank: "Bank of Canada" },
  CHF: { bis: "CH", oecd: "CHE", name: "Switzerland", bank: "Swiss National Bank" },
};

export type IndicatorKey = "rate" | "cpi" | "unemployment" | "gdp" | "coreCpi" | "corePce" | "ppi" | "nfp" | "retail" | "claims";

export const INDICATORS: Record<IndicatorKey, { label: string; unit: "%" | "K"; chart: "line" | "bars"; higherIs: "hawkish" | "dovish" | "good" | "bad"; help: string }> = {
  rate: { label: "Policy rate", unit: "%", chart: "line", higherIs: "hawkish", help: "Central bank policy rate (end of period)." },
  cpi: { label: "Inflation (CPI y/y)", unit: "%", chart: "line", higherIs: "hawkish", help: "Consumer prices, change on a year earlier." },
  coreCpi: { label: "Core CPI y/y", unit: "%", chart: "line", higherIs: "hawkish", help: "CPI excluding food and energy, change on a year earlier." },
  corePce: { label: "Core PCE y/y", unit: "%", chart: "line", higherIs: "hawkish", help: "The Fed's preferred inflation gauge, excluding food and energy." },
  ppi: { label: "PPI y/y", unit: "%", chart: "line", higherIs: "hawkish", help: "Producer prices for final demand, change on a year earlier. An early read on inflation." },
  unemployment: { label: "Unemployment rate", unit: "%", chart: "line", higherIs: "bad", help: "Share of the labour force out of work, seasonally adjusted." },
  gdp: { label: "GDP growth q/q", unit: "%", chart: "bars", higherIs: "good", help: "Real GDP, change on the previous quarter, seasonally adjusted." },
  nfp: { label: "Non-farm payrolls", unit: "K", chart: "bars", higherIs: "good", help: "Jobs added in the month, thousands." },
  retail: { label: "Retail sales m/m", unit: "%", chart: "bars", higherIs: "good", help: "Retail and food services sales, change on the previous month." },
  claims: { label: "Initial jobless claims", unit: "K", chart: "line", higherIs: "bad", help: "New unemployment claims per week, thousands." },
};

export interface Point {
  period: string; // "2026-10", "2026-Q3", "2026-11-29"
  value: number;
}

export interface Indicator {
  key: IndicatorKey;
  points: Point[]; // oldest first
  source: string;
}

/** A minimal CSV parser that handles quoted fields with commas and doubled quotes. */
export function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (quoted) {
      if (ch === '"' && text[i + 1] === '"') { cell += '"'; i++; }
      else if (ch === '"') quoted = false;
      else cell += ch;
    } else if (ch === '"') quoted = true;
    else if (ch === ",") { row.push(cell); cell = ""; }
    else if (ch === "\n" || ch === "\r") {
      if (ch === "\r" && text[i + 1] === "\n") i++;
      row.push(cell); cell = "";
      if (row.some((c) => c !== "")) rows.push(row);
      row = [];
    } else cell += ch;
  }
  row.push(cell);
  if (row.some((c) => c !== "")) rows.push(row);
  return rows;
}

/** SDMX CSV (BIS or OECD): series per REF_AREA, oldest first, NaN/empty dropped. */
export function parseSdmxCsv(text: string): Map<string, Point[]> {
  const [head, ...rows] = parseCsv(text);
  const out = new Map<string, Point[]>();
  if (!head) return out;
  const col = (name: string) => head.findIndex((h) => h.trim().replace(/^﻿/, "").split(":")[0] === name);
  const area = col("REF_AREA");
  const time = col("TIME_PERIOD");
  const value = col("OBS_VALUE");
  if (area < 0 || time < 0 || value < 0) return out;
  for (const r of rows) {
    const v = Number(r[value]);
    const a = r[area]?.split(":")[0].trim();
    const t = r[time]?.trim();
    if (!a || !t || !Number.isFinite(v) || r[value].trim() === "") continue;
    const list = out.get(a) ?? [];
    list.push({ period: t, value: v });
    out.set(a, list);
  }
  for (const list of out.values()) list.sort((x, y) => x.period.localeCompare(y.period));
  return out;
}

/** FRED fredgraph.csv: "observation_date,SERIES" (or "DATE,SERIES") rows; "." means missing. */
export function parseFredCsv(text: string): Point[] {
  const [, ...rows] = parseCsv(text);
  // Missing observations are "." or empty (e.g. US CPI for October 2025): skip them, not 0.
  return rows
    .filter((r) => /^-?\d/.test((r[1] ?? "").trim()))
    .map((r) => ({ period: (r[0] ?? "").trim(), value: Number(r[1]) }))
    .filter((p) => /^\d{4}-\d{2}-\d{2}$/.test(p.period) && Number.isFinite(p.value));
}

/** FRED's API (fred/series/observations, file_type=json): same points as the CSV, missing values ("." ) skipped. */
export function parseFredJson(j: unknown): Point[] {
  const obs = (j as { observations?: { date?: unknown; value?: unknown }[] } | null)?.observations;
  if (!Array.isArray(obs)) return [];
  return obs
    .map((o) => ({ period: String(o.date ?? "").trim(), raw: String(o.value ?? "").trim() }))
    .filter((o) => /^\d{4}-\d{2}-\d{2}$/.test(o.period) && /^-?\d/.test(o.raw))
    .map((o) => ({ period: o.period, value: Number(o.raw) }))
    .filter((p) => Number.isFinite(p.value));
}

/**
 * Japan's CPI from e-Stat's getStatsData (JSON): the all-items "year-on-year" figures for the whole
 * country, labelled "YYYY-MM". Codes are read from the table's own class list (names, not guessed codes).
 */
export function parseEstatCpi(j: unknown): Point[] {
  type Cls = { "@code"?: string; "@name"?: string; "@level"?: string };
  type Obj = { "@id"?: string; CLASS?: Cls | Cls[] };
  const sd = (j as { GET_STATS_DATA?: { RESULT?: { STATUS?: number | string }; STATISTICAL_DATA?: { CLASS_INF?: { CLASS_OBJ?: Obj | Obj[] }; DATA_INF?: { VALUE?: unknown } } } } | null)?.GET_STATS_DATA;
  if (!sd || Number(sd.RESULT?.STATUS ?? -1) !== 0) return [];
  const list = <T,>(v: T | T[] | undefined): T[] => (v == null ? [] : Array.isArray(v) ? v : [v]);
  const objs = list(sd.STATISTICAL_DATA?.CLASS_INF?.CLASS_OBJ);
  const cls = (id: string) => list(objs.find((o) => o["@id"] === id)?.CLASS);
  const tab = cls("tab").find((c) => /前年同月比/.test(c["@name"] ?? ""))?.["@code"];
  const areas = cls("area");
  const area = (areas.find((c) => (c["@name"] ?? "").includes("全国")) ?? (areas.length === 1 ? areas[0] : undefined))?.["@code"];
  const cat = cls("cat01").find((c) => c["@code"] === "0001" || /^総合$/.test(c["@name"] ?? ""))?.["@code"];
  const months = new Map<string, string>();
  for (const c of cls("time")) {
    const m = /^(\d{4})年(\d{1,2})月$/.exec((c["@name"] ?? "").trim());
    if (m && c["@code"]) months.set(c["@code"], `${m[1]}-${m[2].padStart(2, "0")}`);
  }
  if (!tab || !months.size) return [];
  const out = new Map<string, number>();
  for (const v of list(sd.STATISTICAL_DATA?.DATA_INF?.VALUE as Record<string, string> | Record<string, string>[] | undefined)) {
    if (v["@tab"] !== tab) continue;
    if (area && v["@area"] != null && v["@area"] !== area) continue;
    if (cat && v["@cat01"] != null && v["@cat01"] !== cat) continue;
    const period = months.get(v["@time"] ?? "");
    const value = Number(String(v.$ ?? "").trim());
    if (period && /^-?\d/.test(String(v.$ ?? "").trim()) && Number.isFinite(value)) out.set(period, value);
  }
  return [...out].sort(([a], [b]) => a.localeCompare(b)).map(([period, value]) => ({ period, value }));
}

/** Monthly index → % change on 12 months earlier, labelled "YYYY-MM". */
export function yoy(points: Point[]): Point[] {
  const byMonth = new Map(points.map((p) => [p.period.slice(0, 7), p.value]));
  const out: Point[] = [];
  for (const p of points) {
    const ym = p.period.slice(0, 7);
    const prev = byMonth.get(`${Number(ym.slice(0, 4)) - 1}${ym.slice(4)}`);
    if (prev && prev > 0 && p.value > 0) out.push({ period: ym, value: Math.round((p.value / prev - 1) * 10000) / 100 });
  }
  return out;
}

/** Month-on-month % change, labelled "YYYY-MM". */
export function mom(points: Point[]): Point[] {
  return points.slice(1).map((p, i) => ({ period: p.period.slice(0, 7), value: Math.round((p.value / points[i].value - 1) * 10000) / 100 }));
}

/** Month-on-month difference (e.g. payrolls added), labelled "YYYY-MM". */
export function diff(points: Point[]): Point[] {
  return points.slice(1).map((p, i) => ({ period: p.period.slice(0, 7), value: Math.round((p.value - points[i].value) * 10) / 10 }));
}

/** Monthly policy rate history with today's rate as the latest point, if it's newer. */
export function withLatest(monthly: Point[], latest: Point | undefined): Point[] {
  if (!latest) return monthly;
  const last = monthly[monthly.length - 1];
  if (last && last.period >= latest.period.slice(0, 7) && last.value === latest.value) return monthly;
  return [...monthly.filter((p) => p.period < latest.period.slice(0, 7)), { period: latest.period.slice(0, 7), value: latest.value }];
}

export interface Snapshot {
  latest: Point;
  previous: Point | null;
  change: number | null;
}

export function snapshot(points: Point[]): Snapshot | null {
  if (!points.length) return null;
  const latest = points[points.length - 1];
  const previous = points.length > 1 ? points[points.length - 2] : null;
  return { latest, previous, change: previous ? Math.round((latest.value - previous.value) * 100) / 100 : null };
}

/** "2026-10" → "Oct 2026", "2026-Q3" → "Q3 2026", "2026-11-29" → "Nov 29, 2026". */
export function periodLabel(p: string): string {
  if (/^\d{4}-Q\d$/.test(p)) return `${p.slice(5)} ${p.slice(0, 4)}`;
  if (/^\d{4}-\d{2}$/.test(p)) return new Date(`${p}-15T12:00:00Z`).toLocaleDateString("en-US", { month: "short", year: "numeric" });
  if (/^\d{4}-\d{2}-\d{2}$/.test(p)) return new Date(`${p}T12:00:00Z`).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });
  return p;
}

export type MacroData = Record<MacroCcy, Partial<Record<IndicatorKey, Indicator>>>;

/** Eurostat JSON-stat 2.0 for one geography: values keyed by position along the time dimension. */
export function parseEurostat(json: unknown): Point[] {
  const j = json as { value?: Record<string, number>; dimension?: { time?: { category?: { index?: Record<string, number> } } }; size?: number[]; id?: string[] };
  const index = j?.dimension?.time?.category?.index;
  if (!index || !j.value) return [];
  // Time is the last dimension; with a single value in every other one, the flat index is the time position.
  return Object.entries(index)
    .map(([period, i]) => ({ period, value: j.value![String(i)] }))
    .filter((p) => typeof p.value === "number" && Number.isFinite(p.value))
    .sort((a, b) => a.period.localeCompare(b.period));
}

/** True when the latest reading is older than expected for its frequency (OECD and others can lag). */
export function isStale(points: Point[], now = new Date()): boolean {
  const last = points[points.length - 1]?.period;
  if (!last) return false;
  const months = (y: number, m: number) => (now.getUTCFullYear() - y) * 12 + (now.getUTCMonth() + 1 - m);
  if (/^\d{4}-Q\d$/.test(last)) return months(Number(last.slice(0, 4)), Number(last.slice(6)) * 3) > 7;
  if (/^\d{4}-\d{2}/.test(last)) return months(Number(last.slice(0, 4)), Number(last.slice(5, 7))) > 4;
  return false;
}

const MONTHS = ["JAN", "FEB", "MAR", "APR", "MAY", "JUN", "JUL", "AUG", "SEP", "OCT", "NOV", "DEC"];

/** ONS time series JSON ({ months: [{ date: "2026 SEP", value: "4.6" }], quarters: [{ date: "2026 Q3", … }] }). */
export function parseOns(json: unknown, freq: "months" | "quarters"): Point[] {
  const list = (json as Record<string, { date?: string; value?: string }[]> | null)?.[freq];
  if (!Array.isArray(list)) return [];
  return list
    .map((e) => {
      const [y, p] = String(e.date ?? "").trim().split(/\s+/);
      const m = MONTHS.indexOf((p ?? "").toUpperCase());
      const period = freq === "months" ? (m >= 0 ? `${y}-${String(m + 1).padStart(2, "0")}` : "") : /^Q[1-4]$/.test(p ?? "") ? `${y}-${p}` : "";
      return { period, value: Number(e.value) };
    })
    .filter((x) => x.period && Number.isFinite(x.value) && String(x.value) !== "")
    .sort((a, b) => a.period.localeCompare(b.period));
}

/** Statistics Canada WDS: [{ object: { vectorId, vectorDataPoint: [{ refPer, value }] } }] → points per vector. */
export function parseStatcan(json: unknown): Map<number, Point[]> {
  const out = new Map<number, Point[]>();
  if (!Array.isArray(json)) return out;
  for (const item of json as { status?: string; object?: { vectorId?: number; vectorDataPoint?: { refPer?: string; value?: number | string }[] } }[]) {
    const o = item?.object;
    if (item?.status !== "SUCCESS" || !o?.vectorId || !Array.isArray(o.vectorDataPoint)) continue;
    out.set(
      o.vectorId,
      o.vectorDataPoint
        .map((d) => ({ period: String(d.refPer ?? "").slice(0, 10), value: Number(d.value) }))
        .filter((d) => /^\d{4}-\d{2}-\d{2}$/.test(d.period) && Number.isFinite(d.value))
        .sort((a, b) => a.period.localeCompare(b.period)),
    );
  }
  return out;
}

/** Quarterly levels (dates like "2026-07-01") → % change on the previous quarter, labelled "2026-Q3". */
export function qoq(points: Point[]): Point[] {
  const q = (p: string) => `${p.slice(0, 4)}-Q${Math.floor((Number(p.slice(5, 7)) - 1) / 3) + 1}`;
  return points.slice(1).map((p, i) => ({ period: q(p.period), value: Math.round((p.value / points[i].value - 1) * 1000) / 10 }));
}

/** A single-series SDMX CSV (e.g. ABS) with only TIME_PERIOD and OBS_VALUE needed. */
export function parseSingleSdmxCsv(text: string): Point[] {
  const [head, ...rows] = parseCsv(text);
  if (!head) return [];
  const col = (name: string) => head.findIndex((h) => h.trim().replace(/^\uFEFF/, "").split(":")[0] === name);
  const t = col("TIME_PERIOD");
  const v = col("OBS_VALUE");
  if (t < 0 || v < 0) return [];
  return rows
    .map((r) => ({ period: (r[t] ?? "").trim(), value: Number(r[v]) }))
    .filter((p) => p.period && Number.isFinite(p.value) && (rows.length > 0))
    .sort((a, b) => a.period.localeCompare(b.period));
}

/* ── Policy rates straight from the central banks ─────────────────────── */
// The BIS set is only refreshed about once a week, so a decision can take days to show.
// These official series have the new rate the day it takes effect.

const MON_NUM: Record<string, string> = { jan: "01", feb: "02", mar: "03", apr: "04", may: "05", jun: "06", jul: "07", aug: "08", sep: "09", oct: "10", nov: "11", dec: "12" };
/** "10-Dec-2026", "10 Dec 2026" or "2026-12-10" → "2026-12-10". */
export function isoDay(s: string): string | null {
  const t = s.trim().replace(/^"|"$/g, "");
  if (/^\d{4}-\d{2}-\d{2}$/.test(t)) return t;
  const m = /^(\d{1,2})[-\s]([A-Za-z]{3})[A-Za-z]*[-\s](\d{4})$/.exec(t);
  const mm = m ? MON_NUM[m[2].toLowerCase()] : undefined;
  return m && mm ? `${m[3]}-${mm}-${m[1].padStart(2, "0")}` : null;
}

const lastOf = (pts: Point[]): Point | undefined => [...pts].sort((a, b) => a.period.localeCompare(b.period)).at(-1);

/** Bank of Canada Valet JSON (series V39079, target for the overnight rate): every day given. */
export function valetPoints(json: unknown, series = "V39079"): Point[] {
  const obs = (json as { observations?: Record<string, { v?: string } | string>[] } | null)?.observations ?? [];
  return obs.flatMap((o) => {
    const d = typeof o.d === "string" ? o.d : null;
    const cell = o[series];
    const v = typeof cell === "object" && cell ? Number(cell.v) : NaN;
    return d && Number.isFinite(v) ? [{ period: d, value: v }] : [];
  });
}
/** The latest day of the Bank of Canada series. */
export const parseValet = (json: unknown, series = "V39079"): Point | undefined => lastOf(valetPoints(json, series));

/** SNB data portal CSV (cube snbgwdzid): the SNB policy rate ("LZ"), every day given. */
export function snbPolicyPoints(text: string): Point[] {
  return text.split(/\r?\n/).flatMap((line) => {
    const [d, k, v] = line.split(";").map((c) => c.trim().replace(/^"|"$/g, ""));
    const value = v === "" || v == null ? NaN : Number(v);
    return k === "LZ" && /^\d{4}-\d{2}-\d{2}$/.test(d ?? "") && Number.isFinite(value) ? [{ period: d, value }] : [];
  });
}
/** The latest SNB policy rate. */
export const parseSnbPolicy = (text: string): Point | undefined => lastOf(snbPolicyPoints(text));

/** ECB Data Portal CSV (deposit facility rate): the latest day. */
export function parseEcbRate(text: string): Point | undefined {
  const [head, ...rows] = parseCsv(text);
  if (!head) return undefined;
  const t = head.findIndex((h) => h.trim().replace(/^\uFEFF/, "") === "TIME_PERIOD");
  const v = head.findIndex((h) => h.trim() === "OBS_VALUE");
  if (t < 0 || v < 0) return undefined;
  return lastOf(rows.flatMap((r) => {
    const value = (r[v] ?? "").trim() === "" ? NaN : Number(r[v]);
    return r[t] && Number.isFinite(value) ? [{ period: r[t].trim(), value }] : [];
  }));
}

/**
 * A date-and-values CSV where one column is the series wanted (RBA statistical tables, where
 * the column is named by its "Series ID" row; Bank of England database exports, by the header).
 */
export function datedColumnPoints(text: string, seriesId: string): Point[] {
  const rows = parseCsv(text);
  let col = -1;
  for (const r of rows) {
    const i = r.findIndex((c) => c.trim() === seriesId);
    if (i > 0) { col = i; break; }
  }
  if (col < 0) return [];
  return rows.flatMap((r) => {
    const d = isoDay(r[0] ?? "");
    const raw = (r[col] ?? "").trim();
    const value = raw === "" ? NaN : Number(raw);
    return d && Number.isFinite(value) ? [{ period: d, value }] : [];
  });
}
/** The latest value of that column. */
export const parseDatedColumn = (text: string, seriesId: string): Point | undefined => lastOf(datedColumnPoints(text, seriesId));

/** The Reserve Bank of Australia's cash rate page: a table row per decision (effective date, change, target). */
export function parseRbaCashRate(html: string): Point[] {
  const out: Point[] = [];
  for (const [, row] of html.matchAll(/<tr\b[^>]*>([\s\S]*?)<\/tr>/gi)) {
    const cells = [...row.matchAll(/<t[hd]\b[^>]*>([\s\S]*?)<\/t[hd]>/gi)].map((c) => c[1].replace(/<[^>]*>/g, " ").replace(/&nbsp;|\s+/g, " ").trim());
    const day = isoDay(cells[0] ?? "");
    const target = cells[2] ?? "";
    if (day && /^\d{1,2}\.\d{2}$/.test(target)) out.push({ period: day, value: Number(target) });
  }
  return out.sort((a, b) => a.period.localeCompare(b.period));
}

/**
 * Daily figures or a list of rate changes → one point per month (the rate at the end of the month),
 * with the months between two changes filled in, from `from` ("YYYY-MM") to `to`.
 */
export function monthlySteps(points: Point[], from: string, to: string): Point[] {
  const sorted = [...points].sort((a, b) => a.period.localeCompare(b.period));
  const out: Point[] = [];
  let i = 0;
  let value: number | undefined;
  for (let m: string | null = from; m && m <= to; m = nextPeriod(m)) {
    while (i < sorted.length && sorted[i].period.slice(0, 7) <= m) value = sorted[i++].value;
    if (value !== undefined) out.push({ period: m, value });
  }
  return out;
}

/** SNB data portal JSON (cube plkopr): Swiss consumer prices, change on a year earlier. */
export function parseSnbCpi(json: unknown): Point[] {
  const list = (json as { timeseries?: { metadata?: { key?: string }; values?: { date?: string; value?: number }[] }[] } | null)?.timeseries ?? [];
  const yearly = list.find((t) => /\{VVP\}/.test(t.metadata?.key ?? ""));
  return (yearly?.values ?? [])
    .filter((v) => /^\d{4}-\d{2}$/.test(v.date ?? "") && typeof v.value === "number" && Number.isFinite(v.value))
    .map((v) => ({ period: v.date!, value: Math.round(v.value! * 100) / 100 }))
    .sort((a, b) => a.period.localeCompare(b.period));
}

/**
 * Japan's Statistics Dashboard API (no key): monthly figures for the indicator codes given, the first
 * code winning where two have the same month (the CPI is rebased every five years, each base has a code).
 */
export function parseJapanDashboard(json: unknown, codes: string[]): Point[] {
  type Obj = { VALUE?: Record<string, string> };
  const raw = (json as { GET_STATS?: { STATISTICAL_DATA?: { DATA_INF?: { DATA_OBJ?: Obj | Obj[] } } } } | null)?.GET_STATS?.STATISTICAL_DATA?.DATA_INF?.DATA_OBJ;
  const list = raw == null ? [] : Array.isArray(raw) ? raw : [raw];
  const best = new Map<string, { rank: number; value: number }>();
  for (const { VALUE: v } of list) {
    const t = /^(\d{4})(0[1-9]|1[0-2])00$/.exec(v?.["@time"] ?? "");
    const rank = codes.indexOf(v?.["@indicator"] ?? "");
    const text = String(v?.$ ?? "").trim();
    if (!t || rank < 0 || !/^-?\d/.test(text) || !Number.isFinite(Number(text))) continue;
    const period = `${t[1]}-${t[2]}`;
    const old = best.get(period);
    if (!old || rank < old.rank) best.set(period, { rank, value: Number(text) });
  }
  return [...best].sort(([a], [b]) => a.localeCompare(b)).map(([period, { value }]) => ({ period, value }));
}

/** The official latest rate, when it is at least as recent as what the BIS daily set has. */
export function officialFirst(bisDaily: Point | undefined, official: Point | undefined): Point | undefined {
  if (!official) return bisDaily;
  if (!bisDaily) return official;
  return official.period >= bisDaily.period ? official : bisDaily;
}

/**
 * Rate decisions announced by banks with no open data feed (New Zealand, Japan), for the days
 * before the BIS set catches up. The BIS figure takes over as soon as it has a newer day, and
 * the stored calendar releases cover later decisions; this only bridges a decision the
 * calendar store missed.
 */
export const ANNOUNCED_RATES: Partial<Record<MacroCcy, Point>> = {
  NZD: { period: "2026-12-09", value: 3 }, // RBNZ Monetary Policy Statement, 9 Dec 2026: OCR raised to 3.00%
  JPY: { period: "2026-12-21", value: 1.5 }, // Bank of Japan, 18 Dec 2026: 1.25% → 1.50%, in effect from 21 Dec
};

/**
 * Rate changes by month for the two banks with no open feed, for the chart while the BIS set is
 * down. Later changes come from the BIS set and the economic calendar, and are kept once seen.
 */
export const RATE_CHANGES: Partial<Record<MacroCcy, Point[]>> = {
  JPY: [
    { period: "2024-03", value: 0.1 }, { period: "2024-07", value: 0.25 }, { period: "2025-01", value: 0.5 },
    { period: "2025-12", value: 0.75 }, { period: "2026-06", value: 1 }, { period: "2026-09", value: 1.25 }, { period: "2026-12", value: 1.5 },
  ],
  NZD: [
    { period: "2023-05", value: 5.5 }, { period: "2024-08", value: 5.25 }, { period: "2024-10", value: 4.75 }, { period: "2024-11", value: 4.25 },
    { period: "2025-02", value: 3.75 }, { period: "2025-04", value: 3.5 }, { period: "2025-05", value: 3.25 }, { period: "2025-08", value: 3 },
    { period: "2025-10", value: 2.5 }, { period: "2025-11", value: 2.25 }, { period: "2026-07", value: 2.5 }, { period: "2026-09", value: 2.75 }, { period: "2026-12", value: 3 },
  ],
};

/** The period a release reports: the quarter that ended before it, or the month before it. */
export function releasePeriod(lastPeriod: string, releaseMonth: string): string | null {
  const m = /^(\d{4})-(\d{2})$/.exec(releaseMonth);
  if (!m) return null;
  const idx = Number(m[1]) * 12 + Number(m[2]) - 1;
  if (/^\d{4}-Q[1-4]$/.test(lastPeriod)) {
    const r = idx - 3; // GDP, CPI and jobs figures come out within three months of the quarter
    return `${Math.floor(r / 12)}-Q${Math.floor((r % 12) / 3) + 1}`;
  }
  if (/^\d{4}-\d{2}$/.test(lastPeriod)) {
    const r = idx - 1;
    return `${Math.floor(r / 12)}-${String((r % 12) + 1).padStart(2, "0")}`;
  }
  return null;
}

/** The period before this one: "2026-01" → "2025-12", "2026-Q1" → "2025-Q4". */
export function prevPeriod(period: string): string | null {
  const q = /^(\d{4})-Q([1-4])$/.exec(period);
  if (q) return Number(q[2]) === 1 ? `${Number(q[1]) - 1}-Q4` : `${q[1]}-Q${Number(q[2]) - 1}`;
  const m = /^(\d{4})-(\d{2})$/.exec(period);
  if (!m) return null;
  return Number(m[2]) === 1 ? `${Number(m[1]) - 1}-12` : `${m[1]}-${String(Number(m[2]) - 1).padStart(2, "0")}`;
}

/* ── Fresher numbers from the economic calendar ─────────────────────── */

/** Calendar events that bring a macro series up to date. */
const RELEASES: { key: IndicatorKey; title: RegExp; usd: boolean }[] = [
  { key: "rate", title: /^(federal funds rate|main refinancing rate|deposit facility rate|official bank rate|boj policy rate|overnight rate|cash rate|official cash rate|snb policy rate)$/i, usd: true },
  { key: "cpi", title: /^(cpi|cpi flash estimate|final cpi) y\/y$/i, usd: false },
  { key: "unemployment", title: /^unemployment rate$/i, usd: false },
  { key: "gdp", title: /^(flash |prelim |preliminary |advance |final |revised |second estimate )?gdp q\/q$/i, usd: false },
];

export interface ReleaseEvent { id?: string; title: string; currency: string; time: string; previous: string | null; actual: string | null }

/** A central bank's latest rate decision in the calendar: the change it announced, in the calendar's own rate. */
export interface RateDecision { id: string; ccy: MacroCcy; day: string; actual: number; previous: number; change: number }

/** Each currency's newest rate decision with a change, from the last `days` days. */
export function rateDecisions(releases: ReleaseEvent[], now: number, days = 45): RateDecision[] {
  const rule = RELEASES.find((r) => r.key === "rate")!;
  const best = new Map<MacroCcy, RateDecision>();
  for (const e of releases) {
    const ccy = e.currency as MacroCcy;
    if (!(MACRO_CCYS as readonly string[]).includes(ccy) || !rule.title.test(e.title.trim())) continue;
    const t = Date.parse(e.time);
    const actual = num(e.actual), previous = num(e.previous);
    if (!Number.isFinite(t) || t > now || t < now - days * 86_400_000 || actual == null || previous == null) continue;
    const change = Math.round((actual - previous) * 1000) / 1000;
    if (Math.abs(change) < 0.005) continue;
    const old = best.get(ccy);
    if (!old || old.day < e.time.slice(0, 10)) best.set(ccy, { id: e.id ?? `${ccy}-${e.title}-${e.time}`, ccy, day: e.time.slice(0, 10), actual, previous, change });
  }
  return [...best.values()];
}

/** What PipLedger remembers about a decision: the policy rate before it, and the rate it leads to. */
export interface DecisionMemo { id: string; base: number; value: number }

/**
 * Show a decision the day it's announced, before the bank's own series has the new rate (it
 * takes effect days later). Works when the calendar quotes another rate than the one shown
 * (the ECB's refinancing rate against its deposit rate): the change is applied to the rate
 * shown. Remembers the rate before the decision, so once the official series moves, it wins.
 * Returns the memo to keep, and whether the shown rate was moved.
 */
export function applyDecision(ind: Indicator, d: RateDecision, memo: DecisionMemo | undefined): { memo: DecisionMemo | null; applied: boolean } {
  const last = ind.points.at(-1);
  if (!last) return { memo: memo ?? null, applied: false };
  let m = memo && memo.id === d.id ? memo : undefined;
  if (!m) {
    // First sight: only when the series still has the rate from before (in either rate's terms).
    if (Math.abs(d.actual - last.value) < 0.005) return { memo: null, applied: false };
    m = { id: d.id, base: last.value, value: Math.round((last.value + d.change) * 1000) / 1000 };
  }
  if (Math.abs(last.value - m.base) >= 0.005) return { memo: m, applied: false }; // the official series moved: it wins
  const month = d.day.slice(0, 7);
  ind.points = [...ind.points.filter((p) => p.period < month), { period: month, value: m.value }];
  return { memo: m, applied: true };
}

const num = (v: string | null) => {
  if (v == null) return null;
  const n = Number(v.replace(/[%\s]/g, "").replace(/^[+<>~]/, ""));
  return Number.isFinite(n) ? n : null;
};
const monthIndex = (period: string) => {
  const m = /^(\d{4})-(\d{2})$/.exec(period);
  if (m) return Number(m[1]) * 12 + Number(m[2]) - 1;
  const q = /^(\d{4})-Q([1-4])$/.exec(period);
  return q ? Number(q[1]) * 12 + Number(q[2]) * 3 - 1 : null; // a quarter's last month
};

/** The period after this one: "2026-11" → "2026-12", "2026-Q3" → "2026-Q4". */
export function nextPeriod(period: string): string | null {
  const q = /^(\d{4})-Q([1-4])$/.exec(period);
  if (q) return Number(q[2]) === 4 ? `${Number(q[1]) + 1}-Q1` : `${q[1]}-Q${Number(q[2]) + 1}`;
  const m = /^(\d{4})-(\d{2})$/.exec(period);
  if (!m) return null;
  const n = Number(m[2]);
  return n === 12 ? `${Number(m[1]) + 1}-01` : `${m[1]}-${String(n + 1).padStart(2, "0")}`;
}

/**
 * Official sources (BIS, OECD, FRED…) can lag a release by days or weeks. When the
 * calendar already has the actual figure, and its "previous" matches our latest
 * point (same measure, not yet updated), add it. Rate decisions take effect in the
 * month they're announced; data releases describe the period after our latest one,
 * which must end 1–5 months before the release. Returns which series changed.
 */
export function applyReleases(data: MacroData, events: ReleaseEvent[], now = Date.now()): string[] {
  const changed: string[] = [];
  const done = events
    .filter((e) => e.actual != null && Date.parse(e.time) <= now)
    .sort((a, b) => Date.parse(a.time) - Date.parse(b.time));
  for (const e of done) {
    const ccy = e.currency as MacroCcy;
    if (!(MACRO_CCYS as readonly string[]).includes(ccy)) continue;
    const rule = RELEASES.find((r) => r.title.test(e.title.trim()));
    if (!rule || (ccy === "USD" && !rule.usd)) continue;
    const ind = data[ccy][rule.key];
    const last = ind?.points.at(-1);
    const actual = num(e.actual);
    const previous = num(e.previous);
    if (!ind || !last || actual == null || previous == null) continue;
    const month = e.time.slice(0, 7);
    if (rule.key === "rate") {
      if (Math.abs(previous - last.value) > 0.005 || Math.abs(actual - last.value) < 0.005) continue;
      if (last.period > month) continue;
      ind.points = [...ind.points.filter((p) => p.period < month), { period: month, value: actual }];
    } else {
      const next = nextPeriod(last.period);
      const ref = next ? monthIndex(next) : null;
      const rel = monthIndex(month);
      if (!next || ref == null || rel == null || rel - ref < 1) continue;
      if (rel - ref <= 5) {
        if (Math.abs(previous - last.value) > 0.051) continue;
        ind.points = [...ind.points, { period: next, value: actual }];
      } else if (rule.key === "gdp") {
        // GDP q/q: the official series is months behind (its source is down or slow); the release
        // still gives the latest quarter and the one before it, so the newest numbers are right.
        const target = releasePeriod(last.period, month);
        const before = target ? prevPeriod(target) : null;
        if (!target || !before || target <= last.period) continue;
        ind.points = [...ind.points, ...(before > last.period ? [{ period: before, value: previous }] : []), { period: target, value: actual }];
      } else continue; // other measures can differ from the calendar's (registered vs ILO jobless rate)
    }
    if (!ind.source.includes("economic calendar")) ind.source = `${ind.source} · latest from the economic calendar`;
    changed.push(`${ccy} ${rule.key}`);
  }
  return changed;
}

/**
 * SDMX-JSON (OECD's format=jsondata with dimensionAtObservation=AllDimensions):
 * points per value of one dimension (REF_AREA by default), oldest first.
 */
export function parseSdmxJson(json: unknown, groupBy = "REF_AREA"): Map<string, Point[]> {
  const j = json as {
    data?: {
      dataSets?: { observations?: Record<string, (number | string | null)[]> }[];
      structure?: { dimensions?: { observation?: { id: string; values: { id: string }[] }[] } };
      structures?: { dimensions?: { observation?: { id: string; values: { id: string }[] }[] } }[];
    };
  } | null;
  const dims = (j?.data?.structure ?? j?.data?.structures?.[0])?.dimensions?.observation ?? [];
  const obs = j?.data?.dataSets?.[0]?.observations ?? {};
  const g = dims.findIndex((d) => d.id === groupBy);
  const t = dims.findIndex((d) => d.id === "TIME_PERIOD");
  const out = new Map<string, Point[]>();
  if (g < 0 || t < 0) return out;
  for (const [key, arr] of Object.entries(obs)) {
    const idx = key.split(":").map(Number);
    const area = dims[g].values[idx[g]]?.id;
    const period = dims[t].values[idx[t]]?.id;
    const value = Number(arr?.[0]);
    if (!area || !period || arr?.[0] == null || !Number.isFinite(value)) continue;
    out.set(area, [...(out.get(area) ?? []), { period, value }]);
  }
  for (const pts of out.values()) pts.sort((a, b) => a.period.localeCompare(b.period));
  return out;
}

/** "2026-07-01" → "2026-Q3". */
export const toQuarter = (date: string) => `${date.slice(0, 4)}-Q${Math.floor((Number(date.slice(5, 7)) - 1) / 3) + 1}`;

/** Of two versions of a series, the one that reaches further (the first on a tie). */
export function newer(a: Point[] | null | undefined, b: Point[] | null | undefined): Point[] | undefined {
  const la = a?.at(-1)?.period;
  const lb = b?.at(-1)?.period;
  if (!la) return lb ? b! : undefined;
  if (!lb) return a!;
  return lb > la ? b! : a!;
}

/** A period as a time on a chart (ms): a month at its middle, a quarter at its middle month, a day as is. */
export function periodTime(p: string): number | null {
  const q = /^(\d{4})-Q([1-4])$/.exec(p);
  if (q) return Date.UTC(Number(q[1]), (Number(q[2]) - 1) * 3 + 1, 15);
  const m = /^(\d{4})-(\d{2})$/.exec(p);
  if (m) return Date.UTC(Number(m[1]), Number(m[2]) - 1, 15);
  const d = /^(\d{4})-(\d{2})-(\d{2})$/.exec(p);
  if (d) return Date.UTC(Number(d[1]), Number(d[2]) - 1, Number(d[3]));
  return null;
}

/** Long history with the latest readings on top (same period: the latest wins), oldest first. */
export function mergeSeries(history: Point[] | undefined, latest: Point[] | undefined): Point[] {
  const byPeriod = new Map<string, number>();
  for (const p of history ?? []) byPeriod.set(p.period, p.value);
  for (const p of latest ?? []) byPeriod.set(p.period, p.value);
  return [...byPeriod]
    .map(([period, value]) => ({ period, value, t: periodTime(period) }))
    .filter((p): p is Point & { t: number } => p.t != null)
    .sort((a, b) => a.t - b.t)
    .map(({ period, value }) => ({ period, value }));
}

/* ── Figures kept between updates ───────────────────────────────────── */

export interface KeptPoint { ccy: string; key: string; period: string; value: number; source: string }
const KEPT = " · kept from the last update";

const shape = (p: string) => p.replace(/\d/g, "0");

/**
 * Bring back figures saved by earlier updates when a source is down or behind today (the BIS site
 * failing, a calendar release that has dropped out of the feed): newer ones, and the past months the
 * chart needs. Official figures win for any period they have. Returns the series whose latest
 * figure comes from an earlier update.
 */
export function mergeKept(data: MacroData, kept: KeptPoint[]): string[] {
  const changed: string[] = [];
  const groups = new Map<string, KeptPoint[]>();
  for (const k of kept) {
    if (!(MACRO_CCYS as readonly string[]).includes(k.ccy) || !(k.key in INDICATORS) || !Number.isFinite(k.value)) continue;
    const id = `${k.ccy}|${k.key}`;
    groups.set(id, [...(groups.get(id) ?? []), k]);
  }
  for (const [id, pts] of groups) {
    const [ccy, key] = id.split("|") as [MacroCcy, IndicatorKey];
    const ind = data[ccy][key];
    const last = ind?.points.at(-1)?.period ?? "";
    const have = new Set(ind?.points.map((p) => p.period));
    pts.sort((a, b) => a.period.localeCompare(b.period));
    // Never mix monthly and quarterly figures in one series.
    const like = shape(last || pts.at(-1)!.period);
    const add = pts.filter((p) => !have.has(p.period) && shape(p.period) === like);
    if (!add.length) continue;
    const points = [...(ind?.points ?? []), ...add.map((p) => ({ period: p.period, value: p.value }))].sort((a, b) => a.period.localeCompare(b.period));
    const isNewer = add.at(-1)!.period > last;
    if (ind) {
      ind.points = points;
      if (isNewer && !ind.source.includes(KEPT)) ind.source += KEPT;
    } else {
      data[ccy][key] = { key, points, source: add.at(-1)!.source.replace(KEPT, "") + KEPT };
    }
    if (isNewer) changed.push(`${ccy} ${key}`);
  }
  return changed;
}

/** The figures to keep after an update: about three years of every series (a year of weekly ones). */
export function keptRows(data: MacroData, n = 40): KeptPoint[] {
  const out: KeptPoint[] = [];
  for (const ccy of MACRO_CCYS) {
    for (const ind of Object.values(data[ccy])) {
      if (!ind) continue;
      for (const p of ind.points.slice(-n)) if (Number.isFinite(p.value)) out.push({ ccy, key: ind.key, period: p.period, value: p.value, source: ind.source.replace(KEPT, "") });
    }
  }
  return out;
}

/** Of the figures to keep, those that aren't saved yet or have been revised. */
export function changedRows(rows: KeptPoint[], saved: KeptPoint[]): { added: KeptPoint[]; revised: KeptPoint[] } {
  const old = new Map(saved.map((k) => [`${k.ccy}|${k.key}|${k.period}`, k.value]));
  const added: KeptPoint[] = [];
  const revised: KeptPoint[] = [];
  for (const r of rows) {
    const before = old.get(`${r.ccy}|${r.key}|${r.period}`);
    if (before === undefined) added.push(r);
    else if (before !== r.value) revised.push(r);
  }
  return { added, revised };
}
