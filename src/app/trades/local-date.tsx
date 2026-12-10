"use client";

import { useSyncExternalStore } from "react";
import { T } from "@/components/prefs";

const noopSubscribe = () => () => {};

// Renders a timestamp in the viewer's own time zone. The server doesn't know that
// zone, so it renders UTC and the browser swaps in local time after hydration.
export function LocalDate({ iso }: { iso: string }) {
  const isClient = useSyncExternalStore(noopSubscribe, () => true, () => false);
  const d = new Date(iso);
  const opts: Intl.DateTimeFormatOptions = { year: "numeric", month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" };
  return (
    <time dateTime={iso}>
      {isClient ? d.toLocaleString(undefined, opts) : <T>{`${d.toLocaleString("en-US", { ...opts, timeZone: "UTC" })} UTC`}</T>}
    </time>
  );
}
