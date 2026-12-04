import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "Volatility Observatory · Hyperliquid Market Research",
  description:
    "Historical market volatility analytics with explicit coverage and gap handling.",
};

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html lang="en" suppressHydrationWarning>
      <body>{children}</body>
    </html>
  );
}
