import { sql } from "drizzle-orm";
import { expect, it } from "vitest";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { manifestSets, migrationOptionsFor } from "@waitron/migrations";
import type { AdvanceVenue } from "./testing/advance-bills.js";
import { dayCloseReopenedSteps } from "./testing/day-close-reopened-steps.js";
import { pressClose } from "./testing/exactly-paid-fixture.js";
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

/** A 30.00 table whose guest has paid 10.00 of it on account. */
async function table(box: AdvanceVenue) {
  const { advances } = on(box);
  const billId = await advances.seated("Salad bowl", "Wine");
  return { billId, advance: await advances.advance(billId, "10.00") };
}

/** Takes `dishes` off, and gives the payment on account back. */
async function giveBack(box: AdvanceVenue, billId: string, advance: string, dishes: string[]) {
  for (const dish of dishes) await on(box).onAdvance.cancel(billId, dish);
  on(box).ok(await on(box).onAdvance.refundAdvance(billId, advance, "10.00"));
}

const close = async (box: AdvanceVenue, billId: string) =>
  on(box).ok(await pressClose(box.venue, box.venue.cookie, billId));

const filedBy = ({ venue: { db, cfg } }: AdvanceVenue) =>
  db
    .all<{ total: number }>(
      sql`select total from sales where node_id = ${cfg.nodeId} order by rowid`,
    )
    .map(({ total }) => total);

async function agencyHolds(box: AdvanceVenue) {
  const agency = standInAgency();
  await agency.file(box);
  return agency.holds(box);
}

it.each([
  ["the second box, its records back at the third", "second", "third"],
  ["the first box, its records back at the third", "first", "third"],
  ["the first box, its records back at the second before the third took over", "first", "second"],
])(
  "files nothing after two switches when the wine and the payment on account were given back by %s",
  async (_what, giver, receiver) => {
    const first = await provisionOldBox(main.db);
    const { billId, advance } = await table(first);
    await on(first).advances.payRest(billId, "20.00");
    const second = await takeOverOnCopy(first, "N");
    const giving = giver === "first" ? first : second;
    const wineBack = async () => {
      await on(giving).reopen(billId);
      await giveBack(giving, billId, advance, ["Wine"]);
      await close(giving, billId);
    };
    if (receiver === "second") {
      await wineBack();
      await returnedTo(second, giving);
    }
    const third = await takeOverOnCopy(second, "T");
    if (receiver === "third") {
      await wineBack();
      await returnedTo(third, giving);
    }

    await on(third).reopen(billId);
    expect(await on(third).onAdvance.balance(billId)).toMatchObject({ outstanding: "0.00" });
    await close(third, billId);
    expect(filedBy(third)).toEqual([]);
    expect(await agencyHolds(third)).toBe("20.00");
  },
);

it.each([
  ["the box that made it", false, [2000, 1000]],
  ["a third box", true, [1000]],
])(
  "asks for the payment on account again, and files it, when the old box gave it back and never had the bill's receipt: at %s",
  async (_where, switchedAgain, filed) => {
    const old = await provisionOldBox(main.db);
    const { billId, advance } = await table(old);
    const maker = await takeOverOnCopy(old, "N");
    await answerNotPaid(maker, billId);
    await on(maker).advances.payRest(billId, "20.00");
    await giveBack(old, billId, advance, ["Salad bowl", "Wine"]);
    const now = switchedAgain ? await takeOverOnCopy(maker, "T") : maker;
    await returnedTo(now, old);

    await on(now).reopen(billId);
    expect(await on(now).onAdvance.balance(billId)).toMatchObject({ outstanding: "10.00" });
    await on(now).settled.pay(billId, "cash", "10.00");
    expect(on(now).billOf(billId).status).toBe("settled");
    expect(filedBy(now)).toEqual(filed);
    expect(await agencyHolds(now)).toBe("30.00");
  },
);
