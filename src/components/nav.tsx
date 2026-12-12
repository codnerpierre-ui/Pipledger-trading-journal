import Link from "next/link";
import { Suspense } from "react";
import { getUser } from "@/lib/auth";
import { isAdmin, isPremium } from "@/lib/plan";
import { daysLeft, grantActive, isTrial } from "@/lib/grants";
import { BrandLogo } from "./brand";
import { NavLinks } from "./nav-links";
import { AvatarButton, NavMenu } from "./nav-menu";
import { AlertWatcher } from "./alert-watcher";
import { PrefsMenu, T } from "./prefs";

/** Top bar shared by every page. Signed in: app links and your avatar. Signed out: pricing and sign in. */
export function Nav() {
  return (
    <nav className="pl-nav" aria-label="Main">
      <div className="pl-nav-inner">
        {/* Reading the session cookie makes this part dynamic, so it streams in. */}
        <Suspense fallback={<Logo />}>
          <NavUserArea />
        </Suspense>
      </div>
    </nav>
  );
}

function Logo() {
  return (
    <Link href="/" className="pl-logo" aria-label="PipLedger home">
      <BrandLogo size={34} />
    </Link>
  );
}

async function NavUserArea() {
  const user = await getUser();
  if (!user) {
    return (
      <>
        <Logo />
        <div className="pl-nav-links">
          <Link href="/pricing"><T>Pricing</T></Link>
        </div>
        <PrefsMenu />
        <Link href="/login" className="pl-nav-cta"><T>Sign in</T></Link>
      </>
    );
  }
  const initial = (user.displayName ?? user.name ?? user.email).slice(0, 1).toUpperCase();
  // On the free trial (and not paying yet): days left, a tap away from upgrading.
  const trialLeft = isTrial(user.grant) && grantActive(user.grant) && !user.stripeSubscriptionId && !user.paypalSubscriptionId && user.grant ? daysLeft(user.grant) : null;
  return (
    <>
      <NavMenu premium={isPremium(user)} admin={isAdmin(user.email)} />
      <Logo />
      <NavLinks premium={isPremium(user)} admin={isAdmin(user.email)} />
      <PrefsMenu />
      {trialLeft != null && (
        <Link href="/pricing" className="pl-trial-pill" title="Free trial">
          <T>{`Trial · ${trialLeft}d left`}</T>
        </Link>
      )}
      <Link href="/trades/new" className="pl-nav-cta" aria-label="Log trade"><span aria-hidden>+</span><span className="pl-cta-label"><T>Log trade</T></span></Link>
      <AvatarButton image={user.image ?? null} initial={initial} />
      <AlertWatcher />
    </>
  );
}
