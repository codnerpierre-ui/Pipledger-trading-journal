import "./dashboard/dashboard.css";

/**
 * Dukascopy blocks its SWFX sentiment widget from being shown inside other sites,
 * so this is a link card to their live (30-minute) index.
 */
export function DukascopySentiment() {
  return (
    <div className="pl-card pl-duka-link">
      <div>
        <div className="pl-card-title">Live intraday sentiment</div>
        <p>Dukascopy&apos;s free SWFX Sentiment Index updates every 30 minutes. Dukascopy doesn&apos;t allow it to be shown inside other sites, so it opens on theirs.</p>
      </div>
      <a className="pl-btn" href="https://www.dukascopy.com/swiss/english/marketwatch/sentiment/" target="_blank" rel="noopener noreferrer">Open SWFX sentiment ↗</a>
    </div>
  );
}
