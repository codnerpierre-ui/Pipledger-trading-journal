import { MAJORS } from "./market";

export interface ProfileInput {
  displayName: string | null;
  riskPerTrade: number | null;
  favoriteCurrencies: string[];
}

export type ProfileParseResult = { ok: true; data: ProfileInput } | { ok: false; errors: Partial<Record<keyof ProfileInput, string>> };

/** Parse the profile settings form. */
export function parseProfileForm(fd: FormData): ProfileParseResult {
  const errors: Partial<Record<keyof ProfileInput, string>> = {};
  const name = String(fd.get("displayName") ?? "").trim().replace(/\s+/g, " ");
  if (name.length > 40) errors.displayName = "Keep it under 40 characters";

  const riskRaw = String(fd.get("riskPerTrade") ?? "").trim().replace("%", "");
  let riskPerTrade: number | null = null;
  if (riskRaw) {
    const n = Number(riskRaw);
    if (!Number.isFinite(n) || n <= 0 || n > 100) errors.riskPerTrade = "Enter a percentage between 0 and 100";
    else riskPerTrade = n;
  }

  const allowed = new Set<string>(MAJORS);
  const favoriteCurrencies = [...new Set(fd.getAll("currencies").map(String))].filter((c) => allowed.has(c));

  if (Object.keys(errors).length) return { ok: false, errors };
  return { ok: true, data: { displayName: name || null, riskPerTrade, favoriteCurrencies } };
}
