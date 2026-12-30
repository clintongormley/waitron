import { randomUUID } from "node:crypto";
import { eq, sql } from "drizzle-orm";
import { Hono } from "hono";
import { expect, it, onTestFinished, vi } from "vitest";
import { listOpenIncidents } from "@waitron/core";
import { kitchenCourses, products } from "@waitron/db";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { startManagementSession } from "@waitron/identity";
import { addMember, addSetMenuDishes, createMenu, requireMenuRoot } from "@waitron/menu";
import { manifestSets, migrationOptionsFor } from "@waitron/migrations";
import { MANAGEMENT_COOKIE } from "@waitron/server-kit";
import { mountOrdersApi } from "./orders-api.js";
import { canTransferPaidCounter } from "./move-paid-bill.js";
import { raiseCorrectedTwice } from "./bill-refund-alerts.js";
import { addDish } from "./testing/added-dish.js";
import type { AdvanceVenue } from "./testing/advance-bills.js";
import { listAdjustmentReasons } from "@waitron/adjustments";
import { openedCorrection } from "./testing/invoice-correction.js";
import { pressClose } from "./testing/exactly-paid-fixture.js";
import { inTx, partyRevisionOf, send, statusOf } from "./testing/bill-venue.js";
import { cancelItemHttp, cancelReasonId } from "./testing/cancel-line.js";
import { newDayCloseJob } from "./testing/day-close-job.js";
import { observedMoveBillBody } from "./testing/move-bill-fixture.js";
import { dayCloseReopenedSteps } from "./testing/day-close-reopened-steps.js";
import { bookedParty } from "./testing/booked-party.js";
import { chooseFullInvoice, markDelivered } from "./testing/full-invoice-give-back.js";
import { publishWorkingMenu } from "./testing/publish-menu.js";
import { markServedAtTable } from "./testing/serve-line.js";
import { dishesOf } from "./testing/split-after-print-fixture.js";
import {
  answerNotPaid,
  comesBack,
  provisionOldBox,
  takeOverOnCopy,
} from "./testing/taken-over-box.js";
import { readRefundableTenders } from "./tender-refund-balance.js";
import { testTradingAdmission } from "./testing/trading-admission.js";
import "./errors.js";

const main = useVenueDb({
  migrations: migrationOptionsFor(manifestSets(), null),
  timeoutMs: 120_000,
});

const on = (box: AdvanceVenue) => dayCloseReopenedSteps(() => box);

interface Table {
  dishes: string[];
  deposits: string[];
  rest: string;
  full?: true;
  menu?: true;
  /** Its deposit came with a booking. */
  booked?: true;
}
const TABLE: Table = { dishes: ["Salad bowl", "Small plate"], deposits: ["22.00"], rest: "3.00" };

/** A table whose guest paid the deposit when booking, taken off the bill. */
async function bookedTable(box: AdvanceVenue, dishes: string[], amount: string) {
  const how = { dishes, dining: "takeaway", amount, invoice: "ticket" } as const;
  const { billId, advanceSaleId } = await bookedParty(box, "Set dinner", how);
  const { app, cookie } = box.venue;
  const path = `/api/working-orders/${billId}/booking-payments`;
  on(box).ok(await send(app, cookie, "POST", path, { submissionId: randomUUID(), advanceSaleId }));
  return { billId, depositIds: [advanceSaleId] };
}

it.each(["Not paid", "discard correction"])(
  "%s leaves a bill covered by the booking waiting for Close",
  async (action) => {
    const old = await provisionOldBox(main.db);
    const { billId, depositIds } = await bookedTable(old, ["Side", "Snack"], "10.00");
    const box = action === "Not paid" ? await takeOverOnCopy(old) : old;
    const { venue } = box;
    const { ok, settled } = on(box);
    if (action === "Not paid") await answerNotPaid(box, billId);
    else {
      const [reason] = await inTx(venue, (tx) => listAdjustmentReasons(tx));
      const override = settled.ADMIN_PIN();
      const ask = {
        submissionId: randomUUID(),
        gross: "10.00",
        reasonId: reason!.id,
        expectedSplit: [{ rate: "10.00", base: "9.09", tax: "0.91" }],
        override,
      };
      const { app, cookie } = venue;
      const id = await openedCorrection(venue, depositIds[0]!, ask, cookie);
      const path = `/api/invoice-corrections/${id}/close`;
      ok(await send(app, cookie, "POST", path, { override }));
    }
    expect(await statusOf(venue, billId)).toBe("open");
    ok(await pressClose(venue, venue.cookie, billId));
    expect(await statusOf(venue, billId)).toBe("settled");
  },
);

/** A table taking away, its card deposits each on a receipt of their own, its rest paid in cash. */
async function paidTable(box: AdvanceVenue, table: Table) {
  const { dishes, deposits, rest, full, menu, booked } = table;
  const { advances, receipts, settled } = on(box);
  if (menu) await putOnSetMenu(box);
  const { billId, depositIds } = booked
    ? await bookedTable(box, dishes, deposits[0]!)
    : {
        billId: await (menu ? advances.seated : advances.seatedTakeaway)(...dishes),
        depositIds: [] as string[],
      };
  for (const deposit of booked ? [] : deposits)
    depositIds.push(await advances.cardDeposit(billId, deposit, "reader"));
  if (full) await chooseFullInvoice(box.venue, billId);
  const cashId = await settled.pay(billId, "cash", rest);
  const saleId = await receipts.ownSale(billId);
  // A copy of a full invoice goes only once its original has.
  const email = { medium: "email", recipient: "guest@example.test" } as const;
  if (full) await markDelivered(box.venue, saleId, email);
  return { billId, saleId, depositIds, cashId, rest };
}

type PaidTable = Awaited<ReturnType<typeof paidTable>>;

async function takeOffPlate(box: AdvanceVenue, billId: string) {
  await on(box).onAdvance.reopen(billId);
  await on(box).onAdvance.cancel(billId, "Small plate");
}

const daysOn = (days: number) => new Date(Date.now() + days * 86_400_000);
async function dayClose(box: AdvanceVenue, days: number) {
  const at = daysOn(days);
  expect(await newDayCloseJob(box.venue, { at }).pass()).toBeNull();
}

/** Staff give back `amount` of the cash. */
async function giveCash(
  bill: { now: AdvanceVenue; billId: string; cashId: string },
  amount: string,
) {
  const { settled, ok } = on(bill.now);
  ok(await settled.refund(bill.billId, bill.cashId, amount, { overpaid: true }));
}

const cents = (amount: string) => Math.round(Number(amount) * 100);
const isOpen = (box: AdvanceVenue, billId: string) => on(box).reopeningOf(billId).how === null;

const openAlerts = async ({ venue }: AdvanceVenue) =>
  (await inTx(venue, listOpenIncidents)).map(({ code }) => code);

const PLATE = "Small plate";
const SALAD_WINE_PLATE = ["Salad bowl", "Wine", PLATE];
const CASH: Table = { dishes: SALAD_WINE_PLATE, deposits: [], rest: "35.00" };
const WITH_WINE: Table = { dishes: SALAD_WINE_PLATE, deposits: ["22.00"], rest: "13.00" };

type Change = (box: AdvanceVenue, billId: string) => Promise<unknown>;
const off =
  (dish: string): Change =>
  (box, billId) =>
    on(box).onAdvance.cancel(billId, dish);
const add =
  (dish: string, release: "hold" | "fire" = "fire"): Change =>
  (box, tabId) =>
    addDish(box.venue, { partyId: on(box).partyOf(tabId), tabId }, box.offerFor(dish), release);
const snack = add("Snack");
const dishDiscount =
  (dish: string, amount: string): Change =>
  async (box, billId) =>
    on(box).ok(await on(box).settled.discountDish(billId, dish, amount));
const discount =
  (amount: string): Change =>
  async (box, billId) =>
    on(box).ok(await on(box).settled.billDiscount(billId, amount));

const MENU: Table = { dishes: ["Salad bowl", "Wine"], deposits: [], rest: "24.00", menu: true };

/** Puts the Salad bowl and the Wine, 20.00 and 10.00, on a 24.00 set menu of two courses. */
async function putOnSetMenu(box: AdvanceVenue) {
  await inTx(box.venue, async (tx) => {
    const dishes = MENU.dishes.map((dish) =>
      tx.get<{ menuId: string; productId: string }>(sql`select menu_id as menuId,
          product_id as productId from menu_items where id = ${box.offerFor(dish)}`)!,
    );
    const { id: menuId } = await createMenu(tx, {
      kind: "set_menu",
      name: "Daily menu",
      setPrice: "24.00",
    });
    for (const [index, { productId }] of dishes.entries()) {
      const [course] = await tx
        .insert(kitchenCourses)
        .values({ name: `Daily course ${index}`, displayOrder: 7 + index })
        .returning({ id: kitchenCourses.id });
      await tx.update(products).set({ courseId: course!.id }).where(eq(products.id, productId));
      await addSetMenuDishes(tx, menuId, [{ productId, excludedVariantIds: [] }]);
    }
    const full = dishes[0]!.menuId;
    await addMember(tx, await requireMenuRoot(tx, full), { kind: "set_menu", menuId });
    await publishWorkingMenu(tx, full);
  });
}
/** Takes a dish off that is part of a set menu, or the `nth` line of its name. */
const offLine =
  (dish: string, nth = 0): Change =>
  async ({ venue }, billId) => {
    const line = (await dishesOf(venue, billId)).filter(
      ({ name, setMenuRole }) => name === dish && setMenuRole !== "set_menu",
    )[nth]!;
    const allowed = {
      preparationStarted: line.sentAt !== null,
      reasonId: await inTx(venue, cancelReasonId),
      approver: { personId: venue.adminId, pin: "1234" },
    };
    const { db, app, cookie } = venue;
    const answer = await cancelItemHttp(db, app, cookie, billId, line.lineNo, undefined, allowed);
    expect(answer.status, JSON.stringify(answer.json)).toBe(200);
  };

interface Switched {
  table?: Table;
  /** What both boxes held at the last copy. */
  both?: Change[];
  /** What each did after it; the old box gives no money back. */
  there?: Change[];
  here?: Change[];
  /** What staff here give back, in cash or off the deposit. */
  back: string;
  fromDeposit?: true;
  /** They keep it as a tip instead. */
  asTip?: true;
  /** Nobody presses Close before the old box's records come back. */
  leftOpen?: true;
}

/** The box that took over and closed its bill, once the old box's own correction came back. */
async function bothCorrected(
  given: Switched,
  then?: (now: AdvanceVenue, bill: PaidTable) => Promise<unknown>,
) {
  const { table = CASH, both = [], there = [], here = [], back } = given;
  const old = await provisionOldBox(main.db);
  const bill = await paidTable(old, table);
  const change = async (box: AdvanceVenue, changes: Change[]) => {
    if (changes.length > 0 && on(box).reopeningOf(bill.billId)?.how !== null)
      await on(box).onAdvance.reopen(bill.billId);
    for (const one of changes) await one(box, bill.billId);
  };
  await change(old, both);
  const now = await takeOverOnCopy(old);
  await change(old, there);
  await dayClose(old, 1);
  const asked = sql`select 1 from working_orders where id = ${bill.billId} and before_restore = 1`;
  if (now.venue.db.get(asked)) await answerNotPaid(now, bill.billId);
  await change(now, here);
  const { settled, onAdvance, ok } = on(now);
  if (given.asTip) ok(await keepAsTip(now, bill.billId, back));
  else if (given.fromDeposit)
    ok(await onAdvance.refundAdvance(bill.billId, bill.depositIds[0]!, back));
  else ok(await settled.refund(bill.billId, bill.cashId, back, { overpaid: true }));
  if (!given.leftOpen && isOpen(now, bill.billId)) ok(await onAdvance.close(bill.billId));
  await then?.(now, bill);
  await comesBack(old, now, daysOn(1));
  return { now, ...bill };
}

type Closed = Awaited<ReturnType<typeof bothCorrected>>;
/** What the closed bill says is overpaid, what it offers of that in cash, and what the overpaid
 * alert lists, once its total is checked. */
async function offered({ now, billId }: Pick<Closed, "now" | "billId">) {
  const { status, overpaid, refundDestinations, total } = await on(now).onAdvance.balance(billId);
  const filed = now.venue.db.get<{ cents: number | null }>(sql`select sum(c.total) as cents
    from sales s join sales c on s.id in (c.id, c.corrects_sale_id) where s.working_order_id = ${billId}
      and not exists (select 1 from bill_advances where working_order_id = ${billId})`)!;
  // Without a deposit, the total is what its receipt and every correction of it come to.
  if (filed.cents !== null) expect.soft(cents(total)).toBe(filed.cents);
  const cash = refundDestinations?.overpaid.find(({ method }) => method === "cash");
  const listed = await on(now).listed(billId);
  return { status, overpaid, cash: cash?.maximum ?? "0.00", listed };
}
const all = (overpaid: string, cash = overpaid) => {
  return { status: "settled", overpaid, cash, listed: cents(overpaid) };
};
const given = ({ venue: { db } }: AdvanceVenue) =>
  db.all(sql`select applied_amount from refunds union all select amount from bill_kept_tips`);

/** What Give money back shows for the receipt `saleId`. */
const giveMoneyBack = async ({ venue: { app, cookie } }: AdvanceVenue, saleId: string) =>
  (await send(app, cookie, "GET", `/api/transactions/${saleId}/give-back`)).json;

const plateOff = { both: [off(PLATE)] };
it.each<[string, Switched, stale: string, overpaid: string, total: string]>([
  [
    "a 22.00 deposit, the plate off on both",
    { ...plateOff, table: TABLE, back: "5.00", fromDeposit: true },
    "3.00",
    "0.00",
    "17.00",
  ],
  [
    "the same, a 4.00 snack added here",
    { ...plateOff, table: TABLE, here: [snack], back: "1.00" },
    "2.00",
    "0.00",
    "21.00",
  ],
  ["35.00 in cash, the plate off on both", { ...plateOff, back: "5.00" }, "5.00", "0.00", "25.00"],
  [
    "the plate off on both, the Wine off here and only 10.00 given back",
    { ...plateOff, here: [off("Wine")], back: "10.00" },
    "10.00",
    "5.00",
    "15.00",
  ],
  // Different changes, each owed: only more than that is refused.
  [
    "the plate off there and the Wine off here",
    { there: [off(PLATE)], here: [off("Wine")], back: "10.00" },
    "5.01",
    "5.00",
    "20.00",
  ],
  [
    "a 5.00 discount there and a 2.00 one here",
    { there: [discount("5.00")], here: [discount("2.00")], back: "2.00" },
    "5.01",
    "5.00",
    "28.00",
  ],
])(
  "gives back once what both boxes took off a closed bill: %s",
  async (_, how, stale, overpaid, total) => {
    const bill = await bothCorrected(how);
    const { now, billId, cashId } = bill;
    const { settled, ok } = on(now);
    const refund = (amount: string) => settled.refund(billId, cashId, amount, { overpaid: true });
    expect.soft(await offered(bill)).toEqual(all(overpaid));
    expect.soft((await on(now).onAdvance.balance(billId)).total).toBe(total);

    const before = given(now);
    expect
      .soft(await refund(stale))
      .toMatchObject({ status: 409, json: { code: "bill.overpaid_changed" } });
    expect(given(now)).toEqual(before);
    if (overpaid !== "0.00") ok(await refund(overpaid));
    expect(await offered(bill)).toEqual(all("0.00"));
  },
);

it("leaves out only what both boxes took off, when a deposit holds part of what is owed", async () => {
  const back = { back: "5.00", there: [off("Wine")] };
  const bill = await bothCorrected({ ...plateOff, table: WITH_WINE, ...back });
  const { settled, ok } = on(bill.now);
  expect(await offered(bill)).toEqual(all("10.00"));
  ok(await settled.refund(bill.billId, bill.cashId, "8.00", { overpaid: true }));
  expect(await offered(bill)).toEqual(all("2.00"));
});

it("gives back the cash owed once the deposit has given back its share", async () => {
  const how = { ...plateOff, table: TABLE, back: "2.00", fromDeposit: true } as const;
  const bill = await bothCorrected(how);
  const { now, billId, cashId, depositIds } = bill;
  const { settled, onAdvance, ok } = on(now);
  expect.soft(await offered(bill)).toEqual(all("3.00"));
  const more = await onAdvance.refundAdvance(billId, depositIds[0]!, "1.00");
  expect.soft(more.status).toBe(409);
  ok(await settled.refund(billId, cashId, "3.00", { overpaid: true }));
  expect(await offered(bill)).toEqual(all("0.00"));
});

it.each<[string, Switched, listed: number]>([
  [
    "none when its bill offers none of it",
    { ...plateOff, table: { ...TABLE, booked: true }, back: "2.00", fromDeposit: true },
    0,
  ],
  [
    "it when its bill offers some of it",
    { ...plateOff, there: [off("Wine")], table: { ...WITH_WINE, booked: true }, back: "5.00" },
    1,
  ],
])("lists of a booking's payment to give back %s", async (_, how, listed) => {
  const { now, depositIds } = await bothCorrected(how);
  const tenders = await inTx(now.venue, (tx) => readRefundableTenders(tx, depositIds[0]!));
  expect(tenders).toHaveLength(listed);
});

const keepAsTip = ({ venue: { app, cookie } }: AdvanceVenue, billId: string, overpaid: string) =>
  send(app, cookie, "POST", `/api/working-orders/${billId}/overpaid/keep-as-tip`, {
    submissionId: randomUUID(),
    overpaid,
  });

const deposit = { ...plateOff, table: TABLE };
it.each<[string, Switched, left: string]>([
  ["2.00 went back on the deposit", { ...deposit, back: "2.00", fromDeposit: true }, "3.00"],
  ["5.00 went back on the deposit", { ...deposit, back: "5.00", fromDeposit: true }, "0.00"],
  ["5.00 was kept as a tip before", { ...deposit, back: "5.00", asTip: true }, "0.00"],
  [
    "5.00 went back on the booking's payment",
    { ...plateOff, table: { ...TABLE, booked: true }, back: "5.00", fromDeposit: true },
    "0.00",
  ],
])("keeps as a tip only what is left of a deposit bill once %s", async (_, how, left) => {
  const { now, billId } = await bothCorrected(how);
  const { onAdvance, ok } = on(now);
  // The balance names it only where a deposit holds some of it.
  const { overpaid, keepAsTip: offers = overpaid } = await onAdvance.balance(billId);
  expect.soft(offers).toBe(left);
  const before = given(now);
  expect.soft((await keepAsTip(now, billId, "5.00")).status).toBe(409);
  expect(given(now)).toEqual(before);
  if (left === "0.00") return;
  ok(await keepAsTip(now, billId, left));
  expect(await offered({ now, billId })).toEqual(all("0.00"));
  expect((await keepAsTip(now, billId, left)).status).toBe(409);
});

it("keeps all of a deposit bill still open as a tip while nothing has gone back", async () => {
  const old = await provisionOldBox(main.db);
  const { billId } = await paidTable(old, TABLE);
  await takeOffPlate(old, billId);
  const now = await takeOverOnCopy(old);
  await answerNotPaid(now, billId);
  await dayClose(old, 1);
  await comesBack(old, now, daysOn(1));
  const { onAdvance, ok } = on(now);
  expect((await onAdvance.balance(billId)).overpaid).toBe("5.00");
  ok(await keepAsTip(now, billId, "5.00"));
  expect((await onAdvance.balance(billId)).overpaid).toBe("0.00");
  expect((await keepAsTip(now, billId, "5.00")).status).toBe(409);
});

// What goes back comes from the other payment, so the 1.00 stays set aside.
it.each([
  ["4.00", "1.00"],
  ["5.00", "0.00"],
])(
  "counts money a day close set aside in what is offered after %s went back",
  async (back, left) => {
    const old = await provisionOldBox(main.db);
    const billId = await on(old).advances.seatedTakeaway(...SALAD_WINE_PLATE, "Snack");
    const cashId = await on(old).settled.pay(billId, "cash", "20.00");
    await on(old).settled.pay(billId, "cash", "15.00");
    await off(PLATE)(old, billId);
    await dayClose(old, 1);
    await on(old).onAdvance.reopen(billId);
    await off("Snack")(old, billId);
    const now = await takeOverOnCopy(old);
    await dayClose(old, 2);
    await answerNotPaid(now, billId);
    const { settled, onAdvance, ok } = on(now);
    ok(await settled.refund(billId, cashId, back, { overpaid: true }));
    if (isOpen(now, billId)) ok(await onAdvance.close(billId));
    await comesBack(old, now, daysOn(2));
    expect(await offered({ now, billId })).toEqual(all(left));
    if (left === "0.00") {
      expect((await keepAsTip(now, billId, "1.00")).status).toBe(409);
      return;
    }
    const saleId = await on(now).receipts.ownSale(billId);
    expect(await giveMoneyBack(now, saleId)).toMatchObject({
      billExtra: { held: "1.00", overpaid: "1.00" },
      ways: [{ way: "cash", extraLeft: "0.00" }],
    });
  },
);

it.each<[string, Table, back: string, left: string]>([
  ["paid in cash", CASH, "5.00", "0.00"],
  ["with a deposit", TABLE, "3.00", "2.00"],
])("offers all of a bill only one box corrected, %s", async (_, table, back, left) => {
  const old = await provisionOldBox(main.db);
  const bill = await paidTable(old, table);
  const now = await takeOverOnCopy(old);
  await takeOffPlate(old, bill.billId);
  await dayClose(old, 1);
  await comesBack(old, now, daysOn(1));
  for (const box of [old, now])
    expect(await offered({ now: box, billId: bill.billId })).toMatchObject({
      status: "settled",
      overpaid: "5.00",
      cash: "5.00",
    });
  await giveCash({ now, ...bill }, back);
  expect((await offered({ now, ...bill })).overpaid).toBe(left);
});

it.each<[way: "Keep as tip" | "a Dashboard refund", string, here: Change[], back: string, string]>([
  ["Keep as tip", "0.00", [], "5.00", "working_order.not_open"],
  ["a Dashboard refund", "0.00", [], "5.00", "bill.overpaid_changed"],
  ["Keep as tip", "5.00", [off("Wine")], "10.00", "bill.overpaid_changed"],
  ["a Dashboard refund", "5.00", [off("Wine")], "10.00", "bill.overpaid_changed"],
])(
  "refuses %s from an old screen for more than the %s owed on a bill both boxes corrected",
  async (way, overpaid, here, back, code) => {
    const bill = await bothCorrected({ ...plateOff, here, back });
    const { now, billId, cashId } = bill;
    const { db, cfg, clock, backend, adminId, deviceId } = now.venue;
    const { token } = await inTx(now.venue, (tx) =>
      startManagementSession(tx, { method: "password", personId: adminId }),
    );
    const orders = new Hono();
    const refunds = { admission: testTradingAdmission(), clock };
    const money = {
      ...refunds,
      refundProviderFor: async () => undefined,
      invoiceEmailAvailable: async () => false,
    };
    const deps = { db, backend, cfg, tradingContext: cfg, money };
    mountOrdersApi(orders, { ...deps, invoiceEmailAvailable: async () => false }, () => {});
    const drawer = db.get<{ id: string }>(
      sql`select cash_drawer_printer_id as id from devices where id = ${deviceId}`,
    )!.id;
    const ask = (amount: string) => {
      if (way === "Keep as tip") return keepAsTip(now, billId, amount);
      const asked = { submissionId: randomUUID() };
      const path = `/management-api/orders/${billId}/payments/${cashId}/refunds`;
      const from = { drawer, balanceSeen: amount, reason: "Paid over" };
      const given = { overpaid: true, appliedAmount: amount, tipAmount: "0.00" };
      const manager = `${MANAGEMENT_COOKIE}=${token}`;
      return send(orders, manager, "POST", path, { ...asked, ...from, ...given });
    };

    const before = given(now);
    expect(await ask(back)).toMatchObject({ status: 409, json: { code } });
    expect(given(now)).toEqual(before);
    if (overpaid !== "0.00") expect(await ask(overpaid)).toMatchObject({ status: 200 });
    expect(await offered(bill)).toEqual(all("0.00"));
  },
);

/** The closed bill as the table's list of bills shows it. */
async function onTable({ now, billId }: Pick<Closed, "now" | "billId">) {
  const { app, cookie } = now.venue;
  const path = `/api/parties/${on(now).partyOf(billId)}/bills`;
  const { json } = await send(app, cookie, "GET", path);
  const rows = json as unknown as Record<string, unknown>[];
  const { status, outstanding, overpaid, wholeOverpaid } = rows.find(
    ({ workingOrderId }) => workingOrderId === billId,
  )!;
  return { status, outstanding, overpaid, wholeOverpaid };
}
const finishTable = async ({ now, billId }: Pick<Closed, "now" | "billId">) => {
  const { app, cookie } = now.venue;
  markServedAtTable(now.venue, billId);
  return send(app, cookie, "POST", `/api/parties/${on(now).partyOf(billId)}/finish`, {
    expectedPartyRevision: await partyRevisionOf(now.venue, billId),
  });
};

it.each<[string, Switched, total: string]>([
  ["paid in cash", { ...plateOff, back: "5.00" }, "30.00"],
  ["with a deposit", { ...plateOff, table: TABLE, back: "5.00", fromDeposit: true }, "20.00"],
])(
  "finishes a table whose bill both boxes corrected, no money given back twice: %s",
  async (_, how, total) => {
    const bill = await bothCorrected(how);
    const { now, billId } = bill;
    const before = given(now);
    expect.soft(await onTable(bill)).toEqual({
      status: "settled",
      outstanding: "0.00",
      overpaid: undefined,
      wholeOverpaid: undefined,
    });
    const { ways, billExtra } = (await giveMoneyBack(now, bill.saleId)) as {
      ways: { extraLeft: string }[];
      billExtra?: unknown;
    };
    expect.soft(billExtra).toBeUndefined();
    expect.soft(ways.map(({ extraLeft }) => extraLeft)).toEqual(ways.map(() => "0.00"));
    const finished = await finishTable(bill);
    expect(finished.status, JSON.stringify(finished.json)).toBe(200);
    expect(given(now)).toEqual(before);

    await on(now).onAdvance.reopen(billId);
    expect(await on(now).onAdvance.balance(billId)).toMatchObject({
      total,
      outstanding: "0.00",
      overpaid: "0.00",
    });
    await raiseCorrectedTwice(now.venue.db, daysOn(2));
    expect(await openAlerts(now)).toEqual(["bill.corrected_twice"]);
  },
);

it("does not finish a table whose bill both boxes corrected while 5.00 is really owed", async () => {
  const bill = await bothCorrected({ ...plateOff, here: [off("Wine")], back: "10.00" });
  await on(bill.now).settled.expectHeldOverpaid(bill.billId, "5.00");
});

it("shows a deposit bill's whole extra, and does not finish its table, when only one box corrected it", async () => {
  const old = await provisionOldBox(main.db);
  const { billId } = await paidTable(old, TABLE);
  const now = await takeOverOnCopy(old);
  await takeOffPlate(old, billId);
  await dayClose(old, 1);
  await comesBack(old, now, daysOn(1));
  await on(now).settled.expectHeldOverpaid(billId, "3.00");
  expect(await onTable({ now, billId })).toMatchObject({ wholeOverpaid: "5.00" });
});

it.each<[string, Switched, status: number]>([
  ["moves", { ...plateOff, back: "5.00" }, 200],
  ["does not move", { ...plateOff, here: [off("Wine")], back: "10.00" }, 409],
])("%s to the Counter a paid bill both boxes corrected", async (_, how, status) => {
  const { now, billId } = await bothCorrected(how);
  const { venue } = now;
  const path = `/api/bills/${billId}/move`;
  const body = await observedMoveBillBody(venue.db, path, {
    expectedPartyRevision: await partyRevisionOf(venue, billId),
    to: { counter: { zoneId: null } },
  });
  expect(await send(venue.app, venue.cookie, "POST", path, body as object)).toMatchObject({
    status,
    json: status === 200 ? {} : { code: "bill.overpaid" },
  });
  if (status === 200)
    expect(await inTx(venue, (tx) => canTransferPaidCounter(tx, billId))).toBe(true);
});

const W = off("Wine");
const wineOff = { both: [W, snack], back: "6.00" };
const wineAndPlateOff = { ...wineOff, here: [off(PLATE)], back: "11.00" };
const PLATES: Table = { dishes: [PLATE, PLATE, "Salad bowl"], deposits: [], rest: "30.00" };
it.each<[string, Switched, overpaid: string]>([
  // Counted once.
  [
    "a full invoice, the plate off on both",
    { ...plateOff, table: { ...CASH, full: true }, back: "5.00" },
    "0.00",
  ],
  [
    "the plate off on each by itself",
    { there: [off(PLATE)], here: [off(PLATE)], back: "5.00" },
    "0.00",
  ],
  ["one of two plates off on both", { ...plateOff, table: PLATES, back: "5.00" }, "0.00"],
  [
    "the Wine off a set menu on both",
    { both: [offLine("Wine")], table: MENU, back: "4.00" },
    "0.00",
  ],
  [
    "the same, the Salad bowl off here too",
    { both: [offLine("Wine")], here: [offLine("Salad bowl")], table: MENU, back: "24.00" },
    "0.00",
  ],
  // Counted once, and what only one took off is still owed.
  ["the plate off on both, the Wine off there", { ...plateOff, there: [W], back: "5.00" }, "10.00"],
  [
    "a Snack added and the plate off on both, the Wine off there",
    { both: [off(PLATE), snack], there: [W], back: "1.00" },
    "10.00",
  ],
  [
    "a Snack added and the plate off on both, the Salad bowl off here",
    { both: [off(PLATE), snack], here: [off("Salad bowl")], back: "20.00" },
    "1.00",
  ],
  [
    "the plate off on both, a 5.00 discount there",
    { there: [off(PLATE), discount("5.00")], here: [off(PLATE)], back: "5.00" },
    "5.00",
  ],
  [
    "the Wine off a set menu on both, its Salad bowl off there",
    { both: [offLine("Wine")], there: [offLine("Salad bowl")], table: MENU, back: "4.00" },
    "20.00",
  ],
  [
    "the plate off on both, the Wine off and a Snack added there",
    { there: [off(PLATE), W, snack], here: [off(PLATE)], back: "5.00" },
    "6.00",
  ],
  // The Wine counted once, and what the old box took off a dish added before the switch is owed.
  ["a Snack cancelled there", { ...wineOff, there: [off("Snack")] }, "4.00"],
  ["4.00 off a Snack there", { ...wineOff, there: [dishDiscount("Snack", "4.00")] }, "4.00"],
  ["2.00 off a Snack there", { ...wineOff, there: [dishDiscount("Snack", "2.00")] }, "2.00"],
  ["5.00 off the bill there", { ...wineOff, there: [discount("5.00")] }, "5.00"],
  [
    "a Side cancelled there",
    { both: [W, add("Side")], there: [off("Side")], back: "4.00" },
    "6.00",
  ],
  [
    "a Snack cancelled there, with a deposit",
    { ...wineOff, table: WITH_WINE, there: [off("Snack")] },
    "4.00",
  ],
  [
    "a Snack cancelled there, the plate off here",
    { ...wineAndPlateOff, there: [off("Snack")] },
    "4.00",
  ],
  [
    "5.00 off the bill there, the plate off here",
    { ...wineAndPlateOff, there: [discount("5.00")] },
    "5.00",
  ],
  [
    "a Snack never sent, cancelled there",
    { ...wineOff, both: [W, add("Snack", "hold")], there: [off("Snack")] },
    "4.00",
  ],
  [
    "a second plate cancelled there, the first here",
    { both: [W, add(PLATE)], there: [offLine(PLATE, 1)], here: [offLine(PLATE)], back: "10.00" },
    "5.00",
  ],
  // Two changes, or not certainly one: as before.
  [
    "the plate off on both, the Wine off and another plate added there",
    { there: [off(PLATE), W, add(PLATE)], here: [off(PLATE)], back: "5.00" },
    "10.00",
  ],
  [
    "the plate off on both, a Wine added there that makes a set menu, whose charge names no product",
    {
      there: [off(PLATE), add("Wine")],
      here: [off(PLATE)],
      table: { dishes: ["Salad bowl", PLATE], deposits: [], rest: "25.00", menu: true },
      back: "5.00",
    },
    "1.00",
  ],
  [
    "one plate off there, the other here",
    { there: [offLine(PLATE)], here: [offLine(PLATE, 1)], table: PLATES, back: "5.00" },
    "5.00",
  ],
  [
    "a 5.00 discount there, the plate off here",
    { there: [discount("5.00")], here: [off(PLATE)], back: "5.00" },
    "5.00",
  ],
  [
    "a set menu's Wine off there, its Salad bowl here",
    { there: [offLine("Wine")], here: [offLine("Salad bowl")], table: MENU, back: "14.00" },
    "4.00",
  ],
  [
    "a set menu's Wine off on each by itself",
    { there: [offLine("Wine")], here: [offLine("Wine")], table: MENU, back: "4.00" },
    "4.00",
  ],
  ["a 5.00 discount held by both", { both: [discount("5.00")], back: "5.00" }, "5.00"],
])("offers what is owed on a closed bill both boxes corrected: %s", async (_, how, overpaid) => {
  expect(await offered(await bothCorrected(how))).toEqual(all(overpaid));
});

it.each<[string, Switched]>([
  ["paid in cash", { ...plateOff, back: "5.00" }],
  ["with a deposit", { ...plateOff, table: TABLE, back: "5.00", fromDeposit: true }],
])("pays nothing back again once such a bill is reopened, %s", async (_, how) => {
  const bill = await bothCorrected(how);
  const { now, billId, cashId, depositIds } = bill;
  const { settled, onAdvance, ok, correctionsOf } = on(now);
  const refunds = [() => settled.refund(billId, cashId, "3.00", { overpaid: true })];
  if (depositIds[0]) refunds.push(() => onAdvance.refundAdvance(billId, depositIds[0]!, "2.00"));
  const before = given(now);
  for (const refund of refunds) expect((await refund()).status).toBe(409);
  await onAdvance.reopen(billId);
  for (const refund of refunds) expect((await refund()).status).toBe(409);
  expect((await keepAsTip(now, billId, "5.00")).status).toBe(409);
  expect(given(now)).toEqual(before);
  const filed = await correctionsOf(billId);
  if (depositIds.length > 0) {
    const refused = { status: 409, json: { code: "bill.changed_since_last_close" } };
    expect(await onAdvance.close(billId, "unchanged")).toMatchObject(refused);
    expect(await correctionsOf(billId)).toEqual(filed);
    return;
  }
  ok(await onAdvance.close(billId, "unchanged"));
  expect(await correctionsOf(billId)).toEqual(filed);
});

it.each<[string, Switched, overpaid: string]>([
  ["the plate off on both", { ...plateOff, back: "5.00" }, "0.00"],
  [
    "the plate off on each by itself",
    { there: [off(PLATE)], here: [off(PLATE)], back: "5.00" },
    "0.00",
  ],
  ["a deposit, the plate off on both", { ...deposit, back: "5.00", fromDeposit: true }, "0.00"],
  [
    "the plate off on both, the Wine off there",
    { ...plateOff, there: [off("Wine")], back: "5.00" },
    "10.00",
  ],
])(
  "pays nothing back twice on a refunded bill still open when the old records return: %s",
  async (_, how, overpaid) => {
    const { now, billId, cashId } = await bothCorrected({ ...how, leftOpen: true });
    const { settled, onAdvance } = on(now);
    expect(isOpen(now, billId)).toBe(true);
    expect.soft((await onAdvance.balance(billId)).overpaid).toBe(overpaid);
    const before = given(now);
    const more = (Number(overpaid) + 5).toFixed(2);
    const refund = await settled.refund(billId, cashId, more, { overpaid: true });
    expect.soft(refund.status).toBe(409);
    expect.soft((await keepAsTip(now, billId, more)).status).toBe(409);
    expect(given(now)).toEqual(before);
  },
);

it("closes a refunded bill still open when the old records return, filing nothing twice", async () => {
  const bill = await bothCorrected({ ...plateOff, back: "5.00", leftOpen: true });
  const { onAdvance, ok, correctionsOf } = on(bill.now);
  const filed = await correctionsOf(bill.billId);
  ok(await onAdvance.close(bill.billId));
  expect(await correctionsOf(bill.billId)).toEqual(filed);
  expect(await offered(bill)).toEqual(all("0.00"));
});

it("does not say a deposit holds the extra of such a bill when it is kept as a tip", async () => {
  const how = { ...plateOff, table: TABLE, back: "5.00", fromDeposit: true } as const;
  const { now, billId } = await bothCorrected(how);
  const { json } = await keepAsTip(now, billId, "3.00");
  expect(json).toMatchObject({ code: "working_order.not_open" });
});

it("still offers a dish only the old box took off after goodwill was given here", async () => {
  const bill = await bothCorrected(
    { ...plateOff, there: [off("Wine")], back: "5.00" },
    async (now, { saleId }) => on(now).advances.giveBack(saleId, "5.00"),
  );
  expect(await offered(bill)).toEqual(all("10.00"));
});

it("sets a dish the old box cancelled against the answer once, corrected twice here", async () => {
  const bill = await bothCorrected(
    { ...wineOff, there: [off("Snack")] },
    async (now, { billId, cashId }) => {
      await on(now).onAdvance.reopen(billId);
      await dishDiscount("Snack", "2.00")(now, billId);
      await giveCash({ now, billId, cashId }, "2.00");
      if (isOpen(now, billId)) on(now).ok(await on(now).onAdvance.close(billId));
    },
  );
  expect(await offered(bill)).toEqual(all("2.00"));
});

// A box can take over again from the one it handed over to, with corrections of its own in the copy.
it("leaves out what this box filed before it took over", async () => {
  const old = await provisionOldBox(main.db);
  const bill = await paidTable(old, MENU);
  await on(old).onAdvance.reopen(bill.billId);
  await offLine("Wine")(old, bill.billId);
  const at = Date.now();
  onTestFinished(() => void vi.useRealTimers());
  vi.setSystemTime(at + 3_600_000);
  const now = await takeOverOnCopy(old);
  vi.setSystemTime(at);
  await dayClose(old, 1);
  await answerNotPaid(now, bill.billId);
  await giveCash({ now, ...bill }, "4.00");
  if (isOpen(now, bill.billId)) on(now).ok(await on(now).onAdvance.close(bill.billId));
  await comesBack(old, now, daysOn(1));
  expect(await offered({ now, billId: bill.billId })).toEqual(all("4.00"));
});

it("does not take what only the first box took off for a change a third box holds", async () => {
  const old = await provisionOldBox(main.db);
  const bill = await paidTable(old, CASH);
  const second = await takeOverOnCopy(old);
  await on(old).onAdvance.reopen(bill.billId);
  await off("Wine")(old, bill.billId);
  await dayClose(old, 1);
  await takeOffPlate(second, bill.billId);
  const now = await takeOverOnCopy(second, "M");
  await answerNotPaid(now, bill.billId);
  await giveCash({ now, ...bill }, "5.00");
  if (isOpen(now, bill.billId)) on(now).ok(await on(now).onAdvance.close(bill.billId));
  await comesBack(old, now, daysOn(1));
  expect(await offered({ now, billId: bill.billId })).toEqual(all("10.00"));
});

it("asks for nothing on a reopened bill whose money went back twice before", async () => {
  const { now, billId, cashId } = await bothCorrected({ ...plateOff, back: "5.00" });
  // Refunded here a second time, as a box without this rule allowed.
  const { settled, onAdvance, ok } = on(now);
  ok(await settled.refund(billId, cashId, "5.00"));
  await onAdvance.reopen(billId);
  expect(await onAdvance.balance(billId)).toMatchObject({ outstanding: "0.00", overpaid: "0.00" });
});

it("counts once what the box before last took off too, on a third box", async () => {
  const old = await provisionOldBox(main.db);
  const bill = await paidTable(old, CASH);
  await takeOffPlate(old, bill.billId);
  const second = await takeOverOnCopy(old);
  await dayClose(old, 1);
  await answerNotPaid(second, bill.billId);
  await giveCash({ now: second, ...bill }, "5.00");
  if (isOpen(second, bill.billId)) on(second).ok(await on(second).onAdvance.close(bill.billId));
  const now = await takeOverOnCopy(second, "M");
  await comesBack(old, now, daysOn(1));
  expect(await offered({ now, billId: bill.billId })).toEqual(all("0.00"));
});

/** A set menu's Wine taken off before the copy, its 4.00 given back off the first of two payments
 * once both boxes had closed the bill, and the old box's records back. */
async function menuOnBoth() {
  const old = await provisionOldBox(main.db);
  await putOnSetMenu(old);
  const billId = await on(old).advances.seated(...MENU.dishes);
  const cashId = await on(old).settled.pay(billId, "cash", "8.00");
  const otherId = await on(old).settled.pay(billId, "cash", "16.00");
  await on(old).onAdvance.reopen(billId);
  await offLine("Wine")(old, billId);
  const now = await takeOverOnCopy(old);
  await dayClose(old, 1);
  await answerNotPaid(now, billId);
  await giveCash({ now, billId, cashId }, "4.00");
  if (isOpen(now, billId)) on(now).ok(await on(now).onAdvance.close(billId));
  await comesBack(old, now, daysOn(1));
  expect(await offered({ now, billId })).toEqual(all("0.00"));
  return { now, billId, otherId };
}

it.each([
  ["another emergency switch", "emergency"],
  ["a planned handover to the repaired box", "controlled"],
] as const)("does not pay the same money again after %s", async (_, scenario) => {
  const { now, billId, otherId } = await menuOnBoth();
  const third = await takeOverOnCopy(now, "M", scenario);
  const refund = await on(third).settled.refund(billId, otherId, "4.00", { overpaid: true });
  expect.soft(refund).toMatchObject({ status: 409, json: { code: "bill.overpaid_changed" } });
  expect.soft((await keepAsTip(third, billId, "4.00")).status).toBe(409);
  expect(given(third)).toEqual([{ applied_amount: 400 }]);
  expect(await offered({ now: third, billId })).toEqual(all("0.00"));
});

it("counts once a bill the next box closed, still open when it was handed over", async () => {
  const old = await provisionOldBox(main.db);
  const bill = await paidTable(old, MENU);
  await on(old).onAdvance.reopen(bill.billId);
  await offLine("Wine")(old, bill.billId);
  const second = await takeOverOnCopy(old);
  await dayClose(old, 1);
  await answerNotPaid(second, bill.billId);
  const now = await takeOverOnCopy(second, "M", "controlled");
  await giveCash({ now, ...bill }, "4.00");
  if (isOpen(now, bill.billId)) on(now).ok(await on(now).onAdvance.close(bill.billId));
  await comesBack(old, now, daysOn(1));
  expect(await offered({ now, ...bill })).toEqual(all("0.00"));
});

// The second switch's fingerprint of the bill says nothing about the first switch's copy.
it("still offers different changes on a bill paid at the first switch and open at the second", async () => {
  const old = await provisionOldBox(main.db);
  const bill = await paidTable(old, CASH);
  await on(old).onAdvance.reopen(bill.billId);
  on(old).ok(await on(old).onAdvance.close(bill.billId, "unchanged"));
  const second = await takeOverOnCopy(old);
  await on(old).onAdvance.reopen(bill.billId);
  await off("Wine")(old, bill.billId);
  await dayClose(old, 1);
  await takeOffPlate(second, bill.billId);
  await giveCash({ now: second, ...bill }, "5.00");
  if (isOpen(second, bill.billId)) on(second).ok(await on(second).onAdvance.close(bill.billId));
  await on(second).onAdvance.reopen(bill.billId);
  const now = await takeOverOnCopy(second, "M");
  await answerNotPaid(now, bill.billId);
  on(now).ok(await on(now).onAdvance.close(bill.billId, "unchanged"));
  await comesBack(old, now, daysOn(1));
  expect(await offered({ now, ...bill })).toEqual(all("10.00"));
});

it("does not count as filed twice what the old box filed before the copy", async () => {
  const old = await provisionOldBox(main.db);
  const bill = await paidTable(old, MENU);
  await on(old).onAdvance.reopen(bill.billId);
  await offLine("Wine")(old, bill.billId);
  await giveCash({ now: old, ...bill }, "4.00");
  if (isOpen(old, bill.billId)) on(old).ok(await on(old).onAdvance.close(bill.billId));
  await on(old).onAdvance.reopen(bill.billId);
  const now = await takeOverOnCopy(old);
  await offLine("Salad bowl")(old, bill.billId);
  await dayClose(old, 1);
  await answerNotPaid(now, bill.billId);
  on(now).ok(await on(now).onAdvance.close(bill.billId, "unchanged"));
  await comesBack(old, now, daysOn(1));
  expect(await offered({ now, ...bill })).toEqual(all("20.00"));
});
