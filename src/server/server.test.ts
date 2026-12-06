import { beforeAll, describe, expect, it } from "vitest";
import { randomBytes } from "node:crypto";

beforeAll(() => {
  process.env.APP_ENCRYPTION_KEY = randomBytes(32).toString("base64");
  process.env.APP_ENCRYPTION_KEY_VERSION = "1";
  process.env.DATABASE_URL ??= "postgresql://test";
});

describe("secret encryption", () => {
  it("round-trips and binds ciphertext to its owner (AAD)", async () => {
    const { seal, open, maskKey } = await import("./crypto/secrets");
    const s = seal("sk-live-abcdef123456", "provider-connection:c1:u1");
    expect(s.cipher).not.toContain("sk-live");
    expect(open(s, "provider-connection:c1:u1")).toBe("sk-live-abcdef123456");
    expect(() => open(s, "provider-connection:c1:u2")).toThrow();
    expect(maskKey("sk-live-abcdef123456")).toBe("sk-…3456");
  });
});

describe("log redaction", () => {
  it("redacts secret-looking keys and values", async () => {
    const { redact } = await import("./logger");
    const out = redact({ apiKey: "x", nested: { authorization: "Bearer y" }, msg: "failed with sk-abcdefghijklmnop" }) as Record<string, unknown>;
    expect(out.apiKey).toBe("[redacted]");
    expect((out.nested as Record<string, unknown>).authorization).toBe("[redacted]");
    expect(out.msg).toBe("failed with [redacted]");
  });
});

describe("structured output helpers", () => {
  it("extracts JSON from fenced or chatty output", async () => {
    const { affordableTokens } = await import("./ai/adapters/openai-compatible");
    expect(affordableTokens('{"error":{"message":"This request requires more credits, or fewer max_tokens. You requested up to 6000 tokens, but can only afford 2103. To increase, visit https://openrouter.ai/settings/credits","code":402}}')).toEqual({ requested: 6000, afford: 2103 });
    expect(affordableTokens("insufficient_quota")).toBeNull();
    const { extractJson } = await import("./ai/structured");
    expect(extractJson('Sure!\n```json\n{"a":1}\n```')).toEqual({ a: 1 });
    expect(extractJson('prefix {"a":{"b":2}} suffix')).toEqual({ a: { b: 2 } });
    expect(() => extractJson("no json here")).toThrow();
    const withCode = { mentor_message: "Look:\n```python\ndef f(n):\n    return f(n - 1)\n```\nTrace it.", q: "{x}" };
    expect(extractJson(JSON.stringify(withCode))).toEqual(withCode);
    expect(extractJson("```json\n" + JSON.stringify(withCode, null, 2) + "\n```")).toEqual(withCode);
    expect(extractJson("Here you go:\n" + JSON.stringify(withCode))).toEqual(withCode);
    expect(extractJson("Here is the {requested} object:\n```json\n" + JSON.stringify(withCode) + "\n```\nDone {ok}.")).toEqual(withCode);
    expect(extractJson("[" + JSON.stringify(withCode) + "]")).toEqual(withCode);
    expect(extractJson('{"a":"brace } and \\" quote","b":{"c":1}}')).toEqual({ a: 'brace } and " quote', b: { c: 1 } });
  });
  it("produces a strict JSON schema (all required, no extra props)", async () => {
    const { toStrictJsonSchema } = await import("./ai/structured");
    const { TurnProposal } = await import("@/domain/tutor/schemas");
    const s = toStrictJsonSchema(TurnProposal) as { required: string[]; additionalProperties: boolean; properties: Record<string, unknown> };
    expect(s.additionalProperties).toBe(false);
    expect(s.required.sort()).toEqual(Object.keys(s.properties).sort());
    expect(JSON.stringify(s)).not.toMatch(/minLength|maxLength|minimum|maximum/);
  });
});

describe("SSRF guard", () => {
  it("blocks private endpoints unless allowed", async () => {
    const { assertSafeEndpoint } = await import("./ai/url-guard");
    await expect(assertSafeEndpoint("http://127.0.0.1:11434/v1", false)).rejects.toThrow();
    await expect(assertSafeEndpoint("https://10.0.0.5/v1", false)).rejects.toThrow();
    await expect(assertSafeEndpoint("https://user:pw@example.com/v1", true)).rejects.toThrow();
    await expect(assertSafeEndpoint("http://127.0.0.1:11434/v1", true)).resolves.toBeInstanceOf(URL);
    for (const u of ["https://[::ffff:127.0.0.1]/v1", "https://[::ffff:a9fe:a9fe]/v1", "https://[::ffff:172.20.0.1]/v1", "https://[fe90::1]/v1", "https://169.254.169.254/v1"])
      await expect(assertSafeEndpoint(u, false)).rejects.toThrow(/Private-network/);
  });
});

describe("provider responses that fail after the headers", () => {
  async function serve(handler: (res: import("node:http").ServerResponse) => void) {
    const http = await import("node:http");
    const srv = http.createServer((_req, res) => handler(res));
    await new Promise<void>((r) => srv.listen(0, "127.0.0.1", r));
    const port = (srv.address() as import("node:net").AddressInfo).port;
    return { url: `http://127.0.0.1:${port}`, close: () => srv.close() };
  }

  it("turns a timeout while reading the body into an AIError", async () => {
    const { fetchJson } = await import("./ai/adapters/http");
    const { AIError } = await import("./ai/types");
    const s = await serve((res) => {
      res.writeHead(200, { "content-type": "application/json" });
      res.write("\n");
    });
    const err = await fetchJson(s.url, { timeoutMs: 300, label: "P" }).catch((e) => e);
    s.close();
    expect(err).toBeInstanceOf(AIError);
    expect(err.kind).toBe("timeout");
  });

  it("maps an error object in a 200 body to its status", async () => {
    const { openAICompatible } = await import("./ai/adapters/openai-compatible");
    const { AIError } = await import("./ai/types");
    const s = await serve((res) => {
      res.writeHead(200, { "content-type": "application/json" });
      res.end('\n\n{"error":{"code":402,"message":"Insufficient credits"}}');
    });
    const err = await openAICompatible
      .chat({ model: "m", system: "s", messages: [{ role: "user", content: "hi" }] }, { baseUrl: s.url, apiKey: null, extraHeaders: {}, timeoutMs: 2000, capabilities: { jsonMode: "none" } } as never)
      .catch((e) => e);
    s.close();
    expect(err).toBeInstanceOf(AIError);
    expect(err.kind).toBe("quota");
  });
});

describe("embedded provider errors", () => {
  it("retries a 200-body 402 with the affordable budget", async () => {
    const http = await import("node:http");
    const bodies: { max_tokens: number }[] = [];
    const srv = http.createServer((req, res) => {
      let b = "";
      req.on("data", (c) => (b += c));
      req.on("end", () => {
        bodies.push(JSON.parse(b));
        res.writeHead(200, { "content-type": "application/json" });
        res.end(bodies.length === 1 ? '{"error":{"code":402,"message":"This request requires more credits. You requested up to 4000 tokens, but can only afford 2500."}}' : '{"choices":[{"message":{"content":"ok"}}]}');
      });
    });
    await new Promise<void>((r) => srv.listen(0, "127.0.0.1", r));
    const port = (srv.address() as import("node:net").AddressInfo).port;
    const { openAICompatible } = await import("./ai/adapters/openai-compatible");
    const out = await openAICompatible.chat({ model: "m", system: "s", messages: [{ role: "user", content: "hi" }], maxTokens: 4000 }, { baseUrl: `http://127.0.0.1:${port}`, apiKey: null, extraHeaders: {}, timeoutMs: 2000, capabilities: { jsonMode: "none" } } as never);
    srv.close();
    expect(out.text).toBe("ok");
    expect(bodies.map((b) => b.max_tokens)).toEqual([4000, 2500]);
  });
});
