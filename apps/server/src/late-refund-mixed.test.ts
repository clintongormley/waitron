import { randomUUID } from "node:crypto";
import { eq, sql } from "drizzle-orm";
import { beforeEach, expect, it, onTestFinished, vi } from "vitest";
import { listAdjustmentReasons } from "@waitron/adjustments";
import { loginWithPin } from "@waitron/identity";
import { computeDailyClose } from "@waitron/reporting";
import { AppError, businessDayAt, decimal } from "@waitron/shared";
import {
  incidents,
  invoiceCorrectionRefunds,
  invoiceCorrections,
  printJobs,
  refunds,
  sales,
  unpaidDepartures,
} from "@waitron/db";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { manifestSets, migrationOptionsFor } from "@waitron/migrations";
import { filedInvoiceOf } from "@waitron/fiscal-verifactu/test/invoice-records.js";
import { captureAlerts } from "@waitron/payments/test/capture-alerts.js";
import {
  SumUpCloudProvider,
  type SumUpClient,
  type SumUpTransaction,
} from "@waitron/payments-sumup";
import { readBillEditState } from "./bill-editing.js";
import { paidUncorrected } from "./day-close-reopened.js";
import { readFindBill, readFindBills } from "./find-bill-bills.js";
import { parseBillsQuery } from "./find-bill-query.js";
import { storeFoundRefunds } from "./found-refunds.js";
import { billsWithFoundRefund } from "./late-deposit-refund.js";
import { VENUE_SERVICE } from "./modules.js";
import * as reopenedMoney from "./reopened-bill-money.js";
import { recoverTenderRefunds } from "./tender-refund-recovery.js";
import { attestTenderRefund } from "./tender-refund-sends.js";
import { SESSION_COOKIE } from "./till-session.js";
import { addDish } from "./testing/added-dish.js";
import type { AdvanceVenue } from "./testing/advance-bills.js";
import { ACME, bookedParty } from "./testing/booked-party.js";
import {
  inTx,
  refundAsManager,
  send,
  strandedPending,
  takeContribution,
} from "./testing/bill-venue.js";
import { newDayCloseJob, wantedFarAhead } from "./testing/day-close-job.js";
import { dayCloseReopenedSteps } from "./testing/day-close-reopened-steps.js";
import { openCorrection } from "./testing/invoice-correction.js";
import { printedLines } from "./testing/decode-ticket.js";
import { pressClose } from "./testing/exactly-paid-fixture.js";
import {
  answerNotPaid,
  comesBack,
  provisionOldBox,
  takeOverOnCopy,
} from "./testing/taken-over-box.js";
import { clockDayAfter } from "./testing/later-sale-date-fixture.js";
import { printBill, reopenInPlace, serve } from "./testing/split-after-print-fixture.js";
import { chooseVenuePrinters, receiptPrinter } from "./testing/venue-printing.js";
import { testTradingAdmission } from "./testing/trading-admission.js";

let at: AdvanceVenue;
const database = useVenueDb({
  migrations: migrationOptionsFor(manifestSets(), null),
  timeoutMs: 60000,
});
beforeEach(async () => {
  at = await provisionOldBox(database.db);
});
const on = dayCloseReopenedSteps(() => at);
const PLATE = "Small plate";

/** Has the card reader of the box in use answer from `events`, the card company's own refunds. */
function connect(events: NonNullable<SumUpTransaction["refundEvents"]>) {
  const { db, card, clock, cfg, backend } = at.venue;
  const sumup = new SumUpCloudProvider({
    db,
    captureAlerts,
    incidents: async () => true,
    client: {
      findTransaction: async ({ id }: { id: string }) => ({
        id,
        status: "SUCCESSFUL",
        currency: "EUR",
        timestamp: clock.now().instant.toISOString(),
        amount: decimal("20.00"),
        refundEvents: [...events],
      }),
      sendRefund: async () => ({ httpStatus: 201 }),
    } as unknown as SumUpClient,
  });
  Object.assign(card, {
    refundResendWindowMs: null,
    existingRefundRefs: sumup.existingRefundRefs.bind(sumup),
    lookupRefund: sumup.lookupRefund.bind(sumup),
    sendRefund: sumup.sendRefund.bind(sumup),
  });
  const admission = testTradingAdmission();
  return { admission, db, backend, clock, cfg, refundProviderFor: async () => card };
}

const FULL = { invoiceType: "F1", recipient: ACME };
/** Each bill has a 10.00 card deposit and is then paid whole. A plate is 5.00, the snack 4.00. */
const BILLS = {
  snack: { dishes: [PLATE, PLATE, "Snack"], rest: "4.00" },
  plates: { dishes: [PLATE, PLATE, PLATE], rest: "5.00" },
  "two deposits": { dishes: [PLATE, PLATE, PLATE], rest: "2.00", second: "3.00" },
  "two VAT rates": { dishes: [PLATE, "Wine"], rest: "5.00", takeaway: true },
  /** Its deposit has a full invoice. */
  "full invoice": { dishes: [PLATE, PLATE, PLATE], rest: "5.00", invoice: FULL },
  /** Not paid beyond its deposit, so never closed. */
  unpaid: { dishes: [PLATE, PLATE, PLATE], rest: undefined },
  "unpaid, full invoice": { dishes: [PLATE, PLATE, PLATE], rest: undefined, invoice: FULL },
  "unpaid, two deposits": { dishes: [PLATE, PLATE, PLATE, PLATE], rest: undefined, second: "5.00" },
  "booking payment": { dishes: [PLATE, PLATE, PLATE], rest: "2.00", booking: "3.00" },
};
type Kind = keyof typeof BILLS;

/** A bill with a booking payment of `amount` moved onto it. */
async function withBookingPayment(dishes: string[], amount: string) {
  const { billId, advanceSaleId } = await bookedParty(at, "Set dinner", {
    ...{ dishes, amount, invoice: "ticket" },
  });
  const path = `/api/working-orders/${billId}/booking-payments`;
  const body = { submissionId: randomUUID(), advanceSaleId };
  const moved = await send(at.venue.app, at.venue.cookie, "POST", path, body);
  expect(moved, JSON.stringify(moved.json)).toMatchObject({ status: 200 });
  return billId;
}

/** Runs `step` while the box's check of its own records stops filing. */
async function unfiled(step: () => Promise<unknown>) {
  const check = vi.spyOn(at.venue.backend, "checkIntegrity").mockResolvedValue({
    ok: false,
    checked: 1,
    issues: [{ code: "predecessor-hash-mismatch", params: {} }],
  } as never);
  await step().finally(() => check.mockRestore());
}

/** One of {@link BILLS}, paid whole and reopened, and what staff and the card company do to it. */
async function reopenedBill(kind: Kind) {
  const { dishes, rest, second, booking, takeaway, invoice } = {
    ...{ second: undefined, booking: undefined, takeaway: false, invoice: undefined },
    ...BILLS[kind],
  };
  const id = booking
    ? await withBookingPayment(dishes, booking)
    : await on.advances[takeaway ? "seatedTakeaway" : "seated"](...dishes);
  const deposit = await on.advances.cardDeposit(id, "10.00", "reader", invoice);
  if (second) await on.advances.advance(id, second);
  if (rest) {
    await takeContribution(at.venue, id, rest);
    await on.reopen(id);
  }

  const events: NonNullable<SumUpTransaction["refundEvents"]> = [];
  let deps = connect(events);
  let counted: typeof refunds.$inferSelect;
  let passes = 0;
  let spare: AdvanceVenue | undefined;

  const balance = () => on.onAdvance.balance(id);
  const give = async (from: "deposit" | "till", amount: string, cashInstead: boolean) => {
    const paid = (await balance()).payments.find(
      ({ saleId }) => (saleId === deposit) === (from === "deposit"),
    )!;
    return refundAsManager(at.venue, id, paid.id, amount, {
      overpaid: true,
      ...(cashInstead && { cashInstead }),
    });
  };
  const recover = async () => {
    const now = at.venue.clock.now();
    const instant = new Date(now.instant.getTime() + 120_000 * ++passes);
    await recoverTenderRefunds({
      ...deps,
      clock: { ...deps.clock, now: () => ({ ...now, instant }) },
    });
  };
  const arrive = () => {
    events.push({
      id: `late-${events.length}`,
      amount: decimal((counted.appliedAmount / 100).toFixed(2)),
      status: "REFUNDED",
      timestamp: counted.sentAt!,
    });
    return recover();
  };
  /** How many refunds the box stores from the deposit's list at the card company. */
  const look = async () => {
    const { id: payment } = at.venue.db.get<{ id: string }>(sql`select id from payments
      where bill_payment_id in (select bill_payment_id from bill_advances
        where advance_sale_id = ${deposit})`)!;
    const now = at.venue.clock.now().instant;
    const listed = events.map((event) => ({
      providerRefundRef: String(event.id),
      amount: decimal(String(event.amount)),
      at: new Date(event.timestamp!),
    }));
    const box = { nodeId: at.venue.cfg.nodeId, now };
    return (await inTx(at.venue, (tx) => storeFoundRefunds(tx, box, payment, listed))).length;
  };
  const close = (how: "print" | "unchanged") => on.onAdvance.close(id, how);

  /** Staff record the card refund just asked for as not refunded. */
  async function count() {
    counted = at.venue.db
      .select()
      .from(refunds)
      .orderBy(sql`rowid desc`)
      .get()!;
    expect(counted.state).toBe("pending");
    const answer = { attestedBy: at.venue.adminId, note: "Not listed" };
    await attestTenderRefund(deps, counted.id, "failed", answer);
  }

  /** Each press answers what the box did; undefined where the step checks it itself. */
  const presses: Record<string, (amount: string) => Promise<{ status: number } | void>> = {
    off: (amount) => on.onAdvance.discount(id, "Snack", amount).then(() => {}),
    async cut(plates) {
      for (let i = 0; i < Number(plates); i++) await on.onAdvance.cancel(id, PLATE);
    },
    "drop wine": () => on.onAdvance.cancel(id, "Wine").then(() => {}),
    cash: (amount) => give("deposit", amount, true),
    "till cash": (amount) => give("till", amount, false),
    /** A card refund then {@link count}ed. */
    async card(amount) {
      expect(await give("deposit", amount, false)).toMatchObject({ status: 200 });
      await count();
    },
    arrive,
    "arrive unfiled": () => unfiled(arrive),
    /** Somebody gave money back on the deposit in the card company's own app. */
    async "app refund"(amount) {
      events.push({
        id: `app-${events.length}`,
        amount: decimal(amount),
        status: "REFUNDED",
        timestamp: at.venue.clock.now().instant.toISOString(),
      });
      expect(await look()).toBe(1);
    },
    /** The card company's list is read again, with nothing new on it. */
    async "read again"() {
      expect(await look()).toBe(0);
    },
    /** The box's next card check. */
    check: recover,
    tip: (overpaid) =>
      send(
        ...[at.venue.app, at.venue.cookie, "POST"],
        `/api/working-orders/${id}/overpaid/keep-as-tip`,
        { submissionId: randomUUID(), overpaid },
      ),
    pay: async (amount) =>
      on.advances.cash(id, amount, {
        expectedEdit: await inTx(at.venue, (tx) => readBillEditState(tx, id)),
      }),
    close: () => pressClose(at.venue, at.venue.cookie, id),
    print: () => close("print"),
    async "day close"() {
      await newDayCloseJob(at.venue, { at: (await on.nextDayClose()).at }).pass();
    },
    async "next day close"() {
      const { at: first } = await on.nextDayClose();
      await newDayCloseJob(at.venue, { at: new Date(first.getTime() + 86_400_000) }).pass();
    },
    "day close unfiled": () => unfiled(() => presses["day close"]!("")),
    /** The close of the day before the one the bill was opened in. */
    async "yesterday's close"() {
      await newDayCloseJob(at.venue, { at: new Date() }).pass();
    },
    serve: () => serve(at.venue, { partyId: on.partyOf(id) }, id).then(() => {}),
    "payment under way": () => strandedPending(at.venue, id, 500).then(() => {}),
    "for a later day": async () => wantedFarAhead(at.venue, id),
    reopen: () => on.reopen(id).then(() => {}),
    async "print with a dish held"() {
      const party = { partyId: on.partyOf(id), tabId: id };
      await addDish(at.venue, party, at.offerFor("Snack"), "hold");
      return printBill(at.venue, party, id, true);
    },
    /** On the next day, which takes a manager's PIN. */
    async "reopen by PIN"() {
      const app = at.venue.appAt(await clockDayAfter(at.venue, id));
      expect((await reopenInPlace(at.venue, id, { app })).json).toMatchObject({
        code: "authorization.not_permitted",
      });
      return reopenInPlace(at.venue, id, {
        app,
        approver: { personId: at.venue.adminId, pin: "1234" },
      });
    },
    async "other box takes over"() {
      spare = await takeOverOnCopy(at);
    },
    async "on the new box"() {
      at = spare!;
      deps = connect(events);
    },
    /** Staff answer the new box's question about the copied bill. */
    "not paid there": () => answerNotPaid(at, id),
    /** Days later its records come back twice, and the card company answers the other box too. */
    async "old box returns"() {
      const old = at;
      at = spare!;
      const now = new Date(old.venue.clock.now().instant.getTime() + 4 * 86_400_000);
      await comesBack(old, at, now);
      await comesBack(old, at, now);
      deps = connect(events);
      await recover();
    },
  };

  /** Presses each step of a list such as `cut 1, card 5, arrive`; every press must be accepted. */
  async function press(steps: string) {
    for (const step of steps.split(", ")) {
      const [, name, amount] = /^(.*?)(?: (\d+))?$/.exec(step)!;
      const money = name === "cut" ? amount! : `${amount}.00`;
      const done = await presses[name!]!(money);
      if (done) expect(done, `${step}: ${JSON.stringify(done)}`).toMatchObject({ status: 200 });
    }
  }
  const filed = () =>
    at.venue.db.all<{ total: number; prints: number }>(sql`select total / 100 as total,
      (select count(*) from print_jobs p where p.sale_id = sales.id) as prints
      from sales order by rowid`);
  async function figures(): Promise<Figures> {
    const { outstanding, overpaid, payments } = await balance();
    const offer = payments.find(({ saleId }) => saleId === deposit)!.refundable!.applied;
    return [
      Math.max(0, Number(outstanding)),
      Number(overpaid ?? 0),
      Number(offer),
      filed().reduce((sum, { total }) => sum + total, 0),
    ];
  }
  return { id, deposit, press, give, count, balance, figures, filed, close, deps: () => deps };
}

/** Owed, overpaid, offered to refund from the deposit, and filed in all, in euros. */
type Figures = [owed: number, over: number, offer: number, filed: number];

/** Each bill is reopened first. A list of steps is followed by what the bill must then say; on a
 * closed bill, whose other figures can be wrong until Reopen, mostly by what is filed alone. */
const CASES: [name: string, bill: Kind, ...steps: (string | Figures | number)[]][] = [
  ["no late refund: 3 back in cash", "snack", "off 3, cash 3, close", [0, 0, 7, 11]],
  [
    "no late refund: closed too high by the day close",
    "plates",
    "cut 2, day close, check",
    10,
    "reopen, cash 10, close",
    [0, 0, 0, 5],
  ],

  // The late refund finds the bill reopened.
  ["late 5, then 3 cash", "snack", "cut 1, card 5, arrive, off 3, cash 3, close", [0, 0, 2, 6]],
  [
    "late 5, then a tip partly from the deposit",
    "snack",
    "cut 1, card 5, arrive, cut 1, tip 5, close",
    [0, 0, 4, 4],
  ],
  ["3 cash, then late 5", "snack", "off 3, cash 3, cut 1, card 5, arrive, close", [0, 0, 2, 6]],
  [
    "two late ones and cash",
    "snack",
    "off 2, card 2, cut 1, arrive, card 5, arrive, off 1, cash 1, close",
    [0, 0, 2, 6],
  ],
  [
    "3 cash, 5 cash instead, then late 5",
    "snack",
    "off 3, cash 3, cut 1, card 5, cash 5, arrive",
    [5, 0, 0, 14],
    "pay 5, close",
    [0, 0, 0, 6],
  ],
  [
    "nothing left on the deposit's receipt",
    "plates",
    "cut 1, cash 5, cut 1, card 5, cash 5, arrive",
    [5, 0, 0, 15],
    "pay 5, close",
    [0, 0, 0, 5],
  ],
  [
    "more than the open correction has room for",
    "plates",
    "cut 2, card 10, cash 2, arrive",
    [2, 0, 0, 15],
    "pay 2, close",
    [0, 0, 0, 5],
  ],
  [
    "the same, closed by the day close",
    "plates",
    "cut 2, card 10, cash 2, arrive, pay 2, day close",
    [0, 0, 0, 5],
  ],
  [
    "a tip from the deposit, then late 8",
    "plates",
    "cut 2, card 8, tip 10, cut 1, arrive, pay 3, close",
    [0, 0, 0, 0],
  ],

  // The late refund finds the bill closed.
  [
    "late 5 on a meal of 5",
    "plates",
    "cut 2, card 5, day close, arrive, check",
    [0, 0, 5, 10],
    "reopen",
    [0, 5, 5, 10],
    "till cash 5, close",
    [0, 0, 5, 5],
  ],
  [
    "late 10 on a meal of 5",
    "plates",
    "cut 2, card 10, day close, arrive, check",
    [5, 0, 0, 10],
    "reopen",
    [0, 0, 0, 10],
    "close",
    [0, 0, 0, 5],
  ],
  [
    "late 10 on a meal of 5, checked and a tip kept after Reopen",
    "plates",
    "cut 2, card 10, day close, arrive, reopen, check, cut 1, tip 5, close",
    [0, 0, 0, 0],
  ],
  [
    "late 10 on a meal of 5, closed again by the day close",
    "plates",
    "cut 2, card 10, day close, arrive, reopen, day close",
    [0, 0, 0, 5],
  ],
  [
    "late 10 on a meal of 0",
    "plates",
    "cut 3, card 10, day close, arrive",
    10,
    "reopen, till cash 5, close",
    [0, 0, 0, 0],
  ],
  [
    "late 10 on a meal of 5, 2 back in cash",
    "plates",
    "cut 2, card 10, cash 2, day close, arrive",
    8,
    "reopen",
    [2, 0, 0, 8],
    "pay 2, close",
    [0, 0, 0, 5],
  ],
  [
    "the cash given instead already corrected",
    "snack",
    "off 3, cash 3, cut 1, card 5, cash 5, close, arrive",
    6,
    "reopen",
    [5, 0, 0, 6],
    "print",
    [5, 0, 0, 6],
    "reopen",
    [5, 0, 0, 6],
    "pay 5",
    [0, 0, 0, 6],
  ],
  [
    "the same, and the rest of the meal taken off",
    "plates",
    "cut 1, card 5, cash 5, close, arrive, reopen, check, cut 2, till cash 5, close",
    [0, 0, 0, 0],
  ],
  [
    "the first of two deposits",
    "two deposits",
    "cut 2, card 10, day close, arrive",
    13,
    "reopen",
    [0, 0, 0, 13],
    "close",
    [0, 0, 0, 5],
  ],
  [
    "the deposit beside a booking payment",
    "booking payment",
    "cut 2, card 10, day close, arrive",
    13,
    "reopen, close",
    [0, 0, 0, 5],
  ],

  // Money given back in the card company's own app.
  [
    "app 5 on a closed meal of 5",
    "plates",
    "cut 2, day close, app refund 5, reopen, read again",
    [0, 5, 5, 10],
    "till cash 5, close, read again, close",
    [0, 0, 5, 5],
  ],
  ["app 5 on a reopened bill", "plates", "cut 2, app refund 5, till cash 5, close", [0, 0, 5, 5]],
  [
    "app 10 on a meal of 5, which the guest pays again",
    "plates",
    "cut 2, till cash 5, day close, app refund 10, reopen",
    [5, 0, 0, 10],
    "pay 5, close",
    [0, 0, 0, 5],
  ],
  [
    "app 10 on a meal of 5, left unpaid to the day close",
    "plates",
    "cut 2, till cash 5, day close, app refund 10, reopen, next day close",
    5,
  ],
  [
    "app 3 and 2 in cash",
    "plates",
    "cut 2, till cash 5, day close, app refund 3, reopen, cash 2, close",
    [0, 0, 5, 5],
  ],
  [
    "app 10 on a meal of 0",
    "plates",
    "cut 3, day close, app refund 10, reopen, till cash 5, close",
    [0, 0, 0, 0],
  ],
  [
    "5 in cash, then app 10, and the last dish taken off, left to the day close",
    "plates",
    "cut 2, till cash 5, cash 5, day close, app refund 10, reopen, cut 1, next day close",
    0,
  ],
  [
    "the same, paid again, closed and reopened",
    "plates",
    "cut 2, till cash 5, cash 5, day close, app refund 10, reopen, pay 10, close",
    5,
    "reopen, cut 1, tip 5, close",
    [0, 0, 0, 0],
  ],
  [
    "app 5 again after a second Reopen",
    "plates",
    "cut 2, day close, app refund 5, reopen, till cash 5, close, reopen, app refund 5",
    [5, 0, 0, 5],
    "pay 5, close",
    [0, 0, 0, 5],
  ],
  [
    "app 5 again with the last dish taken off after a second Reopen",
    "plates",
    "cut 2, day close, app refund 5, reopen, till cash 5, close, reopen, cut 1, app refund 5, close",
    [0, 0, 0, 0],
  ],
  [
    "7 in cash, app 5 and late 3, which is more than the deposit",
    "plates",
    "cut 2, card 3, cash 7, day close, app refund 5, arrive, reopen, pay 5, close",
    [0, 0, 0, 5],
  ],
  [
    "7 in cash, then app 5, on a meal of 0",
    "plates",
    "cut 3, cash 7, app refund 5, till cash 3, close",
    [0, 0, 0, 0],
  ],

  // The same on a bill never closed by staff.
  [
    "app 5 on an open bill, whose guest pays the rest",
    "unpaid",
    "app refund 5",
    [10, 0, 5, 10],
    "pay 10",
    [0, 0, 5, 15],
  ],
  [
    "app 5 on an open bill, then the day close, Reopen and Close",
    "unpaid",
    "cut 2, app refund 5, day close",
    5,
    "reopen, close",
    [0, 0, 5, 5],
  ],

  // The late refund reaches the box that was replaced, whose records then come back to the new one.
  [
    "3 cash, then late 5 at the replaced box",
    "snack",
    "off 3, cash 3, cut 1, card 5, other box takes over, arrive, old box returns",
    [0, 0, 0, 14],
    "not paid there, close",
    [0, 0, 2, 6],
  ],
  [
    "late 10 at the replaced box, on a closed bill",
    "plates",
    "cut 2, card 10, day close, other box takes over, arrive, old box returns",
    10,
    "reopen, close",
    [0, 0, 0, 5],
  ],
];
for (const [name, bill, ...steps] of CASES)
  it(name, async () => {
    const b = await reopenedBill(bill);
    for (const step of steps)
      if (typeof step === "string") await b.press(step);
      else if (typeof step === "number") expect((await b.figures())[3]).toBe(step);
      else expect(await b.figures()).toEqual(step);
  });

// A limit (A2726, docs/backlog/fiscal.md): a right answer here may replace these figures.
it("refuses Close, and files 3 too much at the day close, when two deposits gave back 20 of 15", async () => {
  const b = await reopenedBill("two deposits");
  await b.press("cut 3, card 10, cash 10, day close, arrive, reopen");
  expect(await b.figures()).toEqual([5, 0, 0, 3]);
  await b.press("pay 5");
  expect(await b.close("print")).toMatchObject({ json: { code: "bill.overpaid" } });
  await b.press("next day close");
  expect(on.billOf(b.id).status).toBe("settled");
  expect((await b.figures())[3]).toBe(3);
});

it.each([
  ["used up its deposit", "plates", "cut 2, card 10, day close, arrive"],
  ["fits its deposit", "plates", "cut 2, card 5, day close, arrive"],
  ["came back in cash too", "two deposits", "cut 3, card 10, cash 10, day close, arrive", "twice"],
] as const)(
  "raises one alert for a closed bill's late refund that %s, and leaves it to staff",
  async (_, bill, steps, twice?) => {
    const b = await reopenedBill(bill);
    const alerts = () =>
      at.venue.db.select().from(incidents).where(eq(incidents.code, "bill.refund_found")).all();
    await b.press(`${steps}, check, check`);
    const [alert, ...more] = alerts();
    expect(more).toEqual([]);
    expect(alert).toMatchObject({ acknowledgedAt: null, params: { orderId: b.id, receipt: true } });
    expect(alert!.params.lateOutcome).toBe(twice);
    await b.press("reopen, check");
    expect(alerts()).toMatchObject([{ acknowledgedAt: null }]);
    at.venue.db.run(sql`update incidents set acknowledged_at = detected_at`);
    await b.press("check");
    expect(alerts()).toMatchObject([{ acknowledgedAt: expect.any(String) }]);
  },
);

it.each([
  ["late 10 back", "plates", "cut 2, card 10, day close, arrive, reopen", "5.00", "0.00"],
  ["2 back in cash", "plates", "cut 2, card 10, cash 2, day close, arrive, reopen", "3.00", "2.00"],
  [
    "20 back of 15",
    "two deposits",
    "cut 3, card 10, cash 10, day close, arrive, reopen",
    "-5.00",
    "5.00",
  ],
  [
    "late 10 back at the replaced box",
    "plates",
    "cut 2, card 10, day close, other box takes over, arrive, old box returns, reopen",
    "5.00",
    "0.00",
  ],
  ["nothing back after the day close", "plates", "cut 2, day close, reopen", "15.00", "0.00"],
  ["cash back after the day close", "plates", "cut 2, day close, reopen, cash 10", "5.00", "0.00"],
  ["cash back, never closed again", "plates", "cut 2, cash 10", "5.00", "0.00"],
] as const)("lists a reopened bill as Pay says: %s", async (_, bill, steps, paid, stillOwed) => {
  const b = await reopenedBill(bill);
  await b.press(steps);
  expect((await b.figures())[0]).toBe(Number(stillOwed));
  expect((await b.balance()).received).toBe(paid);
  expect(await inTx(at.venue, (tx) => readFindBill(tx, b.id))).toMatchObject({ paid, stillOwed });
});

it("filters and sorts the Bills list by what a late refund leaves a reopened bill owing", async () => {
  const b = await reopenedBill("plates");
  await b.press("cut 2, card 10, day close, arrive, reopen");
  const { db } = at.venue;
  const { id: saleId } = db.select().from(sales).where(eq(sales.workingOrderId, b.id)).get()!;
  const left = { workingOrderId: b.id, saleId, amount: 500, reason: "Left", reopenings: 1 };
  db.insert(unpaidDepartures)
    .values({ ...left, source: "business_day_close" })
    .run();
  const other = await on.advances.seated(PLATE);
  await on.advances.advance(other, "3.00");
  const list = async (asked: Record<string, string>) => {
    const query = parseBillsQuery(new URLSearchParams(asked));
    const { rows } = await inTx(at.venue, (tx) => readFindBills(tx, query));
    return rows.map(({ workingOrderId }) => workingOrderId);
  };
  expect.soft(await list({ sort: "paid", direction: "ascending" })).toEqual([other, b.id]);
  expect.soft(await list({ owed: "true" })).toEqual([]);
});

it("works out a reopened bill's money only for a Bills list whose zones show it", async () => {
  const b = await reopenedBill("plates");
  const read = vi.spyOn(reopenedMoney, "reopenedBillMoney");
  onTestFinished(() => read.mockRestore());
  const list = async (zone: string) => {
    read.mockClear();
    const { rows } = await inTx(at.venue, (tx) =>
      readFindBills(tx, parseBillsQuery(new URLSearchParams()), (id) =>
        VENUE_SERVICE.orderInZones(id, [zone]),
      ),
    );
    return [rows.map((row) => row.workingOrderId), read.mock.calls.map(([, ids]) => ids)];
  };
  expect(await list(at.venue.zoneId)).toEqual([[b.id], [[b.id]]]);
  expect(await list(randomUUID())).toEqual([[], [[]]]);
});

/** The card payment the receipt `id` lists when opened, and the paper Print again prints. */
async function copyOf(id: string) {
  const { app, cookie, db } = at.venue;
  const path = `/api/transactions/${id}`;
  const shown = await send(app, cookie, "GET", `${path}/receipt`);
  expect(await send(app, cookie, "POST", `${path}/reprint`, {})).toMatchObject({ status: 200 });
  const { payload } = db
    .select()
    .from(printJobs)
    .where(eq(printJobs.saleId, id))
    .orderBy(sql`rowid desc`)
    .get()!;
  return { payments: shown.json.payments, paper: printedLines(payload) };
}

it.each([
  ["waits on a closed bill, then a reopened one", "cut 2, card 10, day close", "arrive", "reopen"],
  ["is filed by Close", "cut 2, card 10, day close", "arrive, reopen, close"],
  ["cannot be filed", "cut 2, card 10", "arrive unfiled"],
  [
    "comes from the other box",
    "cut 2, card 10, day close, other box takes over",
    "arrive, old box returns",
  ],
])(
  "keeps the whole card payment on a copy of the deposit's receipt when a late refund %s",
  async (...row) => {
    const [, before, ...after] = row;
    const b = await reopenedBill("plates");
    await b.press(before!);
    const first = await copyOf(b.deposit);
    expect(first.payments).toMatchObject([{ method: "card", amount: "10.00", refunds: [] }]);
    for (const steps of after) {
      await b.press(steps);
      expect(await copyOf(b.deposit)).toEqual(first);
    }
  },
);

it("takes an ordinary refund no correction names off a copy of the deposit's receipt", async () => {
  const b = await reopenedBill("plates");
  await b.press("cut 2, day close, app refund 4");
  expect((await copyOf(b.deposit)).payments).toMatchObject([
    { method: "card", amount: "6.00", refunds: [{ amount: "4.00" }] },
  ]);
});

it.each([
  ["the bill is otherwise as last closed", "cut 2, day close, card 5, cash 5, arrive, reopen", 5],
  ["the deposit is more than the meal", "cut 2, card 10, day close, arrive, reopen", 10],
])(
  "says a late refund is still to correct, and files and prints it only once and only at Close, when %s",
  async (_, steps, late) => {
    const b = await reopenedBill("plates");
    await b.press(steps);
    const { db, app, cookie, cfg } = at.venue;
    const stored = () =>
      [sales, invoiceCorrections, invoiceCorrectionRefunds, refunds, incidents].map((table) =>
        db.select().from(table).all(),
      );
    const before = stored();
    const path = `/api/invoice-delivery-options?orderId=${b.id}`;
    const { json } = await send(app, cookie, "GET", path);
    expect(json).toMatchObject({ correctionDue: { fullInvoice: false } });
    expect(json).not.toHaveProperty("nothingToCorrect");
    expect(await paidUncorrected({ ...at.venue, ...b.deps() }, cfg, b.id)).toBe(true);
    expect(await b.close("unchanged")).toMatchObject({
      json: { code: "bill.changed_since_last_close" },
    });
    expect(stored()).toEqual(before);

    const filed = b.filed().length;
    await b.press("close");
    const after = b.filed();
    expect(after.slice(filed).filter(({ total }) => total === -late)).toEqual([
      { total: -late, prints: 1 },
    ]);
    expect((await b.close("print")).status).not.toBe(200);
    await b.press("check");
    expect(b.filed()).toEqual(after);
  },
);

it("files a late refund in the correction staff opened for it, on a bill never closed", async () => {
  const b = await reopenedBill("unpaid");
  const { app, cookie } = at.venue;
  const [reason] = await inTx(at.venue, (tx) => listAdjustmentReasons(tx));
  const override = { personId: at.venue.adminId, pin: "1234" };
  const opened = await openCorrection(
    at.venue,
    b.deposit,
    {
      ...{ submissionId: randomUUID(), gross: "7.00", reasonId: reason!.id, note: "Sent back" },
      ...{ expectedSplit: [{ rate: "10.00", base: "6.36", tax: "0.64" }], override },
    },
    cookie,
  );
  expect(opened.json).toMatchObject({ correction: { state: "open" } });
  const { id } = opened.json.correction as { id: string };
  const sent = await send(app, cookie, "POST", `/api/transactions/${b.deposit}/refunds`, {
    ...{ submissionId: randomUUID(), tenderId: await on.advances.tenderOf(b.deposit), override },
    ...{ appliedAmount: "7.00", tipAmount: "0.00", reason: "Sent back", invoiceCorrectionId: id },
  });
  expect(sent, JSON.stringify(sent.json)).toMatchObject({ status: 200 });
  await b.count();
  await b.press("arrive");
  expect(b.filed()).toEqual([
    { total: 10, prints: 1 },
    { total: -7, prints: 1 },
  ]);
  expect((await on.advances.readCorrection(id)).json).toMatchObject({ state: "filed" });
});

/** The corrections of the deposit's receipt: what each files, who filed it and for whom. */
const correctionsOf = (deposit: string) =>
  at.venue.db.all(sql`select s.total, s.source, s.authorized_by as authorizedBy,
      c.requested_by as requestedBy,
      (select count(*) from print_jobs p where p.sale_id = s.id) as prints,
      (select count(*) from invoice_deliveries d where d.sale_id = s.id and d.status = 'failed')
        as failed
    from sales s join invoice_corrections c on c.corrective_sale_id = s.id
    where s.corrects_sale_id = ${deposit} order by s.rowid`);

it.each([
  ["Close", "reopen", "close", "device", true],
  ["Close, reopened by PIN on the next day", "reopen by PIN", "close", "device", true],
  ["the day close", "reopen", "next day close", "business_day_close", true],
  [
    "the day close, with no printer chosen",
    "reopen",
    "next day close",
    "business_day_close",
    false,
  ],
])(
  "files an app refund's correction at its own VAT rate for whoever reopened the bill, and prints it or lists it as not printed: %s",
  async (_, reopen, end, source, prints) => {
    if (source === "business_day_close" && prints)
      await chooseVenuePrinters(at.venue, {
        receiptPrinterId: (await receiptPrinter(at.venue)).id,
        invoicePrinterId: null,
      });
    const b = await reopenedBill("two VAT rates");
    await b.press(`drop wine, day close, app refund 5, ${reopen}, till cash 5, ${end}`);
    const by = at.venue.db.get<{ reopened: string; approved: string | null }>(sql`
      select reopened_by as reopened, authorized_by as approved from bill_reopenings
      order by rowid desc limit 1`)!;
    expect(by.approved).toBe(reopen === "reopen" ? null : at.venue.adminId);
    expect(by.reopened).not.toBe(at.venue.adminId);
    expect(correctionsOf(b.deposit)).toEqual([
      {
        ...{ total: -500, source, prints: Number(prints), failed: Number(!prints) },
        ...{ requestedBy: by.reopened, authorizedBy: by.approved ?? by.reopened },
      },
    ]);
    expect(on.onAdvance.filedByRate(b.id)).toEqual({ "10.00": 500 });
  },
);

it("prints the correction the day close files of a deposit's full invoice on the venue's invoice printer", async () => {
  const b = await reopenedBill("full invoice");
  const { id: printerId } = await receiptPrinter(at.venue);
  await chooseVenuePrinters(at.venue, { receiptPrinterId: null, invoicePrinterId: printerId });
  await b.press("cut 2, day close, app refund 5, reopen, till cash 5, next day close");
  const { id, vat } = at.venue.db.get<{ id: string; vat: string }>(sql`
    select id, vat_breakdown as vat from sales where corrects_sale_id = ${b.deposit}`)!;
  expect(JSON.parse(vat)).toEqual([{ rate: "10.00", base: "-4.55", tax: "-0.45" }]);
  expect(filedInvoiceOf(at.venue.db, id)).toMatchObject({
    corrects: [{ number: await on.advances.numberOf(b.deposit) }],
  });
  expect(at.venue.db.select().from(printJobs).where(eq(printJobs.saleId, id)).all()).toMatchObject([
    { printerId },
  ]);
  expect(correctionsOf(b.deposit)).toMatchObject([{ failed: 0 }]);
});

it.each([
  ["late, then app", "arrive, app refund 5, reopen", [0, 0, 0, 5]],
  ["app, then late", "app refund 4, arrive, reopen, till cash 1", [0, 0, 1, 5]],
])(
  "files one correction for two refunds, opened by the first stored: %s",
  async (_, steps, figures) => {
    const b = await reopenedBill("plates");
    await b.press(`cut 2, card 5, day close, ${steps}, close`);
    const [first] = at.venue.db.all<{ submission: string }>(sql`select submission_id as submission
    from refunds where state = 'completed' order by rowid`);
    expect(
      at.venue.db.all(sql`select submission_id as submission from invoice_corrections
      where original_sale_id = ${b.deposit} and state = 'filed'`),
    ).toEqual([first]);
    expect(await b.figures()).toEqual(figures);
  },
);

it("leaves an app refund's correction to staff when the day close reopened the bill itself", async () => {
  const b = await reopenedBill("unpaid");
  await b.press("print with a dish held, app refund 5, day close");
  const reopening = on.reopeningOf(b.id);
  expect(reopening).toMatchObject({ how: "day_close", filed: expect.any(String) });
  expect(correctionsOf(b.deposit)).toEqual([]);
  expect((await b.figures())[3]).toBe(15);
});

it.each([
  ["an open bill", "cut 2, app refund 5", "bill.overpaid_changed", "day close", 5],
  [
    "a closed bill",
    "cut 2, day close, app refund 5",
    "advance.taken_off_final_invoice",
    "reopen, close",
    5,
  ],
])(
  "refuses to give back again what the card company returned on %s",
  async (_, steps, code, then, filed) => {
    const b = await reopenedBill("unpaid");
    await b.press(steps);
    expect.soft((await b.figures())[1]).toBe(0);
    const stored = () => at.venue.db.select().from(refunds).all();
    const before = stored();
    expect(await b.give("deposit", "5.00", true)).toMatchObject({ status: 409, json: { code } });
    expect(stored()).toEqual(before);
    await b.press(then);
    expect((await b.figures())[3]).toBe(filed);
  },
);

/** A bill whose 10.00 deposit went back in the card company's app and nobody reopened, and every
 * invoice filed for it after each list of steps, in euros. */
const LEFT_TO_THE_DAY_CLOSE: [name: string, bill: Kind, ...steps: (string | number[])[]][] = [
  ["nothing eaten, found before", "unpaid", "cut 3, app refund 10, day close", [10, -10]],
  [
    "nothing eaten, found after, and the day close again",
    "unpaid",
    "cut 3, day close, app refund 10",
    [10],
    "next day close, read again, next day close, day close",
    [10, -10],
  ],
  ["5 eaten and 5 back, found before", "unpaid", "cut 2, app refund 5, day close", [10, -5, 0]],
  ["5 in the app, then 5 cash", "unpaid", "cut 3, app refund 5, cash 5, day close", [10, -5, -5]],
  ["5 cash, then 5 in the app", "unpaid", "cut 3, cash 5, app refund 5, day close", [10, -5, -5]],
  [
    "5 in the app, the day close, then 5 cash",
    "unpaid",
    "cut 3, app refund 5, day close, cash 5, next day close",
    [10, -5, -5],
  ],
  [
    "5 cash, the day close, then 5 in the app",
    "unpaid",
    "cut 3, cash 5, day close, app refund 5, next day close",
    [10, -5, -5],
  ],
  [
    "the day close, 5 in the app, then 5 cash",
    "unpaid",
    "cut 3, day close, app refund 5, cash 5, next day close",
    [10, -5, -5],
  ],
  [
    "5 eaten and marked served, and 10 back",
    "unpaid",
    "cut 2, serve, app refund 10, day close",
    [10, -10, 5],
  ],
  ["two refunds of 5", "unpaid", "cut 3, app refund 5, app refund 5, day close", [10, -5, -5]],
  [
    "a second deposit of 5, kept",
    "unpaid, two deposits",
    "cut 4, app refund 10, day close",
    [10, 5, -10],
  ],
  ["a full invoice", "unpaid, full invoice", "cut 3, app refund 10, day close", [10, -10]],
  [
    "a failed check of the box's records, then the next day close",
    "unpaid",
    "cut 3, app refund 10, day close unfiled",
    [10],
    "day close",
    [10, -10],
  ],
  [
    "a box that took over",
    "unpaid",
    "cut 3, day close, other box takes over, on the new box, app refund 10, next day close",
    [10, -10],
  ],
  [
    "the old box's correction, back on the new box",
    "unpaid",
    "cut 3, day close, other box takes over, app refund 10, next day close, old box returns, read again, next day close",
    [10, -10],
  ],
  [
    "a copied bill, once staff answer that it was not paid",
    "unpaid",
    "cut 3, other box takes over, on the new box, app refund 10, day close",
    [10],
    "not paid there, day close",
    [10, -10],
  ],
  [
    "guests still at the table",
    "unpaid",
    "cut 3, app refund 10, yesterday's close",
    [10],
    "day close",
    [10, -10],
  ],
  [
    "a payment still under way",
    "unpaid",
    "cut 3, app refund 10, payment under way, day close",
    [10],
  ],
  ["no refund, nothing eaten", "unpaid", "cut 3, day close, next day close", [10]],
  ["no refund, 5 eaten", "unpaid", "cut 2, day close, next day close", [10, 0]],
  ["no refund, an order for a later day", "unpaid", "cut 2, for a later day, day close", [10]],
  [
    "5 back on an order for a later day",
    "unpaid",
    "cut 2, for a later day, app refund 5, day close",
    [10, -5],
  ],

  // Limits (A2793, docs/backlog/replication-cloud.md): a right answer may replace these figures.
  ["15 on the bill, none marked served", "unpaid", "app refund 10, day close", [10, -10]],
  [
    "5 eaten, after a failed check of the box's records",
    "unpaid",
    "cut 2, app refund 5, day close unfiled, day close, next day close",
    [10, 0],
    "reopen, close",
    [10, 0, -5],
  ],
];
it.each(LEFT_TO_THE_DAY_CLOSE)(
  "corrects a deposit returned in the card company's app at the day close: %s",
  async (_, bill, ...steps) => {
    const b = await reopenedBill(bill);
    for (const step of steps)
      if (typeof step === "string") await b.press(step);
      else expect(b.filed().map(({ total }) => total)).toEqual(step);
  },
);

const refundAlerts = () =>
  at.venue.db.select().from(incidents).where(eq(incidents.code, "bill.refund_found")).all();

it.each([
  ["prints", true],
  ["lists as not delivered", false],
])(
  "%s the day close's correction of an app refund, in the opener's name, on the day it is filed",
  async (_, prints) => {
    if (prints)
      await chooseVenuePrinters(at.venue, {
        receiptPrinterId: (await receiptPrinter(at.venue)).id,
        invoicePrinterId: null,
      });
    const b = await reopenedBill("unpaid");
    const { rule, at: closedAt } = await on.nextDayClose();
    const { venueClock } = rule;
    const reportOf = (instant: Date) =>
      inTx(at.venue, (tx) =>
        computeDailyClose(tx, { ...venueClock, businessDay: businessDayAt(venueClock, instant) }),
      );
    await b.press("cut 3, day close, app refund 10");
    const sold = await reportOf(new Date());
    expect(sold.vat.grossTotal).toBe("10.00");
    await b.press("next day close");
    const { by } = at.venue.db.get<{ by: string }>(
      sql`select opened_by as by from parties where id = ${on.partyOf(b.id)}`,
    )!;
    expect(correctionsOf(b.deposit)).toEqual([
      {
        ...{ total: -1000, source: "business_day_close", requestedBy: by, authorizedBy: by },
        ...{ prints: Number(prints), failed: Number(!prints) },
      },
    ]);
    expect(await reportOf(new Date())).toEqual(sold);
    const filedOn = await reportOf(new Date(closedAt.getTime() + 86_400_000));
    expect(filedOn.vat.grossTotal).toBe("-10.00");
    expect(refundAlerts()).toMatchObject([{ acknowledgedAt: null }]);
    expect(await b.give("deposit", "10.00", true)).toMatchObject({ status: 409 });
    expect(b.filed()).toHaveLength(2);
  },
);

it.each([
  ["its", "cut 2, day close, app refund 5", "reopen, close"],
  [
    "the old box's",
    "cut 2, other box takes over, day close, old box returns, not paid there, app refund 5",
  ],
])(
  "the day close files nothing for an app refund on a bill with %s final receipt, and its handled alert stays handled",
  async (_, steps, then?) => {
    const b = await reopenedBill("unpaid");
    await b.press(steps);
    at.venue.db.run(sql`update incidents set acknowledged_at = detected_at`);
    await b.press("next day close");
    expect(refundAlerts()).toMatchObject([{ acknowledgedAt: expect.any(String) }]);
    expect(b.filed().map(({ total }) => total)).toEqual([10, 0]);
    if (!then) return;
    await b.press(then);
    expect(b.filed().map(({ total }) => total)).toEqual([10, 0, -5]);
  },
);

it("looks at the day close for a bill only while an app refund on it waits to be corrected", async () => {
  const b = await reopenedBill("unpaid");
  const { dayStartedAt } = (await on.nextDayClose()).rule;
  const found = () => billsWithFoundRefund(at.venue.db, dayStartedAt);
  await b.press("cut 3, card 5, arrive unfiled");
  expect(found()).toEqual([]);
  await b.press("app refund 5");
  expect(found()).toEqual([b.id]);
  await b.press("day close");
  expect(b.filed().map(({ total }) => total)).toEqual([10, -5, -5]);
  expect(found()).toEqual([]);
});

it("waits for the box's time to correct an app refund at the day close, and leaves its handled alert handled", async () => {
  const b = await reopenedBill("unpaid");
  await b.press("cut 3, app refund 10");
  at.venue.db.run(sql`update incidents set acknowledged_at = detected_at`);
  const waits = vi
    .spyOn(at.venue.backend, "refuseUntilRecordable")
    .mockRejectedValue(new AppError("clock.unconfirmed", {}));
  await b.press("day close").finally(() => waits.mockRestore());
  expect(b.filed().map(({ total }) => total)).toEqual([10]);
  expect(refundAlerts()).toMatchObject([{ acknowledgedAt: expect.any(String) }]);
  await b.press("day close");
  expect(b.filed().map(({ total }) => total)).toEqual([10, -10]);
  expect(refundAlerts()).toMatchObject([{ acknowledgedAt: expect.any(String) }]);
});

/** Makes the bill one whose guests opened its table and paid its deposit from their own phone. */
async function byGuests(billId: string) {
  await inTx(at.venue, async (tx) => {
    tx.run(sql`update parties set opened_by = null, opened_by_customer = 1
      where id = ${on.partyOf(billId)}`);
    const guard = tx.get<{ sql: string }>(
      sql`select sql from sqlite_master where name = 'bill_payments_guard_update'`,
    )!;
    tx.run(sql`drop trigger bill_payments_guard_update`);
    tx.run(sql`update bill_payments set source = 'customer', device_id = null, requested_by = null
      where working_order_id = ${billId}`);
    tx.run(sql.raw(guard.sql));
  });
}

it("corrects an app refund at the day close in the name of whoever last took a dish off a guests' bill", async () => {
  const b = await reopenedBill("unpaid");
  const other = await on.advances.seated(PLATE);
  const { adminId, cookie, cookie2, device2Id } = at.venue;
  // The box's clock steps back a minute between the two cancellations.
  onTestFinished(() => void vi.useRealTimers());
  vi.setSystemTime(Date.now() + 60_000);
  await b.press("cut 2");
  vi.useRealTimers();
  const session = await inTx(at.venue, (tx) =>
    loginWithPin(tx, { deviceId: device2Id, personId: adminId, pin: "1234" }),
  );
  at.venue.cookie = cookie2.replace(/^[^;]*/, `${SESSION_COOKIE}=${session.token}`);
  await b.press("cut 1");
  at.venue.cookie = cookie;
  await on.onAdvance.cancel(other, PLATE);
  await byGuests(b.id);
  await b.press("app refund 10, day close");
  expect(correctionsOf(b.deposit)).toMatchObject([
    { total: -1000, requestedBy: adminId, authorizedBy: adminId },
  ]);
  expect(b.filed().map(({ total }) => total)).toEqual([10, -10]);
  expect(refundAlerts()).toMatchObject([{ acknowledgedAt: null }]);
  expect((await reopenInPlace(at.venue, b.id)).json).toMatchObject({ code: "bill.not_closed" });
  const { lines, ways } = await on.advances.viewOf(b.deposit);
  expect(lines).toMatchObject([{ left: "0.00", credited: "10.00" }]);
  expect(ways).toEqual([]);
});

it("corrects an app refund found after the day close of a guests' bill once, at the next", async () => {
  const b = await reopenedBill("unpaid");
  await b.press("cut 3");
  await byGuests(b.id);
  // The first day close cancels it, naming nobody.
  await addDish(at.venue, { partyId: on.partyOf(b.id), tabId: b.id }, at.offerFor("Snack"), "hold");
  await b.press("day close, app refund 10, next day close");
  expect(correctionsOf(b.deposit)).toMatchObject([
    { total: -1000, requestedBy: at.venue.operatorId, authorizedBy: at.venue.operatorId },
  ]);
  await b.press("next day close");
  expect(b.filed().map(({ total }) => total)).toEqual([10, -10]);
  expect(await b.give("deposit", "10.00", true)).toMatchObject({ status: 409 });
});

it("leaves an app refund to its alert at the day close when no member of staff acted on the bill", async () => {
  const b = await reopenedBill("unpaid");
  await byGuests(b.id);
  await b.press("app refund 10, day close");
  expect(correctionsOf(b.deposit)).toEqual([]);
  expect(b.filed().map(({ total }) => total)).toEqual([10, 5]);
  expect(refundAlerts()).toMatchObject([{ acknowledgedAt: null }]);
});

it("names whoever moved dishes off a guests' bill when nobody cancelled one", async () => {
  const b = await reopenedBill("unpaid");
  await byGuests(b.id);
  const other = await on.moveToNewBill(b.id);
  await b.press("app refund 10");
  await on.moveDish(b.id, other, 1);
  await b.press("day close");
  const { operatorId } = at.venue;
  expect(correctionsOf(b.deposit)).toMatchObject([
    { total: -1000, requestedBy: operatorId, authorizedBy: operatorId },
  ]);
});
