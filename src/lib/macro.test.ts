import { describe, expect, it } from "vitest";
import { ANNOUNCED_RATES, RATE_CHANGES, applyReleases, changedRows, monthlySteps, parseJapanDashboard, parseRbaCashRate, parseSnbCpi, keptRows, mergeKept, prevPeriod, releasePeriod, isoDay, officialFirst, parseDatedColumn, parseEcbRate, parseSnbPolicy, parseValet, diff, isStale, newer, nextPeriod, parseSdmxJson, toQuarter, mom, parseCsv, parseEurostat, parseFredCsv, parseFredJson, parseEstatCpi, parseOns, parseSdmxCsv, parseSingleSdmxCsv, parseStatcan, periodLabel, qoq, snapshot, withLatest, yoy, type MacroData } from "./macro";

describe("macro parsers", () => {
  it("parses quoted CSV fields", () => {
    expect(parseCsv('a,"b, c","say ""hi"""\r\n1,2,3\n')).toEqual([["a", "b, c", 'say "hi"'], ["1", "2", "3"]]);
  });

  it("reads BIS SDMX CSV with long quoted notes", () => {
    const csv = [
      "FREQ,REF_AREA,UNIT_MEASURE,UNIT_MULT,TIME_FORMAT,COMPILATION,DECIMALS,SOURCE_REF,SUPP_INFO_BREAKS,TITLE,TIME_PERIOD,OBS_VALUE,OBS_STATUS,OBS_CONF,OBS_PRE_BREAK",
      'M,XM,368,0,,"From 18 Sep 2024 onwards: deposit facility rate, fixed rate; from 15 Oct 2008",4,European Central Bank,, Central bank policy rates - Euro area - Monthly - End of period,2026-11,2.5,A,F,',
      "M,GB,368,0,,From 3 Aug 2006 onwards: official bank rate,4,Bank of England,, Central bank policy rates - United Kingdom,2026-10,3.75,A,F,",
      "M,GB,368,0,,From 3 Aug 2006 onwards: official bank rate,4,Bank of England,, Central bank policy rates - United Kingdom,2026-11,4,A,F,",
      "M,US,771,0,,,4,,,,2026-10,NaN,A,F,",
    ].join("\n");
    const m = parseSdmxCsv(csv);
    expect(m.get("XM")).toEqual([{ period: "2026-11", value: 2.5 }]);
    expect(m.get("GB")?.map((p) => p.value)).toEqual([3.75, 4]);
    expect(m.has("US")).toBe(false);
  });

  it("reads OECD csvfile and FRED csv", () => {
    const oecd = "STRUCTURE,STRUCTURE_ID,ACTION,REF_AREA,MEASURE,TIME_PERIOD,OBS_VALUE\ndataflow,X,I,JPN,UNE_LF_M,2026-09,2.5\ndataflow,X,I,JPN,UNE_LF_M,2026-08,2.6\n";
    expect(parseSdmxCsv(oecd).get("JPN")).toEqual([{ period: "2026-08", value: 2.6 }, { period: "2026-09", value: 2.5 }]);
    expect(parseFredCsv("observation_date,UNRATE\n2026-09-01,4.3\n2026-10-01,.\n2026-11-01,4.4\n")).toEqual([
      { period: "2026-09-01", value: 4.3 },
      { period: "2026-11-01", value: 4.4 },
    ]);
  });

  it("derives y/y, m/m and differences", () => {
    const idx = [
      { period: "2025-10-01", value: 100 }, { period: "2025-11-01", value: 100.2 },
      { period: "2026-10-01", value: 103 }, { period: "2026-11-01", value: 103.5 },
    ];
    expect(yoy(idx)).toEqual([{ period: "2026-10", value: 3 }, { period: "2026-11", value: 3.29 }]);
    expect(mom(idx.slice(2))).toEqual([{ period: "2026-11", value: 0.49 }]);
    expect(diff([{ period: "2026-10-01", value: 159000 }, { period: "2026-11-01", value: 159180 }])).toEqual([{ period: "2026-11", value: 180 }]);
  });

  it("adds today's policy rate after a decision this month", () => {
    const monthly = [{ period: "2026-10", value: 3.875 }, { period: "2026-11", value: 3.875 }];
    expect(withLatest(monthly, { period: "2026-12-10", value: 4.125 }).at(-1)).toEqual({ period: "2026-12", value: 4.125 });
    expect(withLatest(monthly, { period: "2026-11-30", value: 3.875 })).toBe(monthly);
  });

  it("summarises and labels", () => {
    expect(snapshot([{ period: "2026-10", value: 4.3 }, { period: "2026-11", value: 4.4 }])).toEqual({ latest: { period: "2026-11", value: 4.4 }, previous: { period: "2026-10", value: 4.3 }, change: 0.1 });
    expect(periodLabel("2026-Q3")).toBe("Q3 2026");
    expect(periodLabel("2026-10")).toBe("Oct 2026");
  });
});

describe("eurostat and staleness", () => {
  it("reads JSON-stat values by time position", () => {
    const json = { value: { "0": 6.3, "2": 6.2 }, dimension: { time: { category: { index: { "2026-08": 0, "2026-09": 1, "2026-10": 2 } } } } };
    expect(parseEurostat(json)).toEqual([{ period: "2026-08", value: 6.3 }, { period: "2026-10", value: 6.2 }]);
    expect(parseEurostat({})).toEqual([]);
  });
  it("flags readings that are months behind", () => {
    const now = new Date("2026-12-10T00:00:00Z");
    expect(isStale([{ period: "2026-01", value: 4.9 }], now)).toBe(true);
    expect(isStale([{ period: "2026-10", value: 4.9 }], now)).toBe(false);
    expect(isStale([{ period: "2026-Q1", value: 0.6 }], now)).toBe(true);
    expect(isStale([{ period: "2026-Q3", value: 0.6 }], now)).toBe(false);
  });
});

describe("national statistics parsers", () => {
  it("reads ONS months and quarters", () => {
    const json = { months: [{ date: "2026 SEP", value: "4.6" }, { date: "2026 AUG", value: "4.7" }], quarters: [{ date: "2026 Q3", value: "0.1" }, { date: "2026 Q2", value: "0.3" }] };
    expect(parseOns(json, "months")).toEqual([{ period: "2026-08", value: 4.7 }, { period: "2026-09", value: 4.6 }]);
    expect(parseOns(json, "quarters")).toEqual([{ period: "2026-Q2", value: 0.3 }, { period: "2026-Q3", value: 0.1 }]);
  });
  it("reads StatCan vectors and computes q/q from GDP levels", () => {
    const json = [
      { status: "SUCCESS", object: { vectorId: 2062815, vectorDataPoint: [{ refPer: "2026-10-01", value: 6.7 }, { refPer: "2026-11-01", value: 6.4 }] } },
      { status: "SUCCESS", object: { vectorId: 62305752, vectorDataPoint: [{ refPer: "2026-01-01", value: 2508609.0 }, { refPer: "2026-04-01", value: 2533841.0 }, { refPer: "2026-07-01", value: 2547648.0 }] } },
    ];
    const m = parseStatcan(json);
    expect(m.get(2062815)?.at(-1)).toEqual({ period: "2026-11-01", value: 6.4 });
    expect(qoq(m.get(62305752)!)).toEqual([{ period: "2026-Q2", value: 1 }, { period: "2026-Q3", value: 0.5 }]);
  });
  it("reads a single-series SDMX CSV", () => {
    expect(parseSingleSdmxCsv("DATAFLOW,MEASURE,TIME_PERIOD,OBS_VALUE\nABS:LF,M13,2026-10,4.3\nABS:LF,M13,2026-09,4.2\n")).toEqual([
      { period: "2026-09", value: 4.2 }, { period: "2026-10", value: 4.3 },
    ]);
  });
});


describe("macro: releases from the economic calendar", () => {
  const base = (): MacroData => ({
    USD: { rate: { key: "rate", source: "FRED", points: [{ period: "2026-11", value: 4 }, { period: "2026-12", value: 4 }] }, cpi: { key: "cpi", source: "FRED", points: [{ period: "2026-10", value: 3.7 }] } },
    EUR: { cpi: { key: "cpi", source: "BIS", points: [{ period: "2026-09", value: 2.1 }, { period: "2026-10", value: 2.028 }] }, gdp: { key: "gdp", source: "Eurostat", points: [{ period: "2026-Q2", value: 0.3 }] } },
    GBP: {}, JPY: {}, AUD: {}, NZD: {}, CHF: { unemployment: { key: "unemployment", source: "OECD", points: [{ period: "2026-Q1", value: 5.07 }] } },
    CAD: { rate: { key: "rate", source: "BIS", points: [{ period: "2026-10", value: 2.5 }] } },
  });
  const ev = (currency: string, title: string, time: string, previous: string, actual: string | null) => ({ currency, title, time, previous, actual });

  it("adds a rate decision the series hasn't caught up with", () => {
    const d = base();
    const changed = applyReleases(d, [
      ev("USD", "Federal Funds Rate", "2026-12-09T19:00:00.000Z", "4.00%", "4.25%"),
      ev("CAD", "Overnight Rate", "2026-12-09T14:45:00.000Z", "2.50%", "2.75%"),
    ], Date.parse("2026-12-10T20:00:00Z"));
    expect(changed).toEqual(["CAD rate", "USD rate"]);
    expect(d.USD.rate!.points.at(-1)).toEqual({ period: "2026-12", value: 4.25 });
    expect(d.USD.rate!.points.length).toBe(2);
    expect(d.CAD.rate!.points.at(-1)).toEqual({ period: "2026-12", value: 2.75 });
    expect(d.USD.rate!.source).toContain("economic calendar");
  });

  it("leaves series alone when they're already up to date, the measure differs, or it's not out yet", () => {
    const d = base();
    const changed = applyReleases(d, [
      ev("USD", "Federal Funds Rate", "2026-12-09T19:00:00.000Z", "3.75%", "4.00%"), // already in the series
      ev("CHF", "Unemployment Rate", "2026-12-07T08:00:00.000Z", "3.1%", "3.1%"), // registered vs ILO rate
      ev("USD", "CPI y/y", "2026-12-10T13:30:00.000Z", "3.7%", "3.7%"), // FRED covers US data
      ev("EUR", "CPI Flash Estimate y/y", "2026-12-20T10:00:00.000Z", "2.0%", "2.2%"), // in the future
      ev("NZD", "Official Cash Rate", "2026-12-09T01:00:00.000Z", "2.75%", null), // no actual yet
    ], Date.parse("2026-12-10T20:00:00Z"));
    expect(changed).toEqual([]);
    expect(d.USD.rate!.points.at(-1)!.value).toBe(4);
  });

  it("chains stored releases from past weeks month by month", () => {
    const d = base();
    const changed = applyReleases(d, [
      ev("EUR", "CPI Flash Estimate y/y", "2026-11-03T10:00:00.000Z", "2.0%", "2.1%"), // October: already in the series → skipped
      ev("EUR", "CPI Flash Estimate y/y", "2026-12-02T10:00:00.000Z", "2.0%", "2.2%"), // November
      ev("EUR", "CPI Flash Estimate y/y", "2027-01-06T10:00:00.000Z", "2.2%", "2.4%"), // December
    ], Date.parse("2027-01-10T20:00:00Z"));
    expect(changed).toEqual(["EUR cpi", "EUR cpi"]);
    expect(d.EUR.cpi!.points.slice(-2)).toEqual([{ period: "2026-11", value: 2.2 }, { period: "2026-12", value: 2.4 }]);
  });

  it("adds the next month or quarter for data releases", () => {
    const d = base();
    const changed = applyReleases(d, [
      ev("EUR", "CPI Flash Estimate y/y", "2026-12-02T10:00:00.000Z", "2.0%", "2.2%"),
      ev("EUR", "Revised GDP q/q", "2026-12-07T10:00:00.000Z", "0.3%", "0.4%"),
    ], Date.parse("2026-12-10T20:00:00Z"));
    expect(changed).toEqual(["EUR cpi", "EUR gdp"]);
    expect(d.EUR.cpi!.points.at(-1)).toEqual({ period: "2026-11", value: 2.2 });
    expect(d.EUR.gdp!.points.at(-1)).toEqual({ period: "2026-Q3", value: 0.4 });
    // a release describing the month it comes out in can't be right: skipped
    const d2 = base();
    d2.EUR.cpi!.points.push({ period: "2026-11", value: 2.0 });
    expect(applyReleases(d2, [ev("EUR", "Final CPI y/y", "2026-12-17T10:00:00.000Z", "2.0%", "2.0%")], Date.parse("2026-12-18T00:00:00Z"))).toEqual([]);
  });

  it("steps periods", () => {
    expect(nextPeriod("2026-12")).toBe("2027-01");
    expect(nextPeriod("2026-09")).toBe("2026-10");
    expect(nextPeriod("2026-Q4")).toBe("2027-Q1");
    expect(nextPeriod("2026-12-05")).toBeNull();
  });
});

describe("macro: OECD SDMX-JSON", () => {
  it("reads observations keyed by dimension positions", () => {
    const json = {
      meta: {}, errors: [],
      data: {
        dataSets: [{ observations: { "0:0:1": [4.6, null, 0], "1:0:1": [2.4, null], "1:0:0": [2.5, null], "1:0:2": [null, null] } }],
        structure: { dimensions: { observation: [
          { id: "REF_AREA", values: [{ id: "GBR" }, { id: "JPN" }] },
          { id: "MEASURE", values: [{ id: "UNE_LF_M" }] },
          { id: "TIME_PERIOD", values: [{ id: "2026-08" }, { id: "2026-09" }, { id: "2026-10" }] },
        ] } },
      },
    };
    const m = parseSdmxJson(json);
    expect(m.get("JPN")).toEqual([{ period: "2026-08", value: 2.5 }, { period: "2026-09", value: 2.4 }]);
    expect(m.get("GBR")).toEqual([{ period: "2026-09", value: 4.6 }]);
    expect(parseSdmxJson({}).size).toBe(0);
  });
});

describe("macro: picking the fresher series", () => {
  it("keeps the one that reaches further", () => {
    const a = [{ period: "2026-Q1", value: 1 }];
    const b = [{ period: "2026-Q2", value: 2 }];
    expect(newer(a, b)).toBe(b);
    expect(newer(b, a)).toBe(b);
    expect(newer(a, [{ period: "2026-Q1", value: 9 }])).toBe(a);
    expect(newer(undefined, b)).toBe(b);
    expect(newer([], null)).toBeUndefined();
    expect(toQuarter("2026-07-01")).toBe("2026-Q3");
    expect(toQuarter("2026-12-01")).toBe("2026-Q4");
  });
});

describe("missing observations", () => {
  it("skips FRED's missing values instead of reading them as 0", () => {
    const pts = parseFredCsv("observation_date,CPIAUCSL\n2025-09-01,324.4\n2025-10-01,\n2025-11-01,.\n2025-12-01,326.0\n");
    expect(pts.map((p) => p.period)).toEqual(["2025-09-01", "2025-12-01"]);
    expect(yoy([{ period: "2025-10-01", value: 0 }, { period: "2026-10-01", value: 330 }]).length).toBe(0);
  });
});


describe("periodTime and mergeSeries", () => {
  it("places months, quarters and days on a time axis", async () => {
    const { periodTime } = await import("./macro");
    expect(periodTime("2026-03")).toBe(Date.UTC(2026, 2, 15));
    expect(periodTime("2026-Q3")).toBe(Date.UTC(2026, 7, 15));
    expect(periodTime("2026-12-05")).toBe(Date.UTC(2026, 11, 5));
    expect(periodTime("x")).toBe(null);
  });
  it("lets the latest readings win and keeps time order", async () => {
    const { mergeSeries } = await import("./macro");
    const out = mergeSeries([{ period: "2026-01", value: 1 }, { period: "2026-02", value: 2 }], [{ period: "2026-02", value: 2.5 }, { period: "2026-03", value: 3 }]);
    expect(out).toEqual([{ period: "2026-01", value: 1 }, { period: "2026-02", value: 2.5 }, { period: "2026-03", value: 3 }]);
  });
});

describe("policy rates from the central banks", () => {
  it("reads the Bank of Canada Valet JSON", () => {
    const json = { observations: [{ d: "2026-12-09", V39079: { v: "2.50" } }, { d: "2026-12-10", V39079: { v: "2.75" } }] };
    expect(parseValet(json)).toEqual({ period: "2026-12-10", value: 2.75 });
    expect(parseValet({})).toBe(undefined);
  });
  it("reads the SNB policy rate from its cube", () => {
    const csv = '"CubeId";"snbgwdzid"\n\n"Date";"D0";"Value"\n"2026-12-10";"LZ";"0"\n"2026-12-10";"SARON";"-0.04"\n"2026-12-11";"LZ";\n';
    expect(parseSnbPolicy(csv)).toEqual({ period: "2026-12-10", value: 0 });
  });
  it("reads the ECB deposit facility rate", () => {
    const csv = "KEY,FREQ,TIME_PERIOD,OBS_VALUE\nFM.D.U2.EUR.4F.KR.DFR.LEV,D,2026-12-10,2.5\nFM.D.U2.EUR.4F.KR.DFR.LEV,D,2026-12-11,2.5\n";
    expect(parseEcbRate(csv)).toEqual({ period: "2026-12-11", value: 2.5 });
  });
  it("reads a dated column: RBA tables and Bank of England exports", () => {
    const rba = "F1.1 INTEREST RATES\nTitle,Cash Rate Target,Interbank\nSeries ID,FIRMMCRTD,FIRMMCRID\n07-Dec-2026,4.85,4.84\n08-Dec-2026,4.85,4.85\n";
    expect(parseDatedColumn(rba, "FIRMMCRTD")).toEqual({ period: "2026-12-08", value: 4.85 });
    const boe = "DATE,IUDBEDR\n05 Nov 2026,4.0000\n11 Dec 2026,4.0000\n";
    expect(parseDatedColumn(boe, "IUDBEDR")).toEqual({ period: "2026-12-11", value: 4 });
    expect(isoDay("1 Sep 2026")).toBe("2026-09-01");
  });
  it("uses the bank's figure when it is at least as recent as the BIS one", () => {
    const bis = { period: "2026-12-08", value: 2.5 };
    const bank = { period: "2026-12-10", value: 2.75 };
    expect(officialFirst(bis, bank)).toBe(bank);
    expect(officialFirst({ period: "2026-12-11", value: 2.5 }, { period: "2026-11-30", value: 2.25 })?.value).toBe(2.5);
    expect(officialFirst(undefined, bank)).toBe(bank);
    expect(withLatest([{ period: "2026-11", value: 2.5 }], officialFirst(bis, bank)).at(-1)).toEqual({ period: "2026-12", value: 2.75 });
  });
});

describe("stale series and announced decisions", () => {
  it("works out the period a release reports", () => {
    expect(releasePeriod("2025-Q4", "2026-12")).toBe("2026-Q3");
    expect(releasePeriod("2026-Q2", "2026-11")).toBe("2026-Q3");
    expect(releasePeriod("2026-Q4", "2027-02")).toBe("2026-Q4");
    expect(releasePeriod("2026-09", "2026-11")).toBe("2026-10");
    expect(releasePeriod("2026-09", "2027-01")).toBe("2026-12");
    expect(prevPeriod("2026-Q1")).toBe("2025-Q4");
    expect(prevPeriod("2026-01")).toBe("2025-12");
  });
  it("fills a GDP series that is months behind from the latest release", () => {
    const d = { USD: {}, EUR: {}, GBP: {}, JPY: {}, AUD: {}, CAD: {}, CHF: {}, NZD: { gdp: { key: "gdp", source: "OECD", points: [{ period: "2025-Q3", value: 0.86 }, { period: "2025-Q4", value: 0.25 }] }, unemployment: { key: "unemployment", source: "OECD", points: [{ period: "2025-Q4", value: 5.4 }] } } } as MacroData;
    const changed = applyReleases(d, [
      { currency: "NZD", title: "GDP q/q", time: "2026-12-16T21:45:00.000Z", previous: "0.4%", actual: "0.6%" },
      { currency: "NZD", title: "Unemployment Rate", time: "2026-11-03T21:45:00.000Z", previous: "5.6%", actual: "5.7%" },
    ], Date.parse("2026-12-17T06:00:00Z"));
    expect(changed).toEqual(["NZD gdp"]);
    expect(d.NZD.gdp!.points.slice(-2)).toEqual([{ period: "2026-Q2", value: 0.4 }, { period: "2026-Q3", value: 0.6 }]);
    expect(d.NZD.unemployment!.points.length).toBe(1);
  });
  it("keeps New Zealand's announced rate", () => {
    expect(ANNOUNCED_RATES.NZD).toEqual({ period: "2026-12-09", value: 3 });
  });
});

describe("figures kept between updates", () => {
  const empty = () => ({ USD: {}, EUR: {}, GBP: {}, JPY: {}, AUD: {}, NZD: {}, CAD: {}, CHF: {} }) as MacroData;
  it("brings back newer figures when a source is down or behind, official ones win", () => {
    const d = empty();
    d.NZD.gdp = { key: "gdp", source: "OECD", points: [{ period: "2025-Q4", value: 0.25 }] };
    d.AUD.cpi = { key: "cpi", source: "ABS", points: [{ period: "2026-10", value: 4.9 }] };
    const changed = mergeKept(d, [
      { ccy: "NZD", key: "gdp", period: "2026-Q2", value: 0.2, source: "OECD · latest from the economic calendar" },
      { ccy: "NZD", key: "gdp", period: "2026-Q3", value: 0.3, source: "OECD · latest from the economic calendar" },
      { ccy: "NZD", key: "gdp", period: "2025-Q4", value: 9, source: "old" }, // official has this period
      { ccy: "AUD", key: "cpi", period: "2026-09", value: 4.3, source: "ABS" }, // fills the history
      { ccy: "AUD", key: "cpi", period: "2026-Q3", value: 4.1, source: "old" }, // quarterly doesn't mix with monthly
      { ccy: "NZD", key: "rate", period: "2026-12", value: 3, source: "BIS" }, // rates are kept too
      { ccy: "CHF", key: "unemployment", period: "2026-Q3", value: 2.9, source: "FRED" }, // source down today
    ]);
    expect(changed).toEqual(["NZD gdp", "NZD rate", "CHF unemployment"]);
    expect(d.NZD.gdp!.points.map((p) => p.value)).toEqual([0.25, 0.2, 0.3]);
    expect(d.NZD.gdp!.source).toContain("kept from the last update");
    expect(d.AUD.cpi!.points).toEqual([{ period: "2026-09", value: 4.3 }, { period: "2026-10", value: 4.9 }]);
    expect(d.AUD.cpi!.source).toBe("ABS");
    expect(d.NZD.rate!.points).toEqual([{ period: "2026-12", value: 3 }]);
    expect(d.CHF.unemployment!.points).toEqual([{ period: "2026-Q3", value: 2.9 }]);
  });
  it("keeps the last figures of every series, rates included", () => {
    const d = empty();
    d.CAD.cpi = { key: "cpi", source: "StatCan · kept from the last update", points: [1, 2, 3, 4].map((v, i) => ({ period: `2026-0${i + 1}`, value: v })) };
    d.CAD.rate = { key: "rate", source: "BIS", points: [{ period: "2026-12", value: 2.75 }] };
    const rows = keptRows(d, 3);
    expect(rows.filter((r) => r.key === "cpi").map((r) => r.period)).toEqual(["2026-02", "2026-03", "2026-04"]);
    expect(rows.find((r) => r.key === "cpi")!.source).toBe("StatCan");
    expect(rows.find((r) => r.key === "rate")!.value).toBe(2.75);
    // Only new or revised figures are written.
    const { added, revised } = changedRows(rows, [{ ...rows[0] }, { ...rows[1], value: 9 }]);
    expect(added.length).toBe(rows.length - 2);
    expect(revised).toEqual([rows[1]]);
  });
  it("adds a rate decision from the calendar on top of a kept rate", () => {
    const d = empty();
    mergeKept(d, [{ ccy: "JPY", key: "rate", period: "2026-12", value: 1.5, source: "BIS" }]);
    const fresh = applyReleases(d, [{ id: "j", title: "BOJ Policy Rate", currency: "JPY", time: "2027-01-22T03:00:00Z", previous: "1.50%", actual: "1.75%" }] as never, Date.parse("2027-01-23T00:00:00Z"));
    expect(fresh).toEqual(["JPY rate"]);
    expect(d.JPY.rate!.points.at(-1)).toEqual({ period: "2027-01", value: 1.75 });
  });
});

describe("sources that don't depend on the BIS", () => {
  it("reads the RBA's cash rate decisions", () => {
    const html = `<table><thead><tr><th>Effective Date</th><th>Change<br>% points</th><th>Cash rate target<br>%</th><th>Related Documents</th></tr></thead><tbody>
      <tr><th scope="row">9 Dec 2026</th><td>0.00</td><td>4.85</td><td><a href="/x">Statement</a></td></tr>
      <tr class="a"><th scope="row">4 Nov 2026</th><td>+0.25</td><td>4.85</td><td></td></tr>
      <tr><th scope="row">30 Sep 2026</th><td>+0.25</td><td>4.60</td><td></td></tr>
      <tr><th scope="row">23 Jan 1990</th><td>-0.50 to -1.00</td><td>17.00 to 17.50</td><td></td></tr></tbody></table>`;
    const pts = parseRbaCashRate(html);
    expect(pts).toEqual([{ period: "2026-09-30", value: 4.6 }, { period: "2026-11-04", value: 4.85 }, { period: "2026-12-09", value: 4.85 }]);
    expect(monthlySteps(pts, "2026-08", "2026-12").map((p) => p.value)).toEqual([4.6, 4.6, 4.85, 4.85]);
    expect(parseRbaCashRate("<html></html>")).toEqual([]);
  });
  it("fills the months between rate changes", () => {
    const jpy = monthlySteps(RATE_CHANGES.JPY!, "2026-05", "2026-12");
    expect(jpy.map((p) => p.value)).toEqual([0.75, 1, 1, 1, 1.25, 1.25, 1.25, 1.5]);
    for (const c of ["JPY", "NZD"] as const) expect(RATE_CHANGES[c]!.at(-1)!.value).toBe(ANNOUNCED_RATES[c]!.value);
  });
  it("reads Swiss CPI from the SNB data portal", () => {
    const json = { timeseries: [
      { metadata: { key: "PLKOPR@SNB.PLKOPR{LD2010100}" }, values: [{ date: "2026-11", value: 108 }] },
      { metadata: { key: "PLKOPR@SNB.PLKOPR{VVP}" }, values: [{ date: "2026-10", value: 1.4561 }, { date: "2026-11", value: 1.3975 }] },
    ] };
    expect(parseSnbCpi(json)).toEqual([{ period: "2026-10", value: 1.46 }, { period: "2026-11", value: 1.4 }]);
    expect(parseSnbCpi(null)).toEqual([]);
  });
  it("reads Japan's CPI from the Statistics Dashboard, the newer base first", () => {
    const v = (indicator: string, time: string, value: string) => ({ VALUE: { "@indicator": indicator, "@time": time, $: value } });
    const json = { GET_STATS: { STATISTICAL_DATA: { DATA_INF: { DATA_OBJ: [v("old", "20261100", "2.6"), v("old", "20260100", "1.9"), v("new", "20261100", "2.5"), v("new", "2026CY00", "2"), v("new", "20261000", "-")] } } } };
    expect(parseJapanDashboard(json, ["new", "old"])).toEqual([{ period: "2026-01", value: 1.9 }, { period: "2026-11", value: 2.5 }]);
    expect(parseJapanDashboard({}, ["new"])).toEqual([]);
  });
});


describe("rate decisions before they take effect", () => {
  it("applies the ECB's announced change to the deposit rate until the official series moves", async () => {
    const { rateDecisions, applyDecision } = await import("./macro");
    const now = Date.parse("2026-12-17T16:00:00Z");
    const ds = rateDecisions([
      { id: "e1", title: "Main Refinancing Rate", currency: "EUR", time: "2026-12-17T13:15:00.000Z", previous: "2.65%", actual: "2.9%" },
      { id: "e0", title: "Main Refinancing Rate", currency: "EUR", time: "2026-09-10T12:15:00.000Z", previous: "2.40%", actual: "2.65%" },
      { id: "c1", title: "Overnight Rate", currency: "CAD", time: "2026-12-09T14:45:00.000Z", previous: "2.75%", actual: "2.75%" },
      { id: "u1", title: "Federal Funds Rate", currency: "USD", time: "2026-12-20T19:00:00.000Z", previous: "4.25%", actual: "4.50%" }, // not yet
    ], now);
    expect(ds).toEqual([{ id: "e1", ccy: "EUR", day: "2026-12-17", actual: 2.9, previous: 2.65, change: 0.25 }]);
    const ind = { key: "rate" as const, source: "BIS", points: [{ period: "2026-11", value: 2.5 }, { period: "2026-12", value: 2.5 }] };
    const r1 = applyDecision(ind, ds[0], undefined);
    expect(r1).toEqual({ memo: { id: "e1", base: 2.5, value: 2.75 }, applied: true });
    expect(ind.points.at(-1)).toEqual({ period: "2026-12", value: 2.75 });
    // Later: the official series has the new rate; the memo keeps it from being applied twice.
    const later = { key: "rate" as const, source: "BIS", points: [{ period: "2026-12", value: 2.75 }] };
    expect(applyDecision(later, ds[0], r1.memo!)).toEqual({ memo: r1.memo, applied: false });
    expect(later.points.at(-1)!.value).toBe(2.75);
    // Same rate in the calendar and on the page, already updated: nothing to do.
    const same = { key: "rate" as const, source: "BIS", points: [{ period: "2026-12", value: 2.9 }] };
    expect(applyDecision(same, ds[0], undefined)).toEqual({ memo: null, applied: false });
  });
});

describe("FRED API", () => {
  it("reads observations and skips missing values", () => {
    expect(parseFredJson({ observations: [{ date: "2026-10-01", value: "." }, { date: "2026-11-01", value: "4.4" }, { date: "bad", value: "1" }] })).toEqual([{ period: "2026-11-01", value: 4.4 }]);
    expect(parseFredJson({ error_message: "Bad Request" })).toEqual([]);
  });
});

describe("e-Stat Japan CPI", () => {
  const body = (values: unknown, status = 0) => ({
    GET_STATS_DATA: {
      RESULT: { STATUS: status },
      STATISTICAL_DATA: {
        CLASS_INF: {
          CLASS_OBJ: [
            { "@id": "tab", CLASS: [{ "@code": "1", "@name": "指数" }, { "@code": "3", "@name": "前年同月比" }] },
            { "@id": "cat01", CLASS: { "@code": "0001", "@name": "総合" } },
            { "@id": "area", CLASS: [{ "@code": "00000", "@name": "全国" }] },
            { "@id": "time", CLASS: [{ "@code": "2026001010", "@name": "2026年10月" }, { "@code": "2026001111", "@name": "2026年11月" }, { "@code": "2026000909", "@name": "2026年9月" }] },
          ],
        },
        DATA_INF: { VALUE: values },
      },
    },
  });
  it("keeps the y/y figure for the whole country, in month order", () => {
    const pts = parseEstatCpi(body([
      { "@tab": "1", "@cat01": "0001", "@area": "00000", "@time": "2026001111", $: "103.4" },
      { "@tab": "3", "@cat01": "0001", "@area": "00000", "@time": "2026001111", $: "2.5" },
      { "@tab": "3", "@cat01": "0001", "@area": "00000", "@time": "2026001010", $: "2.3" },
      { "@tab": "3", "@cat01": "0001", "@area": "00000", "@time": "2026000909", $: "-" },
    ]));
    expect(pts).toEqual([{ period: "2026-10", value: 2.3 }, { period: "2026-11", value: 2.5 }]);
  });
  it("gives nothing on an API error or a single value it can't place", () => {
    expect(parseEstatCpi(body([], 100))).toEqual([]);
    expect(parseEstatCpi(body({ "@tab": "3", "@cat01": "0001", "@area": "00000", "@time": "2026001111", $: "2.5" }))).toEqual([{ period: "2026-11", value: 2.5 }]);
    expect(parseEstatCpi(null)).toEqual([]);
  });
});
