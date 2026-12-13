"use client";

import { useEffect, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";

/**
 * Renders its children at the page root (.pl-dash, for its colours and font), so no transformed,
 * blurred or stacked parent can trap an overlay inside the chart or under the next section.
 */
export function Portal({ children }: { children: ReactNode }) {
  const [host, setHost] = useState<HTMLElement | null>(null);
  useEffect(() => { const id = setTimeout(() => setHost(document.querySelector<HTMLElement>(".pl-dash") ?? document.body), 0); return () => clearTimeout(id); }, []);
  return host ? createPortal(children, host) : null;
}
