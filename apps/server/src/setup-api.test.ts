import { TEST_BUCKET, TEST_MASTER_KEY } from "../test/bucket-restore-command.js";
import { useSetupStateDir } from "./testing/setup-state-dir.js";
import { readFile, readdir, stat } from "node:fs/promises";
import { receiveSetupArchive } from "./setup-archive-upload.js";
import { backupArchiveKey } from "./backup-keys.js";
import { receiveRestoreArchive } from "./drive-backup-files.js";
import { useSetupArchiveUpload } from "./testing/setup-archive-upload.js";
import { placeOnDrive } from "./testing/drive-file.js";
import { mkdirSync, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createHash, generateKeyPairSync, randomBytes, randomUUID } from "node:crypto";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { IncomingMessage, ServerResponse } from "node:http";
import { Socket } from "node:net";
import { TLSSocket } from "node:tls";
import { Hono } from "hono";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import {
  AppError,
  SUPPORTED_LOCALE_CODES,
  decodeMasterKeyCode,
  encodeMasterKeyCode,
} from "@waitron/shared";
import { createFirstSetupCoordinator, type VenueResult } from "@waitron/provisioning";
import { verifyPassword, verifyPin } from "@waitron/identity";
import type { Database } from "@waitron/db";
import {
  backupKey,
  diskRoot,
  makeMasterKey,
  masterKeyId,
  sealingPublicKey,
  type KeyRing,
} from "@waitron/credentials";
import { parseEnvFile } from "./env-file.js";
import type { ProvisionRequest } from "./provision.js";
import type { RestoreRequest } from "./restore-request.js";
import type { AdoptHooks } from "./adopt.js";
import type { JoinedBox } from "./box-join-attempt.js";
import { ownContactUrl } from "./box-name.js";
import { approvedJoinAttempt } from "./testing/setup-join.js";
import type { Logger, LogLevel } from "./logger.js";
import { mountSetup as mountSetupBase } from "./setup-api.js";
import { type SetupDeps } from "./setup-api-deps.js";
import { mountSetupSpa } from "./setup-spa.js";
import { FISCAL_SLOT } from "@waitron/fiscal-verifactu";
import { makeAuthority } from "@waitron/fiscal-verifactu/test/certificate-fixtures.js";
import { createSetupOperationStore, type SetupOperationStore } from "./setup-operation.js";
import type { ConfigurationPreview } from "./configuration-import.js";
import { cloudFixture } from "../test/cloud-fixture.js";
import { createCloudConnection } from "./cloud-client.js";
import { STUB_NODE } from "./testing/node-copy.js";
import { heldBackupKey } from "./testing/backup-key.js";
import { masterKeyArchiveBytes } from "./testing/master-key-archive.js";

const SETUP_STATE_DIR = useSetupStateDir();

// The fake database cannot tell writes apart, so the master key's save and its pack's drawing are
// recorded by name.
const masterKeySaves = vi.hoisted(() => ({ into: [] as string[] }));
vi.mock("./master-key-record.js", async (original) => ({
  ...(await original<typeof import("./master-key-record.js")>()),
  saveNewMasterKey: async (_db: unknown, key: { made: unknown }) => {
    masterKeySaves.into.push("saveMasterKey");
    return key.made;
  },
}));
vi.mock("./backup-recovery-pack-output.js", async (original) => ({
  ...(await original<typeof import("./backup-recovery-pack-output.js")>()),
  makeMasterKeyRecoveryPack: async () => {
    masterKeySaves.into.push("drawRecoveryPack");
    return {
      pdf: "PDF",
      record: {
        number: 1,
        madeAt: "",
        madeBy: null,
        cloudQr: false,
        masterKeyPack: 1,
      },
      revision: 0,
    };
  },
}));

const receiveArchive = useSetupArchiveUpload();
function mountSetup(...[app, deps, log]: Parameters<typeof mountSetupBase>) {
  mountSetupBase(
    app,
    { receiveArchive, recoveryOperationPath: "/run/recovery-operation.json", ...deps },
    log,
  );
}

const noopLog: Logger = () => {};

/** A logger that records every line, so the mount-time setup-mode signal can be asserted. */
function capturingLog(): {
  log: Logger;
  lines: Array<{ level: LogLevel; event: string; fields?: Record<string, unknown> }>;
} {
  const lines: Array<{ level: LogLevel; event: string; fields?: Record<string, unknown> }> = [];
  const log: Logger = (level, event, fields) => {
    lines.push({ level, event, fields });
  };
  return { log, lines };
}

function answerCloudStart(values: unknown[], res: ServerResponse) {
  const [, origin, , requestId, , , , args] = values;
  const [, state, codeChallenge] = args as string[];
  const url = new URL("/login", origin as string);
  url.search = new URLSearchParams({
    request_id: requestId as string,
    state: state!,
    code_challenge: codeChallenge!,
    code_challenge_method: "S256",
  }).toString();
  res.end(
    JSON.stringify({
      requestId,
      expiresAt: new Date(Date.now() + 600_000).toISOString(),
      state: "awaiting_cloud",
      authorizationUrl: url.href,
    }),
  );
}

describe("mountSetup — setup-mode routes for an unprovisioned box", () => {
  it("reports unprovisioned status as JSON", async () => {
    const app = new Hono();
    mountSetup(app, { environment: "preproduction" }, noopLog);
    const res = await app.request("/setup-api/status");
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({
      provisioned: false,
      environment: "preproduction",
      needs: ["venue"],
    });
  });

  it("adds an example error report on a release build", async () => {
    const app = new Hono();
    mountSetup(app, { environment: "preproduction" }, noopLog);
    try {
      vi.stubGlobal("__WAITRON_RELEASE_VERSION__", { version: "1.10.0" });
      const status = await (await app.request("/setup-api/status")).json();
      expect(JSON.parse(status.errorReportExample)).toMatchObject({
        code: "route.dish_not_sent",
        version: "1.10.0",
      });
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("starts and returns Cloud sign-in only from the configured setup page and browser", async () => {
    const app = new Hono();
    const startSignIn = vi.fn<NonNullable<SetupDeps["cloudSignIn"]>["connection"]["startSignIn"]>(
      async () => ({ authorizationUrl: "https://cloud.example/login" }),
    );
    const returnSignIn = vi.fn<NonNullable<SetupDeps["cloudSignIn"]>["connection"]["returnSignIn"]>(
      async () => {},
    );
    const deps: SetupDeps = {
      environment: "preproduction",
      devMode: true,
      cloudSignIn: {
        origin: "https://box.test",
        connection: {
          setupAddressLookup: async () => ({ available: false }),
          setupStaffEmailStatus: async () => ({ status: "unavailable" }),
          readSetupAdmin: async () => {
            throw new Error("no held administrator");
          },
          clearSetupAdmin: async () => {},
          setupSignInAvailable: async () => true,
          startSignIn,
          returnSignIn,
          publishSetupSignIn: async () => {},
        },
      },
    };
    mountSetup(app, deps, noopLog);
    const socket = new TLSSocket(new Socket());
    const tab = randomUUID();
    const input = {
      tab,
      requestId: randomUUID(),
      state: randomBytes(32).toString("base64url"),
      code: randomBytes(32).toString("base64url"),
    };
    const post = (action: string, body: unknown, headers: Record<string, string>, target = app) =>
      target.request(
        "https://box.test/setup-api/cloud/sign-in/" + action,
        {
          method: "POST",
          headers: { "content-type": "application/json", ...headers },
          body: JSON.stringify(body),
        },
        { incoming: { socket } },
      );
    try {
      const status = await app.request(
        "https://box.test/setup-api/status",
        {},
        { incoming: { socket } },
      );
      expect(await status.json()).toMatchObject({ cloudSignInAvailable: true });
      const foreign = await app.request(
        "https://other.test/setup-api/status",
        {},
        { incoming: { socket } },
      );
      const foreignStatus = await foreign.json();
      expect(foreignStatus).not.toHaveProperty("cloudSignInAvailable");
      expect(foreignStatus).toHaveProperty("cloudSignInAddress", "https://box.test");
      expect((await post("start", { tab }, { origin: "https://other.test" })).status).toBe(403);
      expect(startSignIn).not.toHaveBeenCalled();
      const origin = { origin: "https://box.test" };
      expect((await post("start", { tab }, origin)).status).toBe(400);
      expect(startSignIn).not.toHaveBeenCalled();
      const started = await post(
        "start",
        { tab, prepare: true, admin: asRec(prepareBody().venue).admin },
        origin,
      );
      expect(started.status).toBe(200);
      const setCookie = started.headers.get("set-cookie")!;
      expect(setCookie).toMatch(/^__Host-waitron-setup-cloud=[\w-]+;/);
      for (const attribute of ["Secure", "HttpOnly", "SameSite=Strict", "Path=/", "Max-Age="])
        expect(setCookie).toContain(attribute);
      expect((await post("return", input, origin)).status).toBe(403);
      expect(returnSignIn).not.toHaveBeenCalled();
      expect(
        (await post("return", input, { ...origin, cookie: setCookie.split(";")[0]! })).status,
      ).toBe(204);
      expect(returnSignIn.mock.calls[0]?.[0]).toEqual(startSignIn.mock.calls[0]?.[0]);
      const demo = { tab, setupIntent: "demo", admin: asRec(demoBody().venue).admin };
      const withoutSwitch = await post("start", demo, origin);
      expect(await withoutSwitch.json()).toMatchObject({ error: { code: "cloud.not_configured" } });
      expect(startSignIn).toHaveBeenCalledTimes(1);
      const offers = async (offered: boolean, installationOrigin?: "usb") => {
        const target = new Hono();
        const cloudSignIn = { ...deps.cloudSignIn!, demo: offered };
        mountSetup(target, { ...deps, cloudSignIn, installationOrigin }, noopLog);
        const reply = await target.request(
          "https://box.test/setup-api/status",
          {},
          { incoming: { socket } },
        );
        const { cloudSignInAvailable, demoCloudSignInAvailable } = await reply.json();
        return { target, prepare: cloudSignInAvailable, demo: demoCloudSignInAvailable };
      };
      expect(await offers(false)).toMatchObject({ prepare: true, demo: undefined });
      const both = await offers(true);
      expect(both).toMatchObject({ prepare: true, demo: true });
      expect((await post("start", demo, origin, both.target)).status).toBe(200);
      expect(startSignIn.mock.lastCall?.[0]).toMatchObject({
        kind: "setup",
        tab,
        setupIntent: "demo",
      });
      const prepare = { tab, prepare: true, admin: asRec(prepareBody().venue).admin };
      expect((await post("start", prepare, origin, both.target)).status).toBe(200);
      const usb = await offers(true, "usb");
      expect(usb).toMatchObject({ prepare: true, demo: undefined });
      const refused = await post("start", demo, origin, usb.target);
      expect(await refused.json()).toMatchObject({ error: { code: "setup.mode_not_allowed" } });
      expect(startSignIn).toHaveBeenCalledTimes(3);
      expect((await post("start", prepare, origin, usb.target)).status).toBe(200);
    } finally {
      socket.destroy();
    }
  });

  describe("Cloud sign-in's own address in the status", () => {
    const own = "https://box.test";
    const elsewhere = "https://192.0.2.4";
    const status = async (
      url: string,
      {
        available = async () => true,
        environment = "preproduction",
        demo = false,
        configured = true,
        remoteStaff = false,
      }: {
        available?: () => Promise<boolean>;
        environment?: "preproduction" | "production";
        demo?: boolean;
        configured?: boolean;
        remoteStaff?: boolean;
      } = {},
    ) => {
      const unused = async () => {
        throw new Error("not called");
      };
      const app = new Hono();
      mountSetup(
        app,
        {
          environment,
          ...(configured && {
            cloudSignIn: {
              origin: own,
              demo,
              connection: {
                setupSignInAvailable: available,
                setupAddressLookup: unused,
                setupStaffEmailStatus: unused,
                readSetupAdmin: unused,
                clearSetupAdmin: unused,
                startSignIn: unused,
                returnSignIn: unused,
                publishSetupSignIn: unused,
              },
            },
          }),
        },
        noopLog,
      );
      const socket = url.startsWith("https:") ? new TLSSocket(new Socket()) : new Socket();
      try {
        const reply = await app.request(
          url + "/setup-api/status",
          { headers: { origin: url } },
          { incoming: { socket }, ...(remoteStaff && { remoteStaff }) },
        );
        const body = asRec(await reply.json());
        return [body.cloudSignInAvailable, body.demoCloudSignInAvailable, body.cloudSignInAddress];
      } finally {
        socket.destroy();
      }
    };

    it.each([
      ["another address", elsewhere, {}],
      ["another address, with the Demo switch on", elsewhere, { demo: true }],
      ["plain HTTP", "http://box.test", {}],
    ])("is sent when Setup is opened at %s", async (_name, url, options) => {
      expect(await status(url, options)).toEqual([undefined, undefined, own]);
    });

    it.each([
      ["at that address", own, {}, true],
      ["on a box with no Cloud address", elsewhere, { configured: false }, undefined],
      ["in production", elsewhere, { environment: "production" as const }, undefined],
      ["through the remote entrance", elsewhere, { remoteStaff: true }, undefined],
      ["when the box cannot sign in", elsewhere, { available: async () => false }, undefined],
      [
        "when the box cannot tell",
        elsewhere,
        { available: () => Promise.reject(new Error("unreadable")) },
        undefined,
      ],
    ])("is left out %s", async (_name, url, options, available) => {
      expect(await status(url, options)).toEqual([available, undefined, undefined]);
    });
  });

  describe("the browser's Cloud sign-in cookie from the status", () => {
    const own = "https://box.test";
    const valueOf = (reply: Response) =>
      /^__Host-waitron-setup-cloud=([\w-]+);/.exec(reply.headers.get("set-cookie") ?? "")?.[1];

    async function setupPage(boxName?: SetupDeps["boxName"], log: Logger = noopLog) {
      const f = await cloudFixture(undefined, "test", async (values, _saved, _req, res) => {
        answerCloudStart(values, res);
      });
      const connection = createCloudConnection({
        ...f.options,
        signIn: {
          callback: `${own}/cloud/pairing/callback`,
          setup: true,
          readProfile: async () => {
            throw new Error("no venue yet");
          },
        },
      });
      const app = new Hono();
      mountSetup(
        app,
        { environment: "preproduction", cloudSignIn: { origin: own, connection }, boxName },
        log,
      );
      const socket = new TLSSocket(new Socket());
      return {
        status: async (
          headers: Record<string, string> = { "sec-fetch-site": "same-origin" },
          url = own,
        ) => app.request(url + "/setup-api/status", { headers }, { incoming: { socket } }),
        start: async (cookie: string, email = "admin@waitron.dev", language = "en-GB") =>
          app.request(
            `${own}/setup-api/cloud/sign-in/start`,
            {
              method: "POST",
              headers: {
                "content-type": "application/json",
                origin: own,
                cookie: `__Host-waitron-setup-cloud=${cookie}`,
                "accept-language": language,
              },
              body: JSON.stringify({
                tab: randomUUID(),
                prepare: true,
                admin: { ...asRec(asRec(prepareBody().venue).admin), email },
              }),
            },
            { incoming: { socket } },
          ),
        close: async () => {
          socket.destroy();
          await f.close();
        },
      };
    }

    it("is given once, and only to the box's own page", async () => {
      const page = await setupPage();
      try {
        const first = await page.status();
        const cookie = valueOf(first);
        expect(cookie).toMatch(/^[\w-]{43}$/);
        for (const attribute of ["Secure", "HttpOnly", "SameSite=Strict", "Path=/", "Max-Age="])
          expect(first.headers.get("set-cookie")).toContain(attribute);
        const sent = (value: string) => ({
          "sec-fetch-site": "same-origin",
          cookie: `__Host-waitron-setup-cloud=${value}`,
        });
        expect((await page.status(sent(cookie!))).headers.get("set-cookie")).toBeNull();
        expect(valueOf(await page.status(sent("damaged")))).toMatch(/^[\w-]{43}$/);

        const crossSite = await page.status({ "sec-fetch-site": "cross-site" });
        expect(await crossSite.json()).toHaveProperty("cloudSignInAvailable", true);
        expect(crossSite.headers.get("set-cookie")).toBeNull();
        for (const site of ["none", "same-site"])
          expect(
            (await page.status({ "sec-fetch-site": site })).headers.get("set-cookie"),
          ).toBeNull();
        expect((await page.status({})).headers.get("set-cookie")).toBeNull();
        const elsewhere = await page.status(undefined, "https://192.0.2.4");
        expect(await elsewhere.json()).toHaveProperty("cloudSignInAddress", own);
        expect(elsewhere.headers.get("set-cookie")).toBeNull();
      } finally {
        await page.close();
      }
    });

    it("comes with the box's short name, chosen only for the box's own page", async () => {
      const boxName = {
        read: vi.fn(async () => "box-cfac"),
        newNodeId: vi.fn(async () => randomUUID()),
        clear: vi.fn(async () => {}),
      };
      const page = await setupPage(boxName);
      try {
        for (const [headers, url] of [
          [{ "sec-fetch-site": "cross-site" }, own],
          [{ "sec-fetch-site": "none" }, own],
          [{}, own],
          [{ "sec-fetch-site": "same-origin" }, "https://192.0.2.4"],
        ] as const)
          expect(await (await page.status(headers, url)).json()).not.toHaveProperty("boxName");
        expect(boxName.read).not.toHaveBeenCalled();
        expect(await (await page.status()).json()).toHaveProperty("boxName", "box-cfac");
        expect(boxName.newNodeId).not.toHaveBeenCalled();
      } finally {
        await page.close();
      }
    });

    it("sends the box's name, the administrator's email and the setup's language after the # of Cloud's link", async () => {
      const email = "sam+till&box=box-0000#x@example.test";
      const lines: unknown[] = [];
      const page = await setupPage(
        {
          read: async () => "box-cfac",
          newNodeId: async () => randomUUID(),
          clear: async () => {},
        },
        (...line) => lines.push(line),
      );
      try {
        const reply = await page.start(valueOf(await page.status())!, email);
        expect(reply.status).toBe(200);
        const { authorizationUrl } = (await reply.json()) as { authorizationUrl: string };
        const [link, fragment, ...more] = authorizationUrl.split("#");
        expect(more).toEqual([]);
        expect(fragment).toBe(
          "box=box-cfac&email=sam%2Btill%26box%3Dbox-0000%23x%40example.test&lang=en",
        );
        expect([...new URLSearchParams(fragment)]).toEqual([
          ["box", "box-cfac"],
          ["email", email],
          ["lang", "en"],
        ]);
        expect(link).not.toContain("box-cfac");
        expect([...new URL(link!).searchParams.keys()]).toEqual([
          "request_id",
          "state",
          "code_challenge",
          "code_challenge_method",
        ]);
        expect(JSON.stringify(lines)).not.toContain("example.test");
      } finally {
        await page.close();
      }
    });

    it.each([
      ["en-GB", "en"],
      ["es-ES", "es"],
      ["ca-ES", "es"],
      ["ca-ES-valencia", "es"],
      ["gl-ES", "es"],
    ])("opens Cloud from a setup page in %s in %s", async (language, lang) => {
      const page = await setupPage({
        read: async () => "box-cfac",
        newNodeId: async () => randomUUID(),
        clear: async () => {},
      });
      try {
        const reply = await page.start(valueOf(await page.status())!, undefined, language);
        const { authorizationUrl } = (await reply.json()) as { authorizationUrl: string };
        const link = new URL(authorizationUrl);
        expect(new URLSearchParams(link.hash.slice(1)).getAll("lang")).toEqual([lang]);
        expect(link.searchParams.has("lang")).toBe(false);
      } finally {
        await page.close();
      }
    });

    it("lets a new tab start again when the first Start's reply never arrived", async () => {
      const page = await setupPage();
      try {
        const cookie = valueOf(await page.status())!;
        expect((await page.start(cookie)).status).toBe(200);
        const newTab = await page.start(cookie);
        expect(newTab.status).toBe(200);
        expect(await newTab.json()).toHaveProperty("authorizationUrl");
      } finally {
        await page.close();
      }
    });

    it("stays the same on two first Starts sent at once", async () => {
      const page = await setupPage();
      try {
        const cookie = valueOf(await page.status())!;
        const replies = await Promise.all([page.start(cookie), page.start(cookie)]);
        expect(replies.map((reply) => reply.status).sort()).toEqual([200, 409]);
        expect(replies.map(valueOf)).toEqual([cookie, cookie]);
      } finally {
        await page.close();
      }
    });
  });

  it("reflects the deployment environment it was given", async () => {
    const app = new Hono();
    mountSetup(app, { environment: "production" }, noopLog);
    const res = await app.request("/setup-api/status");
    expect(await res.json()).toEqual({
      provisioned: false,
      environment: "production",
      needs: ["venue"],
    });
  });

  it("serves a setup placeholder page for any other path", async () => {
    const app = new Hono();
    mountSetup(app, { environment: "preproduction" }, noopLog);
    const res = await app.request("/");
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toContain("text/html");
    expect(res.headers.get("cache-control")).toBe("no-cache");
    const html = await res.text();
    expect(html).toMatch(/set ?up/i);
    expect(html).toMatch(/<main>\s*<header class="box-page-header">.*aria-label="Waitron"/);
  });

  it("serves the placeholder for a deep unmatched path too, not only the root", async () => {
    const app = new Hono();
    mountSetup(app, { environment: "preproduction" }, noopLog);
    const res = await app.request("/anything/else");
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toContain("text/html");
    expect(await res.text()).toMatch(/set ?up/i);
  });

  it.each([
    ["GET", "/management-api/session/me"],
    ["POST", "/management-api/session"],
    ["DELETE", "/management-api/session"],
    ["GET", "/management-api/events"],
    ["GET", "/api/backup/status"],
    ["GET", "/api/content-languages"],
  ])("answers %s %s with 404 node.reset, not the placeholder page", async (method, path) => {
    const app = new Hono();
    mountSetup(app, { environment: "preproduction" }, noopLog);
    const res = await app.request(path, { method, headers: { Accept: "text/html" } });
    expect(res.status).toBe(404);
    expect(res.headers.get("content-type")).toContain("application/json");
    expect(await res.json()).toEqual({ error: { code: "node.reset", params: {} } });
  });

  it("logs the node.reset refusals that open tills and pages keep polling for at debug, never warn", async () => {
    const { log, lines } = capturingLog();
    const app = new Hono();
    mountSetup(app, { environment: "preproduction" }, log);
    for (const path of ["/api/node", "/api/node", "/management-api/session/me"]) {
      expect((await app.request(path)).status).toBe(404);
    }
    expect(lines.filter((line) => line.level === "warn" || line.level === "error")).toEqual([]);
    expect(lines.filter((line) => line.event === "node.reset")).toEqual([
      { level: "debug", event: "node.reset", fields: {} },
      { level: "debug", event: "node.reset", fields: {} },
      { level: "debug", event: "node.reset", fields: {} },
    ]);
    expect(lines.filter((line) => line.event === "setup.mode_active")).toEqual([
      { level: "info", event: "setup.mode_active", fields: { environment: "preproduction" } },
    ]);
  });

  it("does not shadow a route registered before it (e.g. /health)", async () => {
    const app = new Hono();
    app.get("/health", (c) => c.json({ ok: true }));
    mountSetup(app, { environment: "preproduction" }, noopLog);
    expect((await app.request("/health")).status).toBe(200);
    expect(await (await app.request("/health")).json()).toEqual({ ok: true });
  });

  it("logs one setup-mode signal, carrying the environment, when mounted", () => {
    const { log, lines } = capturingLog();
    mountSetup(new Hono(), { environment: "preproduction" }, log);
    const signal = lines.filter((l) => l.event === "setup.mode_active");
    expect(signal).toHaveLength(1);
    expect(signal[0]).toMatchObject({
      level: "info",
      fields: { environment: "preproduction" },
    });
  });
});

const NODE_ID = "44444444-4444-4444-4444-444444444444";
const SERIES_ID_0 = "66666666-6666-6666-6666-666666666666";
const SERIES_ID_1 = "77777777-7777-7777-7777-777777777777";

function makeVenueResult(): VenueResult {
  return {
    nodeId: NODE_ID,
    seriesIds: [SERIES_ID_0, SERIES_ID_1],
    seeded: [
      {
        module: "fiscal-verifactu",
        report: "SIF 55555555-5555-5555-5555-555555555555 (installation 1)",
      },
    ],
  };
}

/** A well-formed provision body with PLAINTEXT admin secrets (the shape the wizard POSTs). */
function demoBody(): Record<string, unknown> {
  return {
    mode: "demo",
    venue: {
      country: "ES",
      taxId: "50000000R",
      legalName: "Waitron Dev SL",
      taxpayerDomicile: "Calle Fiscal 8, 28013 Madrid",
      name: "Main dining room",
      fiscalTerritory: "ES-common",
      invoiceLocales: ["es-ES"],
      operationDescription: "Retail counter sales",
      addressLine1: "Calle Mayor 1",
      addressLine2: null,
      postalCode: "28013",
      city: "Madrid",
      province: "Madrid",
      timeZone: "Europe/Madrid",
      dayCutover: "05:00",
      seriesCode: "A",
      fullSeriesCode: "FF",
      correctiveSeriesCode: "R",
      admin: {
        displayName: "Administrator",
        firstNames: "Anna Mary",
        lastNames: "Smith Green",
        pin: "1357",
        password: "correct-horse-battery",
        email: "admin@waitron.dev",
      },
    },
  };
}

const BARCELONA = { postalCode: "08001", city: "Barcelona", province: "Barcelona" };

function liveBody(): Record<string, unknown> {
  return {
    ...demoBody(),
    mode: "live",
    email: {
      server: "smtp.example.test",
      port: 587,
      encryption: "starttls",
      from: "venue@example.test",
    },
  };
}

function prepareBody(): Record<string, unknown> {
  return { ...liveBody(), mode: "prepare" };
}

// A well-formed AEAT-cert wire blob (the shape the wizard POSTs as `aeatCert`). A plain object, not
// a regime type: the host sees the secret only as opaque `unknown`, validated through the seat.
const CERTIFICATE = makeAuthority().issue({
  passphrase: "cert-secret",
  organizationIdentifier: "VATES-50000000R",
});
const SEAL_CERTIFICATE = makeAuthority().issue({
  passphrase: "cert-secret",
  organizationIdentifier: "VATES-50000000R",
  policies: ["0.4.0.194112.1.1"],
});
const CERT = {
  pfxBase64: CERTIFICATE.pfx.toString("base64"),
  passphrase: CERTIFICATE.passphrase,
} as const;

it.each([true, false, undefined, null])("saves Prepare reporting %s", async (choice) => {
  const initialiseErrorReports = vi.fn(async () => {});
  const { deps, provision } = makeDeps({ devMode: true, initialiseErrorReports });
  const app = new Hono();
  mountSetup(app, deps, noopLog);
  const response = await postProvision(app, { ...prepareBody(), errorReportsEnabled: choice });
  if (choice === null) {
    expect(response.status).toBe(400);
    expect(await response.json()).toEqual({
      error: { code: "setup.request_invalid", params: { field: "errorReportsEnabled" } },
    });
    expect(provision).not.toHaveBeenCalled();
  } else {
    expect(response.status).toBe(200);
  }
  expect(initialiseErrorReports.mock.calls).toEqual(
    choice === null ? [] : [["preproduction", choice ?? true]],
  );
});

it("refuses an unusable certificate before calling any legacy provision step", async () => {
  const { deps, calls } = makeDeps();
  const app = new Hono();
  mountSetup(app, deps, noopLog);
  const response = await postProvision(app, {
    ...liveBody(),
    aeatCert: { ...CERT, passphrase: "SYNTHETIC-wrong" },
  });
  expect({ status: response.status, body: await response.json() }).toEqual({
    status: 422,
    body: {
      error: {
        code: "setup.certificate_refused",
        params: { field: "passphrase", reason: "passphrase_wrong" },
      },
    },
  });
  expect(calls).toEqual([]);
});

it("refuses another taxpayer's certificate before calling any legacy provision step", async () => {
  const { deps, calls } = makeDeps();
  const app = new Hono();
  mountSetup(app, deps, noopLog);
  const other = makeAuthority().issue({ organizationIdentifier: "VATES-B12345674" });
  const response = await postProvision(app, {
    ...liveBody(),
    aeatCert: { ...CERT, pfxBase64: other.pfx.toString("base64"), passphrase: other.passphrase },
  });
  expect({ status: response.status, body: await response.json() }).toEqual({
    status: 422,
    body: {
      error: {
        code: "setup.certificate_refused",
        params: {
          field: "pfxBase64",
          reason: "other_taxpayer",
          certificateTaxId: "B12345674",
          taxId: "50000000R",
        },
      },
    },
  });
  expect(calls).toEqual([]);
});

/** A full set of provision deps, each a spy that records its invocation ORDER into `calls`. The
 * default `provision` also captures every request it saw into `provisionRequests`. */
function makeDeps(overrides: Partial<SetupDeps> = {}): {
  deps: SetupDeps;
  calls: string[];
  provisionRequests: ProvisionRequest[];
  provision: ReturnType<typeof vi.fn>;
  seedDemo: ReturnType<typeof vi.fn>;
  establishIdentity: ReturnType<typeof vi.fn>;
  seedMembership: ReturnType<typeof vi.fn>;
  persistTrading: ReturnType<typeof vi.fn>;
  requestRestart: ReturnType<typeof vi.fn>;
} {
  const calls: string[] = [];
  masterKeySaves.into = calls;
  const provisionRequests: ProvisionRequest[] = [];
  const provision = vi.fn(async (req: ProvisionRequest) => {
    provisionRequests.push(req);
    calls.push("provision");
    return makeVenueResult();
  });
  const recoverProvision = vi.fn(async () => makeVenueResult());
  const seedDemo = vi.fn(async () => {
    calls.push("seedDemo");
  });
  const establishIdentity = vi.fn(async () => {
    calls.push("establishIdentity");
  });
  const seedMembership = vi.fn(async () => {
    calls.push("seedMembership");
  });
  const persistTrading = vi.fn(async () => {
    calls.push("persistTrading");
  });
  const requestRestart = vi.fn(() => {
    calls.push("requestRestart");
  });
  const runFiscalTest = vi.fn().mockResolvedValue({ status: "accepted" });
  const assertFiscalReady = vi.fn().mockResolvedValue(undefined);
  const db = {
    select: () => ({ from: () => ({ orderBy: () => ({ limit: async () => [] }) }) }),
    withWriteLock: async () => {
      calls.push("sealCredential");
    },
  } as unknown as Database;
  const ring = {} as unknown as KeyRing;
  const deps: SetupDeps = {
    environment: "preproduction",
    provision,
    recoverProvision,
    seedDemo,
    establishIdentity,
    seedMembership,
    db,
    node: STUB_NODE,
    ring,
    persistTrading,
    requestRestart,
    runFiscalTest,
    assertFiscalReady,
    stateDir: SETUP_STATE_DIR,
    ...overrides,
  };
  return {
    deps,
    calls,
    provisionRequests,
    provision,
    seedDemo,
    establishIdentity,
    seedMembership,
    persistTrading,
    requestRestart,
  };
}

async function postProvision(
  app: Hono,
  body: unknown,
  headers: Record<string, string> = {},
  env?: Record<string, unknown>,
): Promise<Response> {
  const socket = new TLSSocket(new Socket());
  try {
    return await app.request(
      "https://box.test/setup-api/provision",
      {
        method: "POST",
        headers: { "content-type": "application/json", ...headers },
        body: typeof body === "string" ? body : JSON.stringify(body),
      },
      { incoming: { socket }, ...env },
    );
  } finally {
    socket.destroy();
  }
}

/** Yield one macrotask, so a `setTimeout(…, 0)`-scheduled restart has fired. */
const tick = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 0));

/** Narrowing helper for mutating a decoded body's nested objects in the validation tests. */
const asRec = (v: unknown): Record<string, unknown> => v as Record<string, unknown>;

describe("POST /setup-api/provision — orchestration, onboarding intent, cert gate, latch", () => {
  it.each([true, false])(
    "checks the Demo binding and saves the administrator with Cloud selected: %s",
    async (selected) => {
      const app = new Hono();
      const tab = randomUUID();
      const session = randomBytes(32).toString("base64url");
      const publishSetupSignIn = vi.fn(async () => undefined);
      const initialiseErrorReports = vi.fn(async () => {});
      const { deps, provisionRequests } = makeDeps({ initialiseErrorReports });
      const body = demoBody();
      const venue = asRec(body.venue);
      const admin = asRec(venue.admin);
      const readSetupAdmin = vi.fn(async () => ({
        displayName: "Administrator",
        firstNames: null,
        lastNames: null,
        email: "admin@waitron.dev",
        passwordHash: "saved-password",
        pinHash: "saved-pin",
      }));
      mountSetup(
        app,
        {
          ...deps,
          cloudSignIn: {
            origin: "https://box.test",
            demo: true,
            connection: {
              setupSignInAvailable: async () => true,
              setupAddressLookup: async () => ({ available: false }),
              setupStaffEmailStatus: async () => ({ status: "unavailable" }),
              startSignIn: async () => ({}),
              returnSignIn: async () => {},
              readSetupAdmin,
              clearSetupAdmin: async () => {},
              publishSetupSignIn,
            },
          },
        },
        noopLog,
      );
      const request = {
        ...body,
        ...(selected && { demoCloudSignIn: true }),
        venue: { ...venue, admin: selected ? admin : { ...admin, pin: "", password: "" } },
      };
      const headers = { origin: "https://box.test", "x-waitron-setup-cloud-tab": tab };
      expect((await postProvision(app, request, headers)).status).toBe(409);
      expect(
        (
          await postProvision(app, request, {
            ...headers,
            cookie: `__Host-waitron-setup-cloud=${session}`,
          })
        ).status,
      ).toBe(200);
      expect(initialiseErrorReports).toHaveBeenCalledWith("preproduction", false);
      const binding = { kind: "setup", setupIntent: "demo", tab, session };
      expect(readSetupAdmin).toHaveBeenCalledExactlyOnceWith(
        binding,
        false,
        ...(selected ? [true] : []),
      );
      const saved = provisionRequests[0]!.venue.admin;
      if (selected) {
        expect(await verifyPassword("correct-horse-battery", saved.passwordHash)).toBe(true);
        expect(await verifyPin("1357", saved.pinHash)).toBe(true);
        expect(publishSetupSignIn).toHaveBeenCalledExactlyOnceWith(binding, NODE_ID);
      } else {
        expect(saved).toMatchObject({ passwordHash: "saved-password", pinHash: "saved-pin" });
        expect(publishSetupSignIn).not.toHaveBeenCalled();
      }
    },
  );

  it("checks and hashes the Prepare administrator before Cloud and saves it after cancellation", async () => {
    const f = await cloudFixture(undefined, "test", async (values, saved, _req, res) => {
      const text = JSON.stringify(saved);
      expect(text).not.toContain("correct-horse-battery");
      expect(text).not.toContain('"1357"');
      answerCloudStart(values, res);
    });
    const socket = new TLSSocket(new Socket());
    try {
      const statePath = join(f.stateDir, "cloud/connection.json");
      const { privateKey, publicKey } = generateKeyPairSync("ed25519");
      mkdirSync(join(f.stateDir, "cloud"), { mode: 0o700 });
      writeFileSync(
        statePath,
        JSON.stringify({
          version: 4,
          origin: f.options.origin,
          privateKey: privateKey.export({ format: "der", type: "pkcs8" }).toString("base64url"),
          publicKey: publicKey.export({ format: "der", type: "spki" }).toString("base64url"),
        }),
        { mode: 0o600 },
      );
      const connection = createCloudConnection({
        ...f.options,
        signIn: {
          callback: "https://box.test/cloud/pairing/callback",
          setup: true,
          readProfile: async () => {
            throw new Error("no venue yet");
          },
        },
      });
      const deps = makeDeps({ operations: createSetupOperationStore(f.stateDir) });
      const cloudSignIn = { origin: "https://box.test", connection };
      const app = new Hono();
      mountSetup(app, { ...deps.deps, cloudSignIn }, noopLog);
      const tab = randomUUID();
      const origin = { origin: "https://box.test" };
      const post = (action: string, body: unknown, headers: Record<string, string> = origin) =>
        app.request(
          `https://box.test/setup-api/cloud/sign-in/${action}`,
          {
            method: "POST",
            headers: { "content-type": "application/json", ...headers },
            body: JSON.stringify(body),
          },
          { incoming: { socket } },
        );
      const venue = asRec(prepareBody().venue);
      const admin = asRec(venue.admin);
      const expired = await post("start", { tab, prepare: true });
      expect(await expired.json()).toMatchObject({ error: { code: "cloud.request_unavailable" } });
      const incomplete = await post("start", {
        tab,
        prepare: true,
        admin: { ...admin, email: "" },
      });
      expect(await incomplete.json()).toMatchObject({
        error: { code: "setup.request_invalid", params: { field: "admin.email" } },
      });
      const short = await post("start", {
        tab,
        prepare: true,
        admin: { ...admin, password: "short" },
      });
      expect(await short.json()).toMatchObject({
        error: { code: "setup.request_invalid", params: { field: "admin.password" } },
      });
      expect(
        (
          await post("start", {
            tab,
            prepare: true,
            admin: { ...admin, password: "x".repeat(32_768) },
          })
        ).status,
      ).toBe(400);
      expect(f.requests).toHaveLength(0);

      const start = await post("start", { tab, prepare: true, admin });
      expect(start.status).toBe(200);
      const cookie = start.headers.get("set-cookie")!.split(";")[0]!;
      const headers = { ...origin, cookie };
      const otherTab = randomUUID();
      const startedState = readFileSync(statePath, "utf8");
      const newTab = { tab: otherTab, prepare: true, admin };
      const otherPort = await post("start", newTab, {
        ...headers,
        origin: "https://box.test:8443",
      });
      expect(otherPort.status).toBe(403);
      expect(await otherPort.json()).toMatchObject({ error: { code: "setup.owner_required" } });
      const noAdmin = await post("start", { tab: otherTab, prepare: true }, headers);
      expect(await noAdmin.json()).toMatchObject({ error: { code: "cloud.request_unavailable" } });
      expect(readFileSync(statePath, "utf8")).toBe(startedState);
      expect(f.requests).toHaveLength(1);
      const other = await post("start", newTab, headers);
      expect(other.status).toBe(200);
      expect(JSON.parse(readFileSync(statePath, "utf8"))).toMatchObject({
        attempt: { tab: otherTab },
        setupAdmin: { tab: otherTab },
      });
      writeFileSync(statePath, startedState);
      const otherDevice = await post("start", newTab);
      expect(otherDevice.status).toBe(200);
      const { publicKey: startedKey } = JSON.parse(startedState);
      expect(JSON.parse(readFileSync(statePath, "utf8"))).toMatchObject({
        publicKey: startedKey,
        attempt: { tab: otherTab },
        setupAdmin: { tab: otherTab },
      });
      writeFileSync(statePath, startedState);
      const url = new URL((await start.json()).authorizationUrl);
      const cancel = await post(
        "return",
        {
          tab,
          requestId: url.searchParams.get("request_id"),
          state: url.searchParams.get("state"),
          error: "access_denied",
        },
        headers,
      );
      expect(await cancel.json()).toMatchObject({ error: { code: "cloud.request_unavailable" } });
      const unbound = await post("start", { tab: otherTab, prepare: true }, headers);
      expect(await unbound.json()).toMatchObject({ error: { code: "cloud.request_unavailable" } });
      expect(f.requests).toHaveLength(3);

      const body = {
        ...prepareBody(),
        venue: { ...venue, admin: { ...admin, password: "", pin: "" } },
      };
      const provisionHeaders = { ...headers, "x-waitron-setup-cloud-tab": tab };
      const noCookie = await postProvision(app, body, {
        ...origin,
        "x-waitron-setup-cloud-tab": tab,
      });
      expect(await noCookie.json()).toMatchObject({ error: { code: "cloud.request_unavailable" } });
      const wrongTabHeaders = { ...headers, "x-waitron-setup-cloud-tab": otherTab };
      const otherSave = await postProvision(app, body, wrongTabHeaders);
      expect(await otherSave.json()).toMatchObject({
        error: { code: "cloud.request_unavailable" },
      });
      const beforeExpiry = readFileSync(statePath, "utf8");
      const manual = new Hono();
      mountSetup(manual, { ...makeDeps().deps, cloudSignIn }, noopLog);
      expect((await postProvision(manual, prepareBody())).status).toBe(200);
      expect(JSON.parse(readFileSync(statePath, "utf8"))).not.toHaveProperty("setupAdmin");
      writeFileSync(statePath, beforeExpiry);
      const expiredDraft = JSON.parse(beforeExpiry);
      expiredDraft.setupAdmin.expiresAt = Date.now() - 1;
      writeFileSync(statePath, JSON.stringify(expiredDraft));
      const refused = await postProvision(app, body, provisionHeaders);
      expect(await refused.json()).toMatchObject({ error: { code: "cloud.request_unavailable" } });
      expect(JSON.parse(readFileSync(statePath, "utf8"))).not.toHaveProperty("setupAdmin");
      writeFileSync(statePath, beforeExpiry);
      const pressFromOtherDevice = async () => {
        const pressed = await post("start", newTab);
        expect(await pressed.json()).toMatchObject({
          error: { code: "setup.already_provisioning" },
        });
        expect(readFileSync(statePath, "utf8")).toBe(beforeExpiry);
      };
      const pressedWhileSaving = vi.fn(pressFromOtherDevice);
      deps.persistTrading.mockImplementationOnce(async () => {
        await pressedWhileSaving();
        throw new Error("box stopped during publication");
      });
      expect((await postProvision(app, body, provisionHeaders)).status).toBe(500);
      await expect(pressedWhileSaving.mock.results[0]?.value).resolves.toBeUndefined();
      await pressFromOtherDevice();
      const unfinished = JSON.parse(readFileSync(statePath, "utf8"));
      unfinished.setupAdmin.expiresAt = Date.now() - 1;
      writeFileSync(statePath, JSON.stringify(unfinished));

      const resumed = new Hono();
      const resume = makeDeps({ operations: createSetupOperationStore(f.stateDir) });
      let restartingWhileHoldingAdmin = false;
      mountSetup(
        resumed,
        {
          ...resume.deps,
          cloudSignIn: {
            ...cloudSignIn,
            connection: {
              ...connection,
              clearSetupAdmin: async () => {
                await tick();
                restartingWhileHoldingAdmin = resume.requestRestart.mock.calls.length > 0;
                await connection.clearSetupAdmin();
              },
            },
          },
        },
        noopLog,
      );
      const provision = await postProvision(resumed, body, provisionHeaders);
      expect(await provision.json()).toMatchObject({ provisioned: true });
      expect(resume.provision).not.toHaveBeenCalled();
      await tick();
      expect(resume.requestRestart).toHaveBeenCalledOnce();
      expect(restartingWhileHoldingAdmin).toBe(false);
      const administrator = deps.provisionRequests[0]!.venue.admin;
      expect(await verifyPassword("correct-horse-battery", administrator.passwordHash)).toBe(true);
      expect(await verifyPin("1357", administrator.pinHash)).toBe(true);
      expect(readFileSync(statePath, "utf8")).not.toContain(administrator.passwordHash);

      const restarted = new Hono();
      const next = makeDeps({ operations: createSetupOperationStore(f.stateDir) });
      mountSetup(restarted, { ...next.deps, cloudSignIn }, noopLog);
      expect((await postProvision(restarted, body, wrongTabHeaders)).status).toBe(409);
      const replay = await postProvision(restarted, body, provisionHeaders);
      expect(await replay.json()).toMatchObject({ provisioned: true });
      expect(next.provision).not.toHaveBeenCalled();
    } finally {
      socket.destroy();
      await f.close();
    }
  });

  it.each([
    ["signed in", true],
    ["came back from Cloud with an error after the box had the account, then Skip", false],
  ])(
    "connects a Prepare box to the Cloud account only for a person who %s",
    async (_name, signedIn) => {
      const f = await cloudFixture(undefined, "test", async (values, _saved, _req, res) => {
        const [, , action, requestId] = values;
        if (action === "start") return answerCloudStart(values, res);
        res.end(
          JSON.stringify({
            requestId,
            expiresAt: new Date(Date.now() + 600_000).toISOString(),
            state: action === "complete" ? "complete" : "account_bound",
            ...(action === "complete" && {
              registration: {
                venueId: f.venueId,
                installationId: f.installationId,
                organisationId: f.organisationId,
                legalBusinessId: f.legalBusinessId,
              },
            }),
          }),
        );
      });
      const socket = new TLSSocket(new Socket());
      try {
        await f.options.forgetVenueId();
        const signIn = {
          callback: "https://box.test/cloud/pairing/callback",
          readProfile: async () =>
            ["ES", "Bar Pepe", ["First", "", "28001", "Madrid", "Madrid"], "B1", "Pepe SL"] as [
              string,
              string,
              [string, string, string, string, string],
              string,
              string,
            ],
        };
        const connection = createCloudConnection({
          ...f.options,
          signIn: { ...signIn, setup: true },
        });
        const app = new Hono();
        const { deps, provisionRequests } = makeDeps();
        mountSetup(
          app,
          { ...deps, cloudSignIn: { origin: "https://box.test", connection } },
          noopLog,
        );
        const tab = randomUUID();
        const headers = {
          origin: "https://box.test",
          cookie: `__Host-waitron-setup-cloud=${randomBytes(32).toString("base64url")}`,
        };
        const post = (action: string, body: object) =>
          app.request(
            `https://box.test/setup-api/cloud/sign-in/${action}`,
            {
              method: "POST",
              headers: { "content-type": "application/json", ...headers },
              body: JSON.stringify({ tab, ...body }),
            },
            { incoming: { socket } },
          );
        const venue = asRec(prepareBody().venue);
        const admin = asRec(venue.admin);
        const heldAdmin = { ...admin, password: "", pin: "" };
        const start = await post("start", { prepare: true, admin });
        const query = new URL((await start.json()).authorizationUrl).searchParams;
        const returned = await post("return", {
          requestId: query.get("request_id"),
          state: query.get("state"),
          code: randomBytes(32).toString("base64url"),
        });
        expect(returned.status).toBe(204);
        const saved = await postProvision(
          app,
          {
            ...prepareBody(),
            ...(signedIn && { prepareCloudSignIn: true }),
            venue: { ...venue, admin: heldAdmin },
          },
          { ...headers, "x-waitron-setup-cloud-tab": tab },
        );
        expect(saved.status).toBe(200);
        expect(
          await verifyPassword(
            "correct-horse-battery",
            provisionRequests[0]!.venue.admin.passwordHash,
          ),
        ).toBe(true);
        await createCloudConnection({
          ...f.options,
          signIn: { ...signIn, setup: false, prepare: true, currentNodeId: () => NODE_ID },
        }).refresh();
        expect(f.requests.some(([, , action]) => action === "complete")).toBe(signedIn);
        await tick();
      } finally {
        socket.destroy();
        await f.close();
      }
    },
  );

  it("saves the disk root for the master key shown after installed setup", async () => {
    const app = new Hono();
    const slots: boolean[] = [];
    const { deps } = makeDeps({
      installationOrigin: "usb",
      writeDiskMasterKey: async (_box, _key, retire) => {
        slots.push(retire);
      },
    });
    mountSetup(app, deps, noopLog);
    const answer = await postProvision(app, prepareBody());
    expect(answer.status).toBe(200);
    const bytes = decodeMasterKeyCode((await answer.json()).masterKey);
    const folder = join(deps.stateDir!, "disk-root");
    const file = join(folder, masterKeyId(sealingPublicKey(bytes)).toString("hex"));
    expect(await readFile(file)).toEqual(diskRoot(bytes));
    expect((await stat(folder)).mode & 0o777).toBe(0o700);
    expect((await stat(file)).mode & 0o777).toBe(0o600);
    expect(slots).toEqual([false, true]);
  });

  it("keeps the setup key private when the installed disk refuses enrolment", async () => {
    const app = new Hono();
    let decodedKey: Uint8Array | undefined;
    const { deps, calls, requestRestart } = makeDeps({
      installationOrigin: "usb",
      writeDiskMasterKey: async (_boxId, key) => {
        expect(key.some((byte) => byte !== 0)).toBe(true);
        decodedKey = key;
        throw new AppError("box_host.failed", { reason: "host_failed" });
      },
    });
    mountSetup(app, deps, noopLog);
    const answer = await postProvision(app, prepareBody());
    expect(answer.status).toBe(502);
    expect(await answer.json()).toEqual({
      error: { code: "box_host.failed", params: { reason: "host_failed" } },
    });
    expect(calls).not.toContain("saveMasterKey");
    expect(calls).not.toContain("persistTrading");
    expect(requestRestart).not.toHaveBeenCalled();
    expect(decodedKey?.every((byte) => byte === 0)).toBe(true);
  });

  it("refuses a blank Prepare password beside its field without a Cloud binding", async () => {
    const app = new Hono();
    mountSetup(app, makeDeps().deps, noopLog);
    const body = prepareBody();
    asRec(asRec(body.venue).admin).password = "";
    const refusal = await postProvision(app, body);
    expect(refusal.status).toBe(400);
    expect(await refusal.json()).toEqual({
      error: { code: "setup.request_invalid", params: { field: "admin.password" } },
    });
  });

  it("runs an explicit fiscal test and refuses activation when its bound evidence is absent", async () => {
    const fiscalTest = new Hono();
    const runFiscalTest = vi.fn().mockResolvedValue({ status: "accepted" });
    mountSetup(fiscalTest, makeDeps({ runFiscalTest }).deps, noopLog);
    const body = { ...liveBody(), aeatCert: CERT };
    const tested = await fiscalTest.request("/setup-api/fiscal-test", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
    });
    expect(tested.status).toBe(200);
    expect(await tested.json()).toEqual({ status: "accepted" });
    expect(runFiscalTest).toHaveBeenCalledOnce();

    const provision = new Hono();
    const assertFiscalReady = vi.fn(async () => {
      throw new AppError("setup.fiscal_test_required", { module: "verifactu" });
    });
    const deps = makeDeps({ assertFiscalReady });
    mountSetup(provision, deps.deps, noopLog);
    const refused = await postProvision(provision, body);
    expect(refused.status).toBe(409);
    expect(await refused.json()).toEqual({
      error: { code: "setup.fiscal_test_required", params: { module: "verifactu" } },
    });
    expect(deps.provision).not.toHaveBeenCalled();
  });

  it("reports completed persistent progress and replays it after a process restart", async () => {
    const dir = mkdtempSync(join(tmpdir(), "waitron-setup-api-operation-"));
    try {
      const operations = createSetupOperationStore(dir);
      const first = new Hono();
      mountSetup(first, makeDeps({ operations }).deps, noopLog);
      expect((await postProvision(first, demoBody())).status).toBe(200);

      const status = await (await first.request("/setup-api/status")).json();
      expect(status.operation).toMatchObject({ kind: "provision", phase: "complete" });
      expect(status.operation).not.toHaveProperty("requestHash");
      expect(status.operation).not.toHaveProperty("data");

      const restarted = new Hono();
      const next = makeDeps({ operations: createSetupOperationStore(dir) });
      mountSetup(restarted, next.deps, noopLog);
      const replay = await postProvision(restarted, demoBody());
      expect(replay.status).toBe(200);
      expect(await replay.json()).toMatchObject({ provisioned: true });
      expect(next.provision).not.toHaveBeenCalled();
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("keeps setup status healthy when persisted operation state needs operator recovery", async () => {
    const dir = mkdtempSync(join(tmpdir(), "waitron-setup-api-corrupt-operation-"));
    try {
      mkdirSync(join(dir, "flows/setup"), { recursive: true });
      writeFileSync(join(dir, "flows/setup/operation.json"), "not-json");
      const app = new Hono();
      mountSetup(
        app,
        { environment: "preproduction", operations: createSetupOperationStore(dir) },
        noopLog,
      );

      const response = await app.request("/setup-api/status");
      expect(response.status).toBe(200);
      expect(await response.json()).toMatchObject({ operationBlocked: true });
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("recovers a venue committed before operation progress reached disk", async () => {
    const dir = mkdtempSync(join(tmpdir(), "waitron-setup-api-recovery-"));
    const body = demoBody();
    const requestHash = createHash("sha256").update(JSON.stringify(body)).digest("hex");
    try {
      const operations = createSetupOperationStore(dir);
      await expect(
        operations.run("provision", requestHash, async () => {
          throw new Error("process stopped after the database commit");
        }),
      ).rejects.toThrow("process stopped");

      const recoverProvision = vi.fn(async () => makeVenueResult());
      const provision = vi.fn(async () => {
        throw new AppError("setup.already_provisioned", {});
      });
      const app = new Hono();
      const deps = makeDeps({ operations, provision, recoverProvision });
      mountSetup(app, deps.deps, noopLog);

      expect((await postProvision(app, body)).status).toBe(200);
      expect(provision).toHaveBeenCalledOnce();
      expect(recoverProvision).toHaveBeenCalledOnce();
      expect(deps.establishIdentity).toHaveBeenCalledWith(NODE_ID);
      expect((await operations.read())?.phase).toBe("complete");
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("does not repeat committed demo setup steps after a later publishing failure", async () => {
    const dir = mkdtempSync(join(tmpdir(), "waitron-setup-api-step-resume-"));
    try {
      const firstPersist = vi
        .fn<NonNullable<SetupDeps["persistTrading"]>>()
        .mockRejectedValueOnce(new Error("disk unavailable"));
      const first = makeDeps({
        operations: createSetupOperationStore(dir),
        persistTrading: firstPersist,
      });
      const firstApp = new Hono();
      mountSetup(firstApp, first.deps, noopLog);

      expect((await postProvision(firstApp, demoBody())).status).toBe(500);
      expect(first.seedDemo).toHaveBeenCalledOnce();
      expect(first.establishIdentity).toHaveBeenCalledOnce();
      expect(first.seedMembership).toHaveBeenCalledOnce();

      const resumed = makeDeps({
        operations: createSetupOperationStore(dir),
        persistTrading: vi.fn(async () => {}),
      });
      const resumedApp = new Hono();
      mountSetup(resumedApp, resumed.deps, noopLog);

      expect((await postProvision(resumedApp, demoBody())).status).toBe(200);
      expect(resumed.provision).not.toHaveBeenCalled();
      expect(resumed.seedDemo).not.toHaveBeenCalled();
      expect(resumed.establishIdentity).not.toHaveBeenCalled();
      expect(resumed.seedMembership).not.toHaveBeenCalled();
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("answers this box's own address, as its chart row names it, when the box knows its origin", async () => {
    const app = new Hono();
    const { deps } = makeDeps({ advertisedOrigin: "https://waitron.local" });
    mountSetup(app, deps, noopLog);

    const res = await postProvision(app, demoBody());

    expect(res.status).toBe(200);
    const contactUrl = ownContactUrl("https://waitron.local", NODE_ID);
    expect(contactUrl).toBe(`https://box-${NODE_ID.slice(0, 4).toLowerCase()}.waitron.local`);
    expect(await res.json()).toEqual({
      provisioned: true,
      restarting: true,
      contactUrl,
      masterKey: expect.any(String),
      masterKeyName: expect.any(String),
      recoveryPackPdf: "PDF",
    });
    await tick();
  });

  it.each(["http://localhost:5191", "https://127.0.0.1:8443", "https://[::1]"])(
    "answers no address for the label when the box's origin is loopback (%s), which would open the scanning device itself",
    async (advertisedOrigin) => {
      const app = new Hono();
      const { deps } = makeDeps({ advertisedOrigin });
      mountSetup(app, deps, noopLog);

      const res = await postProvision(app, demoBody());

      expect(res.status).toBe(200);
      expect(await res.json()).toEqual({
        provisioned: true,
        restarting: true,
        masterKey: expect.any(String),
        masterKeyName: expect.any(String),
        recoveryPackPdf: "PDF",
      });
      await tick();
    },
  );

  it("provisions and seeds a demo venue: 200, orchestrates in order, defers restart, seals no cert", async () => {
    const app = new Hono();
    const {
      deps,
      calls,
      provisionRequests,
      establishIdentity,
      seedMembership,
      requestRestart,
      persistTrading,
    } = makeDeps();
    mountSetup(app, deps, noopLog);

    const res = await postProvision(app, demoBody());

    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({
      provisioned: true,
      restarting: true,
      masterKey: expect.any(String),
      masterKeyName: expect.any(String),
      recoveryPackPdf: "PDF",
    });

    // The restart is scheduled on the NEXT tick, so it has NOT fired by the time the 200 is returned.
    expect(requestRestart).not.toHaveBeenCalled();
    expect(calls).toEqual([
      "provision",
      "seedDemo",
      "establishIdentity",
      "seedMembership",
      "drawRecoveryPack",
      "persistTrading",
      "saveMasterKey",
    ]);
    await tick();
    expect(calls).toEqual([
      "provision",
      "seedDemo",
      "establishIdentity",
      "seedMembership",
      "drawRecoveryPack",
      "persistTrading",
      "saveMasterKey",
      "requestRestart",
    ]);

    expect(establishIdentity).toHaveBeenCalledWith(NODE_ID);
    expect(seedMembership).toHaveBeenCalledWith(NODE_ID);

    // Demo → no AEAT cert seal (the seal is never reached), and the fiscal environment is preproduction.
    expect(calls).not.toContain("sealCredential");
    const req = provisionRequests[0];
    expect(req.environment).toBe("preproduction");

    // Plaintext admin secrets were HASHED at the boundary and never reached provision.
    expect(req.venue.admin).not.toHaveProperty("pin");
    expect(req.venue.admin).not.toHaveProperty("password");
    expect(await verifyPin("1357", req.venue.admin.pinHash)).toBe(true);
    expect(await verifyPassword("correct-horse-battery", req.venue.admin.passwordHash)).toBe(true);

    expect(persistTrading.mock.calls[0][0]).not.toHaveProperty("seriesId");
    expect(persistTrading.mock.calls[0][0]).toEqual({
      nodeId: NODE_ID,
      environment: "preproduction",
      onboardingIntent: "demo",
    });
  });

  it.each([
    {
      name: "Prepare even when the Cloud marker fails",
      body: { ...prepareBody(), prepareCloudSignIn: true },
      devMode: false,
      fileWithCloud: true,
    },
    {
      name: "production Live without a Cloud marker",
      body: { ...liveBody(), aeatCert: CERT },
      devMode: false,
      fileWithCloud: false,
    },
    {
      name: "an imported configuration without a Cloud marker",
      body: { ...liveBody(), configurationImport: true },
      devMode: true,
      fileWithCloud: false,
    },
  ])("saves $name", async ({ body, devMode, fileWithCloud }) => {
    const app = new Hono();
    const { deps, calls } = makeDeps({ devMode });
    const tab = randomUUID();
    const session = randomBytes(32).toString("base64url");
    const publishSetupSignIn = vi.fn(async () => {
      expect(calls.at(-1)).toBe("persistTrading");
      throw new Error("Cloud state could not be written");
    });
    mountSetup(
      app,
      {
        ...deps,
        cloudSignIn: {
          origin: "https://box.test",
          connection: {
            setupAddressLookup: async () => ({ available: false }),
            setupStaffEmailStatus: async () => ({ status: "unavailable" }),
            readSetupAdmin: async () => {
              throw new Error("no held administrator");
            },
            clearSetupAdmin: async () => {},
            setupSignInAvailable: async () => true,
            startSignIn: async () => ({}),
            returnSignIn: async () => {},
            publishSetupSignIn,
          },
        },
      },
      noopLog,
    );
    const result = await postProvision(app, body, {
      origin: "https://box.test",
      cookie: "__Host-waitron-setup-cloud=" + session,
      "x-waitron-setup-cloud-tab": tab,
    });
    expect(result.status).toBe(200);
    if (fileWithCloud)
      expect(publishSetupSignIn).toHaveBeenCalledExactlyOnceWith(
        { kind: "setup", tab, session },
        NODE_ID,
      );
    else expect(publishSetupSignIn).not.toHaveBeenCalled();
    await tick();
  });

  const cloudSetup = (
    deps: SetupDeps,
    publishSetupSignIn: NonNullable<SetupDeps["cloudSignIn"]>["connection"]["publishSetupSignIn"],
    status: () => "available" | "expired" = () => "available",
  ) => {
    const tab = randomUUID();
    const session = randomBytes(32).toString("base64url");
    const app = new Hono();
    mountSetup(
      app,
      {
        ...deps,
        cloudSignIn: {
          origin: "https://box.test",
          connection: {
            setupAddressLookup: async () => ({ available: false }),
            setupStaffEmailStatus: async () => ({ status: status() }),
            readSetupAdmin: async () => {
              throw new Error("no held administrator");
            },
            clearSetupAdmin: async () => {},
            setupSignInAvailable: async () => true,
            startSignIn: async () => ({}),
            returnSignIn: async () => {},
            publishSetupSignIn,
          },
        },
      },
      noopLog,
    );
    return {
      binding: { kind: "setup", tab, session },
      send: (body: object) =>
        postProvision(app, body, {
          origin: "https://box.test",
          cookie: "__Host-waitron-setup-cloud=" + session,
          "x-waitron-setup-cloud-tab": tab,
        }),
    };
  };

  it.each([
    ["answers that it sends", async () => true, true],
    ["answers that it does not send", async () => false, false],
    ["cannot be reached", () => Promise.reject(new Error("no answer")), false],
  ])(
    "leaves the mail server blank for a practice setup signed in to a Cloud that %s",
    async (_cloud, answer, cloudEmail) => {
      const { deps, persistTrading, calls } = makeDeps({ devMode: false });
      let doneBeforePublish: string | undefined;
      const publish = vi.fn(() => {
        doneBeforePublish = calls.at(-1);
        return answer();
      });
      const { binding, send } = cloudSetup(deps, publish);

      const result = await send({
        ...prepareBody(),
        email: undefined,
        prepareCloudSignIn: true,
      });

      expect(result.status).toBe(200);
      expect(await result.json()).toMatchObject({ provisioned: true, cloudEmail });
      expect(persistTrading).toHaveBeenCalledOnce();
      expect(calls).not.toContain("sealCredential");
      expect(publish).toHaveBeenCalledExactlyOnceWith(binding, NODE_ID, true);
      expect(doneBeforePublish).toBe("persistTrading");
      await tick();
    },
  );

  it.each([
    ["not signed in to Cloud", {}, "available"],
    ["whose Cloud sign-in has ended", { prepareCloudSignIn: true }, "expired"],
  ] as const)("asks a practice setup %s for a mail server", async (_state, body, status) => {
    const { deps, provisionRequests } = makeDeps({ devMode: false });
    const { send } = cloudSetup(
      deps,
      async () => true,
      () => status,
    );

    const result = await send({ ...prepareBody(), email: undefined, ...body });

    expect(result.status).toBe(400);
    expect(await result.json()).toEqual({
      error: { code: "setup.email_required", params: { field: "email" } },
    });
    expect(provisionRequests).toEqual([]);
  });

  it("provisions Live without mail and ignores an open practice Cloud sign-in", async () => {
    const { deps, provisionRequests } = makeDeps({ devMode: false });
    const publish = vi.fn(async () => true);
    const { send } = cloudSetup(deps, publish);

    const live = { ...liveBody(), aeatCert: CERT, email: undefined, prepareCloudSignIn: true };
    const result = await send(live);

    expect(result.status).toBe(200);
    expect(provisionRequests).toHaveLength(1);
    expect(publish).not.toHaveBeenCalled();
  });

  it("finishes a practice setup whose Cloud sign-in ended after the venue was written", async () => {
    const stateDir = mkdtempSync(join(tmpdir(), "waitron-setup-resume-"));
    try {
      const establishIdentity = vi.fn(async () => {});
      establishIdentity.mockRejectedValueOnce(new Error("interrupted"));
      const { deps, provision } = makeDeps({
        devMode: false,
        establishIdentity,
        operations: createSetupOperationStore(stateDir),
      });
      let status: "available" | "expired" = "available";
      const { send } = cloudSetup(
        deps,
        async () => undefined,
        () => status,
      );
      const body = { ...prepareBody(), email: undefined, prepareCloudSignIn: true };

      expect((await send(body)).status).toBe(500);
      status = "expired";
      const resumed = await send(body);

      expect(resumed.status).toBe(200);
      expect(await resumed.json()).toMatchObject({ provisioned: true, cloudEmail: false });
      expect(provision).toHaveBeenCalledOnce();
      await tick();
    } finally {
      rmSync(stateDir, { recursive: true, force: true });
    }
  });

  it("provisions Prepare in preproduction and persists the distinct preparation intent", async () => {
    const app = new Hono();
    const { deps, provisionRequests, persistTrading, calls } = makeDeps();
    mountSetup(app, deps, noopLog);

    const res = await postProvision(app, prepareBody());

    expect(res.status).toBe(200);
    await tick();
    expect(provisionRequests[0].environment).toBe("preproduction");
    expect(calls.filter((call) => call === "sealCredential")).toHaveLength(1);
    expect(calls).not.toContain("seedDemo");
    expect(persistTrading.mock.calls[0][0]).toMatchObject({
      environment: "preproduction",
      onboardingIntent: "prepare",
    });
  });

  it.each([
    ["Demo", demoBody, "demo"],
    ["Preparation", prepareBody, "prepare"],
    ["Live on a development box", liveBody, undefined],
  ])("passes on the practice mode chosen: %s", async (_name, body, practice) => {
    const app = new Hono();
    const { deps, provisionRequests } = makeDeps({ devMode: true });
    mountSetup(app, deps, noopLog);

    expect((await postProvision(app, body())).status).toBe(200);
    await tick();
    expect(provisionRequests[0].practice).toBe(practice);
  });

  it("normalizes the admin email and threads it into the provision request", async () => {
    const app = new Hono();
    const { deps, provisionRequests } = makeDeps();
    mountSetup(app, deps, noopLog);

    const body = demoBody();
    asRec(asRec(body.venue).admin).email = "Owner@X.com";
    const res = await postProvision(app, body);

    expect(res.status).toBe(200);
    await tick();
    // Normalized to lowercase/trimmed, and not hashed — the email is not a credential.
    expect(provisionRequests[0].venue.admin.email).toBe("owner@x.com");
  });

  it("threads the admin's real names through to the provision request", async () => {
    const app = new Hono();
    const { deps, provisionRequests } = makeDeps();
    mountSetup(app, deps, noopLog);

    const res = await postProvision(app, demoBody());

    expect(res.status).toBe(200);
    await tick();
    expect(provisionRequests[0].venue.admin).toMatchObject({
      firstNames: "Anna Mary",
      lastNames: "Smith Green",
    });
  });

  // The browser's language wins, and a language Waitron does not ship loses to the venue's own
  // locale.
  it("gives the admin the language their browser asked for", async () => {
    const app = new Hono();
    const { deps, provisionRequests } = makeDeps();
    mountSetup(app, deps, noopLog);

    const res = await postProvision(app, demoBody(), {
      "Accept-Language": "en-GB,en;q=0.9,es;q=0.8",
    });

    expect(res.status).toBe(200);
    await tick();
    expect(provisionRequests[0].venue.admin.locale).toBe("en-GB");
  });

  it("falls back to the venue's own language when the browser asks for one we do not ship", async () => {
    // A Madrid venue, so the answer `es-ES` differs from the `en-GB` floor.
    const app = new Hono();
    const { deps, provisionRequests } = makeDeps();
    mountSetup(app, deps, noopLog);

    const res = await postProvision(app, demoBody(), { "Accept-Language": "fr-FR,fr;q=0.9" });

    expect(res.status).toBe(200);
    await tick();
    expect(provisionRequests[0].venue.admin.locale).toBe("es-ES");
  });

  it("falls back to the venue's own language when the browser sends no preference", async () => {
    const app = new Hono();
    const { deps, provisionRequests } = makeDeps();
    mountSetup(app, deps, noopLog);

    const res = await postProvision(app, demoBody());

    expect(res.status).toBe(200);
    await tick();
    expect(provisionRequests[0].venue.admin.locale).toBe("es-ES");
  });

  it("only ever stores a language the apps can render", async () => {
    // `persons.locale` has no enum behind it, so a code with no menu would render as missing
    // strings.
    const app = new Hono();
    const { deps, provisionRequests } = makeDeps();
    mountSetup(app, deps, noopLog);

    const res = await postProvision(app, demoBody(), { "Accept-Language": "en-US" });

    expect(res.status).toBe(200);
    await tick();
    expect(SUPPORTED_LOCALE_CODES).toContain(provisionRequests[0].venue.admin.locale);
  });

  it.each(["en", "es"])(
    "passes explicit %s working language independently of receipts",
    async (staffLanguage) => {
      const app = new Hono();
      const { deps, provisionRequests } = makeDeps();
      mountSetup(app, deps, noopLog);
      const body = demoBody();
      asRec(body.venue).staffLanguage = staffLanguage;
      const res = await postProvision(app, body);
      expect(res.status).toBe(200);
      expect(provisionRequests[0].venue).toMatchObject({
        staffLanguage,
        invoiceLocales: ["es-ES"],
      });
      await tick();
    },
  );

  it.each(["ca", "ca-ES-valencia", "gl", "eu"])(
    "passes %s through live setup independently of receipts and the admin UI",
    async (staffLanguage) => {
      const app = new Hono();
      const { deps, provisionRequests } = makeDeps({ devMode: true });
      mountSetup(app, deps, noopLog);
      const body = liveBody();
      asRec(body.venue).staffLanguage = staffLanguage;
      expect((await postProvision(app, body, { "Accept-Language": "en-GB" })).status).toBe(200);
      expect(provisionRequests[0].venue).toMatchObject({
        staffLanguage,
        invoiceLocales: ["es-ES"],
        admin: { locale: "en-GB" },
      });
    },
  );

  it.each([null, "en-GB", "fr", ["en"], "ca-ES-valencia"])(
    "refuses unavailable Demo working language %j before provisioning",
    async (staffLanguage) => {
      const app = new Hono();
      const { deps, provisionRequests } = makeDeps();
      mountSetup(app, deps, noopLog);
      const body = demoBody();
      asRec(body.venue).staffLanguage = staffLanguage;
      const res = await postProvision(app, body);
      expect(res.status).toBe(400);
      expect(await res.json()).toEqual({
        error: { code: "setup.request_invalid", params: { field: "staffLanguage" } },
      });
      expect(provisionRequests).toEqual([]);
    },
  );

  it.each(["admin.firstNames", "admin.lastNames"] as const)(
    "refuses an empty %s rather than storing it",
    async (field) => {
      const app = new Hono();
      const { deps, provision } = makeDeps();
      mountSetup(app, deps, noopLog);

      const body = demoBody();
      asRec(asRec(body.venue).admin)[field.slice("admin.".length)] = "";
      const res = await postProvision(app, body);

      expect(res.status).toBe(400);
      expect(await res.json()).toEqual({
        error: { code: "setup.request_invalid", params: { field } },
      });
      expect(provision).not.toHaveBeenCalled();
    },
  );

  it.each(["admin.firstNames", "admin.lastNames"] as const)(
    "refuses a %s that is only whitespace, exactly as it refuses an empty one",
    async (field) => {
      // The column's check counts `" "` as a length of one and would store it.
      const app = new Hono();
      const { deps, provision } = makeDeps();
      mountSetup(app, deps, noopLog);

      const body = demoBody();
      asRec(asRec(body.venue).admin)[field.slice("admin.".length)] = "   ";
      const res = await postProvision(app, body);

      expect(res.status).toBe(400);
      expect(await res.json()).toEqual({
        error: { code: "setup.request_invalid", params: { field } },
      });
      expect(provision).not.toHaveBeenCalled();
    },
  );

  it.each([
    { route: "/setup-api/provision", label: "provision" },
    { route: "/setup-api/fiscal-test", label: "fiscal-test" },
  ])("refuses a malformed body to $label with a 400, not a 500", async ({ route }) => {
    const app = new Hono();
    const { deps, provision } = makeDeps();
    mountSetup(app, deps, noopLog);

    const res = await app.request(route, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: "{ not json",
    });

    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({
      error: { code: "setup.request_invalid", params: { field: "body" } },
    });
    expect(provision).not.toHaveBeenCalled();
  });

  it.each([
    { route: "/setup-api/provision", label: "provision" },
    { route: "/setup-api/fiscal-test", label: "fiscal-test" },
  ])("refuses an empty body to $label with a 400, not a 500", async ({ route }) => {
    const app = new Hono();
    const { deps, provision } = makeDeps();
    mountSetup(app, deps, noopLog);

    const res = await app.request(route, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: "",
    });

    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({
      error: { code: "setup.request_invalid", params: { field: "body" } },
    });
    expect(provision).not.toHaveBeenCalled();
  });

  it("trims a padded real name rather than storing the padding", async () => {
    const app = new Hono();
    const { deps, provisionRequests } = makeDeps();
    mountSetup(app, deps, noopLog);

    const body = demoBody();
    const admin = asRec(asRec(body.venue).admin);
    admin.firstNames = "  Anna Mary  ";
    admin.lastNames = "\tSmith Green\n";
    const res = await postProvision(app, body);

    expect(res.status).toBe(200);
    await tick();
    expect(provisionRequests[0].venue.admin).toMatchObject({
      firstNames: "Anna Mary",
      lastNames: "Smith Green",
    });
  });

  it("accepts a provision with no real names and passes them through as null", async () => {
    // `waitron-provision venue` never prompts for them, so an absent field is legitimate.
    const app = new Hono();
    const { deps, provisionRequests } = makeDeps();
    mountSetup(app, deps, noopLog);

    const body = demoBody();
    const admin = asRec(asRec(body.venue).admin);
    delete admin.firstNames;
    delete admin.lastNames;
    const res = await postProvision(app, body);

    expect(res.status).toBe(200);
    await tick();
    expect(provisionRequests[0].venue.admin).toMatchObject({
      firstNames: null,
      lastNames: null,
    });
  });

  it("normalizes country fields and derives fiscal territory and time zone before provisioning", async () => {
    const app = new Hono();
    const { deps, provisionRequests } = makeDeps();
    mountSetup(app, deps, noopLog);

    const body = demoBody();
    const venue = asRec(body.venue);
    venue.taxId = " b 1234567 4 ";
    venue.postalCode = " 28013 ";
    venue.province = "madrid";
    const res = await postProvision(app, body);

    expect(res.status).toBe(200);
    await tick();
    expect(provisionRequests[0].venue).toMatchObject({
      country: "ES",
      taxId: "B12345674",
      postalCode: "28013",
      province: "Madrid",
      fiscalTerritory: "ES-common",
      timeZone: "Europe/Madrid",
    });
  });

  it.each(["demo", "prepare", "live"])(
    "refuses a country with no installed pack before any setup work in %s",
    async (mode) => {
      const app = new Hono();
      const { deps, calls } = makeDeps();
      mountSetup(app, deps, noopLog);
      const body: Record<string, unknown> = { ...demoBody(), mode };
      asRec(body.venue).country = "FR";

      const res = await postProvision(app, body);

      expect(res.status).toBe(400);
      expect(await res.json()).toEqual({
        error: { code: "setup.request_invalid", params: { field: "country" } },
      });
      expect(calls).toEqual([]);
    },
  );

  it("refuses a country pack that is not ready for venue onboarding", async () => {
    const app = new Hono();
    const { deps, provisionRequests } = makeDeps();
    mountSetup(app, deps, noopLog);
    const body = demoBody();
    const venue = asRec(body.venue);
    venue.country = "gb";
    const res = await postProvision(app, body);

    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({
      error: { code: "setup.request_invalid", params: { field: "country" } },
    });
    expect(provisionRequests).toEqual([]);
  });

  it.each([
    ["fiscal territory", "fiscalTerritory", "GB-vat", "fiscalTerritory"],
    ["time zone", "timeZone", "Atlantic/Canary", "timeZone"],
  ] as const)(
    "refuses a supplied %s that disagrees with the country pack",
    async (_label, key, value, field) => {
      const app = new Hono();
      const { deps, provision } = makeDeps();
      mountSetup(app, deps, noopLog);
      const body = demoBody();
      asRec(body.venue)[key] = value;

      const res = await postProvision(app, body);

      expect(res.status).toBe(400);
      expect((await res.json()).error).toEqual({
        code: "setup.request_invalid",
        params: { field },
      });
      expect(provision).not.toHaveBeenCalled();
    },
  );

  it.each<[string, string, (body: Record<string, unknown>) => void]>([
    ["a bad NIF checksum", "taxId", (body) => void (asRec(body.venue).taxId = "B12345678")],
    ["an invalid postcode", "postalCode", (body) => void (asRec(body.venue).postalCode = "53000")],
    [
      "a postcode/province mismatch",
      "province",
      (body) => void (asRec(body.venue).province = "Barcelona"),
    ],
    [
      "an unsupported fiscal jurisdiction",
      "fiscalTerritory",
      (body) => {
        const venue = asRec(body.venue);
        venue.postalCode = "35001";
        venue.province = "Las Palmas";
      },
    ],
  ])("refuses %s at the setup boundary", async (_label, field, mutate) => {
    const app = new Hono();
    const { deps, provision } = makeDeps();
    mountSetup(app, deps, noopLog);
    const body = demoBody();
    mutate(body);

    const res = await postProvision(app, body);

    expect(res.status).toBe(400);
    expect((await res.json()).error).toEqual({ code: "setup.request_invalid", params: { field } });
    expect(provision).not.toHaveBeenCalled();
  });

  it("refuses a malformed admin email with 400 person.email_invalid, without provisioning", async () => {
    const app = new Hono();
    const { deps, provision, requestRestart } = makeDeps();
    mountSetup(app, deps, noopLog);

    const body = demoBody();
    asRec(asRec(body.venue).admin).email = "nope";
    const res = await postProvision(app, body);

    expect(res.status).toBe(400);
    expect((await res.json()).error.code).toBe("person.email_invalid");
    expect(provision).not.toHaveBeenCalled();
    await tick();
    expect(requestRestart).not.toHaveBeenCalled();
  });

  it("refuses a live production provision with no AEAT cert (400 setup.provisioning_secret_required naming the module), without provisioning", async () => {
    const app = new Hono();
    const { deps, provision, requestRestart } = makeDeps();
    mountSetup(app, deps, noopLog);

    const res = await postProvision(app, liveBody());

    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({
      error: { code: "setup.provisioning_secret_required", params: { module: "verifactu" } },
    });
    expect(provision).not.toHaveBeenCalled();
    await tick();
    expect(requestRestart).not.toHaveBeenCalled();
  });

  it("lets the dev onboarding target exercise Live without production filing or a real cert", async () => {
    const app = new Hono();
    const { deps, provisionRequests, persistTrading } = makeDeps({ devMode: true });
    mountSetup(app, deps, noopLog);

    expect((await postProvision(app, liveBody())).status).toBe(200);
    expect(provisionRequests[0].environment).toBe("preproduction");
    expect(persistTrading).toHaveBeenCalledWith(
      expect.objectContaining({ environment: "preproduction", onboardingIntent: "live" }),
    );
  });

  it.each([
    { name: "preparation", body: prepareBody, devMode: false },
    { name: "demo", body: demoBody, devMode: false },
    { name: "Live on a development box", body: liveBody, devMode: true },
  ])(
    "preparation, demo and Live on a development box each end with backup key 1 from the shown master key: $name",
    async ({ body, devMode }) => {
      const stateDir = mkdtempSync(join(tmpdir(), "setup-backup-key-"));
      try {
        writeFileSync(join(stateDir, "backup.env"), "WAITRON_BACKUP_TEST_FOLDER=/srv/backups\n");
        const app = new Hono();
        const { deps } = makeDeps({ devMode, stateDir });
        mountSetup(app, deps, noopLog);
        const res = await postProvision(app, body());
        expect(res.status).toBe(200);
        const reply = await res.json();
        const bytes = decodeMasterKeyCode(reply.masterKey);
        expect(parseEnvFile(readFileSync(join(stateDir, "backup.env"), "utf8"))).toEqual({
          WAITRON_BACKUP_TEST_FOLDER: "/srv/backups",
          WAITRON_BACKUP_RECOVERY_KEY: backupKey(bytes, 1).toString("base64url"),
          WAITRON_BACKUP_KEY_NUMBER: "1",
          WAITRON_BACKUP_MASTER_KEY_ID: masterKeyId(sealingPublicKey(bytes)).toString("hex"),
          WAITRON_BACKUP_MASTER_KEY_DAY: reply.masterKeyName.slice(0, 10),
        });
        await tick();
      } finally {
        rmSync(stateDir, { recursive: true, force: true });
      }
    },
  );

  it("a box wired without its state folder refuses setup as not ready, before provisioning", async () => {
    const app = new Hono();
    const { deps, calls } = makeDeps({ stateDir: undefined });
    mountSetup(app, deps, noopLog);
    const res = await postProvision(app, demoBody());
    expect(res.status).toBe(503);
    expect(await res.json()).toEqual({ error: { code: "setup.not_ready", params: {} } });
    expect(calls).toEqual([]);
  });

  it("a backup key that cannot be written leaves no master key saved", async () => {
    const stateDir = mkdtempSync(join(tmpdir(), "setup-backup-key-"));
    try {
      mkdirSync(join(stateDir, "backup.env"));
      const app = new Hono();
      const { deps, calls } = makeDeps({ stateDir });
      mountSetup(app, deps, noopLog);
      const res = await postProvision(app, demoBody());
      expect(res.status).toBe(500);
      expect(await res.json()).toEqual({ error: { code: "server.internal" } });
      expect(calls).toContain("persistTrading");
      expect(calls).not.toContain("saveMasterKey");
    } finally {
      rmSync(stateDir, { recursive: true, force: true });
    }
  });

  it("passes the full invoice series chosen at setup into provisioning", async () => {
    const app = new Hono();
    const { deps, provisionRequests } = makeDeps();
    mountSetup(app, deps, noopLog);
    const body = demoBody();
    asRec(body.venue).fullSeriesCode = "F1";

    expect((await postProvision(app, body)).status).toBe(200);
    expect(provisionRequests[0].venue.fullSeriesCode).toBe("F1");
  });

  it("passes a taxpayer domicile distinct from the venue address into provisioning", async () => {
    const app = new Hono();
    const { deps, provisionRequests } = makeDeps();
    mountSetup(app, deps, noopLog);
    const body = demoBody();
    asRec(body.venue).taxpayerDomicile = "Calle Fiscal 8, 28013 Madrid";

    expect((await postProvision(app, body)).status).toBe(200);
    expect(provisionRequests[0].venue).toMatchObject({
      taxpayerDomicile: "Calle Fiscal 8, 28013 Madrid",
      addressLine1: "Calle Mayor 1",
    });
  });

  const setDomicile = (body: Record<string, unknown>, value: string | null | undefined): void => {
    const venue = asRec(body.venue);
    if (value === undefined) delete venue.taxpayerDomicile;
    else venue.taxpayerDomicile = value;
  };

  it.each([
    ["absent", undefined],
    ["null", null],
  ] as const)(
    "provisions a demo whose taxpayer domicile is %s, as no address",
    async (_label, value) => {
      const app = new Hono();
      const { deps, provisionRequests } = makeDeps();
      mountSetup(app, deps, noopLog);
      const body = demoBody();
      setDomicile(body, value);

      expect((await postProvision(app, body)).status).toBe(200);
      expect(provisionRequests[0].venue.taxpayerDomicile).toBeNull();
    },
  );

  it.each(
    (
      [
        ["Prepare", prepareBody],
        ["Live", () => ({ ...liveBody(), aeatCert: CERT })],
      ] as const
    ).flatMap(([mode, makeBody]) =>
      (
        [
          ["absent", undefined],
          ["null", null],
          ["empty", ""],
          ["blank", "   "],
          ["without a postcode", "Calle Fiscal 8, Madrid"],
          ["the box's own floor and door alone", "2º 1ª"],
          ["with a postcode outside its province", "Calle Fiscal 8, 08010 Madrid, Madrid"],
        ] as const
      ).map(([label, value]) => [mode, label, makeBody, value] as const),
    ),
  )(
    "refuses %s with a taxpayer domicile that is %s before provisioning",
    async (_mode, _label, makeBody, value) => {
      const app = new Hono();
      const { deps, provision } = makeDeps();
      mountSetup(app, deps, noopLog);
      const body = makeBody();
      setDomicile(body, value);

      const response = await postProvision(app, body);
      expect(response.status).toBe(400);
      expect(await response.json()).toEqual({
        error: { code: "setup.request_invalid", params: { field: "taxpayerDomicile" } },
      });
      expect(provision).not.toHaveBeenCalled();
    },
  );

  it("provisions a live venue with a cert: stamps production and seals the cert in order", async () => {
    const app = new Hono();
    const { deps, calls, provisionRequests } = makeDeps();
    mountSetup(app, deps, noopLog);

    const res = await postProvision(app, { ...liveBody(), aeatCert: CERT });

    expect(res.status).toBe(200);
    await tick();
    expect(provisionRequests[0].environment).toBe("production");
    expect(calls).toEqual([
      "provision",
      "establishIdentity",
      "seedMembership",
      "sealCredential",
      "sealCredential",
      "drawRecoveryPack",
      "persistTrading",
      "saveMasterKey",
      "requestRestart",
    ]);
  });

  it.each([
    ["a representative's file", CERTIFICATE, "sello", "representante"],
    ["a seal's file", SEAL_CERTIFICATE, "representante", "sello"],
  ] as const)(
    "hands the readiness check and the seal %s with the type it names, not the request's",
    async (_label, file, asked, kind) => {
      const app = new Hono();
      const assertFiscalReady = vi.fn().mockResolvedValue(undefined);
      const seal = vi.fn<(deps: unknown, raw: unknown) => Promise<void>>(async () => {});
      const { deps } = makeDeps({ assertFiscalReady });
      mountSetup(app, deps, noopLog);
      const sealSpy = vi.spyOn(FISCAL_SLOT.provisioningSecret!, "seal").mockImplementation(seal);
      try {
        const cert = { pfxBase64: file.pfx.toString("base64"), passphrase: file.passphrase };
        const res = await postProvision(app, {
          ...liveBody(),
          aeatCert: { ...cert, certKind: asked },
        });

        expect(res.status).toBe(200);
        expect(assertFiscalReady.mock.calls[0]![0].secret).toEqual({ ...cert, certKind: kind });
        expect(seal.mock.calls[0]![1]).toEqual({ ...cert, certKind: kind });
      } finally {
        sealSpy.mockRestore();
      }
    },
  );

  // A real AEAT signing cert must never be sealed into a preproduction taxpayer's vault.
  it("refuses a demo provision carrying an AEAT cert (400 setup.request_invalid, field aeatCert), without provisioning or sealing", async () => {
    const app = new Hono();
    const { deps, provision, calls, requestRestart } = makeDeps();
    mountSetup(app, deps, noopLog);

    const res = await postProvision(app, { ...demoBody(), aeatCert: CERT });

    expect(res.status).toBe(400);
    const json = await res.json();
    expect(json.error.code).toBe("setup.request_invalid");
    expect(json.error.params.field).toBe("aeatCert");
    expect(provision).not.toHaveBeenCalled();
    expect(calls).not.toContain("sealCredential");
    await tick();
    expect(requestRestart).not.toHaveBeenCalled();
  });

  it("refuses a Prepare provision carrying an AEAT cert before provisioning or sealing", async () => {
    const app = new Hono();
    const { deps, provision, calls } = makeDeps();
    mountSetup(app, deps, noopLog);

    const res = await postProvision(app, { ...prepareBody(), aeatCert: CERT });

    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({
      error: { code: "setup.request_invalid", params: { field: "aeatCert" } },
    });
    expect(provision).not.toHaveBeenCalled();
    expect(calls).not.toContain("sealCredential");
  });

  // The presence gate runs before the regime's `validate` seat: a cert that is refused regardless
  // is never validated.
  it("refuses a demo provision carrying a MALFORMED aeatCert with field EXACTLY 'aeatCert' (not a validator sub-field like 'pfxBase64'), without validating/provisioning/sealing", async () => {
    const app = new Hono();
    const { deps, provision, calls, requestRestart } = makeDeps();
    mountSetup(app, deps, noopLog);

    const malformedCert = {
      pfxBase64: "not base64!!!",
      passphrase: "cert-secret",
    };
    const res = await postProvision(app, { ...demoBody(), aeatCert: malformedCert });

    expect(res.status).toBe(400);
    const json = await res.json();
    expect(json.error.code).toBe("setup.request_invalid");
    // "pfxBase64" is what the regime's validator would have named.
    expect(json.error.params.field).toBe("aeatCert");
    expect(json.error.params.field).not.toBe("pfxBase64");
    expect(provision).not.toHaveBeenCalled();
    expect(calls).not.toContain("sealCredential");
    await tick();
    expect(requestRestart).not.toHaveBeenCalled();
  });

  // A malformed cert must be refused BEFORE `provision` stamps production and mints the chain
  // (unrepairable, CLAUDE.md §5); refused only at the seal, a corrected retry would meet
  // `setup.already_provisioned` for good.
  it.each<[string, Record<string, unknown>]>([
    ["an empty passphrase", { ...CERT, passphrase: "" }],
    ["a non-base64 pfxBase64", { ...CERT, pfxBase64: "not valid base64!!!" }],
  ])(
    "refuses a live provision whose aeatCert has %s (400) WITHOUT stamping or minting",
    async (_label, aeatCert) => {
      const app = new Hono();
      const { deps, provision, requestRestart } = makeDeps();
      mountSetup(app, deps, noopLog);

      const res = await postProvision(app, { ...liveBody(), aeatCert });

      expect(res.status).toBe(400);
      expect((await res.json()).error.code).toBe("setup.request_invalid");
      expect(provision).not.toHaveBeenCalled();
      await tick();
      expect(requestRestart).not.toHaveBeenCalled();
    },
  );

  it("rejects an unparseable body with 400 setup.request_invalid, without provisioning", async () => {
    const app = new Hono();
    const { deps, provision } = makeDeps();
    mountSetup(app, deps, noopLog);

    const res = await postProvision(app, "not json {");

    expect(res.status).toBe(400);
    expect((await res.json()).error.code).toBe("setup.request_invalid");
    expect(provision).not.toHaveBeenCalled();
  });

  it("rejects a JSON-null body with 400 setup.request_invalid", async () => {
    const app = new Hono();
    const { deps } = makeDeps();
    mountSetup(app, deps, noopLog);

    const res = await postProvision(app, "null");

    expect(res.status).toBe(400);
    expect((await res.json()).error.code).toBe("setup.request_invalid");
  });

  it("names a missing venue field in 400 setup.request_invalid without echoing a secret", async () => {
    const app = new Hono();
    const { deps } = makeDeps();
    mountSetup(app, deps, noopLog);

    const bad = demoBody();
    delete (bad.venue as Record<string, unknown>).taxId;
    const res = await postProvision(app, bad);

    expect(res.status).toBe(400);
    const body = await res.json();
    expect(body.error.code).toBe("setup.request_invalid");
    expect(body.error.params.field).toBe("taxId");
    // The response must never carry the admin secrets, whatever the field.
    expect(JSON.stringify(body)).not.toContain("1357");
    expect(JSON.stringify(body)).not.toContain("correct-horse-battery");
  });

  it.each<[string, string, (body: Record<string, unknown>) => void]>([
    ["an unknown mode", "mode", (b) => void (b.mode = "bogus")],
    ["a string venue", "venue", (b) => void (b.venue = "nope")],
    ["a null venue", "venue", (b) => void (b.venue = null)],
    ["an array venue", "venue", (b) => void (b.venue = [])],
    ["a missing venue name", "name", (b) => void delete asRec(b.venue).name],
    ["a missing admin", "admin", (b) => void delete asRec(b.venue).admin],
    ["non-array locales", "invoiceLocales", (b) => void (asRec(b.venue).invoiceLocales = "es-ES")],
    ["empty locales", "invoiceLocales", (b) => void (asRec(b.venue).invoiceLocales = [])],
    ["a non-string locale", "invoiceLocales", (b) => void (asRec(b.venue).invoiceLocales = [42])],
    ["a missing admin.pin", "admin.pin", (b) => void delete asRec(asRec(b.venue).admin).pin],
    ["a missing admin.email", "admin.email", (b) => void delete asRec(asRec(b.venue).admin).email],
  ])(
    "rejects %s with 400 setup.request_invalid naming the field, without provisioning",
    async (_label, field, mutate) => {
      const app = new Hono();
      const { deps, provision } = makeDeps();
      mountSetup(app, deps, noopLog);

      const body = demoBody();
      mutate(body);
      const res = await postProvision(app, body);

      expect(res.status).toBe(400);
      const json = await res.json();
      expect(json.error.code).toBe("setup.request_invalid");
      expect(json.error.params.field).toBe(field);
      expect(provision).not.toHaveBeenCalled();
    },
  );

  it("accepts a non-null addressLine2 and provisions (200)", async () => {
    const app = new Hono();
    const { deps } = makeDeps();
    mountSetup(app, deps, noopLog);

    const body = demoBody();
    asRec(body.venue).addressLine2 = "Piso 2";
    const res = await postProvision(app, body);

    expect(res.status).toBe(200);
    await tick();
  });

  it("latches out a second concurrent provision with 409 while the first is in flight", async () => {
    const app = new Hono();
    let release!: (v: VenueResult) => void;
    const pending = new Promise<VenueResult>((resolve) => {
      release = resolve;
    });
    const provision = vi.fn(() => pending);
    const { deps } = makeDeps({ provision });
    const { log, lines } = capturingLog();
    mountSetup(app, deps, log);

    const first = postProvision(app, demoBody());
    await tick(); // let the first request reach + set the latch (its provision is now pending)

    const second = await postProvision(app, demoBody());
    expect(second.status).toBe(409);
    expect(await second.json()).toEqual({
      error: { code: "setup.already_provisioning", params: {} },
    });
    expect(provision).toHaveBeenCalledTimes(1); // the second never reached provision
    expect(lines.filter((l) => l.event === "setup.already_provisioning")).toEqual([
      { level: "warn", event: "setup.already_provisioning", fields: {} },
    ]);

    release(makeVenueResult());
    expect((await first).status).toBe(200);
    await tick();
  });

  it("resets the latch after a FAILED provision so a retry is accepted (no operation store)", async () => {
    const app = new Hono();
    const provision = vi
      .fn()
      .mockRejectedValueOnce(new Error("transient boom"))
      .mockResolvedValueOnce(makeVenueResult());
    const { deps, requestRestart } = makeDeps({ provision });
    mountSetup(app, deps, noopLog);

    const first = await postProvision(app, demoBody());
    expect(first.status).toBe(500); // a non-AppError provision fault → opaque server.internal
    await tick();
    expect(requestRestart).not.toHaveBeenCalled(); // a failed provision never restarts

    const second = await postProvision(app, demoBody());
    expect(second.status).toBe(200);
    await tick();
    expect(requestRestart).toHaveBeenCalledTimes(1);
  });

  it("restarts only once its reply has been written", async () => {
    const app = new Hono();
    const { deps, requestRestart } = makeDeps();
    mountSetup(app, deps, noopLog);
    const outgoing = new ServerResponse(new IncomingMessage(new Socket()));
    const response = await postProvision(app, demoBody(), {}, { outgoing });
    expect(response.status).toBe(200);
    await tick();
    expect(requestRestart).not.toHaveBeenCalled();
    outgoing.emit("finish");
    expect(requestRestart).toHaveBeenCalledTimes(1);
  });

  it("keeps the latch SET after a SUCCESSFUL provision — a second POST is 409 while the box restarts", async () => {
    // A second POST arriving while the box restarts must not start a second, unrecoverable chain.
    const app = new Hono();
    const { deps, provision } = makeDeps();
    mountSetup(app, deps, noopLog);

    const first = await postProvision(app, demoBody());
    expect(first.status).toBe(200);
    await tick(); // let the deferred restart fire; the latch stays set

    const second = await postProvision(app, demoBody());
    expect(second.status).toBe(409);
    expect(await second.json()).toEqual({
      error: { code: "setup.already_provisioning", params: {} },
    });
    expect(provision).toHaveBeenCalledTimes(1);
  });

  it("maps a thrown setup.already_provisioned to 409", async () => {
    const app = new Hono();
    const provision = vi.fn(async () => {
      throw new AppError("setup.already_provisioned", {});
    });
    const { deps } = makeDeps({ provision });
    mountSetup(app, deps, noopLog);

    const res = await postProvision(app, demoBody());
    expect(res.status).toBe(409);
    expect((await res.json()).error.code).toBe("setup.already_provisioned");
  });

  it("maps a thrown module.provision_only_disabled to 409 (SP-1b fiscal gate)", async () => {
    const app = new Hono();
    const provision = vi.fn(async () => {
      throw new AppError("module.provision_only_disabled", { module: "fiscal-verifactu" });
    });
    const { deps } = makeDeps({ provision });
    mountSetup(app, deps, noopLog);

    const res = await postProvision(app, demoBody());
    expect(res.status).toBe(409);
    expect((await res.json()).error.code).toBe("module.provision_only_disabled");
  });

  it.each([
    [
      "provisioning.foreign_taxpayer",
      new AppError("provisioning.foreign_taxpayer", { database: "venue.db" }),
    ],
    ["provisioning.second_venue", new AppError("provisioning.second_venue", {})],
    [
      "provisioning.taxpayer_identity_mismatch",
      new AppError("provisioning.taxpayer_identity_mismatch", {}),
    ],
  ])("maps a %s clash from provision to HTTP 409", async (_code, error) => {
    const app = new Hono();
    const provision = vi.fn(async () => {
      throw error;
    });
    const { deps } = makeDeps({ provision });
    mountSetup(app, deps, noopLog);

    const res = await postProvision(app, demoBody());
    expect(res.status).toBe(409);
    expect(await res.json()).toEqual({ error: { code: error.code, params: error.params } });
  });

  it.each(["category.name_taken", "product.name_taken"] as const)(
    "maps a staged configuration's %s, thrown at import, to 409",
    async (code) => {
      const app = new Hono();
      const provision = vi.fn(async () => {
        throw new AppError(code, { field: "name", name: "Water" });
      });
      const { deps } = makeDeps({ provision });
      mountSetup(app, deps, noopLog);

      const res = await postProvision(app, demoBody());
      expect(res.status).toBe(409);
      expect(await res.json()).toEqual({
        error: { code, params: { field: "name", name: "Water" } },
      });
    },
  );

  it.each([
    ["backup.artifact_invalid", 422, { reason: "bad_magic" }],
    ["backup.archive_invalid", 422, { reason: "data_truncated" }],
    ["recovery.passphrase_invalid", 422, {}],
    ["setup.configuration_unreadable", 422, {}],
    ["image.invalid_metadata", 400, {}],
    ["content.language_invalid", 400, {}],
    [
      "service_zone.not_found",
      400,
      {
        zoneId: "z",
        zoneName: "Terrace",
        departmentId: "d",
        departmentName: "Dining room",
        row: "all",
      },
    ],
    ["setup.request_invalid", 400, { field: "departments.active" }],
  ] as const)(
    "maps a staged configuration's %s, thrown at import, to %i",
    async (code, status, params) => {
      const app = new Hono();
      const provision = vi.fn(async () => {
        throw new AppError(code, params);
      });
      const { deps } = makeDeps({ provision });
      mountSetup(app, deps, noopLog);

      const res = await postProvision(app, demoBody());
      expect(res.status).toBe(status);
      expect(await res.json()).toEqual({ error: { code, params } });
    },
  );

  it("answers 503 setup.not_ready when NONE of the provision deps are wired", async () => {
    const app = new Hono();
    const { log, lines } = capturingLog();
    mountSetup(app, { environment: "preproduction" }, log);

    const res = await postProvision(app, demoBody());

    expect(res.status).toBe(503);
    expect(await res.json()).toEqual({ error: { code: "setup.not_ready", params: {} } });
    expect(lines.filter((l) => l.event === "setup.not_ready")).toEqual([
      { level: "warn", event: "setup.not_ready", fields: {} },
    ]);
  });

  it.each([
    ["provision"],
    ["seedDemo"],
    ["establishIdentity"],
    ["seedMembership"],
    ["db"],
    ["ring"],
    ["persistTrading"],
    ["requestRestart"],
  ] as const)("answers 503 setup.not_ready when %s alone is unwired", async (missing) => {
    const app = new Hono();
    const { deps } = makeDeps({ [missing]: undefined });
    mountSetup(app, deps, noopLog);

    const res = await postProvision(app, demoBody());

    expect(res.status).toBe(503);
    expect(await res.json()).toEqual({ error: { code: "setup.not_ready", params: {} } });
  });
});

// The rules themselves are the regime's to test (`packages/fiscal-verifactu/src/venue-fields.test.ts`);
// this pins that the boundary RUNS them, names the offending field, and mints nothing when it refuses.
describe("POST /setup-api/provision — the regime's rules on the operator's venue fields", () => {
  it.each<[string, string, (body: Record<string, unknown>) => void]>([
    [
      "a series code with a space",
      "seriesCode",
      (b) => void (asRec(b.venue).seriesCode = "Series A"),
    ],
    [
      "a corrective series code with a space",
      "correctiveSeriesCode",
      (b) => void (asRec(b.venue).correctiveSeriesCode = "Series R"),
    ],
    [
      "a full invoice series code with a space",
      "fullSeriesCode",
      (b) => void (asRec(b.venue).fullSeriesCode = "Series F"),
    ],
    // Without this row `legalName` could be wired to any other string field and every test would
    // still pass.
    [
      "a legal name carrying a character XML forbids",
      "legalName",
      (b) => void (asRec(b.venue).legalName = "Waitron\u0007Dev SL"),
    ],
    [
      "a legal name over AEAT's 120 characters",
      "legalName",
      (b) => void (asRec(b.venue).legalName = "W".repeat(121)),
    ],
  ])("refuses %s, naming the field and provisioning nothing", async (_label, field, mutate) => {
    const app = new Hono();
    const { deps, provision } = makeDeps();
    mountSetup(app, deps, noopLog);

    const body = demoBody();
    mutate(body);
    const res = await postProvision(app, body);

    expect(res.status).toBe(400);
    expect((await res.json()).error).toEqual({ code: "setup.request_invalid", params: { field } });
    expect(provision).not.toHaveBeenCalled();
  });

  // Were the check on the provision route alone, an operator could pass the fiscal test and then be
  // refused at provisioning by the same value.
  it("refuses the explicit fiscal test too, before any submission is attempted", async () => {
    const app = new Hono();
    const runFiscalTest = vi.fn().mockResolvedValue({ status: "accepted" });
    const { deps } = makeDeps({ runFiscalTest });
    mountSetup(app, deps, noopLog);

    // The certificate is supplied so the series code is the ONLY fault: without it the secret gate
    // would refuse first, and the 400 would prove nothing about the venue-field seat.
    const body: Record<string, unknown> = { ...liveBody(), aeatCert: CERT };
    asRec(body.venue).seriesCode = "Series A";
    const res = await app.request("/setup-api/fiscal-test", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
    });

    expect(res.status).toBe(400);
    expect((await res.json()).error).toEqual({
      code: "setup.request_invalid",
      params: { field: "seriesCode" },
    });
    expect(runFiscalTest).not.toHaveBeenCalled();
  });

  // Pins that the venue-field seat runs BEFORE the provisioning-secret gate: this body is wrong in
  // both ways, so whichever check runs first decides the answer.
  it("names the bad field ahead of the missing certificate when a live body is wrong in both ways", async () => {
    const app = new Hono();
    const { deps, provision } = makeDeps();
    mountSetup(app, deps, noopLog);

    const body = liveBody();
    asRec(body.venue).seriesCode = "Series A";
    const res = await postProvision(app, body);

    expect(res.status).toBe(400);
    expect((await res.json()).error).toEqual({
      code: "setup.request_invalid",
      params: { field: "seriesCode" },
    });
    expect(provision).not.toHaveBeenCalled();
  });

  it("still provisions the ordinary demo venue, whose fields the regime accepts", async () => {
    const app = new Hono();
    const { deps, provision } = makeDeps();
    mountSetup(app, deps, noopLog);

    const res = await postProvision(app, demoBody());

    expect(res.status).toBe(200);
    expect(provision).toHaveBeenCalledOnce();
    await tick();
  });
});

// The route-ORDERING guard: the wizard's catch-all is registered LAST, so the routes registered
// before it still win their own paths.
describe("mountSetup — serving a built setup wizard when setupAppDir is configured", () => {
  // Both this marker and the placeholder match `/set ?up/i`, so assertions key on the distinct
  // substrings.
  let wizardDir: string | undefined;

  beforeAll(() => {
    wizardDir = mkdtempSync(join(tmpdir(), "waitron-setup-wizard-"));
    writeFileSync(join(wizardDir, "index.html"), "<html>setup-wizard-spa</html>");
  });

  afterAll(() => {
    if (wizardDir !== undefined) rmSync(wizardDir, { recursive: true, force: true });
  });

  it("still serves /setup-api/status as JSON — the wizard catch-all does not shadow it", async () => {
    const app = new Hono();
    mountSetup(app, { environment: "preproduction", setupAppDir: wizardDir }, noopLog);
    const res = await app.request("/setup-api/status");
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toContain("application/json");
    expect(await res.json()).toEqual({
      provisioned: false,
      environment: "preproduction",
      needs: ["venue"],
    });
  });

  it("still routes POST /setup-api/provision — the wizard catch-all does not swallow it", async () => {
    const app = new Hono();
    // Only `environment` + `setupAppDir` are wired, so the synchronous deps gate answers
    // 503 setup.not_ready — a JSON error, NOT the wizard index.html a shadowing `GET *` catch-all would
    // have served. That distinguishes "the POST route matched" from "the catch-all answered".
    mountSetup(app, { environment: "preproduction", setupAppDir: wizardDir }, noopLog);
    const res = await postProvision(app, demoBody());
    expect(res.status).toBe(503);
    expect(await res.json()).toEqual({ error: { code: "setup.not_ready", params: {} } });
  });

  it("serves the built wizard index.html at the origin root — NOT the placeholder shell", async () => {
    const app = new Hono();
    mountSetup(app, { environment: "preproduction", setupAppDir: wizardDir }, noopLog);
    const res = await app.request("/");
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toContain("text/html");
    const text = await res.text();
    expect(text).toContain("setup-wizard-spa"); // the built wizard bundle
    expect(text).not.toContain("needs setup"); // NOT the inline placeholder shell
  });

  it.each(["/account", "/anything/else"])(
    "redirects setup navigation %s to the root",
    async (path) => {
      const app = new Hono();
      mountSetup(app, { environment: "preproduction", setupAppDir: wizardDir }, noopLog);
      const res = await app.request(path, { headers: { Accept: "text/html" } });
      expect(res.status).toBe(302);
      expect(res.headers.get("location")).toBe("/");
    },
  );

  it.each([
    "/assets/missing.js",
    "/missing.js",
    "/setup-api/missing",
    "/setup-api/venue-defaults",
    "/management-api/missing",
    "/api/missing",
  ])("keeps missing files and API paths as 404: %s", async (path) => {
    const app = new Hono();
    mountSetup(app, { environment: "preproduction", setupAppDir: wizardDir }, noopLog);
    const res = await app.request(path, { headers: { Accept: "text/html" } });
    expect(res.status).toBe(404);
    expect(res.headers.get("location")).toBeNull();
  });

  it.each([
    ["a missing asset with no extension", "GET", "/assets/missing", "text/html"],
    ["a POST to an unknown path", "POST", "/anything/else", "text/html"],
    ["a request that does not accept HTML", "GET", "/anything/else", "application/json"],
  ])("does not redirect %s", async (_label, method, path, accept) => {
    const app = new Hono();
    mountSetup(app, { environment: "preproduction", setupAppDir: wizardDir }, noopLog);
    const res = await app.request(path, { method, headers: { Accept: accept } });
    expect(res.status).toBe(404);
    expect(res.headers.get("location")).toBeNull();
  });

  it("serves the wizard at the root to a browser navigation rather than redirecting it", async () => {
    const app = new Hono();
    mountSetup(app, { environment: "preproduction", setupAppDir: wizardDir }, noopLog);
    const res = await app.request("/", { headers: { Accept: "text/html" } });
    expect(res.status).toBe(200);
    expect(res.headers.get("location")).toBeNull();
    expect(await res.text()).toContain("setup-wizard-spa");
  });

  it("lets only the setup page's own origin frame it", async () => {
    const app = new Hono();
    mountSetupSpa(app, wizardDir!, noopLog);
    const res = await app.request("/", { headers: { Accept: "text/html" } });
    expect(res.status).toBe(200);
    expect(res.headers.get("content-security-policy")).toBe("frame-ancestors 'self'");
  });

  // mountSetup answers /api/* before the SPA's middleware runs; the first-setup resolution app does not.
  it("keeps a missing /api path as 404 where nothing answers /api/* before the setup app", async () => {
    const app = new Hono();
    mountSetupSpa(app, wizardDir!, noopLog);
    const res = await app.request("/api/missing", { headers: { Accept: "text/html" } });
    expect(res.status).toBe(404);
    expect(res.headers.get("location")).toBeNull();
  });

  it.each([
    ["GET", "/management-api/session/me"],
    ["POST", "/management-api/session"],
    ["DELETE", "/management-api/session"],
    ["GET", "/api/backup/status"],
    ["GET", "/api/content-languages"],
  ])("answers %s %s with 404 node.reset beside the built wizard", async (method, path) => {
    const app = new Hono();
    mountSetup(app, { environment: "preproduction", setupAppDir: wizardDir }, noopLog);
    const res = await app.request(path, { method, headers: { Accept: "text/html" } });
    expect(res.status).toBe(404);
    expect(await res.json()).toEqual({ error: { code: "node.reset", params: {} } });
  });

  it("falls back to the inline placeholder for a stray path when setupAppDir is absent (unchanged)", async () => {
    const app = new Hono();
    mountSetup(app, { environment: "preproduction" }, noopLog);
    const res = await app.request("/anything/else");
    expect(res.status).toBe(200);
    const text = await res.text();
    expect(text).toContain("needs setup"); // the inline placeholder shell
    expect(text).not.toContain("setup-wizard-spa");
  });
});

const PRIMARY_URL = "https://primary.example";
const JOINED = {
  identity: { nodeId: "55555555-5555-4555-8555-555555555555", publicKey: "P", privateKey: "K" },
  bundle: {},
  storeUrl: "https://box-5555.waitron.local:7443",
  contactUrl: "https://box-5555.waitron.local:8443",
} as unknown as JoinedBox;

type AdoptJoined = NonNullable<SetupDeps["adoptJoined"]>;

/** Finish joining's deps: a join the main box approved at once, and `adopt` to take it. */
function joinedDeps(adopt: AdoptJoined | undefined): Partial<SetupDeps> {
  return { adoptJoined: adopt, joinAttempt: approvedJoinAttempt(() => JOINED) };
}

/** A box that can only join: Finish joining's deps and the restart its gate needs. */
function makeAdoptDeps(overrides: Partial<SetupDeps> & { adopt?: AdoptJoined | undefined } = {}): {
  deps: SetupDeps;
  adopt: ReturnType<typeof vi.fn>;
  requestRestart: ReturnType<typeof vi.fn>;
} {
  const defaultAdopt = vi.fn(async () => undefined);
  const { adopt = "adopt" in overrides ? undefined : defaultAdopt, ...rest } = overrides;
  const requestRestart = vi.fn();
  const deps: SetupDeps = {
    environment: "preproduction",
    ...joinedDeps(adopt),
    requestRestart,
    ...rest,
  };
  return { deps, adopt: (adopt ?? defaultAdopt) as ReturnType<typeof vi.fn>, requestRestart };
}

/** A request from the box's own page over an encrypted connection, as the setup page sends it. */
async function fromOwnPage(
  app: Hono,
  path: string,
  { body, handle, env }: { body?: unknown; handle?: string; env?: Record<string, unknown> } = {},
): Promise<Response> {
  const socket = new TLSSocket(new Socket());
  try {
    return await app.request(
      `https://box.test${path}`,
      {
        method: "POST",
        headers: {
          "content-type": "application/json",
          origin: "https://box.test",
          ...(handle === undefined ? {} : { "x-waitron-join-handle": handle }),
        },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      },
      { incoming: { socket }, ...env },
    );
  } finally {
    socket.destroy();
  }
}

const joinHandles = new WeakMap<Hono, string>();

/** Finish joining on `app`, starting the page's join on its first call. */
async function postAdopt(app: Hono, env?: Record<string, unknown>): Promise<Response> {
  let handle = joinHandles.get(app);
  if (handle === undefined) {
    const started = await fromOwnPage(app, "/setup-api/join/start", {
      body: { primaryUrl: PRIMARY_URL },
    });
    if (started.status !== 200) return started;
    handle = ((await started.json()) as { handle: string }).handle;
    joinHandles.set(app, handle);
  }
  return fromOwnPage(app, "/setup-api/adopt", {
    body: {},
    handle,
    ...(env === undefined ? {} : { env }),
  });
}

const RESTORE_MASTER_KEY = makeMasterKey();
const RESTORE_MASTER_KEY_TEXT = encodeMasterKeyCode(RESTORE_MASTER_KEY);
const RESTORE_OPENING_KEY = heldBackupKey(RESTORE_MASTER_KEY).key;
const sealedRestores = new Map<string, Buffer>();
/** `plaintext` as a backup file under {@link RESTORE_MASTER_KEY}; the same bytes for the same
 * plaintext, so a resent request replays. */
function sealedRestore(plaintext: Uint8Array): Buffer {
  const id = Buffer.from(plaintext).toString("hex");
  let sealed = sealedRestores.get(id);
  if (sealed === undefined) {
    sealed = masterKeyArchiveBytes(plaintext, RESTORE_MASTER_KEY);
    sealedRestores.set(id, sealed);
  }
  return sealed;
}

/** The id Review backup gives the file holding `plaintext`, sealed: its SHA-256. */
function reviewedId(plaintext: Uint8Array): string {
  return createHash("sha256").update(sealedRestore(plaintext)).digest("hex");
}

async function postRestore(
  app: Hono,
  plaintext: Uint8Array,
  env?: Record<string, unknown>,
  fields: Record<string, string> = {},
): Promise<Response> {
  return app.request(
    "/setup-api/restore",
    {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        file: await receiveArchive.onDrive(sealedRestore(plaintext)),
        masterKey: RESTORE_MASTER_KEY_TEXT,
        selectedSourceId: reviewedId(plaintext),
        ...fields,
      }),
    },
    env,
  );
}
/** Where a drive restore's copy of its file lies while it is staged. */
const COPIED_DRIVE_FILE = expect.stringMatching(/\/drive-[^/]+\/archive$/);

async function postConfiguration(app: Hono, body: Uint8Array): Promise<Response> {
  return app.request("/setup-api/configuration", {
    method: "POST",
    headers: {
      "content-type": "application/octet-stream",
      "x-waitron-export-passphrase": "a strong passphrase",
    },
    body: body.buffer.slice(body.byteOffset, body.byteOffset + body.byteLength) as ArrayBuffer,
  });
}

function configurationStream(body: ReadableStream<Uint8Array>, signal?: AbortSignal): Request {
  return new Request("http://localhost/setup-api/configuration", {
    method: "POST",
    headers: {
      "content-type": "application/octet-stream",
      "x-waitron-export-passphrase": "a strong passphrase",
    },
    body,
    signal,
    duplex: "half",
  } as RequestInit);
}

describe("POST /setup-api/configuration", () => {
  it("labels an unexpected configuration staging fault as configuration, not restore", async () => {
    const log = vi.fn();
    const app = new Hono();
    mountSetup(
      app,
      {
        environment: "preproduction",
        stageConfiguration: vi.fn(async () => {
          throw new Error("broken staging disk");
        }),
      },
      log,
    );

    const response = await postConfiguration(app, Uint8Array.from([1, 2, 3]));

    expect(response.status).toBe(500);
    expect(log).toHaveBeenCalledWith(
      "error",
      "setup.configuration_import_failed",
      expect.objectContaining({ errorCode: "unknown" }),
    );
  });

  it("writes the encrypted upload as it arrives and previews the completed file", async () => {
    const root = mkdtempSync(join(tmpdir(), "configuration-upload-"));
    const { readable, writable } = new TransformStream<Uint8Array>();
    const uploadRequest = configurationStream(readable);
    const preview = {
      venue: { taxId: "B12345678" },
      modules: ["core"],
      stationsWithoutOutput: [],
      reconnectModules: ["core"],
    } as never;
    const stageConfiguration = vi.fn<NonNullable<SetupDeps["stageConfiguration"]>>(
      async (path, passphrase) => {
        expect(await readFile(path)).toEqual(Buffer.from([1, 2, 3]));
        expect(passphrase).toBe("a strong passphrase");
        return preview;
      },
    );
    const app = new Hono();
    mountSetup(
      app,
      {
        environment: "preproduction",
        receiveArchive: (request, options) => receiveSetupArchive(request, root, options),
        stageConfiguration,
      },
      noopLog,
    );
    const writer = writable.getWriter();
    const request = app.request(uploadRequest);
    try {
      await writer.write(Uint8Array.from([1, 2]));
      await vi.waitFor(async () => {
        const [upload] = await readdir(root);
        expect(upload).toBeDefined();
        expect(await readFile(join(root, upload!, "artifact"))).toEqual(Buffer.from([1, 2]));
      });
      expect(stageConfiguration).not.toHaveBeenCalled();
      await writer.write(Uint8Array.from([3]));
    } finally {
      await writer.close();
      await request;
      rmSync(root, { recursive: true, force: true });
    }
    const response = await request;
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual(preview);
    expect(stageConfiguration.mock.calls[0]?.[2]).toBe(uploadRequest.signal);
  });

  it("refuses a chunked configuration upload over 64 MiB", async () => {
    const app = new Hono();
    const stageConfiguration = vi.fn();
    mountSetup(app, { environment: "preproduction", stageConfiguration }, noopLog);
    // Cross the route's real limit without allocating a matching test buffer.
    const chunk = new Uint8Array(1024 * 1024);
    let sent = 0;
    const response = await app.request(
      configurationStream(
        new ReadableStream({
          pull(controller) {
            if (sent++ < 65) controller.enqueue(chunk);
            else controller.close();
          },
        }),
      ),
    );
    expect(response.status).toBe(400);
    expect(await response.json()).toEqual({
      error: { code: "setup.request_invalid", params: { field: "artifact" } },
    });
    expect(stageConfiguration).not.toHaveBeenCalled();
  });

  it("releases the setup latch when a configuration upload disconnects", async () => {
    const app = new Hono();
    const stageConfiguration = vi.fn(async () => ({
      venue: {} as never,
      modules: [],
      stationsWithoutOutput: [],
      reconnectModules: [],
    }));
    mountSetup(app, { environment: "preproduction", stageConfiguration }, noopLog);
    const abort = new AbortController();
    const upload = app.request(
      configurationStream(
        new ReadableStream({
          start(controller) {
            controller.enqueue(Uint8Array.from([1]));
            abort.signal.addEventListener("abort", () => controller.error(abort.signal.reason));
          },
        }),
        abort.signal,
      ),
    );
    try {
      expect((await postConfiguration(app, Uint8Array.from([2]))).status).toBe(409);
    } finally {
      abort.abort();
      await upload;
    }
    expect((await postConfiguration(app, Uint8Array.from([3]))).status).toBe(200);
  });

  it.each(["category.name_taken", "product.name_taken"] as const)(
    "answers 409 when staging refuses an export for %s",
    async (code) => {
      const stageConfiguration = vi.fn(async () => {
        throw new AppError(code, { field: "name", name: "Water" });
      });
      const app = new Hono();
      mountSetup(app, { environment: "preproduction", stageConfiguration }, noopLog);

      const response = await postConfiguration(app, Uint8Array.from([1, 2, 3]));

      expect(response.status).toBe(409);
      expect(await response.json()).toEqual({
        error: { code, params: { field: "name", name: "Water" } },
      });
    },
  );

  it("answers 400 with the routing choice's params when staging refuses an export for service_zone.not_found", async () => {
    const params = {
      zoneId: "z",
      zoneName: "Terrace",
      departmentId: "d",
      departmentName: "Dining room",
      row: "all",
    } as const;
    const stageConfiguration = vi.fn(async () => {
      throw new AppError("service_zone.not_found", params);
    });
    const app = new Hono();
    mountSetup(app, { environment: "preproduction", stageConfiguration }, noopLog);

    const response = await postConfiguration(app, Uint8Array.from([1, 2, 3]));

    expect(response.status).toBe(400);
    expect(await response.json()).toEqual({ error: { code: "service_zone.not_found", params } });
  });

  it.each([
    ["backup.artifact_invalid", 422, { reason: "bad_magic" }],
    ["backup.archive_invalid", 422, { reason: "data_truncated" }],
    ["recovery.passphrase_invalid", 422, {}],
    ["setup.configuration_unreadable", 422, {}],
    ["image.invalid_metadata", 400, {}],
    ["content.language_invalid", 400, {}],
  ] as const)(
    "answers staging's %s with %i, the status a restore or media route gives it",
    async (code, status, params) => {
      const stageConfiguration = vi.fn(async () => {
        throw new AppError(code, params);
      });
      const app = new Hono();
      mountSetup(app, { environment: "preproduction", stageConfiguration }, noopLog);

      const response = await postConfiguration(app, Uint8Array.from([1, 2, 3]));

      expect(response.status).toBe(status);
      expect(await response.json()).toEqual({ error: { code, params } });
    },
  );

  it("blocks provisioning while a configuration archive is being staged", async () => {
    let release!: () => void;
    const held = new Promise<ConfigurationPreview>((resolve) => {
      release = () =>
        resolve({
          venue: {} as never,
          modules: [],
          stationsWithoutOutput: [],
          reconnectModules: [],
        });
    });
    const app = new Hono();
    const { deps, provision } = makeDeps({ stageConfiguration: vi.fn(() => held) });
    mountSetup(app, deps, noopLog);

    const staging = postConfiguration(app, Uint8Array.from([1, 2, 3]));
    await tick();
    const provisionResponse = await postProvision(app, demoBody());

    expect(provisionResponse.status).toBe(409);
    expect(provision).not.toHaveBeenCalled();
    release();
    expect((await staging).status).toBe(200);
  });
});

/** Refusals every restore route can meet from the same validation, with the one status each answers. */
const SHARED_RESTORE_REFUSALS: [AppError, number][] = [
  [new AppError("restore.manifest_invalid", { reason: "invalid" }), 422],
  [new AppError("restore.manifest_invalid", { reason: "unsupported" }), 422],
  [new AppError("recovery.passphrase_invalid", {}), 422],
  [new AppError("backup.artifact_invalid", { reason: "tag" }), 422],
  [new AppError("backup.archive_invalid", { reason: "truncated" }), 422],
  [
    new AppError("restore.environment_mismatch", { backup: "preproduction", target: "production" }),
    409,
  ],
  [new AppError("restore.schema_too_new", { module: "core", backup: 9, target: 8 }), 409],
  [new AppError("provisioning.database_ahead", { set: "core", unknownMigrations: ["0009"] }), 409],
  [new AppError("restore.stream_source_live", { lastChangeAt: "2026-09-23T11:58:00Z" }), 409],
  [new AppError("restore.stream_source_unchecked", { reason: "clock" }), 409],
  [new AppError("restore.archive_incomplete", { missing: "db.dump" }), 422],
  [new AppError("restore.unexpected_entry", { name: "extra.bin" }), 422],
  [new AppError("restore.unsafe_entry_path", { name: "../db.dump" }), 422],
  [new AppError("restore.identity_incomplete", { missing: "WAITRON_NODE_ID" }), 422],
];

describe("the archive and Cloud restore routes, on the refusals they share with the bucket rebuild", () => {
  it("answers the refusals an archive restore shares with the rebuild with the same statuses", async () => {
    const seen: [string, number][] = [];
    for (const [error] of SHARED_RESTORE_REFUSALS) {
      const app = new Hono();
      mountSetup(
        app,
        {
          environment: "preproduction",
          stageRestore: vi.fn().mockRejectedValue(error),
          requestRestart: vi.fn(),
        },
        noopLog,
      );
      const res = await postRestore(app, Uint8Array.from([1]));
      expect((await res.json()) as unknown).toMatchObject({ error: { code: error.code } });
      seen.push([error.code, res.status]);
    }
    expect(seen).toEqual(SHARED_RESTORE_REFUSALS.map(([error, status]) => [error.code, status]));
  });

  it("answers archive staging capacity with 507", async () => {
    const app = new Hono();
    mountSetup(
      app,
      {
        environment: "preproduction",
        stageRestore: vi.fn().mockRejectedValue(new AppError("restore.archive_resource_limit", {})),
        requestRestart: vi.fn(),
      },
      noopLog,
    );
    const response = await postRestore(app, Uint8Array.from([1]));
    expect(response.status).toBe(507);
    expect(await response.json()).toEqual({
      error: { code: "restore.archive_resource_limit", params: {} },
    });
  });
  it("answers the refusals a Cloud restore shares with the rebuild with the same statuses", async () => {
    const requestId = "3728e560-fbb2-41aa-8c2b-d21f3ce1ce92";
    const pointId = "9f41b8b8-b14e-472a-8eb4-f9259b80f0d1";
    const seen: [string, number][] = [];
    for (const [error] of SHARED_RESTORE_REFUSALS) {
      const app = new Hono();
      mountSetup(
        app,
        {
          environment: "preproduction",
          cloudRecovery: {
            binding: vi.fn(async () => ({ requestId, pointId })),
            restore: vi.fn(async (stage: (request: RestoreRequest) => Promise<void>) => {
              await stage({
                artifact: Uint8Array.from([1]),
                recoveryKey: "key",
                environment: "preproduction",
                managedCloud: { requestId, pointId },
              });
            }),
          } as unknown as SetupDeps["cloudRecovery"],
          stageRestore: vi.fn().mockRejectedValue(error),
          requestRestart: vi.fn(),
        },
        noopLog,
      );
      const res = await app.request("/setup-api/cloud-recovery/restore", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ pointId, masterKey: RESTORE_MASTER_KEY_TEXT }),
      });
      expect((await res.json()) as unknown).toMatchObject({ error: { code: error.code } });
      seen.push([error.code, res.status]);
    }
    expect(seen).toEqual(SHARED_RESTORE_REFUSALS.map(([error, status]) => [error.code, status]));
  });
});

describe("POST /setup-api/restore", () => {
  it("stages the encrypted artifact under the persistent operation lease and restarts", async () => {
    const dir = mkdtempSync(join(tmpdir(), "waitron-setup-restore-operation-"));
    try {
      const stageRestore = vi.fn<NonNullable<SetupDeps["stageRestore"]>>(async (request) => {
        expect(request.kind).toBe("archive-file");
        if (request.kind === "archive-file")
          expect(await readFile(request.artifactPath)).toEqual(
            sealedRestore(Uint8Array.from([1, 2, 3])),
          );
      });
      const requestRestart = vi.fn();
      const app = new Hono();
      const operations = createSetupOperationStore(dir);
      mountSetup(
        app,
        { environment: "preproduction", operations, stageRestore, requestRestart },
        noopLog,
      );
      const response = await postRestore(app, Uint8Array.from([1, 2, 3]));
      expect(response.status).toBe(202);
      expect(stageRestore).toHaveBeenCalledWith(
        {
          kind: "archive-file",
          artifactPath: COPIED_DRIVE_FILE,
          signal: expect.any(AbortSignal),
          recoveryKey: RESTORE_OPENING_KEY,
          masterKey: RESTORE_MASTER_KEY_TEXT,
          environment: "copy",
          selectedSourceId: reviewedId(Uint8Array.from([1, 2, 3])),
        },
        { oldBoxGone: false },
      );
      expect((await operations.read())?.phase).toBe("complete");
      await tick();
      expect(requestRestart).toHaveBeenCalledOnce();
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("refuses an environment, as an older page sent, as body without staging", async () => {
    const stageRestore = vi.fn(async () => {});
    const app = new Hono();
    mountSetup(
      app,
      { environment: "preproduction", stageRestore, requestRestart: vi.fn() },
      noopLog,
    );
    const response = await postRestore(app, Uint8Array.from([1]), undefined, {
      environment: "production",
    });
    expect(response.status).toBe(400);
    expect(await response.json()).toEqual({
      error: { code: "setup.request_invalid", params: { field: "body" } },
    });
    expect(stageRestore).not.toHaveBeenCalled();
  });

  it("does not replay one reviewed copy's completion for another copy's restore", async () => {
    const dir = mkdtempSync(join(tmpdir(), "waitron-setup-restore-copy-"));
    try {
      const operations = createSetupOperationStore(dir);
      const stageRestore = vi.fn(async () => {});
      const app = new Hono();
      mountSetup(
        app,
        { environment: "preproduction", operations, stageRestore, requestRestart: vi.fn() },
        noopLog,
      );
      expect((await postRestore(app, Uint8Array.from([1]))).status).toBe(202);
      const hash = (await operations.read())?.requestHash;

      const restarted = new Hono();
      mountSetup(
        restarted,
        {
          environment: "preproduction",
          operations: createSetupOperationStore(dir),
          stageRestore,
          requestRestart: vi.fn(),
        },
        noopLog,
      );
      const other = await postRestore(restarted, Uint8Array.from([1]), undefined, {
        selectedSourceId: reviewedId(Uint8Array.from([2])),
      });
      expect(other.status).toBe(409);
      expect(await other.json()).toMatchObject({ error: { code: "setup.operation_conflict" } });
      expect(stageRestore).toHaveBeenCalledOnce();
      expect((await operations.read())?.requestHash).toBe(hash);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});

const bucketSource = {
  bucket: TEST_BUCKET,
  masterKey: TEST_MASTER_KEY,
  selectedSourceId: "stream:reviewed-copy",
};
const bucketPreview = {
  sourceId: bucketSource.selectedSourceId,
  createdAt: "2026-10-01T08:00:00.000Z",
  environment: "preproduction" as const,
  nodeId: "d0000000-0000-4000-8000-000000000001",
  nodeRecoveryKeyName: null,
  taxpayer: { legalName: "Saved venue", taxId: "89890001K" },
  venueName: "Saved venue",
};

async function postBucketRestore(
  app: Hono,
  body: unknown,
  env?: Record<string, unknown>,
): Promise<Response> {
  return app.request(
    "/setup-api/restore-bucket",
    { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) },
    env,
  );
}

it("bucket preview, preparation and restore ask their checks for the copy's own environment", async () => {
  const previewBucketRestore = vi.fn(async () => bucketPreview);
  const prepareRecovery = vi.fn<NonNullable<SetupDeps["prepareRecovery"]>>(async () => ({}));
  const stageBucketRestore = vi.fn(async () => {});
  const app = new Hono();
  mountSetup(
    app,
    {
      environment: "production",
      previewBucketRestore,
      prepareRecovery,
      firstSetup: {
        coordinator: createFirstSetupCoordinator(),
        assertOtherAllowed: async () => {},
      },
      stageBucketRestore,
      requestRestart: vi.fn(),
    },
    noopLog,
  );
  const source = { bucket: TEST_BUCKET, masterKey: TEST_MASTER_KEY };
  const preparation = {
    binding: {
      module: "test-regime",
      action: "restore",
      eventId: "interactive-restore",
      sourceId: "stream:reviewed-copy",
      targetNodeId: "d0000000-0000-4000-8000-000000000001",
    },
    context: { selectedSourceId: "stream:reviewed-copy", oldBoxGone: true, soleRecovery: true },
    nodeRecoverySecret: "matching named key",
    proposal: { action: "clock-challenge" },
  };
  const answers = [
    (await fromOwnPage(app, "/setup-api/restore-bucket/preview", { body: source })).status,
    (
      await fromOwnPage(app, "/setup-api/recovery/preparation", {
        body: { source: { kind: "bucket", ...source }, preparation },
      })
    ).status,
    (await postBucketRestore(app, bucketSource)).status,
  ];
  expect(answers).toEqual([200, 200, 202]);
  expect(previewBucketRestore).toHaveBeenCalledWith(
    expect.objectContaining({ environment: "copy" }),
    expect.any(AbortSignal),
  );
  expect(prepareRecovery).toHaveBeenCalledWith(
    expect.objectContaining({ environment: "copy" }),
    expect.any(Object),
    expect.any(Object),
    expect.any(Object),
    expect.any(AbortSignal),
  );
  expect(stageBucketRestore).toHaveBeenCalledWith(
    expect.objectContaining({ environment: "copy" }),
    expect.any(AbortSignal),
  );
});

it("bucket preview and restore ignore an environment an older page sends", async () => {
  const previewBucketRestore = vi.fn(async () => bucketPreview);
  const stageBucketRestore = vi.fn(async () => {});
  const app = new Hono();
  mountSetup(
    app,
    {
      environment: "production",
      previewBucketRestore,
      stageBucketRestore,
      requestRestart: vi.fn(),
    },
    noopLog,
  );
  const sent = { environment: "production" };
  const answers = [
    (
      await fromOwnPage(app, "/setup-api/restore-bucket/preview", {
        body: { bucket: TEST_BUCKET, masterKey: TEST_MASTER_KEY, ...sent },
      })
    ).status,
    (await postBucketRestore(app, { ...bucketSource, ...sent })).status,
  ];
  expect(answers).toEqual([200, 202]);
  expect(previewBucketRestore).toHaveBeenCalledWith(
    expect.objectContaining({ environment: "copy" }),
    expect.any(AbortSignal),
  );
  expect(stageBucketRestore).toHaveBeenCalledWith(
    expect.objectContaining({ environment: "copy" }),
    expect.any(AbortSignal),
  );
});

describe("POST /setup-api/restore-bucket", () => {
  it("stages the rebuild under the persistent operation lease and restarts", async () => {
    const dir = mkdtempSync(join(tmpdir(), "waitron-setup-bucket-"));
    try {
      const stageBucketRestore = vi.fn(async () => {});
      const requestRestart = vi.fn();
      const operations = createSetupOperationStore(dir);
      const app = new Hono();
      mountSetup(
        app,
        { environment: "preproduction", operations, stageBucketRestore, requestRestart },
        noopLog,
      );
      const response = await postBucketRestore(app, {
        ...bucketSource,
      });
      expect(response.status).toBe(202);
      expect(await response.json()).toEqual({ restoreStaged: true, restarting: true });
      expect(stageBucketRestore).toHaveBeenCalledWith(
        {
          ...bucketSource,
          environment: "copy",
          oldBoxGone: false,
          venueConfirmed: null,
        },
        expect.any(AbortSignal),
      );
      expect((await operations.read())?.phase).toBe("complete");
      await tick();
      expect(requestRestart).toHaveBeenCalledOnce();
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("answers a live old box with 409 and its last change time, and accepts the confirmed retry", async () => {
    const dir = mkdtempSync(join(tmpdir(), "waitron-setup-bucket-"));
    try {
      const stageBucketRestore = vi
        .fn()
        .mockRejectedValueOnce(
          new AppError("restore.stream_source_live", { lastChangeAt: "2026-09-23T11:58:00.000Z" }),
        )
        .mockResolvedValueOnce(undefined);
      const app = new Hono();
      mountSetup(
        app,
        {
          environment: "preproduction",
          operations: createSetupOperationStore(dir),
          stageBucketRestore,
          requestRestart: vi.fn(),
        },
        noopLog,
      );
      const first = await postBucketRestore(app, bucketSource);
      expect(first.status).toBe(409);
      expect(await first.json()).toEqual({
        error: {
          code: "restore.stream_source_live",
          params: { lastChangeAt: "2026-09-23T11:58:00.000Z" },
        },
      });
      const second = await postBucketRestore(app, {
        ...bucketSource,
        oldBoxGone: true,
      });
      expect(second.status).toBe(202);
      expect(stageBucketRestore).toHaveBeenLastCalledWith(
        {
          ...bucketSource,
          environment: "copy",
          oldBoxGone: true,
          venueConfirmed: null,
        },
        expect.any(AbortSignal),
      );
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("releases the latch after a refusal when this box keeps no setup progress", async () => {
    const stageBucketRestore = vi
      .fn()
      .mockRejectedValueOnce(new AppError("restore.stream_source_unchecked", { reason: "clock" }))
      .mockResolvedValueOnce(undefined);
    const app = new Hono();
    mountSetup(
      app,
      { environment: "preproduction", stageBucketRestore, requestRestart: vi.fn() },
      noopLog,
    );
    expect((await postBucketRestore(app, bucketSource)).status).toBe(409);
    const retry = await postBucketRestore(app, {
      ...bucketSource,
      oldBoxGone: true,
    });
    expect(retry.status).toBe(202);
  });

  it.each<[string, Record<string, unknown>]>([
    ["region", {}],
    ["masterKey", { ...bucketSource, masterKey: "" }],
    ["masterKey", { ...bucketSource, masterKey: 7 }],
    ["masterKey", { ...bucketSource, masterKey: "k".repeat(4097) }],
    ["oldBoxGone", { ...bucketSource, oldBoxGone: "yes" }],
    ["venueConfirmed", { ...bucketSource, venueConfirmed: 89890001 }],
  ])("refuses a request with a bad %s without staging (%#)", async (field, body) => {
    const stageBucketRestore = vi.fn(async () => {});
    const app = new Hono();
    mountSetup(
      app,
      { environment: "preproduction", stageBucketRestore, requestRestart: vi.fn() },
      noopLog,
    );
    const res = await postBucketRestore(app, body);
    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({
      error: { code: "setup.request_invalid", params: { field } },
    });
    expect(stageBucketRestore).not.toHaveBeenCalled();
    // A refused request releases the latch, so a corrected one is accepted.
    expect((await postBucketRestore(app, bucketSource)).status).toBe(202);
  });

  it.each(["stageBucketRestore", "requestRestart"] as const)(
    "answers not ready when %s is not wired",
    async (missing) => {
      const app = new Hono();
      mountSetup(
        app,
        {
          environment: "preproduction",
          stageBucketRestore: vi.fn(async () => {}),
          requestRestart: vi.fn(),
          [missing]: undefined,
        },
        noopLog,
      );
      const res = await postBucketRestore(app, bucketSource);
      expect(res.status).toBe(503);
      expect(await res.json()).toEqual({ error: { code: "setup.not_ready", params: {} } });
    },
  );

  it("maps each refusal a rebuild can meet to its status", async () => {
    const cases: [AppError, number][] = [
      [new AppError("restore.copy_changed", {}), 409],
      [new AppError("restore.manifest_invalid", { reason: "invalid" }), 422],
      [new AppError("restore.stream_pointer_missing", {}), 422],
      [new AppError("restore.stream_only_backup_files", {}), 422],
      [new AppError("restore.stream_pointer_unverified", { reason: "signature" }), 422],
      [new AppError("backup.stream_pointer_invalid", { reason: "not_json" }), 422],
      [new AppError("restore.stream_integrity_failed", {}), 422],
      [new AppError("restore.stream_state_missing", { nodeId: "n" }), 422],
      [new AppError("recovery.passphrase_invalid", {}), 422],
      [new AppError("backup.artifact_invalid", { reason: "tag" }), 422],
      [new AppError("backup.archive_invalid", { reason: "truncated" }), 422],
      [new AppError("restore.archive_incomplete", { missing: "db.dump" }), 422],
      [new AppError("restore.unexpected_entry", { name: "extra.bin" }), 422],
      [new AppError("restore.unsafe_entry_path", { name: "../db.dump" }), 422],
      [new AppError("restore.identity_incomplete", { missing: "WAITRON_NODE_ID" }), 422],
      [
        new AppError("backup.stream_request_failed", {
          operation: "get",
          key: "current.json",
          status: null,
          name: "TimedOut",
        }),
        502,
      ],
      [new AppError("backup.stream_restore_failed", { exitCode: 1, diskFull: false }), 502],
      [new AppError("restore.stream_disk_full", {}), 507],
      [
        new AppError("restore.environment_mismatch", {
          backup: "preproduction",
          target: "production",
        }),
        409,
      ],
      [new AppError("restore.schema_too_new", { module: "core", backup: 9, target: 8 }), 409],
      [
        new AppError("provisioning.database_ahead", { set: "core", unknownMigrations: ["0009"] }),
        409,
      ],
      [new AppError("restore.stream_source_live", { lastChangeAt: "2026-09-23T11:58:00Z" }), 409],
      [new AppError("restore.stream_source_unchecked", { reason: "clock" }), 409],
      [
        new AppError("restore.stream_venue_unconfirmed", {
          legalName: "L",
          taxId: "T",
          venueName: "N",
        }),
        409,
      ],
    ];
    const seen: [string, number][] = [];
    for (const [error] of cases) {
      const app = new Hono();
      mountSetup(
        app,
        {
          environment: "preproduction",
          stageBucketRestore: vi.fn().mockRejectedValue(error),
          requestRestart: vi.fn(),
        },
        noopLog,
      );
      const res = await postBucketRestore(app, bucketSource);
      expect((await res.json()) as unknown).toMatchObject({ error: { code: error.code } });
      seen.push([error.code, res.status]);
    }
    expect(seen).toEqual(cases.map(([error, status]) => [error.code, status]));
  });

  // The owner sees whose copy it is before anything is staged.
  it("answers an unconfirmed venue with 409 and its names, and stages the retry that names its tax id", async () => {
    const dir = mkdtempSync(join(tmpdir(), "waitron-setup-bucket-"));
    try {
      const venue = { legalName: "Waitron SL", taxId: "89890001K", venueName: "Main bar" };
      const stageBucketRestore = vi
        .fn()
        .mockRejectedValueOnce(new AppError("restore.stream_venue_unconfirmed", venue))
        .mockResolvedValueOnce(undefined);
      const app = new Hono();
      mountSetup(
        app,
        {
          environment: "preproduction",
          operations: createSetupOperationStore(dir),
          stageBucketRestore,
          requestRestart: vi.fn(),
        },
        noopLog,
      );
      const first = await postBucketRestore(app, bucketSource);
      expect(first.status).toBe(409);
      expect(await first.json()).toEqual({
        error: { code: "restore.stream_venue_unconfirmed", params: venue },
      });
      const second = await postBucketRestore(app, {
        ...bucketSource,
        venueConfirmed: "89890001K",
      });
      expect(second.status).toBe(202);
      expect(stageBucketRestore).toHaveBeenLastCalledWith(
        {
          ...bucketSource,
          environment: "copy",
          oldBoxGone: false,
          venueConfirmed: "89890001K",
        },
        expect.any(AbortSignal),
      );
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("passes the archive restore's old-box confirmation through, and answers its refusal with 409", async () => {
    const stageRestore = vi
      .fn()
      .mockRejectedValueOnce(
        new AppError("restore.stream_source_live", { lastChangeAt: "2026-09-23T11:58:00.000Z" }),
      )
      .mockRejectedValueOnce(new AppError("restore.stream_source_unchecked", { reason: "bucket" }))
      .mockResolvedValueOnce(undefined);
    const app = new Hono();
    mountSetup(
      app,
      { environment: "preproduction", stageRestore, requestRestart: vi.fn() },
      noopLog,
    );
    const send = (fields: Record<string, string>) =>
      postRestore(app, Uint8Array.from([1]), undefined, fields);
    const first = await send({});
    expect(first.status).toBe(409);
    expect(await first.json()).toEqual({
      error: {
        code: "restore.stream_source_live",
        params: { lastChangeAt: "2026-09-23T11:58:00.000Z" },
      },
    });
    expect(stageRestore).toHaveBeenLastCalledWith(expect.anything(), { oldBoxGone: false });
    // A refused staging releases the latch, so the next attempt is staged. Only "1" confirms.
    const unchecked = await send({ oldBoxGone: "0" });
    expect(unchecked.status).toBe(409);
    expect(await unchecked.json()).toEqual({
      error: { code: "restore.stream_source_unchecked", params: { reason: "bucket" } },
    });
    expect(stageRestore).toHaveBeenCalledTimes(2);
    expect(stageRestore).toHaveBeenLastCalledWith(expect.anything(), { oldBoxGone: false });
    const confirmed = await send({ oldBoxGone: "1" });
    expect(confirmed.status).toBe(202);
    expect(stageRestore).toHaveBeenLastCalledWith(
      {
        kind: "archive-file",
        artifactPath: COPIED_DRIVE_FILE,
        signal: expect.any(AbortSignal),
        recoveryKey: RESTORE_OPENING_KEY,
        masterKey: RESTORE_MASTER_KEY_TEXT,
        environment: "copy",
        selectedSourceId: reviewedId(Uint8Array.from([1])),
      },
      { oldBoxGone: true },
    );
  });

  it("does not replay an unconfirmed archive restore's completion for the confirmed one", async () => {
    const dir = mkdtempSync(join(tmpdir(), "waitron-setup-bucket-"));
    try {
      const operations = createSetupOperationStore(dir);
      const first = new Hono();
      mountSetup(
        first,
        {
          environment: "preproduction",
          operations,
          stageRestore: vi.fn(async () => {}),
          requestRestart: vi.fn(),
        },
        noopLog,
      );
      expect((await postRestore(first, Uint8Array.from([1]))).status).toBe(202);
      const hash = (await operations.read())?.requestHash;

      const restarted = new Hono();
      mountSetup(
        restarted,
        {
          environment: "preproduction",
          operations: createSetupOperationStore(dir),
          stageRestore: vi.fn(async () => {}),
          requestRestart: vi.fn(),
        },
        noopLog,
      );
      const confirmed = await postRestore(restarted, Uint8Array.from([1]), undefined, {
        oldBoxGone: "1",
      });
      expect(confirmed.status).toBe(409);
      expect(await confirmed.json()).toMatchObject({ error: { code: "setup.operation_conflict" } });
      expect((await operations.read())?.requestHash).toBe(hash);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("shares the setup latch with the archive restore", async () => {
    let release: () => void = () => {};
    const stageRestore = vi.fn(() => new Promise<void>((r) => (release = r)));
    const stageBucketRestore = vi.fn(async () => {});
    const app = new Hono();
    mountSetup(
      app,
      { environment: "preproduction", stageRestore, stageBucketRestore, requestRestart: vi.fn() },
      noopLog,
    );
    const archive = postRestore(app, Uint8Array.from([1]));
    await vi.waitFor(() => expect(stageRestore).toHaveBeenCalledOnce());
    const bucket = await postBucketRestore(app, bucketSource);
    expect(bucket.status).toBe(409);
    expect(await bucket.json()).toMatchObject({ error: { code: "setup.already_provisioning" } });
    expect(stageBucketRestore).not.toHaveBeenCalled();
    release();
    expect((await archive).status).toBe(202);
    await tick();
  });
});

/** `store`, except that saving an operation as complete fails. */
function completeFails(store: SetupOperationStore): SetupOperationStore {
  return {
    read: () => store.read(),
    run: (kind, hash, fn, hold) =>
      store.run(
        kind,
        hash,
        (operation) => fn({ ...operation, complete: () => Promise.reject(new Error("disk gone")) }),
        hold,
      ),
  };
}

describe("the restore routes restart only once their reply has been written", () => {
  const requestId = "3728e560-fbb2-41aa-8c2b-d21f3ce1ce92";
  const pointId = "9f41b8b8-b14e-472a-8eb4-f9259b80f0d1";
  const routes = [
    [
      "archive restore",
      (app: Hono, env: Record<string, unknown>) => postRestore(app, Uint8Array.from([1]), env),
    ],
    [
      "bucket restore",
      (app: Hono, env: Record<string, unknown>) => postBucketRestore(app, bucketSource, env),
    ],
    [
      "Cloud restore",
      (app: Hono, env: Record<string, unknown>) =>
        app.request(
          "/setup-api/cloud-recovery/restore",
          {
            method: "POST",
            headers: { "content-type": "application/json" },
            body: JSON.stringify({ pointId, masterKey: RESTORE_MASTER_KEY_TEXT }),
          },
          env,
        ),
    ],
  ] as const;
  const mountRestores = (operations: SetupOperationStore) => {
    const requestRestart = vi.fn();
    const app = new Hono();
    mountSetup(
      app,
      {
        environment: "preproduction",
        operations,
        stageRestore: vi.fn(async () => {}),
        stageBucketRestore: vi.fn(async () => {}),
        cloudRecovery: {
          binding: vi.fn(async () => ({ requestId, pointId })),
          restore: vi.fn(async () => {}),
        } as unknown as SetupDeps["cloudRecovery"],
        requestRestart,
      },
      noopLog,
    );
    return { app, requestRestart };
  };

  it.each(routes)("%s restarts only once its reply has been written", async (_route, post) => {
    const dir = mkdtempSync(join(tmpdir(), "waitron-setup-restore-written-"));
    try {
      const { app, requestRestart } = mountRestores(createSetupOperationStore(dir));
      const outgoing = new ServerResponse(new IncomingMessage(new Socket()));
      const response = await post(app, { outgoing });
      expect(response.status).toBe(202);
      await tick();
      expect(requestRestart).not.toHaveBeenCalled();
      outgoing.emit("finish");
      expect(requestRestart).toHaveBeenCalledTimes(1);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it.each(routes)(
    "%s still restarts, after the error reply is written, when the restore is staged but its setup record is not",
    async (_route, post) => {
      const dir = mkdtempSync(join(tmpdir(), "waitron-setup-restore-complete-fails-"));
      try {
        const { app, requestRestart } = mountRestores(
          completeFails(createSetupOperationStore(dir)),
        );
        const outgoing = new ServerResponse(new IncomingMessage(new Socket()));
        const response = await post(app, { outgoing });
        expect(response.ok).toBe(false);
        await tick();
        expect(requestRestart).not.toHaveBeenCalled();
        outgoing.emit("finish");
        expect(requestRestart).toHaveBeenCalledTimes(1);
      } finally {
        rmSync(dir, { recursive: true, force: true });
      }
    },
  );

  it("restarts a replayed Cloud restore only once its reply has been written", async () => {
    const dir = mkdtempSync(join(tmpdir(), "waitron-setup-cloud-replay-written-"));
    try {
      const [, , [, post]] = routes;
      expect((await post(mountRestores(createSetupOperationStore(dir)).app, {})).status).toBe(202);
      await tick();
      const { app, requestRestart } = mountRestores(createSetupOperationStore(dir));
      const outgoing = new ServerResponse(new IncomingMessage(new Socket()));
      const replay = await post(app, { outgoing });
      expect(replay.status).toBe(202);
      await tick();
      expect(requestRestart).not.toHaveBeenCalled();
      outgoing.emit("finish");
      expect(requestRestart).toHaveBeenCalledTimes(1);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});

describe("POST /setup-api/adopt — Finish joining: adopt + restart, sharing provision's latch", () => {
  it("persists adoption completion and answers no key", async () => {
    const dir = mkdtempSync(join(tmpdir(), "waitron-setup-adopt-operation-"));
    try {
      const operations = createSetupOperationStore(dir);
      const first = new Hono();
      mountSetup(first, makeAdoptDeps({ operations }).deps, noopLog);
      const response = await postAdopt(first);
      expect(await response.json()).not.toHaveProperty("breakGlassSecret");
      expect((await operations.read())?.data).toEqual({
        adopted: true,
        restarting: true,
      });
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("restarts only once Finish joining's reply has been written", async () => {
    const dir = mkdtempSync(join(tmpdir(), "waitron-setup-adopt-written-"));
    try {
      const app = new Hono();
      const { deps, requestRestart } = makeAdoptDeps({
        operations: createSetupOperationStore(dir),
      });
      mountSetup(app, deps, noopLog);
      const outgoing = new ServerResponse(new IncomingMessage(new Socket()));
      const response = await postAdopt(app, { outgoing });
      expect(response.status).toBe(200);
      await tick();
      expect(requestRestart).not.toHaveBeenCalled();
      outgoing.emit("finish");
      expect(requestRestart).toHaveBeenCalledTimes(1);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("still restarts, after the error reply is written, when the join is saved but its setup record is not", async () => {
    const dir = mkdtempSync(join(tmpdir(), "waitron-setup-adopt-complete-fails-"));
    try {
      const app = new Hono();
      const { deps, adopt, requestRestart } = makeAdoptDeps({
        operations: completeFails(createSetupOperationStore(dir)),
      });
      mountSetup(app, deps, noopLog);
      const outgoing = new ServerResponse(new IncomingMessage(new Socket()));
      const response = await postAdopt(app, { outgoing });
      expect(adopt).toHaveBeenCalledTimes(1);
      expect(response.ok).toBe(false);
      await tick();
      expect(requestRestart).not.toHaveBeenCalled();
      outgoing.emit("finish");
      expect(requestRestart).toHaveBeenCalledTimes(1);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("answers this box's own address, the one its join sent the main box", async () => {
    const app = new Hono();
    const { deps } = makeAdoptDeps({ advertisedOrigin: "https://waitron.local:8443" });
    mountSetup(app, deps, noopLog);
    const response = await postAdopt(app);
    expect(response.status).toBe(200);
    const contactUrl = ownContactUrl("https://waitron.local:8443", JOINED.identity.nodeId);
    expect(contactUrl).toBe("https://box-5555.waitron.local:8443");
    expect(await response.json()).toEqual({
      adopted: true,
      restarting: true,
      contactUrl,
    });
  });

  it("answers no address for the label when the box's origin is loopback", async () => {
    const app = new Hono();
    const { deps } = makeAdoptDeps({ advertisedOrigin: "http://localhost:5191" });
    mountSetup(app, deps, noopLog);
    const response = await postAdopt(app);
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({
      adopted: true,
      restarting: true,
    });
  });

  it("adopts a venue: 200, hands adopt the approved join, defers the restart", async () => {
    const app = new Hono();
    const { deps, adopt, requestRestart } = makeAdoptDeps();
    mountSetup(app, deps, noopLog);

    const res = await postAdopt(app);
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({
      adopted: true,
      restarting: true,
    });

    expect(adopt).toHaveBeenCalledTimes(1);
    expect(adopt).toHaveBeenCalledWith(JOINED, expect.anything());

    expect(requestRestart).not.toHaveBeenCalled();
    await tick();
    expect(requestRestart).toHaveBeenCalledTimes(1);
  });

  it("maps a mirror.bundle_fetch_failed from adopt to HTTP 502", async () => {
    const app = new Hono();
    const adopt = vi.fn(async () => {
      throw new AppError("mirror.bundle_fetch_failed", {});
    });
    const { deps, requestRestart } = makeAdoptDeps({ adopt });
    mountSetup(app, deps, noopLog);

    const res = await postAdopt(app);
    expect(res.status).toBe(502);
    expect(await res.json()).toEqual({
      error: { code: "mirror.bundle_fetch_failed", params: {} },
    });
    await tick();
    expect(requestRestart).not.toHaveBeenCalled(); // a failed fetch never restarts
  });

  it("maps a mirror.vault_not_empty from adopt to HTTP 409", async () => {
    const app = new Hono();
    const adopt = vi.fn(async () => {
      throw new AppError("mirror.vault_not_empty", {});
    });
    const { deps, requestRestart } = makeAdoptDeps({ adopt });
    mountSetup(app, deps, noopLog);

    const res = await postAdopt(app);
    expect(res.status).toBe(409);
    expect(await res.json()).toEqual({
      error: { code: "mirror.vault_not_empty", params: {} },
    });
    await tick();
    expect(requestRestart).not.toHaveBeenCalled();
  });

  it("maps a mirror.vault_key_differs from adopt to HTTP 409", async () => {
    const app = new Hono();
    const adopt = vi.fn(async () => {
      throw new AppError("mirror.vault_key_differs", {});
    });
    const { deps, requestRestart } = makeAdoptDeps({ adopt });
    mountSetup(app, deps, noopLog);

    const res = await postAdopt(app);
    expect(res.status).toBe(409);
    expect(await res.json()).toEqual({
      error: { code: "mirror.vault_key_differs", params: {} },
    });
    await tick();
    expect(requestRestart).not.toHaveBeenCalled();
  });

  it.each([
    [
      "mirror.environment_mismatch",
      new AppError("mirror.environment_mismatch", {
        expected: "production",
        actual: "preproduction",
      }),
    ],
    ["provisioning.second_venue", new AppError("provisioning.second_venue", {})],
    [
      "provisioning.foreign_taxpayer",
      new AppError("provisioning.foreign_taxpayer", { database: "venue.db" }),
    ],
  ])("maps a %s clash from adopt to HTTP 409, restarting nothing", async (_code, error) => {
    const app = new Hono();
    const adopt = vi.fn(async () => {
      throw error;
    });
    const { deps, requestRestart } = makeAdoptDeps({ adopt });
    mountSetup(app, deps, noopLog);

    const res = await postAdopt(app);
    expect(res.status).toBe(409);
    expect(await res.json()).toEqual({ error: { code: error.code, params: error.params } });
    await tick();
    expect(requestRestart).not.toHaveBeenCalled();
  });

  it("latches out a second concurrent adopt with 409 while the first is in flight", async () => {
    const app = new Hono();
    let release!: () => void;
    const pending = new Promise<void>((resolve) => {
      release = resolve;
    });
    const adopt = vi.fn(() => pending);
    const { deps } = makeAdoptDeps({ adopt });
    mountSetup(app, deps, noopLog);

    const first = postAdopt(app);
    await vi.waitFor(() => expect(adopt).toHaveBeenCalled()); // the first holds the shared latch

    const second = await postAdopt(app);
    expect(second.status).toBe(409);
    expect(await second.json()).toEqual({
      error: { code: "setup.already_provisioning", params: {} },
    });
    expect(adopt).toHaveBeenCalledTimes(1); // the second never reached adopt

    release();
    expect((await first).status).toBe(200);
    await tick();
  });

  it("resets the latch after a FAILED adopt so a retry is accepted (no operation store)", async () => {
    const app = new Hono();
    const adopt = vi
      .fn()
      .mockRejectedValueOnce(new Error("transient boom"))
      .mockResolvedValueOnce(undefined);
    const { deps, requestRestart } = makeAdoptDeps({ adopt });
    mountSetup(app, deps, noopLog);

    const first = await postAdopt(app);
    expect(first.status).toBe(500); // a non-AppError adopt fault → opaque server.internal
    await tick();
    expect(requestRestart).not.toHaveBeenCalled();

    const second = await postAdopt(app);
    expect(second.status).toBe(200);
    await tick();
    expect(requestRestart).toHaveBeenCalledTimes(1);
  });

  it("keeps the latch SET after a SUCCESSFUL adopt — a second POST is 409 while the box restarts", async () => {
    const app = new Hono();
    const { deps, adopt } = makeAdoptDeps();
    mountSetup(app, deps, noopLog);

    const first = await postAdopt(app);
    expect(first.status).toBe(200);
    await tick(); // let the deferred restart fire; the latch stays set

    const second = await postAdopt(app);
    expect(second.status).toBe(409);
    expect(await second.json()).toEqual({
      error: { code: "setup.already_provisioning", params: {} },
    });
    expect(adopt).toHaveBeenCalledTimes(1);
  });

  // Pins that provision and adopt share ONE latch, in both directions; same-route tests cannot tell
  // one shared latch from two independent ones.
  it("shares the one-shot latch across routes: provision in flight blocks adopt, and adopt blocks provision", async () => {
    // provision in flight → a concurrent adopt is refused 409
    {
      const app = new Hono();
      let release!: (v: VenueResult) => void;
      const pending = new Promise<VenueResult>((resolve) => {
        release = resolve;
      });
      const provision = vi.fn(() => pending);
      const adopt = vi.fn(async () => undefined);
      const { deps } = makeDeps({ provision, ...joinedDeps(adopt) });
      mountSetup(app, deps, noopLog);

      const first = postProvision(app, demoBody());
      await tick(); // the provision holds the shared latch
      const blocked = await postAdopt(app);
      expect(blocked.status).toBe(409);
      expect(await blocked.json()).toEqual({
        error: { code: "setup.already_provisioning", params: {} },
      });
      expect(adopt).not.toHaveBeenCalled(); // the shared latch refused it synchronously

      release(makeVenueResult());
      expect((await first).status).toBe(200);
      await tick();
    }

    // adopt in flight → a concurrent provision is refused 409 (the reverse direction)
    {
      const app = new Hono();
      let release!: () => void;
      const pending = new Promise<void>((resolve) => {
        release = resolve;
      });
      const adopt = vi.fn(() => pending);
      const { deps, provision } = makeDeps(joinedDeps(adopt));
      mountSetup(app, deps, noopLog);

      const first = postAdopt(app);
      await vi.waitFor(() => expect(adopt).toHaveBeenCalled()); // the adopt holds the shared latch
      const blocked = await postProvision(app, demoBody());
      expect(blocked.status).toBe(409);
      expect(await blocked.json()).toEqual({
        error: { code: "setup.already_provisioning", params: {} },
      });
      expect(provision).not.toHaveBeenCalled(); // the shared latch refused it synchronously

      release();
      expect((await first).status).toBe(200);
      await tick();
    }
  });

  it("answers 503 setup.not_ready when the adopt dep is unwired", async () => {
    const app = new Hono();
    const { deps, adopt } = makeAdoptDeps({ adopt: undefined });
    mountSetup(app, deps, noopLog);

    const res = await postAdopt(app);
    expect(res.status).toBe(503);
    expect(await res.json()).toEqual({ error: { code: "setup.not_ready", params: {} } });
    expect(adopt).not.toHaveBeenCalled();
  });

  it("answers 503 setup.not_ready when requestRestart is unwired (the other gate arm)", async () => {
    const app = new Hono();
    const { deps, adopt } = makeAdoptDeps({ requestRestart: undefined });
    mountSetup(app, deps, noopLog);

    const res = await postAdopt(app);
    expect(res.status).toBe(503);
    expect(await res.json()).toEqual({ error: { code: "setup.not_ready", params: {} } });
    expect(adopt).not.toHaveBeenCalled();
  });

  describe("a refused adopt and the recorded setup operation", () => {
    const conflict = { error: { code: "setup.operation_conflict", params: {} } };
    const recordPath = (dir: string): string => join(dir, "flows/setup/operation.json");
    const CLOUD_POINT_ID = "9f41b8b8-b14e-472a-8eb4-f9259b80f0d1";

    it("after a refusal before adopt's first write, drops the record so a resend adopts", async () => {
      const dir = mkdtempSync(join(tmpdir(), "waitron-setup-adopt-refused-"));
      try {
        const adopt = vi
          .fn<AdoptJoined>()
          .mockRejectedValueOnce(new AppError("mirror.bundle_fetch_failed", {}))
          .mockResolvedValueOnce(undefined);
        const app = new Hono();
        const { deps, requestRestart } = makeAdoptDeps({
          adopt,
          operations: createSetupOperationStore(dir),
        });
        mountSetup(app, deps, noopLog);

        const refused = await postAdopt(app);
        expect(refused.status).toBe(502);
        expect((await refused.json()).error.code).toBe("mirror.bundle_fetch_failed");
        expect(existsSync(recordPath(dir))).toBe(false);
        await tick();
        expect(requestRestart).not.toHaveBeenCalled();

        const resent = await postAdopt(app);
        expect(await resent.json()).not.toEqual(conflict);
        expect(resent.status).toBe(200);
        await tick();
        expect(requestRestart).toHaveBeenCalledTimes(1);
      } finally {
        rmSync(dir, { recursive: true, force: true });
      }
    });

    it.each([
      ["provision", (app: Hono) => postProvision(app, demoBody()), 200],
      ["restore", (app: Hono) => postRestore(app, Uint8Array.from([1])), 202],
      ["restore-bucket", (app: Hono) => postBucketRestore(app, bucketSource), 202],
      [
        "cloud-recovery/restore",
        (app: Hono) =>
          app.request("/setup-api/cloud-recovery/restore", {
            method: "POST",
            headers: { "content-type": "application/json" },
            body: JSON.stringify({ pointId: CLOUD_POINT_ID, masterKey: RESTORE_MASTER_KEY_TEXT }),
          }),
        202,
      ],
    ] as const)(
      "after a refused adopt, %s is not refused as a conflicting operation",
      async (_route, post, status) => {
        const dir = mkdtempSync(join(tmpdir(), "waitron-setup-adopt-refused-other-"));
        try {
          const app = new Hono();
          const { deps, requestRestart } = makeDeps({
            operations: createSetupOperationStore(dir),
            ...joinedDeps(
              vi.fn(async () => {
                throw new AppError("mirror.bundle_fetch_failed", {});
              }),
            ),
            stageRestore: vi.fn(async () => {}),
            stageBucketRestore: vi.fn(async () => {}),
            cloudRecovery: {
              binding: vi.fn(async () => ({
                requestId: "3728e560-fbb2-41aa-8c2b-d21f3ce1ce92",
                pointId: CLOUD_POINT_ID,
              })),
              restore: vi.fn(async () => {}),
            } as unknown as SetupDeps["cloudRecovery"],
          });
          mountSetup(app, deps, noopLog);

          expect((await postAdopt(app)).status).toBe(502);
          await tick();
          expect(requestRestart).not.toHaveBeenCalled();

          const next = await post(app);
          expect(await next.json()).not.toEqual(conflict);
          expect(next.status).toBe(status);
          await tick();
          expect(requestRestart).toHaveBeenCalledTimes(1);
        } finally {
          rmSync(dir, { recursive: true, force: true });
        }
      },
    );

    it("refuses the same request resent after adopt failed past its first write, leaving the record untouched", async () => {
      const dir = mkdtempSync(join(tmpdir(), "waitron-setup-adopt-half-resend-"));
      try {
        const operations = createSetupOperationStore(dir);
        let markWritten!: () => void;
        const written = new Promise<void>((resolve) => {
          markWritten = resolve;
        });
        let release!: () => void;
        const pending = new Promise<void>((resolve) => {
          release = resolve;
        });
        const adopt = vi.fn(async (_joined: JoinedBox, hooks: AdoptHooks) => {
          await hooks.beforeFirstWrite("preproduction");
          markWritten();
          await pending;
          throw new AppError("mirror.bundle_fetch_failed", {});
        });
        const app = new Hono();
        const { deps, requestRestart } = makeAdoptDeps({ adopt, operations });
        mountSetup(app, deps, noopLog);
        const readStatus = async (remoteAddress: string) => {
          const response = await app.request(
            "/setup-api/status",
            {},
            { incoming: { socket: { remoteAddress } } },
          );
          expect(response.status).toBe(200);
          return response.json();
        };

        const first = postAdopt(app);
        try {
          await Promise.race([written, first]);
          const running = await readStatus("127.0.0.1");
          expect(running).toMatchObject({ operation: { kind: "adopt", phase: "venue_committed" } });
          expect(running).not.toHaveProperty("interruptedAdopt");
        } finally {
          release();
          await first;
        }
        expect((await first).status).toBe(502);
        expect(await readStatus("192.0.2.2")).not.toHaveProperty("interruptedAdopt");
        expect(await readStatus("127.0.0.1")).toHaveProperty("interruptedAdopt", {
          contactUrl: "https://box-5555.waitron.local:8443",
        });
        const before = readFileSync(recordPath(dir), "utf8");

        const resent = await postAdopt(app);
        expect(resent.status).toBe(409);
        expect(await resent.json()).toEqual({
          error: { code: "setup.adopt_incomplete", params: {} },
        });
        expect(adopt).toHaveBeenCalledOnce();
        expect(readFileSync(recordPath(dir), "utf8")).toBe(before);
        await tick();
        expect(requestRestart).not.toHaveBeenCalled();

        const again = await postAdopt(app);
        expect((await again.json()).error.code).toBe("setup.adopt_incomplete");

        const status = (await (await app.request("/setup-api/status")).json()) as {
          operation?: { kind: string; phase: string };
        };
        expect(status.operation?.kind).toBe("adopt");
        expect(status.operation?.phase).toBe("venue_committed");
      } finally {
        rmSync(dir, { recursive: true, force: true });
      }
    });
  });

  it("answers adopt's refusal on a database stamped for another environment with 409", async () => {
    const adopt = vi.fn(async () => {
      throw new AppError("deployment.already_stamped", {
        stamped: "production",
        requested: "preproduction",
      });
    });
    const app = new Hono();
    mountSetup(app, makeAdoptDeps({ adopt }).deps, noopLog);

    const response = await postAdopt(app);
    expect(response.status).toBe(409);
    expect((await response.json()).error.code).toBe("deployment.already_stamped");
  });
});

describe("setup routes — remaining refusals and resumption paths", () => {
  /** Starts a provision whose `provision` step waits until `release` is called, so the shared latch
   * stays set while another route is tried. */
  async function provisionInFlight(overrides: Partial<SetupDeps> = {}) {
    let release!: (v: VenueResult) => void;
    const pending = new Promise<VenueResult>((resolve) => {
      release = resolve;
    });
    const app = new Hono();
    const made = makeDeps({ provision: vi.fn(() => pending), ...overrides });
    mountSetup(app, made.deps, noopLog);
    const first = postProvision(app, demoBody());
    await tick();
    const finish = async () => {
      release(makeVenueResult());
      expect((await first).status).toBe(200);
      await tick();
    };
    return { app, finish, ...made };
  }

  const busy = { error: { code: "setup.already_provisioning", params: {} } };
  const notReady = { error: { code: "setup.not_ready", params: {} } };
  const invalid = (field: string) => ({
    error: { code: "setup.request_invalid", params: { field } },
  });

  it("marks the status of a development-mode box", async () => {
    const app = new Hono();
    mountSetup(app, { environment: "preproduction", devMode: true }, noopLog);
    expect(await (await app.request("/setup-api/status")).json()).toEqual({
      provisioned: false,
      environment: "preproduction",
      developmentMode: true,
      needs: ["venue"],
    });
  });

  it.each([
    ["an unexpected failure", new Error("disk unavailable")],
    [
      "a refusal other than a conflicting operation",
      new AppError("setup.already_provisioning", {}),
    ],
  ])("does not report a status when reading setup progress hits %s", async (_label, failure) => {
    const app = new Hono();
    mountSetup(
      app,
      {
        environment: "preproduction",
        operations: { read: () => Promise.reject(failure), run: vi.fn() },
      },
      noopLog,
    );
    expect((await app.request("/setup-api/status")).status).toBe(500);
  });

  it.each(["admin.firstNames", "admin.lastNames"] as const)(
    "refuses a %s that is not text",
    async (field) => {
      const app = new Hono();
      const { deps, provision } = makeDeps();
      mountSetup(app, deps, noopLog);
      const body = demoBody();
      asRec(asRec(body.venue).admin)[field.slice("admin.".length)] = 42;

      const res = await postProvision(app, body);

      expect(res.status).toBe(400);
      expect(await res.json()).toEqual(invalid(field));
      expect(provision).not.toHaveBeenCalled();
    },
  );

  it("refuses a province the country does not have", async () => {
    const app = new Hono();
    const { deps, provision } = makeDeps();
    mountSetup(app, deps, noopLog);
    const body = demoBody();
    asRec(body.venue).province = "Atlantis";

    const res = await postProvision(app, body);

    expect(res.status).toBe(400);
    expect(await res.json()).toEqual(invalid("province"));
    expect(provision).not.toHaveBeenCalled();
  });

  it("refuses an invoice language the country does not offer", async () => {
    const app = new Hono();
    const { deps, provision } = makeDeps();
    mountSetup(app, deps, noopLog);
    const body = demoBody();
    asRec(body.venue).invoiceLocales = ["es-ES", "fr-FR"];

    const res = await postProvision(app, body);

    expect(res.status).toBe(400);
    expect(await res.json()).toEqual(invalid("invoiceLocales"));
    expect(provision).not.toHaveBeenCalled();
  });

  it.each<[string, Record<string, string>, string[]]>([
    ["Spanish for Barcelona, whose receipts are fixed in Catalan", BARCELONA, ["es-ES"]],
    ["English, which the country does not offer", {}, ["en-GB"]],
    ["two receipt languages", BARCELONA, ["es-ES", "ca-ES"]],
    ["two receipt languages outside Catalonia", {}, ["es-ES", "gl-ES"]],
  ])("refuses %s", async (_label, place, invoiceLocales) => {
    const app = new Hono();
    const { deps, provision } = makeDeps();
    mountSetup(app, deps, noopLog);
    const body = demoBody();
    Object.assign(asRec(body.venue), place, { invoiceLocales });

    const res = await postProvision(app, body);

    expect(res.status).toBe(400);
    expect(await res.json()).toEqual(invalid("invoiceLocales"));
    expect(provision).not.toHaveBeenCalled();
  });

  it.each<[string, Record<string, string>, string[]]>([
    ["Barcelona in Catalan", BARCELONA, ["ca-ES"]],
    ["Madrid in Basque", {}, ["eu-ES"]],
  ])("accepts %s as the one receipt language", async (_label, place, invoiceLocales) => {
    const app = new Hono();
    const { deps, provisionRequests } = makeDeps();
    mountSetup(app, deps, noopLog);
    const body = demoBody();
    Object.assign(asRec(body.venue), place, { invoiceLocales });

    const res = await postProvision(app, body);

    expect(res.status).toBe(200);
    expect(provisionRequests.map((req) => req.venue.invoiceLocales)).toEqual([invoiceLocales]);
  });

  it.each<[string, Record<string, unknown>]>([
    [
      "a configuration-import flag that is not true or false",
      { ...demoBody(), configurationImport: "yes" },
    ],
    ["a configuration import on a demo venue", { ...demoBody(), configurationImport: true }],
    ["a configuration import on a prepared venue", { ...prepareBody(), configurationImport: true }],
  ])("refuses %s", async (_label, body) => {
    const app = new Hono();
    const { deps, provision } = makeDeps();
    mountSetup(app, deps, noopLog);

    const res = await postProvision(app, body);

    expect(res.status).toBe(400);
    expect(await res.json()).toEqual(invalid("configurationImport"));
    expect(provision).not.toHaveBeenCalled();
  });

  it.each<[string, Record<string, unknown>]>([
    [
      "a new-taxpayer flag that is not true or false",
      { ...liveBody(), aeatCert: CERT, configurationImport: true, newTaxpayer: "yes" },
    ],
    [
      "a new taxpayer without a configuration import",
      { ...liveBody(), aeatCert: CERT, newTaxpayer: true },
    ],
    ["a new taxpayer on a demo venue", { ...demoBody(), newTaxpayer: true }],
    ["a new taxpayer on a prepared venue", { ...prepareBody(), newTaxpayer: true }],
  ])("refuses %s", async (_label, body) => {
    const app = new Hono();
    const { deps, provision } = makeDeps();
    mountSetup(app, deps, noopLog);

    const res = await postProvision(app, body);

    expect(res.status).toBe(400);
    expect(await res.json()).toEqual(invalid("newTaxpayer"));
    expect(provision).not.toHaveBeenCalled();
  });

  it.each<[string, Record<string, unknown>, boolean]>([
    ["a new taxpayer's import", { newTaxpayer: true }, true],
    ["a same-taxpayer import", {}, false],
    ["an explicitly same-taxpayer import", { newTaxpayer: false }, false],
  ])("carries %s through to provision", async (_label, flag, expected) => {
    const app = new Hono();
    const { deps, provisionRequests } = makeDeps();
    mountSetup(app, deps, noopLog);

    const res = await postProvision(app, {
      ...liveBody(),
      aeatCert: CERT,
      configurationImport: true,
      ...flag,
    });

    expect(res.status).toBe(200);
    expect(provisionRequests[0]!.newTaxpayer).toBe(expected);
    await tick();
  });

  it("carries a live venue's configuration import through and clears the staged archive once published", async () => {
    const app = new Hono();
    const clearConfiguration = vi.fn(async () => {});
    const { deps, provisionRequests, persistTrading } = makeDeps({ clearConfiguration });
    mountSetup(app, deps, noopLog);

    const res = await postProvision(app, {
      ...liveBody(),
      aeatCert: CERT,
      configurationImport: true,
    });

    expect(res.status).toBe(200);
    expect(provisionRequests[0]!.configurationImport).toBe(true);
    expect(clearConfiguration).toHaveBeenCalledOnce();
    expect(clearConfiguration.mock.invocationCallOrder[0]).toBeGreaterThan(
      persistTrading.mock.invocationCallOrder[0]!,
    );
    await tick();
  });

  it("refuses to activate a production venue when this box cannot check fiscal readiness", async () => {
    const app = new Hono();
    const { deps, provision } = makeDeps({ assertFiscalReady: undefined });
    mountSetup(app, deps, noopLog);

    const res = await postProvision(app, { ...liveBody(), aeatCert: CERT });

    expect(res.status).toBe(409);
    expect(await res.json()).toEqual({
      error: { code: "setup.fiscal_test_required", params: { module: "verifactu" } },
    });
    expect(provision).not.toHaveBeenCalled();
  });

  it("does not publish the trading configuration again when resuming after publishing began", async () => {
    const dir = mkdtempSync(join(tmpdir(), "waitron-setup-api-publish-resume-"));
    const body = demoBody();
    const requestHash = createHash("sha256").update(JSON.stringify(body)).digest("hex");
    try {
      const operations = createSetupOperationStore(dir);
      await expect(
        operations.run("provision", requestHash, async (operation) => {
          await operation.advance("publishing", { result: makeVenueResult() });
          throw new Error("process stopped before the restart");
        }),
      ).rejects.toThrow("process stopped");

      const app = new Hono();
      const resumed = makeDeps({ operations });
      mountSetup(app, resumed.deps, noopLog);

      const res = await postProvision(app, body);

      expect(res.status).toBe(200);
      expect(await res.json()).toEqual({ provisioned: true, restarting: true });
      expect(resumed.provision).not.toHaveBeenCalled();
      expect(resumed.persistTrading).not.toHaveBeenCalled();
      expect((await operations.read())?.phase).toBe("complete");
      await tick();
      expect(resumed.requestRestart).toHaveBeenCalledOnce();
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  describe("POST /setup-api/fiscal-test", () => {
    const postFiscalTest = (app: Hono, body: unknown) =>
      app.request("/setup-api/fiscal-test", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(body),
      });

    it("answers not ready when this box cannot run a fiscal test", async () => {
      const app = new Hono();
      mountSetup(app, makeDeps({ runFiscalTest: undefined }).deps, noopLog);

      const res = await postFiscalTest(app, { ...liveBody(), aeatCert: CERT });

      expect(res.status).toBe(503);
      expect(await res.json()).toEqual(notReady);
    });

    it.each<[string, boolean, Record<string, unknown>]>([
      ["a demo venue", false, demoBody()],
      ["a live venue on a development box", true, liveBody()],
    ])(
      "refuses a fiscal test for %s, which would not file for real",
      async (_label, devMode, body) => {
        const runFiscalTest = vi.fn();
        const app = new Hono();
        mountSetup(app, makeDeps({ runFiscalTest, devMode }).deps, noopLog);

        const res = await postFiscalTest(app, body);

        expect(res.status).toBe(400);
        expect(await res.json()).toEqual(invalid("mode"));
        expect(runFiscalTest).not.toHaveBeenCalled();
      },
    );

    it("refuses a fiscal test while a provision is in flight", async () => {
      const runFiscalTest = vi.fn();
      const { app, finish } = await provisionInFlight({ runFiscalTest });

      const res = await postFiscalTest(app, { ...liveBody(), aeatCert: CERT });

      expect(res.status).toBe(409);
      expect(await res.json()).toEqual(busy);
      expect(runFiscalTest).not.toHaveBeenCalled();
      await finish();
    });

    it("allows another fiscal test once the previous one has finished", async () => {
      const runFiscalTest = vi.fn().mockResolvedValue({ status: "rejected" });
      const app = new Hono();
      mountSetup(app, makeDeps({ runFiscalTest }).deps, noopLog);
      const body = { ...liveBody(), aeatCert: CERT };

      expect((await postFiscalTest(app, body)).status).toBe(200);
      const again = await postFiscalTest(app, body);

      expect(again.status).toBe(200);
      expect(await again.json()).toEqual({ status: "rejected" });
      expect(runFiscalTest).toHaveBeenCalledTimes(2);
    });
  });

  it("drops a failed adoption's record, and the same request retried completes", async () => {
    const dir = mkdtempSync(join(tmpdir(), "waitron-setup-adopt-retry-"));
    try {
      const operations = createSetupOperationStore(dir);
      const failing = new Hono();
      mountSetup(
        failing,
        makeAdoptDeps({
          operations,
          adopt: vi.fn(async () => {
            throw new AppError("mirror.bundle_fetch_failed", {});
          }),
        }).deps,
        noopLog,
      );
      expect((await postAdopt(failing)).status).toBe(502);
      expect(await operations.read()).toBeNull();

      const retry = new Hono();
      const next = makeAdoptDeps({ operations });
      mountSetup(retry, next.deps, noopLog);
      expect((await postAdopt(retry)).status).toBe(200);
      expect(next.adopt).toHaveBeenCalledOnce();
      expect((await operations.read())?.phase).toBe("complete");
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  describe("POST /setup-api/restore", () => {
    const restoreDeps = () => ({
      environment: "preproduction" as const,
      stageRestore: vi.fn(async () => {}),
      requestRestart: vi.fn(),
    });

    it.each(["stageRestore", "requestRestart"] as const)(
      "answers not ready when %s is not wired",
      async (missing) => {
        const deps = { ...restoreDeps(), [missing]: undefined };
        const app = new Hono();
        mountSetup(app, deps, noopLog);

        const res = await postRestore(app, Uint8Array.from([1]));

        expect(res.status).toBe(503);
        expect(await res.json()).toEqual(notReady);
      },
    );

    it("refuses a restore while a provision is in flight", async () => {
      const stageRestore = vi.fn(async () => {});
      const { app, finish } = await provisionInFlight({ stageRestore });

      const res = await postRestore(app, Uint8Array.from([1]));

      expect(res.status).toBe(409);
      expect(await res.json()).toEqual(busy);
      expect(stageRestore).not.toHaveBeenCalled();
      await finish();
    });

    it.each<[string, (file: object) => Record<string, unknown>, string]>([
      ["no file", () => ({ masterKey: RESTORE_MASTER_KEY_TEXT }), "file"],
      [
        "a file outside the drive",
        (file) => ({
          file: { ...file, path: `../sdb1/${(file as { path: string }).path}` },
          masterKey: RESTORE_MASTER_KEY_TEXT,
          selectedSourceId: reviewedId(Uint8Array.from([1])),
        }),
        "file",
      ],
      ["no master key", (file) => ({ file }), "masterKey"],
      [
        "no reviewed copy",
        (file) => ({ file, masterKey: RESTORE_MASTER_KEY_TEXT }),
        "selectedSourceId",
      ],
      [
        "an empty reviewed copy's id",
        (file) => ({ file, masterKey: RESTORE_MASTER_KEY_TEXT, selectedSourceId: "" }),
        "selectedSourceId",
      ],
      [
        "a reviewed copy's id over 4,096 bytes",
        (file) => ({
          file,
          masterKey: RESTORE_MASTER_KEY_TEXT,
          selectedSourceId: "a".repeat(4097),
        }),
        "selectedSourceId",
      ],
      [
        "a backup key in place of the master key",
        (file) => ({ file, recoveryKey: "a backup key" }),
        "body",
      ],
      [
        "an environment, as an older page sent",
        (file) => ({ file, masterKey: RESTORE_MASTER_KEY_TEXT, environment: "production" }),
        "body",
      ],
      [
        "an oldBoxGone that is not 0 or 1",
        (file) => ({
          file,
          masterKey: RESTORE_MASTER_KEY_TEXT,
          oldBoxGone: "yes",
        }),
        "oldBoxGone",
      ],
      [
        "a key the route does not take",
        (file) => ({
          file,
          masterKey: RESTORE_MASTER_KEY_TEXT,
          extra: "x",
        }),
        "body",
      ],
    ])("refuses a drive restore with %s without staging", async (_label, body, field) => {
      const dir = mkdtempSync(join(tmpdir(), "setup-restore-drive-"));
      try {
        const root = join(dir, "drives");
        const staging = join(dir, "scratch");
        const file = await placeOnDrive(root, sealedRestore(Uint8Array.from([1])));
        mkdirSync(staging);
        const deps = restoreDeps();
        const app = new Hono();
        mountSetup(app, { ...deps, receiveArchive: receiveRestoreArchive(staging, root) }, noopLog);
        const res = await app.request("/setup-api/restore", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify(body(file)),
        });
        expect(res.status).toBe(400);
        expect(await res.json()).toEqual(invalid(field));
        expect(deps.stageRestore).not.toHaveBeenCalled();
        expect(await readdir(staging)).toEqual([]);
        expect(readFileSync(join(root, file.drive, file.path))).toEqual(
          sealedRestore(Uint8Array.from([1])),
        );
      } finally {
        rmSync(dir, { recursive: true, force: true });
      }
    });

    it.each<[string, Record<string, unknown>, string]>([
      ["no master key", {}, "masterKey"],
      ["no reviewed copy", { masterKey: RESTORE_MASTER_KEY_TEXT }, "selectedSourceId"],
      [
        "an environment, as an older page sent",
        { masterKey: RESTORE_MASTER_KEY_TEXT, environment: "production" },
        "body",
      ],
      [
        "an oldBoxGone that is not 0 or 1",
        { masterKey: RESTORE_MASTER_KEY_TEXT, oldBoxGone: "yes" },
        "oldBoxGone",
      ],
      [
        "recovery details that do not parse",
        {
          masterKey: RESTORE_MASTER_KEY_TEXT,
          recoveryOperation: "not json",
        },
        "recoveryOperation",
      ],
    ])("checks a drive restore's %s before copying the file", async (_label, fields, field) => {
      const dir = mkdtempSync(join(tmpdir(), "setup-restore-drive-check-"));
      try {
        const root = join(dir, "drives");
        // A file where the staging folder should be, so any attempt to copy answers differently.
        const staging = join(dir, "scratch");
        const file = await placeOnDrive(root, sealedRestore(Uint8Array.from([1])));
        writeFileSync(staging, "");
        const deps = restoreDeps();
        const app = new Hono();
        mountSetup(app, { ...deps, receiveArchive: receiveRestoreArchive(staging, root) }, noopLog);
        const res = await app.request("/setup-api/restore", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ file, ...fields }),
        });
        expect([res.status, await res.json()]).toEqual([400, invalid(field)]);
        expect(deps.stageRestore).not.toHaveBeenCalled();
        expect(readFileSync(staging, "utf8")).toBe("");
      } finally {
        rmSync(dir, { recursive: true, force: true });
      }
    });

    it("answers a drive file that is no longer on the stick as restore.drive_file_unreadable", async () => {
      const dir = mkdtempSync(join(tmpdir(), "setup-restore-drive-gone-"));
      try {
        const root = join(dir, "drives");
        const staging = join(dir, "scratch");
        const name = backupArchiveKey(new Date("2026-06-01T10:00:00Z"), {
          nodeId: "d0000000-0000-4000-8000-000000000001",
        });
        mkdirSync(join(root, "sda1"), { recursive: true });
        const deps = { ...restoreDeps(), recoveryOperationPath: "/run/recovery-operation.json" };
        const app = new Hono();
        mountSetup(app, { ...deps, receiveArchive: receiveRestoreArchive(staging, root) }, noopLog);
        const res = await app.request("/setup-api/restore", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({
            file: { drive: "sda1", path: name },
            masterKey: RESTORE_MASTER_KEY_TEXT,
            selectedSourceId: reviewedId(Uint8Array.from([1])),
          }),
        });
        expect([res.status, await res.json()]).toEqual([
          409,
          { error: { code: "restore.drive_file_unreadable", params: {} } },
        ]);
        expect(deps.stageRestore).not.toHaveBeenCalled();
      } finally {
        rmSync(dir, { recursive: true, force: true });
      }
    });

    it("blocks provisioning while a restore is being staged", async () => {
      let release!: () => void;
      const held = new Promise<void>((resolve) => (release = resolve));
      const app = new Hono();
      const stageRestore = vi.fn(() => held);
      const { deps, provision } = makeDeps({ stageRestore });
      mountSetup(app, deps, noopLog);

      const restoring = postRestore(app, Uint8Array.from([1]));
      await vi.waitFor(() => expect(stageRestore).toHaveBeenCalledOnce());
      const provisionResponse = await postProvision(app, demoBody());

      expect(provisionResponse.status).toBe(409);
      expect(await provisionResponse.json()).toEqual(busy);
      expect(provision).not.toHaveBeenCalled();
      release();
      expect((await restoring).status).toBe(202);
      await tick();
    });

    it.each([false, true])("stages an archive on an installed box: %s", async (installed) => {
      const deps = restoreDeps();
      if (installed)
        deps.stageRestore.mockRejectedValue(
          new AppError("box_host.failed", { reason: "host_failed" }),
        );
      const app = new Hono();
      mountSetup(
        app,
        {
          ...deps,
          ...(installed ? { installationOrigin: "usb", writeDiskMasterKey: async () => {} } : {}),
        },
        noopLog,
      );
      const res = await postRestore(app, Uint8Array.from([4, 5]));
      expect(res.status).toBe(installed ? 502 : 202);
      if (!installed) expect(await res.json()).toEqual({ restoreStaged: true, restarting: true });
      expect(deps.stageRestore).toHaveBeenCalledWith(
        {
          kind: "archive-file",
          artifactPath: COPIED_DRIVE_FILE,
          signal: expect.any(AbortSignal),
          recoveryKey: RESTORE_OPENING_KEY,
          masterKey: RESTORE_MASTER_KEY_TEXT,
          environment: "copy",
          selectedSourceId: reviewedId(Uint8Array.from([4, 5])),
        },
        { oldBoxGone: false, ...(installed ? { masterKey: RESTORE_MASTER_KEY_TEXT } : {}) },
      );
      await tick();
      expect(deps.requestRestart).toHaveBeenCalledTimes(installed ? 0 : 1);
    });

    it("answers a repeated restore after a restart without staging it again", async () => {
      const dir = mkdtempSync(join(tmpdir(), "waitron-setup-restore-replay-"));
      try {
        const first = new Hono();
        mountSetup(
          first,
          { ...restoreDeps(), operations: createSetupOperationStore(dir) },
          noopLog,
        );
        expect((await postRestore(first, Uint8Array.from([1, 2, 3]))).status).toBe(202);

        const next = restoreDeps();
        const restarted = new Hono();
        mountSetup(restarted, { ...next, operations: createSetupOperationStore(dir) }, noopLog);
        const replay = await postRestore(restarted, Uint8Array.from([1, 2, 3]));

        expect(replay.status).toBe(202);
        expect(await replay.json()).toEqual({ restoreStaged: true, restarting: true });
        expect(next.stageRestore).not.toHaveBeenCalled();
      } finally {
        rmSync(dir, { recursive: true, force: true });
      }
    });
  });

  describe("POST /setup-api/configuration", () => {
    it("answers not ready when this box cannot stage a configuration archive", async () => {
      const app = new Hono();
      mountSetup(app, { environment: "preproduction" }, noopLog);

      const res = await postConfiguration(app, Uint8Array.from([1]));

      expect(res.status).toBe(503);
      expect(await res.json()).toEqual(notReady);
    });

    it("refuses to stage a configuration archive while a provision is in flight", async () => {
      const stageConfiguration = vi.fn();
      const { app, finish } = await provisionInFlight({ stageConfiguration });

      const res = await postConfiguration(app, Uint8Array.from([1]));

      expect(res.status).toBe(409);
      expect(await res.json()).toEqual(busy);
      expect(stageConfiguration).not.toHaveBeenCalled();
      await finish();
    });

    it.each<[string, Record<string, string>, Uint8Array]>([
      [
        "a body that is not a binary upload",
        { "content-type": "text/plain" },
        Uint8Array.from([1]),
      ],
      [
        "a declared size over the upload limit",
        { "content-length": String(64 * 1024 * 1024 + 1) },
        Uint8Array.from([1]),
      ],
      ["an empty upload", {}, new Uint8Array(0)],
    ])("refuses %s without staging", async (_label, headers, body) => {
      const stageConfiguration = vi.fn(async () => ({
        venue: {} as never,
        modules: [],
        stationsWithoutOutput: [],
        reconnectModules: [],
      }));
      const app = new Hono();
      mountSetup(app, { environment: "preproduction", stageConfiguration }, noopLog);

      const res = await app.request("/setup-api/configuration", {
        method: "POST",
        headers: {
          "content-type": "application/octet-stream",
          "x-waitron-export-passphrase": "a strong passphrase",
          ...headers,
        },
        body: body.buffer.slice(body.byteOffset, body.byteOffset + body.byteLength) as ArrayBuffer,
      });

      expect(res.status).toBe(400);
      expect(await res.json()).toEqual(invalid("artifact"));
      expect(stageConfiguration).not.toHaveBeenCalled();
    });
  });
});

describe("the setup latch after a request refused before its work starts", () => {
  /** A recorded setup operation, as `createSetupOperationStore` writes it. */
  function recordOperation(dir: string, kind: string, requestHash: string): void {
    mkdirSync(join(dir, "flows/setup"), { recursive: true });
    writeFileSync(
      join(dir, "flows/setup/operation.json"),
      JSON.stringify({
        version: 1,
        id: "00000000-0000-4000-8000-000000000001",
        kind,
        requestHash,
        phase: "started",
        data: {},
        updatedAt: "2026-09-26T00:00:00.000Z",
      }),
    );
  }

  const sha256 = (text: string): string => createHash("sha256").update(text).digest("hex");

  /** A POST whose body stream fails when it is read. */
  function unreadableBody(path: string): Request {
    return new Request(`http://localhost${path}`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: new ReadableStream({
        start(controller) {
          controller.error(new Error("connection reset while reading the body"));
        },
      }),
      duplex: "half",
    } as RequestInit);
  }

  const busy = { error: { code: "setup.already_provisioning", params: {} } };

  it("provision: a request refused for another recorded request leaves the matching one free to resume it", async () => {
    const dir = mkdtempSync(join(tmpdir(), "waitron-setup-latch-provision-"));
    try {
      const body = demoBody();
      recordOperation(dir, "provision", sha256(JSON.stringify(body)));
      expect((await createSetupOperationStore(dir).read())?.kind).toBe("provision");
      const app = new Hono();
      const deps = makeDeps({ operations: createSetupOperationStore(dir) });
      mountSetup(app, deps.deps, noopLog);

      const other = await postProvision(app, { ...body, mode: "demo", extra: "different" });
      expect(other.status).toBe(409);
      expect(await other.json()).toMatchObject({ error: { code: "setup.operation_conflict" } });

      const matching = await postProvision(app, body);
      expect(await matching.json()).not.toEqual(busy);
      expect(matching.status).toBe(200);
      expect(deps.provision).toHaveBeenCalledOnce();
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("provision: an unreadable recorded operation is reported again, not as setup already running", async () => {
    const dir = mkdtempSync(join(tmpdir(), "waitron-setup-latch-unreadable-"));
    try {
      mkdirSync(join(dir, "flows/setup"), { recursive: true });
      writeFileSync(join(dir, "flows/setup/operation.json"), "not-json");
      const app = new Hono();
      mountSetup(app, makeDeps({ operations: createSetupOperationStore(dir) }).deps, noopLog);

      for (let attempt = 0; attempt < 2; attempt++) {
        const refused = await postProvision(app, demoBody());
        expect(refused.status).toBe(409);
        expect(await refused.json()).toMatchObject({
          error: { code: "setup.operation_conflict" },
        });
      }
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("provision: a body that fails while it is read leaves the next request free", async () => {
    const app = new Hono();
    const deps = makeDeps();
    mountSetup(app, deps.deps, noopLog);

    const failed = await app.request(unreadableBody("/setup-api/provision"));
    expect(failed.status).toBe(500);
    expect(await failed.json()).toEqual({ error: { code: "server.internal" } });

    const next = await postProvision(app, demoBody());
    expect(await next.json()).not.toEqual(busy);
    expect(next.status).toBe(200);
  });

  it.each([
    ["restore", (app: Hono) => postRestore(app, Uint8Array.from([1]))],
    ["restore-bucket", (app: Hono) => postBucketRestore(app, bucketSource)],
  ] as const)(
    "%s: a request refused for another recorded operation leaves the next one free",
    async (_route, post) => {
      const dir = mkdtempSync(join(tmpdir(), "waitron-setup-latch-restore-"));
      try {
        const app = new Hono();
        mountSetup(
          app,
          {
            environment: "preproduction",
            operations: createSetupOperationStore(dir),
            stageRestore: vi.fn(async () => {}),
            stageBucketRestore: vi.fn(async () => {}),
            requestRestart: vi.fn(),
          },
          noopLog,
        );
        recordOperation(dir, "provision", "another-request");
        expect((await createSetupOperationStore(dir).read())?.kind).toBe("provision");

        const refused = await post(app);
        expect(refused.status).toBe(409);
        expect(await refused.json()).toMatchObject({ error: { code: "setup.operation_conflict" } });

        rmSync(join(dir, "flows/setup/operation.json"));
        expect((await post(app)).status).toBe(202);
      } finally {
        rmSync(dir, { recursive: true, force: true });
      }
    },
  );
});

describe("POST /setup-api/reset-incomplete-adopt", () => {
  const OPERATION_ID = "00000000-0000-4000-8000-0000000000aa";
  const recordPath = (dir: string): string => join(dir, "flows/setup/operation.json");
  const unavailable = { error: { code: "setup.reset_unavailable", params: {} } };

  const postReset = (app: Hono, env?: Record<string, unknown>): Promise<Response> =>
    fromOwnPage(app, "/setup-api/reset-incomplete-adopt", env === undefined ? {} : { env });

  function writeRecord(dir: string, kind: string, phase: string, data = {}): void {
    mkdirSync(join(dir, "flows/setup"), { recursive: true });
    writeFileSync(
      recordPath(dir),
      JSON.stringify({
        version: 1,
        id: OPERATION_ID,
        kind,
        requestHash: "a-request",
        phase,
        data,
        updatedAt: "2026-09-26T00:00:00.000Z",
      }),
    );
  }

  /** A box whose adopt failed after its first write, as the adopt route leaves it. */
  async function halfAdopted(
    dir: string,
    overrides: Partial<SetupDeps> = {},
  ): Promise<{
    app: Hono;
    stageReset: ReturnType<typeof vi.fn>;
    requestRestart: ReturnType<typeof vi.fn>;
  }> {
    const adopt = vi.fn(async (_joined: JoinedBox, hooks: AdoptHooks) => {
      await hooks.beforeFirstWrite("preproduction");
      throw new AppError("mirror.bundle_fetch_failed", {});
    });
    const stageReset = vi.fn(async () => {});
    const app = new Hono();
    const { deps, requestRestart } = makeAdoptDeps({
      adopt,
      operations: createSetupOperationStore(dir),
      stageReset,
      ...overrides,
    });
    mountSetup(app, deps, noopLog);
    expect((await postAdopt(app)).status).toBe(502);
    return { app, stageReset, requestRestart };
  }

  it("stages the reset of the adopt that stopped partway, and restarts", async () => {
    const dir = mkdtempSync(join(tmpdir(), "waitron-setup-reset-"));
    try {
      const { app, stageReset, requestRestart } = await halfAdopted(dir);
      const record = await createSetupOperationStore(dir).read();
      expect(record?.phase).toBe("venue_committed");

      const response = await postReset(app);
      expect(response.status).toBe(202);
      expect(await response.json()).toEqual({ resetStaged: true, restarting: true });
      expect(stageReset).toHaveBeenCalledOnce();
      expect(stageReset).toHaveBeenCalledWith(record?.id);
      expect(requestRestart).not.toHaveBeenCalled();
      await tick();
      expect(requestRestart).toHaveBeenCalledOnce();
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("restarts only once its reply has been written", async () => {
    const dir = mkdtempSync(join(tmpdir(), "waitron-setup-reset-written-"));
    try {
      const { app, requestRestart } = await halfAdopted(dir);
      const outgoing = new ServerResponse(new IncomingMessage(new Socket()));
      const response = await postReset(app, { outgoing });
      expect(response.status).toBe(202);
      await tick();
      expect(requestRestart).not.toHaveBeenCalled();
      outgoing.emit("finish");
      expect(requestRestart).toHaveBeenCalledTimes(1);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it.each([
    ["no record", () => {}],
    ["an adopt still at its own checks", (dir: string) => writeRecord(dir, "adopt", "started")],
    ["a completed adopt", (dir: string) => writeRecord(dir, "adopt", "complete")],
    ["a provision in progress", (dir: string) => writeRecord(dir, "provision", "venue_committed")],
  ])("refuses with setup.reset_unavailable given %s", async (_label, arrange) => {
    const dir = mkdtempSync(join(tmpdir(), "waitron-setup-reset-unavailable-"));
    try {
      arrange(dir);
      const stageReset = vi.fn(async () => {});
      const app = new Hono();
      const { deps, requestRestart } = makeAdoptDeps({
        operations: createSetupOperationStore(dir),
        stageReset,
      });
      mountSetup(app, deps, noopLog);
      const response = await postReset(app);
      expect(response.status).toBe(409);
      expect(await response.json()).toEqual(unavailable);
      expect(stageReset).not.toHaveBeenCalled();
      await tick();
      expect(requestRestart).not.toHaveBeenCalled();
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("answers a record that holds something that is not a valid setup record with setup.operation_conflict", async () => {
    const dir = mkdtempSync(join(tmpdir(), "waitron-setup-reset-unreadable-"));
    try {
      mkdirSync(join(dir, "flows/setup"), { recursive: true });
      writeFileSync(recordPath(dir), "{");
      const stageReset = vi.fn(async () => {});
      const app = new Hono();
      const { deps, requestRestart } = makeAdoptDeps({
        operations: createSetupOperationStore(dir),
        stageReset,
      });
      mountSetup(app, deps, noopLog);
      const response = await postReset(app);
      expect(response.status).toBe(409);
      expect(await response.json()).toEqual({
        error: { code: "setup.operation_conflict", params: {} },
      });
      expect(stageReset).not.toHaveBeenCalled();
      await tick();
      expect(requestRestart).not.toHaveBeenCalled();
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("refuses after an adopt that completed", async () => {
    const dir = mkdtempSync(join(tmpdir(), "waitron-setup-reset-completed-"));
    try {
      const stageReset = vi.fn(async () => {});
      const app = new Hono();
      mountSetup(
        app,
        makeAdoptDeps({ operations: createSetupOperationStore(dir), stageReset }).deps,
        noopLog,
      );
      expect((await postAdopt(app)).status).toBe(200);
      await tick();

      // A second mount, as the box after its restart; the first mount's latch stays held.
      const restarted = new Hono();
      mountSetup(
        restarted,
        makeAdoptDeps({ operations: createSetupOperationStore(dir), stageReset }).deps,
        noopLog,
      );
      const response = await postReset(restarted);
      expect(response.status).toBe(409);
      expect(await response.json()).toEqual(unavailable);
      expect(stageReset).not.toHaveBeenCalled();
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it.each([
    ["stageReset", { stageReset: undefined }],
    ["requestRestart", { requestRestart: undefined }],
    ["operations", { operations: undefined }],
  ] as const)("answers 503 setup.not_ready when %s is unwired", async (_dep, unwired) => {
    const dir = mkdtempSync(join(tmpdir(), "waitron-setup-reset-unwired-"));
    try {
      writeRecord(dir, "adopt", "venue_committed");
      const app = new Hono();
      mountSetup(
        app,
        makeAdoptDeps({
          operations: createSetupOperationStore(dir),
          stageReset: vi.fn(async () => {}),
          ...unwired,
        }).deps,
        noopLog,
      );
      const response = await postReset(app);
      expect(response.status).toBe(503);
      expect(await response.json()).toEqual({ error: { code: "setup.not_ready", params: {} } });
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("shares the setup latch: refused while an adopt is in flight, and a refused reset releases it", async () => {
    const dir = mkdtempSync(join(tmpdir(), "waitron-setup-reset-latch-"));
    try {
      let release!: () => void;
      const pending = new Promise<void>((resolve) => {
        release = resolve;
      });
      const adopt = vi.fn(() => pending);
      const stageReset = vi.fn(async () => {});
      const app = new Hono();
      mountSetup(
        app,
        makeAdoptDeps({ adopt, stageReset, operations: createSetupOperationStore(dir) }).deps,
        noopLog,
      );
      const inFlight = postAdopt(app);
      await vi.waitFor(() => expect(adopt).toHaveBeenCalled());
      const blocked = await postReset(app);
      expect(blocked.status).toBe(409);
      expect(await blocked.json()).toEqual({
        error: { code: "setup.already_provisioning", params: {} },
      });
      release();
      expect((await inFlight).status).toBe(200);
      await tick();
      expect(stageReset).not.toHaveBeenCalled();
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }

    const next = mkdtempSync(join(tmpdir(), "waitron-setup-reset-latch-release-"));
    try {
      const app = new Hono();
      const { deps } = makeAdoptDeps({
        operations: createSetupOperationStore(next),
        stageReset: vi.fn(async () => {}),
      });
      mountSetup(app, deps, noopLog);
      expect((await postReset(app)).status).toBe(409);
      expect((await postAdopt(app)).status).toBe(200);
      await tick();
    } finally {
      rmSync(next, { recursive: true, force: true });
    }
  });

  it("answers a record it fails to read as a server fault, and releases the latch", async () => {
    const read = vi.fn(async () => {
      throw new Error("EACCES");
    });
    const app = new Hono();
    mountSetup(
      app,
      makeAdoptDeps({
        operations: { read, run: vi.fn() },
        stageReset: vi.fn(async () => {}),
      }).deps,
      noopLog,
    );
    const response = await postReset(app);
    expect(response.status).toBe(500);
    expect((await response.json()).error.code).toBe("server.internal");
    expect((await postReset(app)).status).toBe(500);
    expect(read).toHaveBeenCalledTimes(2);
  });
});
