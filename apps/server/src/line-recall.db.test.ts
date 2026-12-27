import { randomUUID } from "node:crypto";
import { asc, eq, sql } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import {
  invoiceSeries,
  kitchenCourses,
  kitchenStations,
  lineServiceCancellations,
  orderEvents,
  orderGroups,
  parties,
  printJobs,
  products,
  sales,
  workingOrderLines,
  workingOrders,
} from "@waitron/db";
import { verifactuRecords } from "@waitron/fiscal-verifactu";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { createOptionList, createProduct, writeProductModifiers } from "@waitron/menu";
import { manifestSets, migrationOptionsFor } from "@waitron/migrations";
import type { ExtraSelection } from "@waitron/shared";
import { readBillEditState } from "./bill-editing.js";
import { kitchenTicketWords } from "./i18n/kitchen-ticket.js";
import { createCourse } from "./kitchen.js";
import { VENUE_SERVICE } from "./modules.js";
import { recallLine, type RecallAsk } from "./line-recall.js";
import { printHoldTickets } from "./order-group-hold-paper.js";
import { placeGroups } from "./order-group-submission.js";
import { readDrafts, saveDraft } from "./order-drafts.js";
import { createPartyBill } from "./parties.js";
import { advanceTicketItem } from "./working-order-kitchen-service.js";
import { markServed } from "./working-order-serving.js";
import { updateOrderLine } from "./testing/order-writer-fixture.js";
import { cashPayment } from "./testing/bill-venue.js";
import { printedLines } from "./testing/decode-ticket.js";
import { setStationPrinting } from "./testing/station-printing.js";
import { ticketItemsWithBill } from "./testing/ticket-items-with-bill.js";
import { offerProducts } from "./testing/zone-offers.js";
import {
  billWith,
  inTx,
  provisionAdjustmentVenue,
  type AdjustmentVenue,
  type RoundLine,
} from "./testing/adjustment-venue.js";

let venue: AdjustmentVenue;
let courseId: string;
/** A dish whose two options lists must each be answered, offered at the venue's tables. */
let tuna: {
  menuItemId: string;
  sauce: { listId: string; aioli: string; mojo: string };
  doneness: { listId: string; rare: string; well: string };
};
const words = kitchenTicketWords("es");

useVenueDb({
  resetPerTest: false,
  migrations: migrationOptionsFor(manifestSets(), null),
  timeoutMs: 60_000,
  setup: async (db) => {
    venue = await provisionAdjustmentVenue(db);
    courseId = (await inTx(venue, (tx) => createCourse(tx, { name: "Mains" }))).id;
    tuna = await inTx(venue, async (tx) => {
      const [burger] = await tx
        .select({ categoryId: products.categoryId })
        .from(products)
        .where(eq(products.id, venue.productId("Burger")));
      const dish = await createProduct(tx, {
        ...burger!,
        name: "Tuna",
        customerName: { es: "Seared tuna" },
        kitchenName: "TUNA",
        pricingUnit: "each",
        unitPrice: "20.00",
      });
      const list = (name: string, labels: string[]) =>
        createOptionList(
          tx,
          {
            name,
            customerName: null,
            kitchenName: null,
            defaultLabelId: null,
            active: true,
            labels: labels.map((label) => ({
              name: label,
              customerName: null,
              kitchenName: null,
              available: true,
            })),
          },
          venue.venueLocale,
        );
      const sauce = await list("Sauce", ["Aioli", "Mojo"]);
      const doneness = await list("Doneness", ["Rare", "Well"]);
      await writeProductModifiers(tx, dish.id, [
        { kind: "options", id: sauce.id },
        { kind: "options", id: doneness.id },
      ]);
      const offers = await offerProducts(tx, { zone: "tables", productIds: [dish.id] });
      const [aioli, mojo] = sauce.labels.map(({ id }) => id);
      const [rare, well] = doneness.labels.map(({ id }) => id);
      return {
        menuItemId: offers.offerFor(dish.id),
        sauce: { listId: sauce.id, aioli: aioli!, mojo: mojo! },
        doneness: { listId: doneness.id, rare: rare!, well: well! },
      };
    });
  },
});

/** Tuna with Aioli and Rare, sent with `note`, `quantity` of it. */
async function tunaBill(quantity = "1", note: string | null = null) {
  const bill = await billWith(venue, []);
  await inTx(venue, async (tx) =>
    placeGroups(tx, venue.cfg, bill.partyId, {
      expectedEdit: await readBillEditState(tx, bill.billId),
      groups: [
        {
          lines: [
            {
              menuItemId: tuna.menuItemId,
              quantity,
              ...(note === null ? {} : { note }),
              options: tunaAnswers(),
            },
          ],
          release: "fire",
        },
      ],
      operatorId: venue.staffId,
      billId: bill.billId,
    }),
  );
  return { ...bill, dishes: await dishesOf(bill.billId) };
}

function tunaAnswers(sauce: "aioli" | "mojo" = "aioli") {
  return [
    { listId: tuna.sauce.listId, labelId: tuna.sauce[sauce] },
    { listId: tuna.doneness.listId, labelId: tuna.doneness.rare },
  ];
}

type Line = typeof workingOrderLines.$inferSelect;

/** The bill's dish lines (no extras), in line order. */
async function dishesOf(billId: string): Promise<Line[]> {
  const rows = await inTx(venue, (tx) =>
    tx
      .select()
      .from(workingOrderLines)
      .where(eq(workingOrderLines.workingOrderId, billId))
      .orderBy(asc(workingOrderLines.lineNo)),
  );
  return rows.filter((row) => row.parentLineId === null);
}

async function order(lines: RoundLine[], release: "fire" | "hold" = "fire") {
  const placed = await billWith(venue, lines, { release });
  return { ...placed, dishes: await dishesOf(placed.billId) };
}

/** What the till sends to recall `dishes`, read from the stored state now. */
async function askFor(
  bill: { partyId: string; billId: string },
  dishes: Line[],
  extras: RecallAsk["line"]["extras"] = [],
): Promise<RecallAsk> {
  return inTx(venue, async (tx) => {
    const [party] = await tx.select().from(parties).where(eq(parties.id, bill.partyId));
    const [row] = await tx.select().from(workingOrders).where(eq(workingOrders.id, bill.billId));
    const contexts = await VENUE_SERVICE.listLineContexts(tx, bill.billId);
    const menuItemId = contexts.find(
      (line) => line.workingOrderLineId === dishes[0]!.id,
    )!.menuItemId;
    return {
      submissionId: randomUUID(),
      lineIds: dishes.map((dish) => dish.id),
      expectedBillRevision: row!.revision,
      expectedPartyRevision: party!.revision,
      expectedEdit: await readBillEditState(tx, bill.billId),
      line: {
        menuItemId,
        variantId: null,
        options: [],
        extras,
        note: dishes[0]!.note,
      },
    };
  });
}

function recall(bill: { partyId: string; billId: string }, ask: RecallAsk) {
  return inTx(venue, (tx) =>
    recallLine(tx, venue.cfg, bill.partyId, bill.billId, ask, venue.staffId),
  );
}

async function snapshot(billId: string, partyId: string) {
  return inTx(venue, async (tx) => ({
    lines: await tx
      .select()
      .from(workingOrderLines)
      .where(eq(workingOrderLines.workingOrderId, billId))
      .orderBy(asc(workingOrderLines.lineNo)),
    tickets: await ticketItemsWithBill(tx).where(eq(workingOrderLines.workingOrderId, billId)),
    jobs: await tx.select({ id: printJobs.id }).from(printJobs),
    drafts: await readDrafts(tx, partyId),
    bill: await tx.select().from(workingOrders).where(eq(workingOrders.id, billId)),
    allergy: await VENUE_SERVICE.readPartyAllergy(tx, partyId),
  }));
}

/** Seats `guests` on the party's allergy answer and assigns `lines[i]` to guest `i`. */
async function assignGuests(partyId: string, guests: string[], lines: Line[]) {
  return inTx(venue, async (tx) => {
    await VENUE_SERVICE.writePartyAllergy(
      tx,
      partyId,
      { answer: "allergies", guests: guests.map((who) => ({ who, allergens: { milk: {} } })) },
      venue.staffId,
    );
    const saved = await VENUE_SERVICE.readPartyAllergy(tx, partyId);
    await VENUE_SERVICE.setAllergyLineTicks(
      tx,
      partyId,
      lines.map((line, i) => ({ guestId: saved.guests[i]!.id, workingLineId: line.id })),
    );
    return saved.guests.map(({ id }) => id);
  });
}

const sauce = (label: string) => ({
  listName: { en: "Sauce" },
  listCustomerName: null,
  listKitchenName: null,
  labelName: { en: label },
  labelCustomerName: null,
  labelKitchenName: null,
});

async function newJobs(before: { id: string }[]) {
  const known = new Set(before.map(({ id }) => id));
  const jobs = await inTx(venue, (tx) => tx.select().from(printJobs));
  return jobs.filter((job) => !known.has(job.id)).map((job) => printedLines(job.payload));
}

async function fiscalCounts() {
  return inTx(venue, async (tx) => ({
    sales: (await tx.select({ id: sales.id }).from(sales)).length,
    records: (await tx.select({ id: verifactuRecords.id }).from(verifactuRecords)).length,
    numbers: await tx
      .select({
        seriesId: invoiceSeries.id,
        last: sql<
          number | null
        >`(select max(${sales.invoiceNumber}) from ${sales} where ${sales.seriesId} = ${invoiceSeries.id})`,
      })
      .from(invoiceSeries)
      .orderBy(invoiceSeries.id),
  }));
}

async function expectRefused(
  bill: { partyId: string; billId: string },
  ask: RecallAsk,
  code: string,
  params?: Record<string, unknown>,
) {
  const before = await snapshot(bill.billId, bill.partyId);
  await expect(recall(bill, ask)).rejects.toMatchObject({
    code,
    ...(params === undefined ? {} : { params }),
  });
  expect(await snapshot(bill.billId, bill.partyId)).toEqual(before);
}

describe("recallLine", () => {
  it("takes a fired, unstarted dish off the bill into New order with one RECALLED slip", async () => {
    const bill = await order([{ name: "Pizza", olives: 2 }]);
    const dish = bill.dishes[0]!;
    await inTx(venue, (tx) =>
      tx
        .update(workingOrderLines)
        .set({ courseId, makeAtStationId: venue.stationId, note: "No basil" })
        .where(eq(workingOrderLines.id, dish.id)),
    );
    const stored = (await dishesOf(bill.billId))[0]!;
    const extras = [
      { listId: venue.pizzaExtras, picks: [{ productId: venue.olivesId, quantity: 2 }] },
    ];
    const ask = await askFor(bill, [stored], extras);
    expect(ask.expectedEdit.draftId).toBeNull();
    const before = await snapshot(bill.billId, bill.partyId);
    const fiscal = await fiscalCounts();

    const answer = await recall(bill, ask);

    expect(await dishesOf(bill.billId)).toEqual([]);
    const { guestCancelledDishes } = await import("./collection-view.js");
    const { readGuestLanguage } = await import("./guest-line-names.js");
    expect(
      await inTx(venue, async (tx) =>
        guestCancelledDishes(tx, bill.billId, await readGuestLanguage(tx, "en")),
      ),
    ).toEqual([]);
    const slips = await newJobs(before.jobs);
    expect(slips).toHaveLength(1);
    expect(slips[0]![0]).toBe(`*** ${words.recalled} ***`);
    expect(answer.draft!.lines).toHaveLength(1);
    expect(answer.draft!.lines[0]).toMatchObject({
      id: answer.recalledLineId,
      menuItemId: ask.line.menuItemId,
      variantId: null,
      menuVersionId: null,
      options: [],
      extras,
      note: "No basil",
      quantity: "1.000",
      courseId,
      makeAt: venue.stationId,
      noMerge: true,
      slot: 0,
      joinGroupId: null,
    });
    expect(answer.revision).toBeGreaterThan(ask.expectedBillRevision);
    expect(answer.partyRevision).toBeGreaterThan(ask.expectedPartyRevision);
    expect(answer.edit.draftId).toBe(answer.draft!.id);
    const events = await inTx(venue, (tx) =>
      tx
        .select({ kind: orderEvents.kind, detail: orderEvents.detail })
        .from(orderEvents)
        .where(eq(orderEvents.lineId, dish.id)),
    );
    expect(events).toContainEqual({
      kind: "dish.cancelled",
      detail: expect.objectContaining({ recalled: true }),
    });
    // Nothing reaches the tax side.
    expect(await fiscalCounts()).toEqual(fiscal);
  });

  it("counts a settling cash payment in the tax-side check it uses", async () => {
    const bill = await order([{ name: "Burger" }]);
    const fiscal = await fiscalCounts();
    const paid = await cashPayment(venue, venue.cookie.staff, bill.billId, "12.00");
    expect(paid.status, JSON.stringify(paid.json)).toBe(200);
    expect(await fiscalCounts()).not.toEqual(fiscal);
  });

  it("takes a row of two identical lines back as one draft line of two, in one correction", async () => {
    const bill = await order([{ name: "Burger", quantity: "2" }]);
    expect(bill.dishes).toHaveLength(2);
    const before = await snapshot(bill.billId, bill.partyId);
    const answer = await recall(bill, await askFor(bill, bill.dishes));
    expect(await dishesOf(bill.billId)).toEqual([]);
    const slips = await newJobs(before.jobs);
    expect(slips).toHaveLength(1);
    expect(slips[0]![0]).toBe(`*** ${words.recalled} ***`);
    expect(slips[0]!.join("\n")).toContain("BURG × 2");
    expect(answer.draft!.lines).toHaveLength(1);
    expect(answer.draft!.lines[0]).toMatchObject({ quantity: "2.000", noMerge: true });
  });

  describe("held dishes", () => {
    it("rejoins its held group, correcting printed HOLD paper", async () => {
      await inTx(venue, (tx) => setStationPrinting(tx, { printHeldWork: true }));
      try {
        const bill = await order([{ name: "Burger" }, { name: "Steak" }], "hold");
        const groupId = bill.dishes[0]!.groupId!;
        const [group] = await inTx(venue, (tx) =>
          tx.select().from(orderGroups).where(eq(orderGroups.id, groupId)),
        );
        if (group!.holdPrintedAt === null)
          await inTx(venue, (tx) => printHoldTickets(tx, venue.cfg, [groupId]));
        const before = await snapshot(bill.billId, bill.partyId);
        const answer = await recall(bill, await askFor(bill, [bill.dishes[0]!]));
        const slips = await newJobs(before.jobs);
        expect(slips).toHaveLength(1);
        expect(slips[0]![0]).toBe(`*** ${words.holdCancelled} ***`);
        expect(answer.draft!.lines[0]).toMatchObject({ slot: 0, joinGroupId: groupId });
      } finally {
        await inTx(venue, (tx) => setStationPrinting(tx, { printHeldWork: false }));
      }
    });

    it("as its group's only dish, becomes a new held group in the same place", async () => {
      const bill = await billWith(venue, []);
      await inTx(venue, async (tx) =>
        placeGroups(tx, venue.cfg, bill.partyId, {
          expectedEdit: await readBillEditState(tx, bill.billId),
          groups: [
            { lines: [{ menuItemId: venue.item("Burger"), quantity: "1" }], release: "hold" },
            { lines: [{ menuItemId: venue.item("Steak"), quantity: "1" }], release: "hold" },
          ],
          operatorId: venue.staffId,
          billId: bill.billId,
        }),
      );
      const dishes = await dishesOf(bill.billId);
      const [burger, steak] = dishes;
      expect(burger!.groupId).not.toBe(steak!.groupId);
      const answer = await recall(bill, await askFor(bill, [steak!]));
      const groups = await inTx(venue, (tx) =>
        tx.select().from(orderGroups).where(eq(orderGroups.partyId, bill.partyId)),
      );
      expect(groups.filter((group) => group.state === "held").map((group) => group.id)).toEqual([
        burger!.groupId,
      ]);
      expect(answer.draft!.lines[0]).toMatchObject({
        slot: 1,
        joinGroupId: null,
        afterGroupId: burger!.groupId,
      });
      expect(answer.draft!.lines[0]!.beforeGroupId).toBeUndefined();
    });

    it("as its group's only dish, takes New order's dishes joined to that group into its new group", async () => {
      const bill = await billWith(venue, []);
      await inTx(venue, async (tx) =>
        placeGroups(tx, venue.cfg, bill.partyId, {
          expectedEdit: await readBillEditState(tx, bill.billId),
          groups: [
            { lines: [{ menuItemId: venue.item("Burger"), quantity: "1" }], release: "hold" },
            { lines: [{ menuItemId: venue.item("Steak"), quantity: "1" }], release: "hold" },
          ],
          operatorId: venue.staffId,
          billId: bill.billId,
        }),
      );
      const [burger, steak] = await dishesOf(bill.billId);
      const joined = await inTx(venue, async (tx) =>
        saveDraft(tx, bill.partyId, venue.staffId, {
          expectedEdit: await readBillEditState(tx, bill.billId),
          billId: bill.billId,
          draftId: null,
          revision: 0,
          lines: [
            { menuItemId: venue.item("Burger"), quantity: "1", joinGroupId: steak!.groupId! },
          ],
        }),
      );
      const joinedId = joined.draft!.lines[0]!.id;

      const answer = await recall(bill, await askFor(bill, [steak!]));

      const lines = answer.draft!.lines;
      expect(lines.map(({ id }) => id).sort()).toEqual([answer.recalledLineId, joinedId].sort());
      for (const line of lines) {
        expect(line).toMatchObject({ slot: 1, joinGroupId: null, afterGroupId: burger!.groupId });
        expect(line.beforeGroupId).toBeUndefined();
      }
    });

    it("as its group's only dish, keeps New order's groups placed before and after that group in order", async () => {
      const bill = await billWith(venue, []);
      await inTx(venue, async (tx) =>
        placeGroups(tx, venue.cfg, bill.partyId, {
          expectedEdit: await readBillEditState(tx, bill.billId),
          groups: [
            { lines: [{ menuItemId: venue.item("Burger"), quantity: "1" }], release: "hold" },
            { lines: [{ menuItemId: venue.item("Steak"), quantity: "1" }], release: "hold" },
          ],
          operatorId: venue.staffId,
          billId: bill.billId,
        }),
      );
      const [burger, steak] = await dishesOf(bill.billId);
      const saved = await inTx(venue, async (tx) =>
        saveDraft(tx, bill.partyId, venue.staffId, {
          expectedEdit: await readBillEditState(tx, bill.billId),
          billId: bill.billId,
          draftId: null,
          revision: 0,
          lines: [
            {
              menuItemId: venue.item("Burger"),
              quantity: "1",
              slot: 1,
              afterGroupId: steak!.groupId!,
            },
            {
              menuItemId: venue.item("Pizza"),
              quantity: "1",
              slot: 2,
              beforeGroupId: steak!.groupId!,
            },
          ],
        }),
      );
      const [afterId, beforeId] = saved.draft!.lines.map(({ id }) => id);

      const answer = await recall(bill, await askFor(bill, [steak!]));

      const placeOf = (id: string) => {
        const line = answer.draft!.lines.find((candidate) => candidate.id === id)!;
        return {
          slot: line.slot,
          joinGroupId: line.joinGroupId,
          afterGroupId: line.afterGroupId,
          beforeGroupId: line.beforeGroupId,
        };
      };
      const after = { joinGroupId: null, afterGroupId: burger!.groupId, beforeGroupId: undefined };
      expect(placeOf(beforeId!)).toEqual({ slot: 1, ...after });
      expect(placeOf(answer.recalledLineId)).toEqual({ slot: 2, ...after });
      expect(placeOf(afterId!)).toEqual({ slot: 3, ...after });
    });

    it("as its group's only dish, leaves another bill's New order that named that group as it was", async () => {
      const bill = await billWith(venue, []);
      await inTx(venue, async (tx) =>
        placeGroups(tx, venue.cfg, bill.partyId, {
          expectedEdit: await readBillEditState(tx, bill.billId),
          groups: [
            { lines: [{ menuItemId: venue.item("Burger"), quantity: "1" }], release: "hold" },
            { lines: [{ menuItemId: venue.item("Steak"), quantity: "1" }], release: "hold" },
          ],
          operatorId: venue.staffId,
          billId: bill.billId,
        }),
      );
      const [, steak] = await dishesOf(bill.billId);
      const other = await inTx(venue, async (tx) => {
        const [party] = await tx.select().from(parties).where(eq(parties.id, bill.partyId));
        const { billId } = await createPartyBill(tx, venue.cfg, bill.partyId, {
          expectedPartyRevision: party!.revision,
        });
        return saveDraft(tx, bill.partyId, venue.staffId, {
          expectedEdit: await readBillEditState(tx, billId),
          billId,
          draftId: null,
          revision: 0,
          lines: [
            { menuItemId: venue.item("Bread"), quantity: "1", joinGroupId: steak!.groupId! },
            {
              menuItemId: venue.item("Water"),
              quantity: "1",
              slot: 1,
              afterGroupId: steak!.groupId!,
            },
            {
              menuItemId: venue.item("Pizza"),
              quantity: "1",
              slot: 2,
              beforeGroupId: steak!.groupId!,
            },
          ],
        });
      });

      await recall(bill, await askFor(bill, [steak!]));

      const [group] = await inTx(venue, (tx) =>
        tx.select().from(orderGroups).where(eq(orderGroups.id, steak!.groupId!)),
      );
      expect(group!.state).toBe("removed");
      const drafts = await inTx(venue, (tx) => readDrafts(tx, bill.partyId));
      expect(drafts.find(({ id }) => id === other.draft!.id)).toEqual(other.draft);
    });

    it("as the only held group, with no neighbour, goes at the end", async () => {
      const bill = await order([{ name: "Burger" }], "hold");
      const answer = await recall(bill, await askFor(bill, bill.dishes));
      expect(answer.draft!.lines[0]).toMatchObject({
        slot: 1,
        joinGroupId: null,
        afterGroupId: null,
      });
      expect(answer.draft!.lines[0]!.beforeGroupId).toBeUndefined();
    });

    it("a fired dish goes at slot 0", async () => {
      const bill = await order([{ name: "Burger" }]);
      const answer = await recall(bill, await askFor(bill, bill.dishes));
      expect(answer.draft!.lines[0]).toMatchObject({
        slot: 0,
        joinGroupId: null,
        afterGroupId: null,
      });
    });
  });

  describe("the kitchen", () => {
    async function started() {
      const bill = await order([{ name: "Burger" }]);
      const tickets = await inTx(venue, (tx) =>
        ticketItemsWithBill(tx).where(eq(workingOrderLines.workingOrderId, bill.billId)),
      );
      await inTx(venue, (tx) => advanceTicketItem(tx, tickets[0]!.id, "preparing"));
      return bill;
    }

    it("refuses a started dish", async () => {
      const bill = await started();
      await expectRefused(bill, await askFor(bill, bill.dishes), "ticket.already_started");
    });

    it("refuses a started dish even when the request says the kitchen agreed", async () => {
      const bill = await started();
      const ask: RecallAsk & { kitchenAgreed: boolean } = {
        ...(await askFor(bill, bill.dishes)),
        kitchenAgreed: true,
      };
      await expectRefused(bill, ask, "ticket.already_started", {
        ticketItemId: (await snapshot(bill.billId, bill.partyId)).tickets[0]!.id,
      });
    });

    it("still refuses a started dish after the kitchen agreed to change it", async () => {
      const bill = await started();
      await inTx(venue, async (tx) => {
        const [row] = await tx
          .select()
          .from(workingOrders)
          .where(eq(workingOrders.id, bill.billId));
        await updateOrderLine(
          tx,
          venue.cfg,
          bill.billId,
          bill.dishes[0]!.lineNo,
          { note: "No pickles", portionLineNos: [] },
          row!.revision,
          venue.staffId,
          undefined,
          true,
        );
      });
      const changed = await dishesOf(bill.billId);
      expect(changed[0]!.note).toBe("No pickles");
      await expectRefused(bill, await askFor(bill, changed), "ticket.already_started");
    });

    it("refuses a station that allows no change after sending", async () => {
      const bill = await order([{ name: "Burger" }]);
      await inTx(venue, (tx) =>
        tx
          .update(kitchenStations)
          .set({ changesAfterSending: "never" })
          .where(eq(kitchenStations.id, venue.stationId)),
      );
      try {
        await expectRefused(bill, await askFor(bill, bill.dishes), "ticket.already_fired");
      } finally {
        await inTx(venue, (tx) =>
          tx
            .update(kitchenStations)
            .set({ changesAfterSending: "held-or-waiting" })
            .where(eq(kitchenStations.id, venue.stationId)),
        );
      }
    });

    it("refuses a started dish at a station that allows no change after sending with ticket.already_started", async () => {
      const bill = await started();
      await inTx(venue, (tx) =>
        tx
          .update(kitchenStations)
          .set({ changesAfterSending: "never" })
          .where(eq(kitchenStations.id, venue.stationId)),
      );
      try {
        await expectRefused(bill, await askFor(bill, bill.dishes), "ticket.already_started");
      } finally {
        await inTx(venue, (tx) =>
          tx
            .update(kitchenStations)
            .set({ changesAfterSending: "held-or-waiting" })
            .where(eq(kitchenStations.id, venue.stationId)),
        );
      }
    });

    it("refuses a served dish", async () => {
      const bill = await order([{ name: "Burger" }]);
      await inTx(venue, async (tx) => {
        const [party] = await tx.select().from(parties).where(eq(parties.id, bill.partyId));
        await markServed(
          tx,
          venue.cfg,
          bill.partyId,
          [{ lineId: bill.dishes[0]!.id, quantity: "1" }],
          {
            expectedPartyRevision: party!.revision,
            submissionId: randomUUID(),
            operatorId: venue.staffId,
          },
        );
      });
      await expectRefused(bill, await askFor(bill, bill.dishes), "ticket.already_served");
    });
  });

  describe("dishes New order cannot hold", () => {
    it("refuses a discounted dish", async () => {
      const bill = await order([{ name: "Burger" }]);
      await inTx(venue, (tx) =>
        tx
          .update(workingOrderLines)
          .set({ listUnitPriceGross: 1500 })
          .where(eq(workingOrderLines.id, bill.dishes[0]!.id)),
      );
      await expectRefused(bill, await askFor(bill, bill.dishes), "line_recall.discounted");
    });

    it("refuses a partly cancelled dish", async () => {
      const grouped = await billWith(venue, [{ name: "Burger", quantity: "2" }], {
        shape: "grouped",
      });
      const dish = (await dishesOf(grouped.billId))[0]!;
      await inTx(venue, (tx) =>
        tx.insert(lineServiceCancellations).values({
          lineId: dish.id,
          quantity: 1000,
          wasStarted: true,
          actorId: venue.staffId,
          cancelledAt: new Date().toISOString(),
        } as typeof lineServiceCancellations.$inferInsert),
      );
      await expectRefused(grouped, await askFor(grouped, [dish]), "line_recall.cancelled_part");
    });
  });

  it("refuses a row whose dishes wait in different held groups", async () => {
    const bill = await billWith(venue, []);
    await inTx(venue, async (tx) =>
      placeGroups(tx, venue.cfg, bill.partyId, {
        expectedEdit: await readBillEditState(tx, bill.billId),
        groups: [
          { lines: [{ menuItemId: venue.item("Burger"), quantity: "1" }], release: "hold" },
          { lines: [{ menuItemId: venue.item("Burger"), quantity: "1" }], release: "fire" },
        ],
        operatorId: venue.staffId,
        billId: bill.billId,
      }),
    );
    const dishes = await dishesOf(bill.billId);
    expect(dishes).toHaveLength(2);
    expect(dishes[0]!.groupId).not.toBe(dishes[1]!.groupId);
    await expectRefused(bill, await askFor(bill, dishes), "management.request_invalid", {
      field: "lineIds",
    });
  });

  describe("a row's dishes New order would hold as one line", () => {
    it.each<[string, Partial<Line>, Partial<Line>]>([
      ["their kitchen notes", { note: "No salt" }, { note: "Sauce on the side" }],
      ["a kitchen note only one has", {}, { note: "Sauce on the side" }],
      [
        "their option answers",
        { optionSnapshots: [sauce("Aioli")] },
        { optionSnapshots: [sauce("Mojo")] },
      ],
    ])("refuses dishes that differ in %s", async (_, first, second) => {
      const bill = await order([{ name: "Burger", quantity: "2" }]);
      await inTx(venue, async (tx) => {
        for (const [dish, change] of [
          [bill.dishes[0]!, first],
          [bill.dishes[1]!, second],
        ] as const)
          if (Object.keys(change).length > 0)
            await tx.update(workingOrderLines).set(change).where(eq(workingOrderLines.id, dish.id));
      });
      await expectRefused(
        bill,
        await askFor(bill, await dishesOf(bill.billId)),
        "management.request_invalid",
        { field: "lineIds" },
      );
    });

    it("refuses dishes whose extras differ", async () => {
      const bill = await order([{ name: "Pizza", olives: 2 }, { name: "Pizza" }]);
      expect(bill.dishes).toHaveLength(2);
      await expectRefused(bill, await askFor(bill, bill.dishes), "management.request_invalid", {
        field: "lineIds",
      });
    });

    it("takes back as one line dishes whose same option answers are stored in another order", async () => {
      const bill = await tunaBill("2");
      expect(bill.dishes).toHaveLength(2);
      const reversed = bill.dishes[1]!.optionSnapshots.map((answer) =>
        Object.fromEntries(Object.entries(answer).reverse()),
      ).reverse();
      expect(reversed).not.toEqual(bill.dishes[1]!.optionSnapshots);
      await inTx(venue, (tx) =>
        tx
          .update(workingOrderLines)
          .set({ optionSnapshots: reversed as Line["optionSnapshots"] })
          .where(eq(workingOrderLines.id, bill.dishes[1]!.id)),
      );
      const ask = await askFor(bill, await dishesOf(bill.billId));
      const answer = await recall(bill, { ...ask, line: { ...ask.line, options: tunaAnswers() } });
      expect(answer.draft!.lines).toEqual([expect.objectContaining({ quantity: "2.000" })]);
    });

    it("refuses dishes assigned to different guests' allergies", async () => {
      const bill = await order([{ name: "Burger", quantity: "2" }]);
      await assignGuests(bill.partyId, ["Window seat", "Door seat"], bill.dishes);
      await expectRefused(bill, await askFor(bill, bill.dishes), "management.request_invalid", {
        field: "lineIds",
      });
    });

    it("refuses dishes only one of which is assigned to a guest's allergy", async () => {
      const bill = await order([{ name: "Burger", quantity: "2" }]);
      await assignGuests(bill.partyId, ["Window seat"], [bill.dishes[0]!]);
      await expectRefused(bill, await askFor(bill, bill.dishes), "management.request_invalid", {
        field: "lineIds",
      });
    });
  });

  describe("a guest's allergy assignment", () => {
    it("moves to the New order line", async () => {
      const bill = await order([{ name: "Burger" }]);
      const [guestId] = await assignGuests(bill.partyId, ["Window seat"], bill.dishes);
      const answer = await recall(bill, await askFor(bill, bill.dishes));
      const allergy = await inTx(venue, (tx) => VENUE_SERVICE.readPartyAllergy(tx, bill.partyId));
      expect(allergy.ticks).toEqual([
        { guestId, draftLineId: answer.recalledLineId, workingLineId: null },
      ]);
    });

    it("of every dish of a row moves to its one New order line", async () => {
      const bill = await order([{ name: "Burger", quantity: "2" }]);
      const [guestId] = await assignGuests(bill.partyId, ["Window seat"], [bill.dishes[0]!]);
      await inTx(venue, async (tx) =>
        VENUE_SERVICE.setAllergyLineTicks(tx, bill.partyId, [
          { guestId, workingLineId: bill.dishes[1]!.id },
        ]),
      );
      const answer = await recall(bill, await askFor(bill, bill.dishes));
      const allergy = await inTx(venue, (tx) => VENUE_SERVICE.readPartyAllergy(tx, bill.partyId));
      expect(allergy.ticks).toEqual([
        { guestId, draftLineId: answer.recalledLineId, workingLineId: null },
      ]);
    });
  });

  describe("the New order line is built from the dish's own fields only", () => {
    it("holds the dish's own note and option answers", async () => {
      const bill = await tunaBill("1", "NUT ALLERGY");
      const ask = await askFor(bill, bill.dishes);
      const answer = await recall(bill, {
        ...ask,
        line: { ...ask.line, options: [...tunaAnswers()].reverse(), note: "  NUT ALLERGY " },
      });
      expect(answer.draft!.lines).toEqual([
        expect.objectContaining({
          menuItemId: tuna.menuItemId,
          options: [...tunaAnswers()].reverse(),
          extras: [],
          note: "NUT ALLERGY",
        }),
      ]);
    });

    async function allergyPizza() {
      const bill = await order([{ name: "Pizza", olives: 2 }]);
      await inTx(venue, (tx) =>
        tx
          .update(workingOrderLines)
          .set({ note: "NUT ALLERGY" })
          .where(eq(workingOrderLines.id, bill.dishes[0]!.id)),
      );
      const dishes = await dishesOf(bill.billId);
      const olives = (quantity: number) => [
        { listId: venue.pizzaExtras, picks: [{ productId: venue.olivesId, quantity }] },
      ];
      return { bill: { ...bill, dishes }, ask: await askFor(bill, dishes, olives(2)), olives };
    }

    it.each<
      [
        string,
        (line: RecallAsk["line"], olives: (n: number) => ExtraSelection[]) => RecallAsk["line"],
        string,
      ]
    >([
      ["no note", (line) => ({ ...line, note: null }), "line.note"],
      ["another note", (line) => ({ ...line, note: "No basil" }), "line.note"],
      ["no extras", (line) => ({ ...line, extras: [] }), "line.extras"],
      ["fewer olives", (line, olives) => ({ ...line, extras: olives(1) }), "line.extras"],
      [
        "olives on another list",
        (line) => ({
          ...line,
          extras: [{ listId: randomUUID(), picks: [{ productId: venue.olivesId, quantity: 2 }] }],
        }),
        "line.extras",
      ],
    ])("refuses a pizza with olives and a note asked back with %s", async (_, change, field) => {
      const { bill, ask, olives } = await allergyPizza();
      await expectRefused(
        bill,
        { ...ask, line: change(ask.line, olives) },
        "management.request_invalid",
        { field },
      );
    });

    it("holds the extras of a stored line of two pizzas as one pizza's", async () => {
      const placed = await billWith(venue, [{ name: "Pizza", quantity: "2", olives: 1 }], {
        shape: "grouped",
      });
      const dishes = await dishesOf(placed.billId);
      expect(dishes.map(({ quantity }) => quantity)).toEqual([2000]);
      const olives = [
        { listId: venue.pizzaExtras, picks: [{ productId: venue.olivesId, quantity: 1 }] },
      ];
      const answer = await recall(placed, await askFor(placed, dishes, olives));
      expect(answer.draft!.lines).toEqual([
        expect.objectContaining({ quantity: "2.000", extras: olives }),
      ]);
    });

    it("refuses extras the dish does not hold", async () => {
      const bill = await order([{ name: "Pizza" }]);
      await expectRefused(
        bill,
        await askFor(bill, bill.dishes, [
          { listId: venue.pizzaExtras, picks: [{ productId: venue.olivesId, quantity: 1 }] },
        ]),
        "management.request_invalid",
        { field: "line.extras" },
      );
    });

    it.each<[string, () => RecallAsk["line"]["options"]]>([
      ["another answer", () => tunaAnswers("mojo")],
      ["an answer missing", () => tunaAnswers().slice(0, 1)],
      ["no answers", () => []],
    ])("refuses option answers with %s", async (_, options) => {
      const bill = await tunaBill();
      const ask = await askFor(bill, bill.dishes);
      await expectRefused(
        bill,
        { ...ask, line: { ...ask.line, options: options() } },
        "management.request_invalid",
        { field: "line.options" },
      );
    });

    it("ignores a release override the request names", async () => {
      const bill = await order([{ name: "Burger" }], "hold");
      const ask = await askFor(bill, bill.dishes);
      const answer = await recall(bill, {
        ...ask,
        line: { ...ask.line, releaseOverride: "fire" } as RecallAsk["line"],
      });
      expect(answer.draft!.lines).toHaveLength(1);
      expect(answer.draft!.lines[0]).toMatchObject({ slot: 1, joinGroupId: null });
      expect(answer.draft!.lines[0]!.releaseOverride).toBeUndefined();
    });

    it("ignores a line id the request names, keeping New order's line of that id", async () => {
      const bill = await order([{ name: "Burger" }]);
      const kept = await inTx(venue, async (tx) =>
        saveDraft(tx, bill.partyId, venue.staffId, {
          expectedEdit: await readBillEditState(tx, bill.billId),
          billId: bill.billId,
          draftId: null,
          revision: 0,
          lines: [{ menuItemId: venue.item("Pizza"), quantity: "1" }],
        }),
      );
      const keptLine = kept.draft!.lines[0]!;
      const ask = await askFor(bill, bill.dishes);
      const answer = await recall(bill, {
        ...ask,
        line: { ...ask.line, id: keptLine.id } as RecallAsk["line"],
      });
      expect(answer.recalledLineId).not.toBe(keptLine.id);
      expect(answer.draft!.lines).toHaveLength(2);
      expect(answer.draft!.lines.find(({ id }) => id === keptLine.id)).toMatchObject({
        menuItemId: venue.item("Pizza"),
      });
    });
  });

  describe("lineIds", () => {
    it("matches an id written in capitals", async () => {
      const bill = await order([{ name: "Burger" }]);
      const ask = await askFor(bill, bill.dishes);
      await recall(bill, { ...ask, lineIds: ask.lineIds.map((id) => id.toUpperCase()) });
      expect(await dishesOf(bill.billId)).toEqual([]);
    });

    it("refuses a dish named twice", async () => {
      const bill = await order([{ name: "Burger" }]);
      const ask = await askFor(bill, bill.dishes);
      await expectRefused(
        bill,
        { ...ask, lineIds: [ask.lineIds[0]!, ask.lineIds[0]!.toUpperCase()] },
        "management.request_invalid",
        { field: "lineIds" },
      );
      expect(await dishesOf(bill.billId)).toHaveLength(1);
    });

    it("refuses a value that is not an id", async () => {
      const bill = await order([{ name: "Burger" }]);
      await expectRefused(
        bill,
        { ...(await askFor(bill, bill.dishes)), lineIds: ["burger"] },
        "management.request_invalid",
        { field: "lineIds" },
      );
    });
  });

  it("writes nothing when New order, saved after the dish has left the bill, refuses the dish's course (one transaction)", async () => {
    const bill = await order([{ name: "Burger" }]);
    const dish = bill.dishes[0]!;
    const gone = (await inTx(venue, (tx) => createCourse(tx, { name: `Gone ${randomUUID()}` }))).id;
    await inTx(venue, async (tx) => {
      await tx
        .update(workingOrderLines)
        .set({ courseId: gone })
        .where(eq(workingOrderLines.id, dish.id));
      await tx.update(kitchenCourses).set({ active: false }).where(eq(kitchenCourses.id, gone));
    });
    await expectRefused(bill, await askFor(bill, bill.dishes), "course.not_found");
    expect(await dishesOf(bill.billId)).toHaveLength(1);
  });

  it("writes nothing when New order's save is refused after the dish has left the bill, its held group has ended and its slip is queued (one transaction)", async () => {
    await inTx(venue, (tx) => setStationPrinting(tx, { printHeldWork: true }));
    try {
      const bill = await order([{ name: "Burger" }], "hold");
      const groupId = bill.dishes[0]!.groupId!;
      const [group] = await inTx(venue, (tx) =>
        tx.select().from(orderGroups).where(eq(orderGroups.id, groupId)),
      );
      if (group!.holdPrintedAt === null)
        await inTx(venue, (tx) => printHoldTickets(tx, venue.cfg, [groupId]));
      const groupsOf = () =>
        inTx(venue, (tx) =>
          tx.select().from(orderGroups).where(eq(orderGroups.partyId, bill.partyId)),
        );
      const before = { ...(await snapshot(bill.billId, bill.partyId)), groups: await groupsOf() };
      // Raises on New order's line only once all three have been written, so the recall cannot
      // succeed unless the refusal came too early.
      venue.db.run(
        sql.raw(`create trigger test_recall_late_refusal before insert on order_draft_lines
          when exists (select 1 from order_drafts where id = new.draft_id
              and party_id = '${bill.partyId}')
            and (select state from order_groups where id = '${groupId}') = 'removed'
            and not exists (select 1 from working_order_lines where group_id = '${groupId}')
            and (select count(*) from print_jobs) > ${before.jobs.length}
          begin select raise(abort, 'test refusal after the recall wrote'); end`),
      );
      try {
        await expect(recall(bill, await askFor(bill, bill.dishes))).rejects.toThrow(
          "test refusal after the recall wrote",
        );
      } finally {
        venue.db.run(sql.raw("drop trigger test_recall_late_refusal"));
      }
      expect({ ...(await snapshot(bill.billId, bill.partyId)), groups: await groupsOf() }).toEqual(
        before,
      );
    } finally {
      await inTx(venue, (tx) => setStationPrinting(tx, { printHeldWork: false }));
    }
  });
});
