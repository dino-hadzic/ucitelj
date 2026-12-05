# Testing

## Unit tests (Vitest)

```bash
npm test
```

* `src/domain/tutor/engine.test.ts` (25 tests): mastery rules (independence, unprompted recall, partial answers,
  level 5), explanation gating (rejected before 2 failures, forced at 3), narrowed follow-ups, the one-question
  check, rejected/accepted raises, single-step changes, unannounced review and level drop on failure, entering the
  final assessment, diagnostic min/max and no-teaching, placement caps, curriculum shape, final pass/fail, commands,
  export round-trip, state transitions, block-bar rendering.
* `src/server/server.test.ts` (5 tests): AES-GCM round trip and AAD binding, log redaction, JSON extraction, strict
  schema generation, SSRF guard.

## End-to-end lifecycle (`test/e2e/lifecycle.mjs`)

This drives the real HTTP API: register → connection (key masking) → connection test → one-off question → tutoring
request → diagnostic → placement → teaching → wrong-answer gating → mastery → spaced review → final assessment →
completion → save/import → cross-user authorization.

```bash
# terminal 1 (mock provider enabled, rate limit raised for the scripted run)
ENABLE_MOCK_PROVIDER=true RATE_LIMIT_TURNS_PER_MINUTE=2000 npm run dev
# terminal 2
npm run test:e2e                                               # scripted mock, full lifecycle
node test/e2e/lifecycle.mjs --provider ollama --model llama3.1:latest --turns 4   # real local model
```

## Results recorded during development (2026-12-05)

| Suite | Result |
|---|---|
| Unit | 30/30 passed |
| E2E, mock provider | all checks passed (full lifecycle, 8 earned raises each citing ≥2 assessments, 5-item final for 4 subskills, completion) |
| E2E, Ollama 0.3.14 + llama3.1 8B | partial: connection, one-off answer, intent and authorization passed; curriculum and diagnostic turns succeeded only intermittently because the model breaks the JSON contract; every failure was rejected without state corruption |
| `next build` | passes |
| Client-bundle scan | no encryption key, no server code, no browser storage of secrets |
| Visual check (headless Chrome, desktop 1366×860 and mobile 390×844) | dialogue, progress drawer, themes, readable font, settings, sessions; no console errors |

Not yet tested: real calls to OpenAI, Anthropic, Gemini and the other hosted providers (no keys were available),
provider timeout and rate-limit paths against real services, tablet breakpoints, screen-reader walkthroughs.
