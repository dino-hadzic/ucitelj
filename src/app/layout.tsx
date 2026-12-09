import type { Metadata, Viewport } from "next";
import { Atkinson_Hyperlegible, Pixelify_Sans, VT323 } from "next/font/google";
import { PrefsProvider } from "@/components/providers/PrefsProvider";
import { RegisterServiceWorker } from "@/components/RegisterServiceWorker";
import { currentUser } from "@/server/auth/session";
import "./globals.css";

const vt323 = VT323({ weight: "400", subsets: ["latin", "latin-ext"], variable: "--font-vt323", display: "swap" });
const pixelify = Pixelify_Sans({ subsets: ["latin", "latin-ext"], variable: "--font-pixelify", display: "swap" });
const atkinson = Atkinson_Hyperlegible({ weight: ["400", "700"], subsets: ["latin", "latin-ext"], variable: "--font-atkinson", display: "swap" });

export const metadata: Metadata = {
  title: "Učitelj — a Socratic mentor",
  description: "Learn anything by being asked the right questions.",
  manifest: "/manifest.webmanifest",
  icons: {
    icon: [{ url: "/icon.svg", type: "image/svg+xml" }, { url: "/icon-192.png", sizes: "192x192", type: "image/png" }],
    apple: "/apple-touch-icon.png",
  },
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
  interactiveWidget: "resizes-content",
  themeColor: "#0d0b14",
};

// Tailwind v4 needs Chrome 111+. Older phones that never updated Chrome get a readable notice instead of a broken page.
const OLD_BROWSER_CHECK = `if(!(window.CSS&&CSS.supports&&CSS.supports("color","oklch(0 0 0)")))document.getElementById("old-browser").hidden=false`;

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  const user = await currentUser();
  return (
    <html lang="en" data-frame="double" className={`${vt323.variable} ${pixelify.variable} ${atkinson.variable}`}>
      <body className="min-h-dvh antialiased">
        <div id="old-browser" role="alert" hidden style={{ padding: "12px 16px", background: "#d9a441", color: "#08070c", font: "700 16px/1.4 monospace" }}>
          This browser is too old for Učitelj, so pages may look broken. Update Chrome from the Play Store (version 111 or newer), then open Učitelj again.
        </div>
        <script dangerouslySetInnerHTML={{ __html: OLD_BROWSER_CHECK }} />
        <a href="#main" className="sr-only focus:not-sr-only focus:fixed focus:left-2 focus:top-2 focus:z-50 px-btn">Skip to content</a>
        <PrefsProvider authenticated={!!user}>{children}</PrefsProvider>
        <RegisterServiceWorker />
      </body>
    </html>
  );
}
