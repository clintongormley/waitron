import { randomBytes } from "node:crypto";
import { credentialRevision, loadKeyRing, type KeyRing } from "@waitron/credentials";
import { recordSale } from "@waitron/core";
import { sales, withTransaction } from "@waitron/db";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { seedPerson } from "@waitron/db/testing/seed.js";
import { eq } from "drizzle-orm";
import { beforeEach, afterEach, describe, expect, it, vi } from "vitest";
import {
  makeAuthority,
  mtlsMaterialFor,
  SIN_DATOS_BODY,
  startAnsweringServer,
  type AnsweringServer,
} from "../test/certificate-fixtures.js";
import { seedTaxpayerWithSif } from "../test/fixtures.js";
import { TEST_MIGRATIONS } from "../test/migrations.js";
import { saleInput, steadyClock } from "../test/write-path-fixtures.js";
import { aeatClientResolver, mtlsFetch } from "./aeat-transport.js";
import { VerifactuBackend } from "./backend.js";
import { checkCertificate } from "./certificate-check-file.js";
import { latestInstall } from "./certificate-record.js";
import { prepareCertificateSave } from "./certificate-save.js";
import { sealAeatSecret } from "./provisioning-secret.js";

const suite = useVenueDb({ migrations: TEST_MIGRATIONS, timeoutMs: 120_000 });
beforeEach(async () => {
  await seedPerson(suite.db, { id: "p-1", displayName: "Installing manager" });
});

const authority = makeAuthority();
const oldCert = authority.issue();
const newCert = authority.issue({ commonName: "NEW CERT" });
const NOW = new Date("2026-10-18T11:00:00Z");
const NIF = "89890001K";
const TAXPAYER = { personId: "p-1", legalName: "Waitron SL", taxId: NIF };

const servers: AnsweringServer[] = [];
afterEach(async () => {
  await Promise.all(servers.splice(0).map((s) => s?.close()));
});

function testRing(): KeyRing {
  return loadKeyRing({
    WAITRON_CREDENTIALS_KEY: randomBytes(32).toString("base64"),
    WAITRON_CREDENTIALS_KEY_VERSION: "1",
  });
}

function fileOf(file: { pfx: Buffer; passphrase: string }) {
  return { pfxBase64: file.pfx.toString("base64"), passphrase: file.passphrase };
}

function bodyOf(file: { pfx: Buffer; passphrase: string }, expectedRevision: string | null) {
  return { ...fileOf(file), expectedRevision };
}

function revision(): Promise<string | null> {
  return withTransaction(suite.db, (tx) => credentialRevision(tx, { purpose: "fiscal.aeat" }));
}

describe("checking and installing a certificate beside the sale path", () => {
  it("a sale commits while the live check is held open", async () => {
    const { nodeId, seriesId } = await seedTaxpayerWithSif(suite.db, { nif: NIF });
    const ring = testRing();
    let release!: () => void;
    const hold = new Promise<void>((resolve) => (release = resolve));
    let arrived!: () => void;
    const requestArrived = new Promise<void>((resolve) => (arrived = resolve));
    const server = await startAnsweringServer(authority, {
      status: 200,
      body: SIN_DATOS_BODY,
      hold,
      onRequest: () => arrived(),
    });
    servers.push(server);

    const check = checkCertificate(
      {
        db: suite.db,
        ring,
        nodeId,
        environment: "preproduction",
        signal: new AbortController().signal,
        authorize: async () => TAXPAYER,
        clock: () => NOW,
        transport: {
          endpointFor: () => server.origin,
          fetchFor: (material) => mtlsFetch(material, authority.caPem),
        },
      },
      fileOf(newCert),
      NOW,
    );
    // Released in `finally`, so a failed expectation cannot leave the check pending.
    try {
      await requestArrived;

      const backend = new VerifactuBackend({
        deploymentEnvironment: "production",
        clock: steadyClock,
        db: suite.db,
      });
      const { saleId } = await withTransaction(suite.db, (tx) =>
        recordSale(tx, backend, saleInput({ nodeId, seriesId })),
      );
      const [sale] = await suite.db.select().from(sales).where(eq(sales.id, saleId));
      expect(sale?.id).toBe(saleId);
    } finally {
      release();
    }

    await expect(check).resolves.toEqual({ reason: "valid", nameBound: true });
  });

  it("commits a sale while two passes share the first opening after restart", async () => {
    const { nodeId, seriesId } = await seedTaxpayerWithSif(suite.db, { nif: NIF });
    const ring = testRing();
    await sealAeatSecret(
      { db: suite.db, ring, nodeId, now: () => NOW },
      { ...bodyOf(oldCert, null), certKind: "representante" },
    );
    let arrive!: () => void;
    let release!: () => void;
    const started = new Promise<void>((resolve) => (arrive = resolve));
    const gate = new Promise<void>((resolve) => (release = resolve));
    const opener = await import("./certificate-open.js");
    const open = opener.openCertificate;
    const spy = vi.spyOn(opener, "openCertificate").mockImplementationOnce(async (...args) => {
      arrive();
      await gate;
      return open(...args);
    });
    const resolver = aeatClientResolver({
      db: suite.db,
      ring,
      endpointFor: () => "https://example.test",
      fetchFor: mtlsFetch,
    });
    const passes = Promise.all([resolver.resolve(), resolver.resolve()]);
    try {
      expect(
        await Promise.race([started.then(() => "opening"), passes.then(() => "resolved")]),
      ).toBe("opening");
      const backend = new VerifactuBackend({
        deploymentEnvironment: "production",
        clock: steadyClock,
        db: suite.db,
      });
      const { saleId } = await withTransaction(suite.db, (tx) =>
        recordSale(tx, backend, saleInput({ nodeId, seriesId })),
      );
      const [sale] = await suite.db.select().from(sales).where(eq(sales.id, saleId));
      expect(sale?.id).toBe(saleId);
      release();
      const [first, second] = await passes;
      expect(first.certificateFingerprint?.()).toBeTruthy();
      expect(second.certificateFingerprint?.()).toBe(first.certificateFingerprint?.());
      await resolver.resolve();
      expect(spy).toHaveBeenCalledTimes(1);
    } finally {
      release();
      spy.mockRestore();
      await passes;
      await resolver.closeAll();
    }
  });

  it("a pass that resolved its client before the install keeps the old certificate, and the next pass uses the new one", async () => {
    const { nodeId } = await seedTaxpayerWithSif(suite.db, { nif: NIF });
    const ring = testRing();
    await sealAeatSecret(
      { db: suite.db, ring, nodeId, now: () => new Date("2026-10-18T10:00:00Z") },
      { ...bodyOf(oldCert, null), certKind: "representante" },
    );
    const server = await startAnsweringServer(authority, { status: 200, body: SIN_DATOS_BODY });
    servers.push(server);
    const transportDeps = {
      db: suite.db,
      ring,
      endpointFor: () => server.origin,
      fetchFor: (m: Parameters<typeof mtlsFetch>[0]) => mtlsFetch(m, authority.caPem),
    };
    const header = { ObligadoEmision: { NombreRazon: "Waitron SL", NIF } };
    const filter = { Ejercicio: "2026", Periodo: "10" };

    const running = aeatClientResolver(transportDeps);
    const clientA = await running.resolve();
    try {
      const deps = { db: suite.db, ring, nodeId, clock: () => NOW };
      await expect(
        checkCertificate(
          {
            ...deps,
            environment: "preproduction",
            signal: new AbortController().signal,
            authorize: async () => TAXPAYER,
            transport: transportDeps,
          },
          fileOf(newCert),
          NOW,
        ),
      ).resolves.toEqual({ reason: "valid", nameBound: true });
      const certificate = bodyOf(newCert, await revision());
      const saving = await prepareCertificateSave(deps, TAXPAYER, certificate);
      await withTransaction(suite.db, (tx) => saving.write(tx, "p-1"));
      saving.committed();
      expect(await latestInstall(suite.db, nodeId)).toMatchObject({
        source: "dashboard",
        fingerprint: newCert.fingerprint,
      });

      await clientA.consultar(header, filter);
      expect(server.sawClientCn()).toBe(mtlsMaterialFor(authority, oldCert).clientCn);
    } finally {
      await running.closeAll();
    }

    const spy = vi.spyOn(await import("./certificate-open.js"), "openCertificate");
    const next = aeatClientResolver(transportDeps);
    try {
      await (await next.resolve()).consultar(header, filter);
      expect(server.sawClientCn()).toBe("NEW CERT");
      expect(spy).not.toHaveBeenCalled();
    } finally {
      spy.mockRestore();
      await next.closeAll();
    }
  });
});
