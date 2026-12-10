"use client";

import { useActionState, useState, useTransition, type ReactNode } from "react";
import { ACCOUNT_KINDS } from "@/lib/account-form";
import { deleteAccount, saveAccount, type AccountFormState } from "./actions";
import { T, useT } from "@/components/prefs";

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
      <span className="pl-field-label">{<T>{label}</T>}</span>
      {children}
      {error ? <span className="pl-field-error">{<T>{error}</T>}</span> : hint ? <span className="pl-field-hint">{<T>{hint}</T>}</span> : null}
    </label>
  );
}

/** Add or edit an account's settings. */
export function AccountForm({ id = null, initial = emptyAccount, submitLabel = "Add account" }: {
  id?: string | null;
  initial?: AccountValues;
  submitLabel?: string;
}) {
  const __t = useT();
  const [state, action, pending] = useActionState<AccountFormState, FormData>(saveAccount.bind(null, id), {});
  const e = state.errors ?? {};
  // After a validation error, refill with what was typed. After a save, start fresh (new) or keep the saved values (edit).
  const v: AccountValues = state.values && !state.ok ? { ...initial, ...state.values } : initial;
  return (
    <form key={state.attempt ?? 0} action={action} className="pl-form">
      <div className="pl-form-grid">
        <Field label={__t("Account name")} error={e.name}>
          <input name="name" defaultValue={v.name} placeholder={__t("e.g. FTMO 100K")} className={`pl-input ${e.name ? "is-error" : ""}`} />
        </Field>
        <Field label={__t("Type")}>
          <select name="kind" defaultValue={v.kind} className="pl-input">
            {ACCOUNT_KINDS.map((k) => <option key={k} value={k}>{__t(k)}</option>)}
          </select>
        </Field>
        <Field label={__t("Starting balance ($)")} error={e.startingBalance}>
          <input name="startingBalance" inputMode="decimal" defaultValue={v.startingBalance} placeholder="100000" className={`pl-input ${e.startingBalance ? "is-error" : ""}`} />
        </Field>
        <Field label={__t("Profit target ($)")} hint={__t("Optional. Profit needed to pass.")} error={e.profitTarget}>
          <input name="profitTarget" inputMode="decimal" defaultValue={v.profitTarget} placeholder="10000" className={`pl-input ${e.profitTarget ? "is-error" : ""}`} />
        </Field>
        <Field label={__t("Max drawdown ($)")} hint={__t("Optional. Loss limit from the rules.")} error={e.maxDrawdown}>
          <input name="maxDrawdown" inputMode="decimal" defaultValue={v.maxDrawdown} placeholder="10000" className={`pl-input ${e.maxDrawdown ? "is-error" : ""}`} />
        </Field>
      </div>
      <div className="pl-form-foot">
        <button type="submit" disabled={pending} className="pl-btn pl-btn-primary">{pending ? <T>{"Saving…"}</T> : submitLabel}</button>
        {state.message && <span className="pl-field-error">{<T>{state.message}</T>}</span>}
        {state.ok && <span className="pl-up pl-saved"><T>{"Saved"}</T></span>}
      </div>
    </form>
  );
}

export function DeleteAccountButton({ id, name }: { id: string; name: string }) {
  const [confirming, setConfirming] = useState(false);
  const [pending, startTransition] = useTransition();
  if (!confirming) {
    return <button type="button" className="pl-btn pl-btn-ghost-danger" onClick={() => setConfirming(true)}><T>{"Remove"}</T></button>;
  }
  return (
    <span className="pl-confirm">
      <T>{"Remove settings for"}</T>{" "}{name}<T>{"? Trades stay."}</T>
      <button type="button" disabled={pending} className="pl-btn pl-btn-danger" onClick={() => startTransition(() => deleteAccount(id))}>
        {pending ? <T>{"Removing…"}</T> : <T>{"Yes, remove"}</T>}
      </button>
      <button type="button" className="pl-btn" onClick={() => setConfirming(false)}><T>{"Keep"}</T></button>
    </span>
  );
}
