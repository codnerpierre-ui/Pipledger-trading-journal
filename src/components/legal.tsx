import type { ReactNode } from "react";
import "@/components/dashboard/dashboard.css";
import { T } from "./prefs";

/** Contact address shown on the legal pages: CONTACT_EMAIL, else the first ADMIN_EMAILS entry. */
export function contactEmail(): string {
  return process.env.CONTACT_EMAIL?.trim() || (process.env.ADMIN_EMAILS ?? "").split(",")[0].trim() || "the email on your PipLedger account";
}

export function LegalPage({ title, updated, children }: { title: string; updated: string; children: ReactNode }) {
  return (
    <main className="pl-dash pl-page pl-legal">
      <header className="pl-dash-head">
        <div>
          <div className="pl-eyebrow"><T>{"PipLedger · Legal"}</T></div>
          <h1>{<T>{title}</T>}</h1>
          <p className="pl-dash-date"><T>{"Last updated"}</T>{" "}{updated}</p>
        </div>
      </header>
      <article className="pl-card pl-legal-body">{children}</article>
    </main>
  );
}
