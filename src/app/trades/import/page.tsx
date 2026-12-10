import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { io } from "next/cache";
import { T } from "@/components/prefs";
import { db } from "@/lib/db";
import { requireUser } from "@/lib/auth";
import { ImportForm } from "./import-form";
import "@/components/dashboard/dashboard.css";

export const metadata: Metadata = { title: "Import trades · PipLedger" };

export default function ImportPage() {
  return (
    <main className="pl-dash pl-page">
      <header className="pl-dash-head">
        <div>
          <div className="pl-eyebrow"><T>{"PipLedger · Import"}</T></div>
          <h1><T>Import trades from MetaTrader</T></h1>
          <p className="pl-dash-date"><T>Upload an MT4 or MT5 statement and every closed trade lands in your journal with entry, exit, stop, target, lots, commission and swap.</T></p>
        </div>
        <div className="pl-dash-actions">
          <Link href="/trades" className="pl-btn"><T>{"Trades"}</T></Link>
          <Link href="/trades/new" className="pl-btn pl-btn-primary"><T>{"+ Log trade"}</T></Link>
        </div>
      </header>
      <Suspense fallback={<p className="pl-dash-date"><T>{"Loading…"}</T></p>}>
        <Importer />
      </Suspense>
    </main>
  );
}

async function Importer() {
  await io();
  const user = await requireUser("/trades/import");
  const accounts = await db.account.findMany({ where: { userId: user.id }, select: { name: true }, orderBy: { name: "asc" } });
  return <ImportForm accounts={accounts.map((a) => a.name)} />;
}
