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
import { mountTaxDetailsApi, type TaxDetailsApiDeps } from "./tax-details-api.js";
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
const ring = loadKeyRing({ WAITRON_CREDENTIALS_KEY: Buffer.alloc(32, 9).toString("base64") });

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

function mount(
  check: Check | undefined,
  over: { allowed?: boolean; log?: Logger; environment?: TaxDetailsApiDeps["environment"] } = {},
) {
  const app = new Hono();
  mountTaxDetailsApi(
    app,
    {
      db: suite.db,
      ring,
      fiscal: { ...FISCAL_SLOT, certificate: { ...FISCAL_SLOT.certificate!, check } },
      nodeId: "node-1",
      environment: over.environment ?? "preproduction",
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
  const response = await mount(check, { environment: "production" }).request(path, request(body));
  expect([response.status, await response.json()]).toEqual([200, { reason: "valid" }]);
  expect(opened.mock.calls[0]![0]).toEqual({
    personId: expect.any(String),
    legalName: "Santet Deli Co SL",
    taxId: TAX_ID,
  });
  const about = { nodeId: "node-1", environment: "production" };
  expect(check.mock.calls[0]).toMatchObject([about, body, NOW]);
  expect(check.mock.calls[0]![0].clock()).toEqual(NOW);
  expect(await sessions()).toEqual(before);
});

const invalid = (field: string, reason: string) => ["venue.detail_invalid", { field, reason }];
const malformed = (field: string) => ["fiscal.certificate_request_invalid", { field }];

it.each<[string, number, unknown[], unknown?, (() => string | null)?]>([
  ["no session", 401, ["management_session.required"], asked, () => null],
  [
    "no permission",
    403,
    ["authorization.not_permitted", { permission: "system.manage" }],
    asked,
    () => venue.staffCookie,
  ],
  ["an old sign-in", 400, ["management_session.proof_required"]],
  ["a demo or spare box", 409, ["fiscal.certificate_not_used"]],
  ["a blank name", 400, invalid("legalName", "required"), { ...asked, legalName: " " }],
  [
    "a name too long",
    400,
    invalid("legalName", "fiscal_format"),
    { ...asked, legalName: "A".repeat(121) },
  ],
  ["no tax ID", 400, invalid("taxId", "required"), { ...asked, taxId: "" }],
  ["a wrong tax ID", 400, invalid("taxId", "invalid"), { ...asked, taxId: "B12345675" }],
  ["an empty body", 400, malformed("legalName"), null],
  ["a list", 400, malformed("body"), []],
  ["a name that is no text", 400, malformed("legalName"), { legalName: 7, taxId: TAX_ID }],
  ["a missing tax ID", 400, malformed("taxId"), { legalName: "A" }],
  [
    "over 200 000 bytes",
    413,
    ["fiscal.certificate_too_large"],
    { ...asked, pfxBase64: "A".repeat(200_001) },
  ],
])(
  "refuses %s before the file is opened",
  async (mode, status, [code, params = {}], body, cookie) => {
    if (mode === "an old sign-in") await fresh(false);
    const opened = vi.fn();
    const app = mount(seat(opened), { allowed: mode !== "a demo or spare box" });
    const response = await app.request(path, request(body, cookie?.()));
    expect(response.status).toBe(status);
    expect(await response.json()).toEqual({ error: { code, params } });
    expect(opened).not.toHaveBeenCalled();
  },
);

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

it("works from outside the venue, as Save does", () => {
  expect(outsideManagement("POST", path)).toBe(true);
  expect(outsideManagement("PUT", "/management-api/venue-details/tax-details")).toBe(true);
});

it("with the real module, asks the test service and logs no file, passphrase, name or tax ID", async () => {
  standInForAeat();
  const log = vi.fn();
  const app = mount(FISCAL_SLOT.certificate!.check!, { log });
  const check = async (body: object = asked) => {
    const response = await app.request(path, request(body));
    return { status: response.status, answer: await response.json() };
  };
  expect(await check()).toEqual({ status: 200, answer: { reason: "valid", nameBound: true } });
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

it("is absent where the fiscal module checks no certificate", async () => {
  expect((await mount(undefined).request(path, request())).status).toBe(404);
});
