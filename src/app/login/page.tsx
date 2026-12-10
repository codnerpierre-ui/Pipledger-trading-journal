import type { Metadata } from "next";
import { T } from "@/components/prefs";
import { LogoMark } from "@/components/brand";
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
      <span className="pl-auth-logo" aria-hidden><LogoMark size={56} /></span>
      <h1><T>Welcome to PipLedger</T></h1>
      <p><T>{"Sign in to keep your trading journal, stats and accounts in one place."}</T></p>
      {error && <div className="pl-tip is-warn">{<T>{error}</T>}</div>}
      {configured || !error ? (
        <a href={`/api/auth/google?next=${encodeURIComponent(next)}`} className="pl-btn pl-btn-google">
          <GoogleIcon /> <T>{"Continue with Google"}</T>
        </a>
      ) : null}
      <small>
        <T>{"By continuing you agree to the"}</T>{" "}<Link href="/terms"><T>{"Terms"}</T></Link> <T>{"and"}</T>{" "}<Link href="/privacy"><T>{"Privacy policy"}</T></Link><T>{". PipLedger is a journal, not financial advice."}</T>
      </small>
    </div>
  );
}
