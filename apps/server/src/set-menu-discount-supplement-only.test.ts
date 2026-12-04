import { randomUUID } from "node:crypto";
import { and, desc, eq, sql } from "drizzle-orm";
import { expect, it } from "vitest";
import { createAdjustmentReason } from "@waitron/adjustments";
import { adjustments } from "@waitron/db";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { updateMenuDetails } from "@waitron/menu";
import { manifestSets, migrationOptionsFor } from "@waitron/migrations";
import { SimulatorPaymentProvider } from "@waitron/payments";
import { applyAdjustment, previewAdjustment, type AdjustmentAsk } from "./adjustments-apply.js";
import { readBillEditState } from "./bill-editing.js";
import { insertPartyBill } from "./parties.js";
import { payForItems, previewPayForItems } from "./pay-for-items.js";
import { readOrderRevision } from "./working-order-context.js";
import { REASONS } from "./testing/adjustment-venue.js";
import { billDiscountReads, crystallised } from "./testing/bill-discounts.js";
import { moveDishes } from "./testing/bill-action-fixture.js";
import { ensureOperator } from "./testing/cancel-line.js";
import { placeGroups } from "./testing/group-submit-fixture.js";
import { commandFor, inTx, seatWithNoAllergies, type PartyVenue } from "./testing/party-venue.js";
import {
  addSpecDishesToFullMenu,
  setupSetMenuSpecVenue,
  specDeps,
  specGrouping,
  specLineId,
  specPayRequest,
  specRows,
  type SpecDish,
  type SpecVenue,
} from "./testing/set-menu-spec-fixture.js";

let spec: SpecVenue;
let venue: PartyVenue;
/** The ordinary menu's offer of each dish. */
let ordinary: Record<SpecDish, string>;

// The Daily is priced 0.00 here, so a comp or discount on it lands only on the Sirloin's 5.00.
useVenueDb({
  migrations: migrationOptionsFor(manifestSets(), null),
  resetPerTest: false,
  timeoutMs: 60_000,
  setup: async (db) => {
    spec = await setupSetMenuSpecVenue(db);
    venue = spec.venue;
    await inTx(venue, async (tx) => {
      await updateMenuDetails(tx, spec.daily.menuId, { setPrice: "0.00" });
      await ensureOperator(tx, venue.operator.personId);
    });
    ordinary = await addSpecDishesToFullMenu(spec);
  },
});

type Bill = { partyId: string; tabId: string };
type Terms = Pick<AdjustmentAsk, "action" | "percentBp" | "amount">;

const percent = (percentBp: number): Terms => ({ action: "discount_percent", percentBp });

/** A seated bill holding a Soup and Sirloin Daily (5.00, all of it the Sirloin's supplement) and
 * `items` beside it. */
async function soupAndSirloin(items: readonly string[] = []) {
  const bill: Bill = await seatWithNoAllergies(venue, await venue.table(randomUUID()));
  await inTx(venue, (tx) =>
    placeGroups(tx, venue.cfg, bill.partyId, {
      operatorId: venue.operator.personId,
      billId: bill.tabId,
      groups: [
        {
          lines: [
            ...(["Soup", "Sirloin"] as const).map((dish) => ({
              menuItemId: ordinary[dish],
              quantity: "1",
            })),
            ...items.map((item) => ({ menuItemId: venue.item(item), quantity: "1" })),
          ],
          release: "fire",
        },
      ],
    }),
  );
  expect(await specGrouping(spec, bill.tabId)).toMatchObject({
    rows: expect.arrayContaining([
      { what: "Sirloin", price: 500, in: "Daily menu 1" },
      { what: "Daily menu 1", price: 0 },
    ]),
    total: 500 + 200 * items.length,
  });
  return {
    bill,
    daily: await specLineId(spec, bill.tabId, "Daily menu"),
    soup: await specLineId(spec, bill.tabId, "Soup"),
    sirloin: await specLineId(spec, bill.tabId, "Sirloin"),
  };
}

const { held, shown } = billDiscountReads(() => venue);

async function total(billId: string) {
  return (await specRows(spec, billId)).reduce((sum, { lineTotal }) => sum + lineTotal, 0);
}

async function askFor(billId: string, lineId: string, terms: Terms): Promise<AdjustmentAsk> {
  return inTx(venue, async (tx) => ({
    orderId: billId,
    expectedEdit: await readBillEditState(tx, billId),
    expectedRevision: await readOrderRevision(tx, billId),
    lineId,
    reasonId: (
      await createAdjustmentReason(tx, { ...REASONS.house, name: `House ${randomUUID()}` })
    ).id,
    note: null,
    operatorId: venue.operator.personId,
    ...terms,
  }));
}

/** Applies the ask, which holds it on the bill and writes no record. */
async function hold(ask: AdjustmentAsk) {
  const { adjustmentIds } = await inTx(venue, (tx) =>
    applyAdjustment(
      tx,
      venue.cfg,
      { ...ask, admission: specDeps(spec).admission, submissionId: randomUUID() },
      venue.cfg.locale,
    ),
  );
  expect(adjustmentIds).toEqual([]);
}

/** Previews `terms` on the line, checking it wrote nothing, then applies them; answers the preview
 * and the id of what the apply recorded. */
async function previewThenApply(billId: string, lineId: string, terms: Terms) {
  const ask = await askFor(billId, lineId, terms);
  const before = await specRows(spec, billId);
  const preview = await inTx(venue, (tx) =>
    previewAdjustment(tx, venue.cfg, ask, venue.cfg.locale),
  );
  expect(await specRows(spec, billId)).toEqual(before);
  await hold(ask);
  // A set menu's comp or discount is held on the bill; its record is written with the invoice's
  // lines.
  await crystallised(venue, billId);
  const [written] = await venue.db
    .select({ id: adjustments.id })
    .from(adjustments)
    .where(and(eq(adjustments.workingOrderId, billId), eq(adjustments.lineId, lineId)))
    .orderBy(desc(sql`${adjustments}.rowid`))
    .limit(1);
  return { preview, id: written!.id };
}

async function otherBill(bill: Bill): Promise<Bill> {
  return {
    partyId: bill.partyId,
    tabId: await inTx(venue, (tx) => insertPartyBill(tx, venue.cfg, bill.partyId)),
  };
}

async function move(from: Bill, to: Bill, lineIds: string[]) {
  const command = await commandFor(venue, from.partyId);
  return inTx(venue, (tx) => moveDishes(tx, venue.cfg, from.tabId, to.tabId, lineIds, command));
}

it("moves a Daily whose 10% fell only on the Sirloin's supplement whole when both its dishes move, keeping the 10%", async () => {
  const { bill, daily, soup, sirloin } = await soupAndSirloin(["Water"]);
  await hold(await askFor(bill.tabId, daily, percent(1000)));
  const [ten] = await held(bill.tabId);
  expect(ten).toMatchObject({ setMenuLineId: daily, percentBp: 1000 });
  expect(await shown(bill.tabId)).toBe("6.50");
  const target = await otherBill(bill);

  await move(bill, target, [soup, sirloin]);

  expect(await held(bill.tabId)).toEqual([]);
  expect(await held(target.tabId)).toMatchObject([
    { id: ten!.id, setMenuLineId: await specLineId(spec, target.tabId, "Daily menu") },
  ]);
  expect(await shown(target.tabId)).toBe("4.50");
  expect(await shown(bill.tabId)).toBe("2.00");
  await crystallised(venue, target.tabId);
  expect(await specGrouping(spec, target.tabId)).toEqual({
    rows: [
      { what: "Soup", price: 0, in: "Daily menu 1" },
      { what: "Sirloin", price: 450, in: "Daily menu 1" },
      { what: "Daily menu 1", price: 0 },
    ],
    total: 450,
  });
  expect(await total(bill.tabId)).toBe(200);
});

it("previews and pays for both dishes of a Daily whose 10% fell only on the Sirloin's supplement at 4.50, the Daily going with them", async () => {
  const { bill, soup, sirloin } = await soupAndSirloin(["Water"]);
  const { id } = await previewThenApply(
    bill.tabId,
    await specLineId(spec, bill.tabId, "Daily menu"),
    percent(1000),
  );
  const picks = [soup, sirloin].map((lineId) => ({ lineId }));

  const before = await specRows(spec, bill.tabId);
  const preview = await previewPayForItems(
    specDeps(spec),
    venue.cfg,
    bill.tabId,
    { picks, method: "cash", tendered: "100.00" },
    venue.operator,
    null,
  );
  expect(await specRows(spec, bill.tabId)).toEqual(before);
  expect(preview.total).toBe("4.50");

  const paid = await payForItems(
    { ...specDeps(spec), provider: new SimulatorPaymentProvider(venue.db) },
    venue.cfg,
    bill.tabId,
    await specPayRequest(spec, bill, picks, { method: "cash", applied: "4.50", tendered: "4.50" }),
    venue.operator,
    null,
  );

  expect(paid.payment.outcome).toBe("received");
  expect(await total(paid.billId)).toBe(450);
  expect(await total(bill.tabId)).toBe(200);
  expect(
    await venue.db
      .select({ workingOrderId: adjustments.workingOrderId })
      .from(adjustments)
      .where(eq(adjustments.id, id)),
  ).toEqual([{ workingOrderId: bill.tabId }]);
});
