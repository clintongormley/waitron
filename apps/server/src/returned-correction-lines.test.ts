import { randomUUID } from "node:crypto";
import { sql } from "drizzle-orm";
import { describe, expect, it, onTestFinished, vi } from "vitest";
import { readVenueClock } from "@waitron/db";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import * as returns from "@waitron/fiscal-verifactu/src/handover-return.js";
import { manifestSets, migrationOptionsFor } from "@waitron/migrations";
import {
  computeCategorySales,
  computeTopSellers,
  computeVatSummaryForPeriod,
} from "@waitron/reporting";
import { readBillEditState } from "./bill-editing.js";
import { outstandingBills } from "./overpaid-bills.js";
import type { AdvanceVenue } from "./testing/advance-bills.js";
import { inTx, seatedWith, send } from "./testing/bill-venue.js";
import { addDish } from "./testing/added-dish.js";
import { pressClose } from "./testing/exactly-paid-fixture.js";
import { madeFullInvoiceOf } from "./testing/full-invoice-give-back.js";
import { cancelBillRequest, closeWithoutPayingPath } from "./testing/cancel-bill.js";
import { newDayCloseJob } from "./testing/day-close-job.js";
import { dayCloseReopenedSteps } from "./testing/day-close-reopened-steps.js";
import {
  billRevisionOf,
  payByCard,
  payInCash,
  printBill,
  printReopened,
  serve,
} from "./testing/split-after-print-fixture.js";
import {
  answerNotPaid,
  comesBack,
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
    vi.setSystemTime(daysOn(2));
    onTestFinished(() => void vi.useRealTimers());
    await answerNotPaid(taken, billId);
    on(taken).ok(await on(taken).onAdvance.close(billId));
    const now = how === "to a third box" ? await takeOverOnCopy(taken, "T") : taken;
    expect(await listed(now)).toEqual([500]);
    await dayClose(now, 1);
    expect(await listed(now)).toEqual([500]);

    const filed = now.venue.db.all<{ id: string }>(
      sql`select id from sales where corrects_sale_id is not null`,
    );
    expect(filed).toHaveLength(1);
    expect(await reported(now)).toEqual({
      vat: "22.00",
      categories: "22.00",
      dishes: ["1 Salad bowl", "0 Small plate"],
    });
    const paper = await on(now).advances.readTicket(filed[0]!.id);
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

describe("a full invoice the old box made, back after an emergency switch (A2635)", () => {
  /** What staff do to a paid bill: reopen it, then this. */
  type Edit = (box: AdvanceVenue, billId: string) => Promise<unknown>;
  const add = (box: AdvanceVenue, billId: string, dish: string) =>
    addDish(
      box.venue,
      { partyId: on(box).partyOf(billId), tabId: billId },
      box.offerFor(dish),
      "fire",
    );
  const sell =
    (dish: string, amount: string): Edit =>
    async (box, billId) => {
      await add(box, billId, dish);
      await payInCash(box.venue, billId, amount);
    };
  const takeOff =
    (dish: string): Edit =>
    (box, billId) =>
      on(box).onAdvance.cancel(billId, dish);
  const swapWine: Edit = async (box, billId) => {
    await takeOff("Wine")(box, billId);
    await add(box, billId, "Side");
    await add(box, billId, "Snack");
  };
  /** `edit`, then the bill printed, which closes it. */
  const printed =
    (edit: Edit): Edit =>
    async (box, billId) => {
      await edit(box, billId);
      on(box).ok(await printReopened(box.venue, billId));
    };
  async function removeDiscount({ venue }: AdvanceVenue, billId: string) {
    const held = venue.db.get<{ id: string }>(sql`select id from bill_discounts`)!;
    const url = `/api/working-orders/${billId}/discounts/${held.id}`;
    const answer = await send(venue.app, venue.cookie, "DELETE", url, {
      submissionId: randomUUID(),
      expectedRevision: await billRevisionOf(venue, billId),
      expectedEdit: await inTx(venue, (tx) => readBillEditState(tx, billId)),
      approver: { personId: venue.adminId, pin: "1234" },
    });
    expect(answer.status, JSON.stringify(answer.json)).toBe(200);
  }
  const sellSide = sell("Side", "6.00");
  const sellSnack = sell("Snack", "4.00");
  const reopened = async (box: AdvanceVenue, billId: string, edit: Edit) => {
    await on(box).reopen(billId);
    await edit(box, billId);
  };

  /** Bill of `dishes`, paid; the old box goes on alone after the copy, then its records come back. */
  async function back(
    dishes: string[],
    did: { unpaid?: Edit; before?: Edit; there?: Edit; here?: Edit },
  ): Promise<{
    now: AdvanceVenue;
    billId: string;
    own: () => number[];
    holds: () => Promise<string>;
  }> {
    const old = await provisionOldBox(main.db);
    const billId = await on(old).advances.seated(...dishes);
    if (did.unpaid) await did.unpaid(old, billId);
    await on(old).advances.payRest(billId, (await on(old).onAdvance.balance(billId)).outstanding);
    if (did.before) await did.before(old, billId);
    const now = await takeOverOnCopy(old);
    if (did.there) await did.there(old, billId);
    if (did.here) await reopened(now, billId, did.here);
    await returnedTo(now, old);
    const agency = standInAgency();
    return {
      now,
      billId,
      own: () =>
        now.venue.db
          .all<{ total: number }>(
            sql`select total from sales where node_id = ${now.venue.cfg.nodeId} order by rowid`,
          )
          .map(({ total }) => total),
      holds: async () => {
        await agency.file(now);
        return agency.holds(now);
      },
    };
  }
  const madeFull: Edit = ({ venue }, billId) => madeFullInvoiceOf(venue, billId);
  const invoiced =
    (edit: Edit): Edit =>
    async (box, billId) => {
      await reopened(box, billId, edit);
      await madeFull(box, billId);
    };
  const outstanding = async (box: AdvanceVenue, billId: string) =>
    (await on(box).onAdvance.balance(billId)).outstanding;
  const close = ({ venue }: AdvanceVenue, billId: string) =>
    pressClose(venue, venue.cookie, billId);

  it("asks for the side the old box sold and files nothing: 36.00 stays 36.00", async () => {
    const { now, billId, own, holds } = await back(["Salad bowl", "Wine"], {
      there: invoiced(sellSide),
    });
    await on(now).reopen(billId);
    expect(await outstanding(now, billId)).toBe("6.00");
    await payInCash(now.venue, billId, "6.00");
    expect(on(now).reopeningOf(billId).how).not.toBeNull();
    expect(own()).toEqual([]);
    expect(await holds()).toBe("36.00");
  });

  it("files nothing when Print closes it: 47.00 stays 47.00", async () => {
    const { now, billId, own, holds } = await back(
      ["Salad bowl", "Snack", "Small plate", "Bottle of wine"],
      { there: invoiced(printed(takeOff("Snack"))) },
    );
    await on(now).reopen(billId);
    on(now).ok(await printReopened(now.venue, billId));
    expect(own()).toEqual([]);
    expect(await holds()).toBe("47.00");
  });

  it("does not file again what this box filed before the invoice came back: 34.00 stays 34.00", async () => {
    const { now, billId, own, holds } = await back(["Salad bowl", "Wine"], {
      there: madeFull,
      here: sellSnack,
    });
    await on(now).reopen(billId);
    on(now).ok(await close(now, billId));
    expect(own()).toEqual([400]);
    expect(await holds()).toBe("34.00");
  });

  it.each<[string, Edit, string, Edit?]>([
    ["a snack is sold here", (box, billId) => add(box, billId, "Snack"), "36.00"],
    [
      "the receipt's 5.00 discount is taken off here",
      removeDiscount,
      "31.00",
      (box, billId) => on(box).onAdvance.discount(billId, "Wine", "5.00"),
    ],
    ["a dish is swapped here for the same price", swapWine, "36.00"],
  ])("refuses to close, filing nothing, when %s", async (_what, edit, agencyHolds, unpaid) => {
    const { now, billId, own, holds } = await back(["Salad bowl", "Wine"], {
      unpaid,
      there: invoiced(sellSide),
    });
    await reopened(now, billId, edit);
    expect(await printReopened(now.venue, billId)).toMatchObject({
      status: 409,
      json: { code: "sale.correction_unsupported" },
    });
    expect(own()).toEqual([]);
    expect(await holds()).toBe(agencyHolds);
  });

  const onAccount: Edit = (box, billId) => on(box).advances.advance(billId, "10.00");
  /** `edit`, then `amount` of the payment on account given back, which closes the bill. */
  const givenBack =
    (edit: Edit, amount: string): Edit =>
    async (box, billId) => {
      await reopened(box, billId, edit);
      const [advance] = await on(box).advances.advancesOf(billId);
      on(box).ok(await on(box).onAdvance.refundAdvance(billId, advance!, amount));
      on(box).ok(await close(box, billId));
    };
  const wineBack = givenBack(takeOff("Wine"), "10.00");

  it.each<[string, Edit, string]>([
    ["whole", wineBack, "20.00"],
    [
      "in part",
      givenBack((box, billId) => on(box).onAdvance.discount(billId, "Wine", "4.00"), "4.00"),
      "26.00",
    ],
    [
      "whole, before a full invoice",
      async (box, billId) => {
        await wineBack(box, billId);
        await madeFull(box, billId);
      },
      "20.00",
    ],
  ])(
    "asks and files nothing when the old box gave a payment on account back, %s (A2638)",
    async (_what, there, agencyHolds) => {
      const { now, billId, own, holds } = await back(["Salad bowl", "Wine"], {
        unpaid: onAccount,
        there,
      });
      await on(now).reopen(billId);
      expect(await outstanding(now, billId)).toBe("0.00");
      on(now).ok(await close(now, billId));
      expect(own()).toEqual([]);
      expect(await holds()).toBe(agencyHolds);
    },
  );

  it("refuses to leave unpaid a snack sold here after the old box gave a payment on account back", async () => {
    const { now, billId, own, holds } = await back(["Salad bowl", "Wine"], {
      unpaid: onAccount,
      there: wineBack,
    });
    await reopened(now, billId, (box, id) => add(box, id, "Snack"));
    expect(await on(now).settled.leaveUnpaid(on(now).partyOf(billId), billId)).toMatchObject({
      status: 409,
      json: { code: "sale.correction_unsupported" },
    });
    expect(own()).toEqual([]);
    expect(await holds()).toBe("20.00");
  });

  const WAYS: [string, (amount: string) => object][] = [
    ["cash", (tendered) => ({ method: "cash", tendered })],
    ["a typed-in card", () => ({ method: "card", entry: "manual" })],
    ["the card reader", () => ({ method: "card", entry: "reader" })],
  ];
  const TOOK_MORE: [string, string, { unpaid?: Edit; there: Edit }, string][] = [
    [
      "a payment on account the old box gave back",
      "14.00",
      { unpaid: onAccount, there: wineBack },
      "20.00",
    ],
    ["the old box's full invoice", "4.00", { there: invoiced(sellSide) }, "36.00"],
  ];
  const payments = ({ venue }: AdvanceVenue) => venue.db.all(sql`select id from bill_payments`);

  it.each(
    TOOK_MORE.flatMap(([what, owed, did, agencyHolds]) =>
      WAYS.map(([how, by]) => [how, what, owed, did, agencyHolds, by] as const),
    ),
  )(
    "takes nothing by %s for a snack sold here after %s (A2638)",
    async (_how, _what, owed, did, agencyHolds, by) => {
      const { now, billId, own, holds } = await back(["Salad bowl", "Wine"], did);
      await reopened(now, billId, (box, id) => add(box, id, "Snack"));
      expect(await outstanding(now, billId)).toBe(owed);
      const asked = vi.spyOn(now.venue.card, "collect");
      const before = payments(now);
      const refused = { status: 409, json: { code: "sale.correction_history_unusable" } };
      const { app, cookie } = now.venue;
      const url = `/api/working-orders/${billId}/payments`;
      for (const amount of ["1.00", owed]) {
        const ask = { kind: "contribution", amount, ...by(amount) };
        const paid = { ...ask, applied: amount, tip: "0.00", submissionId: randomUUID() };
        expect(await send(app, cookie, "POST", `${url}/preview`, ask)).toMatchObject(refused);
        expect(await send(app, cookie, "POST", url, paid)).toMatchObject(refused);
      }
      expect(asked).not.toHaveBeenCalled();
      expect(payments(now)).toEqual(before);
      expect(own()).toEqual([]);
      expect(await holds()).toBe(agencyHolds);
    },
  );

  it("takes 4.00 at the card reader for a snack on a reopened bill of a box that never switched", async () => {
    const box = await provisionOldBox(main.db);
    const billId = await on(box).advances.seated("Salad bowl", "Wine");
    await on(box).advances.payRest(billId, "30.00");
    await reopened(box, billId, (_, id) => add(box, id, "Snack"));
    expect(await outstanding(box, billId)).toBe("4.00");
    await payByCard(box.venue, billId, "4.00");
    expect(on(box).reopeningOf(billId).how).not.toBeNull();
    expect(on(box).onAdvance.filedByRate(billId)).toEqual({ "10.00": 3400 });
  });

  it("files a snack sold here when the payment on account was given back before the copy", async () => {
    const { now, billId, own, holds } = await back(["Salad bowl", "Wine"], {
      unpaid: onAccount,
      before: wineBack,
    });
    await reopened(now, billId, sellSnack);
    expect(on(now).reopeningOf(billId).how).not.toBeNull();
    expect(own()).toEqual([400]);
    expect(await holds()).toBe("24.00");
  });

  it.each<[string, { before?: Edit; there?: Edit }, Edit, number[], string]>([
    [
      "files a snack sold here on a bill corrected and invoiced before the copy",
      { before: invoiced(sellSide) },
      sellSnack,
      [400],
      "40.00",
    ],
    [
      "files a snack sold here when the old box only swapped a dish after the full invoice",
      { before: madeFull, there: (box, billId) => reopened(box, billId, printed(swapWine)) },
      sellSnack,
      [400],
      "34.00",
    ],
    [
      "files nothing when the wine the old box took off is taken off here too",
      { there: invoiced(printed(takeOff("Wine"))) },
      printed(takeOff("Wine")),
      [],
      "20.00",
    ],
  ])("closes and %s", async (_what, did, edit, filed, agencyHolds) => {
    const { now, billId, own, holds } = await back(["Salad bowl", "Wine"], did);
    await reopened(now, billId, edit);
    expect(on(now).reopeningOf(billId).how).not.toBeNull();
    expect(own()).toEqual(filed);
    expect(await holds()).toBe(agencyHolds);
  });
});
