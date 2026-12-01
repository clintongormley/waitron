import { randomUUID } from "node:crypto";
import { eq } from "drizzle-orm";
import { Hono } from "hono";
import { expect, it } from "vitest";
import { adjustments, createAdjustmentReason } from "@waitron/adjustments";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { hashSessionToken, tillSessions } from "@waitron/identity";
import { manifestSets, migrationOptionsFor } from "@waitron/migrations";
import { applyAdjustment, type AdjustmentAsk } from "./adjustments-apply.js";
import { readBillEditState } from "./bill-editing.js";
import { readBillDiscounts } from "./bill-discounts-read.js";
import { insertPartyBill } from "./parties.js";
import { mountTillApi } from "./till-api.js";
import { REASONS } from "./testing/adjustment-venue.js";
import { moveDishes } from "./testing/bill-action-fixture.js";
import { billDiscountReads, salesOf } from "./testing/bill-discounts.js";
import { send } from "./testing/bill-venue.js";
import { cancelItemForTest } from "./testing/cancel-line.js";
import {
  commandFor,
  inTx,
  pay,
  seatWithNoAllergies,
  type PartyVenue,
} from "./testing/party-venue.js";
import { saveSetMenuDraft } from "./testing/set-menu-bill-fixture.js";
import { sessionCookieForTest } from "./testing/session-device.js";
import {
  addSpecDishesToFullMenu,
  sendSpecDraft,
  setupSetMenuSpecVenue,
  specDeps,
  specDishOf,
  specGrouping,
  specLineId,
  specRows,
  type SpecDish,
  type SpecVenue,
} from "./testing/set-menu-spec-fixture.js";
import { readOrderRevision } from "./working-order-context.js";
import "./errors.js";

// A set menu's held comp or discount once its set menu breaks up or moves: kept on the bill and
// asked about before the invoice, never ended where it happens.
let spec: SpecVenue;
let venue: PartyVenue;
let ordinary: Record<SpecDish, string>;
let house: string;
let app: Hono;
let cookie: string;

useVenueDb({
  migrations: migrationOptionsFor(manifestSets(), null),
  resetPerTest: false,
  timeoutMs: 60_000,
  setup: async (db) => {
    spec = await setupSetMenuSpecVenue(db);
    venue = spec.venue;
    ordinary = await addSpecDishesToFullMenu(spec);
    house = await inTx(venue, async (tx) => (await createAdjustmentReason(tx, REASONS.house)).id);
    const token = randomUUID();
    await db.insert(tillSessions).values({
      deviceId: venue.cfg.origin.deviceId,
      personId: venue.operator.personId,
      tokenHash: hashSessionToken(token),
    });
    cookie = await sessionCookieForTest(db, token);
    app = new Hono();
    mountTillApi(
      app,
      { ...specDeps(spec), cfg: venue.cfg, secureCookies: false, venueLocale: venue.cfg.locale },
      () => {},
    );
  },
});

type Bill = { partyId: string; tabId: string };

async function billOf(dishes: readonly SpecDish[]): Promise<Bill> {
  const bill: Bill = await seatWithNoAllergies(venue, await venue.table(randomUUID()));
  const draft = await saveSetMenuDraft(
    venue,
    bill,
    ...dishes.map((dish) => ({ menuItemId: ordinary[dish], quantity: "1" })),
  );
  await sendSpecDraft(spec, draft.partyId, draft.id);
  return bill;
}

async function dailies(billId: string) {
  return (await specRows(spec, billId))
    .filter(({ setMenuRole }) => setMenuRole === "set_menu")
    .map(({ id }) => id);
}

/** Gives the set-menu row `lineId` `percentBp` off through the comp window. */
async function give(billId: string, lineId: string, percentBp: number) {
  const ask: AdjustmentAsk = await inTx(venue, async (tx) => ({
    orderId: billId,
    expectedEdit: await readBillEditState(tx, billId),
    expectedRevision: await readOrderRevision(tx, billId),
    lineId,
    reasonId: house,
    note: null,
    operatorId: venue.operator.personId,
    action: "discount_percent",
    percentBp,
  }));
  await inTx(venue, (tx) =>
    applyAdjustment(
      tx,
      venue.cfg,
      { ...ask, admission: specDeps(spec).admission, submissionId: randomUUID() },
      venue.cfg.locale,
    ),
  );
}

async function cancelDish(billId: string, dish: SpecDish, nth = 0) {
  const row = (await specRows(spec, billId)).filter(
    (one) => one.parentLineId === null && specDishOf(spec, one) === dish,
  )[nth]!;
  await inTx(venue, (tx) => cancelItemForTest(tx, venue.cfg, billId, row.lineNo));
}

const { held, shown } = billDiscountReads(() => venue);

/** Whether each discount the bill holds still applies, and what it takes, by id. */
async function holding(billId: string) {
  const worked = (await inTx(venue, (tx) => readBillDiscounts(tx, [billId]))).get(billId)!;
  return worked.discounts.map(({ id, holds, takes }) => ({ id, holds, takes }));
}

const recorded = (billId: string) =>
  venue.db.select().from(adjustments).where(eq(adjustments.workingOrderId, billId));

it("keeps a Daily's 50% on the bill when its Hake is cancelled, takes nothing for it, and asks about it before the cash payment", async () => {
  const bill = await billOf(["Soup", "Hake"]);
  const [daily] = await dailies(bill.tabId);
  await give(bill.tabId, daily!, 5000);
  const [fifty] = await held(bill.tabId);

  await cancelDish(bill.tabId, "Hake");

  expect(await dailies(bill.tabId)).toEqual([]);
  expect(await held(bill.tabId)).toMatchObject([
    {
      id: fifty!.id,
      setMenuLineId: null,
      setMenuId: spec.daily.menuId,
      setMenuName: "Daily menu",
      percentBp: 5000,
    },
  ]);
  expect(await holding(bill.tabId)).toEqual([{ id: fifty!.id, holds: "set_menu_gone", takes: 0 }]);
  expect(await shown(bill.tabId)).toBe("6.00");

  await expect(pay(venue, bill.tabId, "6.00")).rejects.toMatchObject({
    code: "adjustment.no_longer_applies",
    params: {
      discounts: [
        expect.objectContaining({
          discountId: fifty!.id,
          why: "set_menu_gone",
          on: { kind: "set_menu", targetName: "Daily menu" },
        }),
      ],
    },
  });
  expect(await salesOf(venue, bill.tabId)).toEqual([]);

  const removed = await send(
    app,
    cookie,
    "DELETE",
    `/api/working-orders/${bill.tabId}/discounts/${fifty!.id}`,
    {
      submissionId: randomUUID(),
      expectedRevision: await inTx(venue, (tx) => readOrderRevision(tx, bill.tabId)),
      expectedEdit: await inTx(venue, (tx) => readBillEditState(tx, bill.tabId)),
    },
  );
  expect(removed.status, JSON.stringify(removed.json)).toBe(200);
  expect(await held(bill.tabId)).toEqual([]);

  await pay(venue, bill.tabId, "6.00");

  expect(await salesOf(venue, bill.tabId)).toEqual([{ total: 600 }]);
  expect(await recorded(bill.tabId)).not.toContainEqual(
    expect.objectContaining({ action: "discount_percent" }),
  );
});

it("leaves a second Daily's 10% applying when the first Daily, holding 50%, breaks up", async () => {
  const bill = await billOf(["Soup", "Hake", "Soup", "Hake"]);
  const [first, second] = await dailies(bill.tabId);
  await give(bill.tabId, first!, 5000);
  await give(bill.tabId, second!, 1000);
  const rows = await held(bill.tabId);
  const fifty = rows.find(({ percentBp }) => percentBp === 5000)!;
  const ten = rows.find(({ percentBp }) => percentBp === 1000)!;
  const hakeOfFirst = (await specRows(spec, bill.tabId)).find(
    (row) => specDishOf(spec, row) === "Hake" && row.setMenuLineId === first,
  )!;

  await inTx(venue, (tx) => cancelItemForTest(tx, venue.cfg, bill.tabId, hakeOfFirst.lineNo));

  expect(await dailies(bill.tabId)).toEqual([second]);
  expect(await held(bill.tabId)).toEqual(
    expect.arrayContaining([
      expect.objectContaining({ id: fifty.id, setMenuLineId: null }),
      expect.objectContaining({ id: ten.id, setMenuLineId: second }),
    ]),
  );
  expect(await holding(bill.tabId)).toEqual(
    expect.arrayContaining([
      { id: fifty.id, holds: "set_menu_gone", takes: 0 },
      { id: ten.id, holds: "yes", takes: 140 },
    ]),
  );
  // The Daily's 14.00 less its 1.40, and the Soup left over at 6.00.
  expect(await shown(bill.tabId)).toBe("18.60");
});

async function otherBill(bill: Bill): Promise<Bill> {
  return {
    partyId: bill.partyId,
    tabId: await inTx(venue, (tx) => insertPartyBill(tx, venue.cfg, bill.partyId)),
  };
}

async function move(from: Bill, to: Bill, lineIds: string[]) {
  const command = await commandFor(venue, from.partyId);
  await inTx(venue, (tx) => moveDishes(tx, venue.cfg, from.tabId, to.tabId, lineIds, command));
}

it("moves a Daily holding 50% whole to another bill, the 50% going with it", async () => {
  const bill = await billOf(["Soup", "Hake"]);
  const [daily] = await dailies(bill.tabId);
  await give(bill.tabId, daily!, 5000);
  const [fifty] = await held(bill.tabId);
  const target = await otherBill(bill);

  await move(bill, target, [daily!]);

  expect(await held(bill.tabId)).toEqual([]);
  expect(await held(target.tabId)).toMatchObject([
    {
      id: fifty!.id,
      workingOrderId: target.tabId,
      setMenuLineId: (await dailies(target.tabId))[0],
    },
  ]);
  expect(await holding(target.tabId)).toEqual([{ id: fifty!.id, holds: "yes", takes: 700 }]);
  expect(await shown(target.tabId)).toBe("7.00");
});

it("leaves a Daily's 50% on its bill when its Hake moves alone", async () => {
  const bill = await billOf(["Soup", "Hake"]);
  const [daily] = await dailies(bill.tabId);
  await give(bill.tabId, daily!, 5000);
  const [fifty] = await held(bill.tabId);
  const target = await otherBill(bill);

  await move(bill, target, [await specLineId(spec, bill.tabId, "Hake")]);

  expect(await held(target.tabId)).toEqual([]);
  expect(await held(bill.tabId)).toMatchObject([
    { id: fifty!.id, workingOrderId: bill.tabId, setMenuLineId: null },
  ]);
  expect(await holding(bill.tabId)).toEqual([{ id: fifty!.id, holds: "set_menu_gone", takes: 0 }]);
  expect(await shown(bill.tabId)).toBe("6.00");
  expect(await specGrouping(spec, target.tabId)).toMatchObject({ total: 1400 });
});

it("breaks the discounted Daily up, never moving the other Daily's Hake into it, when its own Hake is cancelled: as cheap as keeping it, with fewer dishes kept in place (D16)", async () => {
  const bill = await billOf(["Soup", "Hake", "Soup", "Hake"]);
  const [first, second] = await dailies(bill.tabId);
  await give(bill.tabId, first!, 5000);
  const [fifty] = await held(bill.tabId);
  const hakeOfFirst = (await specRows(spec, bill.tabId)).find(
    (row) => specDishOf(spec, row) === "Hake" && row.setMenuLineId === first,
  )!;

  await inTx(venue, (tx) => cancelItemForTest(tx, venue.cfg, bill.tabId, hakeOfFirst.lineNo));

  expect(await dailies(bill.tabId)).toEqual([second]);
  expect(await held(bill.tabId)).toMatchObject([{ id: fifty!.id, setMenuLineId: null }]);
  expect(await holding(bill.tabId)).toEqual([{ id: fifty!.id, holds: "set_menu_gone", takes: 0 }]);
  expect(await shown(bill.tabId)).toBe("20.00");
});

it.each([0, 1])(
  "keeps the discounted Daily's row when a Daily's Hake and the other Daily's Soup move out together, as cheap and with as many dishes kept in place either way (D16): Daily %i discounted",
  async (discounted) => {
    const bill = await billOf(["Soup", "Hake", "Soup", "Hake"]);
    const both = await dailies(bill.tabId);
    const kept = both[discounted]!;
    await give(bill.tabId, kept, 5000);
    const [fifty] = await held(bill.tabId);
    const rows = await specRows(spec, bill.tabId);
    const leaving = [
      rows.find((row) => specDishOf(spec, row) === "Hake" && row.setMenuLineId === both[0])!.id,
      rows.find((row) => specDishOf(spec, row) === "Soup" && row.setMenuLineId === both[1])!.id,
    ];
    const target = await otherBill(bill);

    await move(bill, target, leaving);

    expect(await dailies(bill.tabId)).toEqual([kept]);
    expect(await held(bill.tabId)).toMatchObject([{ id: fifty!.id, setMenuLineId: kept }]);
    expect(await holding(bill.tabId)).toEqual([{ id: fifty!.id, holds: "yes", takes: 700 }]);
    expect(await shown(bill.tabId)).toBe("7.00");
  },
);
