import { TORTE } from "./testing/venue-dessert.js";
import { randomUUID } from "node:crypto";
import { and, asc, eq, sql } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import { adjustments, computeAdjustmentReport } from "@waitron/adjustments";
import { workingOrderLines } from "@waitron/db";
import { createExtraList, writeProductModifiers } from "@waitron/menu";
import { manifestSets, migrationOptionsFor } from "@waitron/migrations";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { currentBusinessDay, resolveVenueClock } from "@waitron/reporting";
import { decimalToCents } from "@waitron/shared";
import { readBillEditState } from "./bill-editing.js";
import { moveDishes } from "./testing/bill-action-fixture.js";
import { commandFor } from "./testing/party-venue.js";
import { REASONS } from "./testing/adjustment-venue.js";
import { billDiscountReads, holdDiscount, writtenAdjustments } from "./testing/bill-discounts.js";
import { inTx, seatedWith, send } from "./testing/bill-venue.js";
import { cancelBody, reasonIdOf } from "./testing/cancel-line.js";
import { addPortionRound } from "./testing/portion-bill.js";
import { provisionOrderVenue, type OrderVenue } from "./testing/order-venue.js";
import * as fixture from "./testing/split-after-print-fixture.js";
import { offerProducts } from "./testing/zone-offers.js";
import { readOrderRevision } from "./working-order-context.js";
import "./errors.js";

// Reopen to split copies a printed bill's dishes at their list prices and holds each of its comps
// and discounts on the new bill again (plan A1621 D17, spec 8).
let venue: OrderVenue;
let house: string;
let extraListId: string;
let croquettesId: string;

useVenueDb({
  resetPerTest: false,
  migrations: migrationOptionsFor(manifestSets(), null),
  timeoutMs: 60_000,
  setup: async (db) => {
    venue = await provisionOrderVenue(db);
    await inTx(venue, async (tx) => {
      const ids = new Map(
        db
          .all<{ id: string; name: string }>(sql`select id, name from products`)
          .map((row) => [row.name, row.id]),
      );
      croquettesId = ids.get("Croquettes")!;
      const extras = await createExtraList(
        tx,
        {
          name: "Sides",
          customerName: null,
          kitchenName: null,
          minPicks: 0,
          maxPicks: 1,
          active: true,
          items: [{ productId: croquettesId, maxQuantity: 1, preselected: false, price: "1.00" }],
        },
        venue.cfg.locale,
      );
      extraListId = extras.id;
      await writeProductModifiers(tx, ids.get("Steak")!, [{ kind: "extras", id: extras.id }]);
      await offerProducts(tx, { zone: "tables" });
      house = await reasonIdOf(tx, REASONS.house);
    });
    db.run(sql`update device_profiles set capabilities = json_insert(capabilities, '$[#]', 'print-receipt')
      where name = 'Counter till'`);
  },
});

type Party = { partyId: string; tabId: string };
const reads = billDiscountReads(() => venue);

/** `name` sent once, a Steak with its Croquettes. */
const dish = (name: string) => ({
  menuItemId: venue.offerFor(name),
  quantity: "1",
  ...(name === "Steak"
    ? { extras: [{ listId: extraListId, picks: [{ productId: croquettesId, quantity: 1 }] }] }
    : {}),
});

/** A party seated with `names` sent to the kitchen. */
async function seat(...names: string[]): Promise<Party> {
  const party = await seatedWith(venue);
  await orderOn(party, party.tabId, names.map(dish));
  return party;
}

/** Sends `lines` to the kitchen on `billId` of the party. */
async function orderOn(party: Party, billId: string, lines: Record<string, unknown>[]) {
  const ordered = await send(
    venue.app,
    venue.cookie,
    "POST",
    `/api/parties/${party.partyId}/groups`,
    {
      billId,
      expectedEdit: await inTx(venue, (tx) => readBillEditState(tx, billId)),
      submissionId: randomUUID(),
      expectedPartyRevision: fixture.revisionOf(venue, party.partyId),
      groups: [{ lines, release: "fire" }],
    },
  );
  expect(ordered.status, JSON.stringify(ordered.json)).toBe(200);
}

/** Gives `terms` under the House reason through the comp window, on the dish or extra named
 * `name` or, when it is null, on the whole bill. */
async function give(
  billId: string,
  name: string | null,
  terms: { action: string; percentBp?: number; amount?: string },
  note: string | null = null,
  part: { quantity?: string; lineIds?: string[] } = {},
) {
  const lineNo =
    name === null
      ? 1
      : (await fixture.dishesOf(venue, billId)).find((line) => line.name === name)!.lineNo;
  const body = await cancelBody(venue.db, billId, lineNo);
  const given = await send(
    venue.app,
    venue.cookie,
    "POST",
    `/api/working-orders/${billId}/adjustments`,
    {
      ...body,
      ...(name === null ? { lineId: null } : {}),
      reasonId: house,
      ...terms,
      ...part,
      note,
    },
  );
  expect(given.status, JSON.stringify(given.json)).toBe(200);
}

/** Reopens the printed bill `billId`; answers the new bill. */
async function reopen(billId: string): Promise<string> {
  const answer = await fixture.split(venue, billId, venue.supervisorTill);
  expect(answer.status, JSON.stringify(answer.json)).toBe(200);
  return answer.json.billId as string;
}

function recordsOn(billId: string) {
  return inTx(venue, (tx) =>
    tx
      .select()
      .from(adjustments)
      .where(eq(adjustments.workingOrderId, billId))
      .orderBy(asc(sql`${adjustments}.rowid`)),
  );
}

/** The adjustments report's count and reduction in cents, for today. */
function reportTally() {
  return inTx(venue, async (tx) => {
    const clock = await resolveVenueClock(tx, venue.cfg.nodeId);
    const day = currentBusinessDay(clock);
    const { overall } = await computeAdjustmentReport(tx, {
      ...clock,
      fromBusinessDay: day,
      toBusinessDay: day,
    });
    return { count: overall.count, reduction: decimalToCents(overall.reduction) };
  });
}

/** Prices `billId`'s two bound Steaks and their Croquettes as bill-discounts-crystallise.test.ts's
 * `pizzasAt(101)` prices its pizzas and olives: the first Steak at 1.00 listed at 1.01, the second
 * at 1.01, each Croquettes 0.125 at 10.03, so they file apart and a cent off the second Steak
 * files them together, taking nothing off the invoice. Answers the second Steak's line. */
async function roundingTakesNothing(billId: string): Promise<string> {
  const steaks = (await fixture.dishesOf(venue, billId)).filter(
    (line) => line.parentLineId === null,
  );
  expect(steaks.map(({ cohortId }) => cohortId !== null)).toEqual([true, true]);
  const [one, two] = steaks;
  await inTx(venue, async (tx) => {
    await tx
      .update(workingOrderLines)
      .set({ unitPriceGross: 1003, quantity: 125, unitPrecision: 3, lineTotal: 125 })
      .where(
        and(
          eq(workingOrderLines.workingOrderId, billId),
          sql`${workingOrderLines.parentLineId} is not null`,
        ),
      );
    await tx
      .update(workingOrderLines)
      .set({ unitPriceGross: 100, listUnitPriceGross: 101, lineTotal: 100 })
      .where(eq(workingOrderLines.id, one!.id));
    await tx
      .update(workingOrderLines)
      .set({ unitPriceGross: 101, lineTotal: 101 })
      .where(eq(workingOrderLines.id, two!.id));
  });
  return two!.id;
}

const priced = (line: { name: string; unitPriceGross: number; lineTotal: number }) => ({
  name: line.name,
  unitPriceGross: line.unitPriceGross,
  lineTotal: line.lineTotal,
});

describe("Reopen to split gives a printed bill's discounts again", () => {
  it("holds a whole bill's 10% again on the new bill at list prices, covering a dish added there, and its record names the printed one", async () => {
    const party = await seat("Steak", TORTE);
    await give(party.tabId, null, { action: "discount_percent", percentBp: 1000 }, "Slow kitchen");
    await fixture.printed(venue, party);
    const [printedRecord] = await recordsOn(party.tabId);
    const printedTotal = (await fixture.invoiceOf(venue, party.tabId)).total;

    const newBill = await reopen(party.tabId);

    expect((await fixture.dishesOf(venue, newBill)).map(priced)).toEqual([
      { name: "Steak", unitPriceGross: 2500, lineTotal: 2500 },
      { name: "Croquettes", unitPriceGross: 100, lineTotal: 100 },
      { name: "Torte", unitPriceGross: 1800, lineTotal: 1800 },
    ]);
    const [held, ...others] = await reads.held(newBill);
    expect(others).toEqual([]);
    expect(held).toMatchObject({
      workingOrderId: newBill,
      lineId: null,
      setMenuLineId: null,
      action: "discount_percent",
      percentBp: 1000,
      amount: null,
      origin: "given",
      givenStage: null,
      reasonId: printedRecord!.reasonId,
      reasonName: printedRecord!.reasonName,
      policySnapshot: printedRecord!.policySnapshot,
      requestedBy: printedRecord!.requestedBy,
      approvedBy: printedRecord!.approvedBy,
      note: "Slow kitchen",
      reappliesAdjustmentId: printedRecord!.id,
    });
    expect(printedTotal).toBe(3960);
    expect(await reads.shown(newBill)).toBe("39.60");

    await orderOn(party, newBill, [dish("Red wine bottle")]);

    expect(await reads.shown(newBill)).toBe("66.60");
    expect((await fixture.serve(venue, party, newBill, "Red wine bottle")).status).toBe(200);
    const reprinted = await fixture.printBill(venue, party, newBill);
    expect(reprinted.status, JSON.stringify(reprinted.json)).toBe(200);
    expect(reprinted.json.total).toBe("66.60");
    const [record, ...more] = await recordsOn(newBill);
    expect(more).toEqual([]);
    expect(record).toMatchObject({
      lineId: null,
      action: "discount_percent",
      percentBp: 1000,
      reduction: 740,
      note: "Slow kitchen",
      reappliesAdjustmentId: printedRecord!.id,
    });
  });

  it("holds a dish's amount, a dish's Free and an extra's Free again on their copies, each at the stage its record holds", async () => {
    const party = await seat("Steak", TORTE, "Red wine bottle");
    await give(party.tabId, "Croquettes", { action: "comp" });
    await give(party.tabId, TORTE, { action: "comp" });
    await give(party.tabId, "Steak", { action: "discount_amount", amount: "0.50" });
    await fixture.printed(venue, party);
    const printedRecords = await recordsOn(party.tabId);
    const printedNames = new Map(
      (await fixture.dishesOf(venue, party.tabId)).map((line) => [line.id, line.name]),
    );

    const newBill = await reopen(party.tabId);

    const names = new Map(
      (await fixture.dishesOf(venue, newBill)).map((line) => [line.id, line.name]),
    );
    expect((await fixture.dishesOf(venue, newBill)).map(priced)).toEqual([
      { name: "Steak", unitPriceGross: 2500, lineTotal: 2500 },
      { name: "Croquettes", unitPriceGross: 100, lineTotal: 100 },
      { name: "Torte", unitPriceGross: 1800, lineTotal: 1800 },
      { name: "Red wine bottle", unitPriceGross: 3000, lineTotal: 3000 },
    ]);
    const held = (await reads.held(newBill)).map((row) => ({
      on: names.get(row.lineId!),
      action: row.action,
      percentBp: row.percentBp,
      amount: row.amount,
      origin: row.origin,
      givenStage: row.givenStage,
      reapplies: row.reappliesAdjustmentId,
    }));
    const recordOf = (name: string) =>
      printedRecords.find((record) => printedNames.get(record.lineId!) === name)!;
    expect(printedRecords.map(({ stage }) => stage)).toEqual(["fired", "fired", "fired"]);
    expect(held).toEqual(
      expect.arrayContaining([
        {
          on: "Croquettes",
          action: "comp",
          percentBp: null,
          amount: null,
          origin: "given",
          givenStage: recordOf("Croquettes").stage,
          reapplies: recordOf("Croquettes").id,
        },
        {
          on: "Torte",
          action: "comp",
          percentBp: null,
          amount: null,
          origin: "given",
          givenStage: recordOf(TORTE).stage,
          reapplies: recordOf(TORTE).id,
        },
        {
          on: "Steak",
          action: "discount_amount",
          percentBp: null,
          amount: 50,
          origin: "given",
          givenStage: recordOf("Steak").stage,
          reapplies: recordOf("Steak").id,
        },
      ]),
    );
    expect(held).toHaveLength(3);
    expect((await fixture.invoiceOf(venue, party.tabId)).total).toBe(5450);
    expect(await reads.shown(newBill)).toBe("54.50");
  });

  it("takes a discount given again off the new bill with Remove, like any held discount", async () => {
    const party = await seat("Steak", TORTE);
    await give(party.tabId, null, { action: "discount_percent", percentBp: 1000 });
    await fixture.printed(venue, party);
    const newBill = await reopen(party.tabId);
    const [held] = await reads.held(newBill);

    const removed = await send(
      venue.app,
      venue.cookie,
      "DELETE",
      `/api/working-orders/${newBill}/discounts/${held!.id}`,
      {
        submissionId: randomUUID(),
        expectedRevision: await inTx(venue, (tx) => readOrderRevision(tx, newBill)),
        expectedEdit: await inTx(venue, (tx) => readBillEditState(tx, newBill)),
      },
    );

    expect(removed.status, JSON.stringify(removed.json)).toBe(200);
    expect(await reads.held(newBill)).toEqual([]);
    expect(await reads.shown(newBill)).toBe("44.00");
  });

  it("holds a discount reopened twice once on the third bill, naming the second bill's record", async () => {
    const party = await seat("Steak", TORTE);
    await give(party.tabId, null, { action: "discount_percent", percentBp: 1000 });
    await fixture.printed(venue, party);
    const second = await reopen(party.tabId);
    await fixture.printed(venue, { ...party, tabId: second });
    const [secondRecord, ...more] = await recordsOn(second);
    expect(more).toEqual([]);

    const third = await reopen(second);

    const held = await reads.held(third);
    expect(held.map((row) => [row.action, row.percentBp, row.reappliesAdjustmentId])).toEqual([
      ["discount_percent", 1000, secondRecord!.id],
    ]);
    expect(secondRecord!.reappliesAdjustmentId).toBe((await recordsOn(party.tabId))[0]!.id);
    expect(await reads.shown(third)).toBe("39.60");
  });

  it("holds a Free given on one of a till row's two Tortes again on that portion's copy, joined to the other's, and records it at the new invoice as at the first", async () => {
    const party = await seatedWith(venue);
    await orderOn(party, party.tabId, [{ menuItemId: venue.offerFor(TORTE), quantity: "2" }]);
    const tartas = (await fixture.dishesOf(venue, party.tabId)).map(({ id }) => id);
    await give(party.tabId, TORTE, { action: "comp" }, null, { quantity: "1", lineIds: tartas });
    await fixture.printed(venue, party);
    const [printedRecord] = await recordsOn(party.tabId);
    expect(printedRecord!.splits).toHaveLength(1);
    const first = await inTx(venue, (tx) => writtenAdjustments(tx, party.tabId));

    const newBill = await reopen(party.tabId);

    const [whole, part] = await fixture.dishesOf(venue, newBill);
    expect(await reads.held(newBill)).toMatchObject([
      { lineId: part!.id, carvedFrom: whole!.id, action: "comp" },
    ]);
    await fixture.printed(venue, { ...party, tabId: newBill });
    expect(await inTx(venue, (tx) => writtenAdjustments(tx, newBill))).toEqual(
      first.map((record) => ({ ...record, reappliesAdjustmentId: printedRecord!.id })),
    );
  });

  it("holds 0.50 off a till row of two Torte portions again on each portion's copy, and records it at the new invoice as at the first", async () => {
    const party = await seatedWith(venue);
    const portions = await inTx(venue, (tx) =>
      addPortionRound(
        tx,
        venue.cfg,
        party.tabId,
        [{ menuItemId: venue.offerFor(TORTE), quantity: "2" }],
        { fire: true },
      ),
    );
    const lineIds = portions.map(({ lineId }) => lineId);
    expect(lineIds).toHaveLength(2);
    await give(party.tabId, TORTE, { action: "discount_amount", amount: "0.50" }, null, {
      lineIds,
    });
    await fixture.printed(venue, party);
    const [printedRecord] = await recordsOn(party.tabId);
    const first = await inTx(venue, (tx) => writtenAdjustments(tx, party.tabId));

    const newBill = await reopen(party.tabId);

    const copies = (await fixture.dishesOf(venue, newBill)).map(({ id }) => id);
    const held = await reads.held(newBill);
    expect(held.map(({ lineId }) => lineId).sort()).toEqual([...copies].sort());
    expect(new Set(held.map(({ givenTogether }) => givenTogether)).size).toBe(1);
    expect(held.reduce((sum, { amount }) => sum + amount!, 0)).toBe(50);
    await fixture.printed(venue, { ...party, tabId: newBill });
    expect(await inTx(venue, (tx) => writtenAdjustments(tx, newBill))).toEqual(
      first.map((record) => ({ ...record, reappliesAdjustmentId: printedRecord!.id })),
    );
  });
});

describe("Reopen to split and an amount the printed invoice took nothing of", () => {
  it("reopens the bill, holds nothing again for it, and the report counts it once", async () => {
    const before = await reportTally();
    const party = await seatedWith(venue);
    await orderOn(party, party.tabId, [{ ...dish("Steak"), quantity: "2" }]);
    const second = await roundingTakesNothing(party.tabId);
    await inTx(venue, (tx) =>
      holdDiscount(
        tx,
        { reasonId: { complaint: house }, staffId: venue.operatorId },
        {
          lineId: second,
          action: "discount_amount",
          percentBp: null,
          amount: 1,
          origin: "bill_share",
          sharedFromBillName: "Table 4",
        },
      ),
    );
    await fixture.printed(venue, party);
    const [printedRecord, ...others] = await recordsOn(party.tabId);
    expect(others).toEqual([]);
    expect(printedRecord).toMatchObject({ action: "discount_amount", reduction: 0 });

    const newBill = await reopen(party.tabId);

    expect(await reads.held(newBill)).toEqual([]);
    await fixture.printed(venue, { ...party, tabId: newBill });
    expect(await recordsOn(newBill)).toEqual([]);
    const after = await reportTally();
    expect({
      count: after.count - before.count,
      reduction: after.reduction - before.reduction,
    }).toEqual({
      count: 1,
      reduction: 0,
    });
  });
});

describe("Reopen to split and a share of another bill's discount", () => {
  it("takes 10% once when the dish moved off before printing comes back from its copy to the bill reopened, the waiter keeping it", async () => {
    const party = await seat("Steak", TORTE);
    await give(party.tabId, null, { action: "discount_percent", percentBp: 1000 });
    const move = async (from: string, to: string | null, name: string, keep?: "keep") => {
      const line = (await fixture.dishesOf(venue, from)).find((one) => one.name === name)!;
      const sent = {
        ...(await commandFor(venue, party.partyId)),
        operatorId: venue.operatorId,
        partyId: party.partyId,
      };
      const { billId } = await inTx(venue, (tx) =>
        moveDishes(tx, venue.cfg, from, to, [line.id], { ...sent, originalDiscounts: keep }),
      );
      return billId;
    };
    const copy = await move(party.tabId, null, TORTE);
    expect(await reads.shown(copy)).toBe("16.20");
    await fixture.printed(venue, party);

    const newBill = await reopen(party.tabId);
    await move(copy, newBill, TORTE, "keep");

    // The Steak 25.00, its Croquettes 1.00 and the Torte 18.00, less 10% once.
    expect(await reads.shown(newBill)).toBe("39.60");
  });

  it("holds a dish's share again as a share, which takes from the Steak alone and records at the new invoice as on the same bill never printed", async () => {
    /** A Steak with its Croquettes and a Torte, the Steak holding 4.00 as a share of Table 4's
     * discount, printed: its bill's lines and records once printed. */
    const printedWithShare = async (party: Party) => {
      const steak = (await fixture.dishesOf(venue, party.tabId)).find(
        ({ name }) => name === "Steak",
      )!;
      await inTx(venue, (tx) =>
        holdDiscount(
          tx,
          { reasonId: { complaint: house }, staffId: venue.operatorId },
          {
            lineId: steak.id,
            action: "discount_amount",
            percentBp: null,
            amount: 400,
            origin: "bill_share",
            sharedFromBillName: "Table 4",
            sharedFromPercentBp: 1000,
          },
        ),
      );
      await fixture.printed(venue, party);
    };
    const neverPrinted = await seat("Steak", TORTE);
    await printedWithShare(neverPrinted);
    const party = await seat("Steak", TORTE);
    await printedWithShare(party);
    const [printedRecord] = await recordsOn(party.tabId);

    const newBill = await reopen(party.tabId);

    const steak = (await fixture.dishesOf(venue, newBill)).find(({ name }) => name === "Steak")!;
    expect(await reads.held(newBill)).toMatchObject([
      {
        lineId: steak.id,
        action: "discount_amount",
        amount: 400,
        origin: "bill_share",
        sharedFromBillName: "Table 4",
        sharedFromPercentBp: 1000,
        givenStage: null,
        reappliesAdjustmentId: printedRecord!.id,
      },
    ]);
    await fixture.printed(venue, { ...party, tabId: newBill });
    expect((await fixture.dishesOf(venue, newBill)).map(priced)).toEqual(
      (await fixture.dishesOf(venue, neverPrinted.tabId)).map(priced),
    );
    expect(await inTx(venue, (tx) => writtenAdjustments(tx, newBill))).toEqual(
      (await inTx(venue, (tx) => writtenAdjustments(tx, neverPrinted.tabId))).map((record) => ({
        ...record,
        reappliesAdjustmentId: printedRecord!.id,
      })),
    );
  });
});
