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
import { PropGuardPanel } from "@/components/prop-guard-panel";
import { guardFor } from "@/lib/prop-guard-db";
import { isPremium } from "@/lib/plan";
import "@/components/dashboard/dashboard.css";

export const metadata: Metadata = { title: "Accounts · PipLedger" };

export default function AccountsPage() {
  return (
    <main className="pl-dash pl-page">
      <header className="pl-dash-head">
        <div>
          <div className="pl-eyebrow"><T>{"PipLedger · Accounts"}</T></div>
          <h1><T>Accounts</T></h1>
          <p className="pl-dash-date"><T>Set starting balances, profit targets and drawdown limits. They power the Account lens on your dashboard.</T></p>
        </div>
        <div className="pl-dash-actions">
          <Link href="/" className="pl-btn"><T>{"Dashboard"}</T></Link>
          <Link href="/trades/new" className="pl-btn pl-btn-primary"><T>{"+ Log trade"}</T></Link>
        </div>
      </header>

      <section className="pl-card">
        <div className="pl-card-head"><div className="pl-card-title"><T>{"Add an account"}</T></div></div>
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
  const now = new Date();
  const premium = isPremium(user);
  const unlinked = lenses.filter((l) => !l.configured && l.name !== UNASSIGNED && l.name !== "All trades");

  return (
    <>
      <section className="pl-section">
        <div className="pl-section-head">
          <div className="pl-section-title"><span className="pl-section-dot" /><h2><T>{"Your accounts"}</T></h2></div>
          <div className="pl-next"><span className="pl-next-tag"><T>{"TIP"}</T></span><span className="pl-next-text"><T>{"Type the same account name on a trade to link it here."}</T></span></div>
        </div>
        {accounts.length === 0 ? (
          <div className="pl-empty"><T>{"No accounts yet. Add your first one above."}</T></div>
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
                      <div className="pl-field-hint">{a.kind} · {lens?.trades ?? 0} <T>{"closed trades"}</T></div>
                    </div>
                    <span className={`pl-pill ${(lens?.net ?? 0) >= 0 ? "pl-up" : "pl-down"}`}>{signedUsd(lens?.net ?? 0)}</span>
                  </div>
                  <dl className="pl-kv">
                    <div><dt><T>{"Balance"}</T></dt><dd>{usd(lens?.balance ?? a.startingBalance)}</dd></div>
                    <div><dt><T>{"Profit target"}</T></dt><dd>{usd(a.profitTarget)}{progress != null ? ` · ${Math.max(0, Math.round(progress * 100))}%` : ""}</dd></div>
                    <div><dt><T>{"Max drawdown"}</T></dt><dd>{usd(a.maxDrawdown)}{lens?.drawdownUsed != null ? <T>{` · ${Math.round(lens.drawdownUsed * 100)}% used`}</T> : ""}</dd></div>
                  </dl>
                  {(a.dailyLossLimit || a.maxDrawdown) && (premium ? (
                    <PropGuardPanel guard={guardFor(a, trades, now)} dailyLimit={a.dailyLossLimit} maxDrawdown={a.maxDrawdown} riskPercent={a.riskPercent} />
                  ) : (
                    <p className="pl-field-hint"><Link href="/pricing" className="pl-up"><T>{"Premium"}</T></Link> · <T>{"Prop rules guardian: daily loss room, risk per trade, lot sizes and alerts."}</T></p>
                  ))}
                  <details className="pl-edit">
                    <summary><T>{"Edit settings"}</T></summary>
                    <AccountForm
                      id={a.id}
                      submitLabel="Save changes"
                      initial={{
                        name: a.name,
                        kind: a.kind,
                        startingBalance: String(a.startingBalance),
                        profitTarget: a.profitTarget == null ? "" : String(a.profitTarget),
                        maxDrawdown: a.maxDrawdown == null ? "" : String(a.maxDrawdown),
                        dailyLossLimit: a.dailyLossLimit == null ? "" : String(a.dailyLossLimit),
                        drawdownMode: a.drawdownMode,
                        resetZone: a.resetZone,
                        riskPercent: a.riskPercent == null ? "" : String(a.riskPercent),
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
            <div className="pl-section-title"><span className="pl-section-dot" /><h2><T>{"Accounts on your trades without settings"}</T></h2></div>
          </div>
          <ul className="pl-moves">
            {unlinked.map((l) => (
              <li key={l.name}>
                <span className="pl-moves-body"><em>{l.trades} <T>{"closed trades"}</T></em><b>{l.name}</b></span>
                <span className={`pl-pill ${l.net >= 0 ? "pl-up" : "pl-down"}`}>{signedUsd(l.net)}</span>
              </li>
            ))}
          </ul>
          <p className="pl-field-hint" style={{ marginTop: 10 }}><T>{"Add an account above with the exact same name to set its balance and targets."}</T></p>
        </section>
      )}
    </>
  );
}
