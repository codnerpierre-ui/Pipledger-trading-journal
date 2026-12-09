"use client";

import { useActionState, useState } from "react";
import { setTradeDiscipline, type DisciplineState } from "@/app/trades/discipline-actions";
import { BROKEN_RULE_REASONS } from "@/lib/checklist";
import { reasonLabel } from "@/lib/discipline-form";

const pill =
  "cursor-pointer rounded-full border px-3 py-1 text-xs has-[:checked]:font-medium " +
  "border-zinc-300 dark:border-zinc-700";

/** Rule-followed / rule-broken tags for one trade. Saves on submit. */
export function DisciplineTagger({
  tradeId,
  followedPlan,
  ruleBreaks,
}: {
  tradeId: string;
  followedPlan: boolean | null;
  ruleBreaks: string[];
}) {
  const [choice, setChoice] = useState<"yes" | "no" | "">(
    followedPlan === true ? "yes" : followedPlan === false ? "no" : "",
  );
  const [state, action, pending] = useActionState<DisciplineState, FormData>(
    setTradeDiscipline.bind(null, tradeId),
    { ok: false },
  );

  return (
    <form action={action} className="flex flex-col gap-2">
      <div className="flex flex-wrap gap-2" role="radiogroup" aria-label="Did you follow your rules?">
        <label className={`${pill} has-[:checked]:border-green-600 has-[:checked]:text-green-700`}>
          <input type="radio" name="followedPlan" value="yes" className="sr-only"
            checked={choice === "yes"} onChange={() => setChoice("yes")} />
          Rules followed
        </label>
        <label className={`${pill} has-[:checked]:border-red-600 has-[:checked]:text-red-700`}>
          <input type="radio" name="followedPlan" value="no" className="sr-only"
            checked={choice === "no"} onChange={() => setChoice("no")} />
          Rules broken
        </label>
      </div>
      {choice === "no" && (
        <fieldset className="flex flex-wrap gap-2">
          <legend className="mb-1 text-xs text-zinc-500">Which rules?</legend>
          {BROKEN_RULE_REASONS.map((r) => (
            <label key={r} className={`${pill} has-[:checked]:border-red-600`}>
              <input type="checkbox" name="ruleBreaks" value={r} className="sr-only"
                defaultChecked={ruleBreaks.includes(r)} />
              {reasonLabel(r)}
            </label>
          ))}
        </fieldset>
      )}
      <div className="flex items-center gap-3">
        <button type="submit" disabled={pending || choice === ""}
          className="rounded-md bg-zinc-900 px-3 py-1 text-xs text-white disabled:opacity-40 dark:bg-zinc-100 dark:text-zinc-900">
          {pending ? "Saving…" : "Save tag"}
        </button>
        {state.error && <span className="text-xs text-red-600">{state.error}</span>}
        {state.ok && !pending && <span className="text-xs text-zinc-500">Saved</span>}
      </div>
    </form>
  );
}
