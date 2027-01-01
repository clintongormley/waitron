import { sql } from "drizzle-orm";
import { expect, it, vi } from "vitest";
import { readVenueClock } from "@waitron/db";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { manifestSets, migrationOptionsFor } from "@waitron/migrations";
import { addDay, businessDayAt } from "@waitron/shared";
import { isLeftUnpaid } from "./bill-reopen-state.js";
import { keptClosedByBox } from "./closed-by-box.js";
import { correctReceiptsTakingOffTooMuch } from "./copied-bill-return.js";
import { listOrders } from "./orders-list.js";
import { seatedWithOneHeld } from "./testing/added-dish.js";
import type { AdvanceVenue } from "./testing/advance-bills.js";
import { cashPayment, inTx, seatedWith, send, takeContribution } from "./testing/bill-venue.js";
import { add, money, papersOut, print, reopen, steps, type Step } from "./testing/bill-steps.js";
import { REASONS } from "./testing/adjustment-venue.js";
import { cancelBillOnTill } from "./testing/cancel-bill.js";
import { cancelItemHttp, reasonIdOf } from "./testing/cancel-line.js";
import { newDayCloseJob } from "./testing/day-close-job.js";
import { dayCloseReopenedSteps } from "./testing/day-close-reopened-steps.js";
import { sentCounterOrder } from "./testing/exactly-paid-fixture.js";
import { markServedAtTable, serveLine, unserveLine } from "./testing/serve-line.js";
import { dishesOf, payInCash, printBill } from "./testing/split-after-print-fixture.js";
import {
  answerNotPaid,
  provisionOldBox,
  returnedTo,
  standInAgency,
  takeOverOnCopy,
} from "./testing/taken-over-box.js";
import { testTradingAdmission } from "./testing/trading-admission.js";
import "./errors.js";

const main = useVenueDb({
  migrations: migrationOptionsFor(manifestSets(), null),
  timeoutMs: 120_000,
});

const on = (box: AdvanceVenue) => dayCloseReopenedSteps(() => box);

/** The day close of the `nth` night from now. */
async function night(box: AdvanceVenue, nth: number) {
  const job = newDayCloseJob(box.venue, { at: new Date(Date.now() + nth * 86_400_000) });
  expect(await job.pass()).toBeNull();
  papersOut(box);
}

/** What stands once every record is filed: what the tax agency holds, what Pay says, whether the bill
 * is left unpaid, how often it was left, and its rows among the unpaid bills and in the list of what
 * the nights closed. */
async function stands(box: AdvanceVenue, billId: string, agency = standInAgency()) {
  await agency.file(box);
  const { app, cookie, db } = box.venue;
  const query = "q=&page=0&sort=openedAt&direction=descending&owed=true";
  const unpaid = await send(app, cookie, "GET", `/api/bills?${query}`);
  const { rows } = unpaid.json as { rows: { workingOrderId: string }[] };
  const pay = await money(box, billId);
  return inTx(box.venue, async (tx) => {
    const clock = await readVenueClock(tx);
    const today = businessDayAt(clock, new Date());
    const nights = await listOrders(tx, {
      ...{ ids: [billId], limit: 9, scope: "all", status: "all", credited: false },
      ...keptClosedByBox({ from: addDay(today, -1), to: addDay(today, 5), ...clock }),
    });
    return {
      held: agency.holds(box),
      pay,
      left: await isLeftUnpaid(tx, billId),
      times: db.all(sql`select id from unpaid_departures where working_order_id = ${billId}`)
        .length,
      unpaidList: rows.filter(({ workingOrderId }) => workingOrderId === billId).length,
      nightList: nights.rows.length,
    };
  });
}

const allOff: Step = async (box, billId) => {
  for (const [dish, price] of [
    ["Octopus", "20.00"],
    ["Croquettes", "10.00"],
  ] as const)
    on(box).ok(await on(box).settled.discountDish(billId, dish, price));
};

async function leftAtNight() {
  const box = await provisionOldBox(main.db);
  const { tabId: billId } = await on(box).printedUnpaid();
  await night(box, 1);
  return { box, billId };
}

it("left unpaid, reopened and paid: closes as paid and is no longer listed as unpaid", async () => {
  const { box, billId } = await leftAtNight();
  const agency = standInAgency();
  expect(await stands(box, billId, agency)).toEqual({
    held: "30.00",
    pay: "placed 30.00, 30.00 owed, 0.00 over",
    left: true,
    times: 1,
    unpaidList: 1,
    nightList: 1,
  });
  await reopen(box, billId);
  await payInCash(box.venue, billId, "30.00");
  expect(await stands(box, billId, agency)).toEqual({
    held: "30.00",
    pay: "settled 30.00, 0.00 owed, 0.00 over",
    left: false,
    times: 1,
    unpaidList: 0,
    nightList: 1,
  });
});

it("left unpaid, paid, then €10.00 given back: takes no money until reopened, and €10.00 closes it, filing nothing", async () => {
  const { box, billId } = await leftAtNight();
  const { settled, everythingFiled, ok } = on(box);
  const cardId = await settled.pay(billId, "card", "30.00");
  ok(await settled.refund(billId, cardId, "10.00"));
  const owing = "settled 30.00, 10.00 owed, 0.00 over";
  expect(await money(box, billId)).toBe(owing);
  const [before] = everythingFiled() as Record<string, number>[];

  await expect(settled.pay(billId, "cash", "10.00")).rejects.toThrow("working_order.not_open");
  expect(await money(box, billId)).toBe(owing);

  await reopen(box, billId);
  await settled.pay(billId, "cash", "10.00");
  const { sales, records } = before!;
  expect(everythingFiled()).toMatchObject([{ sales, records, reopened: 0 }]);
  expect(await stands(box, billId)).toMatchObject({
    held: "30.00",
    pay: "settled 30.00, 0.00 owed, 0.00 over",
    left: false,
    unpaidList: 0,
  });
});

it("left unpaid and reopened: the next night leaves it again, once in each list", async () => {
  const { box, billId } = await leftAtNight();
  await reopen(box, billId);
  await night(box, 2);
  expect(await stands(box, billId)).toEqual({
    held: "30.00",
    pay: "placed 30.00, 30.00 owed, 0.00 over",
    left: true,
    times: 2,
    unpaidList: 1,
    nightList: 1,
  });
});

it("on a box that never switched, left unpaid, reopened unchanged and closed again: files nothing new, and the next night leaves it again", async () => {
  const { box, billId } = await leftAtNight();
  const agency = standInAgency();
  const { sales, records } = on(box).everythingFiled()[0] as Record<string, number>;
  await reopen(box, billId);
  await print(box, billId);
  expect(on(box).everythingFiled()).toMatchObject([{ sales, records, reopened: 0 }]);
  expect(await stands(box, billId, agency)).toEqual({
    held: "30.00",
    pay: "placed 30.00, 30.00 owed, 0.00 over",
    left: false,
    times: 1,
    unpaidList: 0,
    nightList: 1,
  });
  await night(box, 2);
  expect(on(box).everythingFiled()).toMatchObject([{ sales, records, reopened: 0 }]);
  expect(await stands(box, billId, agency)).toEqual({
    held: "30.00",
    pay: "placed 30.00, 30.00 owed, 0.00 over",
    left: true,
    times: 2,
    unpaidList: 1,
    nightList: 1,
  });
});

const cancellable = async ({ venue }: AdvanceVenue, billId: string) =>
  "cancellable" in (await send(venue.app, venue.cookie, "GET", `/api/bills/${billId}`)).json;

const keepCharge =
  (dish: string, quantity?: string): Step =>
  async ({ venue }, billId) => {
    const { lineNo } = (await dishesOf(venue, billId)).find(({ name }) => name === dish)!;
    const answer = await cancelItemHttp(
      venue.db,
      venue.app,
      venue.cookie,
      billId,
      lineNo,
      quantity,
      {
        outcome: "keep_charge",
        preparationStarted: true,
        reasonId: await inTx(venue, (tx) => reasonIdOf(tx, REASONS.houseVoid)),
        approver: { personId: venue.adminId, pin: "1234" },
      },
    );
    expect(answer.status, JSON.stringify(answer.json)).toBe(200);
  };

/** Reopens the bill while the clock reads `seconds` late, or early when negative. */
const reopenWithClock =
  (seconds: number): Step =>
  async (box, billId) => {
    vi.setSystemTime(Date.now() + seconds * 1000);
    try {
      await reopen(box, billId);
    } finally {
      vi.useRealTimers();
    }
  };

/** Cancel bill is neither offered nor taken. */
async function expectNoCancel(box: AdvanceVenue, billId: string) {
  const { venue } = box;
  expect(await cancellable(box, billId)).toBe(false);
  const override = { personId: venue.adminId, pin: "1234" };
  expect(await cancelBillOnTill(venue, billId, { override })).toMatchObject({
    status: 409,
    json: { code: "bill.nothing_outstanding" },
  });
}

it.each([
  ["", reopen],
  [" while the clock had stepped back", reopenWithClock(-10)],
])(
  "nothing served, left unpaid, reopened%s and a dish taken off with its charge kept: the bill still owes it, and Cancel bill is neither offered nor taken",
  async (_when, reopening) => {
    const box = await provisionOldBox(main.db);
    const { tabId: billId } = await on(box).printedUnpaid("unserved");
    await night(box, 1);
    expect(await cancellable(box, billId)).toBe(true);
    await reopening(box, billId);
    await keepCharge("Croquettes")(box, billId);
    await night(box, 2);

    await expectNoCancel(box, billId);
    expect(await stands(box, billId)).toEqual({
      held: "30.00",
      pay: "placed 30.00, 30.00 owed, 0.00 over",
      left: true,
      times: 2,
      unpaidList: 1,
      nightList: 1,
    });
  },
);

it.each([
  ["", reopen],
  [" before the clock steps back", reopenWithClock(10)],
  [" while the clock had stepped back", reopenWithClock(-10)],
])(
  "left unpaid by a person, reopened by them%s and a dish they add taken off with its charge kept: no Cancel bill after the night",
  async (_when, reopening) => {
    const box = await provisionOldBox(main.db);
    const { venue } = box;
    const { tabId: billId } = await seatedWith(venue, "Octopus", "Croquettes", "Small beer");
    await on(box).moveToNewBill(billId, 3);
    await inTx(venue, (tx) => serveLine(tx, venue.cfg, billId, 1));
    await KINDS["a table with another bill open"]!.leave(box, billId);
    await reopening(box, billId);
    await inTx(venue, (tx) => unserveLine(tx, venue.cfg, billId, 1));
    await add("Small plate")(box, billId);
    await keepCharge("Small plate")(box, billId);
    expect(
      venue.db.all(sql`select distinct d.recorded_by = c.actor_id as same
        from unpaid_departures d join working_order_lines l on l.working_order_id = d.working_order_id
        join line_service_cancellations c on c.line_id = l.id where l.working_order_id = ${billId}`),
    ).toEqual([{ same: 1 }]);
    await night(box, 2);

    await expectNoCancel(box, billId);
  },
);

it("one of two measures taken off with its charge kept, the other stopped when a person left the bill, then reopened: no Cancel bill after the night", async () => {
  const box = await provisionOldBox(main.db);
  const { venue } = box;
  const { tabId: billId } = await seatedWith(venue, "Octopus", "Croquettes", "Small beer");
  await on(box).moveToNewBill(billId, 3);
  // A dish sold by a measure keeps one row for its whole quantity.
  venue.db.run(sql`update working_order_lines set quantity = 2000, line_total = 2000
    where working_order_id = ${billId} and name = 'Croquettes'`);
  venue.db.run(sql`update ticket_items set quantity = 2000 where working_order_line_id in
    (select id from working_order_lines where working_order_id = ${billId} and name = 'Croquettes')`);
  await keepCharge("Croquettes", "1")(box, billId);
  await KINDS["a table with another bill open"]!.leave(box, billId);
  expect(
    venue.db.all(sql`select c.quantity from line_service_cancellations c
      join working_order_lines l on l.id = c.line_id
      where l.working_order_id = ${billId} and l.name = 'Croquettes'`),
  ).toEqual([{ quantity: 2000 }]);
  await reopen(box, billId);
  await night(box, 2);

  await expectNoCancel(box, billId);
  expect(await stands(box, billId)).toMatchObject({ held: "40.00", left: true, times: 2 });
});

it("a dish the night took off as never sent, a moment before leaving the bill: does not count as charged, and Cancel bill is offered", async () => {
  const box = await provisionOldBox(main.db);
  const { venue } = box;
  const { tabId: billId } = await seatedWithOneHeld(venue, ["Octopus"], "Croquettes");
  await printed(box, billId);
  await night(box, 1);
  expect(await cancellable(box, billId)).toBe(true);
});

it("Bills offers to reopen a bill left unpaid, of a table or of the Counter, and still offers Cancel bill after a second night", async () => {
  const box = await provisionOldBox(main.db);
  const { venue } = box;
  const { tabId } = await on(box).printedUnpaid("unserved");
  const counter = await sentCounterOrder(venue, venue.zoneId, ["Octopus"]);
  markServedAtTable(venue, counter);
  const offers = async (billId: string) => {
    const get = async (path: string) => (await send(venue.app, venue.cookie, "GET", path)).json;
    const { mayReopen } = await get(`/api/working-orders/${billId}/reopening`);
    return { mayReopen, cancel: "cancellable" in (await get(`/api/bills/${billId}`)) };
  };
  await night(box, 1);
  expect(await offers(tabId)).toEqual({ mayReopen: true, cancel: true });
  expect(await offers(counter)).toEqual({ mayReopen: true, cancel: false });
  for (const billId of [tabId, counter]) await reopen(box, billId);
  await night(box, 2);
  expect(await offers(tabId)).toEqual({ mayReopen: true, cancel: true });
  expect(await offers(counter)).toEqual({ mayReopen: true, cancel: false });
});

interface Kind {
  /** The bill as the old box holds it at the switch. */
  open(old: AdvanceVenue): Promise<string>;
  /** Closes it unpaid here. */
  leave: Step;
  served?: false;
}
const atNight: Step = (box) => night(box, 1);
const printed: Step = async (box, billId) => {
  const partyId = on(box).partyOf(billId);
  on(box).ok(await printBill(box.venue, { partyId }, billId, true));
  papersOut(box);
};
const atTable = async (old: AdvanceVenue) =>
  (await seatedWith(old.venue, "Octopus", "Croquettes")).tabId;
const KINDS: Record<string, Kind> = {
  "a table with another bill open": {
    async open(old) {
      const { tabId } = await seatedWith(old.venue, "Octopus", "Croquettes", "Small beer");
      await on(old).moveToNewBill(tabId, 3);
      return tabId;
    },
    async leave(box, billId) {
      await printed(box, billId);
      on(box).ok(await on(box).settled.leaveUnpaid(on(box).partyOf(billId), billId));
    },
  },
  "a finished table": { open: atTable, leave: atNight },
  "a Counter order": {
    open: ({ venue }) => sentCounterOrder(venue, venue.zoneId, ["Octopus", "Croquettes"]),
    leave: atNight,
  },
  "dishes never served": { open: atTable, leave: steps(printed, atNight), served: false },
};

it.each(Object.keys(KINDS).flatMap((kind) => ["0.00", "10.00"].map((before) => [kind, before])))(
  "paid on the old box and closed unpaid here, %s, %s paid before the switch",
  async (kind, before) => {
    const { open, leave, served } = KINDS[kind]!;
    const old = await provisionOldBox(main.db);
    const billId = await open(old);
    if (served !== false) markServedAtTable(old.venue, billId);
    if (before !== "0.00") await takeContribution(old.venue, billId, before, {});
    const box = await takeOverOnCopy(old);
    on(old).ok(await cashPayment(old.venue, old.venue.cookie, billId, "30.00"));
    await answerNotPaid(box, billId);
    await leave(box, billId);
    await returnedTo(box, old);
    const agency = standInAgency();
    // A bill staff recorded as unpaid was not closed by a night.
    const nightList = leave === KINDS["a table with another bill open"]!.leave ? 0 : 1;
    expect(await stands(box, billId, agency)).toEqual({
      held: "60.00",
      pay: "placed 30.00, 30.00 owed, 0.00 over",
      left: true,
      times: 1,
      unpaidList: 1,
      nightList,
    });

    await reopen(box, billId);
    await allOff(box, billId);
    expect(await money(box, billId)).toBe("open 0.00, 0.00 owed, 0.00 over");
    await print(box, billId);
    const closed = {
      held: "30.00",
      pay: "settled 0.00, 0.00 owed, 0.00 over",
      left: false,
      times: 1,
      unpaidList: 0,
      nightList,
    };
    expect(await stands(box, billId, agency)).toEqual(closed);
    await night(box, 2);
    expect(await stands(box, billId, agency)).toEqual(closed);
  },
);

it("the box corrects a bill already left unpaid: it still reads as left unpaid", async () => {
  const old = await provisionOldBox(main.db);
  const billId = await on(old).advances.seated("Salad bowl", "Wine");
  const deposit = await on(old).advances.advance(billId, "10.00");
  const box = await takeOverOnCopy(old);
  await answerNotPaid(box, billId);
  markServedAtTable(box.venue, billId);
  await night(box, 1);
  const agency = standInAgency();
  const left = {
    held: "30.00",
    pay: "placed 30.00, 20.00 owed, 0.00 over",
    left: true,
    times: 1,
    unpaidList: 1,
    nightList: 1,
  };
  expect(await stands(box, billId, agency)).toEqual(left);

  await on(old).advances.giveBack(deposit, "10.00");
  await returnedTo(box, old);
  await inTx(box.venue, (tx) =>
    correctReceiptsTakingOffTooMuch(
      tx,
      { ...box.venue, admission: testTradingAdmission() },
      box.venue.cfg,
    ),
  );
  papersOut(box);

  expect(on(box).reopeningOf(billId)).toMatchObject({ how: "day_close", closedBy: null });
  expect(await stands(box, billId, agency)).toEqual({
    ...left,
    pay: "placed 30.00, 30.00 owed, 0.00 over",
  });
});
