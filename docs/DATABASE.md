# Database

PostgreSQL 16 via Prisma 6. Schema: `prisma/schema.prisma`; migrations in `prisma/migrations/`.

| Model | Purpose | Notes |
|---|---|---|
| `User` | account | scrypt password hash |
| `AuthSession` | login sessions | only `sha256(token)` is stored; the cookie holds the raw token |
| `UserPreferences` | theme, personality, animation, fonts, sound, default target/difficulty, default provider and model | synced across devices |
| `ProviderConnection` | a user's AI connection | `keyCipher/keyIv/keyTag/keyVersion` (AES-256-GCM, AAD = connection id + user id); `keyHint` is the only displayable part |
| `LearningSession` | one course/conversation | authoritative tutoring `state`, target, difficulty, focus, active branch, counters, final plan, engine notes, `version` for optimistic concurrency |
| `Skill` | subskill or branch (self-relation `parentId`) | level, placement, lapses, review schedule (`nextReviewAt`, `nextReviewTurn`, `reviewInterval`) |
| `Question` | every question asked | phase, kind, difficulty, `scaffolded`, `failedAttempts`, `resolved` |
| `Assessment` | every evaluated answer | the evidence ledger used by mastery rules |
| `MasteryEvent` | every level change | reason plus supporting assessment ids |
| `Misconception` | detected faulty beliefs | resolved flag and timestamp |
| `Message` | dialogue transcript | kept separate from educational state; `meta` holds render hints |

Not yet created: `UploadedDocument` and `DocumentChunk` (phase 7).

## Ownership and authorization

Every query on learning data or connections is scoped by `userId`, or reaches the data through a session owned by
that user (`loadSnap`, `ownedConnection`). A foreign id returns **404**, so ids can't be probed. Deleting a user
cascades to everything they own. Deleting a connection deletes its ciphertext; sessions keep their history and fall
back to the default connection.

## Indexes

`AuthSession(userId)`, `ProviderConnection(userId)`, `LearningSession(userId, lastActivityAt)`, `Skill(sessionId)`,
unique `Skill(sessionId, key)`, `Question(sessionId, askedAt)`, `Assessment(sessionId, skillKey, createdAt)`,
`MasteryEvent(sessionId, createdAt)`, `Misconception(sessionId)`, `Message(sessionId, createdAt)`.

## Commands

```bash
npm run db:migrate     # dev: create/apply migrations
npm run db:deploy      # prod: apply migrations
npx prisma studio      # inspect data locally
```
