"use client";

import { useActionState, useState, useTransition } from "react";
import { CURRENCY_FLAGS, MAJORS } from "@/lib/market";
import { deleteMyAccount, saveProfile, type ProfileState } from "./actions";
import { T, useT } from "@/components/prefs";

export function ProfileForm({ initial }: { initial: { displayName: string; riskPerTrade: string; favoriteCurrencies: string[] } }) {
  const __t = useT();
  const [state, action, pending] = useActionState<ProfileState, FormData>(saveProfile, {});
  const e = state.errors ?? {};
  const [picked, setPicked] = useState<string[]>(initial.favoriteCurrencies);
  return (
    <form action={action} className="pl-form">
      <div className="pl-form-grid pl-form-grid-2">
        <label className="pl-field">
          <span className="pl-field-label"><T>{"Display name"}</T></span>
          <input name="displayName" defaultValue={initial.displayName} placeholder={__t("How we greet you")} className={`pl-input ${e.displayName ? "is-error" : ""}`} />
          {e.displayName && <span className="pl-field-error">{e.displayName}</span>}
        </label>
        <label className="pl-field">
          <span className="pl-field-label"><T>{"Default risk per trade (%)"}</T></span>
          <input name="riskPerTrade" inputMode="decimal" defaultValue={initial.riskPerTrade} placeholder="1" className={`pl-input ${e.riskPerTrade ? "is-error" : ""}`} />
          {e.riskPerTrade ? <span className="pl-field-error">{e.riskPerTrade}</span> : <span className="pl-field-hint"><T>{"Your plan's normal risk, for reference."}</T></span>}
        </label>
      </div>
      <fieldset className="pl-field">
        <span className="pl-field-label"><T>{"Currencies you trade"}</T></span>
        <span className="pl-field-hint"><T>{"The economic calendar shows news for these, and they're highlighted on the Markets page."}</T></span>
        <div className="pl-chips">
          {MAJORS.map((c) => {
            const on = picked.includes(c);
            return (
              <label key={c} className={`pl-chip-toggle ${on ? "is-on" : ""}`}>
                <input type="checkbox" name="currencies" value={c} checked={on}
                  onChange={() => setPicked((p) => (on ? p.filter((x) => x !== c) : [...p, c]))} />
                <span aria-hidden>{CURRENCY_FLAGS[c]}</span> {c}
              </label>
            );
          })}
        </div>
      </fieldset>
      <div className="pl-form-foot">
        <button type="submit" disabled={pending} className="pl-btn pl-btn-primary">{pending ? <T>{"Saving…"}</T> : <T>{"Save settings"}</T>}</button>
        {state.ok && <span className="pl-up pl-saved"><T>{"Saved"}</T></span>}
      </div>
    </form>
  );
}

export function DeleteAccount() {
  const __t = useT();
  const [open, setOpen] = useState(false);
  const [text, setText] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  if (!open) return <button type="button" className="pl-btn pl-btn-ghost-danger" onClick={() => setOpen(true)}><T>{"Delete my account"}</T></button>;
  return (
    <div className="pl-form">
      <p className="pl-field-hint"><T>{"This deletes your profile, every trade and every account, and cancels Premium. It can't be undone. Type"}</T>{" "}<b><T>{"DELETE"}</T></b> <T>{"to confirm."}</T></p>
      <div className="pl-form-foot">
        <input value={text} onChange={(e) => setText(e.target.value)} className="pl-input" placeholder={__t("DELETE")} aria-label={__t("Type DELETE to confirm")} />
        <button type="button" disabled={pending || text.trim().toUpperCase() !== "DELETE"} className="pl-btn pl-btn-danger"
          onClick={() => start(async () => { const r = await deleteMyAccount(text); if (r?.error) setError(r.error); })}>
          {pending ? <T>{"Deleting…"}</T> : <T>{"Delete everything"}</T>}
        </button>
        <button type="button" className="pl-btn" onClick={() => setOpen(false)}><T>{"Cancel"}</T></button>
      </div>
      {error && <span className="pl-field-error">{<T>{error}</T>}</span>}
    </div>
  );
}
