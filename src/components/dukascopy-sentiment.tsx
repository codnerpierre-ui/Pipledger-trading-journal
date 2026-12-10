"use client";

import { useMemo, useState } from "react";
import { Card, Segmented } from "./dashboard/ui";
import "./dashboard/dashboard.css";

const INSTRUMENTS = ["EUR/USD", "GBP/USD", "USD/JPY", "AUD/USD", "NZD/USD", "USD/CAD", "USD/CHF", "EUR/GBP", "EUR/JPY", "GBP/JPY", "AUD/JPY", "EUR/CHF", "XAU/USD"];
const CURRENCIES = ["USD", "EUR", "GBP", "JPY", "AUD", "NZD", "CAD", "CHF"];
const VIEWS = { Now: "sentiment_index", History: "historical_sentiment_index" } as const;
type View = keyof typeof VIEWS;
const GROUPS = { Traders: "consumers", Banks: "providers" } as const;
type Group = keyof typeof GROUPS;
const HEIGHT = 620;

/**
 * Address of Dukascopy's free SWFX Sentiment Index widget (Dukascopy invites sites to
 * embed it). This is the page their loader script frames: path=<widget>/index plus the
 * widget settings, lists joined with commas. Framing it straight from our page (not
 * from a sandboxed document with no origin) lets their frame-ancestors check see
 * our site's address; the opaque origin was why the browser said it "refused to connect".
 */
export function widgetUrl(view: View, group: Group): string {
  const q = new URLSearchParams({
    path: `${VIEWS[view]}/index`,
    showHeader: "false",
    tableBorderColor: "#2a3142",
    liquidity: GROUPS[group],
    availableInstruments: INSTRUMENTS.join(","),
    availableCurrencies: CURRENCIES.join(","),
    width: "100%",
    height: String(HEIGHT - 10),
    adv: "popup",
    lang: "en",
  });
  return `https://freeserv.dukascopy.com/2.0/?${q.toString()}`;
}

export function DukascopySentiment() {
  const [view, setView] = useState<View>("Now");
  const [group, setGroup] = useState<Group>("Traders");
  const src = useMemo(() => widgetUrl(view, group), [view, group]);
  return (
    <Card
      title="SWFX sentiment index"
      info="Share of long vs short positions on Dukascopy's Swiss FX marketplace, updated every 30 minutes. 'Traders' are liquidity consumers (individual traders, brokers, funds); 'Banks' are the liquidity providers on the other side."
      right={
        <span className="pl-chips">
          <Segmented label="View" options={Object.keys(VIEWS) as View[]} value={view} onChange={setView} />
          <Segmented label="Group" options={Object.keys(GROUPS) as Group[]} value={group} onChange={setGroup} />
        </span>
      }
    >
      <div className="pl-tip">
        <b>How to read it:</b> most retail traders lose, so when the crowd is heavily one-sided (70%+ long or short) many traders treat it as a contrarian clue, e.g. a crowd that is mostly long EUR/USD leans the odds toward downside. Confirm with your own setup.
      </div>
      <div className="pl-duka">
        <iframe
          key={`${view}-${group}`}
          title="SWFX sentiment index by Dukascopy"
          src={src}
          // Dukascopy's own origin keeps its scripts; it still can't reach our page.
          sandbox="allow-scripts allow-same-origin allow-popups allow-popups-to-escape-sandbox"
          referrerPolicy="strict-origin-when-cross-origin"
          loading="lazy"
          style={{ height: HEIGHT }}
        />
      </div>
      <p className="pl-news-foot">
        Data and widget: Dukascopy SWFX Sentiment Index (free). It reflects positions on Dukascopy&apos;s marketplace, not the whole market. Not investment advice.{" "}
        <a className="pl-btn pl-btn-sm" href={`https://www.dukascopy.com/swiss/english/marketwatch/sentiment/`} target="_blank" rel="noopener noreferrer">Open on Dukascopy ↗</a>
      </p>
    </Card>
  );
}
