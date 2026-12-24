import type { Metadata, Viewport } from "next";
import { Geist, Geist_Mono } from "next/font/google";
import { Nav } from "@/components/nav";
import { SiteFooter } from "@/components/site-footer";
import { PREFS_SCRIPT } from "@/components/prefs";
import { InstallBanner } from "@/components/install-app";
import { NativePopups } from "@/components/native-popups";
import "./globals.css";

const geistSans = Geist({
  variable: "--font-geist-sans",
  subsets: ["latin"],
});

const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
});

export const metadata: Metadata = {
  title: "PipLedger",
  description: "Forex trading journal: track trades, build discipline, grow your edge.",
  appleWebApp: { capable: true, title: "PipLedger", statusBarStyle: "black-translucent" },
  icons: { apple: "/apple-touch-icon.png" },
  applicationName: "PipLedger",
};

export const viewport: Viewport = { themeColor: "#060709", viewportFit: "cover" };

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    // The saved theme and language are applied by the inline script before paint, so <html> can differ from the server render.
    <html
      lang="en"
      className={`dark ${geistSans.variable} ${geistMono.variable} h-full antialiased`}
      suppressHydrationWarning
    >
      <head>
        <script dangerouslySetInnerHTML={{ __html: PREFS_SCRIPT }} />
      </head>
      <body className="min-h-full flex flex-col">
        <Nav />
        {children}
        <SiteFooter />
        <InstallBanner />
        <NativePopups />
      </body>
    </html>
  );
}
