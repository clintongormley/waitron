import { TORTE } from "./testing/venue-dessert.js";
import { randomUUID } from "node:crypto";
import { eq, or, sql } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import { manifestSets, migrationOptionsFor } from "@waitron/migrations";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { correctionTargetFor } from "@waitron/core";
import {
  billReopenings,
  correctivesOf,
  saleLines,
  sales,
  taxpayer,
  workingOrders,
} from "@waitron/db";
import { saleId as brandSaleId } from "@waitron/shared";
import { readBillEditState } from "./bill-editing.js";
import { dishLinesOfRows } from "./copied-row-dishes.js";
import { inTx, seatedWith, send, statusOf, type Answer } from "./testing/bill-venue.js";
import { observedBillActionBody } from "./testing/bill-action-fixture.js";
import { GIVE_AWAY_REASON, reasonIdOf } from "./testing/cancel-line.js";
import { changeThenPress } from "./testing/exactly-paid-fixture.js";
import * as fixture from "./testing/full-invoice-give-back.js";
import { adminSessionOf, seedFullInvoiceCorrection } from "./testing/invoice-correction.js";
import { replaceRefused } from "./testing/customer-fix.js";
import { LIGHTHOUSE, moveTo } from "./testing/moved-deferred-invoice.js";
import { provisionOrderVenue, type OrderVenue } from "./testing/order-venue.js";
import {
  billRevisionOf,
  dishesOf,
  payInCash,
  printBill,
  printed,
  reopenInPlace,
  revisionOf,
} from "./testing/split-after-print-fixture.js";
import { offerProducts } from "./testing/zone-offers.js";

let venue: OrderVenue;

useVenueDb({
  resetPerTest: false,
  migrations: migrationOptionsFor(manifestSets(), null),
  timeoutMs: 60_000,
  setup: async (db) => {
    venue = await provisionOrderVenue(db);
    await inTx(venue, async (tx) => {
      await offerProducts(tx, { zone: "tables" });
      await tx.update(taxpayer).set({ taxpayerDomicile: "Calle Fiscal 8, 28001 Madrid" });
    });
    db.run(sql`update device_profiles set capabilities = json_insert(capabilities, '$[#]', 'print-receipt')
      where name = 'Counter till'`);
  },
});

const ok = (answer: Answer) => expect(answer.status, JSON.stringify(answer.json)).toBe(200);

type Party = { partyId: string; tabId: string };

/** A table's bill of `names`, issued as a full invoice to Harbour Foods by printing it, unpaid,
 * then reopened in place. */
async function reopenedFullInvoice(...names: string[]) {
  const party = await seatedWith(venue, ...names);
  await fixture.chooseFullInvoice(venue, party.tabId);
  await printed(venue, party);
  const invoiceId = brandSaleId(await fixture.saleOf(venue, party.tabId));
  ok(await reopenInPlace(venue, party.tabId));
  return { party, billId: party.tabId, invoiceId };
}

/** Gives the bill's dish `name` away, all of it. */
async function giveAway(billId: string, name: string) {
  const line = (await dishesOf(venue, billId)).find((row) => row.name === name)!;
  ok(
    await send(venue.app, venue.cookie, "POST", `/api/working-orders/${billId}/adjustments`, {
      submissionId: randomUUID(),
      expectedRevision: await billRevisionOf(venue, billId),
      expectedEdit: await inTx(venue, (tx) => readBillEditState(tx, billId)),
      lineId: line.id,
      reasonId: await inTx(venue, (tx) => reasonIdOf(tx, GIVE_AWAY_REASON)),
      action: "comp",
      note: null,
    }),
  );
}

/** Moves the bill's dishes `names` to a new bill of the party with Move dishes; the new bill. */
async function moveToNewBill(party: Party, ...names: string[]): Promise<string> {
  const path = `/api/bills/${party.tabId}/move-dishes`;
  const lines = await dishesOf(venue, party.tabId);
  const moved = await send(
    venue.app,
    venue.cookie,
    "POST",
    path,
    await observedBillActionBody(venue.db, path, {
      lineIds: lines.filter((line) => names.includes(line.name)).map((line) => line.id),
      toBillId: null,
      expectedPartyRevision: revisionOf(venue, party.partyId),
    }),
  );
  ok(moved);
  return moved.json.billId as string;
}

function closeReopened(billId: string, how = "print") {
  return billRevisionOf(venue, billId).then((revision) =>
    send(venue.app, venue.cookie, "POST", `/api/working-orders/${billId}/close-reopened`, {
      how,
      expectedRevision: revision,
    }),
  );
}

function lastSaleRowid(): number {
  return venue.db.get<{ rowid: number }>(sql`select coalesce(max(rowid), 0) as rowid from sales`)!
    .rowid;
}

/** Every sale filed after `rowid`, oldest first, with its fiscal record's type. */
function filedSince(rowid: number) {
  return venue.db.all<{
    id: string;
    workingOrderId: string | null;
    correctsSaleId: string | null;
    restatesSaleId: string | null;
    reason: string | null;
    customer: string | null;
    total: number;
    restatedTotal: number | null;
    recordType: string;
    correctionKind: string | null;
  }>(sql`
    select s.id, s.working_order_id as workingOrderId, s.corrects_sale_id as correctsSaleId,
      s.restates_sale_id as restatesSaleId, s.correction_reason as reason,
      s.counterparty_tax_id as customer, s.total, s.restated_total as restatedTotal,
      r.tipo_factura as recordType, r.tipo_rectificativa as correctionKind
    from sales s join verifactu_records r on r.sale_id = s.id
    where s.rowid > ${rowid}
    order by s.rowid`);
}

function customerOf(saleId: string): string {
  return venue.db.get<{ id: string }>(
    sql`select counterparty_tax_id as id from sales where id = ${saleId}`,
  )!.id;
}

function reopeningOf(billId: string) {
  return venue.db
    .select({ closedHow: billReopenings.closedHow, corrective: billReopenings.correctiveSaleId })
    .from(billReopenings)
    .where(eq(billReopenings.workingOrderId, billId))
    .all()
    .at(-1)!;
}

/** The dish lines charged by more than one live document of `billIds`: each bill's own sale as it
 * stands now, the invoice its corrections are filed against (`correctionTargetFor`: its
 * replacement, or the full invoice it was reissued as) with that invoice's corrections, its rows
 * read through the rows they were copied from as the close reads them (`dishLinesOfRows`). */
async function dishesOnTwoLiveDocuments(...billIds: string[]) {
  const docsOf = new Map<string, Set<string>>();
  for (const billId of billIds)
    await inTx(venue, async (tx) => {
      const ownId = brandSaleId(await fixture.saleOf(venue, billId));
      const target = await correctionTargetFor(tx, ownId);
      const rows = await tx
        .select({ id: saleLines.id, of: saleLines.correctsLineId, gross: saleLines.lineGross })
        .from(saleLines)
        .innerJoin(sales, eq(sales.id, saleLines.saleId))
        .where(or(eq(sales.id, target), correctivesOf(sql`${sales}`, sql`${target}`)));
      const charged = new Map<string, number>();
      for (const row of rows)
        charged.set(row.of ?? row.id, (charged.get(row.of ?? row.id) ?? 0) + (row.gross ?? 0));
      const charging = [...charged].filter(([, gross]) => gross > 0).map(([id]) => id);
      for (const dishes of (await dishLinesOfRows(tx, ownId, charging)).values())
        for (const dish of dishes) docsOf.set(dish, new Set([...(docsOf.get(dish) ?? []), target]));
    });
  return [...docsOf].filter(([, docs]) => docs.size > 1).map(([dish]) => ({ dish }));
}

describe("closing a reopened full invoice", () => {
  it("files one R1 by substitution when an amount changed and no dish moved", async () => {
    const { billId, invoiceId } = await reopenedFullInvoice("Steak", "House salad");
    await giveAway(billId, "House salad");
    const before = lastSaleRowid();

    ok(await closeReopened(billId));

    const filed = filedSince(before);
    expect(filed).toEqual([
      expect.objectContaining({
        correctsSaleId: invoiceId,
        reason: "article_80",
        customer: customerOf(invoiceId),
        recordType: "R1",
        correctionKind: "S",
      }),
    ]);
    expect(filed[0]!.restatesSaleId).not.toBeNull();
    expect(reopeningOf(billId)).toEqual({ closedHow: "printed", corrective: filed[0]!.id });
    expect(
      venue.db.all(sql`select sale_id as id from print_jobs where sale_id = ${filed[0]!.id}`),
    ).toEqual([{ id: filed[0]!.id }]);
  });

  it("files one R4 by substitution, then a new full invoice to the same customer, when dishes moved and none changed", async () => {
    const { party, billId, invoiceId } = await reopenedFullInvoice("Steak", "House salad", TORTE);
    const other = await moveToNewBill(party, TORTE);
    const before = lastSaleRowid();

    ok(await printBill(venue, party, other));

    const filed = filedSince(before);
    expect(filed).toEqual([
      expect.objectContaining({
        correctsSaleId: invoiceId,
        restatesSaleId: invoiceId,
        reason: "other",
        customer: customerOf(invoiceId),
        total: -1800,
        restatedTotal: 3700,
        recordType: "R4",
        correctionKind: "S",
      }),
      expect.objectContaining({
        workingOrderId: other,
        correctsSaleId: null,
        customer: customerOf(invoiceId),
        total: 1800,
        recordType: "F1",
      }),
    ]);
    expect(linesOf(filed[0]!.id)).toEqual([{ name: "Torte", gross: -1800 }]);
    expect(reopeningOf(billId)).toEqual({ closedHow: "split", corrective: filed[0]!.id });
    expect(await dishesOnTwoLiveDocuments(billId, other)).toEqual([]);
  });

  it("issues the moved dishes' bill as a receipt when staff change its invoice before it issues", async () => {
    const { party, billId, invoiceId } = await reopenedFullInvoice("Steak", "House salad", TORTE);
    const other = await moveToNewBill(party, TORTE);
    const [moved] = venue.db.select().from(workingOrders).where(eq(workingOrders.id, other)).all();
    expect(moved).toMatchObject({ invoiceType: "F1", recipientTaxId: customerOf(invoiceId) });
    ok(
      await send(venue.app, venue.cookie, "PUT", `/api/working-orders/${other}/invoice-choice`, {
        revision: moved!.revision,
        expectedEdit: await inTx(venue, (tx) => readBillEditState(tx, other)),
        invoiceType: "F2",
        recipient: null,
      }),
    );
    const before = lastSaleRowid();

    ok(await printBill(venue, party, other));

    const filed = filedSince(before);
    expect(filed).toEqual([
      expect.objectContaining({ correctsSaleId: invoiceId, recordType: "R4" }),
      expect.objectContaining({ workingOrderId: other, customer: null, recordType: "F2" }),
    ]);
    expect(reopeningOf(billId)).toEqual({ closedHow: "split", corrective: filed[0]!.id });
  });

  it("files one R1 by substitution when an amount changed and a dish moved in one reopening", async () => {
    const { party, billId, invoiceId } = await reopenedFullInvoice("Steak", "House salad", TORTE);
    const other = await moveToNewBill(party, TORTE);
    await giveAway(billId, "House salad");
    const before = lastSaleRowid();

    ok(await printBill(venue, party, other));

    const filed = filedSince(before);
    expect(filed).toEqual([
      expect.objectContaining({
        correctsSaleId: invoiceId,
        reason: "article_80",
        recordType: "R1",
        correctionKind: "S",
      }),
      expect.objectContaining({
        workingOrderId: other,
        customer: customerOf(invoiceId),
        recordType: "F1",
      }),
    ]);
    expect(reopeningOf(billId)).toEqual({ closedHow: "split", corrective: filed[0]!.id });
    expect(await dishesOnTwoLiveDocuments(billId, other)).toEqual([]);
  });

  it("credits the invoice to zero with an R4, then issues the new full invoice, when every dish moved", async () => {
    const { party, billId, invoiceId } = await reopenedFullInvoice("Steak", "House salad");
    const before = lastSaleRowid();
    const other = await changeThenPress(venue, billId, () =>
      moveToNewBill(party, "Steak", "House salad"),
    );

    ok(await printBill(venue, party, other));

    const filed = filedSince(before);
    expect(filed).toEqual([
      expect.objectContaining({
        correctsSaleId: invoiceId,
        reason: "other",
        total: -3700,
        restatesSaleId: null,
        recordType: "R4",
        correctionKind: "I",
      }),
      expect.objectContaining({
        workingOrderId: other,
        customer: customerOf(invoiceId),
        total: 3700,
        recordType: "F1",
      }),
    ]);
    expect(reopeningOf(billId)).toEqual({ closedHow: "printed", corrective: filed[0]!.id });
    expect(await dishesOnTwoLiveDocuments(billId, other)).toEqual([]);
  });

  it("files an R1 by differences when an earlier correction was by differences and dishes only moved", async () => {
    const { party, billId, invoiceId } = await reopenedFullInvoiceCorrectedByDifferences();
    const other = await moveToNewBill(party, TORTE);
    const before = lastSaleRowid();

    ok(await printBill(venue, party, other));

    const filed = filedSince(before);
    expect(filed).toEqual([
      expect.objectContaining({
        correctsSaleId: invoiceId,
        reason: "article_80",
        customer: customerOf(invoiceId),
        total: -1300,
        restatesSaleId: null,
        restatedTotal: null,
        recordType: "R1",
        correctionKind: "I",
      }),
      expect.objectContaining({
        workingOrderId: other,
        customer: customerOf(invoiceId),
        total: 1800,
        recordType: "F1",
      }),
    ]);
    expect(linesOf(filed[0]!.id)).toEqual([{ name: "Torte", gross: -1300 }]);
    expect(await dishesOnTwoLiveDocuments(billId, other)).toEqual([]);
  });

  it("files against the new customer's invoice once Change customer moved it", async () => {
    const { billId, saleId } = await fixture.fullInvoice(venue, { cash: "37.00" });
    const movedId = await moveTo({ venue }, saleId);
    ok(await reopenInPlace(venue, billId));
    await giveAway(billId, "House salad");
    const before = lastSaleRowid();

    ok(await closeReopened(billId));

    const filed = filedSince(before);
    expect(filed).toEqual([
      expect.objectContaining({
        correctsSaleId: movedId,
        reason: "article_80",
        customer: LIGHTHOUSE.taxId,
        recordType: "R1",
        correctionKind: "S",
      }),
    ]);
  });
});

describe("closing a reopened full invoice another document replaced", () => {
  it("files nothing when an invoice Change customer moved, whose earlier close added a dish, closes unchanged", async () => {
    const { billId, movedId } = await movedAfterOctopusAdded();
    ok(await reopenInPlace(venue, billId));
    const before = lastSaleRowid();

    ok(await closeReopened(billId, "unchanged"));

    expect(filedSince(before)).toEqual([]);
    expect(reopeningOf(billId)).toMatchObject({ corrective: null });
    expect(movedId).not.toBeNull();
  });

  it("files only what changed on an invoice Change customer moved, whose earlier close added a dish", async () => {
    const { billId, movedId } = await movedAfterOctopusAdded();
    ok(await reopenInPlace(venue, billId));
    await giveAway(billId, TORTE);
    const before = lastSaleRowid();

    ok(await closeReopened(billId));

    const filed = filedSince(before);
    expect(filed).toEqual([
      expect.objectContaining({
        correctsSaleId: movedId,
        customer: LIGHTHOUSE.taxId,
        total: -1800,
        recordType: "R1",
        correctionKind: "S",
      }),
    ]);
    expect(linesOf(filed[0]!.id)).toEqual([{ name: "Torte", gross: -1800 }]);
  });

  it("files an R4 by substitution, then a new full invoice, when dishes only moved off an invoice Change customer moved", async () => {
    const party = await seatedWith(venue, "Steak", "House salad", TORTE);
    await fixture.chooseFullInvoice(venue, party.tabId);
    await printed(venue, party);
    const movedId = await moveTo({ venue }, await fixture.saleOf(venue, party.tabId));
    ok(await reopenInPlace(venue, party.tabId));
    const other = await moveToNewBill(party, TORTE);
    const before = lastSaleRowid();

    ok(await printBill(venue, party, other));

    const filed = filedSince(before);
    expect(filed).toEqual([
      expect.objectContaining({
        correctsSaleId: movedId,
        restatesSaleId: movedId,
        reason: "other",
        customer: LIGHTHOUSE.taxId,
        total: -1800,
        restatedTotal: 3700,
        recordType: "R4",
        correctionKind: "S",
      }),
      expect.objectContaining({
        workingOrderId: other,
        customer: LIGHTHOUSE.taxId,
        total: 1800,
        recordType: "F1",
      }),
    ]);
    expect(linesOf(filed[0]!.id)).toEqual([{ name: "Torte", gross: -1800 }]);
    expect(reopeningOf(party.tabId)).toEqual({ closedHow: "split", corrective: filed[0]!.id });
    expect(await dishesOnTwoLiveDocuments(party.tabId, other)).toEqual([]);
  });

  it("files an R1 by substitution against the replacement when an amount changed on a replaced invoice", async () => {
    const { billId, replacementId } = await reopenedReplacement();
    await giveAway(billId, "House salad");
    const before = lastSaleRowid();

    ok(await closeReopened(billId));

    expect(filedSince(before)).toEqual([
      expect.objectContaining({
        correctsSaleId: replacementId,
        reason: "article_80",
        customer: customerOf(replacementId),
        total: -1200,
        recordType: "R1",
        correctionKind: "S",
      }),
    ]);
  });

  it("files an R4 by substitution, then a new full invoice, when dishes only moved off a replaced invoice", async () => {
    const { party, replacementId } = await reopenedReplacement();
    const other = await moveToNewBill(party, TORTE);
    const before = lastSaleRowid();

    ok(await printBill(venue, party, other));

    const filed = filedSince(before);
    expect(filed).toEqual([
      expect.objectContaining({
        correctsSaleId: replacementId,
        restatesSaleId: replacementId,
        reason: "other",
        customer: customerOf(replacementId),
        total: -1800,
        restatedTotal: 3700,
        recordType: "R4",
        correctionKind: "S",
      }),
      expect.objectContaining({
        workingOrderId: other,
        customer: customerOf(replacementId),
        total: 1800,
        recordType: "F1",
      }),
    ]);
    expect(linesOf(filed[0]!.id)).toEqual([{ name: "Torte", gross: -1800 }]);
    expect(reopeningOf(party.tabId)).toEqual({ closedHow: "split", corrective: filed[0]!.id });
    expect(await dishesOnTwoLiveDocuments(party.tabId, other)).toEqual([]);
  });

  it("closes a receipt made a full invoice, one dish moved: an R4 on the full invoice, then the new bill's", async () => {
    const { party, invoiceId } = await reopenedMadeFullInvoice();
    const other = await moveToNewBill(party, TORTE);
    const before = lastSaleRowid();

    ok(await printBill(venue, party, other));

    const filed = filedSince(before);
    expect(filed).toEqual([
      expect.objectContaining({
        correctsSaleId: invoiceId,
        restatesSaleId: invoiceId,
        reason: "other",
        customer: fixture.CUSTOMER_TAX_ID,
        total: -1800,
        restatedTotal: 3700,
        recordType: "R4",
        correctionKind: "S",
      }),
      expect.objectContaining({
        workingOrderId: other,
        customer: fixture.CUSTOMER_TAX_ID,
        total: 1800,
        recordType: "F1",
      }),
    ]);
    expect(linesOf(filed[0]!.id)).toEqual([{ name: "Torte", gross: -1800 }]);
    expect(reopeningOf(party.tabId)).toEqual({ closedHow: "split", corrective: filed[0]!.id });
    expect(await dishesOnTwoLiveDocuments(party.tabId, other)).toEqual([]);
  });

  it("files only what changed on a receipt made a full invoice whose earlier close added a dish", async () => {
    const party = await printed(venue, await seatedWith(venue, "Steak", TORTE));
    await payInCash(venue, party.tabId, "43.00");
    ok(await reopenInPlace(venue, party.tabId));
    await order(party, "Octopus");
    ok(await closeReopened(party.tabId));
    await payInCash(venue, party.tabId, "20.00");
    const invoiceId = await fixture.madeFullInvoiceOf(venue, party.tabId);
    ok(await reopenInPlace(venue, party.tabId));
    const unchanged = lastSaleRowid();
    ok(await closeReopened(party.tabId, "unchanged"));
    expect(filedSince(unchanged)).toEqual([]);
    ok(await reopenInPlace(venue, party.tabId));
    await giveAway(party.tabId, TORTE);
    const before = lastSaleRowid();

    ok(await closeReopened(party.tabId));

    const filed = filedSince(before);
    expect(filed).toEqual([
      expect.objectContaining({
        correctsSaleId: invoiceId,
        customer: fixture.CUSTOMER_TAX_ID,
        total: -1800,
        recordType: "R1",
        correctionKind: "S",
      }),
    ]);
    expect(linesOf(filed[0]!.id)).toEqual([{ name: "Torte", gross: -1800 }]);
  });

  it("files nothing when a receipt made a full invoice closes unchanged", async () => {
    const { party } = await reopenedMadeFullInvoice();
    const before = lastSaleRowid();

    ok(await closeReopened(party.tabId, "unchanged"));

    expect(filedSince(before)).toEqual([]);
  });

  it("files nothing when a receipt AEAT refused and Waitron replaced closes unchanged", async () => {
    const { party } = await reopenedReplacedReceipt();
    const before = lastSaleRowid();

    ok(await closeReopened(party.tabId, "unchanged"));

    expect(filedSince(before)).toEqual([]);
  });

  it("files an R5 by substitution against the replacement, then a new receipt, when a dish moved off a replaced receipt", async () => {
    const { party, replacementId } = await reopenedReplacedReceipt();
    const other = await moveToNewBill(party, TORTE);
    const before = lastSaleRowid();

    ok(await printBill(venue, party, other));

    const filed = filedSince(before);
    expect(filed).toEqual([
      expect.objectContaining({
        correctsSaleId: replacementId,
        customer: null,
        total: -1800,
        restatedTotal: 3700,
        recordType: "R5",
        correctionKind: "S",
      }),
      expect.objectContaining({
        workingOrderId: other,
        correctsSaleId: null,
        customer: null,
        total: 1800,
        recordType: "F2",
      }),
    ]);
    expect(linesOf(filed[0]!.id)).toEqual([{ name: "Torte", gross: -1800 }]);
    expect(reopeningOf(party.tabId)).toEqual({ closedHow: "split", corrective: filed[0]!.id });
    expect(await dishesOnTwoLiveDocuments(party.tabId, other)).toEqual([]);
  });
});

describe("closing a reopened full invoice Change customer moved after a middle dish was given back whole", () => {
  it("files nothing when it closes unchanged", async () => {
    const { billId } = await movedAfterHouseSaladGivenBack();
    const before = lastSaleRowid();

    ok(await closeReopened(billId, "unchanged"));

    expect(filedSince(before)).toEqual([]);
  });

  it("files one R1 by substitution of the Torte alone when the Torte is given away", async () => {
    const { billId, movedId } = await movedAfterHouseSaladGivenBack();
    await giveAway(billId, TORTE);
    const before = lastSaleRowid();

    ok(await closeReopened(billId));

    const filed = filedSince(before);
    expect(filed).toEqual([
      expect.objectContaining({
        correctsSaleId: movedId,
        customer: LIGHTHOUSE.taxId,
        total: -1800,
        recordType: "R1",
        correctionKind: "S",
      }),
    ]);
    expect(linesOf(filed[0]!.id)).toEqual([{ name: "Torte", gross: -1800 }]);
  });
});

/** Moves the reopened bill's invoice to Lighthouse, which files nothing, then closes it with Print;
 * the new invoice's id. */
async function moveThenPrint(billId: string, invoiceId: string): Promise<string> {
  const before = lastSaleRowid();
  const cookie = await inTx(venue, (tx) => fixture.adminTillCookie(tx, venue));
  const path = `/api/transactions/${invoiceId}/customer-change`;
  const body = { submissionId: randomUUID(), recipient: LIGHTHOUSE };
  expect(await send(venue.app, cookie, "POST", path, body)).toMatchObject({
    status: 200,
    json: { kind: "waiting" },
  });
  expect(filedSince(before)).toEqual([]);
  expect(await statusOf(venue, billId)).toBe("open");
  ok(await closeReopened(billId));
  return venue.db.get<{ id: string }>(
    sql`select invoice_sale_id as id from sale_reissues where original_sale_id = ${invoiceId}`,
  )!.id;
}

it("traces each row of a receipt's full invoice, moved after its middle dish was given back, to its own dish", async () => {
  const { party, invoiceId } = await reopenedMadeFullInvoice();
  ok(await closeReopened(party.tabId, "unchanged"));
  await giveBack(invoiceId, "12.00", "12.00");
  const movedId = await moveTo({ venue }, invoiceId);
  const dishes = await dishesOf(venue, party.tabId);
  const rows = venue.db.all<{ id: string; name: string }>(
    sql`select id, name from sale_lines where sale_id = ${movedId} order by line_no`,
  );
  const ownId = brandSaleId(await fixture.saleOf(venue, party.tabId));
  const ids = rows.map(({ id }) => id);
  const traced = await inTx(venue, (tx) => dishLinesOfRows(tx, ownId, ids));
  const nameOf = (dish: string) => dishes.find(({ id }) => id === dish)!.name;
  expect(rows.map(({ id, name }) => [name, traced.get(id)!.map(nameOf)])).toEqual([
    ["Steak", ["Steak"]],
    [TORTE, [TORTE]],
  ]);
});

describe("Change customer on a reopened full invoice whose dishes changed", () => {
  it("files, once the bill closes, the R4 for the dish moved off first, then credits what is left and invoices it to the new customer", async () => {
    const { party, billId, invoiceId } = await reopenedFullInvoice("Steak", "House salad", TORTE);
    const other = await moveToNewBill(party, TORTE);
    const before = lastSaleRowid();

    const newInvoiceId = await moveThenPrint(billId, invoiceId);

    const filed = filedSince(before);
    expect(filed).toEqual([
      expect.objectContaining({
        correctsSaleId: invoiceId,
        reason: "other",
        customer: customerOf(invoiceId),
        total: -1800,
        restatedTotal: 3700,
        recordType: "R4",
        correctionKind: "S",
      }),
      expect.objectContaining({
        correctsSaleId: invoiceId,
        customer: customerOf(invoiceId),
        total: -3700,
        recordType: "R4",
        correctionKind: "I",
      }),
      expect.objectContaining({
        id: newInvoiceId,
        correctsSaleId: null,
        customer: LIGHTHOUSE.taxId,
        total: 3700,
        recordType: "F1",
      }),
    ]);
    expect(linesOf(filed[0]!.id)).toEqual([{ name: "Torte", gross: -1800 }]);
    expect(linesOf(newInvoiceId).map((line) => line.name)).toEqual(["Steak", "House salad"]);
    expect(reopeningOf(billId)).toEqual({ closedHow: "printed", corrective: filed[0]!.id });

    const changed = lastSaleRowid();
    ok(await printBill(venue, party, other));
    expect(filedSince(changed)).toEqual([
      expect.objectContaining({ workingOrderId: other, correctsSaleId: null, total: 1800 }),
    ]);
    expect(await dishesOnTwoLiveDocuments(billId, other)).toEqual([]);
  });

  it("files, once the bill closes, the R1 for the dish given away first, then credits what is left and invoices it to the new customer", async () => {
    const { billId, invoiceId } = await reopenedFullInvoice("Steak", "House salad");
    await giveAway(billId, "House salad");
    const before = lastSaleRowid();

    const newInvoiceId = await moveThenPrint(billId, invoiceId);

    const filed = filedSince(before);
    expect(filed).toEqual([
      expect.objectContaining({
        correctsSaleId: invoiceId,
        reason: "article_80",
        customer: customerOf(invoiceId),
        recordType: "R1",
        correctionKind: "S",
      }),
      expect.objectContaining({
        correctsSaleId: invoiceId,
        customer: customerOf(invoiceId),
        recordType: "R4",
        correctionKind: "I",
      }),
      expect.objectContaining({
        id: newInvoiceId,
        correctsSaleId: null,
        customer: LIGHTHOUSE.taxId,
        recordType: "F1",
      }),
    ]);
    const [given, credit, reissue] = filed;
    expect(linesOf(given!.id)).toEqual([
      { name: "House salad", gross: -linesOf(invoiceId)[1]!.gross },
    ]);
    expect(given!.restatedTotal).toBe(linesOf(invoiceId)[0]!.gross);
    expect(credit!.total).toBe(-given!.restatedTotal!);
    expect(reissue!.total).toBe(given!.restatedTotal);
    expect(linesOf(newInvoiceId).map((line) => line.name)).toEqual(["Steak"]);
    expect(reopeningOf(billId)).toEqual({ closedHow: "printed", corrective: given!.id });
  });
});

describe("closing a copied invoice whose earlier document gave money back", () => {
  it("files nothing when an invoice Change customer moved after part of a dish was given back closes unchanged", async () => {
    const { billId, saleId } = await fixture.fullInvoice(venue, { cash: "37.00" });
    await giveBack(saleId, "25.00", "5.00");
    await moveTo({ venue }, saleId);
    ok(await reopenInPlace(venue, billId));
    const before = lastSaleRowid();

    ok(await closeReopened(billId, "unchanged"));

    expect(filedSince(before)).toEqual([]);
  });

  it("files nothing when an invoice Change customer moved after a whole dish was given back closes unchanged", async () => {
    const { billId, saleId } = await fixture.fullInvoice(venue, { cash: "37.00" });
    await giveBack(saleId, "12.00", "12.00");
    await moveTo({ venue }, saleId);
    ok(await reopenInPlace(venue, billId));
    const before = lastSaleRowid();

    ok(await closeReopened(billId, "unchanged"));

    expect(filedSince(before)).toEqual([]);
  });

  it("files only the dish given away on an invoice Change customer moved after part of another was given back", async () => {
    const { billId, saleId } = await fixture.fullInvoice(venue, { cash: "37.00" });
    await giveBack(saleId, "25.00", "5.00");
    const movedId = await moveTo({ venue }, saleId);
    ok(await reopenInPlace(venue, billId));
    await giveAway(billId, "House salad");
    const before = lastSaleRowid();

    ok(await closeReopened(billId));

    const filed = filedSince(before);
    expect(filed).toEqual([
      expect.objectContaining({ correctsSaleId: movedId, total: -1200, recordType: "R1" }),
    ]);
    expect(linesOf(filed[0]!.id)).toEqual([{ name: "House salad", gross: -1200 }]);
  });

  it("refuses giving away a dish part of which was given back before Change customer moved the invoice", async () => {
    const { billId, saleId } = await fixture.fullInvoice(venue, { cash: "37.00" });
    await giveBack(saleId, "25.00", "5.00");
    await moveTo({ venue }, saleId);
    ok(await reopenInPlace(venue, billId));
    const line = (await dishesOf(venue, billId)).find((row) => row.name === "Steak")!;

    const given = await send(
      venue.app,
      venue.cookie,
      "POST",
      `/api/working-orders/${billId}/adjustments`,
      {
        submissionId: randomUUID(),
        expectedRevision: await billRevisionOf(venue, billId),
        expectedEdit: await inTx(venue, (tx) => readBillEditState(tx, billId)),
        lineId: line.id,
        reasonId: await inTx(venue, (tx) => reasonIdOf(tx, GIVE_AWAY_REASON)),
        action: "comp",
        note: null,
      },
    );

    expect({ status: given.status, code: given.json.code }).toEqual({
      status: 409,
      code: "bill.dish_holds_goodwill",
    });
  });

  it("files nothing when a receipt made a full invoice after part of a dish was given back closes unchanged", async () => {
    const party = await printed(venue, await seatedWith(venue, "Steak", TORTE));
    await payInCash(venue, party.tabId, "43.00");
    await giveBack(await fixture.saleOf(venue, party.tabId), "25.00", "5.00");
    await fixture.madeFullInvoiceOf(venue, party.tabId);
    ok(await reopenInPlace(venue, party.tabId));
    const before = lastSaleRowid();

    ok(await closeReopened(party.tabId, "unchanged"));

    expect(filedSince(before)).toEqual([]);
  });
});

/** Gives `amount` back in cash on the sale's line filed at `gross`, as the administrator. */
async function giveBack(saleId: string, gross: string, amount: string) {
  const cookie = await inTx(venue, (tx) => fixture.adminTillCookie(tx, venue));
  const read = await send(venue.app, cookie, "GET", `/api/transactions/${saleId}/give-back`);
  const lines = (read.json as unknown as { lines: { id: string; gross: string }[] }).lines;
  const line = lines.find((entry) => entry.gross === gross)!;
  const reasonId = await inTx(venue, (tx) => reasonIdOf(tx, GIVE_AWAY_REASON));
  const request = fixture.ask("dishes", amount, { lineIds: [line.id] });
  const body = await fixture.giveBackBody(venue, cookie, saleId, request, reasonId);
  ok(await send(venue.app, cookie, "POST", `/api/transactions/${saleId}/give-back`, body));
}

/** A full invoice of a Steak and a Torte, reopened, an Octopus ordered and closed (an R1 adding
 * it), then moved by Change customer to Lighthouse: `movedId`. */
async function movedAfterOctopusAdded() {
  const { party, billId, invoiceId } = await reopenedFullInvoice("Steak", TORTE);
  await order(party, "Octopus");
  const before = lastSaleRowid();
  ok(await closeReopened(billId));
  expect(filedSince(before)).toEqual([
    expect.objectContaining({ correctsSaleId: invoiceId, total: 2000, recordType: "R1" }),
  ]);
  const movedId = await moveTo({ venue }, invoiceId);
  return { billId, movedId };
}

/** A full invoice of a Steak, a House salad and a Torte that AEAT refused and Waitron replaced,
 * then reopened in place: `replacementId`. */
async function reopenedReplacement() {
  const party = await seatedWith(venue, "Steak", "House salad", TORTE);
  await fixture.chooseFullInvoice(venue, party.tabId);
  await printed(venue, party);
  const replacementId = await replaceRefused(venue, await fixture.saleOf(venue, party.tabId));
  ok(await reopenInPlace(venue, party.tabId));
  return { party, billId: party.tabId, replacementId };
}

/** A paid receipt of a Steak, a House salad and a Torte that AEAT refused and Waitron replaced,
 * then reopened in place: `replacementId`. */
async function reopenedReplacedReceipt() {
  const party = await printed(venue, await seatedWith(venue, "Steak", "House salad", TORTE));
  await payInCash(venue, party.tabId, "55.00");
  const replacementId = await replaceRefused(
    venue,
    await fixture.saleOf(venue, party.tabId),
    "corrective",
  );
  ok(await reopenInPlace(venue, party.tabId));
  return { party, replacementId };
}

/** A paid full invoice of a Steak, a House salad and a Torte whose House salad, its middle row, was
 * given back whole, then moved by Change customer to Lighthouse (`movedId`, two rows: the Steak
 * and the Torte) and reopened in place. */
async function movedAfterHouseSaladGivenBack() {
  const party = await seatedWith(venue, "Steak", "House salad", TORTE);
  await fixture.chooseFullInvoice(venue, party.tabId);
  await printed(venue, party);
  await payInCash(venue, party.tabId, "55.00");
  const saleId = await fixture.saleOf(venue, party.tabId);
  await giveBack(saleId, "12.00", "12.00");
  const movedId = await moveTo({ venue }, saleId);
  expect(linesOf(movedId).map((line) => line.name)).toEqual(["Steak", "Torte"]);
  ok(await reopenInPlace(venue, party.tabId));
  return { billId: party.tabId, movedId };
}

/** A paid receipt of a Steak, a House salad and a Torte made a full invoice (`invoiceId`, Acme
 * SL), then reopened in place. */
async function reopenedMadeFullInvoice() {
  const party = await printed(venue, await seatedWith(venue, "Steak", "House salad", TORTE));
  await payInCash(venue, party.tabId, "55.00");
  const invoiceId = await fixture.madeFullInvoiceOf(venue, party.tabId);
  ok(await reopenInPlace(venue, party.tabId));
  return { party, invoiceId };
}

async function order(party: Party, name: string) {
  ok(
    await send(venue.app, venue.cookie, "POST", `/api/parties/${party.partyId}/groups`, {
      expectedEdit: await inTx(venue, (tx) => readBillEditState(tx, party.tabId)),
      submissionId: randomUUID(),
      expectedPartyRevision: revisionOf(venue, party.partyId),
      groups: [{ lines: [{ menuItemId: venue.offerFor(name), quantity: "1" }], release: "fire" }],
    }),
  );
}

function linesOf(saleId: string) {
  return venue.db.all<{ name: string; gross: number }>(
    sql`select name, line_gross as gross from sale_lines where sale_id = ${saleId} order by line_no`,
  );
}

/** {@link reopenedFullInvoice} of a Steak, a House salad and a Torte, after an administrator's
 * correction taking 5.00 off the Torte by differences, before it was reopened. */
async function reopenedFullInvoiceCorrectedByDifferences() {
  const party = await seatedWith(venue, "Steak", "House salad", TORTE);
  await fixture.chooseFullInvoice(venue, party.tabId);
  await printed(venue, party);
  const invoiceId = brandSaleId(await fixture.saleOf(venue, party.tabId));
  const [torte] = venue.db.all<{ id: string }>(
    sql`select id from sale_lines where sale_id = ${invoiceId} and name = ${TORTE}`,
  );
  await seedFullInvoiceCorrection(venue, invoiceId, "5.00", {
    sessionId: await adminSessionOf(venue),
    lineIds: [torte!.id],
    filing: "by differences",
  });
  ok(await reopenInPlace(venue, party.tabId));
  return { party, billId: party.tabId, invoiceId };
}
