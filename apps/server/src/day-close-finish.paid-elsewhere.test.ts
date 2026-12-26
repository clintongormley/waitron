import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { sql } from "drizzle-orm";
import { expect, it, onTestFinished } from "vitest";
import { openVenueDatabase, readVenueClock, stampDeployment, withTransaction } from "@waitron/db";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { VerifactuBackend } from "@waitron/fiscal-verifactu";
import { DEFAULT_SKIP_RETRY_MS, drain } from "@waitron/fiscal-verifactu/src/drain.js";
import * as returns from "@waitron/fiscal-verifactu/src/handover-return.js";
import * as records from "@waitron/fiscal-verifactu/test/invoice-records.js";
import { manifestSets, migrationOptionsFor } from "@waitron/migrations";
import { createFakeAeat } from "@waitron/verifactu/testing";
import { leaveOpenBillsForStaffTx } from "./bills-left-for-staff.js";
import { outstandingBills } from "./overpaid-bills.js";
import { addDish } from "./testing/added-dish.js";
import type { AdvanceVenue } from "./testing/advance-bills.js";
import { inTx, seatedWith } from "./testing/bill-venue.js";
import { newDayCloseJob } from "./testing/day-close-job.js";
import {
  dayCloseReopenedSteps,
  provisionDayCloseVenue,
} from "./testing/day-close-reopened-steps.js";
import { takeOver as recordSuccessor } from "./testing/taken-over.js";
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

/** The box that takes over from `from`, on a last copy made now; `from` can go on alone. */
async function takeOver(from: AdvanceVenue): Promise<AdvanceVenue> {
  const folder = await mkdtemp(join(tmpdir(), "paid-elsewhere-"));
  onTestFinished(() => rm(folder, { recursive: true }));
  from.venue.db.run(sql`vacuum into ${join(folder, "venue.db")}`);
  const { venue: db, close } = await openVenueDatabase(folder);
  onTestFinished(close);
  const cfg = { ...from.venue.cfg };
  await recordSuccessor({ ...from.venue, db, cfg }, { series: "N", standard: true });
  await withTransaction(db, (tx) => leaveOpenBillsForStaffTx(tx, "emergency_switch"));
  const environment = "preproduction";
  const { clock, appWith } = from.venue;
  const backend = new VerifactuBackend({
    clock,
    db,
    environment,
    deploymentEnvironment: environment,
  });
  const app = appWith({ backend, box: { db, cfg } });
  return { ...from, venue: { ...from.venue, db, cfg, backend, app } };
}

/** The records `old` made come back to `to`, as when the old box is switched on again. */
async function comesBack(old: AdvanceVenue, to: AdvanceVenue) {
  const source = old.venue.cfg.nodeId;
  const originals = await inTx(old.venue, (tx) => returns.readReturnedOriginals(tx, source));
  for (const batch of returns.makeReturnedBatches(originals))
    expect(
      await inTx(to.venue, (tx) => returns.receiveReturnedOriginals(tx, source, batch, new Date())),
    ).toMatchObject({ complete: true });
}

async function closeDay(box: AdvanceVenue) {
  const { at } = await dayCloseReopenedSteps(() => box).nextDayClose();
  return newDayCloseJob(box.venue, { at }).pass();
}

/** A stand-in for AEAT. */
function standIn() {
  const aeat = createFakeAeat({ tiempoEsperaInicial: 1 });
  // Two days on, past the day close that dates the correction.
  let at = Date.now() + 2 * 86_400_000;
  return {
    async file({ venue: { db } }: AdvanceVenue) {
      at += 120_000;
      aeat.setServerNow(new Date(at));
      const resolveClient = () => Promise.resolve(aeat.client());
      const seat = { db, environment: "preproduction" as const, resolveClient };
      await drain({ ...seat, skipRetryMs: DEFAULT_SKIP_RETRY_MS }, new Date(at));
    },
    /** What it accepted comes to, less what each record says it replaces. */
    holds({ venue: { db } }: AdvanceVenue) {
      const held = new Set(aeat.stored().map(({ key }) => key));
      return db
        .all<{ id: string }>(sql`select id from sales`)
        .map(({ id }) => records.filedInvoiceOf(db, id))
        .filter((r) => held.has(`${r.issuerTaxId}|${r.number}|${r.issuedOn}`))
        .reduce(
          (sum, { total, rectifiedAmount: off }) =>
            sum + Number(total) - Number(off?.base ?? 0) - Number(off?.vat ?? 0),
          0,
        )
        .toFixed(2);
    },
  };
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
  const aeat = standIn();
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

async function oldBox() {
  const old = await provisionDayCloseVenue(main.db);
  await stampDeployment(main.db, "preproduction");
  return old;
}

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
    const old = await oldBox();
    const bill = await paidOn(old);
    const giveSome = async () => void (amount && (await giveBack(old, bill, amount)));
    if (given === "before") await giveSome();
    const now = await takeOver(old);
    if (given === "after") await giveSome();
    const back = () => comesBack(old, now);
    if (returned === "before") await back();

    const looks = await twoNights(now, bill, returned === "after" ? back : undefined);

    const holds = (filed.reduce((sum, cents) => sum + cents) / 100).toFixed(2);
    expect(looks).toEqual(twice({ filed, toGiveBack: 0, alerts, holds }));
  },
);

it("comes off once, on a receipt the box issued itself after taking over", async () => {
  const old = await oldBox();
  const now = await takeOver(old);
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
