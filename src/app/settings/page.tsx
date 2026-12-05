"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { Suspense, useState } from "react";
import { MentorPortrait } from "@/components/mentor/MentorPortrait";
import { Field, Notice, PixelButton, PixelFrame, Tabs, Toggle } from "@/components/pixel";
import { usePrefs } from "@/components/providers/PrefsProvider";
import { AITab } from "@/components/settings/AITab";
import { PERSONALITIES, PERSONALITY_IDS } from "@/domain/personalities/personalities";
import { resolveTheme, THEME_IDS, THEMES, type ThemePalette } from "@/domain/themes/themes";
import { api, toUiError, type UiError } from "@/lib/api";

type Tab = "appearance" | "mentor" | "ai" | "learning" | "account";
const TABS: { id: Tab; label: string }[] = [
  { id: "appearance", label: "Appearance" },
  { id: "mentor", label: "Mentor" },
  { id: "ai", label: "AI configuration" },
  { id: "learning", label: "Learning" },
  { id: "account", label: "Account & privacy" },
];

function SettingsInner() {
  const params = useSearchParams();
  const initial = (TABS.find((t) => t.id === params.get("tab"))?.id ?? "appearance") as Tab;
  const [tab, setTab] = useState<Tab>(initial);
  return (
    <main id="main" className="mx-auto max-w-3xl space-y-4 px-4 py-6">
      <header className="flex items-center justify-between gap-2">
        <h1 className="text-xl tracking-widest" style={{ color: "var(--c-accent)" }}>♦ SETTINGS</h1>
        <Link href="/learn" className="px-btn">Back to dialogue</Link>
      </header>
      <Tabs label="Settings sections" tabs={TABS} value={tab} onChange={setTab} />
      <section id={`panel-${tab}`} role="tabpanel" aria-labelledby={`tab-${tab}`}>
        {tab === "appearance" && <Appearance />}
        {tab === "mentor" && <Mentor />}
        {tab === "ai" && <AITab />}
        {tab === "learning" && <Learning />}
        {tab === "account" && <Account />}
      </section>
    </main>
  );
}

export default function SettingsPage() {
  return (
    <Suspense>
      <SettingsInner />
    </Suspense>
  );
}

function Appearance() {
  const { prefs, update, motion } = usePrefs();
  const custom: ThemePalette = { ...THEMES.custom.palette, ...(prefs.customTheme ?? {}) };
  return (
    <div className="space-y-5">
      <div>
        <p className="px-label mb-2">Atmosphere</p>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          {THEME_IDS.map((id) => {
            const t = resolveTheme(id, id === "custom" ? custom : null);
            const active = prefs.theme === id;
            return (
              <button key={id} onClick={() => update({ theme: id })} aria-pressed={active} className="text-left">
                <div className="px-frame flex items-center gap-3 !p-3" style={{ background: t.palette.bg, ["--c-border" as string]: active ? t.palette.accent : t.palette.dim }}>
                  <div style={{ background: t.palette.panel }}>
                    <MentorPortrait expression="idle" palette={t.portrait} size={56} animate={false} />
                  </div>
                  <div>
                    <p style={{ color: t.palette.accent }}>{active ? "♦ " : ""}{t.name}</p>
                    <p className="font-dialogue text-base" style={{ color: t.palette.text }}>{t.blurb}</p>
                  </div>
                </div>
              </button>
            );
          })}
        </div>
      </div>
      {prefs.theme === "custom" && (
        <PixelFrame className="grid grid-cols-2 gap-3 sm:grid-cols-3">
          {(Object.keys(custom) as (keyof ThemePalette)[]).map((k) => (
            <label key={k} className="flex items-center gap-2">
              <input type="color" value={custom[k]} onChange={(e) => update({ customTheme: { ...custom, [k]: e.target.value } })} className="h-10 w-10 cursor-pointer bg-transparent" />
              <span className="px-label">{k}</span>
            </label>
          ))}
        </PixelFrame>
      )}
      <PixelFrame className="space-y-1">
        <Toggle label="Typewriter text" hint="Reveal mentor lines letter by letter. Click, Space or Enter skips." checked={prefs.typewriter} onChange={(v) => update({ typewriter: v })} />
        <Field label={`Text speed · ${prefs.textSpeed} characters/second`}>
          {(id) => <input id={id} type="range" min={10} max={120} step={5} value={prefs.textSpeed} onChange={(e) => update({ textSpeed: Number(e.target.value) })} className="w-full accent-[var(--c-accent)]" />}
        </Field>
        <Toggle label="Reduce motion" hint={motion ? "Animations are on." : "Animations are off (this setting or your system preference)."} checked={prefs.reducedMotion} onChange={(v) => update({ reducedMotion: v })} />
        <Toggle label="Readable font" hint="Swap pixel type for Atkinson Hyperlegible. The pixel frames stay." checked={prefs.accessibleFont} onChange={(v) => update({ accessibleFont: v })} />
        <Toggle label="Voice blips" hint="Soft synthesized blips while the mentor speaks." checked={prefs.sound} onChange={(v) => update({ sound: v })} />
      </PixelFrame>
    </div>
  );
}

function Mentor() {
  const { prefs, update, theme, motion } = usePrefs();
  return (
    <div className="space-y-3">
      <p className="font-dialogue opacity-80">Personality changes how Veyl speaks — never how strictly he evaluates or what counts as mastery.</p>
      {PERSONALITY_IDS.map((id) => {
        const p = PERSONALITIES[id];
        const active = prefs.personality === id;
        return (
          <button key={id} className="block w-full text-left" aria-pressed={active} onClick={() => update({ personality: id })}>
            <PixelFrame variant={active ? "accent" : undefined} className="flex items-center gap-4 !p-3">
              <MentorPortrait expression={p.favouredExpressions[0]} palette={theme.portrait} size={64} animate={motion && active} />
              <div>
                <p style={{ color: active ? "var(--c-accent)" : undefined }}>{active ? "♦ " : ""}{p.name}{id === "enigmatic" ? " (default)" : ""}</p>
                <p className="font-dialogue">{p.blurb}</p>
              </div>
            </PixelFrame>
          </button>
        );
      })}
    </div>
  );
}

function Learning() {
  const { prefs, update } = usePrefs();
  return (
    <PixelFrame className="space-y-4">
      <div>
        <p className="px-label mb-2">Default completion target</p>
        <div className="flex flex-wrap gap-2">
          <PixelButton variant={prefs.defaultTarget === 4 ? "primary" : undefined} onClick={() => update({ defaultTarget: 4 })}>4/5 · independent</PixelButton>
          <PixelButton variant={prefs.defaultTarget === 5 ? "primary" : undefined} onClick={() => update({ defaultTarget: 5 })}>5/5 · full mastery</PixelButton>
        </div>
        <p className="mt-2 text-sm opacity-60">Applies to new sessions. Saying “help me master…” also asks for 5/5.</p>
      </div>
      <Field label={`Preferred starting difficulty · ${prefs.preferredDifficulty}/5`} hint="You can always say “harder” or “easier” mid-lesson.">
        {(id) => <input id={id} type="range" min={1} max={5} value={prefs.preferredDifficulty} onChange={(e) => update({ preferredDifficulty: Number(e.target.value) })} className="w-full accent-[var(--c-accent)]" />}
      </Field>
      <p className="font-dialogue text-base opacity-70">Spaced review is always on: earlier subskills resurface unannounced, and a missed review lowers that level until it&apos;s re-earned.</p>
    </PixelFrame>
  );
}

function Account() {
  const [password, setPassword] = useState("");
  const [error, setError] = useState<UiError | null>(null);
  async function logout() {
    await api("/api/v1/auth/logout", { body: {} }).catch(() => {});
    window.location.href = "/login";
  }
  async function deleteAccount() {
    if (!confirm("Delete your account, all sessions and all stored keys? This cannot be undone.")) return;
    try {
      await api("/api/v1/account", { method: "DELETE", body: { password } });
      window.location.href = "/register";
    } catch (e) {
      setError(toUiError(e, "Could not delete account."));
    }
  }
  return (
    <div className="space-y-4">
      <PixelFrame className="flex flex-wrap gap-2">
        <Link href="/sessions" className="px-btn">Session history & export</Link>
        <Link href="/privacy" className="px-btn ghost">Privacy policy</Link>
        <PixelButton onClick={logout}>Sign out</PixelButton>
      </PixelFrame>
      <PixelFrame variant="dim" className="space-y-3">
        <p className="px-label" style={{ color: "#ff8a8a" }}>Danger zone</p>
        <Field label="Confirm with your password">{(id) => <input id={id} type="password" className="px-input" value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="current-password" />}</Field>
        {error && <Notice tone="error" code={error.code} detail={error.detail}>{error.message}</Notice>}
        <PixelButton variant="danger" disabled={!password} onClick={deleteAccount}>Delete account</PixelButton>
      </PixelFrame>
    </div>
  );
}
