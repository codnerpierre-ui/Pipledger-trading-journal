import "./dashboard/dashboard.css";
import { T } from "./prefs";

/**
 * Dukascopy blocks its SWFX sentiment widget from being shown inside other sites,
 * so this is a link card to their live (30-minute) index.
 */
export function DukascopySentiment() {
  return (
    <div className="pl-card pl-duka-link">
      <div>
        <div className="pl-card-title"><T>{"Live intraday sentiment"}</T></div>
        <p><T>{"Dukascopy's free SWFX Sentiment Index updates every 30 minutes. Dukascopy doesn't allow it to be shown inside other sites, so it opens on theirs."}</T></p>
      </div>
      <a className="pl-btn" href="https://www.dukascopy.com/swiss/english/marketwatch/sentiment/" target="_blank" rel="noopener noreferrer"><T>{"Open SWFX sentiment ↗"}</T></a>
    </div>
  );
}
