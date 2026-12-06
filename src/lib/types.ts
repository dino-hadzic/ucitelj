// Client-side mirrors of API DTOs (kept in sync with src/server/tutor/service.ts).
import type { Expression } from "@/domain/personalities/personalities";
import type { SkillMapView } from "@/domain/tutor/skill-map";

export interface Preferences {
  theme: string;
  customTheme: Record<string, string> | null;
  personality: string;
  typewriter: boolean;
  textSpeed: number;
  reducedMotion: boolean;
  accessibleFont: boolean;
  sound: boolean;
  defaultTarget: number;
  preferredDifficulty: number;
  defaultConnectionId: string | null;
  defaultModel: string | null;
}

export interface MessageDTO {
  id: string;
  role: "user" | "mentor" | "system";
  content: string;
  question: string | null;
  expression: Expression | null;
  meta: {
    kind?: string;
    showMap?: boolean;
    levelChanges?: { skill: string; name: string; from: number; to: number; reason: string }[];
    exportText?: string;
    provider?: string;
    model?: string;
  } | null;
  createdAt: string;
}

export interface SessionDTO {
  id: string;
  title: string;
  topic: string | null;
  objective: string | null;
  state: string;
  target: number;
  difficulty: number;
  connectionId: string | null;
  model: string | null;
  version: number;
  completedAt: string | null;
  lastActivityAt: string;
  createdAt: string;
  overall?: number | null;
  skillCount?: number;
}

export interface SkillDetail {
  key: string;
  name: string;
  description: string | null;
  level: number;
  label: string;
  nextReviewAt: string | null;
  lapses: number;
  misconceptions: { label: string; description: string; resolved: boolean }[];
  recent: { outcome: string; kind: string; prompted: boolean; summary: string; at: string }[];
  history: { from: number; to: number; reason: string; note: string | null; at: string }[];
}

export interface SessionView {
  session: SessionDTO;
  messages: MessageDTO[];
  skillMap: SkillMapView | null;
  skills: SkillDetail[];
  pendingQuestion: string | null;
  coveredConcepts: string[];
}

export interface TurnResponse {
  session: SessionDTO;
  messages: MessageDTO[];
  skillMap: SkillMapView | null;
  redirectSessionId?: string;
  followUpError?: { code: string; message: string; reason?: string };
}

export interface ConnectionDTO {
  id: string;
  providerId: string;
  providerName: string;
  protocol: string | null;
  verified: "tested" | "untested";
  label: string;
  baseUrl: string | null;
  hasKey: boolean;
  keyHint: string | null;
  defaultModel: string | null;
  extraHeaderNames: string[];
  status: string;
  lastError: string | null;
  lastErrorCode: string | null;
  lastTestedAt: string | null;
}

export interface ProviderDef {
  id: string;
  name: string;
  group: string;
  protocol: string;
  defaultBaseUrl: string | null;
  baseUrlEditable: boolean;
  keyRequired: boolean;
  modelDiscovery: boolean;
  suggestedModels: string[];
  docsUrl: string;
  verified: "tested" | "untested";
  notes?: string;
}
