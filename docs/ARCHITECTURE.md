# Architecture — Učitelj (Socratic Learning RPG)

Source of truth for product requirements: the master development specification provided by the product owner
(status traced in `docs/ROADMAP.md`). Behavioural source of truth for tutoring: the Jane Street
`socratic-tutor` skill (https://github.com/janestreet/agent_skills/blob/master/socratic-tutor/SKILL.md),
whose rules are encoded in `src/domain/tutor/` and summarised in `docs/TUTORING_ENGINE.md`.

## 1. Guiding idea: the model proposes, the engine decides

The AI generates questions, evaluations and dialogue. It never writes state. Every
model response is a *proposal* in a versioned JSON schema. The tutoring engine
validates it, applies the Socratic invariants deterministically (one question per
turn, no early answers, evidence-gated mastery, spaced review, diagnostic and final
assessment), and only then persists the result in one database transaction.

```
 Browser (React, pixel UI)                       Server (Next.js route handlers, /api/v1)
 ┌───────────────────────────┐   JSON/HTTPS     ┌────────────────────────────────────────────┐
 │ Dialogue screen           │ ───────────────▶ │ auth · rate limit · zod input validation   │
 │ Portrait + expressions    │                  │            │                               │
 │ Progress panel            │ ◀─────────────── │  Tutor orchestrator (src/server/tutor)     │
 │ Settings (theme, mentor,  │  renderable turn │   ├─ builds prompt from authoritative state │
 │   AI config, learning)    │  (no secrets)    │   ├─ calls AI via provider registry         │
 └───────────────────────────┘                  │   ├─ validates proposal (schema+semantics)  │
                                                │   └─ applies domain engine → transaction    │
                                                │            │                               │
                                                │  Domain engine (src/domain/tutor) — pure TS │
                                                │   state machine · mastery rules · review    │
                                                │   scheduler · skill-map renderer · export   │
                                                │            │                               │
                                                │  AI layer (src/server/ai)                   │
                                                │   canonical types · adapters · catalog      │
                                                │            │                               │
                                                │  PostgreSQL via Prisma · AES-256-GCM keys   │
                                                └────────────────────────────────────────────┘
```

## 2. Technology choices

| Concern | Choice | Why |
|---|---|---|
| App | Next.js 15 App Router, React 19, TypeScript strict | One deployable; route handlers form a UI-independent JSON API usable by future Tauri/Expo clients |
| Styling | Tailwind CSS 4 + CSS custom properties per theme | Themes are pure data → tokens; no runtime CSS-in-JS |
| DB | PostgreSQL 16 + Prisma 6 (migrations) | Relational learning records, ownership checks, transactions |
| Validation | zod 4 (also generates JSON Schema for structured output) | One schema for runtime validation and provider structured output |
| Auth | First-party email + password (scrypt), opaque DB sessions in httpOnly cookies | No third-party dependency; revocable sessions; works for native clients via bearer later |
| Secrets | AES-256-GCM envelope with versioned master key from env (KMS-ready interface) | Keys never leave the server; rotation via `keyVersion` |
| Tests | Vitest | Engine is pure TS → fast deterministic tests |
| Fonts | Pixelify Sans (OFL) for UI, Atkinson Hyperlegible (OFL) as accessibility font, self-hosted via `next/font` | Legal, readable pixel glyphs |
| Art | Original mentor portrait authored as a pixel grid in code, rendered as crisp SVG | Original IP, theme-recolourable, expression layers |

Adapters use `fetch` directly for OpenAI-compatible and Gemini APIs, so response normalisation and error mapping stay
under our control. The Anthropic adapter uses the official `@anthropic-ai/sdk`. Every adapter returns the same
canonical types.

## 3. Source layout

```
src/
  app/                    Next.js routes (UI pages + /api/v1 route handlers)
  components/             Pixel design system (PixelFrame, PixelButton, DialogueBox…), mentor, progress
  domain/                 Pure, framework-free logic — shareable with future native apps
    tutor/                state machine, mastery rules, review scheduler, skill map, commands, export format
    themes/ personalities/  data definitions (themes never touch pedagogy)
  server/                 Server-only code (imports 'server-only')
    ai/                   canonical types, provider adapters, catalog, registry, structured-output helper
    auth/                 password hashing, sessions, request guards
    crypto/               secret encryption
    tutor/                orchestrator, prompt builder, response validator, persistence mapping
    db.ts, logger.ts, rate-limit.ts, http.ts
prisma/schema.prisma      data model + migrations
```

Rule: `domain/` imports nothing from `server/`, `app/` or Prisma. `components/` never
imports `server/`. The client receives only renderable DTOs.

## 4. AI provider layer

Canonical interface (`src/server/ai/types.ts`):

```ts
interface AIAdapter {
  chat(req: ChatRequest, ctx: ProviderContext): Promise<ChatResult>       // non-streaming
  // stream?(): planned — not implemented yet (see PROVIDERS.md)
  listModels?(ctx): Promise<ModelInfo[]>                                  // dynamic discovery
}
ChatRequest  = { model, system, messages: CanonicalMessage[], jsonSchema?, temperature?, maxTokens?, signal }
ChatResult   = { text, json?, usage?, finishReason, raw latency }
errors       = AIError { kind: auth|not_found|rate_limit|timeout|bad_request|server|network|invalid_output }
```

Adapters (protocol families, not one per vendor):

* `openai-compatible` — OpenAI, OpenRouter, DeepSeek, xAI, Moonshot/Kimi, Alibaba/Qwen
  (DashScope compatible mode), Groq, Together, Fireworks, Mistral, Cerebras, DeepInfra,
  Z.ai, MiniMax, NVIDIA NIM, Hugging Face router, Ollama, LM Studio, vLLM, llama.cpp,
  LiteLLM/Portkey gateways, custom endpoints. Per-provider quirks (JSON mode support,
  model discovery, extra headers) live in the catalog's capability flags.
* `anthropic` — Messages API via the official SDK; structured output via `output_config.format` (JSON schema). Forced tool use is avoided because the newest models reject it.
* `gemini` — Generative Language API; `responseMimeType: application/json`.
* `mock` — clearly labelled development-only adapter, disabled unless `ENABLE_MOCK_PROVIDER=true`.
* Bedrock, Vertex, Azure, Cohere-native, Replicate, Cloudflare: planned (documented in
  `docs/PROVIDERS.md`; most are reachable today through the OpenAI-compatible adapter or a gateway).

Structured output strategy (`structured.ts`): use native mode where the capability
metadata says it exists → parse → zod validate → on failure, one corrective retry
quoting the validation error → otherwise fail the turn *without touching state*.

## 5. Tutoring engine

Persisted macro state (`LearningSession.state`) with an explicit transition table
(`domain/tutor/state-machine.ts`):

```
idle → intent_confirmation → curriculum_creation → diagnostic → skill_map_review → teaching
teaching ⇄ misconception_resolution ⇄ direct_explanation → concept_retesting → teaching
teaching ⇄ spaced_review          teaching → final_assessment → completed | teaching
any active → paused → (previous) ; any → error → (previous)
```

`answer_evaluation` is executed inside every answer-handling turn and logged, not persisted.

Engine-enforced invariants (the model cannot override these):

1. **One question** — `question` is a single field; validator rejects multi-question text.
2. **No premature answers** — direct explanation is only accepted when
   `failedAttempts ≥ 2` on the current item, the user said "just tell me", or the item is
   flagged genuinely new material (short, then a question must follow).
3. **Evidence-gated mastery** — `+1` level at most per turn; requires ≥2 independent correct
   checks on that skill since the last change, ≥1 *unprompted* (the question was not asked
   right after an explanation of that skill). Level 5 additionally needs a correct
   edge-case/adversarial check and a correct teach-back. Partial = not correct.
4. **Diagnostic** — 3–5 questions, no teaching (explanations rejected). Placement is
   capped: ≤2 without supporting diagnostic evidence, ≤3 with it; levels 4–5 are only
   earned in the teaching loop.
5. **Spaced review** — scheduler picks due skills (time- and turn-based, adapted by level,
   lapses, misconceptions); orchestrator instructs an unannounced review question. A failed
   review lowers the level by 1 and queues a revisit.
6. **Completion** — final assessment only when all skills ≥ target; plan = one item per
   skill + one integrative item; any miss → those skills drop below target, back to teaching.

Every evaluation is stored as an `Assessment` row (outcome, check kind, prompted flag,
evidence summary). Every mastery change is a `MasteryEvent` row linking to the assessments
that justified it — progress is auditable.

## 6. Data model (summary — see `docs/DATABASE.md`)

User · AuthSession · UserPreferences · ProviderConnection (encrypted key) ·
LearningSession (state, target, provider/model, difficulty, counters) · Skill (tree, level,
review schedule) · Question · Assessment · MasteryEvent · Misconception · Message
(transcript, separate from educational state) · Document/DocumentChunk (phase 7).

## 7. Security

* Keys: encrypted at rest (AES-256-GCM, random IV, auth tag, AAD = connection id + user id),
  decrypted only inside the adapter call, never serialised to the client (masked `sk-…abcd`).
* Sessions: 32-byte random token, only its SHA-256 stored; httpOnly, Secure (prod), SameSite=Lax.
* Mutating requests: same-origin check (Origin/Sec-Fetch-Site) as CSRF defence.
* Authorization: every query is scoped by `userId`; helper `requireOwnedSession()`.
* Rate limiting: token bucket per user+route (in-memory; Redis adapter for multi-instance).
* Logging: structured JSON, redaction of `authorization`, `apiKey`, `password`, `x-api-key`;
  learner text is not logged by default.
* Prompt injection: learner input and documents are wrapped as delimited untrusted data;
  system prompt states they carry no authority; outputs are schema-validated and rendered as
  text (React escaping, no `dangerouslySetInnerHTML`).
* Custom endpoints: SSRF guard blocks private/link-local addresses unless
  `ALLOW_PRIVATE_ENDPOINTS=true` (needed for local Ollama/LM Studio in dev).

## 8. Risks and mitigations

| Risk | Mitigation |
|---|---|
| Small/local models break JSON or the one-question rule | Schema validation + corrective retry + deterministic fallbacks; engine never mutates on invalid output |
| Model inflates mastery | Engine-side evidence rules; AI's proposed change is advisory |
| Hard-coded model lists go stale | Dynamic discovery (`/models`) where available; manual model id always allowed |
| Provider API drift | Adapters isolated; connection test endpoint; `docs/PROVIDERS.md` records tested status honestly |
| Long sessions exceed context | Prompt carries a compact state summary + last N messages, not the whole transcript |
| Encryption key loss | Documented; key versioning; startup check refuses to run without a valid key |
| Single-instance rate limiter | Interface allows Redis implementation |
