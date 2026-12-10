import type { Metadata } from "next";
import { T } from "@/components/prefs";
import { Suspense } from "react";
import { io } from "next/cache";
import { requireUser } from "@/lib/auth";
import { SessionClock } from "@/components/economic-calendar";
import { CalendarSwitcher } from "@/components/forex-calendar";
import "@/components/dashboard/dashboard.css";

export const metadata: Metadata = { title: "Economic calendar · PipLedger" };

export default function CalendarPage() {
  return (
    <main className="pl-dash pl-page">
      <header className="pl-dash-head">
        <div>
          <div className="pl-eyebrow"><T>{"PipLedger · Fundamentals"}</T></div>
          <h1><T>Economic calendar</T></h1>
          <p className="pl-dash-date"><T>High-impact news for the currencies you trade. Set your currencies in Settings.</T></p>
        </div>
      </header>
      <Suspense fallback={<p className="pl-dash-date"><T>Loading…</T></p>}>
        <CalendarContent />
      </Suspense>
    </main>
  );
}

async function CalendarContent() {
  await io();
  const user = await requireUser("/calendar");
  return (
    <div className="pl-grid pl-cal-layout">
      <CalendarSwitcher favorites={user.favoriteCurrencies} />
      <div className="pl-stack">
        <SessionClock />
        <div className="pl-card">
          <div className="pl-card-head"><div className="pl-card-title"><T>{"News rules"}</T></div></div>
          <ul className="pl-rules">
            <li><T>{"No new entries 15 minutes before a high-impact release on your pair's currencies."}</T></li>
            <li><T>{"Tag trades taken into news with a"}</T>{" "}<b><T>{"news"}</T></b> <T>{"tag so your stats show how news trades perform."}</T></li>
            <li><T>{"Check currency strength after the release before chasing the move."}</T></li>
          </ul>
        </div>
      </div>
    </div>
  );
}
