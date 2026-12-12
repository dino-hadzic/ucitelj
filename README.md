# Učitelj — a Socratic learning RPG

A pixel-art dialogue with **Veyl**, an original hooded mentor who teaches you almost any subject by asking the right
questions. Underneath the retro presentation sits a strict tutoring engine implementing the
[Jane Street `socratic-tutor`](https://github.com/janestreet/agent_skills/blob/master/socratic-tutor/SKILL.md)
method: a diagnostic, a 0–5 skill map, one question at a time, evidence-gated mastery, spaced review and a final
assessment. It works with many AI providers.

> **The model proposes, the engine decides.** The AI writes questions, evaluations and dialogue. The engine validates
> every response and enforces the rules. Mastery only changes when recorded evidence supports it, and every change is
> auditable.

## Quick start (local)

The easiest way: run the launcher. It downloads what's missing (Node.js and a portable PostgreSQL), creates `.env`
with a fresh encryption key, migrates, builds and starts the app, and opens a setup page in your browser at
<http://127.0.0.1:3999>. You don't need Docker or admin/root rights.

| | Start | Full guide |
|---|---|---|
| **Windows** | Double-click `start.bat` | [docs/SETUP-WINDOWS.md](docs/SETUP-WINDOWS.md) |
| **Linux** (and macOS) | `./start.sh` | [docs/SETUP-LINUX.md](docs/SETUP-LINUX.md) |

Keep the launcher window open while you use the app. Closing it stops the app and the database.

<details>
<summary>Manual setup (Node ≥ 20.10 + Docker)</summary>

```bash
npm ci
cp .env.example .env
# generate the encryption key and paste it into APP_ENCRYPTION_KEY:
openssl rand -base64 32
docker compose up -d            # Postgres 16 on localhost:5433
npx prisma migrate deploy       # apply migrations
npm run dev                     # http://localhost:3000
```

</details>

Then:

1. Register an account.
2. Open **Settings → AI configuration → Add AI provider**. Pick a provider, paste a key (or point at a local server),
   then use **List models** and **Test**.
3. Go back to the dialogue and type *“Teach me …”*. A plain question (*“What is …?”*) gets a normal answer; a teaching
   request starts the course.

No key at hand? Set `ENABLE_MOCK_PROVIDER=true` in `.env`, choose **Development** mode in the launcher (production
refuses the mock), and add **Scripted mock (development only)**. It is a
deterministic script, not an AI, and is meant for trying the UI and the engine lifecycle.

## Using it

| You type | What happens |
|---|---|
| `What is a derivative?` | A normal answer. No quiz. |
| `Teach me derivatives` / `quiz me on…` / `help me master…` | Skill map (4–10 subskills), then a 3–5 question diagnostic, placement, then teaching. “Master” sets the target to 5/5. |
| `show progress` | The skill map (also in the **Progress** drawer). |
| `harder` / `easier` | Adjusts difficulty and replaces the current question. |
| `just tell me` | A direct explanation for this question only, followed by a re-test from a different angle. |
| `save state` | A portable, versioned text block. Paste it after `resume from:` (or use **Sessions → Resume from save**) on any device. |
| `pause` | Pauses; send anything to continue. |

Natural phrasings work too (“can we make this harder?”, “I already know this”). An “I already know this” claim
triggers a targeted check; it never raises a level by itself.

## Documentation

* [docs/SETUP-WINDOWS.md](docs/SETUP-WINDOWS.md) and [docs/SETUP-LINUX.md](docs/SETUP-LINUX.md): installation, launcher, using it on your phone, troubleshooting
* [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md): system design, invariants, security, risks
* [docs/TUTORING_ENGINE.md](docs/TUTORING_ENGINE.md): how the Socratic rules are enforced
* [docs/PROVIDERS.md](docs/PROVIDERS.md): provider integration guide and honest tested/untested status
* [docs/DATABASE.md](docs/DATABASE.md): schema and ownership rules
* [docs/TESTING.md](docs/TESTING.md): unit and end-to-end tests
* [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md): production deployment
* [docs/ROADMAP.md](docs/ROADMAP.md): phases and what is done, partial or planned
* `.env.example`: every environment variable, documented

## Scripts

`npm run dev` · `npm run build` · `npm start` · `npm test` (unit) · `npm run test:e2e` (needs a running server) ·
`npm run typecheck` · `npm run lint` · `npm run db:migrate`
