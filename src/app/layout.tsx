import type { Metadata, Viewport } from "next";
import type { ReactNode } from "react";
import { Cinzel, Cormorant_Garamond, Great_Vibes } from "next/font/google";
import "./globals.css";

const cinzel = Cinzel({ subsets: ["latin"], variable: "--font-cinzel", display: "swap" });
const cormorant = Cormorant_Garamond({
  subsets: ["latin"],
  weight: ["500", "600", "700"],
  style: ["normal", "italic"],
  variable: "--font-cormorant",
  display: "swap",
});
const vibes = Great_Vibes({ subsets: ["latin"], weight: "400", variable: "--font-vibes", display: "swap" });

export const metadata: Metadata = {
  title: "GET TOGETHER 2026 – Share Your Memories | Lokal ng Maliwalo",
  description:
    "99 Years of Legacy: The Prelude to a Century. Upload your favorite photos and videos from the Year-End Get Together of Lokal ng Maliwalo.",
  robots: { index: false, follow: false },
};

export const viewport: Viewport = {
  themeColor: "#061936",
  width: "device-width",
  initialScale: 1,
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en" className={`${cinzel.variable} ${cormorant.variable} ${vibes.variable}`}>
      <body>{children}</body>
    </html>
  );
}
