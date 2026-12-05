import type { SessionSnap, SkillSnap } from "./types";

/**
 * Spaced review scheduler. Two clocks, whichever comes first:
 *  - turn clock (within a sitting): review after N mentor turns
 *  - wall clock (across sittings): review after M minutes
 * Intervals grow with level and successful reviews, shrink with lapses and open misconceptions.
 */
const BASE_TURNS: Record<number, number> = { 0: 0, 1: 0, 2: 6, 3: 8, 4: 12, 5: 18 };
const BASE_MINUTES: Record<number, number> = { 0: 0, 1: 0, 2: 10, 3: 30, 4: 240, 5: 1440 };
export const MIN_TURNS_BETWEEN_REVIEWS = 4;

export function scheduleAfterSuccess(skill: SkillSnap, turn: number, now: Date, openMisconceptions: number): SkillSnap {
  if (skill.level < 2) return { ...skill, nextReviewAt: null, nextReviewTurn: null };
  const prev = skill.reviewInterval || BASE_MINUTES[skill.level];
  const growth = skill.reviewInterval ? 2.2 : 1;
  const lapsePenalty = 1 / (1 + skill.lapses * 0.5);
  const misPenalty = openMisconceptions > 0 ? 0.6 : 1;
  const minutes = Math.max(5, Math.round(Math.max(prev * growth, BASE_MINUTES[skill.level]) * lapsePenalty * misPenalty));
  const turns = Math.max(MIN_TURNS_BETWEEN_REVIEWS, Math.round(BASE_TURNS[skill.level] * lapsePenalty * misPenalty));
  return {
    ...skill,
    reviewInterval: minutes,
    nextReviewAt: new Date(now.getTime() + minutes * 60_000),
    nextReviewTurn: turn + turns,
  };
}

export function scheduleAfterLapse(skill: SkillSnap, turn: number, now: Date): SkillSnap {
  return {
    ...skill,
    lapses: skill.lapses + 1,
    reviewInterval: BASE_MINUTES[Math.max(2, skill.level)] ?? 10,
    nextReviewAt: new Date(now.getTime() + 10 * 60_000),
    nextReviewTurn: turn + MIN_TURNS_BETWEEN_REVIEWS,
  };
}

/**
 * Pick the most overdue skill for an unannounced review, or null.
 * Never interrupts an item the learner is currently struggling with, never reviews the focus skill.
 */
export function pickReview(snap: SessionSnap, now: Date): SkillSnap | null {
  if (snap.pending && snap.pending.failedAttempts > 0) return null;
  if (snap.turnCount - snap.notes.lastReviewTurn < MIN_TURNS_BETWEEN_REVIEWS) return null;
  const candidates = snap.skills.filter(
    (s) =>
      s.key !== snap.focusSkillKey &&
      s.level >= 2 &&
      ((s.nextReviewTurn !== null && snap.turnCount >= s.nextReviewTurn) || (s.nextReviewAt !== null && now >= s.nextReviewAt)),
  );
  if (!candidates.length) return null;
  const overdue = (s: SkillSnap) =>
    Math.max(
      s.nextReviewTurn !== null ? (snap.turnCount - s.nextReviewTurn) / 4 : 0,
      s.nextReviewAt ? (now.getTime() - s.nextReviewAt.getTime()) / 3_600_000 : 0,
    ) + s.lapses;
  return candidates.sort((a, b) => overdue(b) - overdue(a))[0];
}
