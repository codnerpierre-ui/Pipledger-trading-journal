import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { io } from "next/cache";
import { T } from "@/components/prefs";
import { db } from "@/lib/db";
import { requireOwner } from "@/lib/auth";
import { isAdmin, isPremium } from "@/lib/plan";
import { daysLeft, grantActive, isTrial } from "@/lib/grants";
import { extendGrant, revokeGrant } from "./actions";
import { GrantForm } from "./grant-form";
import "@/components/dashboard/dashboard.css";

export const metadata: Metadata = { title: "Admin · PipLedger", robots: { index: false } };

export default function AdminPage({ searchParams }: PageProps<"/admin">) {
  return (
    <main className="pl-dash pl-page">
      <header className="pl-dash-head">
        <div>
          <div className="pl-eyebrow"><T>{"PipLedger · Owner"}</T></div>
          <h1><T>Admin</T></h1>
          <p className="pl-dash-date"><T>Give Premium to people you trust, see who has it, and take it back.</T></p>
        </div>
      </header>
      <Suspense fallback={<div className="pl-card pl-shimmer" style={{ height: 420 }} />}>
        <AdminContent searchParams={searchParams} />
      </Suspense>
    </main>
  );
}

const day = (d: Date | null) => (d ? d.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" }) : "—");

async function AdminContent({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  await io();
  await requireOwner();
  const params = await searchParams;
  const q = typeof params.q === "string" ? params.q.trim().slice(0, 100) : "";
  const prefill = typeof params.email === "string" ? params.email.slice(0, 254) : "";
  const weekAgo = new Date(Date.now() - 7 * 86_400_000);
  const [grants, users, totalUsers, newUsers, paying] = await Promise.all([
    db.premiumGrant.findMany({ orderBy: { createdAt: "desc" } }),
    db.user.findMany({
      where: q ? { OR: [{ email: { contains: q, mode: "insensitive" } }, { name: { contains: q, mode: "insensitive" } }] } : undefined,
      orderBy: { createdAt: "desc" },
      take: 100,
      select: { id: true, email: true, name: true, image: true, plan: true, subscriptionStatus: true, createdAt: true, _count: { select: { trades: true } } },
    }),
    db.user.count(),
    db.user.count({ where: { createdAt: { gte: weekAgo } } }),
    db.user.count({ where: { plan: "premium", subscriptionStatus: { in: ["active", "trialing", "past_due"] } } }),
  ]);
  const now = new Date();
  const active = grants.filter((g) => grantActive(g, now));
  const expired = grants.filter((g) => !grantActive(g, now));
  const byEmail = new Map(grants.map((g) => [g.email, g]));
  const signedUp = new Set((await db.user.findMany({ where: { email: { in: grants.map((g) => g.email) } }, select: { email: true } })).map((u) => u.email.toLowerCase()));

  const planOf = (u: (typeof users)[number]) => {
    if (isAdmin(u.email)) return { label: "Owner", cls: "is-owner" };
    if (isPremium(u)) return { label: "Paid", cls: "is-paid" };
    const g = byEmail.get(u.email.toLowerCase());
    if (grantActive(g, now)) return isTrial(g) ? { label: "Trial", cls: "is-trial" } : { label: "Gift", cls: "is-gift" };
    return { label: "Free", cls: "is-free" };
  };

  return (
    <div className="pl-admin">
      <section className="pl-admin-tiles">
        <div className="pl-card"><em><T>Users</T></em><b>{totalUsers}</b><span>+{newUsers} <T>this week</T></span></div>
        <div className="pl-card"><em><T>Paying</T></em><b className="pl-up">{paying}</b><span><T>{"Stripe"}</T></span></div>
        <div className="pl-card"><em><T>Gifted Premium</T></em><b className="pl-admin-gift">{active.length}</b><span>{expired.length} <T>expired</T></span></div>
      </section>

      <section className="pl-card" id="give">
        <div className="pl-card-head"><div className="pl-card-title"><T>Give Premium</T></div></div>
        <p className="pl-admin-help"><T>Enter the Gmail they sign in with. It works even if they haven't signed up yet: Premium switches on the first time they sign in. Giving it again to the same email extends it.</T></p>
        <GrantForm email={prefill} />
      </section>

      <section className="pl-card">
        <div className="pl-card-head"><div className="pl-card-title"><T>Gifted Premium</T></div><span className="pl-perf-meta">{grants.length}</span></div>
        {grants.length === 0 ? (
          <p className="pl-admin-help"><T>Nobody yet.</T></p>
        ) : (
          <div className="pl-admin-table-wrap">
            <table className="pl-admin-table">
              <thead><tr><th><T>Email</T></th><th><T>Ends</T></th><th><T>Note</T></th><th /></tr></thead>
              <tbody>
                {[...active, ...expired].map((g) => {
                  const on = grantActive(g, now);
                  const left = daysLeft(g, now);
                  return (
                    <tr key={g.id} className={on ? "" : "is-expired"}>
                      <td>
                        <b>{g.email}</b> {isTrial(g) && <span className="pl-admin-badge is-trial"><T>Trial</T></span>}
                        <small>{signedUp.has(g.email) ? <T>Signed up</T> : <T>Hasn't signed in yet</T>}</small>
                      </td>
                      <td>
                        {!on ? <span className="pl-admin-badge is-expired"><T>Expired</T></span> : g.expiresAt == null ? <span className="pl-admin-badge is-forever"><T>No end date</T></span> : (
                          <>{day(g.expiresAt)} <small>{left} <T>days left</T></small></>
                        )}
                      </td>
                      <td className="pl-admin-note">{g.note ?? "—"}</td>
                      <td className="pl-admin-actions">
                        {g.expiresAt != null && (
                          <form action={extendGrant.bind(null, g.email)}><button type="submit" className="pl-btn">{on ? "+30 " : ""}<T>{on ? "days" : "Renew 30 days"}</T></button></form>
                        )}
                        <form action={revokeGrant.bind(null, g.email)}><button type="submit" className="pl-btn pl-btn-ghost-danger"><T>Remove</T></button></form>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <section className="pl-card">
        <div className="pl-card-head">
          <div className="pl-card-title"><T>Users</T></div>
          <form className="pl-admin-search" action="/admin">
            <input name="q" defaultValue={q} placeholder="Search email or name" aria-label="Search users" />
            <button type="submit" className="pl-btn">⌕</button>
          </form>
        </div>
        {users.length === 0 ? <p className="pl-admin-help"><T>No users found.</T></p> : (
          <div className="pl-admin-table-wrap">
            <table className="pl-admin-table">
              <thead><tr><th><T>User</T></th><th><T>Joined</T></th><th><T>Plan</T></th><th><T>Trades</T></th><th /></tr></thead>
              <tbody>
                {users.map((u) => {
                  const p = planOf(u);
                  return (
                    <tr key={u.id}>
                      <td><b>{u.name ?? u.email}</b>{u.name && <small>{u.email}</small>}</td>
                      <td>{day(u.createdAt)}</td>
                      <td><span className={`pl-admin-badge ${p.cls}`}><T>{p.label}</T></span></td>
                      <td>{u._count.trades}</td>
                      <td className="pl-admin-actions">
                        {p.label === "Free" && <Link href={`/admin?email=${encodeURIComponent(u.email)}#give`} className="pl-btn">★ <T>Give Premium</T></Link>}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
        {users.length === 100 && <p className="pl-admin-help"><T>Showing the 100 newest. Search to find someone else.</T></p>}
      </section>
    </div>
  );
}
