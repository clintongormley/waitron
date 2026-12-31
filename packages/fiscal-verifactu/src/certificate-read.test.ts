import { randomBytes } from "node:crypto";
import { loadKeyRing } from "@waitron/credentials";
import { captureError } from "@waitron/db";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { sql } from "drizzle-orm";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { makeAuthority, personalSubject, type Candidate } from "../test/certificate-fixtures.js";
import { seedTaxpayerNodeSif, TAXPAYER_A } from "../test/fixtures.js";
import { TEST_MIGRATIONS } from "../test/migrations.js";
import { RC2_SIGNED_CANDIDATE, RC4_CANDIDATE } from "../test/openssl-certificates.js";
import { mtlsFetch } from "./aeat-transport.js";
import { checkCertificate } from "./certificate-check-file.js";
import { openCertificate } from "./certificate-open.js";
import { readCertificateFile, type ReadFileDeps } from "./certificate-read.js";
import { sealAeatSecret } from "./provisioning-secret.js";
import { FISCAL_SLOT } from "./slot.js";

const ask = vi.hoisted(() => vi.fn());
vi.mock("./aeat-transport.js", async (importOriginal) => ({
  ...(await importOriginal<typeof import("./aeat-transport.js")>()),
  mtlsFetch: vi.fn(() => ({ fetch: ask, close: async () => {} })),
}));
vi.mock("./certificate-open.js", async (importOriginal) => {
  const actual = await importOriginal<typeof import("./certificate-open.js")>();
  return { ...actual, openCertificate: vi.fn(actual.openCertificate) };
});

const suite = useVenueDb({ migrations: TEST_MIGRATIONS, timeoutMs: 120_000 });
const authority = makeAuthority();
const good = authority.issue();
const NOW = new Date("2026-10-18T11:00:00Z");
const VALID_UNTIL = "2030-01-01T00:00:00.000Z";
const ring = loadKeyRing({
  WAITRON_CREDENTIALS_KEY: randomBytes(32).toString("base64"),
  WAITRON_CREDENTIALS_KEY_VERSION: "1",
});

beforeEach(async () => {
  vi.mocked(openCertificate).mockClear();
  vi.mocked(mtlsFetch).mockClear();
  ask.mockReset().mockRejectedValue(new Error("no test reaches AEAT"));
  await seedTaxpayerNodeSif(suite.db);
});

type File = Pick<Candidate, "pfx" | "passphrase">;
const bodyOf = ({ pfx, passphrase }: File) => ({ pfxBase64: pfx.toString("base64"), passphrase });

function read(file: File, over: Partial<ReadFileDeps> = {}, body: unknown = bodyOf(file)) {
  const deps: ReadFileDeps = {
    db: suite.db,
    nodeId: TAXPAYER_A.nodeId,
    environment: "preproduction",
    signal: new AbortController().signal,
    authorize: async () => {},
    ...over,
  };
  return readCertificateFile(deps, body, NOW);
}

const saveName = (name: string) => suite.db.run(sql`update taxpayer set legal_name = ${name}`);
const writes = () => suite.db.all(sql`select total_changes() as n`);
const TAXPAYER_NIF = "89890001K";
const company = { kind: "company", legalName: "WAITRON SL", taxId: TAXPAYER_NIF };

describe("readCertificateFile", () => {
  it("reading asks AEAT nothing and writes nothing", async () => {
    const before = writes();
    await expect(read(good)).resolves.toEqual({
      outcome: "read",
      holder: company,
      validUntil: VALID_UNTIL,
      fingerprint: good.fingerprint,
      installed: false,
      nameDiffers: false,
    });
    expect(writes()).toEqual(before);
    expect(mtlsFetch).not.toHaveBeenCalled();

    // Checking the same file does ask, so the line above would see a question.
    await checkCertificate(
      {
        db: suite.db,
        ring,
        nodeId: TAXPAYER_A.nodeId,
        environment: "preproduction",
        signal: new AbortController().signal,
        authorize: async () => ({
          personId: "p-1",
          legalName: "Waitron SL",
          taxId: TAXPAYER_NIF,
        }),
        clock: () => NOW,
      },
      bodyOf(good),
      NOW,
    );
    expect(mtlsFetch).toHaveBeenCalledTimes(1);
  });

  it.each([
    ["a company", {}, company],
    [
      "a person",
      personalSubject,
      { kind: "person", legalName: "TEST SAMPLE FIXTURE", taxId: "00000000T" },
    ],
    [
      "a person's certificate that represents a company, as the company",
      {
        ...personalSubject,
        organisation: "BAR LUCÍA SL",
        organizationIdentifier: "VATES-B87654321",
      },
      { kind: "company", legalName: "BAR LUCÍA SL", taxId: "B87654321" },
    ],
    [
      "a certificate with no tax ID",
      { organizationIdentifier: null },
      { kind: "company", legalName: "WAITRON SL", taxId: null },
    ],
    [
      "a person whose tax ID cannot exist, as first setup does",
      { ...personalSubject, subjectSerial: "IDCES-00000000A" },
      { kind: "person", legalName: null, taxId: null },
    ],
    [
      "a person whose certificate gives a company's tax ID",
      { ...personalSubject, subjectSerial: "IDCES-B12345674" },
      { kind: "person", legalName: null, taxId: null },
    ],
  ])("answers %s", async (_name, options, holder) => {
    await expect(read(authority.issue(options))).resolves.toMatchObject({
      outcome: "read",
      holder,
      nameDiffers: ![null, "WAITRON SL"].includes(holder.legalName),
    });
  });

  it.each([
    ["WAITRON SL", "Waitrón, S.L.", false],
    ["PEÑA  LUZ S.L.", "pena luz sl", false],
    ["WAITRON SL", "WAITRON SLU", true],
    ["WAITRON SL", "WAITORN SL", true],
  ])(
    "capitals, accents, dots and commas do not make a different name: %s against %s",
    async (organisation, saved, nameDiffers) => {
      await saveName(saved);
      await expect(read(authority.issue({ organisation }))).resolves.toMatchObject({ nameDiffers });
    },
  );

  it("says when the file is the installed certificate", async () => {
    await sealAeatSecret(
      { db: suite.db, ring, nodeId: TAXPAYER_A.nodeId },
      { ...bodyOf(good), certKind: "representante" },
    );
    await expect(read(good)).resolves.toMatchObject({ outcome: "read", installed: true });
    await expect(read(authority.issue())).resolves.toMatchObject({ installed: false });
  });

  it("reads a file in the old encryption a save can rewrite", async () => {
    const { pfxBase64, passphrase } = RC2_SIGNED_CANDIDATE;
    const answer = await read({ pfx: Buffer.from(pfxBase64, "base64"), passphrase });
    expect(answer).toMatchObject({ outcome: "read" });
  });

  const past = { notAfter: new Date("2026-10-01T10:00:00Z") };
  const foreign = { organisation: "BAR LUCÍA SL", organizationIdentifier: "VATES-B87654321" };
  const lucia = { kind: "company", legalName: "BAR LUCÍA SL", taxId: "B87654321" };
  it.each([
    [
      "an expired file",
      past,
      { reason: "expired", details: { date: "2026-10-01" } },
      { holder: company, validUntil: "2026-10-01T10:00:00.000Z" },
    ],
    [
      "one not valid yet",
      { notBefore: new Date("2027-01-01T00:00:00Z") },
      { reason: "not_yet_valid", details: { date: "2027-01-01" } },
      { holder: company, validUntil: VALID_UNTIL },
    ],
    [
      "on live, another company's file",
      foreign,
      { reason: "other_taxpayer", details: { nif: "B87654321", taxpayerNif: "89890001K" } },
      { holder: lucia, validUntil: VALID_UNTIL },
    ],
  ])("refuses %s and still says whose it is", async (_name, options, why, issuedTo) => {
    await expect(read(authority.issue(options), { environment: "production" })).resolves.toEqual({
      outcome: "refused",
      field: "file",
      ...why,
      ...issuedTo,
    });
  });

  it("reads another company's file while preparing", async () => {
    await expect(read(authority.issue(foreign))).resolves.toMatchObject({
      outcome: "read",
      holder: lucia,
      nameDiffers: true,
    });
  });

  it("a wrong passphrase stops before AEAT is asked", async () => {
    await expect(read({ ...good, passphrase: "not-the-pass" })).resolves.toEqual({
      outcome: "refused",
      reason: "passphrase_wrong",
      field: "passphrase",
    });
    expect(mtlsFetch).not.toHaveBeenCalled();
  });

  it.each<[string, () => File]>([
    ["too_large", () => ({ pfx: randomBytes(101 * 1024), passphrase: "x" })],
    ["unreadable", () => ({ pfx: Buffer.from("not a certificate"), passphrase: "x" })],
    [
      "old_encryption",
      () => ({ ...RC4_CANDIDATE, pfx: Buffer.from(RC4_CANDIDATE.pfxBase64, "base64") }),
    ],
    ["no_private_key", () => authority.issue({ withKey: false })],
  ])("answers %s on the file", async (reason, file) => {
    await expect(read(file())).resolves.toEqual({ outcome: "refused", reason, field: "file" });
  });

  it("does not refuse a file of exactly the size limit as too_large", async () => {
    const file = { pfx: randomBytes(100 * 1024), passphrase: "cert-pass-9" };
    await expect(read(file)).resolves.toEqual({
      outcome: "refused",
      reason: "unreadable",
      field: "file",
    });
  });

  it("answers unavailable alone when the file cannot be opened just now", async () => {
    vi.mocked(openCertificate).mockResolvedValueOnce({ ok: false, reason: "unavailable" });
    await expect(read(good)).resolves.toEqual({ outcome: "refused", reason: "unavailable" });
  });

  it.each([
    [null, "body"],
    ["not an object", "body"],
    [[{ pfxBase64: "AAAA", passphrase: "x" }], "body"],
    [{ passphrase: "x" }, "pfxBase64"],
    [{ pfxBase64: "abc", passphrase: "x" }, "pfxBase64"],
    [{ pfxBase64: "AAAA" }, "passphrase"],
    [{ pfxBase64: "AAAA", passphrase: "" }, "passphrase"],
  ])("refuses the request %j, naming %s", async (body, field) => {
    await expect(read(good, {}, body)).rejects.toMatchObject({
      code: "fiscal.certificate_request_invalid",
      params: { field },
    });
  });

  it("opens no file for somebody who is not allowed", async () => {
    const refusal = new Error("not allowed");
    const error = await captureError(() =>
      read(good, { authorize: () => Promise.reject(refusal) }),
    );
    expect(error).toBe(refusal);
    expect(openCertificate).not.toHaveBeenCalled();
  });

  it("stops when the browser leaves, before the file is opened and after", async () => {
    const before = new AbortController();
    const authorize = async () => before.abort();
    await expect(read(good, { signal: before.signal, authorize })).rejects.toMatchObject({
      name: "AbortError",
    });
    expect(openCertificate).not.toHaveBeenCalled();

    const during = new AbortController();
    vi.mocked(openCertificate).mockImplementationOnce(async (_pfx, _passphrase, options) => {
      during.abort();
      expect(options?.signal?.aborted).toBe(true);
      return { ok: false, reason: "unavailable" };
    });
    await expect(read(good, { signal: during.signal })).rejects.toMatchObject({
      name: "AbortError",
    });
  });

  it("is the module's answer to the route", () => {
    expect(FISCAL_SLOT.certificate?.readFile).toBe(readCertificateFile);
  });
});
