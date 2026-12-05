import "server-only";
import { buildSkillMap } from "@/domain/tutor/skill-map";
import { MASTERY_LABELS } from "@/domain/tutor/types";
import { db } from "../db";
import { loadSnap } from "./snapshot";
import { toMessageDTO, toSessionDTO } from "./service";

/** Full session view for the dialogue screen and the progress panel. */
export async function sessionView(userId: string, sessionId: string) {
  const { row, snap } = await loadSnap(userId, sessionId);
  const messages = await db.message.findMany({ where: { sessionId }, orderBy: { createdAt: "desc" }, take: 300 });
  const skills = snap.skills.map((s) => ({
    key: s.key,
    name: s.name,
    description: s.description,
    level: s.level,
    label: MASTERY_LABELS[s.level],
    nextReviewAt: s.nextReviewAt?.toISOString() ?? null,
    lapses: s.lapses,
    misconceptions: snap.misconceptions.filter((m) => m.skillKey === s.key).map((m) => ({ label: m.label, description: m.description, resolved: m.resolved })),
    recent: snap.evidence
      .filter((e) => e.skillKey === s.key)
      .slice(-5)
      .reverse()
      .map((e) => ({ outcome: e.outcome, kind: e.checkKind, prompted: e.prompted, summary: e.evidenceSummary, at: e.createdAt.toISOString() })),
    history: snap.events.filter((e) => e.skillKey === s.key).map((e) => ({ from: e.fromLevel, to: e.toLevel, reason: e.reason, note: e.note, at: e.createdAt.toISOString() })),
  }));
  return {
    session: toSessionDTO(row),
    messages: messages.reverse().map(toMessageDTO),
    skillMap: snap.skills.length ? buildSkillMap(snap) : null,
    skills,
    pendingQuestion: snap.pending?.text ?? null,
    coveredConcepts: snap.coveredConcepts.slice(-40),
  };
}
