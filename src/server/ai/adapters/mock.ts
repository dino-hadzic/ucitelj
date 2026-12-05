import "server-only";
import type { AIAdapter, ChatRequest } from "../types";

/**
 * DEVELOPMENT-ONLY scripted adapter. It is not an AI: it produces schema-valid canned
 * responses so the UI, engine and persistence can be exercised without a model or key.
 * Behaviour: answers containing "wrong" or "idk" are graded incorrect, "partial" partial,
 * anything else correct. It reads the engine state block from the system prompt.
 * Enabled only with ENABLE_MOCK_PROVIDER=true and refused in production.
 */
interface MockState {
  mode?: string;
  focus_skill?: string | null;
  review_skill?: string | null;
  skills?: { key: string; level: number }[];
  pending_question?: { skill_keys: string[]; failed_attempts: number } | null;
  diagnostic_asked?: number;
  final_item?: { skill_keys: string[]; integrative: boolean } | null;
  must_explain?: boolean;
  allow_explanation?: boolean;
  diagnostic_may_finish?: boolean;
  diagnostic_must_finish?: boolean;
  forbid_question?: boolean;
}

function state(system: string): MockState {
  const m = system.match(/<<STATE>>([\s\S]*?)<<END STATE>>/);
  try {
    return m ? (JSON.parse(m[1]) as MockState) : {};
  } catch {
    return {};
  }
}

let counter = 0;
const q = (key: string, kind = "explain", difficulty = 3) => ({ text: `(mock #${++counter}) Explain, in your own words, what ${key} is about.`, skill_key: key, kind, difficulty });

function respond(req: ChatRequest): unknown {
  const name = req.jsonSchema?.name;
  const last = req.messages.filter((m) => m.role === "user").at(-1)?.content.toLowerCase() ?? "";
  const s = state(req.system);
  const outcome = /\b(wrong|idk)\b/.test(last) ? "incorrect" : /\bpartial\b/.test(last) ? "partial" : "correct";

  if (name === "intent") {
    const tutoring = /\b(teach|tutor|quiz|drill|master)\b/.test(last);
    const ambiguous = !tutoring && /\b(learn|study)\b/.test(last);
    const topic = last.replace(/.*\b(teach me|tutor me on|quiz me on|drill me on|help me master|learn)\b/, "").trim().slice(0, 60) || "the topic";
    return {
      intent: tutoring ? "tutoring" : ambiguous ? "ambiguous" : "one_off",
      topic: tutoring || ambiguous ? topic : null,
      objective: null,
      full_mastery: /\bmaster\b/.test(last),
      mentor_message: tutoring ? "Very well." : ambiguous ? "Want a quick answer, or should I actually teach you this properly?" : "(mock) A direct answer would go here.",
      mentor_expression: "curious",
    };
  }
  if (name === "curriculum") {
    const keys = ["s1", "s2", "s3", "s4"];
    return {
      topic: "Mock topic",
      broad: false,
      branches: [{ key: "b1", name: "Core", subskills: keys.map((k, i) => ({ key: k, name: `Mock subskill ${i + 1}`, description: "scripted" })) }],
      mentor_message: "(mock) I'll ask a few questions, one at a time, to see what you already know.",
      mentor_expression: "curious",
      first_question: q("s1", "recall", 1),
    };
  }
  if (name === "placement") {
    return {
      placements: (s.skills ?? []).map((k) => ({ skill_key: k.key, level: 2, evidence: "scripted" })),
      proposed_focus: s.skills?.[0]?.key ?? "s1",
      mentor_message: "(mock) Here is where you stand. Shall we begin with the first subskill?",
      mentor_expression: "thinking",
    };
  }
  // turn
  const keys = (s.skills ?? []).map((k) => k.key);
  const focus = s.focus_skill ?? keys[0] ?? "s1";
  const evaluation = s.pending_question ? { outcome, evidence_summary: `(mock) graded ${outcome}`, misconception: outcome === "incorrect" ? { label: "mock misconception", description: "scripted" } : null, resolved_misconceptions: outcome === "correct" ? ["mock misconception"] : [], weak_skill_keys: outcome === "correct" ? [] : (s.pending_question.skill_keys ?? []) } : null;
  const base = { user_intent: "answer", evaluation, mentor_expression: outcome === "correct" ? "satisfied" : "challenging", covered_concepts: [], proposed_level_change: null as unknown, diagnostic_complete: false };

  if (s.mode === "diagnostic") {
    const finish = s.diagnostic_must_finish || (s.diagnostic_may_finish && (s.diagnostic_asked ?? 0) >= 3);
    return { ...base, move: "diagnostic", mentor_message: "(mock) Noted.", question: finish ? null : q(keys[(s.diagnostic_asked ?? 0) % keys.length] ?? focus, "predict", Math.min(5, (s.diagnostic_asked ?? 0) + 1)), diagnostic_complete: !!finish };
  }
  if (s.mode === "final") {
    const item = s.final_item;
    return { ...base, move: "final_item", mentor_message: "(mock) Next.", question: s.forbid_question || !item ? null : q(item.skill_keys[0], item.integrative ? "integrative" : "apply", 4) };
  }
  if (s.mode === "final_result" || s.mode === "branch_start") {
    return { ...base, user_intent: "other", evaluation: null, move: "summary", mentor_message: "(mock) The final assessment is over.", question: s.forbid_question ? null : q(focus) };
  }
  if (s.mode === "map_review") return { ...base, user_intent: "accept_or_choose_start", evaluation: null, move: "advance", mentor_message: "(mock) We begin.", question: q(focus) };

  const fails = s.pending_question?.failed_attempts ?? 0;
  const pendKey = s.pending_question?.skill_keys[0] ?? focus;
  if (outcome !== "correct") {
    const explain = s.must_explain || (s.allow_explanation && fails >= 2);
    return { ...base, move: explain ? "explain" : "probe", mentor_message: explain ? "(mock) Here is the idea, directly." : "(mock) Not quite.", question: q(pendKey, explain ? "apply" : "recall", 2) };
  }
  const skill = s.skills?.find((k) => k.key === pendKey);
  const nextKey = s.review_skill ?? focus;
  return {
    ...base,
    move: s.review_skill ? "review" : "advance",
    mentor_message: "(mock) Correct.",
    proposed_level_change: skill ? { skill_key: pendKey, to_level: skill.level + 1, reason: "(mock) proposes a raise; the engine decides" } : null,
    question: q(nextKey, counter % 2 ? "apply" : "explain", 3),
  };
}

export const mockAdapter: AIAdapter = {
  async chat(req) {
    const started = Date.now();
    await new Promise((r) => setTimeout(r, 150));
    return { text: JSON.stringify(respond(req)), latencyMs: Date.now() - started, finishReason: "mock" };
  },
  async listModels() {
    return [{ id: "mock-tutor", label: "Scripted mock (dev)" }];
  },
};
