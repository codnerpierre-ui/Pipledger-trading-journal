"use client";

import { useState } from "react";
import { DEFAULT_CHECKLIST, evaluateChecklist, type ChecklistAnswers, type ChecklistItem } from "@/lib/checklist";
import { checklistField } from "@/lib/discipline-form";
import { T } from "./prefs";

/**
 * Pre-trade checklist checkboxes for the new-trade form. Submits as
 * "checklist.<id>" fields; read them with parseChecklist().
 */
export function PreTradeChecklist({
  items = DEFAULT_CHECKLIST,
  initial = {},
}: {
  items?: ChecklistItem[];
  initial?: ChecklistAnswers;
}) {
  const [answers, setAnswers] = useState<ChecklistAnswers>(initial);
  const result = evaluateChecklist(answers, items);

  return (
    <fieldset className="flex flex-col gap-2 rounded-lg border border-zinc-200 p-4 dark:border-zinc-800">
      <legend className="px-1 text-sm font-medium"><T>{"Pre-trade checklist"}</T></legend>
      {items.map((item) => (
        <label key={item.id} className="flex items-start gap-2 text-sm">
          <input
            type="checkbox"
            name={checklistField(item.id)}
            checked={!!answers[item.id]}
            onChange={(e) => setAnswers((a) => ({ ...a, [item.id]: e.target.checked }))}
            className="mt-0.5"
          />
          <span>
            {<T>{item.label}</T>}
            {item.required && <span className="ml-1 text-xs text-zinc-500"><T>{"(required)"}</T></span>}
          </span>
        </label>
      ))}
      <p className={`mt-1 text-xs ${result.passed ? "text-green-700" : "text-amber-700"}`}>
        {result.passed
          ? <T>{`All required checks done (${result.ticked}/${result.total}).`}</T>
          : <T>{`${result.missingRequired.length} required check${result.missingRequired.length === 1 ? "" : "s"} not ticked. Is this trade really in your plan?`}</T>}
      </p>
    </fieldset>
  );
}
