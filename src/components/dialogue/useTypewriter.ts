"use client";

import { useCallback, useEffect, useRef, useState } from "react";

/**
 * Reveals `text` progressively. `enabled=false` shows it immediately.
 * Pauses briefly on punctuation for natural rhythm. `skip()` completes instantly.
 */
export function useTypewriter(text: string, opts: { enabled: boolean; cps: number; onTick?: (ch: string) => void }) {
  const [count, setCount] = useState(opts.enabled ? 0 : text.length);
  const raf = useRef<ReturnType<typeof setTimeout> | null>(null);
  const tick = useRef(opts.onTick);
  tick.current = opts.onTick;

  useEffect(() => {
    if (!opts.enabled) {
      setCount(text.length);
      return;
    }
    setCount(0);
    let i = 0;
    const base = 1000 / Math.max(5, opts.cps);
    const step = () => {
      i = Math.min(text.length, i + 1);
      setCount(i);
      const ch = text[i - 1] ?? "";
      tick.current?.(ch);
      if (i >= text.length) return;
      const pause = /[.!?]/.test(ch) ? base * 6 : /[,;:—]/.test(ch) ? base * 3 : ch === "\n" ? base * 4 : base;
      raf.current = setTimeout(step, pause);
    };
    raf.current = setTimeout(step, base);
    return () => {
      if (raf.current) clearTimeout(raf.current);
    };
  }, [text, opts.enabled, opts.cps]);

  const skip = useCallback(() => {
    if (raf.current) clearTimeout(raf.current);
    setCount(text.length);
  }, [text]);

  return { shown: text.slice(0, count), done: count >= text.length, skip };
}

/** Tiny original square-wave "voice" blip, generated on the fly (no audio assets). */
let ctx: AudioContext | null = null;
export function blip(pitch = 520) {
  try {
    ctx ??= new AudioContext();
    const o = ctx.createOscillator();
    const g = ctx.createGain();
    o.type = "square";
    o.frequency.value = pitch + Math.random() * 30;
    g.gain.value = 0.025;
    g.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + 0.05);
    o.connect(g).connect(ctx.destination);
    o.start();
    o.stop(ctx.currentTime + 0.05);
  } catch {
    /* audio unavailable */
  }
}
