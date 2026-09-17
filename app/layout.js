import { Fraunces, DM_Sans } from "next/font/google";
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
  title: "Team Wordle — Live Leaderboard",
  description:
    "A Wordle-style team challenge with a live Supabase leaderboard. Built for Vercel.",
};

export default function RootLayout({ children }) {
  return (
    <html lang="en" className={`${display.variable} ${sans.variable} h-full antialiased`}>
      <body className="min-h-full flex flex-col bg-cream text-ink font-sans">
        {children}
      </body>
    </html>
  );
}
