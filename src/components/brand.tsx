import { useId } from "react";

/**
 * PipLedger mark: a rounded tile with a "P" whose stem is a candlestick (wick
 * above and below the body) and whose bowl closes like a ledger tab, with a
 * small rising pip. Works from 16px favicons to large hero sizes.
 */
export function LogoMark({ size = 32, className }: { size?: number; className?: string }) {
  const id = useId().replace(/:/g, "");
  return (
    <svg width={size} height={size} viewBox="0 0 64 64" className={className} role="img" aria-label="PipLedger">
      <defs>
        <linearGradient id={`${id}-bg`} x1="6" y1="4" x2="58" y2="62" gradientUnits="userSpaceOnUse">
          <stop offset="0" stopColor="#5eead4" />
          <stop offset="0.45" stopColor="#22c55e" />
          <stop offset="1" stopColor="#0f6b3a" />
        </linearGradient>
        <linearGradient id={`${id}-shine`} x1="32" y1="2" x2="32" y2="34" gradientUnits="userSpaceOnUse">
          <stop offset="0" stopColor="#fff" stopOpacity="0.45" />
          <stop offset="1" stopColor="#fff" stopOpacity="0" />
        </linearGradient>
      </defs>
      <rect x="2" y="2" width="60" height="60" rx="17" fill={`url(#${id}-bg)`} />
      <rect x="2" y="2" width="60" height="30" rx="17" fill={`url(#${id}-shine)`} />
      <rect x="2.75" y="2.75" width="58.5" height="58.5" rx="16.25" fill="none" stroke="#fff" strokeOpacity="0.28" strokeWidth="1.5" />
      {/* Candlestick stem of the P */}
      <line x1="22" y1="12" x2="22" y2="54" stroke="#04210f" strokeWidth="3" strokeLinecap="round" />
      <rect x="16" y="19" width="12" height="27" rx="3.5" fill="#04210f" />
      {/* Bowl of the P */}
      <path d="M28 19h9.5a9.5 9.5 0 0 1 0 19H28" fill="none" stroke="#04210f" strokeWidth="6" strokeLinejoin="round" />
      {/* Rising pip */}
      <circle cx="47" cy="47" r="5" fill="#ecfdf5" />
      <path d="M44.6 48.6l2.4-2.6 2.4 2.6" fill="none" stroke="#0f6b3a" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

/** Mark plus the "PipLedger" wordmark. */
export function BrandLogo({ size = 34, showText = true }: { size?: number; showText?: boolean }) {
  return (
    <span className="pl-brand">
      <LogoMark size={size} className="pl-brand-mark" />
      {showText && (
        <span className="pl-brand-word" style={{ fontSize: size * 0.62 }}>
          <b>Pip</b><span>Ledger</span>
        </span>
      )}
    </span>
  );
}
