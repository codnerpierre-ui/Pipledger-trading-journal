import type { Metadata } from "next";
import { Suspense } from "react";
import { io } from "next/cache";
import { requireUser } from "@/lib/auth";
import { NewsFeed } from "@/components/news-feed";
import "@/components/dashboard/dashboard.css";

export const metadata: Metadata = { title: "News · PipLedger" };

export default function NewsPage() {
  return (
    <main className="pl-dash pl-page pl-wide">
      <header className="pl-dash-head">
        <div>
          <div className="pl-eyebrow">PipLedger · Fundamentals</div>
          <h1>News & research</h1>
          <p className="pl-dash-date">Breaking forex news, central bank releases and bank research in one feed.</p>
        </div>
      </header>
      <Suspense fallback={<p className="pl-dash-date">Loading…</p>}>
        <NewsContent />
      </Suspense>
    </main>
  );
}

async function NewsContent() {
  await io();
  const user = await requireUser("/news");
  return <NewsFeed favorites={user.favoriteCurrencies} />;
}
