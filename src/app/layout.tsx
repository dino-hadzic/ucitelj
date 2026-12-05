import type { Metadata, Viewport } from "next";
import { Atkinson_Hyperlegible, Pixelify_Sans, VT323 } from "next/font/google";
import { PrefsProvider } from "@/components/providers/PrefsProvider";
import { currentUser } from "@/server/auth/session";
import "./globals.css";

const vt323 = VT323({ weight: "400", subsets: ["latin", "latin-ext"], variable: "--font-vt323", display: "swap" });
const pixelify = Pixelify_Sans({ subsets: ["latin", "latin-ext"], variable: "--font-pixelify", display: "swap" });
const atkinson = Atkinson_Hyperlegible({ weight: ["400", "700"], subsets: ["latin", "latin-ext"], variable: "--font-atkinson", display: "swap" });

export const metadata: Metadata = {
  title: "Učitelj — a Socratic mentor",
  description: "Learn anything by being asked the right questions.",
  manifest: "/manifest.webmanifest",
  icons: { icon: "/icon.svg" },
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
  interactiveWidget: "resizes-content",
  themeColor: "#0d0b14",
};

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  const user = await currentUser();
  return (
    <html lang="en" data-frame="double" className={`${vt323.variable} ${pixelify.variable} ${atkinson.variable}`}>
      <body className="min-h-dvh antialiased">
        <a href="#main" className="sr-only focus:not-sr-only focus:fixed focus:left-2 focus:top-2 focus:z-50 px-btn">Skip to content</a>
        <PrefsProvider authenticated={!!user}>{children}</PrefsProvider>
      </body>
    </html>
  );
}
