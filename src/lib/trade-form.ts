// Parses and validates the add/edit trade form. Pure, so it is easy to test.
import type { ChecklistAnswers } from "./checklist";
import { normalizeAccountName } from "./account-form";
import { parseRecordedChecklist } from "./discipline-form";
import { computePnl, normalizePair, riskUsd, round, type Direction } from "./pips";
import { isSymbol } from "./instruments";
import { inferExitReason, isExitReason, type ExitReason } from "./exit-reason";

export interface TradeInput {
  pair: string;
  direction: Direction;
  status: "OPEN" | "CLOSED";
  entryPrice: number;
  exitPrice: number | null;
  /** How the trade closed (TP, SL, break-even or manual); null while open. */
  exitReason: ExitReason | null;
  stopLoss: number | null;
  takeProfit: number | null;
  lotSize: number;
  openedAt: Date;
  closedAt: Date | null;
  fees: number;
  pnl: number | null;
  pnlPips: number | null;
  initialRisk: number | null;
  setup: string | null;
  notes: string | null;
  tags: string[];
  /** Account name, e.g. "FTMO 100K"; null when not set. */
  account: string | null;
  /** Pre-trade checklist answers; null when not recorded. */
  checklist: ChecklistAnswers | null;
}

export type FieldErrors = Partial<Record<string, string>>;

export type ParseResult =
  | { ok: true; data: TradeInput }
  | { ok: false; errors: FieldErrors };

function text(fd: FormData, key: string): string {
  const v = fd.get(key);
  return typeof v === "string" ? v.trim() : "";
}

export function parseTags(raw: string): string[] {
  const seen = new Set<string>();
  for (const t of raw.split(",")) {
    const tag = t.trim().toLowerCase().replace(/\s+/g, "-");
    if (tag) seen.add(tag);
  }
  return [...seen];
}

export function parseTradeForm(fd: FormData): ParseResult {
  const errors: FieldErrors = {};

  const num = (key: string, opts: { required?: boolean; positive?: boolean } = {}): number | null => {
    const raw = text(fd, key);
    if (!raw) {
      if (opts.required) errors[key] = "Required";
      return null;
    }
    const n = Number(raw);
    if (!Number.isFinite(n)) {
      errors[key] = "Must be a number";
      return null;
    }
    if (opts.positive && n <= 0) {
      errors[key] = "Must be greater than 0";
      return null;
    }
    return n;
  };

  const date = (key: string, required: boolean): Date | null => {
    const raw = text(fd, key);
    if (!raw) {
      if (required) errors[key] = "Required";
      return null;
    }
    const d = new Date(raw);
    if (Number.isNaN(d.getTime())) {
      errors[key] = "Invalid date";
      return null;
    }
    return d;
  };

  // Any instrument: forex, metals, oil, indices, crypto, futures, stocks…
  const pair = normalizePair(text(fd, "pair"));
  if (!pair) errors.pair = "Required";
  else if (!isSymbol(pair)) errors.pair = "Use a symbol like EURUSD, XAUUSD, USOIL, NAS100 or BTCUSD";

  const dirRaw = text(fd, "direction");
  if (dirRaw !== "LONG" && dirRaw !== "SHORT") errors.direction = "Choose long or short";
  const direction = dirRaw as Direction;

  const entryPrice = num("entryPrice", { required: true, positive: true });
  let exitPrice = num("exitPrice", { positive: true });
  const stopLoss = num("stopLoss", { positive: true });
  const takeProfit = num("takeProfit", { positive: true });

  // "TP" / "SL" / "BE" close the trade at that level when no exit price is typed.
  const reasonRaw = text(fd, "exitReason");
  let exitReason: ExitReason | null = null;
  if (reasonRaw) {
    if (!isExitReason(reasonRaw)) errors.exitReason = "Choose how the trade closed";
    else {
      exitReason = reasonRaw;
      if (exitPrice == null && !errors.exitPrice) {
        if (reasonRaw === "TP") {
          if (takeProfit != null) exitPrice = takeProfit;
          else if (!errors.takeProfit) errors.takeProfit = "Add the take profit price (or the exit price)";
        } else if (reasonRaw === "SL") {
          if (stopLoss != null) exitPrice = stopLoss;
          else if (!errors.stopLoss) errors.stopLoss = "Add the stop loss price (or the exit price)";
        } else if (reasonRaw === "BE") {
          if (entryPrice != null) exitPrice = entryPrice;
        } else errors.exitPrice = "Add the exit price";
      }
    }
  }
  const lotSize = num("lotSize", { required: true, positive: true });
  const fees = num("fees") ?? 0;
  const pnlOverride = num("pnl");
  const openedAt = date("openedAt", true);
  let closedAt = date("closedAt", false);

  if (openedAt && closedAt && closedAt < openedAt) errors.closedAt = "Must be after the open time";
  if (closedAt && exitPrice == null && !errors.exitPrice) errors.exitPrice = "Add the exit price to close the trade";

  if (Object.keys(errors).length > 0) return { ok: false, errors };

  const status = exitPrice != null ? "CLOSED" : "OPEN";
  if (status === "CLOSED" && !exitReason) exitReason = inferExitReason({ pair, entryPrice: entryPrice!, exitPrice: exitPrice!, stopLoss, takeProfit });
  if (status === "CLOSED" && !closedAt) closedAt = new Date();

  const base = { pair, direction, entryPrice: entryPrice!, exitPrice, stopLoss, lotSize: lotSize! };
  const { pnlPips, pnlUsd } = computePnl(base);
  // Crosses, non-USD indices and unknown symbols can't be valued in USD here, so a typed-in P&L wins.
  const gross = status === "CLOSED" ? (pnlOverride ?? pnlUsd) : null;

  return {
    ok: true,
    data: {
      ...base,
      status,
      exitReason: status === "CLOSED" ? exitReason : null,
      takeProfit,
      openedAt: openedAt!,
      closedAt: status === "CLOSED" ? closedAt : null,
      fees,
      pnl: gross == null ? null : round(gross - fees, 2),
      pnlPips,
      initialRisk: riskUsd(base),
      setup: text(fd, "setup") || null,
      notes: text(fd, "notes") || null,
      tags: parseTags(text(fd, "tags")),
      account: normalizeAccountName(text(fd, "account")) || null,
      checklist: parseRecordedChecklist(fd),
    },
  };
}
