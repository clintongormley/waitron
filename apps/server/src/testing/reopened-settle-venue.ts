import { randomUUID } from "node:crypto";
import { and, eq, sql } from "drizzle-orm";
import { expect } from "vitest";
import {
  billReopenings,
  devices,
  invoiceDeliveries,
  printJobs,
  sales,
  type Database,
} from "@waitron/db";
import { createProduct } from "@waitron/menu";
import { createPrinter } from "@waitron/printing";
import { readBillEditState } from "../bill-editing.js";
import { requestEmailDelivery } from "../invoice-delivery-actions.js";
import {
  inTx,
  partyRevisionOf,
  provisionBillVenue,
  send,
  type Answer,
  type BillVenue,
} from "./bill-venue.js";
import { offerProducts } from "./zone-offers.js";

/** A bill venue whose second till prints on a receipt printer of its own, offering a €6.50 Flan
 * and €10.00 Patatas besides its own dishes, with an address to email receipts from. */
export interface ReopenedSettleVenue {
  venue: BillVenue;
  flan: string;
  patatas: string;
  /** The first till's receipt printer. */
  printer1: string;
  /** The second till's receipt printer. */
  printer2: string;
}

export async function provisionReopenedSettleVenue(db: Database): Promise<ReopenedSettleVenue> {
  const venue = await provisionBillVenue(db);
  db.run(sql`update device_profiles set capabilities = json_insert(capabilities, '$[#]', 'print-receipt')
    where name = 'Counter till'`);
  db.run(sql`update departments
    set receipt_text = json_set(coalesce(receipt_text, '{}'), '$.email', 'receipts@example.test')`);
  const [{ printer1 }] = db.all<{ printer1: string }>(
    sql`select receipt_printer_id as printer1 from devices where id = ${venue.deviceId}`,
  );
  return inTx(venue, async (tx) => {
    const [{ categoryId }] = await tx.all<{ categoryId: string }>(
      sql`select category_id as categoryId from products where name = 'Croquettes'`,
    );
    const ids: string[] = [];
    for (const [name, unitPrice] of [
      ["Flan", "6.50"],
      ["Patatas", "10.00"],
    ] as const) {
      const product = await createProduct(tx, {
        categoryId: categoryId!,
        name,
        customerName: { es: `${name} (customer)` },
        kitchenName: name.toUpperCase(),
        pricingUnit: "each",
        unitPrice,
      });
      ids.push(product.id);
    }
    const offers = await offerProducts(tx, { zone: "tables" });
    const second = await createPrinter(tx, {
      name: "Terraza receipt printer",
      transport: "cloud_poll",
      pollId: `poll-${randomUUID()}`,
      hasCashDrawer: false,
    });
    await tx
      .update(devices)
      .set({ receiptPrinterId: second.id })
      .where(eq(devices.id, venue.device2Id));
    return {
      venue,
      flan: offers.offerFor(ids[0]!),
      patatas: offers.offerFor(ids[1]!),
      printer1: printer1!,
      printer2: second.id,
    };
  });
}

/** The reads and presses the settle-close suites share, on the venue `of` answers. */
export function reopenedSettleSteps(of: () => ReopenedSettleVenue) {
  const venue = () => of().venue;
  const ok = (answer: Answer) => expect(answer.status, JSON.stringify(answer.json)).toBe(200);

  /** Saves one `offer` in a new draft on the bill, unsent; the draft. */
  async function draft(partyId: string, billId: string, offer: string) {
    const saved = await send(venue().app, venue().cookie, "PUT", `/api/parties/${partyId}/drafts`, {
      billId,
      draftId: null,
      revision: 0,
      expectedEdit: await inTx(venue(), (tx) => readBillEditState(tx, billId)),
      lines: [{ menuItemId: offer, quantity: "1" }],
    });
    ok(saved);
    return saved.json.draft as { id: string; revision: number; lines: { id: string }[] };
  }

  /** Sends the draft to the kitchen through the till's route; the answer. */
  async function submit(
    partyId: string,
    billId: string,
    saved: { id: string; revision: number; lines: { id: string }[] },
  ) {
    return send(
      venue().app,
      venue().cookie,
      "POST",
      `/api/parties/${partyId}/drafts/${saved.id}/submit`,
      {
        dining: "eat_in",
        submissionId: randomUUID(),
        expectedPartyRevision: await partyRevisionOf(venue(), billId),
        draftRevision: saved.revision,
        groups: [{ lineIds: [saved.lines[0]!.id], release: "fire" }],
        expectedEdit: await inTx(venue(), (tx) => readBillEditState(tx, billId)),
      },
    );
  }

  /** Adds one `offer` (Flan unless named) to the bill and sends it, through the till's routes. */
  async function sendDish(partyId: string, billId: string, offer = of().flan) {
    ok(await submit(partyId, billId, await draft(partyId, billId, offer)));
  }

  async function ownSale(billId: string): Promise<string> {
    const [sale] = await inTx(venue(), (tx) =>
      tx.select({ id: sales.id }).from(sales).where(eq(sales.workingOrderId, billId)),
    );
    return sale!.id;
  }

  /** The corrections of `saleId`, oldest first: which version each restates, and the bill's total
   * it restates. */
  const correctivesOf = (saleId: string) =>
    venue().db.all<{ id: string; restatesSaleId: string | null; restated: number | null }>(
      sql`select id, restates_sale_id as restatesSaleId, restated_total as restated from sales
        where corrects_sale_id = ${saleId} order by rowid`,
    );

  /** Each reopening of the bill, oldest first: how it closed and what it filed. */
  const reopeningsOf = (billId: string) =>
    inTx(venue(), (tx) =>
      tx
        .select({
          closedHow: billReopenings.closedHow,
          correctiveSaleId: billReopenings.correctiveSaleId,
        })
        .from(billReopenings)
        .where(eq(billReopenings.workingOrderId, billId))
        .orderBy(sql`rowid`),
    );

  /** The printers that print `saleId`. */
  const printersOf = (saleId: string) =>
    venue().db.all<{ printerId: string }>(
      sql`select printer_id as printerId from print_jobs where sale_id = ${saleId}`,
    );

  /** Where `saleId` is emailed. */
  const emailedTo = (saleId: string) =>
    inTx(venue(), (tx) =>
      tx
        .select({ recipient: invoiceDeliveries.recipient })
        .from(invoiceDeliveries)
        .where(and(eq(invoiceDeliveries.saleId, saleId), eq(invoiceDeliveries.medium, "email"))),
    );

  /** Emails `saleId` to `recipient` as the till's receipt email does. */
  const email = (saleId: string, recipient: string) =>
    inTx(venue(), (tx) =>
      requestEmailDelivery(tx, saleId, {
        recipient,
        requestKey: randomUUID(),
        personId: venue().operatorId,
        transport: () => Promise.resolve(true),
      }),
    );

  /** Queues a print of `saleId` on the first till's printer. */
  const printOnFirstTill = (saleId: string) =>
    inTx(venue(), (tx) =>
      tx.insert(printJobs).values({
        printerId: of().printer1,
        saleId,
        receiptCopy: false,
        payload: Buffer.from("receipt"),
      }),
    );

  return {
    ok,
    draft,
    submit,
    sendDish,
    ownSale,
    correctivesOf,
    reopeningsOf,
    printersOf,
    emailedTo,
    email,
    printOnFirstTill,
  };
}
