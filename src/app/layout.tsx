import type { Metadata, Viewport } from "next";
import { Barlow, Barlow_Condensed, Barlow_Semi_Condensed } from "next/font/google";
import "./globals.css";

const barlow = Barlow({ subsets: ["latin"], weight: ["400", "500", "600", "700"], variable: "--font-barlow" });
const semi = Barlow_Semi_Condensed({ subsets: ["latin"], weight: ["500", "600", "700"], variable: "--font-barlow-semi" });
const cond = Barlow_Condensed({ subsets: ["latin"], weight: ["500", "600", "700"], variable: "--font-barlow-cond" });

export const metadata: Metadata = {
  title: { default: "Digiinn360 CRM", template: "%s · Digiinn360 CRM" },
  description: "Internal CRM for Digiinn360.",
  robots: { index: false, follow: false },
};

export const viewport: Viewport = { themeColor: "#01411C", width: "device-width", initialScale: 1 };

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className={`${barlow.variable} ${semi.variable} ${cond.variable}`}>
      <body>{children}</body>
    </html>
  );
}
