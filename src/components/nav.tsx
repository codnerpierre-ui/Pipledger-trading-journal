import Link from "next/link";
import { Suspense } from "react";
import { NAV_LINKS } from "./nav-config";
import { NavLinks } from "./nav-links";

/** Top bar shared by every page. */
export function Nav() {
  return (
    <nav className="pl-nav" aria-label="Main">
      <div className="pl-nav-inner">
        <Link href="/" className="pl-logo">
          <span className="pl-logo-mark" aria-hidden>
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round">
              <path d="M3 17l6-6 4 4 8-8" />
            </svg>
          </span>
          <span className="pl-logo-text">PipLedger</span>
        </Link>
        {/* The active link needs the URL, which isn't known while prerendering. */}
        <Suspense
          fallback={
            <div className="pl-nav-links">
              {NAV_LINKS.map((l) => (
                <Link key={l.href} href={l.href}>{l.label}</Link>
              ))}
            </div>
          }
        >
          <NavLinks />
        </Suspense>
        <Link href="/trades/new" className="pl-nav-cta">
          + Log trade
        </Link>
      </div>
    </nav>
  );
}
