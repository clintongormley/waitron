import { randomUUID } from "node:crypto";
import { eq } from "drizzle-orm";
import { Hono } from "hono";
import { describe, expect, it } from "vitest";
import { billDiscounts, persons, workingOrderLines } from "@waitron/db";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { loginWithPin } from "@waitron/identity";
import { manifestSets, migrationOptionsFor } from "@waitron/migrations";
import { readBillEditState } from "./bill-editing.js";
import { storedOrderTotal } from "./stored-order-lines.js";
import { send } from "./testing/bill-venue.js";
import { GIVE_AWAY_REASON, reasonIdOf } from "./testing/cancel-line.js";
import { discountItemsRequest, previewOf } from "./testing/discount-items.js";
import { inTx, seatWithNoAllergies } from "./testing/party-venue.js";
import {
  sendSpecDishes,
  setupSetMenuSpecVenue,
  specBill,
  specDeps,
  specGrouping,
  specLineId,
  specRows,
  type SpecVenue,
} from "./testing/set-menu-spec-fixture.js";
import { sessionCookieForTest } from "./testing/session-device.js";
import { mountTillApi } from "./till-api.js";
import { readOrderRevision } from "./working-order-context.js";

let spec: SpecVenue;
let app: Hono;
let cookie: string;
let reasonId: string;

useVenueDb({
  resetPerTest: false,
  migrations: migrationOptionsFor(manifestSets(), null),
  timeoutMs: 60_000,
  setup: async (db) => {
    spec = await setupSetMenuSpecVenue(db);
    const { venue } = spec;
    reasonId = await inTx(venue, (tx) => reasonIdOf(tx, GIVE_AWAY_REASON));
    const { token } = await inTx(venue, async (tx) => {
      const [admin] = await tx
        .select({ id: persons.id })
        .from(persons)
        .where(eq(persons.email, "owner@example.test"));
      return loginWithPin(tx, {
        deviceId: venue.cfg.origin.deviceId,
        personId: admin!.id,
        pin: "1234",
      });
    });
    cookie = await sessionCookieForTest(db, token);
    app = new Hono();
    mountTillApi(
      app,
      { ...specDeps(spec), cfg: venue.cfg, venueLocale: "es-ES", secureCookies: false },
      () => {},
    );
  },
});

/** A bill the kitchen was sent 3 Soups and 1 Hake for: one Daily menu and a row of two Soups. */
async function soupsAndHake() {
  const { venue, daily } = spec;
  const bill = await seatWithNoAllergies(venue, await venue.table(randomUUID()));
  await sendSpecDishes(
    spec,
    bill,
    (["Soup", "Soup", "Soup", "Hake"] as const).map((dish) => ({ dish, from: daily })),
    "fire",
  );
  return bill;
}

const soupsOf = async (billId: string) =>
  (await specRows(spec, billId)).filter(
    ({ setMenuRole, productId }) =>
      setMenuRole !== "set_menu" && productId === spec.productIds.Soup,
  );

async function freeTogether(billId: string, dishes: Parameters<typeof discountItemsRequest>[2]) {
  const { path, body } = await discountItemsRequest(spec.venue.db, billId, dishes, { reasonId });
  const answer = await send(app, cookie, "POST", path, body);
  expect(answer.status, JSON.stringify(answer.json)).toBe(200);
}

/** Gives line `lineId` Free on its own, through the one-dish route. */
async function freeAlone(billId: string, lineId: string) {
  const body = await inTx(spec.venue, async (tx) => ({
    submissionId: randomUUID(),
    expectedRevision: await readOrderRevision(tx, billId),
    expectedEdit: await readBillEditState(tx, billId),
    lineId,
    reasonId,
    action: "comp",
    note: null,
  }));
  const answer = await send(app, cookie, "POST", `/api/working-orders/${billId}/adjustments`, body);
  expect(answer.status, JSON.stringify(answer.json)).toBe(200);
}

/** The bill's rows and menus, its total with its held discounts, and each held discount by row. */
async function outcome(billId: string) {
  const held = await spec.venue.db
    .select({ lineNo: workingOrderLines.lineNo, action: billDiscounts.action })
    .from(billDiscounts)
    .innerJoin(workingOrderLines, eq(workingOrderLines.id, billDiscounts.lineId))
    .where(eq(workingOrderLines.workingOrderId, billId))
    .orderBy(workingOrderLines.lineNo);
  return {
    grouping: await specGrouping(spec, billId),
    total: await inTx(spec.venue, (tx) => storedOrderTotal(tx, billId)),
    held,
  };
}

describe("giving several dishes of a bill with set menus a discount", () => {
  it("gives two dishes of one set menu Free as giving them one at a time does", async () => {
    const bill = await specBill(spec, "fire");
    const apart = await specBill(spec, "fire");
    const named = async (billId: string, menuId: string) =>
      (await specRows(spec, billId))
        .filter(({ setMenuLineId }) => setMenuLineId === menuId)
        .map(({ id }) => id);
    const together = await named(bill.tabId, bill.daily[0]!);
    expect(together).toHaveLength(2);
    await freeTogether(bill.tabId, together);
    for (const lineId of await named(apart.tabId, apart.daily[0]!))
      await freeAlone(apart.tabId, lineId);
    const given = await outcome(bill.tabId);
    expect(given.held).toHaveLength(2);
    expect(given).toEqual(await outcome(apart.tabId));
  });

  it("gives a row's portions one at a time once freeing the menu's dish breaks up the row", async () => {
    const bill = await soupsAndHake();
    const soups = await soupsOf(bill.tabId);
    const inMenu = soups.filter(({ setMenuLineId }) => setMenuLineId !== null);
    const row = soups.filter(({ setMenuLineId }) => setMenuLineId === null);
    expect([inMenu.length, row.length]).toEqual([1, 2]);
    await freeTogether(bill.tabId, [inMenu[0]!.id, row.map(({ id }) => id)]);
    // The same Soups given Free one request at a time, in line order, leave the same bill.
    const apart = await soupsAndHake();
    for (const { id } of await soupsOf(apart.tabId)) await freeAlone(apart.tabId, id);
    const given = await outcome(bill.tabId);
    expect(given.held).toHaveLength(3);
    expect(given.total).toBe("14.00");
    expect(given).toEqual(await outcome(apart.tabId));
  });

  it("refuses a whole set menu, giving nothing", async () => {
    const bill = await specBill(spec, "fire");
    const before = await outcome(bill.tabId);
    const { path, body } = await discountItemsRequest(
      spec.venue.db,
      bill.tabId,
      [await specLineId(spec, bill.tabId, "Soup"), bill.daily[0]!],
      { reasonId },
    );
    expect(await send(app, cookie, "POST", path, body)).toEqual({
      status: 409,
      json: { code: "set_menu.worked_out_by_bill", params: {} },
    });
    expect(await outcome(bill.tabId)).toEqual(before);
  });

  it("previews the row's portions given one at a time, leaving the bill as it was", async () => {
    const bill = await soupsAndHake();
    const soups = await soupsOf(bill.tabId);
    const inMenu = soups.find(({ setMenuLineId }) => setMenuLineId !== null)!;
    const row = soups.filter(({ setMenuLineId }) => setMenuLineId === null).map(({ id }) => id);
    const before = await outcome(bill.tabId);
    const { path, body } = previewOf(
      await discountItemsRequest(spec.venue.db, bill.tabId, [inMenu.id, row], { reasonId }),
    );
    const previewed = await send(app, cookie, "POST", path, body);
    expect(previewed.status, JSON.stringify(previewed.json)).toBe(200);
    expect(await outcome(bill.tabId)).toEqual(before);
    await freeTogether(bill.tabId, [inMenu.id, row]);
    expect(previewed.json).toMatchObject({
      billTotal: { before: before.total, after: (await outcome(bill.tabId)).total },
    });
  });

  it("previews a whole set menu as refused", async () => {
    const bill = await specBill(spec, "fire");
    const { path, body } = previewOf(
      await discountItemsRequest(
        spec.venue.db,
        bill.tabId,
        [await specLineId(spec, bill.tabId, "Soup"), bill.daily[0]!],
        { reasonId },
      ),
    );
    expect(await send(app, cookie, "POST", path, body)).toEqual({
      status: 409,
      json: { code: "set_menu.worked_out_by_bill", params: {} },
    });
  });
});
