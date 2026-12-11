"use client";

import { useEffect, useState } from "react";
import type { Guard } from "@/lib/prop-guard";
import { lotsFor } from "@/lib/prop-guard";
import { SYMBOL_SUGGESTIONS, instrument } from "@/lib/instruments";
import { T, useT } from "./prefs";

const usd = (v: number) => `${v < 0 ? "-" : ""}$${Math.abs(Math.round(v)).toLocaleString("en-US")}`;
const LEVEL: Record<Guard["level"], string> = { none: "", ok: "Inside the rules", caution: "Caution", danger: "Danger", breached: "Limit hit" };

function Bar({ label, used, room }: { label: string; used: number; room: number }) {
  const pct = Math.min(100, Math.max(0, Math.round(used * 100)));
  const tone = used >= 1 ? "is-bad" : used >= 0.75 ? "is-bad" : used >= 0.5 ? "is-warn" : "is-ok";
  return (
    <div className="pl-guard-bar">
      <div className="pl-guard-bar-head">
        <span><T>{label}</T></span>
        <b>{usd(Math.max(0, room))} <T>{"left"}</T></b>
      </div>
      <div className={`pl-guard-track ${tone}`}><i style={{ width: `${pct}%` }} /></div>
      <span className="pl-field-hint">{pct}% <T>{"used"}</T></span>
    </div>
  );
}

/** USD value of one unit of each quote currency, from the shared live feed (for cross pairs). */
function useQuoteRates() {
  const [rates, setRates] = useState<Record<string, number>>({ USD: 1 });
  useEffect(() => {
    let alive = true;
    fetch("/api/market/live?feed=5m")
      .then((r) => (r.ok ? r.json() : null))
      .then((d: { pairs?: Record<string, number[]> } | null) => {
        if (!alive || !d?.pairs) return;
        const last = (p: string) => [...(d.pairs![p] ?? [])].reverse().find((x) => Number.isFinite(x) && x > 0);
        const out: Record<string, number> = { USD: 1 };
        for (const c of ["EUR", "GBP", "AUD", "NZD"]) { const v = last(`${c}USD`); if (v) out[c] = v; }
        for (const c of ["JPY", "CAD", "CHF"]) { const v = last(`USD${c}`); if (v) out[c] = 1 / v; }
        setRates(out);
      })
      .catch(() => {});
    return () => { alive = false; };
  }, []);
  return rates;
}

/** How much room is left under the prop firm rules, and a lot size calculator for the next trade. */
export function PropGuardPanel({ guard, dailyLimit, maxDrawdown, riskPercent }: { guard: Guard; dailyLimit: number | null; maxDrawdown: number | null; riskPercent: number | null }) {
  const t = useT();
  const rates = useQuoteRates();
  const [symbol, setSymbol] = useState("EURUSD");
  const [entry, setEntry] = useState("");
  const [stop, setStop] = useState("");
  const [risk, setRisk] = useState(guard.riskBudget != null ? String(Math.round(guard.riskBudget)) : "");
  const ins = instrument(symbol);
  const calc = lotsFor(symbol, Number(risk), Number(entry), Number(stop), ins.quote ? rates[ins.quote] : undefined);
  if (guard.level === "none") return null;
  return (
    <div className={`pl-guard is-${guard.level}`}>
      <div className="pl-guard-head">
        <span className="pl-guard-pill">{t(LEVEL[guard.level])}</span>
        <p>{t(guard.message)}</p>
      </div>
      {guard.dailyRoom != null && dailyLimit && <Bar label="Daily loss room" used={guard.dailyUsed ?? 0} room={guard.dailyRoom} />}
      {guard.totalRoom != null && maxDrawdown && <Bar label="Max drawdown room" used={guard.totalUsed ?? 0} room={guard.totalRoom} />}
      <dl className="pl-kv">
        <div><dt><T>{"P/L today"}</T></dt><dd className={guard.pnlToday < 0 ? "pl-down" : guard.pnlToday > 0 ? "pl-up" : ""}>{usd(guard.pnlToday)}</dd></div>
        {guard.floor != null && <div><dt><T>{"Stay above"}</T></dt><dd>{usd(guard.floor)}</dd></div>}
        {guard.openTrades > 0 && <div><dt><T>{"Open risk"}</T></dt><dd>{usd(guard.openRisk)} · {guard.openTrades} <T>{"open"}</T></dd></div>}
        {guard.riskBudget != null && (
          <div><dt><T>{"Next trade: risk at most"}</T></dt><dd><b>{usd(guard.riskBudget)}</b>{riskPercent ? ` (${riskPercent}%)` : ""}</dd></div>
        )}
      </dl>
      {guard.level !== "breached" && (
        <details className="pl-guard-calc">
          <summary><T>{"Lot size calculator"}</T></summary>
          <div className="pl-guard-calc-grid">
            <label className="pl-field"><span className="pl-field-label"><T>{"Symbol"}</T></span>
              <input className="pl-input" value={symbol} onChange={(e) => setSymbol(e.target.value.toUpperCase())} list="guard-symbols" />
            </label>
            <label className="pl-field"><span className="pl-field-label"><T>{"Risk ($)"}</T></span>
              <input className="pl-input" inputMode="decimal" value={risk} onChange={(e) => setRisk(e.target.value)} />
            </label>
            <label className="pl-field"><span className="pl-field-label"><T>{"Entry"}</T></span>
              <input className="pl-input" inputMode="decimal" value={entry} onChange={(e) => setEntry(e.target.value)} placeholder="1.08500" />
            </label>
            <label className="pl-field"><span className="pl-field-label"><T>{"Stop loss"}</T></span>
              <input className="pl-input" inputMode="decimal" value={stop} onChange={(e) => setStop(e.target.value)} placeholder="1.08300" />
            </label>
          </div>
          <datalist id="guard-symbols">{SYMBOL_SUGGESTIONS.map((s) => <option key={s} value={s} />)}</datalist>
          <div className="pl-guard-lots">
            {calc ? (
              <>
                <b>{calc.lots.toFixed(2)} <T>{"lots"}</T></b>
                <span>{calc.stopPips} <T>{"pips"}</T> · ${calc.perLotPip.toFixed(2)} <T>{"per pip per lot"}</T></span>
                {guard.room != null && Number(risk) > guard.room && <em className="pl-down"><T>{"This risk is more than the room left."}</T></em>}
              </>
            ) : (
              <span className="pl-field-hint">{ins.contract == null ? t("Contract size unknown for this symbol.") : t("Enter the risk, entry and stop loss.")}</span>
            )}
          </div>
        </details>
      )}
    </div>
  );
}
