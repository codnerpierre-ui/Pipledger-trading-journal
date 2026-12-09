import { BROKEN_RULE_REASONS, DEFAULT_CHECKLIST, type ChecklistAnswers, type ChecklistItem } from "./checklist";

/** Form field name for a checklist item. */
export const checklistField = (id: string) => `checklist.${id}`;

/** Read pre-trade checklist checkboxes ("checklist.<id>") from a form. */
export function parseChecklist(
  form: FormData,
  items: ChecklistItem[] = DEFAULT_CHECKLIST,
): ChecklistAnswers {
  return Object.fromEntries(items.map((i) => [i.id, form.get(checklistField(i.id)) != null]));
}

export interface DisciplineInput {
  followedPlan: boolean | null;
  ruleBreaks: string[];
}

const KNOWN_REASONS = new Set<string>(BROKEN_RULE_REASONS);

/**
 * Read the rule tag ("followedPlan": "yes" | "no" | "") and broken-rule reasons
 * ("ruleBreaks", repeated) from a form. Reasons only apply when rules were broken.
 */
export function parseDiscipline(form: FormData): DisciplineInput {
  const raw = String(form.get("followedPlan") ?? "");
  const followedPlan = raw === "yes" ? true : raw === "no" ? false : null;
  const ruleBreaks =
    followedPlan === false
      ? [...new Set(form.getAll("ruleBreaks").map(String))].filter((r) => KNOWN_REASONS.has(r))
      : [];
  return { followedPlan, ruleBreaks };
}

/** Human label for a broken-rule reason slug. */
export function reasonLabel(slug: string): string {
  const labels: Record<string, string> = {
    "moved-stop": "Moved stop",
    "no-setup": "No valid setup",
    oversized: "Oversized position",
    "revenge-trade": "Revenge trade",
    "early-exit": "Exited early",
    "fomo-entry": "FOMO entry",
  };
  return labels[slug] ?? slug;
}
