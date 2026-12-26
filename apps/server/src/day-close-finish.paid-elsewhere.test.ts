import { sql } from "drizzle-orm";
import { expect, it } from "vitest";
import { readVenueClock } from "@waitron/db";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { manifestSets, migrationOptionsFor } from "@waitron/migrations";
import { outstandingBills } from "./overpaid-bills.js";
import { addDish } from "./testing/added-dish.js";
import type { AdvanceVenue } from "./testing/advance-bills.js";
import { inTx, seatedWith } from "./testing/bill-venue.js";
import { newDayCloseJob } from "./testing/day-close-job.js";
import { dayCloseReopenedSteps } from "./testing/day-close-reopened-steps.js";
import {
  comesBack,
  provisionOldBox,
  standInAgency,
  takeOverOnCopy,
} from "./testing/taken-over-box.js";
import "./errors.js";

const main = useVenueDb({
  migrations: migrationOptionsFor(manifestSets(), null),
  timeoutMs: 120_000,
});

/** A table's 30.00 bill, its Octopus (20.00) sent and its Croquettes (10.00) on hold, paid in cash. */
async function paidOn(box: AdvanceVenue) {
  const steps = dayCloseReopenedSteps(() => box);
  const party = await seatedWith(box.venue, "Octopus");
  await addDish(box.venue, party, box.venue.offerFor("Croquettes"), "hold");
  await steps.settled.pay(party.tabId, "cash", "30.00");
  return { ...party, saleId: await steps.receipts.ownSale(party.tabId) };
}

/** Gives `amount` back, or, for the word dish, reopens the bill and takes the Croquettes off it. */
async function giveBack(box: AdvanceVenue, { saleId, tabId }: Paid, amount: string) {
  const { advances, onAdvance } = dayCloseReopenedSteps(() => box);
  if (amount !== "dish") return advances.giveBack(saleId, amount);
  await onAdvance.reopen(tabId);
  await onAdvance.cancel(tabId, "Croquettes");
  expect((await onAdvance.close(tabId)).status).toBe(200);
}

type Paid = Awaited<ReturnType<typeof paidOn>>;

async function closeDay(box: AdvanceVenue) {
  const { at } = await dayCloseReopenedSteps(() => box).nextDayClose();
  return newDayCloseJob(box.venue, { at }).pass();
}

/** The bill's receipt and every correction of it, what is listed to give back, and its alerts. */
async function stateOf(box: AdvanceVenue, bill: Paid) {
  const { db } = box.venue;
  const { at } = await dayCloseReopenedSteps(() => box).nextDayClose();
  const listed = await inTx(box.venue, async (tx) =>
    outstandingBills(tx, await readVenueClock(tx), at),
  );
  return {
    table: db.get<{ state: string }>(sql`select state from parties where id = ${bill.partyId}`)!
      .state,
    filed: db
      .all<{ total: number }>(
        sql`select total from sales where id = ${bill.saleId}
          or corrects_sale_id = ${bill.saleId} order by rowid`,
      )
      .map(({ total }) => total),
    toGiveBack: listed.find((over) => over.bill === bill.tabId)?.cents ?? 0,
    alerts: db
      .all<{ params: string }>(
        sql`select params from incidents where code = 'bill.closed_at_day_end' order by rowid`,
      )
      .map(({ params }) => JSON.parse(params) as Record<string, unknown>)
      .filter(({ orderId }) => orderId === bill.tabId)
      .map(({ takenOff, notServed }) => ({ takenOff, notServed })),
  };
}

const KEPT = [{ takenOff: undefined, notServed: "Croquettes" }];

/** Two nights' closes on `box`, the agency's answers after each; `between` runs after the first. */
async function twoNights(box: AdvanceVenue, bill: Paid, between?: () => Promise<unknown>) {
  const aeat = standInAgency();
  const looks = [];
  for (let night = 0; night < 2; night++) {
    const failed = await closeDay(box);
    if (night === 0) await between?.();
    await aeat.file(box);
    looks.push({ failed, ...(await stateOf(box, bill)), holds: aeat.holds(box) });
  }
  return looks;
}

const twice = (look: object) => {
  const right = { failed: null, table: "closed", ...look };
  return [right, right];
};

it.each<[string, "before" | "after", "before" | "after", string, number[], object[]]>([
  ["none of its money given back", "before", "before", "", [3000], KEPT],
  ["10.00 given back before the last copy", "before", "before", "10.00", [3000, -1000], KEPT],
  ["10.00 given back after it", "after", "before", "10.00", [3000, -1000], KEPT],
  ["3.00 given back after it", "after", "before", "3.00", [3000, -300], KEPT],
  ["the dish taken off by its staff after it", "after", "before", "dish", [3000, -1000], KEPT],
  ["all of it given back after it", "after", "before", "30.00", [3000, -3000], []],
  ["10.00 back after it, returned after the close", "after", "after", "10.00", [3000, -1000], KEPT],
  ["none back, returned after the close", "before", "after", "", [3000], KEPT],
])(
  "stays on a bill the box it took over from was paid for, with %s",
  async (_, given, returned, amount, filed, alerts) => {
    const old = await provisionOldBox(main.db);
    const bill = await paidOn(old);
    const giveSome = async () => void (amount && (await giveBack(old, bill, amount)));
    if (given === "before") await giveSome();
    const now = await takeOverOnCopy(old);
    if (given === "after") await giveSome();
    const back = () => comesBack(old, now);
    if (returned === "before") await back();

    const looks = await twoNights(now, bill, returned === "after" ? back : undefined);

    const holds = (filed.reduce((sum, cents) => sum + cents) / 100).toFixed(2);
    expect(looks).toEqual(twice({ filed, toGiveBack: 0, alerts, holds }));
  },
);

it("comes off once, on a receipt the box issued itself after taking over", async () => {
  const old = await provisionOldBox(main.db);
  const now = await takeOverOnCopy(old);
  const bill = await paidOn(now);
  await comesBack(old, now);

  expect(await twoNights(now, bill)).toEqual(
    twice({
      filed: [3000, -1000],
      toGiveBack: 1000,
      alerts: [{ takenOff: "Croquettes", notServed: "Octopus" }],
      holds: "20.00",
    }),
  );
});
