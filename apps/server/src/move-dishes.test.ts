import { billRefundFields, seedPendingCardPayment } from "./testing/bill-payment-fixture.js";
import { testTradingAdmission } from "./testing/trading-admission.js";
import { randomUUID } from "node:crypto";
import { asc, eq, sql } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import { createExtraList, createProduct, writeProductModifiers } from "@waitron/menu";
import {
  refunds,
  billPayments,
  parties,
  products,
  ticketItems,
  workingOrderLines,
  workingOrders,
} from "@waitron/db";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { decimal, decimalToCents } from "@waitron/shared";
import { manifestSets, migrationOptionsFor } from "@waitron/migrations";
import { SQL_VARIABLE_LIMIT } from "@waitron/store";
import { kitchenNoteKey, readKitchenNotes, writeKitchenNote } from "@waitron/venue-service";
import { mergeBills, moveDishes } from "./testing/bill-action-fixture.js";
import { readBillBalance } from "./bill-balance.js";
import { readBillEditState } from "./bill-editing.js";
import type { BillEditExpected } from "./order-drafts.js";
import { insertPartyBill, partyRevision } from "./parties.js";
import { saveDraft } from "./order-drafts.js";
import { VENUE_SERVICE } from "./modules.js";
import { placeGroups } from "./testing/group-submit-fixture.js";
import { cancelReasonId } from "./testing/cancel-line.js";
import { cancelItem } from "./line-cancel.js";
import { readCancellationContext } from "./line-cancel-context.js";
import { numbersOf } from "./testing/bill-identities.js";
import {
  OPERATOR,
  cashContribution,
  commandFor,
  counterOrder,
  inTx,
  paymentsOf,
  seatWithNoAllergies as seat,
  setupPartyVenue,
  type PartyVenue,
} from "./testing/party-venue.js";
import { offerProducts, type ZoneOffers } from "./testing/zone-offers.js";
import {
  ACME,
  BAR_SOL,
  SIMPLIFIED,
  fullInvoice,
  invoiceOf,
  invoiceTo,
  setReceiptLanguage,
} from "./testing/bill-invoice-fixture.js";
import {
  addEmptySpecSetMenus,
  compSpecLine,
  sendSpecDishes,
  setupSetMenuSpecVenue,
  specGrouping,
  specLineId,
  specRows,
  type SpecDish,
  type SpecExtra,
  type SpecVenue,
} from "./testing/set-menu-spec-fixture.js";
import { freezeBillLine } from "./testing/set-menu-bill-fixture.js";
import { readLineCancellations } from "./line-service-state.js";
import { advanceTicketItem } from "./working-order-kitchen-service.js";
import { storedOrderTotal } from "./stored-order-lines.js";
import { crystallised, discountRowsHeldOn } from "./testing/bill-discounts.js";
import { releaseDeliveries } from "./delivery-release.js";
import "./errors.js";

let v: PartyVenue;
let offers: ZoneOffers;
let ids: { burger: string; cheese: string; toppings: string; ham: string };

useVenueDb({
  resetPerTest: false,
  migrations: migrationOptionsFor(manifestSets(), null),
  timeoutMs: 60_000,
  setup: async (db) => {
    v = await setupPartyVenue(db);
    ids = await inTx(v, async (tx) => {
      const [burgerRow] = await tx
        .select({ categoryId: products.categoryId })
        .from(products)
        .where(eq(products.id, v.productId("Burger")));
      const product = (name: string, pricingUnit: "each" | "weight", unitPrice: string) =>
        createProduct(tx, {
          categoryId: burgerRow!.categoryId,
          name,
          customerName: { [v.cfg.locale]: `${name} (customer)` },
          kitchenName: name.toUpperCase(),
          pricingUnit,
          unitPrice,
        });
      const cheese = (await product("Cheese", "each", "1.00")).id;
      const ham = (await product("Ham", "weight", "24.90")).id;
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
          v.cfg.locale,
        )
      ).id;
      const burger = v.productId("Burger");
      await writeProductModifiers(tx, burger, [{ kind: "extras", id: toppings }]);
      offers = await offerProducts(tx, { zone: "tables" });
      return { burger, cheese, toppings, ham };
    });
  },
});

type Line = { productId: string; quantity: string; cheese?: number };

const lines = (wanted: Line[]) =>
  offers.toOfferLines(
    wanted.map((line) => ({
      productId: line.productId,
      quantity: line.quantity,
      ...(line.cheese === undefined
        ? {}
        : {
            extras: [
              { listId: ids.toppings, picks: [{ productId: ids.cheese, quantity: line.cheese }] },
            ],
          }),
    })),
  );

const dish = (name: string, quantity = "1"): Line => ({ productId: v.productId(name), quantity });

let tableNumber = 0;

/**
 * A seated party whose Bill 1 holds `bill1` sent as one group (released as `release`), and an empty
 * Bill 2.
 */
async function party(bill1: Line[], release: "fire" | "hold" = "fire", bill2Lines: Line[] = []) {
  const tableId = await v.table(`Move ${++tableNumber}`);
  const seated = await seat(v, tableId);
  await inTx(v, (tx) =>
    placeGroups(tx, v.cfg, seated.partyId, {
      groups: [{ lines: lines(bill1), release }],
      operatorId: OPERATOR,
      billId: seated.tabId,
    }),
  );
  const bill2 = await inTx(v, (tx) => insertPartyBill(tx, v.cfg, seated.partyId));
  if (bill2Lines.length > 0)
    await inTx(v, (tx) =>
      placeGroups(tx, v.cfg, seated.partyId, {
        groups: [{ lines: lines(bill2Lines), release: "fire" }],
        operatorId: OPERATOR,
        billId: bill2,
      }),
    );
  return { partyId: seated.partyId, bill1: seated.tabId, bill2 };
}

/** The bill's lines in line order: dishes and their extras. */
function rowsOf(billId: string) {
  return v.db
    .select({
      id: workingOrderLines.id,
      lineNo: workingOrderLines.lineNo,
      name: workingOrderLines.name,
      quantity: workingOrderLines.quantity,
      parentLineId: workingOrderLines.parentLineId,
      groupId: workingOrderLines.groupId,
      sentAt: workingOrderLines.sentAt,
      servedQuantity: workingOrderLines.servedQuantity,
    })
    .from(workingOrderLines)
    .where(eq(workingOrderLines.workingOrderId, billId))
    .orderBy(asc(workingOrderLines.lineNo));
}

async function dishIds(billId: string, name?: string): Promise<string[]> {
  return (await rowsOf(billId))
    .filter((row) => row.parentLineId === null && (name === undefined || row.name === name))
    .map((row) => row.id);
}

function ticketsOf(billId: string) {
  return v.db
    .select({ id: ticketItems.id, lineId: ticketItems.workingOrderLineId })
    .from(ticketItems)
    .innerJoin(workingOrderLines, eq(workingOrderLines.id, ticketItems.workingOrderLineId))
    .where(eq(workingOrderLines.workingOrderId, billId))
    .orderBy(asc(ticketItems.id));
}

/** The kitchen's items for the lines, with the bill and station each sits on. */
function kitchenOf(lineIds: readonly string[]) {
  return v.db
    .all<{
      id: string;
      lineId: string;
      billId: string;
      stationId: string;
      state: string;
    }>(
      sql`select t.id, t.working_order_line_id as lineId, l.working_order_id as billId, t.station_id as stationId, t.state from ticket_items t join working_order_lines l on l.id = t.working_order_line_id order by t.id`,
    )
    .filter((item) => lineIds.includes(item.lineId));
}

function revisionOf(billId: string): number {
  return v.db.all<{ revision: number }>(
    sql`select revision from working_orders where id = ${billId}`,
  )[0]!.revision;
}

function bindings(lineIds: readonly string[]) {
  return v.db
    .all<{
      line: string;
      portion: string;
      cohortId: string;
      ordinal: number;
    }>(
      sql`select id as line, id as portion, cohort_id as cohortId, cohort_ordinal as ordinal
      from working_order_lines where cohort_id is not null`,
    )
    .filter((row) => lineIds.includes(row.line))
    .sort((a, b) => a.line.localeCompare(b.line));
}

function movedEvents(portionIds: readonly string[]) {
  return v.db
    .all<{
      line_id: string;
      detail: string;
      kind: string;
      from_order_id: string;
      to_order_id: string | null;
      actor_id: string | null;
    }>(
      sql`select line_id, detail, kind, from_order_id, to_order_id, actor_id from order_events where kind like 'dish.%' order by rowid`,
    )
    .filter((event) => portionIds.includes(event.line_id))
    .map(({ detail, ...event }) => ({ ...event, detail: JSON.parse(detail) }));
}

async function editsOf(...billIds: string[]): Promise<BillEditExpected[]> {
  return inTx(v, async (tx) => {
    const edits: BillEditExpected[] = [];
    for (const id of [...billIds].sort()) edits.push(await readBillEditState(tx, id));
    return edits;
  });
}

/**
 * What the till sends with a move: the operator, the party's revision when there is a party, and
 * the editor state of each bill the move names.
 */
type MoveAsk = Parameters<typeof moveDishes>[5] & { expectedEdits: BillEditExpected[] };

/** What the till sends a move with, read now: the party's revision and the bills' editors. */
async function readMove(
  partyId: string | null,
  from: string,
  to: string | null,
  operatorId = OPERATOR,
): Promise<MoveAsk> {
  const command =
    partyId === null ? { operatorId } : { ...(await commandFor(v, partyId)), operatorId };
  return {
    ...command,
    ...(partyId === null ? {} : { partyId }),
    expectedEdits: await editsOf(from, ...(to === null ? [] : [to])),
  };
}

function sendMove(from: string, to: string | null, lineIds: readonly string[], ask: MoveAsk) {
  return inTx(v, (tx) => moveDishes(tx, v.cfg, from, to, lineIds, ask));
}

/** Moves `lineIds` from `from` to `to` (a new bill when null) under the party's current revision. */
async function move(
  partyId: string | null,
  from: string,
  to: string | null,
  lineIds: readonly string[],
) {
  return sendMove(from, to, lineIds, await readMove(partyId, from, to));
}

/** The bill's stored total, in cents. */
async function total(billId: string): Promise<number> {
  return decimalToCents(await inTx(v, (tx) => storedOrderTotal(tx, billId)));
}

describe("A803 move dishes: the moves that succeed", () => {
  it("A803 move dishes: moves two of four identical Cañas to a new bill, Bill 3, holding exactly those two lines with their portions and ticket items", async () => {
    const p = await party([dish("Caña", "4")]);
    const beerLines = await dishIds(p.bill1, "Caña");
    expect(beerLines).toHaveLength(4);
    const moving = beerLines.slice(0, 2);
    const boundBefore = bindings(moving);
    expect(boundBefore).toHaveLength(2);
    const tickets = (await ticketsOf(p.bill1)).filter((item) => moving.includes(item.lineId!));
    expect(tickets).toHaveLength(2);

    const { billId } = await move(p.partyId, p.bill1, null, moving);

    expect(await numbersOf(v, p.partyId)).toEqual([
      [p.bill1, 1, null],
      [p.bill2, 2, null],
      [billId, 3, null],
    ]);
    expect(await dishIds(billId)).toEqual(moving);
    expect(await dishIds(p.bill1)).toEqual(beerLines.slice(2));
    expect(bindings(moving)).toEqual(boundBefore);
    expect(await ticketsOf(billId)).toEqual(tickets);
  });

  it("A803 move dishes: moves one of two sent Burgers with cheese to Bill 2, its cheese and kitchen state going with it and one moved event naming Bill 1 to Bill 2", async () => {
    const p = await party([{ ...dish("Burger", "2"), cheese: 1 }]);
    const before = await rowsOf(p.bill1);
    const [first] = await dishIds(p.bill1, "Burger");
    const family = before.filter((row) => row.id === first || row.parentLineId === first);
    expect(family.map((row) => row.name)).toEqual(["Burger", "Cheese"]);
    const [binding] = bindings([first!]);
    const [ticket] = kitchenOf([first!]);
    await inTx(v, (tx) => advanceTicketItem(tx, ticket!.id, "preparing"));
    const kitchen = kitchenOf(family.map((row) => row.id));
    expect(kitchen.map((item) => [item.lineId, item.state])).toEqual([[first, "preparing"]]);
    const revisions = [revisionOf(p.bill1), revisionOf(p.bill2)];

    await move(p.partyId, p.bill1, p.bill2, [first!]);

    expect(kitchenOf(family.map((row) => row.id))).toEqual(
      kitchen.map((item) => ({ ...item, billId: p.bill2 })),
    );
    expect([revisionOf(p.bill1), revisionOf(p.bill2)]).toEqual(revisions.map((r) => r + 1));
    const after = await rowsOf(p.bill2);
    // Line numbers are the destination's own; everything else is the line as it left.
    const withoutNumber = (rows: typeof after) =>
      rows.map((row) =>
        Object.fromEntries(Object.entries(row).filter(([key]) => key !== "lineNo")),
      );
    expect(withoutNumber(after)).toEqual(withoutNumber(family));
    expect((await rowsOf(p.bill1)).map((row) => row.name)).toEqual(["Burger", "Cheese"]);
    expect(movedEvents([binding!.portion])).toEqual([
      {
        line_id: binding!.portion,
        detail: { cohortId: binding!.cohortId, ordinal: binding!.ordinal },
        kind: "dish.moved",
        from_order_id: p.bill1,
        to_order_id: p.bill2,
        actor_id: OPERATOR,
      },
    ]);
  });

  it("A803 move dishes: moves a whole 0.350 kg Ham portion", async () => {
    const p = await party([{ productId: ids.ham, quantity: "0.350" }, dish("Caña")]);
    const [ham] = await dishIds(p.bill1, "Ham");
    const [binding] = bindings([ham!]);
    expect(binding).toBeDefined();

    await move(p.partyId, p.bill1, p.bill2, [ham!]);

    expect((await rowsOf(p.bill2)).map((row) => [row.id, row.quantity])).toEqual([[ham, 350]]);
    expect(bindings([ham!])).toEqual([binding]);
  });

  it("A803 move dishes: after a €10 contribution on Bill 1 (€30), its unpaid €12 Burger moves to Bill 2 and the payment stays on Bill 1", async () => {
    const p = await party([dish("Burger"), dish("Tarta"), dish("Caña")]);
    expect(await total(p.bill1)).toBe(3000);
    const paymentId = await cashContribution(v, p.bill1, "10.00");
    const [burger] = await dishIds(p.bill1, "Burger");

    await move(p.partyId, p.bill1, p.bill2, [burger!]);

    expect(await dishIds(p.bill2)).toEqual([burger]);
    expect(await total(p.bill1)).toBe(1800);
    expect(await total(p.bill2)).toBe(1200);
    expect((await paymentsOf(v, p.bill1)).map((payment) => payment.id)).toEqual([paymentId]);
    expect(await paymentsOf(v, p.bill2)).toEqual([]);
  });

  it("A803 move dishes: after a part payment of one Caña's price, two of three Cañas move, leaving exactly what was received", async () => {
    const p = await party([dish("Caña", "3")]);
    const beerLines = await dishIds(p.bill1, "Caña");
    await cashContribution(v, p.bill1, "3.00");

    await move(p.partyId, p.bill1, p.bill2, beerLines.slice(1));

    expect(await dishIds(p.bill1)).toEqual(beerLines.slice(0, 1));
    expect(await dishIds(p.bill2)).toEqual(beerLines.slice(1));
  });

  it("A803 move dishes: onto Bill 2 holding a €5 contribution, the Caña moves, Bill 2 owes more and its payment is unchanged", async () => {
    const p = await party([dish("Caña"), dish("Burger")], "fire", [dish("Red wine bottle")]);
    const paymentId = await cashContribution(v, p.bill2, "5.00");
    const before = await total(p.bill2);
    const [beerLine] = await dishIds(p.bill1, "Caña");
    const payments = await paymentsOf(v, p.bill2);

    await move(p.partyId, p.bill1, p.bill2, [beerLine!]);

    expect(await dishIds(p.bill2, "Caña")).toEqual([beerLine]);
    expect(await total(p.bill2)).toBe(before + 300);
    expect(await paymentsOf(v, p.bill2)).toEqual(payments);
    expect(payments.map((payment) => payment.id)).toEqual([paymentId]);
  });

  it("A803 move dishes: onto Bill 2 holding a received €20 card payment, the Caña moves and the payment is unchanged", async () => {
    const p = await party([dish("Caña"), dish("Burger")], "fire", [dish("Red wine bottle")]);
    await inTx(v, (tx) =>
      tx.insert(billPayments).values({
        workingOrderId: p.bill2,
        submissionId: randomUUID(),
        fingerprint: "received card",
        kind: "contribution",
        method: "card",
        applied: 2000,
        state: "received",
        receivedAt: "2026-11-01T10:00:00.000Z",
        requestedBy: OPERATOR,
        source: v.cfg.origin.source,
        deviceId: v.cfg.origin.deviceId,
      }),
    );
    const payments = await paymentsOf(v, p.bill2);
    const before = await total(p.bill2);
    const [beerLine] = await dishIds(p.bill1, "Caña");

    await move(p.partyId, p.bill1, p.bill2, [beerLine!]);

    expect(await dishIds(p.bill2, "Caña")).toEqual([beerLine]);
    expect(await total(p.bill2)).toBe(before + 300);
    expect(await paymentsOf(v, p.bill2)).toEqual(payments);
  });

  it("A803 move dishes: Bill 1 totals €52.00 with €40.00 received; moving €12.00 leaves €40.00, which is allowed", async () => {
    const p = await party([
      dish("Red wine bottle"),
      dish("Burger"),
      dish("Water"),
      dish("Flan"),
      dish("Caña"),
    ]);
    expect(await total(p.bill1)).toBe(5200);
    await cashContribution(v, p.bill1, "40.00");
    const [burger] = await dishIds(p.bill1, "Burger");

    await move(p.partyId, p.bill1, p.bill2, [burger!]);

    expect(await total(p.bill1)).toBe(4000);
    expect(await dishIds(p.bill2)).toEqual([burger]);
  });

  it("A803 move dishes: a dish in a held group moves to another bill of the party and stays in its group", async () => {
    const p = await party([dish("Paella"), dish("Flan")], "hold");
    const [riceLine] = await dishIds(p.bill1, "Paella");
    const group = (await rowsOf(p.bill1)).find((row) => row.id === riceLine)!.groupId;
    expect(group).not.toBeNull();

    await move(p.partyId, p.bill1, p.bill2, [riceLine!]);

    expect((await rowsOf(p.bill2)).map((row) => [row.id, row.groupId])).toEqual([
      [riceLine, group],
    ]);
  });

  it("A803 move dishes: a new counter bill keeps the typed name and kitchen note", async () => {
    const id = await counterOrder(v, "Burger", "Flan");
    await v.db.update(workingOrders).set({ billName: "Riley" }).where(eq(workingOrders.id, id));
    await inTx(v, (tx) => writeKitchenNote(tx, { workingOrderId: id }, 0, "All together"));
    const [burger] = await dishIds(id, "Burger");

    const { billId } = await move(null, id, null, [burger!]);

    const [made] = await v.db
      .select({
        partyId: workingOrders.partyId,
        status: workingOrders.status,
        billName: workingOrders.billName,
      })
      .from(workingOrders)
      .where(eq(workingOrders.id, billId));
    expect(made).toEqual({ partyId: null, status: "open", billName: "Riley" });
    expect(await dishIds(billId)).toEqual([burger]);
    const note = await inTx(v, async (tx) =>
      (await readKitchenNotes(tx, [{ workingOrderId: billId }])).get(
        kitchenNoteKey({ workingOrderId: billId }),
      ),
    );
    expect(note?.note).toBe("All together");
  });

  it("A1140 move dishes: a counter order delivered to a table splits to a new bill delivered to the same table", async () => {
    const table = await v.table("Terrace 41");
    const id = await counterOrder(v, "Burger", "Flan");
    await v.db
      .update(workingOrders)
      .set({ deliveryTableId: table })
      .where(eq(workingOrders.id, id));
    const [burger] = await dishIds(id, "Burger");

    const { billId } = await move(null, id, null, [burger!]);

    const [made] = await v.db
      .select({ deliveryTableId: workingOrders.deliveryTableId })
      .from(workingOrders)
      .where(eq(workingOrders.id, billId));
    expect(made?.deliveryTableId).toBe(table);
  });

  it("A1140 move dishes: a counter order whose delivery table was removed keeps that table's name on the new bill", async () => {
    const table = await v.table("Terrace 42");
    const id = await counterOrder(v, "Burger", "Flan");
    await v.db
      .update(workingOrders)
      .set({ deliveryTableId: table })
      .where(eq(workingOrders.id, id));
    await inTx(v, (tx) => releaseDeliveries(tx, table, "Terrace 42"));
    const [burger] = await dishIds(id, "Burger");

    const { billId } = await move(null, id, null, [burger!]);

    const [made] = await v.db
      .select({
        deliveryTableId: workingOrders.deliveryTableId,
        deliveryTableLabel: workingOrders.deliveryTableLabel,
      })
      .from(workingOrders)
      .where(eq(workingOrders.id, billId));
    expect(made).toEqual({ deliveryTableId: null, deliveryTableLabel: "Terrace 42" });
  });

  it("A803 move dishes: a Burger cancelled with its charge kept moves with its cancellation", async () => {
    const p = await party([dish("Burger"), dish("Flan")]);
    const [burger] = await dishIds(p.bill1, "Burger");
    const [ticket] = await v.db
      .select({ id: ticketItems.id })
      .from(ticketItems)
      .where(eq(ticketItems.workingOrderLineId, burger!));
    await inTx(v, (tx) => advanceTicketItem(tx, ticket!.id, "preparing"));
    const [bill] = await v.db
      .select({ revision: workingOrders.revision })
      .from(workingOrders)
      .where(eq(workingOrders.id, p.bill1));
    await inTx(v, async (tx) =>
      cancelItem(
        tx,
        v.cfg,
        p.partyId,
        burger!,
        {
          admission: testTradingAdmission(),
          submissionId: randomUUID(),
          quantity: "1",
          outcome: "keep_charge",
          reasonId: await cancelReasonId(tx),
          expectedPartyRevision: await partyRevision(tx, p.partyId),
          expectedBillRevision: bill!.revision,
          expectedEdit: await readBillEditState(tx, p.bill1),
          expectedContext: await readCancellationContext(tx, p.partyId, burger!),
        },
        v.db.all<{ id: string }>(sql`select id from persons where email = 'owner@example.test'`)[0]!
          .id,
      ),
    );
    const kept = await inTx(v, (tx) => readLineCancellations(tx, [burger!]));
    expect(kept.get(burger!)).toBeDefined();
    const before = { bill1: await total(p.bill1), bill2: await total(p.bill2) };

    await move(p.partyId, p.bill1, p.bill2, [burger!]);

    expect(await dishIds(p.bill2)).toEqual([burger]);
    expect(await inTx(v, (tx) => readLineCancellations(tx, [burger!]))).toEqual(kept);
    const moved = before.bill1 - (await total(p.bill1));
    expect(moved).toBeGreaterThan(0);
    expect((await total(p.bill2)) - before.bill2).toBe(moved);
  });
});

/** Every row of every table, in insertion order: what a refused move must leave as it was. */
function allRows() {
  const tables = v.db.all<{ name: string }>(
    sql`select name from sqlite_master where type = 'table' order by name`,
  );
  return Object.fromEntries(
    tables.map(({ name }) => [
      name,
      v.db.all(sql`select * from ${sql.identifier(name)} order by rowid`),
    ]),
  );
}

async function refused(run: () => Promise<unknown>, code: string, params?: unknown) {
  const before = allRows();
  await expect(run()).rejects.toMatchObject(params === undefined ? { code } : { code, params });
  expect(allRows()).toEqual(before);
}

const adminId = () =>
  v.db.all<{ id: string }>(sql`select id from persons where email = 'owner@example.test'`)[0]!.id;

async function saveCakeDraft(partyId: string, billId: string, operatorId: string) {
  const expectedEdit = await inTx(v, (tx) => readBillEditState(tx, billId));
  return inTx(v, (tx) =>
    saveDraft(tx, partyId, operatorId, {
      billId,
      draftId: expectedEdit.draftId,
      revision: expectedEdit.draftRevision ?? 0,
      expectedEdit,
      lines: [{ menuItemId: v.item("Tarta"), quantity: "1" }],
    }),
  );
}

function setStatus(billId: string, status: "placed" | "settled" | "abandoned") {
  return inTx(v, (tx) =>
    tx
      .update(workingOrders)
      .set({ status, ...(status === "settled" ? { settledAt: new Date().toISOString() } : {}) })
      .where(eq(workingOrders.id, billId)),
  );
}

async function lineNoOf(billId: string, lineId: string): Promise<number> {
  return (await rowsOf(billId)).find((row) => row.id === lineId)!.lineNo;
}

describe("A803 move dishes refuses, and changes nothing", () => {
  it("refuses moving the last dish when only a tip remains", async () => {
    const p = await party([dish("Burger")]);
    const paymentId = await cashContribution(v, p.bill1, "1.00");
    await inTx(v, (tx) =>
      tx.update(billPayments).set({ applied: 0, tip: 100 }).where(eq(billPayments.id, paymentId)),
    );
    const [burger] = await dishIds(p.bill1, "Burger");

    await refused(() => move(p.partyId, p.bill1, p.bill2, [burger!]), "bill.payments_received", {
      workingOrderId: p.bill1,
    });
  });

  it("A803 move dishes refuses: a card payment of the whole bill under way on the source is order.payment_in_flight", async () => {
    const p = await party([dish("Caña", "2")]);
    const [beerLine] = await dishIds(p.bill1);
    await seedPendingCardPayment(v.db, p.bill1);
    await refused(() => move(p.partyId, p.bill1, p.bill2, [beerLine!]), "order.payment_in_flight", {
      workingOrderId: p.bill1,
    });
  });

  it("A803 move dishes refuses: a card payment of the whole bill under way on the destination is order.payment_in_flight naming it", async () => {
    const p = await party([dish("Caña", "2")]);
    const [beerLine] = await dishIds(p.bill1);
    await seedPendingCardPayment(v.db, p.bill2);
    await refused(() => move(p.partyId, p.bill1, p.bill2, [beerLine!]), "order.payment_in_flight", {
      workingOrderId: p.bill2,
    });
  });

  it("A803 move dishes refuses: a card contribution still at the reader on the source is order.payment_in_flight", async () => {
    const p = await party([dish("Caña", "2"), dish("Red wine bottle")]);
    const [beerLine] = await dishIds(p.bill1);
    await inTx(v, (tx) =>
      tx.insert(billPayments).values({
        workingOrderId: p.bill1,
        submissionId: randomUUID(),
        fingerprint: "pending card",
        kind: "contribution",
        method: "card",
        applied: 500,
        state: "pending",
        requestedBy: OPERATOR,
        source: v.cfg.origin.source,
        deviceId: v.cfg.origin.deviceId,
      }),
    );
    await refused(() => move(p.partyId, p.bill1, p.bill2, [beerLine!]), "order.payment_in_flight", {
      workingOrderId: p.bill1,
    });
  });

  it("A803 move dishes refuses: a card contribution still at the reader on the destination is order.payment_in_flight naming it", async () => {
    const p = await party([dish("Caña", "2"), dish("Red wine bottle")], "fire", [dish("Water")]);
    const [beerLine] = await dishIds(p.bill1);
    await inTx(v, (tx) =>
      tx.insert(billPayments).values({
        workingOrderId: p.bill2,
        submissionId: randomUUID(),
        fingerprint: "pending card",
        kind: "contribution",
        method: "card",
        applied: 100,
        state: "pending",
        requestedBy: OPERATOR,
        source: v.cfg.origin.source,
        deviceId: v.cfg.origin.deviceId,
      }),
    );
    await refused(() => move(p.partyId, p.bill1, p.bill2, [beerLine!]), "order.payment_in_flight", {
      workingOrderId: p.bill2,
    });
  });

  it("A803 move dishes refuses: a card refund in progress on the destination is bill.refund_in_progress naming it", async () => {
    const p = await party([dish("Caña", "2"), dish("Red wine bottle")], "fire", [
      dish("Water"),
      dish("Red wine bottle"),
    ]);
    const paymentId = await cashContribution(v, p.bill2, "1.00");
    const [beerLine] = await dishIds(p.bill1);
    await inTx(v, (tx) =>
      tx.insert(refunds).values({
        billPaymentId: paymentId,
        ...billRefundFields(tx, v.cfg.nodeId, paymentId),
        submissionId: randomUUID(),
        fingerprint: "pending refund",
        appliedAmount: 100,
        reason: "error",
        authorizedBy: adminId(),
        requestedBy: adminId(),
        source: v.cfg.origin.source,
        deviceId: v.cfg.origin.deviceId,
        state: "pending",
      }),
    );
    await refused(() => move(p.partyId, p.bill1, p.bill2, [beerLine!]), "bill.refund_in_progress", {
      workingOrderId: p.bill2,
    });
  });

  it("A803 move dishes refuses: a card refund in progress on the source is bill.refund_in_progress", async () => {
    const p = await party([dish("Caña", "2"), dish("Red wine bottle")]);
    const paymentId = await cashContribution(v, p.bill1, "5.00");
    const [beerLine] = await dishIds(p.bill1);
    await inTx(v, (tx) =>
      tx.insert(refunds).values({
        billPaymentId: paymentId,
        ...billRefundFields(tx, v.cfg.nodeId, paymentId),
        submissionId: randomUUID(),
        fingerprint: "pending refund",
        appliedAmount: 500,
        reason: "error",
        authorizedBy: adminId(),
        requestedBy: adminId(),
        source: v.cfg.origin.source,
        deviceId: v.cfg.origin.deviceId,
        state: "pending",
      }),
    );
    await refused(() => move(p.partyId, p.bill1, p.bill2, [beerLine!]), "bill.refund_in_progress", {
      workingOrderId: p.bill1,
    });
  });

  it.each([
    ["placed", "bill.presented", (id: string) => ({ workingOrderId: id })],
    ["settled", "bill.paid", (id: string) => ({ workingOrderId: id })],
    ["abandoned", "tab.not_open", (id: string) => ({ tabId: id })],
  ] as const)("A803 move dishes refuses: a destination %s is %s", async (status, code, params) => {
    const p = await party([dish("Caña")]);
    const [beerLine] = await dishIds(p.bill1);
    const ask = await readMove(p.partyId, p.bill1, p.bill2);
    await setStatus(p.bill2, status);
    await refused(() => sendMove(p.bill1, p.bill2, [beerLine!], ask), code, params(p.bill2));
  });

  it.each([
    ["placed", "bill.presented", (id: string) => ({ workingOrderId: id })],
    ["settled", "bill.paid", (id: string) => ({ workingOrderId: id })],
    ["abandoned", "tab.not_open", (id: string) => ({ tabId: id })],
  ] as const)("A803 move dishes refuses: a source %s is %s", async (status, code, params) => {
    const p = await party([dish("Caña")]);
    const [beerLine] = await dishIds(p.bill1);
    const ask = await readMove(p.partyId, p.bill1, p.bill2);
    await setStatus(p.bill1, status);
    await refused(() => sendMove(p.bill1, p.bill2, [beerLine!], ask), code, params(p.bill1));
  });

  it("A803 move dishes refuses: another party's bill is bill.other_party", async () => {
    const p = await party([dish("Caña")]);
    const other = await party([dish("Flan")]);
    const [beerLine] = await dishIds(p.bill1);
    const ask = await readMove(p.partyId, p.bill1, other.bill2);
    await refused(() => sendMove(p.bill1, other.bill2, [beerLine!], ask), "bill.other_party", {
      workingOrderId: other.bill2,
    });
  });

  it("A803 move dishes refuses: from a bill with no party, another existing bill is bill.other_party", async () => {
    const from = await counterOrder(v, "Burger", "Flan");
    const to = await counterOrder(v, "Flan");
    const [burger] = await dishIds(from, "Burger");
    await refused(() => move(null, from, to, [burger!]), "bill.other_party", {
      workingOrderId: to,
    });
  });

  it("A803 move dishes refuses: a destination served another way is service_zone.mode_incompatible", async () => {
    const p = await party([dish("Caña")]);
    const [beerLine] = await dishIds(p.bill1);
    await inTx(v, (tx) => VENUE_SERVICE.retargetOrderContext(tx, p.bill2, v.counter.zoneId));
    await refused(
      () => move(p.partyId, p.bill1, p.bill2, [beerLine!]),
      "service_zone.mode_incompatible",
    );
  });

  it("A803 move dishes refuses: the source as its own destination is tab.transfer_self", async () => {
    const p = await party([dish("Caña")]);
    const [beerLine] = await dishIds(p.bill1);
    await refused(() => move(p.partyId, p.bill1, p.bill1, [beerLine!]), "tab.transfer_self", {
      tabId: p.bill1,
    });
  });

  it("A803 move dishes refuses: an id not on the source is tab.line_not_found naming it, and no line of the source with its number moves", async () => {
    // Bill 2's first dish is its line 1, and Bill 1 has a line 1 too: a check that found the id on
    // any bill and moved by its number would move Bill 1's line 1 instead.
    const p = await party([dish("Caña")], "fire", [dish("Flan")]);
    const [foreign] = await dishIds(p.bill2);
    expect(await lineNoOf(p.bill2, foreign!)).toBe(1);
    expect((await rowsOf(p.bill1))[0]!.lineNo).toBe(1);
    const third = await inTx(v, (tx) => insertPartyBill(tx, v.cfg, p.partyId));
    await refused(() => move(p.partyId, p.bill1, third, [foreign!]), "tab.line_not_found", {
      tabId: p.bill1,
      lineId: foreign,
    });
  });

  it("A803 move dishes refuses: two dishes asked for under a fresh revision, one already on another bill, is tab.line_not_found and neither moves", async () => {
    const p = await party([dish("Caña"), dish("Flan")]);
    const [beer, flan] = await dishIds(p.bill1);
    await move(p.partyId, p.bill1, p.bill2, [flan!]);
    const third = await inTx(v, (tx) => insertPartyBill(tx, v.cfg, p.partyId));
    await refused(() => move(p.partyId, p.bill1, third, [beer!, flan!]), "tab.line_not_found", {
      tabId: p.bill1,
      lineId: flan,
    });
    expect(await dishIds(p.bill1)).toEqual([beer]);
    expect(await dishIds(p.bill2)).toEqual([flan]);
    expect(await dishIds(third)).toEqual([]);
  });

  it("A803 move dishes refuses: two dishes asked to go, under a fresh revision, to a bill merged away is tab.not_open and neither moves", async () => {
    const p = await party([dish("Caña"), dish("Flan")]);
    const [beer, flan] = await dishIds(p.bill1);
    const third = await inTx(v, (tx) => insertPartyBill(tx, v.cfg, p.partyId));
    const command = await commandFor(v, p.partyId);
    await inTx(v, (tx) => mergeBills(tx, v.cfg, third, p.bill2, command));
    await refused(() => move(p.partyId, p.bill1, p.bill2, [beer!, flan!]), "tab.not_open", {
      tabId: p.bill2,
    });
    expect(await dishIds(p.bill1)).toEqual([beer, flan]);
    expect(await dishIds(p.bill2)).toEqual([]);
    expect(await dishIds(third)).toEqual([]);
  });

  it("A803 move dishes refuses: an extra's id is tab.transfer_modifier_line", async () => {
    const p = await party([{ ...dish("Burger"), cheese: 1 }]);
    const cheese = (await rowsOf(p.bill1)).find((row) => row.parentLineId !== null)!;
    await refused(
      () => move(p.partyId, p.bill1, p.bill2, [cheese.id]),
      "tab.transfer_modifier_line",
      { tabId: p.bill1, lineNo: cheese.lineNo },
    );
  });

  it("A803 move dishes refuses: the same id twice is tab.transfer_duplicate_line", async () => {
    const p = await party([dish("Caña")]);
    const [beerLine] = await dishIds(p.bill1);
    await refused(
      () => move(p.partyId, p.bill1, p.bill2, [beerLine!, beerLine!]),
      "tab.transfer_duplicate_line",
      { tabId: p.bill1, lineNo: await lineNoOf(p.bill1, beerLine!) },
    );
  });

  it("A803 move dishes refuses: one id named more times than a statement can bind is tab.transfer_duplicate_line", async () => {
    const p = await party([dish("Caña")]);
    const [beerLine] = await dishIds(p.bill1);
    await refused(
      () =>
        move(p.partyId, p.bill1, p.bill2, Array<string>(SQL_VARIABLE_LIMIT + 1).fill(beerLine!)),
      "tab.transfer_duplicate_line",
      { tabId: p.bill1, lineNo: await lineNoOf(p.bill1, beerLine!) },
    );
  });

  it("A803 move dishes refuses: no dish is sale.empty_basket", async () => {
    const p = await party([dish("Caña")]);
    await refused(() => move(p.partyId, p.bill1, p.bill2, []), "sale.empty_basket");
  });

  it("A803 move dishes refuses: another person's unsent dishes on the destination are draft.taken_over naming them", async () => {
    const p = await party([dish("Caña")]);
    const [beerLine] = await dishIds(p.bill1);
    await saveCakeDraft(p.partyId, p.bill2, adminId());
    const [edit] = await editsOf(p.bill2);
    await refused(() => move(p.partyId, p.bill1, p.bill2, [beerLine!]), "draft.taken_over", {
      billId: p.bill2,
      ownerId: adminId(),
      edit,
    });
  });

  it("A803 move dishes refuses: a stale editor version on the source is draft.out_of_date", async () => {
    const p = await party([dish("Caña")]);
    const [beerLine] = await dishIds(p.bill1);
    const ask = await readMove(p.partyId, p.bill1, p.bill2, adminId());
    await saveCakeDraft(p.partyId, p.bill1, adminId());
    await refused(() => sendMove(p.bill1, p.bill2, [beerLine!], ask), "draft.out_of_date", {
      billId: p.bill1,
    });
  });

  it("A803 move dishes refuses: a stale party revision is party.out_of_date", async () => {
    const p = await party([dish("Caña")]);
    const [beerLine] = await dishIds(p.bill1);
    const ask = await readMove(p.partyId, p.bill1, p.bill2);
    await inTx(v, (tx) =>
      tx
        .update(parties)
        .set({ revision: sql`${parties.revision} + 1` })
        .where(eq(parties.id, p.partyId)),
    );
    await refused(() => sendMove(p.bill1, p.bill2, [beerLine!], ask), "party.out_of_date", {
      partyId: p.partyId,
    });
  });
});

describe("A803 move dishes race: the second of two writes is refused, changing nothing", () => {
  it("a contribution received before a move stays on the source as excess", async () => {
    const p = await party([dish("Red wine bottle"), dish("Burger"), dish("Water")]);
    const [wineLine] = await dishIds(p.bill1, "Red wine bottle");
    const ask = await readMove(p.partyId, p.bill1, p.bill2);
    await cashContribution(v, p.bill1, "40.00");

    await sendMove(p.bill1, p.bill2, [wineLine!], ask);

    expect(await dishIds(p.bill2, "Red wine bottle")).toEqual([wineLine]);
    expect(await inTx(v, (tx) => readBillBalance(tx, p.bill1))).toMatchObject({
      status: "open",
      total: "14.00",
      received: "40.00",
      overpaid: "26.00",
    });
  });

  it("A803 move dishes race: Bill 2 is taken by another person first; the move is draft.taken_over", async () => {
    const p = await party([dish("Caña")]);
    const [beerLine] = await dishIds(p.bill1);
    const ask = await readMove(p.partyId, p.bill1, p.bill2);
    await saveCakeDraft(p.partyId, p.bill2, adminId());
    await refused(() => sendMove(p.bill1, p.bill2, [beerLine!], ask), "draft.taken_over", {
      billId: p.bill2,
      ownerId: adminId(),
    });
  });

  it("A803 move dishes race: two moves from one read; the second is party.out_of_date and one new bill exists", async () => {
    const p = await party([dish("Caña", "2")]);
    const [first, second] = await dishIds(p.bill1);
    const ask = await readMove(p.partyId, p.bill1, null);
    await sendMove(p.bill1, null, [first!], ask);
    await refused(() => sendMove(p.bill1, null, [second!], ask), "party.out_of_date", {
      partyId: p.partyId,
    });
    expect(await numbersOf(v, p.partyId)).toHaveLength(3);
  });

  it("A803 move dishes race: a resend of a successful move, its reply lost, is party.out_of_date and makes no second bill or notice", async () => {
    const p = await party([dish("Caña", "2")]);
    const [first] = await dishIds(p.bill1);
    const ask = await readMove(p.partyId, p.bill1, null);
    await sendMove(p.bill1, null, [first!], ask);
    await refused(() => sendMove(p.bill1, null, [first!], ask), "party.out_of_date", {
      partyId: p.partyId,
    });
  });

  it("A803 move dishes race: on a bill with no party, a resend of a successful move to a new bill is tab.line_not_found naming the first moved id", async () => {
    const id = await counterOrder(v, "Burger", "Flan");
    const [burger] = await dishIds(id, "Burger");
    const ask = await readMove(null, id, null);
    await sendMove(id, null, [burger!], ask);
    await refused(() => sendMove(id, null, [burger!], ask), "tab.line_not_found", {
      tabId: id,
      lineId: burger,
    });
  });
});

describe("A1519 moving every dish off a full-invoice bill", () => {
  const KEEP_ACME = { keep: "from", into: null, from: { taxId: ACME.taxId } } as const;

  async function moveChoosing(
    p: { partyId: string; bill1: string },
    to: string | null,
    lineIds: readonly string[],
    invoiceChoice: unknown,
  ) {
    return sendMove(p.bill1, to, lineIds, {
      ...(await readMove(p.partyId, p.bill1, to)),
      invoiceChoice,
    });
  }

  it("A1519 move dishes refuses: every dish of a full-invoice bill onto a simplified bill without a choice is bill.merge_invoice_choice_required", async () => {
    const p = await party([dish("Caña"), dish("Burger")]);
    await fullInvoice(v, p.bill1, ACME);
    const dishes = await dishIds(p.bill1);

    await refused(
      () => move(p.partyId, p.bill1, p.bill2, dishes),
      "bill.merge_invoice_choice_required",
      { workingOrderId: p.bill1, intoWorkingOrderId: p.bill2 },
    );
  });

  it("A1519 move dishes: carries the customer, delivery and language onto the bill the dishes join when told to keep the moved-from bill's", async () => {
    const p = await party([dish("Caña"), dish("Burger")]);
    await fullInvoice(v, p.bill1, ACME, { medium: "receipt" });
    await setReceiptLanguage(v, p.bill1, "en-GB");
    const dishes = await dishIds(p.bill1);

    await moveChoosing(p, p.bill2, dishes, KEEP_ACME);

    expect(await dishIds(p.bill1)).toEqual([]);
    expect(await dishIds(p.bill2)).toEqual(dishes);
    expect(await invoiceOf(v, p.bill2)).toEqual({
      ...invoiceTo(ACME),
      delivery: { medium: "receipt", deviceId: v.cfg.origin.deviceId },
      language: "en-GB",
    });
  });

  it("A1519 move dishes: every dish to a new bill carries the customer when told to, and without a choice is bill.merge_invoice_choice_required, leaving no new bill", async () => {
    const p = await party([dish("Caña"), dish("Burger")]);
    await fullInvoice(v, p.bill1, ACME);
    const dishes = await dishIds(p.bill1);

    await refused(
      () => move(p.partyId, p.bill1, null, dishes),
      "bill.merge_invoice_choice_required",
      { workingOrderId: p.bill1 },
    );
    const { billId } = await moveChoosing(p, null, dishes, KEEP_ACME);

    expect(await dishIds(billId)).toEqual(dishes);
    expect(await invoiceOf(v, billId)).toMatchObject(invoiceTo(ACME));
  });

  it("A1519 move dishes: keeps the receiving bill's own customer when told to", async () => {
    const p = await party([dish("Caña")], "fire", [dish("Water")]);
    await fullInvoice(v, p.bill1, ACME);
    await fullInvoice(v, p.bill2, BAR_SOL);
    const dishes = await dishIds(p.bill1);

    await moveChoosing(p, p.bill2, dishes, {
      keep: "into",
      into: { taxId: BAR_SOL.taxId },
      from: { taxId: ACME.taxId },
    });

    expect(await dishIds(p.bill1)).toEqual([]);
    expect(await invoiceOf(v, p.bill2)).toMatchObject(invoiceTo(BAR_SOL));
  });

  it("A1519 move dishes refuses: the receiving bill's invoice changed after the till asked is bill.merge_invoice_choice_required", async () => {
    const p = await party([dish("Caña")]);
    await fullInvoice(v, p.bill1, ACME);
    // The till asked with Bill 2 simplified; another till then set it for Bar Sol SL.
    await fullInvoice(v, p.bill2, BAR_SOL);
    const dishes = await dishIds(p.bill1);

    await refused(
      () => moveChoosing(p, p.bill2, dishes, KEEP_ACME),
      "bill.merge_invoice_choice_required",
      { workingOrderId: p.bill1, intoWorkingOrderId: p.bill2 },
    );
  });

  it("A1519 move dishes: asks nothing when one dish stays on the full-invoice bill", async () => {
    const p = await party([dish("Caña"), dish("Burger")]);
    await fullInvoice(v, p.bill1, ACME);
    const [beer, burger] = await dishIds(p.bill1);

    await move(p.partyId, p.bill1, p.bill2, [beer!]);

    expect(await dishIds(p.bill1)).toEqual([burger]);
    expect(await invoiceOf(v, p.bill1)).toMatchObject(invoiceTo(ACME));
    expect(await invoiceOf(v, p.bill2)).toMatchObject(SIMPLIFIED);
  });

  it("A1519 move dishes: asks nothing when the receiving bill names the same customer", async () => {
    const p = await party([dish("Caña")]);
    await fullInvoice(v, p.bill1, ACME, { medium: "receipt" });
    await setReceiptLanguage(v, p.bill1, "en-GB");
    await fullInvoice(v, p.bill2, ACME);
    const dishes = await dishIds(p.bill1);

    await move(p.partyId, p.bill1, p.bill2, dishes);

    expect(await dishIds(p.bill2)).toEqual(dishes);
    expect(await invoiceOf(v, p.bill2)).toEqual({
      ...invoiceTo(ACME),
      delivery: { medium: "receipt", deviceId: v.cfg.origin.deviceId },
      language: "en-GB",
    });
  });

  it("A1519 move dishes refuses: a choice sent with a move that leaves a dish on the bill is bill.merge_invoice_choice_required", async () => {
    const p = await party([dish("Caña"), dish("Burger")]);
    await fullInvoice(v, p.bill1, ACME);
    const [beer] = await dishIds(p.bill1);

    await refused(
      () => moveChoosing(p, p.bill2, [beer!], KEEP_ACME),
      "bill.merge_invoice_choice_required",
      { workingOrderId: p.bill1, intoWorkingOrderId: p.bill2 },
    );
  });

  it.each([
    ["a null choice", null],
    ["a choice that is not an object", "from"],
    ["a bad keep", { keep: "both", into: null, from: { taxId: ACME.taxId } }],
    ["a from without a tax number", { keep: "from", into: null, from: { taxId: 5 } }],
  ])(
    "A1519 move dishes refuses: %s is management.request_invalid whether or not the move empties the bill",
    async (_, invoiceChoice) => {
      const p = await party([dish("Caña"), dish("Burger")]);
      await fullInvoice(v, p.bill1, ACME);
      const dishes = await dishIds(p.bill1);
      const invalid = { field: "invoiceChoice" };

      await refused(
        () => moveChoosing(p, p.bill2, [dishes[0]!], invoiceChoice),
        "management.request_invalid",
        invalid,
      );
      await refused(
        () => moveChoosing(p, p.bill2, dishes, invoiceChoice),
        "management.request_invalid",
        invalid,
      );
    },
  );

  it("A1519 move dishes refuses: every dish, one with an extra, counts as emptying and is bill.merge_invoice_choice_required", async () => {
    const p = await party([{ ...dish("Burger"), cheese: 1 }, dish("Caña")]);
    await fullInvoice(v, p.bill1, ACME);
    expect((await rowsOf(p.bill1)).some((row) => row.parentLineId !== null)).toBe(true);
    const dishes = await dishIds(p.bill1);

    await refused(
      () => move(p.partyId, p.bill1, p.bill2, dishes),
      "bill.merge_invoice_choice_required",
      { workingOrderId: p.bill1, intoWorkingOrderId: p.bill2 },
    );
  });

  it("A1519 move dishes: moves every dish of a full-invoice bill over the simplified limit onto a simplified bill once its invoice is kept", async () => {
    const p = await party([dish("Red wine bottle")]);
    await fullInvoice(v, p.bill1, ACME);
    const dishes = await dishIds(p.bill1);
    const limited = { ...v.cfg, simplifiedInvoiceLimit: decimal("20.00") };
    const ask = { ...(await readMove(p.partyId, p.bill1, p.bill2)), invoiceChoice: KEEP_ACME };

    await inTx(v, (tx) => moveDishes(tx, limited, p.bill1, p.bill2, dishes, ask));

    expect(await dishIds(p.bill2)).toEqual(dishes);
    expect(await invoiceOf(v, p.bill2)).toMatchObject(invoiceTo(ACME));
  });

  describe("when the dishes are in set menus", () => {
    let spec: SpecVenue;

    useVenueDb({
      resetPerTest: false,
      migrations: migrationOptionsFor(manifestSets(), null),
      timeoutMs: 60_000,
      setup: async (db) => {
        spec = await setupSetMenuSpecVenue(db);
      },
    });

    const DAILY = {
      rows: [
        { what: "Soup", price: 0, in: "Daily menu 1" },
        { what: "Hake", price: 0, in: "Daily menu 1" },
        { what: "Daily menu 1", price: 1400 },
      ],
      total: 1400,
    };
    const NONE = { rows: [], total: 0 };

    /** A bill of one Daily (Soup with `soupExtras`, and `main`) with a full invoice for Acme, and an
     *  empty simplified bill. */
    async function dailyBill(main: "Hake" | "Sirloin" = "Hake", soupExtras?: SpecExtra[]) {
      const { partyId, tabId } = await seat(spec.venue, await spec.venue.table(randomUUID()));
      await sendSpecDishes(
        spec,
        { partyId, tabId },
        [
          { dish: "Soup", from: spec.daily, extras: soupExtras },
          { dish: main, from: spec.daily },
        ],
        "fire",
      );
      const bill2 = await inTx(spec.venue, (tx) => insertPartyBill(tx, spec.venue.cfg, partyId));
      await fullInvoice(spec.venue, tabId, ACME);
      if (main === "Hake") expect(await specGrouping(spec, tabId)).toEqual(DAILY);
      return { partyId, bill1: tabId, bill2 };
    }

    async function moveNamed(
      p: { partyId: string; bill1: string; bill2: string },
      dishes: SpecDish[],
      invoiceChoice?: unknown,
    ) {
      const lineIds: string[] = [];
      for (const name of dishes) lineIds.push(await specLineId(spec, p.bill1, name));
      const command = await commandFor(spec.venue, p.partyId);
      return inTx(spec.venue, (tx) =>
        moveDishes(tx, spec.venue.cfg, p.bill1, p.bill2, lineIds, { ...command, invoiceChoice }),
      );
    }

    async function state(p: { bill1: string; bill2: string }) {
      return {
        bills: [await specGrouping(spec, p.bill1), await specGrouping(spec, p.bill2)],
        invoices: [await invoiceOf(spec.venue, p.bill1), await invoiceOf(spec.venue, p.bill2)],
      };
    }

    async function refusedUnchanged(
      p: { partyId: string; bill1: string; bill2: string },
      dishes: SpecDish[],
      error: { code: string; params: unknown },
      invoiceChoice?: unknown,
    ) {
      const before = await state(p);
      await expect(moveNamed(p, dishes, invoiceChoice)).rejects.toMatchObject(error);
      expect(await state(p)).toEqual(before);
    }

    const choiceRequired = (p: { bill1: string; bill2: string }) => ({
      code: "bill.merge_invoice_choice_required",
      params: { workingOrderId: p.bill1, intoWorkingOrderId: p.bill2 },
    });

    it("A1519 move dishes refuses: a set menu's every dish named one by one, without a choice, is bill.merge_invoice_choice_required", async () => {
      const p = await dailyBill();

      await refusedUnchanged(p, ["Soup", "Hake"], choiceRequired(p));
    });

    it("A1519 move dishes: a set menu's every dish named one by one empties the bill, and its invoice is kept when told to", async () => {
      const p = await dailyBill();

      await moveNamed(p, ["Soup", "Hake"], KEEP_ACME);

      expect(await specGrouping(spec, p.bill1)).toEqual(NONE);
      expect(await specGrouping(spec, p.bill2)).toEqual(DAILY);
      expect(await invoiceOf(spec.venue, p.bill2)).toMatchObject(invoiceTo(ACME));
    });

    it("A1519 move dishes: every dish of a comped set menu takes its row along, so the move empties the bill and asks the invoice question (D51)", async () => {
      const p = await dailyBill();
      await compSpecLine(spec, p.bill1, await specLineId(spec, p.bill1, "Daily menu"));
      const comped = await specGrouping(spec, p.bill1);
      expect(comped).toEqual({
        rows: [
          { what: "Soup", price: 0, in: "Daily menu 1" },
          { what: "Hake", price: 0, in: "Daily menu 1" },
          { what: "Daily menu 1", price: 1400 },
        ],
        total: 1400,
      });
      const [free] = await inTx(spec.venue, (tx) => discountRowsHeldOn(tx, p.bill1));
      expect(await inTx(spec.venue, (tx) => storedOrderTotal(tx, p.bill1))).toBe("0.00");

      await refusedUnchanged(p, ["Soup", "Hake"], choiceRequired(p));
      await moveNamed(p, ["Soup", "Hake"], KEEP_ACME);

      expect(await specGrouping(spec, p.bill1)).toEqual(NONE);
      expect(await specGrouping(spec, p.bill2)).toEqual(comped);
      expect(await inTx(spec.venue, (tx) => discountRowsHeldOn(tx, p.bill2))).toMatchObject([
        { id: free!.id, setMenuLineId: await specLineId(spec, p.bill2, "Daily menu") },
      ]);
      expect(await inTx(spec.venue, (tx) => storedOrderTotal(tx, p.bill2))).toBe("0.00");
      await crystallised(spec.venue, p.bill2);
      expect(await specGrouping(spec, p.bill2)).toEqual({
        rows: [
          { what: "Soup", price: 0, in: "Daily menu 1" },
          { what: "Hake", price: 0, in: "Daily menu 1" },
          { what: "Daily menu 1", price: 0 },
        ],
        total: 0,
      });
      expect(await invoiceOf(spec.venue, p.bill2)).toMatchObject(invoiceTo(ACME));
    });

    it("A1519 move dishes: asks nothing when one of a set menu's two dishes stays", async () => {
      const p = await dailyBill();

      await moveNamed(p, ["Hake"]);

      expect(await specGrouping(spec, p.bill1)).toEqual({
        rows: [{ what: "Soup", price: 600, in: null }],
        total: 600,
      });
      expect(await invoiceOf(spec.venue, p.bill1)).toMatchObject(invoiceTo(ACME));
      expect(await invoiceOf(spec.venue, p.bill2)).toMatchObject(SIMPLIFIED);
    });

    it("A1519 move dishes refuses: every dish named beside a set menu holding none, without a choice, is bill.merge_invoice_choice_required, and with one empties the bill", async () => {
      const p = await dailyBill();
      await addEmptySpecSetMenus(spec, p.bill1, spec.special);

      await refusedUnchanged(p, ["Soup", "Hake"], choiceRequired(p));
      await moveNamed(p, ["Soup", "Hake"], KEEP_ACME);

      expect(await specGrouping(spec, p.bill1)).toEqual(NONE);
      expect(await invoiceOf(spec.venue, p.bill2)).toMatchObject(invoiceTo(ACME));
    });

    it("A1519 move dishes refuses: every dish named, one of them comped, without a choice, is bill.merge_invoice_choice_required, and with one empties the bill", async () => {
      const p = await dailyBill("Sirloin");
      await compSpecLine(spec, p.bill1, await specLineId(spec, p.bill1, "Sirloin"));

      await refusedUnchanged(p, ["Soup", "Sirloin"], choiceRequired(p));
      await moveNamed(p, ["Soup", "Sirloin"], KEEP_ACME);
      await crystallised(spec.venue, p.bill2);

      expect(await specGrouping(spec, p.bill1)).toEqual(NONE);
      expect(await specGrouping(spec, p.bill2)).toEqual({
        rows: [
          { what: "Soup", price: 600, in: null },
          { what: "Sirloin", price: 0, in: null },
        ],
        total: 600,
      });
      expect(await invoiceOf(spec.venue, p.bill2)).toMatchObject(invoiceTo(ACME));
    });

    it("A1519 move dishes refuses: every dish named, an extra of one of them comped, without a choice, is bill.merge_invoice_choice_required, and with one empties the bill", async () => {
      const p = await dailyBill("Hake", [spec.bread]);
      const soup = await specLineId(spec, p.bill1, "Soup");
      const bread = (await specRows(spec, p.bill1)).find(
        ({ parentLineId }) => parentLineId === soup,
      )!;
      await compSpecLine(spec, p.bill1, bread.id);
      expect(await specGrouping(spec, p.bill1)).toEqual(DAILY);

      await refusedUnchanged(p, ["Soup", "Hake"], choiceRequired(p));
      await moveNamed(p, ["Soup", "Hake"], KEEP_ACME);
      await crystallised(spec.venue, p.bill2);

      expect(await specGrouping(spec, p.bill1)).toEqual(NONE);
      expect(await specGrouping(spec, p.bill2)).toEqual(DAILY);
      expect((await specRows(spec, p.bill2)).find(({ id }) => id === bread.id)).toMatchObject({
        lineTotal: 0,
        listUnitPriceGross: 150,
      });
    });

    it("A1519 move dishes refuses: every dish named, one of them reduced inside its set menu, is set_menu.move_adjusted before any invoice question", async () => {
      const p = await dailyBill("Sirloin");
      const sirloin = await specLineId(spec, p.bill1, "Sirloin");
      await inTx(spec.venue, (tx) => freezeBillLine(tx, sirloin));

      await refusedUnchanged(p, ["Soup", "Sirloin"], {
        code: "set_menu.move_adjusted",
        params: { dishNames: ["Sirloin"] },
      });
    });
  });
});
