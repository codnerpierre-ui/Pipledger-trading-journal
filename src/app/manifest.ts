import type { MetadataRoute } from "next";

/**
 * Lets PipLedger be installed on a phone, tablet or computer as an app: its own icon,
 * full screen without the browser bar, shortcuts on a long press of the icon, and
 * notifications on iPhone and iPad.
 */
export default function manifest(): MetadataRoute.Manifest {
  return {
    id: "/",
    name: "PipLedger · Forex trading journal",
    short_name: "PipLedger",
    description: "Forex trading journal: track trades, backtest, read the macro picture and grow your edge.",
    start_url: "/?source=app",
    scope: "/",
    display: "standalone",
    orientation: "any",
    background_color: "#060709",
    theme_color: "#060709",
    categories: ["finance", "productivity"],
    icons: [
      { src: "/icon-192.png", sizes: "192x192", type: "image/png" },
      { src: "/icon-512.png", sizes: "512x512", type: "image/png" },
      { src: "/icon-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
    ],
    shortcuts: [
      { name: "Log a trade", short_name: "Log trade", url: "/trades/new", icons: [{ src: "/icon-192.png", sizes: "192x192" }] },
      { name: "Live chart", short_name: "Chart", url: "/chart", icons: [{ src: "/icon-192.png", sizes: "192x192" }] },
      { name: "Backtest", short_name: "Backtest", url: "/backtest", icons: [{ src: "/icon-192.png", sizes: "192x192" }] },
      { name: "Macro", short_name: "Macro", url: "/macro", icons: [{ src: "/icon-192.png", sizes: "192x192" }] },
    ],
  };
}
