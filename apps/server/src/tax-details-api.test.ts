import { Hono } from "hono";
import { loadKeyRing } from "@waitron/credentials";
import { withTransaction } from "@waitron/db";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import type { FiscalCertificateSeat } from "@waitron/fiscal";
import { FISCAL_SLOT } from "@waitron/fiscal-verifactu";
import { SOAP_FAULT_BODY } from "@waitron/fiscal-verifactu/test/certificate-fixtures.js";
import { dashboardSessions } from "@waitron/identity";
import { manifestSets, migrationOptionsFor } from "@waitron/migrations";
import { beforeEach, expect, it, vi } from "vitest";
import { outsideManagement } from "./cloud-remote-management.js";
import type { Logger } from "./logger.js";
import { mountTaxDetailsApi } from "./tax-details-api.js";
import { aeatNetwork, firstCertificate, standInForAeat } from "./testing/aeat-stand-in.js";
import { setFreshManagementSignIn } from "./testing/fresh-management-sign-in.js";
import { setupVenue, type Venue } from "./testing/venue-fixtures.js";

vi.mock("undici", async (original) =>
  (await import("./testing/aeat-stand-in.js")).undiciWithoutNetwork(original),
);

const suite = useVenueDb({ migrations: migrationOptionsFor(manifestSets(), null) });
const path = "/management-api/fiscal-certificate/check";
const NOW = new Date("2026-12-29T10:00:00Z");
const TAX_ID = "B12345674";
const { pfxBase64, passphrase } = firstCertificate(TAX_ID);
const asked = { legalName: "Santet Deli Co SL", taxId: TAX_ID, pfxBase64, passphrase };
const ring = loadKeyRing({
  WAITRON_CREDENTIALS_KEY: Buffer.alloc(32, 9).toString("base64"),
  WAITRON_CREDENTIALS_KEY_VERSION: "1",
});

let venue: Venue;
beforeEach(async () => {
  venue = await setupVenue(suite.db);
  await fresh(true);
});
const fresh = (proved: boolean) =>
  withTransaction(suite.db, (tx) => setFreshManagementSignIn(tx, venue.managerCookie, proved));

type Check = NonNullable<FiscalCertificateSeat["check"]>;
type Admitted = Awaited<ReturnType<Parameters<Check>[0]["authorize"]>>;

/** Stands where the module does: `authorize` first, and only then the file. */
function seat(open: (admitted: Admitted, signal: AbortSignal) => void = () => {}) {
  return vi.fn<Check>(async (deps) => {
    open(await deps.db.withWriteLock(() => deps.authorize(deps.db)), deps.signal);
    return { reason: "valid" };
  });
}

function mount(check: Check, over: { allowed?: boolean; log?: Logger } = {}) {
  const app = new Hono();
  mountTaxDetailsApi(
    app,
    {
      db: suite.db,
      ring,
      fiscal: { ...FISCAL_SLOT, certificate: { ...FISCAL_SLOT.certificate!, check } },
      nodeId: "node-1",
      environment: "preproduction",
      mayUseCertificate: () => over.allowed ?? true,
      now: () => NOW,
    },
    over.log ?? (() => {}),
  );
  return app;
}
const request = (body: unknown = asked, cookie: string | null = venue.managerCookie) => ({
  method: "POST",
  headers: { ...(cookie === null ? {} : { cookie }), "Content-Type": "application/json" },
  body: JSON.stringify(body),
});

it("hands over who asks, the tidied name and tax ID and the body, and is no use of the session", async () => {
  const sessions = () => suite.db.select().from(dashboardSessions);
  const before = await sessions();
  const opened = vi.fn();
  const check = seat(opened);
  const body = { ...asked, legalName: "  Santet Deli Co SL ", taxId: "b-12345674" };
  const response = await mount(check).request(path, request(body));
  expect([response.status, await response.json()]).toEqual([200, { reason: "valid" }]);
  expect(opened.mock.calls[0]![0]).toEqual({
    personId: expect.any(String),
    legalName: "Santet Deli Co SL",
    taxId: TAX_ID,
  });
  const about = { nodeId: "node-1", environment: "preproduction" };
  expect(check.mock.calls[0]).toMatchObject([about, body, NOW]);
  expect(check.mock.calls[0]![0].clock()).toEqual(NOW);
  expect(await sessions()).toEqual(before);
});

it.each([
  ["no session", 401, "management_session.required"],
  ["no permission", 403, "authorization.not_permitted"],
  ["an old sign-in", 400, "management_session.proof_required"],
  ["a demo or spare box", 409, "fiscal.certificate_not_used"],
] as const)("refuses %s before the file is opened", async (mode, status, code) => {
  if (mode === "an old sign-in") await fresh(false);
  const opened = vi.fn();
  const cookie =
    mode === "no session"
      ? null
      : mode === "no permission"
        ? venue.staffCookie
        : venue.managerCookie;
  const response = await mount(seat(opened), { allowed: mode !== "a demo or spare box" }).request(
    path,
    request(asked, cookie),
  );
  expect(response.status).toBe(status);
  expect(await response.json()).toMatchObject({ error: { code } });
  expect(opened).not.toHaveBeenCalled();
});

it.each([
  [{ legalName: " " }, "legalName", "required"],
  [{ legalName: "A".repeat(121) }, "legalName", "fiscal_format"],
  [{ taxId: "" }, "taxId", "required"],
  [{ taxId: "B12345675" }, "taxId", "invalid"],
])("refuses %j before the file is opened, naming %s: %s", async (change, field, reason) => {
  const opened = vi.fn();
  const response = await mount(seat(opened)).request(path, request({ ...asked, ...change }));
  expect(response.status).toBe(400);
  expect(await response.json()).toEqual({
    error: { code: "venue.detail_invalid", params: { field, reason } },
  });
  expect(opened).not.toHaveBeenCalled();
});

it.each([
  [null, "legalName"],
  [[], "body"],
  [{ legalName: 7, taxId: TAX_ID }, "legalName"],
  [{ legalName: "A" }, "taxId"],
])("refuses the malformed request %j", async (body, field) => {
  const check = seat();
  const response = await mount(check).request(path, request(body));
  expect(response.status).toBe(400);
  expect(await response.json()).toEqual({
    error: { code: "fiscal.certificate_request_invalid", params: { field } },
  });
  expect(check).not.toHaveBeenCalled();
});

it("refuses a request over 200 000 bytes before the module sees it", async () => {
  const check = seat();
  const big = { ...asked, pfxBase64: "A".repeat(200_001) };
  const response = await mount(check).request(path, request(big));
  expect(response.status).toBe(413);
  expect(await response.json()).toEqual({
    error: { code: "fiscal.certificate_too_large", params: {} },
  });
  expect(check).not.toHaveBeenCalled();
});

it("answers 499 and logs nothing when the browser leaves", async () => {
  const browser = new AbortController();
  const check = seat((_admitted, signal) => {
    browser.abort();
    signal.throwIfAborted();
  });
  const log = vi.fn();
  const sent = { ...request(), signal: browser.signal };
  const response = await mount(check, { log }).request(path, sent);
  expect(response.status).toBe(499);
  expect(log).not.toHaveBeenCalled();
});

it("works from outside the venue", () => {
  expect(outsideManagement("POST", path)).toBe(true);
});

it("with the real module, asks the test service and logs no file, passphrase, name or tax ID", async () => {
  standInForAeat();
  const log = vi.fn();
  const app = mount(FISCAL_SLOT.certificate!.check!, { log });
  const check = async (body: object = asked) => {
    const response = await app.request(path, request(body));
    return { status: response.status, answer: await response.json() };
  };
  expect(await check()).toEqual({ status: 200, answer: { reason: "valid" } });
  expect(aeatNetwork.asked).toHaveLength(1);
  expect(aeatNetwork.asked[0]!.body).toMatch(/Santet Deli Co SL.*B12345674/s);

  aeatNetwork.aeat = async () =>
    new Response(SOAP_FAULT_BODY.replace("Test fault", `Codigo[4104].${TAX_ID}`), { status: 500 });
  const unknown = { reason: "tax_id_unknown", field: "taxId" };
  expect(await check()).toEqual({ status: 200, answer: unknown });

  expect(await check({ ...asked, passphrase: "not-it" })).toEqual({
    status: 200,
    answer: { reason: "passphrase_wrong" },
  });
  expect(await check({ legalName: asked.legalName, taxId: TAX_ID })).toMatchObject({
    status: 409,
    answer: { error: { code: "credentials.missing" } },
  });
  const logged = JSON.stringify(log.mock.calls);
  for (const secret of [pfxBase64, passphrase, "not-it", asked.legalName, TAX_ID])
    expect(logged).not.toContain(secret);
});

it("on a live restaurant, answers 409 for another tax ID", async () => {
  const app = new Hono();
  const live = { ring, fiscal: FISCAL_SLOT, nodeId: "node-1", mayUseCertificate: () => true };
  const deps = { ...live, db: suite.db, environment: "production", now: () => NOW } as const;
  mountTaxDetailsApi(app, deps, () => {});
  const response = await app.request(path, request());
  expect(response.status).toBe(409);
  expect(await response.json()).toEqual({
    error: { code: "sif.identity_change_waiting", params: { reason: "live" } },
  });
});

it("is absent where the fiscal module checks no certificate", async () => {
  const app = new Hono();
  const fiscal = { venueFields: FISCAL_SLOT.venueFields };
  const deps = { db: suite.db, ring, fiscal, nodeId: "node-1", mayUseCertificate: () => true };
  mountTaxDetailsApi(app, { ...deps, environment: "preproduction", now: () => NOW }, () => {});
  expect((await app.request(path, request())).status).toBe(404);
});
