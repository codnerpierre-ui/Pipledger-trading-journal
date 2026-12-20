import {
  ANNOUNCED_RATES,
  AREAS,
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
  parseDatedColumn,
  parseEcbRate,
  parseSnbPolicy,
  parseValet,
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

async function text(url: string): Promise<string> {
  const res = await fetch(url, { headers: HEADERS, signal: AbortSignal.timeout(12_000), cache: "no-store" });
  if (!res.ok) throw new Error(`${new URL(url).host} ${res.status}`);
  return res.text();
}

const since = (months: number) => {
  const d = new Date();
  d.setUTCMonth(d.getUTCMonth() - months);
  return d.toISOString().slice(0, 7);
};

const bisAreas = MACRO_CCYS.map((c) => AREAS[c].bis).join("+");

const errors: Record<string, string> = {};

/** Each source on its own, so one being down only blanks its indicators. */
async function safe<T>(name: string, p: Promise<T>): Promise<T | null> {
  try {
    return await p;
  } catch (e) {
    console.error(`macro source ${name} failed`, e);
    errors[name] = (e as Error).message.slice(0, 120);
    return null;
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
  // SDMX-JSON first. It can also take a while to answer.
  const attempts: { name: string; url: string; headers: Record<string, string>; json: boolean }[] = [
    { name: "json", url: `https://sdmx.oecd.org/public/rest/data/${flow}/${key}?startPeriod=${startPeriod}&dimensionAtObservation=AllDimensions&format=jsondata`, headers: { "User-Agent": browser, Accept: "application/json" }, json: true },
    { name: "v2", url: `https://sdmx.oecd.org/public/rest/v2/data/dataflow/${agency}/${id}/${version}/${key}?c[TIME_PERIOD]=ge:${startPeriod}&dimensionAtObservation=AllDimensions&format=jsondata`, headers: { "User-Agent": browser, Accept: "application/json" }, json: true },
    { name: "csv", url: `https://sdmx.oecd.org/public/rest/data/${flow}/${key}?startPeriod=${startPeriod}&format=csvfile`, headers: { "User-Agent": HEADERS["User-Agent"], Accept: "*/*" }, json: false },
    { name: "sdmx-csv", url: `https://sdmx.oecd.org/public/rest/data/${flow}/${key}?startPeriod=${startPeriod}`, headers: { "User-Agent": HEADERS["User-Agent"], Accept: "application/vnd.sdmx.data+csv;version=1.0.0" }, json: false },
  ];
  const tried: string[] = [];
  for (const a of attempts) {
    try {
      const res = await fetch(a.url, { headers: a.headers, signal: AbortSignal.timeout(20_000), cache: "no-store" });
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

/**
 * Policy rates published by the central banks themselves, which have a new rate the day it
 * takes effect (the BIS set catches up about a week later). Each on its own: one failing
 * leaves that currency on the BIS figure. The Fed's comes from FRED; Japan and New Zealand
 * have no open feed, so the BIS set and the economic calendar cover them.
 */
async function officialRates(): Promise<Partial<Record<MacroCcy, Point>>> {
  const from = new Date(Date.now() - 120 * 86_400_000).toISOString().slice(0, 10);
  // The Bank of England database wants "01/Sep/2026".
  const boeFrom = (() => {
    const d = new Date(Date.now() - 120 * 86_400_000);
    const mon = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"][d.getUTCMonth()];
    return `${String(d.getUTCDate()).padStart(2, "0")}/${mon}/${d.getUTCFullYear()}`;
  })();
  const [cad, chf, eur, aud, gbp] = await Promise.all([
    safe("Bank of Canada", (async () => {
      const res = await fetch(`https://www.bankofcanada.ca/valet/observations/V39079/json?start_date=${from}`, { headers: { ...HEADERS, Accept: "application/json" }, signal: AbortSignal.timeout(12_000), cache: "no-store" });
      if (!res.ok) throw new Error(`Bank of Canada ${res.status}`);
      return parseValet(await res.json());
    })()),
    safe("SNB", text(`https://data.snb.ch/api/cube/snbgwdzid/data/csv/en?fromDate=${from}`).then(parseSnbPolicy)),
    safe("ECB", text(`https://data-api.ecb.europa.eu/service/data/FM/D.U2.EUR.4F.KR.DFR.LEV?startPeriod=${from}&format=csvdata`).then(parseEcbRate)),
    safe("RBA", text("https://www.rba.gov.au/statistics/tables/csv/f1.1-data.csv").then((t) => parseDatedColumn(t, "FIRMMCRTD"))),
    safe("Bank of England", text(`https://www.bankofengland.co.uk/boeapps/database/_iadb-fromshowcolumns.asp?csv.x=yes&Datefrom=${boeFrom}&Dateto=now&SeriesCodes=IUDBEDR&CSVF=TN&UsingCodes=Y&VPD=Y&VFD=N`).then((t) => parseDatedColumn(t, "IUDBEDR"))),
  ]);
  const out: Partial<Record<MacroCcy, Point>> = {};
  if (cad) out.CAD = cad;
  if (chf) out.CHF = chf;
  if (eur) out.EUR = eur;
  if (aud) out.AUD = aud;
  if (gbp) out.GBP = gbp;
  // Banks with no open feed: their last announced decision, until the BIS set has it.
  for (const [c, p] of Object.entries(ANNOUNCED_RATES) as [MacroCcy, Point][]) out[c] ??= p;
  return out;
}

const BANK_SOURCE: Partial<Record<MacroCcy, string>> = {
  CAD: "Bank of Canada", CHF: "Swiss National Bank", EUR: "European Central Bank (deposit facility rate)", AUD: "Reserve Bank of Australia", GBP: "Bank of England",
  NZD: "Reserve Bank of New Zealand (announced decision)",
};

/** The ECB's main refinancing rate by month (the month's last value; this month's is the latest day). */
async function ecbMainRate(from: string): Promise<Point[]> {
  const fails: string[] = [];
  for (const freq of ["D", "B"]) {
    try {
      const byArea = parseSdmxCsv(await text(`https://data-api.ecb.europa.eu/service/data/FM/${freq}.U2.EUR.4F.KR.MRR_FR.LEV?startPeriod=${from}&format=csvdata`));
      const days = byArea.get("U2") ?? [...byArea.values()][0] ?? [];
      const month = new Map<string, number>();
      for (const p of days) month.set(p.period.slice(0, 7), p.value);
      const out = [...month].map(([period, value]) => ({ period, value })).sort((a, b) => a.period.localeCompare(b.period));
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
  const official = officialRates();
  const stored = safe("Stored releases", storedReleases());
  const keptP = safe("Kept figures", db.macroPoint.findMany() as Promise<KeptPoint[]>);
  const [rateM, rateD, cpi, unemp, unempQ, gdp, usCpi, usCore, usPce, usNfp, usRetail, usClaims, usPpi, usUnemp, usGdp, usRate, euUnemp, euHicp, euGdp, ukUnemp, ukGdp, ca, auUnemp, auGdp, jpUnemp, jpGdp, chUnemp, chGdp, nzUnemp, auCpi, euMro, jpCpi] = await Promise.all([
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
    safe("e-Stat Japan CPI", estatJapanCpi()),
  ]);

  const data = Object.fromEntries(MACRO_CCYS.map((c) => [c, {}])) as MacroData;
  const banks = await official;
  const put = (c: MacroCcy, key: IndicatorKey, points: Point[] | undefined, source: string) => {
    if (points && points.length) data[c][key] = { key, points, source } satisfies Indicator;
  };

  for (const c of MACRO_CCYS) {
    const { bis, oecd } = AREAS[c];
    const bisDay = rateD?.get(bis)?.at(-1);
    const latest = officialFirst(bisDay, banks[c]);
    const fromBank = latest != null && latest === banks[c] && (!bisDay || latest.value !== bisDay.value || latest.period > bisDay.period);
    put(c, "rate", withLatest(rateM?.get(bis) ?? [], latest), fromBank ? `BIS central bank policy rates · latest from the ${BANK_SOURCE[c]}` : "BIS central bank policy rates");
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
    put("JPY", "cpi", tail(merged, 25), "Statistics Bureau of Japan via e-Stat");
  }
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
  // Newer figures from earlier updates, for any source that is down or behind today.
  const kept = mergeKept(data, (await keptP) ?? []);
  if (kept.length) fresh.push(...kept.map((k) => `${k} (kept)`));

  const sources = [
    { name: "BIS", ok: Boolean(rateM || cpi) },
    { name: "OECD", ok: Boolean(unemp || unempQ || gdp) },
    { name: "Eurostat", ok: Boolean(euUnemp || euGdp || euHicp) },
    { name: "ONS", ok: Boolean(ukUnemp || ukGdp) },
    { name: "StatCan", ok: Boolean(ca) },
    { name: "ABS", ok: Boolean(auUnemp) },
    { name: "FRED", ok: Boolean(usCpi || usNfp) },
    { name: "Central banks", ok: Object.keys(banks).length > 0 },
    { name: "Economic calendar", ok: Boolean(feed) },
  ];
  const failed = { ...errors };
  for (const k of Object.keys(errors)) delete errors[k];
  return { data, sources, errors: failed, fresh };
}

const DECISIONS_KEY = "macro-rate-decisions";
let lastKeep = 0;
/**
 * For the cron: refresh the Macro page figures about once an hour and keep the latest of each
 * series, so the page moves forward on its own (calendar releases, national offices) and
 * never falls back to older numbers when a source is down.
 */
export async function keepMacro(): Promise<{ ran: boolean; series?: number; kept?: number; failed?: string[] }> {
  if (Date.now() - lastKeep < 55 * 60_000) return { ran: false };
  const latest = await db.macroPoint.findFirst({ orderBy: { updatedAt: "desc" }, select: { updatedAt: true } });
  if (latest && Date.now() - latest.updatedAt.getTime() < 55 * 60_000) { lastKeep = Date.now(); return { ran: false }; }
  lastKeep = Date.now();
  const { data, errors } = await macroData();
  const rows = keptRows(data);
  if (!rows.length) return { ran: true, series: 0, kept: 0, failed: Object.keys(errors) };
  await db.$transaction(rows.map((r) => db.macroPoint.upsert({
    where: { ccy_key_period: { ccy: r.ccy, key: r.key, period: r.period } },
    create: r,
    update: { value: r.value, source: r.source },
  })));
  // Only the newest few per series are needed.
  await db.macroPoint.deleteMany({ where: { updatedAt: { lt: new Date(Date.now() - 400 * 86_400_000) } } });
  return { ran: true, series: new Set(rows.map((r) => `${r.ccy}|${r.key}`)).size, kept: rows.length, failed: Object.keys(errors) };
}

