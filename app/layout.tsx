import type { Metadata, Viewport } from "next";
import { themeInitScript } from "@/components/providers/theme-provider";
import "./globals.css";

export const metadata: Metadata = {
  metadataBase: new URL(process.env.NEXT_PUBLIC_APP_URL ?? "http://localhost:3000"),
  title: {
    default: "QAutoAI — AI QA Automation Platform",
    template: "%s · QAutoAI"
  },
  description:
    "Automate test generation, execution, visual regression, bug reporting, and QA analytics with AI.",
  openGraph: {
    title: "QAutoAI",
    description: "AI-powered QA automation for modern software teams.",
    images: ["/images/qautoai-hero.png"]
  }
};

export const viewport: Viewport = {
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#fafcfb" },
    { media: "(prefers-color-scheme: dark)", color: "#080f0e" }
  ]
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    // `suppressHydrationWarning` because the init script below writes the theme
    // class onto <html> before React hydrates.
    <html lang="en" suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: themeInitScript }} />
      </head>
      <body className="font-sans antialiased">{children}</body>
    </html>
  );
}
