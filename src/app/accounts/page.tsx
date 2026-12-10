import type { Metadata } from "next";
import { T } from "@/components/prefs";
import Link from "next/link";
import { Suspense } from "react";
import { io } from "next/cache";
import { db } from "@/lib/db";
import { requireUser } from "@/lib/auth";
import { accountLenses, UNASSIGNED } from "@/lib/dashboard";
import { toDashTrade } from "@/lib/dash-trade";
import { AccountForm, DeleteAccountButton } from "./account-form";
import "@/components/dashboard/dashboard.css";

export const metadata: Metadata = { title: "Accounts · PipLedger" };

export default function AccountsPage() {
  return (
    <main className="pl-dash pl-page">
      <header className="pl-dash-head">
        <div>
          <div className="pl-eyebrow">PipLedger · Accounts</div>
          <h1><T>Accounts</T></h1>
          <p className="pl-dash-date"><T>Set starting balances, profit targets and drawdown limits. They power the Account lens on your dashboard.</T></p>
        </div>
        <div className="pl-dash-actions">
          <Link href="/" className="pl-btn">Dashboard</Link>
          <Link href="/trades/new" className="pl-btn pl-btn-primary">+ Log trade</Link>
        </div>
      </header>

      <section className="pl-card">
        <div className="pl-card-head"><div className="pl-card-title">Add an account</div></div>
        <AccountForm />
      </section>

      <Suspense fallback={<p className="pl-dash-date"><T>Loading accounts…</T></p>}>
        <AccountList />
      </Suspense>
    </main>
  );
}

const usd = (v: number | null) =>
  v == null ? "—" : v.toLocaleString("en-US", { style: "currency", currency: "USD", maximumFractionDigits: 0 });
const signedUsd = (v: number) => `${v > 0 ? "+" : v < 0 ? "-" : ""}${usd(Math.abs(v))}`;

async function AccountList() {
  await io();
  const user = await requireUser("/accounts");
  const [accounts, trades] = await Promise.all([
    db.account.findMany({ where: { userId: user.id }, orderBy: { createdAt: "asc" } }),
    db.trade.findMany({ where: { userId: user.id } }),
  ]);
  const lenses = accountLenses(trades.map(toDashTrade), accounts);
  const unlinked = lenses.filter((l) => !l.configured && l.name !== UNASSIGNED && l.name !== "All trades");

  return (
    <>
      <section className="pl-section">
        <div className="pl-section-head">
          <div className="pl-section-title"><span className="pl-section-dot" /><h2>Your accounts</h2></div>
          <div className="pl-next"><span className="pl-next-tag">TIP</span><span className="pl-next-text">Type the same account name on a trade to link it here.</span></div>
        </div>
        {accounts.length === 0 ? (
          <div className="pl-empty">No accounts yet. Add your first one above.</div>
        ) : (
          <div className="pl-grid pl-grid-3 pl-accounts-grid">
            {accounts.map((a) => {
              const lens = lenses.find((l) => l.name === a.name);
              const progress = lens?.targetProgress ?? null;
              return (
                <article key={a.id} className="pl-card">
                  <div className="pl-card-head">
                    <div>
                      <div className="pl-card-title">{a.name}</div>
                      <div className="pl-field-hint">{a.kind} · {lens?.trades ?? 0} closed trades</div>
                    </div>
                    <span className={`pl-pill ${(lens?.net ?? 0) >= 0 ? "pl-up" : "pl-down"}`}>{signedUsd(lens?.net ?? 0)}</span>
                  </div>
                  <dl className="pl-kv">
                    <div><dt>Balance</dt><dd>{usd(lens?.balance ?? a.startingBalance)}</dd></div>
                    <div><dt>Profit target</dt><dd>{usd(a.profitTarget)}{progress != null ? ` · ${Math.max(0, Math.round(progress * 100))}%` : ""}</dd></div>
                    <div><dt>Max drawdown</dt><dd>{usd(a.maxDrawdown)}{lens?.drawdownUsed != null ? ` · ${Math.round(lens.drawdownUsed * 100)}% used` : ""}</dd></div>
                  </dl>
                  <details className="pl-edit">
                    <summary>Edit settings</summary>
                    <AccountForm
                      id={a.id}
                      submitLabel="Save changes"
                      initial={{
                        name: a.name,
                        kind: a.kind,
                        startingBalance: String(a.startingBalance),
                        profitTarget: a.profitTarget == null ? "" : String(a.profitTarget),
                        maxDrawdown: a.maxDrawdown == null ? "" : String(a.maxDrawdown),
                      }}
                    />
                  </details>
                  <div className="pl-form-foot"><DeleteAccountButton id={a.id} name={a.name} /></div>
                </article>
              );
            })}
          </div>
        )}
      </section>

      {unlinked.length > 0 && (
        <section className="pl-section">
          <div className="pl-section-head">
            <div className="pl-section-title"><span className="pl-section-dot" /><h2>Accounts on your trades without settings</h2></div>
          </div>
          <ul className="pl-moves">
            {unlinked.map((l) => (
              <li key={l.name}>
                <span className="pl-moves-body"><em>{l.trades} closed trades</em><b>{l.name}</b></span>
                <span className={`pl-pill ${l.net >= 0 ? "pl-up" : "pl-down"}`}>{signedUsd(l.net)}</span>
              </li>
            ))}
          </ul>
          <p className="pl-field-hint" style={{ marginTop: 10 }}>Add an account above with the exact same name to set its balance and targets.</p>
        </section>
      )}
    </>
  );
}
