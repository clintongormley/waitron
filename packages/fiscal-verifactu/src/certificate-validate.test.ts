import { randomBytes } from "node:crypto";
import { setTimeout as delay } from "node:timers/promises";
import { recordSale } from "@waitron/core";
import { credentialRevision, loadKeyRing, putCredential } from "@waitron/credentials";
import { withTransaction } from "@waitron/db";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { AppError } from "@waitron/shared";
import { SOAP_ENDPOINTS_SELLO } from "@waitron/verifactu";
import { eq, sql } from "drizzle-orm";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  makeAuthority,
  SIN_DATOS_BODY,
  SOAP_FAULT_BODY,
  startAnsweringServer,
  type AnsweringServer,
} from "../test/certificate-fixtures.js";
import { seedTaxpayerNodeSif, seedTaxpayerWithSif, TAXPAYER_A } from "../test/fixtures.js";
import { TEST_MIGRATIONS } from "../test/migrations.js";
import { RC4_CANDIDATE } from "../test/openssl-certificates.js";
import { saleInput, steadyClock } from "../test/write-path-fixtures.js";
import { mtlsFetch } from "./aeat-transport.js";
import { VerifactuBackend } from "./backend.js";
import { validateCertificate, type ValidateDeps } from "./certificate-validate.js";
import { verifactuRecords } from "./schema/index.js";
import { FISCAL_SLOT } from "./slot.js";

vi.mock("./aeat-transport.js", async (importOriginal) => {
  const actual = await importOriginal<typeof import("./aeat-transport.js")>();
  return { ...actual, mtlsFetch: vi.fn(actual.mtlsFetch) };
});

const suite = useVenueDb({ migrations: TEST_MIGRATIONS, timeoutMs: 120_000 });
const authority = makeAuthority();
/** A representative's file: it names no seal policy. */
const good = authority.issue();
const NOW = new Date("2026-10-18T11:00:00Z");
const TAX_ID = "89890001K";
const ring = loadKeyRing({
  WAITRON_CREDENTIALS_KEY: randomBytes(32).toString("base64"),
  WAITRON_CREDENTIALS_KEY_VERSION: "1",
});

type Answer = Parameters<typeof startAnsweringServer>[1];
type Stored = { pfx: Buffer; passphrase: string; certKind?: string; storedText?: string };

const servers: AnsweringServer[] = [];
afterEach(async () => {
  await Promise.all(servers.splice(0).map((server) => server?.close()));
});

async function store(file: Stored): Promise<string | null> {
  return withTransaction(suite.db, async (tx) => {
    await putCredential(tx, ring, {
      personId: null,
      purpose: "fiscal.aeat",
      value: {
        pfxBase64: file.storedText ?? file.pfx.toString("base64"),
        passphrase: file.passphrase,
        certKind: file.certKind ?? "sello",
      },
    });
    return credentialRevision(tx, { purpose: "fiscal.aeat" });
  });
}

async function fixture(file: Stored | null = good, answer: Partial<Answer> = {}) {
  await seedTaxpayerNodeSif(suite.db);
  const expectedRevision = file === null ? null : await store(file);
  const server = await startAnsweringServer(authority, {
    status: 200,
    body: SIN_DATOS_BODY,
    ...answer,
  });
  servers.push(server);
  const controller = new AbortController();
  const authorize = vi.fn(async () => {});
  const deps: ValidateDeps = {
    db: suite.db,
    ring,
    nodeId: TAXPAYER_A.nodeId,
    environment: "preproduction",
    signal: controller.signal,
    authorize,
    clock: () => NOW,
    transport: {
      endpointFor: () => server.origin,
      fetchFor: (material) => mtlsFetch(material, authority.caPem),
    },
  };
  const run = (over: Partial<ValidateDeps> = {}, body: unknown = { expectedRevision }) =>
    validateCertificate({ ...deps, ...over }, body, NOW);
  return { run, server, controller, authorize };
}

function everything() {
  return suite.db.withWriteLock(async () => {
    const names = suite.db.all<{ name: string }>(
      sql`select name from sqlite_master where type = 'table' order by name`,
    );
    return {
      tables: names.map(({ name }) => [
        name,
        suite.db.all(sql`select * from ${sql.identifier(name)}`),
      ]),
      writes: suite.db.all(sql`select total_changes() as n`),
    };
  });
}

const expired = () => authority.issue({ notAfter: new Date("2026-09-30T22:30:00Z") });
const early = () => authority.issue({ notBefore: new Date("2027-01-01T00:00:00Z") });
const foreign = () => authority.issue({ organizationIdentifier: "VATES-B87654321" });
const old = () => ({ ...RC4_CANDIDATE, pfx: Buffer.from(RC4_CANDIDATE.pfxBase64, "base64") });
const UNREADABLE = { reason: "unreadable" };
const fault = (text: string) => SOAP_FAULT_BODY.replace("Test fault", text);

describe("validateCertificate", () => {
  it.each<[string, () => Stored, object]>([
    ["an expired certificate", expired, { reason: "expired", date: "2026-10-01" }],
    ["one not yet valid", early, { reason: "not_yet_valid", date: "2027-01-01" }],
    ["one for another tax ID", foreign, { reason: "other_taxpayer" }],
    ["old encryption", old, UNREADABLE],
    ["no private key", () => authority.issue({ withKey: false }), UNREADABLE],
    ["a wrong passphrase", () => ({ ...good, passphrase: "other" }), UNREADABLE],
    ["too large a file", () => ({ ...good, pfx: randomBytes(101 * 1024) }), UNREADABLE],
    ["file text that decodes to nothing", () => ({ ...good, storedText: "!!!!" }), UNREADABLE],
    ["an unknown stored type", () => ({ ...good, certKind: "bogus" }), UNREADABLE],
  ])("answers %s without asking AEAT", async (_name, file, answer) => {
    const f = await fixture(file());
    await expect(f.run()).resolves.toEqual(answer);
    expect(f.server.requests()).toBe(0);
    expect(f.authorize).toHaveBeenCalledTimes(2);
  });

  it("answers unreadable for a stored file that cannot be decrypted", async () => {
    const f = await fixture();
    const expectedRevision = await withTransaction(suite.db, async (tx) => {
      await tx.run(sql`update venue_credentials set ciphertext = x'00'`);
      return credentialRevision(tx, { purpose: "fiscal.aeat" });
    });
    await expect(f.run({}, { expectedRevision })).resolves.toEqual(UNREADABLE);
  });

  it.each<[string, Partial<Answer>]>([
    ["valid", {}],
    ["not_accepted", { status: 302, body: "", headers: { Location: "/x/erro4011.html" } }],
    ["aeat_refused", { body: fault(`Codigo[4112].El titular ${TAX_ID} no es el obligado.`) }],
    ["aeat_fault", { status: 500, body: fault(`Codigo[4102].${TAX_ID}`) }],
    ["aeat_http", { status: 403, body: TAX_ID }],
    ["check_failed", { body: "<not-soap/>" }],
  ])("answers %s alone, with no tax ID, AEAT text or HTTP status", async (reason, answer) => {
    const f = await fixture(good, answer);
    await expect(f.run()).resolves.toEqual({ reason });
    expect(f.server.requests()).toBe(1);
  });

  it("marks every answer about another certificate than the install record names", async () => {
    const f = await fixture();
    const record = (id: string, fingerprint: string, at: string) =>
      suite.db.run(
        sql`insert into verifactu_certificates (id,node_id,installed_at,source,kind,fingerprint,valid_from,valid_until) values (${id},${TAXPAYER_A.nodeId},${at},'setup','sello',${fingerprint},${at},${at})`,
      );
    await record("i-1", good.fingerprint, "2026-10-01T09:00:00.000Z");
    await expect(f.run()).resolves.toEqual({ reason: "valid" });
    await record("i-2", "AA:01", "2026-10-02T09:00:00.000Z");
    for (const [reason, file] of Object.entries({
      valid: good,
      expired: expired(),
      other_taxpayer: foreign(),
      closed: authority.issue({ signedBy: "stranger" }),
    })) {
      const answer = await f.run({}, { expectedRevision: await store(file) });
      expect(answer).toMatchObject({ reason, unrecorded: true });
    }
  });

  const otherTaxId = () => void suite.db.run(sql`update taxpayer set tax_id = 'B12345674'`);
  const refusedFor = { body: fault(`Codigo[4112].${TAX_ID} no es el obligado.`) };
  it.each<[string, Partial<Answer>, object, boolean]>([
    ["a Valid answer", {}, { reason: "valid" }, true],
    ["a refusal", refusedFor, { reason: "aeat_refused" }, false],
    ["no usable answer", { status: 403, body: "" }, { reason: "aeat_http" }, false],
    ["a tax ID changed meanwhile", { onRequest: otherTaxId }, { reason: "valid" }, false],
    ["an unrecorded certificate", {}, { reason: "valid", unrecorded: true }, false],
  ])("tells its caller only of the installed one accepted: %s", async (_, answer, said, told) => {
    const accepted = vi.fn(async () => {});
    const f = await fixture(good, answer);
    const revision = await withTransaction(suite.db, (tx) =>
      credentialRevision(tx, { purpose: "fiscal.aeat" }),
    );
    if ("unrecorded" in said)
      suite.db.run(
        sql`insert into verifactu_certificates (id,node_id,installed_at,source,kind,fingerprint,valid_from,valid_until) values ('i-1',${TAXPAYER_A.nodeId},'2026-10-01T09:00:00.000Z','setup','sello','AA:01','2026-10-01T09:00:00.000Z','2026-10-01T09:00:00.000Z')`,
      );
    await expect(f.run({ accepted })).resolves.toEqual(said);
    const call = [suite.db, { revision, taxId: TAX_ID }];
    expect(accepted.mock.calls).toEqual(told ? [call] : []);
  });

  it("answers closed when AEAT drops the connection over the certificate", async () => {
    const f = await fixture(authority.issue({ signedBy: "stranger" }));
    await expect(f.run()).resolves.toEqual({ reason: "closed" });
  });

  it("answers expired when the certificate runs out while AEAT answers", async () => {
    const f = await fixture();
    const clock = () => (f.server.requests() > 0 ? new Date("2030-01-01T00:00:00Z") : NOW);
    await expect(f.run({ clock })).resolves.toEqual({ reason: "expired", date: "2030-01-01" });
    expect(f.server.requests()).toBe(1);
  });

  it("asks the address of the stored type, in this box's environment, and answers unreachable", async () => {
    const f = await fixture({ ...good, certKind: "sello" });
    const ask = vi.fn<typeof globalThis.fetch>(async () => {
      throw Object.assign(new Error("connect"), { code: "ECONNREFUSED" });
    });
    vi.mocked(mtlsFetch).mockReturnValueOnce({ fetch: ask, close: async () => {} });
    await expect(f.run({ transport: undefined })).resolves.toEqual({ reason: "unreachable" });
    expect(ask.mock.calls.map(([to]) => String(to))).toEqual([SOAP_ENDPOINTS_SELLO.preproduction]);
  });

  it("writes nothing, and leaves waiting change notices alone", async () => {
    const f = await fixture();
    await suite.db.withWriteLock(async () => {
      suite.db.run(
        sql`insert into change_log (id, payload) values ('waiting', ${JSON.stringify({ resources: [{ type: "venue", id: "1" }] })})`,
      );
    });
    const before = await everything();
    await expect(f.run()).resolves.toEqual({ reason: "valid" });
    expect(await everything()).toEqual(before);
    expect(FISCAL_SLOT.certificate?.validate).toBe(validateCertificate);
  });

  it("refuses when nothing is stored, and when the certificate is no longer the one shown", async () => {
    const none = await fixture(null);
    await expect(none.run()).rejects.toMatchObject({ code: "credentials.missing" });
    await store(good);
    await expect(none.run()).rejects.toMatchObject({ code: "fiscal.certificate_changed" });
    expect(none.server.requests()).toBe(0);
  });

  it("lets a new certificate be saved while AEAT is asked, and refuses the old answer", async () => {
    let release!: () => void;
    const hold = new Promise<void>((resolve) => (release = resolve));
    const onRequest = () => void store(authority.issue()).then(release);
    const f = await fixture(good, { hold, onRequest });
    await expect(f.run()).rejects.toMatchObject({ code: "fiscal.certificate_changed" });
  });

  it("lets a sale and its fiscal record commit while AEAT is asked", async () => {
    let release!: () => void;
    const hold = new Promise<void>((resolve) => (release = resolve));
    let arrived!: () => void;
    const asked = new Promise<void>((resolve) => (arrived = resolve));
    const f = await fixture(good, { hold, onRequest: () => arrived() });
    const { nodeId, seriesId } = await seedTaxpayerWithSif(suite.db, { nif: TAX_ID });
    const answer = f.run();
    try {
      await Promise.race([asked, answer]);
      const backend = new VerifactuBackend({
        deploymentEnvironment: "production",
        clock: steadyClock,
        db: suite.db,
      });
      const sale = withTransaction(suite.db, (tx) =>
        recordSale(tx, backend, saleInput({ nodeId, seriesId })),
      ).then(({ saleId }) => saleId);
      const saleId = await Promise.race([sale, delay(10_000, "waited for AEAT", { ref: false })]);
      expect(saleId).not.toBe("waited for AEAT");
      const records = await suite.db
        .select({ saleId: verifactuRecords.saleId })
        .from(verifactuRecords)
        .where(eq(verifactuRecords.saleId, saleId));
      expect(records).toEqual([{ saleId }]);
    } finally {
      release();
    }
    await expect(answer).resolves.toEqual({ reason: "valid" });
    expect(f.server.requests()).toBe(1);
  });

  it.each([1, 2])("refuses when permission is refused at check %i", async (refusedAt) => {
    const f = await fixture();
    const refusal = new AppError("fiscal.certificate_changed", {});
    f.authorize.mockImplementation(async () => {
      if (f.authorize.mock.calls.length === refusedAt) throw refusal;
    });
    await expect(f.run()).rejects.toBe(refusal);
    expect(f.server.requests()).toBe(refusedAt - 1);
  });

  it("asks AEAT nothing when it is stopped while the file is opened", async () => {
    const f = await fixture();
    f.authorize.mockImplementationOnce(async () => f.controller.abort());
    await expect(f.run()).rejects.toMatchObject({ name: "AbortError" });
    expect(f.server.requests()).toBe(0);
  });

  it("gives no answer when it is stopped while AEAT is asked", async () => {
    const onRequest = () => f.controller.abort();
    const f = await fixture(good, { hold: new Promise(() => {}), onRequest });
    await expect(f.run()).rejects.toMatchObject({ name: "AbortError" });
    expect(f.authorize).toHaveBeenCalledTimes(1);
  }, 10_000);

  it.each([null, [], {}, { expectedRevision: 7 }])("refuses the body %j", async (body) => {
    const f = await fixture();
    const refusal = { code: "fiscal.certificate_request_invalid" };
    await expect(f.run({}, body)).rejects.toMatchObject(refusal);
    expect(f.authorize).not.toHaveBeenCalled();
  });
});
