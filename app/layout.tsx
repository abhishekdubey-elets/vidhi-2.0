import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  metadataBase: new URL(process.env.NEXT_PUBLIC_APP_URL ?? "http://localhost:3000"),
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
      <body className="font-sans antialiased">{children}</body>
    </html>
  );
}
