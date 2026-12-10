/**
 * Retail positioning (Myfxbook Community Outlook): what share of retail traders
 * are long or short each symbol. Most retail traders lose, so a crowded side is
 * read as a contrarian signal.
 */

export interface SentimentRow {
  symbol: string;
  longPct: number;
  shortPct: number;
  longPositions: number | null;
  shortPositions: number | null;
  longVolume: number | null; // lots
  shortVolume: number | null;
  avgLongPrice: number | null;
  avgShortPrice: number | null;
}

const num = (v: unknown): number | null => {
  const n = typeof v === "string" ? Number(v) : typeof v === "number" ? v : NaN;
  return Number.isFinite(n) ? n : null;
};

interface MyfxbookSymbol {
  name?: string;
  shortPercentage?: number | string;
  longPercentage?: number | string;
  shortVolume?: number | string;
  longVolume?: number | string;
  longPositions?: number | string;
  shortPositions?: number | string;
  avgShortPrice?: number | string;
  avgLongPrice?: number | string;
}

/** Parse get-community-outlook.json. Throws on an API error so the caller can re-login. */
export function parseOutlook(json: unknown): SentimentRow[] {
  const j = json as { error?: boolean | string; message?: string; symbols?: MyfxbookSymbol[] } | null;
  if (!j || j.error === true || j.error === "true") throw new Error(j?.message || "Myfxbook error");
  const rows: SentimentRow[] = [];
  for (const s of j.symbols ?? []) {
    const longPct = num(s.longPercentage);
    const shortPct = num(s.shortPercentage);
    if (!s.name || longPct == null || shortPct == null) continue;
    rows.push({
      symbol: s.name.toUpperCase().replace(/[^A-Z0-9]/g, ""),
      longPct,
      shortPct,
      longPositions: num(s.longPositions),
      shortPositions: num(s.shortPositions),
      longVolume: num(s.longVolume),
      shortVolume: num(s.shortVolume),
      avgLongPrice: num(s.avgLongPrice),
      avgShortPrice: num(s.avgShortPrice),
    });
  }
  return rows;
}

export type CrowdRead = "extreme-long" | "long" | "balanced" | "short" | "extreme-short";

/** How crowded the retail side is. 60%+ is crowded, 75%+ is extreme. */
export function crowd(r: Pick<SentimentRow, "longPct">): CrowdRead {
  if (r.longPct >= 75) return "extreme-long";
  if (r.longPct >= 60) return "long";
  if (r.longPct <= 25) return "extreme-short";
  if (r.longPct <= 40) return "short";
  return "balanced";
}

/** The contrarian bias: opposite to a crowded retail side. */
export function contrarian(r: Pick<SentimentRow, "longPct">): { bias: "bullish" | "bearish" | "neutral"; label: string } {
  const c = crowd(r);
  if (c === "extreme-long") return { bias: "bearish", label: "Retail heavily long → contrarian bearish" };
  if (c === "long") return { bias: "bearish", label: "Retail mostly long → leaning bearish" };
  if (c === "extreme-short") return { bias: "bullish", label: "Retail heavily short → contrarian bullish" };
  if (c === "short") return { bias: "bullish", label: "Retail mostly short → leaning bullish" };
  return { bias: "neutral", label: "Balanced positioning" };
}

/** Sort by how one-sided the crowd is. */
export const byExtremity = (a: SentimentRow, b: SentimentRow) => Math.abs(b.longPct - 50) - Math.abs(a.longPct - 50);
