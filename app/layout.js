import { Fraunces, DM_Sans } from "next/font/google";
import Link from "next/link";
import "./globals.css";

/**
 * Layout wraps every page.
 * We load two Google fonts:
 * - Fraunces → display / brand (the "Team Wordle" title)
 * - DM Sans  → readable UI text
 */

const display = Fraunces({
  variable: "--font-display",
  subsets: ["latin"],
});

const sans = DM_Sans({
  variable: "--font-sans",
  subsets: ["latin"],
});

export const metadata = {
  title: "Team Games Arena — Live Rooms",
  description:
    "Live multiplayer rooms for Wordle, Bingo, Codenames, and Coup.",
};

export default function RootLayout({ children }) {
  return (
    <html lang="en" className={`${display.variable} ${sans.variable} h-full antialiased`}>
      <body className="min-h-full flex flex-col bg-cream text-ink font-sans">
        <nav
          aria-label="Main navigation"
          className="relative z-30 flex h-11 shrink-0 items-center border-b border-ink/10 bg-cream/90 px-4"
        >
          <Link
            href="/"
            className="rounded-lg border border-ink/15 bg-white/80 px-3 py-1 text-sm font-semibold text-ink hover:border-accent hover:text-accent"
          >
            Home
          </Link>
        </nav>
        {children}
      </body>
    </html>
  );
}
