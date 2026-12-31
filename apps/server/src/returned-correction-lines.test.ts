import { unservedWithoutStation } from "./testing/kept-cancelled-dish.js";
import { randomUUID } from "node:crypto";
import { sql } from "drizzle-orm";
import { describe, expect, it, onTestFinished, vi } from "vitest";
import { listOpenIncidents } from "@waitron/core";
import { readVenueClock } from "@waitron/db";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import * as returns from "@waitron/fiscal-verifactu/src/handover-return.js";
import { manifestSets, migrationOptionsFor } from "@waitron/migrations";
import { FakePaymentProvider } from "@waitron/payments/src/testing/fake-provider.js";
import {
  computeCategorySales,
  computeTopSellers,
  computeVatSummaryForPeriod,
} from "@waitron/reporting";
import { readBillEditState } from "./bill-editing.js";
import { raiseCorrectedTwice } from "./bill-refund-alerts.js";
import { settlePendingBillPayments } from "./bill-payments-loop.js";
import { outstandingBills } from "./overpaid-bills.js";
import type { AdvanceVenue } from "./testing/advance-bills.js";
import { inTx, seatedWith, send } from "./testing/bill-venue.js";
import { addDish } from "./testing/added-dish.js";
import { pressClose } from "./testing/exactly-paid-fixture.js";
import { readTakeOffs } from "./reopening-take-offs.js";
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
  revisionOf,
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
import { testTradingAdmission } from "./testing/trading-admission.js";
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

describe("a bill the old box corrected on another document (A2635, A2638)", () => {
  /** Something staff do to a bill. */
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
    did: {
      takeaway?: true;
      seatedAt?: Date;
      unpaid?: Edit;
      before?: Edit;
      there?: Edit;
      here?: Edit;
    },
  ): Promise<{
    now: AdvanceVenue;
    billId: string;
    own: () => number[];
    holds: () => Promise<string>;
  }> {
    const old = await provisionOldBox(main.db);
    const { seated, seatedTakeaway } = on(old).advances;
    if (did.seatedAt) vi.setSystemTime(did.seatedAt);
    const billId = await (did.takeaway ? seatedTakeaway : seated)(...dishes);
    vi.useRealTimers();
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
  const print: Edit = async (box, billId) => on(box).ok(await printReopened(box.venue, billId));
  const leaveUnpaid: Edit = async (box, billId) =>
    on(box).ok(await on(box).settled.leaveUnpaid(on(box).partyOf(billId), billId));

  /** What Alerts says once the payment check has run. */
  async function alerts({ venue }: AdvanceVenue) {
    await raiseCorrectedTwice(venue.db, new Date());
    return (await inTx(venue, listOpenIncidents)).map(({ code, params }) => ({ code, params }));
  }
  const correctedTwice = (billId: string, invoice = "A/1") => [
    { code: "bill.corrected_twice", params: { invoice, receipt: true, orderId: billId } },
  ];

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

  /** A takeaway's 10.00 of wine at 21% swapped here for 10.00 of dishes at 10%, and filed. */
  const swappedHere = { takeaway: true, there: madeFull, here: printed(swapWine) } as const;

  it("does not file again money this box moved between VAT rates before the invoice came back", async () => {
    const { now, billId, own, holds } = await back(["Salad bowl", "Wine"], swappedHere);
    await on(now).reopen(billId);
    on(now).ok(await close(now, billId));
    expect(own()).toEqual([0]);
    expect(on(now).onAdvance.filedByRate(billId)).toEqual({ "10.00": 3000 });
    expect(await holds()).toBe("30.00");
  });

  it.each<[string, Parameters<typeof back>[1], number[], Record<string, number>, string]>([
    ["a swap between VAT rates", swappedHere, [0, 400], { "10.00": 4400, "21.00": -1000 }, "34.00"],
    ["another snack", { there: madeFull, here: sellSnack }, [400, 800], { "10.00": 4200 }, "42.00"],
  ])(
    "closes a bill sold a snack here after %s and the old box's full invoice, with no alert",
    async (_what, did, filed, rates, agencyHolds) => {
      const { now, billId, own, holds } = await back(["Salad bowl", "Wine"], did);
      await reopened(now, billId, (box, id) => add(box, id, "Snack"));
      await print(now, billId);
      expect(own()).toEqual(filed);
      expect(on(now).onAdvance.filedByRate(billId)).toEqual(rates);
      expect(await holds()).toBe(agencyHolds);
      expect(await alerts(now)).toEqual([]);
    },
  );

  it.each<[string, Edit, number, string, Edit?]>([
    ["a snack is sold here", (box, billId) => add(box, billId, "Snack"), -200, "34.00"],
    [
      "the receipt's 5.00 discount is taken off here",
      removeDiscount,
      -100,
      "30.00",
      (box, billId) => on(box).onAdvance.discount(billId, "Wine", "5.00"),
    ],
    ["a dish is swapped here for the same price", swapWine, -600, "30.00"],
  ])("closes and raises an alert when %s", async (_what, edit, filed, agencyHolds, unpaid) => {
    const { now, billId, own, holds } = await back(["Salad bowl", "Wine"], {
      unpaid,
      there: invoiced(sellSide),
    });
    await reopened(now, billId, edit);
    expect(await alerts(now)).toEqual([]);
    await print(now, billId);
    expect(own()).toEqual([filed]);
    expect(await holds()).toBe(agencyHolds);
    expect(await alerts(now)).toEqual(correctedTwice(billId));
  });

  /** 3.00 given back here, as goodwill, on a bill the old box had sold a side and invoiced. */
  async function goodwillAfterSide(firstClose: Edit) {
    const bill = await back(["Salad bowl", "Wine"], { there: invoiced(sellSide) });
    const { now, billId, own, holds } = bill;
    await reopened(now, billId, firstClose);
    expect(on(now).reopeningOf(billId).how).not.toBeNull();
    await on(now).advances.giveBack(await on(now).receipts.ownSale(billId), "3.00");
    // Print refuses a bill whose earlier paper is still waiting.
    now.venue.db.run(sql`update print_jobs set status = 'done'`);
    now.venue.db.run(sql`update invoice_deliveries set status = 'sent'`);
    expect(own()).toEqual([-300]);
    expect(await holds()).toBe("33.00");
    return bill;
  }
  const paySide: Edit = ({ venue }, billId) => payInCash(venue, billId, "6.00");
  const closed: Edit = async (box, billId) => on(box).ok(await close(box, billId));

  it.each<[string, Edit, Edit]>([
    ["Print", paySide, print],
    ["Close", paySide, closed],
    ["Leave unpaid", print, leaveUnpaid],
  ])(
    "files nothing when %s closes an unchanged bill given money back here: 33.00 stays 33.00",
    async (_how, firstClose, finish) => {
      const { now, billId, own, holds } = await goodwillAfterSide(firstClose);
      await reopened(now, billId, finish);
      expect(on(now).reopeningOf(billId).how).not.toBeNull();
      expect(own()).toEqual([-300]);
      expect(await holds()).toBe("33.00");
    },
  );

  const plateAndBack: Edit = async (box, billId) => {
    await add(box, billId, "Small plate");
    await takeOff("Small plate")(box, billId);
  };
  it.each<[string, Parameters<typeof back>[1], string, string]>([
    ["the old box sold a side", { there: invoiced(sellSide) }, "6.00", "36.00"],
    [
      "the old box took the wine off",
      { there: invoiced(printed(takeOff("Wine"))) },
      "-10.00",
      "20.00",
    ],
    ["this box had sold a snack", { there: madeFull, here: sellSnack }, "0.00", "34.00"],
  ])(
    "files nothing for a dish sold here and taken off again when %s",
    async (_what, did, owed, agencyHolds) => {
      const { now, billId, own, holds } = await back(["Salad bowl", "Wine"], did);
      const before = own();
      await reopened(now, billId, plateAndBack);
      expect(await outstanding(now, billId)).toBe(owed);
      on(now).ok(await printReopened(now.venue, billId));
      expect(own()).toEqual(before);
      expect(await holds()).toBe(agencyHolds);
    },
  );

  it.each<[string, Edit, number, string]>([
    [
      "a dish of the receipt is taken off and sold again",
      async (box, billId) => {
        await takeOff("Wine")(box, billId);
        await add(box, billId, "Wine");
      },
      -600,
      "30.00",
    ],
    [
      "a dish of the receipt is taken off as well",
      async (box, billId) => {
        await plateAndBack(box, billId);
        await takeOff("Wine")(box, billId);
      },
      -1600,
      "20.00",
    ],
    [
      "one of two is taken off again",
      async (box, billId) => {
        await add(box, billId, "Small plate");
        await plateAndBack(box, billId);
      },
      -100,
      "35.00",
    ],
  ])(
    "closes and raises an alert after a dish sold here when %s",
    async (_what, edit, filed, agencyHolds) => {
      const { now, billId, own, holds } = await back(["Salad bowl", "Wine"], {
        there: invoiced(sellSide),
      });
      await reopened(now, billId, edit);
      await print(now, billId);
      expect(own()).toEqual([filed]);
      expect(await holds()).toBe(agencyHolds);
      expect(await alerts(now)).toEqual(correctedTwice(billId));
    },
  );

  const withoutStation: Edit = async (box, billId) => unservedWithoutStation(box.venue, billId);
  /** × beside the last thing taken off. */
  const putBack: Edit = async (box, billId) => {
    const { venue } = box;
    const { recordId } = (await inTx(venue, (tx) => readTakeOffs(tx, billId))).at(-1)!.shown;
    const url = `/api/working-orders/${billId}/take-offs/${recordId}/put-back`;
    on(box).ok(
      await send(venue.app, venue.cookie, "POST", url, {
        submissionId: randomUUID(),
        expectedRevision: await billRevisionOf(venue, billId),
        expectedEdit: await inTx(venue, (tx) => readBillEditState(tx, billId)),
      }),
    );
  };
  const offAndBack =
    (dish: string): Edit =>
    async (box, billId) => {
      await takeOff(dish)(box, billId);
      await putBack(box, billId);
    };

  it.each<[string, Edit, string, string, string]>([
    ["the wine, a side sold there", sellSide, "Wine", "6.00", "36.00"],
    [
      "the salad, the wine taken off there",
      printed(takeOff("Wine")),
      "Salad bowl",
      "-10.00",
      "20.00",
    ],
  ])(
    "files nothing for a dish taken off and put back here: %s",
    async (_what, there, dish, owed, agencyHolds) => {
      const { now, billId, own, holds } = await back(["Salad bowl", "Wine"], {
        unpaid: withoutStation,
        there: invoiced(there),
      });
      await reopened(now, billId, offAndBack(dish));
      expect(await outstanding(now, billId)).toBe(owed);
      await print(now, billId);
      expect(own()).toEqual([]);
      expect(await holds()).toBe(agencyHolds);
      expect(await alerts(now)).toEqual([]);
    },
  );

  it.each<[string, Edit, number, string]>([
    ["is taken off again", takeOff("Wine"), -1600, "20.00"],
    ["stays, but another dish is taken off", takeOff("Salad bowl"), -2600, "10.00"],
  ])(
    "counts the bill as changed when a dish put back here %s",
    async (_what, then, filed, left) => {
      const { now, billId, own, holds } = await back(["Salad bowl", "Wine"], {
        unpaid: withoutStation,
        there: invoiced(sellSide),
      });
      await reopened(now, billId, async (box) => {
        await offAndBack("Wine")(box, billId);
        await then(box, billId);
      });
      await print(now, billId);
      expect(own()).toEqual([filed]);
      expect(await holds()).toBe(left);
      expect(await alerts(now)).toEqual(correctedTwice(billId));
    },
  );

  it("closes when a dish ordered before the reopening is moved here and taken off", async () => {
    let other = "";
    const movePlate = async (box: AdvanceVenue, from: string, to: string | null) => {
      const { venue } = box;
      const plate = venue.db.get<{ id: string }>(
        sql`select id from working_order_lines where working_order_id = ${from} and name = 'Small plate'`,
      )!;
      const partyId = on(box).partyOf(from);
      const bills = to === null ? [from] : [from, to].sort();
      const moved = await send(venue.app, venue.cookie, "POST", `/api/bills/${from}/move-dishes`, {
        partyId,
        expectedPartyRevision: revisionOf(venue, partyId),
        lineIds: [plate.id],
        toBillId: to,
        expectedEdits: await inTx(venue, (tx) =>
          Promise.all(bills.map((bill) => readBillEditState(tx, bill))),
        ),
      });
      expect(moved.status, JSON.stringify(moved.json)).toBe(200);
      return moved.json as { billId: string };
    };
    const { now, billId, own, holds } = await back(["Salad bowl", "Wine", "Small plate"], {
      unpaid: async (box, id) => void (other = (await movePlate(box, id, null)).billId),
      there: invoiced(sellSide),
    });
    await answerNotPaid(now, other);
    await reopened(now, billId, async (box, id) => {
      await movePlate(box, other, id);
      await takeOff("Small plate")(box, id);
    });
    await print(now, billId);
    expect(own()).toEqual([-600]);
    expect(await holds()).toBe("30.00");
    expect(await alerts(now)).toEqual(correctedTwice(billId));
  });

  it("closes when a dish ordered while the clock was ahead is taken off beside a discount of the same money", async () => {
    const { now, billId, own, holds } = await back(["Salad bowl", "Wine", "Small plate"], {
      takeaway: true,
      seatedAt: daysOn(1 / 8),
      unpaid: (box, id) => on(box).onAdvance.discount(id, "Wine", "5.00"),
      there: invoiced(sellSide),
    });
    await reopened(now, billId, async (box, id) => {
      await removeDiscount(box, id);
      await takeOff("Small plate")(box, id);
    });
    await print(now, billId);
    expect(own()).toEqual([-600]);
    expect(on(now).onAdvance.filedByRate(billId)).toEqual({ "10.00": 2000, "21.00": 1000 });
    expect(await holds()).toBe("30.00");
    expect(await alerts(now)).toEqual(correctedTwice(billId));
  });

  const onAccount: Edit = (box, billId) => on(box).advances.advance(billId, "10.00");
  /** `edit`, then `amount` of the payment on account given back, then the bill closed. */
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

  const WAYS: [string, (amount: string) => object][] = [
    ["cash", (tendered) => ({ method: "cash", tendered })],
    ["a typed-in card", () => ({ method: "card", entry: "manual" })],
    ["the card reader", () => ({ method: "card", entry: "reader" })],
  ];
  const payments = ({ venue }: AdvanceVenue) => venue.db.all(sql`select id from bill_payments`);
  const contribute = (
    { venue: { app, cookie } }: AdvanceVenue,
    billId: string,
    amount: string,
    by: (amount: string) => object,
  ) =>
    send(app, cookie, "POST", `/api/working-orders/${billId}/payments`, {
      ...{ kind: "contribution", amount, applied: amount, tip: "0.00" },
      ...by(amount),
      submissionId: randomUUID(),
    });
  /** The venue's card reader keeps its payments on the first box; this has it keep them on `box`. */
  const readerOn = ({ venue: { card, db } }: AdvanceVenue) =>
    vi
      .spyOn(card, "collect")
      .mockImplementation((asked) => new FakePaymentProvider(db).collect(asked));
  const take =
    (by: (amount: string) => object, ...amounts: string[]): Edit =>
    async (box, billId) => {
      for (const amount of amounts) on(box).ok(await contribute(box, billId, amount, by));
    };

  it.each<[string, Edit]>([
    ...WAYS.flatMap(([how, by]): [string, Edit][] => [
      [`paid whole by ${how}`, take(by, "4.00")],
      [`paid in parts by ${how}`, take(by, "1.00", "3.00")],
    ]),
    ["left unpaid", leaveUnpaid],
  ])(
    "closes a snack sold here after the old box's full invoice, %s, and raises an alert",
    async (_how, finish) => {
      const { now, billId, own, holds } = await back(["Salad bowl", "Wine"], {
        there: invoiced(sellSide),
      });
      await reopened(now, billId, (box, id) => add(box, id, "Snack"));
      expect(await outstanding(now, billId)).toBe("4.00");
      readerOn(now);
      await finish(now, billId);
      expect(on(now).reopeningOf(billId).how).not.toBeNull();
      expect(own()).toEqual([-200]);
      expect(await holds()).toBe("34.00");
      expect(await alerts(now)).toEqual(correctedTwice(billId));
    },
  );

  /** A 4.00 snack sold here after the old box gave the 10.00 on account back: Pay asks for both. */
  async function snackAfterGiveBack() {
    const bill = await back(["Salad bowl", "Wine"], { unpaid: onAccount, there: wineBack });
    await reopened(bill.now, bill.billId, (box, id) => add(box, id, "Snack"));
    expect(await outstanding(bill.now, bill.billId)).toBe("14.00");
    return bill;
  }
  async function closedAt34({ now, billId, own, holds }: Awaited<ReturnType<typeof back>>) {
    expect(on(now).reopeningOf(billId).how).not.toBeNull();
    expect(own()).toEqual([1400]);
    expect(await holds()).toBe("34.00");
    expect(await alerts(now)).toEqual(correctedTwice(billId, "A/2"));
  }
  const historyUnusable = { status: 409, json: { code: "sale.correction_history_unusable" } };

  it.each(WAYS.slice(0, 2))(
    "takes nothing of the whole by %s after a payment on account was given back, but a part, and Leave unpaid closes it (A2638)",
    async (_how, by) => {
      const bill = await snackAfterGiveBack();
      const { now, billId } = bill;
      const before = payments(now);
      expect(await contribute(now, billId, "14.00", by)).toMatchObject(historyUnusable);
      expect(payments(now)).toEqual(before);
      await take(by, "1.00")(now, billId);
      await leaveUnpaid(now, billId);
      await closedAt34(bill);
    },
  );

  it("refuses the whole at the card reader only once charged, and the next payment check closes the bill (A2638)", async () => {
    const bill = await snackAfterGiveBack();
    const { now, billId } = bill;
    const charged = readerOn(now);
    expect(await contribute(now, billId, "14.00", WAYS[2]![1])).toMatchObject(historyUnusable);
    expect(charged).toHaveBeenCalledOnce();
    expect(on(now).reopeningOf(billId).how).toBeNull();
    expect(
      await settlePendingBillPayments({ ...now.venue, admission: testTradingAdmission() }),
    ).toMatchObject({ received: 1, errors: [] });
    await closedAt34(bill);
  });

  /** 2.00 of the payment on account given back while the wine was off the bill: its correction waits
   * for the close. */
  const partBackThenWine: Edit = async (box, billId) => {
    await takeOff("Wine")(box, billId);
    const [advance] = await on(box).advances.advancesOf(billId);
    on(box).ok(await on(box).onAdvance.refundAdvance(billId, advance!, "2.00"));
    await add(box, billId, "Wine");
  };
  const waitingCorrections = ({ venue }: AdvanceVenue) =>
    venue.db.all(sql`select state from invoice_corrections where state = 'open'`).length;

  it("files a refund made here that waits for its correction when the last of the bill is paid", async () => {
    const { now, billId, own, holds } = await back(["Salad bowl", "Wine"], {
      unpaid: onAccount,
      there: invoiced(sellSide),
    });
    await reopened(now, billId, partBackThenWine);
    expect(await outstanding(now, billId)).toBe("2.00");
    await take(WAYS[0]![1], "1.00")(now, billId);
    expect(waitingCorrections(now)).toBe(1);
    expect(own()).toEqual([]);
    await take(WAYS[0]![1], "1.00")(now, billId);
    expect(on(now).reopeningOf(billId).how).not.toBeNull();
    expect(waitingCorrections(now)).toBe(0);
    expect(own()).toEqual([-200, -400]);
    expect(await holds()).toBe("30.00");
    expect(await alerts(now)).toEqual(correctedTwice(billId, "A/2"));
  });

  it("takes money while such a refund waits on a box that never switched", async () => {
    const box = await provisionOldBox(main.db);
    const billId = await on(box).advances.seated("Salad bowl", "Wine");
    await onAccount(box, billId);
    await on(box).advances.payRest(billId, "20.00");
    await reopened(box, billId, partBackThenWine);
    await payInCash(box.venue, billId, "1.00");
    expect(waitingCorrections(box)).toBe(1);
    await payInCash(box.venue, billId, "1.00");
    expect(on(box).reopeningOf(billId).how).not.toBeNull();
    expect(waitingCorrections(box)).toBe(0);
    expect(on(box).onAdvance.filedByRate(billId)).toEqual({ "10.00": 3000 });
  });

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
