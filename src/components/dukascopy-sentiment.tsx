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
 * Dukascopy's free SWFX Sentiment Index widget (Dukascopy invites sites to embed it).
 * It runs in a sandboxed frame so its script can't touch the page.
 */
function widgetDoc(view: View, group: Group): string {
  const applet = {
    type: VIEWS[view],
    params: {
      showHeader: false,
      tableBorderColor: "#2a3142",
      liquidity: GROUPS[group],
      availableInstruments: INSTRUMENTS,
      availableCurrencies: CURRENCIES,
      width: "100%",
      height: String(HEIGHT - 10),
      adv: "popup",
      lang: "en",
    },
  };
  return `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<style>html,body{margin:0;background:#fff;font-family:system-ui,sans-serif}</style></head><body>
<script>DukascopyApplet = ${JSON.stringify(applet)};</script>
<script src="https://freeserv-static.dukascopy.com/2.0/core.js"></script>
</body></html>`;
}

export function DukascopySentiment() {
  const [view, setView] = useState<View>("Now");
  const [group, setGroup] = useState<Group>("Traders");
  const doc = useMemo(() => widgetDoc(view, group), [view, group]);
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
          srcDoc={doc}
          sandbox="allow-scripts allow-popups allow-popups-to-escape-sandbox"
          referrerPolicy="no-referrer-when-downgrade"
          loading="lazy"
          style={{ height: HEIGHT }}
        />
      </div>
      <p className="pl-news-foot">
        Data and widget: <a href="https://www.dukascopy.com/swiss/english/marketwatch/sentiment/" target="_blank" rel="noopener noreferrer">Dukascopy SWFX Sentiment Index</a> (free). It reflects positions on Dukascopy&apos;s marketplace, not the whole market. Not investment advice. If the widget doesn&apos;t load, open it on Dukascopy.
      </p>
    </Card>
  );
}
