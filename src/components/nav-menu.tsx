"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { BrandLogo } from "./brand";
import { T, useT } from "./prefs";

const ic = (d: ReactNode) => (
  <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden>{d}</svg>
);
const ICONS: Record<string, ReactNode> = {
  dashboard: ic(<><rect x="3" y="3" width="7" height="9" rx="1.5" /><rect x="14" y="3" width="7" height="5" rx="1.5" /><rect x="14" y="12" width="7" height="9" rx="1.5" /><rect x="3" y="16" width="7" height="5" rx="1.5" /></>),
  trades: ic(<><path d="M4 6h16M4 12h16M4 18h10" /></>),
  bell: ic(<><path d="M6 16V11a6 6 0 0 1 12 0v5l2 2H4z" /><path d="M10 21h4" /></>),
  review: ic(<><rect x="4" y="3" width="16" height="18" rx="2" /><path d="M8 8h8M8 12h8M8 16h5" /></>),
  chart: ic(<><path d="M7 4v3M7 17v3M17 3v4M17 15v5" /><rect x="5" y="7" width="4" height="10" rx="1" /><rect x="15" y="7" width="4" height="8" rx="1" /></>),
  import: ic(<><path d="M12 3v12M7 10l5 5 5-5" /><path d="M4 17v2a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-2" /></>),
  add: ic(<><circle cx="12" cy="12" r="9" /><path d="M12 8v8M8 12h8" /></>),
  stats: ic(<><path d="M4 20V10M10 20V4M16 20v-7M22 20H2" /></>),
  accounts: ic(<><rect x="3" y="6" width="18" height="13" rx="2" /><path d="M3 10h18M16 15h2" /></>),
  strength: ic(<><path d="M3 17l5-5 4 4 8-9" /><path d="M14 7h6v6" /></>),
  performance: ic(<><path d="M3 18c3-2 5-8 9-8s5 4 9 2" /><path d="M3 12c3 1 6-6 9-5s6 7 9 5" opacity=".6" /></>),
  macro: ic(<><circle cx="12" cy="12" r="9" /><path d="M3 12h18M12 3c3 3 3 15 0 18M12 3c-3 3-3 15 0 18" /></>),
  seasonality: ic(<><rect x="3" y="5" width="18" height="16" rx="2" /><path d="M3 10h18M8 3v4M16 3v4" /><path d="M7 16l3-2 3 2 4-3" /></>),
  sentiment: ic(<><circle cx="9" cy="8" r="3" /><circle cx="17" cy="9" r="2.5" /><path d="M3 20c0-3.5 2.7-6 6-6s6 2.5 6 6M15 20c0-2.5 1.2-4.5 3-5" /></>),
  fed: ic(<><path d="M3 10l9-6 9 6M5 10v8M9 10v8M15 10v8M19 10v8M3 20h18" /></>),
  news: ic(<><rect x="3" y="4" width="15" height="16" rx="2" /><path d="M18 8h3v10a2 2 0 0 1-2 2M7 8h7M7 12h7M7 16h4" /></>),
  calendar: ic(<><rect x="3" y="5" width="18" height="16" rx="2" /><path d="M3 10h18M8 3v4M16 3v4M8 14h2M14 14h2M8 17h2" /></>),
  backtest: ic(<><circle cx="12" cy="12" r="9" /><path d="M10 8.5v7l5.5-3.5z" /></>),
  settings: ic(<><circle cx="12" cy="12" r="3" /><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z" /></>),
  pricing: ic(<><path d="M20.6 13.4l-7.2 7.2a2 2 0 0 1-2.8 0L3 13V3h10l7.6 7.6a2 2 0 0 1 0 2.8z" /><circle cx="7.5" cy="7.5" r="1.5" /></>),
  check: ic(<><rect x="7" y="2" width="10" height="20" rx="3" /><circle cx="12" cy="7" r="1.6" /><circle cx="12" cy="12" r="1.6" /><circle cx="12" cy="17" r="1.6" /></>),
  admin: ic(<><path d="M12 3l8 3v6c0 5-3.5 8-8 9-4.5-1-8-4-8-9V6z" /><path d="M9 12l2 2 4-4" /></>),
};

interface Item { href: string; label: string; desc: string; icon: string; premium?: boolean }
const GROUPS: { title: string; items: Item[] }[] = [
  {
    title: "Journal",
    items: [
      { href: "/", label: "Dashboard", desc: "Your P/L, edge and discipline at a glance", icon: "dashboard" },
      { href: "/trades", label: "Trades", desc: "Every trade you logged", icon: "trades" },
      { href: "/trades/new", label: "Log a trade", desc: "Add a new trade to your journal", icon: "add" },
      { href: "/check", label: "Pre-trade check", desc: "Green, yellow or red light before you enter", icon: "check", premium: true },
      { href: "/trades/import", label: "Import from MT4/MT5", desc: "Upload a MetaTrader statement", icon: "import" },
      { href: "/review", label: "Daily plan & review", desc: "Plan the day, review the day and the week", icon: "review" },
      { href: "/stats", label: "Stats", desc: "Win rate, expectancy, how trades closed", icon: "stats" },
      { href: "/accounts", label: "Accounts", desc: "Prop challenges, funded and personal accounts", icon: "accounts" },
    ],
  },
  {
    title: "Fundamentals",
    items: [
      { href: "/news", label: "News", desc: "Live squawk, central banks and research", icon: "news" },
      { href: "/calendar", label: "Economic calendar", desc: "Releases with forecast, actual and outlook", icon: "calendar" },
    ],
  },
  {
    title: "Markets",
    items: [
      { href: "/watchlist", label: "Watchlist & alerts", desc: "Live prices and price alerts", icon: "bell" },
      { href: "/chart", label: "Live chart", desc: "Live candles, drawing tools and your trades", icon: "chart" },
      { href: "/markets", label: "Strength & correlation", desc: "Currency strength, index and correlation", icon: "strength", premium: true },
      { href: "/performance", label: "Performance", desc: "Compare forex, indices, yields and commodities", icon: "performance", premium: true },
      { href: "/macro", label: "Macro", desc: "Rates, inflation, jobs and GDP by currency", icon: "macro", premium: true },
      { href: "/seasonality", label: "Seasonality", desc: "How each pair usually moves through the year", icon: "seasonality", premium: true },
      { href: "/sentiment", label: "Retail sentiment", desc: "Where the crowd is long or short", icon: "sentiment", premium: true },
      { href: "/fedwatch", label: "Fed watch", desc: "Odds of the next Fed rate move", icon: "fed", premium: true },
    ],
  },
  {
    title: "Tools",
    items: [{ href: "/backtest", label: "Backtest", desc: "Replay past candles and trade them", icon: "backtest", premium: true }],
  },
  {
    title: "You",
    items: [
      { href: "/settings", label: "Settings", desc: "Profile, plan, theme and language", icon: "settings" },
      { href: "/pricing", label: "Pricing", desc: "Free and Premium plans", icon: "pricing" },
    ],
  },
];

/** The ☰ button next to the logo and the menu it opens with every page of the app. */
export function NavMenu({ premium, admin = false }: { premium: boolean; admin?: boolean }) {
  const [open, setOpen] = useState(false);
  const [mounted, setMounted] = useState(false);
  const path = usePathname();
  const t = useT();

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setMounted(true);
  }, []);
  // Close when the page changes.
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setOpen(false);
  }, [path]);
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    window.addEventListener("keydown", onKey);
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      window.removeEventListener("keydown", onKey);
      document.body.style.overflow = prev;
    };
  }, [open]);

  const isActive = (href: string) => (href === "/" ? path === "/" : path === href || (href !== "/trades" && path.startsWith(`${href}/`)) || (href === "/trades" && /^\/trades\/[^n]/.test(path)));
  const groups = admin
    ? GROUPS.map((g) => (g.title === "You" ? { ...g, items: [...g.items, { href: "/admin", label: "Admin", desc: "Give Premium and see your users", icon: "admin" }] } : g))
    : GROUPS;

  return (
    <>
      <button type="button" className={`pl-menu-btn ${open ? "is-open" : ""}`} aria-label={t(open ? "Close menu" : "Open menu")} aria-expanded={open} aria-controls="pl-menu" onClick={() => setOpen((v) => !v)}>
        <span /><span /><span />
      </button>
      {mounted && createPortal(
        <div className={`pl-menu-layer ${open ? "is-open" : ""}`} aria-hidden={!open}>
          <div className="pl-menu-backdrop" onClick={() => setOpen(false)} />
          <aside id="pl-menu" className="pl-menu" role="dialog" aria-modal="true" aria-label={t("Menu")} inert={!open}>
            <div className="pl-menu-head">
              <Link href="/" className="pl-logo" onClick={() => setOpen(false)}><BrandLogo size={32} /></Link>
              <button type="button" className="pl-menu-close" aria-label={t("Close menu")} onClick={() => setOpen(false)}>✕</button>
            </div>
            <nav className="pl-menu-body">
              {groups.map((g) => (
                <section key={g.title} className="pl-menu-group">
                  <h3><T>{g.title}</T></h3>
                  {g.items.map((it) => (
                    <Link key={it.href} href={it.href} className={`pl-menu-item ${isActive(it.href) ? "is-active" : ""}`} aria-current={isActive(it.href) ? "page" : undefined} onClick={() => setOpen(false)}>
                      <span className="pl-menu-icon">{ICONS[it.icon]}</span>
                      <span className="pl-menu-text">
                        <b>
                          <T>{it.label}</T>
                          {it.premium && !premium && <span className="pl-nav-pro">PRO</span>}
                        </b>
                        <small><T>{it.desc}</T></small>
                      </span>
                    </Link>
                  ))}
                </section>
              ))}
            </nav>
          </aside>
        </div>,
        document.body,
      )}
    </>
  );
}

const LAST_KEY = "pl-last-page";

/** Profile picture: opens Settings, and tapping it again on Settings closes it (back to where you were). */
export function AvatarButton({ image, initial }: { image: string | null; initial: string }) {
  const path = usePathname();
  const router = useRouter();
  const t = useT();
  const onSettings = path === "/settings" || path.startsWith("/settings/");
  // Remember the last page outside Settings so closing it can go back there.
  useEffect(() => {
    if (onSettings) return;
    try {
      sessionStorage.setItem(LAST_KEY, path + location.search);
    } catch {
      // private mode
    }
  }, [path, onSettings]);
  const face = image ? (
    // eslint-disable-next-line @next/next/no-img-element
    <img src={image} alt="" width={32} height={32} referrerPolicy="no-referrer" />
  ) : (
    initial
  );
  if (onSettings) {
    return (
      <button type="button" className="pl-nav-avatar is-open" aria-label={t("Close settings")} title={t("Close settings")}
        onClick={() => {
          let back = "/";
          try {
            back = sessionStorage.getItem(LAST_KEY) || "/";
          } catch {
            // private mode
          }
          router.push(back);
        }}>
        {face}
        <span className="pl-avatar-x" aria-hidden>✕</span>
      </button>
    );
  }
  return (
    <Link href="/settings" className="pl-nav-avatar" aria-label={t("Profile and settings")} title={t("Profile and settings")}>
      {face}
    </Link>
  );
}
