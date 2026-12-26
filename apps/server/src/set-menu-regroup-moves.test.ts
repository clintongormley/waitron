import { setPhonePaymentForTest } from "./testing/payment-settings.js";
import { scanTable } from "./testing/guest-scan.js";
import { reserveOnlinePayment } from "./online-payment.js";
import { randomUUID } from "node:crypto";
import { eq, inArray } from "drizzle-orm";
import { expect, it, vi } from "vitest";
import { floorZones, workingOrders } from "@waitron/db";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { manifestSets, migrationOptionsFor } from "@waitron/migrations";
import { SimulatorPaymentProvider } from "@waitron/payments";
import { decimal, type SetMenuGroupingInput } from "@waitron/shared";
import { applyAdjustment } from "./adjustments-apply.js";
import { readBillBalance } from "./bill-balance.js";
import { takeBillPayment } from "./bill-payments.js";
import { readBillEditState } from "./bill-editing.js";
import { readGivenDiscountDishIds } from "./set-menu-freeze.js";
import { splitHeldLineIntoUnits } from "./order-group-edits.js";
import { insertPartyBill } from "./parties.js";
import { payForItems, previewPayForItems, type PayForItemsRequest } from "./pay-for-items.js";
import { readGroupingCopies, saveBillGrouping } from "./set-menu-regroup.js";
import { splitAfterPrint } from "./split-after-print.js";
import { storedOrderTotal } from "./stored-order-lines.js";
import { readOrderRevision } from "./working-order-context.js";
import { moveOrderLines } from "./working-order-transfer.js";
import { mergeBills, moveDishes } from "./testing/bill-action-fixture.js";
import { crystallised } from "./testing/bill-discounts.js";
import { ensureOperator, GIVE_AWAY_REASON, reasonIdOf } from "./testing/cancel-line.js";
import { placeGroups } from "./testing/group-submit-fixture.js";
import { moveBill } from "./testing/move-bill-fixture.js";
import {
  commandFor,
  counterOrder,
  inTx,
  join,
  seatWithNoAllergies,
  type PartyVenue,
} from "./testing/party-venue.js";
import {
  addSpecDishesToFullMenu,
  cancelSpecLineKeepingCharge,
  compSpecLine,
  makeSpecRowOfTwo,
  printSpecBill,
  serveSpecBill,
  setupSetMenuSpecVenue,
  specDeps,
  specDishOf,
  specGrouping,
  specLineId,
  specPayRequest,
  specRows,
  type SpecDish,
  type SpecVenue,
} from "./testing/set-menu-spec-fixture.js";
import { splitTable } from "./testing/table-action-fixture.js";
import { testTradingAdmission } from "./testing/trading-admission.js";

/** The bills each `regroupBills` call outside its own module named, in call order. */
const regrouped = vi.hoisted(() => [] as string[][]);
vi.mock("./set-menu-regroup.js", async (importOriginal) => {
  const real = await importOriginal<typeof import("./set-menu-regroup.js")>();
  return {
    ...real,
    regroupBills: (...args: Parameters<typeof real.regroupBills>) => {
      regrouped.push([...args[1]]);
      return real.regroupBills(...args);
    },
  };
});

let spec: SpecVenue;
let venue: PartyVenue;
/** The ordinary menu's offer of each dish. */
let ordinary: Record<SpecDish, string>;

useVenueDb({
  migrations: migrationOptionsFor(manifestSets(), null),
  resetPerTest: false,
  timeoutMs: 60_000,
  setup: async (db) => {
    spec = await setupSetMenuSpecVenue(db);
    venue = spec.venue;
    ordinary = await addSpecDishesToFullMenu(spec);
    await inTx(venue, async (tx) => {
      await ensureOperator(tx, venue.operator.personId);
    });
  },
});

type Bill = { partyId: string; tabId: string };

async function seated(): Promise<Bill & { tableId: string }> {
  const tableId = await venue.table(randomUUID());
  return { ...(await seatWithNoAllergies(venue, tableId)), tableId };
}

/** A second, empty bill of the bill's party. */
async function partyBill(bill: Bill): Promise<Bill> {
  return {
    partyId: bill.partyId,
    tabId: await inTx(venue, (tx) => insertPartyBill(tx, venue.cfg, bill.partyId)),
  };
}

/** Sends the dishes, from the ordinary menu, onto the bill as one round. */
function send(bill: Bill, dishes: SpecDish[], release: "hold" | "fire" = "fire") {
  return inTx(venue, (tx) =>
    placeGroups(tx, venue.cfg, bill.partyId, {
      operatorId: venue.operator.personId,
      billId: bill.tabId,
      groups: [
        { lines: dishes.map((dish) => ({ menuItemId: ordinary[dish], quantity: "1" })), release },
      ],
    }),
  );
}

function dishOf(row: { productId: string | null }) {
  return specDishOf(spec, row);
}

function grouping(billId: string) {
  return specGrouping(spec, billId);
}

/** The bill's total as the till shows it before the invoice. */
function shown(billId: string) {
  return inTx(venue, (tx) => storedOrderTotal(tx, billId));
}

function idOf(billId: string, what: string, nth = 0) {
  return specLineId(spec, billId, what, nth);
}

async function move(from: Bill, to: Bill, lineIds: string[]) {
  const command = await commandFor(venue, from.partyId);
  return inTx(venue, (tx) => moveDishes(tx, venue.cfg, from.tabId, to.tabId, lineIds, command));
}

function comp(billId: string, lineId: string) {
  return compSpecLine(spec, billId, lineId);
}

/** Soup and Hake grouped as a Special at 20.00, not the cheapest (a Daily at 14.00), through the
 *  calculation hook. */
async function seedSpecial(billId: string) {
  const soup = await idOf(billId, "Soup");
  const hake = await idOf(billId, "Hake");
  const calculate = (input: SetMenuGroupingInput) => ({
    exact: true,
    totalCents:
      2000 +
      input.dishes
        .filter(({ id }) => id !== soup && id !== hake)
        .reduce((sum, { aLaCarteCents }) => sum + aLaCarteCents, 0),
    unusedDiscountIds: [],
    setMenus: [
      {
        id: "special",
        offerId: input.offers.find(({ id }) => id.startsWith(`${spec.special.menuId}:`))!.id,
        discountId: null,
        baseCents: 2000,
        discountCents: 0,
      },
    ],
    dishes: input.dishes.map((dish) =>
      dish.id === soup || dish.id === hake
        ? {
            id: dish.id,
            place: { setMenuId: "special", lineIndex: dish.id === soup ? 0 : 1 },
            chargeCents: 0,
            extrasCents: 0,
          }
        : { id: dish.id, place: null, chargeCents: dish.aLaCarteCents, extrasCents: 0 },
    ),
  });
  await inTx(venue, async (tx) =>
    saveBillGrouping(tx, billId, await readGroupingCopies(tx, billId), calculate),
  );
}

const SOUP_AND_HAKE_DAILY = {
  rows: [
    { what: "Soup", price: 0, in: "Daily menu 1" },
    { what: "Hake", price: 0, in: "Daily menu 1" },
    { what: "Daily menu 1", price: 1400 },
  ],
  total: 1400,
};

const HAKE_DAILY = {
  rows: [
    { what: "Hake", price: 0, in: "Daily menu 1" },
    { what: "Daily menu 1", price: 1400 },
  ],
  total: 1400,
};

it("moves Hake alone out of a Daily: the source's Soup returns to 6.00 and Hake groups on the target", async () => {
  const source = await seated();
  await send(source, ["Soup", "Hake"]);
  expect(await grouping(source.tabId)).toEqual(SOUP_AND_HAKE_DAILY);
  const target = await partyBill(source);

  await move(source, target, [await idOf(source.tabId, "Hake")]);

  expect(await grouping(source.tabId)).toEqual({
    rows: [{ what: "Soup", price: 600, in: null }],
    total: 600,
  });
  expect(await grouping(target.tabId)).toEqual(HAKE_DAILY);
});

it("moves Hake alone to a bill holding a Soup, where the two form a Daily", async () => {
  const source = await seated();
  await send(source, ["Soup", "Hake"]);
  const target = await partyBill(source);
  await send(target, ["Soup"]);
  expect(await grouping(target.tabId)).toEqual({
    rows: [{ what: "Soup", price: 600, in: null }],
    total: 600,
  });

  await move(source, target, [await idOf(source.tabId, "Hake")]);

  expect((await grouping(source.tabId)).total).toBe(600);
  expect(await grouping(target.tabId)).toEqual({
    rows: [
      { what: "Soup", price: 0, in: "Daily menu 1" },
      { what: "Hake", price: 0, in: "Daily menu 1" },
      { what: "Daily menu 1", price: 1400 },
    ],
    total: 1400,
  });
});

it("moves alone a dish its own comp took out of its Daily, with its comp (D31)", async () => {
  const source = await seated();
  await send(source, ["Soup", "Sirloin"]);
  const sirloin = await idOf(source.tabId, "Sirloin");
  expect((await grouping(source.tabId)).total).toBe(1900);
  await comp(source.tabId, sirloin);
  const target = await partyBill(source);

  await move(source, target, [sirloin]);
  await crystallised(venue, target.tabId);

  expect(await grouping(source.tabId)).toEqual({
    rows: [{ what: "Soup", price: 600, in: null }],
    total: 600,
  });
  expect(await grouping(target.tabId)).toEqual({
    rows: [{ what: "Sirloin", price: 0, in: null }],
    total: 0,
  });
  expect((await specRows(spec, target.tabId))[0]).toMatchObject({
    id: sirloin,
    listUnitPriceGross: 2400,
  });
});

it("moves alone a dish a comp of its row took nothing off, which keeps no list price (D30)", async () => {
  const source = await seated();
  await send(source, ["Soup", "Soup", "Soup", "Sirloin", "Sirloin", "Sirloin"]);
  const sirloins = await Promise.all([0, 1, 2].map((nth) => idOf(source.tabId, "Sirloin", nth)));
  // One of the three-Sirloin row comped: Free is held on the third Sirloin alone, stamping none.
  await inTx(venue, async (tx) =>
    applyAdjustment(
      tx,
      venue.cfg,
      {
        admission: testTradingAdmission(),
        orderId: source.tabId,
        expectedEdit: await readBillEditState(tx, source.tabId),
        submissionId: randomUUID(),
        expectedRevision: await readOrderRevision(tx, source.tabId),
        lineId: sirloins[0]!,
        lineIds: sirloins,
        quantity: "1",
        reasonId: await reasonIdOf(tx, GIVE_AWAY_REASON),
        action: "comp",
        note: null,
        operatorId: venue.operator.personId,
      },
      venue.cfg.locale,
    ),
  );
  const middle = sirloins[1]!;
  expect(await inTx(venue, (tx) => readGivenDiscountDishIds(tx, sirloins))).toEqual(
    new Set([sirloins[2]!]),
  );
  expect((await specRows(spec, source.tabId)).find(({ id }) => id === middle)).toMatchObject({
    listUnitPriceGross: null,
  });
  const target = await partyBill(source);

  await move(source, target, [middle]);
  expect((await specRows(spec, target.tabId)).find(({ id }) => id === middle)).toMatchObject({
    listUnitPriceGross: null,
  });
  expect(await grouping(target.tabId)).toEqual({
    rows: [
      { what: "Sirloin", price: 500, in: "Daily menu 1" },
      { what: "Daily menu 1", price: 1400 },
    ],
    total: 1900,
  });
  await crystallised(venue, source.tabId);
  const left = await grouping(source.tabId);
  expect(left.total).toBe(3100);
  expect(left.rows.filter(({ what }) => what === "Sirloin")).toEqual([
    { what: "Sirloin", price: 500, in: "Daily menu 1" },
    { what: "Sirloin", price: 0, in: null },
  ]);
  expect(
    left.rows
      .filter(({ what }) => what === "Soup")
      .map(({ price }) => price)
      .sort(),
  ).toEqual([0, 600, 600]);
});

it("moves stopped Soup alone at its own price and keeps the Hake Daily", async () => {
  const source = await seated();
  await send(source, ["Soup", "Hake"]);
  const soup = await idOf(source.tabId, "Soup");
  await cancelSpecLineKeepingCharge(spec, source.tabId, soup);
  const target = await partyBill(source);

  await move(source, target, [soup]);

  expect(await grouping(source.tabId)).toEqual(HAKE_DAILY);
  expect(await grouping(target.tabId)).toEqual({
    rows: [{ what: "Soup", price: 600, in: null }],
    total: 600,
  });
});

it("moves a dish with no comp of its own out of a comped Daily: the source keeps the Soup at 6.00 (D18)", async () => {
  const source = await seated();
  await send(source, ["Soup", "Hake"]);
  await comp(source.tabId, await idOf(source.tabId, "Daily menu"));
  const target = await partyBill(source);

  await move(source, target, [await idOf(source.tabId, "Hake")]);

  expect(await grouping(source.tabId)).toEqual({
    rows: [{ what: "Soup", price: 600, in: null }],
    total: 600,
  });
  expect(await grouping(target.tabId)).toEqual(HAKE_DAILY);
});

it("keeps a comped dish a la carte on the copy Reopen bill makes, where the Soup and a Sea bass sent there make a Special (D31)", async () => {
  const bill = await seated();
  await send(bill, ["Soup", "Sirloin"]);
  await comp(bill.tabId, await idOf(bill.tabId, "Sirloin"));
  await serveSpecBill(spec, bill.partyId, bill.tabId);
  await printSpecBill(spec, bill.partyId, bill.tabId);
  const { billId } = await splitAfterPrint(specDeps(spec), venue.cfg, bill.tabId, venue.operator);
  const copied = await grouping(billId);
  expect(copied).toEqual({
    rows: [
      { what: "Soup", price: 600, in: null },
      { what: "Sirloin", price: 2400, in: null },
    ],
    total: 3000,
  });
  expect(await shown(billId)).toBe("6.00");

  const [copy] = await venue.db
    .select({ partyId: workingOrders.partyId })
    .from(workingOrders)
    .where(eq(workingOrders.id, billId));
  await send({ partyId: copy!.partyId!, tabId: billId }, ["Sea bass"]);

  expect(await grouping(billId)).toEqual({
    rows: [
      { what: "Soup", price: 0, in: "Special menu 1" },
      { what: "Sirloin", price: 2400, in: null },
      { what: "Sea bass", price: 0, in: "Special menu 1" },
      { what: "Special menu 1", price: 2000 },
    ],
    total: 4400,
  });
  expect(await shown(billId)).toBe("20.00");
  expect((await specRows(spec, billId))[1]).toMatchObject({ listUnitPriceGross: null });
});

it("merges Soup on one bill and Hake on the other into one Daily", async () => {
  const into = await seated();
  await send(into, ["Soup"]);
  const from = await partyBill(into);
  await send(from, ["Hake"]);
  expect(await grouping(from.tabId)).toEqual(HAKE_DAILY);

  const command = await commandFor(venue, into.partyId);
  await inTx(venue, (tx) => mergeBills(tx, venue.cfg, into.tabId, from.tabId, command));

  expect(await grouping(from.tabId)).toEqual({ rows: [], total: 0 });
  const merged = await grouping(into.tabId);
  expect(merged.total).toBe(1400);
  expect(merged.rows.filter(({ what }) => what.startsWith("Daily menu"))).toEqual([
    { what: "Daily menu 1", price: 1400 },
  ]);
  expect(merged.rows.filter(({ what }) => !what.startsWith("Daily menu"))).toEqual([
    { what: "Soup", price: 0, in: "Daily menu 1" },
    { what: "Hake", price: 0, in: "Daily menu 1" },
  ]);
});

it("splits a table taking Hake to the new bill, and both bills work out their set menus", async () => {
  const source = await seated();
  await send(source, ["Soup", "Hake"]);
  const leaving = await venue.table(randomUUID());
  await join(venue, source.partyId, leaving);
  const command = await commandFor(venue, source.partyId);

  const moved = await inTx(venue, async (tx) =>
    splitTable(
      tx,
      venue.cfg,
      source.partyId,
      leaving,
      {
        wholeBillIds: [],
        loose: [{ billId: source.tabId, lineIds: [await idOf(source.tabId, "Hake")] }],
      },
      command,
    ),
  );

  expect(await grouping(source.tabId)).toEqual({
    rows: [{ what: "Soup", price: 600, in: null }],
    total: 600,
  });
  expect(await grouping(moved.billId)).toEqual(HAKE_DAILY);
});

it("splits a table taking Soup from one bill and Hake from another: the new bill works them out once, as a Daily", async () => {
  const first = await seated();
  await send(first, ["Soup", "Sea bass"]);
  const second = await partyBill(first);
  await send(second, ["Hake"]);
  const leaving = await venue.table(randomUUID());
  await join(venue, first.partyId, leaving);
  const command = await commandFor(venue, first.partyId);
  const soup = await idOf(first.tabId, "Soup");
  const hake = await idOf(second.tabId, "Hake");
  regrouped.length = 0;

  const moved = await inTx(venue, async (tx) =>
    splitTable(
      tx,
      venue.cfg,
      first.partyId,
      leaving,
      {
        wholeBillIds: [],
        loose: [
          { billId: first.tabId, lineIds: [soup] },
          { billId: second.tabId, lineIds: [hake] },
        ],
      },
      command,
    ),
  );

  // Opening the new bill, each source as its dishes leave, then the new bill once they have all come.
  expect(regrouped).toEqual([[moved.billId], [first.tabId], [second.tabId], [moved.billId]]);
  expect(await grouping(moved.billId)).toEqual(SOUP_AND_HAKE_DAILY);
  expect(await grouping(first.tabId)).toEqual({
    rows: [{ what: "Sea bass", price: 1900, in: null }],
    total: 1900,
  });
  expect(await grouping(second.tabId)).toEqual({ rows: [], total: 0 });
});

function payDeps() {
  return {
    admission: testTradingAdmission(),
    db: venue.db,
    backend: venue.backend,
    clock: venue.clock,
    provider: new SimulatorPaymentProvider(venue.db),
  };
}

function payRequest(
  bill: Bill,
  lineIds: string[],
  pay: Parameters<typeof specPayRequest>[3],
): Promise<PayForItemsRequest> {
  return specPayRequest(
    spec,
    bill,
    lineIds.map((lineId) => ({ lineId })),
    pay,
  );
}

const DAILY_AND_SEA_BASS = {
  rows: [
    { what: "Soup", price: 0, in: "Daily menu 1" },
    { what: "Hake", price: 0, in: "Daily menu 1" },
    { what: "Sea bass", price: 1900, in: null },
    { what: "Daily menu 1", price: 1400 },
  ],
  total: 3300,
};

it("Pay for items of a Daily with its dishes pays a new bill of 14.00, and the source works out the rest", async () => {
  const source = await seated();
  await send(source, ["Soup", "Hake", "Sea bass"]);
  expect(await grouping(source.tabId)).toEqual(DAILY_AND_SEA_BASS);
  const daily = await idOf(source.tabId, "Daily menu");

  const paid = await payForItems(
    payDeps(),
    venue.cfg,
    source.tabId,
    await payRequest(source, [daily], { method: "cash", applied: "14.00", tendered: "14.00" }),
    venue.operator,
    null,
  );

  expect(paid.payment.outcome).toBe("received");
  expect(await grouping(paid.billId)).toEqual(SOUP_AND_HAKE_DAILY);
  expect(await grouping(source.tabId)).toEqual({
    rows: [{ what: "Sea bass", price: 1900, in: null }],
    total: 1900,
  });
});

it("a declined reader card for a Daily puts both bills back to their first grouping", async () => {
  const source = await seated();
  await send(source, ["Soup", "Hake", "Sea bass"]);
  const daily = await idOf(source.tabId, "Daily menu");

  const paid = await payForItems(
    payDeps(),
    venue.cfg,
    source.tabId,
    await payRequest(source, [daily], {
      method: "card",
      applied: "14.00",
      entry: "reader",
      simulationOutcome: "declined",
    }),
    venue.operator,
    null,
  );

  expect(paid.payment.outcome).toBe("declined");
  // The items come back after the Sea bass that stayed.
  expect(await grouping(source.tabId)).toEqual({
    rows: [
      { what: "Sea bass", price: 1900, in: null },
      { what: "Soup", price: 0, in: "Daily menu 1" },
      { what: "Hake", price: 0, in: "Daily menu 1" },
      { what: "Daily menu 1", price: 1400 },
    ],
    total: 3300,
  });
  expect(await grouping(paid.billId)).toEqual({ rows: [], total: 0 });
});

it("prices Pay for items of a not-cheapest Special at the 14.00 its new bill groups to, and pays it (D21)", async () => {
  const source = await seated();
  await send(source, ["Soup", "Hake", "Sea bass"]);
  await seedSpecial(source.tabId);
  const before = await grouping(source.tabId);
  expect(before.total).toBe(3900);
  const special = await idOf(source.tabId, "Special menu");
  const shown = await previewPayForItems(
    payDeps(),
    venue.cfg,
    source.tabId,
    { picks: [{ lineId: special }], method: "cash", tendered: "20.00" },
    venue.operator,
    null,
  );
  expect(shown.total).toBe("14.00");

  await expect(
    payForItems(
      payDeps(),
      venue.cfg,
      source.tabId,
      await payRequest(source, [special], { method: "cash", applied: "20.00", tendered: "20.00" }),
      venue.operator,
      null,
    ),
  ).rejects.toMatchObject({ code: "bill.allocation_changed" });
  expect(await grouping(source.tabId)).toEqual(before);

  const paid = await payForItems(
    payDeps(),
    venue.cfg,
    source.tabId,
    await payRequest(source, [special], { method: "cash", applied: "14.00", tendered: "14.00" }),
    venue.operator,
    null,
  );
  expect(paid.payment.outcome).toBe("received");
  expect(await grouping(paid.billId)).toEqual(SOUP_AND_HAKE_DAILY);
  expect(await grouping(source.tabId)).toEqual({
    rows: [{ what: "Sea bass", price: 1900, in: null }],
    total: 1900,
  });
});

/** A seated bill of Soup and Hake held as a Special at 20.00, and two waters in one held row. */
async function specialBill() {
  const bill = await seated();
  await send(bill, ["Soup", "Hake"], "hold");
  await inTx(venue, (tx) =>
    placeGroups(tx, venue.cfg, bill.partyId, {
      operatorId: venue.operator.personId,
      billId: bill.tabId,
      groups: [{ lines: [{ menuItemId: venue.item("Water"), quantity: "1" }], release: "hold" }],
    }),
  );
  const [water] = (await specRows(spec, bill.tabId)).filter(({ name }) => name === "Water");
  await makeSpecRowOfTwo(spec, water!.id, 400);
  expect((await specRows(spec, bill.tabId)).find(({ id }) => id === water!.id)!.quantity).toBe(
    2000,
  );
  await seedSpecial(bill.tabId);
  return bill;
}

/** The Special's rows, and its dishes', exactly as stored. */
async function specialRows(billId: string) {
  return (await specRows(spec, billId))
    .filter(({ setMenuRole }) => setMenuRole !== null)
    .map(({ id, name, setMenuRole, setMenuLineId, setMenuPlace, unitPriceGross, lineTotal }) => ({
      id,
      name,
      setMenuRole,
      setMenuLineId,
      setMenuPlace,
      unitPriceGross,
      lineTotal,
    }));
}

it("leaves a not-cheapest Special row for row when its bill moves to another table (D17)", async () => {
  const bill = await specialBill();
  const before = await specialRows(bill.tabId);
  expect(before.find(({ setMenuRole }) => setMenuRole === "set_menu")).toMatchObject({
    name: "Special menu",
    unitPriceGross: 2000,
  });
  const tableId = await venue.table(randomUUID());
  const command = await commandFor(venue, bill.partyId);

  await inTx(venue, (tx) =>
    moveBill(tx, venue.cfg, bill.tabId, { tableId }, { ...command, otherPartyId: null }),
  );

  expect(await specialRows(bill.tabId)).toEqual(before);
});

it("leaves a not-cheapest Special row for row when a held row splits into units (D17)", async () => {
  const bill = await specialBill();
  const before = await specialRows(bill.tabId);
  const waters = await idOf(bill.tabId, "Water");

  const command = await commandFor(venue, bill.partyId);
  await inTx(venue, async (tx) =>
    splitHeldLineIntoUnits(tx, venue.cfg, bill.partyId, waters, {
      ...command,
      submissionId: randomUUID(),
      expectedEdit: await readBillEditState(tx, bill.tabId),
    }),
  );

  expect((await specRows(spec, bill.tabId)).filter(({ name }) => name === "Water")).toHaveLength(2);
  expect(await specialRows(bill.tabId)).toEqual(before);
});

it("copies a not-cheapest Special row for row when a printed bill is reopened (D17)", async () => {
  const bill = await seated();
  await send(bill, ["Soup", "Hake"]);
  await seedSpecial(bill.tabId);
  await serveSpecBill(spec, bill.partyId, bill.tabId);
  await printSpecBill(spec, bill.partyId, bill.tabId);
  const before = await grouping(bill.tabId);
  expect(before.total).toBe(2000);

  const { billId } = await splitAfterPrint(specDeps(spec), venue.cfg, bill.tabId, venue.operator);

  const copied = await grouping(billId);
  expect(copied).toEqual({
    rows: before.rows.map((row) =>
      "in" in row ? { ...row, in: row.in === null ? null : expect.any(String) } : row,
    ),
    total: 2000,
  });
});

it.each(["eat_in", "takeaway"] as const)(
  "prices dishes moved from a set-menu bill on the Counter (%s)",
  async (dining) => {
    const source = await seated();
    const counter = await counterOrder(venue, "Burger");
    if (dining === "takeaway") {
      await inTx(venue, (tx) =>
        tx
          .update(workingOrders)
          .set({ dining })
          .where(inArray(workingOrders.id, [source.tabId, counter])),
      );
    }
    await send(source, ["Soup", "Hake", "Sea bass"]);
    const lineNoOf = async (dish: SpecDish) =>
      (await specRows(spec, source.tabId)).find((row) => dishOf(row) === dish)!.lineNo;

    expect(await grouping(source.tabId)).toEqual(DAILY_AND_SEA_BASS);
    await inTx(venue, async (tx) =>
      moveOrderLines(tx, venue.cfg, source.tabId, counter, [await lineNoOf("Sea bass")]),
    );
    expect(await grouping(source.tabId)).toEqual(SOUP_AND_HAKE_DAILY);
    await inTx(venue, async (tx) =>
      moveOrderLines(tx, venue.cfg, source.tabId, counter, [await lineNoOf("Hake")]),
    );

    expect((await grouping(source.tabId)).rows).toEqual([{ what: "Soup", price: 600, in: null }]);
    expect((await grouping(counter)).rows).toEqual([
      { what: "Burger", price: 1200, in: null },
      { what: "Sea bass", price: 1900, in: null },
      { what: "Hake", price: 0, in: "Daily menu 1" },
      { what: "Daily menu 1", price: 1400 },
    ]);
  },
);

/** A bill of Soup and Hake held as a not-cheapest Special at 20.00, with 18.00 received. */
async function partPaidSpecial(ownReceipt = false): Promise<Bill> {
  const bill = await seated();
  await send(bill, ["Soup", "Hake"]);
  await seedSpecial(bill.tabId);
  await takeBillPayment(
    { admission: testTradingAdmission(), db: venue.db, backend: venue.backend, clock: venue.clock },
    venue.cfg,
    bill.tabId,
    {
      submissionId: randomUUID(),
      kind: "contribution",
      method: "cash",
      amount: "18.00",
      applied: "18.00",
      tendered: "18.00",
      tip: "0.00",
      ownReceipt,
      expectedEdit: await inTx(venue, (tx) => readBillEditState(tx, bill.tabId)),
    },
    venue.operator,
  );
  return bill;
}

function sendWater(bill: Bill) {
  return inTx(venue, (tx) =>
    placeGroups(tx, venue.cfg, bill.partyId, {
      operatorId: venue.operator.personId,
      billId: bill.tabId,
      groups: [{ lines: [{ menuItemId: venue.item("Water"), quantity: "1" }], release: "fire" }],
    }),
  );
}

it("moves Water onto a part-paid bill that regroups below the plain contribution", async () => {
  const target = await partPaidSpecial();
  const source = await partyBill(target);
  await sendWater(source);
  const water = await idOf(source.tabId, "Water");

  await move(source, target, [water]);

  expect(await idOf(target.tabId, "Water")).toBe(water);
  expect(await grouping(source.tabId)).toMatchObject({ total: 0 });
  expect(
    await inTx(venue, (tx) => readBillBalance(tx, target.tabId, { now: new Date() })),
  ).toMatchObject({
    status: "open",
    total: "16.00",
    overpaid: "2.00",
  });
});

it("refuses merging into a bill whose regrouping would fall below its advance", async () => {
  const into = await partPaidSpecial(true);
  const from = await partyBill(into);
  await sendWater(from);
  const intoBefore = await grouping(into.tabId);
  const fromBefore = await grouping(from.tabId);
  const command = await commandFor(venue, into.partyId);

  await expect(
    inTx(venue, (tx) => mergeBills(tx, venue.cfg, into.tabId, from.tabId, command)),
  ).rejects.toMatchObject({
    code: "bill.below_advances",
    params: { workingOrderId: into.tabId, advances: "18.00", excess: "2.00" },
  });

  expect(await grouping(into.tabId)).toEqual(intoBefore);
  expect(await grouping(from.tabId)).toEqual(fromBefore);
});

it("refuses sending Water to a bill whose regrouping would fall below its advance", async () => {
  const bill = await partPaidSpecial(true);
  const before = await grouping(bill.tabId);

  await expect(sendWater(bill)).rejects.toMatchObject({
    code: "bill.below_advances",
    params: { workingOrderId: bill.tabId, advances: "18.00", excess: "2.00" },
  });

  expect(await grouping(bill.tabId)).toEqual(before);
});

it("rolls back Water when regrouping would leave a phone reservation uncovered", async () => {
  const bill = await seated();
  await send(bill, ["Soup", "Hake"]);
  await seedSpecial(bill.tabId);
  const { db, backend, clock } = venue;
  await db.update(floorZones).set({ tableOrdering: "once_seated" });
  const { ring, pass } = await scanTable(db, bill.tableId);
  await setPhonePaymentForTest(db, true, ring);
  await reserveOnlinePayment(
    {
      db,
      backend,
      clock,
      admission: testTradingAdmission(),
      invoiceEmailAvailable: async () => true,
    },
    venue.cfg,
    {
      workingOrderId: bill.tabId,
      submissionId: randomUUID(),
      applied: decimal("20.00"),
      tip: decimal("0.00"),
      receiptEmail: "guest@example.org",
      visit: { ring, pass, language: "en" },
    },
  );
  const before = await grouping(bill.tabId);
  await expect(sendWater(bill)).rejects.toMatchObject({ code: "order.payment_in_flight" });
  expect(await grouping(bill.tabId)).toEqual(before);
});
