import { randomBytes } from "node:crypto";
import { sql } from "drizzle-orm";
import { afterEach, describe, expect, it, vi } from "vitest";
import { CORE_MIGRATIONS, withTransaction, type Database } from "@waitron/db";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { seedTaxpayer } from "@waitron/db/testing/seed.js";
import { credentialRevision, getCredential, loadKeyRing } from "@waitron/credentials";
import { hasCode, isAppError } from "@waitron/shared";
import type { TrustedClock } from "@waitron/fiscal";
import { TEST_MIGRATIONS } from "../test/migrations.js";
import { seedPendingEnvios } from "../test/drain-fixtures.js";
import { makeAuthority } from "../test/certificate-fixtures.js";
import { seedTaxpayerNodeSif, TAXPAYER_A } from "../test/fixtures.js";
import { mtlsFetch } from "./aeat-transport.js";
import { recordInstall } from "./certificate-record.js";
import { sealAeatSecret } from "./provisioning-secret.js";
import { VerifactuBackend } from "./backend.js";
import { FISCAL_SLOT, makeVerifactuBackend } from "./slot.js";

// Never the real mtlsFetch: no test may open a connection to AEAT.
const refusedFetch = vi.fn<typeof globalThis.fetch>(async () => {
  throw Object.assign(new Error("network disabled in tests"), { code: "ECONNREFUSED" });
});
vi.mock("./aeat-transport.js", async (importOriginal) => {
  const actual = await importOriginal<typeof import("./aeat-transport.js")>();
  return {
    ...actual,
    mtlsFetch: vi.fn(() => ({ fetch: refusedFetch, close: async () => {} })),
  };
});

// `makeBackend` only CONSTRUCTS the backend (no connection is opened until a method runs).
const STUB_DB = {} as Database;
const clock: TrustedClock = {
  now: () => ({
    instant: new Date(),
    offsetMinutes: 0,
    confident: true,
    confidence: "anchored",
    anchorAgeSeconds: 0,
  }),
  anchor: () => {
    throw new Error("slot.test: anchor() is unused");
  },
  currentAnchor: () => null,
};

describe("FISCAL_SLOT", () => {
  it("builds a VerifactuBackend whose id is the slot's id", () => {
    const backend = FISCAL_SLOT.makeBackend({ db: STUB_DB, clock, environment: "preproduction" });
    expect(backend).toBeInstanceOf(VerifactuBackend);
    expect(backend.id).toBe(FISCAL_SLOT.id);
    expect(FISCAL_SLOT.id).toBe("verifactu");
    expect(FISCAL_SLOT.activationReadiness).toBe("accepted-test-submission");
  });
});

describe("the producer settings at backend construction", () => {
  const PRODUCER = {
    WAITRON_PRODUCER_NAME: "PRODUCER PERSON",
    WAITRON_PRODUCER_TAX_ID: "00000000T",
    WAITRON_PRODUCER_ADDRESS: "1 Example Street, 00000 Nowhere (Province), Spain",
  };

  function setProducer(values: Partial<typeof PRODUCER>): void {
    for (const name of Object.keys(PRODUCER) as (keyof typeof PRODUCER)[])
      vi.stubEnv(name, values[name] ?? "");
  }

  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("refuses production with none set, on a build with no stamp", () => {
    setProducer({});
    expect(() => makeVerifactuBackend({ db: STUB_DB, clock, environment: "production" })).toThrow(
      expect.objectContaining({ code: "sif.producer_unset" }),
    );
    expect(() =>
      FISCAL_SLOT.makeBackend({ db: STUB_DB, clock, environment: "production" }),
    ).toThrow(expect.objectContaining({ code: "sif.producer_unset" }));
  });

  it("serves production with the settings set", () => {
    setProducer(PRODUCER);
    const backend = makeVerifactuBackend({ db: STUB_DB, clock, environment: "production" });
    expect(backend).toBeInstanceOf(VerifactuBackend);
    expect(FISCAL_SLOT.makeBackend({ db: STUB_DB, clock, environment: "production" }).id).toBe(
      "verifactu",
    );
  });

  it("serves preproduction with none set", () => {
    setProducer({});
    const backend = makeVerifactuBackend({ db: STUB_DB, clock, environment: "preproduction" });
    expect(backend.id).toBe("verifactu");
  });

  describe("refuseSettings, with no database", () => {
    it("accepts the settings a production start accepts", () => {
      setProducer(PRODUCER);
      expect(FISCAL_SLOT.refuseSettings!("production")).toBeUndefined();
    });

    it("refuses production with none set, and accepts preproduction", () => {
      setProducer({});
      expect(() => FISCAL_SLOT.refuseSettings!("production")).toThrow(
        expect.objectContaining({ code: "sif.producer_unset" }),
      );
      expect(FISCAL_SLOT.refuseSettings!("preproduction")).toBeUndefined();
    });

    it("refuses an address of spaces alone with the shared check's code", () => {
      setProducer({ ...PRODUCER, WAITRON_PRODUCER_ADDRESS: "   " });
      expect(() => FISCAL_SLOT.refuseSettings!("production")).toThrow(
        expect.objectContaining({
          code: "software_producer.invalid",
          params: { setting: "WAITRON_PRODUCER_ADDRESS", reason: "missing" },
        }),
      );
    });

    it("refuses a wrong check letter with Veri*Factu's code", () => {
      setProducer({ ...PRODUCER, WAITRON_PRODUCER_TAX_ID: "00000000A" });
      expect(() => FISCAL_SLOT.refuseSettings!("production")).toThrow(
        expect.objectContaining({
          code: "sif.producer_invalid",
          params: { setting: "WAITRON_PRODUCER_TAX_ID", reason: "check_failed" },
        }),
      );
    });
  });
});

describe("FISCAL_SLOT.drain", () => {
  const suite = useVenueDb({ migrations: TEST_MIGRATIONS });
  const ring = loadKeyRing({
    WAITRON_CREDENTIALS_KEY: Buffer.alloc(32, 7).toString("base64"),
    WAITRON_CREDENTIALS_KEY_VERSION: "1",
  });

  it("returns the empty result when nothing is due", async () => {
    const result = await FISCAL_SLOT.drain(
      { db: suite.db, ring, environment: "preproduction", skipRetryMs: 300_000 },
      new Date(),
    );
    expect(result.batchesSent).toBe(0);
    expect(result.recordsSubmitted).toBe(0);
    expect(result.nextDueAt).toBeNull();
  });
});

describe("FISCAL_SLOT.drain with a stop signal", () => {
  const suite = useVenueDb({ migrations: TEST_MIGRATIONS, timeoutMs: 120_000 });
  const installed = makeAuthority().issue({ notAfter: new Date("2027-01-01T00:00:00Z") });
  const ring = loadKeyRing({
    WAITRON_CREDENTIALS_KEY: Buffer.alloc(32, 7).toString("base64"),
    WAITRON_CREDENTIALS_KEY_VERSION: "1",
  });

  async function drainDueRecord(
    signal?: AbortSignal,
    environment: "production" | "preproduction" = "preproduction",
    hooks: Partial<Parameters<typeof FISCAL_SLOT.drain>[0]> = {},
  ) {
    const seeded = await seedPendingEnvios(suite.db, { count: 1, entorno: environment });
    await sealAeatSecret(
      { db: suite.db, ring, nodeId: seeded.nodeId },
      {
        pfxBase64: installed.pfx.toString("base64"),
        passphrase: installed.passphrase,
        certKind: "sello",
      },
    );
    refusedFetch.mockClear();
    await FISCAL_SLOT.drain(
      {
        db: suite.db,
        ring,
        environment,
        ...hooks,
        skipRetryMs: 300_000,
        ...(signal === undefined ? {} : { signal }),
      },
      new Date("2026-07-21T00:01:00Z"),
    );
  }

  it.each(["production", "preproduction"] as const)(
    "returns unreadable replies only for setup (%s)",
    async (environment) => {
      const observeTestReply = vi.fn();
      refusedFetch.mockResolvedValueOnce(new Response("<broken>", { status: 502 }));
      await drainDueRecord(undefined, environment, {
        observeTestReply,
        setupSample: { unavailable: vi.fn(), refused: vi.fn() },
      });
      expect(refusedFetch).toHaveBeenCalledOnce();
      if (environment === "production") {
        expect(observeTestReply).not.toHaveBeenCalled();
      } else {
        expect(observeTestReply).toHaveBeenCalledWith(
          expect.objectContaining({ body: "<broken>", status: 502 }),
        );
      }
    },
  );

  it.each(["production", "preproduction"] as const)(
    "a setup sample's time limit cuts its send, and never ordinary filing (%s)",
    async (environment) => {
      const { signal } = new AbortController();
      const failed = vi.fn();
      await drainDueRecord(undefined, environment, {
        setupSample: { unavailable: vi.fn(), refused: vi.fn(), failed, signal },
      });
      const cut = environment === "preproduction";
      expect(refusedFetch.mock.calls.map(([, init]) => init?.signal)).toEqual([
        cut ? signal : undefined,
      ]);
      expect(failed.mock.calls).toEqual(cut ? [[{ reason: "unreachable" }]] : []);
    },
  );

  it("control: with no signal, the due record is sent", async () => {
    await drainDueRecord();
    expect(refusedFetch).toHaveBeenCalled();
  });

  it("hands the signal to the drain, which then sends nothing", async () => {
    const controller = new AbortController();
    controller.abort();
    await drainDueRecord(controller.signal);
    expect(refusedFetch).not.toHaveBeenCalled();
  });
});

describe("FISCAL_SLOT.resetInFlight", () => {
  const suite = useVenueDb({ migrations: TEST_MIGRATIONS });

  it("returns a fresh enviando claim to pendiente", async () => {
    const now = new Date("2026-07-21T00:01:00Z");
    const seeded = await seedPendingEnvios(suite.db, { count: 1 });
    const [registroId] = seeded.registroIds;
    await withTransaction(suite.db, (tx) =>
      tx.execute(sql`
        update verifactu_submissions set estado = 'enviando', enviado_en = ${new Date(now.getTime() - 1_000).toISOString()}
        where registro_id = ${registroId}
      `),
    );

    await FISCAL_SLOT.resetInFlight({ db: suite.db }, now);

    const rows = await suite.db.execute<{ estado: string }>(
      sql`select estado from verifactu_submissions where registro_id = ${registroId}`,
    );
    expect(rows.rows).toEqual([{ estado: "pendiente" }]);
  });
});

describe("FISCAL_SLOT.activationReadinessTarget", () => {
  it("names AEAT's preproduction seal host for a seal, and no address without a certificate", () => {
    const seal = {
      pfxBase64: randomBytes(48).toString("base64"),
      passphrase: "p",
      certKind: "sello",
    };
    expect(new URL(FISCAL_SLOT.activationReadinessTarget!(seal)!).host).toBe("prewww10.aeat.es");
    expect(FISCAL_SLOT.activationReadinessTarget!(undefined)).toBeNull();
  });
});

// The seat WIRING only; the validator and seal have their own suite in provisioning-secret.test.ts.
describe("FISCAL_SLOT.provisioningSecret", () => {
  const secret = FISCAL_SLOT.provisioningSecret!;
  const suite = useVenueDb({
    migrations: [CORE_MIGRATIONS],
    timeoutMs: 120_000,
  });
  const ring = loadKeyRing({
    WAITRON_CREDENTIALS_KEY: Buffer.alloc(32, 7).toString("base64"),
    WAITRON_CREDENTIALS_KEY_VERSION: "1",
  });
  const goodCert = {
    pfxBase64: randomBytes(48).toString("base64"),
    passphrase: "p",
    certKind: "sello",
  };

  it("requires the secret in production only (Veri*Factu files to the real AEAT there)", () => {
    expect(secret.required("production")).toBe(true);
    expect(secret.required("preproduction")).toBe(false);
  });

  it("validate throws setup.request_invalid on a malformed blob and writes nothing", async () => {
    let error: unknown;
    try {
      await secret.validate({ ...goodCert, pfxBase64: "not base64!" }, { taxId: "89890001K" });
    } catch (e) {
      error = e;
    }
    expect(isAppError(error) && hasCode(error, "setup.request_invalid") && error.params.field).toBe(
      "pfxBase64",
    );
  });

  it("seal writes the cert into the venue's fiscal.aeat vault", async () => {
    await seedTaxpayer(suite.db);
    await secret.seal({ db: suite.db, ring, nodeId: "node-a" }, goodCert);
    const readBack = await withTransaction(suite.db, (tx) =>
      getCredential(tx, ring, { purpose: "fiscal.aeat" }),
    );
    expect(readBack.certKind).toBe("sello");
  });
});

// The seat WIRING only; the rules have their own suite in venue-fields.test.ts.
describe("FISCAL_SLOT.venueFields", () => {
  it("exposes the seat and forwards to the real validator", () => {
    const seat = FISCAL_SLOT.venueFields;
    expect(seat).toBeDefined();
    const venue = {
      legalName: "Waitron SL",
      seriesCode: "Serie A",
      fullSeriesCode: "FF",
      correctiveSeriesCode: "FR",
      fullCorrectiveSeriesCode: "RF",
      operationDescription: "Venta en establecimiento",
    };
    let error: unknown;
    try {
      seat!.validate(venue);
    } catch (e) {
      error = e;
    }
    expect(isAppError(error) && hasCode(error, "setup.request_invalid") && error.params.field).toBe(
      "seriesCode",
    );
  });
});

it("supplies the Spanish default for the operation described on invoices", () => {
  expect(FISCAL_SLOT.venueFields?.defaults).toEqual({
    operationDescription: "Venta en establecimiento",
  });
});

it("validates a changed operation description through its own seat", () => {
  expect(() => FISCAL_SLOT.venueFields!.validateOperationDescription("x".repeat(501))).toThrow(
    expect.objectContaining({
      code: "setup.request_invalid",
      params: { field: "operationDescription" },
    }),
  );
  expect(() =>
    FISCAL_SLOT.venueFields!.validateOperationDescription("Venta en establecimiento"),
  ).not.toThrow();
});

it("validates a changed legal name through its own seat", () => {
  expect(() => FISCAL_SLOT.venueFields!.validateLegalName("x".repeat(121))).toThrow(
    expect.objectContaining({ code: "setup.request_invalid", params: { field: "legalName" } }),
  );
  expect(() => FISCAL_SLOT.venueFields!.validateLegalName("Waitron SL")).not.toThrow();
});

describe("the fiscal deployment history probe", () => {
  const suite = useVenueDb({ migrations: TEST_MIGRATIONS });

  it("reports an empty fiscal history as compatible", async () => {
    await expect(FISCAL_SLOT.hasNonproductionRecords!(suite.db)).resolves.toBe(false);
  });

  it.each([
    { entorno: "preproduction" as const, want: true },
    { entorno: null, want: true },
    { entorno: "production" as const, want: false },
  ])("reports $entorno history as incompatible: $want", async ({ entorno, want }) => {
    await seedPendingEnvios(suite.db, { count: 1, entorno });
    await expect(FISCAL_SLOT.hasNonproductionRecords!(suite.db)).resolves.toBe(want);
  });
});

describe("the fiscal deployment probe before fiscal migrations", () => {
  const suite = useVenueDb({ migrations: [CORE_MIGRATIONS] });
  it("keeps an empty initial setup compatible", async () => {
    await expect(FISCAL_SLOT.hasNonproductionRecords!(suite.db)).resolves.toBe(false);
  });
});

describe("the fiscal readiness rejection reader", () => {
  const suite = useVenueDb({ migrations: TEST_MIGRATIONS });

  it("distinguishes pending and interrupted samples and needs a fresh one after rejection", async () => {
    const { nodeId, registroIds } = await seedPendingEnvios(suite.db, { count: 1 });
    expect(await FISCAL_SLOT.readinessSampleState!(suite.db, nodeId)).toBe("pending");
    await suite.db.execute(sql`
      update verifactu_submissions set estado = 'enviando', enviado_en = '2026-07-21T00:01:00Z' where registro_id = ${registroIds[0]}
    `);
    expect(await FISCAL_SLOT.readinessSampleState!(suite.db, nodeId)).toBe("interrupted");
    await suite.db.execute(sql`
      update verifactu_submissions set estado = 'rechazado' where registro_id = ${registroIds[0]}
    `);
    expect(await FISCAL_SLOT.readinessSampleState!(suite.db, nodeId)).toBe("fresh");
  });

  it("returns saved rejection details without changing fiscal records or other outcomes", async () => {
    const seeded = await seedPendingEnvios(suite.db, { count: 3 });
    const [rejected, setAside, pending] = seeded.registroIds;
    await withTransaction(suite.db, async (tx) => {
      await tx.execute(
        sql`update verifactu_submissions set estado = 'rechazado', codigo_error = '1161', mensaje_error = 'Importe total incorrecto' where registro_id = ${rejected}`,
      );
      await tx.execute(
        sql`update verifactu_submissions set estado = 'retenido' where registro_id = ${setAside}`,
      );
      await tx.execute(
        sql`update verifactu_submissions set codigo_error = '999', mensaje_error = 'Retry later' where registro_id = ${pending}`,
      );
    });
    const before = await suite.db.execute(sql`select * from verifactu_records order by id`);
    expect(await FISCAL_SLOT.readinessRejections?.(suite.db, seeded.nodeId)).toEqual([
      { code: "1161", message: "Importe total incorrecto" },
    ]);
    expect(await suite.db.execute(sql`select * from verifactu_records order by id`)).toEqual(
      before,
    );
  });

  it("does not manufacture details when no rejection was saved", async () => {
    const seeded = await seedPendingEnvios(suite.db, { count: 1 });
    expect(await FISCAL_SLOT.readinessRejections?.(suite.db, seeded.nodeId)).toEqual([]);
  });

  async function installAndMark(nodeId: string, markedFingerprint: string): Promise<void> {
    await withTransaction(suite.db, (tx) =>
      recordInstall(tx, {
        nodeId,
        installedAt: new Date("2026-10-01T09:00:00.000Z"),
        source: "setup",
        personId: null,
        kind: "sello",
        fingerprint: "AA:01",
        organisation: "WAITRON SL",
        taxId: null,
        issuer: null,
        validFrom: new Date("2026-01-01T00:00:00Z"),
        validUntil: new Date("2028-01-01T00:00:00Z"),
        checkedEndpoint: null,
        checkedAt: null,
      }),
    );
    await suite.db.execute(sql`
      insert into verifactu_sending_state
        (id, proximo_envio_en, tiempo_espera_seg, certificate_refused_fingerprint, certificate_refused_at)
      values (1, '2026-10-24T22:30:00.000Z', 0, ${markedFingerprint}, '2026-10-24T22:30:00.000Z')
    `);
  }

  it("names AEAT's refusal of the installed certificate", async () => {
    const seeded = await seedPendingEnvios(suite.db, { count: 1 });
    await installAndMark(seeded.nodeId, "AA:01");
    expect(await FISCAL_SLOT.readinessRejections?.(suite.db, seeded.nodeId)).toEqual([
      { code: "fiscal.certificate_not_accepted", message: null },
    ]);
  });

  it("ignores a refusal of a certificate no longer installed", async () => {
    const seeded = await seedPendingEnvios(suite.db, { count: 1 });
    await installAndMark(seeded.nodeId, "BB:02");
    expect(await FISCAL_SLOT.readinessRejections?.(suite.db, seeded.nodeId)).toEqual([]);
  });
});

describe("FISCAL_SLOT.certificate", () => {
  const suite = useVenueDb({ migrations: TEST_MIGRATIONS, timeoutMs: 120_000 });
  const authority = makeAuthority();
  const installed = authority.issue({
    notAfter: new Date("2027-01-01T00:00:00Z"),
    policies: ["0.4.0.194112.1.1"],
  });
  const NOW = new Date("2026-10-18T11:00:00Z");
  const INSTALLED_AT = "2026-10-01T09:00:00.000Z";

  function testRing() {
    return loadKeyRing({
      WAITRON_CREDENTIALS_KEY: randomBytes(32).toString("base64"),
      WAITRON_CREDENTIALS_KEY_VERSION: "1",
    });
  }

  function revision(): Promise<string | null> {
    return withTransaction(suite.db, (tx) => credentialRevision(tx, { purpose: "fiscal.aeat" }));
  }

  async function setupSeal() {
    await seedTaxpayerNodeSif(suite.db);
    const ring = testRing();
    await sealAeatSecret(
      { db: suite.db, ring, nodeId: TAXPAYER_A.nodeId, now: () => new Date(INSTALLED_AT) },
      {
        pfxBase64: installed.pfx.toString("base64"),
        passphrase: installed.passphrase,
        certKind: "sello",
      },
    );
    return ring;
  }

  it("read answers the card for the asking node", async () => {
    const ring = await setupSeal();
    const card = await FISCAL_SLOT.certificate!.read(
      {
        db: suite.db,
        ring,
        nodeId: TAXPAYER_A.nodeId,
        authorize: async () => {},
        nameOf: async () => null,
      },
      NOW,
    );
    expect(card).toEqual({
      revision: await revision(),
      timeZone: "Europe/Madrid",
      installed: {
        kind: "sello",
        organisation: "WAITRON SL",
        taxId: "89890001K",
        taxIdMatches: true,
        issuer: "Waitron test FNMT (Test FNMT)",
        validFrom: "2026-01-01T00:00:00.000Z",
        validUntil: "2027-01-01T00:00:00.000Z",
        daysLeft: 75,
        stage: "warning",
        installedAt: INSTALLED_AT,
        source: "setup",
        installedByName: null,
        lastAcceptedAt: null,
        holder: { kind: "company", legalName: "WAITRON SL", taxId: "89890001K" },
        nameDiffers: false,
      },
    });
  });

  it("a refusal is remembered for the installed certificate, and shown on its card", async () => {
    const ring = await setupSeal();
    const { read, refusal } = FISCAL_SLOT.certificate!;
    const { nodeId } = TAXPAYER_A;
    const card = async () => {
      const db = suite.db;
      const deps = { db, ring, nodeId, authorize: async () => {}, nameOf: async () => null };
      return (await read(deps, NOW)).installed;
    };
    const tested = await withTransaction(suite.db, (tx) => refusal!.installed(tx, nodeId));
    expect(tested).toBe(installed.fingerprint);
    await withTransaction(suite.db, (tx) => refusal!.mark(tx, tested!, NOW));
    expect(await card()).toMatchObject({ notAcceptedAt: NOW.toISOString() });
  });

  it("install refuses a wrong passphrase without reaching the network", async () => {
    const ring = await setupSeal();
    const before = await revision();
    const candidate = authority.issue();
    vi.mocked(mtlsFetch).mockClear();

    const answer = await FISCAL_SLOT.certificate!.install(
      {
        db: suite.db,
        ring,
        nodeId: TAXPAYER_A.nodeId,
        environment: "preproduction",
        authorize: async () => ({ personId: "p-1" }),
      },
      {
        pfxBase64: candidate.pfx.toString("base64"),
        passphrase: "not-the-pass",
        expectedRevision: before,
      },
      NOW,
    );

    expect(answer).toEqual({ outcome: "refused", reason: "passphrase_wrong", field: "passphrase" });
    expect(mtlsFetch).not.toHaveBeenCalled();
    expect(await revision()).toBe(before);
  });
});
