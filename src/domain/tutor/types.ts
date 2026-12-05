/**
 * Core tutoring domain types. Framework-free: no Prisma, no Next.js.
 * A SessionSnap is the authoritative educational state the engine reasons over.
 */
import type { Expression } from "../personalities/personalities";

export const TUTOR_STATES = [
  "idle",
  "intent_confirmation",
  "topic_selection",
  "curriculum_creation",
  "diagnostic",
  "diagnostic_completed",
  "skill_map_review",
  "teaching",
  "answer_evaluation",
  "misconception_resolution",
  "direct_explanation",
  "concept_retesting",
  "spaced_review",
  "final_assessment",
  "completed",
  "paused",
  "saved",
  "error",
] as const;
export type TutorState = (typeof TUTOR_STATES)[number];

export const QUESTION_KINDS = [
  "recall",
  "predict",
  "explain",
  "apply",
  "find_flaw",
  "connect",
  "derive",
  "edge_case",
  "teach_back",
  "exercise",
  "integrative",
] as const;
export type QuestionKind = (typeof QUESTION_KINDS)[number];

export type Outcome = "correct" | "partial" | "incorrect";
export type QuestionPhase = "diagnostic" | "teaching" | "review" | "retest" | "final";

export const MASTERY_LABELS = [
  "unaware",
  "heard of it",
  "can follow along",
  "can do with help",
  "can do independently",
  "can teach it / handle edge cases",
] as const;

export interface SkillSnap {
  key: string;
  name: string;
  description: string | null;
  parentKey: string | null;
  order: number;
  level: number;
  placedLevel: number | null;
  lapses: number;
  lastCheckedAt: Date | null;
  lastSuccessAt: Date | null;
  nextReviewAt: Date | null;
  nextReviewTurn: number | null;
  reviewInterval: number; // minutes
}

export interface PendingQuestion {
  id: string | null; // null until persisted
  skillKeys: string[];
  phase: QuestionPhase;
  kind: QuestionKind;
  difficulty: number;
  text: string;
  scaffolded: boolean;
  failedAttempts: number;
}

export interface EvidenceSnap {
  id: string | null;
  questionId: string | null;
  skillKey: string;
  phase: QuestionPhase;
  checkKind: QuestionKind;
  difficulty: number;
  outcome: Outcome;
  prompted: boolean;
  evidenceSummary: string;
  createdAt: Date;
}

export interface MasteryEventSnap {
  skillKey: string;
  fromLevel: number;
  toLevel: number;
  reason: "placement" | "earned" | "review_failed" | "final_failed" | "deteriorated" | "import";
  assessmentIds: string[];
  note: string | null;
  createdAt: Date;
}

export interface MisconceptionSnap {
  id: string | null;
  skillKey: string;
  label: string;
  description: string;
  resolved: boolean;
}

export interface FinalItem {
  skillKeys: string[];
  integrative: boolean;
  outcome: Outcome | null;
  weakSkillKeys: string[];
}

export interface EngineNotes {
  revisit: string[]; // skills queued for revisit after failed review
  lastReviewTurn: number;
  justTellMe: boolean; // the current turn overrides Socratic mode
  completedBranches: string[];
}

export interface SessionSnap {
  state: TutorState;
  stateBeforePause: TutorState | null;
  topic: string | null;
  objective: string | null;
  target: 4 | 5;
  difficulty: number;
  activeBranch: string | null;
  focusSkillKey: string | null;
  turnCount: number;
  diagnosticAsked: number;
  diagnosticDone: boolean;
  finalPlan: FinalItem[] | null;
  skills: SkillSnap[];
  pending: PendingQuestion | null;
  evidence: EvidenceSnap[];
  events: MasteryEventSnap[];
  misconceptions: MisconceptionSnap[];
  coveredConcepts: string[];
  notes: EngineNotes;
}

export const emptyNotes = (): EngineNotes => ({ revisit: [], lastReviewTurn: 0, justTellMe: false, completedBranches: [] });

export type { Expression };
