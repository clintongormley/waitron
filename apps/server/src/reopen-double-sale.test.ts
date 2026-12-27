import { randomUUID } from "node:crypto";
import { sql } from "drizzle-orm";
import { expect, it } from "vitest";
import { invoiceSeries, readVenueClock, saleVoids } from "@waitron/db";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { manifestSets, migrationOptionsFor } from "@waitron/migrations";
import { computeDailyClose, computeVatReturn } from "@waitron/reporting";
import { createServiceZone, replaceZoneClosedWeek, VENUE_SERVICE } from "@waitron/venue-service";
import { readBillEditState } from "./bill-editing.js";
import { outstandingBills } from "./overpaid-bills.js";
import type { AdvanceVenue } from "./testing/advance-bills.js";
import { cashPayment, inTx, seatedWith, send, takeContribution } from "./testing/bill-venue.js";
import * as cancelling from "./testing/cancel-line.js";
import { newDayCloseJob } from "./testing/day-close-job.js";
import { dayCloseReopenedSteps } from "./testing/day-close-reopened-steps.js";
import * as sale from "./testing/full-invoice-give-back.js";
import { createTable } from "./testing/live-table.js";
import { placeOrder } from "./testing/order-writer-fixture.js";
import { markServedAtTable } from "./testing/serve-line.js";
import {
  dishesOf,
  printBill,
  revisionOf,
  serve,
  split,
} from "./testing/split-after-print-fixture.js";
import {
  answerNotPaid,
  provisionOldBox,
  returnedTo,
  standInAgency,
  takeOverOnCopy,
} from "./testing/taken-over-box.js";
import { testTradingAdmission } from "./testing/trading-admission.js";
import { parkOrder } from "./working-order-open.js";
import "./errors.js";

const main = useVenueDb({
  migrations: migrationOptionsFor(manifestSets(), null),
  timeoutMs: 120_000,
});

interface Bill {
  counter?: true;
  /** Seated at a table, then moved to the Counter. */
  moved?: true;
  dishes?: string[];
  /** No dish is marked served. */
  unserved?: true;
  /** Paid before the switch; 10.00 in cash unless said. */
  before?: null | { method?: "card"; tip?: string; ownReceipt?: true };
  /** The old box makes its receipt a full invoice, or is asked for one before the guests pay. */
  oldFull?: "after" | "before";
  /** The old box gives this much of its receipt back. */
  oldBack?: string;
  oldSells?: false;
  /** This box makes its receipt a full invoice. */
  fullHere?: true;
  returned?: false;
  refused?: true;
}
interface Double {
  now: AdvanceVenue;
  old: AdvanceVenue;
  id: string;
  agency: () => Promise<string>;
}

const PIN = (b: AdvanceVenue) => ({ personId: b.venue.adminId, pin: "1234" });
const post = (b: AdvanceVenue, path: string, body: unknown) =>
  send(b.venue.app, b.venue.cookie, "POST", path, body);
const read = async (b: AdvanceVenue, path: string) =>
  (await send(b.venue.app, b.venue.cookie, "GET", path)).json;
const saleOn = ({ venue }: AdvanceVenue, id: string) =>
  venue.db.get<{ id: string }>(sql`select id from sales where working_order_id = ${id}`)!.id;
const statusOf = ({ venue }: AdvanceVenue, id: string) =>
  venue.db.get<{ status: string }>(sql`select status from working_orders where id = ${id}`)!.status;
const offered = async (b: AdvanceVenue, id: string) =>
  (await read(b, `/api/bills/${id}`)).partyClosed === true;

async function dayCloses(b: AdvanceVenue, later = -1_800_000) {
  const { at } = await dayCloseReopenedSteps(() => b).nextDayClose();
  await newDayCloseJob(b.venue, { at: new Date(at.getTime() + later) }).pass();
}
const nextDayCloses = (b: AdvanceVenue) => dayCloses(b, 86_400_000);

async function counterOrder({ venue }: AdvanceVenue, dishes: string[]) {
  const id = randomUUID();
  const { db, cfg, backend, clock, zoneId, operatorId } = venue;
  const deps = { db, cfg, backend, clock, admission: testTradingAdmission() };
  const lines = dishes.map((dish) => ({ menuItemId: venue.offerFor(dish), quantity: "1" }));
  await parkOrder(deps, cfg, { id, lines, zoneId, operatorId });
  await placeOrder(deps, cfg, id, operatorId);
  return id;
}

async function opened(old: AdvanceVenue, bill: Bill): Promise<string> {
  const dishes = bill.dishes ?? ["Octopus", "Croquettes"];
  if (bill.counter) {
    const id = await counterOrder(old, dishes);
    if (!bill.unserved) markServedAtTable(old.venue, id);
    return id;
  }
  const party = await seatedWith(old.venue, ...dishes);
  const id = party.tabId;
  if (!bill.unserved) await serve(old.venue, party, id);
  if (bill.moved) {
    const moved = await post(old, `/api/bills/${id}/move`, {
      to: { counter: { zoneId: null } },
      expectedPartyRevision: revisionOf(old.venue, party.partyId),
      expectedEdits: [await inTx(old.venue, (tx) => readBillEditState(tx, id))],
    });
    expect(moved.status, JSON.stringify(moved.json)).toBe(200);
  }
  return id;
}

async function oldBoxSells(old: AdvanceVenue, id: string, bill: Bill) {
  const { venue } = old;
  if (bill.oldFull === "before") await sale.chooseFullInvoice(venue, id);
  expect((await cashPayment(venue, venue.cookie, id, "30.00")).status).toBe(200);
  let saleId = saleOn(old, id);
  if (bill.oldFull === "after")
    saleId = (await sale.makeFullInvoice(venue.app, venue.cookie, saleId)).invoiceSaleId;
  if (bill.oldBack === undefined) return;
  const reason = await inTx(venue, (tx) => cancelling.reasonIdOf(tx, cancelling.GIVE_AWAY_REASON));
  const ask = sale.ask("goodwill", bill.oldBack, { way: "cash" });
  const body = await sale.giveBackBody(venue, venue.cookie, saleId, ask, reason);
  const back = await post(old, `/api/transactions/${saleId}/give-back`, {
    ...body,
    override: PIN(old),
  });
  expect(back.status, JSON.stringify(back.json)).toBe(200);
}

/** A bill both boxes sold: the old box to its guests, this one at its day close, left unpaid. */
async function soldTwice(bill: Bill): Promise<Double> {
  const agency = standInAgency();
  const old = await provisionOldBox(main.db);
  const id = await opened(old, bill);
  const { before = {} } = bill;
  if (before !== null) await takeContribution(old.venue, id, "10.00", before);
  const now = await takeOverOnCopy(old);
  const { nodeId } = now.venue.cfg;
  await now.venue.db.insert(invoiceSeries).values({ nodeId, code: "NX", purpose: "full" });
  if (bill.oldSells !== false) await oldBoxSells(old, id, bill);
  if (bill.refused) agency.refuse(old, saleOn(old, id));
  await answerNotPaid(now, id);
  await dayCloses(now);
  expect(statusOf(now, id)).toBe("placed");
  if (bill.fullHere) await sale.makeFullInvoice(now.venue.app, now.venue.cookie, saleOn(now, id));
  if (bill.returned !== false) await returnedTo(now, old);
  const holds = async () => {
    await agency.file(now);
    return agency.holds(now);
  };
  return { now, old, id, agency: holds };
}

const COUNTER = ({ venue }: AdvanceVenue) => ({ counter: { zoneId: venue.zoneId } });
const freeTable = ({ venue: { zoneId, ...venue } }: AdvanceVenue) =>
  inTx(venue, async (tx) => ({ tableId: (await createTable(tx, { label: "Free", zoneId })).id }));
const reopen = async (b: AdvanceVenue, id: string, to: object = COUNTER(b), confirmed = {}) =>
  split(b.venue, id, b.venue.cookie, b.venue.app, { to, expectedEdits: [], ...confirmed });
async function reopened(b: AdvanceVenue, id: string, to?: object, confirmed?: object) {
  const { status, json } = await reopen(b, id, to, confirmed);
  expect(status, JSON.stringify(json)).toBe(200);
  return json.billId as string;
}

/** Cancels one dish of the bill, with a manager's approval unless `alone`. */
async function takeOff({ venue }: AdvanceVenue, id: string, lineNo: number, alone = false) {
  return cancelling.cancelItemHttp(venue.db, venue.app, venue.cookie, id, lineNo, undefined, {
    closeConfirmed: true,
    reasonId: await inTx(venue, cancelling.cancelReasonId),
    ...(!alone && { approver: { personId: venue.adminId, pin: "1234" } }),
  });
}
async function emptied(b: AdvanceVenue, id: string, but = "none") {
  for (const { name, lineNo } of await dishesOf(b.venue, id))
    if (name !== but) expect((await takeOff(b, id, lineNo)).status).toBe(200);
}
async function emptiedTogether(b: AdvanceVenue, id: string) {
  const { db } = b.venue;
  const dishes = (await dishesOf(b.venue, id)).map((dish) => dish.id);
  const { path, body } = await cancelling.cancelItemsRequest(db, id, dishes, {
    reasonId: await inTx(b.venue, cancelling.cancelReasonId),
    approver: PIN(b),
    closeConfirmed: true,
  });
  const { status, json } = await post(b, path, body);
  expect(status, JSON.stringify(json)).toBe(200);
}

/** What the daily reports, the monthly VAT returns and the takings come to over the days around. */
async function reported({ venue }: AdvanceVenue) {
  return inTx(venue, async (tx) => {
    const clock = await readVenueClock(tx);
    const at = (days: number) => new Date(Date.now() + days * 86_400_000);
    const out = { sales: 0, vat: 0, takings: 0, tips: 0 };
    for (let days = -2; days <= 5; days++) {
      const { vat, cash } = await computeDailyClose(tx, {
        businessDay: at(days).toISOString().slice(0, 10),
        timeZone: clock.timeZone,
        dayCutover: clock.dayCutover,
        cutoverChanges: [],
      });
      out.sales += Number(vat.grossTotal);
      out.takings += Number(cash.tenderTotal);
      out.tips += Number(cash.tipTotal);
    }
    for (const month of new Set([at(-2), at(5)].map((day) => day.toISOString().slice(0, 7)))) {
      const [year, number] = month.split("-").map(Number);
      const period = { kind: "month" as const, month: number! };
      const { baseTotal, taxTotal } = await computeVatReturn(tx, { year: year!, period });
      out.vat += Number(baseTotal) + Number(taxTotal);
    }
    const offers = await outstandingBills(tx, clock, at(5));
    return { ...out, offeredBack: offers.length };
  });
}

const RIGHT = { sales: 30, vat: 30, takings: 30, tips: 0, offeredBack: 0 };
const card = { method: "card", tip: "2.00" } as const;
const both = (name: string, bill: Bill): [string, Bill][] => [
  [`a table's bill, ${name}`, bill],
  [`a Counter order, ${name}`, { ...bill, counter: true }],
];

it.each<[string, Bill]>([
  ...both("10.00 paid before in cash", {}),
  ...both("10.00 and a 2.00 tip paid before by card", { before: card }),
  ...both("dishes never marked served", { unserved: true }),
  ...both("a full invoice made here", { fullHere: true }),
  ...both("a full invoice made on the old box", { oldFull: "after" }),
  ...both("a full invoice asked for on the old box before paying", { oldFull: "before" }),
  ["a Counter order moved from a table, nothing paid before", { moved: true, before: null }],
])("puts right %s: 60.00 filed, then 30.00", async (_name, bill) => {
  const { now, id, agency } = await soldTwice(bill);
  expect(await agency()).toBe("60.00");
  expect(await offered(now, id)).toBe(true);
  const next = await reopened(now, id);
  expect(await agency()).toBe("30.00");
  await emptied(now, next);
  await nextDayCloses(now);
  expect(await agency()).toBe("30.00");
  const tipped = bill.before === card && { takings: 32, tips: 2 };
  expect(await reported(now)).toEqual({ ...RIGHT, ...tipped });
});

it.each(both("onto a free table", {}))("cancels all the dishes together: %s", async (_n, bill) => {
  const { now, id, agency } = await soldTwice(bill);
  const next = await reopened(now, id, await freeTable(now));
  await emptiedTogether(now, next);
  await nextDayCloses(now);
  expect(await agency()).toBe("30.00");
  expect(await reported(now)).toEqual(RIGHT);
});

it("keeps 25.00 where the old box gave 5.00 back", async () => {
  const { now, id, agency } = await soldTwice({ counter: true, oldBack: "5.00" });
  expect(await agency()).toBe("55.00");
  await emptied(now, await reopened(now, id));
  await nextDayCloses(now);
  expect(await agency()).toBe("25.00");
});

it.each(both("a dish forgotten", {}))("reopens again: %s", async (_name, bill) => {
  const { now, id, agency } = await soldTwice(bill);
  const next = await reopened(now, id);
  await emptied(now, next, "Octopus");
  await nextDayCloses(now);
  expect(await agency()).toBe("50.00");
  expect(await reported(now)).toEqual({ ...RIGHT, sales: 50, vat: 50 });
  expect(await offered(now, next)).toBe(true);
  await emptied(now, await reopened(now, next));
  await nextDayCloses(now);
  expect(await agency()).toBe("30.00");
});

it("asks about a dish still in the kitchen of a table that is still open", async () => {
  const old = await provisionOldBox(main.db);
  const party = await seatedWith(old.venue, "Octopus", "Croquettes");
  const id = party.tabId;
  await serve(old.venue, party, id, "Octopus");
  const now = await takeOverOnCopy(old);
  expect((await cashPayment(old.venue, old.venue.cookie, id, "30.00")).status).toBe(200);
  await answerNotPaid(now, id);
  expect((await printBill(now.venue, party, id, true)).status).toBe(200);
  await returnedTo(now, old);
  const kitchen = () => now.venue.db.all(sql`select state, quantity from ticket_items order by id`);
  const cooking = kitchen();
  const refused = await split(now.venue, id, now.venue.cookie, now.venue.app);
  expect(refused.json).toMatchObject({ code: "bill.unserved_dishes" });
  expect(kitchen()).toEqual(cooking);
});

it.each<[string, Bill]>([
  ["the old box's records are not back", { returned: false }],
  ["the old box never sold it", { oldSells: false }],
  ["the old box gave all its money back", { oldBack: "30.00" }],
  ["the same, on a full invoice", { oldBack: "30.00", oldFull: "after" }],
])("does not offer or reopen a Counter order: %s", async (_name, bill) => {
  const { now, id, agency } = await soldTwice({ ...bill, counter: true });
  const held = await agency();
  expect(await offered(now, id)).toBe(false);
  expect(await reopen(now, id)).toMatchObject({ status: 409, json: { code: "bill.not_at_table" } });
  expect(await agency()).toBe(held);
});

it("does not reopen a Counter order whose old receipt was cancelled", async () => {
  const { now, old, id } = await soldTwice({ counter: true });
  await now.venue.db.insert(saleVoids).values({
    saleId: saleOn(old, id),
    reason: "Duplicate",
    voidedBy: now.venue.adminId,
    voidedAt: new Date().toISOString(),
  });
  expect(await offered(now, id)).toBe(false);
  expect((await reopen(now, id)).json.code).toBe("bill.not_at_table");
});

it("names Reopen bill where the deposit on a Counter order sold twice is refunded", async () => {
  const { now, id } = await soldTwice({ counter: true, before: { ownReceipt: true } });
  const { settled } = dayCloseReopenedSteps(() => now);
  const { id: deposit } = now.venue.db.get<{ id: string }>(sql`select id from bill_payments`)!;
  expect((await settled.refund(id, deposit, "10.00")).json).toMatchObject({
    code: "advance.taken_off_final_invoice",
    params: { reopenBill: true },
  });
});

it("takes a Counter order to the counter staff choose, once they confirm it is closed", async () => {
  const { now, id, agency } = await soldTwice({ counter: true });
  const terrace = await inTx(now.venue, async (tx) => {
    const { departmentId } = await VENUE_SERVICE.resolveZoneContext(tx, now.venue.zoneId);
    const zone = await createServiceZone(tx, { name: "Terrace counter", departmentId });
    const { dayCutover: cut } = await readVenueClock(tx);
    const ranges = [{ startsAt: cut, endsAt: cut }];
    const week = [0, 1, 2, 3, 4, 5, 6].map((weekday) => ({ weekday, ranges }));
    await replaceZoneClosedWeek(tx, zone.id, week, 1, new Date());
    return zone.id;
  });
  const to = { counter: { zoneId: terrace } };
  expect((await reopen(now, id, to)).json.code).toBe("service_zone.closed");
  expect(await agency()).toBe("60.00");
  const next = await reopened(now, id, to, { closedZoneId: terrace });
  const placed = await inTx(now.venue, (tx) => VENUE_SERVICE.findOrderContext(tx, next));
  expect(placed?.zoneId).toBe(terrace);
});

it("records a Counter order's reopening once, refusing a second press", async () => {
  const { now, id, agency } = await soldTwice({ counter: true });
  await reopened(now, id);
  expect(
    now.venue.db.all(sql`select reason from order_amendments where kind = 'order_cancelled'`),
  ).toEqual([{ reason: "Bill split after printing" }]);
  expect((await reopen(now, id)).status).toBe(409);
  expect(await offered(now, id)).toBe(false);
  expect(await agency()).toBe("30.00");
});

it.each([
  ...both("served", {}).map((row) => [...row, "adjustment.approval_required"] as const),
  ...both("never marked served", { unserved: true }).map((row) => [...row, undefined] as const),
])("needs a manager only for a served dish: %s", async (_name, bill, refusal) => {
  const { now, id } = await soldTwice(bill);
  const next = await reopened(now, id);
  expect((await takeOff(now, next, 1, true)).json.code).toBe(refusal);
});

it("limit: leaves the agency 0.00 where it refused the old box's receipt", async () => {
  const { now, id, agency } = await soldTwice({ counter: true, refused: true });
  expect(await agency()).toBe("30.00");
  await emptied(now, await reopened(now, id));
  expect(await agency()).toBe("0.00");
});

it.each([
  ["limit: goes back to 30.00 with a dish larger than the deposit", false, "30.00"],
  ["ends at 20.00 once a discount brings the dish to the deposit", true, "20.00"],
])("a deposit with its own receipt %s", async (_name, discounted, ends) => {
  const { now, id, agency } = await soldTwice({
    dishes: ["Octopus"],
    before: { ownReceipt: true },
  });
  expect(await agency()).toBe("30.00");
  const next = await reopened(now, id);
  expect(await agency()).toBe("20.00");
  expect((await takeOff(now, next, 1)).json).toMatchObject({ code: "bill.below_advances" });
  if (discounted) {
    const reasonId = await inTx(now.venue, (tx) =>
      cancelling.reasonIdOf(tx, {
        ...cancelling.GIVE_AWAY_REASON,
        name: "Goodwill off",
        actions: ["discount_amount"],
      }),
    );
    const body = await cancelling.cancelBody(now.venue.db, next, 1);
    const off = { reasonId, action: "discount_amount", amount: "10.00", approver: PIN(now) };
    const path = `/api/working-orders/${next}/adjustments`;
    expect((await post(now, path, { ...body, ...off })).status).toBe(200);
  }
  await nextDayCloses(now);
  expect(await agency()).toBe(ends);
});

it("puts a third box's receipt right with only the first box's records back", async () => {
  const agency = standInAgency();
  const first = await provisionOldBox(main.db);
  const id = await opened(first, { counter: true });
  const second = await takeOverOnCopy(first);
  expect((await cashPayment(first.venue, first.venue.cookie, id, "30.00")).status).toBe(200);
  await answerNotPaid(second, id);
  const third = await takeOverOnCopy(second, "M");
  await answerNotPaid(third, id);
  await dayCloses(third);
  await returnedTo(third, first);
  await agency.file(third);
  expect(agency.holds(third)).toBe("60.00");
  await emptied(third, await reopened(third, id));
  await agency.file(third);
  expect(agency.holds(third)).toBe("30.00");
});
