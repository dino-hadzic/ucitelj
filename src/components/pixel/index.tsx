"use client";

import { forwardRef, useId, useState } from "react";
import { explainError } from "@/lib/error-help";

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

/** Status line. Error notices get an (i) button that opens a card explaining the error `code` and how to fix it. */
export function Notice({ tone = "info", code, detail, children }: { tone?: "info" | "error" | "ok"; code?: string | null; detail?: string | null; children: React.ReactNode }) {
  const color = tone === "error" ? "#ff8a8a" : tone === "ok" ? "#7dffb0" : "var(--c-accent)";
  const [open, setOpen] = useState(false);
  const helpId = useId();
  const help = tone === "error" ? explainError(code) : null;
  return (
    <div className="flex min-w-0 flex-1 flex-col gap-2">
      <div role={tone === "error" ? "alert" : "status"} className="font-dialogue flex items-start justify-between gap-3 px-3 py-2" style={{ color, boxShadow: `inset 4px 0 0 ${color}` }}>
        <div className="min-w-0">{children}</div>
        {help && (
          <button type="button" className="px-btn shrink-0 !min-h-8 !px-2.5 font-dialogue" aria-expanded={open} aria-controls={helpId} aria-label="What does this error mean?" title="What does this mean?" onClick={() => setOpen((v) => !v)}>
            {open ? "×" : "i"}
          </button>
        )}
      </div>
      {help && open && (
        <PixelFrame id={helpId} variant="dim" className="font-dialogue space-y-2" role="region" aria-label="Error explanation">
          <p className="px-label" style={{ color: "var(--c-accent)" }}>{help.title}</p>
          <p>{help.why}</p>
          {help.fix.length > 0 && (
            <>
              <p className="px-label">What to do</p>
              <ul className="space-y-1">{help.fix.map((f) => <li key={f}>▸ {f}</li>)}</ul>
            </>
          )}
          {detail && (
            <>
              <p className="px-label">Details</p>
              <p className="break-words text-sm opacity-80">{detail}</p>
            </>
          )}
          {code && <p className="text-sm opacity-50">Error code: {code}</p>}
        </PixelFrame>
      )}
    </div>
  );
}
