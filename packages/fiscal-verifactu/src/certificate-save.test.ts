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
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { makeAuthority, type Candidate } from "../test/certificate-fixtures.js";
import { seedTaxpayerNodeSif, TAXPAYER_A } from "../test/fixtures.js";
import { TEST_MIGRATIONS } from "../test/migrations.js";
import { openCertificate } from "./certificate-open.js";
import { latestInstall } from "./certificate-record.js";
import { prepareCertificateSave } from "./certificate-save.js";
import {
  beginCheck,
  readValidAnswer,
  rememberValidAnswer,
  type ValidAnswer,
} from "./certificate-valid-answer.js";

vi.mock("./certificate-open.js", async (importOriginal) => {
  const actual = await importOriginal<typeof import("./certificate-open.js")>();
  return { ...actual, openCertificate: vi.fn(actual.openCertificate) };
});

const suite = useVenueDb({ migrations: TEST_MIGRATIONS, timeoutMs: 120_000 });
const authority = makeAuthority();
const company = { organizationIdentifier: "VATES-B12345674" };
const file = authority.issue(company);
const otherFile = authority.issue(company);
const CHECKED_AT = new Date("2026-10-18T11:00:00Z");
/** The box's clock was put forward an hour after the check. */
const NOW = new Date("2026-10-18T12:00:30Z");
const asked = { personId: "ana", legalName: "Bar Lucía SL", taxId: "B12345674" };
const answer: ValidAnswer = {
  certificate: { fingerprint: file.fingerprint },
  taxId: "B12345674",
  checkedAt: CHECKED_AT,
  checkedEndpoint: "https://aeat.test/",
  validFrom: new Date("2026-01-01T00:00:00Z"),
  validUntil: new Date("2030-01-01T00:00:00Z"),
};
const ref = { purpose: "fiscal.aeat" } as const;
const ring = loadKeyRing({ WAITRON_CREDENTIALS_KEY: randomBytes(32).toString("base64") });
const log = vi.fn();
const deps = () => ({ db: suite.db, ring, nodeId: TAXPAYER_A.nodeId, clock: () => NOW, log });
const bodyOf = ({ pfx, passphrase }: Candidate, expectedRevision: string | null = null) => ({
  pfxBase64: pfx.toString("base64"),
  passphrase,
  expectedRevision,
});

const remember = (over: Partial<ValidAnswer> = {}, minutesAgo = 0) =>
  rememberValidAnswer(
    beginCheck(suite.db, "ana"),
    { ...answer, ...over },
    steadyNow() - minutesAgo * 60_000,
  );
type Over = Partial<Parameters<typeof prepareCertificateSave>[0]>;
const prepare = (body: unknown = bodyOf(file), over: Over = {}, who = asked) =>
  prepareCertificateSave({ ...deps(), ...over }, who, body);
type Prepared = Awaited<ReturnType<typeof prepare>>;
async function save(prepared: Prepared, personId = "ana") {
  await withTransaction(suite.db, (tx) => prepared.write(tx, personId));
  prepared.committed();
}
const revision = () => withTransaction(suite.db, (tx) => credentialRevision(tx, ref));
const installed = () => latestInstall(suite.db, TAXPAYER_A.nodeId);
const NOT_VALIDATED = { code: "fiscal.certificate_not_validated" };

beforeEach(async () => {
  vi.mocked(openCertificate).mockClear();
  log.mockClear();
  await seedTaxpayerNodeSif(suite.db);
  await seedPerson(suite.db, { id: "ana", displayName: "Ana" });
  remember();
});

afterEach(() => {
  vi.restoreAllMocks();
});

const install = (which: Candidate) =>
  withTransaction(suite.db, async (tx) => {
    const { pfxBase64, passphrase } = bodyOf(which);
    const value = { pfxBase64, passphrase, certKind: "representante" };
    await putCredential(tx, ring, { personId: "ana", purpose: "fiscal.aeat", value });
    return { revision: (await credentialRevision(tx, ref))! };
  });

describe.each(["a new file", "the installed certificate"])("a save with %s", (which) => {
  let now: Date;
  /** Prepared with an answer of 14 minutes and 59 seconds ago. */
  async function prepared(accepted?: () => Promise<void>) {
    now = NOW;
    const over = { clock: () => now, ...(accepted && { accepted }) };
    if (which === "a new file") {
      remember({}, 14 + 59 / 60);
      return prepare(bodyOf(file), over);
    }
    remember({ certificate: await install(file) }, 14 + 59 / 60);
    return prepareCertificateSave({ ...deps(), ...over }, asked, undefined);
  }

  it.each<[string, () => unknown]>([
    ["a newer check began", () => beginCheck(suite.db, "ana")],
    ["a newer check was valid", () => remember({ taxId: "B87654323" })],
    [
      "the answer is 15 minutes old",
      () => vi.spyOn(performance, "now").mockReturnValue(steadyNow() + 2_000),
    ],
    ["the certificate expired", () => (now = answer.validUntil)],
    ["the certificate is not valid yet", () => (now = new Date(+answer.validFrom - 1))],
  ])("writes nothing when, before the write, %s", async (_name, happens) => {
    const saving = await prepared();
    const before = await revision();
    happens();
    await expect(save(saving)).rejects.toMatchObject(NOT_VALIDATED);
    expect(await revision()).toBe(before);
  });

  it("tells, in its write, that AEAT accepted the installed certificate", async () => {
    const accepted = vi.fn(async () => {});
    const saving = await prepared(accepted);
    expect(accepted).not.toHaveBeenCalled();
    await save(saving);
    const held = { revision: await revision(), taxId: asked.taxId };
    expect(accepted.mock.calls).toEqual([[expect.anything(), held]]);
  });

  it("forgets its own answer after the commit, never a newer one", async () => {
    await save(await prepared());
    expect(readValidAnswer(suite.db, "ana")).toBeNull();
    await withTransaction(suite.db, (tx) => tx.run(sql`delete from venue_credentials`));
    const saving = await prepared();
    await withTransaction(suite.db, (tx) => saving.write(tx, "ana"));
    remember({ taxId: "B87654323" });
    saving.committed();
    expect(readValidAnswer(suite.db, "ana")).toMatchObject({ taxId: "B87654323" });
  });
});

describe("prepareCertificateSave", () => {
  it("installs the checked file with the check's own time and address, and then forgets the answer", async () => {
    rememberValidAnswer(beginCheck(suite.db, "luis"), answer);
    const prepared = await prepare();
    expect(await installed()).toBeNull();
    await withTransaction(suite.db, (tx) => prepared.write(tx, "ana"));
    expect(readValidAnswer(suite.db, "ana")).toEqual(answer);
    expect(log).not.toHaveBeenCalled();
    prepared.committed();
    expect(readValidAnswer(suite.db, "ana")).toBeNull();
    expect(readValidAnswer(suite.db, "luis")).toEqual(answer);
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
    expect(log).toHaveBeenCalledOnce();
  });

  it.each<[string, () => unknown, unknown?, typeof asked?]>([
    ["none", () => beginCheck(suite.db, "ana")],
    ["one for another file", () => {}, bodyOf(otherFile)],
    ["one of another person", () => {}, bodyOf(file), { ...asked, personId: "eva" }],
    ["one that holds for another name", () => remember({ boundName: "Ana Pérez" })],
    ["one for the installed certificate", () => remember({ certificate: { revision: "1" } })],
    ["one of 15 minutes ago", () => remember({}, 15)],
    ["one, but the passphrase is wrong", () => {}, { ...bodyOf(file), passphrase: "not-it" }],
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

  it("keeps an answer bound to no name for an edited name, and a bound one for the same name and 15 minutes", async () => {
    await save(await prepare(bodyOf(file), {}, { ...asked, legalName: "Bar Lucía e Hijos SL" }));
    const certificate = { fingerprint: otherFile.fingerprint };
    remember({ certificate, boundName: asked.legalName }, 14);
    await save(await prepare(bodyOf(otherFile, await revision())));
    expect(await installed()).toMatchObject({ fingerprint: otherFile.fingerprint });
  });

  it("refuses when the installed certificate changed before the file is opened or before the write", async () => {
    const changed = { code: "fiscal.certificate_changed" };
    await expect(prepare(bodyOf(file, "stale"))).rejects.toMatchObject(changed);
    expect(openCertificate).not.toHaveBeenCalled();

    const [first, second] = [await prepare(), await prepare()];
    await save(first);
    await expect(save(second)).rejects.toMatchObject(changed);
  });

  describe("for a new tax ID sent without a file", () => {
    const prepareWithoutFile = () => prepareCertificateSave(deps(), asked, undefined);

    it("needs the valid answer for the installed certificate, writes nothing and forgets it", async () => {
      const certificate = await install(file);
      await expect(save(await prepareWithoutFile())).rejects.toMatchObject(NOT_VALIDATED);
      remember({ certificate, taxId: "B87654323" });
      await expect(save(await prepareWithoutFile())).rejects.toMatchObject(NOT_VALIDATED);
      remember({ certificate });
      await save(await prepareWithoutFile());
      expect(await revision()).toBe(certificate.revision);
      expect(await installed()).toBeNull();
      expect(readValidAnswer(suite.db, "ana")).toBeNull();
    });

    it("is stopped by a certificate installed meanwhile", async () => {
      remember({ certificate: await install(file) });
      const prepared = await prepareWithoutFile();
      await install(otherFile);
      await expect(save(prepared)).rejects.toMatchObject(NOT_VALIDATED);
    });
  });

  it("refuses a malformed certificate, naming its field", async () => {
    await expect(prepare({ ...bodyOf(file), expectedRevision: 7 })).rejects.toMatchObject({
      code: "fiscal.certificate_request_invalid",
      params: { field: "expectedRevision" },
    });
  });
});
