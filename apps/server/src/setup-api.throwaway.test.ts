import { useSetupStateDir } from "./testing/setup-state-dir.js";
import { makeAuthority as makeCertificateAuthority } from "@waitron/fiscal-verifactu/test/certificate-fixtures.js";
import { mkdir, mkdtemp, readFile, rm } from "node:fs/promises";
import { IncomingMessage, ServerResponse } from "node:http";
import { Socket } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { TLSSocket } from "node:tls";
import { sql } from "drizzle-orm";
import { Hono } from "hono";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { VenueResult } from "@waitron/provisioning";
import {
  masterKeys,
  readCurrentMasterKey,
  readMasterKeyName,
  readPackRecord,
  readSettings,
  RECOVERY_PACK_SETTINGS,
  type Database,
} from "@waitron/db";
import { readRecoveryPackPdf } from "@waitron/recovery-pack/src/read-pack-pdf.js";
import { AppError, decodeMasterKeyCode, encodeMasterKeyCode } from "@waitron/shared";
import { PDFDocument, PDFName, PDFString } from "pdf-lib";
import * as invoiceFont from "./invoice-font.js";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import {
  loadKeyRing,
  masterKeyCheckValue,
  masterKeyName,
  sealingPublicKey,
  type KeyRing,
} from "@waitron/credentials";
import { manifestSets, migrationOptionsFor } from "@waitron/migrations";
import { parseModuleConfig } from "@waitron/module";
import { NODE_FILE, VENUE_FILE } from "@waitron/store";
import { buildManifest } from "./backup-manifest.js";
import { packStatus } from "./backup-recovery-pack-status.js";
import { readRecoveryCopyPreview } from "./recovery-backup-preview.js";
import type { DeploymentEnvironment } from "./config.js";
import { createFiscalReadinessStore } from "./fiscal-readiness.js";
import { fiscalReadinessInput } from "./fiscal-readiness-runner.js";
import { ALL_MODULES } from "./modules.js";
import {
  provisionVenue,
  recoverProvisionedVenue,
  venueModuleConfig,
  type ProvisionRequest,
} from "./provision.js";
import type { Logger, LogLevel } from "./logger.js";
import { mountSetup } from "./setup-api.js";
import { type SetupDeps } from "./setup-api-deps.js";
import { createSetupOperationStore, type SetupOperationStore } from "./setup-operation.js";
import { STUB_NODE } from "./testing/node-copy.js";

const SETUP_STATE_DIR = useSetupStateDir();

// GB is not offered for venue setup yet; its `GB-vat` territory is the one whose module has no tax regime.
vi.mock("@waitron/country-packs", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@waitron/country-packs")>();
  return {
    ...actual,
    getVenueSetupCountryPack: (code: string) =>
      code.trim().toUpperCase() === "GB"
        ? { ...actual.getCountryPack("GB")!, availableForVenueSetup: true }
        : actual.getVenueSetupCountryPack(code),
  };
});

type Mode = "demo" | "prepare" | "live";
type Box = { environment: DeploymentEnvironment; devMode: boolean; installationOrigin?: "usb" };

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-10-16T11:40:00.000Z"));
});
afterEach(() => vi.useRealTimers());

const PRODUCTION_BOX: Box = { environment: "production", devMode: false };
const PREPRODUCTION_BOX: Box = { environment: "preproduction", devMode: false };
const DEV_BOX: Box = { environment: "preproduction", devMode: true };
let secureSocket: TLSSocket;
beforeEach(() => {
  secureSocket = new TLSSocket(new Socket());
});
afterEach(() => secureSocket.destroy());

const certificate = makeCertificateAuthority().issue({
  passphrase: "cert-secret",
  organizationIdentifier: "VATES-50000000R",
});
const CERT = {
  pfxBase64: certificate.pfx.toString("base64"),
  passphrase: "cert-secret",
} as const;

const INITIAL_OPERATIONS = {
  nodeId: "44444444-4444-4444-4444-444444444444",
  administratorId: "88888888-8888-4888-8888-888888888888",
  inputs: [
    { module: "fiscal-verifactu", eventId: "event-1", sourceId: "source-1", input: { any: 1 } },
  ],
};

function venueResult(): VenueResult {
  return {
    nodeId: "44444444-4444-4444-4444-444444444444",
    seriesIds: ["66666666-6666-6666-6666-666666666666"],
    seeded: [],
  };
}

function body(mode: Mode): Record<string, unknown> {
  return {
    mode,
    venue: {
      country: "ES",
      taxId: "50000000R",
      legalName: "Waitron Dev SL",
      taxpayerDomicile: "Calle Fiscal 8, 28013 Madrid",
      name: "Sala principal",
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
    ...(mode !== "demo"
      ? {
          email: {
            server: "smtp.example.test",
            port: 587,
            encryption: "starttls",
            from: "venue@example.test",
          },
        }
      : {}),
  };
}

/** A Preparation body for a venue whose territory has no tax regime (`fiscal-none`). */
function britishPrepareBody(): Record<string, unknown> {
  const prepare = body("prepare");
  return {
    ...prepare,
    venue: {
      country: "GB",
      taxId: "GB 123 456 789",
      legalName: "Readiness Ltd",
      taxpayerDomicile: "1 Fiscal Quay, SW1A 1AA London",
      name: "Front of house",
      fiscalTerritory: "GB-vat",
      invoiceLocales: ["en-GB"],
      addressLine1: "1 High Street",
      addressLine2: null,
      postalCode: "SW1A 1AA",
      city: "London",
      province: "Greater London",
      timeZone: "Europe/London",
      dayCutover: "05:00",
      seriesCode: "A",
      fullSeriesCode: "FF",
      correctiveSeriesCode: "R",
      admin: (prepare.venue as { admin: unknown }).admin,
    },
  };
}

/** A Live body a production-stamped request accepts: it also needs the AEAT certificate. */
function liveProductionBody(): Record<string, unknown> {
  return { ...body("live"), aeatCert: CERT };
}

function harness(box: Box, provision?: (req: ProvisionRequest) => Promise<VenueResult>) {
  const received: ProvisionRequest[] = [];
  const lines: Array<{ level: LogLevel; event: string; fields?: Record<string, unknown> }> = [];
  const log: Logger = (level, event, fields) => {
    lines.push({ level, event, fields });
  };
  const deps: SetupDeps = {
    installationOrigin: box.installationOrigin,
    environment: box.environment,
    devMode: box.devMode,
    provision: vi.fn(async (req: ProvisionRequest) => {
      received.push(req);
      return provision === undefined ? venueResult() : provision(req);
    }),
    recoverProvision: vi.fn(async () => venueResult()),
    seedDemo: vi.fn(async () => {}),
    establishIdentity: vi.fn(async () => {}),
    seedMembership: vi.fn(async () => {}),
    db: { withWriteLock: async () => {} } as unknown as Database,
    node: STUB_NODE,
    ring: {} as unknown as KeyRing,
    persistTrading: vi.fn(async () => {}),
    requestRestart: vi.fn(),
    stateDir: SETUP_STATE_DIR,
    assertFiscalReady: vi.fn().mockResolvedValue(undefined),
  };
  const app = new Hono();
  mountSetup(app, deps, log);
  const post = (payload: unknown) =>
    app.request(
      "https://box.test/setup-api/provision",
      {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(payload),
      },
      { incoming: { socket: secureSocket } },
    );
  const throwawayLines = () => lines.filter((line) => line.event === "setup.throwaway_allocation");
  return { post, received, throwawayLines, deps };
}

describe("POST /setup-api/provision — which requests the route marks for a throwaway allocation", () => {
  afterEach(() => vi.restoreAllMocks());

  it.each([false, true])(
    "refuses USB Demo before provisioning or seeding (supplied operations: %s)",
    async (supplied) => {
      const { post, received, deps } = harness({ ...PREPRODUCTION_BOX, installationOrigin: "usb" });
      const response = await post({
        ...body("demo"),
        ...(supplied ? { initialOperations: INITIAL_OPERATIONS } : {}),
      });
      expect(response.status).toBe(400);
      expect(await response.json()).toEqual({
        error: { code: "setup.mode_not_allowed", params: { installationOrigin: "usb" } },
      });
      expect(received).toEqual([]);
      expect(deps.seedDemo).not.toHaveBeenCalled();
    },
  );

  it.each(["prepare", "live"] as const)("admits USB %s", async (mode) => {
    const { post, received } = harness({ ...PREPRODUCTION_BOX, installationOrigin: "usb" });
    expect((await post(mode === "live" ? liveProductionBody() : body(mode))).status).toBe(200);
    expect(received).toHaveLength(1);
    expect(received[0].environment).toBe(mode === "live" ? "production" : "preproduction");
  });

  it("retains the production refusal on a USB production box", async () => {
    const { post, received } = harness({ ...PRODUCTION_BOX, installationOrigin: "usb" });
    const response = await post(body("demo"));
    expect(response.status).toBe(400);
    expect(await response.json()).toEqual({
      error: { code: "setup.mode_not_allowed", params: { environment: "production" } },
    });
    expect(received).toEqual([]);
  });

  it.each<[string, Mode]>([
    ["Demo", "demo"],
    ["Preparation", "prepare"],
  ])("marks %s on a non-production box, and logs the throwaway after success", async (_l, mode) => {
    const { post, received, throwawayLines } = harness(PREPRODUCTION_BOX);

    expect((await post(body(mode))).status).toBe(200);

    expect(received).toHaveLength(1);
    expect(received[0].environment).toBe("preproduction");
    expect(received[0].initialAllocation).toEqual({
      kind: "throwaway",
      hostEnvironment: "preproduction",
    });
    expect(received[0]).not.toHaveProperty("initialOperations");
    expect(throwawayLines()).toEqual([
      { level: "info", event: "setup.throwaway_allocation", fields: { mode } },
    ]);
  });

  it("removes the box's setup name only once the venue is saved", async () => {
    const { post, deps } = harness(PREPRODUCTION_BOX);
    const clear = vi.fn(async () => {});
    deps.boxName = {
      read: async () => "box-cfac",
      newNodeId: async () => venueResult().nodeId,
      clear,
    };
    vi.mocked(deps.persistTrading!).mockRejectedValueOnce(new Error("no space"));
    expect((await post(body("prepare"))).status).toBe(500);
    expect(clear).not.toHaveBeenCalled();
    expect((await post(body("prepare"))).status).toBe(200);
    expect(clear).toHaveBeenCalledOnce();
  });

  it.each<[string, Mode, boolean]>([
    ["Demo without supplied operations", "demo", false],
    ["Demo with supplied operations", "demo", true],
    ["Preparation without supplied operations", "prepare", false],
    ["Preparation with supplied operations", "prepare", true],
  ])(
    "refuses %s on a WAITRON_ENV=production box before provisioning",
    async (_l, mode, supplied) => {
      const { post, received, throwawayLines } = harness(PRODUCTION_BOX);

      const res = await post({
        ...body(mode),
        ...(supplied ? { initialOperations: INITIAL_OPERATIONS } : {}),
      });

      expect(res.status).toBe(400);
      expect(await res.json()).toEqual({
        error: {
          code: "setup.mode_not_allowed",
          params: { environment: "production" },
        },
      });
      expect(received).toEqual([]);
      expect(throwawayLines()).toEqual([]);
    },
  );

  it.each<[string, Box]>([
    ["a WAITRON_ENV=production box", PRODUCTION_BOX],
    ["a preproduction box that is not a dev box", PREPRODUCTION_BOX],
  ])("does not mark Live on %s; the request is stamped production", async (_l, box) => {
    const { post, received, throwawayLines } = harness(box);

    expect((await post(liveProductionBody())).status).toBe(200);

    expect(received).toHaveLength(1);
    expect(received[0].environment).toBe("production");
    expect(received[0]).not.toHaveProperty("initialAllocation");
    expect(throwawayLines()).toEqual([]);
  });

  it("marks Live on a dev box, whose request is stamped preproduction", async () => {
    const { post, received, throwawayLines } = harness(DEV_BOX);

    expect((await post(body("live"))).status).toBe(200);

    expect(received[0].environment).toBe("preproduction");
    expect(received[0].initialAllocation).toEqual({
      kind: "throwaway",
      hostEnvironment: "preproduction",
    });
    expect(throwawayLines()).toEqual([
      { level: "info", event: "setup.throwaway_allocation", fields: { mode: "live" } },
    ]);
  });

  it.each<[string, Box, Mode]>([
    ["Demo on a preproduction box", PREPRODUCTION_BOX, "demo"],
    ["Preparation on a preproduction box", PREPRODUCTION_BOX, "prepare"],
    ["Demo on a dev box", DEV_BOX, "demo"],
    ["Preparation on a dev box", DEV_BOX, "prepare"],
    ["Live on a dev box", DEV_BOX, "live"],
  ])("never marks a request that carries initialOperations (%s)", async (_l, box, mode) => {
    const { post, received, throwawayLines } = harness(box);

    expect((await post({ ...body(mode), initialOperations: INITIAL_OPERATIONS })).status).toBe(200);

    expect(received[0]).not.toHaveProperty("initialAllocation");
    expect(received[0].initialOperations).toEqual(INITIAL_OPERATIONS);
    expect(throwawayLines()).toEqual([]);
  });

  it.each<[string, Box]>([
    ["a production box", PRODUCTION_BOX],
    ["a preproduction box", PREPRODUCTION_BOX],
  ])(
    "never marks a production Live request that carries initialOperations on %s",
    async (_l, box) => {
      const { post, received } = harness(box);

      expect(
        (await post({ ...liveProductionBody(), initialOperations: INITIAL_OPERATIONS })).status,
      ).toBe(200);

      expect(received[0].environment).toBe("production");
      expect(received[0]).not.toHaveProperty("initialAllocation");
    },
  );

  it("ignores a forged initialAllocation field on a Live body from a non-dev box", async () => {
    const { post, received, throwawayLines } = harness(PREPRODUCTION_BOX);

    const forged = {
      ...liveProductionBody(),
      initialAllocation: { kind: "throwaway", hostEnvironment: "preproduction" },
    };
    expect((await post(forged)).status).toBe(200);

    expect(received[0].environment).toBe("production");
    expect(received[0]).not.toHaveProperty("initialAllocation");
    expect(throwawayLines()).toEqual([]);
  });

  it("a forged initialAllocation field cannot replace the route's own marker", async () => {
    const { post, received } = harness(PREPRODUCTION_BOX);

    const forged = {
      ...body("demo"),
      initialAllocation: { kind: "throwaway", hostEnvironment: "production", extra: true },
    };
    expect((await post(forged)).status).toBe(200);

    expect(received[0].initialAllocation).toEqual({
      kind: "throwaway",
      hostEnvironment: "preproduction",
    });
  });
});

describe("POST /setup-api/provision with the real provisionVenue", () => {
  const venueDb = useVenueDb({ migrations: migrationOptionsFor(manifestSets(), null) });
  const moduleConfig = venueModuleConfig(parseModuleConfig({}, ALL_MODULES), "ES-common");
  const ring = loadKeyRing({
    WAITRON_CREDENTIALS_KEY: Buffer.alloc(32, 7).toString("base64"),
    WAITRON_CREDENTIALS_KEY_VERSION: "1",
  });
  let stateDir: string;
  beforeEach(async () => {
    stateDir = await mkdtemp(join(tmpdir(), "waitron-setup-api-throwaway-"));
  });
  afterEach(async () => {
    await rm(stateDir, { recursive: true, force: true });
  });

  function facts() {
    return {
      taxpayer: venueDb.db.all(sql`select tax_id from taxpayer`),
      deployment: venueDb.db.all(sql`select environment from deployment`),
      allocations: venueDb.db.all(
        sql`select nif as taxpayer_nif, environment from verifactu_identities where event_key is not null`,
      ),
      sif: venueDb.db.all(sql`select numero_instalacion from verifactu_identities`),
      series: venueDb.db.all(
        sql`select code, purpose, (select coalesce(max(sales.invoice_number), 0) + 1 from sales where sales.series_id = invoice_series.id) as nextNumber from invoice_series`,
      ),
    };
  }

  function expectThrowawayVenue(environment: string) {
    expect(venueDb.db.all(sql`select numero_instalacion from verifactu_identities`)).toEqual([
      { numero_instalacion: "0CNNW" },
    ]);
    expect(
      venueDb.db.all(
        sql`select nif as taxpayer_nif, environment, allocation_key from verifactu_identities where event_key is not null`,
      ),
    ).toEqual([
      {
        taxpayer_nif: "50000000R",
        environment: "preproduction",
        allocation_key: expect.stringMatching(/^throwaway-/),
      },
    ]);
    expect(venueDb.db.all(sql`select code, purpose from invoice_series order by code`)).toEqual([
      { code: "A-0CNNW", purpose: "standard" },
      { code: "FF-0CNNW", purpose: "full" },
      { code: "FR-0CNNW", purpose: "full_corrective" },
      { code: "R-0CNNW", purpose: "corrective" },
    ]);
    expect(venueDb.db.all(sql`select environment from deployment`)).toEqual([{ environment }]);
  }

  function emptyVenue() {
    expect(facts()).toEqual({ taxpayer: [], deployment: [], allocations: [], sif: [], series: [] });
  }

  const provisionDeps = () => ({
    ownerDb: venueDb.db,
    moduleConfig,
    database: "waitron",
    stateDir,
  });

  /** `fiscalGate`: "box" refuses as a box with no accepted fiscal test does (the gate `boot-setup.ts`
   * wires, with no evidence on disk); "passed" lets the request through as an accepted test would. */
  function realApp(
    box: Box,
    {
      fiscalGate = "box",
      provision = (req: ProvisionRequest) => provisionVenue(provisionDeps(), req),
      persistTrading = async () => {},
      operations = createSetupOperationStore(stateDir),
      requestRestart = () => {},
      log = () => {},
      outgoing,
    }: {
      fiscalGate?: "box" | "passed";
      provision?: (req: ProvisionRequest) => Promise<VenueResult>;
      persistTrading?: SetupDeps["persistTrading"];
      operations?: SetupOperationStore;
      requestRestart?: SetupDeps["requestRestart"];
      log?: Logger;
      outgoing?: ServerResponse;
    } = {},
  ) {
    const app = new Hono();
    mountSetup(
      app,
      {
        environment: box.environment,
        devMode: box.devMode,
        db: venueDb.db,
        node: venueDb.node,
        ring,
        operations,
        provision,
        recoverProvision: (req) => recoverProvisionedVenue(venueDb.db, req),
        seedDemo: async () => {},
        establishIdentity: async () => {},
        seedMembership: async () => {},
        persistTrading,
        requestRestart,
        stateDir,
        assertFiscalReady:
          fiscalGate === "passed"
            ? async () => {}
            : async ({ request, contribution, secret }) =>
                createFiscalReadinessStore(
                  stateDir,
                  async () => ({ status: "uncertain" }),
                  ring.current.key,
                ).assertReady(
                  fiscalReadinessInput({
                    venue: request.venue,
                    contribution,
                    secret,
                    moduleVersions: {},
                    applicationVersion: "test",
                  }),
                ),
      },
      log,
    );
    return (payload: unknown, { secure = true, origin = "https://box.test", headers = {} } = {}) =>
      app.request(
        `${secure ? "https" : "http"}://box.test/setup-api/provision`,
        {
          method: "POST",
          headers: { "content-type": "application/json", origin, ...headers },
          body: JSON.stringify(payload),
        },
        { incoming: { socket: secure ? secureSocket : undefined }, outgoing },
      );
  }

  const storedMasterKeys = () => venueDb.db.select().from(masterKeys);

  it.each<[string, Mode, Box]>([
    ["Preparation", "prepare", PREPRODUCTION_BOX],
    ["Demo", "demo", PREPRODUCTION_BOX],
    ["Live on a development box", "live", DEV_BOX],
  ])(
    "preparation, demo and Live on a development box each end with one master_keys row: %s",
    async (_, mode, box) => {
      const lines: string[] = [];
      const post = realApp(box, {
        log: (level, event, fields) => lines.push(JSON.stringify([level, event, fields])),
      });
      const request = body(mode);
      const response = await post(request);
      expect(response.status, await response.clone().text()).toBe(200);
      expect(response.headers.get("cache-control")).toBe("no-store");
      const { masterKey, masterKeyName: name } = await response.json();
      const bytes = decodeMasterKeyCode(masterKey);
      expect(masterKey).toBe(encodeMasterKeyCode(bytes));
      const publicKey = sealingPublicKey(bytes);
      expect(name).toBe(masterKeyName(publicKey, "2026-10-16"));
      expect(await storedMasterKeys()).toEqual([
        {
          number: 1,
          name,
          checkValue: masterKeyCheckValue(bytes),
          publicKey: new Uint8Array(publicKey),
          madeAt: new Date("2026-10-16T11:40:00.000Z"),
          madeBy: null,
        },
      ]);
      expect(lines.join("\n")).not.toContain(masterKey.slice(0, 9));
      const replayed = await realApp(box)(request);
      expect(replayed.status).toBe(200);
      expect(await replayed.json()).not.toHaveProperty("masterKey");
      expect(await storedMasterKeys()).toHaveLength(1);
    },
  );

  it.each<[string, Mode, Box]>([
    ["Preparation", "prepare", PREPRODUCTION_BOX],
    ["Demo", "demo", PREPRODUCTION_BOX],
    ["Live on a development box", "live", DEV_BOX],
  ])(
    "%s answers a recorded pack whose first page shows the master key it made",
    async (_, mode, box) => {
      const response = await realApp(box)(body(mode));
      expect(response.status, await response.clone().text()).toBe(200);
      const { masterKey, masterKeyName: name, recoveryPackPdf } = await response.json();
      const pdf = await readRecoveryPackPdf(Buffer.from(recoveryPackPdf, "base64"));
      expect([pdf.masterKey, pdf.masterKeyName, pdf.masterKeyHeldBy]).toEqual([
        masterKey,
        name,
        null,
      ]);
      expect(await storedMasterKeys()).toMatchObject([{ name }]);
      expect((await readSettings(venueDb.db, RECOVERY_PACK_SETTINGS)).doc.pending).toBe(
        mode === "live" ? true : undefined,
      );
      expect(await readPackRecord(venueDb.db)).toEqual({
        number: pdf.number,
        madeAt: pdf.madeAt,
        madeBy: null,
        cloudQr: false,
        masterKeyPack: pdf.number,
      });
    },
  );

  it("a Preparation retried after a failure before publication ends with one master_keys row, the one it showed", async () => {
    const post = realApp(PREPRODUCTION_BOX, {
      persistTrading: vi
        .fn<NonNullable<SetupDeps["persistTrading"]>>()
        .mockRejectedValueOnce(new Error("write refused"))
        .mockResolvedValue(undefined),
    });
    expect((await post(body("prepare"))).status).toBe(500);
    expect(await storedMasterKeys()).toEqual([]);
    const retried = await post(body("prepare"));
    expect(retried.status).toBe(200);
    const { masterKeyName: name, recoveryPackPdf } = await retried.json();
    expect(await storedMasterKeys()).toMatchObject([{ number: 1, name }]);
    const { number, masterKeyName: printed } = await readRecoveryPackPdf(
      Buffer.from(recoveryPackPdf, "base64"),
    );
    expect(number).toBe(1);
    expect(printed).toBe(name);
    expect(await readPackRecord(venueDb.db)).toMatchObject({ number: 1, masterKeyPack: 1 });
  });

  it("a retried Preparation saves the venue's pack record under the pack it returned, which shows the master key", async () => {
    const post = realApp(PREPRODUCTION_BOX, {
      persistTrading: vi
        .fn<NonNullable<SetupDeps["persistTrading"]>>()
        .mockRejectedValueOnce(new Error("write refused"))
        .mockResolvedValue(undefined),
    });
    expect((await post(body("prepare"))).status).toBe(500);
    expect(await readPackRecord(venueDb.db)).toBeNull();
    const retried = await post(body("prepare"));
    expect(retried.status).toBe(200);
    const { recoveryPackPdf } = await retried.json();
    const file = await readRecoveryPackPdf(Buffer.from(recoveryPackPdf, "base64"));
    expect(await readPackRecord(venueDb.db)).toEqual({
      number: file.number,
      madeAt: file.madeAt,
      madeBy: null,
      cloudQr: false,
      masterKeyPack: file.number,
    });
    expect(file.number).toBe(1);
  });

  it("a Preparation that failed before its key was saved, retried while PDF drawing fails, leaves no pack record", async () => {
    const post = realApp(PREPRODUCTION_BOX, {
      persistTrading: vi
        .fn<NonNullable<SetupDeps["persistTrading"]>>()
        .mockRejectedValueOnce(new Error("write refused"))
        .mockResolvedValue(undefined),
    });
    expect((await post(body("prepare"))).status).toBe(500);
    expect(await storedMasterKeys()).toEqual([]);
    const fonts = vi
      .spyOn(invoiceFont, "loadRecoveryPackFonts")
      .mockRejectedValueOnce(new AppError("recovery.pack_invalid", { reason: "shape" }));
    try {
      const retried = await post(body("prepare"));
      expect(retried.status).toBe(200);
      const result = await retried.json();
      expect(result).not.toHaveProperty("recoveryPackPdf");
      expect(await storedMasterKeys()).toMatchObject([{ number: 1, name: result.masterKeyName }]);
      expect(await readPackRecord(venueDb.db)).toBeNull();
    } finally {
      fonts.mockRestore();
    }
  });

  it("a Preparation whose key save is refused saves neither the key nor the pack record", async () => {
    const post = realApp(PREPRODUCTION_BOX, {
      persistTrading: async () => {
        venueDb.db.run(
          sql.raw(
            "CREATE TRIGGER refuse_key BEFORE INSERT ON master_keys BEGIN SELECT RAISE(ABORT, 'refused'); END",
          ),
        );
      },
    });
    try {
      expect((await post(body("prepare"))).status).toBe(500);
    } finally {
      venueDb.db.run(sql.raw("DROP TRIGGER IF EXISTS refuse_key"));
    }
    expect(await storedMasterKeys()).toEqual([]);
    expect(await readPackRecord(venueDb.db)).toBeNull();
  });

  /** A setup whose first `publishing` advance is refused after its master key was saved. */
  function refusingFirstPublishing(): SetupOperationStore {
    const store = createSetupOperationStore(stateDir);
    let refuseAdvance = true;
    return {
      ...store,
      run(kind, hash, body, hold) {
        return store.run(
          kind,
          hash,
          async (operation) => {
            const advance = operation.advance;
            operation.advance = async (phase, data) => {
              if (phase === "publishing" && refuseAdvance) {
                refuseAdvance = false;
                throw new Error("operation advance write refused");
              }
              return advance(phase, data);
            };
            return body(operation);
          },
          hold,
        );
      },
    };
  }

  const cardStatus = async () =>
    packStatus({
      record: await readPackRecord(venueDb.db),
      madeByName: null,
      cloudOpen: false,
      places: { copies: {} },
      backupsUseOlderKey: false,
      masterKey: await readCurrentMasterKey(venueDb.db),
      readKeyName: (number) => readMasterKeyName(venueDb.db, number),
    });

  it("a Demo retried after its publishing step failed keeps the unshown key's row, and the current key is the one the retry showed", async () => {
    const post = realApp(PREPRODUCTION_BOX, { operations: refusingFirstPublishing() });
    const refused = await post(body("demo"));
    expect(refused.status).toBe(500);
    expect(await refused.json()).not.toHaveProperty("masterKey");
    expect(await storedMasterKeys()).toHaveLength(1);

    const retried = await post(body("demo"));
    expect(retried.status, await retried.clone().text()).toBe(200);
    const { masterKey, masterKeyName: name } = await retried.json();
    const rows = await storedMasterKeys();
    expect(rows).toHaveLength(2);
    expect(
      rows
        .map((row) => row.checkValue)
        .filter((value) => value !== masterKeyCheckValue(decodeMasterKeyCode(masterKey))),
    ).toHaveLength(1);
    expect(await readCurrentMasterKey(venueDb.db)).toMatchObject({
      number: 2,
      name,
      checkValue: masterKeyCheckValue(decodeMasterKeyCode(masterKey)),
    });
  });

  it("a Demo retried after its publishing step failed, whose retry draws no pack, leaves no record naming the unshown attempt's pack", async () => {
    const post = realApp(PREPRODUCTION_BOX, { operations: refusingFirstPublishing() });
    expect((await post(body("demo"))).status).toBe(500);
    expect(await readPackRecord(venueDb.db)).toMatchObject({ number: 1, masterKeyPack: 1 });
    const fonts = vi
      .spyOn(invoiceFont, "loadRecoveryPackFonts")
      .mockRejectedValueOnce(new AppError("recovery.pack_invalid", { reason: "shape" }));
    try {
      const retried = await post(body("demo"));
      expect(retried.status, await retried.clone().text()).toBe(200);
      const result = await retried.json();
      expect(result).not.toHaveProperty("recoveryPackPdf");
      expect(await readCurrentMasterKey(venueDb.db)).toMatchObject({
        number: 2,
        name: result.masterKeyName,
      });
      expect(await readPackRecord(venueDb.db)).toBeNull();
      expect(await cardStatus()).toMatchObject({
        latest: null,
        masterKey: { name: result.masterKeyName, pack: null },
        keep: null,
      });
    } finally {
      fonts.mockRestore();
    }
  });

  it("a Demo retried after its publishing step failed asks nobody to keep a pack with the unshown attempt's key", async () => {
    const post = realApp(PREPRODUCTION_BOX, { operations: refusingFirstPublishing() });
    expect((await post(body("demo"))).status).toBe(500);
    const retried = await post(body("demo"));
    expect(retried.status, await retried.clone().text()).toBe(200);
    const { masterKeyName: name, recoveryPackPdf } = await retried.json();
    const file = await readRecoveryPackPdf(Buffer.from(recoveryPackPdf, "base64"));
    expect(await storedMasterKeys()).toHaveLength(2);
    expect(await cardStatus()).toMatchObject({
      latest: { number: file.number },
      masterKey: { name, pack: file.number },
      keep: null,
    });
  });

  it("Demo with no initialOperations makes a throwaway venue", async () => {
    const res = await realApp(PREPRODUCTION_BOX)(body("demo"));

    expect(res.status, await res.clone().text()).toBe(200);
    expect(await res.json()).toEqual({
      provisioned: true,
      restarting: true,
      masterKey: expect.any(String),
      masterKeyName: expect.any(String),
      recoveryPackPdf: expect.any(String),
    });
    expectThrowawayVenue("preproduction");
  });

  it("a preparation setup makes the master key and its pack, and no box key", async () => {
    const boxRows = () => venueDb.node.all(sql`select * from box`);
    const before = boxRows();
    const response = await realApp(PREPRODUCTION_BOX)(body("prepare"));
    expect(response.status, await response.clone().text()).toBe(200);
    const reply = await response.json();
    expect(reply).toEqual({
      provisioned: true,
      restarting: true,
      masterKey: expect.any(String),
      masterKeyName: expect.any(String),
      recoveryPackPdf: expect.any(String),
    });
    const pdf = await readRecoveryPackPdf(Buffer.from(reply.recoveryPackPdf, "base64"));
    for (const key of ["serverKey", "serverKeyName", "serverKeyHeldBy"])
      expect(pdf).not.toHaveProperty(key);
    expect(pdf.masterKeyName).toBe(reply.masterKeyName);
    expect(boxRows()).toEqual(before);
  });

  it("gives Preparation a recorded PDF only on first success", async () => {
    const request = body("prepare");
    const res = await realApp(PREPRODUCTION_BOX)(request);
    expect(res.status).toBe(200);
    expectThrowawayVenue("preproduction");
    const {
      recoveryPackPdf,
      masterKey,
      masterKeyName: shownMasterKeyName,
      ...result
    } = await res.json();
    expect(await storedMasterKeys()).toMatchObject([{ name: shownMasterKeyName }]);
    expect(masterKey).toEqual(expect.any(String));
    const [{ id }] = venueDb.db.all<{ id: string }>(sql`select id from nodes`);
    expect(res.headers.get("cache-control")).toBe("no-store");
    expect(recoveryPackPdf).toEqual(expect.any(String));
    const pdf = await readRecoveryPackPdf(Buffer.from(recoveryPackPdf, "base64"));
    expect(pdf).toMatchObject({ number: 1, masterKeyName: shownMasterKeyName });
    expect(await readPackRecord(venueDb.db)).toMatchObject({ number: 1, madeAt: pdf.madeAt });

    const copyDir = join(stateDir, "selected");
    await mkdir(copyDir);
    const databasePath = join(copyDir, VENUE_FILE);
    const nodePath = join(copyDir, NODE_FILE);
    await venueDb.db.archiveTo(databasePath);
    await venueDb.node.archiveTo(nodePath);
    const manifest = await buildManifest({
      db: venueDb.db,
      node: venueDb.node,
      modules: ALL_MODULES,
      environment: "preproduction",
      now: new Date(),
    });
    expect(
      await readRecoveryCopyPreview(
        {
          databasePath,
          manifest,
          nodeDump: await readFile(nodePath),
          discard: async () => {},
          secretEntries: [
            { name: "secrets/trading.env", bytes: Buffer.from(`WAITRON_NODE_ID=${id}\n`) },
          ],
        },
        "selected",
        { modules: ALL_MODULES, migrationsRoot: null },
      ),
    ).toMatchObject({
      nodeRecoveryKeyName: shownMasterKeyName,
      fiscalSelection: {
        country: "ES",
        fiscalTerritory: "ES-common",
        module: "fiscal-verifactu",
        timeZone: "Europe/Madrid",
      },
    });

    expect(result).toEqual({ provisioned: true, restarting: true });
    expect((await createSetupOperationStore(stateDir).read())?.data).toEqual(result);
    const replayed = await realApp(PREPRODUCTION_BOX)(request);
    expect(replayed.status).toBe(200);
    expect(await replayed.json()).toEqual(result);
  });

  it("draws the pack in the visible setup language when the browser prefers an unsupported one", async () => {
    const response = await realApp(PREPRODUCTION_BOX)(body("prepare"), {
      headers: { "accept-language": "fr-FR", "x-waitron-recovery-pack-locale": "en-GB" },
    });
    expect(response.status).toBe(200);
    const { recoveryPackPdf } = await response.json();
    const pack = await PDFDocument.load(Buffer.from(recoveryPackPdf, "base64"));
    expect(pack.getTitle()).toBe("Waitron recovery pack");
  });

  it.each(["ca-ES", "ca-ES-valencia"])("draws the completion pack in %s", async (locale) => {
    const response = await realApp(PREPRODUCTION_BOX)(body("prepare"), {
      headers: { "accept-language": "es-ES", "x-waitron-recovery-pack-locale": locale },
    });
    expect(response.status).toBe(200);
    const { recoveryPackPdf } = await response.json();
    const pack = await PDFDocument.load(Buffer.from(recoveryPackPdf, "base64"));
    expect(pack.getTitle()).toBe("Paquet de recuperació de Waitron");
    expect(pack.catalog.lookupMaybe(PDFName.of("Lang"), PDFString)?.decodeText()).toBe(locale);
  });

  it.each(["prepare", "live"] as const)(
    "%s delivers the text key without a pack record when PDF drawing fails",
    async (mode) => {
      const fonts = vi
        .spyOn(invoiceFont, "loadRecoveryPackFonts")
        .mockRejectedValueOnce(new AppError("recovery.pack_invalid", { reason: "shape" }));
      const log = vi.fn<Logger>();
      try {
        const response = await realApp(mode === "live" ? DEV_BOX : PREPRODUCTION_BOX, { log })(
          body(mode),
        );
        expect(response.status).toBe(200);
        const result = await response.json();
        expect(result).not.toHaveProperty("recoveryPackPdf");
        expect(await readPackRecord(venueDb.db)).toBeNull();
        expect((await readSettings(venueDb.db, RECOVERY_PACK_SETTINGS)).doc.pending).toBe(
          mode === "live" ? true : undefined,
        );
        expect(await storedMasterKeys()).toMatchObject([
          {
            name: result.masterKeyName,
            checkValue: masterKeyCheckValue(decodeMasterKeyCode(result.masterKey)),
          },
        ]);
        expect(log).toHaveBeenCalledWith("warn", "setup.recovery_pack_drawing_failed", {
          reason: "recovery.pack_invalid",
        });
      } finally {
        fonts.mockRestore();
      }
    },
  );

  it.each([
    [false, "http://box.test", "setup.connection_insecure", "ES-common"],
    [true, "https://other.test", "setup.owner_required", "ES-common"],
    [false, "http://box.test", "setup.connection_insecure", "GB-vat"],
    [true, "https://other.test", "setup.owner_required", "GB-vat"],
  ])(
    "refuses Preparation before writing on secure=%s from %s with %s for %s",
    async (secure, origin, code, territory) => {
      const request = territory === "GB-vat" ? britishPrepareBody() : body("prepare");
      const response = await realApp(PREPRODUCTION_BOX)(request, { secure, origin });
      expect(response.status).toBe(403);
      expect(await response.json()).toEqual({ error: { code, params: {} } });
      emptyVenue();
      expect(await createSetupOperationStore(stateDir).read()).toBeNull();
    },
  );

  it("returns a new usable Preparation pack after retrying a failure before publication", async () => {
    const request = body("prepare");
    const post = realApp(PREPRODUCTION_BOX, {
      persistTrading: vi
        .fn<NonNullable<SetupDeps["persistTrading"]>>()
        .mockRejectedValueOnce(new Error("write refused"))
        .mockResolvedValue(undefined),
    });
    const refused = await post(request);
    expect(refused.status).toBe(500);
    const refusal = await refused.json();
    expect(refusal).not.toHaveProperty("masterKey");
    expect(refusal).not.toHaveProperty("recoveryPackPdf");

    const retried = await post(request);
    expect(retried.status).toBe(200);
    const { masterKey, masterKeyName: name, recoveryPackPdf } = await retried.json();
    expect(await readRecoveryPackPdf(Buffer.from(recoveryPackPdf, "base64"))).toMatchObject({
      number: 1,
      masterKey,
      masterKeyName: name,
    });
  });

  it("returns the saved master key and restarts after the reply when the final record write fails", async () => {
    const request = body("prepare");
    const store = createSetupOperationStore(stateDir);
    const requestRestart = vi.fn();
    const log = vi.fn<Logger>();
    const operations: SetupOperationStore = {
      ...store,
      run(kind, hash, body, hold) {
        return store.run(
          kind,
          hash,
          async (operation) => {
            operation.complete = async () => {
              throw Object.assign(new Error("operation completion write refused"), {
                code: "ENOSPC",
              });
            };
            return body(operation);
          },
          hold,
        );
      },
    };
    const outgoing = new ServerResponse(new IncomingMessage(secureSocket));
    const response = await realApp(PREPRODUCTION_BOX, {
      log,
      operations,
      requestRestart,
      outgoing,
    })(request);
    expect((await store.read())?.phase).toBe("publishing");
    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toBe("no-store");
    const { masterKey, masterKeyName, recoveryPackPdf, ...result } = await response.json();
    expect(result).toEqual({ provisioned: true, restarting: true });
    expect(await readRecoveryPackPdf(Buffer.from(recoveryPackPdf, "base64"))).toMatchObject({
      masterKey,
      masterKeyName,
    });
    const keys = await storedMasterKeys();
    expect(keys).toMatchObject([
      { name: masterKeyName, checkValue: masterKeyCheckValue(decodeMasterKeyCode(masterKey)) },
    ]);
    await new Promise<void>((resolve) => setTimeout(resolve, 0));
    expect(requestRestart).not.toHaveBeenCalled();
    outgoing.emit("finish");
    expect(requestRestart).toHaveBeenCalledOnce();

    const resumeRestart = vi.fn();
    const refused = await realApp(PREPRODUCTION_BOX, { operations, requestRestart: resumeRestart })(
      request,
    );
    expect(refused.status).toBe(500);
    expect(await refused.json()).toEqual({ error: { code: "server.internal" } });
    await new Promise<void>((resolve) => setTimeout(resolve, 0));
    expect(resumeRestart).not.toHaveBeenCalled();

    const retried = await realApp(PREPRODUCTION_BOX)(request);
    expect(retried.status).toBe(200);
    expect(await retried.json()).toEqual({ provisioned: true, restarting: true });
    expect(await storedMasterKeys()).toEqual(keys);
    expect((await store.read())?.phase).toBe("complete");
    expect(log).toHaveBeenCalledWith("warn", "setup.provision_completion_write_failed", {
      errorCode: "unknown",
      errno: "ENOSPC",
    });
  });

  it("Live on a dev box with no initialOperations makes a throwaway venue", async () => {
    const res = await realApp(DEV_BOX)(body("live"));

    expect(res.status, await res.clone().text()).toBe(200);
    expectThrowawayVenue("preproduction");
  });

  it.each<[string, Box]>([
    ["a WAITRON_ENV=production box", PRODUCTION_BOX],
    ["a preproduction box that is not a dev box", PREPRODUCTION_BOX],
  ])(
    "%s refuses Live with no initialOperations at the fiscal-test gate, writing nothing",
    async (_l, box) => {
      const res = await realApp(box)(liveProductionBody());

      expect(res.status).toBe(409);
      expect(await res.json()).toEqual({
        error: { code: "setup.fiscal_test_required", params: { module: "verifactu" } },
      });
      emptyVenue();
    },
  );

  it.each<[string, Box]>([
    ["a WAITRON_ENV=production box", PRODUCTION_BOX],
    ["a preproduction box that is not a dev box", PREPRODUCTION_BOX],
  ])(
    "%s, past the fiscal-test gate, has Live with no initialOperations refused by the allocation path, leaving only the production stamp",
    async (_l, box) => {
      const res = await realApp(box, { fiscalGate: "passed" })(liveProductionBody());

      expect(res.status).toBe(400);
      expect(await res.json()).toEqual({
        error: {
          code: "sif.allocation_invalid",
          params: { reason: "reauthentication_required" },
        },
      });
      // provisionVenue stamps before applyVenue's transaction opens (its doc comment).
      expect(facts()).toEqual({
        taxpayer: [],
        deployment: [{ environment: "production" }],
        allocations: [],
        sif: [],
        series: [],
      });
    },
  );

  it("a committed Demo whose first response was lost replays to 200 with the same venue", async () => {
    let first = true;
    const post = realApp(PREPRODUCTION_BOX, {
      provision: async (req) => {
        const result = await provisionVenue(provisionDeps(), req);
        if (first) {
          first = false;
          throw new Error("lost-response-after-commit");
        }
        return result;
      },
    });

    expect((await post(body("demo"))).status).toBe(500);
    expectThrowawayVenue("preproduction");
    const before = facts();
    const ledger = venueDb.db.all(
      sql`select * from verifactu_identities where event_key is not null`,
    );

    const replayed = await post(body("demo"));

    expect(replayed.status, await replayed.clone().text()).toBe(200);
    expect(await replayed.json()).toEqual({
      provisioned: true,
      restarting: true,
      masterKey: expect.any(String),
      masterKeyName: expect.any(String),
      recoveryPackPdf: expect.any(String),
    });
    expect(await storedMasterKeys()).toHaveLength(1);
    expect(facts()).toEqual(before);
    expect(
      venueDb.db.all(sql`select * from verifactu_identities where event_key is not null`),
    ).toEqual(ledger);
    expect((await createSetupOperationStore(stateDir).read())?.phase).toBe("complete");
  });
});
