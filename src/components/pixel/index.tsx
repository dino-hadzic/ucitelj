"use client";

import { forwardRef, useId } from "react";

type Div = React.HTMLAttributes<HTMLDivElement>;

export function PixelFrame({ className = "", variant, as: As = "div", ...rest }: Div & { variant?: "accent" | "dim" | "flat"; as?: "div" | "section" | "aside" | "header" | "form" }) {
  const Tag = As as "div";
  return <Tag className={`px-frame ${variant ?? ""} ${className}`} {...rest} />;
}

export const PixelButton = forwardRef<HTMLButtonElement, React.ButtonHTMLAttributes<HTMLButtonElement> & { variant?: "primary" | "ghost" | "danger"; heart?: boolean }>(
  function PixelButton({ className = "", variant, heart, children, type = "button", ...rest }, ref) {
    return (
      <button ref={ref} type={type} className={`px-btn ${variant ?? ""} ${className}`} {...rest}>
        {heart && <span className="heart" aria-hidden>♦</span>}
        {children}
      </button>
    );
  },
);

export function Field({ label, hint, children, error }: { label: string; hint?: string; error?: string | null; children: (id: string) => React.ReactNode }) {
  const id = useId();
  return (
    <div className="flex flex-col gap-1.5">
      <label htmlFor={id} className="px-label">
        {label}
      </label>
      {children(id)}
      {hint && !error && <p className="text-sm opacity-60">{hint}</p>}
      {error && (
        <p role="alert" className="text-sm" style={{ color: "#ff8a8a" }}>
          {error}
        </p>
      )}
    </div>
  );
}

export function Toggle({ label, checked, onChange, hint }: { label: string; checked: boolean; onChange: (v: boolean) => void; hint?: string }) {
  const id = useId();
  return (
    <div className="flex items-start justify-between gap-4 py-2">
      <div>
        <label htmlFor={id} className="cursor-pointer">
          {label}
        </label>
        {hint && <p className="text-sm opacity-60">{hint}</p>}
      </div>
      <button id={id} role="switch" aria-checked={checked} onClick={() => onChange(!checked)} className="px-btn shrink-0 !min-h-9 !px-3 font-dialogue" style={{ minWidth: 72 }}>
        {checked ? "■ ON" : "□ OFF"}
      </button>
    </div>
  );
}

/** Block-character progress bar (█/░) with an accessible text equivalent. */
export function BlockBar({ value, max = 5, cells = 10, label }: { value: number; max?: number; cells?: number; label?: string }) {
  const filled = Math.max(0, Math.min(cells, Math.round((value / max) * cells)));
  return (
    <span className="blocks" role="img" aria-label={label ?? `${value} of ${max}`}>
      <span className="full">{"█".repeat(filled)}</span>
      <span className="light">{"░".repeat(cells - filled)}</span>
    </span>
  );
}

export function Tabs<T extends string>({ tabs, value, onChange, label }: { tabs: { id: T; label: string }[]; value: T; onChange: (t: T) => void; label: string }) {
  return (
    <div role="tablist" aria-label={label} className="flex gap-1 overflow-x-auto" onKeyDown={(e) => {
      const i = tabs.findIndex((t) => t.id === value);
      if (e.key === "ArrowRight") onChange(tabs[(i + 1) % tabs.length].id);
      if (e.key === "ArrowLeft") onChange(tabs[(i - 1 + tabs.length) % tabs.length].id);
    }}>
      {tabs.map((t) => (
        <button key={t.id} role="tab" id={`tab-${t.id}`} aria-controls={`panel-${t.id}`} aria-selected={value === t.id} tabIndex={value === t.id ? 0 : -1} className="px-tab" onClick={() => onChange(t.id)}>
          {t.label}
        </button>
      ))}
    </div>
  );
}

export function Notice({ tone = "info", children }: { tone?: "info" | "error" | "ok"; children: React.ReactNode }) {
  const color = tone === "error" ? "#ff8a8a" : tone === "ok" ? "#7dffb0" : "var(--c-accent)";
  return (
    <div role={tone === "error" ? "alert" : "status"} className="font-dialogue px-3 py-2" style={{ color, boxShadow: `inset 4px 0 0 ${color}` }}>
      {children}
    </div>
  );
}
