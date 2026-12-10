"use client";

import { useEffect, useRef } from "react";
import type { BtTimeframe } from "@/lib/backtest";
import { TV_INTERVAL, tvSymbol } from "@/lib/live-chart";

/**
 * TradingView's free Advanced Chart widget: TradingView's own chart, data,
 * indicators and drawing tools. It can't show journal trades or our data.
 */
export function TradingViewWidget({ symbol, tf, theme, timeZone, locale }: {
  symbol: string;
  tf: BtTimeframe;
  theme: "dark" | "light";
  timeZone: string;
  locale: string;
}) {
  const box = useRef<HTMLDivElement | null>(null);
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    el.innerHTML = "";
    const widget = document.createElement("div");
    widget.className = "tradingview-widget-container__widget";
    widget.style.height = "100%";
    widget.style.width = "100%";
    el.appendChild(widget);
    const script = document.createElement("script");
    script.src = "https://s3.tradingview.com/external-embedding/embed-widget-advanced-chart.js";
    script.type = "text/javascript";
    script.async = true;
    script.textContent = JSON.stringify({
      autosize: true,
      symbol: tvSymbol(symbol),
      interval: TV_INTERVAL[tf],
      timezone: timeZone === "UTC" ? "Etc/UTC" : timeZone,
      theme,
      style: "1",
      locale,
      allow_symbol_change: true,
      save_image: true,
      calendar: false,
      hide_side_toolbar: false,
      support_host: "https://www.tradingview.com",
    });
    el.appendChild(script);
    return () => { el.innerHTML = ""; };
  }, [symbol, tf, theme, timeZone, locale]);

  return (
    <div className="pl-tv">
      <div ref={box} className="tradingview-widget-container pl-tv-box" />
      <div className="pl-tv-credit">
        <a href="https://www.tradingview.com/" rel="noopener nofollow" target="_blank">Chart by TradingView</a>
      </div>
    </div>
  );
}
