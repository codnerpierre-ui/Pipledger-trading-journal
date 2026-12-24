import {
  ANNOUNCED_RATES,
  AREAS,
  RATE_CHANGES,
  changedRows,
  datedColumnPoints,
  monthlySteps,
  parseJapanDashboard,
  parseRbaCashRate,
  parseSnbCpi,
  snbPolicyPoints,
  valetPoints,
  parseEurostat,
  parseOns,
  parseSingleSdmxCsv,
  parseStatcan,
  qoq,
  MACRO_CCYS,
  diff,
  mom,
  parseFredCsv, parseFredJson, parseEstatCpi,
  parseSdmxCsv,
  parseSdmxJson,
  newer,
  toQuarter,
  withLatest,
  applyReleases,
  applyDecision,
  rateDecisions,
  type DecisionMemo,
  keptRows,
  mergeKept,
  type KeptPoint,
  officialFirst,
  parseEcbRate,
  yoy,
  type Indicator,
  type IndicatorKey,
  type MacroCcy,
  type MacroData,
  type Point,
} from "./macro";
import { loadCalendar, storedReleases } from "./calendar-feed";
import { db } from "./db";

const HEADERS = { "User-Agent": "PipLedger/1.0 (+https://pipledger.app)", Accept: "text/csv, application/vnd.sdmx.data+csv, */*" };

async function text(url: string, accept = HEADERS.Accept): Promise<string> {
  // A second try when the server is briefly unavailable (the BIS answers 503 now and then).
  for (let tryNo = 1; ; tryNo++) {
    const res = await fetch(url, { headers: { ...HEADERS, Accept: accept }, signal: AbortSignal.timeout(10_000), cache: "no-store" });
    if (res.ok) return res.text();
    if (res.status < 500 || tryNo === 2) throw new Error(`${new URL(url).host} ${res.status}`);
    await new Promise((r) => setTimeout(r, 1000));
  }
}

const since = (months: number) => {
  const d = new Date();
  d.setUTCMonth(d.getUTCMonth() - months);
  return d.toISOString().slice(0, 7);
};

const bisAreas = MACRO_CCYS.map((c) => AREAS[c].bis).join("+");

const errors: Record<string, string> = {};

/** The longest any one source may take, so a slow one can't use up the whole run and lose the others. */
const SOURCE_LIMIT = 25_000;

/** Each source on its own, so one being down only blanks its indicators. */
async function safe<T>(name: string, p: Promise<T>): Promise<T | null> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([p, new Promise<never>((_, no) => { timer = setTimeout(() => no(new Error("took too long")), SOURCE_LIMIT); })]);
  } catch (e) {
    console.error(`macro source ${name} failed`, e);
    errors[name] = (e as Error).message.slice(0, 120);
    return null;
  } finally {
    clearTimeout(timer);
  }
}

/**
 * An OECD dataset as series per area. Tries the OECD SDMX API, then the same
 * series mirrored on DBnomics (also free, no key) if OECD refuses the request.
 * `areaAt` is the position of the area code in the series key.
 */
async function oecd(flow: string, dataset: string, keys: string[], areaAt: number, startPeriod: string): Promise<Map<string, Point[]>> {
  // One SDMX key for all series: each dimension lists its values joined with "+".
  const parts = keys.map((k) => k.split("."));
  const key = parts[0].map((_, i) => [...new Set(parts.map((p) => p[i]))].join("+")).join(".");
  const [agency, id, version] = flow.split(",");
  const browser = "Mozilla/5.0 (compatible; PipLedger/1.0; +https://pipledger.app)";
  // The OECD API has answered some formats and headers with a 500, so try several,
  // SDMX-JSON first. Short waits: the DBnomics copy below still has to fit in the time allowed.
  const attempts: { name: string; url: string; headers: Record<string, string>; json: boolean }[] = [
    { name: "json", url: `https://sdmx.oecd.org/public/rest/data/${flow}/${key}?startPeriod=${startPeriod}&dimensionAtObservation=AllDimensions&format=jsondata`, headers: { "User-Agent": browser, Accept: "application/json" }, json: true },
    { name: "sdmx-csv", url: `https://sdmx.oecd.org/public/rest/data/${flow}/${key}?startPeriod=${startPeriod}`, headers: { "User-Agent": HEADERS["User-Agent"], Accept: "application/vnd.sdmx.data+csv;version=1.0.0" }, json: false },
  ];
  const tried: string[] = [];
  for (const a of attempts) {
    try {
      const res = await fetch(a.url, { headers: a.headers, signal: AbortSignal.timeout(5_000), cache: "no-store" });
      if (!res.ok) throw new Error(`${res.status}`);
      const map = a.json ? parseSdmxJson(await res.json()) : parseSdmxCsv(await res.text());
      if (map.size === 0) throw new Error("empty");
      return map;
    } catch (e) {
      tried.push(`${a.name} ${(e as Error).message.slice(0, 30)}`);
    }
  }
  console.error(`OECD ${dataset} failed (${tried.join(", ")}), trying DBnomics`);
  errors[`OECD ${dataset}`] = `OECD ${tried.join(" / ")}`;
  const ids = keys.map((k) => `OECD/${dataset}/${k}`).join(",");
  const res = await fetch(`https://api.db.nomics.world/v22/series?series_ids=${encodeURIComponent(ids)}&observations=1&format=json`, {
    headers: { ...HEADERS, Accept: "application/json" },
    signal: AbortSignal.timeout(12_000),
    cache: "no-store",
  });
  if (!res.ok) throw new Error(`DBnomics ${res.status}`);
  const json = (await res.json()) as { series?: { docs?: { series_code?: string; period?: string[]; value?: (number | string | null)[] }[] } };
  const map = new Map<string, Point[]>();
  for (const d of json.series?.docs ?? []) {
    const area = d.series_code?.split(".")[areaAt];
    if (!area || !d.period || !d.value) continue;
    const pts = d.period
      .map((p, i) => ({ period: p, value: Number(d.value![i]) }))
      .filter((p) => p.period >= startPeriod && Number.isFinite(p.value));
    if (pts.length) map.set(area, pts);
  }
  if (map.size === 0) throw new Error("DBnomics empty");
  return map;
}

/**
 * Eurostat dissemination API (JSON-stat), for the euro area. Bulgaria joined in 2026,
 * so the aggregate is EA21; some tables still only have EA20.
 */
async function eurostat(dataset: string, params: Record<string, string>, since: string): Promise<Point[]> {
  for (const geo of ["EA21", "EA20"]) {
    const q = new URLSearchParams({ ...params, geo, sinceTimePeriod: since, lang: "EN" });
    const res = await fetch(`https://ec.europa.eu/eurostat/api/dissemination/statistics/1.0/data/${dataset}?${q}`, {
      headers: { ...HEADERS, Accept: "application/json" },
      signal: AbortSignal.timeout(15_000),
      cache: "no-store",
    });
    if (!res.ok) continue;
    const pts = parseEurostat(await res.json());
    if (pts.length) return pts;
  }
  throw new Error(`Eurostat ${dataset} empty`);
}

/** One Eurostat series with the geography given (some tables use "EA", the changing composition). */
async function eurostatGeo(dataset: string, params: Record<string, string>, since: string): Promise<Point[]> {
  const q = new URLSearchParams({ ...params, sinceTimePeriod: since, lang: "EN" });
  const res = await fetch(`https://ec.europa.eu/eurostat/api/dissemination/statistics/1.0/data/${dataset}?${q}`, {
    headers: { ...HEADERS, Accept: "application/json" },
    signal: AbortSignal.timeout(15_000),
    cache: "no-store",
  });
  if (!res.ok) throw new Error(`Eurostat ${dataset} ${res.status}`);
  const pts = parseEurostat(await res.json());
  if (!pts.length) throw new Error(`Eurostat ${dataset} empty`);
  return pts;
}

/** UK Office for National Statistics time series (JSON, no key). */
async function ons(path: string, freq: "months" | "quarters", since: string): Promise<Point[]> {
  const res = await fetch(`https://www.ons.gov.uk/${path}/data`, { headers: { ...HEADERS, Accept: "application/json" }, signal: AbortSignal.timeout(15_000), cache: "no-store" });
  if (!res.ok) throw new Error(`ONS ${res.status}`);
  const pts = parseOns(await res.json(), freq).filter((p) => p.period >= since);
  if (!pts.length) throw new Error("ONS empty");
  return pts;
}

/** Statistics Canada web data service (JSON, no key). */
async function statcan(vectors: number[], from: string) {
  const ids = vectors.map((v) => `"${v}"`).join(",");
  const to = new Date().toISOString().slice(0, 10);
  const res = await fetch(`https://www150.statcan.gc.ca/t1/wds/rest/getDataFromVectorByReferencePeriodRange?vectorIds=${ids}&startRefPeriod=${from}&endReferencePeriod=${to}`, {
    headers: { ...HEADERS, Accept: "application/json" },
    signal: AbortSignal.timeout(15_000),
    cache: "no-store",
  });
  if (!res.ok) throw new Error(`StatCan ${res.status}`);
  const map = parseStatcan(await res.json());
  if (map.size === 0) throw new Error("StatCan empty");
  return map;
}

/** Australian Bureau of Statistics data API (SDMX, no key). */
async function abs(flowKey: string, since: string): Promise<Point[]> {
  const res = await fetch(`https://data.api.abs.gov.au/rest/data/${flowKey}?startPeriod=${since}&format=csvfile`, { headers: { ...HEADERS, Accept: "*/*" }, signal: AbortSignal.timeout(15_000), cache: "no-store" });
  if (!res.ok) throw new Error(`ABS ${res.status}`);
  const pts = parseSingleSdmxCsv(await res.text());
  if (!pts.length) throw new Error("ABS empty");
  return pts;
}

/**
 * Japan's CPI (all items, whole country, y/y) from the Statistics Bureau's e-Stat API, out the morning
 * it's published (the BIS set runs two months behind and the calendar only lists core CPI).
 * Needs a free e-Stat application ID in ESTAT_APP_ID. Table 0004052037 is the 2025-base CPI.
 */
async function estatJapanCpi(): Promise<Point[]> {
  const appId = process.env.ESTAT_APP_ID;
  if (!appId) throw new Error("needs ESTAT_APP_ID");
  const q = new URLSearchParams({ appId, statsDataId: "0004052037", cdCat01: "0001", lvArea: "1", metaGetFlg: "Y", cntGetFlg: "N", sectionHeaderFlg: "1", replaceSpChars: "2" });
  const res = await fetch(`https://api.e-stat.go.jp/rest/3.0/app/json/getStatsData?${q}`, { headers: { ...HEADERS, Accept: "application/json" }, signal: AbortSignal.timeout(15_000), cache: "no-store" });
  if (!res.ok) throw new Error(`e-Stat ${res.status}`);
  const j = (await res.json()) as { GET_STATS_DATA?: { RESULT?: { STATUS?: number; ERROR_MSG?: string } } };
  const status = Number(j.GET_STATS_DATA?.RESULT?.STATUS ?? -1);
  if (status !== 0) throw new Error(`e-Stat status ${status}: ${String(j.GET_STATS_DATA?.RESULT?.ERROR_MSG ?? "").slice(0, 80)}`);
  const pts = parseEstatCpi(j);
  if (!pts.length) throw new Error("e-Stat CPI empty");
  return pts;
}

/**
 * A FRED series. With FRED_API_KEY, St. Louis Fed's API (the graph CSV refuses servers: 403); without it,
 * or if the API fails, the graph CSV.
 */
async function fred(id: string, from: string): Promise<Point[]> {
  const key = process.env.FRED_API_KEY;
  if (key) {
    try {
      const q = new URLSearchParams({ series_id: id, api_key: key, file_type: "json", observation_start: from });
      const res = await fetch(`https://api.stlouisfed.org/fred/series/observations?${q}`, { headers: { ...HEADERS, Accept: "application/json" }, signal: AbortSignal.timeout(12_000), cache: "no-store" });
      if (!res.ok) throw new Error(`FRED API ${id} ${res.status}`);
      const pts = parseFredJson(await res.json());
      if (pts.length) return pts;
      throw new Error(`FRED API ${id} empty`);
    } catch (e) {
      try {
        return parseFredCsv(await text(`https://fred.stlouisfed.org/graph/fredgraph.csv?id=${id}&cosd=${from}`));
      } catch {
        throw e;
      }
    }
  }
  return parseFredCsv(await text(`https://fred.stlouisfed.org/graph/fredgraph.csv?id=${id}&cosd=${from}`));
}

/** Australia's cash rate target: the Reserve Bank's decisions page, or its daily table. */
async function rbaCashRate(): Promise<Point[]> {
  const tries: (() => Promise<Point[]>)[] = [
    async () => parseRbaCashRate(await text("https://www.rba.gov.au/statistics/cash-rate/", "text/html, */*")),
    async () => datedColumnPoints(await text("https://www.rba.gov.au/statistics/tables/csv/f1-data.csv"), "FIRMMCRTD"),
  ];
  const fails: string[] = [];
  for (const t of tries) {
    try {
      const pts = await t();
      if (pts.length) return pts;
      fails.push("no rows");
    } catch (e) {
      fails.push(e instanceof Error ? e.message : "failed");
    }
  }
  throw new Error(fails.join(" / "));
}

/** A series that must have figures: an empty answer counts as the source failing, so it shows in the errors. */
const some = (pts: Point[]): Point[] => {
  if (!pts.length) throw new Error("no figures");
  return pts;
};

/**
 * Policy rates published by the central banks themselves, which have a new rate the day it
 * takes effect (the BIS set catches up about a week later), with their past months, so the page
 * doesn't depend on the BIS site. Each on its own: one failing leaves that currency on the BIS
 * figure. The Fed's comes from FRED; Japan and New Zealand have no open feed, so the BIS set,
 * the announced decisions and the economic calendar cover them.
 */
async function officialRates(from: string): Promise<{ latest: Partial<Record<MacroCcy, Point>>; monthly: Partial<Record<MacroCcy, Point[]>> }> {
  // The Bank of England database wants "01/Sep/2026".
  const mon = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"][Number(from.slice(5, 7)) - 1];
  const boeFrom = `01/${mon}/${from.slice(0, 4)}`;
  const recent = new Date(Date.now() - 120 * 86_400_000).toISOString().slice(0, 10);
  const [cad, chf, eur, aud, gbp] = await Promise.all([
    safe("Bank of Canada", text(`https://www.bankofcanada.ca/valet/observations/V39079/json?start_date=${from}-01`, "application/json").then((t) => some(valetPoints(JSON.parse(t))))),
    safe("SNB", text(`https://data.snb.ch/api/cube/snbgwdzid/data/csv/en?fromDate=${from}-01`).then((t) => some(snbPolicyPoints(t)))),
    safe("ECB", text(`https://data-api.ecb.europa.eu/service/data/FM/D.U2.EUR.4F.KR.DFR.LEV?startPeriod=${recent}&format=csvdata`).then(parseEcbRate)),
    safe("RBA", rbaCashRate()),
    safe("Bank of England", text(`https://www.bankofengland.co.uk/boeapps/database/_iadb-fromshowcolumns.asp?csv.x=yes&Datefrom=${boeFrom}&Dateto=now&SeriesCodes=IUDBEDR&CSVF=TN&UsingCodes=Y&VPD=Y&VFD=N`).then((t) => some(datedColumnPoints(t, "IUDBEDR")))),
  ]);
  const latest: Partial<Record<MacroCcy, Point>> = {};
  const monthly: Partial<Record<MacroCcy, Point[]>> = {};
  const thisMonth = new Date().toISOString().slice(0, 7);
  for (const [c, pts] of [["CAD", cad], ["CHF", chf], ["AUD", aud], ["GBP", gbp]] as const) {
    if (!pts) continue;
    latest[c] = [...pts].sort((a, b) => a.period.localeCompare(b.period)).at(-1);
    monthly[c] = monthlySteps(pts, from, thisMonth);
  }
  if (eur) latest.EUR = eur;
  for (const [c, pts] of Object.entries(RATE_CHANGES) as [MacroCcy, Point[]][]) {
    monthly[c] = monthlySteps(pts, from > pts[0].period ? from : pts[0].period, pts.at(-1)!.period);
  }
  // Banks with no open feed: their last announced decision, until the BIS set has it.
  for (const [c, p] of Object.entries(ANNOUNCED_RATES) as [MacroCcy, Point][]) latest[c] ??= p;
  return { latest, monthly };
}

const BANK_SOURCE: Partial<Record<MacroCcy, string>> = {
  CAD: "Bank of Canada", CHF: "Swiss National Bank", EUR: "European Central Bank (deposit facility rate)", AUD: "Reserve Bank of Australia", GBP: "Bank of England",
  NZD: "Reserve Bank of New Zealand (announced decision)", JPY: "Bank of Japan (announced decision)",
};

/** Japan's CPI (all items, whole country, y/y) from the Statistics Dashboard API, which needs no key: 2025 base, then 2020 for earlier months. */
async function japanCpi(from: string): Promise<Point[]> {
  const codes = ["0703010601010030000", "0703010501010030000"];
  const q = new URLSearchParams({ Lang: "EN", IndicatorCode: codes.join(","), Cycle: "1", RegionalRank: "2", IsSeasonalAdjustment: "1", TimeFrom: `${from.replace("-", "")}00` });
  return some(parseJapanDashboard(JSON.parse(await text(`https://dashboard.e-stat.go.jp/api/1.0/Json/getData?${q}`, "application/json")), codes));
}

/** Japan's CPI: e-Stat when its application ID is set, otherwise (or if it fails) the Statistics Dashboard. */
async function japanCpiAny(from: string): Promise<Point[]> {
  if (process.env.ESTAT_APP_ID) {
    try {
      return await estatJapanCpi();
    } catch (e) {
      console.error("e-Stat Japan CPI failed, using the Statistics Dashboard", e);
    }
  }
  return japanCpi(from);
}

/** The ECB's main refinancing rate by month (the month's last value; this month's is the latest day). */
async function ecbMainRate(from: string): Promise<Point[]> {
  const fails: string[] = [];
  for (const freq of ["D", "B"]) {
    try {
      const byArea = parseSdmxCsv(await text(`https://data-api.ecb.europa.eu/service/data/FM/${freq}.U2.EUR.4F.KR.MRR_FR.LEV?startPeriod=${from}&format=csvdata`));
      const days = byArea.get("U2") ?? [...byArea.values()][0] ?? [];
      const month = new Map<string, number>();
      for (const p of days) month.set(p.period.slice(0, 7), p.value);
      // The series only has the days the rate changed: fill the months in between.
      const out = monthlySteps([...month].map(([period, value]) => ({ period, value })), from.slice(0, 7), new Date().toISOString().slice(0, 7));
      if (out.length) return out;
      fails.push(`${freq}: no rows`);
    } catch (e) {
      fails.push(`${freq}: ${e instanceof Error ? e.message : "failed"}`);
    }
  }
  throw new Error(fails.join(" / "));
}

/**
 * Australia's complete monthly CPI (ABS, since November 2025): annual change, all groups,
 * weighted average of the eight capitals. The BIS set only has quarterly figures.
 */
async function absMonthlyCpi(since: string): Promise<Point[]> {
  const tries: [string, boolean][] = [
    ["ABS,CPI,2.0.0/3.10001.10.50.M", false],
    ["ABS,CPI/3.10001.10.50.M", false],
    ["ABS,CPI,2.0.0/1.10001.10.50.M", true], // index: annual change worked out here
  ];
  const fails: string[] = [];
  for (const [key, index] of tries) {
    try {
      const pts = (await abs(key, index ? `${Number(since.slice(0, 4)) - 1}${since.slice(4)}` : since)).filter((p) => /^\d{4}-\d{2}$/.test(p.period));
      const out = index ? yoy(pts) : pts;
      if (out.length) return out;
      fails.push(`${key} no monthly rows`);
    } catch (e) {
      fails.push(`${key} ${e instanceof Error ? e.message : "failed"}`);
    }
  }
  throw new Error(fails.join(" / "));
}

/** Everything the Macro page shows, for all eight currencies. */
export async function macroData(opts: { months?: number; history?: boolean } = {}): Promise<{ data: MacroData; sources: { name: string; ok: boolean }[]; errors: Record<string, string>; fresh: string[] }> {
  // The Macro page needs the last couple of years; the economic data charts (history) go back a decade.
  const start = since(opts.months ?? 30);
  const tail = (pts: Point[], n: number) => (opts.history ? pts : pts.slice(-n));
  const calendar = safe("Economic calendar", loadCalendar());
  const official = officialRates(start);
  const stored = safe("Stored releases", storedReleases());
  const keptP = safe("Kept figures", db.macroPoint.findMany() as Promise<KeptPoint[]>);
  const [rateM, rateD, cpi, unemp, unempQ, gdp, usCpi, usCore, usPce, usNfp, usRetail, usClaims, usPpi, usUnemp, usGdp, usRate, euUnemp, euHicp, euGdp, ukUnemp, ukGdp, ca, auUnemp, auGdp, jpUnemp, jpGdp, chUnemp, chGdp, nzUnemp, auCpi, euMro, jpCpi, ukCpi, chCpi, auUnempFred] = await Promise.all([
    safe("BIS policy rates", text(`https://stats.bis.org/api/v1/data/WS_CBPOL/M.${bisAreas}/all?startPeriod=${start}&format=csv`).then(parseSdmxCsv)),
    safe("BIS policy rates (daily)", text(`https://stats.bis.org/api/v1/data/WS_CBPOL/D.${bisAreas}/all?lastNObservations=1&format=csv`).then(parseSdmxCsv)),
    safe("BIS CPI", text(`https://stats.bis.org/api/v1/data/WS_LONG_CPI/M.${bisAreas}.771/all?startPeriod=${start}&format=csv`).then(parseSdmxCsv)),
    safe("OECD unemployment", oecd("OECD.SDD.TPS,DSD_LFS@DF_IALFS_UNE_M,1.0", "DSD_LFS@DF_IALFS_UNE_M",
      (["GBP", "JPY", "AUD", "CAD"] as const).map((c) => `${AREAS[c].oecd}.UNE_LF_M.PT_LF_SUB._Z.Y._T.Y_GE15._Z.M`), 0, start)),
    // New Zealand and Switzerland publish unemployment quarterly.
    safe("OECD unemployment (quarterly)", oecd("OECD.SDD.TPS,DSD_LFS@DF_IALFS_UNE_M,1.0", "DSD_LFS@DF_IALFS_UNE_M",
      (["NZD", "CHF"] as const).map((c) => `${AREAS[c].oecd}.UNE_LF_M.PT_LF_SUB._Z.Y._T.Y_GE15._Z.Q`), 0, `${Number(start.slice(0, 4)) - 1}`)),
    safe("OECD GDP", oecd("OECD.SDD.NAD,DSD_NAMAIN1@DF_QNA_EXPENDITURE_GROWTH_OECD,1.1", "DSD_NAMAIN1@DF_QNA_EXPENDITURE_GROWTH_OECD",
      // Euro area comes from Eurostat and the US from FRED.
      MACRO_CCYS.filter((c) => c !== "USD" && c !== "EUR").map((c) => `Q.Y.${AREAS[c].oecd}.S1.S1.B1GQ._Z._Z._Z.PC.L.G1.T0102`), 2, `${Number(start.slice(0, 4)) - 1}`)),
    safe("FRED CPI", fred("CPIAUCSL", `${Number(start.slice(0, 4)) - 1}${start.slice(4)}-01`)),
    safe("FRED core CPI", fred("CPILFESL", `${Number(start.slice(0, 4)) - 1}${start.slice(4)}-01`)),
    safe("FRED core PCE", fred("PCEPILFE", `${Number(start.slice(0, 4)) - 1}${start.slice(4)}-01`)),
    safe("FRED payrolls", fred("PAYEMS", `${start}-01`)),
    safe("FRED retail sales", fred("RSAFS", `${start}-01`)),
    safe("FRED jobless claims", fred("ICSA", `${opts.history ? start : since(12)}-01`)),
    safe("FRED PPI", fred("PPIFIS", `${Number(start.slice(0, 4)) - 1}${start.slice(4)}-01`)),
    safe("FRED unemployment", fred("UNRATE", `${start}-01`)),
    safe("FRED GDP", fred("A191RL1Q225SBEA", `${Number(start.slice(0, 4)) - 1}-01-01`)),
    safe("FRED fed funds target", fred("DFEDTARU", `${start}-01`)),
    safe("Eurostat unemployment", eurostat("une_rt_m", { s_adj: "SA", age: "TOTAL", sex: "T", unit: "PC_ACT" }, start)),
    // HICP annual rate for the euro area, including the flash estimate (prc_hicp_manr was discontinued).
    safe("Eurostat HICP", eurostatGeo("prc_hicp_minr", { unit: "RCH_A", coicop18: "TOTAL", geo: "EA" }, start)),
    safe("Eurostat GDP", eurostat("namq_10_gdp", { unit: "CLV_PCH_PRE", s_adj: "SCA", na_item: "B1GQ" }, `${Number(start.slice(0, 4)) - 1}-Q1`)),
    safe("ONS unemployment", ons("employmentandlabourmarket/peoplenotinwork/unemployment/timeseries/mgsx/lms", "months", start)),
    // The first-estimate release (pn2) comes out about six weeks before the full national accounts (qna).
    safe("ONS GDP", ons("economy/grossdomesticproductgdp/timeseries/ihyq/pn2", "quarters", `${Number(start.slice(0, 4)) - 1}`)
      .catch(() => ons("economy/grossdomesticproductgdp/timeseries/ihyq/qna", "quarters", `${Number(start.slice(0, 4)) - 1}`))),
    // 2062815: unemployment rate, 15+, SA. 62305752: real GDP, chained 2017 dollars, SAAR.
    // Unemployment rate, real GDP, and the all-items CPI index (for y/y; the calendar only carries m/m for Canada).
    safe("StatCan", statcan([2062815, 62305752, 41690973], `${Number(start.slice(0, 4)) - 2}-01-01`)),
    // Unemployment rate, persons 15+, seasonally adjusted, Australia, monthly.
    safe("ABS unemployment", abs("ABS,LF,1.0.0/M13.3.1599.20.AUS.M", start)),
    // GDP, chain volume, % change on the quarter, seasonally adjusted.
    safe("ABS GDP", abs("ABS,ANA_AGG,1.0.0/M2.GPM.20.AUS.Q", `${Number(start.slice(0, 4)) - 1}-Q1`)),
    // The OECD API refuses requests from our servers, and its DBnomics mirror runs months
    // behind, so these come from FRED's copies (OECD harmonised rates, national GDP levels).
    safe("FRED Japan unemployment", fred("LRHUTTTTJPM156S", `${start}-01`)),
    safe("FRED Japan GDP", fred("JPNRGDPEXP", `${Number(start.slice(0, 4)) - 1}-01-01`)),
    safe("FRED Switzerland unemployment", fred("LRHUTTTTCHQ156S", `${Number(start.slice(0, 4)) - 1}-01-01`)),
    safe("FRED Switzerland GDP", fred("CLVMNACSCAB1GQCH", `${Number(start.slice(0, 4)) - 1}-01-01`)),
    safe("FRED New Zealand unemployment", fred("LRHUTTTTNZQ156S", `${Number(start.slice(0, 4)) - 1}-01-01`)),
    safe("ABS monthly CPI", absMonthlyCpi(start)),
    safe("ECB main refinancing rate", ecbMainRate(`${start}-01`)),
    safe("Japan CPI", japanCpiAny(start)),
    // Out the morning of the release, weeks before the BIS set: UK CPI (ONS) and Swiss CPI (SNB data portal).
    safe("ONS CPI", ons("economy/inflationandpriceindices/timeseries/d7g7/mm23", "months", start)),
    safe("SNB CPI", text(`https://data.snb.ch/api/cube/plkopr/data/json/en?fromDate=${start}`, "application/json").then((t) => some(parseSnbCpi(JSON.parse(t))))),
    // Only used when the ABS is down.
    safe("FRED Australia unemployment", fred("LRHUTTTTAUM156S", `${start}-01`)),
  ]);

  const data = Object.fromEntries(MACRO_CCYS.map((c) => [c, {}])) as MacroData;
  const banks = await official;
  const put = (c: MacroCcy, key: IndicatorKey, points: Point[] | undefined, source: string) => {
    if (points && points.length) data[c][key] = { key, points, source } satisfies Indicator;
  };

  for (const c of MACRO_CCYS) {
    const { bis, oecd } = AREAS[c];
    const bisDay = rateD?.get(bis)?.at(-1);
    const latest = officialFirst(bisDay, banks.latest[c]);
    const fromBank = latest != null && latest === banks.latest[c] && (!bisDay || latest.value !== bisDay.value || latest.period > bisDay.period);
    const bisMonths = rateM?.get(bis);
    put(c, "rate", withLatest(bisMonths ?? banks.monthly[c] ?? [], latest),
      !bisMonths && BANK_SOURCE[c] ? BANK_SOURCE[c]! : fromBank ? `BIS central bank policy rates · latest from the ${BANK_SOURCE[c]}` : "BIS central bank policy rates");
    if (c !== "USD") put(c, "cpi", cpi?.get(bis), "BIS consumer prices");
    if (c === "USD") continue;
    put(c, "unemployment", unemp?.get(oecd) ?? unempQ?.get(oecd), "OECD labour statistics");
    put(c, "gdp", (gdp?.get(oecd) ? tail(gdp.get(oecd)!, 12) : undefined), "OECD quarterly national accounts");
  }
  // The euro's headline rate is the ECB's main refinancing rate, the one the economic calendar
  // (and most traders) quote; the BIS set carries the deposit rate since September 2024.
  if (euMro?.length) put("EUR", "rate", euMro, "European Central Bank (main refinancing rate)");
  // National statistics offices publish sooner than the OECD sets.
  put("GBP", "unemployment", ukUnemp ?? undefined, "Office for National Statistics");
  put("GBP", "gdp", (ukGdp ? tail(ukGdp, 12) : undefined), "Office for National Statistics");
  put("CAD", "unemployment", ca?.get(2062815)?.map((p) => ({ period: p.period.slice(0, 7), value: p.value })), "Statistics Canada");
  put("CAD", "gdp", ca?.get(62305752) ? tail(qoq(ca.get(62305752)!), 12) : undefined, "Statistics Canada");
  // Statistics Canada's CPI is out the morning of the release (the BIS set takes weeks, and the
  // calendar only carries m/m for Canada): y/y from the all-items index, as StatCan publishes it.
  const caCpi = ca?.get(41690973);
  const caYoy = caCpi?.length ? yoy(caCpi.map((p) => ({ period: p.period.slice(0, 7), value: p.value }))) : [];
  if (caYoy.length && caYoy.at(-1)!.period >= (data.CAD.cpi?.points.at(-1)?.period ?? "")) put("CAD", "cpi", tail(caYoy, 25), "Statistics Canada");
  put("AUD", "unemployment", auUnemp ?? undefined, "Australian Bureau of Statistics");
  // Monthly CPI from the ABS beats the BIS set's quarterly figure repeated across months.
  if (auCpi?.length && auCpi.at(-1)!.period >= (data.AUD.cpi?.points.at(-1)?.period ?? "")) put("AUD", "cpi", tail(auCpi, 25), "Australian Bureau of Statistics (monthly CPI)");
  // Whichever is more recent: the OECD set or the national / FRED series.
  const prefer = (c: MacroCcy, key: IndicatorKey, pts: Point[] | null | undefined, source: string) => {
    const best = newer(data[c][key]?.points, pts ?? undefined);
    if (best && best !== data[c][key]?.points) put(c, key, best, source);
  };
  prefer("AUD", "gdp", (auGdp ? tail(auGdp, 12) : undefined), "Australian Bureau of Statistics");
  // Japan's CPI from the Statistics Bureau beats the BIS set, which runs two months behind.
  if (jpCpi?.length && jpCpi.at(-1)!.period >= (data.JPY.cpi?.points.at(-1)?.period ?? "")) {
    // Keep the BIS months before the e-Stat table starts, so the chart's history stays whole.
    const first = jpCpi[0].period;
    const merged = [...(data.JPY.cpi?.points ?? []).filter((p) => p.period < first), ...jpCpi.filter((p) => p.period >= start)];
    put("JPY", "cpi", tail(merged, 25), "Statistics Bureau of Japan");
  }
  // The same for the UK and Switzerland, straight from their statistics.
  const cpiFirst = (c: MacroCcy, pts: Point[] | null, source: string) => {
    if (pts?.length && pts.at(-1)!.period >= (data[c].cpi?.points.at(-1)?.period ?? "")) put(c, "cpi", tail(pts, 25), source);
  };
  cpiFirst("GBP", ukCpi, "Office for National Statistics");
  cpiFirst("CHF", chCpi, "Swiss National Bank data portal (Federal Statistical Office)");
  prefer("AUD", "unemployment", auUnempFred?.map((p) => ({ period: p.period.slice(0, 7), value: p.value })), "OECD harmonised rate via FRED");
  prefer("JPY", "unemployment", jpUnemp?.map((p) => ({ period: p.period.slice(0, 7), value: p.value })), "OECD harmonised rate via FRED");
  prefer("JPY", "gdp", jpGdp ? tail(qoq(jpGdp), 12) : undefined, "Cabinet Office via FRED");
  prefer("CHF", "unemployment", chUnemp?.map((p) => ({ period: toQuarter(p.period), value: p.value })), "OECD harmonised rate via FRED");
  prefer("CHF", "gdp", chGdp ? tail(qoq(chGdp), 12) : undefined, "SECO via FRED (Eurostat)");
  prefer("NZD", "unemployment", nzUnemp?.map((p) => ({ period: toQuarter(p.period), value: p.value })), "OECD harmonised rate via FRED");
  // Euro area: Eurostat publishes sooner than the OECD sets.
  put("EUR", "unemployment", euUnemp ?? undefined, "Eurostat");
  put("EUR", "gdp", (euGdp ? tail(euGdp, 12) : undefined), "Eurostat");
  put("EUR", "cpi", (euHicp ? tail(euHicp, 25) : undefined), "Eurostat HICP (latest month is the flash estimate)");
  // US: FRED is quicker than the international sets.
  // Fed funds: the upper bound of the target range (how traders quote it), month-end values plus today's.
  if (usRate?.length) {
    const monthly = new Map<string, number>();
    for (const p of usRate) monthly.set(p.period.slice(0, 7), p.value);
    put("USD", "rate", [...monthly].map(([period, value]) => ({ period, value })), "Federal Reserve via FRED (target range upper bound)");
  }
  put("USD", "unemployment", usUnemp?.map((p) => ({ period: p.period.slice(0, 7), value: p.value })), "BLS via FRED");
  put("USD", "gdp", usGdp?.map((p) => ({ period: `${p.period.slice(0, 4)}-Q${Math.floor(Number(p.period.slice(5, 7)) / 3) + 1}`, value: p.value })).slice(opts.history ? 0 : -12), "BEA via FRED (annualised)");
  put("USD", "cpi", usCpi ? tail(yoy(usCpi), 25) : (cpi?.get("US") ?? undefined), usCpi ? "BLS via FRED" : "BIS consumer prices");
  put("USD", "coreCpi", usCore ? tail(yoy(usCore), 25) : undefined, "BLS via FRED");
  put("USD", "corePce", usPce ? tail(yoy(usPce), 25) : undefined, "BEA via FRED");
  put("USD", "nfp", usNfp ? tail(diff(usNfp), 25) : undefined, "BLS via FRED");
  put("USD", "ppi", usPpi ? tail(yoy(usPpi), 25) : undefined, "BLS via FRED (final demand)");
  put("USD", "retail", usRetail ? tail(mom(usRetail), 25) : undefined, "Census Bureau via FRED");
  put("USD", "claims", usClaims ? usClaims.map((p) => ({ period: p.period, value: p.value / 1000 })) : undefined, "Department of Labor via FRED");

  // Figures saved by earlier updates, for any source that is down or behind today. Before the
  // releases below, so those chain on from the latest figure known.
  const kept = mergeKept(data, (await keptP) ?? []);

  // Releases and rate decisions the official series haven't caught up with yet.
  // Stored releases from past weeks come first, so a series that lags by a few months
  // is chained forward month by month; this week's feed adds the newest.
  const feed = await calendar;
  const past = (await stored) ?? [];
  const seen = new Set((feed?.events ?? []).map((e) => e.id));
  const releases = [...past.filter((e) => !seen.has(e.id)), ...(feed?.events ?? [])];
  const fresh = [...new Set(applyReleases(data, releases))];
  // Rate decisions the day they're announced (the banks' own series only change when the new rate takes effect).
  try {
    const memoRow = await db.appSetting.findUnique({ where: { key: DECISIONS_KEY } });
    const memos = (memoRow ? JSON.parse(memoRow.value) : {}) as Record<string, DecisionMemo>;
    let changed = false;
    const now = Date.now();
    for (const d of rateDecisions(releases, now)) {
      const ind = data[d.ccy].rate;
      if (!ind) continue;
      const known = memos[d.ccy]?.id === d.id ? memos[d.ccy] : undefined;
      if (!known && now - Date.parse(`${d.day}T23:59:59Z`) > 4 * 86_400_000) continue; // too late to tell what the rate was before
      const r = applyDecision(ind, d, known);
      if (r.memo && JSON.stringify(r.memo) !== JSON.stringify(memos[d.ccy])) { memos[d.ccy] = r.memo; changed = true; }
      if (r.applied) {
        ind.source += ` · decision of ${d.day} (takes effect in the following days)`;
        fresh.push(`${d.ccy} rate`);
      }
    }
    if (changed) {
      const value = JSON.stringify(memos);
      await db.appSetting.upsert({ where: { key: DECISIONS_KEY }, create: { key: DECISIONS_KEY, value }, update: { value } });
    }
  } catch (e) {
    errors["Rate decisions"] = e instanceof Error ? e.message : "failed";
  }
  if (kept.length) fresh.push(...kept.map((k) => `${k} (kept)`));

  const sources = [
    { name: "BIS", ok: Boolean(rateM || cpi) },
    { name: "OECD", ok: Boolean(unemp || unempQ || gdp) },
    { name: "Eurostat", ok: Boolean(euUnemp || euGdp || euHicp) },
    { name: "ONS", ok: Boolean(ukUnemp || ukGdp) },
    { name: "StatCan", ok: Boolean(ca) },
    { name: "ABS", ok: Boolean(auUnemp || auGdp || auCpi) },
    { name: "FRED", ok: Boolean(usCpi || usNfp) },
    { name: "Central banks", ok: Object.keys(banks.monthly).length > Object.keys(RATE_CHANGES).length },
    { name: "Economic calendar", ok: Boolean(feed) },
  ];
  const failed = { ...errors };
  for (const k of Object.keys(errors)) delete errors[k];
  return { data, sources, errors: failed, fresh };
}

const DECISIONS_KEY = "macro-rate-decisions";
const SNAPSHOT_KEY = "macro-snapshot";
const CLAIM_KEY = "macro-refresh";
const REFRESH_MS = 30 * 60_000;

export interface MacroSnapshot { data: MacroData; sources: { name: string; ok: boolean }[]; errors: Record<string, string>; fresh: string[]; fetchedAt: string }

/** The Macro page figures as last saved by keepMacro, with any release from the calendar since then added. */
export async function savedMacro(): Promise<MacroSnapshot | null> {
  try {
    const row = await db.appSetting.findUnique({ where: { key: SNAPSHOT_KEY } });
    if (!row) return null;
    const snap = JSON.parse(row.value) as MacroSnapshot;
    if (!snap?.data || !MACRO_CCYS.every((c) => snap.data[c])) return null;
    try {
      snap.fresh = [...new Set([...snap.fresh, ...applyReleases(snap.data, await storedReleases(10))])];
    } catch (e) {
      console.error("macro releases failed", e);
    }
    return snap;
  } catch (e) {
    console.error("macro snapshot failed", e);
    return null;
  }
}

/** Is it time for keepMacro to run again? */
export const macroIsOld = (fetchedAt: string, now = Date.now()) => !(now - Date.parse(fetchedAt) < REFRESH_MS);

let lastKeep = 0;
/**
 * Refresh the Macro page figures about every half hour: read every source, keep about three years
 * of each series (policy rates included), and save the whole page ready to serve. The page then
 * opens at once, moves forward on its own, and never loses a figure because a source is down.
 * Run by the cron, and by the page itself when the saved figures are old.
 */
export async function keepMacro(): Promise<{ ran: boolean; series?: number; kept?: number; failed?: string[] }> {
  const soon = REFRESH_MS - 5 * 60_000;
  if (Date.now() - lastKeep < soon) return { ran: false };
  const claim = await db.appSetting.findUnique({ where: { key: CLAIM_KEY }, select: { updatedAt: true } });
  if (claim && Date.now() - claim.updatedAt.getTime() < soon) { lastKeep = claim.updatedAt.getTime(); return { ran: false }; }
  lastKeep = Date.now();
  const stamp = new Date().toISOString();
  await db.appSetting.upsert({ where: { key: CLAIM_KEY }, create: { key: CLAIM_KEY, value: stamp }, update: { value: stamp } });

  const result = await macroData();
  const rows = keptRows(result.data);
  if (!rows.length) return { ran: true, series: 0, kept: 0, failed: Object.keys(result.errors) };
  const value = JSON.stringify({ ...result, fetchedAt: new Date().toISOString() } satisfies MacroSnapshot);
  await db.appSetting.upsert({ where: { key: SNAPSHOT_KEY }, create: { key: SNAPSHOT_KEY, value }, update: { value } });

  // Only write what is new or revised.
  const saved = (await db.macroPoint.findMany()) as KeptPoint[];
  const { added, revised } = changedRows(rows, saved);
  if (added.length) await db.macroPoint.createMany({ data: added, skipDuplicates: true });
  if (revised.length) {
    await db.$transaction(revised.map((r) => db.macroPoint.update({
      where: { ccy_key_period: { ccy: r.ccy, key: r.key, period: r.period } },
      data: { value: r.value, source: r.source },
    })));
  }
  // Older than the charts on the page need.
  await db.macroPoint.deleteMany({ where: { period: { lt: since(66) } } });
  return { ran: true, series: new Set(rows.map((r) => `${r.ccy}|${r.key}`)).size, kept: added.length + revised.length, failed: Object.keys(result.errors) };
}
