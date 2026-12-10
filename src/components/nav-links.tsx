"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { NAV_LINKS } from "./nav-config";

export function NavLinks({ premium }: { premium: boolean }) {
  const path = usePathname();
  const active = (href: string, also: readonly string[] = []) =>
    href === "/" ? path === "/" : [href, ...also].some((h) => path === h || path.startsWith(`${h}/`));
  return (
    <div className="pl-nav-links">
      {NAV_LINKS.map((l) => (
        <Link key={l.href} href={l.href} aria-current={active(l.href, "also" in l ? l.also : []) ? "page" : undefined}>
          {l.label}
          {"premium" in l && l.premium && !premium && <span className="pl-nav-pro">PRO</span>}
        </Link>
      ))}
    </div>
  );
}
