import type { TutorState } from "./types";

/**
 * Explicit tutoring lifecycle. The orchestrator may only move between states listed here.
 * `answer_evaluation`, `direct_explanation`, `curriculum_creation`, `diagnostic_completed`
 * and `saved` are transient (entered and left within a single request) but are part of the
 * table so every hop is validated and logged.
 */
const ACTIVE: TutorState[] = [
  "diagnostic",
  "skill_map_review",
  "teaching",
  "misconception_resolution",
  "concept_retesting",
  "spaced_review",
  "final_assessment",
];

export const TRANSITIONS: Record<TutorState, TutorState[]> = {
  idle: ["idle", "intent_confirmation", "topic_selection", "curriculum_creation", "error"],
  intent_confirmation: ["idle", "intent_confirmation", "curriculum_creation", "topic_selection", "error"],
  topic_selection: ["topic_selection", "curriculum_creation", "idle", "error"],
  curriculum_creation: ["diagnostic", "error", "idle"],
  diagnostic: ["diagnostic", "answer_evaluation", "diagnostic_completed", "paused", "error", "saved"],
  diagnostic_completed: ["skill_map_review", "error"],
  skill_map_review: ["skill_map_review", "teaching", "paused", "error", "saved"],
  teaching: [
    "teaching",
    "answer_evaluation",
    "misconception_resolution",
    "direct_explanation",
    "concept_retesting",
    "spaced_review",
    "final_assessment",
    "paused",
    "saved",
    "error",
  ],
  answer_evaluation: [
    "diagnostic",
    "diagnostic_completed",
    "teaching",
    "misconception_resolution",
    "direct_explanation",
    "concept_retesting",
    "spaced_review",
    "final_assessment",
    "completed",
    "error",
  ],
  misconception_resolution: [
    "misconception_resolution",
    "answer_evaluation",
    "direct_explanation",
    "teaching",
    "spaced_review",
    "concept_retesting",
    "paused",
    "saved",
    "error",
  ],
  direct_explanation: ["concept_retesting", "error"],
  concept_retesting: [
    "concept_retesting",
    "answer_evaluation",
    "teaching",
    "misconception_resolution",
    "direct_explanation",
    "spaced_review",
    "final_assessment",
    "paused",
    "saved",
    "error",
  ],
  spaced_review: [
    "spaced_review",
    "answer_evaluation",
    "teaching",
    "misconception_resolution",
    "direct_explanation",
    "concept_retesting",
    "final_assessment",
    "paused",
    "saved",
    "error",
  ],
  final_assessment: ["final_assessment", "answer_evaluation", "teaching", "completed", "paused", "saved", "error"],
  completed: ["completed", "curriculum_creation", "saved", "diagnostic"],
  paused: [...ACTIVE, "paused"],
  saved: [...ACTIVE, "completed", "saved"],
  error: [...ACTIVE, "idle", "error"],
};

export class InvalidTransitionError extends Error {
  constructor(
    public from: TutorState,
    public to: TutorState,
  ) {
    super(`Invalid tutoring state transition ${from} → ${to}`);
  }
}

export function canTransition(from: TutorState, to: TutorState): boolean {
  return TRANSITIONS[from]?.includes(to) ?? false;
}

/** Validate a path of hops (e.g. teaching → answer_evaluation → misconception_resolution). */
export function assertPath(path: TutorState[]): void {
  for (let i = 1; i < path.length; i++) {
    if (!canTransition(path[i - 1], path[i])) throw new InvalidTransitionError(path[i - 1], path[i]);
  }
}

export const isActiveLearningState = (s: TutorState) => ACTIVE.includes(s);
export const isTeachingLoopState = (s: TutorState) =>
  s === "teaching" || s === "misconception_resolution" || s === "concept_retesting" || s === "spaced_review";
