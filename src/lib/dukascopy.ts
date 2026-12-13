// Older intraday candles for the replay, from Dukascopy's public history files (server-side).
// Files: https://datafeed.dukascopy.com/datafeed/<SYMBOL>/<yyyy>/<mm, 0-based>/BID_candles_hour_1.bi5
// (one month of hourly bars) and …/<yyyy>/<mm>/<dd>/BID_candles_min_1.bi5 (one day of minutes).
// Each file is LZMA-compressed; each bar is 24 bytes, big-endian:
// seconds from the file's start, open, close, low, high (integers, price × a power of ten), volume (float).

import type { Candle } from "@/lib/backtest";
import { lzmaDecode } from "@/lib/lzma";

const ROOT = "https://datafeed.dukascopy.com/datafeed";
const DAY = 86400;

export type DkKind = "hour" | "min";

export interface DkFile { url: string; base: number }

const pad = (n: number) => String(n).padStart(2, "0");

/** The files that cover [from, to] (unix seconds): one per month for hourly bars, one per day for minutes. */
export function dkFiles(code: string, kind: DkKind, from: number, to: number): DkFile[] {
  const out: DkFile[] = [];
  if (!(to >= from)) return out;
  const d = new Date(from * 1000);
  if (kind === "hour") {
    let y = d.getUTCFullYear();
    let m = d.getUTCMonth();
    for (;;) {
      const base = Date.UTC(y, m, 1) / 1000;
      if (base > to) break;
      out.push({ url: `${ROOT}/${code}/${y}/${pad(m)}/BID_candles_hour_1.bi5`, base });
      m++;
      if (m === 12) { m = 0; y++; }
    }
  } else {
    for (let base = Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()) / 1000; base <= to; base += DAY) {
      const x = new Date(base * 1000);
      out.push({ url: `${ROOT}/${code}/${x.getUTCFullYear()}/${pad(x.getUTCMonth())}/${pad(x.getUTCDate())}/BID_candles_min_1.bi5`, base });
    }
  }
  return out;
}

/** Raw bars (integer prices) from an uncompressed file. Flat bars with no volume (market shut) are dropped. */
export function parseDkBars(raw: Uint8Array, base: number): Candle[] {
  const view = new DataView(raw.buffer, raw.byteOffset, raw.byteLength);
  const out: Candle[] = [];
  for (let p = 0; p + 24 <= raw.byteLength; p += 24) {
    const t = base + view.getInt32(p);
    const o = view.getInt32(p + 4);
    const c = view.getInt32(p + 8);
    const l = view.getInt32(p + 12);
    const h = view.getInt32(p + 16);
    const v = view.getFloat32(p + 20);
    if (!(v > 0) && o === c && o === h && o === l) continue;
    if (!(o > 0 && c > 0 && l > 0 && h > 0)) continue;
    out.push({ t, o, h, l, c });
  }
  return out;
}

/** The power of ten that turns the file's integer prices into prices: from a reference price when there is one. */
export function dkScale(code: string, rawSample: number, ref: number | null): number {
  if (ref && ref > 0 && rawSample > 0) return 10 ** Math.round(Math.log10(rawSample / ref));
  if (/^[A-Z]{6}$/.test(code) && !code.endsWith("JPY") && !code.startsWith("XA") && !/^(BTC|ETH)/.test(code)) return 100000;
  return 1000;
}

export const median = (xs: number[]): number | null => {
  if (!xs.length) return null;
  const s = [...xs].sort((a, b) => a - b);
  return s[s.length >> 1];
};

async function fetchFile(f: DkFile): Promise<Candle[]> {
  const res = await fetch(f.url, {
    headers: { "User-Agent": "Mozilla/5.0 (compatible; PipLedger/1.0)" },
    signal: AbortSignal.timeout(10000),
    cache: "no-store",
  });
  if (res.status === 404) return [];
  if (!res.ok) throw new Error(`Dukascopy ${res.status}`);
  const buf = new Uint8Array(await res.arrayBuffer());
  if (buf.length === 0) return [];
  return parseDkBars(lzmaDecode(buf), f.base);
}

/**
 * Candles for [from, to] from Dukascopy, priced with `ref` (a typical close for the same stretch,
 * e.g. from Yahoo's daily bars) or a default scale. `kind` "hour" gives 1-hour bars, "min" 1-minute bars.
 */
export async function dkCandles(code: string, kind: DkKind, from: number, to: number, ref: number | null): Promise<Candle[]> {
  const files = dkFiles(code, kind, from, to);
  const bars: Candle[] = [];
  for (let i = 0; i < files.length; i += 8) {
    const got = await Promise.all(files.slice(i, i + 8).map(fetchFile));
    for (const g of got) bars.push(...g);
  }
  const inRange = bars.filter((k) => k.t >= from && k.t <= to).sort((a, b) => a.t - b.t);
  if (!inRange.length) return [];
  const scale = dkScale(code, median(inRange.map((k) => k.c)) ?? 0, ref);
  return inRange.map((k) => ({ t: k.t, o: k.o / scale, h: k.h / scale, l: k.l / scale, c: k.c / scale }));
}
