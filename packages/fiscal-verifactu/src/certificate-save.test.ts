import { randomBytes } from "node:crypto";
import { dirname } from "node:path";
import {
  credentialRevision,
  loadKeyRing,
  putCredential,
  tryGetCredential,
} from "@waitron/credentials";
import { openVenueDatabase, withTransaction } from "@waitron/db";
import { seedPerson } from "@waitron/db/testing/seed.js";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { steadyNow } from "@waitron/shared";
import { sql } from "drizzle-orm";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { makeAuthority, type Candidate } from "../test/certificate-fixtures.js";
import { seedTaxpayerNodeSif, TAXPAYER_A } from "../test/fixtures.js";
import { TEST_MIGRATIONS } from "../test/migrations.js";
import { openCertificate } from "./certificate-open.js";
import { latestInstall } from "./certificate-record.js";
import { prepareCertificateSave } from "./certificate-save.js";
import {
  forgetValidAnswer,
  readValidAnswer,
  rememberValidAnswer,
  type ValidAnswer,
} from "./certificate-valid-answer.js";
import { FISCAL_SLOT } from "./slot.js";

vi.mock("./certificate-open.js", async (importOriginal) => {
  const actual = await importOriginal<typeof import("./certificate-open.js")>();
  return { ...actual, openCertificate: vi.fn(actual.openCertificate) };
});

const suite = useVenueDb({ migrations: TEST_MIGRATIONS, timeoutMs: 120_000 });
const authority = makeAuthority();
const company = { organizationIdentifier: "VATES-B12345674" };
const file = authority.issue(company);
const otherFile = authority.issue(company);
const expiredFile = authority.issue({ ...company, notAfter: new Date("2026-10-01T10:00:00Z") });
const CHECKED_AT = new Date("2026-10-18T11:00:00Z");
/** The box's clock was put forward an hour after the check. */
const NOW = new Date("2026-10-18T12:00:30Z");
const asked = { personId: "ana", legalName: "Bar Lucía SL", taxId: "B12345674" };
const answer: ValidAnswer = {
  certificate: { fingerprint: file.fingerprint },
  taxId: "B12345674",
  checkedAt: CHECKED_AT,
  endpoint: "https://aeat.test/",
};
const ref = { purpose: "fiscal.aeat" } as const;
const ring = loadKeyRing({
  WAITRON_CREDENTIALS_KEY: randomBytes(32).toString("base64"),
  WAITRON_CREDENTIALS_KEY_VERSION: "1",
});
const log = vi.fn();
const deps = () => ({ db: suite.db, ring, nodeId: TAXPAYER_A.nodeId, clock: () => NOW, log });
const bodyOf = ({ pfx, passphrase }: Candidate, expectedRevision: string | null = null) => ({
  pfxBase64: pfx.toString("base64"),
  passphrase,
  expectedRevision,
});

type Over = Partial<ReturnType<typeof deps>>;
const prepare = (body: unknown = bodyOf(file), over: Over = {}, who = asked) =>
  prepareCertificateSave({ ...deps(), ...over }, who, body);
type Prepared = Awaited<ReturnType<typeof prepare>>;
async function save(prepared: Prepared, personId = "ana") {
  await withTransaction(suite.db, (tx) => prepared.write(tx, personId));
  prepared.committed();
}
const revision = () => withTransaction(suite.db, (tx) => credentialRevision(tx, ref));
const installed = () => latestInstall(suite.db, TAXPAYER_A.nodeId);
const refusal = (code: string) => ({ code });
const NOT_VALIDATED = refusal("fiscal.certificate_not_validated");

beforeEach(async () => {
  vi.mocked(openCertificate).mockClear();
  log.mockClear();
  await seedTaxpayerNodeSif(suite.db);
  await seedPerson(suite.db, { id: "ana", displayName: "Ana" });
  rememberValidAnswer(suite.db, "ana", answer);
});

describe("prepareCertificateSave", () => {
  it("installs the checked file with the check's own time and address, and then forgets the answer", async () => {
    const prepared = await prepare();
    expect(await installed()).toBeNull();
    await withTransaction(suite.db, (tx) => prepared.write(tx, "ana"));
    expect(readValidAnswer(suite.db, "ana")).toEqual(answer);
    expect(log).not.toHaveBeenCalled();
    prepared.committed();
    expect(readValidAnswer(suite.db, "ana")).toBeNull();
    expect(await installed()).toMatchObject({
      source: "dashboard",
      personId: "ana",
      fingerprint: file.fingerprint,
      taxId: "B12345674",
      installedAt: NOW,
      checkedAt: CHECKED_AT,
      checkedEndpoint: "https://aeat.test/",
    });
    const stored = await tryGetCredential(suite.db, ring, ref);
    expect(stored).toMatchObject({ pfxBase64: file.pfx.toString("base64") });
    expect(log.mock.calls).toEqual([
      [
        "info",
        "fiscal.certificate_installed",
        expect.objectContaining({ endpoint: answer.endpoint }),
      ],
    ]);
    const logged = JSON.stringify(log.mock.calls);
    for (const secret of [bodyOf(file).pfxBase64, file.passphrase, asked.legalName, asked.taxId])
      expect(logged).not.toContain(secret);
  });

  it.each<[string, () => unknown, unknown?, typeof asked?]>([
    ["none", () => forgetValidAnswer(suite.db, "ana")],
    ["one for another file", () => {}, bodyOf(otherFile)],
    ["one for another tax ID", () => {}, bodyOf(file), { ...asked, taxId: "B87654323" }],
    ["one of another person", () => {}, bodyOf(file), { ...asked, personId: "luis" }],
    [
      "one that holds for another name",
      () => rememberValidAnswer(suite.db, "ana", { ...answer, boundName: "Ana Pérez" }),
    ],
    [
      "one for the installed certificate",
      () => rememberValidAnswer(suite.db, "ana", { ...answer, certificate: { revision: "1" } }),
    ],
    [
      "one of 15 minutes ago",
      () => rememberValidAnswer(suite.db, "ana", answer, () => steadyNow() - 15 * 60_000),
    ],
    ["one, but the passphrase is wrong", () => {}, { ...bodyOf(file), passphrase: "not-it" }],
    [
      "one, but the file has expired",
      () => {
        const certificate = { fingerprint: expiredFile.fingerprint };
        rememberValidAnswer(suite.db, "ana", { ...answer, certificate });
      },
      bodyOf(expiredFile),
    ],
  ])("without a fitting valid answer refuses: %s", async (_name, arrange, body, who) => {
    arrange();
    await expect(prepare(body, {}, who)).rejects.toMatchObject(NOT_VALIDATED);
    expect(await revision()).toBeNull();
  });

  it("forgets every valid answer when the database is opened again", async () => {
    const [main] = suite.db.all<{ file: string }>(sql`pragma database_list`);
    const again = await openVenueDatabase(dirname(main!.file), { exclusive: false });
    try {
      await expect(prepare(bodyOf(file), { db: again.venue })).rejects.toMatchObject(NOT_VALIDATED);
    } finally {
      await again.close();
    }
  });

  it("keeps a company's answer when the name is edited, and a person's for the same name", async () => {
    await save(await prepare(bodyOf(file), {}, { ...asked, legalName: "Bar Lucía e Hijos SL" }));
    rememberValidAnswer(suite.db, "ana", {
      ...answer,
      certificate: { fingerprint: otherFile.fingerprint },
      boundName: asked.legalName,
    });
    await save(await prepare(bodyOf(otherFile, await revision())));
    expect(await installed()).toMatchObject({ fingerprint: otherFile.fingerprint });
  });

  it("throws, and keeps the answer, when the certificate expires before the write", async () => {
    let now = NOW;
    const prepared = await prepare(bodyOf(file), { clock: () => now });
    now = new Date("2030-01-01T00:00:00Z");
    await expect(save(prepared)).rejects.toMatchObject(NOT_VALIDATED);
    expect(await revision()).toBeNull();
    expect(readValidAnswer(suite.db, "ana")).toEqual(answer);
  });

  it("refuses when the installed certificate changed before the file is opened or before the write", async () => {
    const changed = refusal("fiscal.certificate_changed");
    await expect(prepare(bodyOf(file, "stale"))).rejects.toMatchObject(changed);
    expect(openCertificate).not.toHaveBeenCalled();

    const [first, second] = [await prepare(), await prepare()];
    await save(first);
    await expect(save(second)).rejects.toMatchObject(changed);
  });

  describe("for a new tax ID sent without a file", () => {
    const install = (which: Candidate) =>
      withTransaction(suite.db, async (tx) => {
        const { pfxBase64, passphrase } = bodyOf(which);
        const value = { pfxBase64, passphrase, certKind: "representante" };
        await putCredential(tx, ring, { personId: "ana", purpose: "fiscal.aeat", value });
        return { revision: (await credentialRevision(tx, ref))! };
      });
    const prepareWithoutFile = () => prepareCertificateSave(deps(), asked, undefined);

    it("needs no valid answer while no certificate is installed", async () => {
      forgetValidAnswer(suite.db, "ana");
      await save(await prepareWithoutFile());
      expect(await revision()).toBeNull();
    });

    it("needs the valid answer for the installed certificate, writes nothing and forgets it", async () => {
      const certificate = await install(file);
      await expect(save(await prepareWithoutFile())).rejects.toMatchObject(NOT_VALIDATED);
      rememberValidAnswer(suite.db, "ana", { ...answer, certificate, taxId: "B87654323" });
      await expect(save(await prepareWithoutFile())).rejects.toMatchObject(NOT_VALIDATED);
      rememberValidAnswer(suite.db, "ana", { ...answer, certificate });
      await save(await prepareWithoutFile());
      expect(await revision()).toBe(certificate.revision);
      expect(await installed()).toBeNull();
      expect(readValidAnswer(suite.db, "ana")).toBeNull();
    });

    it("is stopped by a certificate installed meanwhile", async () => {
      rememberValidAnswer(suite.db, "ana", { ...answer, certificate: await install(file) });
      const prepared = await prepareWithoutFile();
      await install(otherFile);
      await expect(save(prepared)).rejects.toMatchObject(NOT_VALIDATED);
    });
  });

  it.each([
    [null, "body"],
    [{ ...bodyOf(file), passphrase: 7 }, "passphrase"],
    [{ ...bodyOf(file), expectedRevision: undefined }, "expectedRevision"],
  ])("refuses a malformed certificate, naming its field", async (body, field) => {
    await expect(prepare(body)).rejects.toMatchObject({
      code: "fiscal.certificate_request_invalid",
      params: { field },
    });
  });

  it("is the module's answer to the route", () => {
    expect(FISCAL_SLOT.certificate?.prepareSave).toBe(prepareCertificateSave);
  });
});
