import type { CustomerChangeView } from "../customer-change.js";
import { randomUUID } from "node:crypto";
import { sql } from "drizzle-orm";
import { Hono } from "hono";
import { expect } from "vitest";
import { printJobs } from "@waitron/db";
import { DEFAULT_SKIP_RETRY_MS, drain } from "@waitron/fiscal-verifactu/src/drain.js";
import { mountRecordRemedies } from "@waitron/fiscal-verifactu/src/record-remedy-routes.js";
import * as records from "@waitron/fiscal-verifactu/test/invoice-records.js";
import { remedyRequestBody } from "@waitron/fiscal-verifactu/test/remedy-request.js";
import { createFakeAeat } from "@waitron/verifactu/testing";
import { inTx, seatedWith, send } from "./bill-venue.js";
import { seedUnserved } from "./kept-cancelled-dish.js";
import { cancelItemHttp, cancelReasonId } from "./cancel-line.js";
import * as gb from "./full-invoice-give-back.js";
import type { OrderVenue } from "./order-venue.js";
import * as fixture from "./split-after-print-fixture.js";

export const customer = (taxId: string, legalName = "Harbour Foods") => ({
  taxId,
  legalName,
  address: "2 Main Street, 28013 Madrid, Madrid",
  countryCode: "ES",
});
type Customer = ReturnType<typeof customer>;
const HARBOUR = customer(gb.CUSTOMER_TAX_ID);

/** The venue, whose administrator is signed in at the till as `admin`. */
interface Seat {
  venue: OrderVenue;
  admin: string;
}

export type Document = { id: string; taxId: string | null; name: string | null };

/** Later at every filing pass: a pass waits out the last one's reply. */
let at = Date.now();

/** A bill of 42.00 paid in cash, its full invoice to Harbour Foods, and what AEAT answers. With
 * `fromReceipt` that invoice is made from the bill's accepted receipt. */
export async function answeredBill(
  { venue, admin }: Seat,
  fromReceipt: boolean,
  refuses: (sale: Document) => number | undefined,
) {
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
    const made = await send(venue.app, admin, "POST", `/api/transactions/${saleId}/full-invoice`, {
      recipient: HARBOUR,
    });
    saleId = (made.json as { invoiceSaleId: string }).invoiceSaleId;
  }
  const pageOf = (id: string) => `/api/transactions/${id}/customer-change`;
  const formOn = async (id: string) =>
    (await send(venue.app, admin, "GET", pageOf(id))).json as Pick<
      CustomerChangeView,
      "latestNumber" | "neverMoves" | "refusal"
    >;
  return {
    ...party,
    saleId,
    documents,
    newest,
    filed,
    answer,
    form: () => formOn(saleId),
    /** Presses Change customer on the page of the document `from`, naming the number it shows. */
    change: async (recipient: Customer, correctiveDelivery?: object, from = saleId) => {
      const mail = venue.appWith({ invoiceEmailAvailable: () => Promise.resolve(true) });
      const { latestNumber } = await formOn(from);
      const press = { submissionId: randomUUID(), recipient, latestNumber, correctiveDelivery };
      const { json } = await send(mail, admin, "POST", pageOf(from), press);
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

/** AEAT answers what waits, holds `total` and has no case left open. */
export async function settlesAt(bill: Awaited<ReturnType<typeof answeredBill>>, total: string) {
  await bill.answer();
  expect(await bill.holds()).toBe(total);
  expect(await bill.open()).toEqual({ cases: 0, alerts: 0 });
}

export async function pressOnPage(
  venue: OrderVenue,
  saleId: string,
  kind: "record-correction" | "repeat-correction",
) {
  const app = new Hono();
  const pass = () => {};
  const allowed = { requireClockConfirmed: pass, requireWritable: pass, clock: venue.clock };
  const seat = { nodeId: venue.cfg.nodeId, environment: "preproduction" as const, ...allowed };
  mountRecordRemedies(app, { db: venue.db, recordGeneration: seat }, pass);
  const filed = sql`select id from verifactu_records where sale_id = ${saleId}`;
  const [record] = venue.db.all<{ id: string }>(filed);
  const { description } = records.filedInvoicesOf(venue.db, saleId, new Date())[0]!;
  const ids = { caseRecordId: record!.id, recordId: record!.id, actionKey: randomUUID() };
  const facts = kind === "record-correction" ? { description } : undefined;
  const body = remedyRequestBody({ kind, ...ids, reason: "AEAT refused it", facts });
  const path = "/management-api/fiscal-records/remedy";
  const pressed = await send(app, venue.adminDashboard, "POST", path, body);
  expect(pressed.status, JSON.stringify(pressed.json)).toBe(200);
}

export async function saladOff({ venue, admin }: Seat, tabId: string) {
  await fixture.reopenInPlace(venue, tabId, { cookie: admin });
  const salad = (await fixture.dishesOf(venue, tabId)).at(-1)!;
  const reasonId = await inTx(venue, cancelReasonId);
  const approval = { reasonId, approver: { personId: venue.adminId, pin: "1234" } };
  seedUnserved(venue, tabId, salad.lineNo);
  const removed = await cancelItemHttp(
    venue.db,
    venue.app,
    admin,
    tabId,
    salad.lineNo,
    "1",
    approval,
  );
  expect(removed.status, JSON.stringify(removed.json)).toBe(200);
  await venue.db.update(printJobs).set({ status: "done", deliveredAt: new Date().toISOString() });
}
