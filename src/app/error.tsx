"use client";

import Link from "next/link";
import { Notice, PixelButton, PixelFrame } from "@/components/pixel";

export default function ErrorPage({ reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return (
    <main id="main" className="mx-auto flex min-h-dvh max-w-md flex-col justify-center gap-4 px-4 py-10">
      <PixelFrame className="space-y-4">
        <Notice tone="error" code="app_crash">This page ran into a problem.</Notice>
        <div className="flex flex-wrap gap-2">
          <PixelButton variant="primary" onClick={reset}>Try again</PixelButton>
          <Link href="/sessions" className="px-btn ghost">Your sessions</Link>
        </div>
      </PixelFrame>
    </main>
  );
}
