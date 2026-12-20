import { randomUUID } from "node:crypto";
import { eq, sql } from "drizzle-orm";
import { describe, expect, it, vi } from "vitest";
import { manifestSets, migrationOptionsFor } from "@waitron/migrations";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { billReopenings, taxpayer, workingOrders } from "@waitron/db";
import { saleId as brandSaleId } from "@waitron/shared";
import { readBillEditState } from "./bill-editing.js";
import { inTx, seatedWith, send, type Answer } from "./testing/bill-venue.js";
import { observedBillActionBody } from "./testing/bill-action-fixture.js";
import { GIVE_AWAY_REASON, reasonIdOf } from "./testing/cancel-line.js";
import * as fixture from "./testing/full-invoice-give-back.js";
import { adminSessionOf, seedFullInvoiceCorrection } from "./testing/invoice-correction.js";
import { LIGHTHOUSE, moveTo } from "./testing/moved-deferred-invoice.js";
import { provisionOrderVenue, type OrderVenue } from "./testing/order-venue.js";
import {
  billRevisionOf,
  dishesOf,
  printBill,
  printed,
  reopenInPlace,
  revisionOf,
} from "./testing/split-after-print-fixture.js";
import { offerProducts } from "./testing/zone-offers.js";

// Each answer the close's pre-check gives, to compare with what core then filed.
const preChecks = vi.hoisted(() => [] as boolean[]);
vi.mock("@waitron/core", async (importOriginal) => {
  const real = await importOriginal<typeof import("@waitron/core")>();
  return {
    ...real,
    canRestateCorrection: async (...args: Parameters<typeof real.canRestateCorrection>) => {
      const answer = await real.canRestateCorrection(...args);
      preChecks.push(answer);
      return answer;
    },
  };
});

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
    tipoFactura: string;
    tipoRectificativa: string | null;
  }>(sql`
    select s.id, s.working_order_id as workingOrderId, s.corrects_sale_id as correctsSaleId,
      s.restates_sale_id as restatesSaleId, s.correction_reason as reason,
      s.counterparty_tax_id as customer, s.total,
      r.tipo_factura as tipoFactura, r.tipo_rectificativa as tipoRectificativa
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

/** The dish lines charged by more than one live receipt of `billIds`, as their own sale and its
 * corrections stand. */
function dishesOnTwoLiveDocuments(...billIds: string[]) {
  return venue.db.all(sql`
    with own as (
      select id from sales
      where working_order_id in (select value from json_each(${JSON.stringify(billIds)}))
    ),
    rows as (
      select l.id, coalesce(l.corrects_line_id, l.id) as of, l.line_gross as gross, own.id as doc
      from sale_lines l join sales s on s.id = l.sale_id
      join own on own.id = s.id or own.id = s.corrects_sale_id
    ),
    charging as (
      select of, doc from rows group by of, doc having sum(gross) > 0
    )
    select link.dish_line_id as dish from charging
    join sale_line_dishes link on link.sale_line_id = charging.of
    group by link.dish_line_id having count(distinct charging.doc) > 1`);
}

/** Checks what each pre-check answered since `from` against what core filed for `filed`. */
function expectPreCheckAgrees(
  from: number,
  filed: { reason: string | null; restatesSaleId: string | null; tipoFactura: string },
) {
  const answers = preChecks.slice(from);
  expect(answers).toHaveLength(1);
  if (answers[0]) {
    expect(filed).toMatchObject({ reason: "other", tipoFactura: "R4" });
    expect(filed.restatesSaleId).not.toBeNull();
  } else {
    expect(filed).toMatchObject({ reason: "article_80", tipoFactura: "R1", restatesSaleId: null });
  }
}

describe("closing a reopened full invoice", () => {
  it("files one R1 by substitution when an amount changed and no dish moved", async () => {
    const { billId, invoiceId } = await reopenedFullInvoice("Steak", "House salad");
    await giveAway(billId, "House salad");
    const before = lastSaleRowid();
    const asked = preChecks.length;

    ok(await closeReopened(billId));

    const filed = filedSince(before);
    expect(filed).toEqual([
      expect.objectContaining({
        correctsSaleId: invoiceId,
        reason: "article_80",
        customer: customerOf(invoiceId),
        tipoFactura: "R1",
        tipoRectificativa: "S",
      }),
    ]);
    expect(filed[0]!.restatesSaleId).not.toBeNull();
    expect(preChecks.length).toBe(asked);
    expect(reopeningOf(billId)).toEqual({ closedHow: "printed", corrective: filed[0]!.id });
    expect(
      venue.db.all(sql`select sale_id as id from print_jobs where sale_id = ${filed[0]!.id}`),
    ).toEqual([{ id: filed[0]!.id }]);
  });

  it("files one R4 by substitution, then a new full invoice to the same customer, when dishes moved and none changed", async () => {
    const { party, billId, invoiceId } = await reopenedFullInvoice("Steak", "House salad", "Tarta");
    const other = await moveToNewBill(party, "Tarta");
    const before = lastSaleRowid();
    const asked = preChecks.length;

    ok(await printBill(venue, party, other));

    const filed = filedSince(before);
    expect(filed).toEqual([
      expect.objectContaining({
        correctsSaleId: invoiceId,
        reason: "other",
        customer: customerOf(invoiceId),
        tipoFactura: "R4",
        tipoRectificativa: "S",
      }),
      expect.objectContaining({
        workingOrderId: other,
        correctsSaleId: null,
        customer: customerOf(invoiceId),
        tipoFactura: "F1",
      }),
    ]);
    expectPreCheckAgrees(asked, filed[0]!);
    expect(reopeningOf(billId)).toEqual({ closedHow: "split", corrective: filed[0]!.id });
    expect(dishesOnTwoLiveDocuments(billId, other)).toEqual([]);
  });

  it("issues the moved dishes' bill as a receipt when staff change its invoice before it issues", async () => {
    const { party, billId, invoiceId } = await reopenedFullInvoice("Steak", "House salad", "Tarta");
    const other = await moveToNewBill(party, "Tarta");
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
      expect.objectContaining({ correctsSaleId: invoiceId, tipoFactura: "R4" }),
      expect.objectContaining({ workingOrderId: other, customer: null, tipoFactura: "F2" }),
    ]);
    expect(reopeningOf(billId)).toEqual({ closedHow: "split", corrective: filed[0]!.id });
  });

  it("files one R1 by substitution when an amount changed and a dish moved in one reopening", async () => {
    const { party, billId, invoiceId } = await reopenedFullInvoice("Steak", "House salad", "Tarta");
    const other = await moveToNewBill(party, "Tarta");
    await giveAway(billId, "House salad");
    const before = lastSaleRowid();

    ok(await printBill(venue, party, other));

    const filed = filedSince(before);
    expect(filed).toEqual([
      expect.objectContaining({
        correctsSaleId: invoiceId,
        reason: "article_80",
        tipoFactura: "R1",
        tipoRectificativa: "S",
      }),
      expect.objectContaining({
        workingOrderId: other,
        customer: customerOf(invoiceId),
        tipoFactura: "F1",
      }),
    ]);
    expect(reopeningOf(billId)).toEqual({ closedHow: "split", corrective: filed[0]!.id });
    expect(dishesOnTwoLiveDocuments(billId, other)).toEqual([]);
  });

  it("credits the invoice to zero with an R4, then issues the new full invoice, when every dish moved", async () => {
    const { party, billId, invoiceId } = await reopenedFullInvoice("Steak", "House salad");
    const before = lastSaleRowid();
    // The move leaves bill 1 owing nothing, which closes its reopening there and then.
    const other = await moveToNewBill(party, "Steak", "House salad");

    ok(await printBill(venue, party, other));

    const filed = filedSince(before);
    expect(filed).toEqual([
      expect.objectContaining({
        correctsSaleId: invoiceId,
        reason: "other",
        total: -3700,
        restatesSaleId: null,
        tipoFactura: "R4",
        tipoRectificativa: "I",
      }),
      expect.objectContaining({
        workingOrderId: other,
        customer: customerOf(invoiceId),
        total: 3700,
        tipoFactura: "F1",
      }),
    ]);
    expect(reopeningOf(billId)).toEqual({ closedHow: "printed", corrective: filed[0]!.id });
    expect(dishesOnTwoLiveDocuments(billId, other)).toEqual([]);
  });

  it("files an R1 by differences when an earlier correction was by differences and dishes only moved", async () => {
    const { party, billId, invoiceId } = await reopenedFullInvoiceCorrectedByDifferences();
    const other = await moveToNewBill(party, "Tarta");
    const before = lastSaleRowid();
    const asked = preChecks.length;

    ok(await printBill(venue, party, other));

    const filed = filedSince(before);
    expect(filed).toEqual([
      expect.objectContaining({
        correctsSaleId: invoiceId,
        reason: "article_80",
        restatesSaleId: null,
        tipoFactura: "R1",
        tipoRectificativa: "I",
      }),
      expect.objectContaining({ workingOrderId: other, tipoFactura: "F1" }),
    ]);
    expectPreCheckAgrees(asked, filed[0]!);
    expect(dishesOnTwoLiveDocuments(billId, other)).toEqual([]);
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
        tipoFactura: "R1",
        tipoRectificativa: "S",
      }),
    ]);
  });
});

/** {@link reopenedFullInvoice} of a Steak, a House salad and a Tarta, after an administrator's
 * correction taking 5.00 off the Tarta by differences, before it was reopened. */
async function reopenedFullInvoiceCorrectedByDifferences() {
  const party = await seatedWith(venue, "Steak", "House salad", "Tarta");
  await fixture.chooseFullInvoice(venue, party.tabId);
  await printed(venue, party);
  const invoiceId = brandSaleId(await fixture.saleOf(venue, party.tabId));
  const [tarta] = venue.db.all<{ id: string }>(
    sql`select id from sale_lines where sale_id = ${invoiceId} and name = 'Tarta'`,
  );
  await seedFullInvoiceCorrection(venue, invoiceId, "5.00", {
    sessionId: await adminSessionOf(venue),
    lineIds: [tarta!.id],
    filing: "by differences",
  });
  ok(await reopenInPlace(venue, party.tabId));
  return { party, billId: party.tabId, invoiceId };
}
