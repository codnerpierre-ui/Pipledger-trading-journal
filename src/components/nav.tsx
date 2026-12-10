import Link from "next/link";
import { Suspense } from "react";
import { getUser } from "@/lib/auth";
import { isAdmin, isPremium } from "@/lib/plan";
import { BrandLogo } from "./brand";
import { NavLinks } from "./nav-links";
import { PrefsMenu, T } from "./prefs";

/** Top bar shared by every page. Signed in: app links and your avatar. Signed out: pricing and sign in. */
export function Nav() {
  return (
    <nav className="pl-nav" aria-label="Main">
      <div className="pl-nav-inner">
        <Link href="/" className="pl-logo" aria-label="PipLedger home">
          <BrandLogo size={34} />
        </Link>
        {/* Reading the session cookie makes this part dynamic, so it streams in. */}
        <Suspense fallback={<div className="pl-nav-links" />}>
          <NavUserArea />
        </Suspense>
      </div>
    </nav>
  );
}

async function NavUserArea() {
  const user = await getUser();
  if (!user) {
    return (
      <>
        <div className="pl-nav-links">
          <Link href="/pricing"><T>Pricing</T></Link>
        </div>
        <PrefsMenu />
        <Link href="/login" className="pl-nav-cta"><T>Sign in</T></Link>
      </>
    );
  }
  const initial = (user.displayName ?? user.name ?? user.email).slice(0, 1).toUpperCase();
  return (
    <>
      <NavLinks premium={isPremium(user)} admin={isAdmin(user.email)} />
      <PrefsMenu />
      <Link href="/trades/new" className="pl-nav-cta"><T>+ Log trade</T></Link>
      <Link href="/settings" className="pl-nav-avatar" aria-label="Profile and settings">
        {user.image ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={user.image} alt="" width={32} height={32} referrerPolicy="no-referrer" />
        ) : (
          initial
        )}
      </Link>
    </>
  );
}
