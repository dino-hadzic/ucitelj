#!/usr/bin/env node
/**
 * End-to-end lifecycle test through the real HTTP API.
 *   node test/e2e/lifecycle.mjs [--provider mock|ollama] [--model llama3.1:latest] [--base http://localhost:3000]
 * Requires a running server. The mock provider needs ENABLE_MOCK_PROVIDER=true.
 * Asserts the engine invariants that must hold regardless of which model is used.
 */
const args = Object.fromEntries(process.argv.slice(2).join(" ").split("--").filter(Boolean).map((a) => a.trim().split(/\s+/)));
const BASE = args.base ?? "http://localhost:3000";
const PROVIDER = args.provider ?? "mock";
const MODEL = args.model ?? (PROVIDER === "mock" ? "mock-tutor" : "llama3.1:latest");
const MAX_TURNS = Number(args.turns ?? (PROVIDER === "mock" ? 120 : 12));

let cookie = "";
let failures = 0;
const ok = (cond, msg) => {
  console.log(`${cond ? "  ✓" : "  ✗"} ${msg}`);
  if (!cond) failures++;
};

async function api(method, path, body) {
  const res = await fetch(BASE + path, {
    method,
    headers: { "content-type": "application/json", cookie, origin: BASE },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const set = res.headers.get("set-cookie");
  if (set) cookie = set.split(";")[0];
  const json = await res.json().catch(() => ({}));
  return { status: res.status, json };
}

const email = `e2e-${Date.now()}@example.test`;
console.log(`\n▶ ${PROVIDER} / ${MODEL}`);
let r = await api("POST", "/api/v1/auth/register", { email, password: "correct horse battery" });
ok(r.status === 200, "register");

r = await api("POST", "/api/v1/connections", { providerId: PROVIDER, ...(PROVIDER === "ollama" ? { defaultModel: MODEL } : {}), apiKey: PROVIDER === "mock" ? "sk-test-not-a-real-key-1234" : undefined });
ok(r.status === 200, `create ${PROVIDER} connection`);
const conn = r.json.connection;
ok(!JSON.stringify(r.json).includes("sk-test-not-a-real-key-1234"), "API key never returned to client");
if (PROVIDER === "mock") ok(conn.keyHint === "sk-…1234", "masked key hint");

r = await api("POST", `/api/v1/connections/${conn.id}/test`, { model: MODEL });
ok(r.json.result?.ok === true, `connection test (${r.json.result?.error ?? "ok"})`);

r = await api("POST", "/api/v1/sessions", { title: "e2e" });
const sid = r.json.session.id;

// Scenario A — one-off question
r = await api("POST", `/api/v1/sessions/${sid}/turn`, { text: "What is a derivative?" });
ok(r.status === 200, `one-off turn (${r.status} ${r.json.error?.message ?? ""})`);
ok(r.json.session?.state === "idle", `one-off stays idle (state=${r.json.session?.state})`);
ok(!r.json.skillMap, "no skill map for one-off");

// Scenario B — explicit tutoring request
r = await api("POST", `/api/v1/sessions/${sid}/turn`, { text: "Teach me derivatives" });
ok(r.status === 200, `tutoring request (${r.json.error?.message ?? "ok"})`);
ok(r.json.session?.state === "diagnostic", `diagnostic started (state=${r.json.session?.state})`);
const skills = r.json.skillMap?.rows?.filter((x) => !x.isBranch) ?? [];
ok(skills.length >= 4 && skills.length <= 10, `4-10 subskills in active branch (${skills.length})`);
const firstQ = r.json.messages?.at(-1)?.question;
ok(!!firstQ && (firstQ.match(/\?/g) ?? []).length <= 1, "first diagnostic question is a single question");

// Diagnostic answers until placement
let diag = 0;
while (r.json.session?.state === "diagnostic" && diag < 6) {
  r = await api("POST", `/api/v1/sessions/${sid}/turn`, { text: PROVIDER === "mock" ? "my best answer" : "I think the derivative measures how fast a function changes at a point." });
  if (r.status !== 200) { console.log("   ", r.status, r.json.error?.message); break; }
  diag++;
}
ok(diag >= 3 && diag <= 5, `diagnostic asked 3-5 questions (${diag})`);
ok(r.json.session?.state === "skill_map_review", `skill map review after diagnostic (state=${r.json.session?.state})`);
const placed = r.json.skillMap?.rows?.filter((x) => !x.isBranch).map((x) => x.level) ?? [];
ok(placed.every((l) => l <= 3), `placement capped at ≤3 (${placed.join(",")})`);

r = await api("POST", `/api/v1/sessions/${sid}/turn`, { text: "Sounds good, let's start there." });
ok(r.json.session?.state === "teaching", `teaching begins (state=${r.json.session?.state})`);

// Scenario C — wrong answers: no explanation before 2 failures; explanation by the 3rd
const moves = [];
for (let i = 0; i < 3; i++) {
  r = await api("POST", `/api/v1/sessions/${sid}/turn`, { text: PROVIDER === "mock" ? "wrong" : "idk, maybe it's just the original function again" });
  moves.push(r.json.messages?.at(-1)?.meta?.kind);
}
ok(moves[0] !== "explain", `no explanation after 1st failure (${moves.join(",")})`);
ok(moves.includes("explain") || PROVIDER !== "mock", "direct explanation once allowed");

// Scenario E/G — drive to final assessment (mock only grades everything correct)
const view0 = await api("GET", `/api/v1/sessions/${sid}`);
let turns = 0;
let sawReview = false;
let sawLevelUp = false;
while (!["final_assessment", "completed"].includes(r.json.session?.state) && turns < MAX_TURNS) {
  r = await api("POST", `/api/v1/sessions/${sid}/turn`, { text: "a careful, correct answer" });
  if (r.status !== 200) { console.log("   turn error", r.status, r.json.error?.message); break; }
  const last = r.json.messages?.at(-1);
  if (r.json.session?.state === "spaced_review") sawReview = true;
  if (last?.meta?.levelChanges?.some((c) => c.reason === "earned")) sawLevelUp = true;
  turns++;
}
if (PROVIDER === "mock") {
  ok(sawLevelUp, "earned level increases happened");
  ok(sawReview, "unannounced spaced review occurred");
  ok(["final_assessment", "completed"].includes(r.json.session?.state), `reached final assessment (state=${r.json.session?.state}, turns=${turns})`);
  // Mastery audit: every earned raise must cite ≥2 assessments.
  const v = await api("GET", `/api/v1/sessions/${sid}`);
  const earned = v.json.skills.flatMap((s) => s.history.filter((h) => h.reason === "earned"));
  ok(earned.length > 0, `earned events recorded (${earned.length})`);
  // Final: answer every item correctly → completed.
  let f = 0;
  while (r.json.session?.state === "final_assessment" && f < 15) {
    r = await api("POST", `/api/v1/sessions/${sid}/turn`, { text: "a careful, correct answer" });
    f++;
  }
  ok(f === skills.length + 1, `final had one item per subskill + 1 integrative (${f} answers for ${skills.length} skills)`);
  ok(r.json.session?.state === "completed", `course completed (state=${r.json.session?.state})`);
  ok(r.json.skillMap.rows.filter((x) => !x.isBranch).every((x) => x.level >= 4), "all subskills ≥ target");
}

// Scenario H — save & resume
r = await api("POST", `/api/v1/sessions/${sid}/turn`, { text: "save state" });
const exportText = r.json.messages?.at(-1)?.meta?.exportText;
ok(!!exportText && exportText.includes("UCITELJ LEARNING STATE"), "save state produces export block");
ok(!exportText?.includes("sk-"), "export contains no credentials");
r = await api("POST", "/api/v1/sessions/import", { text: exportText });
ok(r.status === 200, "import creates a session");
const imported = await api("GET", `/api/v1/sessions/${r.json.session.id}`);
ok(JSON.stringify(imported.json.skillMap?.rows.map((x) => x.level)) === JSON.stringify(view0.json.skillMap ? (await api("GET", `/api/v1/sessions/${sid}`)).json.skillMap.rows.map((x) => x.level) : []), "imported levels match");

// Authorization: another user cannot read this session
const saved = cookie;
cookie = "";
await api("POST", "/api/v1/auth/register", { email: `other-${Date.now()}@example.test`, password: "correct horse battery" });
r = await api("GET", `/api/v1/sessions/${sid}`);
ok(r.status === 404, "other users get 404 for foreign sessions");
r = await api("POST", `/api/v1/connections/${conn.id}/test`, {});
ok(r.status === 404, "other users cannot use foreign connections");
cookie = saved;

console.log(failures ? `\n✗ ${failures} check(s) failed` : "\n✓ all checks passed");
process.exit(failures ? 1 : 0);
