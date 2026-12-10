import type { Metadata } from "next";
import { T } from "@/components/prefs";
import Link from "next/link";
import { Suspense } from "react";
import { redirect } from "next/navigation";
import { getUser } from "@/lib/auth";
import { googleConfig } from "@/lib/google";
import { safeNext } from "@/lib/session-token";
import { GoogleIcon } from "@/components/landing";
import "@/components/dashboard/dashboard.css";

export const metadata: Metadata = { title: "Sign in · PipLedger" };

const ERRORS: Record<string, string> = {
  "not-configured": "Google sign-in isn't set up yet. Add GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET in your hosting settings.",
  cancelled: "Sign-in was cancelled.",
  expired: "That sign-in link expired. Please try again.",
  google: "Google couldn't sign you in. Please try again.",
  unverified: "Your Google email address isn't verified.",
};

export default function LoginPage({ searchParams }: PageProps<"/login">) {
  return (
    <main className="pl-dash pl-auth">
      <Suspense fallback={null}>
        <LoginCard searchParams={searchParams} />
      </Suspense>
    </main>
  );
}

async function LoginCard({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const params = await searchParams;
  const next = safeNext(typeof params.next === "string" ? params.next : null);
  if (await getUser()) redirect(next);
  const error = typeof params.error === "string" ? ERRORS[params.error] ?? "Something went wrong. Please try again." : null;
  const configured = googleConfig() != null;
  return (
    <div className="pl-auth-card">
      <span className="pl-logo-mark pl-auth-logo" aria-hidden>
        <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round"><path d="M3 17l6-6 4 4 8-8" /></svg>
      </span>
      <h1><T>Welcome to PipLedger</T></h1>
      <p>Sign in to keep your trading journal, stats and accounts in one place.</p>
      {error && <div className="pl-tip is-warn">{error}</div>}
      {configured || !error ? (
        <a href={`/api/auth/google?next=${encodeURIComponent(next)}`} className="pl-btn pl-btn-google">
          <GoogleIcon /> Continue with Google
        </a>
      ) : null}
      <small>
        By continuing you agree to the <Link href="/terms">Terms</Link> and <Link href="/privacy">Privacy policy</Link>. PipLedger is a journal, not financial advice.
      </small>
    </div>
  );
}
