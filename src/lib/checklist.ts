/**
 * Pre-trade checklist for PipLedger. The trader ticks each item before
 * logging a trade; the answers are stored on the trade, and a trade whose
 * required items were all ticked counts as rules followed unless the trader
 * marks it otherwise after the fact.
 */

export interface ChecklistItem {
  id: string;
  label: string;
  /** Required items must be ticked for the trade to count as following the rules. */
  required: boolean;
}

export const DEFAULT_CHECKLIST: ChecklistItem[] = [
  { id: "setup", label: "This is one of my defined setups", required: true },
  { id: "stop", label: "Stop loss is set before entry", required: true },
  { id: "risk", label: "Risk is within my per-trade limit", required: true },
  { id: "rr", label: "Reward to risk is at least 1.5R", required: false },
  { id: "news", label: "No high-impact news in the next 30 minutes", required: false },
  { id: "state", label: "I'm calm and not chasing a loss", required: true },
];

/** Answers keyed by item id. */
export type ChecklistAnswers = Record<string, boolean>;

export interface ChecklistResult {
  ticked: number;
  total: number;
  missingRequired: ChecklistItem[];
  /** True when every required item is ticked. */
  passed: boolean;
}

export function evaluateChecklist(
  answers: ChecklistAnswers,
  items: ChecklistItem[] = DEFAULT_CHECKLIST,
): ChecklistResult {
  const missingRequired = items.filter((i) => i.required && !answers[i.id]);
  return {
    ticked: items.filter((i) => answers[i.id]).length,
    total: items.length,
    missingRequired,
    passed: missingRequired.length === 0,
  };
}

/** Rule tags a trader can attach to a trade after it closes. */
export const RULE_TAGS = {
  followed: "rules-followed",
  broken: "rules-broken",
} as const;

/** Common ways rules get broken, offered as quick tags on a broken trade. */
export const BROKEN_RULE_REASONS = [
  "moved-stop",
  "no-setup",
  "oversized",
  "revenge-trade",
  "early-exit",
  "fomo-entry",
] as const;
