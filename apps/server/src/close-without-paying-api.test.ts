import {
  createProduct,
  createUnit,
  setProductVariants,
  createMenu,
  addProductToMenu,
} from "@waitron/menu";
import { asc, eq, or, sql } from "drizzle-orm";
import { Hono } from "hono";
import { beforeAll, describe, expect, it, onTestFinished, vi } from "vitest";
import {
  computeAdjustmentReport,
  LEFT_WITHOUT_PAYING_REASON,
  type NewPendingDiscount,
} from "@waitron/adjustments";
import { recordCustomerCorrection } from "@waitron/core";
import {
  adjustments,
  correctivesOf,
  departments,
  devices,
  invoiceDeliveries,
  lineServiceCancellations,
  parties,
  printers,
  printJobs,
  readLiveSeriesIdTx,
  refunds,
  saleSettlements,
  sales,
  ticketItems,
  unpaidDepartures,
  workingOrderLines,
  workingOrders,
} from "@waitron/db";
import { seedDepartmentReceipt } from "@waitron/db/testing/seed.js";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import {
  filedInvoiceOf,
  filedRecipientsOf,
  invoiceRecords,
  type FiledInvoiceRecord,
} from "@waitron/fiscal-verifactu/test/invoice-records.js";
import { createPinThrottle, loginWithPin } from "@waitron/identity";
import { manifestSets, migrationOptionsFor } from "@waitron/migrations";
import { currentBusinessDay, resolveVenueClock } from "@waitron/reporting";
import {
  AppError,
  centsToDecimal,
  decimal,
  decimalToCents,
  seriesId as brandSeriesId,
} from "@waitron/shared";
import { readBillEditState } from "./bill-editing.js";
import { closeOfDayConfig, issueBillAtClose } from "./close-of-day.js";
import { cancellingIds, cancelsWhatItCorrects } from "./corrective-to-zero.js";
import { kitchenTicketWords } from "./i18n/kitchen-ticket.js";
import { ownFigures, printed, spanish } from "./testing/advance-bills.js";
import { discountRowsHeldOn, holdDiscount } from "./testing/bill-discounts.js";
import { COMP_BILL_REASON, reasonIdOf } from "./testing/cancel-line.js";
import { BAR_SOL, fullInvoice } from "./testing/bill-invoice-fixture.js";
import { seedPendingCardPayment } from "./testing/bill-payment-fixture.js";
import { markDelivered, setReceiptContact } from "./testing/full-invoice-give-back.js";
import { alertsOf } from "./testing/undelivered-alerts.js";
import {
  attachKitchenPrinter,
  closeBillHelpers,
  setupCloseVenue,
  type CloseBill,
  type CloseVenue,
} from "./testing/close-without-paying-fixture.js";
import { printedLines } from "./testing/decode-ticket.js";
import { saveDraftForTest } from "./testing/draft-command-fixture.js";
import { deviceCookieForTest } from "./testing/enrol.js";
import { fixturePinHash } from "./testing/known-secret-hashes.js";
import {
  inTx,
  pay,
  placeByHand,
  revisionOf,
  split,
  statusOf,
  type PartyVenue,
} from "./testing/party-venue.js";
import { closingEditsForTest } from "./testing/party-close-fixture.js";
import { personHolding } from "./testing/session-holding.js";
import { saveSetMenuDraft } from "./testing/set-menu-bill-fixture.js";
import {
  cancelSpecLineKeepingCharge,
  compSpecLine,
  lunchBill,
  makeSpecRowOfTwo,
  sendSpecDishes,
  sendSpecDraft,
  specDeps,
  specGrouping,
  specRows,
  specSaleLines,
  type SpecVenue,
} from "./testing/set-menu-spec-fixture.js";
import { refuseSalePrints, takeTheTillsPrinter } from "./testing/receipt-printing-till.js";
import { sendAsTill } from "./testing/signed-in-till.js";
import { setStationPrinting } from "./testing/station-printing.js";
import { testTradingAdmission } from "./testing/trading-admission.js";
import { mountTillApi } from "./till-api.js";
import { SESSION_COOKIE } from "./till-session.js";
import { readTransactionReceipt } from "./transaction-receipt.js";
import { serveSent } from "./testing/serve-line.js";

let at: CloseVenue;
let spec: SpecVenue;
let venue: PartyVenue;
let app: Hono;
let deviceCookie: string;
/** Holds both rights a close can need. */
let cookie: string;
const pinThrottle = createPinThrottle();
const admission = testTradingAdmission();
let kitchenPrinter: string;
useVenueDb({
  migrations: migrationOptionsFor(manifestSets(), null),
  resetPerTest: false,
  timeoutMs: 60_000,
  setup: async (db) => {
    at = await setupCloseVenue(db);
    ({ spec } = at);
    ({ venue } = spec);
  },
});

beforeAll(async () => {
  kitchenPrinter = await attachKitchenPrinter(venue);
  app = new Hono();
  mountTillApi(
    app,
    {
      ...specDeps(spec),
      admission,
      cfg: venue.cfg,
      secureCookies: false,
      venueLocale: venue.cfg.locale,
      pinThrottle,
      invoiceEmailAvailable: () => Promise.resolve(true),
    },
    () => {},
  );
  deviceCookie = await deviceCookieForTest(venue.db, venue.cfg.origin.deviceId);
  cookie = await signedInHolding("sale.void", "sale.rectify");
});

const theTill = () => ({ db: venue.db, deviceId: venue.cfg.origin.deviceId });

const tillPrinter = async () =>
  (await venue.db.select().from(devices).where(eq(devices.id, theTill().deviceId)))[0]!
    .receiptPrinterId!;

const holding = (...permissions: string[]) =>
  personHolding(venue.db, permissions, { pinHash: fixturePinHash("5555") });

const signedInHolding = async (...permissions: string[]) => signedIn(await holding(...permissions));

async function signedIn(personId: string): Promise<string> {
  const { token } = await inTx(venue, (tx) =>
    loginWithPin(tx, { deviceId: venue.cfg.origin.deviceId, personId, pin: "5555" }),
  );
  return `${SESSION_COOKIE}=${token}; ${deviceCookie}`;
}

const {
  bookRows,
  draftStates,
  everyRow,
  leaveUnsent,
  payCash,
  print,
  rowNamed,
  seated,
  sendDishes,
  serve,
} = closeBillHelpers(() => at);

/** A Daily menu, fired: a Soup and a Sirloin, one of them served; 14.00 + 5.00 for the Sirloin. */
async function sendDaily(bill: CloseBill, served: "Soup" | "Sirloin") {
  await sendSpecDishes(
    spec,
    bill,
    [
      { dish: "Soup", from: spec.daily },
      { dish: "Sirloin", from: spec.daily },
    ],
    "fire",
  );
  await serve(bill, served);
}

const ask = (billId: string, as = cookie) =>
  sendAsTill({ app, cookie: as }, "GET", `/api/bills/${billId}/close-without-paying`);

const NOTHING_OUTSTANDING = {
  status: 409,
  body: { error: { code: "bill.nothing_outstanding" } },
};

async function read(bill: CloseBill, as = cookie) {
  const { status, body } = await ask(bill.tabId, as);
  expect(status, JSON.stringify(body)).toBe(200);
  return body;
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
  await sendDaily(bill, "Sirloin");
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
    receipt: {
      number: expect.stringMatching(/^A/),
      issuedAt: expect.any(String),
      printedAt: null,
    },
    served: group("26.50", ["Daily menu", "19.00"], ["Sirloin", "0.00"], ["Soup", "7.50"]),
    sent: {
      ...group("15.00", ["Soup", "0.00", "kept"], ["Soup", "7.50"], ["Soup", "7.50"]),
      cancelSlip: true,
    },
    held: { ...group("12.00", ["Burger", "12.00"]), cancelSlip: false },
    payments: [{ method: "cash", amount: "5.00" }],
    paid: "5.00",
    tips: "0.00",
    unpaid: "21.50",
    correctedReceiptPrints: true,
    needs: [],
    refusal: null,
    shown: expect.stringMatching(/^[0-9a-f]{64}$/),
  });
});

it("answers the cancel ending when nothing was served, money paid or not", async () => {
  const neither = await signedInHolding();
  const bill = await seated();
  await sendDishes(bill, [{ name: "Soup" }]);
  await sendDishes(bill, [{ name: "Burger" }], "hold");
  await print(bill);
  const filesNothing = {
    ending: "cancel",
    served: group("0.00"),
    correctedReceiptPrints: false,
    needs: ["sale.void"],
    refusal: null,
  };
  const cancel = {
    ...filesNothing,
    sent: group("6.00", ["Soup", "6.00"]),
    held: group("12.00", ["Burger", "12.00"]),
  };
  expect(await read(bill, neither)).toMatchObject({ ...cancel, paid: "0.00", unpaid: "0.00" });
  await payCash(bill, "5.00");
  expect(await read(bill, neither)).toMatchObject({
    ...cancel,
    correctedReceiptPrints: true,
    needs: ["sale.rectify"],
    paid: "5.00",
    unpaid: "-5.00",
  });

  const spread = await seated("takeaway");
  await sendDishes(spread, [{ name: "Burger" }, { name: "Red wine bottle" }]);
  await compSpecLine(spec, spread.tabId, (await rowNamed(spread, "Red wine bottle")).id);
  await print(spread);
  expect(await read(spread, neither)).toMatchObject(filesNothing);
});

describe("whether the receipt printed", () => {
  async function soupServed() {
    const bill = await seated();
    await sendDishes(bill, [{ name: "Soup" }]);
    await serve(bill, "Soup");
    return bill;
  }

  it("gives the time its original receipt printed, and none before", async () => {
    const bill = await soupServed();
    const saleId = await print(bill);
    const { issuedAt } = (await read(bill)).receipt as { issuedAt: string };
    expect((await read(bill)).receipt).toMatchObject({ issuedAt, printedAt: null });
    const deliveredAt = new Date(Date.parse(issuedAt) + 40 * 60_000).toISOString();
    await inTx(venue, (tx) =>
      tx.update(printJobs).set({ status: "done", deliveredAt }).where(eq(printJobs.saleId, saleId)),
    );
    expect((await read(bill)).receipt).toMatchObject({ issuedAt, printedAt: deliveredAt });
  });

  it("is not read for a bill the close of day issued and left unpaid", async () => {
    const bill = await soupServed();
    const venueClock = await inTx(venue, (tx) => resolveVenueClock(tx, venue.cfg.nodeId));
    expect(
      await inTx(venue, (tx) =>
        issueBillAtClose(tx, specDeps(spec), closeOfDayConfig(venue.cfg), bill.tabId, {
          dayStartedAt: new Date(Date.now() + 1000),
          venueClock,
        }),
      ),
    ).toMatchObject({ kind: "issued" });
    expect(await ask(bill.tabId, cookie)).toMatchObject(NOTHING_OUTSTANDING);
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

describe("the read's guards", () => {
  const set = (bill: CloseBill, values: Partial<typeof workingOrders.$inferInsert>) =>
    inTx(venue, (tx) =>
      tx.update(workingOrders).set(values).where(eq(workingOrders.id, bill.tabId)),
    );

  it.each<[string, (bill: CloseBill) => unknown]>([
    [
      "venue.time_zone_not_ready",
      () => {
        admission.requireRestart();
        onTestFinished(() => admission.admit());
      },
    ],
    [
      "clock.unconfirmed",
      () => {
        const check = vi
          .spyOn(venue.backend, "refuseUntilRecordable")
          .mockRejectedValue(new AppError("clock.unconfirmed", {}));
        onTestFinished(() => check.mockRestore());
      },
    ],
    ["bill.nothing_outstanding", (bill) => payCash(bill, "18.00")],
    [
      "party.not_open",
      ({ partyId }) =>
        inTx(venue, (tx) =>
          tx
            .update(parties)
            .set({ state: "closed", closedAt: new Date().toISOString() })
            .where(eq(parties.id, partyId)),
        ),
    ],
    ["copied_bill.unanswered", (bill) => set(bill, { beforeRestore: true })],
    ["draft.taken_over", (bill) => set(bill, { editorId: venue.operator.personId })],
    ["order.payment_in_flight", (bill) => seedPendingCardPayment(venue.db, bill.tabId)],
  ])("%s", async (code, arrange) => {
    const bill = await seated();
    await sendDishes(bill, [{ name: "Soup" }, { name: "Burger" }]);
    await serve(bill, "Soup");
    await print(bill);
    await read(bill);
    await arrange(bill);
    expect((await ask(bill.tabId)).body).toMatchObject({ error: { code } });
  });
});

const hold = (row: Partial<NewPendingDiscount>) =>
  inTx(venue, async (tx) =>
    holdDiscount(
      tx,
      {
        reasonId: { complaint: await reasonIdOf(tx, COMP_BILL_REASON) },
        staffId: venue.operator.personId,
      },
      row,
    ),
  );
const amountOff = (amount: number) =>
  ({ action: "discount_amount", percentBp: null, amount }) as const;

it.each([false, true])(
  "shows the saved measure without changing confirmation (receipt %s)",
  async (receipt) => {
    const bill = await seated();
    await sendDishes(bill, [{ name: "Soup" }, { name: "Water" }]);
    await serve(bill, "Soup");
    await sendDishes(bill, [{ name: "Burger" }], "hold");
    const measure = (word: string, hardwareUnit: "kg" | null = null) =>
      inTx(venue, (tx) =>
        tx
          .update(workingOrderLines)
          .set({
            unitName: { en: word },
            hardwareUnit,
            soldInEach: false,
            countAsPortions: false,
          })
          .where(eq(workingOrderLines.workingOrderId, bill.tabId)),
      );
    await measure("kg");
    if (receipt) await print(bill);
    const first = await read(bill);
    const groupWithUnit = { dishes: [{ unitName: { en: "kg" } }] };
    expect(first).toMatchObject({
      served: groupWithUnit,
      sent: groupWithUnit,
      held: groupWithUnit,
    });
    if (receipt) return;
    await measure("kilo");
    expect(await read(bill)).toMatchObject({
      shown: first.shown,
      held: { dishes: [{ unitName: { en: "kilo" } }] },
    });
    await measure("kilo", "kg");
    const coded = { dishes: [{ unitName: { en: "kilo" }, hardwareUnit: "kg" }] };
    expect(await read(bill)).toMatchObject({
      shown: first.shown,
      served: coded,
      sent: coded,
      held: coded,
    });
  },
);

describe("a bill with no receipt yet", () => {
  it("shows Served, Sent and Held and writes nothing", async () => {
    const bill = await seated();
    await sendDishes(bill, [{ name: "Soup", quantity: "3", extras: [spec.bread] }]);
    await serve(bill, "Soup");
    await sendDishes(bill, [{ name: "Burger" }], "hold");
    await payCash(bill, "5.00");

    const neither = await signedInHolding();
    const before = everyRow();
    const shown = await read(bill, neither);
    expect(everyRow()).toEqual(before);
    expect(shown).toEqual({
      ending: "unpaid",
      receipt: null,
      served: group("7.50", ["Soup", "7.50"]),
      sent: { ...group("15.00", ["Soup", "7.50"], ["Soup", "7.50"]), cancelSlip: true },
      held: { ...group("12.00", ["Burger", "12.00"]), cancelSlip: false },
      payments: [{ method: "cash", amount: "5.00" }],
      paid: "5.00",
      tips: "0.00",
      unpaid: "2.50",
      correctedReceiptPrints: false,
      needs: ["sale.void"],
      refusal: null,
      shown: expect.stringMatching(/^[0-9a-f]{64}$/),
    });
  });

  it("answers the cancel ending when nothing was served", async () => {
    const bill = await seated();
    await sendDishes(bill, [{ name: "Soup" }]);
    await sendDishes(bill, [{ name: "Burger" }], "hold");
    await hold({ workingOrderId: bill.tabId, ...amountOff(1000) });
    await payCash(bill, "5.00");
    expect(await read(bill)).toMatchObject({
      ending: "cancel",
      served: group("0.00"),
      sent: group("6.00", ["Soup", "6.00"]),
      held: group("12.00", ["Burger", "12.00"]),
      unpaid: "-5.00",
      refusal: null,
    });
  });

  /** A Soup served (6.00) and a Burger (12.00) not. */
  async function soupServed() {
    const bill = await seated();
    await sendDishes(bill, [{ name: "Soup" }, { name: "Burger" }]);
    await serve(bill, "Soup");
    return bill;
  }

  it.each([
    ["equal", "6.00", "0.00", false],
    ["a payment on account bigger than them", "10.00", "-4.00", true],
  ])("says the payments cover the served dishes: %s", async (_, amount, unpaid, ownReceipt) => {
    const bill = await soupServed();
    await payCash(bill, amount, ownReceipt);
    expect(await read(bill)).toMatchObject({
      ending: "unpaid",
      served: group("6.00", ["Soup", "6.00"]),
      payments: [{ method: "cash", amount }],
      paid: amount,
      unpaid,
      refusal: { code: "bill.served_dishes_paid" },
    });
  });

  it("totals the served dishes as their receipt will, not line by line", async () => {
    const bill = await seated();
    await sendDishes(bill, [{ name: "Soup", quantity: "2", extras: [spec.bread] }]);
    await serve(bill, "Soup", 0);
    await serve(bill, "Soup", 1);
    // 0.835 at 1.50 is 1.25 on each line; the receipt's one row of 1.670 is 2.51.
    for (const nth of [0, 1])
      await venue.db
        .update(workingOrderLines)
        .set({ quantity: 835, lineTotal: 125 })
        .where(eq(workingOrderLines.id, (await rowNamed(bill, "Bread", nth)).id));
    expect(await read(bill)).toMatchObject({ served: { total: "14.51" }, unpaid: "14.51" });
  });

  it("takes a percentage off what is left of the bill", async () => {
    const bill = await soupServed();
    await hold({ workingOrderId: bill.tabId, percentBp: 1000 });
    expect(await read(bill)).toMatchObject({
      served: group("5.40", ["Soup", "5.40"]),
      sent: group("12.00", ["Burger", "12.00"]),
      unpaid: "5.40",
      refusal: null,
    });
  });

  it("refuses an amount off the bill that no longer fits, naming it, something paid or not", async () => {
    const bill = await soupServed();
    const held = await hold({ workingOrderId: bill.tabId, ...amountOff(1000) });
    const refused = {
      status: 409,
      body: {
        error: {
          code: "adjustment.no_longer_applies",
          params: {
            workingOrderId: bill.tabId,
            discounts: [{ discountId: held, why: "cut_down", amount: "10.00" }],
          },
        },
      },
    };
    expect(await ask(bill.tabId)).toMatchObject(refused);
    await payCash(bill, "5.00");
    expect(await ask(bill.tabId)).toMatchObject(refused);
  });

  it("reading twice gives the same shown, until the invoice's customer changes", async () => {
    /** With the Hake, the Soup is in a Daily menu; once it is off, in a Special with the Sea bass. */
    const special = async () => {
      const bill = await seated();
      await sendSpecDishes(
        spec,
        bill,
        [
          { dish: "Soup", from: spec.daily },
          { dish: "Hake", from: spec.daily },
          { dish: "Sea bass", from: spec.special },
        ],
        "fire",
      );
      await serve(bill, "Soup");
      await serve(bill, "Sea bass");
      return bill;
    };
    const bill = await special();
    const first = await read(bill);
    const { dishes } = first.served as { dishes: object[] };
    expect(dishes).toMatchObject([
      { lineId: null, name: "Special menu", amount: "20.00" },
      { lineId: (await rowNamed(bill, "Soup")).id, amount: "0.00" },
      { lineId: (await rowNamed(bill, "Sea bass")).id, amount: "0.00" },
    ]);
    expect(first).toMatchObject({ sent: group("13.00", ["Hake", "13.00"]), unpaid: "20.00" });
    expect(await read(bill)).toEqual(first);
    // Another bill's lines have other ids.
    expect((await read(await special())).shown).toBe(first.shown);

    await fullInvoice(venue, bill.tabId, BAR_SOL);
    expect((await read(bill)).shown).not.toBe(first.shown);
  });

  it("refuses a placed bill with only some dishes served, not one handed over", async () => {
    const bill = await soupServed();
    await placeByHand(venue, bill.tabId);
    expect(await ask(bill.tabId)).toEqual({
      status: 409,
      body: { error: { code: "working_order.not_open", params: { workingOrderId: bill.tabId } } },
    });
    await venue.db
      .update(workingOrders)
      .set({ collectedAt: new Date().toISOString() })
      .where(eq(workingOrders.id, bill.tabId));
    expect(await read(bill)).toMatchObject({
      receipt: null,
      served: group("18.00", ["Soup", "6.00"], ["Burger", "12.00"]),
      sent: { ...group("0.00"), cancelSlip: false },
      unpaid: "18.00",
      refusal: null,
    });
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
  const needs = async (of: CloseBill, as: string) => (await read(of, as)).needs;
  expect(await needs(bill, neither)).toEqual(["sale.void", "sale.rectify"]);
  expect(await needs(bill, voids)).toEqual(["sale.rectify"]);
  expect(await needs(bill, rectifies)).toEqual(["sale.void"]);

  const kept = await seated();
  await sendDaily(kept, "Sirloin");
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

describe("closing it", () => {
  type Send = {
    as?: string;
    shown?: string;
    override?: { personId: string; pin: string };
    [field: string]: unknown;
  };

  /** The request a till sends after reading the window. */
  async function requestFor(bill: CloseBill, { as = cookie, shown, ...more }: Send = {}) {
    return {
      submissionId: crypto.randomUUID(),
      ending: "unpaid",
      shown: shown ?? (await read(bill, as)).shown,
      expectedPartyRevision: await revisionOf(venue, bill.partyId),
      expectedEdits: await inTx(venue, (tx) => closingEditsForTest(tx, bill.partyId)),
      ...more,
    };
  }

  const post = (bill: CloseBill, body: object, as = cookie) =>
    sendAsTill({ app, cookie: as }, "POST", `/api/bills/${bill.tabId}/close-without-paying`, body);

  /** The sale of every record filed, oldest first. */
  const filedSaleIds = async () =>
    (
      await venue.db
        .select()
        .from(invoiceRecords)
        .orderBy(sql`${invoiceRecords}.rowid`)
    ).map((record) => record.saleId!);

  /** Every clock the venue reads, its fiscal one included, reads `Date`: this fixes them all at
   * `time` of November 2026 (Europe/Madrid, UTC+1) until the test ends. */
  function clockAt(time: string) {
    vi.setSystemTime(new Date(`2026-11-${time}:00.000+01:00`));
    onTestFinished(() => {
      vi.useRealTimers();
    });
  }

  /** The record's sale date and issue date. */
  const datesOf = ({ operationDate, issuedOn }: FiledInvoiceRecord) => ({
    operationDate,
    issuedOn,
  });

  /** Closes the bill, checking that a receipt prints exactly when the bill had none or the window
   * says so; answers what was filed and printed for it. */
  async function closed(bill: CloseBill, options: Send = {}) {
    const request = await requestFor(bill, options);
    const { receipt, correctedReceiptPrints } = await read(bill, options.as);
    const before = { records: (await filedSaleIds()).length, jobs: (await jobs()).length };
    const { status, body } = await post(bill, request, options.as);
    expect(status, JSON.stringify(body)).toBe(200);
    const printed = (await jobs()).slice(before.jobs);
    const receipts = printed.filter((job) => job.printerId !== kitchenPrinter);
    expect(receipts.length > 0).toBe(receipt === null || correctedReceiptPrints);
    return {
      request,
      body,
      // `filedInvoiceOf` throws on a cancellation record.
      filed: (await filedSaleIds())
        .slice(before.records)
        .map((saleId) => ({ saleId, ...filedInvoiceOf(venue.db, saleId) })),
      slips: printed
        .filter((job) => job.printerId === kitchenPrinter)
        .map((job) => printedLines(job.payload).join("\n")),
      receipts,
    };
  }

  const receiptNumber = async (bill: CloseBill) =>
    ((await read(bill)).receipt as { number: string }).number;

  const jobs = () =>
    venue.db
      .select()
      .from(printJobs)
      .orderBy(sql`${printJobs}.rowid`);

  const departureOf = (bill: CloseBill) =>
    venue.db.select().from(unpaidDepartures).where(eq(unpaidDepartures.workingOrderId, bill.tabId));

  const cancellationsOf = (bill: CloseBill) =>
    venue.db
      .select({
        name: adjustments.lineName,
        quantity: adjustments.quantity,
        reduction: adjustments.reduction,
        after: adjustments.afterAmount,
        nominal: adjustments.nominalValue,
        stage: adjustments.stage,
        chargeKept: adjustments.chargeKept,
        approvedBy: adjustments.approvedBy,
        started: adjustments.preparationStarted,
        reasonId: adjustments.reasonId,
        action: adjustments.action,
      })
      .from(adjustments)
      .where(eq(adjustments.workingOrderId, bill.tabId))
      .orderBy(sql`${adjustments}.rowid`);

  const stoppedOn = (bill: CloseBill) =>
    venue.db
      .select({
        name: workingOrderLines.name,
        quantity: lineServiceCancellations.quantity,
        started: lineServiceCancellations.wasStarted,
      })
      .from(lineServiceCancellations)
      .innerJoin(workingOrderLines, eq(workingOrderLines.id, lineServiceCancellations.lineId))
      .where(eq(workingOrderLines.workingOrderId, bill.tabId))
      .orderBy(asc(workingOrderLines.lineNo));

  const stopped = (name: string, started = false) => ({ name, quantity: 1000, started });

  const setWork = async (
    bill: CloseBill,
    name: string,
    values: Partial<typeof ticketItems.$inferInsert>,
  ) => {
    const { id } = await rowNamed(bill, name);
    await venue.db.update(ticketItems).set(values).where(eq(ticketItems.workingOrderLineId, id));
  };

  const partyState = async (bill: CloseBill) =>
    (await venue.db.select().from(parties).where(eq(parties.id, bill.partyId)))[0]!.state;

  const cancellation = (name: string, reduction: number, more: object = {}) => ({
    name,
    quantity: 1000,
    reduction,
    after: 0,
    nominal: reduction,
    stage: "fired",
    chargeKept: false,
    approvedBy: null,
    started: false,
    reasonId: LEFT_WITHOUT_PAYING_REASON.id,
    action: "cancel",
    ...more,
  });

  async function refuses(bill: CloseBill, body: object, refusal: object, as = cookie) {
    const before = bookRows();
    const answer = await post(bill, body, as);
    expect(bookRows()).toEqual(before);
    expect({ status: answer.status, ...(answer.body.error as object) }).toMatchObject(refusal);
  }

  const reopen = (bill: CloseBill, as: string, body: object) =>
    sendAsTill(
      { app, cookie: as },
      "POST",
      `/api/working-orders/${bill.tabId}/split-after-print`,
      body,
    );

  /** Another bill at the bill's table, a Soup on hold, so the table stays open once the bill closes. */
  async function besideAnother(bill: CloseBill) {
    const { status, body } = await sendAsTill(
      { app, cookie },
      "POST",
      `/api/parties/${bill.partyId}/bills`,
      { expectedPartyRevision: await revisionOf(venue, bill.partyId) },
    );
    expect(status, JSON.stringify(body)).toBe(200);
    const other = { partyId: bill.partyId, tabId: body.billId as string };
    await sendDishes(other, [{ name: "Soup" }], "hold");
  }

  /** Splits the bill at its own table, with its unserved dishes stopped or else not asked about;
   * answers the new bill, its rows, the records filed and the answer. */
  async function reopened(bill: CloseBill, stopUnserved = false) {
    const before = (await filedSaleIds()).length;
    const { status, body } = await reopen(
      bill,
      await signedInHolding("payment.take"),
      stopUnserved ? { stopUnserved } : {},
    );
    expect(status, JSON.stringify(body)).toBe(200);
    const tabId = body.billId as string;
    const [order] = await venue.db
      .select({ partyId: workingOrders.partyId })
      .from(workingOrders)
      .where(eq(workingOrders.id, tabId));
    const rows = await specRows(spec, tabId);
    return {
      answer: body,
      bill: { tabId, partyId: order!.partyId! },
      rows: rows.map((row) => [row.name, row.quantity, row.lineTotal, row.servedQuantity]),
      total: rows.reduce((sum, row) => sum + row.lineTotal, 0),
      credit: (await filedSaleIds())
        .slice(before)
        .map((saleId) => ({ saleId, ...filedInvoiceOf(venue.db, saleId) })),
    };
  }

  const balanceOf = async ({ tabId }: CloseBill) =>
    (await sendAsTill({ app, cookie }, "GET", `/api/working-orders/${tabId}/payments`)).body;

  const finish = async ({ partyId }: CloseBill) =>
    sendAsTill({ app, cookie }, "POST", `/api/parties/${partyId}/finish`, {
      expectedPartyRevision: await revisionOf(venue, partyId),
      expectedEdits: await inTx(venue, (tx) => closingEditsForTest(tx, partyId)),
    });

  /** Prints the reopened bill and pays it; answers the one receipt filed. */
  async function paid(bill: CloseBill, total: number) {
    const before = (await filedSaleIds()).length;
    const saleId = await print(bill);
    await payCash(bill, centsToDecimal(total));
    expect(await statusOf(venue, bill.tabId)).toBe("settled");
    expect((await filedSaleIds()).slice(before)).toEqual([saleId]);
    return { saleId, ...filedInvoiceOf(venue.db, saleId) };
  }

  /** A fired Soup, served, and a fired Burger not; printed. */
  async function soupServed(names = ["Soup", "Burger"]) {
    const bill = await seated();
    await sendDishes(
      bill,
      names.map((name) => ({ name })),
    );
    await serve(bill, "Soup");
    return bill;
  }

  it("nothing comes off: files nothing", async () => {
    const bill = await soupServed(["Soup"]);
    const saleId = await print(bill);
    const { body, filed, receipts, slips } = await closed(bill);
    expect(filed).toEqual([]);
    expect([receipts, slips]).toEqual([[], []]);
    expect(body).toEqual({
      state: "closed",
      departures: [
        {
          id: expect.any(String),
          workingOrderId: bill.tabId,
          saleId,
          invoiceNumber: expect.stringMatching(/^A/),
          amount: "6.00",
        },
      ],
    });
    expect(await departureOf(bill)).toMatchObject([
      { saleId, amount: 600, reason: LEFT_WITHOUT_PAYING_REASON.names.es },
    ]);
    expect(await cancellationsOf(bill)).toEqual([]);
    expect(await partyState(bill)).toBe("closed");
  });

  it("only kept dishes come off: files nothing, cancel slips sent", async () => {
    const bill = await seated();
    await sendDaily(bill, "Soup");
    await print(bill);
    const { filed, slips, receipts } = await closed(bill);
    expect(filed).toEqual([]);
    expect(receipts).toEqual([]);
    expect(slips).toEqual([expect.stringContaining("Sirloin")]);
    expect(slips[0]).toContain(kitchenTicketWords("es").void);
    expect(await cancellationsOf(bill)).toEqual([
      cancellation("Sirloin", 0, { chargeKept: true, after: 500, nominal: 500 }),
    ]);
    expect(await stoppedOn(bill)).toEqual([stopped("Sirloin")]);
    expect(await departureOf(bill)).toMatchObject([{ amount: 1900 }]);
  });

  it("dishes made on the till or sent nowhere stop, with no cancel slip", async () => {
    const bill = await soupServed(["Soup", "Burger", "Water"]);
    const unrouted = (await rowNamed(bill, "Water")).id;
    await venue.db.delete(ticketItems).where(eq(ticketItems.workingOrderLineId, unrouted));
    await setWork(bill, "Soup", { madeHere: true });
    await setWork(bill, "Burger", { madeHere: true, state: "preparing" });
    await print(bill);
    expect((await read(bill)).sent).toEqual({
      ...group("14.00", ["Burger", "12.00"], ["Water", "2.00"]),
      cancelSlip: false,
    });
    expect((await closed(bill)).slips).toEqual([]);
    expect(await stoppedOn(bill)).toEqual([stopped("Burger", true), stopped("Water")]);
  });

  it("dishes come off: one R5 by substitution, printed once", async () => {
    const bill = await soupServed();
    await setWork(bill, "Burger", { state: "preparing" });
    await sendDishes(bill, [{ name: "Soup", extras: [spec.bread] }], "hold");
    await payCash(bill, "2.00");
    const original = await print(bill);
    const corrects = [{ number: await receiptNumber(bill) }];
    const { filed, slips, receipts } = await closed(bill);
    expect(filed).toMatchObject([
      {
        kind: "R5",
        correctionKind: "S",
        total: "6.00",
        // The receipt's own 2.33 less 1.77 for what came off.
        vatTotal: "0.56",
        rectifiedAmount: { base: "23.17", vat: "2.33" },
        corrects,
      },
    ]);
    const [corrective] = await venue.db.select().from(sales).where(eq(sales.id, filed[0]!.saleId));
    expect(corrective).toMatchObject({ correctsSaleId: original, total: -1950 });
    expect(receipts).toMatchObject([{ saleId: corrective!.id, receiptCopy: false }]);
    // The held Soup was never on paper.
    expect(slips).toEqual([expect.stringContaining("BURG")]);
    expect(await cancellationsOf(bill)).toEqual([
      cancellation("Burger", 1200, { started: true }),
      cancellation("Soup", 750, { stage: "held" }),
    ]);
    expect(await stoppedOn(bill)).toEqual([stopped("Burger", true), stopped("Soup")]);
    expect(await departureOf(bill)).toMatchObject([{ saleId: original, amount: 400 }]);
    expect(await partyState(bill)).toBe("closed");
  });

  it("an original dish not served comes off a bill reopened for another dish", async () => {
    const bill = await soupServed();
    const original = await print(bill);
    const send = async (path: string, body: object) => {
      const [order] = await venue.db
        .select({ revision: workingOrders.revision })
        .from(workingOrders)
        .where(eq(workingOrders.id, bill.tabId));
      const answer = await sendAsTill(
        { app, cookie: await signedInHolding("bill.reopen", "payment.take") },
        "POST",
        `/api/working-orders/${bill.tabId}/${path}`,
        { ...body, expectedRevision: order!.revision },
      );
      expect(answer.status, JSON.stringify(answer.body)).toBe(200);
    };
    await send("reopen", {});
    await sendDishes(bill, [{ name: "Water" }]);
    await serve(bill, "Water");
    await send("close-reopened", { how: "print" });

    const { filed } = await closed(bill);

    expect(filed).toMatchObject([
      { kind: "R5", correctionKind: "S", total: "8.00", vatTotal: "0.73" },
    ]);
    const [corrective] = await venue.db.select().from(sales).where(eq(sales.id, filed[0]!.saleId));
    expect(corrective).toMatchObject({
      correctsSaleId: original,
      total: -1200,
      vatBreakdown: [{ rate: "10.00", base: "-10.91", tax: "-1.09" }],
    });
    const [burger] = (await specSaleLines(spec, bill.tabId)).filter((row) => row.name === "Burger");
    expect(await specSaleLines(spec, bill.tabId, corrective!.id)).toMatchObject([
      { name: "Burger", lineGross: -1200, correctsLineId: burger!.id },
    ]);
    expect(await departureOf(bill)).toMatchObject([{ saleId: original, amount: 800 }]);
  });

  it("a set menu with nothing served comes off whole, its price on its first dish", async () => {
    const bill = await seated();
    await sendDishes(bill, [{ name: "Burger" }]);
    await serve(bill, "Burger");
    await sendSpecDishes(
      spec,
      bill,
      [
        { dish: "Soup", from: spec.daily },
        { dish: "Hake", from: spec.daily },
      ],
      "fire",
    );
    await print(bill);
    const { filed } = await closed(bill);
    expect(filed).toMatchObject([{ kind: "R5", correctionKind: "S", total: "12.00" }]);
    expect(await cancellationsOf(bill)).toEqual([
      cancellation("Soup", 1400),
      cancellation("Hake", 0),
    ]);
  });

  it("full invoice: one R1 by substitution", async () => {
    const bill = await soupServed();
    await fullInvoice(venue, bill.tabId, BAR_SOL, { medium: "receipt" });
    const original = await print(bill);
    const corrects = [{ number: await receiptNumber(bill) }];
    const { filed, receipts } = await closed(bill);
    expect(filed).toMatchObject([
      {
        kind: "R1",
        correctionKind: "S",
        total: "6.00",
        vatTotal: "0.55",
        rectifiedAmount: { base: "16.36", vat: "1.64" },
        corrects,
      },
    ]);
    const [corrective] = await venue.db.select().from(sales).where(eq(sales.id, filed[0]!.saleId));
    expect(corrective).toMatchObject({
      correctsSaleId: original,
      counterpartyTaxId: BAR_SOL.taxId,
    });
    expect(receipts).toMatchObject([{ saleId: corrective!.id }]);
    expect(await departureOf(bill)).toMatchObject([{ amount: 600 }]);
  });

  /** The window says no corrected receipt prints though one is filed, and none prints. */
  async function filesUnprinted(bill: CloseBill) {
    expect(await read(bill, await signedInHolding())).toMatchObject({
      correctedReceiptPrints: false,
      needs: ["sale.void", "sale.rectify"],
    });
    const { filed, receipts } = await closed(bill);
    expect(filed).toHaveLength(1);
    expect(receipts).toEqual([]);
  }

  it("a full invoice sent by email: its corrective does not print", async () => {
    await inTx(venue, async (tx) => {
      const contact = { operationDescription: "Restaurante", email: "dining@example.test" };
      for (const { id } of await tx.select().from(departments))
        await seedDepartmentReceipt(tx, id, contact);
    });
    const bill = await soupServed();
    const recipient = "customer@example.test";
    await fullInvoice(venue, bill.tabId, BAR_SOL, { medium: "email", recipient });
    await print(bill);
    await filesUnprinted(bill);
  });

  it("a till with no receipt printer: the corrective does not print", async () => {
    const bill = await soupServed();
    await print(bill);
    await takeTheTillsPrinter(theTill());
    await filesUnprinted(bill);
  });

  describe("a corrected receipt that cannot print", () => {
    const causes: Record<string, () => Promise<void> | void> = {
      "with no receipt printer": () => takeTheTillsPrinter(theTill()),
      "whose print the box cannot write": () => refuseSalePrints(venue),
      "whose receipt printer is switched off": async () => {
        const printer = eq(printers.id, await tillPrinter());
        await venue.db.update(printers).set({ active: false }).where(printer);
        onTestFinished(async () => {
          await venue.db.update(printers).set({ active: true }).where(printer);
        });
      },
    };

    it.each(
      Object.keys(causes).flatMap((cause) =>
        ["guest@example.test", null].map((recipient) => [cause, recipient] as const),
      ),
    )(
      "on a till %s, its receipt emailed to %s: emailed there once, or listed once with no address",
      async (cause, recipient) => {
        await inTx(venue, (tx) => setReceiptContact(tx, "dining@example.test"));
        onTestFinished(() => inTx(venue, (tx) => setReceiptContact(tx)));
        const bill = await soupServed();
        const receiptId = await print(bill);
        venue.db.run(sql`update print_jobs set status = 'done' where sale_id = ${receiptId}`);
        if (recipient !== null)
          await markDelivered({ db: venue.db, adminId: venue.operator.personId }, receiptId, {
            medium: "email",
            recipient,
          });
        await causes[cause]!();
        const request = await requestFor(bill);
        const filedBefore = (await filedSaleIds()).length;

        const answer = await post(bill, request);
        expect(answer.status, JSON.stringify(answer.body)).toBe(200);
        expect((answer.body as { receiptPrint?: unknown }).receiptPrint).toEqual(
          recipient === null ? { status: "not_queued", thisDevice: true } : undefined,
        );
        const [corrective, ...more] = (await filedSaleIds()).slice(filedBefore);
        expect(more).toEqual([]);
        const rows = bookRows();
        expect(await post(bill, request)).toEqual(answer);
        expect(bookRows()).toEqual(rows);

        expect((await jobs()).filter((job) => job.saleId === corrective)).toEqual([]);
        expect(
          await venue.db
            .select()
            .from(invoiceDeliveries)
            .where(eq(invoiceDeliveries.saleId, corrective!)),
        ).toMatchObject([
          recipient === null
            ? { recipient, medium: "receipt", status: "failed" }
            : { recipient, medium: "email" },
        ]);
        expect(await alertsOf(venue, corrective!)).toEqual(recipient === null ? ["failed"] : []);
      },
    );

    it("says nothing of a corrected receipt that was queued to print", async () => {
      const bill = await soupServed();
      await print(bill);
      const answer = await post(bill, await requestFor(bill));
      expect(answer.status, JSON.stringify(answer.body)).toBe(200);
      expect(answer.body).not.toHaveProperty("receiptPrint");
    });
  });

  it("files nothing unless the same approver holds sale.rectify", async () => {
    const waiter = await signedInHolding();
    const voider = await signedInHolding("sale.void");
    const approver = async (...permissions: string[]) => ({
      personId: await personHolding(venue.db, permissions, { pinHash: fixturePinHash("5555") }),
      pin: "5555",
    });
    const both = await approver("sale.void", "sale.rectify");
    const bill = await soupServed();
    await print(bill);

    const lacking = (permission: string) => ({
      status: 403,
      code: "authorization.not_permitted",
      params: { permission },
    });
    const ask = (as: string, override?: object) =>
      requestFor(bill, { as, ...(override && { override }) } as Send);
    await refuses(bill, await ask(waiter), lacking("sale.void"), waiter);
    for (const [held, missing] of [
      ["sale.void", "sale.rectify"],
      ["sale.rectify", "sale.void"],
    ] as const)
      await refuses(bill, await ask(waiter, await approver(held)), lacking(missing), waiter);
    const stale = { shown: "stale" };
    const rectifies = await ask(waiter, await approver("sale.rectify"));
    await refuses(bill, { ...rectifies, ...stale }, lacking("sale.void"), waiter);

    const failures = vi.spyOn(pinThrottle, "recordFailure");
    onTestFinished(() => failures.mockRestore());
    for (const [as, more] of [
      [waiter, {}],
      [waiter, stale],
      [voider, {}],
    ] as const) {
      failures.mockClear();
      await refuses(
        bill,
        { ...(await ask(as, { ...both, pin: "0000" })), ...more },
        { status: 401, code: "pin.invalid" },
        as,
      );
      expect(failures).toHaveBeenCalledTimes(1);
    }

    const { filed } = await closed(bill, { as: waiter, override: both });
    expect(filed).toMatchObject([{ kind: "R5", total: "6.00" }]);
    expect(await departureOf(bill)).toMatchObject([{ authorizedBy: both.personId }]);
    expect(await cancellationsOf(bill)).toEqual([
      cancellation("Burger", 1200, { approvedBy: both.personId }),
    ]);

    const rectifier = await approver("sale.rectify");
    const second = await soupServed();
    await print(second);
    await closed(second, { as: voider, override: rectifier });
    expect(await departureOf(second)).toMatchObject([{ authorizedBy: rectifier.personId }]);

    const voids = await approver("sale.void");
    const third = await soupServed();
    await print(third);
    await closed(third, { as: await signedInHolding("sale.rectify"), override: voids });
    expect(await departureOf(third)).toMatchObject([{ authorizedBy: voids.personId }]);

    const kept = await seated();
    await sendDaily(kept, "Sirloin");
    await print(kept);
    const { filed: none } = await closed(kept, {
      as: waiter,
      override: await approver("sale.void"),
    });
    expect(none).toEqual([]);
  });

  /** The read says the dishes cannot come off the receipt, and the close writes nothing. */
  async function notReducible(bill: CloseBill, figures: object) {
    const code = "bill.receipt_not_reducible";
    expect(await read(bill)).toMatchObject({
      ...figures,
      correctedReceiptPrints: false,
      refusal: { code },
    });
    await refuses(bill, await requestFor(bill), {
      status: 409,
      code,
      params: { workingOrderId: bill.tabId },
    });
  }

  it("an advance that fits files, one that does not is refused", async () => {
    const fits = await soupServed(["Burger", "Soup"]);
    await payCash(fits, "5.00", true);
    await print(fits);
    const { filed } = await closed(fits);
    expect(filed).toMatchObject([{ kind: "R5", correctionKind: "S", total: "1.00" }]);
    expect(await departureOf(fits)).toMatchObject([{ amount: 100 }]);

    const not = await soupServed(["Soup", "Burger"]);
    await payCash(not, "5.00", true);
    await print(not);
    await notReducible(not, { served: { total: "6.00" }, paid: "5.00", unpaid: "1.00" });
  });

  it("a takeaway receipt at two VAT rates files when nothing on it was given free", async () => {
    const bill = await seated("takeaway");
    await sendDishes(bill, [{ name: "Burger" }, { name: "Red wine bottle" }]);
    await serve(bill, "Burger");
    await print(bill);
    const { filed } = await closed(bill);
    expect(filed).toMatchObject([
      { kind: "R5", correctionKind: "S", total: "12.00", vatTotal: "1.09" },
    ]);
  });

  describe("a takeaway receipt whose amounts are spread across VAT rates", () => {
    const filedGross = async (bill: CloseBill) =>
      (await specSaleLines(spec, bill.tabId)).map(({ lineGross }) => lineGross);

    /** Two Lunch menus sharing the bill's lines, the one with a Lemonade served. */
    async function twoLunches() {
      const { menuId, versionId, items } = at.lunch;
      const bill = await seated("takeaway");
      await sendDishes(bill, [
        { name: "Soup", quantity: "2" },
        { name: "Hake", quantity: "2" },
      ]);
      const draft = await saveSetMenuDraft(venue, bill, {
        menuItemId: items.Lemonade,
        menuVersionId: versionId,
        setMenuId: menuId,
        quantity: "1",
      });
      await sendSpecDraft(spec, bill.partyId, draft.id, "fire");
      await serve(bill, "Lemonade");
      await print(bill);
      return bill;
    }

    it("is refused: two set menus sharing its lines, one served", async () => {
      const bill = await twoLunches();
      expect(await filedGross(bill)).toEqual([329, 879, 0, 1400, 192]);
      await notReducible(bill, { served: { total: "14.00" }, sent: { total: "14.00" } });
    });

    it("is refused: a divided set menu given back whole", async () => {
      const bill = await lunchBill(spec, at.lunch);
      await sendDishes(bill, [{ name: "Burger" }]);
      await serve(bill, "Burger");
      await print(bill);
      await notReducible(bill, { served: { total: "12.00" }, sent: { total: "14.00" } });
    });

    /** Burgers, one served, and a bottle of wine given free, not served. */
    async function freeWine(burgers: string) {
      const bill = await seated("takeaway");
      await sendDishes(bill, [{ name: "Burger", quantity: burgers }, { name: "Red wine bottle" }]);
      await compSpecLine(spec, bill.tabId, (await rowNamed(bill, "Red wine bottle")).id);
      await serve(bill, "Burger");
      await print(bill);
      return bill;
    }

    it("is refused: two burgers and a free dish, one burger served", async () => {
      const bill = await freeWine("2");
      expect(await filedGross(bill)).toEqual([1067, 1333]);
      await notReducible(bill, { served: { total: "12.00" }, sent: { total: "12.00" } });
    });

    it("is refused: an extra given free", async () => {
      const bill = await seated("takeaway");
      await sendDishes(bill, [{ name: "Soup", extras: [spec.bread] }, { name: "Red wine bottle" }]);
      await compSpecLine(spec, bill.tabId, (await rowNamed(bill, "Bread")).id);
      await serve(bill, "Red wine bottle");
      await print(bill);
      expect(await filedGross(bill)).not.toContain(3000);
      await notReducible(bill, { served: { total: "30.00" }, sent: { total: "6.00" } });
    });

    it("closes, filing nothing, when only the free dish comes off", async () => {
      const bill = await freeWine("1");
      expect((await filedGross(bill))[1]).toBeGreaterThan(0);
      const { filed, slips } = await closed(bill);
      expect(filed).toEqual([]);
      expect(slips).toEqual([expect.stringContaining("RED BTL")]);
      expect(await departureOf(bill)).toMatchObject([{ amount: 1200 }]);
    });

    it.each([
      ["two set menus, one served", twoLunches, "28.00", 350],
      ["two burgers and a free dish, one burger served", () => freeWine("2"), "24.00", 1200],
    ])("reopened with its dishes stopped, then closes: %s", async (_, printed, first, served) => {
      const bill = await printed();
      const number = await receiptNumber(bill);

      const again = await reopened(bill, true);
      expect(again.credit).toMatchObject([
        { kind: "R5", correctionKind: "I", total: `-${first}`, corrects: [{ number }] },
      ]);
      expect(again.total).toBe(served);
      const total = centsToDecimal(served);
      expect(await read(again.bill)).toMatchObject({
        served: { total },
        sent: { total: "0.00", dishes: [] },
        held: { total: "0.00", dishes: [] },
        refusal: null,
      });
      const { filed, slips } = await closed(again.bill);
      expect(filed).toMatchObject([{ kind: "F2", total }]);
      expect(slips).toEqual([]);
      expect(await departureOf(again.bill)).toMatchObject([{ amount: served }]);
    });
  });

  describe("Reopen bill stopping the unserved dishes of a part-paid bill this close refuses", () => {
    /** Soup served (6.00), Burger not (12.00), paid and printed; this close refuses it. */
    async function refusedPartPaid(amount: string, onAccount: boolean, code: string) {
      const bill = await soupServed();
      await payCash(bill, amount, onAccount);
      await print(bill);
      expect(await read(bill)).toMatchObject({ paid: amount, refusal: { code } });
      return bill;
    }

    const giveBack = async (bill: CloseBill, amount: string) => {
      const [payment] = (await balanceOf(bill)).payments as { id: string }[];
      return sendAsTill(
        { app, cookie: await signedInHolding("payment.take") },
        "POST",
        `/api/working-orders/${bill.tabId}/payments/${payment!.id}/refunds`,
        {
          submissionId: crypto.randomUUID(),
          appliedAmount: amount,
          tipAmount: "0.00",
          reason: "Paid more than the bill",
          overpaid: true,
          drawer: "none",
        },
      );
    };

    it("5.00 paid on account: credits the receipt, and the soup's takes the 5.00 off", async () => {
      const bill = await refusedPartPaid("5.00", true, "bill.receipt_not_reducible");
      const number = await receiptNumber(bill);

      const again = await reopened(bill, true);
      expect(again.rows).toEqual([["Soup", 1000, 600, 1000]]);
      expect(again.credit).toMatchObject([
        { kind: "R5", correctionKind: "I", total: "-13.00", corrects: [{ number }] },
      ]);
      expect((await balanceOf(bill)).payments).toEqual([]);
      expect(await balanceOf(again.bill)).toMatchObject({
        status: "open",
        total: "6.00",
        received: "5.00",
        outstanding: "1.00",
        overpaid: "0.00",
      });
      expect(await giveBack(again.bill, "1.00")).toMatchObject({
        status: 409,
        body: { error: { code: "bill.refund_of_advance" } },
      });
      expect(await paid(again.bill, 100)).toMatchObject({ kind: "F2", total: "1.00" });
    });

    it("6.00 paid, exactly the soup: files its receipt too, and the table can be finished", async () => {
      const bill = await refusedPartPaid("6.00", false, "bill.served_dishes_paid");
      const number = await receiptNumber(bill);
      const { payments } = await balanceOf(bill);

      const again = await reopened(bill, true);
      expect(again.rows).toEqual([["Soup", 1000, 600, 1000]]);
      expect(again.credit).toMatchObject([
        { kind: "R5", correctionKind: "I", total: "-18.00", corrects: [{ number }] },
        { kind: "F2", total: "6.00", vatTotal: "0.55" },
      ]);
      expect(again.answer.invoice).toMatchObject({
        invoiceNumber: expect.any(String),
        total: "6.00",
      });
      expect(await balanceOf(again.bill)).toMatchObject({
        status: "settled",
        total: "6.00",
        received: "6.00",
        payments: [{ id: (payments as { id: string }[])[0]!.id }],
      });
      expect(await finish(bill)).toEqual({ status: 200, body: { state: "closed" } });
    });

    it("left unpaid, its table still open, then reopened: files the receipt", async () => {
      const bill = await seated();
      await sendDishes(bill, [{ name: "Soup" }]);
      await serve(bill, "Soup");
      await sendDishes(bill, [{ name: "Burger" }], "hold");
      await payCash(bill, "6.00");
      await print(bill);
      await besideAnother(bill);
      const left = await sendAsTill(
        { app, cookie: await signedInHolding("sale.void") },
        "POST",
        `/api/parties/${bill.partyId}/unpaid-departure`,
        {
          billId: bill.tabId,
          expectedPartyRevision: await revisionOf(venue, bill.partyId),
          expectedEdits: await inTx(venue, (tx) => closingEditsForTest(tx, bill.partyId)),
          reason: "Left",
        },
      );
      expect(left.status, JSON.stringify(left.body)).toBe(200);

      const again = await reopened(bill, true);
      expect(again.rows).toEqual([["Soup", 1000, 600, 1000]]);
      expect(again.credit).toMatchObject([
        { kind: "R5", total: "-18.00" },
        { kind: "F2", total: "6.00" },
      ]);
      expect(again.bill.partyId).toBe(bill.partyId);
      expect(again.answer.invoice).toMatchObject({ total: "6.00" });
      expect(await statusOf(venue, again.bill.tabId)).toBe("settled");
    });

    it("a discount whose set menu is gone: files the receipt at what was paid, without asking", async () => {
      const bill = await seated();
      await sendDaily(bill, "Soup");
      const menu = await rowNamed(bill, "Daily menu");
      await hold({
        workingOrderId: bill.tabId,
        setMenuLineId: menu.id,
        setMenuId: menu.setMenuId,
        setMenuName: menu.name,
        percentBp: 1000,
      });
      await payCash(bill, "6.00");
      await print(bill);

      const again = await reopened(bill, true);
      expect(again.rows).toEqual([["Soup", 1000, 600, 1000]]);
      expect(again.credit).toMatchObject([
        { kind: "R5", total: "-17.10" },
        { kind: "F2", total: "6.00" },
      ]);
    });

    it("a discount whose set menu is gone and 10.00 paid: the soup at its full price, 4.00 overpaid, no receipt yet", async () => {
      const bill = await seated();
      await sendDaily(bill, "Soup");
      const menu = await rowNamed(bill, "Daily menu");
      await hold({
        workingOrderId: bill.tabId,
        setMenuLineId: menu.id,
        setMenuId: menu.setMenuId,
        setMenuName: menu.name,
        percentBp: 1000,
      });
      await payCash(bill, "10.00");
      expect(filedInvoiceOf(venue.db, await print(bill))).toMatchObject({ total: "17.10" });

      const again = await reopened(bill, true);
      expect(again.rows).toEqual([["Soup", 1000, 600, 1000]]);
      expect(again.credit).toMatchObject([{ kind: "R5", total: "-17.10" }]);
      expect(again.credit).toHaveLength(1);
      expect(again.answer).not.toHaveProperty("invoice");
      expect(await balanceOf(again.bill)).toMatchObject({
        status: "open",
        total: "6.00",
        received: "10.00",
        overpaid: "4.00",
      });
    });

    // Each step at "day hour" of November, the bill opened at the first; the meal ends at the
    // earliest of its printing, its last payment and the end of its business day.
    it.each<[string, [string, "pay" | "print" | "reopen"][], object]>([
      [
        "paid on the 9th, printed and reopened on the 10th: the day it was paid",
        [
          ["09T13:00", "pay"],
          ["10T13:00", "print"],
          ["10T14:00", "reopen"],
        ],
        { operationDate: "09-11-2026", issuedOn: "10-11-2026" },
      ],
      [
        "paid on the 9th, printed on the 10th, reopened on the 11th: the day it was paid",
        [
          ["09T13:00", "pay"],
          ["10T13:00", "print"],
          ["11T13:00", "reopen"],
        ],
        { operationDate: "09-11-2026", issuedOn: "11-11-2026" },
      ],
      [
        "printed on the 9th, paid on the 10th, reopened on the 11th: the day it was printed",
        [
          ["09T13:00", "print"],
          ["10T13:00", "pay"],
          ["11T13:00", "reopen"],
        ],
        { operationDate: "09-11-2026", issuedOn: "11-11-2026" },
      ],
      [
        "printed on the 11th, its business day of the 9th long over, paid and reopened then: the day that business day ended",
        [
          ["11T13:00", "print"],
          ["11T14:00", "pay"],
          ["11T15:00", "reopen"],
        ],
        { operationDate: "10-11-2026", issuedOn: "11-11-2026" },
      ],
      [
        "paid, printed and reopened on the 9th: no sale date",
        [
          ["09T13:00", "pay"],
          ["09T14:00", "print"],
          ["09T15:00", "reopen"],
        ],
        { operationDate: undefined, issuedOn: "09-11-2026" },
      ],
    ])("6.00 paid, opened on the 9th at 12:00, %s", async (_, steps, dates) => {
      clockAt("09T12:00");
      const bill = await soupServed();
      let again: Awaited<ReturnType<typeof reopened>> | undefined;
      for (const [time, step] of steps) {
        clockAt(time);
        if (step === "pay") await payCash(bill, "6.00");
        else if (step === "print") await print(bill);
        else again = await reopened(bill, true);
      }

      const receipt = again!.credit[1]!;
      expect(receipt).toMatchObject({ kind: "F2", total: "6.00" });
      expect(datesOf(receipt)).toEqual(dates);
    });

    it("10.00 paid on account, more than the soup: refused, writing nothing", async () => {
      const bill = await refusedPartPaid("10.00", true, "bill.served_dishes_paid");
      const as = await signedInHolding("payment.take");
      const before = bookRows();
      const answer = await reopen(bill, as, { stopUnserved: true });
      expect(bookRows()).toEqual(before);
      expect(answer).toMatchObject({
        status: 409,
        body: {
          error: { code: "bill.below_advances", params: { advances: "10.00", excess: "4.00" } },
        },
      });
    });

    it("10.00 off the bill and 6.00 paid: refused, naming the discount, writing nothing; the 6.00 is not overpaid, so giving it back as overpaid is refused", async () => {
      const bill = await soupServed();
      await hold({ workingOrderId: bill.tabId, ...amountOff(1000) });
      await payCash(bill, "6.00");
      expect(filedInvoiceOf(venue.db, await print(bill))).toMatchObject({ total: "8.00" });
      const as = await signedInHolding("payment.take");
      const before = bookRows();

      const answer = await reopen(bill, as, { stopUnserved: true });

      expect(bookRows()).toEqual(before);
      expect(answer).toMatchObject({
        status: 409,
        body: {
          error: {
            code: "adjustment.no_longer_applies",
            params: {
              discounts: [{ why: "cut_down", on: { kind: "bill" }, amount: "10.00" }],
            },
          },
        },
      });
      const filed = await filedSaleIds();
      const refundsBefore = await venue.db.$count(refunds);
      expect(await giveBack(bill, "6.00")).toEqual({
        status: 409,
        body: {
          error: {
            code: "bill.overpaid_changed",
            params: { workingOrderId: bill.tabId, overpaid: "0.00" },
          },
        },
      });
      expect(await balanceOf(bill)).toMatchObject({
        status: "placed",
        total: "8.00",
        received: "6.00",
        outstanding: "2.00",
        overpaid: "0.00",
      });
      expect(await venue.db.$count(refunds)).toBe(refundsBefore);
      expect(await filedSaleIds()).toEqual(filed);
    });
  });

  describe("Reopen bill on a bill its payments cover exactly", () => {
    it("stopping nothing, a reopened bill 1 cent lower and paid exactly that: files its receipt and settles", async () => {
      const bill = await seated();
      await sendDishes(bill, [{ name: "Water" }]);
      await venue.db
        .update(workingOrderLines)
        .set({ quantity: 3000, unitPriceGross: 367, lineTotal: 1101, countAsPortions: false })
        .where(eq(workingOrderLines.workingOrderId, bill.tabId));
      await setWork(bill, "Water", { quantity: 3000 });
      await serve(bill, "Water");
      await hold({ lineId: (await rowNamed(bill, "Water")).id, percentBp: 130 });
      const printedSale = await print(bill);
      expect(filedInvoiceOf(venue.db, printedSale)).toMatchObject({ total: "10.87" });
      await payCash(bill, "10.86");

      const again = await reopened(bill);
      expect(again.answer.invoice).toMatchObject({ total: "10.86" });
      expect(await balanceOf(again.bill)).toMatchObject({
        status: "settled",
        total: "10.86",
        received: "10.86",
      });
      expect(again.credit).toMatchObject([
        { kind: "R5", total: "-10.87" },
        { kind: "F2", total: "10.86" },
      ]);
      expect(await finish(again.bill)).toEqual({ status: 200, body: { state: "closed" } });
    });
  });

  /** A Water given free, served, and a Burger not. */
  async function freeWaterServed() {
    const bill = await seated();
    await sendDishes(bill, [{ name: "Burger" }, { name: "Water" }]);
    await compSpecLine(spec, bill.tabId, (await rowNamed(bill, "Water")).id);
    await serve(bill, "Water");
    return bill;
  }

  it("served dishes worth 0.00, nothing paid: by differences, never an annulment, then settled", async () => {
    const bill = await freeWaterServed();
    const original = await print(bill);
    const corrects = [{ number: await receiptNumber(bill) }];
    const { body, filed } = await closed(bill);
    expect(filed).toMatchObject([
      { kind: "R5", correctionKind: "I", total: "-12.00", vatTotal: "-1.09", corrects },
    ]);
    expect(body).toEqual({ state: "closed", departures: [] });
    expect(await departureOf(bill)).toEqual([]);
    expect(await statusOf(venue, bill.tabId)).toBe("settled");
    expect(
      await venue.db.select().from(saleSettlements).where(eq(saleSettlements.saleId, original)),
    ).toHaveLength(1);
  });

  it("the same is refused when something was paid", async () => {
    const bill = await freeWaterServed();
    await payCash(bill, "5.00");
    await print(bill);
    await refuses(bill, await requestFor(bill), { status: 409, code: "bill.served_dishes_paid" });
  });

  it("a second send files nothing", async () => {
    const bill = await soupServed();
    await print(bill);
    const { request, body } = await closed(bill);
    const before = bookRows();
    expect(await post(bill, request)).toEqual({ status: 200, body });
    expect(bookRows()).toEqual(before);
  });

  it("a held dish on printed paper gets its correction", async () => {
    await inTx(venue, (tx) => setStationPrinting(tx, { printHeldWork: true }));
    onTestFinished(() => inTx(venue, (tx) => setStationPrinting(tx, { printHeldWork: false })));
    const bill = await soupServed(["Soup"]);
    await sendDishes(bill, [{ name: "Burger" }], "hold");
    const paper = printedLines((await jobs()).at(-1)!.payload).join("\n");
    expect(paper).toContain(kitchenTicketWords("es").hold);
    expect(paper).toContain("BURG");
    await print(bill);
    expect(await read(bill)).toMatchObject({
      sent: { cancelSlip: false },
      held: { dishes: [{ name: "Burger" }], cancelSlip: true },
    });
    const { slips } = await closed(bill);
    expect(slips).toHaveLength(1);
    expect(slips[0]).toContain(kitchenTicketWords("es").holdCancelled);
    expect(slips[0]).toContain("BURG");
    expect(await stoppedOn(bill)).toEqual([stopped("Burger")]);
  });

  it("refuses when the bill or its party changed since it was read", async () => {
    const bill = await soupServed();
    await print(bill);
    const shown = (await read(bill)).shown as string;
    await serve(bill, "Burger");
    const changed = { status: 409, code: "bill.changed", params: { workingOrderId: bill.tabId } };
    await refuses(bill, await requestFor(bill, { shown, expectedPartyRevision: 0 }), changed);
    await refuses(bill, await requestFor(bill, { expectedPartyRevision: 0 }), {
      status: 409,
      code: "party.out_of_date",
    });
  });

  it("closes when its receipt finished printing after it was read", async () => {
    const bill = await soupServed(["Soup"]);
    const saleId = await print(bill);
    const shown = (await read(bill)).shown as string;
    await inTx(venue, (tx) =>
      tx
        .update(printJobs)
        .set({ status: "done", deliveredAt: new Date().toISOString() })
        .where(eq(printJobs.saleId, saleId)),
    );
    expect((await read(bill)).receipt).toMatchObject({ printedAt: expect.any(String) });
    await closed(bill, { shown });
    expect(await partyState(bill)).toBe("closed");
  });

  it("takes the unpaid ending only on a bill with a dish served, and no ending it does not know", async () => {
    const bill = await seated();
    await sendDishes(bill, [{ name: "Burger" }]);
    await print(bill);
    await refuses(bill, await requestFor(bill), { status: 409, code: "bill.changed" });
    await refuses(bill, await requestFor(bill, { ending: "paid" }), {
      status: 400,
      code: "management.request_invalid",
      params: { field: "ending" },
    });
  });

  it("writes nothing while the venue's time zone is not ready", async () => {
    const bill = await soupServed(["Soup"]);
    await print(bill);
    const body = await requestFor(bill);
    admission.requireRestart();
    onTestFinished(() => admission.admit());
    await refuses(bill, body, { code: "venue.time_zone_not_ready" });
  });

  it("files nothing on a damaged chain", async () => {
    const bill = await soupServed();
    const saleId = await print(bill);
    const damaged = vi.spyOn(venue.backend, "checkIntegrity").mockResolvedValue({
      ok: false,
      checked: 1,
      issues: [{ code: "predecessor-hash-mismatch", params: {} }],
    } as Awaited<ReturnType<PartyVenue["backend"]["checkIntegrity"]>>);
    onTestFinished(() => damaged.mockRestore());
    await refuses(bill, await requestFor(bill), {
      status: 409,
      code: "invoice_correction.chain_unsound",
      params: { saleId },
    });
  });

  it("keeps nothing, the corrective included, when stopping the kitchen fails", async () => {
    const bill = await soupServed();
    await print(bill);
    const request = await requestFor(bill);
    venue.db.run(sql`create trigger refuse_stop before insert on line_service_cancellations
      begin select raise(abort, 'stop refused'); end`);
    onTestFinished(() => void venue.db.run(sql`drop trigger refuse_stop`));
    const filing = vi.spyOn(venue.backend, "recordCorrection");
    onTestFinished(() => filing.mockRestore());
    await refuses(bill, request, { status: 500 });
    expect(filing).toHaveBeenCalledTimes(1);
  });

  describe("Reopen bill afterwards", () => {
    /** {@link closed}, its table still open with another bill. */
    async function closedBesideAnother(bill: CloseBill) {
      await besideAnother(bill);
      return closed(bill);
    }

    /** Each line of the sale: VAT rate, base, total with VAT and payment-on-account role. */
    const linesOf = async (bill: CloseBill, saleId: string) =>
      (await specSaleLines(spec, bill.tabId, saleId)).map((line) => [
        line.vatRate,
        line.lineTotal,
        line.lineGross,
        line.advanceRole,
      ]);

    /** The base and VAT left at each rate, in cents, of the receipt and every correction of it. */
    async function leftOf(receipt: string) {
      const left: Record<string, [number, number]> = {};
      const versions = await venue.db
        .select()
        .from(sales)
        .where(or(eq(sales.id, receipt), correctivesOf(sql`${sales}`, sql`${receipt}`)));
      for (const { rate, base, tax } of versions.flatMap((sale) => sale.vatBreakdown)) {
        const sum = (left[rate] ??= [0, 0]);
        sum[0] += decimalToCents(decimal(base));
        sum[1] += decimalToCents(decimal(tax));
      }
      return left;
    }

    it("charges only the served dishes", async () => {
      const bill = await soupServed(["Soup", "Burger", "Water"]);
      await makeSpecRowOfTwo(spec, (await rowNamed(bill, "Water")).id, 400);
      await serve(bill, "Water", 0, "1.000");
      await setWork(bill, "Burger", { state: "preparing" });
      await sendDishes(bill, [{ name: "Soup", extras: [spec.bread] }], "hold");
      await print(bill);
      const { filed } = await closedBesideAnother(bill);

      const again = await reopened(bill);
      expect(again.answer).not.toHaveProperty("invoice");
      expect(again.rows).toEqual([
        ["Soup", 1000, 600, 1000],
        ["Water", 1000, 200, 1000],
      ]);
      expect(await stoppedOn(again.bill)).toEqual([]);
      // What the close's corrective left, which is now the receipt's latest version.
      expect(filed).toMatchObject([{ total: "8.00", vatTotal: "0.74" }]);
      expect(again.credit).toMatchObject([
        {
          kind: "R5",
          correctionKind: "I",
          total: "-8.00",
          vatTotal: "-0.74",
          corrects: [{ number: filed[0]!.number }],
        },
      ]);
      expect(await paid(again.bill, 800)).toMatchObject({ kind: "F2", total: "8.00" });
    });

    it("credits a full invoice for what is left of it, keeping its customer and what was paid", async () => {
      const bill = await soupServed();
      await fullInvoice(venue, bill.tabId, BAR_SOL, { medium: "receipt" });
      await payCash(bill, "2.00");
      await print(bill);
      const { filed } = await closedBesideAnother(bill);

      const again = await reopened(bill);
      expect(again.rows).toEqual([["Soup", 1000, 600, 1000]]);
      expect(again.credit).toMatchObject([
        {
          kind: "R4",
          correctionKind: "I",
          total: "-6.00",
          corrects: [{ number: filed[0]!.number }],
        },
      ]);
      expect(await paid(again.bill, 400)).toMatchObject({ kind: "F1", total: "6.00" });
    });

    it("credits a takeaway receipt whose payment on account is more than its dishes at that VAT rate", async () => {
      const bill = await seated("takeaway");
      await sendDishes(bill, [{ name: "Red wine bottle" }, { name: "Red wine bottle" }]);
      await serve(bill, "Red wine bottle");
      await payCash(bill, "5.00", true);
      const receipt = await print(bill);
      const number = await receiptNumber(bill);
      expect(filedInvoiceOf(venue.db, receipt)).toMatchObject({
        total: "55.00",
        breakdown: [
          { rate: "21.00", base: "49.59", vat: "10.41" },
          { rate: "10.00", base: "-4.55", vat: "-0.45" },
        ],
      });
      expect((await closedBesideAnother(bill)).filed).toMatchObject([
        {
          correctionKind: "I",
          total: "-30.00",
          breakdown: [{ rate: "21.00", base: "-24.79", vat: "-5.21" }],
        },
      ]);
      expect(await departureOf(bill)).toMatchObject([{ amount: 2500 }]);

      const again = await reopened(bill);
      expect(again.credit).toMatchObject([
        {
          kind: "R5",
          correctionKind: "I",
          total: "-25.00",
          vatTotal: "-4.75",
          breakdown: [
            { rate: "21.00", base: "-24.80", vat: "-5.20" },
            { rate: "10.00", base: "4.55", vat: "0.45" },
          ],
          corrects: [{ number }],
        },
      ]);
      expect(await linesOf(bill, again.credit[0]!.saleId)).toEqual([
        [2100, -2480, -3000, null],
        [1000, 455, 500, "deduction"],
      ]);
      const paper = printed(
        await inTx(venue, (tx) =>
          readTransactionReceipt(venue.backend, tx, venue.cfg, again.credit[0]!.saleId),
        ),
      );
      const { takeawayGoods, taxRateColumn, taxBaseColumn, taxAmountColumn, taxTotalColumn } =
        spanish;
      expect(paper.slice(paper.findIndex((row) => row.startsWith(takeawayGoods)))).toEqual([
        `${takeawayGoods} -30,00 A`,
        expect.stringMatching(/^.+ × -1 5,00 B$/),
        ownFigures("4,55", "10 %", "0,45"),
        "TOTAL -25,00 €",
        `${taxRateColumn} ${taxBaseColumn} ${taxAmountColumn} ${taxTotalColumn}`,
        "A 21 % -24,80 -5,20 -30,00",
        "B 10 % 4,55 0,45 5,00",
      ]);
      expect(await leftOf(receipt)).toEqual({ "21.00": [0, 0], "10.00": [0, 0] });

      expect(again.rows).toEqual([["Red wine bottle", 1000, 3000, 1000]]);
      // 30.00 less the 5.00 on account, taken off once.
      const last = await paid(again.bill, 2500);
      expect(last).toMatchObject({
        kind: "F2",
        total: "25.00",
        breakdown: [
          { rate: "21.00", base: "24.79", vat: "5.21" },
          { rate: "10.00", base: "-4.55", vat: "-0.45" },
        ],
      });
      expect(await linesOf(again.bill, last.saleId)).toEqual([
        [2100, 2479, 3000, null],
        [1000, -455, -500, "deduction"],
      ]);
    });

    it("charges the whole of a part-served set menu", async () => {
      const bill = await seated();
      await sendDaily(bill, "Soup");
      await sendDishes(bill, [{ name: "Burger" }]);
      await print(bill);
      await closedBesideAnother(bill);

      const again = await reopened(bill);
      expect(again.rows.map(([name]) => name).sort()).toEqual(["Daily menu", "Sirloin", "Soup"]);
      expect(again.credit).toMatchObject([{ correctionKind: "I", total: "-19.00" }]);
      expect(await paid(again.bill, again.total)).toMatchObject({ kind: "F2", total: "19.00" });
    });

    it.each([
      ["nothing paid", 300, null, 500, "5.00"],
      ["part paid", 500, { amount: "3.00", ownReceipt: false }, 133, "4.33"],
      ["part paid on account", 500, { amount: "3.00", ownReceipt: true }, 133, "1.33"],
      ["more than the served dish costs", 900, null, 300, "3.00"],
      ["none of it on the served dish", 1, null, 600, "6.00"],
    ])("asks for what was owed, an amount off the bill: %s", async (_, off, pay, owed, total) => {
      const bill = await soupServed(["Burger", "Soup"]);
      await hold({ workingOrderId: bill.tabId, ...amountOff(off) });
      if (pay !== null) await payCash(bill, pay.amount, pay.ownReceipt);
      await print(bill);
      expect((await closedBesideAnother(bill)).filed).toMatchObject([{ total }]);
      expect(await departureOf(bill)).toMatchObject([{ amount: owed }]);

      expect(await paid((await reopened(bill)).bill, owed)).toMatchObject({ kind: "F2", total });
    });

    it("names the credit of a bill part paid on account a cancellation, and the close's correction not", async () => {
      const bill = await soupServed(["Burger", "Soup"]);
      await hold({ workingOrderId: bill.tabId, ...amountOff(500) });
      await payCash(bill, "3.00", true);
      await print(bill);
      const { filed } = await closedBesideAnother(bill);
      const { credit } = await reopened(bill);

      expect(await linesOf(bill, credit[0]!.saleId)).toMatchObject([[1000, -121, -133, null]]);
      for (const [{ saleId }, cancels] of [
        [filed[0]!, false],
        [credit[0]!, true],
      ] as const) {
        expect(await inTx(venue, (tx) => cancelsWhatItCorrects(tx, saleId))).toBe(cancels);
        expect(await inTx(venue, (tx) => cancellingIds(tx, [saleId]))).toEqual(
          new Set(cancels ? [saleId] : []),
        );
      }
    });

    it("asks for what was owed, percentages off the bill and off the dish", async () => {
      const bill = await soupServed();
      await hold({ lineId: (await rowNamed(bill, "Soup")).id, percentBp: 2000 });
      await hold({ workingOrderId: bill.tabId, percentBp: 5000, position: 2 });
      await print(bill);
      expect((await closedBesideAnother(bill)).filed).toMatchObject([{ total: "2.40" }]);

      expect(await paid((await reopened(bill)).bill, 240)).toMatchObject({ total: "2.40" });
    });

    /** Makes the bill's Water a row of three, as a counted product leaves them, one served. */
    async function threeWaters(bill: CloseBill) {
      const { id } = await rowNamed(bill, "Water");
      await venue.db
        .update(workingOrderLines)
        .set({ quantity: 3000, lineTotal: 600, countAsPortions: false })
        .where(eq(workingOrderLines.id, id));
      await setWork(bill, "Water", { quantity: 3000 });
      await serve(bill, "Water", 0, "1.000");
      return id;
    }

    it("leaves a portion cancelled earlier with its charge kept cancelled", async () => {
      const bill = await soupServed(["Soup", "Water"]);
      const id = await threeWaters(bill);
      await cancelSpecLineKeepingCharge(spec, bill.tabId, id, "1");
      await print(bill);
      await closedBesideAnother(bill);

      const again = await reopened(bill);
      expect(again.rows).toEqual([
        ["Soup", 1000, 600, 1000],
        ["Water", 2000, 400, 1000],
      ]);
      expect(await stoppedOn(again.bill)).toEqual([stopped("Water", true)]);
      await print(again.bill);
      expect((await closed(again.bill)).filed).toEqual([]);
      expect(await departureOf(again.bill)).toMatchObject([{ amount: 1000 }]);
    });

    it("asks for what was owed, amounts off dishes and off the bill together", async () => {
      const bill = await seated();
      await sendDishes(bill, [
        { name: "Water" },
        { name: "Burger" },
        { name: "Soup", extras: [spec.bread] },
      ]);
      await serve(bill, "Soup");
      const water = await threeWaters(bill);
      await serve(bill, "Water", 0, "1.000");
      await hold({ lineId: water, ...amountOff(150) });
      const soup = (await rowNamed(bill, "Soup")).id;
      await hold({ lineId: soup, ...amountOff(150), position: 2 });
      const burger = (await rowNamed(bill, "Burger")).id;
      await hold({ lineId: burger, ...amountOff(200), position: 3 });
      await hold({ workingOrderId: bill.tabId, ...amountOff(350), position: 4 });
      await print(bill);
      // The amount off the bill splits the Waters after the amount off them is recorded.
      const waters = (await specRows(spec, bill.tabId)).filter(({ name }) => name === "Water");
      expect(waters.map((row) => [row.quantity, row.lineTotal, row.servedQuantity])).toEqual([
        [1000, 125, 1000],
        [2000, 248, 1000],
      ]);
      expect((await closedBesideAnother(bill)).filed).toMatchObject([{ total: "7.47" }]);

      expect(await paid((await reopened(bill)).bill, 747)).toMatchObject({ total: "7.47" });
    });

    it("shares an amount over a split row by quantity when nothing came off", async () => {
      const bill = await soupServed(["Soup", "Water"]);
      await hold({ lineId: await threeWaters(bill), ...amountOff(100) });
      await serve(bill, "Water", 0, "2.000");
      await print(bill);
      await closedBesideAnother(bill);
      const again = await reopened(bill);
      const held = await inTx(venue, (tx) => discountRowsHeldOn(tx, again.bill.tabId));
      expect(held.map(({ amount }) => amount).sort()).toEqual([33, 67]);
    });

    it("leaves off a set menu that came off whole, with its discount", async () => {
      const bill = await seated();
      await sendDishes(bill, [{ name: "Burger" }]);
      await serve(bill, "Burger");
      await sendSpecDishes(
        spec,
        bill,
        [
          { dish: "Soup", from: spec.daily },
          { dish: "Sirloin", from: spec.daily },
        ],
        "fire",
      );
      const menu = await rowNamed(bill, "Daily menu");
      await hold({
        workingOrderId: bill.tabId,
        setMenuLineId: menu.id,
        setMenuId: menu.setMenuId,
        setMenuName: menu.name,
        percentBp: 2500,
      });
      await hold({ workingOrderId: bill.tabId, ...amountOff(300), position: 2 });
      await print(bill);
      expect((await closedBesideAnother(bill)).filed).toMatchObject([{ total: "10.63" }]);

      const again = await reopened(bill);
      expect(again.rows).toEqual([["Burger", 1000, 1200, 1000]]);
      expect(await paid(again.bill, 1063)).toMatchObject({ kind: "F2", total: "10.63" });
    });

    it("after a bill with no receipt, a part-served set menu keeps the receipt's total", async () => {
      const bill = await seated();
      await sendDaily(bill, "Sirloin");
      await sendDishes(bill, [{ name: "Water" }]);
      await serve(bill, "Water");
      const { filed } = await closedBesideAnother(bill);
      expect(filed).toMatchObject([{ kind: "F2", total: "21.00" }]);

      const again = await reopened(bill);
      expect(again.total).toBe(2100);
      expect(again.credit).toMatchObject([
        { correctionKind: "I", total: "-21.00", corrects: [{ number: filed[0]!.number }] },
      ]);
      expect(await paid(again.bill, again.total)).toMatchObject({ kind: "F2", total: "21.00" });
    });
  });

  describe("a bill with no receipt yet", () => {
    const linesOf = async (bill: CloseBill) =>
      (await specRows(spec, bill.tabId)).map((row) => [row.name, row.quantity, row.lineTotal]);

    /** Sales credited and cancellations counted today, over every bill. */
    const reported = () =>
      inTx(venue, async (tx) => {
        const clock = await resolveVenueClock(tx, venue.cfg.nodeId);
        const day = currentBusinessDay(clock);
        const range = { ...clock, fromBusinessDay: day, toBusinessDay: day };
        const { sales, count } = (await computeAdjustmentReport(tx, range)).overall;
        return { sales, count };
      });

    it("files one receipt for the served dishes only and records the rest unpaid", async () => {
      const bill = await soupServed(["Soup", "Burger", "Paella", "Water"]);
      await setWork(bill, "Burger", { state: "preparing" });
      await makeSpecRowOfTwo(spec, (await rowNamed(bill, "Water")).id, 400);
      await serve(bill, "Water", 0, "1.000");
      await setWork(bill, "Water", { state: "preparing" });
      await sendDishes(bill, [{ name: "Soup", extras: [spec.bread] }], "hold");
      const waiter = await holding();
      await leaveUnsent(bill, "Hake", waiter);
      const approver = await holding("sale.void");
      const before = await reported();

      const { body, filed, slips } = await closed(bill, {
        as: await signedIn(waiter),
        override: { personId: approver, pin: "5555" },
      });
      expect(filed).toMatchObject([{ kind: "F2", total: "8.00", vatTotal: "0.73" }]);
      const [{ saleId, number }] = filed as [(typeof filed)[number]];
      expect(
        (await specSaleLines(spec, bill.tabId)).map(({ name, lineGross }) => [name, lineGross]),
      ).toEqual([
        ["Soup", 600],
        ["Water", 200],
      ]);
      expect(await linesOf(bill)).toEqual([
        ["Soup", 1000, 600],
        ["Water", 1000, 200],
      ]);
      expect(body).toMatchObject({
        state: "closed",
        departures: [{ workingOrderId: bill.tabId, saleId, invoiceNumber: number, amount: "8.00" }],
      });
      expect(await departureOf(bill)).toMatchObject([
        {
          saleId,
          amount: 800,
          reason: LEFT_WITHOUT_PAYING_REASON.names.es,
          recordedBy: waiter,
          authorizedBy: approver,
        },
      ]);
      const approvedBy = approver;
      expect(await cancellationsOf(bill)).toEqual([
        cancellation("Burger", 1200, { approvedBy, started: true }),
        cancellation("Paella", 2000, { approvedBy }),
        cancellation("Water", 200, { approvedBy, stage: "served", started: true }),
        cancellation("Soup", 750, { approvedBy, stage: "held" }),
      ]);
      for (const slip of slips) expect(slip).toContain(kitchenTicketWords("es").void);
      // The held Soup was never on paper.
      expect(slips.flatMap((slip) => slip.match(/^\S.* × \d+$/gm))).toEqual([
        "BURG × 1",
        "PAELLA × 1",
        "STILL WATER × 1",
      ]);
      expect(await draftStates(bill)).toEqual(["discarded"]);
      expect(await partyState(bill)).toBe("closed");
      // Each dish taken off counts once: on its row, no longer on its line.
      expect(await reported()).toEqual({ ...before, count: before.count + 4 });
    });

    it("two set menus sent together and not served: each menu's price on a dish of its own", async () => {
      const bill = await seated();
      await sendDishes(bill, [{ name: "Burger" }]);
      await serve(bill, "Burger");
      const daily = { from: spec.daily };
      await sendSpecDishes(
        spec,
        bill,
        [
          { dish: "Soup", ...daily },
          { dish: "Hake", ...daily },
          { dish: "Soup", ...daily },
          { dish: "Hake", ...daily },
        ],
        "fire",
      );
      expect((await specGrouping(spec, bill.tabId)).rows.map((row) => row.what)).toEqual([
        ...["Burger", "Soup", "Hake", "Soup", "Hake"],
        ...["Lunch menu 1", "Lunch menu 2"],
      ]);
      expect((await read(bill)).sent).toMatchObject({
        total: "28.00",
        dishes: [{ amount: "14.00" }, { amount: "0.00" }, { amount: "14.00" }, { amount: "0.00" }],
      });
      const { filed } = await closed(bill);
      expect(filed).toMatchObject([{ kind: "F2", total: "12.00" }]);
      expect((await cancellationsOf(bill)).map(({ name, reduction }) => [name, reduction])).toEqual(
        [
          ["Soup", 1400],
          ["Hake", 0],
          ["Soup", 1400],
          ["Hake", 0],
        ],
      );
    });

    it.each([
      ["one ordinary payment", false, "18.00"],
      ["one payment on account, taken off the receipt", true, "13.00"],
    ])("part paid: unpaid is served less paid, %s", async (_, onAccount, total) => {
      const bill = await seated();
      // Taking the Hake off makes the other two a Special menu, 20.00.
      await sendSpecDishes(
        spec,
        bill,
        [
          { dish: "Soup", from: spec.daily },
          { dish: "Hake", from: spec.daily },
          { dish: "Sea bass", from: spec.special },
        ],
        "fire",
      );
      await serve(bill, "Soup");
      await serve(bill, "Sea bass");
      await hold({ workingOrderId: bill.tabId, percentBp: 1000 });
      await payCash(bill, "5.00", onAccount);
      expect(await read(bill)).toMatchObject({
        served: { total: "18.00" },
        paid: "5.00",
        unpaid: "13.00",
      });
      const { filed } = await closed(bill);
      expect(filed).toMatchObject([{ kind: "F2", total }]);
      const deductions = (await specSaleLines(spec, bill.tabId)).filter(
        ({ advanceRole }) => advanceRole === "deduction",
      );
      expect(deductions.map(({ lineGross }) => lineGross)).toEqual(onAccount ? [-500] : []);
      expect(await departureOf(bill)).toMatchObject([{ amount: 1300 }]);
    });

    // Each payment at "day hour" of November, the bill opened on the 9th at 12:00; an advance with
    // its own receipt is not the bill's payment, so it never dates the rest's receipt.
    it.each<[string, [string, string, boolean][], string, string, object]>([
      [
        "5.00 paid on the 9th, closed on the 10th: the day it was paid",
        [["09T13:00", "5.00", false]],
        "10T13:00",
        "6.00",
        { operationDate: "09-11-2026", issuedOn: "10-11-2026" },
      ],
      [
        "5.00 paid and closed on the 9th: no sale date",
        [["09T13:00", "5.00", false]],
        "09T14:00",
        "6.00",
        { operationDate: undefined, issuedOn: "09-11-2026" },
      ],
      [
        "2.00 paid on the 9th, 2.00 on account on the 10th, closed on the 10th: the day of the 2.00",
        [
          ["09T13:00", "2.00", false],
          ["10T13:00", "2.00", true],
        ],
        "10T14:00",
        "4.00",
        { operationDate: "09-11-2026", issuedOn: "10-11-2026" },
      ],
      [
        "2.00 on account on the 9th, closed on the 10th: no sale date",
        [["09T13:00", "2.00", true]],
        "10T13:00",
        "4.00",
        { operationDate: undefined, issuedOn: "10-11-2026" },
      ],
    ])("%s", async (_, payments, closedAt, total, dates) => {
      clockAt("09T12:00");
      const bill = await soupServed();
      for (const [time, amount, onAccount] of payments) {
        clockAt(time);
        await payCash(bill, amount, onAccount);
      }
      clockAt(closedAt);

      const { filed } = await closed(bill);
      expect(filed).toMatchObject([{ kind: "F2", total }]);
      expect(datesOf(filed[0]!)).toEqual(dates);
    });

    it("takes nothing off a bill handed over whole", async () => {
      const bill = await soupServed();
      await placeByHand(venue, bill.tabId);
      await venue.db
        .update(workingOrders)
        .set({ collectedAt: new Date().toISOString() })
        .where(eq(workingOrders.id, bill.tabId));
      const { request, filed, slips } = await closed(bill);
      expect(filed).toMatchObject([{ kind: "F2", total: "18.00" }]);
      expect(slips).toEqual([]);
      expect(await revisionOf(venue, bill.partyId)).toBe(request.expectedPartyRevision + 1);
      expect(await cancellationsOf(bill)).toEqual([]);
      expect(await departureOf(bill)).toMatchObject([{ amount: 1800 }]);
    });

    it("served dishes worth 0.00, nothing paid: a 0.00 receipt, settled, no unpaid record", async () => {
      const bill = await freeWaterServed();
      const { body, filed } = await closed(bill);
      expect(filed).toMatchObject([{ kind: "F2", total: "0.00" }]);
      expect(body).toEqual({ state: "closed", departures: [] });
      expect(await departureOf(bill)).toEqual([]);
      expect(await statusOf(venue, bill.tabId)).toBe("settled");
    });

    it("another bill's unsent dishes survive, and this bill is left with no editor", async () => {
      const bill = await soupServed(["Soup", "Burger", "Paella"]);
      const other = { ...bill, tabId: await split(venue, bill.partyId, bill.tabId, [3]) };
      const waiter = await holding("sale.void");
      await leaveUnsent(bill, "Hake", waiter);
      await leaveUnsent(other, "Flan", waiter);
      const { body } = await closed(bill, { as: await signedIn(waiter) });
      expect(body).toMatchObject({ state: "open", departures: [{ amount: "6.00" }] });
      expect(await draftStates(bill)).toEqual(["discarded"]);
      expect(await draftStates(other)).toEqual(["open"]);
      const editorOf = async ({ tabId }: CloseBill) =>
        (await inTx(venue, (tx) => readBillEditState(tx, tabId))).editorId;
      expect([await editorOf(bill), await editorOf(other)]).toEqual([null, waiter]);
    });

    it.each([
      ["as read", "closed"],
      ["changed since it was read", "open"],
    ] as const)(
      "another bill's edit state %s: closes this bill all the same, the party %s",
      async (_, state) => {
        const bill = await soupServed(["Soup", "Burger", "Paella"]);
        await serve(bill, "Paella");
        const other = { ...bill, tabId: await split(venue, bill.partyId, bill.tabId, [3]) };
        await print(other);
        await pay(venue, other.tabId, "100.00");
        expect(await statusOf(venue, other.tabId)).toBe("settled");
        const request = await requestFor(bill);
        if (state === "open")
          await venue.db
            .update(workingOrders)
            .set({ editorVersion: sql`${workingOrders.editorVersion} + 1` })
            .where(eq(workingOrders.id, other.tabId));
        const { status, body } = await post(bill, request);
        expect(status, JSON.stringify(body)).toBe(200);
        expect(body).toMatchObject({ state, departures: [{ amount: "6.00" }] });
      },
    );

    it("refuses when this bill's edit state changed since it was read", async () => {
      const bill = await soupServed(["Soup", "Burger"]);
      const request = await requestFor(bill);
      await venue.db
        .update(workingOrders)
        .set({ editorVersion: sql`${workingOrders.editorVersion} + 1` })
        .where(eq(workingOrders.id, bill.tabId));
      await refuses(bill, request, { status: 409, code: "draft.out_of_date" });
    });

    it("lists a dish only saved on the bill under Held, then discards it, filing nothing for it", async () => {
      const bill = await soupServed(["Soup"]);
      const waiter = await holding("sale.void");
      await leaveUnsent(bill, "Hake", waiter);
      const as = await signedIn(waiter);
      expect((await read(bill, as)).held).toEqual({
        total: "0.00",
        dishes: [
          { lineId: null, name: "Hake", quantity: "1.000", amount: null, chargeKept: false },
        ],
        cancelSlip: false,
      });
      const { filed, slips } = await closed(bill, { as });
      expect(filed).toMatchObject([{ kind: "F2", total: "6.00" }]);
      expect((await specSaleLines(spec, bill.tabId)).map(({ name }) => name)).toEqual(["Soup"]);
      expect(slips).toEqual([]);
      expect(await draftStates(bill)).toEqual(["discarded"]);
      expect(await cancellationsOf(bill)).toEqual([]);
    });

    it("shows the parent measure on a saved variant and falls back to staff words", async () => {
      const bill = await soupServed(["Soup"]);
      const waiter = await holding("sale.void");
      await inTx(venue, async (tx) => {
        const unit = await createUnit(
          tx,
          {
            staffName: "Pint",
            staffAbbreviation: "pt",
            name: {},
            abbreviation: {},
            precision: 2,
            measure: true,
          },
          "es",
        );
        const make = (name: string) =>
          createProduct(tx, {
            categoryId: null,
            name,
            customerName: { es: name + " customer" },
            kitchenName: name + " kitchen",
            unitId: unit.id,
            unitPrice: "4.00",
          });
        const beer = await make("Draft beer");
        const cider = await make("Dry cider");
        const [variant] = await setProductVariants(
          tx,
          beer.id,
          [
            {
              name: "Pale",
              customerName: { es: "Pale beer" },
              kitchenName: "PALE",
              image: null,
              unitPrice: "4.00",
              available: true,
            },
          ],
          "es",
        );
        const { id: menuId } = await createMenu(tx, { name: "Draught drinks" });
        const beerItem = await addProductToMenu(tx, { menuId, productId: beer.id });
        const ciderItem = await addProductToMenu(tx, { menuId, productId: cider.id });
        await saveDraftForTest(tx, bill.partyId, waiter, {
          billId: bill.tabId,
          draftId: null,
          revision: 0,
          lines: [
            { menuItemId: beerItem.id, variantId: variant!.id, quantity: "0.5" },
            { menuItemId: ciderItem.id, quantity: "1" },
          ],
        });
      });
      const { held } = await read(bill, await signedIn(waiter));
      expect(held).toMatchObject({
        dishes: [
          { name: "Draft beer (Pale)", unitName: { es: "pt" } },
          { name: "Dry cider", unitName: { es: "pt" } },
        ],
      });
    });

    it("refuses when the dishes saved on the bill changed since it was read", async () => {
      const bill = await soupServed(["Soup"]);
      const waiter = await holding("sale.void");
      const draft = await leaveUnsent(bill, "Hake", waiter);
      const as = await signedIn(waiter);
      const { shown } = await read(bill, as);
      await inTx(venue, (tx) =>
        saveDraftForTest(tx, bill.partyId, waiter, {
          billId: bill.tabId,
          draftId: draft.id,
          revision: draft.revision,
          lines: draft.lines.map(({ id, menuItemId, menuVersionId }) => ({
            id,
            menuItemId,
            menuVersionId,
            quantity: "2",
          })),
        }),
      );
      await refuses(
        bill,
        await requestFor(bill, { as, shown: shown as string }),
        { status: 409, code: "bill.changed", params: { workingOrderId: bill.tabId } },
        as,
      );
    });

    it("says a held dish on printed paper gets its slip", async () => {
      await inTx(venue, (tx) => setStationPrinting(tx, { printHeldWork: true }));
      onTestFinished(() => inTx(venue, (tx) => setStationPrinting(tx, { printHeldWork: false })));
      const bill = await soupServed(["Soup"]);
      await sendDishes(bill, [{ name: "Burger" }], "hold");
      expect(await read(bill)).toMatchObject({
        sent: { cancelSlip: false },
        held: { dishes: [{ name: "Burger" }], cancelSlip: true },
      });
      const { slips } = await closed(bill);
      expect(slips).toHaveLength(1);
      expect(slips[0]).toContain(kitchenTicketWords("es").holdCancelled);
    });

    async function issuedByCloseOfDay(bill: CloseBill) {
      serveSent(venue, bill.tabId);
      const venueClock = await inTx(venue, (tx) => resolveVenueClock(tx, venue.cfg.nodeId));
      expect(
        await inTx(venue, (tx) =>
          issueBillAtClose(tx, specDeps(spec), closeOfDayConfig(venue.cfg), bill.tabId, {
            dayStartedAt: new Date(Date.now() + 1000),
            venueClock,
          }),
        ),
      ).toMatchObject({ kind: "issued" });
    }

    it("discards the dishes left unsent on a bill the close of day issued", async () => {
      const bill = await soupServed();
      const waiter = await holding("sale.void", "sale.rectify");
      await leaveUnsent(bill, "Hake", waiter);
      await issuedByCloseOfDay(bill);
      expect(await draftStates(bill)).toEqual(["discarded"]);
      expect(await ask(bill.tabId, await signedIn(waiter))).toMatchObject(NOTHING_OUTSTANDING);
    });

    describe("its receipt", () => {
      const bills: [string, () => Promise<CloseBill>, number][] = [
        ["left unpaid", () => soupServed(), 600],
        ["of 0.00", () => freeWaterServed(), 0],
      ];

      /** Closes the bill, then sends the same request again; answers where its new receipt went. */
      async function delivered(bill: CloseBill, total: number) {
        const request = await requestFor(bill);
        const answer = await post(bill, request);
        expect(answer).toMatchObject({ status: 200 });
        const rows = bookRows();
        expect(await post(bill, request)).toEqual(answer);
        expect(bookRows()).toEqual(rows);
        const [sale] = await venue.db
          .select()
          .from(sales)
          .where(eq(sales.workingOrderId, bill.tabId));
        expect(sale!.total).toBe(total);
        return {
          receiptPrint: (answer.body as { receiptPrint?: unknown }).receiptPrint,
          printed: (await jobs()).filter((job) => job.saleId === sale!.id),
          deliveries: await venue.db
            .select()
            .from(invoiceDeliveries)
            .where(eq(invoiceDeliveries.saleId, sale!.id)),
        };
      }

      it.each(bills)("%s: prints once on the till", async (_, served, total) => {
        const { receiptPrint, printed, deliveries } = await delivered(await served(), total);
        expect(receiptPrint).toBeUndefined();
        expect(printed).toMatchObject([
          { printerId: await tillPrinter(), kind: "document", receiptCopy: false },
        ]);
        expect(deliveries).toEqual([]);
      });

      it.each(bills)(
        "%s: listed once as not delivered, on a till with no receipt printer",
        async (_, served, total) => {
          await takeTheTillsPrinter(theTill());
          const { receiptPrint, printed, deliveries } = await delivered(await served(), total);
          expect(receiptPrint).toEqual({ status: "not_queued", thisDevice: true });
          expect(printed).toEqual([]);
          expect(deliveries).toMatchObject([{ medium: "receipt", status: "failed" }]);
        },
      );

      it("whose print the box cannot write: answers so, and is listed", async () => {
        const bill = await soupServed();
        refuseSalePrints(venue);
        const { receiptPrint, printed, deliveries } = await delivered(bill, 600);
        expect(receiptPrint).toEqual({ status: "not_queued", thisDevice: true });
        expect(printed).toEqual([]);
        expect(deliveries).toMatchObject([{ medium: "receipt", status: "failed" }]);
      });

      it("issued before by the close of day: is listed, not printed", async () => {
        const bill = await soupServed();
        const before = (await jobs()).length;
        await issuedByCloseOfDay(bill);
        expect(await ask(bill.tabId, cookie)).toMatchObject(NOTHING_OUTSTANDING);
        expect(await jobs()).toHaveLength(before);
        const [sale] = await venue.db
          .select()
          .from(sales)
          .where(eq(sales.workingOrderId, bill.tabId));
        expect(sale!.total).toBe(1800);
        expect(
          await venue.db
            .select()
            .from(invoiceDeliveries)
            .where(eq(invoiceDeliveries.saleId, sale!.id)),
        ).toMatchObject([{ medium: "receipt", status: "failed" }]);
      });
    });

    it("a full invoice carries its customer", async () => {
      const bill = await soupServed();
      await fullInvoice(venue, bill.tabId, BAR_SOL, { medium: "receipt" });
      const { filed } = await closed(bill);
      expect(filed).toMatchObject([{ kind: "F1", total: "6.00" }]);
      expect(filedRecipientsOf(venue.db, filed[0]!.saleId)).toEqual([
        { name: BAR_SOL.legalName, taxId: BAR_SOL.taxId },
      ]);
      expect(await departureOf(bill)).toMatchObject([{ amount: 600 }]);
    });
  });
});
