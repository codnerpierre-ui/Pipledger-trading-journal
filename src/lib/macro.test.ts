import { describe, expect, it } from "vitest";
import { diff, isStale, mom, parseCsv, parseEurostat, parseFredCsv, parseOns, parseSdmxCsv, parseSingleSdmxCsv, parseStatcan, periodLabel, qoq, snapshot, withLatest, yoy } from "./macro";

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
