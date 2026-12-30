import { Hono } from "hono";
import { loadKeyRing } from "@waitron/credentials";
import {
  readActivityForSubject,
  readTaxpayer,
  stampDeployment,
  withTransaction,
} from "@waitron/db";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import type { FiscalCertificateSeat } from "@waitron/fiscal";
import { FISCAL_SLOT } from "@waitron/fiscal-verifactu";
import { removeBuiltInPermissionForTest } from "@waitron/identity/test/person-rows.js";
import { manifestSets, migrationOptionsFor } from "@waitron/migrations";
import { sql } from "drizzle-orm";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { mountTaxDetailsApi, type TaxDetailsApiDeps } from "./tax-details-api.js";
import { aeatNetwork, firstCertificate, standInForAeat } from "./testing/aeat-stand-in.js";
import { applyVenueUnderInstallation } from "./testing/bill-venue.js";
import { setFreshManagementSignIn } from "./testing/fresh-management-sign-in.js";
import { setupVenue, type Venue } from "./testing/venue-fixtures.js";
import { readVenueDetails } from "./venue-details.js";

vi.mock("@waitron/fiscal-verifactu/src/hour-release.js", () => ({
  readHourRelease: () => ({ instantMs: Date.parse("2026-10-15T00:00:00Z") }),
}));
vi.mock("undici", async (original) =>
  (await import("./testing/aeat-stand-in.js")).undiciWithoutNetwork(original),
);

const suite = useVenueDb({ migrations: migrationOptionsFor(manifestSets(), null) });
const path = "/management-api/venue-details/tax-details";
const ring = loadKeyRing({ WAITRON_CREDENTIALS_KEY: Buffer.alloc(32, 9).toString("base64") });
const seat = FISCAL_SLOT.certificate!;
type PrepareSave = NonNullable<FiscalCertificateSeat["prepareSave"]>;

let venue: Venue;
let shown: { legalName: string; taxId: string };
let certificate: ReturnType<typeof firstCertificate>;
beforeEach(async () => {
  standInForAeat();
  venue = await setupVenue(suite.db, { apply: applyVenueUnderInstallation("00010") });
  await fresh(true);
  const { legalName, taxId } = (await readTaxpayer(suite.db))!;
  shown = { legalName, taxId };
  certificate = firstCertificate(taxId);
});
const fresh = (proved: boolean) =>
  withTransaction(suite.db, (tx) => setFreshManagementSignIn(tx, venue.managerCookie, proved));
const withdraw = (permission: Parameters<typeof removeBuiltInPermissionForTest>[2]) =>
  withTransaction(suite.db, (tx) => removeBuiltInPermissionForTest(tx, "manager", permission));

const log = vi.fn();
function mount(over: Partial<TaxDetailsApiDeps> = {}) {
  const app = new Hono();
  log.mockClear();
  const deps: TaxDetailsApiDeps = {
    db: suite.db,
    ring,
    fiscal: FISCAL_SLOT,
    nodeId: venue.cfg.nodeId,
    environment: "preproduction",
    mayUseCertificate: () => true,
    now: () => new Date(),
    ...over,
  };
  mountTaxDetailsApi(app, deps, log);
  return async (
    method: "PUT" | "POST",
    url: string,
    body: unknown,
    cookie = venue.managerCookie,
  ) => {
    const headers = { cookie, "Content-Type": "application/json" };
    const response = await app.request(url, { method, headers, body: JSON.stringify(body) });
    return { status: response.status, answer: await response.json() };
  };
}
type Send = ReturnType<typeof mount>;
const NEW_NAME = "Santet Deli Co SL";
/** The name changes, and nothing else, unless `change` says more. */
const asked = (change: object = {}) => ({
  legalName: NEW_NAME,
  taxId: shown.taxId,
  expected: shown,
  ...change,
});
const save = (send: Send, change: object = {}, cookie?: string) =>
  send("PUT", path, asked(change), cookie);
async function check(send: Send, change: object = {}) {
  const { pfxBase64, passphrase } = certificate;
  const body = { legalName: NEW_NAME, taxId: shown.taxId, pfxBase64, passphrase, ...change };
  const checked = await send("POST", "/management-api/fiscal-certificate/check", body);
  expect(checked).toMatchObject({ status: 200, answer: { reason: "valid" } });
}
const withPrepare = (prepareSave: PrepareSave) => ({
  fiscal: { ...FISCAL_SLOT, certificate: { ...seat, prepareSave } },
});
/** Something happens once the file is opened and before the write. */
const meanwhile = (happens: () => unknown) =>
  withPrepare(async (...args) => {
    const prepared = await seat.prepareSave!(...args);
    await happens();
    return prepared;
  });
/** Holds two saves until both have come this far. */
function meeting() {
  let arrived = 0;
  let release!: () => void;
  const both = new Promise<void>((resolve) => (release = resolve));
  return async () => {
    if (++arrived === 2) release();
    await both;
    return true;
  };
}
const inAYear = () => new Date(Date.now() + 400 * 86_400_000);

/** Everything a save may change. */
const stored = async () => ({
  taxpayer: await readTaxpayer(suite.db),
  certificates: suite.db.all(sql`select fingerprint, tax_id from verifactu_certificates`),
  vault: suite.db.all(sql`select * from venue_credentials where purpose = 'fiscal.aeat'`),
  installations: suite.db.all(sql`select * from verifactu_identities order by id`),
  series: suite.db.all(sql`select * from invoice_series order by code`),
  activity: await readActivityForSubject(suite.db, { kind: "taxpayer", id: "1" }),
});
const refused = (status: number, code: string, params: object = {}) => ({
  status,
  answer: { error: { code, params } },
});
const NOT_VALIDATED = refused(409, "fiscal.certificate_not_validated");

describe("saving the name and the certificate", () => {
  it("saves both together, asks AEAT nothing and logs nothing of them", async () => {
    const send = mount();
    await check(send);
    const { installations } = await stored();
    const answer = await save(send, { legalName: `  ${NEW_NAME} `, certificate });
    const model = await withTransaction(suite.db, (tx) => readVenueDetails(tx));
    expect(answer).toEqual({ status: 200, answer: { model } });
    expect(model.issuer.legalName).toBe(NEW_NAME);
    const after = await stored();
    expect(after).toMatchObject({
      taxpayer: { legalName: NEW_NAME, taxId: shown.taxId },
      certificates: [{ tax_id: shown.taxId }],
      vault: [{}],
      activity: [{ kind: "taxpayer.legal_name_changed", personId: venue.managerId }],
    });
    expect(after.installations).toEqual(installations);
    expect(aeatNetwork.asked).toHaveLength(1);
    expect(log.mock.calls.map(([, event]) => event)).toEqual(["fiscal.certificate_installed"]);
    const logged = JSON.stringify(log.mock.calls);
    for (const secret of [certificate.pfxBase64, certificate.passphrase, NEW_NAME, shown.taxId])
      expect(logged).not.toContain(secret);

    expect(await save(send, { certificate })).toEqual(
      refused(409, "venue.detail_changed", { field: "legalName" }),
    );
    const expected = { ...shown, legalName: NEW_NAME };
    expect(await save(send, { certificate, expected })).toEqual(
      refused(409, "fiscal.certificate_changed"),
    );
    expect(await stored()).toEqual(after);
  });

  it("saves a certificate alone, leaving the name", async () => {
    const send = mount();
    await check(send, { legalName: shown.legalName });
    const saved = await save(send, { legalName: shown.legalName, certificate });
    expect(saved.status).toBe(200);
    expect(await stored()).toMatchObject({ taxpayer: shown, vault: [{}], activity: [] });
  });

  it.each(["with Veri*Factu", "without it"])(
    "saves the name alone, with no certificate right and no valid answer, %s",
    async (mode) => {
      await withdraw("system.manage");
      // The United Kingdom has no rule for a tax ID.
      if (mode === "without it") await suite.db.run(sql`update taxpayer set country = 'GB'`);
      const fiscal = mode === "without it" ? {} : FISCAL_SLOT;
      const send = mount({ fiscal, mayUseCertificate: () => false });
      expect((await save(send)).status).toBe(200);
      expect(await stored()).toMatchObject({ taxpayer: { legalName: NEW_NAME }, vault: [] });
      expect(aeatNetwork.asked).toEqual([]);
    },
  );

  it("changes nothing for a certificate never found valid, or when a newer check says no meanwhile", async () => {
    const before = await stored();
    expect(await save(mount(), { certificate })).toEqual(NOT_VALIDATED);
    const { pfxBase64 } = certificate;
    const wrong = { legalName: NEW_NAME, taxId: shown.taxId, pfxBase64, passphrase: "not-it" };
    const send: Send = mount(
      meanwhile(async () => {
        const { answer } = await send("POST", "/management-api/fiscal-certificate/check", wrong);
        expect(answer).toEqual({ reason: "passphrase_wrong" });
      }),
    );
    await check(send);
    expect(await save(send, { certificate })).toEqual(NOT_VALIDATED);
    expect(await stored()).toEqual(before);
  });

  it("of two saves sent at the same moment, writes one", async () => {
    const send = mount(meanwhile(meeting()));
    await check(send);
    const answers = await Promise.all([save(send, { certificate }), save(send, { certificate })]);
    expect(answers.map(({ status }) => status).sort()).toEqual([200, 409]);
    expect(answers).toContainEqual(refused(409, "venue.detail_changed", { field: "legalName" }));
    const after = await stored();
    expect([after.certificates.length, after.activity.length]).toEqual([1, 1]);
  });

  it("changes nothing when a right is withdrawn before the write", async () => {
    const before = await stored();
    const send = mount(meanwhile(() => withdraw("system.manage")));
    await check(send);
    expect(await save(send, { certificate })).toEqual(
      refused(403, "authorization.not_permitted", { permission: "system.manage" }),
    );
    expect(await stored()).toEqual(before);
  });
});

describe("saving a new tax ID", () => {
  const NEW_TAX_ID = "B12345674";
  const access = {
    readClock: async () => true,
    alone: async () => true,
    busy: () => false,
  };
  const preparing = (over: object = {}, deps: Partial<TaxDetailsApiDeps> = {}) =>
    mount({ taxIdChange: { nodeId: venue.cfg.nodeId, ...access, ...over }, ...deps });
  const waiting = (reason: string) => refused(409, "sif.identity_change_waiting", { reason });

  beforeEach(async () => {
    await stampDeployment(suite.db, "preproduction");
    certificate = firstCertificate(NEW_TAX_ID);
  });
  afterEach(() => {
    vi.restoreAllMocks();
    later = 0;
  });
  let later = 0;
  const wall = Date.now.bind(Date);
  /** Puts the box in a later minute, whose installation name is still free. */
  const nextMinute = () => {
    later += 60_000;
    vi.spyOn(Date, "now").mockImplementation(() => wall() + later);
  };

  it("saves name, tax ID and certificate together, under exactly one new installation", async () => {
    const send = preparing();
    const before = await stored();
    await check(send, { taxId: NEW_TAX_ID });
    const answer = await save(send, { taxId: "b-12345674", certificate });
    const model = await withTransaction(suite.db, (tx) => readVenueDetails(tx));
    expect(answer).toEqual({ status: 200, answer: { model } });
    expect(model.issuer).toMatchObject({ legalName: NEW_NAME, taxId: NEW_TAX_ID });
    const after = await stored();
    expect(after).toMatchObject({ certificates: [{ tax_id: NEW_TAX_ID }], vault: [{}] });
    expect(after.activity.map(({ kind }) => kind).sort()).toEqual([
      "taxpayer.legal_name_changed",
      "taxpayer.tax_id_changed",
    ]);
    expect(after.installations).toHaveLength(before.installations.length + 1);
    expect(aeatNetwork.asked).toHaveLength(1);

    const expected = { legalName: NEW_NAME, taxId: NEW_TAX_ID };
    const again = { legalName: "Santet SL", taxId: "b-12345674", expected };
    expect((await save(send, again)).status).toBe(200);
    expect((await stored()).installations).toEqual(after.installations);
  });

  it("saves nothing under another name than the one found valid with the new tax ID", async () => {
    const send = preparing();
    const before = await stored();
    await check(send, { legalName: shown.legalName, taxId: NEW_TAX_ID });
    expect(await save(send, { taxId: NEW_TAX_ID, certificate })).toEqual(NOT_VALIDATED);
    expect(await stored()).toEqual(before);
  });

  it("of two saves sent at the same moment, opens one installation and refuses the other", async () => {
    const send = preparing({ readClock: meeting() });
    const before = await stored();
    await check(send, { taxId: NEW_TAX_ID });
    const change = { taxId: NEW_TAX_ID, certificate };
    const answers = await Promise.all([save(send, change), save(send, change)]);
    expect(answers.map(({ status }) => status).sort()).toEqual([200, 409]);
    expect(answers).toContainEqual(waiting("head_moved"));
    const after = await stored();
    expect(after.installations).toHaveLength(before.installations.length + 1);
    expect([after.certificates.length, after.activity.length]).toEqual([1, 2]);
  });

  it("without a file needs a valid answer only while a certificate is installed", async () => {
    const send = preparing();
    const alone = { legalName: shown.legalName, taxId: NEW_TAX_ID };
    expect((await save(send, alone)).status).toBe(200);
    const expected = { ...shown, taxId: NEW_TAX_ID };
    await check(send, { legalName: shown.legalName, taxId: NEW_TAX_ID });
    const install = { ...alone, expected, certificate };
    expect((await save(send, install)).status).toBe(200);

    const before = await stored();
    nextMinute();
    const next = { legalName: shown.legalName, taxId: "11111111H", expected };
    expect(await save(send, next)).toEqual(NOT_VALIDATED);
    expect(await stored()).toEqual(before);
  });

  it("saves every tax ID found valid with a personal certificate, chosen or installed", async () => {
    certificate = firstCertificate(null);
    const send = preparing();
    const changeTo = async (taxId: string, from: string, file?: typeof certificate) => {
      const expected = { legalName: shown.legalName, taxId: from };
      const details = { legalName: shown.legalName, taxId, expected };
      const body = { ...details, ...(file && { certificate: file }) };
      expect(await save(send, body)).toEqual(NOT_VALIDATED);
      const checking = file ?? { pfxBase64: undefined, passphrase: undefined };
      await check(send, { ...details, ...checking });
      expect((await save(send, body)).status).toBe(200);
      expect((await readTaxpayer(suite.db))!.taxId).toBe(taxId);
      nextMinute();
    };
    await changeTo(NEW_TAX_ID, shown.taxId, certificate);
    await changeTo("11111111H", NEW_TAX_ID);
    await changeTo("B87654323", "11111111H");
  });

  it("never finds valid or saves a tax ID that is not the company's own, chosen or installed", async () => {
    const send = preparing();
    const other = { legalName: shown.legalName, taxId: "B87654323" };
    const { pfxBase64, passphrase } = certificate;
    const asking = (file: object) =>
      send("POST", "/management-api/fiscal-certificate/check", { ...other, ...file });
    const refusal = { status: 200, answer: { reason: "other_taxpayer" } };
    expect(await asking({ pfxBase64, passphrase })).toEqual(refusal);
    expect(await save(send, { ...other, certificate })).toEqual(NOT_VALIDATED);

    await check(send, { taxId: NEW_TAX_ID });
    expect((await save(send, { taxId: NEW_TAX_ID, certificate })).status).toBe(200);
    nextMinute();
    const before = await stored();
    expect(await asking({})).toEqual(refusal);
    const expected = { legalName: NEW_NAME, taxId: NEW_TAX_ID };
    expect(await save(send, { ...other, expected })).toEqual(NOT_VALIDATED);
    expect(await stored()).toEqual(before);
  });

  it("a failure after the write undoes all three, and a used minute keeps the valid answer", async () => {
    const send = preparing();
    expect((await save(send, { taxId: "11111111H" })).status).toBe(200);
    const before = await stored();
    const expected = { legalName: NEW_NAME, taxId: "11111111H" };
    await check(send, { legalName: "Santet SL", taxId: NEW_TAX_ID });
    const change = { legalName: "Santet SL", taxId: NEW_TAX_ID, expected, certificate };
    expect(await save(send, change)).toEqual(
      refused(400, "sif.allocation_invalid", { reason: "series_collision" }),
    );
    expect(await stored()).toEqual(before);
    nextMinute();
    expect((await save(send, change)).status).toBe(200);
  });

  it("changes nothing when the certificate expires before the write", async () => {
    let now = new Date();
    const readClock = async () => {
      now = inAYear();
      return true;
    };
    const send = preparing({ readClock }, { now: () => now });
    const before = await stored();
    await check(send, { taxId: NEW_TAX_ID });
    expect(await save(send, { taxId: NEW_TAX_ID, certificate })).toEqual(NOT_VALIDATED);
    expect(await stored()).toEqual(before);
  });

  it.each([
    ["busy", { busy: () => true }],
    ["spare", { alone: async () => false }],
    ["second_clock_missing", { readClock: async () => false }],
  ])("refuses %s and changes nothing", async (reason, over) => {
    const before = await stored();
    expect(await save(preparing(over), { taxId: NEW_TAX_ID })).toEqual(waiting(reason));
    expect(await stored()).toEqual(before);
  });

  it.each(["on a live restaurant", "where the fiscal module cannot change it"])(
    "is refused %s before the file is opened",
    async (where) => {
      const prepareSave = vi.fn<PrepareSave>();
      const { fiscal } = withPrepare(prepareSave);
      const send =
        where === "on a live restaurant"
          ? mount({ fiscal, environment: "production" })
          : preparing({}, { fiscal: { ...fiscal, changePreparationTaxId: undefined } });
      expect(await save(send, { taxId: NEW_TAX_ID, certificate })).toEqual(waiting("live"));
      expect(prepareSave).not.toHaveBeenCalled();
    },
  );
});

describe("refusing a save before a file is opened", () => {
  const prepareSave = vi.fn<PrepareSave>();
  beforeEach(() => {
    prepareSave.mockClear();
  });
  const send = () => mount(withPrepare(prepareSave));
  const invalid = (field: string, reason: string) =>
    refused(400, "venue.detail_invalid", { field, reason });

  it.each([
    ["legalName", "required", { legalName: " " }],
    ["taxId", "invalid", { taxId: "B12345675" }],
  ])("refuses a bad %s: %s", async (field, reason, change) => {
    expect(await save(send(), { certificate, ...change })).toEqual(invalid(field, reason));
    expect(prepareSave).not.toHaveBeenCalled();
  });

  it("refuses a save that changes nothing", async () => {
    const same = { legalName: ` ${shown.legalName}`, taxId: ` ${shown.taxId.toLowerCase()}` };
    expect(await save(send(), same)).toEqual(invalid("legalName", "unchanged"));
  });

  it.each(["legalName", "taxId"])(
    "refuses when the shown %s is not the saved one",
    async (field) => {
      const expected = { ...shown, [field]: "Other" };
      expect(await save(send(), { certificate, expected })).toEqual(
        refused(409, "venue.detail_changed", { field }),
      );
      expect(prepareSave).not.toHaveBeenCalled();
    },
  );

  it.each([
    [{ expected: null }, "body"],
    [{ expected: { legalName: "A" } }, "taxId"],
  ])("refuses the malformed request %j", async (change, field) => {
    expect(await save(send(), change)).toEqual(
      refused(400, "fiscal.certificate_request_invalid", { field }),
    );
  });

  it("refuses staff, a missing certificate right, an old sign-in and a request over 200 000 bytes", async () => {
    const notPermitted = (permission: string) =>
      refused(403, "authorization.not_permitted", { permission });
    expect(await save(send(), {}, venue.staffCookie)).toEqual(notPermitted("venue.configure"));
    expect(await save(send(), { certificate: "A".repeat(200_001) })).toEqual(
      refused(413, "fiscal.certificate_too_large"),
    );
    await withdraw("system.manage");
    expect(await save(send(), { certificate })).toEqual(notPermitted("system.manage"));
    await fresh(false);
    expect(await save(send())).toEqual(refused(400, "management_session.proof_required"));
    expect(prepareSave).not.toHaveBeenCalled();
  });

  it("refuses a certificate on a demo or spare box, and where the fiscal module installs none", async () => {
    const notUsed = refused(409, "fiscal.certificate_not_used");
    const spare = mount({ ...withPrepare(prepareSave), mayUseCertificate: () => false });
    expect(await save(spare, { certificate })).toEqual(notUsed);
    expect(await save(mount({ fiscal: {} }), { certificate })).toEqual(notUsed);
    expect(prepareSave).not.toHaveBeenCalled();
  });
});
