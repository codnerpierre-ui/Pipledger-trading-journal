"use client";

import Link from "next/link";
import { useMemo, useSyncExternalStore } from "react";
import { consistencyMap, edgeScore, equityCurveValues, kpis, strategyGrades, tiltMeter } from "@/lib/dashboard";
import type { PriceInfo } from "@/lib/stripe";
import { demoTrades } from "./dashboard/demo-data";
import { EdgeScoreCard, StrategyGradesCard } from "./dashboard/edge";
import { KpiRow, PnlCard } from "./dashboard/performance";
import { TiltCard } from "./dashboard/behavior";
import { ConsistencyMapCard } from "./dashboard/rhythm";
import { PricingCards } from "./pricing-cards";
import "./dashboard/dashboard.css";
import { T, useT } from "./prefs";

const SIGN_IN = "/api/auth/google?next=/";

const FEATURES = [
  { icon: "M3 17l6-6 4 4 8-8M15 7h6v6", title: "Performance evidence", body: "Daily P/L, equity curve, P/L calendar, sessions and weekdays. Know exactly where your money comes from." },
  { icon: "M12 3l2.6 5.6 6.1.7-4.5 4.2 1.2 6L12 16.8 6.6 19.5l1.2-6L3.3 9.3l6.1-.7z", title: "Edge proof", body: "Every setup graded A+ to D on profit factor, win rate and sample size. Size up what works, cut what leaks." },
  { icon: "M12 21a9 9 0 100-18 9 9 0 000 18zM12 7v5l3 2", title: "Tilt & revenge control", body: "A live tilt meter for your session, revenge-trade detection and the cost of trading too soon after a loss." },
  { icon: "M4 6h16v14H4zM4 10h16M8 3v4M16 3v4", title: "Calendar, news & research", body: "Economic calendar, breaking forex news, central bank releases and bank research for the currencies you trade." },
  { icon: "M4 20V10M10 20V4M16 20v-7M22 20H2", title: "Fed watch & currency strength", body: "CME FedWatch rate odds, a currency strength meter, currency index and correlation matrix for the majors." },
  { icon: "M3 7h18M3 12h18M3 17h12", title: "Prop firm account lens", body: "Track every challenge and funded account against its profit target and drawdown limit." },
];

const noopSubscribe = () => () => {};

export function Landing({ now, price }: { now: string; price: PriceInfo | null }) {
  const __t = useT();
  // The sample charts bucket days in the visitor's time zone, so draw them in the browser only.
  const isClient = useSyncExternalStore(noopSubscribe, () => true, () => false);
  const nowDate = useMemo(() => new Date(now), [now]);
  const trades = useMemo(() => demoTrades(now), [now]);
  const m = useMemo(() => ({
    k: kpis(trades, nowDate),
    equity: equityCurveValues(trades),
    grades: strategyGrades(trades),
    edge: edgeScore(trades),
    tilt: tiltMeter(trades, nowDate),
    cmap: consistencyMap(trades, nowDate, 26),
  }), [trades, nowDate]);

  return (
    <div className="pl-dash pl-landing">
      <section className="pl-hero">
        <div className="pl-eyebrow"><T>{"Forex trading journal"}</T></div>
        <h1><T>{"Find your edge."}</T><br /><span><T>{"Fix your leaks."}</T></span></h1>
        <p>
          <T>{"PipLedger turns every trade into evidence: which setups pay, when you trade best, when tilt costs you, and what the news and currency strength are doing to your pairs."}</T>
        </p>
        <div className="pl-hero-cta">
          <a href={SIGN_IN} className="pl-btn pl-btn-primary pl-btn-lg">
            <GoogleIcon /> <T>{"Start free with Google"}</T>
          </a>
          <a href="#pricing" className="pl-btn pl-btn-lg"><T>{"See pricing"}</T></a>
        </div>
        <div className="pl-hero-note"><T>{"Free forever plan · No card needed"}</T></div>
      </section>

      <section className="pl-showcase" aria-label={__t("Dashboard preview")}>
        <div className="pl-window">
          <div className="pl-window-bar"><i /><i /><i /><span><T>{"pipledger · dashboard"}</T></span></div>
          <div className="pl-window-body">
            {isClient ? (
              <>
                <KpiRow k={m.k} equity={m.equity} />
                <div className="pl-grid"><PnlCard trades={trades} now={nowDate} /></div>
              </>
            ) : (
              <div className="pl-card pl-shimmer" style={{ height: 560 }} />
            )}
          </div>
        </div>
      </section>

      <section className="pl-features">
        {FEATURES.map((f) => (
          <div key={f.title} className="pl-feature">
            <span className="pl-feature-icon">
              <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden><path d={f.icon} /></svg>
            </span>
            <h3>{<T>{f.title}</T>}</h3>
            <p>{<T>{f.body}</T>}</p>
          </div>
        ))}
      </section>

      <section className="pl-section">
        <div className="pl-landing-head">
          <h2><T>{"Prove your edge with numbers, not feelings"}</T></h2>
          <p><T>{"Premium grades every strategy and scores your whole system, so you know what to size up and what to stop trading."}</T></p>
        </div>
        {isClient ? (
          <>
            <div className="pl-grid pl-grid-3">
              <StrategyGradesCard grades={m.grades} />
              <EdgeScoreCard edge={m.edge} />
              <TiltCard t={m.tilt} />
            </div>
            <div className="pl-grid"><ConsistencyMapCard map={m.cmap} /></div>
          </>
        ) : (
          <div className="pl-card pl-shimmer" style={{ height: 600 }} />
        )}
      </section>

      <section className="pl-section" id="pricing">
        <div className="pl-landing-head">
          <h2><T>{"Simple pricing"}</T></h2>
          <p><T>{"Start free. Upgrade when you want the full edge toolkit."}</T></p>
        </div>
        <PricingCards
          price={price}
          freeCta={<a href={SIGN_IN} className="pl-btn pl-btn-block"><T>{"Start free"}</T></a>}
          premiumCta={<a href="/api/auth/google?next=/pricing" className="pl-btn pl-btn-primary pl-btn-block"><T>{"Get Premium"}</T></a>}
        />
      </section>

      <footer className="pl-landing-foot">
        <div className="pl-landing-links">
          <Link href="/pricing"><T>{"Pricing"}</T></Link>
          <Link href="/login"><T>{"Sign in"}</T></Link>
          <Link href="/privacy"><T>{"Privacy"}</T></Link>
          <Link href="/terms"><T>{"Terms"}</T></Link>
        </div>
        <p><T>{"Trading forex and CFDs carries a high risk of losing money. PipLedger is a journal and analytics tool, not financial advice. Market data from the European Central Bank via Frankfurter; economic calendar by TradingView."}</T></p>
      </footer>
    </div>
  );
}

export function GoogleIcon() {
  return (
    <svg width="18" height="18" viewBox="0 0 48 48" aria-hidden>
      <path fill="#FFC107" d="M43.6 20.5H42V20H24v8h11.3C33.7 32.7 29.2 36 24 36c-6.6 0-12-5.4-12-12s5.4-12 12-12c3 0 5.8 1.1 7.9 3l5.7-5.7C34 6.1 29.3 4 24 4 12.9 4 4 12.9 4 24s8.9 20 20 20 20-8.9 20-20c0-1.3-.1-2.4-.4-3.5z" />
      <path fill="#FF3D00" d="M6.3 14.7l6.6 4.8C14.7 15.1 19 12 24 12c3 0 5.8 1.1 7.9 3l5.7-5.7C34 6.1 29.3 4 24 4 16.3 4 9.7 8.3 6.3 14.7z" />
      <path fill="#4CAF50" d="M24 44c5.2 0 9.9-2 13.4-5.2l-6.2-5.2C29.2 35.1 26.7 36 24 36c-5.2 0-9.6-3.3-11.3-8l-6.5 5C9.5 39.6 16.2 44 24 44z" />
      <path fill="#1976D2" d="M43.6 20.5H42V20H24v8h11.3c-.8 2.2-2.2 4.2-4.1 5.6l6.2 5.2C37 39.2 44 34 44 24c0-1.3-.1-2.4-.4-3.5z" />
    </svg>
  );
}
