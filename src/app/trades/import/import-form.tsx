"use client";

import Link from "next/link";
import { useMemo, useRef, useState } from "react";
import { T, useT } from "@/components/prefs";
import { decodeStatement, parseStatement, type ParsedStatement, type ServerZone } from "@/lib/statement-import";

const ZONES: { value: string; label: string }[] = [
  { value: "ny", label: "UTC+2 / UTC+3 in summer (most brokers)" },
  ...Array.from({ length: 27 }, (_, i) => i - 12).map((h) => ({ value: String(h * 60), label: `UTC${h >= 0 ? "+" : "−"}${Math.abs(h)}` })),
];
const CHUNK = 1000;
const money = (v: number) => `${v > 0 ? "+" : v < 0 ? "−" : ""}${Math.abs(v).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const tone = (v: number) => (v > 0 ? "pl-up" : v < 0 ? "pl-down" : "");

type Result = { created: number; skipped: number; rejected: number };

export function ImportForm({ accounts }: { accounts: string[] }) {
  const tr = useT();
  const [file, setFile] = useState<{ name: string; text: string } | null>(null);
  const [zone, setZone] = useState("ny");
  const [account, setAccount] = useState("");
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<Result | null>(null);
  const [drag, setDrag] = useState(false);
  const input = useRef<HTMLInputElement | null>(null);

  const parsed: ParsedStatement | null = useMemo(() => {
    if (!file) return null;
    try {
      return parseStatement(file.text, (zone === "ny" ? "ny" : Number(zone)) as ServerZone);
    } catch {
      return null;
    }
  }, [file, zone]);

  const read = async (f: File | undefined) => {
    if (!f) return;
    setResult(null);
    setError(null);
    if (f.size > 25 * 1024 * 1024) { setError(tr("That file is too big. Statements are usually under 5 MB.")); return; }
    const text = decodeStatement(new Uint8Array(await f.arrayBuffer()));
    setFile({ name: f.name, text });
  };

  const trades = parsed?.trades ?? [];
  const net = trades.reduce((a, t) => a + t.profit + t.costs, 0);
  const wins = trades.filter((t) => t.profit + t.costs > 0).length;
  const unsupported = Object.entries(parsed?.unsupported ?? {});

  const submit = async () => {
    if (!parsed || trades.length === 0) return;
    setBusy(true);
    setError(null);
    setProgress(0);
    const total: Result = { created: 0, skipped: 0, rejected: 0 };
    try {
      for (let i = 0; i < trades.length; i += CHUNK) {
        const r = await fetch("/api/trades/import", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ trades: trades.slice(i, i + CHUNK), login: parsed.login, account }),
        });
        const json = await r.json().catch(() => ({}));
        if (!r.ok) throw new Error(json.error ?? "Something went wrong. Try again.");
        total.created += json.created;
        total.skipped += json.skipped;
        total.rejected += json.rejected;
        setProgress(Math.min(trades.length, i + CHUNK));
      }
      setResult(total);
      setFile(null);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="pl-imp">
      <section className="pl-card">
        <div className="pl-card-head"><div className="pl-card-title"><T>{"1. Export your history"}</T></div></div>
        <div className="pl-imp-how">
          <div>
            <b>MetaTrader 4</b>
            <ol>
              <li><T>{"Open the Account History tab in the Terminal window."}</T></li>
              <li><T>{"Right-click → All History."}</T></li>
              <li><T>{"Right-click → Save as Detailed Report (.htm)."}</T></li>
            </ol>
          </div>
          <div>
            <b>MetaTrader 5</b>
            <ol>
              <li><T>{"Open the History tab in the Toolbox and pick Positions."}</T></li>
              <li><T>{"Right-click → choose the period (All History)."}</T></li>
              <li><T>{"Right-click → Report → HTML."}</T></li>
            </ol>
          </div>
          <div>
            <b>FTMO</b>
            <ol>
              <li><T>{"Client Area → Accounts Overview → MetriX on the account."}</T></li>
              <li><T>{"Scroll to Trading Journal → Export → CSV."}</T></li>
              <li><T>{"Upload the CSV here. Works from a phone browser."}</T></li>
            </ol>
          </div>
          <div>
            <b><T>{"On a phone or tablet?"}</T></b>
            <p><T>{"The MT4/MT5 mobile apps can't export. Use the statement your broker emails you (HTML), download one from your broker's client area, or export once from a computer. CSV files with the same columns work too."}</T></p>
          </div>
        </div>
      </section>

      <section className="pl-card">
        <div className="pl-card-head"><div className="pl-card-title"><T>{"2. Upload the statement"}</T></div></div>
        <div
          className={`pl-imp-drop ${drag ? "is-over" : ""} ${file ? "has-file" : ""}`}
          onDragOver={(e) => { e.preventDefault(); setDrag(true); }}
          onDragLeave={() => setDrag(false)}
          onDrop={(e) => { e.preventDefault(); setDrag(false); read(e.dataTransfer.files?.[0]); }}
          onClick={() => input.current?.click()}
          role="button"
          tabIndex={0}
          onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); input.current?.click(); } }}
        >
          <svg viewBox="0 0 24 24" width="30" height="30" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden><path d="M12 16V4M7 9l5-5 5 5" /><path d="M4 16v3a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-3" /></svg>
          {file ? <b>{file.name}</b> : <b><T>{"Tap to choose a file"}</T></b>}
          <span><T>{".htm, .html or .csv · MT4 Detailed Report, MT5 Report or broker statement"}</T></span>
          <input ref={input} type="file" accept=".htm,.html,.csv,.txt,text/html,text/csv" hidden onChange={(e) => { read(e.target.files?.[0]); e.target.value = ""; }} />
        </div>

        <div className="pl-form-grid pl-imp-opts">
          <label className="pl-field">
            <span className="pl-field-label"><T>{"Broker server time"}</T></span>
            <select className="pl-input" value={zone} onChange={(e) => setZone(e.target.value)}>
              {ZONES.map((z) => <option key={z.value} value={z.value}>{tr(z.label)}</option>)}
            </select>
            <span className="pl-field-hint"><T>{"MetaTrader shows times in the broker's server clock. We convert them so sessions and days line up."}</T></span>
          </label>
          <label className="pl-field">
            <span className="pl-field-label"><T>{"Add to account"}</T></span>
            <select className="pl-input" value={account} onChange={(e) => setAccount(e.target.value)}>
              <option value="">{tr("No account")}</option>
              {accounts.map((a) => <option key={a} value={a}>{a}</option>)}
            </select>
            <span className="pl-field-hint">{accounts.length ? <T>{"Imported trades are tagged with this account."}</T> : <><T>{"Set up an account first to track a prop challenge."}</T> <Link href="/accounts" className="pl-link"><T>{"Accounts"}</T></Link></>}</span>
          </label>
        </div>

        {error && <p className="pl-form-error" role="alert"><T>{error}</T></p>}
        {result && (
          <div className="pl-imp-done" role="status">
            {result.created > 0 || result.skipped === 0
              ? <b>✓ {tr(`${result.created} trades imported`)}</b>
              : <b>✓ {tr("Nothing new to import")}</b>}
            {result.skipped > 0 && <span>{tr(`${result.skipped} were already in your journal`)}</span>}
            {result.rejected > 0 && <span>{tr(`${result.rejected} couldn't be read`)}</span>}
            <Link href="/trades" className="pl-btn pl-btn-primary"><T>{"See your trades"}</T></Link>
          </div>
        )}
      </section>

      {file && parsed && (
        <section className="pl-card">
          <div className="pl-card-head">
            <div className="pl-card-title"><T>{"3. Check and import"}</T></div>
            <span className="pl-imp-meta">{parsed.platform}{parsed.login ? ` · #${parsed.login}` : ""}{parsed.currency ? ` · ${parsed.currency}` : ""}</span>
          </div>
          {trades.length === 0 ? (
            <p className="pl-imp-empty"><T>{"No closed trades found in this file. Make sure it's an MT4 Detailed Report, an MT5 Report (HTML) or a CSV with Time, Type, Volume, Symbol, Price and Profit columns."}</T></p>
          ) : (
            <>
              <div className="pl-imp-kpis">
                <span><em><T>{"Trades"}</T></em><b>{trades.length}</b></span>
                <span><em><T>{"Win rate"}</T></em><b>{Math.round((wins / trades.length) * 100)}%</b></span>
                <span><em><T>{"Net P/L"}</T></em><b className={tone(net)}>{money(net)}{parsed.currency ? ` ${parsed.currency}` : ""}</b></span>
                <span><em><T>{"From"}</T></em><b>{trades[0].openedAt.slice(0, 10)}</b></span>
                <span><em><T>{"To"}</T></em><b>{trades[trades.length - 1].closedAt.slice(0, 10)}</b></span>
              </div>
              {parsed.currency && parsed.currency !== "USD" && <p className="pl-imp-warn"><T>{`This account is in ${parsed.currency}. P/L is imported as shown on the statement; the journal labels it in $.`}</T></p>}
              {unsupported.length > 0 && (
                <p className="pl-imp-warn"><T>{"Skipped (the journal tracks forex and metals only):"}</T> {unsupported.map(([s, n]) => `${s} ×${n}`).join(", ")}</p>
              )}
              <div className="pl-imp-table-wrap">
                <table className="pl-imp-table">
                  <thead><tr><th><T>{"Closed"}</T></th><th><T>{"Pair"}</T></th><th><T>{"Side"}</T></th><th><T>{"Lots"}</T></th><th><T>{"Entry"}</T></th><th><T>{"Exit"}</T></th><th><T>{"P/L"}</T></th></tr></thead>
                  <tbody>
                    {[...trades].reverse().slice(0, 8).map((t) => (
                      <tr key={t.ticket}>
                        <td>{t.closedAt.slice(0, 16).replace("T", " ")}</td>
                        <td><b>{t.pair}</b></td>
                        <td><span className={`pl-imp-side is-${t.direction.toLowerCase()}`}>{t.direction === "LONG" ? tr("Buy") : tr("Sell")}</span></td>
                        <td>{t.lotSize}</td>
                        <td>{t.entryPrice}</td>
                        <td>{t.exitPrice}</td>
                        <td className={tone(t.profit + t.costs)}>{money(t.profit + t.costs)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              {trades.length > 8 && <p className="pl-imp-more">{tr(`…and ${trades.length - 8} more`)}</p>}
              <button type="button" className="pl-btn pl-btn-primary pl-btn-lg pl-btn-block" disabled={busy} onClick={submit}>
                {busy ? `${tr("Importing…")} ${progress}/${trades.length}` : tr(`Import ${trades.length} trades`)}
              </button>
              <p className="pl-imp-note"><T>{"Already imported trades are skipped, so you can upload a newer statement any time."}</T></p>
            </>
          )}
        </section>
      )}
    </div>
  );
}
