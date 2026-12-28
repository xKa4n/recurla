import type { Metadata } from "next";
import { Inter, JetBrains_Mono } from "next/font/google";
import "./globals.css";
import { Providers } from "@/components/providers";

const inter = Inter({ subsets: ["latin"], variable: "--font-inter", display: "swap" });
const jetbrains = JetBrains_Mono({ subsets: ["latin"], variable: "--font-jetbrains", display: "swap" });

const appUrl = process.env.NEXT_PUBLIC_APP_URL || "http://localhost:3000";

export const metadata: Metadata = {
  metadataBase: new URL(appUrl),
  title: {
    default: "Recurla — Crypto subscriptions on Solana, with a single link",
    template: "%s · Recurla",
  },
  description:
    "Accept recurring USDC/USDT subscriptions on Solana with one checkout link. Non-custodial, automated billing, webhooks and a subscriber portal. 0.99% per successful charge, no monthly fees.",
  openGraph: {
    title: "Recurla — Crypto subscriptions on Solana",
    description: "One link. Recurring USDC/USDT payments on Solana. 0.99% per successful charge.",
    url: appUrl,
    siteName: "Recurla",
    type: "website",
  },
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className={`${inter.variable} ${jetbrains.variable}`}>
      <body className="min-h-screen antialiased">
        <Providers>{children}</Providers>
      </body>
    </html>
  );
}
