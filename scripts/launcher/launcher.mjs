#!/usr/bin/env node
/**
 * Učitelj launcher: one-click local setup and start for Windows and Linux.
 *
 * Started by start.bat / start.sh. Uses only Node built-ins. It serves a small setup and
 * control page on http://127.0.0.1:3999 and from there installs dependencies, writes .env,
 * prepares the database (portable PostgreSQL, Docker or an existing server), applies
 * migrations, builds the app and runs it.
 *
 *   node scripts/launcher/launcher.mjs [--no-browser] [--auto] [--launcher-port 3999]
 *     --auto        start immediately with the saved (or default) configuration
 *     --no-browser  do not open a browser window (headless servers)
 */
import { spawn, spawnSync } from "node:child_process";
import { createHash, randomBytes } from "node:crypto";
import fs from "node:fs";
import http from "node:http";
import { createRequire } from "node:module";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { ensureCerts, findTailscale, lanAddresses, qrSvg, startGateway, tailscaleServe, tailscaleUnserve } from "./phone.mjs";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
const STATE_DIR = path.join(ROOT, ".ucitelj");
const CONFIG_FILE = path.join(STATE_DIR, "launcher.json");
const STAMP_FILE = path.join(STATE_DIR, "stamps.json");
const LOG_FILE = path.join(STATE_DIR, "launcher.log");
const ENV_FILE = path.join(ROOT, ".env");
const PG_RUNTIME = path.join(STATE_DIR, "pg-runtime");
const PG_DATA = path.join(STATE_DIR, "pgdata");
const PG_PACKAGE = "embedded-postgres@16.16.0-beta.19";
const IS_WIN = process.platform === "win32";
const PG_URL_RE = /^postgres(ql)?:\/\/\S+$/;
const CERT_DIR = path.join(STATE_DIR, "certs");
const requireFromApp = createRequire(path.join(ROOT, "package.json"));
const DOCKER_URL = "postgresql://ucitelj:ucitelj_dev_password@localhost:5433/ucitelj?schema=public";

// ------------------------------------------------------------------ arguments

const argv = process.argv.slice(2);
const flag = (name) => argv.includes(name);
const opt = (name, fallback) => {
  const i = argv.indexOf(name);
  return i >= 0 && argv[i + 1] ? argv[i + 1] : fallback;
};
const LAUNCHER_PORT = Number(opt("--launcher-port", process.env.UCITELJ_LAUNCHER_PORT ?? 3999));
const OPEN_BROWSER = !flag("--no-browser") && process.env.UCITELJ_NO_BROWSER !== "1";

// ------------------------------------------------------------------ logging

const logLines = [];
const sseClients = new Set();
fs.mkdirSync(STATE_DIR, { recursive: true });
let logStream = null; // opened once this process owns the launcher port, so a second start.sh/start.bat can't wipe it

function openLogFile() {
  try {
    if (fs.existsSync(LOG_FILE)) fs.renameSync(LOG_FILE, LOG_FILE.replace(/\.log$/, ".prev.log"));
  } catch {
    /* keep going with a fresh file */
  }
  logStream = fs.createWriteStream(LOG_FILE, { flags: "w" });
  for (const e of logLines) logStream.write(`[${new Date(e.t).toISOString()}] [${e.source}] ${e.text}\n`);
}

function log(line, source = "launcher") {
  for (const raw of String(line).replace(/\r/g, "").split("\n")) {
    if (!raw.trim()) continue;
    const text = raw.replace(/\x1b\[[0-9;]*[A-Za-z]/g, "");
    const entry = { t: Date.now(), source, text };
    logLines.push(entry);
    if (logLines.length > 3000) logLines.shift();
    logStream?.write(`[${new Date(entry.t).toISOString()}] [${source}] ${text}\n`);
    if (source === "launcher") console.log(`  ${text}`);
    for (const res of sseClients) res.write(`data: ${JSON.stringify(entry)}\n\n`);
  }
}

// ------------------------------------------------------------------ config and stamps

const DEFAULT_CONFIG = {
  dbMode: "embedded", // embedded | docker | external
  externalUrl: "",
  appPort: 3000,
  pgPort: 5434,
  mode: "production", // production | development
  lan: false,
  httpsPort: 3443, // phone gateway (https app + http setup page) when lan is on
  tailscale: false,
  autoStart: true,
};

const readJson = (file, fallback) => {
  try {
    return JSON.parse(fs.readFileSync(file, "utf8"));
  } catch {
    return fallback;
  }
};
const writeJson = (file, data) => fs.writeFileSync(file, JSON.stringify(data, null, 2) + "\n");

let firstRun = !fs.existsSync(CONFIG_FILE);
let config = { ...DEFAULT_CONFIG, ...readJson(CONFIG_FILE, {}) };
const saveConfig = () => {
  writeJson(CONFIG_FILE, config);
  firstRun = false;
};
const stamps = () => readJson(STAMP_FILE, {});
const setStamp = (k, v) => writeJson(STAMP_FILE, { ...stamps(), [k]: v });

// ------------------------------------------------------------------ .env helpers

function readEnv() {
  if (!fs.existsSync(ENV_FILE)) return {};
  const out = {};
  for (const line of fs.readFileSync(ENV_FILE, "utf8").split(/\r?\n/)) {
    const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/);
    if (!m) continue;
    let v = m[2];
    const q = v.match(/^(["'])(.*)\1\s*(#.*)?$/);
    if (q) v = q[2];
    else v = v.replace(/\s+#.*$/, "");
    out[m[1]] = v;
  }
  return out;
}

/** Set keys in .env, keeping comments and the order of everything else. */
function setEnv(values) {
  const text = fs.existsSync(ENV_FILE) ? fs.readFileSync(ENV_FILE, "utf8") : "";
  const eol = text.includes("\r\n") ? "\r\n" : "\n";
  const lines = text.split(/\r?\n/);
  const pending = { ...values };
  for (let i = 0; i < lines.length; i++) {
    const m = lines[i].match(/^\s*([A-Z0-9_]+)\s*=/);
    if (m && m[1] in pending) {
      lines[i] = `${m[1]}="${pending[m[1]]}"`;
      delete pending[m[1]];
    }
  }
  while (lines.length && lines[lines.length - 1] === "") lines.pop();
  for (const [k, v] of Object.entries(pending)) lines.push(`${k}="${v}"`);
  fs.writeFileSync(ENV_FILE, lines.join(eol) + eol);
}

const keyIsValid = (k) => {
  try {
    return !!k && Buffer.from(k, "base64").length === 32;
  } catch {
    return false;
  }
};

// ------------------------------------------------------------------ process helpers

function findNpmCli() {
  const dir = path.dirname(process.execPath);
  const candidates = [
    path.join(dir, "node_modules", "npm", "bin", "npm-cli.js"), // Windows, portable zip
    path.join(dir, "..", "lib", "node_modules", "npm", "bin", "npm-cli.js"), // Linux tarball, nvm, nodesource
    "/usr/share/nodejs/npm/bin/npm-cli.js", // Debian/Ubuntu apt package
    "/usr/lib/node_modules/npm/bin/npm-cli.js",
  ];
  return candidates.find((c) => fs.existsSync(c)) ?? null;
}
const NPM_CLI = findNpmCli();

function npmCommand(args) {
  if (NPM_CLI) return { cmd: process.execPath, args: [NPM_CLI, ...args], shell: false };
  return { cmd: IS_WIN ? "npm.cmd" : "npm", args, shell: IS_WIN };
}

const nodeBin = (rel) => [process.execPath, [path.join(ROOT, rel)]];
const NEXT = () => nodeBin("node_modules/next/dist/bin/next");
const PRISMA = () => nodeBin("node_modules/prisma/build/index.js");

function childEnv(extra = {}) {
  const env = { ...process.env, NEXT_TELEMETRY_DISABLED: "1", ...extra };
  // Make sure a portable Node next to the repo wins for anything spawned below.
  const portable = path.join(STATE_DIR, "node", IS_WIN ? "" : "bin");
  if (fs.existsSync(portable)) env.PATH = portable + path.delimiter + (env.PATH ?? env.Path ?? "");
  return env;
}

/** Run a command to completion, streaming its output to the log. */
function run(source, cmd, args, { env, shell = false, cwd = ROOT } = {}) {
  return new Promise((resolve) => {
    log(`$ ${path.basename(cmd)} ${args.map((a) => (a.includes(ROOT) ? path.relative(ROOT, a) : a)).join(" ")}`, source);
    let child;
    try {
      child = spawn(cmd, args, { cwd, env: env ?? childEnv(), shell, windowsHide: true });
    } catch (e) {
      log(`failed to start: ${e.message}`, source);
      return resolve({ code: -1, out: "" });
    }
    let out = "";
    const onData = (d) => {
      out += d;
      if (out.length > 200_000) out = out.slice(-100_000);
      log(d.toString(), source);
    };
    child.stdout?.on("data", onData);
    child.stderr?.on("data", onData);
    child.on("error", (e) => {
      log(`failed to start: ${e.message}`, source);
      resolve({ code: -1, out });
    });
    child.on("close", (code) => resolve({ code: code ?? -1, out }));
  });
}

function killTree(child) {
  if (!child || child.exitCode !== null) return;
  if (IS_WIN) spawnSync("taskkill", ["/pid", String(child.pid), "/T", "/F"], { windowsHide: true });
  else {
    try {
      process.kill(-child.pid, "SIGTERM");
    } catch {
      child.kill("SIGTERM");
    }
  }
}

function portFree(port, host = "127.0.0.1") {
  return new Promise((resolve) => {
    const srv = net.createServer();
    srv.once("error", () => resolve(false));
    srv.listen(port, host, () => srv.close(() => resolve(true)));
  });
}
function portOpen(port, host = "127.0.0.1", timeout = 800) {
  return new Promise((resolve) => {
    const s = net.connect({ port, host });
    const done = (v) => {
      s.destroy();
      resolve(v);
    };
    s.setTimeout(timeout, () => done(false));
    s.once("connect", () => done(true));
    s.once("error", () => done(false));
  });
}
async function freePortFrom(port) {
  for (let p = port; p < port + 50; p++) if ((await portFree(p)) && (await portFree(p, "0.0.0.0"))) return p;
  throw new Error(`No free port found near ${port}.`);
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function openBrowser(url) {
  if (!OPEN_BROWSER) return;
  try {
    if (IS_WIN) spawn("rundll32", ["url.dll,FileProtocolHandler", url], { detached: true, stdio: "ignore" }).unref();
    else if (process.platform === "darwin") spawn("open", [url], { detached: true, stdio: "ignore" }).unref();
    else if (process.env.DISPLAY || process.env.WAYLAND_DISPLAY) {
      const c = spawn("xdg-open", [url], { detached: true, stdio: "ignore" });
      c.on("error", () => log(`Open ${url} in your browser.`));
      c.unref();
    } else log(`No desktop detected — open ${url} in a browser.`);
  } catch {
    log(`Open ${url} in your browser.`);
  }
}

// ------------------------------------------------------------------ fingerprints

function hashFiles(entries) {
  const h = createHash("sha256");
  const walk = (p) => {
    let st;
    try {
      st = fs.statSync(p);
    } catch {
      return;
    }
    if (st.isDirectory()) for (const f of fs.readdirSync(p).sort()) walk(path.join(p, f));
    else h.update(`${path.relative(ROOT, p)}:${st.size}:${Math.floor(st.mtimeMs)}\n`);
  };
  for (const e of entries) walk(path.join(ROOT, e));
  return h.digest("hex").slice(0, 16);
}
const lockHash = () => {
  try {
    return createHash("sha256").update(fs.readFileSync(path.join(ROOT, "package-lock.json"))).digest("hex").slice(0, 16);
  } catch {
    return "none";
  }
};
const sourceHash = () =>
  hashFiles(["src", "public", "prisma/schema.prisma", "next.config.ts", "postcss.config.mjs", "tsconfig.json", "package-lock.json"]);

// ------------------------------------------------------------------ state

const steps = [
  { id: "node", label: "Node.js" },
  { id: "deps", label: "Dependencies (npm ci)" },
  { id: "env", label: "Configuration (.env)" },
  { id: "db", label: "Database" },
  { id: "migrate", label: "Database migrations" },
  { id: "build", label: "Build" },
  { id: "app", label: "Učitelj server" },
];
const stepState = Object.fromEntries(steps.map((s) => [s.id, { status: "pending", detail: "" }]));
const setStep = (id, status, detail = "") => {
  const prev = stepState[id];
  stepState[id] = { status, detail };
  if (detail && status !== "running" && (prev.status !== status || prev.detail !== detail)) log(`${steps.find((s) => s.id === id).label}: ${detail}`);
};

let busy = null; // name of the running action
let appChild = null;
let appUrl = null;
let appSig = null; // settings the running app was started with
const settingsSig = () => JSON.stringify([config.dbMode, config.externalUrl, config.pgPort, config.appPort, config.mode, config.lan]);
let embeddedPg = null;
let dockerStartedByUs = false; // stop the container on Stop/Quit only if we started it
let lastError = null;

// ------------------------------------------------------------------ steps

function checkNode() {
  const [maj, min] = process.versions.node.split(".").map(Number);
  const ok = maj > 20 || (maj === 20 && min >= 10);
  setStep("node", ok ? "ok" : "error", `v${process.versions.node}${ok ? "" : " — Node.js 20.10 or newer is required"}`);
  if (!ok) throw new Error("Node.js 20.10 or newer is required. Delete .ucitelj/node and run the start script again to download it.");
}

async function ensureDeps(force = false) {
  const have = fs.existsSync(path.join(ROOT, "node_modules", ".package-lock.json")) && fs.existsSync(path.join(ROOT, "node_modules", "next"));
  if (have && !force && stamps().deps === lockHash()) return setStep("deps", "ok", "up to date");
  setStep("deps", "running", "installing packages (first run takes 1–3 minutes)…");
  const npm = npmCommand(["ci", "--no-audit", "--no-fund"]);
  const r = await run("npm", npm.cmd, npm.args, { shell: npm.shell });
  if (r.code !== 0) {
    setStep("deps", "error", "npm ci failed — see the log");
    throw new Error(
      /EPERM|EBUSY/.test(r.out)
        ? "npm could not replace files that are in use. Close other terminals/editors running the app and try again."
        : /ENOTFOUND|ETIMEDOUT|ECONNRESET|EAI_AGAIN/.test(r.out)
          ? "npm could not reach the registry. Check your internet connection or proxy."
          : "Installing dependencies failed. See the log for details.",
    );
  }
  const [pc, pa] = PRISMA();
  await run("prisma", pc, [...pa, "generate"]);
  setStamp("deps", lockHash());
  setStep("deps", "ok", "installed");
}

function ensureEnv() {
  if (!fs.existsSync(ENV_FILE)) {
    const example = path.join(ROOT, ".env.example");
    fs.copyFileSync(example, ENV_FILE);
    log("Created .env from .env.example");
  }
  const env = readEnv();
  const updates = {};
  if (!keyIsValid(env.APP_ENCRYPTION_KEY)) {
    if (env.APP_ENCRYPTION_KEY) {
      setStep("env", "error", "APP_ENCRYPTION_KEY in .env is not 32 bytes of base64");
      throw new Error("APP_ENCRYPTION_KEY in .env is invalid. Fix it, or delete the line to generate a new key (stored API keys would then have to be re-entered).");
    }
    updates.APP_ENCRYPTION_KEY = randomBytes(32).toString("base64");
    log("Generated a new APP_ENCRYPTION_KEY in .env — back up this file, the key protects stored API keys.");
  }
  if (Object.keys(updates).length) setEnv(updates);
  const flags = readEnv();
  if (config.mode === "production" && /^(true|1)$/.test(flags.ENABLE_MOCK_PROVIDER ?? "")) {
    setStep("env", "error", "ENABLE_MOCK_PROVIDER=true only works in development mode");
    throw new Error("ENABLE_MOCK_PROVIDER=true is set in .env but the launcher runs in production mode. Switch the mode to Development or set the flag to false.");
  }
  setStep("env", "ok", ".env ready");
}

async function loadEmbeddedPostgres() {
  const entry = path.join(PG_RUNTIME, "node_modules", "embedded-postgres", "dist", "index.js");
  const want = PG_PACKAGE.split("@")[1];
  const installed = readJson(path.join(PG_RUNTIME, "node_modules", "embedded-postgres", "package.json"), {}).version;
  if (!fs.existsSync(entry) || installed !== want) {
    setStep("db", "running", "downloading portable PostgreSQL (~60–100 MB, once)…");
    fs.mkdirSync(PG_RUNTIME, { recursive: true });
    writeJson(path.join(PG_RUNTIME, "package.json"), { name: "ucitelj-pg-runtime", private: true });
    const npm = npmCommand(["install", PG_PACKAGE, "--no-audit", "--no-fund", "--no-package-lock", "--prefix", PG_RUNTIME]);
    const r = await run("npm", npm.cmd, npm.args, { shell: npm.shell, cwd: PG_RUNTIME });
    if (r.code !== 0 || !fs.existsSync(entry)) throw new Error("Downloading portable PostgreSQL failed. See the log, or choose Docker / an existing PostgreSQL server.");
  }
  return (await import(pathToFileURL(entry).href)).default;
}

async function startEmbedded() {
  if (!IS_WIN && process.getuid?.() === 0) {
    throw new Error("Portable PostgreSQL cannot run as root. Run start.sh as a normal user, or choose Docker / an existing PostgreSQL server.");
  }
  if (IS_WIN && process.arch === "arm64") {
    throw new Error("Portable PostgreSQL has no native Windows ARM64 build. Use an x64 Node.js (delete .ucitelj\\node and run start.bat again to get one), or choose Docker / an existing PostgreSQL server.");
  }
  const EmbeddedPostgres = await loadEmbeddedPostgres();
  let pass = config.pgPassword;
  if (!pass) {
    pass = randomBytes(18).toString("hex");
    config.pgPassword = pass;
    saveConfig();
  }
  const initialised = fs.existsSync(path.join(PG_DATA, "PG_VERSION"));
  if (initialised && (await portOpen(config.pgPort)) && fs.existsSync(path.join(PG_DATA, "postmaster.pid"))) {
    log(`Portable PostgreSQL is already running on port ${config.pgPort} (left over from an earlier run); reusing it.`);
  } else {
    if (!(await portFree(config.pgPort))) {
      const p = await freePortFrom(config.pgPort + 1);
      log(`Port ${config.pgPort} is in use; portable PostgreSQL will use ${p}.`);
      config.pgPort = p;
      saveConfig();
    }
    removeStalePid();
    embeddedPg = new EmbeddedPostgres({
      databaseDir: PG_DATA,
      user: "ucitelj",
      password: pass,
      port: config.pgPort,
      persistent: true,
      onLog: (m) => log(m, "postgres"),
      onError: (m) => log(String(m), "postgres"),
    });
    if (!initialised) {
      setStep("db", "running", "creating the database cluster…");
      await embeddedPg.initialise();
    }
    setStep("db", "running", "starting portable PostgreSQL…");
    await embeddedPg.start();
    if (!initialised) await embeddedPg.createDatabase("ucitelj").catch((e) => log(`createDatabase: ${e.message}`));
  }
  const url = `postgresql://ucitelj:${pass}@127.0.0.1:${config.pgPort}/ucitelj?schema=public`;
  if (readEnv().DATABASE_URL !== url) setEnv({ DATABASE_URL: url });
  setStep("db", "ok", `portable PostgreSQL on 127.0.0.1:${config.pgPort} (data in .ucitelj/pgdata)`);
}

function removeStalePid() {
  const pidFile = path.join(PG_DATA, "postmaster.pid");
  if (!fs.existsSync(pidFile)) return;
  const pid = Number(fs.readFileSync(pidFile, "utf8").split(/\r?\n/)[0]);
  let alive = false;
  try {
    process.kill(pid, 0);
    alive = true;
  } catch {
    /* not running */
  }
  if (!alive || IS_WIN) {
    // On Windows a stale PID is often reused by an unrelated process; the port is free, so the old server is gone.
    fs.rmSync(pidFile, { force: true });
    log("Removed a stale PostgreSQL lock file from an earlier run.");
  }
}

function dockerCompose() {
  const v2 = spawnSync("docker", ["compose", "version"], { windowsHide: true });
  if (v2.status === 0) return ["docker", ["compose"]];
  const v1 = spawnSync("docker-compose", ["version"], { windowsHide: true, shell: IS_WIN });
  if (v1.status === 0) return ["docker-compose", []];
  return null;
}

function dockerInfo() {
  const compose = dockerCompose();
  if (!compose) return { available: false, running: false };
  const info = spawnSync("docker", ["info", "--format", "{{.ServerVersion}}"], { windowsHide: true, timeout: 8000 });
  return { available: true, running: info.status === 0 };
}

async function startDocker() {
  const compose = dockerCompose();
  if (!compose) throw new Error("Docker is not installed (or `docker compose` is missing). Install Docker Desktop / Docker Engine, or choose the portable PostgreSQL option.");
  if (!dockerInfo().running) throw new Error("Docker is installed but not running. Start Docker Desktop (Windows) or `sudo systemctl start docker` (Linux), then press Start again.");
  setStep("db", "running", "starting the ucitelj-postgres container…");
  const wasRunning = String(spawnSync("docker", ["inspect", "-f", "{{.State.Running}}", "ucitelj-postgres"], { windowsHide: true }).stdout).trim() === "true";
  let r = await run("docker", compose[0], [...compose[1], "up", "-d", "db"]);
  if (r.code !== 0 && /container name .*ucitelj-postgres.* already in use/i.test(r.out)) {
    log("A ucitelj-postgres container already exists (probably from another copy of Učitelj); reusing it.");
    r = await run("docker", "docker", ["start", "ucitelj-postgres"]);
  }
  if (r.code !== 0) {
    throw new Error(
      /permission denied/i.test(r.out)
        ? "Docker refused access. On Linux add yourself to the docker group (`sudo usermod -aG docker $USER`, then log out and back in)."
        : /port is already allocated|address already in use/i.test(r.out)
          ? "Port 5433 is already used by another program. Stop it or use the portable PostgreSQL option."
          : "docker compose failed — see the log.",
    );
  }
  for (let i = 0; i < 60; i++) {
    const s = spawnSync("docker", ["inspect", "-f", "{{.State.Health.Status}}", "ucitelj-postgres"], { windowsHide: true });
    if (String(s.stdout).trim() === "healthy") {
      if (readEnv().DATABASE_URL !== DOCKER_URL) setEnv({ DATABASE_URL: DOCKER_URL });
      if (!wasRunning) dockerStartedByUs = true;
      return setStep("db", "ok", "Docker container ucitelj-postgres on localhost:5433");
    }
    await sleep(1000);
  }
  throw new Error("The Postgres container did not become healthy within 60 s. See `docker logs ucitelj-postgres`.");
}

async function configureExternal() {
  const url = config.externalUrl.trim();
  if (!PG_URL_RE.test(url)) throw new Error("Enter a PostgreSQL URL like postgresql://user:password@host:5432/ucitelj");
  let host, port;
  try {
    const u = new URL(url);
    host = u.hostname.replace(/^\[|\]$/g, "") || "localhost";
    port = Number(u.port || 5432);
  } catch {
    throw new Error("The database URL is not valid. Special characters in the password must be URL-encoded (e.g. @ as %40).");
  }
  setStep("db", "running", `checking ${host}:${port}…`);
  if (!(await portOpen(port, host, 3000))) throw new Error(`Can't reach a database server at ${host}:${port}. Check that PostgreSQL is running and the host/port are right.`);
  if (readEnv().DATABASE_URL !== url) setEnv({ DATABASE_URL: url });
  setStep("db", "ok", "using the PostgreSQL server from your URL");
}

async function ensureDb() {
  setStep("db", "running", "");
  if (config.dbMode === "embedded") await startEmbedded();
  else if (config.dbMode === "docker") await startDocker();
  else await configureExternal();
}

async function migrate() {
  setStep("migrate", "running", "applying migrations…");
  const [c, a] = PRISMA();
  const env = childEnv({ DATABASE_URL: readEnv().DATABASE_URL });
  const r = await run("prisma", c, [...a, "migrate", "deploy"], { env });
  if (r.code !== 0) {
    setStep("migrate", "error", "prisma migrate deploy failed");
    throw new Error(
      /P1001|Can't reach database/i.test(r.out)
        ? "Can't reach the database server. Check that it is running and the URL/port are right."
        : /P1000|authentication failed/i.test(r.out)
          ? "The database rejected the username or password in DATABASE_URL."
          : "Applying database migrations failed — see the log.",
    );
  }
  // npm ci only runs when the lockfile changes, so regenerate the Prisma client when an update changed the schema.
  const schemaHash = hashFiles(["prisma/schema.prisma"]);
  if (stamps().prismaClient !== schemaHash) {
    setStep("migrate", "running", "updating the database client…");
    const g = await run("prisma", c, [...a, "generate"], { env });
    if (g.code !== 0) {
      setStep("migrate", "error", "prisma generate failed");
      throw new Error("Generating the database client failed — see the log.");
    }
    setStamp("prismaClient", schemaHash);
  }
  setStep("migrate", "ok", "schema up to date");
}

async function ensureBuild(force = false) {
  if (config.mode === "development") return setStep("build", "skipped", "not needed in development mode");
  const hash = sourceHash();
  if (!force && fs.existsSync(path.join(ROOT, ".next", "BUILD_ID")) && stamps().build === hash) return setStep("build", "ok", "up to date");
  setStep("build", "running", "building the app (1–3 minutes)…");
  const [c, a] = NEXT();
  const r = await run("next", c, [...a, "build"], { env: childEnv({ NODE_ENV: "production" }) });
  if (r.code !== 0) {
    setStep("build", "error", "next build failed");
    throw new Error(
      /fonts\.googleapis|Failed to fetch font/i.test(r.out)
        ? "The build needs internet access once to download the fonts. Connect and try again."
        : "Building the app failed — see the log.",
    );
  }
  setStamp("build", sourceHash());
  setStep("build", "ok", "built");
}

async function startApp() {
  if (appChild && appChild.exitCode === null) return setStep("app", "ok", `running at ${appUrl}`);
  const host = config.lan ? "0.0.0.0" : "127.0.0.1";
  let port = config.appPort;
  if (!(await portFree(port)) || !(await portFree(port, "0.0.0.0"))) {
    port = await freePortFrom(port + 1);
    if (config.lan && port === config.httpsPort) port = await freePortFrom(port + 1);
    log(`Port ${config.appPort} is in use by another program; using ${port} this time.`);
  }
  const origin = `http://localhost:${port}`;
  appSig = settingsSig();
  if (readEnv().APP_ORIGIN !== origin) setEnv({ APP_ORIGIN: origin });
  setStep("app", "running", "starting…");
  const [c, a] = NEXT();
  const dev = config.mode === "development";
  const env = childEnv({ ...readEnv(), APP_ORIGIN: origin, NODE_ENV: dev ? "development" : "production", PORT: String(port) });
  appChild = spawn(c, [...a, dev ? "dev" : "start", "-p", String(port), "-H", host], { cwd: ROOT, env, windowsHide: true, detached: !IS_WIN });
  appChild.stdout.on("data", (d) => log(d.toString(), "app"));
  appChild.stderr.on("data", (d) => log(d.toString(), "app"));
  const child = appChild;
  child.on("exit", (code) => {
    log(`Učitelj server exited (code ${code}).`);
    if (appChild === child) {
      appChild = null;
      appUrl = null;
      if (!stopping) setStep("app", "error", `server stopped unexpectedly (code ${code}) — see the log`);
    }
  });
  for (let i = 0; i < 240; i++) {
    if (child.exitCode !== null) throw new Error("The Učitelj server stopped while starting — see the log.");
    try {
      const res = await fetch(`http://127.0.0.1:${port}/login`, { signal: AbortSignal.timeout(20_000) });
      if (res.status < 500) {
        appUrl = origin;
        setStep("app", "ok", `running at ${origin}${config.lan ? ` (also reachable from your network on port ${port})` : ""}`);
        return;
      }
      if (i > 5) log(`waiting for the server (HTTP ${res.status})…`);
    } catch {
      /* not up yet */
    }
    await sleep(1000);
  }
  throw new Error("The server did not answer within 4 minutes — see the log.");
}

let stopping = false;
async function stopApp() {
  await stopPhone();
  if (!appChild) return;
  stopping = true;
  const child = appChild;
  killTree(child);
  for (let i = 0; i < 50 && child.exitCode === null && child.signalCode === null; i++) await sleep(100);
  appChild = null;
  appUrl = null;
  stopping = false;
  setStep("app", "pending", "stopped");
}

async function stopDb() {
  if (dockerStartedByUs) {
    dockerStartedByUs = false;
    await run("docker", "docker", ["stop", "ucitelj-postgres"]);
  }
  if (!embeddedPg) return;
  try {
    await embeddedPg.stop();
    log("Portable PostgreSQL stopped.");
  } catch (e) {
    log(`Stopping PostgreSQL: ${e.message}`);
  }
  embeddedPg = null;
}

// ------------------------------------------------------------------ phone access

const PHONE_PAGE = fs.readFileSync(path.join(path.dirname(fileURLToPath(import.meta.url)), "phone.html"), "utf8");
const emptyPhone = () => ({ wifi: { setupUrl: null, appUrl: null, otherUrls: [], fingerprint: null, error: null }, ts: { url: null, error: null, enableUrl: null } });
let phone = emptyPhone();
let gateway = null; // { close, key }
let tsServed = false;

/** Start, keep or stop the Wi-Fi gateway and Tailscale Serve to match the settings. Problems are shown, not fatal. */
async function syncPhone() {
  if (!appUrl) return;
  const appPort = Number(new URL(appUrl).port);
  if (config.lan) {
    try {
      const ips = lanAddresses();
      if (!ips.length) throw new Error("No home-network (Wi-Fi/Ethernet) address found on this computer. Connect it to your router and press Restart.");
      const key = JSON.stringify([config.httpsPort, appPort, ips]);
      if (gateway?.key !== key) {
        await gateway?.close();
        gateway = null;
        const certs = ensureCerts(CERT_DIR, ips, requireFromApp("node-forge"));
        if (certs.created) log("Created a local certificate authority for phones (.ucitelj/certs). Each phone installs it once.");
        if (!(await portFree(config.httpsPort, "0.0.0.0"))) throw new Error(`Port ${config.httpsPort} (phone access) is used by another program. Choose another phone port in Advanced options.`);
        const page = (appHttps, fp) => PHONE_PAGE.replaceAll("__APP_URL__", appHttps).replaceAll("__FINGERPRINT__", fp);
        const g = await startGateway({ port: config.httpsPort, appPort, certs, setupPage: page, log });
        gateway = { ...g, key, fingerprint: certs.fingerprint };
      }
      const urls = ips.map((ip) => `http://${ip}:${config.httpsPort}/`);
      phone.wifi = { setupUrl: urls[0], appUrl: `https://${ips[0]}:${config.httpsPort}`, otherUrls: urls.slice(1), fingerprint: gateway.fingerprint, error: null };
    } catch (e) {
      phone.wifi = { ...emptyPhone().wifi, error: e.message };
      log(`Phone access (Wi-Fi): ${e.message}`);
    }
  } else if (gateway) {
    await gateway.close();
    gateway = null;
    phone.wifi = emptyPhone().wifi;
  }
  const bin = config.tailscale || tsServed ? findTailscale(true) : null;
  if (config.tailscale) {
    if (!bin) phone.ts = { url: null, enableUrl: null, error: "Tailscale is not installed on this computer. Install it from tailscale.com/download, sign in, then press Restart." };
    else {
      const r = await tailscaleServe(bin, appPort, stamps().tailscaleTarget);
      phone.ts = { url: r.url ?? null, error: r.error ?? null, enableUrl: r.enableUrl ?? null };
      if (r.url) {
        tsServed = true;
        setStamp("tailscaleTarget", r.target);
      } else log(`Phone access (Tailscale): ${r.error}${r.enableUrl ? ` ${r.enableUrl}` : ""}`);
    }
  } else if (tsServed && bin) {
    await tailscaleUnserve(bin);
    tsServed = false;
    phone.ts = emptyPhone().ts;
  }
}

async function stopPhone() {
  await gateway?.close();
  gateway = null;
  if (tsServed) {
    const bin = findTailscale();
    if (bin) await tailscaleUnserve(bin);
    tsServed = false;
  }
  phone = emptyPhone();
}

// ------------------------------------------------------------------ actions

async function action(name, fn) {
  if (busy) return;
  busy = name;
  lastError = null;
  try {
    await fn();
  } catch (e) {
    lastError = e.message;
    log(`ERROR: ${e.message}`);
    for (const s of steps) if (stepState[s.id].status === "running") setStep(s.id, "error", stepState[s.id].detail);
    if (appChild && appChild.exitCode === null) setStep("app", "ok", `still running at ${appUrl} (with the previous settings)`);
  } finally {
    busy = null;
  }
}

async function startAll({ forceDeps = false, forceBuild = false, open = true } = {}) {
  for (const s of steps) stepState[s.id] = { status: "pending", detail: "" };
  checkNode();
  if (appChild && appChild.exitCode === null && appSig !== settingsSig()) await stopApp();
  if (forceDeps || stamps().deps !== lockHash()) await stopApp();
  await ensureDeps(forceDeps);
  ensureEnv();
  await ensureDb();
  await migrate();
  if (forceBuild || (config.mode === "production" && stamps().build !== sourceHash())) await stopApp();
  await ensureBuild(forceBuild);
  await startApp();
  await syncPhone();
  log(`Učitelj is ready: ${appUrl}`);
  for (const u of lanUrls()) log(`Other devices on your network can use: ${u}`);
  if (phone.wifi.setupUrl) log(`Phone setup (same Wi-Fi): ${phone.wifi.setupUrl}`);
  if (phone.ts.url) log(`Phone (Tailscale): ${phone.ts.url}`);
  if (open) openBrowser(appUrl);
}

async function update() {
  if (!fs.existsSync(path.join(ROOT, ".git"))) throw new Error("This folder is not a git checkout; download the new version manually.");
  const r = await run("git", "git", ["pull", "--ff-only"]);
  if (r.code !== 0) throw new Error("git pull failed (local changes or no network?) — see the log.");
  await stopApp();
  await startAll({ open: false });
}

function createShortcut() {
  const target = path.join(ROOT, IS_WIN ? "start.bat" : "start.sh");
  if (IS_WIN) {
    const q = (s) => `'${s.replace(/'/g, "''")}'`;
    const ps = [
      "$d = [Environment]::GetFolderPath('Desktop')",
      "$s = (New-Object -ComObject WScript.Shell).CreateShortcut((Join-Path $d 'Ucitelj.lnk'))",
      `$s.TargetPath = ${q(target)}`,
      `$s.WorkingDirectory = ${q(ROOT)}`,
      "$s.IconLocation = 'shell32.dll,13'",
      "$s.Description = 'Start Ucitelj'",
      "$s.Save()",
      "Write-Output (Join-Path $d 'Ucitelj.lnk')",
    ].join("; ");
    const r = spawnSync("powershell.exe", ["-NoProfile", "-ExecutionPolicy", "Bypass", "-EncodedCommand", Buffer.from(ps, "utf16le").toString("base64")], { windowsHide: true });
    if (r.status !== 0) throw new Error(`Could not create the shortcut: ${String(r.stderr).trim()}`);
    return String(r.stdout).trim();
  }
  const desktopEntry = [
    "[Desktop Entry]",
    "Type=Application",
    "Name=Učitelj",
    "Comment=Start the Učitelj Socratic mentor",
    `Exec=bash "${target}"`,
    `Path=${ROOT}`,
    `Icon=${path.join(ROOT, "public", "icon.svg")}`,
    "Terminal=true",
    "Categories=Education;",
    "",
  ].join("\n");
  const written = [];
  const appsDir = path.join(os.homedir(), ".local", "share", "applications");
  fs.mkdirSync(appsDir, { recursive: true });
  const menuFile = path.join(appsDir, "ucitelj.desktop");
  fs.writeFileSync(menuFile, desktopEntry, { mode: 0o755 });
  written.push(menuFile);
  const desk = spawnSync("xdg-user-dir", ["DESKTOP"]);
  const deskDir = desk.status === 0 ? String(desk.stdout).trim() : path.join(os.homedir(), "Desktop");
  if (deskDir && fs.existsSync(deskDir) && deskDir !== os.homedir()) {
    const f = path.join(deskDir, "ucitelj.desktop");
    fs.writeFileSync(f, desktopEntry, { mode: 0o755 });
    spawnSync("gio", ["set", f, "metadata::trusted", "true"]);
    written.push(f);
  }
  return written.join(" and ");
}

async function detectLocalAI() {
  const probe = async (name, url) => {
    try {
      const r = await fetch(url, { signal: AbortSignal.timeout(600) });
      return r.ok ? name : null;
    } catch {
      return null;
    }
  };
  return (await Promise.all([probe("Ollama", "http://127.0.0.1:11434/api/tags"), probe("LM Studio", "http://127.0.0.1:1234/v1/models")])).filter(Boolean);
}

let dockerCache = { at: 0, value: { available: false, running: false } };
function dockerStatus() {
  if (Date.now() - dockerCache.at > 15_000) dockerCache = { at: Date.now(), value: dockerInfo() };
  return dockerCache.value;
}

/** http://<ip>:<port> for each LAN IPv4 address, shown when "Allow other devices" is on. */
function lanUrls() {
  if (!config.lan || !appUrl) return [];
  const port = new URL(appUrl).port;
  return Object.values(os.networkInterfaces())
    .flat()
    .filter((a) => a && a.family === "IPv4" && !a.internal)
    .map((a) => `http://${a.address}:${port}`);
}

/** Hide the password of a database URL; the UI sends the masked value back unchanged when it isn't edited. */
const maskUrl = (u) => (u ? u.replace(/^(\w+:\/\/[^:/@]*:)[^@]*@/, "$1••••@") : u);

/** Put the saved password back when the UI sends a (possibly edited) URL that still has the masked password. */
function unmaskUrl(incoming, saved) {
  const pw = saved.match(/^\w+:\/\/[^:/@]*:([^@]*)@/)?.[1];
  return pw === undefined ? incoming : incoming.replace(/^(\w+:\/\/[^:/@]*:)••••@/, (_, head) => `${head}${pw}@`);
}

let aiCache = { at: 0, value: [] };
async function status() {
  if (Date.now() - aiCache.at > 10_000) aiCache = { at: Date.now(), value: await detectLocalAI() };
  const env = readEnv();
  const { pgPassword: _pw, ...publicConfig } = config;
  return {
    firstRun,
    busy,
    lastError,
    appUrl,
    lanUrls: lanUrls(),
    phone,
    tailscaleInstalled: !!findTailscale(),
    config: { ...publicConfig, externalUrl: maskUrl(config.externalUrl) },
    steps: steps.map((s) => ({ ...s, ...stepState[s.id] })),
    platform: IS_WIN ? "windows" : process.platform,
    node: process.versions.node,
    root: ROOT,
    envExists: fs.existsSync(ENV_FILE),
    keyOk: keyIsValid(env.APP_ENCRYPTION_KEY),
    mockEnabled: /^(true|1)$/.test(env.ENABLE_MOCK_PROVIDER ?? ""),
    docker: dockerStatus(),
    localAI: aiCache.value,
    isRoot: !IS_WIN && process.getuid?.() === 0,
  };
}

// ------------------------------------------------------------------ http server

const TOKEN = randomBytes(16).toString("hex");
const UI = fs.readFileSync(path.join(path.dirname(fileURLToPath(import.meta.url)), "ui.html"), "utf8");

function json(res, code, data) {
  res.writeHead(code, { "content-type": "application/json", "cache-control": "no-store" });
  res.end(JSON.stringify(data));
}

async function readBody(req) {
  let body = "";
  for await (const chunk of req) {
    body += chunk;
    if (body.length > 100_000) throw new Error("body too large");
  }
  return body ? JSON.parse(body) : {};
}

const server = http.createServer(async (req, res) => {
  // Only answer requests addressed to this machine (blocks DNS-rebinding pages).
  const hostName = (req.headers.host ?? "").replace(/:\d+$/, "");
  if (!["127.0.0.1", "localhost", "[::1]"].includes(hostName)) return json(res, 403, { error: "forbidden host" });
  const url = new URL(req.url, `http://${req.headers.host}`);
  try {
    if (req.method === "GET" && url.pathname === "/") {
      res.writeHead(200, { "content-type": "text/html; charset=utf-8", "cache-control": "no-store", "x-frame-options": "DENY" });
      return res.end(UI.replace("__TOKEN__", TOKEN));
    }
    if (req.method === "GET" && url.pathname === "/api/ping") return json(res, 200, { app: "ucitelj-launcher" });
    if (req.method === "GET" && url.pathname === "/api/status") return json(res, 200, await status());
    if (req.method === "GET" && url.pathname === "/api/qr") {
      const u = url.searchParams.get("u");
      if (!u || ![phone.wifi.setupUrl, phone.ts.url].includes(u)) return json(res, 404, { error: "unknown address" });
      res.writeHead(200, { "content-type": "image/svg+xml", "cache-control": "no-store" });
      return res.end(await qrSvg(requireFromApp, u));
    }
    if (req.method === "GET" && url.pathname === "/api/logs") {
      res.writeHead(200, { "content-type": "text/event-stream", "cache-control": "no-store", connection: "keep-alive" });
      for (const e of logLines.slice(-800)) res.write(`data: ${JSON.stringify(e)}\n\n`);
      sseClients.add(res);
      req.on("close", () => sseClients.delete(res));
      return;
    }
    if (req.method !== "POST") return json(res, 404, { error: "not found" });
    // Custom header => browsers must preflight cross-origin requests, which we never allow.
    if (req.headers["x-launcher-token"] !== TOKEN) return json(res, 403, { error: "bad token" });
    const body = await readBody(req);
    if (busy && ["/api/start", "/api/stop", "/api/restart", "/api/update"].includes(url.pathname))
      return json(res, 409, { error: `Busy: ${busy}` });
    switch (url.pathname) {
      case "/api/config": {
        const next = { ...config };
        if (["embedded", "docker", "external"].includes(body.dbMode)) next.dbMode = body.dbMode;
        if (typeof body.externalUrl === "string") next.externalUrl = unmaskUrl(body.externalUrl.trim(), config.externalUrl);
        if (next.dbMode === "external" && next.externalUrl && !PG_URL_RE.test(next.externalUrl))
          return json(res, 400, { error: "Enter a PostgreSQL URL like postgresql://user:password@host:5432/ucitelj" });
        if (body.appPort !== undefined) {
          const p = Number(body.appPort);
          if (!Number.isInteger(p) || p < 1024 || p > 65535) return json(res, 400, { error: "Port must be between 1024 and 65535." });
          next.appPort = p;
        }
        if (["production", "development"].includes(body.mode)) next.mode = body.mode;
        if (typeof body.lan === "boolean") next.lan = body.lan;
        if (typeof body.tailscale === "boolean") next.tailscale = body.tailscale;
        if (body.httpsPort !== undefined) {
          const p = Number(body.httpsPort);
          if (!Number.isInteger(p) || p < 1024 || p > 65535) return json(res, 400, { error: "Port must be between 1024 and 65535." });
          next.httpsPort = p;
        }
        if (next.lan && next.httpsPort === next.appPort) return json(res, 400, { error: "The phone port must differ from the app port." });
        if (typeof body.autoStart === "boolean") next.autoStart = body.autoStart;
        config = next;
        saveConfig();
        return json(res, 200, { ok: true });
      }
      case "/api/start":
        action("start", () => startAll({ forceBuild: !!body.rebuild, forceDeps: !!body.reinstall }));
        return json(res, 202, { ok: true });
      case "/api/stop":
        action("stop", async () => {
          await stopApp();
          const leftRunning = config.dbMode === "docker" && !dockerStartedByUs;
          await stopDb();
          stepState.db = {
            status: "pending",
            detail: leftRunning ? "Docker container left running (it was already running before the launcher started)" : config.dbMode === "external" ? "external server (not managed by the launcher)" : "stopped",
          };
        });
        return json(res, 202, { ok: true });
      case "/api/restart":
        action("restart", async () => {
          await stopApp();
          await startAll({ open: false });
        });
        return json(res, 202, { ok: true });
      case "/api/update":
        action("update", update);
        return json(res, 202, { ok: true });
      case "/api/open":
        if (appUrl) openBrowser(appUrl + (typeof body.path === "string" && body.path.startsWith("/") ? body.path : ""));
        return json(res, 200, { ok: !!appUrl });
      case "/api/shortcut":
        return json(res, 200, { ok: true, path: createShortcut() });
      case "/api/quit":
        json(res, 200, { ok: true });
        setTimeout(() => shutdown(0), 100);
        return;
      default:
        return json(res, 404, { error: "not found" });
    }
  } catch (e) {
    return json(res, 500, { error: e.message });
  }
});

let shuttingDown = false;
async function shutdown(code = 0) {
  if (shuttingDown) return;
  shuttingDown = true;
  log("Shutting down…");
  await stopApp().catch(() => {});
  await stopDb().catch(() => {});
  for (const c of sseClients) c.end();
  server.close();
  if (logStream) logStream.end(() => process.exit(code));
  else process.exit(code);
  setTimeout(() => process.exit(code), 3000).unref();
}
for (const sig of ["SIGINT", "SIGTERM", "SIGHUP", "SIGBREAK"]) {
  try {
    process.on(sig, () => shutdown(0));
  } catch {
    /* signal not supported on this platform */
  }
}

async function main() {
  const launcherUrl = `http://127.0.0.1:${LAUNCHER_PORT}/`;
  if (!(await portFree(LAUNCHER_PORT))) {
    try {
      const r = await fetch(`${launcherUrl}api/ping`, { signal: AbortSignal.timeout(1500) });
      if ((await r.json()).app === "ucitelj-launcher") {
        console.log(`  The launcher is already running: ${launcherUrl}`);
        openBrowser(launcherUrl);
        return process.exit(0);
      }
    } catch {
      /* something else owns the port */
    }
    console.error(`  Port ${LAUNCHER_PORT} is used by another program. Start with --launcher-port <port>.`);
    process.exit(1);
  }
  server.listen(LAUNCHER_PORT, "127.0.0.1", () => {
    openLogFile();
    console.log("");
    console.log("  UCITELJ launcher");
    console.log(`  Control panel: ${launcherUrl}`);
    console.log("  Keep this window open while you use the app. Close it (or press Ctrl+C) to stop everything.");
    console.log("");
    try {
      checkNode();
    } catch (e) {
      log(`ERROR: ${e.message}`);
    }
    openBrowser(launcherUrl);
    if (flag("--auto") || (!firstRun && config.autoStart)) {
      if (firstRun) saveConfig();
      action("start", () => startAll());
    } else log("First run: choose how to store data in the control panel, then press Install & start.");
  });
}

main();
