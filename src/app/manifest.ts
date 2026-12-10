import type { MetadataRoute } from "next";

/** Lets PipLedger be added to the home screen as an app (needed for notifications on iPhone and iPad). */
export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "PipLedger",
    short_name: "PipLedger",
    description: "Forex trading journal: track trades, build discipline, grow your edge.",
    start_url: "/",
    display: "standalone",
    background_color: "#060709",
    theme_color: "#060709",
    icons: [
      { src: "/icon-192.png", sizes: "192x192", type: "image/png" },
      { src: "/icon-512.png", sizes: "512x512", type: "image/png" },
      { src: "/icon-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
    ],
  };
}
