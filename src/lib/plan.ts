import { grantActive, type Grant } from "./grants";
/** Plans and what Premium unlocks. Pure, so pages and tests share it. */

export const FREE_ACCOUNT_LIMIT = 1;

export const PREMIUM_FEATURES = [
  "Pre-trade check: a green, yellow or red light from your record, the news and the market before you enter",
  "Prop rules guardian: daily loss and max drawdown room, risk per trade, lot size calculator and alerts",
  "News alerts for open trades: a push before high impact releases on your open symbols",
  "Edge proof: strategy grades, setup distribution and edge score",
  "Consistency map, streaks, hour-by-day heatmap and commission tracker",
  "Tilt meter, revenge trades and time between trades",
  "Trading pulse, behavioral metrics and trade quality",
  "Account lens for every prop and personal account",
  "Currency strength, currency index and correlation tools",
  "CME FedWatch: Fed rate cut / hold / hike probabilities",
  "Seasonality since 1999: seasonal charts, pattern hit rates and monthly returns",
  "Retail sentiment: where the crowd is long or short, with contrarian reads",
  "Performance compare: forex, indices, yields, commodities and crypto on one chart",
  "Backtesting replay: trade past candles bar by bar and track the results",
] as const;

export const FREE_FEATURES = [
  "Unlimited trade log with P&L in pips and dollars",
  "Performance dashboard: P/L chart, calendar, sessions and days",
  "Stats, discipline tagging and pre-trade checklist",
  "Forex Factory–style economic calendar",
  "Live forex news, central bank releases and bank research",
  `${FREE_ACCOUNT_LIMIT} trading account`,
] as const;

interface PlanUser {
  email: string;
  plan: string;
  subscriptionStatus: string | null;
  /** Premium given by the owner, if any (see grants.ts). */
  grant?: Grant | null;
}

/** Comma-separated emails in ADMIN_EMAILS get Premium without paying (the owner). */
export function isAdmin(email: string, adminEmails = process.env.ADMIN_EMAILS ?? ""): boolean {
  return adminEmails
    .split(",")
    .map((e) => e.trim().toLowerCase())
    .filter(Boolean)
    .includes(email.toLowerCase());
}

// past_due keeps access while Stripe retries a failed payment.
const ACTIVE = new Set(["active", "trialing", "past_due"]);

export function isPremium(user: PlanUser, adminEmails?: string): boolean {
  if (isAdmin(user.email, adminEmails)) return true;
  if (grantActive(user.grant)) return true;
  return user.plan === "premium" && ACTIVE.has(user.subscriptionStatus ?? "");
}

/** Plan to store for a Stripe subscription status. */
export function planForStatus(status: string | null | undefined): "premium" | "free" {
  return ACTIVE.has(status ?? "") ? "premium" : "free";
}

/**
 * May this person start a subscription? Not when they already pay, have a gift or are the owner;
 * yes on the free trial (it counts as Premium, but it's exactly when we want them to subscribe).
 */
export function canSubscribe(user: PlanUser, adminEmails?: string): boolean {
  if (isAdmin(user.email, adminEmails)) return false;
  if (user.plan === "premium" && ACTIVE.has(user.subscriptionStatus ?? "")) return false;
  if (grantActive(user.grant) && user.grant?.kind !== "trial") return false;
  return true;
}
