import { randomUUID } from "node:crypto";
import { eq, sql } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import { billReopenings, sales } from "@waitron/db";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { createProduct } from "@waitron/menu";
import { manifestSets, migrationOptionsFor } from "@waitron/migrations";
import { readBillEditState } from "./bill-editing.js";
import { advanceBills, provisionAdvanceVenue, type AdvanceVenue } from "./testing/advance-bills.js";
import {
  fiscalRecordCount,
  inTx,
  partyRevisionOf,
  send,
  statusOf,
  type Answer,
} from "./testing/bill-venue.js";
import { settledBillSteps } from "./testing/settled-bill-fixture.js";
import { billRevisionOf, reopenInPlace } from "./testing/split-after-print-fixture.js";
import { offerProducts } from "./testing/zone-offers.js";
import "./errors.js";

// A goodwill refund files its own correction; a later reopening's close counts it as part of the
// bill as last closed, so the guest keeps the money (watcher, 14 Dec, option 1).
let advanceVenue: AdvanceVenue;
let flan: string;

useVenueDb({
  resetPerTest: false,
  migrations: migrationOptionsFor(manifestSets(), null),
  timeoutMs: 60_000,
  setup: async (db) => {
    advanceVenue = await provisionAdvanceVenue(db);
    db.run(sql`update device_profiles set capabilities = json_insert(capabilities, '$[#]', 'print-receipt')
      where name = 'Counter till'`);
    flan = await inTx(advanceVenue.venue, async (tx) => {
      const [{ categoryId }] = await tx.all<{ categoryId: string }>(
        sql`select category_id as categoryId from products where name = 'Croquettes'`,
      );
      const product = await createProduct(tx, {
        categoryId: categoryId!,
        name: "Flan",
        customerName: { es: "Flan (customer)" },
        kitchenName: "FLAN",
        pricingUnit: "each",
        unitPrice: "6.50",
      });
      return (await offerProducts(tx, { zone: "tables" })).offerFor(product.id);
    });
  },
});

const venue = () => advanceVenue.venue;
const { settledCardBill, tenderOf } = settledBillSteps(venue);
const { giveBack } = advanceBills(() => advanceVenue);

const ok = (answer: Answer) => expect(answer.status, JSON.stringify(answer.json)).toBe(200);

/** A €30.00 card bill, settled, €10.00 of it given back to the card as goodwill, then reopened. */
async function reopenedAfterGoodwill() {
  const bill = await settledCardBill();
  const [own] = await inTx(venue(), (tx) =>
    tx.select({ id: sales.id }).from(sales).where(eq(sales.workingOrderId, bill.tabId)),
  );
  await giveBack(own!.id, "10.00", (await tenderOf(bill.cardId)).id);
  expect(await correctionTotals(own!.id)).toEqual(["-10.00"]);
  ok(await reopenInPlace(venue(), bill.tabId));
  return { ...bill, saleId: own!.id };
}

/** The totals of the corrections of `saleId`, oldest first. */
async function correctionTotals(saleId: string): Promise<string[]> {
  const rows = venue().db.all<{ total: number }>(
    sql`select total from sales where corrects_sale_id = ${saleId} order by rowid`,
  );
  return rows.map(({ total }) => (total / 100).toFixed(2));
}

const close = async (billId: string, how: "unchanged" | "print") =>
  send(venue().app, venue().cookie, "POST", `/api/working-orders/${billId}/close-reopened`, {
    how,
    expectedRevision: await billRevisionOf(venue(), billId),
  });

const closedHowOf = (billId: string) =>
  inTx(venue(), (tx) =>
    tx
      .select({ how: billReopenings.closedHow, corrective: billReopenings.correctiveSaleId })
      .from(billReopenings)
      .where(eq(billReopenings.workingOrderId, billId)),
  );

/** Adds one €6.50 Flan to the bill and sends it, through the till's routes. */
async function sendFlan(partyId: string, billId: string) {
  const saved = await send(venue().app, venue().cookie, "PUT", `/api/parties/${partyId}/drafts`, {
    billId,
    draftId: null,
    revision: 0,
    expectedEdit: await inTx(venue(), (tx) => readBillEditState(tx, billId)),
    lines: [{ menuItemId: flan, quantity: "1" }],
  });
  ok(saved);
  const draft = saved.json.draft as { id: string; revision: number; lines: { id: string }[] };
  ok(
    await send(
      venue().app,
      venue().cookie,
      "POST",
      `/api/parties/${partyId}/drafts/${draft.id}/submit`,
      {
        dining: "eat_in",
        submissionId: randomUUID(),
        expectedPartyRevision: await partyRevisionOf(venue(), billId),
        draftRevision: draft.revision,
        groups: [{ lineIds: [draft.lines[0]!.id], release: "fire" }],
        expectedEdit: await inTx(venue(), (tx) => readBillEditState(tx, billId)),
      },
    ),
  );
}

describe("closing a bill reopened after a goodwill refund", () => {
  it("closes with Close, no changes, filing nothing", async () => {
    const { tabId, saleId } = await reopenedAfterGoodwill();
    const filed = fiscalRecordCount(venue());

    ok(await close(tabId, "unchanged"));

    expect(fiscalRecordCount(venue())).toBe(filed);
    expect(await correctionTotals(saleId)).toEqual(["-10.00"]);
    expect(await closedHowOf(tabId)).toEqual([{ how: "unchanged", corrective: null }]);
    expect(await statusOf(venue(), tabId)).toBe("settled");
  });

  it("prints with nothing changed, filing nothing, so the guest keeps the goodwill", async () => {
    const { tabId, saleId } = await reopenedAfterGoodwill();
    const filed = fiscalRecordCount(venue());

    ok(await close(tabId, "print"));

    expect(await correctionTotals(saleId)).toEqual(["-10.00"]);
    expect(fiscalRecordCount(venue())).toBe(filed);
    expect(await closedHowOf(tabId)).toEqual([{ how: "printed", corrective: null }]);
  });

  it("prints a €6.50 dish added as one correction of €6.50, the goodwill still given", async () => {
    const { tabId, partyId, saleId } = await reopenedAfterGoodwill();
    await sendFlan(partyId, tabId);
    const filed = fiscalRecordCount(venue());

    ok(await close(tabId, "print"));

    expect(fiscalRecordCount(venue())).toBe(filed + 1);
    expect(await correctionTotals(saleId)).toEqual(["-10.00", "6.50"]);
    const [restated] = venue().db.all<{ total: number | null }>(
      sql`select restated_total as total from sales where corrects_sale_id = ${saleId}
        order by rowid desc limit 1`,
    );
    expect(restated).toEqual({ total: 2650 });
  });
});
