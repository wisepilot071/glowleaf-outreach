import type { Metadata, Viewport } from "next";
import { Figtree, Fraunces } from "next/font/google";
import Link from "next/link";
import "./globals.css";

const fraunces = Fraunces({ subsets: ["latin"], variable: "--font-fraunces", axes: ["SOFT", "opsz"], display: "swap" });
const figtree = Figtree({ subsets: ["latin"], variable: "--font-figtree", display: "swap" });

export const metadata: Metadata = {
  title: "Glowleaf · Creator outreach",
  description: "Upload a campaign roster; Glowleaf emails creators, agrees fees within approved limits and reports back.",
  icons: { icon: "/favicon.svg" },
  robots: { index: false, follow: false },
};

export const viewport: Viewport = { themeColor: "#F6F1E7", width: "device-width", initialScale: 1 };

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en-IN" className={`${fraunces.variable} ${figtree.variable}`}>
      <body>
        <div className="wrap">
          <header className="masthead">
            <Link href="/" className="brand" aria-label="Glowleaf creator outreach, home">
              <svg className="brand-mark" viewBox="0 0 64 64" aria-hidden="true">
                <rect width="64" height="64" rx="16" fill="#285747" />
                <path d="M16 50 C 22 32, 34 20, 50 14 C 48 34, 36 46, 16 50 Z" fill="#F6F1E7" />
                <path d="M16 50 C 28 38, 38 28, 50 14" stroke="#285747" strokeWidth="2.4" fill="none" strokeLinecap="round" />
              </svg>
              <span>
                <span className="brand-name">Glowleaf</span>
                <br />
                <span className="brand-sub">Creator outreach</span>
              </span>
            </Link>
          </header>
          <main id="main">{children}</main>
          <footer className="footer">Glowleaf Skincare · Mumbai</footer>
        </div>
      </body>
    </html>
  );
}
