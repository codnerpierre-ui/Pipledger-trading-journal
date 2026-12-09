"use client";

import { useActionState, useState, useTransition } from "react";
import { CURRENCY_FLAGS, MAJORS } from "@/lib/market";
import { deleteMyAccount, saveProfile, type ProfileState } from "./actions";

export function ProfileForm({ initial }: { initial: { displayName: string; riskPerTrade: string; favoriteCurrencies: string[] } }) {
  const [state, action, pending] = useActionState<ProfileState, FormData>(saveProfile, {});
  const e = state.errors ?? {};
  const [picked, setPicked] = useState<string[]>(initial.favoriteCurrencies);
  return (
    <form action={action} className="pl-form">
      <div className="pl-form-grid pl-form-grid-2">
        <label className="pl-field">
          <span className="pl-field-label">Display name</span>
          <input name="displayName" defaultValue={initial.displayName} placeholder="How we greet you" className={`pl-input ${e.displayName ? "is-error" : ""}`} />
          {e.displayName && <span className="pl-field-error">{e.displayName}</span>}
        </label>
        <label className="pl-field">
          <span className="pl-field-label">Default risk per trade (%)</span>
          <input name="riskPerTrade" inputMode="decimal" defaultValue={initial.riskPerTrade} placeholder="1" className={`pl-input ${e.riskPerTrade ? "is-error" : ""}`} />
          {e.riskPerTrade ? <span className="pl-field-error">{e.riskPerTrade}</span> : <span className="pl-field-hint">Your plan's normal risk, for reference.</span>}
        </label>
      </div>
      <fieldset className="pl-field">
        <span className="pl-field-label">Currencies you trade</span>
        <span className="pl-field-hint">The economic calendar shows news for these, and they're highlighted on the Markets page.</span>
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
        <button type="submit" disabled={pending} className="pl-btn pl-btn-primary">{pending ? "Saving…" : "Save settings"}</button>
        {state.ok && <span className="pl-up pl-saved">Saved</span>}
      </div>
    </form>
  );
}

export function DeleteAccount() {
  const [open, setOpen] = useState(false);
  const [text, setText] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  if (!open) return <button type="button" className="pl-btn pl-btn-ghost-danger" onClick={() => setOpen(true)}>Delete my account</button>;
  return (
    <div className="pl-form">
      <p className="pl-field-hint">This deletes your profile, every trade and every account, and cancels Premium. It can't be undone. Type <b>DELETE</b> to confirm.</p>
      <div className="pl-form-foot">
        <input value={text} onChange={(e) => setText(e.target.value)} className="pl-input" placeholder="DELETE" aria-label="Type DELETE to confirm" />
        <button type="button" disabled={pending || text.trim().toUpperCase() !== "DELETE"} className="pl-btn pl-btn-danger"
          onClick={() => start(async () => { const r = await deleteMyAccount(text); if (r?.error) setError(r.error); })}>
          {pending ? "Deleting…" : "Delete everything"}
        </button>
        <button type="button" className="pl-btn" onClick={() => setOpen(false)}>Cancel</button>
      </div>
      {error && <span className="pl-field-error">{error}</span>}
    </div>
  );
}
