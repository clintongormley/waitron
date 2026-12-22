import { allocationRows } from "@waitron/fiscal-verifactu/test/allocation-rows.js";
import { vi } from "vitest";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { invoiceSeries, readCurrentMasterKey, taxpayer } from "@waitron/db";
import { loadKeyRing, readNodeSigningKey } from "@waitron/credentials";
import { parseModuleConfig } from "@waitron/module";
import { TEST_MIGRATIONS } from "@waitron/fiscal-verifactu/test/migrations.js";
import { hourFirstFiscalFixture } from "../test/hour-first-fiscal.js";
import { ALL_MODULES } from "@waitron/composition";
import { provisionVenue, recoverProvisionedVenue, venueModuleConfig } from "./provision.js";
import { establishNodeIdentity } from "./node-identity.js";
import { seedTermZeroMembership } from "./membership-seed.js";
import { activateFirstFiscal, type FirstSetupOutput } from "./first-fiscal-activation.js";
import type { SetupDeps } from "./setup-api-deps.js";
import { createFakeTimersHourClock } from "./testing/hour-test-clock.js";
vi.mock("@waitron/fiscal-verifactu/src/hour-clock-time-service.js", () => ({
  observeTimeServiceHourClock: async () => ({
    source: "internet",
    result: "usable",
    instantMs: Date.now(),
    uncertaintyMs: 500,
    wallStartedMs: Date.now(),
    wallFinishedMs: Date.now(),
    monotonicStartedMs: performance.now(),
    monotonicFinishedMs: performance.now(),
  }),
}));
vi.mock("@waitron/fiscal-verifactu/src/hour-release.js", () => ({
  readHourRelease: () => ({ instantMs: Date.parse("2026-10-15T00:00:00Z") }),
}));
beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date", "performance"] });
  vi.setSystemTime("2026-10-16T11:40:00Z");
});
const suite = useVenueDb({ migrations: TEST_MIGRATIONS });
const fixtures: Awaited<ReturnType<typeof hourFirstFiscalFixture>>[] = [];
afterEach(async () => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  await Promise.all(fixtures.splice(0).map((f) => f.dispose()));
});
async function fixture(certificate?: { pfxBase64: string; passphrase: string }) {
  const modules = ALL_MODULES.filter((module) =>
    ["core", "fiscal-verifactu", "fiscal-none"].includes(module.name),
  ).map((m) =>
    m.name !== "fiscal-verifactu" || certificate !== undefined
      ? m
      : {
          ...m,
          fiscal: {
            ...m.fiscal!,
            provisioningSecret: {
              required: () => false,
              validate: (raw: unknown) => raw,
              seal: async () => {},
            },
          },
        },
  );
  const f = await hourFirstFiscalFixture({
    clock: createFakeTimersHourClock(),
    database: () => suite.db,
    modules,
  });
  fixtures.push(f);
  const { host, staged } = f;
  const ring = loadKeyRing({ WAITRON_CREDENTIALS_KEY: Buffer.alloc(32, 9).toString("base64") });
  let activations = 0,
    publications = 0;
  const deps: SetupDeps = {
    environment: "production",
    db: suite.db,
    node: suite.node,
    ring,
    firstFiscal: host,
    provision: async (req, beforeTransaction) => {
      activations++;
      return provisionVenue(
        {
          ownerDb: suite.db,
          stateDir: f.stateDir,
          database: "synthetic",
          moduleConfig: venueModuleConfig(
            parseModuleConfig({}, f.modules),
            req.venue.fiscalTerritory,
          ),
          beforeTransaction,
        },
        req,
        host.modules,
      );
    },
    recoverProvision: (req) => recoverProvisionedVenue(suite.db, req, host.modules),
    assertFiscalReady: async () => {},
    establishIdentity: (nodeId) =>
      establishNodeIdentity({ ownerDb: suite.db, node: suite.node, ring }, nodeId),
    seedMembership: (nodeId) =>
      seedTermZeroMembership(
        { db: suite.db, node: suite.node, ring },
        nodeId,
        "https://test.example",
      ),
    persistTrading: async () => {
      expect(await readCurrentMasterKey(suite.db)).toBeNull();
      publications++;
    },
  };
  const body = {
    mode: "live",
    ...(certificate === undefined ? {} : { aeatCert: certificate }),
    email: {
      server: "smtp.example.test",
      port: 465,
      encryption: "tls",
      user: "",
      password: "",
      from: "venue@example.test",
    },
  };
  const output: FirstSetupOutput = { log: vi.fn() };
  const activate = (owner = f.ownerAttempt) =>
    host.coordinator.run((hold) => activateFirstFiscal(host, deps, owner, body, hold, output));
  return {
    ...f,
    host,
    staged,
    activate,
    output,
    counts: () => ({ activations, publications }),
    ring,
  };
}
it("saves the returned key at publication after the exact fiscal commit", async () => {
  const f = await fixture();
  const result = await f.activate();
  expect(result.nodeId).toBe(f.staged.stage.nodeId);
  expect(await readCurrentMasterKey(suite.db)).toMatchObject({
    name: f.output.pack!.masterKeyName,
  });
  expect(f.output.pack!.masterKey).not.toBe(f.staged.masterKey);
  expect(f.counts()).toEqual({ activations: 1, publications: 1 });
  expect(await allocationRows(suite.db)).toHaveLength(1);
});

it("browser setup records a readable certificate against its committed node", async () => {
  const { makeAuthority } = await import("@waitron/fiscal-verifactu/test/certificate-fixtures.js");
  const { verifactuCertificates } = await import("@waitron/fiscal-verifactu/src/schema/index.js");
  const candidate = makeAuthority().issue({
    organizationIdentifier: "VATES-50000000R",
    policies: ["0.4.0.194112.1.1"],
  });
  const f = await fixture({
    pfxBase64: candidate.pfx.toString("base64"),
    passphrase: candidate.passphrase,
  });
  const result = await f.activate();
  const rows = await suite.db.select().from(verifactuCertificates);
  expect(rows).toHaveLength(1);
  expect(rows[0]).toMatchObject({
    nodeId: result.nodeId,
    fingerprint: candidate.fingerprint,
    source: "setup",
    personId: null,
    kind: "sello",
  });
});

it("browser setup refuses another taxpayer's certificate before making anything", async () => {
  const { makeAuthority } = await import("@waitron/fiscal-verifactu/test/certificate-fixtures.js");
  const { verifactuCertificates, verifactuRecords } =
    await import("@waitron/fiscal-verifactu/src/schema/index.js");
  const other = makeAuthority().issue({ organizationIdentifier: "VATES-B12345674" });
  const f = await fixture({
    pfxBase64: other.pfx.toString("base64"),
    passphrase: other.passphrase,
  });
  const before = await f.store.read();
  await expect(f.activate()).rejects.toMatchObject({
    code: "setup.certificate_refused",
    params: {
      field: "pfxBase64",
      reason: "other_taxpayer",
      certificateTaxId: "B12345674",
      taxId: "50000000R",
    },
  });
  expect(f.counts()).toEqual({ activations: 0, publications: 0 });
  expect(await suite.db.select().from(taxpayer)).toEqual([]);
  expect(await suite.db.select().from(invoiceSeries)).toEqual([]);
  expect(await suite.db.select().from(verifactuRecords)).toEqual([]);
  expect(await suite.db.select().from(verifactuCertificates)).toEqual([]);
  expect(await allocationRows(suite.db)).toEqual([]);
  expect(await readNodeSigningKey(suite.node, f.ring, f.staged.stage.nodeId)).toBeNull();
  expect(await f.store.read()).toEqual(before);
});
