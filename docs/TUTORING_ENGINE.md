# Tutoring engine

Code: `src/domain/tutor/` (pure TypeScript, no framework) and `src/server/tutor/` (orchestration and persistence).
Behavioural spec: the Jane Street `socratic-tutor` SKILL.md. This table maps each of its rules to where it is enforced.

| Spec rule | Enforcement |
|---|---|
| Guard: one-off questions get a normal answer; ambiguous intent → one short question | `intent` step (`IntentProposal`): `one_off` answers and stays `idle`; `ambiguous` → `intent_confirmation`; `tutoring` → curriculum |
| 4–10 concrete subskills; two-level tree for broad topics | `applyCurriculum` rejects other counts (corrective retry). Broad topics store branches as parent skills; `activeBranch` scopes all work |
| Diagnostic of 3–5 questions, one at a time, no teaching | `planTurn` diagnostic mode; `applyDiagnostic` rejects `explain`/`new_material` and completion before 3; forces completion at 5 |
| Show the skill map, propose a start, allow override | `applyPlacement` → `skill_map_review`; the next learner reply picks the start (`map_review` mode) |
| Levels 0–5 | `MASTERY_LABELS`; no other levels exist |
| Re-render the map after every level change | Turns that change a level set `showMap` and list `levelChanges`; the UI shows them inline and in the drawer |
| ONE question, nothing after it | `question` is a single field; `questionViolations` rejects several `?` or listed sub-questions; `mentor_message` must not end with a question |
| Wrong answer → narrower question; explain only after 2–3 failures, then re-test from another angle | `failedAttempts` per item; explanation allowed at ≥2 and **required** at ≥3; explaining moves to `direct_explanation → concept_retesting` and the re-test is marked *scaffolded* |
| Devil's advocate on correct answers | Instructed in the methodology prompt (`move: challenge`) |
| Short explanations only for new material | `new_material` capped at 700 characters and cannot be used to reveal a just-missed answer |
| Levels earned: ≥2 independent checks, ≥1 unprompted recall | `canRaise`: ≥2 correct answers to distinct questions since the last change, ≥1 not scaffolded, most recent check correct, +1 level per turn at most. The model can only *propose* |
| Vague/partial ≠ correct | `partial` never counts toward a raise and increments failed attempts |
| Level 5: edge case + teach-back | `canRaise` at 4→5 also requires a correct `edge_case` check, a correct `teach_back` check and a correct difficult application (difficulty ≥ 4) |
| Spaced review without warning; failure lowers the level | `pickReview` (turn and wall-clock schedules, adapted by level, lapses and open misconceptions) → unannounced review directive; a failed review means level −1, a lapse, a revisit queue entry and a focus switch |
| Completion only when all subskills reach the target (4, or 5 if requested) | `allAtTarget` → `final_assessment` with plan = one item per subskill + one integrative item |
| Final: pass → final map + weakest areas; fail → back to the loop | `applyFinalResult`: pass → `completed` (or next branch); fail → weak skills drop to target−1 and teaching resumes on them |
| Commands: show progress, harder/easier, just tell me, save state, resume from: | `parseCommand` (exact phrases, no AI call where none is needed) plus `user_intent` for natural phrasings |

## Placement cap (a deliberate interpretation)

3–5 diagnostic questions cannot produce two independent checks per subskill. Placement is therefore capped at **≤2
without a correct diagnostic answer on that subskill, ≤3 with one**. Levels 4–5 are only earned in the teaching loop.
This follows the spec's principle that mastery is demonstrated, never assumed. The trade-off is that experts spend a
few turns proving 4/5.

## Lifecycle of one learner message

1. Load the authoritative snapshot (skills, pending question, evidence, events, misconceptions). The transcript is
   used only as conversational context.
2. Run deterministic commands without an AI call.
3. `planTurn` computes directives: mode, whether evaluation is expected, whether a question is required or forbidden,
   explanation permission, the review skill, and the final item.
4. The prompt is assembled from methodology, personality (voice only), trust boundaries, field guide, directives and a
   state JSON.
5. `callStructured` → zod validation → `applyTurn` semantic validation. If anything is violated, one corrective retry
   names the violations. If that fails too, a 502 is returned with **no state change**.
6. `persist` writes state, skills, questions, assessments, mastery events, misconceptions and messages in one
   transaction, guarded by optimistic concurrency (`version`).
7. Engine follow-ups run as separate transactions (placement, final start, final result). If one fails, the next
   request finishes it first (`recover`).

## Audit trail

* `Assessment`: every evaluated answer, with outcome, check kind, difficulty, whether it was prompted, the evidence
  summary and an answer excerpt.
* `MasteryEvent`: every level change, with its reason (`placement`, `earned`, `review_failed`, `final_failed`,
  `deteriorated`, `import`). `earned` events list the assessment ids that justified them.
