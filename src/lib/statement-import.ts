// Read closed trades out of a MetaTrader statement: MT4 "Detailed Statement" (HTML),
// MT5 "Report" (HTML, often UTF-16) or a CSV with the same columns.
// Pure, so the browser (preview) and the server (save) share it.

import { computePnl, normalizePair, pipSize, riskUsd, round, type Direction } from "./pips";
import { instrument, isSymbol } from "./instruments";
import { inferExitReason, type ExitReason } from "./exit-reason";

export type Platform = "MT4" | "MT5" | "CSV";

/** One closed trade as the broker reported it. Times are UTC ISO strings. */
export interface ImportedTrade {
  ticket: string;
  pair: string;
  direction: Direction;
  lotSize: number;
  entryPrice: number;
  exitPrice: number;
  stopLoss: number | null;
  takeProfit: number | null;
  openedAt: string;
  closedAt: string;
  /** Broker profit before costs, in the account currency. */
  profit: number;
  /** Commission + taxes + swap as the broker shows them (costs are negative). */
  costs: number;
  /** "[sl]" / "[tp]" from the broker, when the statement has it. */
  closedBy?: "sl" | "tp";
}

export interface ParsedStatement {
  platform: Platform;
  login: string | null;
  currency: string | null;
  trades: ImportedTrade[];
  /** Symbols we couldn't read and how many trades each had. */
  unsupported: Record<string, number>;
  /** Open positions, balance rows, cancelled orders… */
  ignored: number;
}

export const MAX_IMPORT = 5000;

/* ── Text decoding ─────────────────────────────────────────────────── */

/** MT5 saves reports as UTF-16; MT4 and most CSVs are UTF-8 or Windows-1252. */
export function decodeStatement(bytes: Uint8Array): string {
  if (bytes[0] === 0xff && bytes[1] === 0xfe) return new TextDecoder("utf-16le").decode(bytes.subarray(2));
  if (bytes[0] === 0xfe && bytes[1] === 0xff) return new TextDecoder("utf-16be").decode(bytes.subarray(2));
  // UTF-16 without a byte-order mark: every other byte of plain text is zero.
  const n = Math.min(bytes.length, 400);
  let zeros = 0;
  for (let i = 1; i < n; i += 2) if (bytes[i] === 0) zeros++;
  if (n > 20 && zeros > n / 4) return new TextDecoder("utf-16le").decode(bytes);
  const utf8 = new TextDecoder("utf-8").decode(bytes);
  return utf8.includes("�") ? new TextDecoder("windows-1252").decode(bytes) : utf8;
}

/* ── Rows from HTML or CSV ─────────────────────────────────────────── */

interface Row { cells: string[]; title?: string }

const ENTITIES: Record<string, string> = { nbsp: " ", amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", "#39": "'" };
const clean = (s: string) =>
  s.replace(/<[^>]*>/g, " ")
    .replace(/&(#\d+|#x[0-9a-f]+|\w+);/gi, (m, e: string) => {
      const k = e.toLowerCase();
      if (k in ENTITIES) return ENTITIES[k];
      if (k.startsWith("#x")) return String.fromCharCode(parseInt(k.slice(2), 16));
      if (k.startsWith("#")) return String.fromCharCode(Number(k.slice(1)));
      return m;
    })
    .replace(/[\s ]+/g, " ")
    .trim();

/** Table rows of an HTML page. Hidden spacer cells (MT5) are dropped; colspans are kept as one cell. */
function htmlRows(html: string): Row[] {
  const rows: Row[] = [];
  for (const tr of html.matchAll(/<tr\b([^>]*)>([\s\S]*?)(?=<tr\b|<\/table>|$)/gi)) {
    const cells: string[] = [];
    let title = /title\s*=\s*["']([^"']*)["']/i.exec(tr[1])?.[1];
    for (const td of tr[2].matchAll(/<t([dh])\b([^>]*)>([\s\S]*?)(?=<t[dh]\b|<\/tr>|$)/gi)) {
      const attrs = td[2];
      if (/class\s*=\s*["']?[^"'>]*\bhidden\b/i.test(attrs)) continue;
      if (cells.length === 0) title ??= /title\s*=\s*["']([^"']*)["']/i.exec(attrs)?.[1];
      cells.push(clean(td[3].replace(/<\/t[dh]>[\s\S]*$/i, "")));
    }
    if (cells.length) rows.push({ cells, title });
  }
  return rows;
}

function csvRows(text: string): Row[] {
  const first = text.split(/\r?\n/, 1)[0] ?? "";
  const delim = [";", "\t", ","].map((d) => [d, first.split(d).length] as const).sort((a, b) => b[1] - a[1])[0][0];
  const rows: Row[] = [];
  let cell = "";
  let cells: string[] = [];
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quoted) {
      if (c === '"' && text[i + 1] === '"') { cell += '"'; i++; }
      else if (c === '"') quoted = false;
      else cell += c;
    } else if (c === '"') quoted = true;
    else if (c === delim) { cells.push(cell.trim()); cell = ""; }
    else if (c === "\n" || c === "\r") {
      if (c === "\r" && text[i + 1] === "\n") i++;
      cells.push(cell.trim());
      if (cells.some(Boolean)) rows.push({ cells });
      cells = [];
      cell = "";
    } else cell += c;
  }
  cells.push(cell.trim());
  if (cells.some(Boolean)) rows.push({ cells });
  return rows;
}

/* ── Columns ───────────────────────────────────────────────────────── */

type Col = "ticket" | "openTime" | "type" | "size" | "symbol" | "openPrice" | "sl" | "tp" | "closeTime" | "closePrice" | "commission" | "taxes" | "swap" | "profit";

/** Map a header row to column positions; null unless it looks like a trades table. */
function columns(header: string[]): Partial<Record<Col, number>> | null {
  const map: Partial<Record<Col, number>> = {};
  header.forEach((raw, i) => {
    const h = raw.toLowerCase().replace(/\s+/g, " ").replace(/[^a-z /]/g, "").trim();
    const set = (c: Col) => { if (map[c] == null) map[c] = i; };
    if (/^(ticket|position|order|deal|id)$/.test(h)) set("ticket");
    else if (/^(open|opened|open time|open date|open date time|opening time|entry time|time open)$/.test(h)) set("openTime");
    else if (/^(close|closed|close time|close date|close date time|closing time|exit time|time close)$/.test(h)) set("closeTime");
    else if (h === "time") { if (map.openTime == null) map.openTime = i; else set("closeTime"); }
    else if (/^(open price|entry price|opening price|entry)$/.test(h)) set("openPrice");
    else if (/^(close price|exit price|closing price|exit)$/.test(h)) set("closePrice");
    else if (h === "price") { if (map.openPrice == null) map.openPrice = i; else set("closePrice"); }
    else if (/^(type|side|direction|action|long\/short|opening direction)$/.test(h)) set("type");
    else if (/^(size|volume|lots?|lot size)$/.test(h)) set("size");
    else if (/^(item|symbol|instrument|pair)$/.test(h)) set("symbol");
    else if (/^(s ?\/ ?l|sl|stop loss)$/.test(h)) set("sl");
    else if (/^(t ?\/ ?p|tp|take profit)$/.test(h)) set("tp");
    else if (/^commissions?$/.test(h)) set("commission");
    else if (/^(taxes|tax)$/.test(h)) set("taxes");
    else if (/^swaps?$/.test(h)) set("swap");
    else if (/^(profit|p\/?l|pnl|net profit)$/.test(h)) set("profit");
  });
  const need: Col[] = ["openTime", "type", "size", "symbol", "openPrice", "closeTime", "closePrice", "profit"];
  return need.every((c) => map[c] != null) ? map : null;
}

/* ── Values ────────────────────────────────────────────────────────── */

export function parseNum(s: string | undefined): number | null {
  if (s == null) return null;
  let t = s.replace(/[\s '$]/g, "").split("/")[0];
  // European decimals ("1,08542", "-12,50") in semicolon CSVs.
  if (/^-?\d+,\d+$/.test(t)) t = t.replace(",", ".");
  if (!t || t === "-") return null;
  const v = Number(t);
  return Number.isFinite(v) ? v : null;
}

/**
 * The broker server's clock: minutes from UTC, or "ny" for the usual
 * "New York close" servers (UTC+2, UTC+3 while the US is on summer time).
 */
export type ServerZone = number | "ny";

/** Is the US on daylight saving time at this instant? (2nd Sunday of March → 1st Sunday of November) */
export function usDst(ms: number): boolean {
  const y = new Date(ms).getUTCFullYear();
  const sunday = (month: number, nth: number) => {
    const dow = new Date(Date.UTC(y, month, 1)).getUTCDay();
    return 1 + ((7 - dow) % 7) + (nth - 1) * 7;
  };
  return ms >= Date.UTC(y, 2, sunday(2, 2), 7) && ms < Date.UTC(y, 10, sunday(10, 1), 6);
}

export const zoneMinutes = (zone: ServerZone, serverMs: number) => (zone === "ny" ? (usDst(serverMs - 120 * 60_000) ? 180 : 120) : zone);

/**
 * "2024.01.15 10:23:45", "2024-01-15 10:23", "2024/01/15T10:23:45" or "15.01.2024 10:23"
 * in server time → UTC ms. Times that carry their own zone ("…Z", "+02:00") are used as is.
 */
export function parseServerTime(s: string, zone: ServerZone): number | null {
  const t = s.trim();
  if (/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d+)?)?(Z|[+-]\d{2}:?\d{2})$/.test(t)) {
    const ms = Date.parse(t);
    return Number.isNaN(ms) ? null : ms;
  }
  let m = /^(\d{4})[.\-/](\d{1,2})[.\-/](\d{1,2})[ T]+(\d{1,2}):(\d{2})(?::(\d{2}))?/.exec(t);
  let ymd = m ? [+m[1], +m[2], +m[3]] : null;
  if (!m) {
    // Day first with dots, as European exports write it.
    m = /^(\d{1,2})\.(\d{1,2})\.(\d{4})[ T]+(\d{1,2}):(\d{2})(?::(\d{2}))?/.exec(t);
    if (!m) return null;
    ymd = [+m[3], +m[2], +m[1]];
  }
  const ms = Date.UTC(ymd![0], ymd![1] - 1, ymd![2], +m[4], +m[5], +(m[6] ?? 0));
  return Number.isNaN(ms) ? null : ms - zoneMinutes(zone, ms) * 60_000;
}

/** Broker symbol ("eurusd.m", "GBPJPYpro", "XAUUSD#", "GOLD", "US100.cash", "USOIL") → journal symbol. */
export function toPair(symbol: string): string | null {
  const sym = instrument(symbol).symbol;
  return isSymbol(sym) ? sym : null;
}

function side(s: string): Direction | null | "other" {
  const t = s.toLowerCase().trim();
  if (t === "buy" || t === "long") return "LONG";
  if (t === "sell" || t === "short") return "SHORT";
  return "other"; // balance, credit, buy limit (cancelled)…
}

/* ── Statement ─────────────────────────────────────────────────────── */

/** Every closed buy/sell trade in a statement, with times moved from the broker server's clock to UTC. */
export function parseStatement(text: string, zone: ServerZone = 0): ParsedStatement {
  const isHtml = /<table\b/i.test(text);
  const plain = isHtml ? clean(text.replace(/<\/(td|th|tr|div|p|br)>/gi, " | ")) : text;
  const platform: Platform = !isHtml ? "CSV" : /MetaTrader\s*5|Trade History Report|\bPositions\b/i.test(plain) ? "MT5" : "MT4";
  const login = /Account:?\s*\|?\s*(\d{3,})/i.exec(plain)?.[1] ?? null;
  const currency = /Currency:?\s*\|?\s*([A-Z]{3})\b/.exec(plain)?.[1] ?? /Account:?\s*\|?\s*\d+\s*\(([A-Z]{3})\b/i.exec(plain)?.[1] ?? null;
  const rows = isHtml ? htmlRows(text) : csvRows(text);

  const out: ParsedStatement = { platform, login, currency, trades: [], unsupported: {}, ignored: 0 };
  const seen = new Set<string>();
  let map: Partial<Record<Col, number>> | null = null;
  let width = 0;
  for (const row of rows) {
    const c = row.cells;
    const header = columns(c);
    if (header) { map = header; width = c.length; continue; }
    if (!map) continue;
    // A section title ("Open Trades", "Orders", "Deals"…) ends the table.
    if (c.length <= 2 && c.join(" ").length > 2 && !/\d{4}[.\-/]\d/.test(c[0] ?? "")) {
      if (/open (trades|positions)|working orders|orders|deals|summary|results|closed p\/l/i.test(c.join(" "))) map = null;
      continue;
    }
    if (c.length < width - 1) { if (/\d{4}[.\-/]\d/.test(c[1] ?? c[0] ?? "")) out.ignored++; continue; }
    const get = (k: Col) => (map![k] != null ? c[map![k]!] : undefined);
    const dir = side(get("type") ?? "");
    if (dir === "other" || dir == null) { out.ignored++; continue; }
    const opened = parseServerTime(get("openTime") ?? "", zone);
    const closed = parseServerTime(get("closeTime") ?? "", zone);
    const entry = parseNum(get("openPrice"));
    const exit = parseNum(get("closePrice"));
    const lots = parseNum(get("size"));
    const profit = parseNum(get("profit"));
    if (opened == null || closed == null || !(entry! > 0) || !(exit! > 0) || !(lots! > 0) || profit == null) { out.ignored++; continue; }
    const symbol = get("symbol") ?? "";
    const pair = toPair(symbol);
    if (!pair) {
      const k = symbol.toUpperCase() || "?";
      out.unsupported[k] = (out.unsupported[k] ?? 0) + 1;
      continue;
    }
    const ticket = (get("ticket") ?? "").replace(/\D/g, "") || `${pair}-${opened}-${closed}-${entry}`;
    if (seen.has(ticket)) continue;
    seen.add(ticket);
    const sl = parseNum(get("sl"));
    const tp = parseNum(get("tp"));
    const tag = (row.title ?? "").toLowerCase();
    out.trades.push({
      ticket,
      pair,
      direction: dir,
      lotSize: lots!,
      entryPrice: entry!,
      exitPrice: exit!,
      stopLoss: sl && sl > 0 ? sl : null,
      takeProfit: tp && tp > 0 ? tp : null,
      openedAt: new Date(opened).toISOString(),
      closedAt: new Date(Math.max(opened, closed)).toISOString(),
      profit,
      costs: round((parseNum(get("commission")) ?? 0) + (parseNum(get("taxes")) ?? 0) + (parseNum(get("swap")) ?? 0), 2),
      ...(tag.includes("[sl") ? { closedBy: "sl" as const } : tag.includes("[tp") ? { closedBy: "tp" as const } : {}),
    });
  }
  out.trades.sort((a, b) => a.closedAt.localeCompare(b.closedAt));
  return out;
}

/* ── Server side ───────────────────────────────────────────────────── */

const fin = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);

/** Validate trades sent by the browser. Bad rows are dropped, never trusted. */
export function cleanImported(raw: unknown): ImportedTrade[] {
  if (!Array.isArray(raw)) return [];
  const out: ImportedTrade[] = [];
  for (const r of raw.slice(0, MAX_IMPORT)) {
    if (!r || typeof r !== "object") continue;
    const t = r as Record<string, unknown>;
    const pair = typeof t.pair === "string" ? normalizePair(t.pair) : "";
    if (!isSymbol(pair)) continue;
    if (t.direction !== "LONG" && t.direction !== "SHORT") continue;
    if (typeof t.ticket !== "string" || !t.ticket || t.ticket.length > 80) continue;
    if (!fin(t.entryPrice) || t.entryPrice <= 0 || !fin(t.exitPrice) || t.exitPrice <= 0) continue;
    if (!fin(t.lotSize) || t.lotSize <= 0 || t.lotSize > 10_000) continue;
    if (!fin(t.profit) || !fin(t.costs)) continue;
    const opened = Date.parse(String(t.openedAt));
    const closed = Date.parse(String(t.closedAt));
    if (Number.isNaN(opened) || Number.isNaN(closed) || closed < opened) continue;
    if (opened < Date.UTC(1995, 0, 1) || closed > Date.now() + 2 * 86400_000) continue;
    const lvl = (v: unknown) => (fin(v) && v > 0 ? v : null);
    out.push({
      ticket: t.ticket,
      pair,
      direction: t.direction,
      lotSize: t.lotSize,
      entryPrice: t.entryPrice,
      exitPrice: t.exitPrice,
      stopLoss: lvl(t.stopLoss),
      takeProfit: lvl(t.takeProfit),
      openedAt: new Date(opened).toISOString(),
      closedAt: new Date(closed).toISOString(),
      profit: round(t.profit, 2),
      costs: round(t.costs, 2),
      ...(t.closedBy === "sl" || t.closedBy === "tp" ? { closedBy: t.closedBy } : {}),
    });
  }
  return out;
}

/** Journal row for an imported trade: P&L is the broker's, net of commission and swap. */
export function toTradeRow(t: ImportedTrade, opts: { login: string | null; account: string | null }) {
  const base = { pair: t.pair, direction: t.direction, entryPrice: t.entryPrice, exitPrice: t.exitPrice, stopLoss: t.stopLoss, lotSize: t.lotSize };
  const { pnlPips } = computePnl(base);
  let exitReason: ExitReason = inferExitReason({ pair: t.pair, entryPrice: t.entryPrice, exitPrice: t.exitPrice, stopLoss: t.stopLoss, takeProfit: t.takeProfit });
  if (t.closedBy === "tp") exitReason = "TP";
  else if (t.closedBy === "sl") exitReason = t.stopLoss != null && Math.abs(t.stopLoss - t.entryPrice) <= pipSize(t.pair) ? "BE" : "SL";
  return {
    externalId: `${opts.login ? `${opts.login}:` : ""}${t.ticket}`,
    pair: t.pair,
    direction: t.direction,
    status: "CLOSED" as const,
    entryPrice: t.entryPrice,
    exitPrice: t.exitPrice,
    exitReason,
    stopLoss: t.stopLoss,
    takeProfit: t.takeProfit,
    lotSize: t.lotSize,
    openedAt: new Date(t.openedAt),
    closedAt: new Date(t.closedAt),
    pnl: round(t.profit + t.costs, 2),
    pnlPips,
    initialRisk: riskUsd(base),
    fees: round(-t.costs, 2),
    account: opts.account,
    tags: ["imported"],
  };
}
