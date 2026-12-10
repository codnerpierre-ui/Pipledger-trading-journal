"use client";

import { useSyncExternalStore } from "react";
import { useLocale, useTimeZone } from "@/components/prefs";

const noopSubscribe = () => () => {};

// Renders a timestamp in the trader's time zone and language. The server doesn't
// know those, so it renders UTC and the browser swaps in local time after hydration.
export function LocalDate({ iso }: { iso: string }) {
  const isClient = useSyncExternalStore(noopSubscribe, () => true, () => false);
  const locale = useLocale();
  const tz = useTimeZone();
  const d = new Date(iso);
  const opts: Intl.DateTimeFormatOptions = { year: "numeric", month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" };
  return (
    <time dateTime={iso}>
      {isClient ? d.toLocaleString(locale, { ...opts, timeZone: tz }) : `${d.toLocaleString("en-US", { ...opts, timeZone: "UTC" })} UTC`}
    </time>
  );
}
