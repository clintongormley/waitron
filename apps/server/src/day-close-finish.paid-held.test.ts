import { randomUUID } from "node:crypto";
import { isNull, sql } from "drizzle-orm";
import { afterEach, describe, expect, it, vi } from "vitest";
import { listAdjustmentReasons } from "@waitron/adjustments";
import { invoiceSeries, kitchenStations, readVenueClock } from "@waitron/db";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { filedInvoicesOf } from "@waitron/fiscal-verifactu/test/invoice-records.js";
import { manifestSets, migrationOptionsFor } from "@waitron/migrations";
import { AppError, businessDayAt, businessDayBounds } from "@waitron/shared";
import { readBillEditState } from "./bill-editing.js";
import { leaveOpenBillsForStaffTx } from "./bills-left-for-staff.js";
import { outstandingBills } from "./overpaid-bills.js";
import { addDish } from "./testing/added-dish.js";
import { REASONS } from "./testing/adjustment-venue.js";
import type { AdvanceVenue } from "./testing/advance-bills.js";
import {
  customerNameOf,
  inTx,
  seatedHeldWith,
  seatedWith,
  send,
  takeContribution,
} from "./testing/bill-venue.js";
import { reasonIdOf } from "./testing/cancel-line.js";
import { newDayCloseJob } from "./testing/day-close-job.js";
import {
  dayCloseReopenedSteps,
  provisionDayCloseVenue,
} from "./testing/day-close-reopened-steps.js";
import { deferredCloseKit, RECIPIENT } from "./testing/deferred-close-fixture.js";
import { heldCounterOrder } from "./testing/exactly-paid-fixture.js";
import { openedCorrection, previewedSplit } from "./testing/invoice-correction.js";
import { seatWithNoAllergies } from "./testing/party-venue.js";
import { setStationsWaitForPass } from "./testing/pass-waiting.js";
import {
  sendSpecDishes,
  setupSetMenuSpecVenue,
  type SpecVenue,
} from "./testing/set-menu-spec-fixture.js";
import { specTillApp } from "./testing/spec-till-app.js";
import { billRevisionOf, dishesOf } from "./testing/split-after-print-fixture.js";
import { useDepartmentPrinters } from "./testing/venue-printing.js";
import { offerProducts } from "./testing/zone-offers.js";
import { TORTE } from "./testing/venue-dessert.js";
import "./errors.js";

const migrations = migrationOptionsFor(manifestSets(), null);

describe("a dish never sent, on a table's bill a till was paid in full for", () => {
  let advanceVenue: AdvanceVenue;
  let counterZone: string;

  useVenueDb({
    resetPerTest: false,
    migrations,
    timeoutMs: 60_000,
    setup: async (db) => {
      advanceVenue = await provisionDayCloseVenue(db);
      counterZone = (
        await inTx(advanceVenue.venue, (tx) =>
          offerProducts(tx, { zone: "counter", orderStart: "counter" }),
        )
      ).zoneId;
    },
  });

  const venue = () => advanceVenue.venue;
  const steps = dayCloseReopenedSteps(() => advanceVenue);
  const { settled, receipts, ok, nextDayClose, reopen, advances } = steps;

  // The day close passes over a bill a restore marked, so no test's bill reaches the next test's pass.
  afterEach(() => inTx(venue(), (tx) => leaveOpenBillsForStaffTx(tx, "restore")));

  const job = async (options: { holding?: () => boolean } = {}) =>
    newDayCloseJob(venue(), { at: (await nextDayClose()).at, ...options });

  async function closeDay() {
    expect(await (await job()).pass()).toBeNull();
  }

  type Bill = { tabId: string; partyId: string };

  /** A table with an Octopus (20.00) sent and Croquettes (10.00) on hold. */
  async function held(): Promise<Bill> {
    const party = await seatedWith(venue(), "Octopus");
    await addDish(venue(), party, venue().offerFor("Croquettes"), "hold");
    return party;
  }

  const cash = async (billId: string, amount: string, extra = {}) =>
    ok(await advances.cash(billId, amount, extra));

  const card = (billId: string, amount: string, tip = "0.00") =>
    takeContribution(venue(), billId, amount, { method: "card", tip });

  /** That table with 30.00 taken in cash. */
  async function paid() {
    const party = await held();
    return { ...party, paymentId: await settled.pay(party.tabId, "cash", "30.00") };
  }

  const setUp =
    (...actions: ((bill: Bill) => Promise<unknown>)[]) =>
    async () => {
      const bill = await held();
      for (const act of actions) await act(bill);
      return bill.tabId;
    };

  async function adjust(billId: string, body: Record<string, unknown>) {
    ok(
      await send(venue().app, venue().cookie, "POST", `/api/working-orders/${billId}/adjustments`, {
        submissionId: randomUUID(),
        expectedRevision: await billRevisionOf(venue(), billId),
        expectedEdit: await inTx(venue(), (tx) => readBillEditState(tx, billId)),
        lineId: null,
        reasonId: await inTx(venue(), (tx) => reasonIdOf(tx, REASONS.house)),
        note: null,
        ...body,
      }),
    );
  }

  const free =
    (name: string) =>
    async ({ tabId }: Bill) =>
      adjust(tabId, {
        action: "comp",
        lineId: (await dishesOf(venue(), tabId)).find((dish) => dish.name === name)!.id,
      });

  async function askForFullInvoice({ tabId }: Bill) {
    ok(
      await send(
        venue().app,
        venue().cookie,
        "PUT",
        `/api/working-orders/${tabId}/invoice-choice`,
        {
          revision: await billRevisionOf(venue(), tabId),
          expectedEdit: await inTx(venue(), (tx) => readBillEditState(tx, tabId)),
          invoiceType: "F1",
          recipient: RECIPIENT,
        },
      ),
    );
  }

  /** The 30.00 bill, every dish sent, paid and reopened, with an 18.00 Torte added on hold. */
  async function reopenedWithTorte(): Promise<Bill> {
    const party = await seatedWith(venue(), "Octopus", "Croquettes");
    await cash(party.tabId, "30.00");
    await reopen(party.tabId);
    await addDish(venue(), party, venue().offerFor(TORTE), "hold");
    return party;
  }

  /** Closes the rest of the 30.00 bill as a deferred payment. */
  async function defer({ tabId, partyId }: Bill) {
    const kit = deferredCloseKit(venue(), counterZone);
    await kit.close(await kit.requestFor(tabId, "30.00", partyId));
  }

  const salesOf = (billId: string) =>
    venue().db.all<{ id: string; total: number }>(
      sql`select id, total from sales where working_order_id = ${billId} or corrects_sale_id in
        (select id from sales where working_order_id = ${billId}) order by rowid`,
    );

  const filed = (billId: string) => salesOf(billId).map(({ total }) => total);

  /** What the bill's receipt and each correction of it file: kind, base and VAT. A correction says
   * what the receipt then stands at, or what it takes off when nothing is left. */
  async function papers(billId: string) {
    const { at } = await nextDayClose();
    return salesOf(billId).flatMap(({ id }) =>
      filedInvoicesOf(venue().db, id, at).map(({ kind, breakdown, errors }) => {
        expect(errors).toEqual([]);
        return `${kind} ${breakdown.map(([, base, tax]) => `${base}+${tax}`).join(" ")}`;
      }),
    );
  }

  async function listed(billId: string) {
    const { at } = await nextDayClose();
    const over = await inTx(venue(), async (tx) =>
      outstandingBills(tx, await readVenueClock(tx), at),
    );
    return over.find(({ bill }) => bill === billId)?.cents ?? 0;
  }

  const tableOf = (partyId: string) =>
    venue().db.get<{ state: string }>(sql`select state from parties where id = ${partyId}`)!.state;

  const leftUnpaid = (billId: string) =>
    venue().db.all(sql`select amount from unpaid_departures where working_order_id = ${billId}`);

  const alertsOn = (billId: string) =>
    venue()
      .db.all<{ params: string }>(
        sql`select params from incidents where code = 'bill.closed_at_day_end' order by rowid`,
      )
      .map(({ params }) => JSON.parse(params) as Record<string, unknown>)
      .filter(({ orderId }) => orderId === billId)
      .map(({ takenOff, notServed }) => ({ takenOff, notServed }));

  const OFF = { takenOff: "Croquettes", notServed: "Octopus" };
  const KEPT = { takenOff: undefined, notServed: "Croquettes" };

  const everything = () =>
    Object.fromEntries(
      [
        "working_orders",
        "working_order_lines",
        "bill_payments",
        "bill_reopenings",
        "unpaid_departures",
        "sales",
        "verifactu_records",
        "print_jobs",
        "invoice_deliveries",
        "ticket_items",
      ].map((table) => [table, venue().db.all(sql.raw(`select * from ${table} order by rowid`))]),
    );

  const printJobs = () =>
    venue().db.all<{ kind: string }>(sql`select kind from print_jobs order by rowid`);

  const F2 = "F2 27.27+2.73";
  const TO_20 = "R5 18.18+1.82";

  it.each<[string, () => Promise<string>, string[], number, object?]>([
    ["in cash", setUp(({ tabId }) => cash(tabId, "30.00")), [F2, TO_20], 1000],
    [
      "with 50.00 and given 20.00 change",
      setUp(({ tabId }) => cash(tabId, "30.00", { tendered: "50.00" })),
      [F2, TO_20],
      1000,
    ],
    ["by card", setUp(({ tabId }) => card(tabId, "30.00")), [F2, TO_20], 1000],
    [
      "by card and cash",
      setUp(
        ({ tabId }) => cash(tabId, "12.00"),
        ({ tabId }) => card(tabId, "18.00"),
      ),
      [F2, TO_20],
      1000,
    ],
    ["with a 3.00 tip", setUp(({ tabId }) => card(tabId, "30.00", "3.00")), [F2, TO_20], 1000],
    [
      "with 4.00 off, all of which stays off",
      setUp(
        ({ tabId }) => settled.billDiscount(tabId, "4.00"),
        ({ tabId }) => cash(tabId, "26.00"),
      ),
      ["F2 23.63+2.37", "R5 14.55+1.45"],
      1000,
    ],
    [
      "with 10% off",
      setUp(
        ({ tabId }) => adjust(tabId, { action: "discount_percent", percentBp: 1000 }),
        ({ tabId }) => cash(tabId, "27.00"),
      ),
      ["F2 24.54+2.46", "R5 16.36+1.64"],
      900,
    ],
    [
      "for the held dish, the other being free",
      setUp(free("Octopus"), ({ tabId }) => cash(tabId, "10.00")),
      ["F2 9.09+0.91", "R5 -9.09+-0.91"],
      1000,
    ],
    [
      "at two rates, to take away",
      async () => {
        const tabId = await advances.seatedTakeaway("Salad bowl");
        const party = { tabId, partyId: steps.partyOf(tabId) };
        await addDish(venue(), party, advanceVenue.offerFor("Wine box"), "hold");
        await cash(tabId, "45.00");
        return tabId;
      },
      ["F2 18.18+1.82 20.66+4.34", TO_20],
      2500,
      { takenOff: "Wine box", notServed: "Salad bowl" },
    ],
    [
      "after an advance of 20.00 with its own receipt",
      setUp(
        ({ tabId }) => cash(tabId, "20.00", { ownReceipt: true }),
        ({ tabId }) => cash(tabId, "10.00"),
      ),
      ["F2 9.09+0.91", "R5 -9.09+-0.91"],
      1000,
    ],
    [
      "after an advance of 25.00 with its own receipt",
      setUp(
        ({ tabId }) => cash(tabId, "25.00", { ownReceipt: true }),
        ({ tabId }) => cash(tabId, "5.00"),
      ),
      ["F2 4.54+0.46", "R5 -4.54+-0.46"],
      1000,
    ],
    [
      "on a full invoice",
      setUp(askForFullInvoice, ({ tabId }) => card(tabId, "30.00")),
      ["F1 27.27+2.73", "R1 18.18+1.82"],
      1000,
    ],
    [
      "for a dish added after it was reopened",
      async () => {
        const { tabId } = await reopenedWithTorte();
        await cash(tabId, "18.00");
        return tabId;
      },
      [F2, "R5 43.63+4.37", "R5 27.27+2.73"],
      1800,
      { takenOff: TORTE, notServed: "Octopus, Croquettes" },
    ],
    [
      "for the held dish alone",
      async () => {
        const { tabId } = await seatedHeldWith(venue(), "Croquettes");
        await cash(tabId, "10.00");
        return tabId;
      },
      ["F2 9.09+0.91", "R5 -9.09+-0.91"],
      1000,
      { takenOff: "Croquettes", notServed: undefined },
    ],
  ])(
    "comes off by one correction, once, when paid %s",
    async (_, make, stands, over, alert = OFF) => {
      await useDepartmentPrinters(venue());
      const tabId = await make();
      const mails = await steps.dailyReportEmails();
      const printed = printJobs().length;

      await closeDay();

      expect(await papers(tabId)).toEqual(stands);
      expect(await listed(tabId)).toBe(over);
      expect(leftUnpaid(tabId)).toEqual([]);
      expect(alertsOn(tabId)).toEqual([alert]);
      expect(printJobs().slice(printed)).toEqual([{ kind: "document" }]);
      expect(tableOf(steps.partyOf(tabId))).toBe("closed");
      expect(await mails()).toBe(1);
      expect(await advances.integrityIssues()).toEqual([]);

      const after = everything();
      await closeDay();
      expect(everything()).toEqual(after);
    },
  );

  it.each<[string, () => Promise<string>, number[], object[], object[]]>([
    [
      "10.00 of the payment was refunded, so nothing is owed",
      async () => {
        const bill = await paid();
        ok(await settled.refund(bill.tabId, bill.paymentId, "10.00"));
        return bill.tabId;
      },
      [3000, -1000],
      [],
      [OFF],
    ],
    [
      "the whole payment was refunded, so 20.00 is owed",
      async () => {
        const bill = await paid();
        ok(await settled.refund(bill.tabId, bill.paymentId, "30.00"));
        return bill.tabId;
      },
      [3000, -1000],
      [{ amount: 2000 }],
      [OFF],
    ],
    [
      "it was added to a paid bill and printed, not paid",
      async () => {
        const party = await reopenedWithTorte();
        await settled.closeReopenedByPrint(party.tabId);
        return party.tabId;
      },
      [3000, 1800, -1800],
      [],
      [{ takenOff: TORTE, notServed: "Octopus, Croquettes" }],
    ],
    [
      "it was free",
      setUp(free("Croquettes"), ({ tabId }) => cash(tabId, "20.00")),
      [2000],
      [],
      [OFF],
    ],
  ])("comes off with nothing listed when %s", async (_, make, sales, left, alerts) => {
    const tabId = await make();

    await closeDay();

    expect(filed(tabId)).toEqual(sales);
    expect(leftUnpaid(tabId)).toEqual(left);
    expect(await listed(tabId)).toBe(0);
    expect(alertsOn(tabId)).toEqual(alerts);
    expect(tableOf(steps.partyOf(tabId))).toBe("closed");
  });

  it("comes off its own bill only, when the table has two", async () => {
    const party = await held();
    const second = await steps.moveToNewBill(party.tabId);
    await cash(party.tabId, "20.00");
    await cash(second, "10.00");

    await closeDay();

    expect([filed(party.tabId), filed(second)]).toEqual([[2000], [1000, -1000]]);
    expect([await listed(party.tabId), await listed(second)]).toEqual([0, 1000]);
    expect(tableOf(party.partyId)).toBe("closed");
  });

  it.each([
    ["fails", sql`state = 'failed', failed_at = created_at`, 1000],
    ["goes through", sql`state = 'completed', completed_at = created_at`, 0],
  ])(
    "stays on both bills of a table while the second's refund is under way, and comes off each once it %s",
    async (_, ends, over) => {
      const party = await held();
      await addDish(venue(), party, venue().offerFor("Croquettes"), "hold");
      const second = await steps.moveToNewBill(party.tabId, 3);
      await cash(party.tabId, "30.00");
      const paymentId = await card(second, "10.00");
      const { cfg, operatorId, adminId } = venue();
      const refundId = randomUUID();
      venue().db.run(sql`insert into refunds (id, submission_id, bill_payment_id, node_id,
          fingerprint, applied_amount, tip_amount, reason, authorized_by, requested_by, source,
          device_id, method, state, created_at, provider, provider_payment_ref)
        select ${refundId}, ${randomUUID()}, id, ${cfg.nodeId}, 'under way', 1000, 0, 'x',
          ${adminId}, ${operatorId}, source, device_id, method, 'pending', created_at,
          'fake', ${randomUUID()}
        from bill_payments where id = ${paymentId}`);
      const looks = await job();
      const before = everything();

      expect(await looks.pass()).toBeNull();
      expect(everything()).toEqual(before);
      expect(tableOf(party.partyId)).toBe("open");

      venue().db.run(sql`update refunds set ${ends} where id = ${refundId}`);
      for (let look = 0; look < 2; look++) {
        expect(await looks.pass()).toBeNull();
        expect([filed(party.tabId), filed(second)]).toEqual([
          [3000, -1000],
          [1000, -1000],
        ]);
      }
      expect([await listed(party.tabId), await listed(second)]).toEqual([1000, over]);
      expect(tableOf(party.partyId)).toBe("closed");
    },
  );

  /** Staff start giving 5.00 of the receipt back, and do not finish. */
  async function startCorrection(saleId: string) {
    const [reason] = await inTx(venue(), (tx) => listAdjustmentReasons(tx));
    const request = {
      submissionId: randomUUID(),
      gross: "5.00",
      reasonId: reason!.id,
      note: "Given back",
      expectedSplit: await previewedSplit(venue(), saleId, { gross: "5.00" }),
      override: settled.ADMIN_PIN(),
    };
    await openedCorrection(venue(), saleId, request, venue().cookie);
  }

  /** Staff give `amount` of the bill's dish `name` back in cash, naming that dish. */
  async function giveBackOff({ tabId }: Bill, name: string, amount: string) {
    const saleId = await receipts.ownSale(tabId);
    const { lines } = await advances.viewOf(saleId);
    const line = lines.find(({ descriptions }) =>
      Object.values(descriptions).includes(customerNameOf(name)),
    );
    const ask = { purpose: "dishes", lineIds: [line!.id] };
    ok(await advances.press(saleId, await advances.pressBody(saleId, amount, "cash", ask)));
  }

  it("comes off when staff gave 3.00 back for the dish that was sent", async () => {
    const bill = await paid();
    await giveBackOff(bill, "Octopus", "3.00");
    expect(filed(bill.tabId)).toEqual([3000, -300]);

    await closeDay();

    expect(filed(bill.tabId)).toEqual([3000, -300, -1000]);
    expect(await listed(bill.tabId)).toBe(1000);
    expect(alertsOn(bill.tabId)).toEqual([OFF]);
    expect(tableOf(bill.partyId)).toBe("closed");
  });

  it.each<[string, (saleId: string, bill: Bill) => Promise<unknown>, object[]]>([
    [
      "some of that dish's own price back",
      (_, bill) => giveBackOff(bill, "Croquettes", "3.00"),
      [KEPT],
    ],
    ["some of its money back", (saleId) => advances.giveBack(saleId, "3.00"), [KEPT]],
    ["what the dish cost back", (saleId) => advances.giveBack(saleId, "10.00"), [KEPT]],
    ["all of its money back, with no alert", (saleId) => advances.giveBack(saleId, "30.00"), []],
    ["money back, not finished yet", startCorrection, [KEPT]],
  ])("stays on when staff gave %s, and no other dish is named", async (_, act, alerts) => {
    const { tabId, partyId } = await paid();
    await act(await receipts.ownSale(tabId), { tabId, partyId });
    const before = filed(tabId);

    await closeDay();

    expect(filed(tabId)).toEqual(before);
    expect(tableOf(partyId)).toBe("closed");
    expect(alertsOn(tabId)).toEqual(alerts);
  });

  it("stays on a receipt from before the box's series were replaced, as by a restore", async () => {
    const before = await paid();
    const emptied = await paid();
    await advances.giveBack(await receipts.ownSale(emptied.tabId), "30.00");
    // The database takes no series back into use, so a new one takes its place, as a restore's does.
    await inTx(venue(), async (tx) => {
      const live = isNull(invoiceSeries.retiredAt);
      const series = await tx.select().from(invoiceSeries).where(live);
      await tx.update(invoiceSeries).set({ retiredAt: new Date() }).where(live);
      for (const { nodeId, code, purpose } of series)
        await tx.insert(invoiceSeries).values({ nodeId, code: `${code}-R`, purpose });
    });
    const after = await paid();

    await closeDay();

    expect(filed(before.tabId)).toEqual([3000]);
    expect(tableOf(before.partyId)).toBe("closed");
    expect(alertsOn(before.tabId)).toEqual([KEPT]);
    expect(alertsOn(emptied.tabId)).toEqual([]);
    expect(filed(after.tabId)).toEqual([3000, -1000]);
  });

  it("stays on a bill opened today, until the next day's close", async () => {
    const { rule } = await nextDayClose();
    const party = await held();
    venue().db.run(sql`update working_orders
      set trusted_opened_at = ${rule.dayStartedAt.toISOString()} where id = ${party.tabId}`);
    await cash(party.tabId, "30.00");

    await closeDay();

    expect(filed(party.tabId)).toEqual([3000]);
    expect(tableOf(party.partyId)).toBe("open");
  });

  it.each<[string, () => Promise<string>, number[]]>([
    [
      "waiting at the pass",
      async () => {
        const stations = await inTx(venue(), (tx) =>
          tx.select({ id: kitchenStations.id }).from(kitchenStations),
        );
        const ids = stations.map(({ id }) => id);
        const party = await seatedWith(venue(), "Octopus");
        await inTx(venue(), (tx) => setStationsWaitForPass(tx, true, ids));
        try {
          await addDish(venue(), party, venue().offerFor("Croquettes"), "fire");
        } finally {
          await inTx(venue(), (tx) => setStationsWaitForPass(tx, false, ids));
        }
        await cash(party.tabId, "30.00");
        return party.tabId;
      },
      [3000],
    ],
    [
      "on a Counter order, which paying sends",
      async () => {
        const id = await heldCounterOrder(venue(), counterZone, [TORTE]);
        await cash(id, "18.00");
        return id;
      },
      [1800],
    ],
  ])("is not one %s", async (_, make, sales) => {
    const billId = await make();
    await closeDay();
    expect(filed(billId)).toEqual(sales);
    expect(alertsOn(billId)).toEqual([]);
  });

  it("waits, writing nothing, while the box's time is not confirmed", async () => {
    const { tabId } = await paid();
    let holding = true;
    const looks = await job({ holding: () => holding });
    const before = everything();
    await looks.pass();
    expect(everything()).toEqual(before);

    holding = false;
    const refuse = vi
      .spyOn(venue().backend, "refuseUntilRecordable")
      .mockRejectedValue(new AppError("clock.unconfirmed", {}));
    try {
      await looks.pass();
      expect(refuse).toHaveBeenCalled();
    } finally {
      refuse.mockRestore();
    }
    expect(everything()).toEqual(before);

    expect(await looks.pass()).toBeNull();
    expect(filed(tabId)).toEqual([3000, -1000]);
  });

  it("is left as it was when the table cannot be freed, and comes off at the next look", async () => {
    const { tabId } = await paid();
    const before = everything();
    venue().db.run(sql`create trigger refuse_free before update of state on parties
      begin select raise(abort, 'no'); end`);
    const looks = await job();
    try {
      await expect(looks.pass()).rejects.toThrow();
    } finally {
      venue().db.run(sql`drop trigger refuse_free`);
    }
    expect(everything()).toEqual(before);

    expect(await looks.pass()).toBeNull();
    expect(filed(tabId)).toEqual([3000, -1000]);
  });

  it("comes off once when three closes run at once", async () => {
    const bills = [await paid(), await paid()];
    const jobs = [await job(), await job(), await job()];

    await Promise.all(jobs.map((close) => close.pass()));

    for (const { tabId, partyId } of bills) {
      expect(filed(tabId)).toEqual([3000, -1000]);
      expect(alertsOn(tabId)).toEqual([OFF]);
      expect(tableOf(partyId)).toBe("closed");
    }
  });

  const keepAsTip = (billId: string, overpaid: string) =>
    send(
      venue().app,
      venue().cookie,
      "POST",
      `/api/working-orders/${billId}/overpaid/keep-as-tip`,
      {
        submissionId: randomUUID(),
        overpaid,
      },
    );

  it.each<[string, (bill: Awaited<ReturnType<typeof paid>>) => Promise<{ status: number }>]>([
    [
      "refunded",
      ({ tabId, paymentId }) => settled.refund(tabId, paymentId, "10.00", { overpaid: true }),
    ],
    ["kept as a tip", ({ tabId }) => keepAsTip(tabId, "10.00")],
  ])("leaves 10.00 that can be %s once", async (_, act) => {
    const bill = await paid();
    await closeDay();

    expect((await act(bill)).status).toBe(200);
    expect(await listed(bill.tabId)).toBe(0);
    expect((await act(bill)).status).toBe(409);

    await closeDay();
    expect(filed(bill.tabId)).toEqual([3000, -1000]);
  });

  describe("and closed as a deferred payment", () => {
    it.each<[string, (bill: Bill) => Promise<unknown>, string]>([
      ["all of it", () => Promise.resolve(), "0.00"],
      ["10.00 of it", ({ tabId }) => cash(tabId, "20.00"), "0.00"],
      ["5.00 of it", ({ tabId }) => cash(tabId, "25.00"), "5.00"],
    ])("comes off what was never received first: %s", async (_, pay, over) => {
      const bill = await held();
      await pay(bill);
      await defer(bill);

      await closeDay();

      expect(await papers(bill.tabId)).toEqual([F2, TO_20]);
      expect(alertsOn(bill.tabId)).toEqual([OFF]);
      expect(tableOf(bill.partyId)).toBe("closed");
      expect(await listed(bill.tabId)).toBe(Number(over) * 100);
      expect(await steps.onAdvance.balance(bill.tabId)).toMatchObject({
        total: "20.00",
        overpaid: over,
      });
    });

    it.each([
      ["10.00 of it, which closes it", "20.00", "0.00", "settled", [F2, TO_20]],
      ["5.00 of it", "25.00", "5.00", "open", [F2]],
    ])(
      "a bill staff reopen and lower takes it off that part first: %s",
      async (_, received, over, status, files) => {
        const bill = await seatedWith(venue(), "Octopus", "Croquettes");
        await cash(bill.tabId, received);
        await defer(bill);
        await reopen(bill.tabId);
        await free("Croquettes")(bill);

        expect(await steps.onAdvance.balance(bill.tabId)).toMatchObject({
          status,
          total: "20.00",
          overpaid: over,
        });
        expect(await papers(bill.tabId)).toEqual(files);
      },
    );
  });
});

describe("a set menu's dish never sent, paid for at a till", () => {
  let spec: SpecVenue;
  useVenueDb({
    resetPerTest: false,
    migrations,
    timeoutMs: 60_000,
    setup: async (db) => {
      spec = await setupSetMenuSpecVenue(db);
    },
  });

  it("comes off, leaving the other at its own price", async () => {
    const { venue, daily } = spec;
    const bill = await seatWithNoAllergies(venue, await venue.table(randomUUID()));
    await sendSpecDishes(spec, bill, [{ dish: "Soup", from: daily }], "fire");
    await sendSpecDishes(spec, bill, [{ dish: "Hake", from: daily }], "hold");
    const { app, cookie } = await specTillApp(spec);
    const answer = await send(app, cookie, "POST", `/api/working-orders/${bill.tabId}/payments`, {
      submissionId: randomUUID(),
      kind: "contribution",
      amount: "14.00",
      method: "cash",
      tendered: "14.00",
      applied: "14.00",
      tip: "0.00",
      expectedEdit: await inTx(venue, (tx) => readBillEditState(tx, bill.tabId)),
    });
    expect(answer.status, JSON.stringify(answer.json)).toBe(200);
    const clock = await inTx(venue, (tx) => readVenueClock(tx));
    const { endAt } = businessDayBounds(clock, businessDayAt(clock, new Date()));

    expect(
      await newDayCloseJob(venue, { at: new Date(Date.parse(endAt) + 3_600_000) }).pass(),
    ).toBeNull();

    const totals = venue.db.all(
      sql`select total, restated_total as leaves from sales order by rowid`,
    );
    expect(totals).toEqual([
      { total: 1400, leaves: null },
      { total: -800, leaves: 600 },
    ]);
  });
});
