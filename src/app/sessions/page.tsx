"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { BlockBar, Notice, PixelButton, PixelFrame } from "@/components/pixel";
import { api, toUiError, type UiError } from "@/lib/api";
import type { SessionDTO } from "@/lib/types";

const LABEL: Record<string, string> = {
  idle: "not started",
  intent_confirmation: "not started",
  diagnostic: "diagnostic",
  skill_map_review: "skill map ready",
  teaching: "learning",
  misconception_resolution: "learning",
  concept_retesting: "learning",
  spaced_review: "learning",
  final_assessment: "final assessment",
  completed: "complete",
  paused: "paused",
};

export default function SessionsPage() {
  const router = useRouter();
  const [sessions, setSessions] = useState<SessionDTO[] | null>(null);
  const [error, setError] = useState<UiError | null>(null);
  const [importText, setImportText] = useState("");
  const [showImport, setShowImport] = useState(false);

  const load = () => api<{ sessions: SessionDTO[] }>("/api/v1/sessions").then((r) => setSessions(r.sessions)).catch((e) => setError(toUiError(e)));
  useEffect(() => {
    load();
  }, []);

  async function remove(s: SessionDTO) {
    if (!confirm(`Delete "${s.title}" and all its learning records? This cannot be undone.`)) return;
    await api(`/api/v1/sessions/${s.id}`, { method: "DELETE" }).catch((e) => setError(toUiError(e)));
    load();
  }

  async function doImport() {
    setError(null);
    try {
      const r = await api<{ session: SessionDTO }>("/api/v1/sessions/import", { body: { text: importText } });
      router.push(`/learn/${r.session.id}`);
    } catch (e) {
      setError(toUiError(e, "Import failed."));
    }
  }

  return (
    <main id="main" className="mx-auto max-w-3xl space-y-5 px-4 py-6">
      <header className="flex flex-wrap items-center justify-between gap-2">
        <h1 className="text-xl tracking-widest" style={{ color: "var(--c-accent)" }}>♦ YOUR SESSIONS</h1>
        <div className="flex gap-2">
          <PixelButton onClick={() => setShowImport((v) => !v)}>Resume from save</PixelButton>
          <Link href="/learn?new=1" className="px-btn primary">New subject</Link>
          <Link href="/settings" className="px-btn ghost">⚙</Link>
        </div>
      </header>

      {showImport && (
        <PixelFrame className="space-y-3">
          <label htmlFor="imp" className="px-label">Paste a saved learning state</label>
          <textarea id="imp" className="px-input min-h-40" value={importText} onChange={(e) => setImportText(e.target.value)} placeholder="=== UCITELJ LEARNING STATE (v1) === …" />
          <PixelButton variant="primary" onClick={doImport} disabled={importText.length < 10}>Restore</PixelButton>
        </PixelFrame>
      )}
      {error && <Notice tone="error" code={error.code} detail={error.detail}>{error.message}</Notice>}
      {sessions === null && <p className="font-dialogue opacity-60">Loading…</p>}
      {sessions?.length === 0 && <p className="font-dialogue opacity-70">No sessions yet. Begin with a question.</p>}

      <ul className="space-y-3">
        {sessions?.map((s) => (
          <li key={s.id}>
            <PixelFrame variant={s.state === "completed" ? "dim" : undefined} className="flex flex-wrap items-center justify-between gap-3 !py-3">
              <Link href={`/learn/${s.id}`} className="min-w-0 basis-full sm:basis-0 sm:flex-1">
                <p className="truncate text-lg">{s.title}</p>
                <p className="font-dialogue text-base opacity-70">
                  {LABEL[s.state] ?? s.state} · target {s.target}/5 · {new Date(s.lastActivityAt).toLocaleDateString()}
                </p>
                {s.overall !== null && s.overall !== undefined && (
                  <p className="font-dialogue">
                    <BlockBar value={s.overall} max={100} label={`${s.overall}% overall`} /> {s.overall}% · {s.skillCount} subskills
                  </p>
                )}
              </Link>
              <div className="flex gap-1">
                <Link href={`/learn/${s.id}`} className="px-btn">{s.state === "completed" ? "Review" : "Resume"}</Link>
                {s.overall !== null && <a href={`/api/v1/sessions/${s.id}/export`} className="px-btn ghost" title="Export learning state">Export</a>}
                <PixelButton variant="danger" onClick={() => remove(s)} aria-label={`Delete ${s.title}`}>✕</PixelButton>
              </div>
            </PixelFrame>
          </li>
        ))}
      </ul>
    </main>
  );
}
