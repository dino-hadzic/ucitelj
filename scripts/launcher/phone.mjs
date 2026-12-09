/**
 * Phone access for the launcher: an HTTPS gateway for the home Wi-Fi with a locally generated
 * certificate, and Tailscale Serve for access from anywhere. Both make the browser treat the app
 * as a secure site, which Android Chrome requires to install it as an app (and to use the mic).
 */
import { spawn, spawnSync } from "node:child_process";
import { createHash, generateKeyPairSync, randomBytes } from "node:crypto";
import fs from "node:fs";
import http from "node:http";
import https from "node:https";
import net from "node:net";
import os from "node:os";
import path from "node:path";

// ------------------------------------------------------------------ LAN addresses

const VIRTUAL_IFACE = /^(docker|br-|veth|virbr|vmnet|vboxnet|tailscale|ts\d|utun|zt|wg|lo)|vEthernet|VirtualBox|VMware|Hyper-V|Loopback|Tailscale|WSL/i;
const isPrivateV4 = (ip) => /^(10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/.test(ip);
const rank = (ip) => (ip.startsWith("192.168.") ? 0 : ip.startsWith("10.") ? 1 : 2);

/** Private IPv4 addresses of real network adapters, the likeliest home Wi-Fi address first. */
export function lanAddresses() {
  return Object.entries(os.networkInterfaces())
    .filter(([name]) => !VIRTUAL_IFACE.test(name))
    .flatMap(([, addrs]) => addrs ?? [])
    .filter((a) => a.family === "IPv4" && !a.internal && isPrivateV4(a.address))
    .map((a) => a.address)
    .filter((ip, i, all) => all.indexOf(ip) === i)
    .sort((a, b) => rank(a) - rank(b));
}

// ------------------------------------------------------------------ certificates

/** DER of a NameConstraints extension: the CA may only vouch for private IPv4 addresses and localhost. */
function nameConstraints(forge) {
  const { asn1 } = forge;
  const ip = (addr, mask) => String.fromCharCode(...addr, ...mask);
  const subtree = (tag, value) => asn1.create(asn1.Class.UNIVERSAL, asn1.Type.SEQUENCE, true, [asn1.create(asn1.Class.CONTEXT_SPECIFIC, tag, false, value)]);
  const permitted = [
    subtree(7, ip([10, 0, 0, 0], [255, 0, 0, 0])),
    subtree(7, ip([172, 16, 0, 0], [255, 240, 0, 0])),
    subtree(7, ip([192, 168, 0, 0], [255, 255, 0, 0])),
    subtree(7, ip([127, 0, 0, 0], [255, 0, 0, 0])),
    subtree(2, "localhost"),
  ];
  return asn1.toDer(asn1.create(asn1.Class.UNIVERSAL, asn1.Type.SEQUENCE, true, [asn1.create(asn1.Class.CONTEXT_SPECIFIC, 0, true, permitted)])).getBytes();
}

function newKeys(forge) {
  const { privateKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
  const priv = forge.pki.privateKeyFromPem(privateKey.export({ type: "pkcs1", format: "pem" }));
  return { priv, pub: forge.pki.setRsaPublicKey(priv.n, priv.e) };
}

function makeCa(forge) {
  const { priv, pub } = newKeys(forge);
  const cert = forge.pki.createCertificate();
  cert.publicKey = pub;
  cert.serialNumber = "01" + randomBytes(15).toString("hex");
  cert.validity.notBefore = new Date(Date.now() - 86_400_000);
  cert.validity.notAfter = new Date(Date.now() + 10 * 365 * 86_400_000);
  const name = [
    { name: "commonName", value: `Ucitelj local CA (${os.hostname().slice(0, 40)})` },
    { name: "organizationName", value: "Ucitelj launcher" },
  ];
  cert.setSubject(name);
  cert.setIssuer(name);
  cert.setExtensions([
    { name: "basicConstraints", cA: true, pathLenConstraint: 0, critical: true },
    { name: "keyUsage", keyCertSign: true, cRLSign: true, critical: true },
    { name: "subjectKeyIdentifier" },
    { id: "2.5.29.30", critical: true, value: nameConstraints(forge) },
  ]);
  cert.sign(priv, forge.md.sha256.create());
  return { key: forge.pki.privateKeyToPem(priv), cert: forge.pki.certificateToPem(cert) };
}

function makeServerCert(forge, ca, ips) {
  const caKey = forge.pki.privateKeyFromPem(ca.key);
  const caCert = forge.pki.certificateFromPem(ca.cert);
  const { priv, pub } = newKeys(forge);
  const cert = forge.pki.createCertificate();
  cert.publicKey = pub;
  cert.serialNumber = "01" + randomBytes(15).toString("hex");
  cert.validity.notBefore = new Date(Date.now() - 86_400_000);
  cert.validity.notAfter = new Date(Date.now() + 397 * 86_400_000);
  cert.setSubject([{ name: "commonName", value: "Ucitelj on this computer" }]);
  cert.setIssuer(caCert.subject.attributes);
  cert.setExtensions([
    { name: "basicConstraints", cA: false, critical: true },
    { name: "keyUsage", digitalSignature: true, keyEncipherment: true, critical: true },
    { name: "extKeyUsage", serverAuth: true },
    { name: "authorityKeyIdentifier", keyIdentifier: caCert.generateSubjectKeyIdentifier().getBytes() },
    { name: "subjectAltName", altNames: [{ type: 2, value: "localhost" }, ...["127.0.0.1", ...ips].map((ip) => ({ type: 7, ip }))] },
  ]);
  cert.sign(caKey, forge.md.sha256.create());
  return { key: forge.pki.privateKeyToPem(priv), cert: forge.pki.certificateToPem(cert) };
}

const pemToDer = (pem) => Buffer.from(pem.replace(/-----[^-]+-----|\s+/g, ""), "base64");

/**
 * Load or create the local CA (kept, so a phone only installs it once) and a server certificate
 * for the current addresses (re-issued when the addresses change or it nears expiry).
 */
export function ensureCerts(dir, ips, forge) {
  fs.mkdirSync(dir, { recursive: true });
  const file = (n) => path.join(dir, n);
  const read = (n) => (fs.existsSync(file(n)) ? fs.readFileSync(file(n), "utf8") : null);
  const write = (n, data) => fs.writeFileSync(file(n), data, { mode: 0o600 });
  let ca = read("ca.key") && read("ca.crt") ? { key: read("ca.key"), cert: read("ca.crt") } : null;
  let created = false;
  if (!ca) {
    ca = makeCa(forge);
    write("ca.key", ca.key);
    write("ca.crt", ca.cert);
    fs.rmSync(file("server.crt"), { force: true });
    created = true;
  }
  const want = ["127.0.0.1", ...ips].sort().join(",");
  let srv = read("server.key") && read("server.crt") ? { key: read("server.key"), cert: read("server.crt") } : null;
  if (srv) {
    const c = forge.pki.certificateFromPem(srv.cert);
    const have = (c.getExtension("subjectAltName")?.altNames ?? []).filter((n) => n.type === 7).map((n) => n.ip).sort().join(",");
    if (have !== want || c.validity.notAfter.getTime() - Date.now() < 30 * 86_400_000) srv = null;
  }
  if (!srv) {
    srv = makeServerCert(forge, ca, ips);
    write("server.key", srv.key);
    write("server.crt", srv.cert);
  }
  const caDer = pemToDer(ca.cert);
  const fingerprint = createHash("sha256").update(caDer).digest("hex").toUpperCase().match(/../g).join(":");
  return { key: srv.key, cert: srv.cert, caDer, fingerprint, created };
}

// ------------------------------------------------------------------ gateway

/**
 * One port, two protocols: TLS connections are proxied to the app; plain-http visits (what a
 * phone gets from the QR code before it trusts the certificate) get the phone setup page.
 */
export function startGateway({ port, appPort, certs, setupPage, log }) {
  const forward = (req, res) => {
    const headers = { ...req.headers, "x-forwarded-proto": "https" };
    const up = http.request({ host: "127.0.0.1", port: appPort, method: req.method, path: req.url, headers }, (r) => {
      const h = { ...r.headers };
      // Absolute redirects from the app say http://; send the phone to the https address it is using.
      if (typeof h.location === "string" && h.location.startsWith(`http://${req.headers.host}/`)) h.location = "https" + h.location.slice(4);
      res.writeHead(r.statusCode ?? 502, h);
      r.pipe(res);
    });
    up.on("error", () => {
      if (!res.headersSent) res.writeHead(502, { "content-type": "text/plain; charset=utf-8" });
      res.end("Učitelj is not running on the computer. Start it in the launcher.");
    });
    req.pipe(up);
  };
  const secure = https.createServer({ key: certs.key, cert: certs.cert }, forward);
  // Development mode uses a websocket for hot reload.
  secure.on("upgrade", (req, socket, head) => {
    const up = net.connect(appPort, "127.0.0.1", () => {
      up.write(`${req.method} ${req.url} HTTP/1.1\r\n${Object.entries(req.headers).map(([k, v]) => `${k}: ${v}`).join("\r\n")}\r\n\r\n`);
      if (head?.length) up.write(head);
      up.pipe(socket).pipe(up);
    });
    up.on("error", () => socket.destroy());
    socket.on("error", () => up.destroy());
  });
  const plain = http.createServer((req, res) => {
    const host = (req.headers.host ?? "").replace(/:\d+$/, "");
    let url;
    try {
      url = new URL(req.url ?? "/", "http://x");
    } catch {
      url = null;
    }
    if (!url || !/^[\w.-]+$/.test(host)) {
      res.writeHead(400);
      return res.end();
    }
    if (url.pathname === "/ucitelj-ca.crt") {
      res.writeHead(200, { "content-type": "application/x-x509-ca-cert", "content-disposition": 'attachment; filename="ucitelj-ca.crt"', "cache-control": "no-store" });
      return res.end(certs.caDer);
    }
    if (url.pathname !== "/") {
      res.writeHead(302, { location: "/" });
      return res.end();
    }
    res.writeHead(200, { "content-type": "text/html; charset=utf-8", "cache-control": "no-store", "x-frame-options": "DENY" });
    res.end(setupPage(`https://${host}:${port}`, certs.fingerprint));
  });
  const server = net.createServer((socket) => {
    socket.once("data", (buf) => {
      socket.pause();
      socket.unshift(buf);
      (buf[0] === 0x16 ? secure : plain).emit("connection", socket);
      process.nextTick(() => socket.resume());
    });
    socket.on("error", () => socket.destroy());
    socket.setTimeout(15 * 60_000, () => socket.destroy()); // idle only; tutor replies can take minutes
  });
  return new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(port, "0.0.0.0", () => {
      log?.(`Phone gateway listening on port ${port} (https for the app, http for the setup page).`);
      resolve({
        close: () =>
          new Promise((r) => {
            server.close(() => r());
            secure.closeAllConnections?.();
            plain.closeAllConnections?.();
            setTimeout(r, 1000).unref();
          }),
      });
    });
  });
}

// ------------------------------------------------------------------ Tailscale

const TS_CANDIDATES =
  process.platform === "win32"
    ? [path.join(process.env.ProgramFiles ?? "C:\\Program Files", "Tailscale", "tailscale.exe"), "tailscale.exe"]
    : process.platform === "darwin"
      ? ["/Applications/Tailscale.app/Contents/MacOS/Tailscale", "tailscale"]
      : ["tailscale"];

let tsBin = null;
let tsCheckedAt = 0;
/** Path of the Tailscale CLI, or null when Tailscale isn't installed (checked again every 30 s, or when `fresh`). */
export function findTailscale(fresh = false) {
  if (tsBin || (!fresh && Date.now() - tsCheckedAt < 30_000)) return tsBin;
  tsCheckedAt = Date.now();
  for (const c of TS_CANDIDATES) {
    if (path.isAbsolute(c) && !fs.existsSync(c)) continue;
    const r = spawnSync(c, ["version"], { windowsHide: true, timeout: 5000 });
    if (r.status === 0) return (tsBin = c);
  }
  return null;
}

/** { running, dnsName, error } of this computer in its tailnet. */
export function tailscaleStatus(bin) {
  const r = spawnSync(bin, ["status", "--json"], { windowsHide: true, timeout: 8000 });
  let s;
  try {
    s = JSON.parse(String(r.stdout));
  } catch {
    return { running: false, error: "Tailscale is installed but its service is not running. Open the Tailscale app and sign in." };
  }
  if (s.BackendState !== "Running") return { running: false, error: "Tailscale is not connected. Open the Tailscale app and sign in (or turn it on)." };
  const dnsName = String(s.Self?.DNSName ?? "").replace(/\.$/, "");
  if (!dnsName || s.CurrentTailnet?.MagicDNSEnabled === false)
    return { running: true, error: "MagicDNS is off in your tailnet. Turn it on at login.tailscale.com/admin/dns." };
  return { running: true, dnsName };
}

/** Run the CLI with a time limit: `serve` waits forever when the tailnet hasn't enabled HTTPS yet. */
function tsRun(bin, args, timeoutMs = 20_000) {
  return new Promise((resolve) => {
    const c = spawn(bin, args, { windowsHide: true });
    let out = "";
    c.stdout.on("data", (d) => (out += d));
    c.stderr.on("data", (d) => (out += d));
    const t = setTimeout(() => c.kill(), timeoutMs);
    c.on("error", (e) => resolve({ code: -1, out: e.message }));
    c.on("close", (code) => {
      clearTimeout(t);
      resolve({ code: code ?? -1, out });
    });
  });
}

/** Ask Tailscale to publish the app as https://<this computer>.<tailnet>.ts.net (tailnet only, not the internet). */
export async function tailscaleServe(bin, appPort, ownedTarget) {
  const st = tailscaleStatus(bin);
  if (st.error) return { error: st.error };
  const target = `http://127.0.0.1:${appPort}`;
  const cur = await tsRun(bin, ["serve", "status", "--json"], 8000);
  try {
    // Anything else on :443 (another proxy, files, text, other paths) would be replaced now and removed by "off" later.
    const handlers = JSON.parse(cur.out || "{}").Web?.[`${st.dnsName}:443`]?.Handlers ?? {};
    const other = Object.entries(handlers).find(([p, h]) => !(p === "/" && (h?.Proxy === target || h?.Proxy === ownedTarget)));
    if (other)
      return { error: `Tailscale already shares something else at https://${st.dnsName}${other[0]} (${other[1]?.Proxy ?? other[1]?.Path ?? "text"}). Remove it with "tailscale serve --https=443 off" or keep this option off.` };
  } catch {
    /* older CLI without --json: just try */
  }
  const r = await tsRun(bin, ["serve", "--bg", "--https=443", target]);
  if (r.code === 0) return { url: `https://${st.dnsName}`, target };
  const enableUrl = r.out.match(/https:\/\/login\.tailscale\.com\/\S+/)?.[0];
  if (enableUrl) return { error: "HTTPS (Serve) is not enabled for your tailnet yet. Open the link, enable it, then press Restart.", enableUrl };
  if (/access denied|permission|operator/i.test(r.out))
    return { error: "Tailscale refused: your user may not change its settings. Run once: sudo tailscale set --operator=$USER, then press Restart." };
  if (/flag provided but not defined|unknown flag/i.test(r.out)) return { error: "This Tailscale version is too old. Update Tailscale (1.52 or newer)." };
  return { error: `tailscale serve failed: ${r.out.trim().split("\n").slice(-2).join(" ").slice(0, 300) || `exit code ${r.code}`}` };
}

export async function tailscaleUnserve(bin) {
  await tsRun(bin, ["serve", "--https=443", "off"], 10_000);
}

// ------------------------------------------------------------------ QR codes

/** SVG QR code via the `qrcode` package (installed with the app's dev dependencies). */
export async function qrSvg(requireFromApp, text) {
  return requireFromApp("qrcode").toString(text, { type: "svg", margin: 2, errorCorrectionLevel: "M", color: { dark: "#000000", light: "#ffffff" } });
}
