"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { T, useT } from "./prefs";

interface Fired { id: string; symbol: string | null; title: string; note: string | null; url?: string }

/** While the app is open: checks alerts every minute and shows the ones that fired. */
export function AlertWatcher() {
  const tr = useT();
  const [items, setItems] = useState<Fired[]>([]);
  const shown = useRef(new Set<string>());

  useEffect(() => {
    let alive = true;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const poll = async () => {
      try {
        if (!document.hidden) {
          const r = await fetch("/api/alerts/feed", { cache: "no-store" });
          if (r.ok) {
            const { alerts } = (await r.json()) as { alerts: Fired[] };
            const fresh = alerts.filter((a) => !shown.current.has(a.id));
            fresh.forEach((a) => shown.current.add(a.id));
            if (alive && fresh.length) setItems((xs) => [...fresh, ...xs].slice(0, 4));
          }
        }
      } catch {}
      if (alive) timer = setTimeout(poll, 60_000);
    };
    timer = setTimeout(poll, 3000);
    return () => { alive = false; clearTimeout(timer); };
  }, []);

  const dismiss = (id: string) => {
    setItems((xs) => xs.filter((x) => x.id !== id));
    fetch("/api/alerts/feed", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ ids: [id] }) }).catch(() => {});
  };

  if (items.length === 0) return null;
  // On <body>: the nav's backdrop blur would otherwise pin "fixed" pop-ups to the nav.
  return createPortal(
    <div className="pl-toasts" role="status" aria-live="polite">
      {items.map((a) => (
        <div key={a.id} className="pl-toast">
          <span className="pl-toast-bell" aria-hidden>{a.symbol ? "🔔" : "⚠️"}</span>
          <div>
            <b>{tr(a.title)}</b>
            {a.note && <p>{a.symbol ? a.note : tr(a.note)}</p>}
            <div className="pl-toast-actions">
              <Link href={a.url ?? `/chart?symbol=${a.symbol}`} onClick={() => dismiss(a.id)}>{a.symbol ? <T>{"View chart"}</T> : <T>{"Open"}</T>}</Link>
              <button type="button" onClick={() => dismiss(a.id)}><T>{"OK"}</T></button>
            </div>
          </div>
        </div>
      ))}
    </div>,
    document.body,
  );
}
