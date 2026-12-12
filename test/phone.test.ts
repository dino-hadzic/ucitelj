import { X509Certificate } from "node:crypto";
import fs from "node:fs";
import http from "node:http";
import https from "node:https";
import { createRequire } from "node:module";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { ensureCerts, qrSvg, startGateway } from "../scripts/launcher/phone.mjs";

const require = createRequire(import.meta.url);
const forge = require("node-forge");
const dir = fs.mkdtempSync(path.join(os.tmpdir(), "ucitelj-certs-"));
afterAll(() => fs.rmSync(dir, { recursive: true, force: true }));

const freePort = () =>
  new Promise<number>((resolve) => {
    const s = net.createServer().listen(0, "127.0.0.1", () => {
      const { port } = s.address() as net.AddressInfo;
      s.close(() => resolve(port));
    });
  });

type Res = { status: number; headers: http.IncomingHttpHeaders; body: Buffer };
const get = (url: string, ca?: string) =>
  new Promise<Res>((resolve, reject) => {
    const mod = url.startsWith("https") ? https : http;
    mod
      .get(url, { ca }, (r) => {
        const chunks: Buffer[] = [];
        r.on("data", (c) => chunks.push(c));
        r.on("end", () => resolve({ status: r.statusCode ?? 0, headers: r.headers, body: Buffer.concat(chunks) }));
      })
      .on("error", reject);
  });

describe("phone certificates", () => {
  it("creates a CA and a server certificate valid for the LAN addresses, then reuses them", () => {
    const a = ensureCerts(dir, ["192.168.1.50"], forge);
    expect(a.created).toBe(true);
    const ca = new X509Certificate(a.caDer);
    const srv = new X509Certificate(a.cert as string);
    expect(ca.ca).toBe(true);
    expect(srv.verify(ca.publicKey)).toBe(true);
    expect(srv.checkIP("192.168.1.50")).toBe("192.168.1.50");
    expect(srv.checkIP("127.0.0.1")).toBe("127.0.0.1");
    expect(srv.checkIP("8.8.8.8")).toBeUndefined();

    const b = ensureCerts(dir, ["192.168.1.50"], forge);
    expect(b.created).toBe(false);
    expect(b.cert).toBe(a.cert);
    expect(b.fingerprint).toBe(a.fingerprint);
  });

  it("issues a new server certificate from the same CA when the address changes", () => {
    const a = ensureCerts(dir, ["192.168.1.50"], forge);
    const b = ensureCerts(dir, ["10.0.0.7"], forge);
    expect(b.fingerprint).toBe(a.fingerprint);
    expect(b.cert).not.toBe(a.cert);
    expect(new X509Certificate(b.cert as string).checkIP("10.0.0.7")).toBe("10.0.0.7");
  });
});

describe("phone gateway", () => {
  it("proxies https to the app, serves the setup page and certificate over http, and reports a stopped app", async () => {
    const certs = ensureCerts(dir, ["192.168.1.50"], forge);
    const caPem = new X509Certificate(certs.caDer).toString();
    const appPort = await freePort();
    const port = await freePort();
    let seenProto: string | undefined;
    const app = http.createServer((req, res) => {
      seenProto = req.headers["x-forwarded-proto"] as string;
      if (req.url === "/go") res.writeHead(307, { location: `http://${req.headers.host}/login` }).end();
      else res.writeHead(200, { "content-type": "text/plain" }).end("app");
    });
    await new Promise<void>((r) => app.listen(appPort, "127.0.0.1", r));
    const gw = await startGateway({ port, appPort, certs, setupPage: (url: string, fp: string) => `setup ${url} ${fp}`, log: () => {} });
    try {
      const ok = await get(`https://127.0.0.1:${port}/`, caPem);
      expect(ok.body.toString()).toBe("app");
      expect(seenProto).toBe("https");
      const redirect = await get(`https://127.0.0.1:${port}/go`, caPem);
      expect(redirect.headers.location).toBe(`https://127.0.0.1:${port}/login`);

      const setup = await get(`http://127.0.0.1:${port}/`);
      expect(setup.body.toString()).toBe(`setup https://127.0.0.1:${port} ${certs.fingerprint}`);
      const crt = await get(`http://127.0.0.1:${port}/ucitelj-ca.crt`);
      expect(crt.headers["content-type"]).toBe("application/x-x509-ca-cert");
      expect(crt.body.equals(certs.caDer)).toBe(true);
      expect((await get(`http://127.0.0.1:${port}/learn`)).headers.location).toBe("/");

      await new Promise<void>((r) => app.close(() => r()));
      expect((await get(`https://127.0.0.1:${port}/`, caPem)).status).toBe(502);
    } finally {
      await gw.close();
      app.close();
    }
  });
});

describe("QR code", () => {
  it("renders an SVG", async () => {
    const svg = await qrSvg(require, "http://192.168.1.50:3443/");
    expect(svg).toMatch(/^<svg[\s\S]*<\/svg>\s*$/);
  });
});
