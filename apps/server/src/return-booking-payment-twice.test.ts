import { randomUUID } from "node:crypto";
import { sql } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import { invoiceSeries } from "@waitron/db";
import { seedNode } from "@waitron/db/testing/seed.js";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { recordTakeover } from "@waitron/fiscal-verifactu/test/takeover-fixture.js";
import { manifestSets, migrationOptionsFor } from "@waitron/migrations";
import type { AdvanceVenue } from "./testing/advance-bills.js";
import { inTx, send } from "./testing/bill-venue.js";
import { bookedParty, issueBookingPayment, venueToday } from "./testing/booked-party.js";
import { newDayCloseJob } from "./testing/day-close-job.js";
import { dayCloseReopenedSteps } from "./testing/day-close-reopened-steps.js";
import { pressClose } from "./testing/exactly-paid-fixture.js";
import { chooseFullInvoice, madeFullInvoiceOf } from "./testing/full-invoice-give-back.js";
import {
  answerNotPaid,
  provisionOldBox,
  returnedTo,
  standInAgency,
  takeOverOnCopy,
} from "./testing/taken-over-box.js";
import { readFindBill, readFindBills } from "./find-bill-bills.js";
import { parseBillsQuery } from "./find-bill-query.js";
import "./errors.js";

const main = useVenueDb({
  migrations: migrationOptionsFor(manifestSets(), null),
  timeoutMs: 120_000,
});

const on = (box: AdvanceVenue) => dayCloseReopenedSteps(() => box);

interface Setup {
  /** Small plates on each table, 5.00 each. */
  plates?: number;
  /** The booking's payments; the first is Mia's. */
  paid?: string[];
  invoice?: "full";
  /** What each bill's own cash or card comes to, how it is paid here, and on which paper here. */
  rest?: string;
  how?: "cash" | "card";
  paper?: "full";
}

/** Mia's booked table, and another beside it with the same dishes. */
async function twoTables({ plates = 3, paid = ["10.00"], invoice }: Setup = {}) {
  const old = await provisionOldBox(main.db);
  const dishes = Array<string>(plates).fill("Small plate");
  const kind = { invoice: invoice ?? "ticket" } as const;
  const party = { dishes, amount: paid[0]!, ...kind };
  const { billId, tableId, bookingId, advanceSaleId } = await bookedParty(old, "Set dinner", party);
  const payments = [advanceSaleId];
  for (const amount of paid.slice(1)) {
    const booking = { bookingId, tableId, day: venueToday() };
    payments.push(await issueBookingPayment(old, booking, { amount, ...kind }));
  }
  return { old, billId, other: await on(old).advances.seated(...dishes), payments };
}

/** Staff press the button that closes the bill. */
const close = async (box: AdvanceVenue, billId: string) =>
  on(box).ok(await pressClose(box.venue, box.venue.cookie, billId));

/** Takes each of `payments` off the bill, then pays the rest, or closes it where they pay it all. */
async function paidWith(
  box: AdvanceVenue,
  billId: string,
  payments: string[],
  rest = "5.00",
  how: "cash" | "card" = "cash",
) {
  const { venue } = box;
  for (const advanceSaleId of payments) {
    const path = `/api/working-orders/${billId}/booking-payments`;
    const body = { submissionId: randomUUID(), advanceSaleId };
    on(box).ok(await send(venue.app, venue.cookie, "POST", path, body));
  }
  if (rest !== "0.00") await pay(box, billId, rest, how);
  else if ((await shown(box, billId)).outstanding === "0.00") await close(box, billId);
}
async function pay(box: AdvanceVenue, billId: string, amount: string, how: "cash" | "card") {
  if (how === "cash") return void (await on(box).settled.pay(billId, "cash", amount));
  const { venue } = box;
  const body = { submissionId: randomUUID(), kind: "contribution", amount, applied: amount };
  const typed = { ...body, method: "card", entry: "manual", tip: "0.00" };
  const path = `/api/working-orders/${billId}/payments`;
  on(box).ok(await send(venue.app, venue.cookie, "POST", path, typed));
}

/** The papers of what was filed so far come out of the printer. */
function papersGone({ venue: { db } }: AdvanceVenue) {
  db.run(sql`update print_jobs set status = 'done', delivered_at = created_at
    where status = 'queued'`);
  db.run(sql`update invoice_deliveries set status = 'sent' where status = 'queued'`);
}

/** Mia's 10.00 taken off another bill by each box, 5.00 more paid on each, the old box's records
 * back `when` this box has closed its own. */
async function usedTwice(setup: Setup = {}, when: "after" | "before" | "never" = "after") {
  const { old, billId, other, payments } = await twoTables(setup);
  const now = await takeOverOnCopy(old);
  await paidWith(old, other, payments, setup.rest);
  if (when === "before") await returnedTo(now, old);
  await answerNotPaid(now, billId);
  if (setup.paper) {
    const { nodeId } = now.venue.cfg;
    await now.venue.db.insert(invoiceSeries).values({ nodeId, code: "NX", purpose: "full" });
    await chooseFullInvoice(now.venue, billId);
  }
  await paidWith(now, billId, payments, setup.rest, setup.how);
  papersGone(now);
  if (when === "after") await returnedTo(now, old);
  return { old, now, billId, other, mia: payments[0]! };
}

const totals = ({ venue: { db } }: AdvanceVenue) =>
  db.all<{ total: number }>(sql`select total from sales order by rowid`).map(({ total }) => total);
const isOpen = (box: AdvanceVenue, billId: string) => on(box).reopeningOf(billId).how === null;
const agencyHolds = async (box: AdvanceVenue, agency = standInAgency()) => {
  await agency.file(box);
  return agency.holds(box);
};
/** What the till shows of the bill: its total, what is to pay and what is paid over. */
async function shown(box: AdvanceVenue, billId: string) {
  const { total, outstanding, overpaid } = await on(box).onAdvance.balance(billId);
  return { total, outstanding, overpaid };
}
const listed = async (box: AdvanceVenue, billId: string) => {
  const query = parseBillsQuery(new URLSearchParams());
  const { rows } = await inTx(box.venue, (tx) => readFindBills(tx, query));
  return rows.filter(({ workingOrderId }) => workingOrderId === billId);
};
/** What the list, and the bill opened from it, say is paid and owed, each as the Pay window says. */
async function listedAsPay(box: AdvanceVenue, billId: string) {
  const { received, outstanding } = await on(box).onAdvance.balance(billId);
  const opened = await inTx(box.venue, (tx) => readFindBill(tx, billId));
  const rows = [...(await listed(box, billId)), opened];
  const pay = { paid: received, stillOwed: outstanding };
  expect(rows.map(({ paid, stillOwed }) => ({ paid, stillOwed }))).toEqual([pay, pay]);
  return pay;
}
const paidUp = { outstanding: "0.00", overpaid: "0.00" };

it.each<[string, Setup, string, string, string]>([
  ["", {}, "20.00", "10.00", "30.00"],
  [", the rest by card", { how: "card" }, "20.00", "10.00", "30.00"],
  [", on a full invoice here", { paper: "full" }, "20.00", "10.00", "30.00"],
  [", its receipt a full invoice", { invoice: "full" }, "20.00", "10.00", "30.00"],
  [" for the whole meal", { plates: 2, rest: "0.00" }, "10.00", "10.00", "20.00"],
  [" with a second of 4.00", { paid: ["5.00", "4.00"], rest: "6.00" }, "21.00", "9.00", "30.00"],
])(
  "asks for a booking payment another box used on another bill, once Reopen bill is pressed%s",
  async (_, setup, before, asked, right) => {
    const { now, billId } = await usedTwice(setup);
    const agency = standInAgency();
    expect(await agencyHolds(now, agency)).toBe(before);
    expect(await shown(now, billId)).toMatchObject(paidUp);
    const filed = totals(now);

    await on(now).reopen(billId);
    expect(await shown(now, billId)).toMatchObject({ outstanding: asked, overpaid: "0.00" });
    await pay(now, billId, asked, setup.how ?? "cash");
    expect(isOpen(now, billId)).toBe(false);
    const cured = [...filed, Math.round(Number(asked) * 100)];
    expect(totals(now)).toEqual(cured);
    expect(await agencyHolds(now, agency)).toBe(right);
    expect(await shown(now, billId)).toMatchObject(paidUp);
    expect(await on(now).listed(billId)).toBe(0);

    papersGone(now);
    await on(now).reopen(billId);
    expect(await shown(now, billId)).toMatchObject(paidUp);
    on(now).ok(await on(now).onAdvance.close(billId));
    expect(totals(now)).toEqual(cured);
  },
);

it("asks for the one of two booking payments another box used, and keeps the other", async () => {
  const { old, billId, other, payments } = await twoTables({ paid: ["5.00", "4.00"] });
  const now = await takeOverOnCopy(old);
  await paidWith(old, other, payments.slice(0, 1), "10.00");
  await answerNotPaid(now, billId);
  await paidWith(now, billId, payments, "6.00");
  await returnedTo(now, old);
  await on(now).reopen(billId);
  expect(await shown(now, billId)).toMatchObject({ outstanding: "5.00", overpaid: "0.00" });
  await pay(now, billId, "5.00", "cash");
  expect(totals(now).slice(-1)).toEqual([500]);
  expect(await agencyHolds(now)).toBe("30.00");
});

it("asks for it when the old box used it on a table opened after the last copy", async () => {
  const { old, billId, payments } = await twoTables();
  const now = await takeOverOnCopy(old);
  const later = await on(old).advances.seated("Small plate", "Small plate", "Small plate");
  await paidWith(old, later, payments);
  await answerNotPaid(now, billId);
  await paidWith(now, billId, payments);
  await returnedTo(now, old);
  const agency = standInAgency();
  expect(await agencyHolds(now, agency)).toBe("20.00");
  await on(now).reopen(billId);
  expect(await shown(now, billId)).toMatchObject({ outstanding: "10.00", overpaid: "0.00" });
  await pay(now, billId, "10.00", "cash");
  expect(totals(now).slice(-1)).toEqual([1000]);
  expect(await agencyHolds(now, agency)).toBe("30.00");
  expect(await shown(now, billId)).toMatchObject(paidUp);
});

it.each([
  { split: "after the last copy", plates: 3, own: "5.00", filedThen: "20.00" },
  {
    split: "before the last copy, and moved more over",
    plates: 4,
    own: "10.00",
    filedThen: "25.00",
  },
])(
  "asks for nothing when the old box used it on a bill split off $split",
  async ({ split, plates, own, filedThen }) => {
    const { old, billId, payments } = await twoTables({ plates });
    const halved = () => on(old).moveToNewBill(billId, plates);
    const copied = split.startsWith("before") ? await halved() : undefined;
    const now = await takeOverOnCopy(old);
    const half = copied ?? (await halved());
    await on(old).moveDish(billId, half, plates - 1);
    await paidWith(old, half, payments, "0.00");
    await pay(old, billId, own, "cash");
    await answerNotPaid(now, billId);
    await paidWith(now, billId, payments);
    papersGone(now);
    await returnedTo(now, old);
    const agency = standInAgency();
    expect(await agencyHolds(now, agency)).toBe(filedThen);
    const filed = totals(now);

    await on(now).reopen(billId);
    expect(await shown(now, billId)).toMatchObject({ total: "15.00", ...paidUp });
    on(now).ok(await on(now).onAdvance.close(billId));
    expect(totals(now)).toEqual(filed);
    expect(await agencyHolds(now, agency)).toBe(filedThen);
  },
);

it.each([
  { back: "the old box's 5.00", held: "30.00", asked: "0.00", then: "30.00" },
  { back: "nothing", held: "35.00", asked: "0.00", then: "35.00" },
  { back: "this box's 15.00", held: "20.00", asked: "10.00", then: "30.00" },
])(
  "asks for it, both boxes having charged the other bill, only once this box's is given back: $back",
  async ({ back, held, asked, then }) => {
    const { now, billId, other } = await usedTwice();
    await answerNotPaid(now, other);
    await pay(now, other, "15.00", "cash");
    papersGone(now);
    const { advances, receipts } = on(now);
    const [theirs] = now.venue.db.all<{ id: string }>(
      sql`select sale_id as id from returned_sale_bills where working_order_id = ${other}`,
    );
    if (back.startsWith("the old")) await advances.giveBack(theirs!.id, "5.00");
    if (back.startsWith("this")) await advances.giveBack(await receipts.ownSale(other), "15.00");
    papersGone(now);
    const agency = standInAgency();
    expect(await agencyHolds(now, agency)).toBe(held);

    await on(now).reopen(billId);
    expect(await shown(now, billId)).toMatchObject({ outstanding: asked, overpaid: "0.00" });
    on(now).ok(await on(now).onAdvance.close(billId));
    expect(await agencyHolds(now, agency)).toBe(then);
  },
);

describe("the old box's records back only in part", () => {
  /** Has the one batch recorded as back be the first of two. */
  const oneOfTwo = ({ venue: { db } }: AdvanceVenue) =>
    db.run(sql`update handover_return_batches set batch_count = 2`);
  const theSecond = ({ venue: { db } }: AdvanceVenue) =>
    db.run(sql`insert into handover_return_batches
      select operation_id, inventory, 1, 2, batch_digest from handover_return_batches`);

  it("asks for it only once they are all back", async () => {
    const { now, billId } = await usedTwice();
    oneOfTwo(now);
    await on(now).reopen(billId);
    expect(await shown(now, billId)).toMatchObject(paidUp);
    theSecond(now);
    expect(await shown(now, billId)).toMatchObject({ outstanding: "10.00", overpaid: "0.00" });
    await pay(now, billId, "10.00", "cash");
    expect(await agencyHolds(now)).toBe("30.00");
  });

  it("asks for it while only a third box's are", async () => {
    const { old, now, billId } = await usedTwice();
    const { db } = now.venue;
    const third = await seedNode(db);
    await recordTakeover(db, third, old.venue.cfg.nodeId, "emergency");
    db.run(sql`insert into handover_return_batches select operation_id, 'stopped', 0, 2, '0'
      from handover_activations where source_node_id = ${third}`);
    await on(now).reopen(billId);
    expect(await shown(now, billId)).toMatchObject({ outstanding: "10.00", overpaid: "0.00" });
    await pay(now, billId, "10.00", "cash");
    expect(await agencyHolds(now)).toBe("30.00");
  });

  it("files nothing for a table the old box split, its own receipt of it still to come", async () => {
    const { old, billId, payments } = await twoTables({ plates: 4 });
    const now = await takeOverOnCopy(old);
    const half = await on(old).moveToNewBill(billId, 4);
    await on(old).moveDish(billId, half, 3);
    await paidWith(old, half, payments, "0.00");
    await answerNotPaid(now, billId);
    await paidWith(now, billId, payments, "10.00");
    papersGone(now);
    await returnedTo(now, old);
    oneOfTwo(now);
    const filed = totals(now);
    await on(now).reopen(billId);
    expect(await shown(now, billId)).toMatchObject({ total: "20.00", ...paidUp });
    on(now).ok(await on(now).onAdvance.close(billId));
    expect(totals(now)).toEqual(filed);

    await pay(old, billId, "10.00", "cash");
    await returnedTo(now, old);
    theSecond(now);
    expect(totals(now)).toEqual([...filed, 1000]);
    expect(await shown(now, billId)).toMatchObject(paidUp);
    expect(await agencyHolds(now)).toBe("30.00");
  });
});

it("shows nothing left of the booking payment on the bill that gave it up", async () => {
  const { now, billId, mia } = await usedTwice();
  const left = async () =>
    (await on(now).onAdvance.balance(billId)).payments.find(({ saleId }) => saleId === mia)!.left;
  expect(await left()).toBe("10.00");
  await on(now).reopen(billId);
  expect(await left()).toBe("0.00");
  await pay(now, billId, "10.00", "cash");
  expect(await left()).toBe("0.00");
});

it("asks for it on a bill already reopened when the other box's records come back", async () => {
  const { old, now, billId } = await usedTwice({}, "never");
  await on(now).reopen(billId);
  expect(await shown(now, billId)).toMatchObject(paidUp);
  await returnedTo(now, old);
  expect(await shown(now, billId)).toMatchObject({ outstanding: "10.00" });
  await pay(now, billId, "10.00", "cash");
  expect(await agencyHolds(now)).toBe("30.00");
});

it.each(["Print", "the day close"])("files it unpaid at %s, the money still owed", async (how) => {
  const { now, billId } = await usedTwice({}, "before");
  await on(now).reopen(billId);
  if (how === "Print") on(now).ok(await on(now).onAdvance.close(billId));
  else await newDayCloseJob(now.venue, { at: new Date(Date.now() + 86_400_000) }).pass();
  expect(isOpen(now, billId)).toBe(false);
  expect(await shown(now, billId)).toMatchObject({ outstanding: "10.00", overpaid: "0.00" });
  expect(await agencyHolds(now)).toBe("30.00");
});

it.each([
  "only this box used it",
  "only this box used it, its receipt then made a full invoice",
  "both boxes closed the same bill with it",
  "both boxes closed the same bill with it, the old box's receipt then made a full invoice",
])("changes nothing at Reopen bill, then Print, when %s", async (which) => {
  const { old, billId, payments } = await twoTables();
  const now = await takeOverOnCopy(old);
  const invoiced = which.endsWith("full invoice");
  if (which.startsWith("both")) {
    await paidWith(old, billId, payments);
    if (invoiced) await madeFullInvoiceOf(old.venue, billId);
  }
  await answerNotPaid(now, billId);
  await paidWith(now, billId, payments);
  if (invoiced && which.startsWith("only")) {
    const { nodeId } = now.venue.cfg;
    await now.venue.db.insert(invoiceSeries).values({ nodeId, code: "NX", purpose: "full" });
    await madeFullInvoiceOf(now.venue, billId);
    papersGone(now);
  }
  await returnedTo(now, old);
  const filed = totals(now);
  await on(now).reopen(billId);
  expect(await shown(now, billId)).toMatchObject({ total: "15.00", ...paidUp });
  expect(await listedAsPay(now, billId)).toEqual({ paid: "15.00", stillOwed: "0.00" });
  on(now).ok(await on(now).onAdvance.close(billId));
  expect(totals(now)).toEqual(filed);
});

describe("the till's Bills list", () => {
  it("says a paid bill that gave the payment up owes it, reopened, printed and reopened again", async () => {
    const { now, billId } = await usedTwice();
    await on(now).reopen(billId);
    expect(await listedAsPay(now, billId)).toEqual({ paid: "5.00", stillOwed: "10.00" });
    await pay(now, billId, "4.00", "cash");
    expect(await listedAsPay(now, billId)).toEqual({ paid: "9.00", stillOwed: "6.00" });
    on(now).ok(await on(now).onAdvance.close(billId));
    papersGone(now);
    await on(now).reopen(billId);
    expect(await listedAsPay(now, billId)).toEqual({ paid: "9.00", stillOwed: "6.00" });
    await pay(now, billId, "6.00", "cash");
    expect(await listed(now, billId)).toEqual([]);
  });

  it("says so of a bill printed and not paid", async () => {
    const { old, billId, other, payments } = await twoTables();
    const now = await takeOverOnCopy(old);
    await paidWith(old, other, payments);
    await answerNotPaid(now, billId);
    await paidWith(now, billId, payments, "0.00");
    await on(now).onAdvance.print(billId);
    papersGone(now);
    await returnedTo(now, old);
    expect(await listedAsPay(now, billId)).toEqual({ paid: "10.00", stillOwed: "5.00" });
    await on(now).reopen(billId);
    expect(await listedAsPay(now, billId)).toEqual({ paid: "0.00", stillOwed: "15.00" });
    on(now).ok(await on(now).onAdvance.close(billId));
    expect(await listedAsPay(now, billId)).toEqual({ paid: "0.00", stillOwed: "15.00" });
    await pay(now, billId, "15.00", "cash");
    expect(await listed(now, billId)).toEqual([]);
    expect(await agencyHolds(now)).toBe("30.00");
  });
});

describe("giving money back from the bill that stopped using the booking payment", () => {
  const paymentOf = async (box: AdvanceVenue, billId: string, mine: (saleId: string) => boolean) =>
    (await on(box).onAdvance.balance(billId)).payments.find(({ saleId }) => mine(saleId!))!;
  /** Refuses 10.00 of the booking payment, naming the old box's receipt. */
  async function refusesMias(box: AdvanceVenue, billId: string, mia: string) {
    const { id } = await paymentOf(box, billId, (saleId) => saleId === mia);
    expect(await on(box).settled.refund(billId, id, "10.00", { overpaid: true })).toMatchObject({
      status: 409,
      json: { code: "advance.taken_off_final_invoice", params: { invoiceNumber: "A/2" } },
    });
  }
  async function cured() {
    const twice = await usedTwice();
    const { now, billId } = twice;
    await on(now).reopen(billId);
    await pay(now, billId, "10.00", "cash");
    return twice;
  }
  const cashOf = async (box: AdvanceVenue, billId: string) =>
    (await on(box).onAdvance.balance(billId)).payments.filter(({ method }) => method === "cash");

  it("refuses the booking payment, closed, reopened and with every dish off", async () => {
    const { now, billId, mia } = await cured();
    await refusesMias(now, billId, mia);
    await on(now).reopen(billId);
    await refusesMias(now, billId, mia);
    for (const plate of Array<string>(3).fill("Small plate"))
      await on(now).onAdvance.cancel(billId, plate);
    await refusesMias(now, billId, mia);

    const cash = await cashOf(now, billId);
    expect(cash.map(({ applied }) => applied)).toEqual(["5.00", "10.00"]);
    for (const { id, applied } of cash)
      on(now).ok(await on(now).settled.refund(billId, id, applied, { overpaid: true }));
    await close(now, billId);
    expect(isOpen(now, billId)).toBe(false);
    expect(await agencyHolds(now)).toBe("15.00");
  });

  it("refuses it before the 10.00 is paid, every dish off", async () => {
    const { now, billId, mia } = await usedTwice();
    await on(now).reopen(billId);
    for (const plate of Array<string>(3).fill("Small plate"))
      await on(now).onAdvance.cancel(billId, plate);
    await refusesMias(now, billId, mia);
    const [five] = await cashOf(now, billId);
    on(now).ok(await on(now).settled.refund(billId, five!.id, "5.00", { overpaid: true }));
    await close(now, billId);
    expect(await agencyHolds(now)).toBe("15.00");
  });

  it("gives back a dish's 5.00 from the cash", async () => {
    const { now, billId } = await cured();
    await on(now).reopen(billId);
    await on(now).onAdvance.cancel(billId, "Small plate");
    const ten = (await cashOf(now, billId)).at(-1)!;
    on(now).ok(await on(now).settled.refund(billId, ten.id, "5.00", { overpaid: true }));
    await close(now, billId);
    expect(await agencyHolds(now)).toBe("25.00");
  });
});
