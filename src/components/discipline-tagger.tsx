"use client";

import { useActionState, useState } from "react";
import { setTradeDiscipline, type DisciplineState } from "@/app/trades/discipline-actions";
import { BROKEN_RULE_REASONS } from "@/lib/checklist";
import { reasonLabel } from "@/lib/discipline-form";
import { T, useT } from "./prefs";

// Styled from state, not :checked, because React resets the form after the action runs.
const pill = (on: boolean, tone: "green" | "red") =>
  "cursor-pointer rounded-full border px-3 py-1 text-xs " +
  (!on
    ? "border-zinc-300 dark:border-zinc-700"
    : tone === "green"
      ? "border-green-600 font-medium text-green-700"
      : "border-red-600 font-medium text-red-700");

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
  const __t = useT();
  const [choice, setChoice] = useState<"yes" | "no" | "">(
    followedPlan === true ? "yes" : followedPlan === false ? "no" : "",
  );
  const [reasons, setReasons] = useState<string[]>(ruleBreaks);
  const [state, action, pending] = useActionState<DisciplineState, FormData>(
    setTradeDiscipline.bind(null, tradeId),
    { ok: false },
  );

  return (
    <form action={action} className="flex flex-col gap-2">
      <div className="flex flex-wrap gap-2" role="radiogroup" aria-label={__t("Did you follow your rules?")}>
        <label className={pill(choice === "yes", "green")}>
          <input type="radio" name="followedPlan" value="yes" className="sr-only"
            checked={choice === "yes"} onChange={() => setChoice("yes")} />
          <T>{"Rules followed"}</T>
        </label>
        <label className={pill(choice === "no", "red")}>
          <input type="radio" name="followedPlan" value="no" className="sr-only"
            checked={choice === "no"} onChange={() => setChoice("no")} />
          <T>{"Rules broken"}</T>
        </label>
      </div>
      {choice === "no" && (
        <fieldset className="flex flex-wrap gap-2">
          <legend className="mb-1 text-xs text-zinc-500"><T>{"Which rules?"}</T></legend>
          {BROKEN_RULE_REASONS.map((r) => (
            <label key={r} className={pill(reasons.includes(r), "red")}>
              <input type="checkbox" name="ruleBreaks" value={r} className="sr-only"
                checked={reasons.includes(r)}
                onChange={(e) => setReasons((rs) => (e.target.checked ? [...rs, r] : rs.filter((x) => x !== r)))} />
              {reasonLabel(r)}
            </label>
          ))}
        </fieldset>
      )}
      <div className="flex items-center gap-3">
        <button type="submit" disabled={pending || choice === ""}
          className="rounded-md bg-zinc-900 px-3 py-1 text-xs text-white disabled:opacity-40 dark:bg-zinc-100 dark:text-zinc-900">
          {pending ? <T>{"Saving…"}</T> : <T>{"Save tag"}</T>}
        </button>
        {state.error && <span className="text-xs text-red-600">{<T>{state.error}</T>}</span>}
        {state.ok && !pending && <span className="text-xs text-zinc-500"><T>{"Saved"}</T></span>}
      </div>
    </form>
  );
}
