# Implementation roadmap and status

Legend: ✅ done and tested · 🟡 partial · ⬜ not started. Last updated 2026-12-05.

## Phase 1: Foundation ✅
- ✅ Next.js 15 + TS strict + Tailwind 4, layered layout (`domain/` pure, `server/` server-only)
- ✅ Prisma schema + migrations; docker-compose Postgres on :5433
- ✅ Env validation (`src/server/env.ts`), documented `.env.example`
- ✅ Auth: register, login, logout, account deletion; scrypt; DB sessions in httpOnly cookies; same-origin CSRF check
- ✅ Redacting JSON logger, rate limiter, JSON error envelope

## Phase 2: Pixel design system ✅
- ✅ VT323 / Pixelify Sans / Atkinson Hyperlegible (all OFL, self-hosted)
- ✅ Stepped-corner pixel frames (4 frame styles), buttons, inputs, toggles, tabs, █/░ block bars
- ✅ 7 atmospheres (Dark Fantasy, Sci-Fi, Cozy, Minimal, Surreal, Classic Retro, Custom with colour pickers); CSS-only backgrounds
- ✅ Desktop and mobile compositions (verified in headless Chrome at 1366×860 and 390×844)

## Phase 3: Mentor and dialogue ✅
- ✅ Original 32×32 mentor “Veyl”, 10 expressions + blink, theme-recoloured; stepped idle bob, rune while thinking
- ✅ Typewriter with skip (click, Space, Enter), punctuation pauses, aria-live full text, optional synthesized blips
- ✅ Thinking, error and retry states; Enter / Shift+Enter; duplicate-submit guard
- ✅ 4 personalities (voice only); animation and reduced-motion settings honour the OS preference
- 🟡 Voice: browser speech-to-text and text-to-speech where the browser supports them (no server-side voice)

## Phase 4: AI providers 🟡
- ✅ Canonical interface, structured output with validation and a corrective retry, error normalisation
- ✅ Adapters: OpenAI-compatible (≈25 catalogued providers), Anthropic (official SDK), Gemini, mock (dev)
- ✅ Encrypted key storage, masked hints, replace/delete, connection test, model discovery, default provider/model, per-session provider switching
- 🟡 Verified end-to-end: mock and Ollama only. Hosted providers are implemented but untested (no keys available); see PROVIDERS.md
- ⬜ Streaming; native Bedrock, Vertex, Cohere v2, Replicate, Cloudflare

## Phase 5: Socratic engine ✅
- ✅ Intent guard, curriculum (4–10 subskills, two-level trees), 3–5 question diagnostic, capped placement
- ✅ Teaching loop: one question, narrowing, explanation gating (allowed at 2 failures, required at 3), re-test, misconception tracking
- ✅ Evidence-gated mastery incl. level-5 rules; auditable events
- ✅ Spaced review (turn + time based, unannounced, lapse lowers level)
- ✅ Final mixed assessment (one item per subskill + integrative), pass/fail handling, multi-branch progression
- ✅ Built-in and natural-language commands

## Phase 6: Persistence ✅
- ✅ Authoritative state separate from transcript; resume without repeating the diagnostic; pause/resume
- ✅ Portable versioned export (`save state` / download) and import (`resume from:` / Sessions page)
- ✅ Session history with progress, delete, recovery of interrupted engine steps

## Phase 7: Learning features 🟡
- ✅ Free-text subject/objective entry; AI-generated curricula
- ⬜ Editable curriculum UI (rename/reorder/add subskills)
- ⬜ Document upload (TXT/MD → PDF/DOCX), chunking, retrieval, citations; the prompt already treats documents as untrusted data
- 🟡 Learning history: session list + per-skill evidence/history in the progress drawer; no cross-session analytics yet

## Phase 8: Hardening 🟡
- ✅ Web manifest + icon; client-bundle secret scan; SSRF guard
- ⬜ Service worker/offline shell, Redis-backed rate limiting/locks, per-user usage quotas, screen-reader audit, Playwright suite in CI

## Spec deviations (deliberate, documented)
- Placement capped at ≤3 (see TUTORING_ENGINE.md).
- The Anthropic adapter uses the official SDK; other adapters use `fetch` so normalisation stays under our control.
- Structured output uses validated JSON rather than hidden reasoning; evaluations carry short evidence summaries only.
