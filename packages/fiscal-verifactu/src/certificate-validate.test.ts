import { randomBytes } from "node:crypto";
import { credentialRevision, loadKeyRing, putCredential } from "@waitron/credentials";
import { withTransaction } from "@waitron/db";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { AppError } from "@waitron/shared";
import { SOAP_ENDPOINTS_SELLO } from "@waitron/verifactu";
import { sql } from "drizzle-orm";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  makeAuthority,
  SIN_DATOS_BODY,
  SOAP_FAULT_BODY,
  startAnsweringServer,
  type AnsweringServer,
} from "../test/certificate-fixtures.js";
import { seedTaxpayerNodeSif } from "../test/fixtures.js";
import { TEST_MIGRATIONS } from "../test/migrations.js";
import { RC4_CANDIDATE } from "../test/openssl-certificates.js";
import { mtlsFetch } from "./aeat-transport.js";
import { validateCertificate, type ValidateDeps } from "./certificate-validate.js";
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
type Stored = { pfx: Buffer; passphrase: string; certKind?: string };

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
        pfxBase64: file.pfx.toString("base64"),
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
    environment: "preproduction",
    signal: controller.signal,
    authorize,
    transport: {
      endpointFor: () => server.origin,
      fetchFor: (material) => mtlsFetch(material, authority.caPem),
    },
  };
  return { deps, server, controller, authorize, body: { expectedRevision } };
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

const fault = (text: string) => SOAP_FAULT_BODY.replace("Test fault", text);

describe("validateCertificate", () => {
  it.each<[string, () => Stored, object]>([
    [
      "an expired certificate",
      () => authority.issue({ notAfter: new Date("2026-09-30T22:30:00Z") }),
      { reason: "expired", date: "2026-10-01" },
    ],
    [
      "one not yet valid",
      () => authority.issue({ notBefore: new Date("2027-01-01T00:00:00Z") }),
      { reason: "not_yet_valid", date: "2027-01-01" },
    ],
    [
      "one for another tax ID",
      () => authority.issue({ organizationIdentifier: "VATES-B87654321" }),
      { reason: "other_taxpayer" },
    ],
    [
      "old encryption",
      () => ({ ...RC4_CANDIDATE, pfx: Buffer.from(RC4_CANDIDATE.pfxBase64, "base64") }),
      { reason: "unreadable" },
    ],
    ["no private key", () => authority.issue({ withKey: false }), { reason: "unreadable" }],
    ["a wrong passphrase", () => ({ ...good, passphrase: "other" }), { reason: "unreadable" }],
    [
      "a file that is too large",
      () => ({ ...good, pfx: randomBytes(101 * 1024) }),
      { reason: "unreadable" },
    ],
    ["an unknown stored type", () => ({ ...good, certKind: "bogus" }), { reason: "unreadable" }],
  ])("answers %s without asking AEAT", async (_name, file, answer) => {
    const f = await fixture(file());
    await expect(validateCertificate(f.deps, f.body, NOW)).resolves.toEqual(answer);
    expect(f.server.requests()).toBe(0);
    expect(f.authorize).toHaveBeenCalledTimes(2);
  });

  it("answers unreadable for a stored file that cannot be decrypted", async () => {
    const f = await fixture();
    const expectedRevision = await withTransaction(suite.db, async (tx) => {
      await tx.run(sql`update venue_credentials set ciphertext = x'00'`);
      return credentialRevision(tx, { purpose: "fiscal.aeat" });
    });
    await expect(validateCertificate(f.deps, { expectedRevision }, NOW)).resolves.toEqual({
      reason: "unreadable",
    });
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
    await expect(validateCertificate(f.deps, f.body, NOW)).resolves.toEqual({ reason });
    expect(f.server.requests()).toBe(1);
  });

  it("answers closed when AEAT drops the connection over the certificate", async () => {
    const f = await fixture(authority.issue({ signedBy: "stranger" }));
    await expect(validateCertificate(f.deps, f.body, NOW)).resolves.toEqual({ reason: "closed" });
  });

  it("asks the address of the stored type, in this box's environment, and answers unreachable", async () => {
    const f = await fixture({ ...good, certKind: "sello" });
    const ask = vi.fn<typeof globalThis.fetch>(async () => {
      throw Object.assign(new Error("connect"), { code: "ECONNREFUSED" });
    });
    vi.mocked(mtlsFetch).mockReturnValueOnce({ fetch: ask, close: async () => {} });
    await expect(
      validateCertificate({ ...f.deps, transport: undefined }, f.body, NOW),
    ).resolves.toEqual({
      reason: "unreachable",
    });
    expect(ask.mock.calls.map(([address]) => String(address))).toEqual([
      SOAP_ENDPOINTS_SELLO.preproduction,
    ]);
  });

  it("writes nothing, and leaves waiting change notices alone", async () => {
    const f = await fixture();
    await suite.db.withWriteLock(async () => {
      suite.db.run(
        sql`insert into change_log (id, payload) values ('waiting', ${JSON.stringify({ resources: [{ type: "venue", id: "1" }] })})`,
      );
    });
    const before = await everything();
    await expect(validateCertificate(f.deps, f.body, NOW)).resolves.toEqual({ reason: "valid" });
    expect(await everything()).toEqual(before);
    expect(FISCAL_SLOT.certificate?.validate).toBe(validateCertificate);
  });

  it("refuses when nothing is stored, and when the certificate is no longer the one shown", async () => {
    const none = await fixture(null);
    await expect(validateCertificate(none.deps, none.body, NOW)).rejects.toMatchObject({
      code: "credentials.missing",
    });
    await store(good);
    await expect(validateCertificate(none.deps, none.body, NOW)).rejects.toMatchObject({
      code: "fiscal.certificate_changed",
    });
    expect(none.server.requests()).toBe(0);
  });

  it("lets a new certificate be saved while AEAT is asked, and refuses the old answer", async () => {
    let release!: () => void;
    const hold = new Promise<void>((resolve) => (release = resolve));
    const f = await fixture(good, {
      hold,
      onRequest: () => void store(authority.issue()).then(release),
    });
    await expect(validateCertificate(f.deps, f.body, NOW)).rejects.toMatchObject({
      code: "fiscal.certificate_changed",
    });
  });

  it.each([1, 2])("refuses when permission is refused at check %i", async (refusedAt) => {
    const f = await fixture();
    const refusal = new AppError("fiscal.certificate_changed", {});
    let calls = 0;
    const authorize = async () => {
      if (++calls === refusedAt) throw refusal;
    };
    await expect(validateCertificate({ ...f.deps, authorize }, f.body, NOW)).rejects.toBe(refusal);
    expect(f.server.requests()).toBe(refusedAt - 1);
  });

  it("asks AEAT nothing when it is stopped while the file is opened", async () => {
    const f = await fixture();
    f.authorize.mockImplementationOnce(async () => f.controller.abort());
    await expect(validateCertificate(f.deps, f.body, NOW)).rejects.toMatchObject({
      name: "AbortError",
    });
    expect(f.server.requests()).toBe(0);
  });

  it("gives no answer when it is stopped while AEAT is asked", async () => {
    const stop = new AbortController();
    const f = await fixture(good, { hold: new Promise(() => {}), onRequest: () => stop.abort() });
    await expect(
      validateCertificate({ ...f.deps, signal: stop.signal }, f.body, NOW),
    ).rejects.toMatchObject({ name: "AbortError" });
    expect(f.authorize).toHaveBeenCalledTimes(1);
  }, 10_000);

  it.each([null, [], {}, { expectedRevision: 7 }])("refuses the body %j", async (body) => {
    const f = await fixture();
    await expect(validateCertificate(f.deps, body, NOW)).rejects.toMatchObject({
      code: "fiscal.certificate_request_invalid",
    });
    expect(f.authorize).not.toHaveBeenCalled();
  });
});
