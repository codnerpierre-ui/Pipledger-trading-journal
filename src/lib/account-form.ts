// Parses and validates the account settings form. Pure, so it is easy to test.
import { DRAWDOWN_MODES, isResetZone, type DrawdownMode, type ResetZone } from "./prop-guard";

export const ACCOUNT_KINDS = ["Prop challenge", "Funded", "Personal", "Demo"] as const;

export interface AccountInput {
  name: string;
  kind: string;
  startingBalance: number;
  profitTarget: number | null;
  maxDrawdown: number | null;
  dailyLossLimit: number | null;
  drawdownMode: DrawdownMode;
  resetZone: ResetZone;
  riskPercent: number | null;
}

export type AccountParseResult =
  | { ok: true; data: AccountInput }
  | { ok: false; errors: Partial<Record<keyof AccountInput, string>> };

function text(fd: FormData, key: string): string {
  const v = fd.get(key);
  return typeof v === "string" ? v.trim() : "";
}

/** Collapse whitespace so "FTMO  100K " and "FTMO 100K" are the same account. */
export function normalizeAccountName(raw: string): string {
  return raw.trim().replace(/\s+/g, " ");
}

export function parseAccountForm(fd: FormData): AccountParseResult {
  const errors: Partial<Record<keyof AccountInput, string>> = {};

  const money = (key: keyof AccountInput, required: boolean): number | null => {
    const raw = text(fd, key).replace(/[$,\s]/g, "");
    if (!raw) {
      if (required) errors[key] = "Required";
      return null;
    }
    const n = Number(raw);
    if (!Number.isFinite(n) || n < 0) {
      errors[key] = "Enter a positive amount";
      return null;
    }
    return n;
  };

  const name = normalizeAccountName(text(fd, "name"));
  if (!name) errors.name = "Give the account a name";
  else if (name.length > 60) errors.name = "Keep it under 60 characters";

  const kind = text(fd, "kind") || "Personal";
  const startingBalance = money("startingBalance", true);
  const profitTarget = money("profitTarget", false);
  const maxDrawdown = money("maxDrawdown", false);
  const dailyLossLimit = money("dailyLossLimit", false);
  const riskPercent = money("riskPercent", false);
  if (riskPercent != null && riskPercent > 20) errors.riskPercent = "Use a % between 0.1 and 20";
  const modeRaw = text(fd, "drawdownMode");
  const drawdownMode: DrawdownMode = (DRAWDOWN_MODES as readonly string[]).includes(modeRaw) ? (modeRaw as DrawdownMode) : "static";
  const zoneRaw = text(fd, "resetZone");
  const resetZone: ResetZone = isResetZone(zoneRaw) ? zoneRaw : "Europe/Prague";

  if (Object.keys(errors).length > 0) return { ok: false, errors };
  return {
    ok: true,
    data: {
      name,
      kind,
      startingBalance: startingBalance!,
      profitTarget: profitTarget || null,
      maxDrawdown: maxDrawdown || null,
      dailyLossLimit: dailyLossLimit || null,
      drawdownMode,
      resetZone,
      riskPercent: riskPercent || null,
    },
  };
}
