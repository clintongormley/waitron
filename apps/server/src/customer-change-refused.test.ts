import { randomUUID } from "node:crypto";
import { sql } from "drizzle-orm";
import { Hono } from "hono";
import { describe, expect, it } from "vitest";
import { printJobs, taxpayer } from "@waitron/db";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { DEFAULT_SKIP_RETRY_MS, drain } from "@waitron/fiscal-verifactu/src/drain.js";
import { FISCAL_PERMISSIONS } from "@waitron/fiscal-verifactu/src/permissions.js";
import { mountRecordRemedies } from "@waitron/fiscal-verifactu/src/record-remedy-routes.js";
import * as records from "@waitron/fiscal-verifactu/test/invoice-records.js";
import { remedyRequestBody } from "@waitron/fiscal-verifactu/test/remedy-request.js";
import { registerModulePermissions } from "@waitron/identity";
import { manifestSets, migrationOptionsFor } from "@waitron/migrations";
import { saleId as brandSaleId } from "@waitron/shared";
import { createFakeAeat } from "@waitron/verifactu/testing";
import { readReopenedInvoices } from "./reopened-choices.js";
import { inTx, seatedWith, send } from "./testing/bill-venue.js";
import { cancelItemHttp, cancelReasonId } from "./testing/cancel-line.js";
import { setFreshManagementSignIn } from "./testing/fresh-management-sign-in.js";
import * as gb from "./testing/full-invoice-give-back.js";
import { adminSessionOf, fileCorrectiveOf } from "./testing/invoice-correction.js";
import { provisionOrderVenue, type OrderVenue } from "./testing/order-venue.js";
import * as fixture from "./testing/split-after-print-fixture.js";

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

const customer = (taxId: string, legalName = "Harbour Foods") => ({
  taxId,
  legalName,
  address: "2 Main Street, 28013 Madrid, Madrid",
  countryCode: "ES",
});
const WRONG = customer(gb.CUSTOMER_TAX_ID);
const SECOND_WRONG = customer("B99999997");
const RIGHT = customer("B65410011");
const RIGHT_NAME = customer(gb.CUSTOMER_TAX_ID, "Harbour Foods SL");

type Document = { id: string; taxId: string | null; name: string | null };
/** AEAT's answer 1239 to a customer it does not know, by tax number or by name. */
const unknownNumber = ({ taxId }: Document) =>
  taxId === WRONG.taxId || taxId === SECOND_WRONG.taxId ? 1239 : undefined;
const unknownName = ({ name }: Document) => (name === WRONG.legalName ? 1239 : undefined);

const post = (path: string, body: object, cookie = admin, app = venue.app) =>
  send(app, cookie, "POST", path, body);

/** Later at every filing pass: a pass waits out the last one's reply. */
let at = Date.now();

/** A bill of 42.00 paid in cash, its full invoice to the wrong customer, and what AEAT answers. */
async function invoiced(fromReceipt: boolean, refuses: (sale: Document) => number | undefined) {
  const earlier = fixture.lastSaleRowid(venue);
  const party = await seatedWith(venue, "Red wine bottle", "House salad");
  if (!fromReceipt) await gb.chooseFullInvoice(venue, party.tabId);
  await fixture.printed(venue, party);
  await fixture.payInCash(venue, party.tabId, "42.00");
  const documents = () =>
    venue.db.all<Document>(sql`select id, counterparty_tax_id as taxId,
      counterparty_legal_name as name from sales where rowid > ${earlier} order by rowid`);
  const newest = () => documents().at(-1)!.id;
  const filed = (id: string) => records.filedInvoiceOf(venue.db, id, true);
  const held = new Set<string>();
  const answer = async (also: Record<string, number> = {}) => {
    const aeat = createFakeAeat({ tiempoEsperaInicial: 1 });
    for (const sale of documents()) {
      const code = also[sale.id] ?? refuses(sale);
      const { issuerTaxId, number, issuedOn } = filed(sale.id);
      if (code !== undefined) aeat.reject(`${issuerTaxId}|${number}|${issuedOn}`, code, "");
    }
    at += 120_000;
    aeat.setServerNow(new Date(at));
    const resolveClient = () => Promise.resolve(aeat.client());
    const seat = { db: venue.db, environment: "preproduction" as const, resolveClient };
    await drain({ ...seat, skipRetryMs: DEFAULT_SKIP_RETRY_MS }, new Date(at));
    for (const { key } of aeat.stored()) held.add(key.split("|")[1]!);
  };
  let saleId = newest();
  if (fromReceipt) {
    await answer();
    const made = await post(`/api/transactions/${saleId}/full-invoice`, { recipient: WRONG });
    saleId = (made.json as { invoiceSaleId: string }).invoiceSaleId;
  }
  const path = `/api/transactions/${saleId}/customer-change`;
  return {
    ...party,
    saleId,
    documents,
    newest,
    filed,
    answer,
    form: async () => (await send(venue.app, admin, "GET", path)).json,
    change: async (recipient: typeof WRONG, correctiveDelivery?: object) => {
      const mail = venue.appWith({ invoiceEmailAvailable: () => Promise.resolve(true) });
      const press = { submissionId: randomUUID(), recipient, correctiveDelivery };
      const { json } = await post(path, press, admin, mail);
      return (json.kind ?? json.code) as string;
    },
    /** What AEAT accepted, less what each document says it replaces. */
    holds: async () =>
      documents()
        .map(({ id }) => filed(id))
        .filter(({ number }) => held.has(number))
        .map(({ total, rectifiedAmount: off = { base: 0, vat: 0 } }) => [total, off.base, off.vat])
        .reduce((sum, [total, base, vat]) => sum + Number(total) - Number(base) - Number(vat), 0)
        .toFixed(2),
    open: async () => records.openRefusalsOf(venue.db, documents()),
  };
}

/** AEAT answers what waits, holds `total` and has no refusal left open. */
async function settlesAt(bill: Awaited<ReturnType<typeof invoiced>>, total: string) {
  await bill.answer();
  expect(await bill.holds()).toBe(total);
  expect(await bill.open()).toEqual({ cases: 0, alerts: 0 });
}

/** Presses the filing page's `kind` for the record of `saleId`. */
async function pressOnPage(saleId: string, kind: "record-correction" | "repeat-correction") {
  const app = new Hono();
  const recordGeneration = {
    nodeId: venue.cfg.nodeId,
    environment: "preproduction" as const,
    clock: venue.clock,
    requireClockConfirmed: () => {},
    requireWritable: () => {},
  };
  mountRecordRemedies(app, { db: venue.db, recordGeneration }, () => {});
  const [record] = venue.db.all<{ id: string }>(
    sql`select id from verifactu_records where sale_id = ${saleId}`,
  );
  const { description } = records.filedInvoicesOf(venue.db, saleId, new Date())[0]!;
  const ids = { caseRecordId: record!.id, recordId: record!.id, actionKey: randomUUID() };
  const facts = kind === "record-correction" ? { description } : undefined;
  const body = remedyRequestBody({ kind, ...ids, reason: "AEAT refused it", facts });
  const path = "/management-api/fiscal-records/remedy";
  const pressed = await post(path, body, venue.adminDashboard, app);
  expect(pressed.status, JSON.stringify(pressed.json)).toBe(200);
}

describe.each([
  ["paid as a full invoice", false],
  ["made from an accepted receipt", true],
])("Change customer on a refused invoice of 42.00, %s", (_, fromReceipt) => {
  it("files one updated invoice for 42.00 to the right number, and ends the case and its alert", async () => {
    const bill = await invoiced(fromReceipt, unknownNumber);
    await bill.answer();
    expect(await bill.holds()).toBe("0.00");
    expect(await bill.open()).toEqual({ cases: 1, alerts: 1 });
    expect((await bill.form()).neverMoves).toBe(true);
    expect(await bill.change(RIGHT)).toBe("details");
    const updated = bill.newest();
    expect(bill.filed(updated)).toMatchObject({
      kind: "R4",
      correctionKind: "S",
      total: "42.00",
      vatTotal: "3.82",
      rectifiedAmount: { base: "0.00", vat: "0.00" },
      corrects: [{ number: bill.filed(bill.saleId).number }],
    });
    expect(records.filedRecipientsOf(venue.db, updated)).toMatchObject([{ taxId: RIGHT.taxId }]);
    expect(await bill.open()).toEqual({ cases: 0, alerts: 0 });
    await bill.answer();
    expect(await bill.holds()).toBe("42.00");
    expect(await bill.form()).not.toHaveProperty("neverMoves");
    expect(await bill.change(SECOND_WRONG)).toBe("sale.reissue_not_admitted");
    await fixture.reopenInPlace(venue, bill.tabId, { cookie: admin });
    const named = await inTx(venue, (tx) => readReopenedInvoices(tx, [bill.tabId]));
    expect(named.get(bill.tabId)!.recipientTaxId).toBe(RIGHT.taxId);
  });

  it("files 42.00 after a second wrong number, naming the first updated invoice", async () => {
    const bill = await invoiced(fromReceipt, unknownNumber);
    await bill.answer();
    expect(await bill.change(SECOND_WRONG)).toBe("details");
    const first = bill.newest();
    expect(await bill.change(RIGHT)).toBe("customer_change.unanswered");
    await bill.answer();
    expect(await bill.change(RIGHT)).toBe("details");
    const { corrects } = bill.filed(bill.newest());
    expect(corrects).toMatchObject([{ number: bill.filed(first).number }]);
    await settlesAt(bill, "42.00");
  });

  it("files 30.00 after a refund of 12.00 and a wrong name, once AEAT answered the refund", async () => {
    const bill = await invoiced(fromReceipt, unknownName);
    await bill.answer();
    await fileCorrectiveOf(venue, brandSaleId(bill.saleId), "12.00", sessionId);
    expect((await bill.form()).refusal).toEqual({ code: "customer_change.unanswered" });
    expect(await bill.change(RIGHT_NAME)).toBe("customer_change.unanswered");
    await bill.answer();
    expect(await bill.change(RIGHT_NAME)).toBe("details");
    await settlesAt(bill, "30.00");
  });

  it("files 30.00 after a dish is taken off the reopened bill, once it is closed and answered", async () => {
    const bill = await invoiced(fromReceipt, unknownNumber);
    await bill.answer();
    await fixture.reopenInPlace(venue, bill.tabId, { cookie: admin });
    const salad = (await fixture.dishesOf(venue, bill.tabId)).at(-1)!;
    const reasonId = await inTx(venue, cancelReasonId);
    const approval = { reasonId, approver: { personId: venue.adminId, pin: "1234" } };
    await cancelItemHttp(venue.db, venue.app, admin, bill.tabId, salad.lineNo, "1", approval);
    expect((await bill.form()).refusal).toEqual({ code: "bill.reopened" });
    expect(await bill.change(RIGHT)).toBe("bill.reopened");
    await venue.db.update(printJobs).set({ status: "done", deliveredAt: new Date().toISOString() });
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
      if (where === "the filing page") await pressOnPage(first, "repeat-correction");
      else expect(await bill.change({ ...RIGHT, legalName: "Harbour Foods SL" })).toBe("details");
      await bill.answer();
      expect(await bill.holds()).toBe("42.00");
      expect(await bill.open()).toEqual({ cases: 0, alerts: where === "the filing page" ? 1 : 0 });
    },
  );
});

it("files 42.00 when AEAT refused the receipt's -42.00 too, once that is sent again", async () => {
  const bill = await invoiced(true, unknownNumber);
  const credit = bill.documents()[1]!.id;
  await bill.answer({ [credit]: 1243 });
  expect(await bill.holds()).toBe("42.00");
  expect(await bill.change(RIGHT)).toBe("sale.reissue_not_admitted");
  await pressOnPage(credit, "record-correction");
  await bill.answer();
  expect(await bill.holds()).toBe("0.00");
  expect(await bill.change(RIGHT)).toBe("details");
  await settlesAt(bill, "42.00");
});

it("prints the updated invoice of an emailed one when the old address is only the default", async () => {
  const bill = await invoiced(true, unknownNumber);
  const emailed = { medium: "email" as const, recipient: "accounts@wrong.test" };
  await gb.markDelivered(venue, bill.saleId, emailed);
  await bill.answer();
  await bill.change(RIGHT, { ...emailed, byDefault: true });
  const sentTo = sql`select medium from invoice_deliveries where sale_id = ${bill.newest()}`;
  expect(venue.db.all(sentTo)).toEqual([{ medium: "receipt" }]);
});
