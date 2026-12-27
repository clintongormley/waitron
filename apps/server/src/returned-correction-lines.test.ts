import { sql } from "drizzle-orm";
import { expect, it } from "vitest";
import { readVenueClock } from "@waitron/db";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import * as returns from "@waitron/fiscal-verifactu/src/handover-return.js";
import { manifestSets, migrationOptionsFor } from "@waitron/migrations";
import {
  computeCategorySales,
  computeTopSellers,
  computeVatSummaryForPeriod,
} from "@waitron/reporting";
import { outstandingBills } from "./overpaid-bills.js";
import type { AdvanceVenue } from "./testing/advance-bills.js";
import { inTx, seatedWith, send } from "./testing/bill-venue.js";
import { cancelBillRequest, closeWithoutPayingPath } from "./testing/cancel-bill.js";
import { newDayCloseJob } from "./testing/day-close-job.js";
import { dayCloseReopenedSteps } from "./testing/day-close-reopened-steps.js";
import { payByCard, printBill, serve } from "./testing/split-after-print-fixture.js";
import {
  answerNotPaid,
  comesBack,
  provisionOldBox,
  takeOverOnCopy,
} from "./testing/taken-over-box.js";
import "./errors.js";

const main = useVenueDb({
  migrations: migrationOptionsFor(manifestSets(), null),
  timeoutMs: 120_000,
});

const on = (box: AdvanceVenue) => dayCloseReopenedSteps(() => box);
const daysOn = (days: number) => new Date(Date.now() + days * 86_400_000);
const dayClose = async ({ venue }: AdvanceVenue, days: number) =>
  void expect(await newDayCloseJob(venue, { at: daysOn(days) }).pass()).toBeNull();

/** A 25.00 table taking away, 22.00 of it a deposit with a receipt of its own. */
async function paidTable(old: AdvanceVenue) {
  const { advances } = on(old);
  const billId = await advances.seatedTakeaway("Salad bowl", "Small plate");
  await advances.cardDeposit(billId, "22.00", "reader");
  await advances.payRest(billId, "3.00");
  return billId;
}
async function takeOffPlate(old: AdvanceVenue, billId: string) {
  await on(old).reopen(billId);
  await on(old).onAdvance.cancel(billId, "Small plate");
}

/** In cents, what the Overpaid list says of each bill. */
const listed = ({ venue }: AdvanceVenue) =>
  inTx(venue, async (tx) =>
    (await outstandingBills(tx, await readVenueClock(tx), daysOn(9))).map(({ cents }) => cents),
  );

/** What the reports say was sold: by VAT, by category and by dish. */
function reported({ venue }: AdvanceVenue) {
  const [fromBusinessDay, toBusinessDay] = ["2020-01-01", "2099-12-31"];
  const clock = { timeZone: "Europe/Madrid", dayCutover: "05:00", cutoverChanges: [] };
  const days = { fromBusinessDay, toBusinessDay, ...clock };
  return inTx(venue, async (tx) => ({
    vat: (await computeVatSummaryForPeriod(tx, days)).grossTotal,
    categories: (
      await computeCategorySales(tx, { ...days, mode: "at_time_of_sale" }, async () => new Map())
    ).gross,
    dishes: (await computeTopSellers(tx, { ...days, limit: 9 })).map(
      (dish) => `${Number(dish.quantity)} ${dish.name}`,
    ),
  }));
}

it.each(["once", "twice", "first without lines", "to a third box"])(
  "lists all the money owed on a bill the old box corrected, its records back %s",
  async (how) => {
    const old = await provisionOldBox(main.db);
    const billId = await paidTable(old);
    await takeOffPlate(old, billId);
    const taken = await takeOverOnCopy(old);
    await dayClose(old, 1);
    expect(await listed(old)).toEqual([500]);
    if (how === "first without lines") {
      const node = old.venue.cfg.nodeId;
      const sent = await inTx(old.venue, (tx) => returns.readReturnedOriginals(tx, node));
      for (const sale of sent.sales) delete sale.lines;
      await inTx(taken.venue, (tx) => returns.receiveReturnedOriginals(tx, node, sent, daysOn(1)));
      expect(await reported(taken)).toMatchObject({ dishes: ["1 Salad bowl", "1 Small plate"] });
    }
    await comesBack(old, taken, daysOn(1));
    if (how === "twice") await comesBack(old, taken, daysOn(1));
    await answerNotPaid(taken, billId);
    on(taken).ok(await on(taken).onAdvance.close(billId));

    const now = how === "to a third box" ? await takeOverOnCopy(taken, "T") : taken;
    const { ok, onAdvance, reopen, receipts, advances } = on(now);
    expect(await listed(now)).toEqual([500]);
    await dayClose(now, 2);
    if (now === taken) {
      await reopen(billId);
      ok(await onAdvance.close(billId));
    }
    expect(await listed(now)).toEqual([500]);

    expect(onAdvance.correctionsAgainst(await receipts.ownSale(billId))).toHaveLength(1);
    expect(await reported(now)).toEqual({
      vat: "22.00",
      categories: "22.00",
      dishes: ["1 Salad bowl", "0 Small plate"],
    });
    const [{ id }] = now.venue.db.all<{ id: string }>(
      sql`select id from sales where corrects_sale_id is not null`,
    ) as [{ id: string }];
    const paper = await advances.readTicket(id);
    expect(paper.lines.map(({ gross }) => gross)).toEqual(["-5.00", "22.00", "-20.00"]);
  },
);

it("lists a bill the old box reopened only after the last copy", async () => {
  const old = await provisionOldBox(main.db);
  const billId = await paidTable(old);
  const now = await takeOverOnCopy(old);
  await takeOffPlate(old, billId);
  await dayClose(old, 1);
  expect(await listed(now)).toEqual([]);
  await comesBack(old, now, daysOn(1));
  expect(await listed(now)).toEqual([500]);
});

it("keeps no lines of a correction whose bill is not here, so nothing takes it for its own", async () => {
  const old = await provisionOldBox(main.db);
  const now = await takeOverOnCopy(old);
  await takeOffPlate(old, await paidTable(old));
  await dayClose(old, 1);
  await comesBack(old, now, daysOn(1));
  expect(
    now.venue.db.all(sql`select c.total, count(l.id) as lines from sales c
      left join sale_lines l on l.sale_id = c.id where c.corrects_sale_id is not null group by c.id`),
  ).toEqual([{ total: -300, lines: 0 }]);
  expect(await reported(now)).toMatchObject({ vat: "22.00" });
});

it.each(["controlled", "emergency"] as const)(
  "gives money back after a copied correction nothing names, %s switch",
  async (scenario) => {
    const old = await provisionOldBox(main.db);
    const { venue } = old;
    const party = await seatedWith(venue, "Steak", "House salad");
    const billId = party.tabId;
    on(old).ok(await serve(venue, party, billId, "Steak"));
    on(old).ok(await printBill(venue, party, billId, true));
    await payByCard(venue, billId, "20.00");
    // Close without paying corrects the salad off, and keeps no reopening or request of it.
    const path = closeWithoutPayingPath(billId);
    const { shown, ending } = (await send(venue.app, venue.cookie, "GET", path)).json;
    const asked = await cancelBillRequest(venue.db, billId, shown, {
      personId: venue.adminId,
      pin: "1234",
    });
    on(old).ok(await send(venue.app, venue.cookie, "POST", path, { ...asked, ending }));
    await payByCard(venue, billId, "5.00");

    const now = await takeOverOnCopy(old, "N", scenario);
    const { advances, onAdvance, receipts } = on(now);
    const saleId = await receipts.ownSale(billId);
    await advances.giveBack(saleId, "5.00", await advances.tenderOf(saleId));
    expect(onAdvance.correctionsAgainst(saleId).map(({ change }) => change)).toEqual([-1200, -500]);
    expect(onAdvance.filedByRate(billId)).toEqual({ "10.00": 2000 });
  },
);
