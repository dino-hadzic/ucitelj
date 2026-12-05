"use client";

import { useEffect, useMemo, useState } from "react";
import type { Expression } from "@/domain/personalities/personalities";
import type { PortraitPalette } from "@/domain/themes/themes";
import { compose, RUNE, toRuns } from "./sprite";

interface Props {
  expression: Expression;
  palette: PortraitPalette;
  size?: number;
  animate?: boolean;
  speaking?: boolean;
  className?: string;
}

const EXPRESSION_LABEL: Record<Expression, string> = {
  idle: "calm",
  listening: "listening",
  thinking: "thinking",
  speaking: "speaking",
  curious: "curious",
  confused: "puzzled",
  challenging: "challenging",
  satisfied: "satisfied",
  encouraging: "encouraging",
  serious: "serious",
};

export function MentorPortrait({ expression, palette, size = 192, animate = true, speaking = false, className }: Props) {
  const [blink, setBlink] = useState(false);
  const [mouthOpen, setMouthOpen] = useState(false);

  // Occasional blink — purposeful idle life, not random decoration.
  useEffect(() => {
    if (!animate) return;
    let t: ReturnType<typeof setTimeout>;
    const loop = () => {
      t = setTimeout(() => {
        setBlink(true);
        setTimeout(() => setBlink(false), 140);
        loop();
      }, 3500 + Math.random() * 3000);
    };
    loop();
    return () => clearTimeout(t);
  }, [animate]);

  // Mouth flaps only while text is actually being typed out.
  useEffect(() => {
    if (!animate || !speaking) {
      setMouthOpen(false);
      return;
    }
    const i = setInterval(() => setMouthOpen((m) => !m), 140);
    return () => clearInterval(i);
  }, [animate, speaking]);

  const shown: Expression | "blink" = blink ? "blink" : speaking && mouthOpen ? "speaking" : expression;
  const runs = useMemo(() => toRuns(compose(shown)), [shown]);
  const color: Record<string, string> = {
    O: palette.outline,
    H: palette.hood,
    h: palette.hoodShade,
    S: palette.skin,
    s: palette.skinShade,
    E: palette.eye,
    G: palette.glow,
  };

  return (
    <div className={className} style={{ width: size, height: size, position: "relative" }}>
      <svg
        viewBox="0 0 32 32"
        width={size}
        height={size}
        shapeRendering="crispEdges"
        role="img"
        aria-label={`Veyl, the mentor, looking ${EXPRESSION_LABEL[expression]}`}
        className={animate ? "portrait-bob" : undefined}
      >
        {runs.map((r, i) => (
          <rect key={i} x={r.x} y={r.y} width={r.w} height={1} fill={color[r.k]} />
        ))}
      </svg>
      {(expression === "thinking" || expression === "curious") && (
        <svg viewBox="0 0 5 5" width={size / 6.4} height={size / 6.4} shapeRendering="crispEdges" aria-hidden className={animate ? "rune-float" : undefined} style={{ position: "absolute", right: size * 0.08, top: size * 0.1 }}>
          {RUNE.flatMap((row, y) => row.split("").map((k, x) => (k === "G" ? <rect key={`${x}-${y}`} x={x} y={y} width={1} height={1} fill={palette.glow} /> : null)))}
        </svg>
      )}
    </div>
  );
}
