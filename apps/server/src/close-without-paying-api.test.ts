import { sql } from "drizzle-orm";
import { Hono } from "hono";
import { beforeAll, describe, expect, it } from "vitest";
import { recordCustomerCorrection } from "@waitron/core";
import { readLiveSeriesIdTx, taxpayer } from "@waitron/db";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { loginWithPin } from "@waitron/identity";
import { manifestSets, migrationOptionsFor } from "@waitron/migrations";
import {
  saleId as brandSaleId,
  seriesId as brandSeriesId,
  thousandthsToDecimal,
} from "@waitron/shared";
import { BAR_SOL, fullInvoice } from "./testing/bill-invoice-fixture.js";
import { takeBillPayment } from "./testing/bill-payment-fixture.js";
import { deviceCookieForTest } from "./testing/enrol.js";
import { fixturePinHash } from "./testing/known-secret-hashes.js";
import {
  commandFor,
  counterOrder,
  inTx,
  seatWithNoAllergies,
  type PartyVenue,
} from "./testing/party-venue.js";
import { personHolding } from "./testing/session-holding.js";
import { saveSetMenuDraft } from "./testing/set-menu-bill-fixture.js";
import {
  addSpecDishesToFullMenu,
  compSpecLine,
  printSpecBill,
  sendSpecDishes,
  sendSpecDraft,
  setupSetMenuSpecVenue,
  specDeps,
  specRows,
  type SpecExtra,
  type SpecVenue,
} from "./testing/set-menu-spec-fixture.js";
import { sendAsTill } from "./testing/signed-in-till.js";
import { mountTillApi } from "./till-api.js";
import { SESSION_COOKIE } from "./till-session.js";
import { markServed } from "./working-order-serving.js";

type Bill = { partyId: string; tabId: string };
type Dish = { name: string; quantity?: string; extras?: SpecExtra[] };

let spec: SpecVenue;
let venue: PartyVenue;
let app: Hono;
let soupOffer: string;
let deviceCookie: string;
/** Holds both rights a close can need. */
let cookie: string;
useVenueDb({
  migrations: migrationOptionsFor(manifestSets(), null),
  resetPerTest: false,
  timeoutMs: 60_000,
  setup: async (db) => {
    spec = await setupSetMenuSpecVenue(db);
    venue = spec.venue;
  },
});

beforeAll(async () => {
  soupOffer = (await addSpecDishesToFullMenu(spec)).Soup;
  await inTx(venue, (tx) =>
    tx.update(taxpayer).set({ taxpayerDomicile: "Calle Fiscal 8, Madrid" }),
  );
  app = new Hono();
  mountTillApi(
    app,
    { ...specDeps(spec), cfg: venue.cfg, secureCookies: false, venueLocale: venue.cfg.locale },
    () => {},
  );
  deviceCookie = await deviceCookieForTest(venue.db, venue.cfg.origin.deviceId);
  cookie = await signedInHolding("sale.void", "sale.rectify");
});

async function signedInHolding(...permissions: string[]): Promise<string> {
  const personId = await personHolding(venue.db, permissions, { pinHash: fixturePinHash("5555") });
  const { token } = await inTx(venue, (tx) =>
    loginWithPin(tx, { deviceId: venue.cfg.origin.deviceId, personId, pin: "5555" }),
  );
  return `${SESSION_COOKIE}=${token}; ${deviceCookie}`;
}

const seated = async (): Promise<Bill> =>
  seatWithNoAllergies(venue, await venue.table(crypto.randomUUID()));

/** Sends full-menu dishes to the bill, fired unless told. */
async function sendDishes(bill: Bill, dishes: Dish[], release: "fire" | "hold" = "fire") {
  const draft = await saveSetMenuDraft(
    venue,
    bill,
    ...dishes.map(({ name, quantity = "1", extras }) => ({
      menuItemId: name === "Soup" ? soupOffer : venue.item(name),
      menuVersionId: spec.daily.versionId,
      quantity,
      ...(extras === undefined ? {} : { extras }),
    })),
  );
  await sendSpecDraft(spec, bill.partyId, draft.id, release);
}

const rowNamed = async (bill: Bill, name: string, nth = 0) =>
  (await specRows(spec, bill.tabId)).filter((row) => row.name === name)[nth]!;

async function serve(bill: Bill, name: string, nth = 0) {
  const { id, quantity } = await rowNamed(bill, name, nth);
  const command = await commandFor(venue, bill.partyId);
  await inTx(venue, (tx) =>
    markServed(
      tx,
      venue.cfg,
      bill.partyId,
      [{ lineId: id, quantity: thousandthsToDecimal(quantity) }],
      { ...command, submissionId: crypto.randomUUID() },
    ),
  );
}

/** A Daily menu, fired: its Soup not served, its Sirloin served; 14.00 + 5.00. */
async function sendDailySirloinServed(bill: Bill) {
  await sendSpecDishes(
    spec,
    bill,
    [
      { dish: "Soup", from: spec.daily },
      { dish: "Sirloin", from: spec.daily },
    ],
    "fire",
  );
  await serve(bill, "Sirloin");
}

const payCash = (bill: Bill, amount: string, ownReceipt = false) =>
  takeBillPayment(
    specDeps(spec),
    venue.cfg,
    bill.tabId,
    {
      submissionId: crypto.randomUUID(),
      kind: "contribution",
      amount,
      method: "cash",
      tendered: amount,
      applied: amount,
      tip: "0.00",
      ...(ownReceipt ? { ownReceipt } : {}),
    },
    venue.operator,
  );

const print = async (bill: Bill) =>
  brandSaleId((await printSpecBill(spec, bill.partyId, bill.tabId)).saleId!);

const ask = (billId: string, as = cookie) =>
  sendAsTill({ app, cookie: as }, "GET", `/api/bills/${billId}/close-without-paying`);

async function read(bill: Bill, as = cookie) {
  const { status, body } = await ask(bill.tabId, as);
  expect(status, JSON.stringify(body)).toBe(200);
  return body;
}

/** Every row of every table, by table. */
function everyRow() {
  const tables = venue.db.all<{ name: string }>(
    sql`select name from sqlite_master where type = 'table' and name not like 'sqlite_%'`,
  );
  return Object.fromEntries(
    tables.map(({ name }) => [name, venue.db.all(sql`select * from ${sql.identifier(name)}`)]),
  );
}

const group = (total: string, ...dishes: [string, string, "kept"?][]) => ({
  total,
  dishes: dishes.map(([name, amount, kept]) => ({
    lineId: expect.any(String),
    name,
    quantity: "1.000",
    amount,
    chargeKept: kept === "kept",
  })),
});

it("shows Served, Sent and Held and writes nothing", async () => {
  const bill = await seated();
  await sendDailySirloinServed(bill);
  await sendDishes(bill, [{ name: "Soup", quantity: "3", extras: [spec.bread] }]);
  await serve(bill, "Soup", 1);
  await sendDishes(bill, [{ name: "Burger" }], "hold");
  await payCash(bill, "5.00");
  await print(bill);

  const before = everyRow();
  const shown = await read(bill);
  expect(everyRow()).toEqual(before);
  expect(shown).toEqual({
    ending: "unpaid",
    receipt: { number: expect.stringMatching(/^A/), issuedAt: expect.any(String) },
    served: group("26.50", ["Daily menu", "19.00"], ["Sirloin", "0.00"], ["Soup", "7.50"]),
    sent: group("15.00", ["Soup", "0.00", "kept"], ["Soup", "7.50"], ["Soup", "7.50"]),
    held: group("12.00", ["Burger", "12.00"]),
    payments: [{ method: "cash", amount: "5.00" }],
    paid: "5.00",
    unpaid: "21.50",
    correctedReceiptPrints: true,
    needs: [],
    refusal: null,
    shown: expect.stringMatching(/^[0-9a-f]{64}$/),
  });
});

it("answers the cancel ending when nothing was served", async () => {
  const bill = await seated();
  await sendDishes(bill, [{ name: "Soup" }]);
  await sendDishes(bill, [{ name: "Burger" }], "hold");
  await print(bill);
  expect(await read(bill)).toMatchObject({
    ending: "cancel",
    served: group("0.00"),
    sent: group("6.00", ["Soup", "6.00"]),
    held: group("12.00", ["Burger", "12.00"]),
    unpaid: "0.00",
    refusal: null,
  });
});

describe("what was paid", () => {
  /** A Soup served (6.00) and a Burger (12.00) not, in the order given, then `pay`, then printed. */
  async function soupServed(names: string[], amount: string, ownReceipt: boolean) {
    const bill = await seated();
    await sendDishes(
      bill,
      names.map((name) => ({ name })),
    );
    await serve(bill, "Soup");
    await payCash(bill, amount, ownReceipt);
    await print(bill);
    return read(bill);
  }

  it.each([
    ["equal", "6.00", "0.00", false],
    ["over", "7.00", "-1.00", false],
    ["by a payment on account", "6.00", "0.00", true],
  ])("says the payments cover the served dishes: %s", async (_, amount, unpaid, ownReceipt) => {
    expect(await soupServed(["Soup", "Burger"], amount, ownReceipt)).toMatchObject({
      ending: "unpaid",
      served: group("6.00", ["Soup", "6.00"]),
      payments: [{ method: "cash", amount }],
      paid: amount,
      unpaid,
      correctedReceiptPrints: false,
      refusal: { code: "bill.served_dishes_paid" },
    });
  });

  it("refuses a payment on account only when the receipt's other dishes cannot carry it", async () => {
    const paid = { served: { total: "6.00" }, paid: "5.00", unpaid: "1.00" };
    expect(await soupServed(["Burger", "Soup"], "5.00", true)).toMatchObject({
      ...paid,
      correctedReceiptPrints: true,
      refusal: null,
    });
    expect(await soupServed(["Soup", "Burger"], "5.00", true)).toMatchObject({
      ...paid,
      correctedReceiptPrints: false,
      refusal: { code: "bill.advance_on_receipt" },
    });
  });

  it("refuses nothing when the served dishes are worth 0.00 and nothing was paid", async () => {
    const bill = await seated();
    await sendDishes(bill, [{ name: "Burger" }, { name: "Water" }]);
    await compSpecLine(spec, bill.tabId, (await rowNamed(bill, "Water")).id);
    await serve(bill, "Water");
    await print(bill);
    expect(await read(bill)).toMatchObject({
      ending: "unpaid",
      served: group("0.00", ["Water", "0.00"]),
      unpaid: "0.00",
      refusal: null,
    });
  });
});

it("refuses a bill with no table", async () => {
  const billId = await counterOrder(venue, "Burger");
  expect(await ask(billId)).toEqual({
    status: 409,
    body: { error: { code: "bill.not_at_table", params: { workingOrderId: billId } } },
  });
});

it("refuses a bill with no receipt", async () => {
  const bill = await seated();
  await sendDishes(bill, [{ name: "Burger" }]);
  expect(await ask(bill.tabId)).toEqual({
    status: 409,
    body: { error: { code: "bill.not_issued", params: { workingOrderId: bill.tabId } } },
  });
});

it("needs names only the rights this person lacks, and no sale.rectify when 0.00 comes off", async () => {
  const neither = await signedInHolding();
  const voids = await signedInHolding("sale.void");
  const rectifies = await signedInHolding("sale.rectify");
  const bill = await seated();
  await sendDishes(bill, [{ name: "Soup" }, { name: "Burger" }]);
  await serve(bill, "Soup");
  await print(bill);
  const needs = async (of: Bill, as: string) => (await read(of, as)).needs;
  expect(await needs(bill, neither)).toEqual(["sale.void", "sale.rectify"]);
  expect(await needs(bill, voids)).toEqual(["sale.rectify"]);
  expect(await needs(bill, rectifies)).toEqual(["sale.void"]);

  const kept = await seated();
  await sendDailySirloinServed(kept);
  await print(kept);
  expect(await read(kept, neither)).toMatchObject({
    sent: group("0.00", ["Soup", "0.00", "kept"]),
    needs: ["sale.void"],
    correctedReceiptPrints: false,
  });
});

it("shown stays the same until the bill or its invoice's customer changes", async () => {
  const bill = await seated();
  await sendDishes(bill, [{ name: "Soup" }, { name: "Burger" }, { name: "Flan" }]);
  await serve(bill, "Soup");
  await fullInvoice(venue, bill.tabId, BAR_SOL);
  const saleId = await print(bill);
  const first = (await read(bill)).shown;
  expect((await read(bill)).shown).toBe(first);

  await inTx(venue, async (tx) =>
    recordCustomerCorrection(tx, venue.backend, {
      origin: venue.cfg.origin,
      operationDescription: "Restaurante",
      nodeId: venue.cfg.nodeId,
      seriesId: brandSeriesId(await readLiveSeriesIdTx(tx, venue.cfg.nodeId, "full_corrective")),
      correctsSaleId: saleId,
      counterparty: {
        taxId: BAR_SOL.taxId,
        legalName: BAR_SOL.legalName,
        countryCode: BAR_SOL.countryCode,
      },
      recipientAddress: "6 Sea Road, 28013 Madrid, Madrid",
      authz: { sessionId: venue.operator.sessionId },
      clock: venue.clock,
    }),
  );
  const corrected = (await read(bill)).shown;
  expect(corrected).not.toBe(first);

  await serve(bill, "Flan");
  expect((await read(bill)).shown).not.toBe(corrected);
});
