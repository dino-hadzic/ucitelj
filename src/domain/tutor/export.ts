import { z } from "zod";
import { buildSkillMap } from "./skill-map";
import { emptyNotes, type SessionSnap, type SkillSnap, type TutorState } from "./types";

/**
 * Portable learning-state format ("save state" / "resume from:").
 * Human-readable header + skill map, then a versioned JSON payload. Contains educational
 * context only — never credentials, provider ids or transcripts.
 */
export const EXPORT_FORMAT = "ucitelj-state";
export const EXPORT_VERSION = 1;
const BEGIN = "=== UCITELJ LEARNING STATE (v1) ===";
const END = "=== END STATE ===";

const ExportSchema = z.object({
  format: z.literal(EXPORT_FORMAT),
  version: z.literal(EXPORT_VERSION),
  exportedAt: z.string(),
  topic: z.string().min(1).max(200),
  objective: z.string().max(500).nullable(),
  target: z.union([z.literal(4), z.literal(5)]),
  difficulty: z.number().int().min(1).max(5),
  state: z.string(),
  diagnosticDone: z.boolean(),
  activeBranch: z.string().nullable(),
  focus: z.string().nullable(),
  skills: z
    .array(
      z.object({
        key: z.string().min(1).max(32),
        name: z.string().min(1).max(80),
        description: z.string().max(300).nullable(),
        parent: z.string().nullable(),
        order: z.number().int(),
        level: z.number().int().min(0).max(5),
        lapses: z.number().int().min(0).default(0),
      }),
    )
    .min(1)
    .max(120),
  misconceptions: z.array(z.object({ skill: z.string(), label: z.string().max(120), description: z.string().max(400), resolved: z.boolean() })).max(200),
  covered: z.array(z.string().max(80)).max(200),
  completedBranches: z.array(z.string()).default([]),
});
export type PortableState = z.infer<typeof ExportSchema>;

export function exportState(snap: SessionSnap, now = new Date()): { text: string; data: PortableState } {
  const data: PortableState = {
    format: EXPORT_FORMAT,
    version: EXPORT_VERSION,
    exportedAt: now.toISOString(),
    topic: snap.topic ?? "untitled",
    objective: snap.objective,
    target: snap.target,
    difficulty: snap.difficulty,
    state: snap.state === "paused" ? (snap.stateBeforePause ?? "teaching") : snap.state,
    diagnosticDone: snap.diagnosticDone,
    activeBranch: snap.activeBranch,
    focus: snap.focusSkillKey,
    skills: snap.skills.map((s) => ({ key: s.key, name: s.name, description: s.description, parent: s.parentKey, order: s.order, level: s.level, lapses: s.lapses })),
    misconceptions: snap.misconceptions.map((m) => ({ skill: m.skillKey, label: m.label, description: m.description, resolved: m.resolved })),
    covered: snap.coveredConcepts.slice(-200),
    completedBranches: snap.notes.completedBranches,
  };
  const map = buildSkillMap(snap).text;
  const open = snap.misconceptions.filter((m) => !m.resolved).map((m) => `  - [${m.skillKey}] ${m.label}`);
  const text = [
    BEGIN,
    map,
    open.length ? `Open misconceptions:\n${open.join("\n")}` : "Open misconceptions: none",
    "",
    JSON.stringify(data, null, 1),
    END,
  ].join("\n");
  return { text, data };
}

export class ImportError extends Error {}

export function parseExport(input: string): PortableState {
  const start = input.indexOf("{");
  const end = input.lastIndexOf("}");
  if (start === -1 || end <= start) throw new ImportError("No saved state found. Paste the whole block, including the JSON part.");
  let json: unknown;
  try {
    json = JSON.parse(input.slice(start, end + 1));
  } catch {
    throw new ImportError("The saved state is damaged (invalid JSON).");
  }
  const parsed = ExportSchema.safeParse(json);
  if (!parsed.success) throw new ImportError(`The saved state is not valid: ${parsed.error.issues[0]?.path.join(".")} ${parsed.error.issues[0]?.message}`);
  const keys = new Set(parsed.data.skills.map((s) => s.key));
  if (keys.size !== parsed.data.skills.length) throw new ImportError("The saved state has duplicate skill keys.");
  for (const s of parsed.data.skills) if (s.parent && !keys.has(s.parent)) throw new ImportError(`Skill ${s.key} references unknown parent ${s.parent}.`);
  return parsed.data;
}

const RESUMABLE: TutorState[] = ["diagnostic", "skill_map_review", "teaching", "final_assessment", "completed"];

/** Build a fresh snapshot from an imported state. Levels are restored as-is and logged as "import" events. */
export function snapFromExport(data: PortableState): SessionSnap {
  const skills: SkillSnap[] = data.skills.map((s) => ({
    key: s.key, name: s.name, description: s.description, parentKey: s.parent, order: s.order, level: s.level, placedLevel: null, lapses: s.lapses,
    lastCheckedAt: null, lastSuccessAt: null, nextReviewAt: null, nextReviewTurn: s.level >= 2 ? 4 : null, reviewInterval: 0,
  }));
  let state = (RESUMABLE.includes(data.state as TutorState) ? data.state : "teaching") as TutorState;
  // Mid-loop sub-states resume as teaching; an interrupted final assessment restarts in teaching
  // so the final is re-planned from current levels.
  if (state === "final_assessment") state = "teaching";
  if (!data.diagnosticDone) state = "diagnostic";
  return {
    state,
    stateBeforePause: null,
    topic: data.topic,
    objective: data.objective,
    target: data.target,
    difficulty: data.difficulty,
    activeBranch: data.activeBranch,
    focusSkillKey: data.focus,
    turnCount: 0,
    diagnosticAsked: 0,
    diagnosticDone: data.diagnosticDone,
    finalPlan: null,
    skills,
    pending: null,
    evidence: [],
    events: [],
    misconceptions: data.misconceptions.map((m) => ({ id: null, skillKey: m.skill, label: m.label, description: m.description, resolved: m.resolved })),
    coveredConcepts: data.covered,
    notes: { ...emptyNotes(), completedBranches: data.completedBranches },
  };
}
