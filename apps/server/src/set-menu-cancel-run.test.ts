import { unservedWithoutStation } from "./testing/kept-cancelled-dish.js";
import { serveLine } from "./testing/serve-line.js";
import { bookingSlot, seedBooking } from "@waitron/bookings/testing/booking-slot.js";
import { Hono } from "hono";
import { and, eq, sql } from "drizzle-orm";
import { beforeAll, describe, expect, it } from "vitest";
import { adjustments, readPendingDiscounts, type NewPendingDiscount } from "@waitron/adjustments";
import {
  billSetMenuCopies,
  kitchenCourses,
  orderEvents,
  products,
  readVenueInvoiceLocales,
  saveVenueFields,
  sales,
  workingOrders,
} from "@waitron/db";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { filedInvoicesOf } from "@waitron/fiscal-verifactu/test/invoice-records.js";
import { addSetMenuDishes, createProduct, setTakeawayVatRate } from "@waitron/menu";
import { manifestSets, migrationOptionsFor } from "@waitron/migrations";
import { decimalToCents } from "@waitron/shared";
import { readRows } from "./adjustment-rows.js";
import { readBillEditState } from "./bill-editing.js";
import { unservedDishes } from "./meal-end.js";
import { ALL_MODULES, enabledBookingPayments } from "./modules.js";
import { moveLinesToGroup } from "./order-group-edits.js";
import { placeGuestGroups } from "./order-group-submission.js";
import { readTakeOffs } from "./reopening-take-offs.js";
import { storedOrderTotal } from "./stored-order-lines.js";
import { mountTillApi } from "./till-api.js";
import { REASONS } from "./testing/adjustment-venue.js";
import { holdDiscount } from "./testing/bill-discounts.js";
import { observedPaymentBody } from "./testing/bill-payment-fixture.js";
import { reopeningsOf } from "./testing/bill-reopenings.js";
import { cashPayment, send } from "./testing/bill-venue.js";
import { issueBookingPayment, venueToday } from "./testing/booked-party.js";
import {
  CANCEL_REASON,
  cancelItemHttp,
  cancelItemsRequest,
  reasonIdOf,
} from "./testing/cancel-line.js";
import { openedCorrection } from "./testing/invoice-correction.js";
import {
  activeTablesOf,
  commandFor,
  inTx,
  revisionOf as partyRevisionOf,
  seatWithNoAllergies,
} from "./testing/party-venue.js";
import { saveSetMenuDraft } from "./testing/set-menu-bill-fixture.js";
import {
  addSpecDish,
  addSpecDishesToFullMenu,
  makeSpecRowOfTwo,
  offerOnFullMenu,
  printSpecBill,
  sendSpecDishes,
  sendSpecDraft,
  setupSetMenuSpecVenue,
  specDeps,
  specPayRequest,
  specRows,
  type SpecDish,
  type SpecVenue,
} from "./testing/set-menu-spec-fixture.js";
import { specTillApp } from "./testing/spec-till-app.js";
import { takeUnservedDishesOff } from "./unserved-dishes-off.js";
import { placeOrder } from "./working-order-counter.js";
import { parkOrder } from "./working-order-open.js";
import { markServed } from "./working-order-serving.js";

let spec: SpecVenue;
let app: Hono;
let cookie: string;
let ownerId: string;
let onFullMenu: Record<SpecDish, string>;
let tonic: string;
let wine: string;
let earlierVersion: string;
let reasonId: string;
let house: string;

useVenueDb({
  resetPerTest: false,
  migrations: migrationOptionsFor(manifestSets(), null),
  timeoutMs: 60_000,
  setup: async (db) => {
    spec = await setupSetMenuSpecVenue(db);
    ({ cookie, personId: ownerId } = await specTillApp(spec));
    app = new Hono();
    const till = { cfg: spec.venue.cfg, venueLocale: "es-ES", secureCookies: false };
    const bookingPayments = enabledBookingPayments(ALL_MODULES);
    mountTillApi(app, { ...specDeps(spec), ...till, bookingPayments }, () => {});
    earlierVersion = spec.daily.versionId;
    onFullMenu = await addSpecDishesToFullMenu(spec);
    tonic = await addSpecDish(spec, "Tonic", "2.00");
    const { id } = await inTx(spec.venue, (tx) =>
      createProduct(tx, {
        categoryId: null,
        name: "Wine",
        pricingUnit: "weight",
        unitPrice: "10.00",
      }),
    );
    wine = await offerOnFullMenu(spec, id);
    await inTx(spec.venue, async (tx) => {
      reasonId = await reasonIdOf(tx, CANCEL_REASON);
      house = await reasonIdOf(tx, REASONS.house);
    });
  },
});

type Where = "table" | "counter";
const DISHES = ["dailySoup", "sirloin", "specialSoup", "bass"] as const;
type Dish = (typeof DISHES)[number];
type Bill = { id: string; seated?: { partyId: string; tabId: string } } & Record<
  Dish | "tonic" | "daily" | "special",
  string
>;
const NAMES: Record<Dish, SpecDish> = {
  dailySoup: "Soup",
  sirloin: "Sirloin",
  specialSoup: "Soup",
  bass: "Sea bass",
};
const NOTE = "Birthday of a regular";

const give = (billId: string, discount: Partial<NewPendingDiscount>) =>
  inTx(spec.venue, (tx) =>
    holdDiscount(
      tx,
      { reasonId: { complaint: house }, staffId: spec.venue.operator.personId },
      { workingOrderId: billId, note: NOTE, ...discount },
    ),
  );
const off = (setMenuId: string, setMenuLineId: string, amount: number) => ({
  setMenuId,
  setMenuName: "Set menu",
  setMenuLineId,
  action: "discount_amount" as const,
  percentBp: null,
  amount,
});

/** A sent Daily with a Soup and the Sirloin, a sent Special with a Soup and the Sea bass, and a
 * Tonic: 41.00, less `daily` and `special` cents off each menu. At a table, `takenAwayWith` is a
 * full-menu offer sent with them, on a bill to take away. */
async function sentBill(
  where: Where,
  { daily = 1200, special = 1500, takenAwayWith = null as string | null } = {},
): Promise<Bill> {
  const { venue } = spec;
  let seated: Bill["seated"];
  let id: string;
  if (where === "table") {
    seated = await seatWithNoAllergies(venue, await venue.table(crypto.randomUUID()));
    id = seated.tabId;
    if (takenAwayWith !== null)
      await venue.db
        .update(workingOrders)
        .set({ dining: "takeaway" })
        .where(eq(workingOrders.id, id));
    const lines = DISHES.map((dish) => {
      const from = dish === "dailySoup" || dish === "sirloin" ? spec.daily : spec.special;
      return { menuItemId: from.items[NAMES[dish]], setMenuId: from.menuId };
    });
    const draft = await saveSetMenuDraft(
      venue,
      seated,
      ...[
        ...lines,
        { menuItemId: tonic },
        ...(takenAwayWith === null ? [] : [{ menuItemId: takenAwayWith }]),
      ].map((line) => ({
        ...line,
        menuVersionId: spec.daily.versionId,
        quantity: "1",
      })),
    );
    await sendSpecDraft(spec, seated.partyId, draft.id, "fire");
  } else {
    id = crypto.randomUUID();
    const deps = specDeps(spec);
    const operatorId = venue.operator.personId;
    await parkOrder(deps, venue.cfg, {
      id,
      zoneId: venue.counter.zoneId,
      dining: "eat_in",
      operatorId,
      lines: [...DISHES.map((dish) => onFullMenu[NAMES[dish]]), tonic].map((menuItemId) => ({
        menuItemId,
        quantity: "1",
      })),
    });
    await placeOrder(deps, venue.cfg, id, operatorId, null);
  }
  const rows = await specRows(spec, id);
  const menu = (menuId: string) =>
    rows.find((row) => row.setMenuRole === "set_menu" && row.setMenuId === menuId)!.id;
  const dish = (menuRow: string, name: SpecDish) =>
    rows.find((r) => r.setMenuLineId === menuRow && r.productId === spec.productIds[name])!.id;
  const [dailyRow, specialRow] = [menu(spec.daily.menuId), menu(spec.special.menuId)];
  if (daily > 0) await give(id, off(spec.daily.menuId, dailyRow, daily));
  if (special > 0) await give(id, off(spec.special.menuId, specialRow, special));
  return {
    id,
    seated,
    daily: dailyRow,
    special: specialRow,
    dailySoup: dish(dailyRow, "Soup"),
    sirloin: dish(dailyRow, "Sirloin"),
    specialSoup: dish(specialRow, "Soup"),
    bass: dish(specialRow, "Sea bass"),
    tonic: rows.find(({ name }) => name === "Tonic")!.id,
  };
}

const total = (billId: string) =>
  inTx(spec.venue, async (tx) => String(await storedOrderTotal(tx, billId)));
const linesTotal = async (billId: string) =>
  (await specRows(spec, billId)).reduce((cents, { lineTotal }) => cents + lineTotal, 0);
const recorded = async (billId: string) =>
  (
    await spec.venue.db
      .select({ reduction: adjustments.reduction })
      .from(adjustments)
      .where(eq(adjustments.workingOrderId, billId))
      .orderBy(sql`rowid`)
  ).map(({ reduction }) => reduction);
const cancelEvents = (billId: string) =>
  spec.venue.db
    .select()
    .from(orderEvents)
    .where(and(eq(orderEvents.fromOrderId, billId), eq(orderEvents.kind, "dish.cancelled")))
    .orderBy(sql`rowid`);

type Kept = { from?: string; before?: { menus: { id: string }[]; discounts: object[] } };
const runsOf = async (billId: string) =>
  (await cancelEvents(billId)).map(({ detail }) => detail.run as Kept | undefined);

const startsAfresh = (run: Kept | undefined) => run?.from === undefined;

const orderHake = (bill: Bill) =>
  sendSpecDishes(spec, bill.seated!, [{ dish: "Hake", from: spec.daily }], "fire");

const orderDrink = async (bill: Bill) => {
  const draft = await saveDrink(bill);
  await sendSpecDraft(spec, bill.seated!.partyId, draft.id, "fire");
  return (await specRows(spec, bill.id)).at(-1)!.id;
};
const saveDrink = ({ seated }: Bill) =>
  saveSetMenuDraft(spec.venue, seated!, {
    menuItemId: tonic,
    menuVersionId: spec.daily.versionId,
    quantity: "1",
  });

const rowOf = async (billId: string, lineId: string) =>
  (await specRows(spec, billId)).find(({ id }) => id === lineId)!;

const revisionOf = async (billId: string) =>
  (
    await spec.venue.db
      .select({ revision: workingOrders.revision })
      .from(workingOrders)
      .where(eq(workingOrders.id, billId))
  )[0]!.revision;

async function askCancel(
  bill: Pick<Bill, "id"> & { noStation?: boolean },
  lineId: string,
  quantity?: string,
) {
  const { lineNo } = await rowOf(bill.id, lineId);
  return cancelItemHttp(spec.venue.db, app, cookie, bill.id, lineNo, quantity, {
    preparationStarted: !bill.noStation,
    reasonId,
  });
}

/** Presses × on one dish, or on `quantity` of its line; the bill's total then. */
async function cancel(bill: Pick<Bill, "id">, lineId: string, quantity?: string) {
  const answer = await askCancel(bill, lineId, quantity);
  expect(answer.status, JSON.stringify(answer.json)).toBe(200);
  return total(bill.id);
}

async function cancelTogether(bill: Pick<Bill, "id">, lineIds: string[]) {
  const { path, body } = await cancelItemsRequest(spec.venue.db, bill.id, lineIds, {
    preparationStarted: true,
    reasonId,
  });
  const answer = await send(app, cookie, "POST", path, body);
  expect(answer.status, JSON.stringify(answer.json)).toBe(200);
  return total(bill.id);
}

/** The total and the amount taken off that the till shows before the × on `lineId`. */
async function shownBefore(bill: Bill, lineId: string) {
  const answer = await send(
    app,
    cookie,
    "POST",
    `/api/working-orders/${bill.id}/adjustments/preview`,
    {
      expectedEdit: await inTx(spec.venue, (tx) => readBillEditState(tx, bill.id)),
      expectedRevision: await revisionOf(bill.id),
      lineId,
      action: "cancel",
      reasonId,
      note: null,
    },
  );
  expect(answer.status, JSON.stringify(answer.json)).toBe(200);
  return answer.json as { reduction: string; billTotal: { after: string } };
}

async function payCash(bill: Bill, amount: string) {
  const path = `/api/working-orders/${bill.id}/payments`;
  await press(
    "POST",
    path,
    await observedPaymentBody(spec.venue.db, path, {
      submissionId: crypto.randomUUID(),
      kind: "contribution",
      amount,
      method: "cash",
      tendered: amount,
      applied: amount,
      tip: "0.00",
    }),
  );
}

async function payAll(bill: Bill) {
  const paid = await cashPayment({ ...spec.venue, app }, cookie, bill.id, await total(bill.id));
  expect(paid.status, JSON.stringify(paid.json)).toBe(200);
}

const reopen = async (bill: Bill) =>
  press("POST", `/api/working-orders/${bill.id}/reopen`, {
    expectedRevision: await revisionOf(bill.id),
  });

async function payAndReopen(bill: Bill) {
  await payAll(bill);
  await reopen(bill);
}

async function payFor(bill: Bill, lineId: string, applied: string) {
  const asked = { partyId: bill.seated!.partyId, tabId: bill.id };
  const pay = { method: "cash", applied, tendered: applied } as const;
  const request = await specPayRequest(spec, asked, [{ lineId, quantity: "1" }], pay);
  await press("POST", `/api/working-orders/${bill.id}/item-payments`, request);
}

async function recall(bill: SeatedBill, lineId: string, menuItemId: string) {
  const { partyId } = bill.seated;
  const { expectedRevision: expectedBillRevision, expectedEdit } = await seen(bill.id);
  await press("POST", `/api/parties/${partyId}/bills/${bill.id}/recall`, {
    submissionId: crypto.randomUUID(),
    lineIds: [lineId],
    expectedBillRevision,
    expectedPartyRevision: await partyRevisionOf(spec.venue, partyId),
    expectedEdit,
    line: { menuItemId, variantId: null, options: [], extras: [], note: null },
  });
}

const changeGuestNumber = async ({ seated }: Bill) =>
  press("PUT", `/api/parties/${seated!.partyId}/guests`, {
    expectedPartyRevision: await partyRevisionOf(spec.venue, seated!.partyId),
    guestCount: 3,
  });

const guestOrdersDrink = ({ seated }: Bill) =>
  inTx(spec.venue, (tx) =>
    placeGuestGroups(tx, spec.venue.cfg, seated!.partyId, seated!.tabId, crypto.randomUUID(), [
      { release: "fire", lines: [{ menuItemId: tonic, quantity: "1" }] },
    ]),
  );

/** What every change of a bill sends of the bill it was made from. */
const seen = async (billId: string) => ({
  expectedRevision: await revisionOf(billId),
  expectedEdit: await inTx(spec.venue, (tx) => readBillEditState(tx, billId)),
});

async function press(method: string, path: string, body?: unknown) {
  const answer = await send(app, cookie, method, path, body);
  expect(answer.status, JSON.stringify(answer.json)).toBe(200);
  return answer.json;
}

/** Changes a sent line as the till's own edit of it does. */
async function edit(bill: Pick<Bill, "id">, lineId: string, patch: object) {
  const { lineNo } = await rowOf(bill.id, lineId);
  const { expectedRevision: revision, expectedEdit } = await seen(bill.id);
  const body = { revision, expectedEdit, portionLineNos: [], ...patch };
  await press("PUT", `/api/working-orders/${bill.id}/lines/${lineNo}`, body);
}

/** Puts back the last thing taken off the reopened bill, or the one before it; the total then. */
async function putBack(bill: Bill, at = -1) {
  const { shown } = (await inTx(spec.venue, (tx) => readTakeOffs(tx, bill.id))).at(at)!;
  expect(shown.canPutBack).toBe(true);
  await press("POST", `/api/working-orders/${bill.id}/take-offs/${shown.recordId}/put-back`, {
    submissionId: crypto.randomUUID(),
    ...(await seen(bill.id)),
  });
  return total(bill.id);
}

async function removeDiscount(bill: Bill, menu: { menuId: string }) {
  const held = await inTx(spec.venue, (tx) => readPendingDiscounts(tx, [bill.id]));
  const { id } = held.find(({ setMenuId }) => setMenuId === menu.menuId)!;
  await press("DELETE", `/api/working-orders/${bill.id}/discounts/${id}`, {
    submissionId: crypto.randomUUID(),
    ...(await seen(bill.id)),
  });
}

function ordersOf<T>(items: readonly T[]): T[][] {
  if (items.length < 2) return [[...items]];
  return items.flatMap((item) =>
    ordersOf(items.filter((other) => other !== item)).map((rest) => [item, ...rest]),
  );
}

/** The dishes sent at a table of their own, and the set menus they were sorted into. */
async function sendToTable(ordered: readonly SpecDish[]) {
  const seated = await seatWithNoAllergies(spec.venue, await spec.venue.table(crypto.randomUUID()));
  const lines = ordered.map((name) => ({
    menuItemId: onFullMenu[name],
    menuVersionId: spec.daily.versionId,
    quantity: "1",
  }));
  const draft = await saveSetMenuDraft(spec.venue, seated, ...lines);
  await sendSpecDraft(spec, seated.partyId, draft.id, "fire");
  const rows = await specRows(spec, seated.tabId);
  return {
    bill: { id: seated.tabId, seated },
    dishes: rows.filter(({ setMenuRole }) => setMenuRole !== "set_menu"),
    menus: rows.filter(({ setMenuRole }) => setMenuRole === "set_menu"),
  };
}
/** `pair` is the dish made one row of two, of which one is cancelled; `money` is off each set menu
 * in turn. */
interface RowOfTwoCase {
  ordered: SpecDish[];
  pair: number;
  money: Partial<NewPendingDiscount>[];
  cancelled: number[];
  end: string;
}

type SeatedBill = Required<Pick<Bill, "id" | "seated">>;

/** Orders half a kilo of wine, held, then moves 0.2 of it to another held course: that part's id. */
async function holdPartOfWine({ id, seated }: SeatedBill) {
  const { venue } = spec;
  const line = { menuItemId: wine, menuVersionId: spec.daily.versionId, quantity: "0.5" };
  const draft = await saveSetMenuDraft(venue, seated, line);
  await sendSpecDraft(spec, seated.partyId, draft.id);
  const whole = (await specRows(spec, id)).find(({ name }) => name === "Wine")!;
  const command = await commandFor(venue, seated.partyId);
  await inTx(venue, async (tx) =>
    moveLinesToGroup(
      tx,
      venue.cfg,
      seated.partyId,
      [{ lineId: whole.id, quantity: "0.2" }],
      "new",
      {
        ...command,
        submissionId: crypto.randomUUID(),
        expectedEdits: [await readBillEditState(tx, id)],
      },
    ),
  );
  const part = (await specRows(spec, id)).find(({ splitFrom }) => splitFrom === whole.id)!;
  expect(part).toMatchObject({ quantity: 200, cohortId: null });
  return part.id;
}

const WHERE = ["table", "counter"] as const;
const ORDERS = [
  { dishes: ["dailySoup", "sirloin"], after: "14.00" },
  { dishes: ["sirloin", "dailySoup"], after: "13.00" },
  { dishes: ["specialSoup", "sirloin"], after: "28.00" },
  { dishes: ["sirloin", "specialSoup"], after: "13.00" },
] as const;

describe.each(WHERE)("× on one sent dish after another, at a %s", (where) => {
  it.each(ORDERS)("ends at the same total for $dishes", async ({ dishes, after }) => {
    const bill = await sentBill(where);
    expect(await total(bill.id)).toBe("14.00");
    const start = await linesTotal(bill.id);

    expect(await cancel(bill, bill[dishes[0]])).toBe(after);
    const middle = await linesTotal(bill.id);
    expect(await cancel(bill, bill[dishes[1]])).toBe("7.00");

    expect(await recorded(bill.id)).toEqual([start - middle, middle - (await linesTotal(bill.id))]);
    expect(start).toBeGreaterThanOrEqual(middle);
    expect(middle).toBeGreaterThanOrEqual(await linesTotal(bill.id));
  });

  it.each(ORDERS)("shows before each × what it then takes, for $dishes", async ({ dishes }) => {
    const bill = await sentBill(where);
    for (const dish of dishes) {
      const shown = await shownBefore(bill, bill[dish]);
      expect(shown.billTotal.after).toBe(await cancel(bill, bill[dish]));
      expect(Math.round(Number(shown.reduction) * 100)).toBe((await recorded(bill.id)).at(-1));
    }
  });
});

/** The bill with a second Sea bass, for another guest, and money off the Special alone. */
async function withOtherGuest(where: Where = "table") {
  const bill = await sentBill(where, { daily: 0 });
  await sendSpecDishes(spec, bill.seated!, [{ dish: "Sea bass", from: spec.special }], "fire");
  expect(await total(bill.id)).toBe("45.00");
  return bill;
}
const discountsOf = (billId: string) =>
  inTx(spec.venue, async (tx) =>
    (await readPendingDiscounts(tx, [billId])).map(({ setMenuLineId }) => setMenuLineId),
  );

describe("a set menu whose dishes are all cancelled", () => {
  it.each([
    [["specialSoup", "bass", "sirloin"]],
    [["sirloin", "specialSoup", "bass"]],
    [["bass", "sirloin", "specialSoup"]],
  ] as const)("leaves its discount on no other guest's menu, for %s", async (dishes) => {
    const bill = await withOtherGuest();
    for (const dish of dishes) await cancel(bill, bill[dish]);
    expect(await total(bill.id)).toBe("22.00");
    expect(await discountsOf(bill.id)).toEqual([null]);
  });

  it.each([
    [[["specialSoup", "bass"], ["sirloin"]]],
    [[["bass", "sirloin"], ["specialSoup"]]],
    [[["bass"], ["sirloin", "specialSoup"]]],
    [[["sirloin"], ["specialSoup", "bass"]]],
    [[["specialSoup", "bass", "sirloin"]]],
  ] as [Dish[][]][])("ends the same with several dishes in one press, for %j", async (presses) => {
    const bill = await withOtherGuest();
    const start = await linesTotal(bill.id);
    for (const dishes of presses)
      await (dishes.length === 1
        ? cancel(bill, bill[dishes[0]!])
        : cancelTogether(
            bill,
            dishes.map((dish) => bill[dish]),
          ));
    expect(await total(bill.id)).toBe("22.00");
    expect(await discountsOf(bill.id)).toEqual([null]);
    const reductions = await recorded(bill.id);
    expect(Math.min(...reductions)).toBeGreaterThanOrEqual(0);
    expect(reductions.reduce((sum, cents) => sum + cents, 0)).toBe(
      start - (await linesTotal(bill.id)),
    );
  });
});

it("records a dish of one press at its price in the menu the dishes before it leave", async () => {
  const bill = await sentBill("table");
  await cancelTogether(bill, [bill.dailySoup, bill.bass]);
  const records = await spec.venue.db
    .select({ lineId: adjustments.lineId, nominalValue: adjustments.nominalValue })
    .from(adjustments)
    .where(eq(adjustments.workingOrderId, bill.id));
  expect(records).toContainEqual({ lineId: bill.bass, nominalValue: 0 });
});

describe("what comes between two ×", () => {
  it.each(ORDERS.slice(0, 2))("ends the same with part of a line cancelled, $dishes", async (o) => {
    const bill = await sentBill("table");
    await makeSpecRowOfTwo(spec, bill.tonic, 400);
    await cancel(bill, bill[o.dishes[0]]);
    await cancel(bill, bill.tonic, "1");
    expect(await cancel(bill, bill[o.dishes[1]])).toBe("7.00");
    expect(await rowOf(bill.id, bill.tonic)).toMatchObject({ quantity: 1000, lineTotal: 200 });
  });

  it.each([
    [
      "one of two Soups in no set menu, which then joins one",
      {
        ordered: ["Soup", "Soup", "Soup", "Sirloin", "Hake"],
        pair: 2,
        money: [{ action: "discount_percent", percentBp: 1000, amount: null }],
        cancelled: [1, 2, 4],
        end: "23.10",
      },
    ],
    [
      "dishes of two equal set menus with different money off",
      {
        ordered: ["Soup", "Soup", "Sea bass", "Sea bass", "Sea bass"],
        pair: 4,
        money: [{ amount: 500 }, { amount: 1500 }],
        cancelled: [2, 3, 4],
        end: "21.00",
      },
    ],
  ] as [string, RowOfTwoCase][])("ends the same in all six orders for %s", async (_, c) => {
    const ends: Record<string, string> = {};
    for (const order of ordersOf(c.cancelled)) {
      const { bill, dishes, menus } = await sendToTable(c.ordered);
      const pair = dishes[c.pair]!;
      expect(pair.setMenuRole).toBeNull();
      await makeSpecRowOfTwo(spec, pair.id, 2 * pair.unitPriceGross);
      for (const [index, money] of c.money.entries()) {
        const { id, setMenuId } = menus[index]!;
        await give(bill.id, { ...off(setMenuId!, id, 0), ...money });
      }
      for (const index of order)
        await cancel(bill, dishes[index]!.id, index === c.pair ? "1" : undefined);
      ends[order.join()] = await total(bill.id);
    }
    expect(ends).toEqual(Object.fromEntries(Object.keys(ends).map((order) => [order, c.end])));
    expect(Object.keys(ends)).toHaveLength(6);
  });

  it("ends the same once part of a measured drink, moved to another course, is recalled", async () => {
    const ends = [];
    for (const order of ordersOf([1, 4])) {
      const { bill, dishes, menus } = await sendToTable([
        "Soup",
        "Soup",
        "Sea bass",
        "Sea bass",
        "Hake",
      ]);
      expect(menus).toHaveLength(2);
      for (const [index, amount] of [2000, 900].entries())
        await give(bill.id, off(menus[index]!.setMenuId!, menus[index]!.id, amount));
      const part = await holdPartOfWine(bill);
      await cancel(bill, dishes[order[0]!]!.id);
      await recall(bill, part, wine);
      ends.push(await cancel(bill, dishes[order[1]!]!.id));
      expect((await cancelEvents(bill.id)).map(({ detail }) => detail.recalled)).toEqual([
        undefined,
        true,
        undefined,
      ]);
    }
    expect(ends).toEqual(["33.00", "33.00"]);
  });

  it("puts back a set menu whose line number a drink ordered since has taken", async () => {
    const bill = await sentBill("table");
    const { lineNo } = await rowOf(bill.id, bill.special);
    await cancel(bill, bill.specialSoup);
    expect((await rowOf(bill.id, await orderDrink(bill))).lineNo).toBe(lineNo);
    expect(await cancel(bill, bill.sirloin)).toBe("9.00");
    expect((await runsOf(bill.id)).map(startsAfresh)).toEqual([true, false]);
  });

  it.each([
    ["a menu dish is ordered", (bill: Bill) => orderHake(bill)],
    [
      "a second portion of a menu dish is ordered",
      (bill: Bill) => edit(bill, bill.bass, { quantity: "2" }),
    ],
    ["a menu dish is paid for", (bill: Bill) => payFor(bill, bill.sirloin, "19.00")],
    [
      "a menu dish is given money off",
      (bill: Bill) => give(bill.id, { workingOrderId: null, lineId: bill.bass }),
    ],
    [
      "another set menu is given money off",
      (bill: Bill) => give(bill.id, off(spec.daily.menuId, bill.daily, 1200)),
    ],
    [
      "the bill records another set menu",
      (bill: Bill) =>
        spec.venue.db.insert(billSetMenuCopies).values({
          workingOrderId: bill.id,
          setMenuId: spec.daily.menuId,
          menuVersionId: earlierVersion,
        }),
    ],
    ["the bill is paid and reopened", payAndReopen],
  ] as [string, (bill: Bill) => Promise<unknown>][])("starts afresh once %s", async (_, change) => {
    const bill = await sentBill("table", { daily: 0 });
    await cancel(bill, bill.tonic);
    await change(bill);
    await cancel(bill, bill.specialSoup);
    expect((await runsOf(bill.id)).map(startsAfresh)).toEqual([true, true]);
  });

  it("starts afresh when the venue's invoice languages have changed", async () => {
    const bill = await sentBill("table");
    await cancel(bill, bill.specialSoup);
    const invoiceLocales = await inTx(spec.venue, readVenueInvoiceLocales);
    await inTx(spec.venue, (tx) =>
      saveVenueFields(tx, { invoiceLocales: ["es-ES", "en-GB"] }, null),
    );
    try {
      await cancel(bill, bill.sirloin);
    } finally {
      await inTx(spec.venue, (tx) => saveVenueFields(tx, { invoiceLocales }, null));
    }
    expect((await runsOf(bill.id)).map(startsAfresh)).toEqual([true, true]);
  });
});

describe("a change to no dish of a set menu between two ×", () => {
  const tenPercentOffDrink = async (bill: Bill) =>
    press("POST", `/api/working-orders/${bill.id}/adjustments`, {
      submissionId: crypto.randomUUID(),
      ...(await seen(bill.id)),
      lineId: bill.tonic,
      reasonId: house,
      action: "discount_percent",
      percentBp: 1000,
      note: null,
    });
  const addNote = (bill: Bill) => edit(bill, bill.bass, { note: "No salt" });
  it.each([
    ["a note", addNote, 0],
    ["another number of guests", changeGuestNumber, 0],
    ["a drink", orderDrink, 200],
    ["10% off a drink", tenPercentOffDrink, -20],
    ["a second portion of a drink", (bill: Bill) => edit(bill, bill.tonic, { quantity: "2" }), 200],
    ["a drink ordered by the guest", guestOrdersDrink, 200],
    ["a drink recalled", (bill: Bill) => recall(bill as SeatedBill, bill.tonic, tonic), -200],
    ["a drink paid for", (bill: Bill) => payFor(bill, bill.tonic, "2.00"), -200],
    [
      "a drink and a note",
      async (bill: Bill) => {
        await orderDrink(bill);
        await addNote(bill);
      },
      200,
    ],
    [
      "two drinks, one of them cancelled",
      async (bill: Bill) => {
        await orderDrink(bill);
        await cancel(bill, await orderDrink(bill));
      },
      200,
    ],
  ] as [string, (bill: Bill) => Promise<unknown>, number][])(
    "moves the total by its own price, and the order still changes nothing: %s",
    async (_, change, price) => {
      for (const { dishes, after } of ORDERS) {
        const bill = await sentBill("table");
        await cancel(bill, bill[dishes[0]]);
        await change(bill);
        expect(await total(bill.id), dishes.join()).toBe((Number(after) + price / 100).toFixed(2));
        expect(await cancel(bill, bill[dishes[1]]), dishes.join()).toBe(
          (7 + price / 100).toFixed(2),
        );
      }
    },
  );

  it("moves the total by an extra's own price, added to a dish in a set menu", async () => {
    for (const { dishes, after } of ORDERS) {
      const bill = await sentBill("table");
      await cancel(bill, bill[dishes[0]]);
      const soup = (["dailySoup", "specialSoup"] as const).find(
        (dish) => dish !== dishes[0] && dish !== dishes[1],
      )!;
      await edit(bill, bill[soup], { extras: [spec.bread] });
      expect(await total(bill.id), dishes.join()).toBe((Number(after) + 1.5).toFixed(2));
      expect(await cancel(bill, bill[dishes[1]]), dishes.join()).toBe("8.50");
    }
  });

  it("ends the same with cash taken between", async () => {
    const bill = await sentBill("table");
    await cancel(bill, bill.dailySoup);
    await payCash(bill, "2.00");
    expect(await total(bill.id)).toBe("14.00");
    expect(await cancel(bill, bill.sirloin)).toBe("7.00");
  });

  it("shows for a drafted drink what sending it then charges", async () => {
    const bill = await sentBill("table");
    await cancel(bill, bill.dailySoup);
    const { id } = await saveDrink(bill);
    const { partyId } = bill.seated!;
    const shown = await press("GET", `/api/parties/${partyId}/bills/${bill.id}/draft-preview`);
    expect(shown.total).toBe("16.00");
    await sendSpecDraft(spec, partyId, id, "fire");
    expect(await total(bill.id)).toBe("16.00");
  });

  it("carries on once one of two set menus' discounts is taken off", async () => {
    for (const { dishes } of ORDERS) {
      const bill = await sentBill("table");
      await cancel(bill, bill[dishes[0]]);
      await removeDiscount(bill, spec.daily);
      expect(await cancel(bill, bill[dishes[1]]), dishes.join()).toBe("7.00");
    }
  });
});

describe("a change after which the bill is sorted as before", () => {
  it("sorts a dish of a set menu ordered between two ×", async () => {
    const totals = [];
    for (const { dishes } of ORDERS) {
      const bill = await sentBill("table");
      await cancel(bill, bill[dishes[0]]);
      await orderHake(bill);
      totals.push(await cancel(bill, bill[dishes[1]]));
    }
    expect(totals).toEqual(["23.00", "21.00", "23.00", "35.00"]);
  });

  it("asks what the dishes cost with no discount once the last on a set menu is taken off", async () => {
    const bill = await sentBill("table", { daily: 0 });
    await cancel(bill, bill.dailySoup);
    await removeDiscount(bill, spec.special);
    expect(await total(bill.id)).toBe("40.00");
    expect(await cancel(bill, bill.sirloin)).toBe("22.00");
    expect((await runsOf(bill.id)).map((run) => run === undefined)).toEqual([false, true]);
  });

  it("ends the run with the last discount on a set menu, though sorting changed nothing", async () => {
    const bill = await sentBill("table", { daily: 0 });
    await cancel(bill, bill.tonic);
    await removeDiscount(bill, spec.special);
    await cancel(bill, bill.dailySoup);
    expect((await runsOf(bill.id)).map((run) => run === undefined)).toEqual([false, true]);
  });
});

describe("what the box keeps of a ×", () => {
  const giveShare = (bill: Bill) =>
    give(bill.id, {
      workingOrderId: null,
      lineId: bill.tonic,
      origin: "bill_share",
      action: "discount_amount",
      percentBp: null,
      amount: 100,
      sharedFromBillName: "Table 9",
    });
  it("keeps the set menus once, with no note and no person", async () => {
    const bill = await sentBill("counter");
    await cancel(bill, bill.dailySoup);
    await cancel(bill, bill.sirloin);
    const events = await cancelEvents(bill.id);
    const [first, second] = await runsOf(bill.id);
    expect(first!.before!.discounts).toHaveLength(2);
    expect(first!.before!.menus.map(({ id }) => id)).toEqual([bill.daily, bill.special]);
    expect(second).toEqual({ from: events[0]!.id, after: expect.stringMatching(/^[0-9a-f]{64}$/) });
    const kept = JSON.stringify(events.map(({ detail }) => detail));
    expect(kept).not.toContain(NOTE);
    expect(kept).not.toContain(spec.venue.operator.personId);
  });

  it("keeps the set menus once for a press of several dishes, on its last", async () => {
    const bill = await sentBill("table");
    await cancelTogether(bill, [bill.dailySoup, bill.sirloin]);
    await cancel(bill, bill.tonic);
    const [first, last, next] = await runsOf(bill.id);
    expect(first).toBeUndefined();
    expect(last!.before!.menus.map(({ id }) => id)).toEqual([bill.daily, bill.special]);
    expect(next!.from).toBe((await cancelEvents(bill.id))[1]!.id);
  });

  it("keeps nothing on a bill with no money off a set menu, and sorts it as any change does", async () => {
    const bill = await sentBill("table", { daily: 0, special: 0 });
    expect(await total(bill.id)).toBe("41.00");
    expect(await cancel(bill, bill.dailySoup)).toBe("40.00");
    expect(await cancel(bill, bill.sirloin)).toBe("22.00");
    expect(await runsOf(bill.id)).toEqual([undefined, undefined]);
    expect(await recorded(bill.id)).toEqual([100, 1800]);
    const rows = await specRows(spec, bill.id);
    const setMenuLineId = rows.at(-1)!.id;
    expect(rows).toMatchObject([
      { id: bill.specialSoup, lineNo: 3, lineTotal: 0, setMenuLineId },
      { id: bill.bass, lineNo: 4, lineTotal: 0, setMenuLineId },
      { id: bill.tonic, lineNo: 5, lineTotal: 200, setMenuLineId: null },
      { setMenuId: spec.special.menuId, lineNo: 7, lineTotal: 2000, setMenuRole: "set_menu" },
    ]);
  });

  it("starts no run on a bill holding a share of another bill's discount", async () => {
    const bill = await sentBill("table");
    await giveShare(bill);
    expect(await cancel(bill, bill.dailySoup)).toBe("27.00");
    expect(await cancel(bill, bill.sirloin)).toBe("21.00");
    expect(await runsOf(bill.id)).toEqual([undefined, undefined]);
  });

  it("ends the run once the bill takes a share of another bill's discount", async () => {
    const bill = await sentBill("table");
    await cancel(bill, bill.dailySoup);
    await giveShare(bill);
    await cancel(bill, bill.sirloin);
    expect((await runsOf(bill.id)).map((run) => run === undefined)).toEqual([false, true]);
  });
});

describe("× on a paid bill reopened", () => {
  it.each(ORDERS)("ends at the same total for $dishes", async ({ dishes }) => {
    const bill = await sentBill("table");
    await payAndReopen(bill);
    for (const dish of dishes) {
      const shown = await shownBefore(bill, bill[dish]);
      expect(await cancel(bill, bill[dish])).toBe(shown.billTotal.after);
      expect((await recorded(bill.id)).at(-1)).toBe(Math.round(Number(shown.reduction) * 100));
    }
    expect(await total(bill.id)).toBe("7.00");
  });

  it("moves the total by nothing for a note saved after the reopening", async () => {
    const bill = await sentBill("table");
    expect(await cancel(bill, bill.dailySoup)).toBe("14.00");
    await payAndReopen(bill);
    await edit(bill, bill.bass, { note: "No salt" });
    expect(await total(bill.id)).toBe("14.00");
    expect(await cancel(bill, bill.sirloin)).toBe("7.00");
  });

  /** The Sirloin and Tonic have no kitchen tickets, so they can be put back. */
  async function reopenedWithoutSoup() {
    const bill = await sentBill("table");
    expect(await cancel(bill, bill.dailySoup)).toBe("14.00");
    await payAndReopen(bill);
    unservedWithoutStation(spec.venue, bill.id);
    return { ...bill, noStation: true };
  }
  const setMenusOf = async (billId: string) =>
    (await specRows(spec, billId))
      .filter(({ setMenuRole }) => setMenuRole !== null)
      .map(({ id, setMenuLineId, lineTotal }) => ({ id, setMenuLineId, lineTotal }));

  it("ends at the total before a dish was taken off once it is put back", async () => {
    const bill = await reopenedWithoutSoup();
    expect(await cancel(bill, bill.sirloin)).toBe("7.00");
    expect(await putBack(bill)).toBe("14.00");
    await edit(bill, bill.bass, { note: "No salt" });
    expect(await total(bill.id)).toBe("14.00");
  });

  it("takes off as much for the next dish as if the one put back had stayed", async () => {
    const stayed = await reopenedWithoutSoup();
    const expected = await cancel(stayed, stayed.bass);
    const bill = await reopenedWithoutSoup();
    await cancel(bill, bill.sirloin);
    await putBack(bill);
    expect(await cancel(bill, bill.bass)).toBe(expected);
  });

  it("leaves the set menus as they were with another dish still off", async () => {
    const bill = await reopenedWithoutSoup();
    const before = await setMenusOf(bill.id);
    await cancel(bill, bill.sirloin);
    await cancel(bill, bill.tonic);
    const back = await putBack(bill, -2);
    expect(await setMenusOf(bill.id)).toEqual(before);
    await edit(bill, bill.bass, { note: "No salt" });
    expect(await setMenusOf(bill.id)).toEqual(before);
    expect(await total(bill.id)).toBe(back);
  });
});

describe("dishes not served", () => {
  it.each(ORDERS)("go as a × takes them, for $dishes", async ({ dishes: [first, last] }) => {
    const bill = await sentBill("table");
    await cancel(bill, bill[first]);
    const { venue } = spec;
    const { partyId } = bill.seated!;
    const served = DISHES.filter((dish) => dish !== first && dish !== last).map((d) => bill[d]);
    const command = await commandFor(venue, partyId);
    const start = await linesTotal(bill.id);
    const taken = await inTx(venue, async (tx) => {
      await markServed(
        tx,
        venue.cfg,
        partyId,
        [...served, bill.tonic].map((lineId) => ({ lineId, quantity: "1" })),
        { ...command, submissionId: crypto.randomUUID() },
      );
      return takeUnservedDishesOff(
        tx,
        venue.cfg,
        bill.id,
        await unservedDishes(tx, bill.id),
        venue.operator.personId,
        { rows: await readRows(tx, bill.id), work: new Map() },
      );
    });
    expect(taken.map(({ lineId }) => lineId)).toEqual([bill[last]]);
    expect(await total(bill.id)).toBe("7.00");
    expect(decimalToCents(taken[0]!.amount)).toBe(start - (await linesTotal(bill.id)));
  });
});

describe("× below the money already paid", () => {
  const moneyOn = (bill: Bill) => press("GET", `/api/working-orders/${bill.id}/payments`);

  it("leaves cash taken at the bill as overpaid, whichever × goes first", async () => {
    for (const { dishes } of ORDERS) {
      const bill = await sentBill("table", { daily: 0, special: 0 });
      await payCash(bill, "20.00");
      await give(bill.id, off(spec.daily.menuId, bill.daily, 1200));
      await give(bill.id, off(spec.special.menuId, bill.special, 1500));
      for (const dish of dishes) await cancel(bill, bill[dish]);
      expect(await moneyOn(bill), dishes.join()).toMatchObject({
        total: "7.00",
        overpaid: "13.00",
        refundDestinations: {
          overpaid: expect.arrayContaining([
            expect.objectContaining({ method: "cash", available: true, maximum: "13.00" }),
          ]),
        },
      });
    }
  });

  /** The sent bill with a booking's payment of 10.00 on it: the payment's own receipt. */
  async function payFromBooking(bill: Bill) {
    const { venue } = spec;
    const [tableId] = await activeTablesOf(venue, bill.seated!.partyId);
    const day = venueToday();
    const bookingId = await inTx(venue, async (tx) =>
      seedBooking(tx, {
        ...(await bookingSlot(tx, day, "21:00")),
        partySize: 4,
        contactName: "Guest",
        tableId: tableId!,
        createdBy: ownerId,
      }),
    );
    const advanceSaleId = await issueBookingPayment(
      { venue: { ...venue, adminId: ownerId } },
      { bookingId, tableId: tableId!, day },
      { invoice: "ticket", amount: "10.00" },
    );
    await press("POST", `/api/working-orders/${bill.id}/booking-payments`, {
      submissionId: crypto.randomUUID(),
      advanceSaleId,
    });
    return advanceSaleId;
  }

  it.each(ORDERS)("leaves a booking's payment as overpaid, for $dishes", async (o) => {
    const bill = await sentBill("table");
    await payFromBooking(bill);
    expect(await cancel(bill, bill[o.dishes[0]])).toBe(o.after);
    expect(await cancel(bill, bill[o.dishes[1]])).toBe("7.00");

    const money = await moneyOn(bill);
    const [{ id: paymentId }] = money.payments as [{ id: string }];
    expect(money).toMatchObject({
      status: "open",
      total: "7.00",
      overpaid: "3.00",
      refundDestinations: {
        overpaid: expect.arrayContaining([
          expect.objectContaining({ method: "cash", paymentId, available: true, maximum: "3.00" }),
        ]),
      },
    });
    await press("POST", `/api/working-orders/${bill.id}/payments/${paymentId}/refunds`, {
      submissionId: crypto.randomUUID(),
      appliedAmount: "3.00",
      tipAmount: "0.00",
      reason: "Extra",
      overpaid: true,
      drawer: "none",
    });
    expect(await moneyOn(bill)).toMatchObject({
      status: "open",
      total: "7.00",
      overpaid: "0.00",
      outstanding: "0.00",
    });
  });

  it("is refused while the booking's receipt is being corrected, changing nothing", async () => {
    const { venue } = spec;
    const bill = await sentBill("table");
    const saleId = await payFromBooking(bill);
    await openedCorrection(
      venue,
      saleId,
      {
        submissionId: crypto.randomUUID(),
        gross: "10.00",
        reasonId: house,
        note: "Paid too much",
        expectedSplit: [{ rate: "10.00", base: "9.09", tax: "0.91" }],
        override: { personId: ownerId, pin: "1234" },
      },
      cookie,
    );
    expect(await cancel(bill, bill.sirloin)).toBe("13.00");

    const standing = async () => ({
      rows: await specRows(spec, bill.id),
      discounts: await inTx(venue, (tx) => readPendingDiscounts(tx, [bill.id])),
      events: await cancelEvents(bill.id),
      recorded: await recorded(bill.id),
      revision: await revisionOf(bill.id),
    });
    const before = await standing();
    expect(await askCancel(bill, bill.dailySoup)).toMatchObject({
      status: 409,
      json: { code: "bill.below_advances", params: { advances: "10.00", excess: "3.00" } },
    });
    expect(await standing()).toEqual(before);
  });
});

it("takes only their own price off a reopened bill for two drinks cancelled one after the other", async () => {
  const bill = await sentBill("table");
  const second = await orderDrink(bill);
  await payAndReopen(bill);
  expect(await total(bill.id)).toBe("16.00");
  expect(await cancel(bill, bill.tonic)).toBe("14.00");
  expect(await cancel(bill, second)).toBe("12.00");
  expect((await recorded(bill.id)).slice(-2)).toEqual([200, 200]);
});

it("keeps the served drink when reopening splits a discounted row", async () => {
  const bill = await sentBill("table");
  const drinks = [bill.tonic, await orderDrink(bill)];
  for (const lineId of drinks) await give(bill.id, { workingOrderId: null, lineId });
  await payAll(bill);
  const { venue } = spec;
  const { lineNo } = await rowOf(bill.id, bill.tonic);
  await inTx(venue, (tx) => serveLine(tx, venue.cfg, bill.id, lineNo));
  const { path, body } = await cancelItemsRequest(venue.db, bill.id, [bill.dailySoup, drinks], {
    preparationStarted: true,
    reasonId,
  });
  await press("POST", path, body);
  expect((await rowOf(bill.id, bill.tonic)).lineTotal).toBe(200);
  expect((await rowOf(bill.id, drinks[1]!)).lineTotal).toBe(0);
  const held = await inTx(venue, (tx) => readPendingDiscounts(tx, [bill.id]));
  expect(held).toContainEqual(expect.objectContaining({ lineId: bill.tonic, percentBp: 1000 }));
});

it("records each drink's own price when the discounts of a paid bill break up their row", async () => {
  const bill = await sentBill("table");
  const drinks = [bill.tonic, await orderDrink(bill)];
  for (const lineId of drinks) await give(bill.id, { workingOrderId: null, lineId });
  const { venue } = spec;
  const paid = await cashPayment({ ...venue, app }, cookie, bill.id, await total(bill.id));
  expect(paid.status, JSON.stringify(paid.json)).toBe(200);
  const { path, body } = await cancelItemsRequest(venue.db, bill.id, [bill.dailySoup, drinks], {
    preparationStarted: true,
    reasonId,
  });
  await press("POST", path, body);
  expect((await recorded(bill.id)).slice(-2)).toEqual([200, 200]);
  expect(await cancel(bill, bill.sirloin)).toBe("5.00");
});

/** Numbers from 0 up to, not including, `below`: the same ones for the same seed. */
function randomFrom(seed: number) {
  let state = Math.imul(seed + 1, 0x9e3779b1) >>> 0;
  return (below: number) => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return Math.floor((state / 2 ** 32) * below);
  };
}

const giveOff = async (
  bill: SeatedBill,
  menus: Awaited<ReturnType<typeof sendToTable>>["menus"],
  amounts: number[],
) => {
  for (const [index, { id, setMenuId, lineTotal }] of menus.entries())
    if (amounts[index]! > 0)
      await give(bill.id, off(setMenuId!, id, Math.min(amounts[index]!, lineTotal)));
};

describe("a random bill", () => {
  it.each(Array.from({ length: 20 }, (_, seed) => seed))(
    "ends at one total for every order of its ×, and for one press: seed %i",
    async (seed) => {
      const random = randomFrom(seed);
      const names = Object.keys(onFullMenu) as SpecDish[];
      const mains = names.filter((name) => name !== "Soup");
      const ordered: SpecDish[] = ["Soup", "Soup", mains[random(3)]!, mains[random(3)]!];
      for (let more = random(3); more > 0; more--) ordered.push(names[random(4)]!);
      const amounts = ordered.map(() => (random(3) === 0 ? 0 : 100 * (1 + random(20))));
      const left = ordered.map((_, index) => index);
      const picked = Array.from(
        { length: 2 + random(2) },
        () => left.splice(random(left.length), 1)[0]!,
      );

      const totals: string[] = [];
      for (const order of [...ordersOf(picked), null]) {
        const { bill, dishes, menus } = await sendToTable(ordered);
        await giveOff(bill, menus, amounts);
        const start = await linesTotal(bill.id);
        if (order === null)
          await cancelTogether(
            bill,
            picked.map((index) => dishes[index]!.id),
          );
        else for (const index of order) await cancel(bill, dishes[index]!.id);
        totals.push(await total(bill.id));

        const reductions = await recorded(bill.id);
        expect(Math.min(...reductions)).toBeGreaterThanOrEqual(0);
        expect(reductions.reduce((sum, cents) => sum + cents, 0)).toBe(
          start - (await linesTotal(bill.id)),
        );
      }
      expect(totals).toEqual(totals.map(() => totals[0]));
    },
  );

  it.each([2, 7, 13, 18, 19])(
    "ends at one total with bread added to one of several Soups after the first ×: seed %i",
    async (seed) => {
      const random = randomFrom(seed);
      const mains = (Object.keys(onFullMenu) as SpecDish[]).filter((name) => name !== "Soup");
      const ordered: SpecDish[] = ["Soup", "Soup", "Soup"];
      for (let more = 2 + random(2); more > 0; more--) ordered.push(mains[random(3)]!);
      const amounts = ordered.map(() => 100 * (1 + random(20)));
      const left = ordered.map((_, index) => index);
      const [breaded] = left.splice(random(3), 1);
      const picked = Array.from({ length: 2 }, () => left.splice(random(left.length), 1)[0]!);

      const totals: string[] = [];
      for (const order of [...ordersOf(picked), null]) {
        const { bill, dishes, menus } = await sendToTable(ordered);
        await giveOff(bill, menus, amounts);
        const soup = dishes[breaded!]!;
        const addBread = async () => {
          await edit(bill, soup.id, { extras: [spec.bread] });
          expect((await rowOf(bill.id, soup.id)).lineNo).toBeGreaterThan(soup.lineNo);
        };
        const [first, second] = (order ?? picked).map((index) => dishes[index]!.id);
        if (order !== null) await cancel(bill, first!);
        await addBread();
        totals.push(
          order === null
            ? await cancelTogether(bill, [first!, second!])
            : await cancel(bill, second!),
        );
      }
      expect(totals).toEqual(totals.map(() => totals[0]));
    },
  );
});

/** The bill of {@link sentBill} to take away, with a Coffee in its Special: the Coffee is at 21%, all
 * else at 10%. The Special's 12.95 is shared by what its dishes cost alone, 6.00, 19.00 and 0.90, so
 * 0.45 of it is the Coffee's. With a drink at 5.00 instead, these pass even with no run kept. The
 * file's last tests, as they change the Special for them all. */
describe("a bill with two VAT rates", () => {
  let coffee: string;
  beforeAll(async () => {
    const { id } = await inTx(spec.venue, async (tx) => {
      for (const product of await tx.select({ id: products.id }).from(products))
        await setTakeawayVatRate(tx, product.id, "10.00");
      const [course] = await tx
        .insert(kitchenCourses)
        .values({ name: "Drink", displayOrder: 30 })
        .returning({ id: kitchenCourses.id });
      const drink = await createProduct(tx, {
        categoryId: null,
        name: "Coffee",
        pricingUnit: "each",
        unitPrice: "0.90",
        takeawayVatRate: "21.00",
      });
      await tx.update(products).set({ courseId: course!.id }).where(eq(products.id, drink.id));
      await addSetMenuDishes(tx, spec.special.menuId, [
        { productId: drink.id, excludedVariantIds: [] },
      ]);
      return drink;
    });
    coffee = await offerOnFullMenu(spec, id);
  });

  const takenAway = async () => {
    const bill = await sentBill("table", { daily: 950, special: 705, takenAwayWith: coffee });
    expect(await total(bill.id)).toBe("24.45");
    return bill;
  };
  /** Then takes off the Daily's discount, as staff are asked to once the Daily is gone. */
  const cancelBoth = async (bill: Bill, dishes: readonly Dish[]) => {
    for (const dish of dishes) await cancel(bill, bill[dish]);
    expect(await total(bill.id)).toBe("14.95");
    await removeDiscount(bill, spec.daily);
  };
  const filed = (saleId: string) =>
    filedInvoicesOf(spec.venue.db, saleId, new Date()).map(
      ({ kind, total, breakdown, errors }) => ({
        kind,
        total,
        breakdown: [...breakdown].sort(),
        errors,
      }),
    );
  const ticketOf = async (bill: Bill) => {
    const [sale] = await spec.venue.db
      .select({ id: sales.id })
      .from(sales)
      .where(eq(sales.workingOrderId, bill.id));
    return filed(sale!.id);
  };
  const LEFT = {
    total: "14.95",
    breakdown: [
      ["10.00", "13.19", "1.31"],
      ["21.00", "0.37", "0.08"],
    ],
    errors: [],
  };

  it.each(ORDERS)("files the same at each rate for $dishes", async ({ dishes }) => {
    const bill = await takenAway();
    await cancelBoth(bill, dishes);
    await payAll(bill);
    expect(await ticketOf(bill)).toEqual([{ kind: "F2", ...LEFT }]);
  });

  it.each(ORDERS)("corrects a printed bill to the same at each rate for $dishes", async (o) => {
    const bill = await takenAway();
    await printSpecBill(spec, bill.seated!.partyId, bill.id);
    expect(await ticketOf(bill)).toEqual([
      {
        kind: "F2",
        total: "24.45",
        breakdown: [
          ["10.00", "21.82", "2.18"],
          ["21.00", "0.37", "0.08"],
        ],
        errors: [],
      },
    ]);
    await reopen(bill);
    await cancelBoth(bill, o.dishes);
    await press("POST", `/api/working-orders/${bill.id}/close-reopened`, {
      how: "print",
      expectedRevision: await revisionOf(bill.id),
    });
    await payAll(bill);
    const [reopening] = reopeningsOf(spec.venue.db, bill.id);
    expect(filed(reopening!.correctiveSaleId!)).toEqual([{ kind: "R5", ...LEFT }]);
  });
});
