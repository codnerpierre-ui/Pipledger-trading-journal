"use client";

import { useEffect, useState, type ReactNode } from "react";
import { useT, T } from "../prefs";

// ---------------------------------------------------------------------------
// Formatting

export const money = (v: number | null | undefined, dp = 0) =>
  v == null || !Number.isFinite(v)
    ? "–"
    : Math.abs(v).toLocaleString("en-US", { style: "currency", currency: "USD", minimumFractionDigits: dp, maximumFractionDigits: dp });

/** +$1,234 / -$328 */
export const signed = (v: number | null | undefined, dp = 0) =>
  v == null || !Number.isFinite(v) ? "–" : `${v > 0 ? "+" : v < 0 ? "-" : ""}${money(v, dp)}`;

/** Compact signed money for tight spaces: +$1.2k */
export const compact = (v: number | null | undefined) => {
  if (v == null || !Number.isFinite(v)) return "–";
  const a = Math.abs(v);
  const s = a >= 1000 ? `$${(a / 1000).toFixed(a >= 10000 ? 0 : 1)}k` : `$${Math.round(a)}`;
  return `${v > 0 ? "+" : v < 0 ? "-" : ""}${s}`;
};

export const pct = (v: number | null | undefined, dp = 0) => (v == null || !Number.isFinite(v) ? "–" : `${(v * 100).toFixed(dp)}%`);
export const ratio = (v: number | null | undefined) => (v == null ? "–" : !Number.isFinite(v) ? "∞" : v.toFixed(2));

/** "1 trade", "3 trades" */
export const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;

export const tone = (v: number | null | undefined) => (v == null || Math.abs(v) < 1e-9 ? "pl-flat" : v > 0 ? "pl-up" : "pl-down");

// ---------------------------------------------------------------------------
// Layout

export function Section({ id, label, next, action, children }: {
  id?: string;
  label: string;
  next?: string;
  action?: ReactNode;
  children: ReactNode;
}) {
  return (
    <section className="pl-section" id={id}>
      <div className="pl-section-head">
        <div className="pl-section-title">
          <span className="pl-section-dot" />
          <h2><T>{label}</T></h2>
        </div>
        {next && (
          <div className="pl-next">
            <span className="pl-next-tag"><T>{"NEXT"}</T></span>
            <span className="pl-next-text"><T>{next}</T></span>
          </div>
        )}
        {action && <div className="pl-section-action">{action}</div>}
      </div>
      {children}
    </section>
  );
}

export function Card({ title, info, right, className = "", children, glow }: {
  title?: string;
  info?: string;
  right?: ReactNode;
  className?: string;
  children: ReactNode;
  glow?: "up" | "down" | "amber" | "blue";
}) {
  const t = useT();
  return (
    <div className={`pl-card ${glow ? `pl-glow-${glow}` : ""} ${className}`}>
      {(title || right) && (
        <div className="pl-card-head">
          <div className="pl-card-title">
            {title && t(title)}
            {info && <InfoDot text={info} />}
          </div>
          {right}
        </div>
      )}
      {children}
    </div>
  );
}

export function InfoDot({ text }: { text: string }) {
  const t = useT();
  return (
    <span className="pl-info" tabIndex={0} aria-label={t(text)}>
      i<span className="pl-info-pop" role="tooltip">{t(text)}</span>
    </span>
  );
}

export function Segmented<T extends string>({ options, value, onChange, label }: {
  options: readonly T[];
  value: T;
  onChange: (v: T) => void;
  label: string;
}) {
  const t = useT();
  return (
    <div className="pl-seg" role="tablist" aria-label={t(label)}>
      {options.map((o) => (
        <button key={o} type="button" role="tab" aria-selected={o === value} className={o === value ? "is-on" : ""} onClick={() => onChange(o)}>
          {t(o)}
        </button>
      ))}
    </div>
  );
}

export function Empty({ children }: { children: ReactNode }) {
  const t = useT();
  return <div className="pl-empty">{typeof children === "string" ? t(children) : children}</div>;
}

/** Thin progress bar. value 0..1. */
export function Bar({ value, toneClass = "pl-up", height = 4 }: { value: number; toneClass?: string; height?: number }) {
  const w = Math.max(0, Math.min(1, value)) * 100;
  return (
    <div className="pl-bar" style={{ height }}>
      <div className={`pl-bar-fill ${toneClass}`} style={{ width: `${w}%` }} />
    </div>
  );
}

export function GradeBadge({ grade, size = 34 }: { grade: string; size?: number }) {
  const cls = grade.startsWith("A") ? "g-a" : grade === "B" ? "g-b" : grade === "C" ? "g-c" : "g-d";
  return (
    <span className={`pl-grade ${cls}`} style={{ width: size, height: size, fontSize: size * 0.38 }}>
      {grade}
    </span>
  );
}

export function Chip({ children, toneClass = "" }: { children: ReactNode; toneClass?: string }) {
  const t = useT();
  return <span className={`pl-chip ${toneClass}`}>{typeof children === "string" ? t(children) : children}</span>;
}

/** Size of an element, kept in sync with resizes. 0 until measured. */
export function useSize<T extends HTMLElement>() {
  // A callback ref, so a chart that moves to a new element (e.g. into a full-screen layer) is measured again.
  const [el, ref] = useState<T | null>(null);
  const [size, setSize] = useState({ width: 0, height: 0 });
  useEffect(() => {
    if (!el) return;
    const ro = new ResizeObserver((entries) => {
      const r = entries[0].contentRect;
      setSize((s) => (s.width === Math.floor(r.width) && s.height === Math.floor(r.height) ? s : { width: Math.floor(r.width), height: Math.floor(r.height) }));
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, [el]);
  return [ref, size] as const;
}
