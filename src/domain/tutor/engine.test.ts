import { describe, expect, it } from "vitest";
import { applyCurriculum, applyFinalResult, applyPlacement, applyTurn, planTurn } from "./engine";
import { canRaise } from "./mastery";
import { parseCommand } from "./commands";
import { exportState, parseExport, snapFromExport } from "./export";
import { buildSkillMap } from "./skill-map";
import { canTransition } from "./state-machine";
import type { TurnProposal } from "./schemas";
import { emptyNotes, type EvidenceSnap, type SessionSnap, type SkillSnap } from "./types";

const now = new Date("2026-12-05T10:00:00Z");
const later = (min: number) => new Date(now.getTime() + min * 60_000);

function skill(key: string, level = 0, order = 0): SkillSnap {
  return { key, name: `Skill ${key}`, description: null, parentKey: null, order, level, placedLevel: null, lapses: 0, lastCheckedAt: null, lastSuccessAt: null, nextReviewAt: null, nextReviewTurn: null, reviewInterval: 0 };
}

function snap(over: Partial<SessionSnap> = {}): SessionSnap {
  return {
    state: "teaching", stateBeforePause: null, topic: "Derivatives", objective: null, target: 4, difficulty: 3, activeBranch: null,
    focusSkillKey: "a", turnCount: 10, diagnosticAsked: 4, diagnosticDone: true, finalPlan: null,
    skills: [skill("a", 2, 0), skill("b", 1, 1), skill("c", 0, 2), skill("d", 0, 3)],
    pending: { id: "q1", skillKeys: ["a"], phase: "teaching", kind: "predict", difficulty: 3, text: "What is f'(x) for x^2?", scaffolded: false, failedAttempts: 0 },
    evidence: [], events: [], misconceptions: [], coveredConcepts: [], notes: emptyNotes(), ...over,
  };
}

function proposal(over: Partial<TurnProposal> = {}): TurnProposal {
  return {
    user_intent: "answer",
    evaluation: { outcome: "correct", evidence_summary: "Applied the power rule correctly.", misconception: null, resolved_misconceptions: [], weak_skill_keys: [] },
    move: "advance",
    mentor_message: "Precisely.",
    mentor_expression: "satisfied",
    question: { text: "Why does the exponent drop by one?", skill_key: "a", kind: "explain", difficulty: 3 },
    proposed_level_change: null,
    diagnostic_complete: false,
    covered_concepts: [],
    ...over,
  };
}

const ev = (o: Partial<EvidenceSnap>): EvidenceSnap => ({
  id: Math.random().toString(36), questionId: Math.random().toString(36), skillKey: "a", phase: "teaching", checkKind: "apply", difficulty: 3,
  outcome: "correct", prompted: false, evidenceSummary: "", createdAt: now, ...o,
});

describe("mastery rules", () => {
  it("requires two independent correct checks with one unprompted", () => {
    const s = skill("a", 2);
    expect(canRaise(s, [ev({})]).ok).toBe(false);
    expect(canRaise(s, [ev({ prompted: true }), ev({ prompted: true })]).ok).toBe(false);
    expect(canRaise(s, [ev({ prompted: true }), ev({})]).ok).toBe(true);
  });
  it("does not count partial answers or two answers to the same question", () => {
    const s = skill("a", 2);
    expect(canRaise(s, [ev({ outcome: "partial" }), ev({})]).ok).toBe(false);
    expect(canRaise(s, [ev({ questionId: "x" }), ev({ questionId: "x" })]).ok).toBe(false);
  });
  it("blocks a raise when the most recent check failed", () => {
    expect(canRaise(skill("a", 2), [ev({}), ev({}), ev({ outcome: "incorrect" })]).ok).toBe(false);
  });
  it("level 5 needs edge case, teach-back and a difficult application", () => {
    const s = skill("a", 4);
    expect(canRaise(s, [ev({}), ev({})]).ok).toBe(false);
    const full = [ev({ checkKind: "edge_case" }), ev({ checkKind: "teach_back" }), ev({ checkKind: "apply", difficulty: 4 })];
    expect(canRaise(s, full).ok).toBe(true);
  });
});

describe("teaching loop", () => {
  it("rejects a direct explanation before 2 failed attempts", () => {
    const s = snap();
    const d = planTurn(s, { now });
    const r = applyTurn(s, d, proposal({ evaluation: { ...proposal().evaluation!, outcome: "incorrect" }, move: "explain" }), { now, answer: "2" });
    expect(r.violations.join()).toMatch(/explanation is not allowed/);
  });

  it("narrows the question after a wrong answer and counts the attempt", () => {
    const s = snap();
    const r = applyTurn(s, planTurn(s, { now }), proposal({ evaluation: { ...proposal().evaluation!, outcome: "incorrect" }, move: "probe" }), { now, answer: "2" });
    expect(r.violations).toEqual([]);
    expect(r.snap.state).toBe("misconception_resolution");
    expect(r.snap.pending?.failedAttempts).toBe(1);
    expect(r.snap.pending?.scaffolded).toBe(true);
  });

  it("allows explanation after 2 failures and makes the retest prompted", () => {
    const s = snap({ pending: { ...snap().pending!, failedAttempts: 2 }, state: "misconception_resolution" });
    const d = planTurn(s, { now });
    expect(d.allowExplanation).toBe(true);
    const r = applyTurn(s, d, proposal({ evaluation: { ...proposal().evaluation!, outcome: "incorrect" }, move: "explain" }), { now, answer: "?" });
    expect(r.violations).toEqual([]);
    expect(r.snap.state).toBe("concept_retesting");
    expect(r.snap.pending?.phase).toBe("retest");
    expect(r.snap.pending?.scaffolded).toBe(true);
  });

  it("forces an explanation after 3 failures", () => {
    const s = snap({ pending: { ...snap().pending!, failedAttempts: 3 }, state: "misconception_resolution" });
    const r = applyTurn(s, planTurn(s, { now }), proposal({ evaluation: { ...proposal().evaluation!, outcome: "incorrect" }, move: "probe" }), { now, answer: "?" });
    expect(r.violations.join()).toMatch(/explain directly now/);
  });

  it("rejects multiple questions in one turn", () => {
    const s = snap();
    const r = applyTurn(s, planTurn(s, { now }), proposal({ question: { text: "Why? And what about x^3?", skill_key: "a", kind: "explain", difficulty: 3 } }), { now, answer: "2x" });
    expect(r.violations.join()).toMatch(/exactly one question/);
  });

  it("rejects an unsupported mastery increase but keeps the turn", () => {
    const s = snap();
    const r = applyTurn(s, planTurn(s, { now }), proposal({ proposed_level_change: { skill_key: "a", to_level: 3, reason: "seems good" } }), { now, answer: "2x" });
    expect(r.violations).toEqual([]);
    expect(r.rejectedChange).toMatch(/rejected/);
    expect(r.snap.skills[0].level).toBe(2);
  });

  it("accepts an evidence-backed increase", () => {
    const s = snap({ evidence: [ev({ questionId: "q0", createdAt: later(-5) })] });
    const r = applyTurn(s, planTurn(s, { now }), proposal({ proposed_level_change: { skill_key: "a", to_level: 3, reason: "two independent checks" } }), { now, answer: "2x" });
    expect(r.rejectedChange).toBeNull();
    expect(r.snap.skills[0].level).toBe(3);
    expect(r.newEvents[0].reason).toBe("earned");
    expect(r.showMap).toBe(true);
  });

  it("never jumps more than one level", () => {
    const s = snap({ evidence: [ev({ createdAt: later(-5) }), ev({ createdAt: later(-4) })] });
    const r = applyTurn(s, planTurn(s, { now }), proposal({ proposed_level_change: { skill_key: "a", to_level: 4, reason: "" } }), { now, answer: "2x" });
    expect(r.snap.skills[0].level).toBe(2);
  });

  it("schedules an unannounced review and lowers the level when it fails", () => {
    const s = snap({ focusSkillKey: "c", skills: [{ ...skill("a", 3, 0), nextReviewTurn: 5 }, skill("b", 1, 1), skill("c", 0, 2), skill("d", 0, 3)], pending: { ...snap().pending!, skillKeys: ["c"] } });
    const d = planTurn(s, { now });
    expect(d.reviewSkillKey).toBe("a");
    const r1 = applyTurn(s, d, proposal({ move: "review", question: { text: "Predict the slope of x^2 at 3.", skill_key: "a", kind: "predict", difficulty: 3 } }), { now, answer: "ok" });
    expect(r1.violations).toEqual([]);
    expect(r1.snap.state).toBe("spaced_review");
    const r2 = applyTurn(r1.snap, planTurn(r1.snap, { now }), proposal({ evaluation: { ...proposal().evaluation!, outcome: "incorrect" }, move: "probe", question: { text: "What does the derivative measure?", skill_key: "a", kind: "recall", difficulty: 2 } }), { now: later(1), answer: "3" });
    expect(r2.violations).toEqual([]);
    expect(r2.snap.skills[0].level).toBe(2);
    expect(r2.newEvents[0].reason).toBe("review_failed");
    expect(r2.snap.focusSkillKey).toBe("a");
  });

  it("enters the final assessment when every subskill reaches target", () => {
    const s = snap({ skills: [skill("a", 3, 0), skill("b", 4, 1), skill("c", 4, 2), skill("d", 4, 3)], evidence: [ev({ createdAt: later(-5) })] });
    const r = applyTurn(s, planTurn(s, { now }), proposal({ proposed_level_change: { skill_key: "a", to_level: 4, reason: "" } }), { now, answer: "x" });
    expect(r.followUp).toBe("final_start");
    expect(r.snap.state).toBe("final_assessment");
    expect(r.snap.finalPlan).toHaveLength(5);
    expect(r.snap.finalPlan!.at(-1)!.integrative).toBe(true);
  });
});

describe("diagnostic", () => {
  const diag = (asked: number) => snap({ state: "diagnostic", diagnosticAsked: asked, diagnosticDone: false, pending: { ...snap().pending!, phase: "diagnostic" } });

  it("forbids teaching and early completion", () => {
    const s = diag(2);
    const r = applyTurn(s, planTurn(s, { now }), proposal({ move: "explain", diagnostic_complete: true, question: null }), { now, answer: "x" });
    expect(r.violations.join()).toMatch(/no teaching/);
    expect(r.violations.join()).toMatch(/at least 3/);
  });

  it("must finish after 5 questions and hands off to placement", () => {
    const s = diag(5);
    const r = applyTurn(s, planTurn(s, { now }), proposal({ move: "diagnostic", question: null }), { now, answer: "x" });
    expect(r.violations).toEqual([]);
    expect(r.followUp).toBe("placement");
    expect(r.snap.state).toBe("diagnostic_completed");
  });

  it("caps placement: ≤2 without evidence, ≤3 with it", () => {
    const s = { ...diag(4), state: "diagnostic_completed" as const, evidence: [ev({ skillKey: "a", phase: "diagnostic" })], skills: [skill("a"), skill("b", 0, 1), skill("c", 0, 2), skill("d", 0, 3)] };
    const r = applyPlacement(s, { placements: [{ skill_key: "a", level: 5, evidence: "" }, { skill_key: "b", level: 4, evidence: "" }], proposed_focus: "b", mentor_message: "m", mentor_expression: "thinking" }, now);
    expect(r.snap.skills.find((x) => x.key === "a")!.level).toBe(3);
    expect(r.snap.skills.find((x) => x.key === "b")!.level).toBe(2);
    expect(r.snap.state).toBe("skill_map_review");
  });
});

describe("curriculum", () => {
  it("requires 4-10 subskills", () => {
    const r = applyCurriculum({
      topic: "X", broad: false, mentor_message: "m", mentor_expression: "curious",
      branches: [{ key: "b1", name: "B", subskills: [{ key: "s1", name: "a", description: "" }, { key: "s2", name: "b", description: "" }] }],
      first_question: { text: "What is a?", skill_key: "s1", kind: "recall", difficulty: 1 },
    });
    expect(r.violations.join()).toMatch(/4-10/);
  });
  it("builds a two-level tree for broad topics", () => {
    const subs = (p: string) => [1, 2, 3, 4].map((i) => ({ key: `${p}${i}`, name: `${p}${i}`, description: "" }));
    const r = applyCurriculum({
      topic: "Calculus", broad: true, mentor_message: "m", mentor_expression: "curious",
      branches: [{ key: "lim", name: "Limits", subskills: subs("l") }, { key: "der", name: "Derivatives", subskills: subs("d") }],
      first_question: { text: "What is a limit?", skill_key: "l1", kind: "recall", difficulty: 1 },
    });
    expect(r.violations).toEqual([]);
    expect(r.activeBranch).toBe("lim");
    expect(r.skills.filter((s) => s.parentKey === "lim")).toHaveLength(4);
  });
});

describe("final assessment result", () => {
  it("fails back to teaching and drops weak skills below target", () => {
    const s = snap({ state: "final_assessment", skills: [skill("a", 4), skill("b", 4, 1)], finalPlan: [
      { skillKeys: ["a"], integrative: false, outcome: "correct", weakSkillKeys: [] },
      { skillKeys: ["b"], integrative: false, outcome: "incorrect", weakSkillKeys: ["b"] },
      { skillKeys: ["a", "b"], integrative: true, outcome: "correct", weakSkillKeys: [] },
    ] });
    const r = applyFinalResult(s, now);
    expect(r.passed).toBe(false);
    expect(r.snap.state).toBe("teaching");
    expect(r.snap.skills[1].level).toBe(3);
    expect(r.snap.focusSkillKey).toBe("b");
  });
  it("completes when everything passed", () => {
    const s = snap({ state: "final_assessment", finalPlan: [{ skillKeys: ["a"], integrative: false, outcome: "correct", weakSkillKeys: [] }] });
    expect(applyFinalResult(s, now).snap.state).toBe("completed");
  });
});

describe("commands, export, state machine, map", () => {
  it("parses built-in commands", () => {
    expect(parseCommand("show progress")?.name).toBe("show_progress");
    expect(parseCommand("Just tell me.")?.name).toBe("just_tell_me");
    expect(parseCommand("resume from: {}")).toEqual({ name: "resume_from", payload: "{}" });
    expect(parseCommand("I think it's harder than that")).toBeNull();
  });
  it("round-trips the portable state", () => {
    const s = snap({ misconceptions: [{ id: null, skillKey: "a", label: "confuses slope with value", description: "", resolved: false }] });
    const { text } = exportState(s, now);
    const back = snapFromExport(parseExport(text));
    expect(back.skills.map((x) => x.level)).toEqual(s.skills.map((x) => x.level));
    expect(back.misconceptions[0].label).toBe("confuses slope with value");
    expect(back.state).toBe("teaching");
  });
  it("rejects invalid transitions", () => {
    expect(canTransition("idle", "final_assessment")).toBe(false);
    expect(canTransition("diagnostic", "teaching")).toBe(false);
    expect(canTransition("teaching", "spaced_review")).toBe(true);
  });
  it("renders block bars", () => {
    const m = buildSkillMap(snap());
    expect(m.rows[0].bar).toBe("████░░░░░░");
    expect(m.text).toContain("<- current focus");
  });
});
