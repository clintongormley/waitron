import { randomUUID } from "node:crypto";
import { eq, inArray, ne, and, sql } from "drizzle-orm";
import { beforeEach, describe, expect, it, onTestFinished, vi } from "vitest";
import {
  billAdvances,
  deviceProfiles,
  devices,
  invoiceDeliveries,
  printJobs,
  printers,
  sales,
  taxpayer,
  workingOrderLines,
  workingOrders,
} from "@waitron/db";
import { insertA4Printer } from "@waitron/db/testing/printers.js";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { manifestSets, migrationOptionsFor } from "@waitron/migrations";
import { payments, recordRefund } from "@waitron/payments";
import { decimal } from "@waitron/shared";
import type { Hono } from "hono";
import { readBillEditState } from "./bill-editing.js";
import { completeBillPayment } from "./bill-payment-settlement.js";
import { printOwedTickets } from "./owed-receipts.js";
import { BASIC_ACTIONS } from "./testing/session-device.js";
import {
  cashPayment,
  inTx,
  provisionBillVenue,
  seatedWith,
  send,
  tartaByReaderBody,
  type Answer,
  type BillVenue,
} from "./testing/bill-venue.js";
import { deferredCloseKit } from "./testing/deferred-close-fixture.js";
import { CUSTOMER_TAX_ID, setReceiptContact } from "./testing/full-invoice-give-back.js";
import { listInvoicePrinter } from "./testing/invoice-printer.js";
import { withoutRefundNeeds } from "./testing/refund-advice.js";
import { tableSnapshot } from "./testing/table-snapshot.js";
import { testTradingAdmission } from "./testing/trading-admission.js";
import { offerProducts } from "./testing/zone-offers.js";
import { parkOrder } from "./working-order-open.js";
import "./errors.js";

/** Payments are taken on the venue's first till, which has no receipt printer, unless a case says
 * otherwise. */
let venue: BillVenue;
let app: Hono;
let counterZone: string;
let a4PrinterId: string;
let printerId: string;
let profileId: string;

const PAYING = [
  "hand-keyed-card-payment",
  "integrated-card-payment",
  "open-cash-drawer",
  "take-cash",
  "print-receipt",
];

useVenueDb({
  resetPerTest: false,
  migrations: migrationOptionsFor(manifestSets(), null),
  timeoutMs: 60_000,
  setup: async (db) => {
    venue = await provisionBillVenue(db);
    app = venue.appWith({ invoiceEmailAvailable: () => Promise.resolve(true) });
    await inTx(venue, async (tx) => {
      const offered = await offerProducts(tx, { zone: "counter", orderStart: "counter" });
      counterZone = offered.zoneId;
      await setReceiptContact(tx, "venue@example.test");
      await tx.update(taxpayer).set({ taxpayerDomicile: "Calle Fiscal 8, Madrid" });
      const [device] = await tx.select().from(devices).where(eq(devices.id, venue.deviceId));
      printerId = device!.receiptPrinterId!;
      profileId = device!.deviceProfileId!;
      a4PrinterId = await insertA4Printer(tx);
      await listInvoicePrinter(tx, { profileId, isDefault: false, pagePrinterId: a4PrinterId });
    });
  },
});

const withPrinter = (on: boolean) =>
  inTx(venue, (tx) =>
    tx
      .update(devices)
      .set({ receiptPrinterId: on ? printerId : null })
      .where(eq(devices.id, venue.deviceId)),
  );

const withActions = (capabilities: string[]) =>
  inTx(venue, (tx) =>
    tx.update(deviceProfiles).set({ capabilities }).where(eq(deviceProfiles.id, profileId)),
  );

beforeEach(async () => {
  await withPrinter(false);
  await withActions([...new Set([...BASIC_ACTIONS, ...PAYING, "close-deferred"])]);
});

const PRINTER_REQUIRED = {
  status: 409,
  json: { code: "receipt.printer_required", params: {} },
};
const INVALID_MEDIUM = {
  status: 400,
  json: { code: "management.request_invalid", params: { field: "delivery.medium" } },
};
const EMAIL = { medium: "email", recipient: "guest@example.test" };
const ACME = {
  taxId: CUSTOMER_TAX_ID,
  legalName: "Acme SL",
  address: "Calle Mayor 2, 28013 Madrid, Madrid",
  countryCode: "ES",
};

const post = (path: string, body: unknown) => send(app, venue.cookie, "POST", path, body);

const pay = (billId: string, amount: string, extra: Record<string, unknown> = {}) =>
  post(`/api/working-orders/${billId}/payments`, cashBody(amount, extra));

const cashBody = (amount: string, extra: Record<string, unknown> = {}) => ({
  submissionId: randomUUID(),
  kind: "contribution",
  amount,
  method: "cash",
  tendered: amount,
  applied: amount,
  tip: "0.00",
  ...extra,
});

/** Pay for the Tarta on the bill, by reader card unless `over` says otherwise. */
const items = async (tabId: string, over: Record<string, unknown> = {}): Promise<Answer> => {
  const reader = await tartaByReaderBody(venue, tabId);
  return post(`/api/working-orders/${tabId}/item-payments`, { ...reader, ...over });
};

const handKeyed = { method: "card", entry: "manual", tendered: undefined };
const reader = { method: "card", entry: "reader", tendered: undefined };
const byReader = (amount: string) => cashBody(amount, reader);

const orderOf = async (billId: string) =>
  (await venue.db.select().from(workingOrders).where(eq(workingOrders.id, billId)))[0]!;

/** Asks the invoice-choice route for `choice` on the bill as it stands. */
async function putChoice(billId: string, choice: Record<string, unknown>): Promise<Answer> {
  return send(app, venue.cookie, "PUT", `/api/working-orders/${billId}/invoice-choice`, {
    revision: (await orderOf(billId)).revision,
    expectedEdit: await inTx(venue, (tx) => readBillEditState(tx, billId)),
    ...choice,
  });
}

/** Sets the bill's receipt or invoice to be emailed. */
async function chooseEmail(billId: string, invoiceType: "F1" | "F2" = "F2"): Promise<void> {
  const recipient = invoiceType === "F1" ? ACME : null;
  const chosen = await putChoice(billId, { invoiceType, recipient, delivery: EMAIL });
  expect(chosen.status, JSON.stringify(chosen.json)).toBe(200);
}

/** `act` is refused, having written nothing (no sale, payment, print or drawer job) and asked no
 * reader for a card. */
async function refusedWithNothingDone(
  act: () => Promise<Answer>,
  refusal: Answer = PRINTER_REQUIRED,
): Promise<void> {
  const before = await tableSnapshot(venue.db);
  const asked = venue.card.collectCalls.length;
  expect(await act()).toEqual(refusal);
  expect(await tableSnapshot(venue.db)).toEqual(before);
  expect(venue.card.collectCalls.length).toBe(asked);
}

function emailsOf(saleIds: string[]) {
  return inTx(venue, (tx) =>
    tx
      .select({
        saleId: invoiceDeliveries.saleId,
        medium: invoiceDeliveries.medium,
        recipient: invoiceDeliveries.recipient,
        designation: invoiceDeliveries.designation,
        status: invoiceDeliveries.status,
        personId: invoiceDeliveries.personId,
      })
      .from(invoiceDeliveries)
      .where(inArray(invoiceDeliveries.saleId, saleIds)),
  );
}

const originalEmail = (saleId: string, recipient = EMAIL.recipient) => ({
  saleId,
  medium: "email",
  recipient,
  designation: "original",
  status: "queued",
  personId: venue.operatorId,
});

async function saleOf(billId: string) {
  const [sale] = await venue.db.select().from(sales).where(eq(sales.workingOrderId, billId));
  return sale;
}

const customerOf = async (saleId: string) =>
  (await venue.db.select().from(sales).where(eq(sales.id, saleId)))[0]!.counterpartyTaxId;

/** The sales issued for payments of part of the bill. */
const advances = async (billId: string) =>
  (
    await venue.db
      .select({ saleId: billAdvances.advanceSaleId })
      .from(billAdvances)
      .where(eq(billAdvances.workingOrderId, billId))
  ).map(({ saleId }) => saleId);

const jobs = () => venue.db.select({ id: printJobs.id, kind: printJobs.kind }).from(printJobs);

/** The kinds of job queued since `before` was read, in order of name. */
async function kindsSince(before: { id: string }[]): Promise<string[]> {
  const known = new Set(before.map(({ id }) => id));
  return (await jobs())
    .filter(({ id }) => !known.has(id))
    .map(({ kind }) => kind)
    .sort();
}

/** `act` is admitted and the invoice of the bill `billOf` names is emailed once, with no receipt or
 * invoice queued to print. */
async function admittedAndEmailed(
  act: () => Promise<Answer>,
  billOf: string | ((answer: Answer) => string),
): Promise<Answer> {
  const before = await jobs();
  const answer = await act();
  expect(answer.status, JSON.stringify(answer.json)).toBe(200);
  const sale = await saleOf(typeof billOf === "string" ? billOf : billOf(answer));
  expect(await emailsOf([sale!.id])).toEqual([originalEmail(sale!.id)]);
  expect((await jobs()).filter(({ kind }) => kind === "document")).toEqual(
    before.filter(({ kind }) => kind === "document"),
  );
  return answer;
}

describe("paying a bill on a device that cannot print receipts", () => {
  it("refuses cash for the whole bill, and takes it once the receipt is emailed", async () => {
    const { tabId } = await seatedWith(venue, "House salad");
    await refusedWithNothingDone(() => pay(tabId, "12.00"));
    await chooseEmail(tabId);
    await admittedAndEmailed(() => pay(tabId, "12.00"), tabId);
  });

  it("refuses a reader card before asking for it, and takes it once the receipt is emailed", async () => {
    const { tabId } = await seatedWith(venue, "House salad");
    const path = `/api/working-orders/${tabId}/payments`;
    await refusedWithNothingDone(() => post(path, byReader("12.00")));
    await chooseEmail(tabId);
    await admittedAndEmailed(() => post(path, byReader("12.00")), tabId);
  });

  it("refuses a payment of part of a bill with no receipt yet, and takes it once one is emailed", async () => {
    const { tabId } = await seatedWith(venue, "House salad");
    await refusedWithNothingDone(() => pay(tabId, "5.00"));
    await chooseEmail(tabId);
    expect((await pay(tabId, "5.00")).status).toBe(200);
    await admittedAndEmailed(() => pay(tabId, "7.00"), tabId);
  });

  it("takes money on a bill whose receipt was already printed on another device", async () => {
    const party = await seatedWith(venue, "House salad");
    const { editorVersion, draftId, draftRevision } = await inTx(venue, (tx) =>
      readBillEditState(tx, party.tabId),
    );
    const printed = await send(
      venue.app,
      venue.cookie2,
      "POST",
      `/api/parties/${party.partyId}/end-meal`,
      {
        billId: party.tabId,
        expectedPartyRevision: party.revision,
        expectedEdits: [{ billId: party.tabId, editorVersion, draftId, draftRevision }],
        submissionId: randomUUID(),
        printAnyway: true,
      },
    );
    expect(printed.status, JSON.stringify(printed.json)).toBe(200);

    const paid = await cashPayment(venue, venue.cookie, party.tabId, "12.00");

    expect(paid.status, JSON.stringify(paid.json)).toBe(200);
    expect(paid.json).toMatchObject({ balance: { status: "settled" } });
  });

  it("answers a resend as the first request did, after the device has lost its printer", async () => {
    await withPrinter(true);
    const { tabId } = await seatedWith(venue, "House salad");
    const path = `/api/working-orders/${tabId}/payments`;
    const body = cashBody("12.00");
    const first = await post(path, body);
    expect(first.status, JSON.stringify(first.json)).toBe(200);
    await withPrinter(false);

    const again = await post(path, body);

    expect(again.status, JSON.stringify(again.json)).toBe(200);
    expect(again.json.invoice).toEqual(first.json.invoice);
    expect(again.json).toMatchObject({ outcome: "received", balance: { status: "settled" } });
    expect((again.json.payment as { id: string }).id).toBe(
      (first.json.payment as { id: string }).id,
    );
  });

  it("refuses a Counter sale, and takes a kept one whose receipt is emailed", async () => {
    const counter = (id: string, extra: Record<string, unknown> = {}) =>
      post(`/api/working-orders/${id}/payments`, {
        dining: "eat_in",
        submissionId: id,
        kind: "share",
        shareOf: 1,
        method: "cash",
        tendered: "18.00",
        basket: {
          lines: [{ menuItemId: venue.offerFor("Tarta"), quantity: "1" }],
          zoneId: counterZone,
          ...extra,
        },
      });
    await refusedWithNothingDone(() => counter(randomUUID()));

    const id = randomUUID();
    await parkOrder({ db: venue.db }, venue.cfg, {
      id,
      lines: [{ menuItemId: venue.offerFor("Tarta"), quantity: "1" }],
      zoneId: counterZone,
      operatorId: venue.operatorId,
    });
    const revision = async () => (await orderOf(id)).revision;
    const keptAt = await revision();
    await refusedWithNothingDone(() => counter(id, { revision: keptAt }));
    await chooseEmail(id);
    const chosenAt = await revision();
    await admittedAndEmailed(() => counter(id, { revision: chosenAt }), id);
  });

  it.each([{}, { ownReceipt: true }])(
    "refuses the Counter's close of an order that costs nothing, with %j",
    async (asked) => {
      const id = randomUUID();
      const tarta = { menuItemId: venue.offerFor("Tarta"), quantity: "1" };
      await parkOrder({ db: venue.db }, venue.cfg, {
        id,
        lines: [tarta],
        zoneId: counterZone,
        operatorId: venue.operatorId,
      });
      const [line] = await inTx(venue, (tx) =>
        tx
          .update(workingOrderLines)
          .set({ unitPriceGross: 0, lineTotal: 0 })
          .where(eq(workingOrderLines.workingOrderId, id))
          .returning(),
      );
      const lines = [{ ...tarta, workingOrderLineId: line!.id }];
      const close = async () =>
        post(`/api/working-orders/${id}/payments`, {
          dining: "eat_in",
          submissionId: id,
          kind: "share",
          shareOf: 1,
          ...handKeyed,
          basket: { lines, zoneId: counterZone, revision: (await orderOf(id)).revision },
          ...asked,
        });
      await refusedWithNothingDone(close);
      await chooseEmail(id);
      const { json } = await admittedAndEmailed(close, id);
      expect(json).toMatchObject({ balance: { total: "0.00" } });
    },
  );

  it("queues the same drawer job for an emailed receipt as for a printed one, and no paper", async () => {
    await withPrinter(true);
    const kindsFor = async (choose: boolean) => {
      const { tabId } = await seatedWith(venue, "House salad");
      if (choose) await chooseEmail(tabId);
      const before = await jobs();
      expect((await pay(tabId, "12.00")).status).toBe(200);
      return kindsSince(before);
    };
    expect(await kindsFor(false)).toEqual(["drawer"]);
    expect(await kindsFor(true)).toEqual(["drawer"]);
  });
});

describe("Pay for items on a device that cannot print receipts", () => {
  const cash = { method: "cash", entry: undefined, tendered: "18.00" };
  const invoice = { delivery: EMAIL };

  it.each([
    ["cash", cash],
    ["a hand-keyed card", { entry: undefined }],
    ["a reader card", {}],
  ])("refuses %s, and takes it with the receipt emailed, once", async (_name, how) => {
    const { tabId } = await seatedWith(venue, "House salad", "Tarta");
    await refusedWithNothingDone(() => items(tabId, how));
    const submissionId = randomUUID();
    const body = { ...(await tartaByReaderBody(venue, tabId)), ...how, invoice, submissionId };
    const ask = () => post(`/api/working-orders/${tabId}/item-payments`, body);

    const paid = await admittedAndEmailed(ask, (answer) => answer.json.billId as string);

    expect((await emailsOf([(await saleOf(tabId))?.id ?? ""])).length).toBe(0);
    const before = await tableSnapshot(venue.db);
    expect(await ask()).toEqual(withoutRefundNeeds(paid));
    expect(await tableSnapshot(venue.db)).toEqual(before);
  });

  it("refuses a document type named with the email for items that do not start as a full invoice", async () => {
    const { tabId } = await seatedWith(venue, "House salad", "Tarta");
    await refusedWithNothingDone(
      () => items(tabId, { invoice: { invoiceType: "F2", delivery: EMAIL } }),
      { status: 400, json: { code: "management.request_invalid", params: { field: "invoice" } } },
    );
  });
});

describe("a payment with its own receipt on a device that cannot print receipts", () => {
  it("refuses a plain receipt, and takes a full invoice sent by email", async () => {
    const { tabId } = await seatedWith(venue, "House salad");
    await refusedWithNothingDone(() => pay(tabId, "5.00", { ownReceipt: true }));

    const paid = await pay(tabId, "5.00", {
      ownReceipt: true,
      invoice: { invoiceType: "F1", recipient: ACME, delivery: EMAIL },
    });

    expect(paid.status, JSON.stringify(paid.json)).toBe(200);
    const [advance] = await venue.db
      .select({ id: sales.id })
      .from(sales)
      .where(eq(sales.counterpartyTaxId, CUSTOMER_TAX_ID));
    expect(await emailsOf([advance!.id])).toEqual([originalEmail(advance!.id)]);
  });

  const emailed = { ownReceipt: true, invoice: { invoiceType: "F2", delivery: EMAIL } };

  it.each([
    ["cash", {}, ["drawer"]],
    ["a hand-keyed card", handKeyed, ["drawer"]],
    ["a reader card", reader, []],
  ])("refuses %s, and emails the payer's plain receipt once", async (_name, how, drawer) => {
    const { tabId } = await seatedWith(venue, "House salad");
    const body = (extra: Record<string, unknown>) => cashBody("5.00", { ...how, ...extra });
    const path = `/api/working-orders/${tabId}/payments`;
    /** `act`'s answer, the kinds of job it queues, and the one receipt it issues. */
    const taken = async (act: () => Promise<Answer>) => {
      const [queued, issued] = [await jobs(), await advances(tabId)];
      const answer = await act();
      expect(answer.status, JSON.stringify(answer.json)).toBe(200);
      expect(answer.json).toMatchObject({ outcome: "received" });
      const fresh = (await advances(tabId)).filter((id) => !issued.includes(id));
      expect(fresh).toHaveLength(1);
      return { answer, kinds: await kindsSince(queued), saleId: fresh[0]! };
    };
    await withPrinter(true);
    const printed = await taken(() => post(path, body({ ownReceipt: true })));
    expect(printed.kinds).toEqual(["document", ...drawer]);
    await withPrinter(false);
    if (how === reader) await chooseEmail(tabId);
    await refusedWithNothingDone(() => post(path, body({ ownReceipt: true })));
    const sent = body(emailed);

    const receipt = await taken(() => post(path, sent));

    expect(receipt.kinds).toEqual(drawer);
    expect(await emailsOf([receipt.saleId])).toEqual([originalEmail(receipt.saleId)]);
    const before = await tableSnapshot(venue.db);
    const asked = venue.card.collectCalls.length;
    expect(await post(path, sent)).toEqual(withoutRefundNeeds(receipt.answer));
    expect(await tableSnapshot(venue.db)).toEqual(before);
    expect(venue.card.collectCalls.length).toBe(asked);
  });

  const PAYER = { medium: "email", recipient: "payer@example.test" };
  const payersOwn = { ownReceipt: true, invoice: { invoiceType: "F2", delivery: PAYER } };

  /** A reader card for `body` whose collect waits: its answer, and its release. */
  async function heldCard(tabId: string, cookie: string, body: Record<string, unknown>) {
    const release = venue.card.holdNextCollect();
    const calls = venue.card.collectCalls.length;
    const answer = send(app, cookie, "POST", `/api/working-orders/${tabId}/payments`, body);
    await vi.waitFor(() => expect(venue.card.collectCalls.length).toBe(calls + 1));
    return async () => {
      release();
      const { status, json } = await answer;
      expect(status, JSON.stringify(json)).toBe(200);
    };
  }

  it("refuses a reader card for part of the bill until the bill's receipt is emailed too, as it may finish last", async () => {
    const { tabId } = await seatedWith(venue, "House salad");
    const body = { ...byReader("5.00"), ...payersOwn };
    await refusedWithNothingDone(() => post(`/api/working-orders/${tabId}/payments`, body));
    await chooseEmail(tabId);
    const finish = await heldCard(tabId, venue.cookie, body);
    expect((await cashPayment(venue, venue.cookie2, tabId, "7.00")).status).toBe(200);

    await finish();

    const [own] = await advances(tabId);
    expect(await emailsOf([own!])).toEqual([originalEmail(own!, PAYER.recipient)]);
    const bill = (await saleOf(tabId))!.id;
    expect(await emailsOf([bill])).toEqual([originalEmail(bill)]);
  });

  it("refuses a reader card for the whole bill until both receipts are emailed, as it may complete for less", async () => {
    const { tabId } = await seatedWith(venue, "House salad");
    const path = `/api/working-orders/${tabId}/payments`;
    const body = { ...byReader("12.00"), ...payersOwn };
    await refusedWithNothingDone(() => post(path, body));
    await chooseEmail(tabId);
    await refusedWithNothingDone(() => post(path, { ...byReader("12.00"), ownReceipt: true }));
    venue.card.crashNextCollect("captured");
    expect((await post(path, body)).status).toBe(500);
    const [card] = await venue.db.select().from(payments).where(eq(payments.workingOrderId, tabId));

    await inTx(venue, async (tx) => {
      await recordRefund(tx, {
        provider: card!.provider,
        paymentRef: card!.paymentRef,
        amount: decimal("2.00"),
        providerRefundRef: "outside-return",
      });
      await completeBillPayment(
        tx,
        {
          db: venue.db,
          backend: venue.backend,
          clock: venue.clock,
          admission: testTradingAdmission(),
        },
        venue.cfg,
        card!.billPaymentId!,
        new Date(),
        {
          attestation: { attestedBy: venue.adminId, note: "Confirmed net" },
          confirmedNet: { applied: decimal("10.00"), tip: decimal("0.00") },
        },
      );
    });

    const [own] = await advances(tabId);
    expect(await emailsOf([own!])).toEqual([originalEmail(own!, PAYER.recipient)]);
    expect(await saleOf(tabId)).toBeUndefined();
  });

  it("takes cash for the whole bill with only the bill's receipt emailed, as it issues no other", async () => {
    const { tabId } = await seatedWith(venue, "House salad");
    const whole = () => pay(tabId, "12.00", { ownReceipt: true });
    await refusedWithNothingDone(whole);
    await chooseEmail(tabId);

    await admittedAndEmailed(whole, tabId);

    expect(await advances(tabId)).toEqual([]);
  });

  it("needs only the payer's receipt emailed for cash for all that is owed but a card still pending", async () => {
    const { tabId } = await seatedWith(venue, "House salad");
    const finish = await heldCard(tabId, venue.cookie2, byReader("7.00"));
    try {
      await refusedWithNothingDone(() => pay(tabId, "5.00", { ownReceipt: true }));

      const paid = await pay(tabId, "5.00", payersOwn);

      expect(paid.status, JSON.stringify(paid.json)).toBe(200);
      const [own] = await advances(tabId);
      expect(await emailsOf([own!])).toEqual([originalEmail(own!, PAYER.recipient)]);
    } finally {
      await finish();
    }
  });

  it("refuses to send the payer's plain receipt to an A4 printer", async () => {
    const { tabId } = await seatedWith(venue, "House salad");
    const delivery = { medium: "a4", pagePrinterId: a4PrinterId };
    await refusedWithNothingDone(
      () => pay(tabId, "5.00", { ownReceipt: true, invoice: { invoiceType: "F2", delivery } }),
      INVALID_MEDIUM,
    );
  });

  it("refuses one that also pays the bill off while only the payer's own choice is emailed", async () => {
    const { tabId } = await seatedWith(venue, "House salad");
    const own = {
      ownReceipt: true,
      invoice: { invoiceType: "F1", recipient: ACME, delivery: EMAIL },
    };
    await refusedWithNothingDone(() => pay(tabId, "12.00", own));
    await chooseEmail(tabId);
    await admittedAndEmailed(() => pay(tabId, "12.00", own), tabId);
  });

  it("does not take the email chosen for the rest of the bill", async () => {
    const { tabId } = await seatedWith(venue, "House salad");
    await chooseEmail(tabId);
    await refusedWithNothingDone(() => pay(tabId, "5.00", { ownReceipt: true }));
    await withPrinter(true);

    const paid = await pay(tabId, "5.00", { ownReceipt: true });

    expect(paid.status, JSON.stringify(paid.json)).toBe(200);
  });
});

describe("a device that takes payments but not orders and cannot print receipts", () => {
  /** A table's bill, opened and set for `customer`'s full invoice if one is given while the till
   * took orders. */
  async function billFor(dishes: ("House salad" | "Tarta")[], customer?: typeof ACME) {
    const { tabId } = await seatedWith(venue, ...dishes);
    if (customer !== undefined) {
      const chosen = await putChoice(tabId, { invoiceType: "F1", recipient: customer });
      expect(chosen.status, JSON.stringify(chosen.json)).toBe(200);
    }
    await withActions(PAYING);
    return tabId;
  }

  const NOT_ORDERS = {
    status: 403,
    json: { code: "device.forbidden_action", params: { action: "take-orders" } },
  };

  it.each([
    ["cash", {}],
    ["a hand-keyed card", handKeyed],
    ["a reader card", reader],
  ])("takes %s once the bill's receipt is set there to be emailed", async (_name, how) => {
    const tabId = await billFor(["House salad"]);
    const whole = () => pay(tabId, "12.00", how);
    await refusedWithNothingDone(whole);
    const before = await orderOf(tabId);

    const chosen = await putChoice(tabId, { delivery: EMAIL });

    expect(chosen).toEqual({ status: 200, json: { revision: before.revision + 1 } });
    expect(await orderOf(tabId)).toEqual({
      ...before,
      revision: before.revision + 1,
      invoiceDelivery: { ...EMAIL, personId: venue.operatorId },
    });
    await admittedAndEmailed(whole, tabId);
  });

  it("changes how a full invoice is sent, keeping its customer", async () => {
    const tabId = await billFor(["House salad"], ACME);
    const before = await orderOf(tabId);
    expect(before).toMatchObject({ invoiceType: "F1", recipientTaxId: CUSTOMER_TAX_ID });

    expect((await putChoice(tabId, { delivery: EMAIL })).status).toBe(200);

    expect(await orderOf(tabId)).toEqual({
      ...before,
      revision: before.revision + 1,
      invoiceDelivery: { ...EMAIL, personId: venue.operatorId },
    });
  });

  it.each([
    ["the document type", { invoiceType: "F1", recipient: ACME, delivery: EMAIL }],
    ["a document type that is already the bill's", { invoiceType: "F2", delivery: EMAIL }],
    ["the customer alone", { recipient: ACME, delivery: EMAIL }],
    ["no customer", { recipient: null, delivery: EMAIL }],
    ["nothing to change", {}],
  ])("refuses %s named in the bill's choice", async (_name, choice) => {
    const tabId = await billFor(["House salad"]);
    await refusedWithNothingDone(() => putChoice(tabId, choice), NOT_ORDERS);
  });

  it("refuses to send a plain receipt to an A4 printer", async () => {
    const tabId = await billFor(["House salad", "Tarta"]);
    const delivery = { medium: "a4", pagePrinterId: a4PrinterId };
    await refusedWithNothingDone(() => putChoice(tabId, { delivery }), INVALID_MEDIUM);
    await refusedWithNothingDone(
      () => pay(tabId, "5.00", { ownReceipt: true, invoice: { delivery } }),
      INVALID_MEDIUM,
    );
    await refusedWithNothingDone(() => items(tabId, { invoice: { delivery } }), INVALID_MEDIUM);
  });

  it("emails a payer's own receipt, and refuses it naming a document type", async () => {
    const tabId = await billFor(["House salad"]);
    const own = (invoice: unknown) => pay(tabId, "5.00", { ownReceipt: true, invoice });
    await refusedWithNothingDone(() => own({ invoiceType: "F2", delivery: EMAIL }), NOT_ORDERS);

    const paid = await own({ delivery: EMAIL });

    expect(paid.status, JSON.stringify(paid.json)).toBe(200);
    const [receipt] = await advances(tabId);
    expect(await emailsOf([receipt!])).toEqual([originalEmail(receipt!)]);
    expect(await customerOf(receipt!)).toBeNull();
  });

  it("emails a payer's own full invoice to the bill's customer", async () => {
    const tabId = await billFor(["House salad"], ACME);

    const paid = await pay(tabId, "5.00", { ownReceipt: true, invoice: { delivery: EMAIL } });

    expect(paid.status, JSON.stringify(paid.json)).toBe(200);
    const [invoice] = await advances(tabId);
    expect(await emailsOf([invoice!])).toEqual([originalEmail(invoice!)]);
    expect(await customerOf(invoice!)).toBe(CUSTOMER_TAX_ID);
  });

  it("emails the receipt of Pay for items, and refuses it naming a document type", async () => {
    const tabId = await billFor(["House salad", "Tarta"]);
    const typed = { invoiceType: "F2", delivery: EMAIL };
    await refusedWithNothingDone(() => items(tabId, { invoice: typed }), NOT_ORDERS);

    const paid = await admittedAndEmailed(
      () => items(tabId, { invoice: { delivery: EMAIL } }),
      (answer) => answer.json.billId as string,
    );

    expect(await orderOf(paid.json.billId as string)).toMatchObject({ invoiceType: "F2" });
    expect((await orderOf(tabId)).invoiceDelivery).toBeNull();
  });
});

describe("Pay later on a device that cannot print receipts", () => {
  const kit = () => deferredCloseKit(venue, counterZone);
  const bodyFor = async (...asked: Parameters<ReturnType<typeof kit>["requestFor"]>) =>
    // The route takes the bill from its path.
    ({ ...(await kit().requestFor(...asked)), id: undefined });
  const close = async (billId: string, partyId: string, over: Record<string, unknown> = {}) => {
    const body = await bodyFor(billId, "12.00", partyId, over);
    return { body, send: () => post(`/api/working-orders/${billId}/close-deferred`, body) };
  };

  it("refuses, then closes with the receipt emailed, and answers a resend alike", async () => {
    const { tabId, partyId } = await seatedWith(venue, "House salad");
    const refused = await close(tabId, partyId);
    await refusedWithNothingDone(refused.send);
    await chooseEmail(tabId);
    const emailed = await close(tabId, partyId, { delivery: EMAIL });

    const first = await admittedAndEmailed(emailed.send, tabId);

    expect((await emailed.send()).json).toEqual(first.json);
  });

  it("closes a bill whose receipt was already issued", async () => {
    const billId = await kit().counterOrder("placed", true);
    const body = await bodyFor(billId, "18.00", null);

    const closed = await post(`/api/working-orders/${billId}/close-deferred`, body);

    expect(closed.status, JSON.stringify(closed.json)).toBe(200);
  });
});

describe("Print the bill with the receipt set to be emailed", () => {
  it("emails it and queues no paper, on a device that can print", async () => {
    await withPrinter(true);
    const party = await seatedWith(venue, "House salad");
    await chooseEmail(party.tabId);
    const { editorVersion, draftId, draftRevision } = await inTx(venue, (tx) =>
      readBillEditState(tx, party.tabId),
    );
    await admittedAndEmailed(
      () =>
        post(`/api/parties/${party.partyId}/end-meal`, {
          billId: party.tabId,
          expectedPartyRevision: party.revision,
          expectedEdits: [{ billId: party.tabId, editorVersion, draftId, draftRevision }],
          submissionId: randomUUID(),
          printAnyway: true,
        }),
      party.tabId,
    );
  });
});

describe("Make a full invoice on a device that cannot print receipts", () => {
  it.each([
    ["receipt paper", () => ({ medium: "receipt" })],
    ["A4", () => ({ medium: "a4", pagePrinterId: a4PrinterId })],
    ["no delivery named", () => undefined],
  ])("refuses %s, and issues it by email", async (_name, delivery) => {
    const { tabId } = await seatedWith(venue, "House salad");
    await chooseEmail(tabId);
    expect((await pay(tabId, "12.00")).status).toBe(200);
    const receipt = (await saleOf(tabId))!.id;
    const swap = (chosen: unknown) =>
      post(`/api/transactions/${receipt}/full-invoice`, { recipient: ACME, delivery: chosen });

    await refusedWithNothingDone(() => swap(delivery()));
    const made = await swap(EMAIL);

    expect(made.status, JSON.stringify(made.json)).toBe(200);
    const { invoiceSaleId, creditSaleId } = made.json as Record<string, string>;
    expect(await emailsOf([invoiceSaleId!])).toEqual([originalEmail(invoiceSaleId!)]);
    expect(await emailsOf([creditSaleId!])).toEqual([originalEmail(creditSaleId!)]);
    expect(
      await venue.db
        .select({ id: printJobs.id })
        .from(printJobs)
        .where(
          and(
            inArray(printJobs.saleId, [invoiceSaleId!, creditSaleId!]),
            ne(printJobs.kind, "drawer"),
          ),
        ),
    ).toEqual([]);
  });
});

describe("Make a full invoice on a device whose receipt printer is switched off", () => {
  it.each([
    ["receipt paper", () => ({ medium: "receipt" }), () => printerId],
    ["A4", () => ({ medium: "a4", pagePrinterId: a4PrinterId }), () => a4PrinterId],
  ])("queues the invoice on %s and the credit for it to print, once", async (_name, way, on) => {
    await withPrinter(true);
    const { tabId } = await seatedWith(venue, "House salad");
    expect((await pay(tabId, "12.00")).status).toBe(200);
    const switchPrinter = (active: boolean) =>
      venue.db.update(printers).set({ active }).where(eq(printers.id, printerId));
    onTestFinished(async () => void (await switchPrinter(true)));
    await switchPrinter(false);

    const made = await post(`/api/transactions/${(await saleOf(tabId))!.id}/full-invoice`, {
      recipient: ACME,
      delivery: way(),
    });

    expect(made.status, JSON.stringify(made.json)).toBe(200);
    const { invoiceSaleId, creditSaleId } = made.json as Record<string, string>;
    const queued = async () =>
      venue.db
        .select({ saleId: printJobs.saleId, printerId: printJobs.printerId })
        .from(printJobs)
        .where(inArray(printJobs.saleId, [invoiceSaleId!, creditSaleId!]))
        .orderBy(sql`rowid`);
    const once = [
      { saleId: invoiceSaleId, printerId: on() },
      { saleId: creditSaleId, printerId },
    ];
    expect(await queued()).toEqual(once);
    await switchPrinter(true);
    await printOwedTickets(
      { db: venue.db, backend: venue.backend, cfg: venue.cfg, log: () => {} },
      new Date(Date.now() + 11 * 60_000),
    );
    expect(await queued()).toEqual(once);
  });
});
