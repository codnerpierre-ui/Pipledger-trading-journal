"use client";

import Link from "next/link";
import { useActionState, useEffect, useState } from "react";
import { PreTradeChecklist } from "@/components/pre-trade-checklist";
import type { ChecklistAnswers } from "@/lib/checklist";
import { CHECKLIST_RECORDED } from "@/lib/discipline-form";
import { ScreenshotField, shotUrl, type Shot } from "@/components/screenshot-field";
import { stageOf, type Caption } from "@/lib/screenshots";
import { useT, T } from "@/components/prefs";
import { EXIT_LABELS, EXIT_REASONS, type ExitReason } from "@/lib/exit-reason";
import type { TradeFormState } from "./actions";
import { SYMBOL_SUGGESTIONS, instrument, isSymbol, type Instrument } from "@/lib/instruments";

/** "1 lot = 1,000 barrels", "1 contract = $20 per point"… for the lot size hint. */
function lotHint(ins: Instrument): string {
  if (ins.contract == null) return "Lots or units as your broker counts them";
  if (ins.kind === "future") return `1 contract = $${ins.contract} per point`;
  if (ins.kind === "index") return `1 lot = ${ins.unit.replace(" per point", "")}${ins.contract} per point`;
  return `1 lot = ${ins.contract.toLocaleString("en-US")} ${ins.unit}`;
}

export interface TradeFormValues {
  pair: string;
  direction: "LONG" | "SHORT";
  entryPrice: string;
  exitPrice: string;
  /** "TP", "SL", "BE", "MANUAL", or "" while open / not chosen. */
  exitReason: ExitReason | "";
  stopLoss: string;
  takeProfit: string;
  lotSize: string;
  openedAt: string | null; // ISO
  closedAt: string | null; // ISO
  fees: string;
  pnl: string;
  setup: string;
  tags: string;
  notes: string;
  account: string;
  /** Saved checklist answers; null when this trade has none. */
  checklist: ChecklistAnswers | null;
  /** Screenshots already saved on this trade, in order. */
  screenshots: { id: string; caption: Caption | null; stage: string | null; width: number | null; height: number | null }[];
}

export const emptyTrade: TradeFormValues = {
  pair: "", direction: "LONG", entryPrice: "", exitPrice: "", exitReason: "", stopLoss: "", takeProfit: "",
  lotSize: "", openedAt: null, closedAt: null, fees: "", pnl: "", setup: "", tags: "", notes: "", account: "",
  checklist: {}, screenshots: [],
};

type Action = (state: TradeFormState, formData: FormData) => Promise<TradeFormState>;

// <input type="datetime-local"> works in the browser's time zone; the server gets ISO (UTC).
function toLocalInput(iso: string | null): string {
  if (!iso) return "";
  const d = new Date(iso);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

function DateTimeField({ name, label, iso, error, defaultNow }: {
  name: string; label: string; iso: string | null; error?: string; defaultNow?: boolean;
}) {
  const [value, setValue] = useState("");
  // Set after mount so the server render (UTC) doesn't disagree with the browser's time zone.
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setValue(toLocalInput(iso ?? (defaultNow ? new Date().toISOString() : null)));
  }, [iso, defaultNow]);
  return (
    <Field label={label} error={error}>
      <input type="datetime-local" name={name} value={value} onChange={(e) => setValue(e.target.value)} className={inputCls(error)} />
    </Field>
  );
}

const inputCls = (error?: string) =>
  `w-full rounded-md border bg-white px-3 py-2 text-sm dark:bg-zinc-900 ${error ? "border-red-500" : "border-zinc-300 dark:border-zinc-700"}`;

const EXIT_STYLE: Record<ExitReason | "", string> = {
  "": "peer-checked:border-sky-500 peer-checked:bg-sky-50 peer-checked:text-sky-800 dark:peer-checked:bg-sky-950 dark:peer-checked:text-sky-300",
  TP: "peer-checked:border-emerald-500 peer-checked:bg-emerald-50 peer-checked:text-emerald-800 dark:peer-checked:bg-emerald-950 dark:peer-checked:text-emerald-300",
  SL: "peer-checked:border-red-500 peer-checked:bg-red-50 peer-checked:text-red-800 dark:peer-checked:bg-red-950 dark:peer-checked:text-red-300",
  BE: "peer-checked:border-amber-500 peer-checked:bg-amber-50 peer-checked:text-amber-800 dark:peer-checked:bg-amber-950 dark:peer-checked:text-amber-300",
  MANUAL: "peer-checked:border-violet-500 peer-checked:bg-violet-50 peer-checked:text-violet-800 dark:peer-checked:bg-violet-950 dark:peer-checked:text-violet-300",
};
const EXIT_ICON: Record<ExitReason | "", string> = { "": "●", TP: "✓", SL: "✕", BE: "=", MANUAL: "✋" };

/**
 * How the trade ended. Picking TP, SL or break-even fills the exit price from
 * the take profit, stop loss or entry when it's still empty.
 */
function ExitReasonField({ initial, error }: { initial: ExitReason | ""; error?: string }) {
  const t = useT();
  const [value, setValue] = useState<ExitReason | "">(initial);
  const pick = (v: ExitReason | "", el: HTMLInputElement) => {
    setValue(v);
    const form = el.form;
    if (!form) return;
    const field = (n: string) => form.elements.namedItem(n) as HTMLInputElement | null;
    const exit = field("exitPrice");
    const from = v === "TP" ? field("takeProfit") : v === "SL" ? field("stopLoss") : v === "BE" ? field("entryPrice") : null;
    // Only overwrite an exit price we filled in ourselves, never one the trader typed.
    const ours = !!exit && (!exit.value || exit.value === exit.dataset.autovalue);
    if (exit && from?.value && ours) {
      exit.value = from.value;
      exit.dataset.autovalue = from.value;
    } else if (exit && ours && (v === "" || v === "MANUAL")) {
      exit.value = "";
      delete exit.dataset.autovalue;
    }
  };
  const options: (ExitReason | "")[] = ["", ...EXIT_REASONS];
  return (
    <fieldset className="flex flex-col gap-2 text-sm">
      <legend className="mb-2 font-medium">{t("How did the trade close?")}</legend>
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-5">
        {options.map((o) => (
          <label key={o || "open"} className="cursor-pointer">
            <input type="radio" name="exitReason" value={o} checked={value === o} onChange={(ev) => pick(o, ev.currentTarget)} className="peer sr-only" />
            <span className={`flex h-full items-center gap-2 rounded-lg border border-zinc-300 px-3 py-2.5 font-medium text-zinc-600 transition dark:border-zinc-700 dark:text-zinc-300 peer-focus-visible:ring-2 peer-focus-visible:ring-sky-400 ${EXIT_STYLE[o]}`}>
              <span aria-hidden className="w-4 text-center">{EXIT_ICON[o]}</span>
              {o ? t(EXIT_LABELS[o]) : t("Still open")}
            </span>
          </label>
        ))}
      </div>
      {error ? <span className="text-xs text-red-600">{<T>{error}</T>}</span> : (
        <span className="text-xs text-zinc-500">{t("Pick TP, SL or break-even and the exit price is filled in for you. Left on “Still open” with an exit price, we work it out from the prices.")}</span>
      )}
    </fieldset>
  );
}

function Field({ label, hint, error, children }: { label: string; hint?: string; error?: string; children: React.ReactNode }) {
  const t = useT();
  return (
    <label className="flex flex-col gap-1 text-sm">
      <span className="font-medium">{t(label)}</span>
      {children}
      {error ? <span className="text-xs text-red-600">{<T>{error}</T>}</span> : hint ? <span className="text-xs text-zinc-500">{<T>{hint}</T>}</span> : null}
    </label>
  );
}

// After a validation error, rebuild checklist answers from the submitted "checklist.<id>" fields.
function checklistFromValues(values: Record<string, string>, saved: ChecklistAnswers | null): ChecklistAnswers | null {
  const ticked = Object.keys(values).filter((k) => k.startsWith("checklist."));
  if (!values[CHECKLIST_RECORDED] && ticked.length === 0) return saved;
  return Object.fromEntries(ticked.map((k) => [k.slice("checklist.".length), true]));
}

export function TradeForm({ action, initial: saved, submitLabel, accountOptions = [] }: {
  action: Action;
  initial: TradeFormValues;
  submitLabel: string;
  /** Known account names, suggested in the Account field. */
  accountOptions?: string[];
}) {
  const __t = useT();
  const [state, formAction, pending] = useActionState(action, {});
  const t = useT();
  // Kept outside the form element so uploads survive it re-rendering after a validation error.
  const [shots, setShots] = useState<Shot[]>(() =>
    saved.screenshots.map((s) => ({ key: s.id, id: s.id, caption: s.caption, stage: stageOf(s), src: shotUrl(s.id), status: "done", width: s.width, height: s.height })),
  );
  const uploading = shots.some((s) => s.status === "uploading");
  const shotRefs = JSON.stringify(shots.filter((s) => s.status === "done" && s.id).map((s) => ({ id: s.id, caption: s.caption, stage: s.stage })));
  const e = state.errors ?? {};
  // React resets the form after an action runs, so refill it with what was submitted.
  const initial: TradeFormValues = state.values
    ? { ...saved, ...state.values, openedAt: state.values.openedAt || null, closedAt: state.values.closedAt || null,
        checklist: checklistFromValues(state.values, saved.checklist) } as TradeFormValues
    : saved;

  // Convert datetime-local values to ISO in the browser before sending.
  function submit(fd: FormData) {
    for (const key of ["openedAt", "closedAt"]) {
      const v = fd.get(key);
      if (typeof v === "string" && v) fd.set(key, new Date(v).toISOString());
    }
    formAction(fd);
  }

  // What the symbol field holds, for the hints under it and under lot size.
  const [symbol, setSymbol] = useState(initial.pair);
  const ins = symbol.trim() ? instrument(symbol) : null;
  const symbolHint = !ins ? "Forex, gold, oil, indices, crypto, futures or any symbol"
    : ins.contract == null ? `${ins.symbol}: we don't know its contract size, so enter the P&L from your broker below`
    : `${ins.label}${ins.symbol !== symbol.trim().toUpperCase() ? ` (${ins.symbol})` : ""} · ${lotHint(ins)}`;

  const num = (name: Exclude<keyof TradeFormValues, "checklist" | "screenshots" | "exitReason">, label: string, opts: { hint?: string; step?: string } = {}) => (
    <Field label={label} hint={opts.hint} error={e[name]}>
      <input name={name} inputMode="decimal" type="number" step={opts.step ?? "any"} defaultValue={initial[name] ?? ""} className={inputCls(e[name])} />
    </Field>
  );

  return (
    <form key={state.attempt ?? 0} action={submit} className="flex flex-col gap-6">
      {state.message && <p className="rounded-md bg-red-50 px-3 py-2 text-sm text-red-700 dark:bg-red-950 dark:text-red-300">{<T>{state.message}</T>}</p>}

      {initial.checklist ? (
        <>
          <input type="hidden" name={CHECKLIST_RECORDED} value="1" />
          <PreTradeChecklist initial={initial.checklist} />
        </>
      ) : (
        <details className="rounded-lg border border-zinc-200 p-4 text-sm dark:border-zinc-800">
          <summary className="cursor-pointer text-zinc-600 dark:text-zinc-400"><T>{"No pre-trade checklist saved for this trade. Add one?"}</T></summary>
          <div className="mt-3"><PreTradeChecklist /></div>
        </details>
      )}

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
        <Field label={__t("Pair / symbol")} error={e.pair} hint={symbolHint}>
          <input name="pair" placeholder="EURUSD, XAUUSD, USOIL, NAS100, BTCUSD…" defaultValue={initial.pair} list="symbol-options" autoCapitalize="characters" autoComplete="off" onChange={(ev) => setSymbol(ev.target.value)} className={inputCls(e.pair)} />
          <datalist id="symbol-options">{SYMBOL_SUGGESTIONS.map((s) => <option key={s} value={s} />)}</datalist>
        </Field>
        <Field label={__t("Direction")} error={e.direction}>
          <select name="direction" defaultValue={initial.direction} className={inputCls(e.direction)}>
            <option value="LONG">{t("Long (buy)")}</option>
            <option value="SHORT">{t("Short (sell)")}</option>
          </select>
        </Field>
        {num("lotSize", "Lot size", { hint: ins ? lotHint(ins) : "1 = standard lot" })}
      </div>

      <div className="grid grid-cols-2 gap-4 sm:grid-cols-4">
        {num("entryPrice", "Entry")}
        {num("stopLoss", "Stop loss")}
        {num("takeProfit", "Take profit")}
        {num("exitPrice", "Exit", { hint: "Leave blank while open" })}
      </div>

      <ExitReasonField initial={initial.exitReason ?? ""} error={e.exitReason} />

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <DateTimeField name="openedAt" label={__t("Opened")} iso={initial.openedAt} error={e.openedAt} defaultNow />
        <DateTimeField name="closedAt" label={__t("Closed")} iso={initial.closedAt} error={e.closedAt} />
      </div>

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        {num("fees", "Fees ($)", { hint: "Commission and swap, as a positive cost" })}
        {num("pnl", "P&L override ($, before fees)", { hint: "Leave blank to calculate. Needed for crosses (EURGBP), non-USD indices (GER40) and symbols we don't know." })}
      </div>

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <Field label={__t("Setup")} error={e.setup}>
          <input name="setup" placeholder={__t("e.g. London breakout")} defaultValue={initial.setup} className={inputCls(e.setup)} />
        </Field>
        <Field label={__t("Tags")} hint={__t("Comma separated")} error={e.tags}>
          <input name="tags" placeholder={__t("news, a-plus")} defaultValue={initial.tags} className={inputCls(e.tags)} />
        </Field>
      </div>

      <Field label={__t("Account")} hint={__t("Optional. Prop challenge, funded or personal account this trade was on.")} error={e.account}>
        <input name="account" list="account-options" placeholder={__t("e.g. FTMO 100K")} defaultValue={initial.account ?? ""} className={inputCls(e.account)} />
        <datalist id="account-options">
          {accountOptions.map((a) => <option key={a} value={a} />)}
        </datalist>
      </Field>

      <Field label={__t("Notes")} error={e.notes}>
        <textarea name="notes" rows={4} defaultValue={initial.notes} className={inputCls(e.notes)} />
      </Field>

      <ScreenshotField shots={shots} setShots={setShots} />
      <input type="hidden" name="screenshots" value={shotRefs} />

      <div className="flex items-center gap-3">
        <button type="submit" disabled={pending || uploading} className="rounded-md bg-emerald-600 px-4 py-2 text-sm font-medium text-white hover:bg-emerald-700 disabled:opacity-50">
          {pending ? t("Saving…") : uploading ? <T>{"Uploading screenshots…"}</T> : t(submitLabel)}
        </button>
        <Link href="/trades" className="text-sm text-zinc-600 hover:underline dark:text-zinc-400">{t("Cancel")}</Link>
      </div>
    </form>
  );
}

/**
 * The new-trade form. ?pair=EURUSD&direction=SHORT&setup=Breakout (from the pre-trade
 * check) prefill it; read in the browser so the page stays fully static until then.
 */
export function NewTradeFormClient({ action, accountOptions }: { action: Action; accountOptions: string[] }) {
  const [initial, setInitial] = useState<TradeFormValues>(emptyTrade);
  const [key, setKey] = useState(0);
  useEffect(() => {
    const q = new URLSearchParams(window.location.search);
    const pair = (q.get("pair") ?? "").trim().toUpperCase().slice(0, 20);
    const setup = (q.get("setup") ?? "").slice(0, 80);
    if (!pair && !setup && !q.get("direction")) return;
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setInitial({ ...emptyTrade, pair: isSymbol(pair) ? pair : "", direction: q.get("direction") === "SHORT" ? "SHORT" : "LONG", setup });
    setKey((k) => k + 1);
  }, []);
  return <TradeForm key={key} action={action} initial={initial} submitLabel="Save trade" accountOptions={accountOptions} />;
}
