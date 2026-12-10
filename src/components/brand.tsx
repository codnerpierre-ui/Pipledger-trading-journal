import { useId } from "react";
import { T } from "./prefs";

/**
 * PipLedger mark: a deep green tile with a clean "P" and a rising pip line
 * running out of its foot. Flat, two colours, readable from 16px up.
 */
export function LogoMark({ size = 32, className }: { size?: number; className?: string }) {
  const id = useId().replace(/:/g, "");
  return (
    <svg width={size} height={size} viewBox="0 0 64 64" className={className} role="img" aria-label="PipLedger">
      <defs>
        <linearGradient id={`${id}-bg`} x1="8" y1="4" x2="56" y2="62" gradientUnits="userSpaceOnUse">
          <stop offset="0" stopColor="#0c3b34" />
          <stop offset="1" stopColor="#04201c" />
        </linearGradient>
        <linearGradient id={`${id}-up`} x1="27" y1="50" x2="52" y2="32" gradientUnits="userSpaceOnUse">
          <stop offset="0" stopColor="#10b981" />
          <stop offset="1" stopColor="#5eead4" />
        </linearGradient>
      </defs>
      <rect x="2" y="2" width="60" height="60" rx="15" fill={`url(#${id}-bg)`} />
      <rect x="2.75" y="2.75" width="58.5" height="58.5" rx="14.25" fill="none" stroke="#34d399" strokeOpacity="0.35" strokeWidth="1.5" />
      <path d="M21 50V14h11a10.5 10.5 0 0 1 0 21H21" fill="none" stroke="#ecfdf5" strokeWidth="6" strokeLinecap="round" strokeLinejoin="round" />
      <path d="M28 50l9-9 5 5 9-11" fill="none" stroke={`url(#${id}-up)`} strokeWidth="4.2" strokeLinecap="round" strokeLinejoin="round" />
      <circle cx="51" cy="35" r="3.2" fill="#5eead4" />
    </svg>
  );
}

/** Mark plus the "PipLedger" wordmark. */
export function BrandLogo({ size = 34, showText = true }: { size?: number; showText?: boolean }) {
  return (
    <span className="pl-brand">
      <LogoMark size={size} className="pl-brand-mark" />
      {showText && (
        <span className="pl-brand-word" style={{ fontSize: size * 0.6 }}>
          <b><T>{"Pip"}</T></b><span><T>{"Ledger"}</T></span>
        </span>
      )}
    </span>
  );
}
