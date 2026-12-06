import "server-only";
import type { LearningSession, Message, Prisma } from "@prisma/client";
import { PERSONALITY_IDS, type PersonalityId, type Expression } from "@/domain/personalities/personalities";
import { parseCommand, type CommandName } from "@/domain/tutor/commands";
import {
  applyCurriculum,
  applyFinalResult,
  applyFollowUp,
  applyPlacement,
  applyTurn,
  planFollowUp,
  planTurn,
  type Directives,
  type TurnResult,
} from "@/domain/tutor/engine";
import { exportState, ImportError, parseExport, snapFromExport } from "@/domain/tutor/export";
import { CurriculumProposal, IntentProposal, PlacementProposal, TurnProposal } from "@/domain/tutor/schemas";
import { buildSkillMap, type SkillMapView } from "@/domain/tutor/skill-map";
import { isActiveLearningState } from "@/domain/tutor/state-machine";
import type { MasteryEventSnap, SessionSnap, TutorState } from "@/domain/tutor/types";
import { emptyNotes } from "@/domain/tutor/types";
import { resolveConnection, type ResolvedProvider } from "../ai/registry";
import { callStructured } from "../ai/structured";
import { AIError } from "../ai/types";
import { db } from "../db";
import { fail, HttpError } from "../http";
import { log } from "../logger";
import { buildMessages, curriculumSystemPrompt, intentSystemPrompt, placementSystemPrompt, turnSystemPrompt } from "./prompt";
import { loadSnap, persist, type Loaded } from "./snapshot";

// ---------------------------------------------------------------- DTOs

export interface MessageDTO {
  id: string;
  role: "user" | "mentor" | "system";
  content: string;
  question: string | null;
  expression: Expression | null;
  meta: MessageMeta | null;
  createdAt: string;
}
export interface MessageMeta {
  kind?: string;
  showMap?: boolean;
  levelChanges?: { skill: string; name: string; from: number; to: number; reason: string }[];
  exportText?: string;
  provider?: string;
  model?: string;
}

export function toMessageDTO(m: Message): MessageDTO {
  return {
    id: m.id,
    role: m.role as MessageDTO["role"],
    content: m.content,
    question: m.question,
    expression: (m.expression as Expression | null) ?? null,
    meta: (m.meta as MessageMeta | null) ?? null,
    createdAt: m.createdAt.toISOString(),
  };
}

export function toSessionDTO(row: LearningSession) {
  return {
    id: row.id,
    title: row.title,
    topic: row.topic,
    objective: row.objective,
    state: row.state,
    target: row.target,
    difficulty: row.difficulty,
    connectionId: row.connectionId,
    model: row.model,
    version: row.version,
    completedAt: row.completedAt?.toISOString() ?? null,
    lastActivityAt: row.lastActivityAt.toISOString(),
    createdAt: row.createdAt.toISOString(),
  };
}
export type SessionDTO = ReturnType<typeof toSessionDTO>;

export interface TurnResponse {
  session: SessionDTO;
  messages: MessageDTO[];
  skillMap: SkillMapView | null;
  redirectSessionId?: string;
  /** The learner's turn was saved, but the engine's next step failed; retry with text = null. */
  followUpError?: { code: string; message: string; reason?: string };
}

// ---------------------------------------------------------------- concurrency guard

const busy = new Set<string>();
async function withLock<T>(sessionId: string, fn: () => Promise<T>): Promise<T> {
  if (busy.has(sessionId)) throw fail(409, "busy", "The mentor is still answering your previous message.");
  busy.add(sessionId);
  try {
    return await fn();
  } finally {
    busy.delete(sessionId);
  }
}

// ---------------------------------------------------------------- helpers

async function personalityFor(userId: string): Promise<{ personality: PersonalityId; defaultTarget: number; preferredDifficulty: number; defaultConnectionId: string | null; defaultModel: string | null }> {
  const prefs = await db.userPreferences.findUnique({ where: { userId } });
  const p = (PERSONALITY_IDS as readonly string[]).includes(prefs?.personality ?? "") ? (prefs!.personality as PersonalityId) : "enigmatic";
  return {
    personality: p,
    defaultTarget: prefs?.defaultTarget ?? 4,
    preferredDifficulty: prefs?.preferredDifficulty ?? 3,
    defaultConnectionId: prefs?.defaultConnectionId ?? null,
    defaultModel: prefs?.defaultModel ?? null,
  };
}

async function providerFor(userId: string, row: LearningSession, prefs: { defaultConnectionId: string | null; defaultModel: string | null }): Promise<{ p: ResolvedProvider; model: string; connectionId: string }> {
  const connId = row.connectionId ?? prefs.defaultConnectionId;
  const conn = connId ? await db.providerConnection.findFirst({ where: { id: connId, userId } }) : await db.providerConnection.findFirst({ where: { userId }, orderBy: { createdAt: "asc" } });
  if (!conn) throw fail(400, "no_provider", "Connect an AI model first (Settings → AI configuration).");
  const model = (row.connectionId === conn.id ? row.model : null) || conn.defaultModel || (conn.id === prefs.defaultConnectionId ? prefs.defaultModel : null);
  if (!model) throw fail(400, "no_model", "Choose a model for this connection (Settings → AI configuration).");
  try {
    return { p: await resolveConnection(conn), model, connectionId: conn.id };
  } catch (e) {
    if (e instanceof AIError) throw fail(400, "provider_config", e.message);
    throw e;
  }
}

function aiToHttp(e: unknown): never {
  if (e instanceof AIError) {
    log.warn("tutor.ai_error", { kind: e.kind, status: e.status, detail: e.detail });
    const status = e.kind === "rate_limit" || e.kind === "quota" ? 429 : e.kind === "auth" || e.kind === "config" ? 400 : 502;
    // For unusable replies, the rule the model broke is engine text (no provider data) and helps choose a model.
    const reason = e.kind === "invalid_output" && e.detail ? { reason: e.detail.slice(0, 300) } : {};
    throw fail(status, `ai_${e.kind}`, e.message, { retryable: e.retryable, ...reason });
  }
  throw e;
}

async function recentHistory(sessionId: string) {
  const rows = await db.message.findMany({ where: { sessionId }, orderBy: { createdAt: "desc" }, take: 20, select: { role: true, content: true, question: true } });
  return rows.reverse();
}

function levelChanges(snap: SessionSnap, events: MasteryEventSnap[]) {
  return events.map((e) => ({ skill: e.skillKey, name: snap.skills.find((s) => s.key === e.skillKey)?.name ?? e.skillKey, from: e.fromLevel, to: e.toLevel, reason: e.reason }));
}

type NewMsg = { role: "user" | "mentor" | "system"; content: string; question?: string | null; expression?: string | null; meta?: MessageMeta };
async function writeMessages(tx: Prisma.TransactionClient, sessionId: string, msgs: NewMsg[]): Promise<Message[]> {
  const out: Message[] = [];
  const base = Date.now();
  for (const [i, m] of msgs.entries()) {
    out.push(
      await tx.message.create({
        data: {
          sessionId,
          role: m.role,
          content: m.content.slice(0, 20_000),
          question: m.question ?? null,
          expression: m.expression ?? null,
          meta: (m.meta ?? undefined) as Prisma.InputJsonValue | undefined,
          createdAt: new Date(base + i), // stable ordering within a turn
        },
      }),
    );
  }
  return out;
}

const tx = <T>(fn: (t: Prisma.TransactionClient) => Promise<T>) => db.$transaction(fn, { timeout: 20_000 });

// ---------------------------------------------------------------- public API

export async function createSession(userId: string, input: { title?: string; connectionId?: string | null; model?: string | null }) {
  const prefs = await personalityFor(userId);
  if (input.connectionId) await db.providerConnection.findFirstOrThrow({ where: { id: input.connectionId, userId } }).catch(() => { throw fail(400, "bad_connection", "Unknown connection."); });
  const row = await db.learningSession.create({
    data: {
      userId,
      title: input.title?.trim() || "New conversation",
      target: prefs.defaultTarget === 5 ? 5 : 4,
      difficulty: prefs.preferredDifficulty,
      connectionId: input.connectionId ?? null,
      model: input.model ?? null,
      engineNotes: emptyNotes() as unknown as Prisma.InputJsonValue,
    },
  });
  return row;
}

/** Handle a learner message (text) or an engine continuation (text = null). */
export async function handleTurn(userId: string, sessionId: string, text: string | null, expectedVersion?: number): Promise<TurnResponse> {
  return withLock(sessionId, async () => {
    let loaded = await loadSnap(userId, sessionId);
    if (expectedVersion !== undefined && expectedVersion !== loaded.row.version) throw fail(409, "conflict", "This session changed elsewhere. Reload to continue.");
    const prefs = await personalityFor(userId);
    const created: Message[] = [];
    const trimmed = text?.trim() ?? null;
    if (trimmed !== null && !trimmed) throw fail(400, "empty", "Say something first.");
    if (trimmed && trimmed.length > 8000) throw fail(400, "too_long", "That message is too long (8000 characters max).");
    const command: CommandName | null = trimmed ? (parseCommand(trimmed)?.name ?? null) : null;

    // Auto-resume a paused session on any message.
    if (loaded.snap.state === "paused" && loaded.snap.stateBeforePause) {
      loaded = { ...loaded, snap: { ...loaded.snap, state: loaded.snap.stateBeforePause, stateBeforePause: null } };
    }

    // ---- deterministic commands (no AI call)
    if (command === "show_progress" || command === "save_state" || command === "pause" || command === "resume_from") {
      return deterministicCommand(userId, loaded, command, trimmed!);
    }

    // ---- recover from an interrupted engine step before handling new input
    const recovered = await recover(userId, loaded, prefs, created);
    if (recovered) loaded = recovered;

    const st = loaded.snap.state;
    if (st === "idle" || st === "intent_confirmation" || st === "completed" || st === "topic_selection") {
      if (trimmed === null) return response(loaded.row.id, created);
      await intentTurn(userId, loaded, prefs, trimmed, created);
      return response(loaded.row.id, created);
    }
    if (trimmed === null && !loaded.snap.pending && !created.length) {
      // Continue: nothing pending and nothing to recover → ask the engine for the next question.
    } else if (trimmed === null) return response(loaded.row.id, created);

    if (command === "harder") loaded.snap.difficulty = Math.min(5, loaded.snap.difficulty + 1);
    if (command === "easier") loaded.snap.difficulty = Math.max(1, loaded.snap.difficulty - 1);
    const followUpError = await learningTurn(userId, loaded, prefs, trimmed, command, created);
    return { ...(await response(loaded.row.id, created)), ...(followUpError ? { followUpError } : {}) };
  });
}

async function response(sessionId: string, created: Message[], redirectSessionId?: string): Promise<TurnResponse> {
  const row = await db.learningSession.findUniqueOrThrow({ where: { id: sessionId } });
  const fresh = await loadSnap(row.userId, sessionId);
  return {
    session: toSessionDTO(row),
    messages: created.map(toMessageDTO),
    skillMap: fresh.snap.skills.length ? buildSkillMap(fresh.snap) : null,
    redirectSessionId,
  };
}

// ---------------------------------------------------------------- deterministic commands

async function deterministicCommand(userId: string, loaded: Loaded, command: CommandName, text: string): Promise<TurnResponse> {
  const { snap, row } = loaded;
  if (command === "resume_from") {
    const payload = parseCommand(text)!.payload!;
    let data;
    try {
      data = parseExport(payload);
    } catch (e) {
      if (e instanceof ImportError) throw fail(400, "bad_state", e.message);
      throw e;
    }
    const newRow = await importSession(userId, data, row.connectionId, row.model);
    return { ...(await response(row.id, [])), redirectSessionId: newRow.id };
  }
  const msgs: NewMsg[] = [{ role: "user", content: text }];
  const next = structuredClone(snap);
  if (command === "show_progress") {
    if (!snap.skills.length) msgs.push({ role: "mentor", content: "There is no skill map yet. Tell me what you want to learn.", expression: "curious" });
    else msgs.push({ role: "mentor", content: buildSkillMap(snap).text, question: snap.pending?.text ?? null, expression: "thinking", meta: { kind: "progress", showMap: true } });
  } else if (command === "save_state") {
    if (!snap.skills.length) msgs.push({ role: "mentor", content: "Nothing to save yet — we haven't started a topic.", expression: "idle" });
    else {
      const { text: exportText } = exportState(snap);
      msgs.push({ role: "mentor", content: "Your learning state. Keep it; paste it after \"resume from:\" to continue anywhere.", question: snap.pending?.text ?? null, expression: "serious", meta: { kind: "export", exportText } });
    }
  } else if (command === "pause") {
    if (isActiveLearningState(snap.state)) {
      next.stateBeforePause = snap.state;
      next.state = "paused";
    }
    msgs.push({ role: "mentor", content: "Paused. Everything is kept exactly where it is. Return whenever you like.", expression: "idle", meta: { kind: "pause" } });
  }
  const created = await tx(async (t) => {
    await persist(t, { loaded, next });
    return writeMessages(t, row.id, msgs);
  });
  return response(row.id, created);
}

export async function importSession(userId: string, data: ReturnType<typeof parseExport>, connectionId: string | null, model: string | null) {
  const snap = snapFromExport(data);
  const row = await createSession(userId, { title: data.topic, connectionId, model });
  const loaded = await loadSnap(userId, row.id);
  const now = new Date();
  await tx(async (t) => {
    await persist(t, {
      loaded,
      next: snap,
      newSkills: snap.skills,
      newEvents: snap.skills.filter((s) => s.level > 0).map((s) => ({ skillKey: s.key, fromLevel: 0, toLevel: s.level, reason: "import" as const, assessmentIds: [], note: "Restored from a saved state.", createdAt: now })),
      newMisconceptions: snap.misconceptions.filter((m) => !m.resolved),
      sessionPatch: { topic: data.topic, objective: data.objective, title: data.topic },
    });
    await writeMessages(t, row.id, [
      { role: "system", content: `Restored "${data.topic}" from a saved state (exported ${data.exportedAt.slice(0, 10)}).` },
      { role: "mentor", content: "I remember this. Let us continue where you left off.", expression: "curious", meta: { kind: "resume", showMap: true } },
    ]);
  });
  return row;
}

export async function pauseSession(userId: string, sessionId: string) {
  return withLock(sessionId, async () => {
    const loaded = await loadSnap(userId, sessionId);
    if (!isActiveLearningState(loaded.snap.state)) return toSessionDTO(loaded.row);
    const next = { ...structuredClone(loaded.snap), stateBeforePause: loaded.snap.state, state: "paused" as TutorState };
    await tx((t) => persist(t, { loaded, next }));
    return toSessionDTO(await db.learningSession.findUniqueOrThrow({ where: { id: sessionId } }));
  });
}

// ---------------------------------------------------------------- AI-driven turns

async function intentTurn(userId: string, loaded: Loaded, prefs: Awaited<ReturnType<typeof personalityFor>>, text: string, created: Message[]) {
  const { p, model } = await providerFor(userId, loaded.row, prefs);
  const history = await recentHistory(loaded.row.id);
  let intent;
  try {
    intent = await callStructured(p.adapter, p.ctx, { model, system: intentSystemPrompt(prefs.personality, loaded.snap.state === "intent_confirmation"), messages: buildMessages(history, text), maxTokens: 3000 }, IntentProposal, "intent");
  } catch (e) {
    aiToHttp(e);
  }
  const iv = intent.value;
  const meta = { provider: p.def.id, model };
  log.info("tutor.intent", { sessionId: loaded.row.id, intent: iv.intent, latencyMs: intent.result.latencyMs, attempts: intent.attempts });

  if (iv.intent === "tutoring" && loaded.snap.state !== "completed") {
    const topic = iv.topic || loaded.snap.topic || text.slice(0, 80);
    let cur;
    try {
      cur = await callStructured(
        p.adapter,
        p.ctx,
        { model, system: curriculumSystemPrompt(prefs.personality, topic, iv.objective, loaded.snap.difficulty), messages: buildMessages([], text), maxTokens: 6000 },
        CurriculumProposal,
        "curriculum",
        (v) => applyCurriculum(v).violations,
      );
    } catch (e) {
      aiToHttp(e);
    }
    const c = applyCurriculum(cur.value);
    const next: SessionSnap = {
      ...structuredClone(loaded.snap),
      state: "diagnostic",
      topic: cur.value.topic,
      objective: iv.objective,
      target: iv.full_mastery ? 5 : loaded.snap.target,
      activeBranch: c.activeBranch,
      skills: c.skills,
      diagnosticAsked: 1,
      diagnosticDone: false,
      turnCount: loaded.snap.turnCount + 1,
    };
    created.push(
      ...(await tx(async (t) => {
        await persist(t, {
          loaded,
          next,
          newSkills: c.skills,
          newQuestion: c.firstQuestion,
          sessionPatch: { title: cur.value.topic, topic: cur.value.topic, objective: iv.objective, target: next.target },
        });
        return writeMessages(t, loaded.row.id, [
          { role: "user", content: text },
          { role: "mentor", content: [iv.mentor_message, cur.value.mentor_message].filter(Boolean).join("\n\n"), question: c.firstQuestion!.text, expression: cur.value.mentor_expression, meta: { kind: "diagnostic_start", ...meta } },
        ]);
      })),
    );
    log.info("tutor.transition", { sessionId: loaded.row.id, path: [loaded.snap.state, "curriculum_creation", "diagnostic"], skills: c.skills.length });
    return;
  }

  const next = structuredClone(loaded.snap);
  if (iv.intent === "ambiguous") {
    next.state = "intent_confirmation";
    next.topic = iv.topic ?? next.topic;
  } else if (loaded.snap.state === "intent_confirmation") next.state = "idle";
  const content =
    iv.intent === "tutoring" && loaded.snap.state === "completed"
      ? `${iv.mentor_message}\n\nThis course is complete. Start a new conversation to begin "${iv.topic ?? "a new topic"}" with a fresh skill map.`
      : iv.mentor_message;
  created.push(
    ...(await tx(async (t) => {
      await persist(t, { loaded, next, sessionPatch: loaded.row.title === "New conversation" && iv.topic ? { title: iv.topic.slice(0, 80) } : undefined });
      return writeMessages(t, loaded.row.id, [
        { role: "user", content: text },
        { role: "mentor", content, expression: iv.mentor_expression, meta: { kind: iv.intent, ...meta } },
      ]);
    })),
  );
}

async function runTurnProposal(
  loaded: Loaded,
  d: Directives,
  p: ResolvedProvider,
  model: string,
  personality: PersonalityId,
  text: string | null,
  history: Awaited<ReturnType<typeof recentHistory>>,
  validate: (v: TurnProposal) => string[],
) {
  try {
    return await callStructured(
      p.adapter,
      p.ctx,
      { model, system: turnSystemPrompt(loaded.snap, d, personality), messages: buildMessages(history, text), maxTokens: 4000 },
      TurnProposal,
      "turn",
      validate,
    );
  } catch (e) {
    aiToHttp(e);
  }
}

async function learningTurn(userId: string, loaded: Loaded, prefs: Awaited<ReturnType<typeof personalityFor>>, text: string | null, command: CommandName | null, created: Message[]) {
  const { p, model } = await providerFor(userId, loaded.row, prefs);
  const now = new Date();
  const d = planTurn(loaded.snap, { command, now });
  const history = await recentHistory(loaded.row.id);
  const ctx = { now, answer: text ?? "" };
  const out = await runTurnProposal(loaded, d, p, model, prefs.personality, text, history, (v) => applyTurn(loaded.snap, d, structuredClone(v), ctx).violations);
  const r: TurnResult = applyTurn(loaded.snap, d, out.value, ctx);
  if (r.violations.length) throw fail(502, "ai_invalid_output", "The model's reply broke a tutoring rule. Nothing was changed — please try again.", { reason: r.violations.join("; ").slice(0, 300) });
  if (r.rejectedChange) log.info("tutor.mastery_rejected", { sessionId: loaded.row.id, reason: r.rejectedChange });

  const pv = out.value;
  const meta: MessageMeta = { kind: pv.move, provider: p.def.id, model, showMap: r.showMap || undefined, levelChanges: r.newEvents.length ? levelChanges(r.snap, r.newEvents) : undefined };
  if (r.exportState) meta.exportText = exportState(r.snap).text;
  const msgs: NewMsg[] = [];
  if (text !== null) msgs.push({ role: "user", content: text });
  msgs.push({ role: "mentor", content: pv.mentor_message, question: r.newQuestion?.text ?? (r.resolvedQuestion ? null : loaded.snap.pending?.text ?? null), expression: pv.mentor_expression, meta });

  const pendingFails = !r.newQuestion && loaded.snap.pending && !r.resolvedQuestion ? r.snap.pending?.failedAttempts ?? null : null;
  created.push(
    ...(await tx(async (t) => {
      await persist(t, {
        loaded,
        next: r.snap,
        newEvidence: r.newEvidence,
        newEvents: r.newEvents,
        newMisconceptions: r.newMisconceptions,
        resolvedMisconceptionLabels: r.resolvedMisconceptionLabels,
        resolvePending: r.resolvedQuestion,
        pendingFailedAttempts: pendingFails,
        newQuestion: r.newQuestion,
        answerText: text,
      });
      return writeMessages(t, loaded.row.id, msgs);
    })),
  );
  log.info("tutor.turn", { sessionId: loaded.row.id, path: r.path, move: pv.move, outcome: pv.evaluation?.outcome ?? null, latencyMs: out.result.latencyMs, attempts: out.attempts, provider: p.def.id, model });

  if (r.followUp) {
    const fresh = await loadSnap(userId, loaded.row.id);
    try {
      await followUp(userId, fresh, prefs, created, p, model);
    } catch (e) {
      // The answer is already saved; report the failure without losing it. The next request recovers the step.
      if (!(e instanceof HttpError)) {
        log.error("tutor.follow_up_failed", { sessionId: loaded.row.id, error: e });
        return { code: "internal", message: "Something went wrong on our side." };
      }
      const reason = typeof e.extra?.reason === "string" ? e.extra.reason : undefined;
      return { code: e.code, message: e.message, ...(reason ? { reason } : {}) };
    }
  }
  return undefined;
}

/** Engine-initiated steps. Each one is its own transaction so a provider failure leaves a recoverable state. */
async function followUp(userId: string, loaded: Loaded, prefs: Awaited<ReturnType<typeof personalityFor>>, created: Message[], p: ResolvedProvider, model: string) {
  const snap = loaded.snap;
  const now = new Date();
  const history = await recentHistory(loaded.row.id);
  const meta = { provider: p.def.id, model };

  if (snap.state === "diagnostic_completed") {
    let out;
    try {
      out = await callStructured(p.adapter, p.ctx, { model, system: placementSystemPrompt(snap, prefs.personality), messages: buildMessages(history, null), maxTokens: 3000 }, PlacementProposal, "placement");
    } catch (e) {
      aiToHttp(e);
    }
    const r = applyPlacement(snap, out.value, now);
    created.push(
      ...(await tx(async (t) => {
        await persist(t, { loaded, next: r.snap, newEvents: r.events });
        return writeMessages(t, loaded.row.id, [{ role: "mentor", content: out.value.mentor_message, expression: out.value.mentor_expression, meta: { kind: "placement", showMap: true, levelChanges: levelChanges(r.snap, r.events), ...meta } }]);
      })),
    );
    log.info("tutor.transition", { sessionId: loaded.row.id, path: ["diagnostic_completed", "skill_map_review"] });
    return;
  }

  if (snap.state === "final_assessment") {
    const remaining = snap.finalPlan?.filter((i) => i.outcome === null).length ?? 0;
    if (remaining > 0 && !snap.pending) {
      const d = planTurn(snap, { now });
      const ctx = { now, answer: "" };
      const out = await runTurnProposal(loaded, d, p, model, prefs.personality, null, history, (v) => applyTurn(snap, d, structuredClone(v), ctx).violations);
      const r = applyTurn(snap, d, out.value, ctx);
      created.push(
        ...(await tx(async (t) => {
          await persist(t, { loaded, next: r.snap, newQuestion: r.newQuestion });
          return writeMessages(t, loaded.row.id, [{ role: "mentor", content: out.value.mentor_message, question: r.newQuestion?.text ?? null, expression: out.value.mentor_expression, meta: { kind: "final_start", showMap: true, ...meta } }]);
        })),
      );
      return;
    }
    if (remaining === 0) {
      const fr = applyFinalResult(snap, now);
      const d = planFollowUp(fr.snap, fr.nextBranch ? "branch_start" : "final_result", { passed: fr.passed, weak: fr.weak });
      const midLoaded: Loaded = { ...loaded, snap: fr.snap };
      const out = await runTurnProposal(midLoaded, d, p, model, prefs.personality, null, history, (v) => applyFollowUp(fr.snap, d, v).violations);
      const r = applyFollowUp(fr.snap, d, out.value);
      created.push(
        ...(await tx(async (t) => {
          await persist(t, {
            loaded,
            next: r.snap,
            newEvents: fr.events,
            newQuestion: r.newQuestion,
            sessionPatch: r.snap.state === "completed" ? { completedAt: now } : undefined,
          });
          return writeMessages(t, loaded.row.id, [
            {
              role: "mentor",
              content: out.value.mentor_message,
              question: r.newQuestion?.text ?? null,
              expression: out.value.mentor_expression,
              meta: { kind: fr.passed ? (fr.nextBranch ? "branch_start" : "completed") : "final_failed", showMap: true, levelChanges: levelChanges(r.snap, fr.events), ...meta },
            },
          ]);
        })),
      );
      log.info("tutor.transition", { sessionId: loaded.row.id, path: ["final_assessment", r.snap.state], passed: fr.passed });
    }
  }
}

/** If a previous request died between engine steps, finish the pending engine step first. */
async function recover(userId: string, loaded: Loaded, prefs: Awaited<ReturnType<typeof personalityFor>>, created: Message[]): Promise<Loaded | null> {
  const s = loaded.snap;
  const needs =
    s.state === "diagnostic_completed" ||
    (s.state === "final_assessment" && !s.pending) ||
    (s.state === "error");
  if (!needs) return null;
  if (s.state === "error") return null;
  const { p, model } = await providerFor(userId, loaded.row, prefs);
  await followUp(userId, loaded, prefs, created, p, model);
  return loadSnap(userId, loaded.row.id);
}

export { HttpError };
