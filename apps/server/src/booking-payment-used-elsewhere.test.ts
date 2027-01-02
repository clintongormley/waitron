import { randomUUID } from "node:crypto";
import { sql } from "drizzle-orm";
import { expect, it } from "vitest";
import { BOOKINGS_PERMISSIONS } from "@waitron/bookings";
import { readHistoryNodes, readVenueClock } from "@waitron/db";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { manifestSets, migrationOptionsFor } from "@waitron/migrations";
import { computeDailyClose } from "@waitron/reporting";
import { businessDayAt } from "@waitron/shared";
import { readBillAdvances } from "./bill-advances.js";
import { readRefundDrawers } from "./drawer-close-reminders.js";
import type { AdvanceVenue } from "./testing/advance-bills.js";
import { inTx, send } from "./testing/bill-venue.js";
import { pressClose } from "./testing/exactly-paid-fixture.js";
import { printBill, serve, split } from "./testing/split-after-print-fixture.js";
import { bookedParty, issueBookingPayment, venueToday } from "./testing/booked-party.js";
import { bookingPaymentCredit } from "./testing/booking-payment-credit.js";
import { dayCloseReopenedSteps } from "./testing/day-close-reopened-steps.js";
import { newDayCloseJob } from "./testing/day-close-job.js";
import {
  answerNotPaid,
  comesBack,
  provisionOldBox,
  returnedTo,
  standInAgency,
  takeOverOnCopy,
} from "./testing/taken-over-box.js";
import { registerModulePermissions, startManagementSession } from "@waitron/identity";
import "./errors.js";

const main = useVenueDb({
  migrations: migrationOptionsFor(manifestSets(), null),
  timeoutMs: 120_000,
});
const on = (b: AdvanceVenue) => dayCloseReopenedSteps(() => b);
async function tables(plates = 3, by = "outside_waitron") {
  const old = await provisionOldBox(main.db);
  const dishes = Array<string>(plates).fill("Small plate");
  const place = by === "cash" ? (await inTx(old.venue, readRefundDrawers))[0]!.id : by;
  const paid = { amount: "10.00", invoice: "ticket", place } as const;
  const b = await bookedParty(old, "Set dinner", { dishes, ...paid });
  return { old, ...b, mia: b.advanceSaleId, other: await on(old).advances.seated(...dishes) };
}
const take = (box: AdvanceVenue, billId: string, advanceSaleId: string) =>
  send(box.venue.app, box.venue.cookie, "POST", `/api/working-orders/${billId}/booking-payments`, {
    submissionId: randomUUID(),
    advanceSaleId,
  });
const cash = (box: AdvanceVenue, id: string, n: string) => on(box).settled.pay(id, "cash", n);
const papersGone = ({ venue: { db } }: AdvanceVenue) => {
  db.run(sql`update print_jobs set status='done', delivered_at=created_at where status='queued'`);
  db.run(sql`update invoice_deliveries set status='sent' where status='queued'`);
};
async function adminSession(box: AdvanceVenue): Promise<string> {
  registerModulePermissions(BOOKINGS_PERMISSIONS);
  return (
    await inTx(box.venue, (tx) =>
      startManagementSession(tx, { method: "password", personId: box.venue.adminId }),
    )
  ).token;
}

async function paidThere(by?: string) {
  const { old, billId, other, mia } = await tables(3, by);
  const now = await takeOverOnCopy(old);
  on(old).ok(await take(old, other, mia));
  await cash(old, other, "5.00");
  return { now, old, billId, other, mia };
}

async function offered({ venue }: AdvanceVenue, id: string) {
  const response = await send(venue.app, venue.cookie, "GET", `/api/working-orders/${id}/payments`);
  expect(response.status).toBe(200);
  const waiting = response.json.bookingPaymentsWaiting as { left: string }[];
  return waiting.map(({ left }) => left);
}

async function filed(box: AdvanceVenue) {
  const agency = standInAgency();
  await agency.file(box);
  return agency.holds(box);
}

it("drops a payment spent on another bill from Pay and refuses a stale selection", async () => {
  const { now, old, billId, mia } = await paidThere();
  await answerNotPaid(now, billId);
  expect(await offered(now, billId)).toEqual(["10.00"]);
  await returnedTo(now, old);
  expect.soft(await offered(now, billId)).toEqual([]);
  expect(await take(now, billId, mia)).toMatchObject({
    status: 409,
    json: { code: "advance.not_waiting" },
  });
  expect((await on(now).onAdvance.balance(billId)).payments).toEqual([]);
  await cash(now, billId, "15.00");
  expect(await filed(now)).toBe("30.00");
});

it.each(["given_back", "kept"] as const)(
  "shows the payment as used and omits it from Dashboard credits (%s)",
  async (outcome) => {
    const { now, old, mia } = await paidThere();
    await returnedTo(now, old);
    const session = await adminSession(now);
    const dashboard = bookingPaymentCredit(
      () => now.venue,
      () => session,
    );
    const details = await inTx(now.venue, (tx) => dashboard.services().describeAdvances(tx, [mia]));
    expect(details).toMatchObject([{ waiting: false, left: null, usedOn: { table: null } }]);
    expect(await dashboard.credit([mia], { outcome })).toEqual([]);
    expect(await filed(now)).toBe("15.00");
  },
);

it.each([true, false])(
  "still offers the payment when continuing the same bill or after charging the other bill here (same bill %s)",
  async (same) => {
    const { now, old, billId, other, mia } = await paidThere();
    await returnedTo(now, old);
    await answerNotPaid(now, other);
    if (!same) {
      await answerNotPaid(now, billId);
      await cash(now, other, "15.00");
      papersGone(now);
    }
    const id = same ? other : billId;
    expect(await offered(now, id)).toEqual(["10.00"]);
    on(now).ok(await take(now, id, mia));
    await cash(now, id, "5.00");
    expect((await on(now).onAdvance.balance(id)).outstanding).toBe("0.00");
  },
);

it.each([true, false])(
  "keeps the other payment available on its own bill (both used there %s)",
  async (both) => {
    const { old, billId, other, mia, bookingId, tableId } = await tables();
    const second = await issueBookingPayment(
      old,
      { bookingId, tableId, day: venueToday() },
      { amount: "4.00", invoice: "ticket" },
    );
    const now = await takeOverOnCopy(old);
    on(old).ok(await take(old, other, mia));
    if (both) on(old).ok(await take(old, other, second));
    await cash(old, other, both ? "1.00" : "5.00");
    await returnedTo(now, old);
    await answerNotPaid(now, other);
    if (both) {
      on(now).ok(await take(now, other, mia));
      expect(await offered(now, other)).toEqual(["4.00"]);
      on(now).ok(await take(now, other, second));
      expect((await on(now).onAdvance.balance(other)).outstanding).toBe("1.00");
      return;
    }
    await answerNotPaid(now, billId);
    expect(await offered(now, billId)).toEqual(["4.00"]);
    on(now).ok(await take(now, billId, second));
    expect(await offered(now, other)).toEqual(["10.00"]);
    await cash(now, billId, "11.00");
    expect(await filed(now)).toBe("30.00");
  },
);

it("cannot distinguish a split from another table opened after the copy", async () => {
  const { old, billId, mia } = await tables();
  const now = await takeOverOnCopy(old);
  const half = await on(old).moveToNewBill(billId, 3);
  await on(old).moveDish(billId, half, 2);
  on(old).ok(await take(old, half, mia));
  on(old).ok(await pressClose(old.venue, old.venue.cookie, half));
  await returnedTo(now, old);
  await answerNotPaid(now, billId);
  expect(await offered(now, billId)).toEqual([]);
  await cash(now, billId, "15.00");
  expect(await filed(now)).toBe("25.00");
});

it.each([3, 2])(
  "offers the payment only if the day close freed all of it (%i dishes removed)",
  async (n) => {
    const { now, old, billId, other, mia } = await paidThere();
    papersGone(old);
    await on(old).reopen(other);
    for (let i = 0; i < n; i++) await on(old).onAdvance.cancel(other, "Small plate");
    const pay = (await on(old).onAdvance.balance(other)).payments.find((p) => p.method === "cash")!;
    on(old).ok(await on(old).settled.refund(other, pay.id, "5.00", { overpaid: true }));
    await newDayCloseJob(old.venue, { at: new Date(Date.now() + 86400000) }).pass();
    await comesBack(old, now, new Date(Date.now() + 2 * 86400000));
    await answerNotPaid(now, billId);
    const freed = n === 3;
    expect(await offered(now, billId)).toEqual(freed ? ["10.00"] : []);
    if (freed) on(now).ok(await take(now, billId, mia));
    await cash(now, billId, freed ? "5.00" : "15.00");
    expect(await filed(now)).toBe(freed ? "15.00" : "25.00");
  },
);

it.each(["kept", "given_back", "used"] as const)(
  "preserves the local payment history when records arrive (%s)",
  async (action) => {
    const { now, old, billId, mia } = await paidThere();
    const session = await adminSession(now);
    const dashboard = bookingPaymentCredit(
      () => now.venue,
      () => session,
    );
    if (action === "used") {
      await answerNotPaid(now, billId);
      on(now).ok(await take(now, billId, mia));
    } else {
      await dashboard.credit([mia], { outcome: action });
    }
    const describe = async () =>
      (await inTx(now.venue, (tx) => dashboard.services().describeAdvances(tx, [mia])))[0]!;
    const before = await describe();
    if (action === "used") expect(before.usedOn?.table).toEqual(expect.any(String));
    else expect(before.outcome?.kind).toBe(action);
    await returnedTo(now, old);
    expect(await describe()).toMatchObject({ outcome: before.outcome, usedOn: before.usedOn });
  },
);

it.each(["before linking", "after linking", "after linking then printing"])(
  "charges and files the full meal when news of a full refund arrives %s",
  async (when) => {
    const { old, billId, mia } = await tables();
    const now = await takeOverOnCopy(old);
    const { ok, onAdvance, billOf, advances, partyOf } = on(now);
    await answerNotPaid(now, billId);
    expect(await offered(now, billId)).toEqual(["10.00"]);
    if (when !== "before linking") {
      ok(await take(now, billId, mia));
      expect((await onAdvance.balance(billId)).outstanding).toBe("5.00");
    }
    const session = await adminSession(old);
    await bookingPaymentCredit(
      () => old.venue,
      () => session,
    ).credit([mia], { outcome: "given_back" });
    const batches = await returnedTo(now, old);
    expect(batches).toContain(true);
    expect(batches).not.toContain(false);
    expect(await offered(now, billId)).toEqual([]);
    if (when === "before linking") {
      expect(await take(now, billId, mia)).toMatchObject({
        status: 409,
        json: { code: "advance.not_waiting" },
      });
      expect((await onAdvance.balance(billId)).payments).toEqual([]);
    } else {
      expect(await onAdvance.balance(billId)).toMatchObject({
        status: "open",
        payments: [{ left: "0.00" }],
      });
    }
    expect((await onAdvance.balance(billId)).outstanding).toBe("15.00");
    if (when === "after linking then printing") {
      ok(await printBill(now.venue, { partyId: partyOf(billId) }, billId, true));
      expect((await onAdvance.balance(billId)).outstanding).toBe("15.00");
    }
    await cash(now, billId, "15.00");
    expect(billOf(billId).status).toBe("settled");
    expect((await onAdvance.balance(billId)).outstanding).toBe("0.00");
    expect((await advances.filedAs(await advances.restId(billId))).total).toBe("15.00");
    expect(await filed(now)).toBe("15.00");
  },
);

it("charges and files the meal when each box refunded half the booking payment", async () => {
  const { old, billId, mia } = await tables(2);
  const now = await takeOverOnCopy(old);
  await answerNotPaid(now, billId);
  for (const box of [now, old]) {
    const { ok, onAdvance, settled } = on(box);
    ok(await take(box, billId, mia));
    await onAdvance.cancel(billId, "Small plate");
    const payment = (await onAdvance.balance(billId)).payments[0]!;
    ok(await settled.refund(billId, payment.id, "5.00", { overpaid: true, outside: true }));
  }
  const batches = await returnedTo(now, old);
  expect(batches).toContain(true);
  expect(batches).not.toContain(false);
  const { onAdvance, billOf, advances } = on(now);
  const balance = await onAdvance.balance(billId);
  expect(balance.outstanding).toBe("5.00");
  expect(balance.payments).toMatchObject([{ left: "0.00", givenBack: "0.00" }]);
  await cash(now, billId, "5.00");
  expect(billOf(billId).status).toBe("settled");
  expect((await advances.filedAs(await advances.restId(billId))).total).toBe("5.00");
  expect(await filed(now)).toBe("5.00");
});

it.each([
  ["controlled", "6.00"],
  ["emergency", "6.00"],
] as const)(
  "after this switch: %s, offers %s of a 10.00 booking payment when the old box's 4.00 refund comes back",
  async (scenario, applied) => {
    const { old, billId, mia } = await tables(2);
    on(old).ok(await take(old, billId, mia));
    const now = await takeOverOnCopy(old, "N", scenario);
    const { ok, onAdvance, settled } = on(old);
    await onAdvance.cancel(billId, "Small plate");
    const { id } = (await onAdvance.balance(billId)).payments[0]!;
    ok(await settled.refund(billId, id, "4.00", { overpaid: true, outside: true }));
    expect(await returnedTo(now, old)).not.toContain(false);
    expect((await on(now).onAdvance.balance(billId)).payments).toMatchObject([
      { left: "6.00", refundable: { applied } },
    ]);
  },
);

it.each([
  ["cash", "outside_waitron"],
  ["cash", "cash"],
  ["day close", "outside_waitron"],
])(
  "counts no booking money spent elsewhere on reopening (%s), paid by %s",
  async (finish, method) => {
    const { now, old, billId, mia } = await paidThere(method);
    await answerNotPaid(now, billId);
    on(now).ok(await take(now, billId, mia));
    await returnedTo(now, old);
    await cash(now, billId, "5.00");
    papersGone(now);
    const { reopen, onAdvance, listed, nextDayClose } = on(now);
    await reopen(billId);
    const balance = await onAdvance.balance(billId);
    expect(balance.outstanding).toBe("10.00");
    expect(balance.payments).toContainEqual(
      expect.objectContaining({ method, booking: true, left: "0.00" }),
    );
    expect(await offered(now, billId)).toEqual([]);
    if (finish === "cash") {
      await cash(now, billId, "10.00");
      expect(on(now).billOf(billId).status).toBe("settled");
      expect(await listed(billId)).toBe(0);
      expect(await onAdvance.balance(billId)).toMatchObject({
        total: "15.00",
        outstanding: "0.00",
        overpaid: "0.00",
      });
    } else {
      await newDayCloseJob(now.venue, { at: (await nextDayClose()).at }).pass();
      expect(await listed(billId)).toBe(0);
      expect(await onAdvance.balance(billId)).toMatchObject({
        status: "settled",
        total: "15.00",
        outstanding: "10.00",
        overpaid: "0.00",
      });
    }
    expect(await filed(now)).toBe("30.00");
  },
);

it.each(["kept as a tip", "given back"])(
  "counts none of a payment spent elsewhere when part of it was %s before the records return",
  async (how) => {
    const { now, old, billId, mia } = await paidThere();
    await answerNotPaid(now, billId);
    const { ok, onAdvance, settled, listed, nextDayClose } = on(now);
    ok(await take(now, billId, mia));
    await cash(now, billId, "5.00");
    papersGone(now);
    await onAdvance.reopen(billId);
    await onAdvance.cancel(billId, "Small plate");
    await onAdvance.cancel(billId, "Small plate");
    const bookingPayment = async () => {
      const { credits } = await inTx(now.venue, (tx) => readBillAdvances(tx, [billId]));
      const { payments } = await onAdvance.balance(billId);
      const { left, refundable } = payments.find(({ saleId }) => saleId === mia)!;
      return { counts: credits.get(billId)!.map(({ gross }) => gross), left, refundable };
    };
    if (how === "kept as a tip") {
      const path = `/api/working-orders/${billId}/overpaid/keep-as-tip`;
      const body = { submissionId: randomUUID(), overpaid: "10.00" };
      ok(await send(now.venue.app, now.venue.cookie, "POST", path, body));
    } else {
      const { payments } = await onAdvance.balance(billId);
      const paid = payments.find(({ method }) => method === "cash")!;
      ok(await settled.refund(billId, paid.id, "5.00", { overpaid: true }));
      ok(await onAdvance.refundAdvance(billId, mia, "5.00"));
    }
    const tip = how === "kept as a tip" ? "5.00" : "0.00";
    expect(await bookingPayment()).toEqual({
      counts: ["10.00"],
      left: "10.00",
      refundable: { applied: "5.00", tip },
    });

    await returnedTo(now, old);
    const spent = { counts: ["0.00"], left: "0.00", refundable: { applied: "0.00", tip } };
    expect(await bookingPayment()).toEqual(spent);
    // Less the tip or refunds, 10.00 was paid for this 5.00 meal and the other bill's 15.00.
    expect(await onAdvance.balance(billId)).toMatchObject({
      total: "5.00",
      received: "-5.00",
      outstanding: "10.00",
    });

    await newDayCloseJob(now.venue, { at: (await nextDayClose()).at }).pass();
    expect(await bookingPayment()).toEqual(spent);
    expect(await listed(billId)).toBe(0);
    expect(await onAdvance.balance(billId)).toMatchObject({
      status: "settled",
      total: "5.00",
      outstanding: "5.00",
      overpaid: "0.00",
    });
    expect(await filed(now)).toBe("15.00");
  },
);

it.each(["closed unchanged", "first close"])(
  "keeps the settled bill figures when records return after %s",
  async (when) => {
    const { now, old, billId, mia } = await paidThere();
    await answerNotPaid(now, billId);
    const { ok, onAdvance, nextDayClose } = on(now);
    ok(await take(now, billId, mia));
    if (when === "closed unchanged") {
      await cash(now, billId, "5.00");
      papersGone(now);
      await onAdvance.reopen(billId);
      ok(await onAdvance.close(billId, "unchanged"));
    } else {
      await onAdvance.cancel(billId, "Small plate");
      await onAdvance.cancel(billId, "Small plate");
      await newDayCloseJob(now.venue, { at: (await nextDayClose()).at }).pass();
    }
    const figures =
      when === "closed unchanged"
        ? { total: "15.00", overpaid: "0.00" }
        : { total: "5.00", overpaid: "5.00" };
    expect(await onAdvance.balance(billId)).toMatchObject({ status: "settled", ...figures });
    await returnedTo(now, old);
    expect(await onAdvance.balance(billId)).toMatchObject({ status: "settled", ...figures });
  },
);

it.each(["both boxes", "old box only", "no switch"])(
  "counts €5 once on the second bill of the same meal (payment applied on %s)",
  async (where) => {
    const old = await provisionOldBox(main.db);
    const { billId, advanceSaleId } = await bookedParty(old, "Set dinner", {
      dishes: ["Small plate", "Small plate", "Small plate"],
      amount: "5.00",
      invoice: "ticket",
    });
    on(old).ok(await serve(old.venue, { partyId: on(old).partyOf(billId) }, billId));
    const now = where === "no switch" ? old : await takeOverOnCopy(old);
    const { ok, partyOf, reopen, onAdvance } = on(now);
    const party = { partyId: partyOf(billId) };
    if (now !== old) {
      ok(await take(old, billId, advanceSaleId));
      ok(await printBill(old.venue, party, billId, true));
      await answerNotPaid(now, billId);
    }
    if (where !== "old box only") ok(await take(now, billId, advanceSaleId));
    ok(await printBill(now.venue, party, billId, true));
    if (now !== old) await returnedTo(now, old);
    papersGone(now);
    const moved = await split(now.venue, billId, now.venue.cookie);
    ok(moved);
    const second = moved.json.billId as string;
    if (where === "old box only") {
      expect(await offered(now, second)).toEqual(["5.00"]);
      ok(await take(now, second, advanceSaleId));
    }
    expect((await onAdvance.balance(second)).outstanding).toBe("10.00");
    await cash(now, second, "10.00");
    papersGone(now);
    await reopen(second);
    expect((await onAdvance.balance(second)).outstanding).toBe("0.00");
  },
);

async function paidAfterTheCopy(payer: "booking" | "guest", used: boolean) {
  const old = await provisionOldBox(main.db);
  const now = await takeOverOnCopy(old);
  const dishes = ["Small plate", "Small plate", "Small plate"];
  const { advances, ok } = on(old);
  let billId: string, paidOn: string;
  if (payer === "booking") {
    const [drawer] = await inTx(old.venue, readRefundDrawers);
    const paid = { amount: "10.00", invoice: "ticket", place: drawer!.id } as const;
    const party = await bookedParty(old, "Set dinner", { dishes, ...paid });
    ({ billId, advanceSaleId: paidOn } = party);
    if (used) ok(await take(old, billId, paidOn));
  } else {
    billId = await advances.seated(...dishes);
    paidOn = await advances.advance(billId, "10.00");
  }
  if (used) await cash(old, billId, "5.00");
  expect(await returnedTo(now, old)).not.toContain(false);
  return { now, paidOn, mealOn: used ? await advances.restId(billId) : undefined };
}

/** What the day's figures count as taken; every payment in these cases is cash. */
const takings = (box: AdvanceVenue) =>
  inTx(box.venue, async (tx) => {
    const clock = await readVenueClock(tx);
    const nodeIds = await readHistoryNodes(tx, box.venue.cfg.nodeId);
    const businessDay = businessDayAt(clock, new Date());
    return (await computeDailyClose(tx, { ...clock, nodeIds, businessDay })).cash.tenderTotal;
  });

it.each(["booking", "guest"] as const)(
  "gives a %s's cash payment back only from the meal's receipt when the old box took both after the copy",
  async (payer) => {
    const { now, paidOn, mealOn } = await paidAfterTheCopy(payer, true);
    const { db, app, cookie } = now.venue;
    const { advances } = on(now);
    const written = () =>
      db.get(sql`select (select count(*) from refunds) as refunds,
        (select count(*) from drawer_entries) as drawer, (select count(*) from sales) as sales`);
    const before = written();
    const code = "advance.taken_off_final_invoice";
    const usedOn = { code, params: { finalSaleId: mealOn } };

    const form = await advances.viewOf(paidOn);
    for (const choice of ["dishes", "goodwill"] as const) {
      expect.soft(form.choices[choice]).toMatchObject({ available: false, reason: usedOn });
      expect.soft(form.refundDestinations[choice].filter((way) => way.available)).toEqual([]);
    }
    const goodwill = { purpose: "goodwill", amount: "10.00" };
    expect
      .soft(await advances.previewGiveBack(paidOn, goodwill))
      .toMatchObject({ status: 409, json: usedOn });
    const refund = await send(app, cookie, "POST", `/api/transactions/${paidOn}/refunds`, {
      submissionId: randomUUID(),
      tenderId: await advances.tenderOf(paidOn),
      appliedAmount: "10.00",
      tipAmount: "0.00",
      reason: "Money given back",
      override: { personId: now.venue.adminId, pin: "1234" },
    });
    expect.soft(refund).toMatchObject({ status: 409, json: usedOn });
    expect(written()).toEqual(before);

    expect(await takings(now)).toBe("15.00");
    await advances.giveBack(mealOn!, "15.00");
    expect(await advances.correctivesAgainst(mealOn!)).toHaveLength(1);
    expect(await takings(now)).toBe("0.00");
    expect(await filed(now)).toBe("0.00");
  },
);

it.each(["booking", "guest"] as const)(
  "still gives a %s's cash payment back from its own receipt when the old box used it on no meal",
  async (payer) => {
    const { now, paidOn } = await paidAfterTheCopy(payer, false);
    const { advances } = on(now);
    expect((await advances.viewOf(paidOn)).ways).toMatchObject([
      { way: "cash", moneyLeft: "10.00", reason: null },
    ]);
    expect(await takings(now)).toBe("10.00");
    await advances.giveBack(paidOn, "10.00");
    expect(await takings(now)).toBe("0.00");
    expect(await filed(now)).toBe("0.00");
  },
);
