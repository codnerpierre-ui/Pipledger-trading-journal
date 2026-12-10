"use client";

import type { AccountLens, AccountMoves } from "@/lib/dashboard";
import { Sparkline } from "./charts";
import { Bar, Card, Empty, money, pct, plural, signed, tone } from "./ui";
import { T, useT } from "../prefs";

const HUES = [152, 199, 262, 330, 28, 48, 174, 0];
function hue(name: string) {
  let h = 0;
  for (const ch of name) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return HUES[h % HUES.length];
}

export function Avatar({ name, size = 30 }: { name: string; size?: number }) {
  const hh = hue(name);
  return (
    <span className="pl-avatar" style={{ width: size, height: size, background: `linear-gradient(135deg, hsl(${hh} 70% 45%), hsl(${hh} 70% 25%))`, boxShadow: `0 0 18px hsl(${hh} 80% 40% / 0.35)` }}>
      {name.replace(/[^A-Za-z0-9]/g, "").slice(0, 2).toUpperCase() || "?"}
    </span>
  );
}

const goalText = (l: AccountLens) =>
  l.targetProgress != null
    ? l.targetProgress >= 1
      ? "Target hit"
      : `${Math.max(0, Math.round(l.targetProgress * 100))}% to goal`
    : l.trades
      ? plural(l.trades, "trade")
      : "No trades";

export function AccountLensCard({ lenses, selected, onSelect }: { lenses: AccountLens[]; selected: string | null; onSelect: (name: string) => void }) {
  const __t = useT();
  return (
    <Card title={__t("Account lens")} info={__t("Every account you trade. Set targets and drawdown limits on the Accounts page.")}>
      {lenses.length === 0 ? (
        <Empty><T>{"No accounts yet."}</T></Empty>
      ) : (
        <ul className="pl-lens">
          {lenses.map((l) => (
            <li key={l.name}>
              <button type="button" className={selected === l.name ? "is-on" : ""} onClick={() => onSelect(l.name)}>
                <Avatar name={l.name} />
                <span className="pl-lens-body">
                  <span className="pl-lens-name">{l.name}</span>
                  <span className="pl-lens-kind">{l.kind}</span>
                </span>
                <span className="pl-lens-right">
                  <b className={tone(l.net)}>{signed(l.net)}</b>
                  <em className={l.targetProgress != null && l.targetProgress >= 1 ? "pl-up" : ""}><T>{goalText(l)}</T></em>
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}

export function SelectedLensCard({ lens }: { lens: AccountLens | null }) {
  const __t = useT();
  if (!lens) return <Card title={__t("Selected lens")}><Empty><T>{"Pick an account."}</T></Empty></Card>;
  const progress = lens.targetProgress;
  return (
    <Card title={__t("Selected lens")} glow={lens.net >= 0 ? "up" : "down"}>
      <div className="pl-sel-head">
        <Avatar name={lens.name} size={40} />
        <div>
          <span className="pl-sel-label"><T>{"CURRENT LENS"}</T></span>
          <b>{lens.name}</b>
          <em>{lens.kind} · <T>{plural(lens.trades, "trade")}</T> · {pct(lens.winRate)} <T>{"win"}</T></em>
        </div>
        <div className="pl-sel-balance">
          <span>{lens.startingBalance ? <T>{"CURRENT BALANCE"}</T> : <T>{"NET P&L"}</T>}</span>
          <b>{lens.startingBalance ? money(lens.balance) : signed(lens.net)}</b>
          <em className={tone(lens.net)}><T>{"Trading P/L"}</T>{" "}{signed(lens.net)}</em>
        </div>
      </div>
      <div className="pl-sel-spark">
        <Sparkline values={lens.equity} width={520} height={56} fluid />
      </div>
      {progress != null && (
        <div className="pl-sel-progress">
          <div><span>{pct(Math.max(0, progress))} <T>{"to goal"}</T></span><span><T>{"Target"}</T>{" "}{money(lens.profitTarget)}</span></div>
          <Bar value={progress} height={6} />
        </div>
      )}
      <div className="pl-mini-grid">
        <div><span><T>{"STARTING"}</T></span><b>{money(lens.startingBalance)}</b></div>
        <div><span><T>{"TRADING P/L"}</T></span><b className={tone(lens.net)}>{signed(lens.net)}</b></div>
        <div><span><T>{"DRAWDOWN"}</T></span><b className={lens.maxDrawdown ? "pl-down" : ""}>{lens.maxDrawdown ? `-${money(lens.maxDrawdown)}` : "$0"}</b></div>
        <div>
          <span><T>{"DD USED"}</T></span>
          <b className={(lens.drawdownUsed ?? 0) >= 0.7 ? "pl-down" : ""}>{lens.drawdownUsed == null ? "–" : pct(lens.drawdownUsed)}</b>
        </div>
      </div>
    </Card>
  );
}

export function AccountMovesCard({ moves }: { moves: AccountMoves }) {
  const __t = useT();
  const row = (label: string, l: AccountLens | null, value: string, cls: string) => (
    <li>
      {l ? <Avatar name={l.name} size={26} /> : <span className="pl-avatar pl-avatar-empty" />}
      <span className="pl-moves-body">
        <em>{<T>{label}</T>}</em>
        <b>{l?.name ?? "–"}</b>
      </span>
      <span className={`pl-pill ${cls}`}>{value}</span>
    </li>
  );
  return (
    <Card title={__t("Account moves")} info={__t("Where to focus across your accounts.")}>
      <ul className="pl-moves">
        {row("Best performer", moves.best, moves.best ? signed(moves.best.net) : "–", tone(moves.best?.net))}
        {row("Closest target", moves.closestTarget, moves.closestTarget?.targetProgress != null ? pct(moves.closestTarget.targetProgress) : "–", "pl-up")}
        {row("Needs attention", moves.needsAttention, moves.needsAttention ? (moves.needsAttention.drawdownUsed != null ? `${pct(moves.needsAttention.drawdownUsed)} DD` : signed(moves.needsAttention.net)) : "OK", moves.needsAttention ? "pl-down" : "pl-up")}
      </ul>
      <div className="pl-next-move">
        <span><T>{"NEXT MOVE"}</T></span>
        <p>{<T>{moves.nextMove}</T>}</p>
      </div>
    </Card>
  );
}
