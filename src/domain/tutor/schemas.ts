import { z } from "zod";
import { EXPRESSIONS } from "../personalities/personalities";
import { QUESTION_KINDS } from "./types";

/**
 * Canonical AI proposal schemas (schema_version 1). The model fills these; the engine
 * validates and decides. Fields are kept flat and nullable rather than optional so the same
 * schema works with strict structured-output providers.
 */
export const SCHEMA_VERSION = "1";

const expression = z.enum(EXPRESSIONS).catch("speaking");
const skillKey = z.string().trim().min(1).max(32);

export const QuestionSpec = z.object({
  text: z.string().trim().min(3).max(2000),
  skill_key: skillKey,
  kind: z.enum(QUESTION_KINDS).catch("explain"),
  difficulty: z.coerce.number().int().min(1).max(5).catch(3),
});
export type QuestionSpec = z.infer<typeof QuestionSpec>;

export const IntentProposal = z.object({
  intent: z.enum(["one_off", "tutoring", "ambiguous", "chat"]),
  topic: z.string().trim().max(200).nullable().catch(null),
  objective: z.string().trim().max(500).nullable().catch(null),
  full_mastery: z.boolean().catch(false),
  mentor_message: z.string().trim().max(6000),
  mentor_expression: expression,
});
export type IntentProposal = z.infer<typeof IntentProposal>;

export const CurriculumProposal = z.object({
  topic: z.string().trim().min(1).max(200),
  broad: z.boolean(),
  branches: z
    .array(
      z.object({
        key: skillKey,
        name: z.string().trim().min(1).max(80),
        subskills: z
          .array(z.object({ key: skillKey, name: z.string().trim().min(1).max(80), description: z.string().trim().max(300).catch("") }))
          .min(1)
          .max(10),
      }),
    )
    .min(1)
    .max(8),
  mentor_message: z.string().trim().min(1).max(3000),
  mentor_expression: expression,
  first_question: QuestionSpec,
});
export type CurriculumProposal = z.infer<typeof CurriculumProposal>;

export const PlacementProposal = z.object({
  placements: z.array(z.object({ skill_key: skillKey, level: z.coerce.number().int().min(0).max(5), evidence: z.string().max(500).catch("") })),
  proposed_focus: skillKey,
  mentor_message: z.string().trim().min(1).max(3000),
  mentor_expression: expression,
});
export type PlacementProposal = z.infer<typeof PlacementProposal>;

export const USER_INTENTS = [
  "answer",
  "question_to_mentor",
  "skip_claim",
  "request_harder",
  "request_easier",
  "request_explanation",
  "request_progress",
  "request_save",
  "request_pause",
  "accept_or_choose_start",
  "off_topic",
  "other",
] as const;

export const MOVES = [
  "diagnostic",
  "probe",
  "challenge",
  "advance",
  "explain",
  "new_material",
  "review",
  "final_item",
  "answer_side_question",
  "acknowledge",
  "summary",
] as const;
export type Move = (typeof MOVES)[number];

export const TurnProposal = z.object({
  user_intent: z.enum(USER_INTENTS).catch("other"),
  evaluation: z
    .object({
      outcome: z.enum(["correct", "partial", "incorrect"]),
      evidence_summary: z.string().trim().min(1).max(800),
      misconception: z.object({ label: z.string().trim().min(1).max(120), description: z.string().trim().max(400).catch("") }).nullable().catch(null),
      resolved_misconceptions: z.array(z.string().max(120)).max(10).catch([]),
      weak_skill_keys: z.array(skillKey).max(10).catch([]),
    })
    .nullable(),
  move: z.enum(MOVES).catch("acknowledge"),
  mentor_message: z.string().trim().max(4000),
  mentor_expression: expression,
  question: QuestionSpec.nullable(),
  proposed_level_change: z.object({ skill_key: skillKey, to_level: z.coerce.number().int().min(0).max(5), reason: z.string().max(400) }).nullable(),
  diagnostic_complete: z.boolean().catch(false),
  covered_concepts: z.array(z.string().max(80)).max(10).catch([]),
});
export type TurnProposal = z.infer<typeof TurnProposal>;
