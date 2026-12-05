import { overallPercent } from "./mastery";
import { MASTERY_LABELS, type SessionSnap, type SkillSnap } from "./types";

const FULL = "█"; // █
const LIGHT = "░"; // ░

export function bar(value: number, max: number, cells = 10): string {
  const filled = Math.max(0, Math.min(cells, Math.round((value / max) * cells)));
  return FULL.repeat(filled) + LIGHT.repeat(cells - filled);
}

export interface SkillMapRow {
  key: string;
  name: string;
  level: number;
  label: string;
  bar: string;
  isFocus: boolean;
  atTarget: boolean;
  depth: number;
  isBranch: boolean;
  nextReviewAt: string | null;
}

export interface SkillMapView {
  topic: string;
  overall: number;
  overallBar: string;
  target: number;
  rows: SkillMapRow[];
  text: string;
}

/** Leaf skills of the active branch (or all leaves for flat topics). */
export function activeLeaves(snap: Pick<SessionSnap, "skills" | "activeBranch">): SkillSnap[] {
  const isLeaf = (s: SkillSnap) => !snap.skills.some((c) => c.parentKey === s.key);
  return snap.skills
    .filter((s) => isLeaf(s) && (snap.activeBranch ? s.parentKey === snap.activeBranch : true))
    .sort((a, b) => a.order - b.order);
}

export function buildSkillMap(snap: SessionSnap): SkillMapView {
  const topic = snap.topic ?? "—";
  const leaves = snap.skills.filter((s) => !snap.skills.some((c) => c.parentKey === s.key));
  const overall = overallPercent(snap.skills);
  const ordered: { s: SkillSnap; depth: number; branch: boolean }[] = [];
  const roots = snap.skills.filter((s) => !s.parentKey).sort((a, b) => a.order - b.order);
  for (const r of roots) {
    const kids = snap.skills.filter((c) => c.parentKey === r.key).sort((a, b) => a.order - b.order);
    if (kids.length) {
      ordered.push({ s: r, depth: 0, branch: true });
      for (const k of kids) ordered.push({ s: k, depth: 1, branch: false });
    } else ordered.push({ s: r, depth: 0, branch: false });
  }
  const rows: SkillMapRow[] = ordered.map(({ s, depth, branch }) => {
    const level = branch ? avgLevel(snap.skills.filter((c) => c.parentKey === s.key)) : s.level;
    return {
      key: s.key,
      name: s.name,
      level,
      label: MASTERY_LABELS[Math.round(level)] ?? "",
      bar: bar(level, 5),
      isFocus: s.key === snap.focusSkillKey,
      atTarget: !branch && s.level >= snap.target,
      depth,
      isBranch: branch,
      nextReviewAt: s.nextReviewAt ? s.nextReviewAt.toISOString() : null,
    };
  });
  return { topic, overall, overallBar: bar(overall, 100), target: snap.target, rows, text: renderText(topic, overall, rows, leaves.length) };
}

function avgLevel(list: SkillSnap[]) {
  return list.length ? Math.round((list.reduce((a, s) => a + s.level, 0) / list.length) * 10) / 10 : 0;
}

function renderText(topic: string, overall: number, rows: SkillMapRow[], _leafCount: number): string {
  const nameW = Math.min(30, Math.max(16, ...rows.map((r) => r.name.length + r.depth * 2)));
  const head = `Topic: ${topic}`;
  const lines = [`${head.padEnd(nameW + 18)}overall: ${bar(overall, 100)} ${overall}%`, "-".repeat(nameW + 40)];
  for (const r of rows) {
    const name = (" ".repeat(r.depth * 2) + r.name).slice(0, nameW).padEnd(nameW);
    if (r.isBranch) {
      lines.push(`${name}  ${bar(r.level, 5)}  (branch)`);
      continue;
    }
    const status = r.isFocus ? "<- current focus" : r.atTarget ? "* " + (r.level >= 5 ? "can teach" : "independent") : "";
    lines.push(`${name}  [${r.bar}]  ${r.level}/5  ${status}`.trimEnd());
  }
  lines.push("-".repeat(nameW + 40));
  return lines.join("\n");
}
