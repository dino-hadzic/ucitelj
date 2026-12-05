"use client";

import { createContext, useCallback, useContext, useEffect, useMemo, useState } from "react";
import { api } from "@/lib/api";
import type { Preferences } from "@/lib/types";
import { resolveTheme, type ThemeDef } from "@/domain/themes/themes";

const DEFAULTS: Preferences = {
  theme: "dark-fantasy",
  customTheme: null,
  personality: "enigmatic",
  typewriter: true,
  textSpeed: 35,
  reducedMotion: false,
  accessibleFont: false,
  sound: false,
  defaultTarget: 4,
  preferredDifficulty: 3,
  defaultConnectionId: null,
  defaultModel: null,
};

interface Ctx {
  prefs: Preferences;
  theme: ThemeDef;
  motion: boolean; // false if user or OS asked for reduced motion
  update: (patch: Partial<Preferences>) => Promise<void>;
  loaded: boolean;
}

const PrefsContext = createContext<Ctx | null>(null);

export function PrefsProvider({ children, authenticated }: { children: React.ReactNode; authenticated: boolean }) {
  const [prefs, setPrefs] = useState<Preferences>(DEFAULTS);
  const [loaded, setLoaded] = useState(!authenticated);
  const [osReduced, setOsReduced] = useState(false);

  useEffect(() => {
    if (!authenticated) return;
    api<{ preferences: Preferences }>("/api/v1/preferences")
      .then((r) => setPrefs({ ...DEFAULTS, ...r.preferences }))
      .catch(() => {})
      .finally(() => setLoaded(true));
  }, [authenticated]);

  useEffect(() => {
    const mq = window.matchMedia("(prefers-reduced-motion: reduce)");
    setOsReduced(mq.matches);
    const h = () => setOsReduced(mq.matches);
    mq.addEventListener("change", h);
    return () => mq.removeEventListener("change", h);
  }, []);

  const theme = useMemo(() => resolveTheme(prefs.theme, prefs.customTheme), [prefs.theme, prefs.customTheme]);
  const motion = !prefs.reducedMotion && !osReduced;

  useEffect(() => {
    const root = document.documentElement;
    for (const [k, v] of Object.entries(theme.palette)) root.style.setProperty(`--c-${k}`, v);
    root.dataset.frame = theme.frame;
    root.classList.toggle("accessible-font", prefs.accessibleFont);
    root.classList.toggle("reduce-motion", !motion);
    document.querySelector('meta[name="theme-color"]')?.setAttribute("content", theme.palette.bg);
  }, [theme, prefs.accessibleFont, motion]);

  const update = useCallback(async (patch: Partial<Preferences>) => {
    setPrefs((p) => ({ ...p, ...patch }));
    if (authenticated) await api("/api/v1/preferences", { method: "PUT", body: patch });
  }, [authenticated]);

  return (
    <PrefsContext.Provider value={{ prefs, theme, motion, update, loaded }}>
      <div className="atmo" data-bg={motion || theme.background !== "drift" ? theme.background : "stars"} aria-hidden />
      {children}
    </PrefsContext.Provider>
  );
}

export function usePrefs(): Ctx {
  const c = useContext(PrefsContext);
  if (!c) throw new Error("usePrefs outside PrefsProvider");
  return c;
}
