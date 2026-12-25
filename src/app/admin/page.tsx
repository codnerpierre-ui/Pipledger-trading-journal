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
import { BUCKETS, ago, bucketOf, latest, tally, type Bucket } from "@/lib/conversion";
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

  // Why sign-ups haven't paid: every account that doesn't pay and has no gift, in one bucket.
  const report = await conversion(now, byEmail);

  return (
    <div className="pl-admin">
      <section className="pl-admin-tiles">
        <div className="pl-card"><em><T>Users</T></em><b>{totalUsers}</b><span>+{newUsers} <T>this week</T></span></div>
        <div className="pl-card"><em><T>Paying</T></em><b className="pl-up">{paying}</b><span><T>{"Stripe"}</T></span></div>
        <div className="pl-card"><em><T>Gifted Premium</T></em><b className="pl-admin-gift">{active.length}</b><span>{expired.length} <T>expired</T></span></div>
      </section>

      <section className="pl-card" id="why">
        <div className="pl-card-head"><div className="pl-card-title"><T>{"Why they haven't paid"}</T></div><span className="pl-perf-meta">{report.rows.length} <T>{"not paying"}</T></span></div>
        <p className="pl-admin-help"><T>{"Every account that doesn't pay and has no gift. Price-page visits and checkout steps are recorded from today, so older accounts show only their visits and trades."}</T></p>
        <div className="pl-why-tiles">
          {report.tally.filter((t) => t.n > 0).map((t) => {
            const b = BUCKETS.find((x) => x.id === t.id)!;
            return (
              <a key={t.id} href={`#why-${t.id}`} className={`pl-why-tile is-${t.id}`}>
                <b>{t.n}</b><span><T>{b.label}</T></span><small><T>{b.hint}</T></small>
              </a>
            );
          })}
        </div>
        <div className="pl-admin-table-wrap">
          <table className="pl-admin-table pl-why-table">
            <thead><tr><th><T>User</T></th><th><T>{"Why"}</T></th><th><T>Joined</T></th><th><T>{"Trial"}</T></th><th><T>{"Last seen"}</T></th><th><T>Trades</T></th><th><T>{"Toward paying"}</T></th></tr></thead>
            <tbody>
              {report.rows.map((r) => (
                <tr key={r.id} id={`why-${r.bucket}`}>
                  <td><b>{r.name ?? r.email}</b>{r.name && <small>{r.email}</small>}</td>
                  <td><span className={`pl-admin-badge pl-why-badge is-${r.bucket}`}><T>{BUCKETS.find((b) => b.id === r.bucket)!.label}</T></span></td>
                  <td>{day(r.createdAt)}</td>
                  <td>{r.trialEnds ? (r.trialEnds > now ? <><T>{"ends"}</T> {day(r.trialEnds)}</> : <><T>{"ended"}</T> {day(r.trialEnds)}</>) : "—"}{r.trialNotice === "unseen" && <small><T>{"Didn't see the trial-ended notice"}</T></small>}</td>
                  <td><T>{ago(r.lastActive, now)}</T>{!r.push && <small><T>{"No push notifications"}</T></small>}</td>
                  <td>{r.trades}{r.backtests > 0 && <small>{r.backtests} <T>{"backtests"}</T></small>}</td>
                  <td className="pl-why-steps">
                    {r.pricing > 0 && <span>👁 {r.pricing}× <T>{"pricing"}</T></span>}
                    {r.starts > 0 && <span>→ {r.starts}× <T>{"checkout"}</T></span>}
                    {r.cancels > 0 && <span>↩ {r.cancels}× <T>{"cancelled"}</T></span>}
                    {r.fails > 0 && <span className="pl-down" title={r.lastFail ?? ""}>✕ {r.fails}× <T>{"failed"}</T>{r.lastFail && <small>{r.lastFail}</small>}</span>}
                    {r.pricing + r.starts + r.cancels + r.fails === 0 && "—"}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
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

type GrantRow = { email: string; expiresAt: Date | null; kind: string };

/** Facts behind "why they haven't paid", read in a few grouped queries. */
async function conversion(now: Date, byEmail: Map<string, GrantRow>) {
  const users = await db.user.findMany({
    where: { NOT: [{ plan: "premium", subscriptionStatus: { in: ["active", "trialing", "past_due"] } }] },
    orderBy: { createdAt: "desc" },
    take: 300,
    select: { id: true, email: true, name: true, createdAt: true, lastSeenAt: true },
  });
  const candidates = users.filter((u) => {
    if (isAdmin(u.email)) return false;
    const g = byEmail.get(u.email.toLowerCase());
    return !(g && g.kind !== "trial" && grantActive(g, now)); // gifts aren't asked to pay
  });
  const ids = candidates.map((u) => u.id);
  const where = { userId: { in: ids } };
  const [sessions, trades, backtests, entries, pushes, notices, events] = await Promise.all([
    db.session.findMany({ where, select: { userId: true, createdAt: true } }),
    db.trade.findMany({ where, select: { userId: true, createdAt: true } }),
    db.backtestSession.findMany({ where, select: { userId: true, updatedAt: true } }),
    db.journalEntry.findMany({ where, select: { userId: true, updatedAt: true } }),
    db.pushSubscription.findMany({ where, select: { userId: true } }),
    db.notice.findMany({ where: { userId: { in: ids }, key: { startsWith: "trial-ended:" } }, select: { userId: true, seenAt: true } }),
    db.checkoutEvent.findMany({ where, select: { userId: true, kind: true, detail: true, createdAt: true }, orderBy: { createdAt: "asc" } }),
  ]);
  // Per account: how many rows, and the latest date among them.
  const stat = (rows: { userId: string; at: Date }[]) => {
    const m = new Map<string, { n: number; last: Date }>();
    for (const r of rows) {
      const cur = m.get(r.userId);
      if (!cur) m.set(r.userId, { n: 1, last: r.at });
      else { cur.n++; if (r.at > cur.last) cur.last = r.at; }
    }
    return m;
  };
  const sMap = stat(sessions.map((r) => ({ userId: r.userId, at: r.createdAt })));
  const tMap = stat(trades.flatMap((r) => (r.userId ? [{ userId: r.userId, at: r.createdAt }] : []))); // Trade.userId is optional
  const bMap = stat(backtests.map((r) => ({ userId: r.userId, at: r.updatedAt })));
  const eMap = stat(entries.map((r) => ({ userId: r.userId, at: r.updatedAt })));
  const pushSet = new Set(pushes.map((r) => r.userId));
  const nMap = new Map(notices.map((r) => [r.userId, r.seenAt] as const));
  const rows = candidates.map((u) => {
    const g = byEmail.get(u.email.toLowerCase());
    const trialEnds = g && g.kind === "trial" ? g.expiresAt : null;
    const ev = events.filter((e) => e.userId === u.id);
    const after = (e: { createdAt: Date }) => !trialEnds || e.createdAt >= trialEnds;
    const t = tMap.get(u.id), b = bMap.get(u.id);
    const lastActive = latest(u.lastSeenAt, sMap.get(u.id)?.last, t?.last, b?.last, eMap.get(u.id)?.last);
    const facts = {
      createdAt: u.createdAt, lastActive, trialEnds,
      trades: t?.n ?? 0,
      pricingViews: ev.filter((e) => e.kind === "pricing" && after(e)).length,
      starts: ev.filter((e) => e.kind === "start").length,
      cancels: ev.filter((e) => e.kind === "cancel").length,
      fails: ev.filter((e) => e.kind === "fail").length,
      paid: ev.filter((e) => e.kind === "paid").length,
    };
    const seen = nMap.get(u.id);
    return {
      id: u.id, email: u.email, name: u.name, createdAt: u.createdAt, trialEnds, lastActive,
      trades: facts.trades, backtests: b?.n ?? 0, push: pushSet.has(u.id),
      pricing: ev.filter((e) => e.kind === "pricing").length, starts: facts.starts, cancels: facts.cancels, fails: facts.fails,
      lastFail: ev.filter((e) => e.kind === "fail").at(-1)?.detail ?? null,
      trialNotice: seen === undefined ? (trialEnds && trialEnds <= now ? "none" : null) : seen ? "seen" : "unseen",
      bucket: bucketOf(facts, now) as Bucket,
    };
  });
  const order = BUCKETS.map((b) => b.id);
  rows.sort((a, b) => order.indexOf(a.bucket) - order.indexOf(b.bucket) || b.createdAt.getTime() - a.createdAt.getTime());
  return { rows, tally: tally(rows.map((r) => r.bucket)) };
}
