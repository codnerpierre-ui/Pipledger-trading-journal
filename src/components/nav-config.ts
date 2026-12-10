export const NAV_LINKS = [
  { href: "/", label: "Dashboard" },
  { href: "/trades", label: "Trades" },
  { href: "/stats", label: "Stats" },
  { href: "/news", label: "News" },
  { href: "/calendar", label: "Calendar" },
  { href: "/markets", label: "Markets", premium: true, also: ["/seasonality", "/sentiment", "/fedwatch", "/macro", "/performance"] },
  { href: "/backtest", label: "Backtest", premium: true },
  { href: "/accounts", label: "Accounts" },
] as const;
