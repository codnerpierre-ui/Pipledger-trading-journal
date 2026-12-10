import type { Metadata } from "next";
import { PrefsPanel, T } from "@/components/prefs";
import Link from "next/link";
import { Suspense } from "react";
import { io } from "next/cache";
import { requireUser } from "@/lib/auth";
import { syncSubscription } from "@/lib/billing";
import { db } from "@/lib/db";
import { isAdmin, isPremium } from "@/lib/plan";
import { grantActive } from "@/lib/grants";
import { openBillingPortal, startCheckout } from "../pricing/actions";
import { DeleteAccount, ProfileForm } from "./forms";
import "@/components/dashboard/dashboard.css";

export const metadata: Metadata = { title: "Settings · PipLedger" };

export default function SettingsPage({ searchParams }: PageProps<"/settings">) {
  return (
    <main className="pl-dash pl-page">
      <header className="pl-dash-head">
        <div>
          <div className="pl-eyebrow">PipLedger · Settings</div>
          <h1><T>Profile & settings</T></h1>
          <p className="pl-dash-date"><T>Your profile, preferences and plan.</T></p>
        </div>
      </header>
      <Suspense fallback={<p className="pl-dash-date"><T>Loading…</T></p>}>
        <SettingsContent searchParams={searchParams} />
      </Suspense>
    </main>
  );
}

const date = (d: Date | null) => (d ? d.toLocaleDateString("en-US", { month: "long", day: "numeric", year: "numeric" }) : "—");

async function SettingsContent({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  await io();
  let user = await requireUser("/settings");
  const params = await searchParams;
  // Back from Stripe Checkout: pull the subscription now rather than waiting for the webhook.
  if (params.checkout === "success") {
    try {
      await syncSubscription(user.id);
      const fresh = await db.user.findUnique({ where: { id: user.id } });
      if (fresh) user = { ...fresh, grant: user.grant };
    } catch (e) {
      console.error(e);
    }
  }
  const premium = isPremium(user);
  const gifted = premium && !user.stripeSubscriptionId && !isAdmin(user.email) && grantActive(user.grant);
  const [trades, accounts] = await Promise.all([
    db.trade.count({ where: { userId: user.id } }),
    db.account.count({ where: { userId: user.id } }),
  ]);

  return (
    <>
      {params.checkout === "success" && (
        <div className="pl-banner is-cta">{premium ? "Welcome to Premium! Every panel is unlocked." : "Payment received. Premium will switch on in a moment. Refresh if it doesn't."}</div>
      )}

      <div className="pl-grid pl-settings-grid">
        <section className="pl-card">
          <div className="pl-profile">
            {user.image ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={user.image} alt="" width={64} height={64} referrerPolicy="no-referrer" />
            ) : (
              <span className="pl-avatar" style={{ width: 64, height: 64, fontSize: 20 }}>{(user.name ?? user.email).slice(0, 1).toUpperCase()}</span>
            )}
            <div>
              <b>{user.displayName ?? user.name ?? "Trader"}</b>
              <em>{user.email}</em>
              <span className={`pl-pill ${premium ? "pl-up" : "pl-flat"}`}>{premium ? "Premium" : "Free plan"}</span>
            </div>
          </div>
          <dl className="pl-kv">
            <div><dt>Member since</dt><dd>{date(user.createdAt)}</dd></div>
            <div><dt>Trades logged</dt><dd>{trades}</dd></div>
            <div><dt>Accounts</dt><dd>{accounts}</dd></div>
          </dl>
          <form action="/api/auth/logout" method="post" className="pl-form-foot">
            <button type="submit" className="pl-btn">Sign out</button>
          </form>
        </section>

        <section className="pl-card">
          <div className="pl-card-head"><div className="pl-card-title">Plan & billing</div></div>
          {premium ? (
            <>
              <p className="pl-plan-status"><b className="pl-up">Premium</b>{isAdmin(user.email) && !user.stripeSubscriptionId ? " · included for the owner" : gifted ? " · gifted by PipLedger" : ""}</p>
              {gifted ? (
                <dl className="pl-kv">
                  <div><dt>Status</dt><dd>Gift</dd></div>
                  <div><dt>Ends on</dt><dd>{user.grant?.expiresAt ? date(user.grant.expiresAt) : "No end date"}</dd></div>
                </dl>
              ) : (
                <dl className="pl-kv">
                  <div><dt>Status</dt><dd>{user.subscriptionStatus ?? "active"}</dd></div>
                  <div><dt>{user.cancelAtPeriodEnd ? "Ends on" : "Renews on"}</dt><dd>{date(user.currentPeriodEnd)}</dd></div>
                </dl>
              )}
              {user.stripeCustomerId && (
                <form action={openBillingPortal} className="pl-form-foot">
                  <button type="submit" className="pl-btn">Manage billing</button>
                  <span className="pl-field-hint">Change card, download invoices or cancel.</span>
                </form>
              )}
            </>
          ) : (
            <>
              <p className="pl-plan-status">You're on the <b>Free</b> plan.</p>
              <p className="pl-field-hint">Premium unlocks edge proof, tilt control, behavior scores, account lens and the currency strength & correlation tools.</p>
              <div className="pl-form-foot">
                <form action={startCheckout}><button type="submit" className="pl-btn pl-btn-primary">Upgrade to Premium</button></form>
                <Link href="/pricing" className="pl-btn">Compare plans</Link>
              </div>
            </>
          )}
        </section>
      </div>

      <section className="pl-card pl-settings-wide">
        <div className="pl-card-head"><div className="pl-card-title"><T>Appearance & language</T></div></div>
        <p className="pl-settings-note"><T>Choose how PipLedger looks and which language it uses on this device.</T></p>
        <PrefsPanel />
      </section>

      <section className="pl-card pl-settings-wide">
        <div className="pl-card-head"><div className="pl-card-title">Trading preferences</div></div>
        <ProfileForm
          initial={{
            displayName: user.displayName ?? "",
            riskPerTrade: user.riskPerTrade == null ? "" : String(user.riskPerTrade),
            favoriteCurrencies: user.favoriteCurrencies,
          }}
        />
      </section>

      <section className="pl-card pl-settings-wide pl-danger">
        <div className="pl-card-head"><div className="pl-card-title">Danger zone</div></div>
        <DeleteAccount />
      </section>
    </>
  );
}
