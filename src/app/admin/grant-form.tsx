"use client";

import { useActionState } from "react";
import { GRANT_DURATIONS } from "@/lib/grants";
import { useT, T } from "@/components/prefs";
import { grantPremium, type GrantFormState } from "./actions";

export function GrantForm({ email = "" }: { email?: string }) {
  const __t = useT();
  const t = useT();
  const [state, action, pending] = useActionState<GrantFormState, FormData>(grantPremium, {});
  return (
    <form key={state.ok ? state.attempt : "form"} action={action} className="pl-admin-form">
      <label>
        <span>{t("Their Google email")}</span>
        <input name="email" type="email" required defaultValue={state.ok ? "" : email} placeholder={__t("friend@gmail.com")} autoCapitalize="none" autoCorrect="off" spellCheck={false} />
      </label>
      <label>
        <span>{t("How long")}</span>
        <select name="duration" defaultValue="30d">
          {GRANT_DURATIONS.map((d) => <option key={d.id} value={d.id}>{t(d.label)}</option>)}
        </select>
      </label>
      <label className="is-wide">
        <span>{t("Note")} <small>({t("optional")})</small></span>
        <input name="note" maxLength={200} placeholder={t("e.g. beta tester, friend")} />
      </label>
      <button type="submit" className="pl-btn pl-btn-primary" disabled={pending}>{pending ? t("Saving…") : `★ ${t("Give Premium")}`}</button>
      {state.error && <p className="pl-form-error is-wide">{<T>{state.error}</T>}</p>}
      {state.ok && state.message && <p className="pl-admin-ok is-wide">✓ {<T>{state.message}</T>}</p>}
    </form>
  );
}
