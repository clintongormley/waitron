import { randomUUID } from "node:crypto";
import { expect, it } from "vitest";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { manifestSets, migrationOptionsFor } from "@waitron/migrations";
import type { AdvanceVenue } from "./testing/advance-bills.js";
import { money, print, reopen, takeOff } from "./testing/bill-steps.js";
import { send } from "./testing/bill-venue.js";
import { bookedParty } from "./testing/booked-party.js";
import { dayCloseReopenedSteps } from "./testing/day-close-reopened-steps.js";
import {
  answerNotPaid,
  provisionOldBox,
  returnedTo,
  standInAgency,
  takeOverOnCopy,
} from "./testing/taken-over-box.js";
import "./errors.js";

const main = useVenueDb({
  migrations: migrationOptionsFor(manifestSets(), null),
  timeoutMs: 120_000,
});

const on = (box: AdvanceVenue) => dayCloseReopenedSteps(() => box);
const offers = async (box: AdvanceVenue, billId: string) =>
  (await on(box).onAdvance.balance(billId)).refundDestinations?.overpaid.map(
    ({ method, maximum }) => `${method} ${maximum}`,
  ) ?? [];
/** Presses Refund for `amount` of the bill's one payment. */
async function handBack(box: AdvanceVenue, billId: string, amount: string, how: object = {}) {
  const [payment] = (await on(box).onAdvance.balance(billId)).payments;
  return on(box).settled.refund(billId, payment!.id, amount, { overpaid: true, ...how });
}
async function agencyHolds(box: AdvanceVenue) {
  const agency = standInAgency();
  await agency.file(box);
  return agency.holds(box);
}

const OVER = { status: 409, json: { code: "bill.overpaid_changed" } };
const CASH = {};
const OUTSIDE = { outside: true } as const;
const WAYS = [
  ["cash", "records back", CASH, true],
  ["cash", "records never back", CASH, false],
  ["outside Waitron", "records back", OUTSIDE, true],
  ["outside Waitron", "records never back", OUTSIDE, false],
] as const;

it.each(WAYS)(
  "hands over 10.00 %s for a wine discounted here once the old box gave 5.00 back, %s",
  async (_, _records, how, back) => {
    const old = await provisionOldBox(main.db);
    const { seated, payRest } = on(old).advances;
    const billId = await seated("Salad bowl", "Wine", "Small plate");
    await payRest(billId, "35.00");
    await reopen(old, billId);
    await takeOff("Small plate")(old, billId);
    on(old).ok(await handBack(old, billId, "5.00"));
    await print(old, billId);
    const box = await takeOverOnCopy(old);
    if (back) await returnedTo(box, old);

    await reopen(box, billId);
    await on(box).onAdvance.discount(billId, "Wine", "10.00");
    expect(await money(box, billId)).toBe("open 20.00, -10.00 owed, 10.00 over");
    expect(await offers(box, billId)).toEqual(["cash 10.00", "outside_waitron 10.00"]);
    expect(await handBack(box, billId, "10.01", how)).toMatchObject(OVER);
    on(box).ok(await handBack(box, billId, "10.00", how));
    expect(await offers(box, billId)).toEqual([]);
    expect(await handBack(box, billId, "10.00", how)).toMatchObject(OVER);
    await print(box, billId);
    expect(await money(box, billId)).toBe("settled 20.00, 0.00 owed, 0.00 over");
    expect(await agencyHolds(box)).toBe("20.00");
  },
);

it.each(WAYS)(
  "hands over 2.20 %s of a booking's payment the old box gave 1.00 of back, %s",
  async (_, _records, how, back) => {
    const old = await provisionOldBox(main.db);
    const { billId, advanceSaleId } = await bookedParty(old, "Set dinner", {
      dishes: ["Small plate", "Bread basket"],
      dining: "takeaway",
      amount: "8.20",
      invoice: "ticket",
    });
    const path = `/api/working-orders/${billId}/booking-payments`;
    const ask = { submissionId: randomUUID(), advanceSaleId };
    on(old).ok(await send(old.venue.app, old.venue.cookie, "POST", path, ask));
    on(old).ok(await handBack(old, billId, "1.00", OUTSIDE));
    const box = await takeOverOnCopy(old);
    if (back) await returnedTo(box, old);
    await answerNotPaid(box, billId);

    await takeOff("Bread basket")(box, billId);
    expect(await money(box, billId)).toBe("open 5.00, -2.20 owed, 2.20 over");
    expect(await offers(box, billId)).toEqual(["cash 2.20", "outside_waitron 2.20"]);
    expect(await handBack(box, billId, "2.21", how)).toMatchObject(OVER);
    on(box).ok(await handBack(box, billId, "2.20", how));
    expect(await money(box, billId)).toBe("open 5.00, 0.00 owed, 0.00 over");
    expect(await handBack(box, billId, "0.01", how)).toMatchObject(OVER);
    expect(await agencyHolds(box)).toBe("5.00");
  },
);

it.each(WAYS)(
  "refuses 0.01 more %s of a deposit the old box gave back whole, %s",
  async (_, _records, how, back) => {
    const old = await provisionOldBox(main.db);
    const { seated, cardDeposit, payRest } = on(old).advances;
    const billId = await seated("Salad bowl", "Wine");
    const deposit = await cardDeposit(billId, "10.00", "reader");
    await payRest(billId, "20.00");
    await reopen(old, billId);
    await takeOff("Wine")(old, billId);
    on(old).ok(await on(old).onAdvance.refundAdvance(billId, deposit, "10.00"));
    await print(old, billId);
    const box = await takeOverOnCopy(old);
    if (back) await returnedTo(box, old);

    await reopen(box, billId);
    await on(box).onAdvance.discount(billId, "Salad bowl", "5.00");
    expect(await money(box, billId)).toBe("open 15.00, -5.00 owed, 5.00 over");
    const { payments } = await on(box).onAdvance.balance(billId);
    const refund = (paid: (typeof payments)[number], amount: string) =>
      on(box).settled.refund(billId, paid.id, amount, { overpaid: true, ...how });
    const given = payments.find(({ saleId }) => saleId === deposit)!;
    const rest = payments.find(({ saleId }) => saleId !== deposit)!;
    expect(await refund(given, "0.01")).toMatchObject({ json: { code: "tender.refund_unavailable" } });
    on(box).ok(await refund(rest, "5.00"));
    expect(await money(box, billId)).toBe("open 15.00, 0.00 owed, 0.00 over");
    await print(box, billId);
    expect(await agencyHolds(box)).toBe("15.00");
  },
);
