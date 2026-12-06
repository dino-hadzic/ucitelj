import "server-only";
import { Prisma, type LearningSession } from "@prisma/client";
import { db } from "../db";
import { fail } from "../http";
import type { MasteryEventSnap, EvidenceSnap, SessionSnap, SkillSnap, TutorState, PendingQuestion, FinalItem, EngineNotes, QuestionKind, QuestionPhase, Outcome, MisconceptionSnap } from "@/domain/tutor/types";
import { emptyNotes } from "@/domain/tutor/types";

type Tx = Prisma.TransactionClient;

export interface Loaded {
  row: LearningSession;
  snap: SessionSnap;
  skillIds: Map<string, string>;
}

/** Load the authoritative educational state for a session the user owns. */
export async function loadSnap(userId: string, sessionId: string): Promise<Loaded> {
  const row = await db.learningSession.findFirst({ where: { id: sessionId, userId } });
  if (!row) throw fail(404, "not_found", "Session not found.");
  const [skills, pendingQ, assessments, events, misconceptions] = await Promise.all([
    db.skill.findMany({ where: { sessionId }, orderBy: { order: "asc" } }),
    db.question.findFirst({ where: { sessionId, resolved: false }, orderBy: { askedAt: "desc" } }),
    db.assessment.findMany({ where: { sessionId }, orderBy: { createdAt: "desc" }, take: 2000 }).then((r) => r.reverse()),
    db.masteryEvent.findMany({ where: { sessionId }, orderBy: { createdAt: "desc" }, take: 2000 }).then((r) => r.reverse()),
    db.misconception.findMany({ where: { sessionId }, orderBy: { createdAt: "asc" } }),
  ]);
  const keyById = new Map(skills.map((s) => [s.id, s.key]));
  const skillSnaps: SkillSnap[] = skills.map((s) => ({
    key: s.key,
    name: s.name,
    description: s.description,
    parentKey: s.parentId ? (keyById.get(s.parentId) ?? null) : null,
    order: s.order,
    level: s.level,
    placedLevel: s.placedLevel,
    lapses: s.lapses,
    lastCheckedAt: s.lastCheckedAt,
    lastSuccessAt: s.lastSuccessAt,
    nextReviewAt: s.nextReviewAt,
    nextReviewTurn: s.nextReviewTurn,
    reviewInterval: s.reviewInterval,
  }));
  const pending: PendingQuestion | null = pendingQ
    ? {
        id: pendingQ.id,
        skillKeys: pendingQ.skillKeys,
        phase: pendingQ.phase as QuestionPhase,
        kind: pendingQ.kind as QuestionKind,
        difficulty: pendingQ.difficulty,
        text: pendingQ.text,
        scaffolded: pendingQ.scaffolded,
        failedAttempts: pendingQ.failedAttempts,
      }
    : null;
  const notes = { ...emptyNotes(), ...((row.engineNotes as Partial<EngineNotes> | null) ?? {}) };
  const snap: SessionSnap = {
    state: row.state as TutorState,
    stateBeforePause: (row.stateBeforePause as TutorState | null) ?? null,
    topic: row.topic,
    objective: row.objective,
    target: row.target === 5 ? 5 : 4,
    difficulty: row.difficulty,
    activeBranch: row.activeBranch,
    focusSkillKey: row.focusSkillKey,
    turnCount: row.turnCount,
    diagnosticAsked: row.diagnosticAsked,
    diagnosticDone: row.diagnosticDone,
    finalPlan: (row.finalPlan as FinalItem[] | null) ?? null,
    skills: skillSnaps,
    pending,
    evidence: assessments.map<EvidenceSnap>((a) => ({
      id: a.id,
      questionId: a.questionId,
      skillKey: a.skillKey,
      phase: a.phase as QuestionPhase,
      checkKind: a.checkKind as QuestionKind,
      difficulty: a.difficulty,
      outcome: a.outcome as Outcome,
      prompted: a.prompted,
      evidenceSummary: a.evidenceSummary,
      createdAt: a.createdAt,
    })),
    events: events.map<MasteryEventSnap>((e) => ({
      skillKey: e.skillKey,
      fromLevel: e.fromLevel,
      toLevel: e.toLevel,
      reason: e.reason as MasteryEventSnap["reason"],
      assessmentIds: e.assessmentIds,
      note: e.note,
      createdAt: e.createdAt,
    })),
    misconceptions: misconceptions.map<MisconceptionSnap>((m) => ({ id: m.id, skillKey: m.skillKey, label: m.label, description: m.description, resolved: m.resolved })),
    coveredConcepts: row.coveredConcepts,
    notes,
  };
  return { row, snap, skillIds: new Map(skills.map((s) => [s.key, s.id])) };
}

export interface PersistInput {
  loaded: Loaded;
  next: SessionSnap;
  newSkills?: SkillSnap[]; // curriculum creation / import
  newEvidence?: EvidenceSnap[];
  newEvents?: (MasteryEventSnap & { supporting?: EvidenceSnap[] })[];
  newMisconceptions?: MisconceptionSnap[];
  resolvedMisconceptionLabels?: string[];
  resolvePending?: boolean;
  pendingFailedAttempts?: number | null;
  newQuestion?: PendingQuestion | null;
  answerText?: string | null;
  sessionPatch?: Partial<Pick<LearningSession, "title" | "topic" | "objective" | "target" | "connectionId" | "model" | "completedAt">>;
}

/**
 * Persist one engine step atomically. Optimistic concurrency on `version` prevents a duplicate
 * or concurrent submission from applying twice.
 */
export async function persist(tx: Tx, p: PersistInput): Promise<void> {
  const { loaded, next } = p;
  const sessionId = loaded.row.id;
  const bumped = await tx.learningSession.updateMany({
    where: { id: sessionId, version: loaded.row.version },
    data: {
      state: next.state,
      stateBeforePause: next.stateBeforePause,
      topic: next.topic,
      objective: next.objective,
      target: next.target,
      difficulty: next.difficulty,
      activeBranch: next.activeBranch,
      focusSkillKey: next.focusSkillKey,
      turnCount: next.turnCount,
      diagnosticAsked: next.diagnosticAsked,
      diagnosticDone: next.diagnosticDone,
      finalPlan: next.finalPlan === null ? Prisma.DbNull : (next.finalPlan as unknown as Prisma.InputJsonValue),
      engineNotes: next.notes as unknown as Prisma.InputJsonValue,
      coveredConcepts: next.coveredConcepts,
      lastActivityAt: new Date(),
      version: { increment: 1 },
      ...(p.sessionPatch ?? {}),
    },
  });
  if (bumped.count !== 1) throw fail(409, "conflict", "This session changed in another tab. Reload to continue.");

  // Skills: create new (two passes so parents exist), update changed.
  const ids = new Map(loaded.skillIds);
  if (p.newSkills?.length) {
    for (const pass of [0, 1]) {
      for (const s of p.newSkills.filter((x) => (pass === 0 ? !x.parentKey : !!x.parentKey))) {
        const created = await tx.skill.create({
          data: { sessionId, key: s.key, name: s.name, description: s.description, order: s.order, level: s.level, parentId: s.parentKey ? (ids.get(s.parentKey) ?? null) : null, nextReviewTurn: s.nextReviewTurn, lapses: s.lapses },
        });
        ids.set(s.key, created.id);
      }
    }
  }
  const before = new Map(loaded.snap.skills.map((s) => [s.key, s]));
  for (const s of next.skills) {
    const b = before.get(s.key);
    if (!b || !ids.has(s.key)) continue;
    if (JSON.stringify(b) === JSON.stringify(s)) continue;
    await tx.skill.update({
      where: { id: ids.get(s.key)! },
      data: { level: s.level, placedLevel: s.placedLevel, lapses: s.lapses, lastCheckedAt: s.lastCheckedAt, lastSuccessAt: s.lastSuccessAt, nextReviewAt: s.nextReviewAt, nextReviewTurn: s.nextReviewTurn, reviewInterval: s.reviewInterval },
    });
  }

  // Questions.
  const pendingId = loaded.snap.pending?.id ?? null;
  if (pendingId && (p.resolvePending || p.newQuestion || p.pendingFailedAttempts != null)) {
    await tx.question.update({
      where: { id: pendingId },
      data: { resolved: p.resolvePending || !!p.newQuestion, ...(p.pendingFailedAttempts != null ? { failedAttempts: p.pendingFailedAttempts } : {}) },
    });
  }
  if (p.newQuestion) {
    const q = p.newQuestion;
    const created = await tx.question.create({
      data: { sessionId, skillKeys: q.skillKeys, phase: q.phase, kind: q.kind, difficulty: q.difficulty, text: q.text, scaffolded: q.scaffolded, failedAttempts: q.failedAttempts },
    });
    q.id = created.id;
  }

  // Evidence → assessments (ids written back onto the snap objects so events can reference them).
  for (const e of p.newEvidence ?? []) {
    const created = await tx.assessment.create({
      data: {
        sessionId,
        questionId: e.questionId,
        skillKey: e.skillKey,
        phase: e.phase,
        checkKind: e.checkKind,
        difficulty: e.difficulty,
        outcome: e.outcome,
        prompted: e.prompted,
        answerExcerpt: (p.answerText ?? "").slice(0, 600),
        evidenceSummary: e.evidenceSummary.slice(0, 800),
        createdAt: e.createdAt,
      },
    });
    e.id = created.id;
  }
  for (const ev of p.newEvents ?? []) {
    const ids2 = ev.supporting ? (ev.supporting.map((s) => s.id).filter(Boolean) as string[]) : ev.assessmentIds;
    await tx.masteryEvent.create({
      data: { sessionId, skillKey: ev.skillKey, fromLevel: ev.fromLevel, toLevel: ev.toLevel, reason: ev.reason, assessmentIds: ids2, note: ev.note, createdAt: ev.createdAt },
    });
  }

  // Misconceptions.
  for (const m of p.newMisconceptions ?? []) {
    await tx.misconception.create({ data: { sessionId, skillKey: m.skillKey, label: m.label.slice(0, 120), description: m.description.slice(0, 400) } });
  }
  if (p.resolvedMisconceptionLabels?.length) {
    await tx.misconception.updateMany({
      where: { sessionId, resolved: false, label: { in: p.resolvedMisconceptionLabels } },
      data: { resolved: true, resolvedAt: new Date() },
    });
  }
}
