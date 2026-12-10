import type { ReactNode } from "react";
import "@/components/dashboard/dashboard.css";

/** Contact address shown on the legal pages: CONTACT_EMAIL, else the first ADMIN_EMAILS entry. */
export function contactEmail(): string {
  return process.env.CONTACT_EMAIL?.trim() || (process.env.ADMIN_EMAILS ?? "").split(",")[0].trim() || "the email on your PipLedger account";
}

export function LegalPage({ title, updated, children }: { title: string; updated: string; children: ReactNode }) {
  return (
    <main className="pl-dash pl-page pl-legal">
      <header className="pl-dash-head">
        <div>
          <div className="pl-eyebrow">PipLedger · Legal</div>
          <h1>{title}</h1>
          <p className="pl-dash-date">Last updated {updated}</p>
        </div>
      </header>
      <article className="pl-card pl-legal-body">{children}</article>
    </main>
  );
}
