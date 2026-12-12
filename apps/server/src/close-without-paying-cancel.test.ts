import { Hono } from "hono";
import { beforeAll, describe, expect, it } from "vitest";
import { departments, sales } from "@waitron/db";
import { seedDepartmentReceipt } from "@waitron/db/testing/seed.js";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { invoiceRecords } from "@waitron/fiscal-verifactu/test/invoice-records.js";
import { createPinThrottle, loginWithPin } from "@waitron/identity";
import { manifestSets, migrationOptionsFor } from "@waitron/migrations";
import { reopenBill } from "./bill-reopen.js";
import { BAR_SOL, fullInvoice } from "./testing/bill-invoice-fixture.js";
import {
  closeBillHelpers,
  setupCloseVenue,
  type CloseBill,
  type CloseVenue,
} from "./testing/close-without-paying-fixture.js";
import { deviceCookieForTest } from "./testing/enrol.js";
import { fixturePinHash } from "./testing/known-secret-hashes.js";
import { billRow, inTx, revisionOf, statusOf, type PartyVenue } from "./testing/party-venue.js";
import { closingEditsForTest } from "./testing/party-close-fixture.js";
import { personHolding } from "./testing/session-holding.js";
import { specDeps } from "./testing/set-menu-spec-fixture.js";
import { sendAsTill } from "./testing/signed-in-till.js";
import { mountTillApi } from "./till-api.js";
import { SESSION_COOKIE } from "./till-session.js";

let at: CloseVenue;
let venue: PartyVenue;
let app: Hono;
let deviceCookie: string;
/** Holds neither right a close can need. */
let cookie: string;

useVenueDb({
  migrations: migrationOptionsFor(manifestSets(), null),
  resetPerTest: false,
  timeoutMs: 60_000,
  setup: async (db) => {
    at = await setupCloseVenue(db);
    ({ venue } = at.spec);
  },
});

beforeAll(async () => {
  app = new Hono();
  mountTillApi(
    app,
    {
      ...specDeps(at.spec),
      cfg: venue.cfg,
      secureCookies: false,
      venueLocale: venue.cfg.locale,
      pinThrottle: createPinThrottle(),
      invoiceEmailAvailable: () => Promise.resolve(true),
    },
    () => {},
  );
  deviceCookie = await deviceCookieForTest(venue.db, venue.cfg.origin.deviceId);
  cookie = await signedInHolding();
});

async function signedInHolding(...permissions: string[]): Promise<string> {
  const personId = await personHolding(venue.db, permissions, { pinHash: fixturePinHash("5555") });
  const { token } = await inTx(venue, (tx) =>
    loginWithPin(tx, { deviceId: venue.cfg.origin.deviceId, personId, pin: "5555" }),
  );
  return `${SESSION_COOKIE}=${token}; ${deviceCookie}`;
}

const { payCash, print, seated, sendDishes, serve } = closeBillHelpers(() => at);

const pathOf = (bill: CloseBill) => `/api/bills/${bill.tabId}/close-without-paying`;

async function read(bill: CloseBill, as = cookie) {
  const { status, body } = await sendAsTill({ app, cookie: as }, "GET", pathOf(bill));
  expect(status, JSON.stringify(body)).toBe(200);
  return body;
}

/** A Soup (6.00) and a Burger (12.00) sent, neither served. */
async function nothingServed() {
  const bill = await seated();
  await sendDishes(bill, [{ name: "Soup" }, { name: "Burger" }]);
  return bill;
}

describe("the one right a cancel needs", () => {
  it("is sale.void with no receipt, and for a receipt it annuls", async () => {
    const bill = await nothingServed();
    expect(await read(bill)).toMatchObject({ ending: "cancel", needs: ["sale.void"] });
    await print(bill);
    expect(await read(bill)).toMatchObject({
      ending: "cancel",
      needs: ["sale.void"],
      correctedReceiptPrints: false,
    });
  });

  it("is sale.rectify for a receipt that held money, whose corrective prints nothing", async () => {
    const bill = await nothingServed();
    await payCash(bill, "5.00");
    await print(bill);
    const view = { ending: "cancel", correctedReceiptPrints: false, refusal: null };
    expect(await read(bill)).toMatchObject({ ...view, needs: ["sale.rectify"] });
    const rectifies = await signedInHolding("sale.rectify");
    expect(await read(bill, rectifies)).toMatchObject({ ...view, needs: [] });
  });
});

describe("a full invoice", () => {
  it("sent to the printer: its corrective prints, under sale.rectify", async () => {
    const bill = await nothingServed();
    await fullInvoice(venue, bill.tabId, BAR_SOL, { medium: "receipt" });
    await print(bill);
    expect(await read(bill)).toMatchObject({
      ending: "cancel",
      needs: ["sale.rectify"],
      correctedReceiptPrints: true,
      refusal: null,
    });
  });

  it("sent by email: its corrective does not print", async () => {
    await inTx(venue, async (tx) => {
      const contact = { operationDescription: "Restaurante", email: "dining@example.test" };
      for (const { id } of await tx.select().from(departments))
        await seedDepartmentReceipt(tx, id, contact);
    });
    const bill = await nothingServed();
    const recipient = "customer@example.test";
    await fullInvoice(venue, bill.tabId, BAR_SOL, { medium: "email", recipient });
    await print(bill);
    expect(await read(bill)).toMatchObject({
      needs: ["sale.rectify"],
      correctedReceiptPrints: false,
    });
  });
});

describe("a payment on account", () => {
  const refused = {
    ending: "cancel",
    paid: "5.00",
    correctedReceiptPrints: false,
    refusal: { code: "bill.payments_received" },
  };

  it("is refused before and after the receipt", async () => {
    const bill = await nothingServed();
    await payCash(bill, "5.00", true);
    expect(await read(bill)).toMatchObject(refused);
    await print(bill);
    expect(await read(bill)).toMatchObject(refused);
  });

  it("is refused on a full invoice, with no corrective to print", async () => {
    const bill = await nothingServed();
    await fullInvoice(venue, bill.tabId, BAR_SOL, { medium: "receipt" });
    await payCash(bill, "5.00", true);
    await print(bill);
    expect(await read(bill)).toMatchObject(refused);
  });
});

describe("a bill reopened and not closed again", () => {
  const filed = async () => ({
    sales: (await venue.db.select().from(sales)).length,
    records: (await venue.db.select().from(invoiceRecords)).length,
  });

  it.each([
    ["cancel", false],
    ["unpaid", true],
  ])("is refused, filing nothing: the %s ending", async (ending, served) => {
    const bill = await nothingServed();
    if (served) await serve(bill, "Soup");
    await print(bill);
    const window = await read(bill);
    expect(window.ending).toBe(ending);
    const { revision } = await billRow(venue, bill.tabId);
    await inTx(venue, (tx) =>
      reopenBill(tx, specDeps(at.spec), venue.cfg, bill.tabId, revision, {
        personId: venue.operator.personId,
        sessionId: crypto.randomUUID(),
      }),
    );

    const before = await filed();
    const refusal = {
      status: 409,
      body: { error: { code: "bill.reopened", params: { workingOrderId: bill.tabId } } },
    };
    expect(await sendAsTill({ app, cookie }, "GET", pathOf(bill))).toEqual(refusal);
    const request = {
      submissionId: crypto.randomUUID(),
      ending: "unpaid",
      shown: window.shown,
      expectedPartyRevision: await revisionOf(venue, bill.partyId),
      expectedEdits: await inTx(venue, (tx) => closingEditsForTest(tx, bill.partyId)),
    };
    const holder = await signedInHolding("sale.void", "sale.rectify");
    expect(await sendAsTill({ app, cookie: holder }, "POST", pathOf(bill), request)).toEqual(
      refusal,
    );
    expect(await filed()).toEqual(before);
    expect(await statusOf(venue, bill.tabId)).toBe("open");
  });
});
