import type { Metadata } from "next";
import { Inter } from "next/font/google";
import "./globals.css";

const inter = Inter({ subsets: ["latin"], variable: "--font-inter" });

export const metadata: Metadata = {
  title: "QAutoAI - AI QA Automation Platform",
  description:
    "Automate test generation, execution, visual regression, bug reporting, and QA analytics with AI.",
  openGraph: {
    title: "QAutoAI",
    description: "AI-powered QA automation for modern software teams.",
    images: ["/images/qautoai-hero.png"]
  }
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className="dark">
      <body className={`${inter.variable} font-sans antialiased`}>{children}</body>
    </html>
  );
}
