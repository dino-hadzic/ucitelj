"use client";

import Link from "next/link";
import { useState } from "react";
import { MentorPortrait } from "@/components/mentor/MentorPortrait";
import { Field, Notice, PixelButton, PixelFrame } from "@/components/pixel";
import { usePrefs } from "@/components/providers/PrefsProvider";
import { api, toUiError, type UiError } from "@/lib/api";

export function AuthForm({ mode }: { mode: "login" | "register" }) {
  const { theme, motion } = usePrefs();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [name, setName] = useState("");
  const [error, setError] = useState<UiError | null>(null);
  const [busy, setBusy] = useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await api(`/api/v1/auth/${mode}`, { body: mode === "register" ? { email, password, displayName: name || undefined } : { email, password } });
      window.location.href = "/learn";
    } catch (err) {
      setError(toUiError(err));
      setBusy(false);
    }
  }

  return (
    <main id="main" className="mx-auto flex min-h-dvh max-w-md flex-col justify-center gap-6 px-4 py-10">
      <div className="flex items-center gap-4">
        <MentorPortrait expression={mode === "login" ? "curious" : "encouraging"} palette={theme.portrait} size={96} animate={motion} />
        <div>
          <h1 className="text-2xl tracking-widest" style={{ color: "var(--c-accent)" }}>UČITELJ</h1>
          <p className="font-dialogue opacity-80">{mode === "login" ? "You've returned. Good." : "Every question begins somewhere."}</p>
        </div>
      </div>
      <PixelFrame as="form" onSubmit={submit} className="flex flex-col gap-4">
        {mode === "register" && (
          <Field label="Name (optional)">{(id) => <input id={id} className="px-input" value={name} onChange={(e) => setName(e.target.value)} maxLength={60} autoComplete="nickname" />}</Field>
        )}
        <Field label="Email">{(id) => <input id={id} className="px-input" type="email" required value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="email" />}</Field>
        <Field label="Password" hint={mode === "register" ? "At least 10 characters." : undefined}>
          {(id) => <input id={id} className="px-input" type="password" required minLength={mode === "register" ? 10 : 1} value={password} onChange={(e) => setPassword(e.target.value)} autoComplete={mode === "register" ? "new-password" : "current-password"} />}
        </Field>
        {error && <Notice tone="error" code={error.code} detail={error.detail}>{error.message}</Notice>}
        <PixelButton type="submit" variant="primary" disabled={busy}>{busy ? "…" : mode === "login" ? "Enter" : "Create account"}</PixelButton>
      </PixelFrame>
      <p className="text-center text-sm opacity-70">
        {mode === "login" ? <>New here? <Link className="underline" href="/register">Create an account</Link></> : <>Have an account? <Link className="underline" href="/login">Sign in</Link></>}
        {" · "}
        <Link className="underline" href="/privacy">Privacy</Link>
      </p>
    </main>
  );
}
