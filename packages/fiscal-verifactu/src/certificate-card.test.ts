import { randomBytes } from "node:crypto";
import { credentialRevision, loadKeyRing, putCredential, type KeyRing } from "@waitron/credentials";
import { withTransaction, type Transaction } from "@waitron/db";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { eq, sql } from "drizzle-orm";
import { afterAll, describe, expect, it, vi } from "vitest";
import { makeAuthority, personalSubject, type Candidate } from "../test/certificate-fixtures.js";
import { seedPendingEnvios } from "../test/drain-fixtures.js";
import { seedTaxpayerNodeSif, TAXPAYER_A } from "../test/fixtures.js";
import { TEST_MIGRATIONS } from "../test/migrations.js";
import { readCertMaterial } from "./aeat-transport.js";
import { lastAcceptedQuery, readCertificateCard } from "./certificate-card.js";
import * as opener from "./certificate-open.js";
import { recordInstall } from "./certificate-record.js";
import { sealAeatSecret } from "./provisioning-secret.js";
import { verifactuSubmissions } from "./schema/index.js";

const suite = useVenueDb({ migrations: TEST_MIGRATIONS, timeoutMs: 120_000 });

const authority = makeAuthority();
const NOW = new Date("2026-10-18T11:00:00Z");
const INSTALLED_AT = "2026-10-01T09:00:00.000Z";
// 75 calendar days after 2026-10-18 in Madrid: inside a sello's 90-day warning, outside its 30.
const certificate = authority.issue({
  notAfter: new Date("2027-01-01T00:00:00Z"),
  policies: ["0.4.0.194112.1.1"],
});

function testRing(): KeyRing {
  return loadKeyRing({
    WAITRON_CREDENTIALS_KEY: randomBytes(32).toString("base64"),
    WAITRON_CREDENTIALS_KEY_VERSION: "1",
  });
}

const ring = testRing();

function revision(): Promise<string | null> {
  return withTransaction(suite.db, (tx) => credentialRevision(tx, { purpose: "fiscal.aeat" }));
}

async function sealSetup(nodeId: string, file: Candidate = certificate): Promise<void> {
  await sealAeatSecret(
    { db: suite.db, ring, nodeId, now: () => new Date(INSTALLED_AT) },
    { pfxBase64: file.pfx.toString("base64"), passphrase: file.passphrase, certKind: "sello" },
  );
}

function depsFor(
  nodeId: string,
  overrides: Partial<Parameters<typeof readCertificateCard>[0]> = {},
): Parameters<typeof readCertificateCard>[0] {
  return {
    db: suite.db,
    ring,
    nodeId,
    authorize: async () => {},
    nameOf: async () => null,
    ...overrides,
  };
}

const SETUP_INSTALLED = {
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
} as const;

async function setEnvio(
  registroId: string,
  estado: string,
  confirmadoEn: string | null,
): Promise<void> {
  await suite.db
    .update(verifactuSubmissions)
    .set({ estado, confirmadoEn: confirmadoEn === null ? null : new Date(confirmadoEn) })
    .where(eq(verifactuSubmissions.registroId, registroId));
}

async function recordDashboardInstall(): Promise<void> {
  const replacement = authority.issue({ notAfter: new Date("2027-01-01T00:00:00Z") });
  await withTransaction(suite.db, (tx) =>
    recordInstall(tx, {
      nodeId: TAXPAYER_A.nodeId,
      installedAt: new Date("2026-10-10T08:00:00.000Z"),
      source: "dashboard",
      personId: "p-1",
      kind: "representante",
      fingerprint: replacement.fingerprint,
      organisation: "WAITRON SL",
      taxId: "89890001K",
      issuer: "Waitron test FNMT (Test FNMT)",
      validFrom: new Date("2026-01-01T00:00:00Z"),
      validUntil: new Date("2027-01-01T00:00:00Z"),
      checkedEndpoint: "https://example.test",
      checkedAt: new Date("2026-10-10T08:00:07.000Z"),
    }),
  );
}

describe("readCertificateCard", () => {
  it("answers no revision and nothing installed for an empty vault", async () => {
    await seedTaxpayerNodeSif(suite.db);
    await expect(readCertificateCard(depsFor(TAXPAYER_A.nodeId), NOW)).resolves.toEqual({
      revision: null,
      timeZone: "Europe/Madrid",
      installed: null,
    });
  });

  it("answers the vault's revision and nothing installed when the vault has no install row", async () => {
    await seedTaxpayerNodeSif(suite.db);
    await withTransaction(suite.db, (tx) =>
      putCredential(tx, testRing(), {
        personId: null,
        purpose: "fiscal.aeat",
        value: { pfxBase64: "AAAA", passphrase: "x", certKind: "sello" },
      }),
    );
    const card = await readCertificateCard(depsFor(TAXPAYER_A.nodeId), NOW);
    expect(card).toEqual({
      revision: await revision(),
      timeZone: "Europe/Madrid",
      installed: null,
    });
    expect(card.revision).not.toBeNull();
  });

  it("answers every fact of a company's setup install, nothing of its representative", async () => {
    await seedTaxpayerNodeSif(suite.db);
    await sealSetup(TAXPAYER_A.nodeId);
    const nameOf = vi.fn(async () => "Never asked");

    const card = await readCertificateCard(depsFor(TAXPAYER_A.nodeId, { nameOf }), NOW);

    expect(card).toEqual({
      revision: await revision(),
      timeZone: "Europe/Madrid",
      installed: SETUP_INSTALLED,
    });
    expect(card.installed).not.toHaveProperty("checkedAt");
    expect(nameOf).not.toHaveBeenCalled();
    const text = JSON.stringify(card);
    expect(text).not.toContain("ANA GARCIA");
    expect(text).not.toContain("12345678Z");
    expect(text).not.toContain(certificate.passphrase);
  });

  it("names the person who installed a dashboard install, asked inside the read transaction", async () => {
    await seedTaxpayerNodeSif(suite.db);
    await sealSetup(TAXPAYER_A.nodeId);
    await recordDashboardInstall();
    let seenTx: Transaction | null = null;
    const authorize = vi.fn(async (tx: Transaction) => {
      seenTx = tx;
    });
    const nameOf = vi.fn(async (tx: Transaction, personId: string) => {
      expect(tx).toBe(seenTx);
      return personId === "p-1" ? "Marta Ruiz" : null;
    });

    const card = await readCertificateCard(depsFor(TAXPAYER_A.nodeId, { authorize, nameOf }), NOW);

    expect(card.installed).toEqual({
      ...SETUP_INSTALLED,
      kind: "representante",
      // A representante's warning starts at 60 days, so 75 days left is no stage yet.
      stage: null,
      installedAt: "2026-10-10T08:00:00.000Z",
      source: "dashboard",
      checkedAt: "2026-10-10T08:00:07.000Z",
      installedByName: "Marta Ruiz",
    });
    expect(nameOf).toHaveBeenCalledWith(seenTx, "p-1");
  });

  it("says the tax ID does not match when the certificate names another taxpayer", async () => {
    await seedTaxpayerNodeSif(suite.db);
    await sealSetup(
      TAXPAYER_A.nodeId,
      authority.issue({
        organizationIdentifier: "VATES-B12345674",
        notAfter: new Date("2027-01-01T00:00:00Z"),
      }),
    );
    const card = await readCertificateCard(depsFor(TAXPAYER_A.nodeId), NOW);
    expect(card.installed).toMatchObject({ taxId: "B12345674", taxIdMatches: false });
  });

  it("answers null for the match when the certificate names no tax ID", async () => {
    await seedTaxpayerNodeSif(suite.db);
    await sealSetup(
      TAXPAYER_A.nodeId,
      authority.issue({
        organizationIdentifier: null,
        notAfter: new Date("2027-01-01T00:00:00Z"),
      }),
    );
    const card = await readCertificateCard(depsFor(TAXPAYER_A.nodeId), NOW);
    expect(card.installed).toMatchObject({ taxId: null, taxIdMatches: null });
  });

  it("answers expired, with negative days left, for a certificate past its end", async () => {
    await seedTaxpayerNodeSif(suite.db);
    await sealSetup(TAXPAYER_A.nodeId);
    const card = await readCertificateCard(
      depsFor(TAXPAYER_A.nodeId),
      new Date("2027-01-03T12:00:00Z"),
    );
    expect(card.installed).toMatchObject({ daysLeft: -2, stage: "expired" });
  });

  it("says that a certificate is not valid yet, by the time it is given", async () => {
    await seedTaxpayerNodeSif(suite.db);
    await sealSetup(TAXPAYER_A.nodeId);
    const at = async (now: Date) =>
      (await readCertificateCard(depsFor(TAXPAYER_A.nodeId), now)).installed!;
    const from = new Date((await at(NOW)).validFrom);
    expect(await at(from)).not.toHaveProperty("notYetValid");
    expect(await at(new Date(from.getTime() - 1))).toMatchObject({ notYetValid: true });
  });

  it("answers the latest acceptance at or after the install, either accepted state, on any node", async () => {
    await seedTaxpayerNodeSif(suite.db);
    const seeded = await seedPendingEnvios(suite.db, { count: 5 });
    const other = await seedPendingEnvios(suite.db, { count: 1 });
    await sealSetup(seeded.nodeId);
    const [before, atInstall, withErrors, refused, pending] = seeded.registroIds as [
      string,
      string,
      string,
      string,
      string,
    ];
    await setEnvio(before, "aceptado", "2026-09-30T23:00:00.000Z");
    await setEnvio(atInstall, "aceptado", INSTALLED_AT);
    await setEnvio(withErrors, "aceptado_con_errores", "2026-10-05T10:00:00.000Z");
    await setEnvio(refused, "rechazado", "2026-10-06T10:00:00.000Z");
    await setEnvio(pending, "pendiente", null);
    await setEnvio(other.registroIds[0] as string, "aceptado", "2026-10-07T10:00:00.000Z");

    const card = await readCertificateCard(depsFor(seeded.nodeId), NOW);
    expect(card.installed?.lastAcceptedAt).toBe("2026-10-07T10:00:00.000Z");

    await setEnvio(other.registroIds[0] as string, "pendiente", null);
    const ownNode = await readCertificateCard(depsFor(seeded.nodeId), NOW);
    expect(ownNode.installed?.lastAcceptedAt).toBe("2026-10-05T10:00:00.000Z");

    await setEnvio(withErrors, "pendiente", null);
    const atBoundary = await readCertificateCard(depsFor(seeded.nodeId), NOW);
    expect(atBoundary.installed?.lastAcceptedAt).toBe(INSTALLED_AT);
  });

  it("walks the confirmation index newest first for the latest acceptance", async () => {
    const plan = await withTransaction(suite.db, async (tx) => {
      const query = lastAcceptedQuery(tx, new Date(INSTALLED_AT)).toSQL();
      const parts = query.sql.split("?");
      const chunks = parts.flatMap((part, i) =>
        i < query.params.length ? [sql.raw(part), sql`${query.params[i]}`] : [sql.raw(part)],
      );
      return tx.execute<{ detail: string }>(sql`explain query plan ${sql.join(chunks)}`);
    });
    const detail = plan.rows.map((row) => row.detail).join("\n");
    expect(detail).toContain(
      "SEARCH verifactu_submissions USING INDEX verifactu_submissions_confirmado_idx (confirmado_en>?)",
    );
    expect(detail).not.toContain("TEMP B-TREE");
  });

  it("answers no acceptance when every accepted envío predates the install", async () => {
    await seedTaxpayerNodeSif(suite.db);
    const seeded = await seedPendingEnvios(suite.db, { count: 1 });
    await sealSetup(seeded.nodeId);
    await setEnvio(seeded.registroIds[0] as string, "aceptado", "2026-09-30T23:00:00.000Z");
    const card = await readCertificateCard(depsFor(seeded.nodeId), NOW);
    expect(card.installed?.lastAcceptedAt).toBeNull();
  });

  it("refuses to match a certificate when there is no taxpayer", async () => {
    await sealSetup(TAXPAYER_A.nodeId);
    await expect(readCertificateCard(depsFor(TAXPAYER_A.nodeId), NOW)).rejects.toThrow(
      "taxpayer is empty",
    );
  });

  it("runs authorize first, inside the one read transaction, and reads nothing after it refuses", async () => {
    await seedTaxpayerNodeSif(suite.db);
    await sealSetup(TAXPAYER_A.nodeId);
    await recordDashboardInstall();
    const refusal = new Error("not permitted");
    const nameOf = vi.fn(async () => "Marta Ruiz");
    const authorize = vi.fn(async (tx: Transaction) => {
      expect(await credentialRevision(tx, { purpose: "fiscal.aeat" })).not.toBeNull();
      throw refusal;
    });
    await expect(
      readCertificateCard(depsFor(TAXPAYER_A.nodeId, { authorize, nameOf }), NOW),
    ).rejects.toBe(refusal);
    expect(authorize).toHaveBeenCalledTimes(1);
    expect(nameOf).not.toHaveBeenCalled();
  });

  it("without authorize it only reads: a change waiting to be delivered still waits", async () => {
    await seedTaxpayerNodeSif(suite.db);
    await sealSetup(TAXPAYER_A.nodeId);
    const authorised = await readCertificateCard(depsFor(TAXPAYER_A.nodeId), NOW);
    await suite.db.execute(sql`insert into change_log (id, payload) values ('1', '{}')`);
    const seat = depsFor(TAXPAYER_A.nodeId, { authorize: null });
    expect(await readCertificateCard(seat, NOW)).toEqual(authorised);
    expect((await suite.db.execute(sql`select id from change_log`)).rows).toHaveLength(1);
  });
});

describe("the refused-certificate mark on the card", () => {
  async function markRefused(fingerprint: string): Promise<void> {
    await suite.db.execute(sql`
      insert into verifactu_sending_state
        (id, proximo_envio_en, tiempo_espera_seg, certificate_refused_fingerprint, certificate_refused_at)
      values (1, ${NOW.toISOString()}, 0, ${fingerprint}, '2026-10-12T07:30:00.000Z')
    `);
  }

  it("says when AEAT refused the installed certificate", async () => {
    await seedTaxpayerNodeSif(suite.db);
    await sealSetup(TAXPAYER_A.nodeId);
    await markRefused(certificate.fingerprint);
    const card = await readCertificateCard(depsFor(TAXPAYER_A.nodeId), NOW);
    expect(card.installed?.notAcceptedAt).toBe("2026-10-12T07:30:00.000Z");
  });

  it("hides a refusal of another certificate", async () => {
    await seedTaxpayerNodeSif(suite.db);
    await sealSetup(TAXPAYER_A.nodeId);
    await markRefused(authority.issue().fingerprint);
    const card = await readCertificateCard(depsFor(TAXPAYER_A.nodeId), NOW);
    expect(card.installed).not.toHaveProperty("notAcceptedAt");
  });
});

describe("whom the card names", () => {
  const NOBODY = { kind: "person", legalName: null, taxId: null };
  const FIXTURE = { kind: "person", legalName: "TEST SAMPLE FIXTURE", taxId: "00000000T" };
  const person = (surname = "TEST SAMPLE") =>
    authority.issue({ ...personalSubject, surname, notAfter: new Date("2027-01-01T00:00:00Z") });
  const open = vi.spyOn(opener, "openCertificate");
  const named = async (overrides: Parameters<typeof depsFor>[1] = {}) => {
    const { installed } = await readCertificateCard(depsFor(TAXPAYER_A.nodeId, overrides), NOW);
    return { holder: installed?.holder, nameDiffers: installed?.nameDiffers };
  };
  const store = (file: Candidate, passphrase = file.passphrase) =>
    withTransaction(suite.db, (tx) =>
      putCredential(tx, ring, {
        personId: null,
        purpose: "fiscal.aeat",
        value: { pfxBase64: file.pfx.toString("base64"), passphrase, certKind: "representante" },
      }),
    );
  const install = async (file: Candidate) => {
    await seedTaxpayerNodeSif(suite.db);
    await sealSetup(TAXPAYER_A.nodeId, file);
    open.mockClear();
  };
  afterAll(() => open.mockRestore());

  it("names a company from the install record, and opens no file", async () => {
    await install(authority.issue({ organisation: "OTHER SL" }));
    expect(await named()).toEqual({
      holder: { kind: "company", legalName: "OTHER SL", taxId: "89890001K" },
      nameDiffers: true,
    });
    await suite.db.execute(sql`update taxpayer set legal_name = 'Óther, S.L.'`);
    expect(await named()).toMatchObject({ nameDiffers: false });
    expect(open).not.toHaveBeenCalled();
  });

  it("opens a person's file once for two readers at once, filing and later readers", async () => {
    await install(person());
    const shown = { holder: FIXTURE, nameDiffers: true };
    expect(await Promise.all([named(), named()])).toEqual([shown, shown]);
    await readCertMaterial(suite.db, ring);
    expect(await named({ authorize: null })).toEqual(shown);
    expect(open).toHaveBeenCalledTimes(1);
  });

  it("a replaced certificate changes the name", async () => {
    await install(person());
    await named();
    await sealSetup(TAXPAYER_A.nodeId, person("ANOTHER"));
    expect(await named()).toMatchObject({ holder: { legalName: "ANOTHER FIXTURE" } });
  });

  it("opens the file with no transaction open", async () => {
    await install(person());
    const { openCertificate } = await vi.importActual<typeof opener>("./certificate-open.js");
    open.mockImplementationOnce(async (...file) => {
      await withTransaction(suite.db, async () => {});
      return openCertificate(...file);
    });
    expect(await named()).toMatchObject({ holder: FIXTURE });
  });

  it("a vault that holds another certificate lends the card no name", async () => {
    await install(person());
    await store(person("ANOTHER"));
    expect(await named()).toEqual({ holder: NOBODY, nameDiffers: false });
  });

  it("the card still answers when the stored certificate cannot be decrypted", async () => {
    await install(person());
    expect(await named({ ring: testRing() })).toEqual({ holder: NOBODY, nameDiffers: false });
    expect(open).not.toHaveBeenCalled();
    expect(await named()).toMatchObject({ holder: FIXTURE });
  });

  it("the card still answers when nothing is stored, or the file does not open", async () => {
    const file = person();
    await install(file);
    await store(file, "wrong");
    expect(await named()).toEqual({ holder: NOBODY, nameDiffers: false });
    await named();
    expect(open).toHaveBeenCalledTimes(2);
    await suite.db.execute(sql`delete from venue_credentials`);
    expect(await named()).toEqual({ holder: NOBODY, nameDiffers: false });
  });

  it("opens nothing for a person without the right", async () => {
    await install(person());
    const refusal = new Error("not permitted");
    const authorize = () => Promise.reject(refusal);
    await expect(named({ authorize })).rejects.toBe(refusal);
    expect(open).not.toHaveBeenCalled();
  });
});
