# AI provider integration guide

## How it fits together

```
tutoring engine ──► callStructured() ──► AIAdapter.chat()  ◄── one per protocol family
                     (validate + retry)     ├─ openai-compatible   (fetch; covers most vendors)
                                            ├─ anthropic           (official @anthropic-ai/sdk)
                                            ├─ gemini              (fetch; Generative Language API)
                                            └─ mock                (dev only, scripted)
```

* `src/server/ai/catalog.ts` lists the providers: protocol, default base URL, whether a key is required, JSON mode
  (`schema` / `object` / `none`), whether models can be discovered, docs link, and `verified` status.
* `src/server/ai/registry.ts` turns a stored connection into an adapter plus context. The key is decrypted here and
  exists only for the duration of the call.
* `src/server/ai/structured.ts` sends the JSON schema, plus a compact example shape for weaker models. It validates
  the reply with zod, makes one corrective retry, and otherwise fails the turn **without changing state**.
* Endpoint URLs pass an SSRF guard. Private and loopback addresses are blocked unless `ALLOW_PRIVATE_ENDPOINTS=true`.

### Adding a provider

* **OpenAI-compatible vendor:** add one `oai({...})` entry to `PROVIDERS`. No code changes are needed. Set
  `jsonMode` conservatively (`object` or `none`). If a provider rejects `response_format`, the adapter automatically
  retries without it and remembers that.
* **New protocol:** implement `AIAdapter` (`chat`, and optionally `listModels`) in `src/server/ai/adapters/`, map
  errors to `AIError` kinds, and register it in `registry.ts`.

## Status: what has actually been tested

“Tested” means exercised end-to-end in this repository: connection test, structured tutoring turns and error paths.
Everything else is **implemented against the provider's documented API but not yet verified here**. The UI labels these
“integration unverified”.

| Provider | Protocol | JSON mode | Status | Notes |
|---|---|---|---|---|
| Scripted mock | mock | n/a | ✅ tested | Full lifecycle e2e (`test/e2e/lifecycle.mjs`). Not an AI. |
| Ollama | openai-compatible | json_object | ✅ tested (connectivity, one-off answers, intent, curriculum, diagnostic turns) | Tested with Ollama 0.3.14 + `llama3.1:8b`. An 8B model often breaks the response contract; the engine rejects those replies safely, but whole sessions don't complete reliably. Use a stronger model (≈30B+ or a frontier API model) for real learning. Ollama ≥0.5 supports schema-constrained output; switch the catalog entry to `schema` once you're on it. |
| OpenAI | openai-compatible | json_schema (strict) | ⚠️ untested | |
| Anthropic | anthropic (SDK) | `output_config.format` json_schema | ⚠️ untested | Suggested ids: `claude-opus-5-5`, `claude-sonnet-5-5`, `claude-haiku-5-5`. No sampling/thinking params are sent (current models reject them). Forced tool use is deliberately not used. |
| Google Gemini | gemini | responseMimeType json | ⚠️ untested | |
| OpenRouter, DeepSeek, xAI, Moonshot/Kimi, Qwen (DashScope intl), Groq, Together, Fireworks, Mistral, Cohere (compat), Cerebras, DeepInfra | openai-compatible | json_object | ⚠️ untested | Base URLs from vendor docs; verify with **Test**. |
| Z.ai, MiniMax, Hugging Face router, NVIDIA NIM | openai-compatible | none (prompt + validation) | ⚠️ untested | |
| Azure AI Foundry (OpenAI v1 endpoint), LiteLLM, Portkey, LM Studio, vLLM, llama.cpp, custom | openai-compatible | varies | ⚠️ untested | Base URL editable; extra headers supported for gateways. |
| Amazon Bedrock, Vertex AI, Cohere v2 native, Replicate, Cloudflare Workers AI, Requesty, Meta Llama API | — | — | 🔜 planned | Many are reachable today through OpenRouter or LiteLLM. |

**No model ids are invented.** Except for Anthropic's current ids, the app relies on live discovery (`GET /models`) or
manual entry.

### Not yet implemented

* **Streaming.** All adapters are non-streaming; the typewriter effect provides the reveal. Structured JSON turns
  benefit little from token streaming, but it is planned for one-off answers.
* **Per-model capability metadata from provider APIs.** Capabilities are currently per provider.
* **Token/cost accounting per user.** Usage is captured per call but not yet stored.

## Choosing a model

The engine is model-agnostic, but evaluation quality is not. The model has to follow a JSON contract and judge answers
strictly. Frontier models (Claude, GPT, Gemini, large open models served via OpenRouter, Groq or Together) are
recommended. Small local models are fine for experimenting with the UI.
