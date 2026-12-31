import { sql } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import { readWaitingCustomers } from "@waitron/core";
import { printJobs, taxpayer } from "@waitron/db";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { FISCAL_PERMISSIONS } from "@waitron/fiscal-verifactu/src/permissions.js";
import * as records from "@waitron/fiscal-verifactu/test/invoice-records.js";
import { registerModulePermissions } from "@waitron/identity";
import { manifestSets, migrationOptionsFor } from "@waitron/migrations";
import { saleId as brandSaleId } from "@waitron/shared";
import { readReopenedInvoices } from "./reopened-choices.js";
import {
  answeredBill,
  customer,
  pressOnPage,
  saladOff,
  settlesAt,
  type Document,
} from "./testing/answered-bill.js";
import { inTx, send } from "./testing/bill-venue.js";
import { seedUnserved } from "./testing/kept-cancelled-dish.js";
import { cancelItemHttp, cancelReasonId } from "./testing/cancel-line.js";
import { setFreshManagementSignIn } from "./testing/fresh-management-sign-in.js";
import * as gb from "./testing/full-invoice-give-back.js";
import { newDayCloseJob } from "./testing/day-close-job.js";
import { adminSessionOf, fileCorrectiveOf } from "./testing/invoice-correction.js";
import { provisionOrderVenue, type OrderVenue } from "./testing/order-venue.js";
import * as fixture from "./testing/split-after-print-fixture.js";
import { storeWaitingCustomer } from "./waiting-customer.js";

let venue: OrderVenue;
let sessionId: string;
let admin: string;

useVenueDb({
  resetPerTest: false,
  migrations: migrationOptionsFor(manifestSets(), null),
  timeoutMs: 60_000,
  setup: async (db) => {
    registerModulePermissions(FISCAL_PERMISSIONS);
    venue = await provisionOrderVenue(db, { printReceipts: true });
    sessionId = await adminSessionOf(venue);
    await inTx(venue, async (tx) => {
      await tx.update(taxpayer).set({ taxpayerDomicile: "Calle Fiscal 8, Madrid" });
      await setFreshManagementSignIn(tx, venue.adminDashboard);
      await gb.setReceiptContact(tx, "dining@example.test");
      admin = await gb.adminTillCookie(tx, venue);
    });
  },
});

const WRONG = customer(gb.CUSTOMER_TAX_ID);
const SECOND_WRONG = customer("B99999997");
const RIGHT = customer("B65410011");
const NEXT = customer("A58818501", "Lighthouse Supplies SA");
const RIGHT_NAME = customer(gb.CUSTOMER_TAX_ID, "Harbour Foods SL");

/** AEAT's answer 1239 to a customer it does not know, by tax number or by name. */
const unknownNumber = ({ taxId }: Document) =>
  taxId === WRONG.taxId || taxId === SECOND_WRONG.taxId ? 1239 : undefined;
const OLD_ADDRESS = { medium: "email" as const, recipient: "wrong@example.test" };
const unknownName = ({ name }: Document) => (name === WRONG.legalName ? 1239 : undefined);

const invoiced = (fromReceipt: boolean, refuses: (sale: Document) => number | undefined) =>
  answeredBill({ venue, admin }, fromReceipt, refuses);

const post = (path: string, body: object, cookie = admin, app = venue.app) =>
  send(app, cookie, "POST", path, body);

describe.each([
  ["paid as a full invoice", false],
  ["made from an accepted receipt", true],
])("Change customer on a refused invoice of 42.00, %s", (_, fromReceipt) => {
  it("files one updated invoice for 42.00 to the right number, and ends the case", async () => {
    const bill = await invoiced(fromReceipt, unknownNumber);
    await bill.answer();
    expect(await bill.holds()).toBe("0.00");
    expect(await bill.open()).toEqual({ cases: 1, alerts: 0 });
    expect((await bill.form()).neverMoves).toBe(true);
    expect(await bill.change(RIGHT)).toBe("details");
    const updated = bill.newest();
    const rectifiedAmount = { base: "0.00", vat: "0.00" };
    const sums = { kind: "R4", correctionKind: "S", total: "42.00", vatTotal: "3.82" };
    const corrects = [{ number: bill.filed(bill.saleId).number }];
    expect(bill.filed(updated)).toMatchObject({ ...sums, rectifiedAmount, corrects });
    expect(records.filedRecipientsOf(venue.db, updated)).toMatchObject([{ taxId: RIGHT.taxId }]);
    expect(await bill.open()).toEqual({ cases: 0, alerts: 0 });
    await settlesAt(bill, "42.00");
    expect(await bill.form()).not.toHaveProperty("neverMoves");
    expect(await bill.change(NEXT)).toBe("reissued");
    await settlesAt(bill, "42.00");
    await fixture.reopenInPlace(venue, bill.tabId, { cookie: admin });
    const named = await inTx(venue, (tx) => readReopenedInvoices(tx, [bill.tabId]));
    expect(named.get(bill.tabId)!.recipientTaxId).toBe(NEXT.taxId);
  });

  it("files 42.00 after a second wrong number, naming the first updated invoice", async () => {
    const bill = await invoiced(fromReceipt, unknownNumber);
    await bill.answer();
    expect(await bill.change(SECOND_WRONG)).toBe("details");
    const { number } = bill.filed(bill.newest());
    expect(await bill.change(RIGHT)).toBe("customer_change.unanswered");
    await bill.answer();
    expect(await bill.change(RIGHT)).toBe("details");
    expect(bill.filed(bill.newest())).toMatchObject({ corrects: [{ number }] });
    await settlesAt(bill, "42.00");
  });

  it("files 30.00 after a refund of 12.00 and a wrong name, once AEAT answered the refund", async () => {
    const bill = await invoiced(fromReceipt, unknownName);
    await bill.answer();
    await fileCorrectiveOf(venue, brandSaleId(bill.saleId), "12.00", sessionId);
    expect(await bill.open()).toEqual({ cases: 1, alerts: 0 });
    expect((await bill.form()).refusal).toEqual({ code: "customer_change.unanswered" });
    expect(await bill.change(RIGHT_NAME)).toBe("customer_change.unanswered");
    await bill.answer();
    expect(await bill.change(RIGHT_NAME)).toBe("details");
    await settlesAt(bill, "30.00");
  });

  it.each([
    ["another customer", RIGHT, unknownNumber],
    ["a name put right", RIGHT_NAME, unknownName],
  ])("waits on the reopened bill, a dish off, then files 30.00: %s", async (_, to, refuses) => {
    const bill = await invoiced(fromReceipt, refuses);
    await bill.answer();
    await saladOff({ venue, admin }, bill.tabId);
    const { length } = bill.documents();
    expect(await bill.form()).not.toHaveProperty("refusal");
    expect(await bill.change(to)).toBe("waiting");
    const waiting = await inTx(venue, (tx) => readWaitingCustomers(tx, [bill.tabId]));
    expect(waiting.get(bill.tabId)).toMatchObject({ files: "corrected" });
    expect(bill.documents()).toHaveLength(length);
    await fixture.printReopened(venue, bill.tabId);
    expect(bill.documents()).toHaveLength(length + 1);
    expect(bill.documents().at(-1)).toMatchObject({ taxId: to.taxId, name: to.legalName });
    await settlesAt(bill, "30.00");
    if (to !== RIGHT) return;
    await fixture.reopenInPlace(venue, bill.tabId, { cookie: admin });
    expect(await bill.change(NEXT)).toBe("waiting");
    await fixture.printReopened(venue, bill.tabId);
    expect(bill.documents().at(-1)).toMatchObject({ taxId: NEXT.taxId });
    await settlesAt(bill, "30.00");
  });

  it("can be changed back while AEAT has still to answer an earlier refund", async () => {
    const bill = await invoiced(fromReceipt, unknownName);
    await fileCorrectiveOf(venue, brandSaleId(bill.saleId), "2.00", sessionId);
    await fixture.reopenInPlace(venue, bill.tabId, { cookie: admin });
    expect(await bill.change(RIGHT_NAME)).toBe("waiting");
    await bill.answer();
    records.markUnanswered(venue.db, bill.newest());
    expect(await bill.form()).not.toHaveProperty("refusal");
    expect(await bill.change(WRONG)).toBe("changed_back");
    expect((await bill.form()).refusal).toEqual({ code: "customer_change.unanswered" });
    expect((await fixture.printReopened(venue, bill.tabId)).status).toBe(200);
  });

  it("files 30.00 after a dish is taken off the reopened bill, once it is closed and answered", async () => {
    const bill = await invoiced(fromReceipt, unknownNumber);
    await bill.answer();
    await saladOff({ venue, admin }, bill.tabId);
    await fixture.printReopened(venue, bill.tabId);
    expect(await bill.change(RIGHT)).toBe("customer_change.unanswered");
    await bill.answer();
    expect(await bill.change(RIGHT)).toBe("details");
    await settlesAt(bill, "30.00");
  });

  it.each(["the filing page", "Change customer"])(
    "still replaces 0.00 when the updated invoice, refused for a future date, is issued again from %s",
    async (where) => {
      const bill = await invoiced(fromReceipt, unknownNumber);
      await bill.answer();
      await bill.change(RIGHT);
      const first = bill.newest();
      await bill.answer({ [first]: 1112 });
      expect(await bill.holds()).toBe("0.00");
      if (where === "the filing page") await pressOnPage(venue, first, "repeat-correction");
      else expect(await bill.change({ ...RIGHT, legalName: "Harbour Foods SL" })).toBe("details");
      await settlesAt(bill, "42.00");
    },
  );
});

it("files 42.00 when AEAT refused the receipt's -42.00 too, once that is sent again", async () => {
  const bill = await invoiced(true, unknownNumber);
  const credit = bill.documents()[1]!.id;
  await bill.answer({ [credit]: 1239 });
  expect(await bill.holds()).toBe("42.00");
  expect(await bill.change(RIGHT)).toBe("reissued");
  await bill.answer();
  expect(await bill.holds()).toBe("84.00");
  await pressOnPage(venue, credit, "record-correction");
  await bill.answer();
  expect(await bill.holds()).toBe("42.00");
  expect(await bill.open()).toMatchObject({ cases: 2 });
});

it.each([
  ["refused", unknownNumber, RIGHT, true, "receipt"],
  ["accepted", () => undefined, RIGHT_NAME, undefined, "email"],
])("an emailed invoice AEAT %s: its update's default way", async (_, refuses, to, kept, medium) => {
  const bill = await invoiced(true, refuses);
  await gb.markDelivered(venue, bill.saleId, OLD_ADDRESS);
  await bill.answer();
  await bill.change(to, kept ? { ...OLD_ADDRESS, byDefault: true } : undefined);
  const sentTo = sql`select medium from invoice_deliveries where sale_id = ${bill.newest()}`;
  expect(venue.db.all(sentTo)).toEqual([{ medium }]);
});

it.each([
  ["refused, its update not sent", unknownNumber, RIGHT, undefined, "receipt", null],
  ["refused, an earlier refund emailed too", unknownNumber, RIGHT, "", "receipt", null],
  ["refused, its update emailed", unknownNumber, RIGHT, "right", "email", "right@example.test"],
  ["accepted", () => undefined, RIGHT_NAME, undefined, "email", "wrong@example.test"],
])(
  "an invoice emailed to the wrong customer, %s: how a later refund of 12.00 goes",
  async (_, refuses, to, name, medium, recipient) => {
    const bill = await invoiced(true, refuses);
    await gb.markDelivered(venue, bill.saleId, OLD_ADDRESS);
    await bill.answer();
    const app = venue.appWith({ invoiceEmailAvailable: () => Promise.resolve(true) });
    const [reason, ask] = [await inTx(venue, cancelReasonId), gb.ask("goodwill", "12.00")];
    const refund = async () => {
      const body = await gb.giveBackBody(venue, admin, bill.saleId, ask, reason, app);
      await post(`/api/transactions/${bill.saleId}/give-back`, body, admin, app);
      return bill.answer().then(bill.newest);
    };
    if (name === "") await refund();
    const printersOn = (on: number) => venue.db.run(sql`update printers set active = ${on}`);
    printersOn(0);
    await bill.change(to, name ? { medium: "email", recipient } : undefined);
    printersOn(1);
    expect(records.filedRecipientsOf(venue.db, await refund())[0]!.taxId).toBe(to.taxId);
    const sent = sql`select medium, recipient from invoice_deliveries where sale_id = ${bill.newest()}`;
    expect(venue.db.all(sent)).toEqual([{ medium, recipient }]);
  },
);

it("prints the update when the day close files it for a customer who waits", async () => {
  const bill = await invoiced(true, unknownNumber);
  await gb.markDelivered(venue, bill.saleId, OLD_ADDRESS);
  await bill.answer();
  await fixture.reopenInPlace(venue, bill.tabId, { cookie: admin });
  const by = { askedBy: venue.adminId, approvedBy: venue.adminId, files: "new" as const };
  const asked = { ...by, invoiceSaleId: brandSaleId(bill.saleId), customer: RIGHT, delivery: null };
  await inTx(venue, (tx) => storeWaitingCustomer(tx, bill.tabId, asked));
  const at = new Date(Date.now() + 86_400_000);
  expect(await newDayCloseJob(venue, { at, emailing: true }).pass()).toBeNull();
  const sent = sql`select medium from invoice_deliveries where sale_id = ${bill.newest()}`;
  expect(venue.db.all(sent)).toEqual([{ medium: "receipt" }]);
});

it.each([
  ["print", "another customer", RIGHT, unknownNumber, null, "receipt"],
  ["the day close", "another customer", RIGHT, unknownNumber, null, "receipt"],
  ["the day close", "a name put right", RIGHT_NAME, unknownName, null, "receipt"],
  ["the day close", "an address saved", RIGHT, unknownNumber, "new@example.test", "email"],
])(
  "a receipt's refused invoice, a dish off, a customer waits: %s, %s",
  async (how, _, to, refuses, recipient, medium) => {
    const bill = await invoiced(true, refuses);
    await gb.markDelivered(venue, bill.saleId, OLD_ADDRESS);
    await bill.answer();
    const { length } = bill.documents();
    await fixture.reopenInPlace(venue, bill.tabId);
    const salad = (await fixture.dishesOf(venue, bill.tabId)).at(-1)!;
    const reasonId = await inTx(venue, cancelReasonId);
    const approval = { reasonId, approver: { personId: venue.adminId, pin: "1234" } };
    seedUnserved(venue, bill.tabId, salad.lineNo);
    const byAdmin = [venue.db, venue.app, admin] as const;
    const removed = await cancelItemHttp(...byAdmin, bill.tabId, salad.lineNo, "1", approval);
    expect(removed.status, JSON.stringify(removed.json)).toBe(200);
    const by = { askedBy: venue.operatorId, approvedBy: venue.adminId, files: "new" as const };
    const way = recipient === null ? null : { medium: "email" as const, recipient };
    const delivery = way && { by: "customer_change" as const, way };
    const asked = { ...by, invoiceSaleId: brandSaleId(bill.saleId), customer: to, delivery };
    await inTx(venue, (tx) => storeWaitingCustomer(tx, bill.tabId, asked));
    await venue.db.update(printJobs).set({ status: "done", deliveredAt: new Date().toISOString() });
    const at = new Date(Date.now() + 86_400_000);
    if (how === "print") await fixture.printReopened(venue, bill.tabId);
    else expect(await newDayCloseJob(venue, { at, emailing: true }).pass()).toBeNull();
    expect(bill.documents()).toHaveLength(length + 1);
    expect(bill.filed(bill.newest())).toMatchObject({ kind: "R4", total: "30.00" });
    const sent = sql`select medium, recipient, authorized_by as approved from invoice_deliveries d
      join sales s on s.id = d.sale_id where s.id = ${bill.newest()}`;
    expect(venue.db.all(sent)).toEqual([{ medium, recipient, approved: venue.adminId }]);
    await settlesAt(bill, "30.00");
  },
);
