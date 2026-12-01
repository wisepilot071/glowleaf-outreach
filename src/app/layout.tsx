import type { Metadata, Viewport } from "next";
import { Geist, Geist_Mono, Instrument_Serif } from "next/font/google";
import Link from "next/link";
import "./globals.css";

const display = Instrument_Serif({ subsets: ["latin"], weight: "400", style: ["normal", "italic"], variable: "--font-display", display: "swap" });
const sans = Geist({ subsets: ["latin"], variable: "--font-sans", display: "swap" });
const mono = Geist_Mono({ subsets: ["latin"], variable: "--font-mono", display: "swap" });

export const metadata: Metadata = {
  title: "Glowleaf · Creator outreach",
  description: "Upload a campaign roster; Glowleaf emails creators, agrees fees within approved limits and reports back.",
  icons: { icon: "/favicon.svg" },
  robots: { index: false, follow: false },
};

export const viewport: Viewport = { themeColor: "#0B1F19", width: "device-width", initialScale: 1, colorScheme: "dark" };

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en-IN" className={`${display.variable} ${sans.variable} ${mono.variable}`}>
      <body>
        {/* Atmosphere: one warm light source, a cool bloom, botanical line work and grain. Static, decorative. */}
        <div className="atmos" aria-hidden="true">
          <div className="atmos-glow" />
          <div className="atmos-bloom" />
          <div className="atmos-leaves" />
          <div className="atmos-grain" />
        </div>
        <a href="#main" className="skip">
          Skip to content
        </a>
        <div className="wrap">
          <header className="masthead">
            <Link href="/" className="brand" aria-label="Glowleaf creator outreach, home">
              <svg className="brand-mark" viewBox="0 0 48 48" aria-hidden="true">
                <defs>
                  <radialGradient id="bm-glow" cx="50%" cy="38%" r="60%">
                    <stop offset="0" stopColor="#F7D58F" />
                    <stop offset="1" stopColor="#E39B3B" />
                  </radialGradient>
                </defs>
                <path d="M10 38 C 14 24, 24 14, 40 9 C 38 25, 28 35, 10 38 Z" fill="url(#bm-glow)" />
                <path d="M10 38 C 20 29, 30 20, 40 9" stroke="#0B1F19" strokeWidth="1.8" fill="none" strokeLinecap="round" />
              </svg>
              <span className="brand-text">
                <span className="brand-name">Glowleaf</span>
                <span className="brand-sub">Creator outreach</span>
              </span>
            </Link>
            <nav aria-label="Primary">
              <Link href="/manager" className="nav-link">
                Manager home
              </Link>
              <Link href="/" className="nav-link">
                New campaign
              </Link>
              <Link href="/studio" className="nav-link">
                Writing studio
              </Link>
            </nav>
          </header>
          <main id="main">{children}</main>
          <footer className="footer">
            <span>Glowleaf Skincare</span>
            <span aria-hidden="true">·</span>
            <span>Mumbai</span>
          </footer>
        </div>
      </body>
    </html>
  );
}
