import {
  AREAS,
  MACRO_CCYS,
  diff,
  mom,
  parseFredCsv,
  parseSdmxCsv,
  withLatest,
  yoy,
  type Indicator,
  type IndicatorKey,
  type MacroCcy,
  type MacroData,
  type Point,
} from "./macro";

const HEADERS = { "User-Agent": "PipLedger/1.0 (+https://pipledger-trading-journal.vercel.app)", Accept: "text/csv, application/vnd.sdmx.data+csv, */*" };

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
const oecdAreas = MACRO_CCYS.map((c) => AREAS[c].oecd).join("+");

/** Each source on its own, so one being down only blanks its indicators. */
async function safe<T>(name: string, p: Promise<T>): Promise<T | null> {
  try {
    return await p;
  } catch (e) {
    console.error(`macro source ${name} failed`, e);
    return null;
  }
}

async function fred(id: string, from: string): Promise<Point[]> {
  return parseFredCsv(await text(`https://fred.stlouisfed.org/graph/fredgraph.csv?id=${id}&cosd=${from}`));
}

/** Everything the Macro page shows, for all eight currencies. */
export async function macroData(): Promise<{ data: MacroData; sources: { name: string; ok: boolean }[] }> {
  const start = since(30);
  const [rateM, rateD, cpi, unempM, unempQ, gdp, usCpi, usCore, usPce, usNfp, usRetail, usClaims] = await Promise.all([
    safe("BIS policy rates", text(`https://stats.bis.org/api/v1/data/WS_CBPOL/M.${bisAreas}/all?startPeriod=${start}&format=csv`).then(parseSdmxCsv)),
    safe("BIS policy rates (daily)", text(`https://stats.bis.org/api/v1/data/WS_CBPOL/D.${bisAreas}/all?lastNObservations=1&format=csv`).then(parseSdmxCsv)),
    safe("BIS CPI", text(`https://stats.bis.org/api/v1/data/WS_LONG_CPI/M.${bisAreas}.771/all?startPeriod=${start}&format=csv`).then(parseSdmxCsv)),
    safe("OECD unemployment", text(`https://sdmx.oecd.org/public/rest/data/OECD.SDD.TPS,DSD_LFS@DF_IALFS_UNE_M,1.0/${oecdAreas}.UNE_LF_M.PT_LF_SUB._Z.Y._T.Y_GE15._Z.M?startPeriod=${start}&format=csvfile`).then(parseSdmxCsv)),
    safe("OECD unemployment (quarterly)", text(`https://sdmx.oecd.org/public/rest/data/OECD.SDD.TPS,DSD_LFS@DF_IALFS_UNE_M,1.0/NZL+CHE.UNE_LF_M.PT_LF_SUB._Z.Y._T.Y_GE15._Z.Q?startPeriod=${start.slice(0, 4)}-Q1&format=csvfile`).then(parseSdmxCsv)),
    safe("OECD GDP", text(`https://sdmx.oecd.org/public/rest/data/OECD.SDD.NAD,DSD_NAMAIN1@DF_QNA_EXPENDITURE_GROWTH_OECD,1.1/Q.Y.${oecdAreas}.S1.S1.B1GQ._Z._Z._Z.PC.L.G1.T0102?startPeriod=${Number(start.slice(0, 4)) - 1}-Q1&format=csvfile`).then(parseSdmxCsv)),
    safe("FRED CPI", fred("CPIAUCSL", `${Number(start.slice(0, 4)) - 1}${start.slice(4)}-01`)),
    safe("FRED core CPI", fred("CPILFESL", `${Number(start.slice(0, 4)) - 1}${start.slice(4)}-01`)),
    safe("FRED core PCE", fred("PCEPILFE", `${Number(start.slice(0, 4)) - 1}${start.slice(4)}-01`)),
    safe("FRED payrolls", fred("PAYEMS", `${start}-01`)),
    safe("FRED retail sales", fred("RSAFS", `${start}-01`)),
    safe("FRED jobless claims", fred("ICSA", `${since(12)}-01`)),
  ]);

  const data = Object.fromEntries(MACRO_CCYS.map((c) => [c, {}])) as MacroData;
  const put = (c: MacroCcy, key: IndicatorKey, points: Point[] | undefined, source: string) => {
    if (points && points.length) data[c][key] = { key, points, source } satisfies Indicator;
  };

  for (const c of MACRO_CCYS) {
    const { bis, oecd } = AREAS[c];
    put(c, "rate", withLatest(rateM?.get(bis) ?? [], rateD?.get(bis)?.at(-1)), "BIS central bank policy rates");
    if (c !== "USD") put(c, "cpi", cpi?.get(bis), "BIS consumer prices");
    put(c, "unemployment", unempM?.get(oecd) ?? unempQ?.get(oecd), "OECD labour statistics");
    put(c, "gdp", gdp?.get(oecd)?.slice(-12), "OECD quarterly national accounts");
  }
  // US: FRED is quicker than the international sets.
  put("USD", "cpi", usCpi ? yoy(usCpi).slice(-25) : (cpi?.get("US") ?? undefined), usCpi ? "BLS via FRED" : "BIS consumer prices");
  put("USD", "coreCpi", usCore ? yoy(usCore).slice(-25) : undefined, "BLS via FRED");
  put("USD", "corePce", usPce ? yoy(usPce).slice(-25) : undefined, "BEA via FRED");
  put("USD", "nfp", usNfp ? diff(usNfp).slice(-25) : undefined, "BLS via FRED");
  put("USD", "retail", usRetail ? mom(usRetail).slice(-25) : undefined, "Census Bureau via FRED");
  put("USD", "claims", usClaims ? usClaims.map((p) => ({ period: p.period, value: p.value / 1000 })) : undefined, "Department of Labor via FRED");

  const sources = [
    { name: "BIS", ok: Boolean(rateM || cpi) },
    { name: "OECD", ok: Boolean(unempM || gdp) },
    { name: "FRED", ok: Boolean(usCpi || usNfp) },
  ];
  return { data, sources };
}
