import Link from "next/link";
import { T } from "./prefs";

const TABS = [
  { href: "/markets", label: "Strength & correlation" },
  { href: "/performance", label: "Performance" },
  { href: "/macro", label: "Macro" },
  { href: "/seasonality", label: "Seasonality" },
  { href: "/sentiment", label: "Retail sentiment" },
  { href: "/fedwatch", label: "Fed watch" },
];

/** Sub-navigation shared by the Markets pages. */
export function MarketTabs({ active }: { active: string }) {
  return (
    <nav className="pl-market-tabs" aria-label="Markets">
      {TABS.map((t) => (
        <Link key={t.href} href={t.href} aria-current={t.href === active ? "page" : undefined}>
          <T>{t.label}</T>
        </Link>
      ))}
    </nav>
  );
}
