import type { Hono } from "hono";
import { and, eq, sql } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import {
  adjustments,
  deletePendingDiscounts,
  readPendingDiscounts,
  type NewPendingDiscount,
} from "@waitron/adjustments";
import {
  billSetMenuCopies,
  orderEvents,
  readVenueInvoiceLocales,
  saveVenueFields,
  workingOrders,
} from "@waitron/db";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { manifestSets, migrationOptionsFor } from "@waitron/migrations";
import { readBillEditState } from "./bill-editing.js";
import { storedOrderTotal } from "./stored-order-lines.js";
import { REASONS } from "./testing/adjustment-venue.js";
import { holdDiscount } from "./testing/bill-discounts.js";
import { observedPaymentBody } from "./testing/bill-payment-fixture.js";
import { cashPayment, send } from "./testing/bill-venue.js";
import {
  CANCEL_REASON,
  cancelItemHttp,
  cancelItemsRequest,
  reasonIdOf,
} from "./testing/cancel-line.js";
import { inTx, seatWithNoAllergies } from "./testing/party-venue.js";
import { saveSetMenuDraft } from "./testing/set-menu-bill-fixture.js";
import {
  addSpecDish,
  addSpecDishesToFullMenu,
  makeSpecRowOfTwo,
  sendSpecDishes,
  sendSpecDraft,
  setupSetMenuSpecVenue,
  specDeps,
  specRows,
  type SpecDish,
  type SpecVenue,
} from "./testing/set-menu-spec-fixture.js";
import { specTillApp } from "./testing/spec-till-app.js";
import { placeOrder } from "./working-order-counter.js";
import { parkOrder } from "./working-order-open.js";

let spec: SpecVenue;
let app: Hono;
let cookie: string;
let onFullMenu: Record<SpecDish, string>;
let tonic: string;
let earlierVersion: string;
let reasonId: string;
let house: string;

useVenueDb({
  resetPerTest: false,
  migrations: migrationOptionsFor(manifestSets(), null),
  timeoutMs: 60_000,
  setup: async (db) => {
    spec = await setupSetMenuSpecVenue(db);
    ({ app, cookie } = await specTillApp(spec));
    earlierVersion = spec.daily.versionId;
    onFullMenu = await addSpecDishesToFullMenu(spec);
    tonic = await addSpecDish(spec, "Tonic", "2.00");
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
 * Tonic: 41.00, less `daily` and `special` cents off each menu. */
async function sentBill(where: Where, { daily = 1200, special = 1500 } = {}): Promise<Bill> {
  const { venue } = spec;
  let seated: Bill["seated"];
  let id: string;
  if (where === "table") {
    seated = await seatWithNoAllergies(venue, await venue.table(crypto.randomUUID()));
    id = seated.tabId;
    const lines = DISHES.map((dish) => {
      const from = dish === "dailySoup" || dish === "sirloin" ? spec.daily : spec.special;
      return { menuItemId: from.items[NAMES[dish]], setMenuId: from.menuId };
    });
    const draft = await saveSetMenuDraft(
      venue,
      seated,
      ...[...lines, { menuItemId: tonic }].map((line) => ({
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

/** Presses × on one dish, or on `quantity` of its line; the bill's total then. */
async function cancel(bill: Bill, lineId: string, quantity?: string) {
  const { lineNo } = await rowOf(bill.id, lineId);
  const answer = await cancelItemHttp(spec.venue.db, app, cookie, bill.id, lineNo, quantity, {
    preparationStarted: true,
    reasonId,
  });
  expect(answer.status, JSON.stringify(answer.json)).toBe(200);
  return total(bill.id);
}

async function cancelTogether(bill: Bill, lineIds: string[]) {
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

async function payAndReopen(bill: Bill) {
  const { venue } = spec;
  const paid = await cashPayment({ ...venue, app }, cookie, bill.id, await total(bill.id));
  expect(paid.status, JSON.stringify(paid.json)).toBe(200);
  const reopened = await send(app, cookie, "POST", `/api/working-orders/${bill.id}/reopen`, {
    expectedRevision: await revisionOf(bill.id),
  });
  expect(reopened.status, JSON.stringify(reopened.json)).toBe(200);
}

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
async function edit(bill: Bill, lineId: string, patch: object) {
  const { lineNo } = await rowOf(bill.id, lineId);
  const { expectedRevision: revision, expectedEdit } = await seen(bill.id);
  const body = { revision, expectedEdit, portionLineNos: [], ...patch };
  await press("PUT", `/api/working-orders/${bill.id}/lines/${lineNo}`, body);
}

async function removeDiscount(bill: Bill, menu: { menuId: string }) {
  const held = await inTx(spec.venue, (tx) => readPendingDiscounts(tx, [bill.id]));
  const { id } = held.find(({ setMenuId }) => setMenuId === menu.menuId)!;
  await press("DELETE", `/api/working-orders/${bill.id}/discounts/${id}`, {
    submissionId: crypto.randomUUID(),
    ...(await seen(bill.id)),
  });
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
  const EITHER_FIRST = [
    ["dailySoup", "sirloin"],
    ["sirloin", "dailySoup"],
    ["specialSoup", "sirloin"],
    ["sirloin", "specialSoup"],
  ] as const;

  it.each(EITHER_FIRST)("ends the same with part of a line cancelled, %s then %s", async (a, b) => {
    const bill = await sentBill("table");
    await makeSpecRowOfTwo(spec, bill.tonic, 400);
    await cancel(bill, bill[a]);
    await cancel(bill, bill.tonic, "1");
    expect(await cancel(bill, bill[b])).toBe("7.00");
    expect(await rowOf(bill.id, bill.tonic)).toMatchObject({ quantity: 1000, lineTotal: 200 });
  });

  it.each(EITHER_FIRST)(
    "ends the same with one of two more Soups cancelled, %s then %s",
    async (a, b) => {
      const bill = await sentBill("table");
      await makeSpecRowOfTwo(spec, bill.tonic, 400);
      await sendSpecDishes(spec, bill.seated!, [{ dish: "Soup", from: spec.daily }], "fire");
      const soup = (await specRows(spec, bill.id)).at(-1)!.id;
      await makeSpecRowOfTwo(spec, soup, 1200);
      await cancel(bill, bill[a]);
      await cancel(bill, soup, "1");
      expect(await cancel(bill, bill[b])).toBe("15.00");
    },
  );

  it.each(EITHER_FIRST)("ends the same with money off the drink, %s then %s", async (a, b) => {
    const bill = await sentBill("table");
    await cancel(bill, bill[a]);
    await give(bill.id, { workingOrderId: null, lineId: bill.tonic });
    expect(await cancel(bill, bill[b])).toBe("6.80");
  });

  it("puts back a set menu whose line number a drink ordered since has taken", async () => {
    const bill = await sentBill("table");
    const { lineNo } = await rowOf(bill.id, bill.special);
    await cancel(bill, bill.specialSoup);
    const draft = await saveSetMenuDraft(spec.venue, bill.seated!, {
      menuItemId: tonic,
      menuVersionId: spec.daily.versionId,
      quantity: "1",
    });
    await sendSpecDraft(spec, bill.seated!.partyId, draft.id, "fire");
    const added = (await specRows(spec, bill.id)).filter(({ name }) => name === "Tonic").at(-1)!;
    expect(added.lineNo).toBe(lineNo);
    expect(await cancel(bill, bill.sirloin)).toBe("9.00");
    expect((await runsOf(bill.id)).map(startsAfresh)).toEqual([true, false]);
  });

  it.each([
    ["a menu dish is ordered", (bill: Bill) => orderHake(bill)],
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
    [
      "the bill, its discount taken off, is paid and reopened",
      async (bill: Bill) => {
        await inTx(spec.venue, async (tx) => {
          const held = await readPendingDiscounts(tx, [bill.id]);
          await deletePendingDiscounts(
            tx,
            held.map(({ id }) => id),
          );
        });
        await payAndReopen(bill);
      },
    ],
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
    ["a drink", orderDrink, 200],
    ["10% off a drink", tenPercentOffDrink, -20],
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
    await give(bill.id, {
      workingOrderId: null,
      lineId: bill.tonic,
      origin: "bill_share",
      action: "discount_amount",
      percentBp: null,
      amount: 100,
      sharedFromBillName: "Table 9",
    });
    expect(await cancel(bill, bill.dailySoup)).toBe("27.00");
    expect(await cancel(bill, bill.sirloin)).toBe("21.00");
    expect(await runsOf(bill.id)).toEqual([undefined, undefined]);
  });

  it("ends the run once the bill takes a share of another bill's discount", async () => {
    const bill = await sentBill("table");
    await cancel(bill, bill.dailySoup);
    await give(bill.id, {
      workingOrderId: null,
      lineId: bill.tonic,
      origin: "bill_share",
      action: "discount_amount",
      percentBp: null,
      amount: 100,
      sharedFromBillName: "Table 9",
    });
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
});
