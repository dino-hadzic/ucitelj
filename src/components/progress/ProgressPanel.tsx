"use client";

import { useState } from "react";
import { BlockBar, PixelButton, PixelFrame } from "@/components/pixel";
import type { SkillMapView } from "@/domain/tutor/skill-map";
import type { SkillDetail } from "@/lib/types";

const REASON: Record<string, string> = {
  placement: "diagnostic placement",
  earned: "earned",
  review_failed: "missed a review",
  final_failed: "missed in final assessment",
  deteriorated: "understanding slipped",
  import: "restored from save",
};

/** Compact skill map: a representation of knowledge, not an RPG level. */
export function ProgressPanel({ map, skills, onClose }: { map: SkillMapView; skills: SkillDetail[]; onClose: () => void }) {
  const [open, setOpen] = useState<string | null>(null);
  const [showText, setShowText] = useState(false);
  const detail = (k: string) => skills.find((s) => s.key === k);
  return (
    <PixelFrame as="aside" className="flex h-full flex-col gap-3 overflow-hidden" aria-label="Learning progress">
      <div className="flex items-start justify-between gap-2">
        <div>
          <p className="px-label">Topic</p>
          <h2 className="text-lg leading-tight">{map.topic}</h2>
        </div>
        <PixelButton variant="ghost" onClick={onClose} aria-label="Close progress">✕</PixelButton>
      </div>
      <div className="font-dialogue">
        <span className="px-label mr-2">Overall</span>
        <BlockBar value={map.overall} max={100} label={`Overall ${map.overall}%`} /> <span>{map.overall}%</span>
        <p className="px-label mt-1">Target {map.target}/5 for every subskill</p>
      </div>
      <ul className="-mr-2 flex-1 space-y-1 overflow-y-auto pr-2">
        {map.rows.map((r) =>
          r.isBranch ? (
            <li key={r.key} className="px-label pt-3">{r.name}</li>
          ) : (
            <li key={r.key}>
              <button
                className="w-full py-1.5 text-left font-dialogue"
                aria-expanded={open === r.key}
                onClick={() => setOpen(open === r.key ? null : r.key)}
                style={{ paddingLeft: r.depth * 12 }}
              >
                <span className="flex flex-wrap items-baseline justify-between gap-x-3">
                  <span style={{ color: r.isFocus ? "var(--c-accent)" : undefined }}>
                    {r.isFocus ? "► " : r.atTarget ? "✓ " : "  "}
                    {r.name}
                  </span>
                  <span className="whitespace-nowrap">
                    <BlockBar value={r.level} label={`${r.name}: level ${r.level} of 5, ${r.label}`} /> {r.level}/5
                  </span>
                </span>
              </button>
              {open === r.key && <SkillDetails d={detail(r.key)} />}
            </li>
          ),
        )}
      </ul>
      <div>
        <button className="px-label underline" onClick={() => setShowText((v) => !v)} aria-expanded={showText}>
          {showText ? "Hide" : "Show"} text version
        </button>
        {showText && <pre className="blocks mt-2 max-h-48 overflow-auto text-sm" aria-label="Skill map as text">{map.text}</pre>}
      </div>
    </PixelFrame>
  );
}

function SkillDetails({ d }: { d?: SkillDetail }) {
  if (!d) return null;
  return (
    <div className="mb-2 ml-3 space-y-2 py-2 pl-3 text-sm" style={{ boxShadow: "inset 4px 0 0 var(--c-dim)" }}>
      <p className="opacity-80">{d.label}{d.description ? ` — ${d.description}` : ""}</p>
      {d.recent.length > 0 && (
        <div>
          <p className="px-label">Recent checks</p>
          <ul className="space-y-1">
            {d.recent.map((r, i) => (
              <li key={i}>
                <span style={{ color: r.outcome === "correct" ? "#7dffb0" : r.outcome === "partial" ? "var(--c-accent)" : "#ff8a8a" }}>{r.outcome}</span>
                <span className="opacity-60"> · {r.kind}{r.prompted ? " · prompted" : ""}</span> — {r.summary}
              </li>
            ))}
          </ul>
        </div>
      )}
      {d.misconceptions.length > 0 && (
        <div>
          <p className="px-label">Misconceptions</p>
          <ul>
            {d.misconceptions.map((m, i) => (
              <li key={i} style={{ textDecoration: m.resolved ? "line-through" : undefined, opacity: m.resolved ? 0.6 : 1 }}>
                {m.label}{m.resolved ? " (resolved)" : ""}
              </li>
            ))}
          </ul>
        </div>
      )}
      {d.history.length > 0 && (
        <div>
          <p className="px-label">Level history</p>
          <ul>
            {d.history.map((h, i) => (
              <li key={i}>
                {h.from} → {h.to} · {REASON[h.reason] ?? h.reason}
              </li>
            ))}
          </ul>
        </div>
      )}
      {d.nextReviewAt && <p className="opacity-60">Will resurface around {new Date(d.nextReviewAt).toLocaleString()}</p>}
    </div>
  );
}
