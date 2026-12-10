"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { useT, T } from "./prefs";

/** Copyright line at the bottom of every page. */
export function SiteFooter() {
  const t = useT();
  // Set in the browser so the prerendered page doesn't depend on the clock.
  const [year, setYear] = useState(2026);
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setYear(new Date().getFullYear());
  }, []);
  return (
    <footer className="pl-site-foot">
      <div className="pl-site-foot-inner">
        <span>© {year} <T>{"PipLedger."}</T>{" "}{t("All rights reserved.")} {t("Produced by")} <b><T>{"Timll 2.0Fx"}</T></b></span>
        <nav aria-label={t("Legal")}>
          <Link href="/privacy">{t("Privacy")}</Link>
          <Link href="/terms">{t("Terms")}</Link>
        </nav>
      </div>
    </footer>
  );
}
