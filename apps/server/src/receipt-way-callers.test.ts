import { randomUUID } from "node:crypto";
import { eq, inArray, ne, and } from "drizzle-orm";
import { beforeEach, describe, expect, it } from "vitest";
import {
  deviceProfiles,
  devices,
  invoiceDeliveries,
  printJobs,
  sales,
  taxpayer,
  workingOrders,
} from "@waitron/db";
import { insertA4Printer } from "@waitron/db/testing/printers.js";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { manifestSets, migrationOptionsFor } from "@waitron/migrations";
import type { Hono } from "hono";
import { readBillEditState } from "./bill-editing.js";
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
import { tableSnapshot } from "./testing/table-snapshot.js";
import { offerProducts } from "./testing/zone-offers.js";
import { parkOrder } from "./working-order-open.js";
import "./errors.js";

/** Every payment here is taken on the venue's first till, which has no receipt printer. */
let venue: BillVenue;
let app: Hono;
let counterZone: string;
let a4PrinterId: string;
let printerId: string;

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
      const profileId = device!.deviceProfileId!;
      await tx
        .update(deviceProfiles)
        .set({
          capabilities: [
            ...BASIC_ACTIONS,
            "integrated-card-payment",
            "open-cash-drawer",
            "take-cash",
            "print-receipt",
            "close-deferred",
          ],
        })
        .where(eq(deviceProfiles.id, profileId));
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

beforeEach(() => withPrinter(false));

const PRINTER_REQUIRED = {
  status: 409,
  json: { code: "receipt.printer_required", params: {} },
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

const byReader = (amount: string) => ({
  ...cashBody(amount),
  method: "card",
  entry: "reader",
  tendered: undefined,
});

/** Sets how the bill's receipt goes, as Pay's email field will. */
async function chooseEmail(billId: string, invoiceType: "F1" | "F2" = "F2"): Promise<void> {
  const [order] = await venue.db.select().from(workingOrders).where(eq(workingOrders.id, billId));
  const chosen = await send(
    app,
    venue.cookie,
    "PUT",
    `/api/working-orders/${billId}/invoice-choice`,
    {
      revision: order!.revision,
      expectedEdit: await inTx(venue, (tx) => readBillEditState(tx, billId)),
      invoiceType,
      recipient: invoiceType === "F1" ? ACME : null,
      delivery: EMAIL,
    },
  );
  expect(chosen.status, JSON.stringify(chosen.json)).toBe(200);
}

/** `act` is refused, having written nothing (no sale, payment, print or drawer job) and asked no
 * reader for a card. */
async function refusedWithNothingDone(act: () => Promise<Answer>): Promise<void> {
  const before = await tableSnapshot(venue.db);
  const asked = venue.card.collectCalls.length;
  expect(await act()).toEqual(PRINTER_REQUIRED);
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

const originalEmail = (saleId: string) => ({
  saleId,
  medium: "email",
  recipient: "guest@example.test",
  designation: "original",
  status: "queued",
  personId: venue.operatorId,
});

async function saleOf(billId: string) {
  const [sale] = await venue.db.select().from(sales).where(eq(sales.workingOrderId, billId));
  return sale;
}

const jobs = () => venue.db.select({ kind: printJobs.kind }).from(printJobs);

/** `act` is admitted and `billId`'s invoice is emailed once, with no print or drawer job queued. */
async function admittedAndEmailed(
  act: () => Promise<Answer>,
  billOf: string | ((answer: Answer) => string),
): Promise<Answer> {
  const before = await jobs();
  const answer = await act();
  expect(answer.status, JSON.stringify(answer.json)).toBe(200);
  const sale = await saleOf(typeof billOf === "string" ? billOf : billOf(answer));
  expect(await emailsOf([sale!.id])).toEqual([originalEmail(sale!.id)]);
  // This till's cash drawer printer is the receipt printer's own assignment, still in place.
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
    const revision = async () =>
      (await venue.db.select().from(workingOrders).where(eq(workingOrders.id, id)))[0]!.revision;
    const keptAt = await revision();
    await refusedWithNothingDone(() => counter(id, { revision: keptAt }));
    await chooseEmail(id);
    const chosenAt = await revision();
    await admittedAndEmailed(() => counter(id, { revision: chosenAt }), id);
  });

  it("queues the same drawer job for an emailed receipt as for a printed one, and no paper", async () => {
    await withPrinter(true);
    const kindsFor = async (choose: boolean) => {
      const { tabId } = await seatedWith(venue, "House salad");
      if (choose) await chooseEmail(tabId);
      const before = (await jobs()).length;
      expect((await pay(tabId, "12.00")).status).toBe(200);
      return (await jobs()).slice(before).map(({ kind }) => kind);
    };
    expect(await kindsFor(false)).toEqual(["drawer"]);
    expect(await kindsFor(true)).toEqual(["drawer"]);
  });
});

describe("Pay for items on a device that cannot print receipts", () => {
  const items = async (tabId: string, over: Record<string, unknown> = {}): Promise<Answer> => {
    const reader = await tartaByReaderBody(venue, tabId);
    return post(`/api/working-orders/${tabId}/item-payments`, { ...reader, ...over });
  };
  const cash = { method: "cash", entry: undefined, tendered: "18.00" };
  const invoice = { invoiceType: "F2", delivery: EMAIL };

  it.each([
    ["cash", cash],
    ["a reader card", {}],
  ])("refuses %s, and takes it with the receipt emailed", async (_name, how) => {
    const { tabId } = await seatedWith(venue, "House salad", "Tarta");
    await refusedWithNothingDone(() => items(tabId, how));
    await admittedAndEmailed(
      () => items(tabId, { ...how, invoice }),
      (answer) => answer.json.billId as string,
    );
    expect((await emailsOf([(await saleOf(tabId))?.id ?? ""])).length).toBe(0);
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

  it("refuses a plain receipt sent by email, which its payment cannot store", async () => {
    const { tabId } = await seatedWith(venue, "House salad");
    const before = await tableSnapshot(venue.db);

    expect(
      await pay(tabId, "5.00", {
        ownReceipt: true,
        invoice: { invoiceType: "F2", delivery: EMAIL },
      }),
    ).toEqual({
      status: 400,
      json: { code: "management.request_invalid", params: { field: "delivery" } },
    });
    expect(await tableSnapshot(venue.db)).toEqual(before);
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
