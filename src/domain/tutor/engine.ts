/**
 * The tutoring engine: decides what the model must do this turn (planTurn) and validates /
 * applies the model's proposal (applyTurn, applyCurriculum, applyPlacement). Pure functions —
 * persistence is the orchestrator's job.
 */
import { canLower, canRaise, capPlacement, evidenceSinceChange } from "./mastery";
import { pickReview, scheduleAfterLapse, scheduleAfterSuccess } from "./review";
import { activeLeaves } from "./skill-map";
import type { CurriculumProposal, PlacementProposal, QuestionSpec, TurnProposal } from "./schemas";
import { assertPath } from "./state-machine";
import type {
  EvidenceSnap,
  FinalItem,
  MasteryEventSnap,
  MisconceptionSnap,
  Outcome,
  PendingQuestion,
  QuestionPhase,
  SessionSnap,
  SkillSnap,
  TutorState,
} from "./types";
import type { CommandName } from "./commands";

export const DIAGNOSTIC_MIN = 3;
export const DIAGNOSTIC_MAX = 5;
export const EXPLAIN_AFTER_FAILS = 2; // explanation becomes allowed
export const MUST_EXPLAIN_AFTER_FAILS = 3; // explanation becomes mandatory
export const NEW_MATERIAL_MAX_CHARS = 700;

export type TurnMode = "diagnostic" | "map_review" | "teaching" | "final" | "final_result" | "branch_start";

export interface Directives {
  mode: TurnMode;
  expectEvaluation: boolean;
  requireQuestion: boolean;
  forbidQuestion: boolean;
  allowExplanation: boolean;
  mustExplain: boolean;
  justTellMe: boolean;
  replaceQuestion: boolean;
  reviewSkillKey: string | null;
  focusSkillKey: string | null;
  finalItemIndex: number | null;
  finalPassed: boolean | null;
  diagnosticMayFinish: boolean;
  diagnosticMustFinish: boolean;
  instructions: string[];
}

// ---------------------------------------------------------------- helpers

const clone = <T>(v: T): T => structuredClone(v);

export function nextFocus(snap: SessionSnap): string | null {
  const leaves = activeLeaves(snap);
  const queued = snap.notes.revisit.find((k) => leaves.some((l) => l.key === k && l.level < snap.target));
  if (queued) return queued;
  return leaves.find((l) => l.level < snap.target)?.key ?? null;
}

export function allAtTarget(snap: SessionSnap): boolean {
  const leaves = activeLeaves(snap);
  return leaves.length > 0 && leaves.every((l) => l.level >= snap.target);
}

export function buildFinalPlan(snap: SessionSnap): FinalItem[] {
  const leaves = activeLeaves(snap);
  return [
    ...leaves.map((l) => ({ skillKeys: [l.key], integrative: false, outcome: null, weakSkillKeys: [] })),
    { skillKeys: leaves.map((l) => l.key), integrative: true, outcome: null, weakSkillKeys: [] },
  ];
}

const nextFinalIndex = (plan: FinalItem[] | null) => (plan ? plan.findIndex((i) => i.outcome === null) : -1);

/** Rough single-question check: at most one '?' and no enumerated sub-questions. */
export function questionViolations(text: string): string[] {
  const v: string[] = [];
  const marks = (text.match(/\?/g) ?? []).length;
  if (marks > 1) v.push("question must contain exactly one question (found several question marks)");
  if (/(^|\n)\s*(\(?[a-d1-4][).]|[-*•])\s+\S.*\?/m.test(text) && marks > 0 && /\n/.test(text))
    v.push("question must not contain a list of sub-questions");
  if (/\b(hint|for example, the answer)\s*:/i.test(text)) v.push("do not add hints or example answers to the question");
  return v;
}

// ---------------------------------------------------------------- planning

export function planTurn(snap: SessionSnap, opts: { command?: CommandName | null; now: Date }): Directives {
  const d: Directives = {
    mode: "teaching",
    expectEvaluation: false,
    requireQuestion: true,
    forbidQuestion: false,
    allowExplanation: false,
    mustExplain: false,
    justTellMe: opts.command === "just_tell_me",
    replaceQuestion: opts.command === "harder" || opts.command === "easier",
    reviewSkillKey: null,
    focusSkillKey: snap.focusSkillKey,
    finalItemIndex: null,
    finalPassed: null,
    diagnosticMayFinish: false,
    diagnosticMustFinish: false,
    instructions: [],
  };
  const pending = snap.pending;
  d.expectEvaluation = !!pending && !d.justTellMe && !d.replaceQuestion;

  if (snap.state === "diagnostic") {
    d.mode = "diagnostic";
    d.diagnosticMayFinish = snap.diagnosticAsked >= DIAGNOSTIC_MIN;
    d.diagnosticMustFinish = snap.diagnosticAsked >= DIAGNOSTIC_MAX;
    d.requireQuestion = !d.diagnosticMustFinish;
    d.forbidQuestion = d.diagnosticMustFinish;
    d.justTellMe = false; // no teaching before the diagnostic is complete
    d.instructions.push(
      `DIAGNOSTIC in progress: ${snap.diagnosticAsked} of ${DIAGNOSTIC_MIN}-${DIAGNOSTIC_MAX} questions asked.`,
      "Evaluate the answer silently and briefly acknowledge it WITHOUT teaching, correcting, or revealing the right answer.",
      d.diagnosticMustFinish
        ? "This was the last diagnostic question: set diagnostic_complete=true and question=null."
        : d.diagnosticMayFinish
          ? "You may set diagnostic_complete=true (question=null) if you can now place the learner on every subskill; otherwise ask the next, harder probing question on a not-yet-probed subskill."
          : "Ask the next diagnostic question, spanning easy → hard and covering different subskills. diagnostic_complete must be false.",
    );
    if (opts.command === "just_tell_me") d.instructions.push("The learner asked to be told — explain that you will teach right after these few placement questions.");
    return d;
  }

  if (snap.state === "skill_map_review") {
    d.mode = "map_review";
    d.expectEvaluation = false;
    d.instructions.push(
      "The learner has seen the skill map and your proposed starting point. If they accept, start there; if they name another subskill, start there instead.",
      "Ask the first teaching question for the chosen subskill (question.skill_key = chosen subskill).",
    );
    return d;
  }

  if (snap.state === "final_assessment") {
    d.mode = "final";
    const idx = nextFinalIndex(snap.finalPlan);
    d.finalItemIndex = idx;
    const remainingAfterThis = snap.finalPlan ? snap.finalPlan.filter((i) => i.outcome === null).length - (pending ? 1 : 0) : 0;
    d.justTellMe = false;
    d.replaceQuestion = false;
    d.expectEvaluation = !!pending;
    if (!pending) d.instructions.push("Every subskill has reached the target level. Announce, in one or two sentences, that a final mixed assessment begins now: one question per subskill plus one integrative problem.");
    if (remainingAfterThis <= 0 && pending) {
      d.requireQuestion = false;
      d.forbidQuestion = true;
      d.instructions.push("FINAL ASSESSMENT: this answers the last item. Evaluate it strictly (partial = not passed). Do not ask another question; set question=null. Do not reveal the overall result yet.");
    } else {
      const item = snap.finalPlan?.[pending ? idx + 1 : idx];
      d.instructions.push(
        "FINAL ASSESSMENT in progress. No hints, no teaching, no second attempts. Evaluate the previous answer strictly (partial = not passed) and give at most one sentence of neutral acknowledgement.",
        item
          ? item.integrative
            ? `Next item: ONE integrative transfer problem connecting these subskills: ${item.skillKeys.join(", ")} (kind=integrative, skill_key = the most central one).`
            : `Next item: one transfer question on subskill ${item.skillKeys[0]} (not memorisation).`
          : "Ask the next final item.",
      );
    }
    return d;
  }

  // ---- teaching loop
  const fails = pending?.failedAttempts ?? 0;
  d.allowExplanation = d.justTellMe || fails >= EXPLAIN_AFTER_FAILS;
  d.mustExplain = !d.justTellMe && fails >= MUST_EXPLAIN_AFTER_FAILS;
  const review = !d.justTellMe && !d.replaceQuestion && fails === 0 ? pickReview(snap, opts.now) : null;
  d.reviewSkillKey = review?.key ?? null;

  if (d.justTellMe) {
    d.instructions.push(
      "The learner said \"just tell me\": explain the answer to the pending question directly and concisely (move=explain), then immediately ask ONE question that re-tests the same idea from a different angle. This overrides Socratic mode for this question only.",
    );
  } else if (d.replaceQuestion) {
    d.instructions.push(
      `The learner asked for ${opts.command === "harder" ? "a HARDER" : "an EASIER"} question. Do not evaluate; replace the pending question with one at difficulty ${snap.difficulty} on the same subskill.`,
    );
  } else if (d.mustExplain) {
    d.instructions.push(
      `The learner has failed this item ${fails} times. Now explain directly in a few sentences (move=explain), then immediately re-test the same idea from a different angle with ONE question.`,
    );
  } else if (fails > 0 && fails < EXPLAIN_AFTER_FAILS) {
    d.instructions.push(
      "The learner is working through a misconception. If they are still wrong: do NOT give the answer; ask a narrower question that exposes the contradiction in their reasoning (move=probe).",
    );
  } else if (fails >= EXPLAIN_AFTER_FAILS) {
    d.instructions.push("Explanation is now permitted if the learner is still stuck (move=explain, followed by a re-test question from a different angle). Otherwise keep probing.");
  }
  if (review) {
    d.instructions.push(
      `After handling the answer, ask an UNANNOUNCED spaced-review question on earlier subskill ${review.key} ("${review.name}", level ${review.level}). Do not say it is a review. move=review, question.skill_key=${review.key}.`,
    );
  } else if (!d.justTellMe && !d.replaceQuestion) {
    d.instructions.push(`Current focus subskill: ${snap.focusSkillKey ?? "(none)"}. Target level ${snap.target}/5. Difficulty preference ${snap.difficulty}/5.`);
  }
  return d;
}

// ---------------------------------------------------------------- applying a turn

export interface TurnResult {
  snap: SessionSnap;
  violations: string[];
  path: TutorState[];
  newEvidence: EvidenceSnap[];
  newEvents: MasteryEventSnap[];
  newMisconceptions: MisconceptionSnap[];
  resolvedMisconceptionLabels: string[];
  newQuestion: PendingQuestion | null;
  resolvedQuestion: boolean;
  rejectedChange: string | null;
  showMap: boolean;
  exportState: boolean;
  followUp: "placement" | "final_start" | "final_result" | "branch_start" | null;
}

export function applyTurn(
  snap0: SessionSnap,
  d: Directives,
  p: TurnProposal,
  ctx: { now: Date; answer: string },
): TurnResult {
  const snap = clone(snap0);
  const v: string[] = [];
  const path: TutorState[] = [snap0.state];
  const r: TurnResult = {
    snap,
    violations: v,
    path,
    newEvidence: [],
    newEvents: [],
    newMisconceptions: [],
    resolvedMisconceptionLabels: [],
    newQuestion: null,
    resolvedQuestion: false,
    rejectedChange: null,
    showMap: false,
    exportState: false,
    followUp: null,
  };
  const skill = (k: string) => snap.skills.find((s) => s.key === k);
  const leafKeys = new Set(activeLeaves(snap).map((s) => s.key));
  const pending = snap0.pending;

  // ---- natural-language commands detected by the model
  if (p.user_intent === "request_harder") snap.difficulty = Math.min(5, snap.difficulty + 1);
  if (p.user_intent === "request_easier") snap.difficulty = Math.max(1, snap.difficulty - 1);
  if (p.user_intent === "request_progress") r.showMap = true;
  if (p.user_intent === "request_save") r.exportState = true;
  const nlJustTellMe = p.user_intent === "request_explanation" && d.mode === "teaching";
  const explanationAllowed = d.allowExplanation || nlJustTellMe;

  // ---- structural checks on the proposed question
  if (p.question) {
    v.push(...questionViolations(p.question.text));
    if (!skill(p.question.skill_key)) v.push(`question.skill_key "${p.question.skill_key}" is not a known subskill key`);
  }
  if (d.requireQuestion && !p.question && !(d.mode === "diagnostic" && p.diagnostic_complete && d.diagnosticMayFinish) && p.user_intent !== "request_pause")
    v.push("a question is required this turn");
  if (d.forbidQuestion && p.question) p.question = null; // harmless: drop it rather than retry
  if (/\?\s*$/.test(p.mentor_message) && p.question) v.push("mentor_message must not end with a question; put the single question in `question`");

  // ---- evaluate the answer to the pending question
  let outcome: Outcome | null = null;
  const answering = d.expectEvaluation && pending && p.user_intent === "answer";
  if (d.expectEvaluation && pending && p.user_intent === "answer" && !p.evaluation) v.push("evaluation is required: the learner answered the pending question");
  if (answering && p.evaluation) {
    path.push("answer_evaluation");
    outcome = p.evaluation.outcome;
    for (const key of pending.skillKeys) {
      if (!skill(key)) continue;
      const ev: EvidenceSnap = {
        id: null,
        questionId: pending.id,
        skillKey: key,
        phase: pending.phase,
        checkKind: pending.kind,
        difficulty: pending.difficulty,
        outcome,
        prompted: pending.scaffolded,
        evidenceSummary: p.evaluation.evidence_summary,
        createdAt: ctx.now,
      };
      snap.evidence.push(ev);
      r.newEvidence.push(ev);
      const s = skill(key)!;
      s.lastCheckedAt = ctx.now;
      if (outcome === "correct") s.lastSuccessAt = ctx.now;
    }
    const mis = p.evaluation.misconception;
    const misKey = pending.skillKeys[0];
    if (mis && outcome !== "correct" && !snap.misconceptions.some((m) => !m.resolved && m.label.toLowerCase() === mis.label.toLowerCase())) {
      const m: MisconceptionSnap = { id: null, skillKey: misKey, label: mis.label, description: mis.description, resolved: false };
      snap.misconceptions.push(m);
      r.newMisconceptions.push(m);
    }
    for (const label of p.evaluation.resolved_misconceptions) {
      const m = snap.misconceptions.find((x) => !x.resolved && x.label.toLowerCase() === label.toLowerCase());
      if (m && outcome === "correct") {
        m.resolved = true;
        r.resolvedMisconceptionLabels.push(m.label);
      }
    }
  }

  // ---- mode-specific rules
  switch (d.mode) {
    case "diagnostic":
      applyDiagnostic(snap, d, p, r, v);
      break;
    case "map_review":
      if (p.question && !leafKeys.has(p.question.skill_key)) v.push("the first teaching question must target a subskill of the active branch");
      if (p.question) {
        snap.focusSkillKey = p.question.skill_key;
        r.newQuestion = mkQuestion(p.question, "teaching", false, 0);
        path.push("teaching");
      }
      break;
    case "final":
      applyFinal(snap, d, p, r, v, outcome);
      break;
    default:
      applyTeaching(snap, snap0, d, p, r, v, outcome, explanationAllowed, nlJustTellMe, ctx.now);
  }

  if (p.user_intent === "request_pause" && v.length === 0) {
    snap.stateBeforePause = path[path.length - 1];
    path.push("paused");
  }

  if (v.length === 0) {
    snap.state = path[path.length - 1];
    try {
      assertPath(path);
    } catch (e) {
      v.push((e as Error).message);
    }
    if (r.newQuestion) {
      snap.pending = r.newQuestion;
      if (r.newQuestion.phase === "diagnostic") snap.diagnosticAsked += 1;
    } else if (r.resolvedQuestion) snap.pending = null;
    snap.turnCount += 1;
    for (const c of p.covered_concepts) if (!snap.coveredConcepts.includes(c)) snap.coveredConcepts.push(c);
    snap.coveredConcepts = snap.coveredConcepts.slice(-200);
    snap.notes.justTellMe = false;
  }
  return r;
}

function mkQuestion(q: QuestionSpec, phase: QuestionPhase, scaffolded: boolean, failedAttempts: number, skillKeys?: string[]): PendingQuestion {
  return { id: null, skillKeys: skillKeys ?? [q.skill_key], phase, kind: q.kind, difficulty: q.difficulty, text: q.text, scaffolded, failedAttempts };
}

function applyDiagnostic(snap: SessionSnap, d: Directives, p: TurnProposal, r: TurnResult, v: string[]) {
  if (p.move === "explain" || p.move === "new_material") v.push("no teaching or explanations are allowed during the diagnostic");
  if (p.diagnostic_complete && !d.diagnosticMayFinish) v.push(`the diagnostic needs at least ${DIAGNOSTIC_MIN} questions before it can complete`);
  const finish = d.diagnosticMustFinish || (p.diagnostic_complete && d.diagnosticMayFinish);
  if (finish) {
    r.resolvedQuestion = true;
    snap.diagnosticDone = true;
    r.path.push("diagnostic_completed");
    r.followUp = "placement";
  } else if (p.question) {
    r.newQuestion = mkQuestion(p.question, "diagnostic", false, 0);
    r.path.push("diagnostic");
  }
}

function applyFinal(snap: SessionSnap, d: Directives, p: TurnProposal, r: TurnResult, v: string[], outcome: Outcome | null) {
  if (p.move === "explain" || p.move === "new_material") v.push("no teaching during the final assessment");
  const plan = snap.finalPlan ?? [];
  const idx = d.finalItemIndex ?? -1;
  if (snap.pending && outcome && idx >= 0 && plan[idx]) {
    plan[idx].outcome = outcome;
    plan[idx].weakSkillKeys =
      outcome === "correct" ? [] : (p.evaluation?.weak_skill_keys.filter((k) => plan[idx].skillKeys.includes(k)) ?? []);
    if (outcome !== "correct" && plan[idx].weakSkillKeys.length === 0) plan[idx].weakSkillKeys = plan[idx].skillKeys.slice(0, plan[idx].integrative ? plan[idx].skillKeys.length : 1);
  }
  const next = plan.findIndex((i) => i.outcome === null);
  if (next === -1) {
    r.resolvedQuestion = true;
    r.followUp = "final_result";
    r.path.push("final_assessment");
    return;
  }
  if (!p.question) return; // violation already recorded by requireQuestion
  const item = plan[next];
  if (!item.integrative && p.question.skill_key !== item.skillKeys[0]) v.push(`final item must target subskill ${item.skillKeys[0]}`);
  r.newQuestion = mkQuestion(p.question, "final", false, 0, item.skillKeys);
  if (item.integrative) r.newQuestion.kind = "integrative";
  r.path.push("final_assessment");
}

function applyTeaching(
  snap: SessionSnap,
  snap0: SessionSnap,
  d: Directives,
  p: TurnProposal,
  r: TurnResult,
  v: string[],
  outcome: Outcome | null,
  explanationAllowed: boolean,
  nlJustTellMe: boolean,
  now: Date,
) {
  const pending = snap0.pending;
  const skill = (k: string) => snap.skills.find((s) => s.key === k);

  // Rule 3: no premature answers.
  if (p.move === "explain" && !explanationAllowed)
    v.push(`direct explanation is not allowed yet (failed attempts: ${pending?.failedAttempts ?? 0}); ask a narrower question instead`);
  if (d.mustExplain && outcome !== "correct" && p.move !== "explain") v.push("the learner has failed repeatedly: explain directly now, then re-test");
  if (p.move === "new_material") {
    if (p.mentor_message.length > NEW_MATERIAL_MAX_CHARS) v.push("new-material explanations must be short (a few sentences)");
    if (outcome && outcome !== "correct" && !explanationAllowed) v.push("do not use new material to reveal the answer the learner just missed");
  }
  if (d.reviewSkillKey && p.question && p.question.skill_key !== d.reviewSkillKey && !(outcome && outcome !== "correct"))
    v.push(`the next question must be the review question on ${d.reviewSkillKey}`);

  // Failed-attempt bookkeeping on the current item.
  let failed = pending?.failedAttempts ?? 0;
  if (outcome === "incorrect" || outcome === "partial") failed += 1;
  if (outcome === "correct") {
    failed = 0;
    r.resolvedQuestion = true;
  }

  // Spaced review result.
  if (pending?.phase === "review" && outcome) {
    const s = skill(pending.skillKeys[0]);
    if (s) {
      if (outcome === "correct") Object.assign(s, scheduleAfterSuccess(s, snap.turnCount, now, openMis(snap, s.key)));
      else {
        const from = s.level;
        Object.assign(s, scheduleAfterLapse(s, snap.turnCount, now));
        if (from > 0) {
          s.level = from - 1;
          const ev: MasteryEventSnap = { skillKey: s.key, fromLevel: from, toLevel: s.level, reason: "review_failed", assessmentIds: [], note: "Failed an unannounced review.", createdAt: now };
          snap.events.push(ev);
          r.newEvents.push(ev);
          r.showMap = true;
        }
        if (!snap.notes.revisit.includes(s.key)) snap.notes.revisit.push(s.key);
        snap.focusSkillKey = s.key;
        failed = 0; // the review item itself is closed; revisit restarts on the skill
        r.resolvedQuestion = true;
      }
    }
    snap.notes.lastReviewTurn = snap.turnCount;
  } else if (outcome === "correct" && pending) {
    for (const k of pending.skillKeys) {
      const s = skill(k);
      if (s && s.level >= 2) Object.assign(s, scheduleAfterSuccess(s, snap.turnCount, now, openMis(snap, k)));
    }
  }

  // Mastery change proposed by the model, validated by the engine.
  const change = p.proposed_level_change;
  if (change) {
    const s = skill(change.skill_key);
    if (!s) r.rejectedChange = `unknown skill ${change.skill_key}`;
    else if (change.to_level === s.level + 1) {
      const ev = evidenceSinceChange(s.key, snap);
      const dec = canRaise(s, ev);
      if (dec.ok) {
        const e: MasteryEventSnap = { skillKey: s.key, fromLevel: s.level, toLevel: s.level + 1, reason: "earned", assessmentIds: dec.supporting.map((x) => x.id).filter(Boolean) as string[], note: change.reason.slice(0, 400), createdAt: now };
        // assessment ids of evidence created this turn are filled in by the orchestrator after insert
        (e as MasteryEventSnap & { supporting?: EvidenceSnap[] }).supporting = dec.supporting;
        s.level += 1;
        snap.events.push(e);
        r.newEvents.push(e);
        r.showMap = true;
        Object.assign(s, scheduleAfterSuccess(s, snap.turnCount, now, openMis(snap, s.key)));
        snap.notes.revisit = snap.notes.revisit.filter((k) => !(k === s.key && s.level >= snap.target));
      } else r.rejectedChange = `raise of ${s.key} to ${change.to_level} rejected: ${dec.reasons.join("; ")}`;
    } else if (change.to_level === s.level - 1) {
      if (canLower(s, evidenceSinceChange(s.key, snap))) {
        const e: MasteryEventSnap = { skillKey: s.key, fromLevel: s.level, toLevel: s.level - 1, reason: "deteriorated", assessmentIds: [], note: change.reason.slice(0, 400), createdAt: now };
        s.level -= 1;
        snap.events.push(e);
        r.newEvents.push(e);
        r.showMap = true;
      } else r.rejectedChange = `lowering ${s.key} rejected: no recent failed check`;
    } else if (change.to_level !== s.level) r.rejectedChange = `level changes are one step at a time (${s.key}: ${s.level} → ${change.to_level} rejected)`;
  }

  // Focus management and completion.
  if (snap.focusSkillKey && (skill(snap.focusSkillKey)?.level ?? 0) >= snap.target) {
    snap.notes.revisit = snap.notes.revisit.filter((k) => k !== snap.focusSkillKey);
    snap.focusSkillKey = nextFocus(snap);
  }
  if (!snap.focusSkillKey) snap.focusSkillKey = nextFocus(snap);

  if (allAtTarget(snap)) {
    snap.finalPlan = buildFinalPlan(snap);
    r.resolvedQuestion = true;
    r.followUp = "final_start";
    r.path.push("final_assessment");
    return;
  }

  // The next question.
  if (!p.question) {
    r.path.push(snap0.state === "paused" ? "teaching" : stateFor(snap0.state, pending, outcome));
    return;
  }
  const explained = p.move === "explain" || (p.move === "new_material" && !!outcome) || d.justTellMe || nlJustTellMe;
  const sameSkill = pending?.skillKeys.includes(p.question.skill_key) ?? false;
  const isReview = !!d.reviewSkillKey && p.question.skill_key === d.reviewSkillKey;
  const narrowedFollowUp = outcome !== null && outcome !== "correct" && sameSkill && !explained;
  const scaffolded = explained || narrowedFollowUp;
  const carriedFails = explained ? 0 : narrowedFollowUp ? failed : sameSkill && !outcome ? (pending?.failedAttempts ?? 0) : 0;
  const phase: QuestionPhase = isReview ? "review" : explained ? "retest" : "teaching";
  r.newQuestion = mkQuestion(p.question, phase, scaffolded, carriedFails);
  if (outcome === "correct" || explained || isReview || d.replaceQuestion) r.resolvedQuestion = true;

  if (explained) r.path.push("direct_explanation", "concept_retesting");
  else if (isReview) r.path.push("spaced_review");
  else if (narrowedFollowUp) r.path.push("misconception_resolution");
  else r.path.push("teaching");
}

function stateFor(prev: TutorState, pending: PendingQuestion | null, outcome: Outcome | null): TutorState {
  if (outcome && outcome !== "correct") return "misconception_resolution";
  if (pending?.phase === "review" && !outcome) return "spaced_review";
  if (prev === "concept_retesting" && !outcome) return "concept_retesting";
  return prev === "misconception_resolution" && !outcome ? "misconception_resolution" : "teaching";
}

const openMis = (snap: SessionSnap, key: string) => snap.misconceptions.filter((m) => m.skillKey === key && !m.resolved).length;

// ---------------------------------------------------------------- curriculum, placement, final result

export interface CurriculumResult {
  violations: string[];
  skills: SkillSnap[];
  activeBranch: string | null;
  firstQuestion: PendingQuestion | null;
}

export function applyCurriculum(p: CurriculumProposal): CurriculumResult {
  const v: string[] = [];
  const keys = new Set<string>();
  const norm = (k: string) => k.toLowerCase().replace(/[^a-z0-9_-]/g, "").slice(0, 24);
  const skills: SkillSnap[] = [];
  const base = (key: string, name: string, description: string | null, parentKey: string | null, order: number): SkillSnap => ({
    key, name, description, parentKey, order, level: 0, placedLevel: null, lapses: 0, lastCheckedAt: null, lastSuccessAt: null, nextReviewAt: null, nextReviewTurn: null, reviewInterval: 0,
  });
  const twoLevel = p.broad && p.branches.length > 1;
  if (!twoLevel && p.branches.length !== 1) v.push("a narrow topic must have exactly one branch");
  p.branches.forEach((b, bi) => {
    const bk = norm(b.key) || `b${bi + 1}`;
    if (twoLevel) {
      if (keys.has(bk)) v.push(`duplicate key ${bk}`);
      keys.add(bk);
      skills.push(base(bk, b.name, null, null, bi));
    }
    if (bi === 0 && (b.subskills.length < 4 || b.subskills.length > 10)) v.push(`the first branch must have 4-10 concrete subskills (has ${b.subskills.length})`);
    b.subskills.forEach((s, si) => {
      const k = norm(s.key) || `s${bi + 1}_${si + 1}`;
      if (keys.has(k)) v.push(`duplicate subskill key ${k}`);
      keys.add(k);
      skills.push(base(k, s.name, s.description || null, twoLevel ? bk : null, si));
    });
  });
  const activeBranch = twoLevel ? norm(p.branches[0].key) || "b1" : null;
  const firstBranchKeys = new Set(skills.filter((s) => (activeBranch ? s.parentKey === activeBranch : !s.parentKey)).map((s) => s.key));
  const fk = norm(p.first_question.skill_key);
  if (!firstBranchKeys.has(fk)) v.push("first_question.skill_key must be a subskill of the first branch");
  v.push(...questionViolations(p.first_question.text));
  const firstQuestion = mkQuestion({ ...p.first_question, skill_key: fk }, "diagnostic", false, 0);
  return { violations: v, skills, activeBranch, firstQuestion };
}

export function applyPlacement(snap0: SessionSnap, p: PlacementProposal, now: Date): { snap: SessionSnap; violations: string[]; events: MasteryEventSnap[] } {
  const snap = clone(snap0);
  const v: string[] = [];
  const events: MasteryEventSnap[] = [];
  const leaves = activeLeaves(snap);
  for (const leaf of leaves) {
    const pl = p.placements.find((x) => x.skill_key === leaf.key);
    const hasEvidence = snap.evidence.some((e) => e.phase === "diagnostic" && e.skillKey === leaf.key && e.outcome === "correct");
    const level = capPlacement(pl?.level ?? 0, hasEvidence);
    const s = snap.skills.find((x) => x.key === leaf.key)!;
    if (level !== s.level) {
      events.push({ skillKey: s.key, fromLevel: s.level, toLevel: level, reason: "placement", assessmentIds: [], note: pl?.evidence?.slice(0, 400) ?? null, createdAt: now });
    }
    s.level = level;
    s.placedLevel = level;
  }
  snap.events.push(...events);
  const focus = leaves.find((l) => l.key === p.proposed_focus && l.level < snap.target)?.key ?? nextFocus(snap);
  snap.focusSkillKey = focus;
  snap.pending = null;
  assertPath(["diagnostic_completed", "skill_map_review"]);
  snap.state = "skill_map_review";
  snap.turnCount += 1;
  return { snap, violations: v, events };
}

/** After the final item: pass → completed (or next branch); fail → weak skills drop below target. */
export function applyFinalResult(snap0: SessionSnap, now: Date): { snap: SessionSnap; passed: boolean; events: MasteryEventSnap[]; weak: string[]; nextBranch: string | null } {
  const snap = clone(snap0);
  const plan = snap.finalPlan ?? [];
  const passed = plan.length > 0 && plan.every((i) => i.outcome === "correct");
  const events: MasteryEventSnap[] = [];
  const weak = [...new Set(plan.flatMap((i) => (i.outcome === "correct" ? [] : i.weakSkillKeys)))];
  let nextBranch: string | null = null;
  if (passed) {
    if (snap.activeBranch) {
      snap.notes.completedBranches.push(snap.activeBranch);
      const roots = snap.skills.filter((s) => !s.parentKey && snap.skills.some((c) => c.parentKey === s.key)).sort((a, b) => a.order - b.order);
      nextBranch = roots.find((r) => !snap.notes.completedBranches.includes(r.key))?.key ?? null;
    }
    if (nextBranch) {
      snap.activeBranch = nextBranch;
      snap.diagnosticAsked = 0;
      snap.diagnosticDone = false;
      snap.finalPlan = null;
      snap.focusSkillKey = null;
      assertPath(["final_assessment", "completed", "diagnostic"]);
      snap.state = "diagnostic";
    } else {
      assertPath(["final_assessment", "completed"]);
      snap.state = "completed";
    }
  } else {
    for (const k of weak) {
      const s = snap.skills.find((x) => x.key === k);
      if (s && s.level >= snap.target) {
        events.push({ skillKey: k, fromLevel: s.level, toLevel: snap.target - 1, reason: "final_failed", assessmentIds: [], note: "Missed in the final assessment.", createdAt: now });
        s.level = snap.target - 1;
      }
      if (!snap.notes.revisit.includes(k)) snap.notes.revisit.push(k);
    }
    snap.finalPlan = null;
    snap.focusSkillKey = nextFocus(snap);
    assertPath(["final_assessment", "teaching"]);
    snap.state = "teaching";
  }
  snap.events.push(...events);
  snap.pending = null;
  return { snap, passed, events, weak, nextBranch };
}

// ---------------------------------------------------------------- engine-initiated follow-up turns

export function planFollowUp(
  snap: SessionSnap,
  kind: "final_result" | "branch_start",
  info: { passed?: boolean; weak?: string[] },
): Directives {
  const d = planTurn({ ...snap, pending: null }, { now: new Date() });
  d.expectEvaluation = false;
  d.reviewSkillKey = null;
  d.allowExplanation = false;
  d.mustExplain = false;
  d.instructions = [];
  if (kind === "branch_start") {
    d.mode = "branch_start";
    d.requireQuestion = true;
    d.forbidQuestion = false;
    d.instructions.push(
      `The learner passed the final assessment for the previous branch. Briefly mark the moment, then introduce the next branch ("${snap.activeBranch}") and say you'll ask a few questions, one at a time, to see what they already know.`,
      "Ask the FIRST diagnostic question for this branch (easy end of the range). No teaching.",
    );
  } else if (info.passed) {
    d.mode = "final_result";
    d.requireQuestion = false;
    d.forbidQuestion = true;
    d.instructions.push(
      "The learner PASSED the final assessment and the course is complete. In mentor_message: acknowledge it without flattery, summarise achieved mastery, name their weakest areas honestly (from the evidence), list misconceptions that were resolved, and suggest 2-3 sensible next topics. question=null, move=summary.",
    );
  } else {
    d.mode = "final_result";
    d.requireQuestion = true;
    d.forbidQuestion = false;
    d.instructions.push(
      `The learner did NOT pass the final assessment. Weak subskills: ${(info.weak ?? []).join(", ") || "(see evidence)"}. Say plainly which areas need more work, then return to the teaching loop: ask ONE teaching question on subskill ${snap.focusSkillKey}.`,
    );
  }
  return d;
}

export function applyFollowUp(snap0: SessionSnap, d: Directives, p: TurnProposal): { snap: SessionSnap; violations: string[]; newQuestion: PendingQuestion | null } {
  const snap = clone(snap0);
  const v: string[] = [];
  if (p.move === "explain") v.push("do not explain here");
  if (d.requireQuestion && !p.question) v.push("a question is required this turn");
  let q: PendingQuestion | null = null;
  if (p.question && !d.forbidQuestion) {
    v.push(...questionViolations(p.question.text));
    const leaves = new Set(activeLeaves(snap).map((s) => s.key));
    if (!leaves.has(p.question.skill_key)) v.push(`question.skill_key must be a subskill of the active branch`);
    q = mkQuestion(p.question, d.mode === "branch_start" ? "diagnostic" : "teaching", false, 0);
  }
  if (v.length === 0) {
    snap.pending = q;
    if (q?.phase === "diagnostic") snap.diagnosticAsked += 1;
    snap.turnCount += 1;
  }
  return { snap, violations: v, newQuestion: q };
}
