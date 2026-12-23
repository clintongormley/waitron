import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from "node:fs";
import { X509Certificate } from "node:crypto";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it, beforeAll } from "vitest";
import { buildLandingApp } from "./landing-app.js";
import { DECLARATION_LINK_WORDS, DECLARATION_PAGE_WORDS } from "./i18n/declaration-page.js";
import { NOT_SET_UP_WORDS, TRUST_PAGE_WORDS } from "./i18n/trust-page.js";
import { writeDeclarationFolder } from "./testing/declaration-folder.js";

import { mintSelfSignedServerCert, type SelfSignedMaterial } from "./self-signed-cert.js";
let material: SelfSignedMaterial;
beforeAll(() => {
  material = mintSelfSignedServerCert({
    now: new Date(),
    hostnames: ["waitron.local"],
    ipAddresses: ["127.0.0.1"],
  });
});
function stateDirWithCa(): string {
  const d = mkdtempSync(join(tmpdir(), "waitron-land-"));
  mkdirSync(join(d, "tls"), { recursive: true });
  writeFileSync(join(d, "tls", "ca.crt"), material.caCertPem);
  return d;
}

function stateDirWithoutCa(): string {
  return mkdtempSync(join(tmpdir(), "waitron-land-noca-"));
}

describe("landing app", () => {
  const log = { info() {}, warn() {}, error() {} } as never;

  it("serves the trust page at / without redirecting and without HSTS", async () => {
    const dir = stateDirWithCa();
    try {
      const app = buildLandingApp({
        stateDir: dir,
        reachUrls: ["https://waitron.local"],
        httpsUrl: "https://waitron.local",
        log,
      });
      const res = await app.request("http://waitron.local/");
      expect(res.status).toBe(200); // not a 3xx
      expect(res.headers.get("strict-transport-security")).toBeNull();
      // The download link points at the landing-local path, not /setup-api/ca.crt (which is HTTPS-only).
      const html = await res.text();
      const ca = new X509Certificate(material.caCertPem);
      expect(html).toContain('href="/ca.crt"');
      expect(html).toContain(ca.subject.slice(3));
      expect(html).toContain(ca.fingerprint256);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it.each(["/", "/setup/trust?app=app"])("serves the Spanish guide at %s", async (path) => {
    const dir = stateDirWithCa();
    try {
      const app = buildLandingApp({
        stateDir: dir,
        reachUrls: [],
        httpsUrl: "https://waitron.local",
        log,
      });
      const res = await app.request(`http://waitron.local${path}`, {
        headers: { "Accept-Language": "fr-FR,es-ES;q=0.9,en;q=0.8" },
      });
      const html = await res.text();
      expect(html).toContain('<html lang="es">');
      expect(html).toContain(`<title>${TRUST_PAGE_WORDS.es.title}</title>`);
      expect(html).toContain(`<h1>${TRUST_PAGE_WORDS.es.heading}</h1>`);
      expect(res.headers.get("vary")).toBe("Accept-Language");
      expect(res.headers.get("cache-control")).toBe("no-cache");
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("serves the CA at /ca.crt as an attachment", async () => {
    const dir = stateDirWithCa();
    try {
      const app = buildLandingApp({
        stateDir: dir,
        reachUrls: [],
        httpsUrl: "https://waitron.local",
        log,
      });
      const res = await app.request("http://waitron.local/ca.crt");
      expect(res.status).toBe(200);
      expect(res.headers.get("content-type")).toContain("application/x-x509-ca-cert");
      expect(res.headers.get("content-disposition")).toContain("waitron-ca.crt");
      expect(await res.text()).toContain("BEGIN CERTIFICATE");
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  // The page's "Continue to Waitron" hand-off — the whole reason the landing page carries
  // `httpsUrl`: the visitor follows it AFTER trusting the CA, escaping the HTTPS interstitial.
  it.each([
    ["/", "https://waitron.local:8080"],
    ["/setup/trust?app=app", "https://waitron.local:8080/app/"],
    ["/setup/trust?app=till", "https://waitron.local:8080"],
    ["/setup/connection?app=app", "https://waitron.local/app/"],
  ])("renders the HTTPS hand-off link for %s", async (path, destination) => {
    const dir = stateDirWithCa();
    try {
      const app = buildLandingApp({
        stateDir: dir,
        reachUrls: ["https://waitron.local"],
        httpsUrl: "https://waitron.local:8080",
        log,
      });
      const html = await (await app.request(`http://waitron.local${path}`)).text();
      expect(html).toContain(`href="${destination}"`);
      expect(html).toMatch(/Continue to Waitron/i);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  describe("while another box answers waitron.local", () => {
    const reachUrls = [
      "https://waitron.local:8080",
      "https://192.168.1.20:8080",
      "https://10.0.0.7:8080",
    ];
    const pageFor = async (
      url: string,
      state: "other-box-answers" | "no-other-box" | "not-asked" | "ask-failed",
    ) => {
      const dir = stateDirWithCa();
      try {
        const app = buildLandingApp({
          stateDir: dir,
          reachUrls,
          httpsUrl: "https://waitron.local:8080",
          venueNameState: () => state,
          notSetUp: true,
          log,
        });
        return await (await app.request(url)).text();
      } finally {
        rmSync(dir, { recursive: true, force: true });
      }
    };

    it("continues on the address the person opened the page on", async () => {
      const html = await pageFor("http://10.0.0.7/", "other-box-answers");
      expect(html).toContain(
        '<a class="box-button secondary" href="https://10.0.0.7:8080">Continue',
      );
      expect(html).toContain("Adding a spare?");
      expect(html).not.toContain(NOT_SET_UP_WORDS.en);
      expect(html).toMatch(/<ul><li><a href="https:\/\/10\.0\.0\.7:8080">/);
    });

    it("sends the connection page's Continue to the address the person opened it on", async () => {
      const html = await pageFor("http://10.0.0.7/setup/connection", "other-box-answers");
      expect(html).toContain(NOT_SET_UP_WORDS.en);
      expect(html).toMatch(
        /id="connection-continue" class="box-button" href="https:\/\/10\.0\.0\.7:8080"/,
      );
    });

    it("continues on the first address when the page was opened by name, keeping the till's path", async () => {
      const html = await pageFor("http://waitron.local/setup/trust?app=app", "other-box-answers");
      expect(html).toContain(
        '<a class="box-button secondary" href="https://192.168.1.20:8080/app/">Continue',
      );
    });

    it("reads the box's addresses again for each page view", async () => {
      const dir = stateDirWithCa();
      try {
        let addresses = ["https://waitron.local:8080", "https://192.168.1.20:8080"];
        const app = buildLandingApp({
          stateDir: dir,
          reachUrls: () => addresses,
          httpsUrl: "https://waitron.local:8080",
          venueNameState: () => "other-box-answers",
          log,
        });
        const first = await (await app.request("http://waitron.local/")).text();
        expect(first).toContain(
          '<a class="box-button secondary" href="https://192.168.1.20:8080">Continue',
        );
        addresses = ["https://waitron.local:8080", "https://192.168.1.21:8080"];
        const second = await (await app.request("http://waitron.local/setup/trust")).text();
        expect(second).toContain(
          '<a class="box-button secondary" href="https://192.168.1.21:8080">Continue',
        );
        expect(second).toMatch(/<ul><li><a href="https:\/\/192\.168\.1\.21:8080">/);
        expect(second).not.toContain("192.168.1.20");
      } finally {
        rmSync(dir, { recursive: true, force: true });
      }
    });

    it.each(["no-other-box", "not-asked", "ask-failed"] as const)(
      "is today's page when the state is %s",
      async (state) => {
        const html = await pageFor("http://10.0.0.7/", state);
        expect(html).toContain(
          '<a class="box-button secondary" href="https://waitron.local:8080">Continue',
        );
        expect(html).not.toContain("Adding a spare");
        expect(html).toContain(NOT_SET_UP_WORDS.en);
      },
    );
  });

  // Missing CA files remove the download offer and return the same no_box_ca response.
  it("omits the download link and 404s /ca.crt when there is no box CA", async () => {
    const dir = stateDirWithoutCa();
    try {
      const app = buildLandingApp({
        stateDir: dir,
        reachUrls: [],
        httpsUrl: "https://waitron.local",
        log,
      });
      const page = await (await app.request("http://waitron.local/")).text();
      expect(page).not.toContain('href="/ca.crt"');
      expect(page).toContain("This page cannot replace a separately installed certificate.");

      const res = await app.request("http://waitron.local/ca.crt");
      expect(res.status).toBe(404);
      expect(await res.json()).toMatchObject({ error: "no_box_ca" });
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  // A non-ENOENT ca.crt read failure (a `ca.crt` that is a DIRECTORY → EISDIR) still answers 404
  // no_box_ca to the LAN caller — no fs detail leaked — but logs one line, unlike ordinary ENOENT.
  // Uses a real function logger (not the object stub above) so the log call is exercised.
  it("logs a non-ENOENT ca.crt read failure and still answers 404", async () => {
    const dir = mkdtempSync(join(tmpdir(), "waitron-land-eisdir-"));
    mkdirSync(join(dir, "tls", "ca.crt"), { recursive: true });
    try {
      const events: { level: string; event: string }[] = [];
      const app = buildLandingApp({
        stateDir: dir,
        reachUrls: [],
        httpsUrl: "https://waitron.local",
        log: ((level: string, event: string) => events.push({ level, event })) as never,
      });
      const res = await app.request("http://waitron.local/ca.crt");
      expect(res.status).toBe(404);
      expect(await res.json()).toMatchObject({ error: "no_box_ca" });
      expect(events.some((e) => e.level === "error" && e.event === "landing.ca_read_failed")).toBe(
        true,
      );
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});

it("serves the discovery guide and certificate paths as aliases on the landing app", async () => {
  const dir = stateDirWithCa();
  try {
    const app = buildLandingApp({
      stateDir: dir,
      reachUrls: [],
      httpsUrl: "https://waitron.local",
      log: () => {},
    });
    const page = await app.request("http://waitron.local/setup/trust");
    expect(page.status).toBe(200);
    expect(await page.text()).toContain("to this Waitron box");
    const cert = await app.request("http://waitron.local/setup-api/ca.crt");
    expect(cert.status).toBe(200);
    expect(cert.headers.get("cache-control")).toBe("no-store");
    expect(await cert.text()).toContain("BEGIN CERTIFICATE");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

describe("the guide opens the visitor's own device", () => {
  const log = { info() {}, warn() {}, error() {} } as never;
  const UA_WINDOWS =
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/141.0.0.0 Safari/537.36";

  it("opens the steps for the device the request's headers name", async () => {
    const dir = stateDirWithCa();
    try {
      const app = buildLandingApp({
        stateDir: dir,
        reachUrls: ["https://waitron.local"],
        httpsUrl: "https://waitron.local",
        log,
      });
      const res = await app.request("http://waitron.local/setup/trust", {
        headers: { "user-agent": UA_WINDOWS },
      });
      const html = await res.text();
      expect(html).toContain("Install it on this Windows PC");
      expect(html).toContain("Using a different device?");
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("falls back to the full list when the headers name no device it knows", async () => {
    const dir = stateDirWithCa();
    try {
      const app = buildLandingApp({
        stateDir: dir,
        reachUrls: ["https://waitron.local"],
        httpsUrl: "https://waitron.local",
        log,
      });
      const res = await app.request("http://waitron.local/setup/trust", {
        headers: { "user-agent": "curl/8.7.1" },
      });
      const html = await res.text();
      expect(html).toContain("Install it on your device");
      expect(html).not.toContain("Using a different device?");
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});

it("provides connection help without shadowing the landing page and refuses malformed public certificates", async () => {
  const dir = stateDirWithCa();
  try {
    const app = buildLandingApp({
      stateDir: dir,
      reachUrls: ["https://waitron.local:8443"],
      httpsUrl: "https://waitron.local:8443",
      log: () => {},
    });
    const connection = await app.request("http://waitron.local/setup/connection?lang=es");
    expect(connection.status).toBe(200);
    expect(await connection.text()).toContain('<html lang="es">');
    writeFileSync(join(dir, "tls", "ca.crt"), "broken certificate");
    expect((await app.request("/ca.crt")).status).toBe(404);
    expect(await (await app.request("/")).text()).not.toContain('href="/ca.crt"');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

it.each(["trust page", "connection repair"] as const)(
  "answers the declaration address over plain HTTP on the %s",
  async (shape) => {
    const dir = stateDirWithCa();
    try {
      const app = buildLandingApp({
        stateDir: dir,
        reachUrls: ["https://waitron.local"],
        httpsUrl: "https://waitron.local",
        log: () => {},
        ...(shape === "connection repair"
          ? {
              connection: {
                stateDir: dir,
                hostnames: ["waitron.local"],
                listIpv4: () => [],
                now: () => new Date(),
                origins: ["http://waitron.local"],
                reachUrls: ["https://waitron.local"],
                onRepaired: async () => {},
                log: () => {},
              },
            }
          : {}),
      });
      const page = await app.request("http://waitron.local/legal/declaration");
      expect(page.status).toBe(404);
      expect(await page.text()).toContain(DECLARATION_PAGE_WORDS.en.noneTitle);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  },
);

it.each(["trust page", "connection repair"] as const)(
  "lists and serves the venue's earlier declarations over plain HTTP on the %s",
  async (shape) => {
    const dir = stateDirWithCa();
    try {
      const root = join(dir, "declaration");
      await writeDeclarationFolder(root);
      const kept = () => ({
        versions: () => Promise.resolve(["1.0.0"]),
        text: (version: string) => Promise.resolve(version === "1.0.0" ? "kept 1.0.0" : null),
      });
      const app = buildLandingApp({
        stateDir: dir,
        reachUrls: ["https://waitron.local"],
        httpsUrl: "https://waitron.local",
        log: () => {},
        declarationPages: { root, kept },
        ...(shape === "connection repair"
          ? {
              connection: {
                stateDir: dir,
                hostnames: ["waitron.local"],
                listIpv4: () => [],
                now: () => new Date(),
                origins: ["http://waitron.local"],
                reachUrls: ["https://waitron.local"],
                onRepaired: async () => {},
                log: () => {},
              },
            }
          : {}),
      });
      const page = await app.request("http://waitron.local/legal/declaration");
      expect(page.status).toBe(200);
      expect(await page.text()).toContain(
        `<h2>${DECLARATION_LINK_WORDS.earlierTitle}</h2>\n<ul>\n<li><a href="/legal/declaration/1.0.0.txt">`,
      );
      const text = await app.request("http://waitron.local/legal/declaration/1.0.0.txt");
      expect(text.status).toBe(200);
      expect(await text.text()).toBe("kept 1.0.0");
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  },
);

describe("the landing page of a box that is not set up yet", () => {
  const log = { info() {}, warn() {}, error() {} } as never;

  it.each([
    ["/", true, true],
    ["/", undefined, false],
    ["/setup/connection", true, true],
    ["/setup/connection", undefined, false],
  ])("%s, notSetUp %s: shows the not-set-up warning: %s", async (path, notSetUp, shown) => {
    const dir = stateDirWithCa();
    try {
      const app = buildLandingApp({
        stateDir: dir,
        reachUrls: ["https://waitron.local"],
        httpsUrl: "https://waitron.local",
        log,
        notSetUp,
      });
      const html = await (await app.request(`http://waitron.local${path}`)).text();
      expect(html.includes(NOT_SET_UP_WORDS.en)).toBe(shown);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
