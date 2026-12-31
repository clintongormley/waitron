import { randomUUID } from "node:crypto";
import { pressClose } from "./testing/exactly-paid-fixture.js";
import { sql } from "drizzle-orm";
import { expect, it, onTestFinished, vi } from "vitest";
import { markIncidentHandled } from "@waitron/core";
import { readVenueClock } from "@waitron/db";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { filedRecordsOf } from "@waitron/fiscal-verifactu/test/invoice-records.js";
import { manifestSets, migrationOptionsFor } from "@waitron/migrations";
import { computeDailyClose, computeVatSummaryForPeriod } from "@waitron/reporting";
import { businessDayAt } from "@waitron/shared";
import { listAccountantExport } from "./accountant-export.js";
import { settlePendingBillPayments } from "./bill-payments-loop.js";
import { raiseCorrectedTwice } from "./bill-refund-alerts.js";
import { addDish } from "./testing/added-dish.js";
import { outstandingBills } from "./overpaid-bills.js";
import type { AdvanceVenue } from "./testing/advance-bills.js";
import {
  capturedPendingPayment,
  inTx,
  seatedWith,
  takeContribution,
} from "./testing/bill-venue.js";
import { cancelBillOnTill } from "./testing/cancel-bill.js";
import { newDayCloseJob } from "./testing/day-close-job.js";
import { dayCloseReopenedSteps } from "./testing/day-close-reopened-steps.js";
import { voidInvoice, type OrderVenue } from "./testing/order-venue.js";
import { placeOrder } from "./testing/order-writer-fixture.js";
import { serveSent } from "./testing/serve-line.js";
import { printBill, printed } from "./testing/split-after-print-fixture.js";
import * as boxes from "./testing/taken-over-box.js";
import { testTradingAdmission } from "./testing/trading-admission.js";
import { parkOrder } from "./working-order-open.js";

const { answerNotPaid, provisionOldBox, returnedTo, standInAgency, takeOverOnCopy } = boxes;
const main = useVenueDb({
  migrations: migrationOptionsFor(manifestSets(), null),
  timeoutMs: 120_000,
});
type Step = (box: AdvanceVenue, id: string) => Promise<unknown>;
const on = (box: AdvanceVenue) => dayCloseReopenedSteps(() => box);
const pay =
  (amount: string): Step =>
  ({ venue }, id) =>
    takeContribution(venue, id, amount);
const print: Step = (box, id) => printed(box.venue, { partyId: on(box).partyOf(id), tabId: id });
const splitAndPay: Step = async (box, id) => {
  await pay("10.00")(box, await on(box).moveToNewBill(id));
  await pay("20.00")(box, id);
};
/** `recordVoid` reads only what every venue here holds. */
const voided: Step = ({ venue }, id) => voidInvoice(venue as unknown as OrderVenue, id);
const charge: Step = ({ venue }) =>
  settlePendingBillPayments({ ...venue, admission: testTradingAdmission() });

/** A table's 30.00 bill, no receipt yet. */
const table = async ({ venue }: AdvanceVenue) =>
  (await seatedWith(venue, "Octopus", "Croquettes")).tabId;
/** A 30.00 Counter order, 10.00 of it paid. */
async function counterOrder({ venue }: AdvanceVenue) {
  const [id, { cfg, zoneId, operatorId }] = [randomUUID(), venue];
  const deps = { ...venue, admission: testTradingAdmission() };
  const line = (dish: string) => ({ menuItemId: venue.offerFor(dish), quantity: "1" });
  const order = { id, lines: [line("Octopus"), line("Croquettes")], zoneId, operatorId };
  await parkOrder(deps, cfg, order);
  await placeOrder(deps, cfg, id, operatorId);
  await takeContribution(venue, id, "10.00");
  return id;
}
const rest = pay("20.00");
const dayClose: Step = async (box) => {
  serveSent(box.venue);
  const { at } = await on(box).nextDayClose();
  expect(await newDayCloseJob(box.venue, { at }).pass()).toBeNull();
};

it.each(["before", "after"])(
  "counts a returned day-close receipt once for a table seated %s the last copy",
  async (when) => {
    const old = await provisionOldBox(main.db);
    const seat = async () => {
      await table(old);
      serveSent(old.venue);
    };
    if (when === "before") await seat();
    const now = await takeOverOnCopy(old);
    if (when === "after") await seat();
    const {
      at,
      rule: { venueClock: clock },
    } = await on(old).nextDayClose();
    const fromBusinessDay = businessDayAt(clock, new Date());
    const toBusinessDay = businessDayAt(clock, at);
    expect(await newDayCloseJob(old.venue, { at }).pass()).toBeNull();
    vi.setSystemTime(at);
    onTestFinished(() => {
      vi.useRealTimers();
    });
    await returnedTo(now, old);
    await returnedTo(now, old);
    const agency = standInAgency();
    await agency.file(now);
    expect(agency.holds(now)).toBe("30.00");

    const daily = (box: AdvanceVenue, businessDay: string) =>
      inTx(box.venue, (tx) => computeDailyClose(tx, { ...clock, businessDay }));
    const original = await daily(old, fromBusinessDay);
    const opening = await daily(now, fromBusinessDay);
    const issue = await daily(now, toBusinessDay);
    expect(issue.vat.grossTotal).toBe("30.00");
    expect(issue.vat.byRate).toEqual(original.vat.byRate);
    expect(issue.counts.sales).toBe(1);
    expect(opening.counts.sales).toBe(0);
    expect(opening.vat.grossTotal).toBe("0.00");
    const period = await inTx(now.venue, (tx) =>
      computeVatSummaryForPeriod(tx, { ...clock, fromBusinessDay, toBusinessDay }),
    );
    expect(period.grossTotal).toBe("30.00");
  },
);

async function told(old: AdvanceVenue, now: AdvanceVenue) {
  for (let pass = 0; pass < 2; pass++) {
    await returnedTo(now, old);
    await raiseCorrectedTwice(now.venue.db, new Date());
  }
  return now.venue.db
    .all<{ code: string; p: string }>(sql`select code, params as p from incidents order by rowid`)
    .filter(({ code }) => code !== "bill.closed_at_day_end")
    .map(({ code, p }) => {
      const { returned, standing, orderId, sameSale } = JSON.parse(p) as Record<string, unknown>;
      return { code, returned, standing, orderId, sameSale };
    });
}
const both = (orderId: string, returned: string, standing: string) => {
  return { code: "bill.corrected_twice", returned, standing, orderId, sameSale: true };
};

it.each<[string, Step, Step, string?]>([
  ["one charge on a paired reader", charge, charge, "A/1"],
  ["cash", pay("30.00"), pay("30.00"), "A/1"],
  ["a printed bill nobody has paid", print, print, "A/1"],
  ["a bill split there", splitAndPay, pay("30.00"), "A/2"],
  ["a table's bill the day close files here", pay("30.00"), dayClose, "A/1"],
  ["a part-paid Counter order the day close files here", rest, dayClose, "A/1"],
  ["a sale only there", pay("30.00"), () => Promise.resolve()],
])("names both boxes' sales of a bill once: %s", async (_name, there, here, returned) => {
  const old = await provisionOldBox(main.db);
  const id = await (there === rest ? counterOrder : table)(old);
  if (here === charge) await capturedPendingPayment(old.venue, id, 3000);
  const now = await takeOverOnCopy(old);
  await there(old, id);
  if (here !== charge) await answerNotPaid(now, id);
  await here(now, id);
  expect(await told(old, now)).toEqual(returned ? [both(id, returned, "NS/1")] : []);
  const agency = standInAgency();
  await agency.file(now);
  expect(agency.holds(now)).toBe(returned ? "60.00" : "30.00");
});

it("names a sale made here once the old box's was back, and not the table's other bill", async () => {
  const old = await provisionOldBox(main.db);
  const id = await table(old);
  const other = await on(old).moveToNewBill(id);
  const now = await takeOverOnCopy(old);
  await pay("20.00")(old, id);
  for (const bill of [id, other]) await answerNotPaid(now, bill);
  await pay("10.00")(now, other);
  const at = { partyId: on(now).partyOf(id), tabId: id };
  await addDish(now.venue, at, now.venue.offerFor("Small beer"), "fire");
  expect(await told(old, now)).toEqual([]);
  await pay("23.00")(now, id);
  expect(await told(old, now)).toEqual([both(id, "A/1", "NS/2")]);
});

it("names each earlier box's receipt where three boxes sold one bill", async () => {
  const first = await provisionOldBox(main.db);
  const id = await table(first);
  const second = await takeOverOnCopy(first);
  const third = await takeOverOnCopy(second, "M");
  for (const box of [second, third]) await answerNotPaid(box, id);
  for (const box of [first, second, third]) await pay("30.00")(box, id);
  await returnedTo(third, first);
  const pairs = [both(id, "NS/1", "MS/1"), both(id, "A/1", "MS/1")];
  expect(await told(second, third)).toEqual(pairs);
});

it("names two old boxes' receipts where this box's own is voided", async () => {
  const first = await provisionOldBox(main.db);
  const id = await table(first);
  const second = await takeOverOnCopy(first);
  const third = await takeOverOnCopy(second, "M");
  for (const box of [second, third]) await answerNotPaid(box, id);
  for (const box of [first, second, third]) await print(box, id);
  await voided(third, id);
  await returnedTo(third, first);
  expect(await told(second, third)).toEqual([both(id, "A/1", "NS/1")]);
});

it("leaves one sale at the agency once staff take every dish off this box's bill", async () => {
  const old = await provisionOldBox(main.db);
  const id = await table(old);
  const now = await takeOverOnCopy(old);
  await answerNotPaid(now, id);
  for (const box of [old, now]) await pay("30.00")(box, id);
  await told(old, now);
  await on(now).reopen(id);
  for (const dish of ["Octopus", "Croquettes"]) await on(now).onAdvance.cancel(id, dish);
  expect((await on(now).onAdvance.close(id)).status).toBe(200);
  expect(await told(old, now)).toHaveLength(1);
  const agency = standInAgency();
  await agency.file(now);
  expect(agency.holds(now)).toBe("30.00");
});

const takeOff: Step = async (box, id) => {
  await on(box).reopen(id);
  for (const dish of ["Octopus", "Croquettes"]) await on(box).onAdvance.cancel(id, dish);
};
const printThenZero: Step = async (box, id) => {
  const receipt = await printBill(box.venue, { partyId: on(box).partyOf(id) }, id, true);
  expect(receipt.status, JSON.stringify(receipt.json)).toBe(200);
  await takeOff(box, id);
  expect((await on(box).onAdvance.close(id)).status).toBe(200);
};
const printThenVoid: Step = async (box, id) => (await print(box, id), await voided(box, id));
const handBack: Step = async (box, id) => {
  await takeOff(box, id);
  const { payments } = await on(box).onAdvance.balance(id);
  const given = await on(box).settled.refund(id, payments[0]!.id, "30.00", { overpaid: true });
  expect(given.status, JSON.stringify(given.json)).toBe(200);
  const closed = await pressClose(box.venue, box.venue.cookie, id);
  expect(closed.status, JSON.stringify(closed.json)).toBe(200);
};
const cash30 = pay("30.00");
const cashThenBack: Step = async (box, id) => (await cash30(box, id), await handBack(box, id));

it.each<[string, Step, Step]>([
  ["corrected to 0.00 there", printThenZero, cash30],
  ["voided there", printThenVoid, cash30],
  ["its cash given back there", cashThenBack, cash30],
  ["corrected to 0.00 here", cash30, printThenZero],
  ["voided here", cash30, printThenVoid],
])("says nothing of a bill with one sale left at the agency: %s", async (_name, there, here) => {
  const old = await provisionOldBox(main.db);
  const id = await table(old);
  const now = await takeOverOnCopy(old);
  await there(old, id);
  await answerNotPaid(now, id);
  await here(now, id);
  expect(await told(old, now)).toEqual([]);
  const agency = standInAgency();
  await agency.file(now);
  if (there !== printThenVoid && here !== printThenVoid) expect(agency.holds(now)).toBe("30.00");
});

const nothing: Step = () => Promise.resolve();
it.each<[string, Step, Step, Step]>([
  ["given back there", handBack, nothing, nothing],
  ["voided there", voided, nothing, nothing],
  ["given back there, in a later piece of the return", nothing, handBack, nothing],
  ["voided here before the check", nothing, nothing, voided],
])("says a shared card charge differs where one sale is left: %s", async (_name, ...steps) => {
  const [first, later, here] = steps;
  const old = await provisionOldBox(main.db);
  const id = await table(old);
  await capturedPendingPayment(old.venue, id, 3000);
  const now = await takeOverOnCopy(old);
  for (const box of [old, now]) await charge(box, id);
  await first(old, id);
  await returnedTo(now, old);
  await later(old, id);
  await here(now, id);
  for (let pass = 0; pass < 2; pass++) {
    const codes = (await told(old, now)).map(({ code }) => code);
    expect(codes).toEqual(["handover.payment_difference"]);
    const alert = now.venue.db.get<{ id: string }>(sql`select id from incidents`)!;
    const handled = { ...alert, personId: now.venue.adminId, handledAt: new Date() };
    expect(await inTx(now.venue, (tx) => markIncidentHandled(tx, handled))).toBe(pass === 0);
  }
});

it("says each once: two receipts paid on both boxes, a double sale, and a card charge voided there", async () => {
  const old = await provisionOldBox(main.db);
  const [shared, id, carded] = [await table(old), await table(old), await table(old)];
  const another = await table(old);
  for (const bill of [shared, another]) await print(old, bill);
  await capturedPendingPayment(old.venue, carded, 3000);
  const now = await takeOverOnCopy(old);
  const bills = [shared, another, id];
  for (const bill of bills) await answerNotPaid(now, bill);
  for (const box of [old, now]) for (const bill of bills) await cash30(box, bill);
  for (const box of [old, now]) await charge(box, carded);
  await voided(old, carded);
  const codes = (await told(old, now)).map(({ code }) => code);
  const differs = "handover.payment_difference";
  expect(codes).toEqual([differs, "bill.corrected_twice", differs]);
});

it.each<[string, boolean]>([
  ["both old boxes' sales stand", false],
  ["no sale stands", true],
])("says a card charge three boxes counted once: %s", async (_name, allOff) => {
  const first = await provisionOldBox(main.db);
  const id = await table(first);
  await capturedPendingPayment(first.venue, id, 3000);
  const second = await takeOverOnCopy(first);
  const third = await takeOverOnCopy(second, "M");
  for (const box of [first, second, third]) {
    await charge(box, id);
    if (!allOff && box !== third) continue;
    await takeOff(box, id);
    if (box !== first) await answerNotPaid(box, id);
    expect((await on(box).onAdvance.close(id)).status).toBe(200);
  }
  await returnedTo(third, first);
  const alert = allOff ? { code: "handover.payment_difference" } : both(id, "A/1", "NS/1");
  expect(await told(second, third)).toEqual([alert]);
});

it("still offers money back once every dish is off, where the old box had taken part of it", async () => {
  const old = await provisionOldBox(main.db);
  const id = await table(old);
  const now = await takeOverOnCopy(old);
  await pay("10.00")(old, id);
  await print(old, id);
  await answerNotPaid(now, id);
  await cash30(now, id);
  await returnedTo(now, old);
  await takeOff(now, id);
  const later = new Date(Date.now() + 2 * 86_400_000);
  const listed = await inTx(now.venue, async (tx) =>
    outstandingBills(tx, await readVenueClock(tx), later),
  );
  expect((await on(now).onAdvance.balance(id)).overpaid).toBe("30.00");
  expect(listed.map(({ cents }) => cents)).toEqual([3000]);
});

it.each<[string, Step, string]>([
  ["both receipts stand", nothing, "bill.corrected_twice"],
  ["this box's is voided before the check", voided, "handover.payment_difference"],
])(
  "leaves one alert on a part-paid bill printed here once the records are back: %s",
  async (_name, then, code) => {
    const old = await provisionOldBox(main.db);
    const id = await table(old);
    await pay("10.00")(old, id);
    const now = await takeOverOnCopy(old);
    const at = { partyId: on(old).partyOf(id), tabId: id };
    await addDish(old.venue, at, old.venue.offerFor("Small beer"), "fire");
    await pay("23.00")(old, id);
    await returnedTo(now, old);
    await answerNotPaid(now, id);
    await print(now, id);
    await then(now, id);
    await told(old, now);
    const open = sql`select code from incidents where acknowledged_at is null`;
    expect(now.venue.db.all(open)).toEqual([{ code }]);
  },
);

it("says once that two old boxes' payments of a part-paid bill differ", async () => {
  const first = await provisionOldBox(main.db);
  const id = await table(first);
  await pay("10.00")(first, id);
  const second = await takeOverOnCopy(first);
  const third = await takeOverOnCopy(second, "M");
  for (const box of [first, second]) {
    const at = { partyId: on(box).partyOf(id), tabId: id };
    await addDish(box.venue, at, box.venue.offerFor("Small beer"), "fire");
    if (box === second) await answerNotPaid(box, id);
    await pay("23.00")(box, id);
    await returnedTo(third, box);
  }
  const alerts = third.venue.db.all(sql`select code from incidents`);
  expect(alerts).toEqual([{ code: "handover.payment_difference" }]);
});

it.each([true, false])(
  "files and reports the old box's sale after both boxes cancelled one receipt (it had filed its own: %s)",
  async (filed) => {
    const old = await provisionOldBox(main.db);
    const agency = standInAgency();
    const sell = async (dish: string, amount: string) =>
      pay(amount)(old, await on(old).advances.seated(dish));
    const id = await on(old).advances.seated("Wine box");
    const receipt = await printBill(old.venue, { partyId: on(old).partyOf(id) }, id, true);
    expect(receipt.status, JSON.stringify(receipt.json)).toBe(200);
    await agency.file(old);
    const now = await takeOverOnCopy(old);
    await sell("Salad bowl", "20.00");
    await answerNotPaid(now, id);
    for (const { venue } of [old, now]) {
      const override = { personId: venue.adminId, pin: "1234" };
      const cancelled = await cancelBillOnTill(venue, id, { override });
      expect(cancelled.status, JSON.stringify(cancelled.json)).toBe(200);
    }
    if (filed) await agency.file(old);
    await agency.file(now);
    await sell("Small plate", "5.00");

    expect(await returnedTo(now, old)).toEqual([true]);
    await agency.file(now);

    const { db } = now.venue;
    const filedAs = db
      .all<{ id: string }>(sql`select id from sales order by invoice_number`)
      .map(async ({ id: sale }) =>
        (await filedRecordsOf(db, sale)).map(({ kind, state }) => `${kind} ${state}`).sort(),
      );
    const sold = ["invoice aceptado"];
    const cancelled = ["cancellation aceptado", "cancellation aceptado", ...sold];
    expect(await Promise.all(filedAs)).toEqual([cancelled, sold, sold]);
    const month = { year: expect.any(String), month: expect.any(String), checked: 5 };
    const clean = { lostAck: [], noTrace: [], drift: [], incidentsRaised: 0 };
    expect(await agency.compare(now)).toEqual([{ ...month, ...clean }]);
    expect(db.all(sql`select code from incidents`)).toEqual([]);

    const clock = await inTx(now.venue, readVenueClock);
    const businessDay = businessDayAt(clock, new Date());
    const day = { ...clock, businessDay, from: businessDay, to: businessDay };
    const close = await inTx(now.venue, (tx) => computeDailyClose(tx, day));
    const { invoices } = await inTx(now.venue, (tx) => listAccountantExport(tx, day));
    expect(close.vat.grossTotal).toBe("25.00");
    const listed = invoices.map((row) => `${row.invoiceNumber} ${row.invoiceType} ${row.total}`);
    expect(listed.join()).toBe("A/1 F2 25.00,A/2 F2 20.00,A/3 F2 5.00,A/1 void -25.00");
  },
);
