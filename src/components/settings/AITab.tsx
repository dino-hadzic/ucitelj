"use client";

import { useEffect, useMemo, useState } from "react";
import { Field, Notice, PixelButton, PixelFrame } from "@/components/pixel";
import { usePrefs } from "@/components/providers/PrefsProvider";
import { api, toUiError, type UiError } from "@/lib/api";
import type { ConnectionDTO, ProviderDef } from "@/lib/types";

const GROUPS: Record<string, string> = { direct: "Model providers", gateway: "Gateways", inference: "Inference hosts", enterprise: "Enterprise", local: "Local / self-hosted", dev: "Development" };

export function AITab() {
  const { prefs, update } = usePrefs();
  const [providers, setProviders] = useState<ProviderDef[]>([]);
  const [planned, setPlanned] = useState<string[]>([]);
  const [connections, setConnections] = useState<ConnectionDTO[]>([]);
  const [adding, setAdding] = useState(false);
  const [error, setError] = useState<UiError | null>(null);

  const load = async () => {
    const [p, c] = await Promise.all([api<{ providers: ProviderDef[]; planned: string[] }>("/api/v1/providers"), api<{ connections: ConnectionDTO[] }>("/api/v1/connections")]);
    setProviders(p.providers);
    setPlanned(p.planned);
    setConnections(c.connections);
  };
  useEffect(() => {
    load().catch((e) => setError(toUiError(e)));
  }, []);

  return (
    <div className="space-y-5">
      <p className="font-dialogue opacity-80">
        Connect any model you like. Keys are encrypted on the server and never shown again — only a masked hint. Switching models never resets your progress.
      </p>
      {error && <Notice tone="error" code={error.code} detail={error.detail}>{error.message}</Notice>}
      {connections.length === 0 && !adding && <Notice>No AI connected yet. Add one to start learning.</Notice>}
      <ul className="space-y-3">
        {connections.map((c) => (
          <ConnectionCard
            key={c.id}
            c={c}
            isDefault={prefs.defaultConnectionId === c.id}
            onDefault={(model) => update({ defaultConnectionId: c.id, defaultModel: model })}
            onChange={load}
          />
        ))}
      </ul>
      {adding ? (
        <AddConnection providers={providers} onDone={() => { setAdding(false); load(); }} onCancel={() => setAdding(false)} />
      ) : (
        <PixelButton variant="primary" onClick={() => setAdding(true)} heart>Add AI provider</PixelButton>
      )}
      {planned.length > 0 && <p className="text-sm opacity-60">Planned native integrations: {planned.join(", ")}. Many are reachable today through OpenRouter, LiteLLM or an OpenAI-compatible endpoint.</p>}
    </div>
  );
}

function ConnectionCard({ c, isDefault, onDefault, onChange }: { c: ConnectionDTO; isDefault: boolean; onDefault: (model: string | null) => void; onChange: () => void }) {
  const [models, setModels] = useState<{ id: string; label?: string }[] | null>(null);
  const [model, setModel] = useState(c.defaultModel ?? "");
  const [busy, setBusy] = useState<string | null>(null);
  const [msg, setMsg] = useState<{ tone: "ok" | "error" | "info"; text: string; code?: string | null } | null>(null);
  const [newKey, setNewKey] = useState("");
  const [editKey, setEditKey] = useState(false);

  async function discover() {
    setBusy("models");
    try {
      const r = await api<{ models: { id: string; label?: string }[]; discovered: boolean; error?: string; errorCode?: string }>(`/api/v1/connections/${c.id}/models`);
      setModels(r.models);
      if (r.error) setMsg({ tone: "error", text: r.error, code: r.errorCode });
      else if (!r.discovered) setMsg({ tone: "info", text: "This provider doesn't list models; type a model id." });
    } catch (e) {
      const err = toUiError(e, "Could not list models.");
      setMsg({ tone: "error", text: err.message, code: err.code });
    } finally {
      setBusy(null);
    }
  }
  // The tutor uses the connection's model, so persist edits even when Test isn't pressed.
  async function saveModel() {
    if (model.trim() === (c.defaultModel ?? "")) return;
    try {
      await api(`/api/v1/connections/${c.id}`, { method: "PATCH", body: { defaultModel: model.trim() || null } });
      if (isDefault) onDefault(model.trim() || null);
      onChange();
    } catch (e) {
      fail(e, "Could not save the model.");
    }
  }
  async function test() {
    setBusy("test");
    setMsg(null);
    try {
      if (model !== (c.defaultModel ?? "")) await api(`/api/v1/connections/${c.id}`, { method: "PATCH", body: { defaultModel: model || null } });
      const r = await api<{ result: { ok: boolean; latencyMs: number | null; error: string | null; errorCode: string | null } }>(`/api/v1/connections/${c.id}/test`, { body: { model } });
      setMsg(r.result.ok ? { tone: "ok", text: `Connected · ${r.result.latencyMs} ms` } : { tone: "error", text: r.result.error ?? "Failed.", code: r.result.errorCode });
      onChange();
    } catch (e) {
      const err = toUiError(e, "Test failed.");
      setMsg({ tone: "error", text: err.message, code: err.code });
    } finally {
      setBusy(null);
    }
  }
  const fail = (e: unknown, fallback: string) => {
    const err = toUiError(e, fallback);
    setMsg({ tone: "error", text: err.message, code: err.code });
  };
  async function saveKey() {
    try {
      await api(`/api/v1/connections/${c.id}`, { method: "PATCH", body: { apiKey: newKey } });
    } catch (e) {
      return fail(e, "Could not save the key.");
    }
    setNewKey("");
    setEditKey(false);
    setMsg({ tone: "info", text: "Key replaced. Test the connection." });
    onChange();
  }
  async function remove() {
    if (!confirm(`Remove "${c.label}"? Its stored key is deleted permanently.`)) return;
    try {
      await api(`/api/v1/connections/${c.id}`, { method: "DELETE" });
    } catch (e) {
      return fail(e, "Could not remove the connection.");
    }
    onChange();
  }

  return (
    <li>
      <PixelFrame variant={isDefault ? "accent" : undefined} className="space-y-3">
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div>
            <p className="text-lg">{c.label} {isDefault && <span className="px-label" style={{ color: "var(--c-accent)" }}>· default</span>}</p>
            <p className="font-dialogue text-base opacity-70">
              {c.providerName} · {c.hasKey ? `key ${c.keyHint}` : "no key"} · status: <span style={{ color: c.status === "ok" ? "#7dffb0" : c.status === "error" ? "#ff8a8a" : undefined }}>{c.status}</span>
              {c.verified === "untested" && <span title="Implemented against the provider's documented API but not yet verified end-to-end by the project."> · integration unverified</span>}
            </p>
            {c.baseUrl && <p className="text-sm opacity-60">{c.baseUrl}</p>}
          </div>
          <PixelButton variant="danger" onClick={remove} aria-label={`Remove ${c.label}`}>Remove</PixelButton>
        </div>
        <div className="flex flex-wrap items-end gap-2">
          <div className="min-w-56 flex-1">
            <Field label="Model">
              {(id) => (
                <>
                  <input id={id} list={`models-${c.id}`} className="px-input" value={model} onChange={(e) => setModel(e.target.value)} onBlur={saveModel} placeholder="model id" />
                  <datalist id={`models-${c.id}`}>{models?.map((m) => <option key={m.id} value={m.id}>{m.label}</option>)}</datalist>
                </>
              )}
            </Field>
          </div>
          <PixelButton onClick={discover} disabled={!!busy}>{busy === "models" ? "…" : "List models"}</PixelButton>
          <PixelButton onClick={test} disabled={!!busy || !model}>{busy === "test" ? "Testing…" : "Test"}</PixelButton>
          {!isDefault && <PixelButton onClick={async () => { await saveModel(); onDefault(model.trim() || null); }}>Make default</PixelButton>}
        </div>
        {editKey ? (
          <div className="flex flex-wrap items-end gap-2">
            <input className="px-input flex-1" type="password" autoComplete="off" value={newKey} onChange={(e) => setNewKey(e.target.value)} placeholder="New API key" aria-label="New API key" />
            <PixelButton onClick={saveKey} disabled={!newKey}>Save key</PixelButton>
            <PixelButton variant="ghost" onClick={() => setEditKey(false)}>Cancel</PixelButton>
          </div>
        ) : (
          <button className="px-label underline" onClick={() => setEditKey(true)}>{c.hasKey ? "Replace key" : "Add key"}</button>
        )}
        {c.lastError && !msg && <Notice tone="error" code={c.lastErrorCode}>{c.lastError}</Notice>}
        {msg && <Notice tone={msg.tone} code={msg.code}>{msg.text}</Notice>}
      </PixelFrame>
    </li>
  );
}

function AddConnection({ providers, onDone, onCancel }: { providers: ProviderDef[]; onDone: () => void; onCancel: () => void }) {
  const [providerId, setProviderId] = useState(providers[0]?.id ?? "openai");
  const def = useMemo(() => providers.find((p) => p.id === providerId), [providers, providerId]);
  const [apiKey, setApiKey] = useState("");
  const [baseUrl, setBaseUrl] = useState("");
  const [label, setLabel] = useState("");
  const [model, setModel] = useState("");
  const [error, setError] = useState<UiError | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    setBaseUrl(def?.baseUrlEditable ? (def.defaultBaseUrl ?? "") : "");
    setModel(def?.suggestedModels[0] ?? "");
  }, [def]);

  async function save(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await api("/api/v1/connections", {
        body: {
          providerId,
          label: label || undefined,
          apiKey: apiKey || undefined,
          baseUrl: def?.baseUrlEditable && baseUrl && baseUrl !== def.defaultBaseUrl ? baseUrl : def?.defaultBaseUrl ? undefined : baseUrl || undefined,
          defaultModel: model || null,
        },
      });
      onDone();
    } catch (err) {
      setError(toUiError(err, "Could not save."));
      setBusy(false);
    }
  }

  const grouped = Object.entries(GROUPS).map(([g, name]) => ({ name, items: providers.filter((p) => p.group === g) })).filter((g) => g.items.length);

  return (
    <PixelFrame as="form" onSubmit={save} className="space-y-4">
      <p className="px-label" style={{ color: "var(--c-accent)" }}>New connection</p>
      <Field label="Integration">
        {(id) => (
          <select id={id} className="px-input" value={providerId} onChange={(e) => setProviderId(e.target.value)}>
            {grouped.map((g) => (
              <optgroup key={g.name} label={g.name}>
                {g.items.map((p) => (
                  <option key={p.id} value={p.id}>{p.name}{p.verified === "tested" ? " ✓" : ""}</option>
                ))}
              </optgroup>
            ))}
          </select>
        )}
      </Field>
      {def?.notes && <p className="text-sm opacity-70">{def.notes}</p>}
      {def?.verified === "untested" && <p className="text-sm opacity-60">This integration follows the provider&apos;s documented API but hasn&apos;t been verified end-to-end yet. Use “Test” after saving.</p>}
      <Field label="Label (optional)">{(id) => <input id={id} className="px-input" value={label} onChange={(e) => setLabel(e.target.value)} placeholder={def?.name} maxLength={60} />}</Field>
      {(def?.keyRequired || def?.group === "gateway" || def?.id === "custom-openai") && (
        <Field label={def?.keyRequired ? "API key" : "API key (optional)"} hint="Sent once to this server, encrypted at rest, never shown again. Use HTTPS when the app is reachable from other devices.">
          {(id) => <input id={id} className="px-input" type="password" autoComplete="off" required={def?.keyRequired} value={apiKey} onChange={(e) => setApiKey(e.target.value)} />}
        </Field>
      )}
      {(def?.baseUrlEditable || !def?.defaultBaseUrl) && def?.protocol !== "mock" && (
        <Field label="Endpoint URL" hint="OpenAI-compatible base URL, usually ending in /v1.">
          {(id) => <input id={id} className="px-input" type="url" required={!def?.defaultBaseUrl} value={baseUrl} onChange={(e) => setBaseUrl(e.target.value)} placeholder="https://…/v1" />}
        </Field>
      )}
      <Field label="Default model" hint="You can list available models after saving.">
        {(id) => (
          <>
            <input id={id} list="suggested" className="px-input" value={model} onChange={(e) => setModel(e.target.value)} placeholder="model id" />
            <datalist id="suggested">{def?.suggestedModels.map((m) => <option key={m} value={m} />)}</datalist>
          </>
        )}
      </Field>
      {error && <Notice tone="error" code={error.code} detail={error.detail}>{error.message}</Notice>}
      <div className="flex gap-2">
        <PixelButton type="submit" variant="primary" disabled={busy}>Save</PixelButton>
        <PixelButton variant="ghost" onClick={onCancel}>Cancel</PixelButton>
      </div>
    </PixelFrame>
  );
}
