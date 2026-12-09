"use client";

import { useActionState, useState, useTransition, type ReactNode } from "react";
import { ACCOUNT_KINDS } from "@/lib/account-form";
import { deleteAccount, saveAccount, type AccountFormState } from "./actions";

export interface AccountValues {
  name: string;
  kind: string;
  startingBalance: string;
  profitTarget: string;
  maxDrawdown: string;
}

export const emptyAccount: AccountValues = { name: "", kind: "Prop challenge", startingBalance: "", profitTarget: "", maxDrawdown: "" };

function Field({ label, hint, error, children }: { label: string; hint?: string; error?: string; children: ReactNode }) {
  return (
    <label className="pl-field">
      <span className="pl-field-label">{label}</span>
      {children}
      {error ? <span className="pl-field-error">{error}</span> : hint ? <span className="pl-field-hint">{hint}</span> : null}
    </label>
  );
}

/** Add or edit an account's settings. */
export function AccountForm({ id = null, initial = emptyAccount, submitLabel = "Add account" }: {
  id?: string | null;
  initial?: AccountValues;
  submitLabel?: string;
}) {
  const [state, action, pending] = useActionState<AccountFormState, FormData>(saveAccount.bind(null, id), {});
  const e = state.errors ?? {};
  // After a validation error, refill with what was typed. After a save, start fresh (new) or keep the saved values (edit).
  const v: AccountValues = state.values && !state.ok ? { ...initial, ...state.values } : initial;
  return (
    <form key={state.attempt ?? 0} action={action} className="pl-form">
      <div className="pl-form-grid">
        <Field label="Account name" error={e.name}>
          <input name="name" defaultValue={v.name} placeholder="e.g. FTMO 100K" className={`pl-input ${e.name ? "is-error" : ""}`} />
        </Field>
        <Field label="Type">
          <select name="kind" defaultValue={v.kind} className="pl-input">
            {ACCOUNT_KINDS.map((k) => <option key={k} value={k}>{k}</option>)}
          </select>
        </Field>
        <Field label="Starting balance ($)" error={e.startingBalance}>
          <input name="startingBalance" inputMode="decimal" defaultValue={v.startingBalance} placeholder="100000" className={`pl-input ${e.startingBalance ? "is-error" : ""}`} />
        </Field>
        <Field label="Profit target ($)" hint="Optional. Profit needed to pass." error={e.profitTarget}>
          <input name="profitTarget" inputMode="decimal" defaultValue={v.profitTarget} placeholder="10000" className={`pl-input ${e.profitTarget ? "is-error" : ""}`} />
        </Field>
        <Field label="Max drawdown ($)" hint="Optional. Loss limit from the rules." error={e.maxDrawdown}>
          <input name="maxDrawdown" inputMode="decimal" defaultValue={v.maxDrawdown} placeholder="10000" className={`pl-input ${e.maxDrawdown ? "is-error" : ""}`} />
        </Field>
      </div>
      <div className="pl-form-foot">
        <button type="submit" disabled={pending} className="pl-btn pl-btn-primary">{pending ? "Saving…" : submitLabel}</button>
        {state.message && <span className="pl-field-error">{state.message}</span>}
        {state.ok && <span className="pl-up pl-saved">Saved</span>}
      </div>
    </form>
  );
}

export function DeleteAccountButton({ id, name }: { id: string; name: string }) {
  const [confirming, setConfirming] = useState(false);
  const [pending, startTransition] = useTransition();
  if (!confirming) {
    return <button type="button" className="pl-btn pl-btn-ghost-danger" onClick={() => setConfirming(true)}>Remove</button>;
  }
  return (
    <span className="pl-confirm">
      Remove settings for {name}? Trades stay.
      <button type="button" disabled={pending} className="pl-btn pl-btn-danger" onClick={() => startTransition(() => deleteAccount(id))}>
        {pending ? "Removing…" : "Yes, remove"}
      </button>
      <button type="button" className="pl-btn" onClick={() => setConfirming(false)}>Keep</button>
    </span>
  );
}
