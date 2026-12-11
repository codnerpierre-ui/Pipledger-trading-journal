"use client";

import Link from "next/link";
import { useState, type FormEvent } from "react";
import { SYMBOL_SUGGESTIONS } from "@/lib/instruments";
import type { Factor, Light } from "@/lib/pretrade";
import { T, useT } from "./prefs";

interface Result {
  pair: string;
  light: Light;
  headline: string;
  factors: Factor[];
  currencies: string[];
  checkedAt: string;
}

const LIGHT_LABEL: Record<Light, string> = { green: "Green light", yellow: "Yellow light", red: "Red light" };
const TONE_ICON: Record<Factor["tone"], string> = { good: "✓", warn: "!", bad: "✕", info: "i" };

/** The pre-trade check: pick a symbol, a side and a setup, get a traffic light with the reasons. */
export function PreTradeView({ pairs, setups, accounts = [] }: { pairs: string[]; setups: string[]; accounts?: string[] }) {
  const t = useT();
  const [pair, setPair] = useState(pairs[0] ?? "EURUSD");
  const [direction, setDirection] = useState<"LONG" | "SHORT">("LONG");
  const [setup, setSetup] = useState("");
  const [account, setAccount] = useState(accounts[0] ?? "");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<Result | null>(null);
  const symbols = [...new Set([...pairs, ...SYMBOL_SUGGESTIONS])];

  async function check(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const res = await fetch("/api/pretrade", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ pair, direction, setup, account }),
      });
      const j = await res.json();
      if (!res.ok) throw new Error(j.error ?? "Check failed.");
      setResult(j as Result);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Check failed.");
    } finally {
      setBusy(false);
    }
  }

  const logHref = result
    ? `/trades/new?${new URLSearchParams({ pair: result.pair, direction, ...(setup.trim() ? { setup: setup.trim() } : {}) })}`
    : "/trades/new";

  return (
    <div className="pl-pt">
      <form className="pl-card pl-pt-form" onSubmit={check}>
        <label className="pl-field">
          <span className="pl-field-label">{t("Symbol")}</span>
          <input className="pl-input" value={pair} onChange={(e) => setPair(e.target.value.toUpperCase())} list="pt-symbols" autoComplete="off" spellCheck={false} required />
          <datalist id="pt-symbols">{symbols.map((s) => <option key={s} value={s} />)}</datalist>
        </label>
        <div className="pl-field">
          <span className="pl-field-label">{t("Direction")}</span>
          <div className="pl-pt-side" role="radiogroup">
            {(["LONG", "SHORT"] as const).map((d) => (
              <button key={d} type="button" role="radio" aria-checked={direction === d} className={`${direction === d ? "is-on" : ""} is-${d.toLowerCase()}`} onClick={() => setDirection(d)}>
                {d === "LONG" ? `▲ ${t("Long")}` : `▼ ${t("Short")}`}
              </button>
            ))}
          </div>
        </div>
        <label className="pl-field">
          <span className="pl-field-label">{t("Setup (optional)")}</span>
          <input className="pl-input" value={setup} onChange={(e) => setSetup(e.target.value)} list="pt-setups" placeholder={t("e.g. Breakout")} autoComplete="off" />
          <datalist id="pt-setups">{setups.map((s) => <option key={s} value={s} />)}</datalist>
        </label>
        {accounts.length > 0 && (
          <label className="pl-field">
            <span className="pl-field-label">{t("Account")}</span>
            <select className="pl-input" value={account} onChange={(e) => setAccount(e.target.value)}>
              {accounts.map((a) => <option key={a} value={a}>{a}</option>)}
              <option value="">{t("No account")}</option>
            </select>
          </label>
        )}
        <button type="submit" className="pl-btn pl-btn-primary pl-pt-go" disabled={busy}>{busy ? t("Checking…") : t("Check this trade")}</button>
      </form>

      {error && <div className="pl-banner is-warn">{t(error)}</div>}

      {result && (
        <section className={`pl-card pl-pt-result is-${result.light}`} aria-live="polite">
          <div className="pl-pt-light">
            <div className="pl-pt-lamps" aria-hidden>
              {(["red", "yellow", "green"] as const).map((l) => <i key={l} className={`is-${l} ${result.light === l ? "is-on" : ""}`} />)}
            </div>
            <div>
              <div className="pl-pt-verdict">{t(LIGHT_LABEL[result.light])}</div>
              <h2>{result.pair} · {t(direction === "LONG" ? "Long" : "Short")}</h2>
              <p>{t(result.headline)}</p>
            </div>
          </div>
          <ul className="pl-pt-factors">
            {result.factors.map((f) => (
              <li key={f.id} className={`is-${f.tone}`}>
                <span className="pl-pt-icon" aria-hidden>{TONE_ICON[f.tone]}</span>
                <div>
                  <b>{t(f.title)}</b>
                  <p>{t(f.detail)}</p>
                  {f.extra && <em>{f.extra}</em>}
                </div>
              </li>
            ))}
          </ul>
          <div className="pl-pt-foot">
            <span className="pl-dash-date"><T>{"Based on your journal, the economic calendar, live currency strength and retail sentiment. Not financial advice."}</T></span>
            <Link href={logHref} className={`pl-btn ${result.light === "red" ? "" : "pl-btn-primary"}`}><T>{"Log this trade"}</T></Link>
          </div>
        </section>
      )}
    </div>
  );
}
