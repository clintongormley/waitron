import { randomBytes } from "node:crypto";
import { credentialRevision, loadKeyRing, putCredential } from "@waitron/credentials";
import { withTransaction } from "@waitron/db";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { AppError } from "@waitron/shared";
import { SOAP_ENDPOINTS } from "@waitron/verifactu";
import { sql } from "drizzle-orm";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  makeAuthority,
  personalSubject,
  SIN_DATOS_BODY,
  SOAP_FAULT_BODY,
  startAnsweringServer,
  type AnsweringServer,
  type Candidate,
} from "../test/certificate-fixtures.js";
import { seedTaxpayerNodeSif, TAXPAYER_A } from "../test/fixtures.js";
import { TEST_MIGRATIONS } from "../test/migrations.js";
import { mtlsFetch } from "./aeat-transport.js";
import { checkCertificate, type CheckDeps } from "./certificate-check-file.js";
import { installCertificate } from "./certificate-install.js";
import { openCertificate } from "./certificate-open.js";
import { readValidAnswer } from "./certificate-valid-answer.js";
import { sealAeatSecret } from "./provisioning-secret.js";
import { FISCAL_SLOT } from "./slot.js";

vi.mock("./aeat-transport.js", async (importOriginal) => {
  const actual = await importOriginal<typeof import("./aeat-transport.js")>();
  return { ...actual, mtlsFetch: vi.fn(actual.mtlsFetch) };
});
vi.mock("./certificate-open.js", async (importOriginal) => {
  const actual = await importOriginal<typeof import("./certificate-open.js")>();
  return { ...actual, openCertificate: vi.fn(actual.openCertificate) };
});

const suite = useVenueDb({ migrations: TEST_MIGRATIONS, timeoutMs: 120_000 });
const authority = makeAuthority();
const NOW = new Date("2026-10-18T11:00:00Z");
/** The seeded restaurant's own tax ID is a person's. */
const PERSON = { personId: "ana", legalName: "Waitron SL", taxId: "89890001K" };
const COMPANY = { personId: "ana", legalName: "Bar Lucía SL", taxId: "B12345674" };
const companyFile = authority.issue({ organizationIdentifier: "VATES-B12345674" });
const personFile = authority.issue();
const ring = loadKeyRing({
  WAITRON_CREDENTIALS_KEY: randomBytes(32).toString("base64"),
  WAITRON_CREDENTIALS_KEY_VERSION: "1",
});

type Answer = Parameters<typeof startAnsweringServer>[1];
type File = Pick<Candidate, "pfx" | "passphrase">;
const bodyOf = ({ pfx, passphrase }: File) => ({ pfxBase64: pfx.toString("base64"), passphrase });
const fault = (code: number) => ({
  body: SOAP_FAULT_BODY.replace("Test fault", `Codigo[${code}].B12345674 is refused`),
});

const servers: AnsweringServer[] = [];
afterEach(async () => {
  await Promise.all(servers.splice(0).map((server) => server?.close()));
});
beforeEach(async () => {
  vi.mocked(openCertificate).mockClear();
  await seedTaxpayerNodeSif(suite.db);
});

async function fixture(answer: Partial<Answer> = {}) {
  const server = await startAnsweringServer(authority, {
    status: 200,
    body: SIN_DATOS_BODY,
    ...answer,
  });
  servers.push(server);
  const browser = new AbortController();
  const deps: CheckDeps = {
    db: suite.db,
    ring,
    nodeId: TAXPAYER_A.nodeId,
    environment: "preproduction",
    signal: browser.signal,
    authorize: async () => COMPANY,
    clock: () => NOW,
    transport: {
      endpointFor: () => server.origin,
      fetchFor: (material) => mtlsFetch(material, authority.caPem),
    },
  };
  const check = (file: File | null = companyFile, over: Partial<CheckDeps> = {}) =>
    checkCertificate({ ...deps, ...over }, file === null ? {} : bodyOf(file), NOW);
  return { check, server, browser, deps };
}

const remembered = () => readValidAnswer(suite.db, "ana");
const writes = () => suite.db.all(sql`select total_changes() as n`);
const store = (file: File) =>
  withTransaction(suite.db, async (tx) => {
    const value = { ...bodyOf(file), certKind: "representante" };
    await putCredential(tx, ring, { personId: null, purpose: "fiscal.aeat", value });
    return credentialRevision(tx, { purpose: "fiscal.aeat" });
  });

describe("checkCertificate", () => {
  it.each<[string, Partial<Answer>, object]>([
    ["valid", {}, {}],
    ["not_accepted", { status: 302, body: "", headers: { Location: "/x/erro4011.html" } }, {}],
    ["aeat_refused", fault(4112), {}],
    ["aeat_fault", fault(4102), {}],
    ["aeat_http", { status: 403, body: "B12345674" }, {}],
    ["check_failed", { body: "<not-soap/>" }, {}],
    ["tax_id_unknown", fault(4104), { field: "taxId" }],
    ["tax_id_unknown", fault(4107), { field: "taxId" }],
    ["tax_id_unknown", fault(1109), { field: "taxId" }],
  ])("answers %s for that AEAT answer and writes nothing", async (reason, answer, more) => {
    const f = await fixture(answer);
    const before = writes();
    await expect(f.check()).resolves.toEqual({ reason, ...more });
    expect(writes()).toEqual(before);
    expect(f.server.requests()).toBe(1);
    expect(remembered() !== null).toBe(reason === "valid");
  });

  it("today's Install still answers aeat_fault for an unknown tax ID", async () => {
    const f = await fixture(fault(4104));
    const answer = await installCertificate(
      { ...f.deps, authorize: async () => ({ personId: "ana" }) },
      { ...bodyOf(personFile), expectedRevision: null },
      NOW,
    );
    expect(answer).toMatchObject({ outcome: "refused", reason: "aeat_fault" });
  });

  it("answers closed and unreachable when no answer came", async () => {
    const f = await fixture();
    const stranger = { organizationIdentifier: "VATES-B12345674", signedBy: "stranger" } as const;
    await expect(f.check(authority.issue(stranger))).resolves.toEqual({ reason: "closed" });
    const ask = vi.fn<typeof globalThis.fetch>(async () => {
      throw Object.assign(new Error("connect"), { code: "ECONNREFUSED" });
    });
    vi.mocked(mtlsFetch).mockReturnValueOnce({ fetch: ask, close: async () => {} });
    await expect(f.check(companyFile, { transport: undefined })).resolves.toEqual({
      reason: "unreachable",
    });
    expect(ask.mock.calls.map(([to]) => String(to))).toEqual([SOAP_ENDPOINTS.preproduction]);
    expect(String(ask.mock.calls[0]![1]?.body)).toMatch(/Bar Lucía SL.*B12345674/s);
  });

  it("remembers what AEAT was asked about, and never the file or the passphrase", async () => {
    const f = await fixture();
    await f.check();
    expect(remembered()).toEqual({
      certificate: { fingerprint: companyFile.fingerprint },
      taxId: "B12345674",
      checkedAt: NOW,
      endpoint: f.server.origin,
    });
  });

  it("checks the installed certificate against a new tax ID", async () => {
    const f = await fixture();
    const revision = await store(companyFile);
    await expect(f.check(null)).resolves.toEqual({ reason: "valid" });
    expect(remembered()).toMatchObject({ certificate: { revision }, taxId: "B12345674" });

    await store(personFile);
    await expect(f.check(null)).resolves.toEqual({ reason: "other_taxpayer" });
    await store({ ...companyFile, passphrase: "other" });
    await expect(f.check(null)).resolves.toEqual({ reason: "unreadable" });
    expect(f.server.requests()).toBe(1);
    expect(remembered()).toBeNull();
  });

  it("remembers the revision it opened when another certificate is installed meanwhile", async () => {
    const revision = await store(companyFile);
    let release!: () => void;
    const hold = new Promise<void>((resolve) => (release = resolve));
    let newer: string | null = null;
    const onRequest = () => void store(personFile).then((now) => ((newer = now), release()));
    const f = await fixture({ hold, onRequest });
    await f.check(null);
    expect(newer).not.toBe(revision);
    expect(remembered()?.certificate).toEqual({ revision });
  });

  it("refuses to check the installed certificate when there is none", async () => {
    const f = await fixture();
    await expect(f.check(null)).rejects.toMatchObject({ code: "credentials.missing" });
  });

  it("a company's certificate for another tax ID and an already installed file never reach AEAT", async () => {
    const f = await fixture();
    await expect(f.check(personFile)).resolves.toEqual({ reason: "other_taxpayer" });
    await sealAeatSecret(
      { db: suite.db, ring, nodeId: TAXPAYER_A.nodeId },
      { ...bodyOf(companyFile), certKind: "representante" },
    );
    await expect(f.check()).resolves.toEqual({ reason: "same" });
    const expired = authority.issue({ notAfter: new Date("2026-10-01T10:00:00Z") });
    await expect(f.check(expired)).resolves.toEqual({ reason: "expired", date: "2026-10-01" });
    expect(f.server.requests()).toBe(0);
  });

  it("answers expired when the certificate runs out while AEAT answers", async () => {
    const f = await fixture();
    const clock = () => (f.server.requests() > 0 ? new Date("2030-01-01T00:00:00Z") : NOW);
    await expect(f.check(companyFile, { clock })).resolves.toEqual({
      reason: "expired",
      date: "2030-01-01",
    });
    expect(remembered()).toBeNull();
  });

  it.each([
    ["a self-employed person's name is bound while preparing", PERSON, personFile, true],
    ["a company's is not", COMPANY, companyFile, false],
    ["nor with an adviser's certificate", COMPANY, authority.issue(personalSubject), false],
  ])("%s", async (_name, asked, file, bound) => {
    const f = await fixture();
    await expect(f.check(file, { authorize: async () => asked })).resolves.toEqual({
      reason: "valid",
      ...(bound ? { nameBound: true } : {}),
    });
    expect(remembered()?.boundName).toBe(bound ? "Waitron SL" : undefined);
  });

  it("on live asks about the saved tax ID, binds no name, and refuses another before the file is opened", async () => {
    const f = await fixture();
    const live = { environment: "production" } as const;
    const authorize = async () => PERSON;
    await expect(f.check(personFile, { ...live, authorize })).resolves.toEqual({ reason: "valid" });
    vi.mocked(openCertificate).mockClear();
    await expect(f.check(companyFile, live)).rejects.toMatchObject({
      code: "sif.identity_change_waiting",
      params: { reason: "live" },
    });
    expect(openCertificate).not.toHaveBeenCalled();
    expect(f.server.requests()).toBe(1);
  });

  it("a new check forgets the last answer first", async () => {
    const f = await fixture();
    await f.check();
    expect(remembered()).not.toBeNull();
    await f.check(personFile);
    expect(remembered()).toBeNull();
  });

  it("remembers nothing when the browser leaves, while the file is opened or while AEAT is asked", async () => {
    const f = await fixture({ hold: new Promise(() => {}), onRequest: () => f.browser.abort() });
    await expect(f.check()).rejects.toMatchObject({ name: "AbortError" });
    expect(f.server.requests()).toBe(1);
    expect(remembered()).toBeNull();

    const opening = new AbortController();
    vi.mocked(openCertificate).mockImplementationOnce(async (_pfx, _passphrase, options) => {
      opening.abort();
      expect(options?.signal?.aborted).toBe(true);
      return { ok: false, reason: "unavailable" };
    });
    await expect(f.check(companyFile, { signal: opening.signal })).rejects.toMatchObject({
      name: "AbortError",
    });
    expect(f.server.requests()).toBe(1);
  }, 10_000);

  it("opens no file for somebody who is not allowed", async () => {
    const f = await fixture();
    vi.mocked(openCertificate).mockClear();
    const refusal = new AppError("fiscal.certificate_changed", {});
    const authorize = () => Promise.reject(refusal);
    await expect(f.check(companyFile, { authorize })).rejects.toBe(refusal);
    expect(openCertificate).not.toHaveBeenCalled();
  });

  it.each([
    [{ passphrase: "x" }, "pfxBase64"],
    [{ pfxBase64: "AAAA" }, "passphrase"],
  ])("refuses the request %j, naming %s", async (body, field) => {
    const f = await fixture();
    await expect(checkCertificate(f.deps, body, NOW)).rejects.toMatchObject({
      code: "fiscal.certificate_request_invalid",
      params: { field },
    });
  });

  it("is the module's answer to the route", () => {
    expect(FISCAL_SLOT.certificate?.check).toBe(checkCertificate);
  });
});
