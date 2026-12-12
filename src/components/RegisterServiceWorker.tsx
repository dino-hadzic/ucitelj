"use client";

import { useEffect } from "react";

/** Installs public/sw.js, which makes the app installable on phones. Only on https (or localhost) builds. */
export function RegisterServiceWorker() {
  useEffect(() => {
    if (process.env.NODE_ENV !== "production" || !("serviceWorker" in navigator)) return;
    navigator.serviceWorker.register("/sw.js").catch(() => {});
  }, []);
  return null;
}
