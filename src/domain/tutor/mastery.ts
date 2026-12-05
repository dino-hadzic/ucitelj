import type { EvidenceSnap, MasteryEventSnap, SessionSnap, SkillSnap } from "./types";

/**
 * Evidence-gated mastery rules (Jane Street socratic-tutor, "Evaluation rules — be strict").
 *
 *  - Levels are earned: +1 at most per turn.
 *  - Requires ≥2 independent correct checks on the skill since its last level change,
 *    at least one unprompted (not scaffolded / not right after being told the answer).
 *  - Partial answers never count as correct.
 *  - The most recent check on the skill must be correct.
 *  - Level 5 additionally requires a correct edge-case/adversarial check, a correct
 *    teach-back explanation, and a correct difficult application (difficulty ≥ 4).
 */
export const LEVEL5_APPLICATION_KINDS = new Set(["apply", "exercise", "derive", "integrative", "predict", "connect"]);

export function lastChangeAt(skillKey: string, events: MasteryEventSnap[]): Date | null {
  let latest: Date | null = null;
  for (const e of events) if (e.skillKey === skillKey && (!latest || e.createdAt > latest)) latest = e.createdAt;
  return latest;
}

export function evidenceSinceChange(skillKey: string, snap: Pick<SessionSnap, "evidence" | "events">): EvidenceSnap[] {
  const since = lastChangeAt(skillKey, snap.events);
  return snap.evidence
    .filter((e) => e.skillKey === skillKey && (!since || e.createdAt > since))
    .sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime());
}

export interface RaiseDecision {
  ok: boolean;
  reasons: string[]; // unmet requirements, human-readable (shown in audit / logs)
  supporting: EvidenceSnap[];
}

export function canRaise(skill: SkillSnap, evidence: EvidenceSnap[]): RaiseDecision {
  const to = skill.level + 1;
  const reasons: string[] = [];
  if (to > 5) return { ok: false, reasons: ["already at 5/5"], supporting: [] };

  const correct = evidence.filter((e) => e.outcome === "correct" && e.phase !== "diagnostic");
  const independent = dedupeByQuestion(correct);
  if (independent.length < 2) reasons.push(`needs ≥2 independent correct checks (has ${independent.length})`);
  if (!independent.some((e) => !e.prompted)) reasons.push("needs ≥1 unprompted recall check");
  const last = evidence[evidence.length - 1];
  if (last && last.outcome !== "correct") reasons.push("most recent check was not correct");

  if (to === 5) {
    if (!independent.some((e) => e.checkKind === "edge_case")) reasons.push("level 5 needs a correct edge-case/adversarial check");
    if (!independent.some((e) => e.checkKind === "teach_back")) reasons.push("level 5 needs a correct teach-back explanation");
    if (!independent.some((e) => LEVEL5_APPLICATION_KINDS.has(e.checkKind) && e.difficulty >= 4))
      reasons.push("level 5 needs a correct difficult application (difficulty ≥ 4)");
  }
  return { ok: reasons.length === 0, reasons, supporting: independent };
}

/** A decrease is justified only by a recent failed check on that skill, and only by one level. */
export function canLower(skill: SkillSnap, evidence: EvidenceSnap[]): boolean {
  if (skill.level === 0) return false;
  const last = evidence[evidence.length - 1];
  return !!last && last.outcome !== "correct";
}

function dedupeByQuestion(list: EvidenceSnap[]): EvidenceSnap[] {
  const seen = new Set<string>();
  const out: EvidenceSnap[] = [];
  for (const e of list) {
    const k = e.questionId ?? `anon:${e.createdAt.getTime()}`;
    if (seen.has(k)) continue;
    seen.add(k);
    out.push(e);
  }
  return out;
}

/** Diagnostic placement cap: ≤2 without supporting diagnostic evidence, ≤3 with it. 4–5 are earned in the loop. */
export function capPlacement(level: number, hasCorrectDiagnosticEvidence: boolean): number {
  const cap = hasCorrectDiagnosticEvidence ? 3 : 2;
  return Math.max(0, Math.min(cap, Math.round(level)));
}

export function overallPercent(skills: SkillSnap[]): number {
  const leaves = skills.filter((s) => !skills.some((c) => c.parentKey === s.key));
  if (!leaves.length) return 0;
  return Math.round((leaves.reduce((a, s) => a + s.level, 0) / (leaves.length * 5)) * 100);
}
