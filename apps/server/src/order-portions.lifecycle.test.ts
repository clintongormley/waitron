import { cancelItemForTest } from "./testing/cancel-line.js";
import { testTradingAdmission } from "./testing/trading-admission.js";
import { setImmediate as yieldTurn } from "node:timers/promises";
import { randomUUID } from "node:crypto";
import { eq, sql } from "drizzle-orm";
import { createExtraList, createProduct, writeProductModifiers } from "@waitron/menu";
import { parties, ticketItems, workingOrderLines, workingOrders } from "@waitron/db";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { seedWorkingOrder } from "@waitron/db/testing/seed.js";
import { manifestSets, migrationOptionsFor } from "@waitron/migrations";
import { afterEach, describe, expect, it } from "vitest";
import { mergeCheckedBills } from "./bill-actions.js";
import { splitBill, transferItems } from "./testing/bill-action-fixture.js";
import { readBillEditState, readPartyBillIds } from "./bill-editing.js";
import { cancelItem } from "./line-cancel.js";
import { readCancellationContext } from "./line-cancel-context.js";
import { VENUE_SERVICE } from "./modules.js";
import { moveBill } from "./move-bill.js";
import { saveDraft, submitDraft, type BillEditExpected } from "./order-drafts.js";
import { expandPortionRows } from "./order-portions.js";
import { partyRevision, seatTable } from "./parties.js";
import { inTx, provisionBillVenue, send, type BillVenue } from "./testing/bill-venue.js";
import { cancelLine, cancelReasonId } from "./testing/cancel-line.js";
import { createTable } from "./testing/live-table.js";
import { addPortionRound, type PortionRef } from "./testing/portion-bill.js";
import { offerProducts, type ZoneOffers } from "./testing/zone-offers.js";
import { updateHeldOrder, updateOrderLine } from "./working-order-held-write.js";
import { splitLinesWithinOrder } from "./working-order-transfer.js";
import { advanceTicketItem } from "./working-order-kitchen-service.js";
import {
  insertTabRound,
  parkOrder,
  priceTabRound,
  type TabRoundLine,
} from "./working-order-open.js";
import { readTabLines, storedOrderTotal } from "./stored-order-lines.js";
import { readOrderRevision } from "./working-order-context.js";

afterEach(() => yieldTurn());

let venue: BillVenue;
let offers: ZoneOffers;
let ids: { burger: string; cheese: string; toppings: string; ham: string };

useVenueDb({
  resetPerTest: false,
  migrations: migrationOptionsFor(manifestSets(), null),
  timeoutMs: 60_000,
  setup: async (db) => {
    venue = await provisionBillVenue(db);
    ids = await inTx(venue, async (tx) => {
      const product = async (name: string, price: string) =>
        (
          await createProduct(tx, {
            categoryId: null,
            name,
            customerName: { [venue.cfg.locale]: `${name} (customer)` },
            kitchenName: name.toUpperCase(),
            pricingUnit: "each",
            unitPrice: price,
          })
        ).id;
      const burger = await product("Burger", "9.50");
      const ham = (
        await createProduct(tx, {
          categoryId: null,
          name: "Ham",
          customerName: { [venue.cfg.locale]: "Ham (customer)" },
          kitchenName: "HAM",
          pricingUnit: "weight",
          unitPrice: "24.90",
        })
      ).id;
      const cheese = await product("Cheese", "1.00");
      const toppings = (
        await createExtraList(
          tx,
          {
            name: "Toppings",
            customerName: null,
            kitchenName: null,
            minPicks: 0,
            maxPicks: null,
            active: true,
            items: [{ productId: cheese, maxQuantity: 2, preselected: false, price: null }],
          },
          venue.cfg.locale,
        )
      ).id;
      await writeProductModifiers(tx, burger, [{ kind: "extras", id: toppings }]);
      offers = await offerProducts(tx, {
        zone: { zoneId: venue.zoneId },
        orderStart: "table",
      });
      return { burger, cheese, toppings, ham };
    });
  },
});

const burgersWithCheese = (quantity: string): TabRoundLine[] =>
  offers.toOfferLines([
    {
      productId: ids.burger,
      quantity,
      extras: [{ listId: ids.toppings, picks: [{ productId: ids.cheese, quantity: 1 }] }],
    },
  ]);

/** A seated party whose first bill holds two sent burgers with cheese as portions, and an empty
 * second bill. */
async function fixture(fire = true, quantity = "2") {
  return inTx(venue, async (tx) => {
    const table = await createTable(tx, {
      label: `Life-${randomUUID().slice(0, 8)}`,
      zoneId: venue.zoneId,
    });
    const seated = await seatTable(tx, venue.cfg, {
      tableId: table.id,
      operatorId: venue.operatorId,
      guestCount: 2,
    });
    const other = await seedWorkingOrder(tx, {
      source: "dashboard",
      partyId: seated.partyId,
    });
    await VENUE_SERVICE.recordOrderContext(tx, other!.id, venue.zoneId);
    await VENUE_SERVICE.writePartyAllergy(
      tx,
      seated.partyId,
      { answer: "none", guests: [] },
      venue.operatorId,
    );
    const portions = await addPortionRound(
      tx,
      venue.cfg,
      seated.tabId,
      burgersWithCheese(quantity),
      {
        fire,
      },
    );
    return { partyId: seated.partyId, billId: seated.tabId, otherId: other!.id, portions };
  });
}
type Fixture = Awaited<ReturnType<typeof fixture>>;

function linesOf(billId: string) {
  return venue.db
    .select({
      id: workingOrderLines.id,
      lineNo: workingOrderLines.lineNo,
      parentLineId: workingOrderLines.parentLineId,
    })
    .from(workingOrderLines)
    .where(eq(workingOrderLines.workingOrderId, billId))
    .orderBy(workingOrderLines.lineNo);
}

function ticketItemsOf(billId: string) {
  return venue.db
    .select({ id: ticketItems.id, lineId: ticketItems.workingOrderLineId })
    .from(ticketItems)
    .innerJoin(workingOrderLines, eq(workingOrderLines.id, ticketItems.workingOrderLineId))
    .where(eq(workingOrderLines.workingOrderId, billId))
    .orderBy(ticketItems.id);
}

function eventsOf(portions: readonly Pick<PortionRef, "lineId">[]) {
  const wanted = new Set(portions.map((portion) => portion.lineId));
  return venue.db
    .all<{
      line_id: string;
      kind: string;
      from_order_id: string;
      to_order_id: string | null;
      actor_id: string | null;
    }>(
      sql`select line_id, kind, from_order_id, to_order_id, actor_id from order_events where kind like 'dish.%' order by rowid`,
    )
    .filter((event) => wanted.has(event.line_id));
}

function bindingOf(lineId: string) {
  return venue.db.all<{ line_id: string }>(
    sql`select id as line_id from working_order_lines where id = ${lineId} and cohort_id is not null`,
  );
}

function cancelledCohortOf(lineId: string) {
  return venue.db.all(
    sql`select json_extract(detail, '$.cohortId') as cohortId,
        json_extract(detail, '$.ordinal') as ordinal from order_events
        where line_id = ${lineId} and kind = 'dish.cancelled'`,
  );
}

/** Every row of the portion tables, in insertion order. */
function portionTables() {
  return Object.fromEntries(
    ["working_order_lines", "order_events"].map((name) => [
      name,
      venue.db.all(sql`select * from ${sql.identifier(name)} order by rowid`),
    ]),
  );
}

const edit = (billId: string) => inTx(venue, (tx) => readBillEditState(tx, billId));

async function command(p: Fixture) {
  const [row] = await venue.db.select().from(parties).where(eq(parties.id, p.partyId));
  return { partyId: p.partyId, expectedPartyRevision: row!.revision, operatorId: venue.adminId };
}

async function bothEdits(p: Pick<Fixture, "billId" | "otherId">): Promise<BillEditExpected[]> {
  return [await edit(p.billId), await edit(p.otherId)].sort((a, b) =>
    a.billId.localeCompare(b.billId),
  );
}

function transferFirst(p: Fixture, expectedEdits: BillEditExpected[]) {
  return command(p).then((ask) =>
    inTx(venue, (tx) =>
      transferItems(tx, venue.cfg, p.billId, p.otherId, [{ lineNo: 1 }], {
        ...ask,
        expectedEdits,
      }),
    ),
  );
}

describe("A803 portion lifecycle: moves", () => {
  it("a transferred portion keeps its line, ticket item and extra ids and records one moved event naming the operator", async () => {
    const p = await fixture();
    const [first] = p.portions;
    const before = await linesOf(p.billId);
    const firstFamily = before.filter(
      (line) => line.id === first!.lineId || line.parentLineId === first!.lineId,
    );
    expect(firstFamily).toHaveLength(2);
    const tickets = (await ticketItemsOf(p.billId)).filter((item) =>
      firstFamily.some((line) => line.id === item.lineId),
    );
    expect(tickets).not.toEqual([]);

    await transferFirst(p, await bothEdits(p));

    const moved = await linesOf(p.otherId);
    expect(moved.map((line) => line.id).sort()).toEqual(firstFamily.map((line) => line.id).sort());
    expect(await ticketItemsOf(p.otherId)).toEqual(
      [...tickets].sort((a, b) => a.id.localeCompare(b.id)),
    );
    expect(bindingOf(first!.lineId)).toEqual([{ line_id: first!.lineId }]);
    expect(eventsOf(p.portions)).toEqual([
      {
        line_id: first!.lineId,
        kind: "dish.moved",
        from_order_id: p.billId,
        to_order_id: p.otherId,
        actor_id: venue.adminId,
      },
    ]);
  });

  it("a merge records a moved event with its operator for each portion", async () => {
    const p = await fixture();
    const expectedEdits = await bothEdits(p);
    await inTx(venue, (tx) =>
      mergeCheckedBills(tx, venue.cfg, p.otherId, p.billId, {
        operatorId: venue.adminId,
        expectedEdits,
        invoiceChoice: undefined,
      }),
    );
    expect(eventsOf(p.portions)).toEqual(
      p.portions.map((portion) => ({
        line_id: portion.lineId,
        kind: "dish.moved",
        from_order_id: p.billId,
        to_order_id: p.otherId,
        actor_id: venue.adminId,
      })),
    );
  });

  it("a bill split records a moved event with its operator", async () => {
    const p = await fixture();
    const [first] = p.portions;
    const ask = { ...(await command(p)), expectedEdit: await edit(p.billId) };
    const result = await inTx(venue, (tx) =>
      splitBill(tx, venue.cfg, p.billId, [{ lineNo: 1 }], {
        ...ask,
        admission: testTradingAdmission(),
      }),
    );
    expect(eventsOf(p.portions)).toEqual([
      {
        line_id: first!.lineId,
        kind: "dish.moved",
        from_order_id: p.billId,
        to_order_id: result.billId,
        actor_id: venue.adminId,
      },
    ]);
  });

  it("a transfer refused for a stale editor leaves order lines and events exactly as before", async () => {
    const p = await fixture();
    const stale = await bothEdits(p);
    // A save after the request read the source bill makes its expectation stale.
    const expectedEdit = await edit(p.billId);
    await inTx(venue, (tx) =>
      saveDraft(tx, p.partyId, venue.adminId, {
        billId: p.billId,
        draftId: expectedEdit.draftId,
        revision: expectedEdit.draftRevision ?? 0,
        expectedEdit,
        lines: burgersWithCheese("1"),
      }),
    );
    const before = portionTables();
    await expect(transferFirst(p, stale)).rejects.toMatchObject({ code: "draft.out_of_date" });
    expect(portionTables()).toEqual(before);
  });
});

describe("A803 portion lifecycle: cancellations", () => {
  it("removing a portion with its charge records its cohort in the cancellation and removes its line", async () => {
    const p = await fixture();
    const [first, second] = p.portions;
    await inTx(venue, (tx) => cancelLine(tx, venue.cfg, p.billId, 1, undefined, venue.adminId));
    expect((await linesOf(p.billId)).some((line) => line.id === first!.lineId)).toBe(false);
    expect(bindingOf(first!.lineId)).toEqual([]);
    expect(cancelledCohortOf(first!.lineId)).toEqual([
      { cohortId: first!.pricingCohortId, ordinal: first!.ordinal },
    ]);
    expect(bindingOf(second!.lineId)).toEqual([{ line_id: second!.lineId }]);
    expect(eventsOf(p.portions)).toEqual([
      {
        line_id: first!.lineId,
        kind: "dish.cancelled",
        from_order_id: p.billId,
        to_order_id: null,
        actor_id: venue.adminId,
      },
    ]);
  });

  it("cancelling a portion's extra leaves the dish bound and records no event", async () => {
    const p = await fixture();
    const [first] = p.portions;
    const cheese = (await linesOf(p.billId)).find((line) => line.parentLineId === first!.lineId);
    await inTx(venue, (tx) =>
      cancelLine(tx, venue.cfg, p.billId, cheese!.lineNo, undefined, venue.adminId),
    );
    expect((await linesOf(p.billId)).some((line) => line.id === cheese!.id)).toBe(false);
    expect(bindingOf(first!.lineId)).toEqual([{ line_id: first!.lineId }]);
    expect(eventsOf(p.portions)).toEqual([]);
  });

  it("a saved edit that leaves an unsent portion out records a cancelled event and drops its binding", async () => {
    // The whole-order save refuses to leave out a portion the kitchen has.
    const p = await fixture(false);
    const [first, second] = p.portions;
    const [order] = await venue.db
      .select({ revision: workingOrders.revision })
      .from(workingOrders)
      .where(eq(workingOrders.id, p.billId));
    await updateHeldOrder(
      { admission: testTradingAdmission(), db: venue.db },
      venue.cfg,
      p.billId,
      {
        operatorId: venue.adminId,
        expectedEdit: await edit(p.billId),
        revision: order!.revision,
        lines: [
          {
            workingOrderLineId: second!.lineId,
            ...burgersWithCheese("1")[0]!,
          },
        ],
      },
    );
    expect(bindingOf(first!.lineId)).toEqual([]);
    expect(cancelledCohortOf(first!.lineId)).toEqual([
      { cohortId: first!.pricingCohortId, ordinal: first!.ordinal },
    ]);
    expect(bindingOf(second!.lineId)).toEqual([{ line_id: second!.lineId }]);
    expect(eventsOf(p.portions)).toEqual([
      {
        line_id: first!.lineId,
        kind: "dish.cancelled",
        from_order_id: p.billId,
        to_order_id: null,
        actor_id: venue.adminId,
      },
    ]);
  });

  it("Cancel item removing a portion records a cancelled event and drops its binding", async () => {
    const p = await fixture();
    const [first, second] = p.portions;
    await inTx(venue, async (tx) => {
      const [line] = await tx
        .select({ lineNo: workingOrderLines.lineNo })
        .from(workingOrderLines)
        .where(eq(workingOrderLines.id, first!.lineId));
      await cancelItemForTest(tx, venue.cfg, p.billId, line!.lineNo, undefined, venue.adminId);
    });
    expect(bindingOf(first!.lineId)).toEqual([]);
    expect(cancelledCohortOf(first!.lineId)).toEqual([
      { cohortId: first!.pricingCohortId, ordinal: first!.ordinal },
    ]);
    expect(bindingOf(second!.lineId)).toEqual([{ line_id: second!.lineId }]);
    expect(eventsOf(p.portions)).toEqual([
      {
        line_id: first!.lineId,
        kind: "dish.cancelled",
        from_order_id: p.billId,
        to_order_id: null,
        actor_id: venue.adminId,
      },
    ]);
  });

  it("a keep-charge cancellation records no event and keeps the binding", async () => {
    const p = await fixture();
    const [first] = p.portions;
    const [ticket] = await venue.db
      .select()
      .from(ticketItems)
      .where(eq(ticketItems.workingOrderLineId, first!.lineId));
    await inTx(venue, (tx) => advanceTicketItem(tx, ticket!.id, "preparing"));
    const [bill] = await venue.db
      .select({ revision: workingOrders.revision })
      .from(workingOrders)
      .where(eq(workingOrders.id, p.billId));
    await inTx(venue, async (tx) =>
      cancelItem(
        tx,
        venue.cfg,
        p.partyId,
        first!.lineId,
        {
          admission: testTradingAdmission(),
          submissionId: randomUUID(),
          quantity: "1",
          outcome: "keep_charge",
          reasonId: await cancelReasonId(tx),
          expectedPartyRevision: await partyRevision(tx, p.partyId),
          expectedBillRevision: bill!.revision,
          expectedEdit: await readBillEditState(tx, p.billId),
          expectedContext: await readCancellationContext(tx, p.partyId, first!.lineId),
        },
        venue.adminId,
      ),
    );
    expect(bindingOf(first!.lineId)).toEqual([{ line_id: first!.lineId }]);
    expect(eventsOf(p.portions)).toEqual([]);
  });
});

describe("A803 portion grouping: the bill line read", () => {
  it("says portion: true only on a dish line bound to a whole, unmeasured portion", async () => {
    const p = await fixture();
    const [first] = p.portions;
    const { unbound, measured } = await inTx(venue, async (tx) => {
      const plain = await priceTabRound(tx, venue.cfg, p.billId, burgersWithCheese("1"), "checked");
      await insertTabRound(tx, venue.cfg, plain, plain.rows);
      const weighed = await priceTabRound(
        tx,
        venue.cfg,
        p.billId,
        burgersWithCheese("1"),
        "checked",
      );
      const out = expandPortionRows(
        weighed.rows,
        weighed.lineContexts,
        weighed.rows.map(() => false),
        weighed.rows[0]!.lineNo,
      );
      await insertTabRound(tx, venue.cfg, { ...weighed, lineContexts: out.lineContexts }, out.rows);
      return { unbound: plain.rows[0]!.lineNo, measured: out.rows[0]!.lineNo };
    });
    const lines = await inTx(venue, (tx) => readTabLines(tx, p.billId));
    const portion = (lineNo: number) => lines.find((line) => line.lineNo === lineNo)!.portion;
    const extraOf = (lineNo: number) => lines.find((line) => line.parentLineNo === lineNo)!.portion;
    const firstNo = lines.find((line) => line.id === first!.lineId)!.lineNo;
    expect({
      bound: portion(firstNo),
      extra: extraOf(firstNo),
      measured: portion(measured),
      unbound: portion(unbound),
      unboundExtra: extraOf(unbound),
    }).toEqual({ bound: true, extra: false, measured: false, unbound: false, unboundExtra: false });
  });

  it("names one portion group for the portions rung as one dish, another for a second dish, and none for an unbound line", async () => {
    const p = await fixture();
    const { unbound, second } = await inTx(venue, async (tx) => {
      const plain = await priceTabRound(tx, venue.cfg, p.billId, burgersWithCheese("1"), "checked");
      await insertTabRound(tx, venue.cfg, plain, plain.rows);
      const again = await addPortionRound(tx, venue.cfg, p.billId, burgersWithCheese("1"));
      return { unbound: plain.rows[0]!.id!, second: again[0]!.lineId };
    });
    const lines = await inTx(venue, (tx) => readTabLines(tx, p.billId));
    const groupOf = (id: string) => lines.find((line) => line.id === id)!.portionGroup;
    const [first, other] = p.portions.map(({ lineId }) => groupOf(lineId));
    expect(first).toEqual(expect.any(String));
    expect(other).toBe(first);
    expect(groupOf(second)).toEqual(expect.any(String));
    expect(groupOf(second)).not.toBe(first);
    expect(groupOf(unbound)).toBeUndefined();
  });
});

describe("A803 portion lifecycle: end to end through a submitted draft", () => {
  /** A seated party at a fresh table whose first bill holds `quantity` burgers with cheese, sent
   * by submitting the operator's draft, and an empty second bill; the portions in line order. */
  async function submitted(quantity: string) {
    const p = await inTx(venue, async (tx) => {
      const table = await createTable(tx, {
        label: `Sub-${randomUUID().slice(0, 8)}`,
        zoneId: venue.zoneId,
      });
      const seated = await seatTable(tx, venue.cfg, {
        tableId: table.id,
        operatorId: venue.operatorId,
        guestCount: 2,
      });
      const other = await seedWorkingOrder(tx, {
        source: "dashboard",
        status: "open",
        nodeId: venue.cfg.nodeId,
        partyId: seated.partyId,
      });
      await VENUE_SERVICE.recordOrderContext(tx, other!.id, venue.zoneId);
      await VENUE_SERVICE.writePartyAllergy(
        tx,
        seated.partyId,
        { answer: "none", guests: [] },
        venue.operatorId,
      );
      return {
        partyId: seated.partyId,
        billId: seated.tabId,
        otherId: other!.id,
        tableId: table.id,
      };
    });
    const saved = await inTx(venue, async (tx) =>
      saveDraft(tx, p.partyId, venue.adminId, {
        billId: p.billId,
        draftId: null,
        revision: 0,
        expectedEdit: await readBillEditState(tx, p.billId),
        lines: burgersWithCheese(quantity),
      }),
    );
    const draft = saved.draft!;
    await inTx(venue, async (tx) =>
      submitDraft(tx, venue.cfg, p.partyId, draft.id, {
        submissionId: randomUUID(),
        expectedPartyRevision: await partyRevision(tx, p.partyId),
        operatorId: venue.adminId,
        expectedEdit: await readBillEditState(tx, p.billId),
        draftRevision: draft.revision,
        groups: [{ lineIds: draft.lines.map((line) => line.id), release: "fire" }],
      }),
    );
    const portions = venue.db.all<{ lineId: string; lineNo: number }>(
      sql`select id as lineId, line_no as lineNo from working_order_lines
          where working_order_id = ${p.billId} and cohort_id is not null order by line_no`,
    );
    return { ...p, portions };
  }
  type Submitted = Awaited<ReturnType<typeof submitted>>;

  async function ask(p: { partyId: string }) {
    return inTx(venue, async (tx) => ({
      partyId: p.partyId,
      expectedPartyRevision: await partyRevision(tx, p.partyId),
      operatorId: venue.adminId,
    }));
  }

  async function splitOff(p: Submitted, lineNo: number): Promise<string> {
    const command = { ...(await ask(p)), expectedEdit: await edit(p.billId) };
    return (
      await inTx(venue, (tx) =>
        splitBill(tx, venue.cfg, p.billId, [{ lineNo }], {
          ...command,
          admission: testTradingAdmission(),
        }),
      )
    ).billId;
  }

  async function payInCash(billId: string): Promise<void> {
    const total = await inTx(venue, (tx) => storedOrderTotal(tx, billId));
    const result = await send(
      venue.app,
      venue.cookie,
      "POST",
      `/api/working-orders/${billId}/payments`,
      {
        submissionId: randomUUID(),
        kind: "contribution",
        amount: total,
        method: "cash",
        tendered: total,
        applied: total,
        tip: "0.00",
      },
    );
    expect(result.status, JSON.stringify(result.json)).toBe(200);
  }

  /** The bill's filed rows in line order, each with the portions linked to it. */
  function filedRows(billId: string) {
    const rows = venue.db.all<{ id: string; name: string; quantity: number }>(
      sql`select sl.id, sl.name, sl.quantity from sale_lines sl
          join sales s on s.id = sl.sale_id
          where s.working_order_id = ${billId} order by sl.line_no`,
    );
    return rows.map(({ id, ...row }) => ({
      ...row,
      portions: venue.db
        .all<{ line_id: string }>(
          sql`select dish_line_id as line_id from sale_line_dishes where sale_line_id = ${id}
              order by line_id`,
        )
        .map((link) => link.line_id),
    }));
  }

  function dishCohorts(billId: string) {
    return venue.db.all<{ id: string; cohortId: string; ordinal: number; whole: number }>(
      sql`select id, cohort_id as cohortId, cohort_ordinal as ordinal, whole_portion as whole
          from working_order_lines where working_order_id = ${billId} and parent_line_id is null
          order by line_no`,
    );
  }

  it("a dish ordered x3 is three lines numbered 1 to 3 in one cohort", async () => {
    const p = await submitted("3");
    const dishes = dishCohorts(p.billId);
    expect(dishes.map(({ id, ordinal, whole }) => [id, ordinal, whole])).toEqual(
      p.portions.map(({ lineId }, index) => [lineId, index + 1, 1]),
    );
    expect(dishes[0]!.cohortId).toEqual(expect.any(String));
    expect(new Set(dishes.map(({ cohortId }) => cohortId))).toEqual(new Set([dishes[0]!.cohortId]));
  });

  it("reuses the cancelled last dish's ordinal on a new dish and links each surviving dish", async () => {
    const p = await fixture(false, "3");
    const lines = await linesOf(p.billId);
    const [, , cancelled] = p.portions;
    const cancelledLineNo = lines.find(({ id }) => id === cancelled!.lineId)!.lineNo;
    await inTx(venue, (tx) =>
      cancelLine(tx, venue.cfg, p.billId, cancelledLineNo, undefined, venue.adminId),
    );
    await inTx(venue, async (tx) => {
      await updateOrderLine(
        tx,
        venue.cfg,
        p.billId,
        lines[0]!.lineNo,
        { portionLineNos: [], quantity: "2" },
        await readOrderRevision(tx, p.billId),
        {
          admission: testTradingAdmission(),
          operatorId: venue.adminId,
          expectedEdit: await readBillEditState(tx, p.billId),
        },
      );
    });
    const dishes = dishCohorts(p.billId);
    expect(dishes.map(({ ordinal }) => ordinal)).toEqual([1, 2, 3]);
    expect(new Set(dishes.map(({ cohortId }) => cohortId)).size).toBe(1);
    expect(dishes.map(({ id }) => id)).not.toContain(cancelled!.lineId);
    await payInCash(p.billId);
    expect(filedRows(p.billId)).toEqual(
      ["Burger", "Cheese"].map((name) => ({
        name,
        quantity: 3000,
        portions: dishes.map(({ id }) => id).sort(),
      })),
    );
  });

  const cents = (amount: string) => Math.round(Number(amount) * 100);

  it("A803 portion lifecycle: moving one of two sent burgers with extras keeps its portion, ticket and extra ids and its kitchen state, both bills' totals add up, and paying the bill it moved to files it with its cheese", async () => {
    const p = await submitted("2");
    const [first] = p.portions;
    const family = (await linesOf(p.billId)).filter(
      (line) => line.id === first!.lineId || line.parentLineId === first!.lineId,
    );
    expect(family).toHaveLength(2);
    const [ticket] = await venue.db
      .select()
      .from(ticketItems)
      .where(eq(ticketItems.workingOrderLineId, first!.lineId));
    await inTx(venue, (tx) => advanceTicketItem(tx, ticket!.id, "preparing"));
    const total = await inTx(venue, (tx) => storedOrderTotal(tx, p.billId));

    const command = { ...(await ask(p)), expectedEdits: await bothEdits(p) };
    await inTx(venue, (tx) =>
      transferItems(tx, venue.cfg, p.billId, p.otherId, [{ lineNo: first!.lineNo }], command),
    );

    expect((await linesOf(p.otherId)).map((line) => line.id).sort()).toEqual(
      family.map((line) => line.id).sort(),
    );
    expect(bindingOf(first!.lineId)).toEqual([{ line_id: first!.lineId }]);
    const [moved] = await venue.db
      .select({
        id: ticketItems.id,
        state: ticketItems.state,
        billId: workingOrderLines.workingOrderId,
      })
      .from(ticketItems)
      .innerJoin(workingOrderLines, eq(workingOrderLines.id, ticketItems.workingOrderLineId))
      .where(eq(ticketItems.workingOrderLineId, first!.lineId));
    expect(moved).toEqual({ id: ticket!.id, state: "preparing", billId: p.otherId });
    const [left, other] = await inTx(venue, async (tx) => [
      await storedOrderTotal(tx, p.billId),
      await storedOrderTotal(tx, p.otherId),
    ]);
    expect(cents(left!) + cents(other!)).toBe(cents(total));
    expect(cents(other!)).toBe(cents(total) / 2);

    const paid = await send(
      venue.app,
      venue.cookie,
      "POST",
      `/api/working-orders/${p.otherId}/payments`,
      {
        submissionId: randomUUID(),
        kind: "share",
        shareOf: 1,
        method: "cash",
        tendered: other!,
        applied: other!,
        tip: "0.00",
      },
    );
    expect(paid.status, JSON.stringify(paid.json)).toBe(200);
    expect(filedRows(p.otherId)).toEqual([
      { name: "Burger", quantity: 1000, portions: [first!.lineId] },
      { name: "Cheese", quantity: 1000, portions: [first!.lineId] },
    ]);
  });

  it("A803 portion lifecycle: cheese cancelled on one of two burgers, then paid: two dish rows filed, each linked to its own portion, and the cheese left linked to its own burger's", async () => {
    const p = await submitted("2");
    const [first, second] = p.portions;
    const cheese = (await linesOf(p.billId)).find((line) => line.parentLineId === first!.lineId);
    await inTx(venue, (tx) =>
      cancelLine(tx, venue.cfg, p.billId, cheese!.lineNo, undefined, venue.adminId),
    );

    await payInCash(p.billId);

    expect(filedRows(p.billId)).toEqual([
      { name: "Burger", quantity: 1000, portions: [first!.lineId] },
      { name: "Burger", quantity: 1000, portions: [second!.lineId] },
      { name: "Cheese", quantity: 1000, portions: [second!.lineId] },
    ]);
  });

  it("A803 portion lifecycle: three checks split off a submitted bill file contiguous invoice numbers with every sale row linked", async () => {
    const p = await submitted("3");
    const [first, second, third] = p.portions;
    const a = await splitOff(p, first!.lineNo);
    const b = await splitOff(p, second!.lineNo);

    for (const billId of [a, b, p.billId]) await payInCash(billId);

    const issued = venue.db.all<{ bill: string; series: string; number: number }>(
      sql`select working_order_id as bill, series_id as series, invoice_number as number
          from sales where working_order_id in (${a}, ${b}, ${p.billId})
          order by invoice_number`,
    );
    expect(issued.map((sale) => sale.bill)).toEqual([a, b, p.billId]);
    expect(new Set(issued.map((sale) => sale.series)).size).toBe(1);
    expect(issued.map((sale) => sale.number - issued[0]!.number)).toEqual([0, 1, 2]);
    expect([a, b, p.billId].map((billId) => filedRows(billId))).toEqual(
      [first, second, third].map((portion) => [
        { name: "Burger", quantity: 1000, portions: [portion!.lineId] },
        { name: "Cheese", quantity: 1000, portions: [portion!.lineId] },
      ]),
    );
  });

  it("A803 portion lifecycle: a move refused for a stale editor leaves order lines, sale links and events as they were", async () => {
    const p = await submitted("2");
    const [, second] = p.portions;
    await payInCash(await splitOff(p, second!.lineNo));
    const stale = await edit(p.billId);
    const current = await edit(p.billId);
    await inTx(venue, (tx) =>
      saveDraft(tx, p.partyId, venue.adminId, {
        billId: p.billId,
        draftId: current.draftId,
        revision: current.draftRevision ?? 0,
        expectedEdit: current,
        lines: burgersWithCheese("1"),
      }),
    );
    const tables = () => ({
      ...portionTables(),
      sale_line_dishes: venue.db.all(sql`select * from sale_line_dishes order by rowid`),
    });
    const before = tables();
    expect(before.sale_line_dishes).not.toEqual([]);

    const command = { ...(await ask(p)), expectedEdit: stale };
    await expect(
      inTx(venue, (tx) =>
        splitBill(tx, venue.cfg, p.billId, [{ lineNo: p.portions[0]!.lineNo }], {
          ...command,
          admission: testTradingAdmission(),
        }),
      ),
    ).rejects.toMatchObject({ code: "draft.out_of_date" });
    expect(tables()).toEqual(before);
  });

  it("A1208 portion lifecycle: a counter order moved to a table holds portions, and one burger leaves with its cheese", async () => {
    const p = await submitted("1");
    const counter = await inTx(venue, (tx) =>
      offerProducts(tx, { zone: "counter", orderStart: "counter" }),
    );
    const movedId = randomUUID();
    await parkOrder({ db: venue.db }, venue.cfg, {
      id: movedId,
      lines: counter.toOfferLines([
        {
          productId: ids.burger,
          quantity: "2",
          extras: [{ listId: ids.toppings, picks: [{ productId: ids.cheese, quantity: 1 }] }],
        },
      ]),
      zoneId: counter.zoneId,
      operatorId: venue.operatorId,
    });
    await inTx(venue, async (tx) =>
      moveBill(
        tx,
        venue.cfg,
        movedId,
        { tableId: p.tableId },
        {
          expectedEdits: await Promise.all(
            [movedId, ...(await readPartyBillIds(tx, [p.partyId]))]
              .sort()
              .map((billId) => readBillEditState(tx, billId)),
          ),
          partyId: null,
          otherPartyId: p.partyId,
          expectedOtherPartyRevision: await partyRevision(tx, p.partyId),
          operatorId: venue.adminId,
        },
      ),
    );
    expect(
      (await venue.db.select().from(workingOrders).where(eq(workingOrders.id, movedId)))[0],
    ).toMatchObject({ partyId: p.partyId, status: "open" });

    const lines = venue.db.all<{ id: string; lineNo: number; quantity: number; dish: number }>(
      sql`select id, line_no as lineNo, quantity, parent_line_id is null as dish
          from working_order_lines where working_order_id = ${movedId} order by line_no`,
    );
    expect(lines.map((line) => [line.dish, line.quantity])).toEqual([
      [1, 1000],
      [0, 1000],
      [1, 1000],
      [0, 1000],
    ]);
    const [burger1, cheese1, burger2, cheese2] = lines;
    const portion1 = bindingOf(burger1!.id);
    expect(portion1).toHaveLength(1);
    expect(bindingOf(burger2!.id)).toHaveLength(1);
    expect(bindingOf(burger2!.id)).not.toEqual(portion1);
    expect([...bindingOf(cheese1!.id), ...bindingOf(cheese2!.id)]).toEqual([]);

    const expectedEdits = [await edit(movedId), await edit(p.billId)].sort((x, y) =>
      x.billId.localeCompare(y.billId),
    );
    const command = { ...(await ask(p)), expectedEdits };
    const before = (await linesOf(p.billId)).map((line) => line.id);
    await inTx(venue, (tx) =>
      transferItems(tx, venue.cfg, movedId, p.billId, [{ lineNo: burger1!.lineNo }], command),
    );

    expect((await linesOf(movedId)).map((line) => line.id)).toEqual([burger2!.id, cheese2!.id]);
    const arrived = (await linesOf(p.billId)).filter((line) => !before.includes(line.id));
    expect(arrived).toHaveLength(2);
    const [dish, extra] = arrived;
    expect(dish!.parentLineId).toBeNull();
    expect(extra!.parentLineId).toBe(dish!.id);
    expect(bindingOf(dish!.id)).toEqual(portion1);
    expect(
      venue.db.all(
        sql`select name, quantity, line_total as lineTotal from working_order_lines
            where id in (${dish!.id}, ${extra!.id}) order by line_no`,
      ),
    ).toEqual([
      { name: "Burger", quantity: 1000, lineTotal: 950 },
      { name: "Cheese", quantity: 1000, lineTotal: 100 },
    ]);
  });
});

describe("A803 A1195: a weighed portion leaves its bill whole", () => {
  const ham = (quantity: string): TabRoundLine[] =>
    offers.toOfferLines([{ productId: ids.ham, quantity }]);

  /** The fixture's party, with a bound 0.350 kg Ham portion sent on its first bill. */
  async function withHam() {
    const p = await fixture();
    const [weighed] = await inTx(venue, (tx) =>
      addPortionRound(tx, venue.cfg, p.billId, ham("0.350"), { fire: true }),
    );
    const lineNo = (await linesOf(p.billId)).find((line) => line.id === weighed!.lineId)!.lineNo;
    return { ...p, weighed: weighed!, lineNo };
  }

  it("A803 A1195: the whole 0.350 kg still moves, keeping its portion and writing one moved event", async () => {
    const p = await withHam();
    const ask = { ...(await command(p)), expectedEdits: await bothEdits(p) };
    await inTx(venue, (tx) =>
      transferItems(
        tx,
        venue.cfg,
        p.billId,
        p.otherId,
        [{ lineNo: p.lineNo, quantity: "0.350" }],
        ask,
      ),
    );
    expect((await linesOf(p.otherId)).map((line) => line.id)).toEqual([p.weighed.lineId]);
    expect(bindingOf(p.weighed.lineId)).toEqual([{ line_id: p.weighed.lineId }]);
    expect(eventsOf([p.weighed])).toEqual([
      {
        line_id: p.weighed.lineId,
        kind: "dish.moved",
        from_order_id: p.billId,
        to_order_id: p.otherId,
        actor_id: venue.adminId,
      },
    ]);
  });

  it("A803 A1195: inside its own bill, 0.100 kg of a bound weighed portion still splits off, the binding staying on the source line", async () => {
    const p = await withHam();
    const split = await inTx(venue, (tx) =>
      splitLinesWithinOrder(tx, venue.cfg, p.billId, [{ lineNo: p.lineNo, quantity: "0.100" }]),
    );
    const part = split.get(p.weighed.lineId)!;
    const rows = await venue.db
      .select({ id: workingOrderLines.id, quantity: workingOrderLines.quantity })
      .from(workingOrderLines)
      .where(eq(workingOrderLines.workingOrderId, p.billId));
    expect(rows.find((row) => row.id === p.weighed.lineId)?.quantity).toBe(250);
    expect(rows.find((row) => row.id === part.id)?.quantity).toBe(100);
    expect(bindingOf(p.weighed.lineId)).toEqual([{ line_id: p.weighed.lineId }]);
    expect(bindingOf(part.id)).toEqual([]);
  });
});
