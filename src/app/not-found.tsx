import Link from "next/link";
import { Notice, PixelFrame } from "@/components/pixel";

export default function NotFound() {
  return (
    <main id="main" className="mx-auto flex min-h-dvh max-w-md flex-col justify-center gap-4 px-4 py-10">
      <PixelFrame className="space-y-4">
        <Notice tone="error" code="page_not_found">Page not found.</Notice>
        <Link href="/sessions" className="px-btn primary">Your sessions</Link>
      </PixelFrame>
    </main>
  );
}
