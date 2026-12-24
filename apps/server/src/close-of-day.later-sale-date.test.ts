import { randomUUID } from "node:crypto";
import { createAdjustmentReason, listAdjustmentReasons } from "@waitron/adjustments";
import { sql } from "drizzle-orm";
import { describe, expect, it, vi } from "vitest";
import { manifestSets, migrationOptionsFor } from "@waitron/migrations";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { readVenueClock, withTransaction } from "@waitron/db";
import { computeDailyClose } from "@waitron/reporting";
import { closeOfDayConfig, issueBillAtClose } from "./close-of-day.js";
import {
  provisionBillVenue,
  refundAsManager,
  refundCashAsManager,
  seatedWith,
  send,
  statusOf,
  takeCashContribution,
  takeContribution,
  type BillVenue,
} from "./testing/bill-venue.js";
import { REASONS } from "./testing/adjustment-venue.js";
import { holdTenPercent } from "./testing/bill-discounts.js";
import { cancelItemHttp } from "./testing/cancel-line.js";
import { clockAtIso as clockAt, filedFor } from "./testing/later-sale-date-fixture.js";
import { openedCorrection, previewedSplit } from "./testing/invoice-correction.js";
import { offerProducts } from "./testing/zone-offers.js";
import {
  closeRequest,
  filedOf,
  openedAt,
  sentCounterOrder,
  storeCash,
} from "./testing/exactly-paid-fixture.js";
import { testTradingAdmission } from "./testing/trading-admission.js";
import { listCounterWaiting } from "./working-order-counter.js";
import "./errors.js";

// The area's dine-in rate: 21%, and 10% from Wednesday 18 March 2026.
vi.mock("@waitron/country-packs", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@waitron/country-packs")>();
  return {
    ...actual,
    vatRatesFor: (...args: Parameters<typeof actual.vatRatesFor>) => {
      const rates = actual.vatRatesFor(...args);
      return (
        rates && {
          ...rates,
          dineIn: [
            { from: null, rate: "21.00" },
            { from: "2026-03-18", rate: "10.00" },
          ],
        }
      );
    },
  };
});

const suite = useVenueDb({
  migrations: migrationOptionsFor(manifestSets(), null),
  timeoutMs: 60_000,
});

// Europe/Madrid, UTC+1 in March, its business day turning over at 05:00. 16 March 2026 is a Monday.
const MON_2200 = "2026-03-16T21:00:00.000Z";
const MON_2230 = "2026-03-16T21:30:00.000Z";
const TUE_0500 = "2026-03-17T04:00:00.000Z";
const TUE_0501 = "2026-03-17T04:01:00.000Z";
const WED_1200 = "2026-03-18T11:00:00.000Z";
const THU_0500 = "2026-03-19T04:00:00.000Z";
const THU_1200 = "2026-03-19T11:00:00.000Z";

async function mondayBill(venue: BillVenue, ...dishes: string[]): Promise<string> {
  const party = await seatedWith(venue, ...dishes);
  openedAt(venue, party.tabId, MON_2200);
  return party.tabId;
}

function collectedAt(venue: BillVenue, id: string): string | null {
  return venue.db.all<{ at: string | null }>(
    sql`select collected_at as at from working_orders where id = ${id}`,
  )[0]!.at;
}

function closeAt(venue: BillVenue, billId: string, at: string, dayStartedAt: string) {
  return withTransaction(venue.db, async (tx) =>
    issueBillAtClose(
      tx,
      {
        admission: testTradingAdmission(),
        db: venue.db,
        backend: venue.backend,
        clock: clockAt(at),
      },
      closeOfDayConfig(venue.cfg),
      billId,
      { dayStartedAt: new Date(dayStartedAt), venueClock: await readVenueClock(tx) },
    ),
  );
}

describe("a close-of-day ticket's sale date", () => {
  it("is the close's day, at that day's VAT rate, when the box was off over the day's end and issues it two days later", async () => {
    const venue = await provisionBillVenue(suite.db);
    const billId = await mondayBill(venue, "Croquettes");

    const outcome = await closeAt(venue, billId, THU_1200, THU_0500);

    expect(outcome.kind).toBe("issued");
    const { supplyDay, ticket, record, rates } = await filedFor(venue, billId);
    expect(supplyDay).toBe("2026-03-17");
    expect(ticket.saleDay).toBe("2026-03-17");
    expect(record).toEqual({ operationDate: "2026-03-17", issueDate: "2026-03-19" });
    expect(rates).toEqual([2100]);
    expect(ticket.vatBreakdown.map((band) => band.rate)).toEqual(["21.00"]);
  });

  it("is not carried by a ticket the close issues on time", async () => {
    const venue = await provisionBillVenue(suite.db);
    const billId = await mondayBill(venue, "Croquettes");

    const outcome = await closeAt(venue, billId, TUE_0501, TUE_0500);

    expect(outcome.kind).toBe("issued");
    const { supplyDay, ticket, record } = await filedFor(venue, billId);
    expect(supplyDay).toBeNull();
    expect(ticket).not.toHaveProperty("saleDay");
    expect(record).toEqual({ operationDate: null, issueDate: "2026-03-17" });
  });

  it("uses the same operation date and the actual issue time when the bill is overpaid", async () => {
    const venue = await provisionBillVenue(suite.db);
    const billId = await mondayBill(venue, "Croquettes", "Croquettes");
    const app = venue.appAt(clockAt(MON_2200));
    await takeCashContribution({ ...venue, app }, billId, "15.00");
    expect(await cancelItemHttp(venue.db, app, venue.cookie, billId, 1)).toMatchObject({
      status: 200,
    });

    expect((await closeAt(venue, billId, THU_1200, THU_0500)).kind).toBe("issued");
    const { record, issuedAt } = await filedFor(venue, billId);
    expect(record).toEqual({ operationDate: "2026-03-17", issueDate: "2026-03-19" });
    expect(issuedAt).toBe(THU_1200);
  });

  it.each([
    ["on time", TUE_0501, TUE_0500, "2026-03-16", "2026-03-17"],
    ["days late", THU_1200, THU_0500, "2026-03-16", "2026-03-19"],
  ])(
    "is the day a Counter order's latest payment was accepted, closed %s",
    async (_, at, dayStartedAt, operationDate, issueDate) => {
      const venue = await provisionBillVenue(suite.db);
      const { zoneId } = await withTransaction(venue.db, (tx) =>
        offerProducts(tx, { zone: "counter", paidWhen: "ticket_then_pay" }),
      );
      const id = await sentCounterOrder(venue, zoneId, ["Tarta"], { opened: MON_2200 });
      await storeCash(venue, id, "18.00", MON_2230);

      expect((await closeAt(venue, id, at, dayStartedAt)).kind).toBe("issued");

      expect(filedOf(venue, id)).toMatchObject([
        { total: 1800, tendered: 1800, operationDate, issueDate },
      ]);
    },
  );

  it.each([
    {
      when: "the evening it was opened",
      opened: MON_2200,
      paidAt: MON_2230,
      at: THU_1200,
      dayStartedAt: THU_0500,
      operationDate: "2026-03-17",
      issueDate: "2026-03-19",
    },
    {
      when: "after its business day ended",
      opened: MON_2200,
      paidAt: WED_1200,
      at: THU_1200,
      dayStartedAt: THU_0500,
      operationDate: "2026-03-17",
      issueDate: "2026-03-19",
    },
    {
      // Madrid is UTC+2 from 29 March.
      when: "on the last evening of a quarter",
      opened: "2026-03-31T20:00:00.000Z",
      paidAt: "2026-03-31T20:30:00.000Z",
      at: "2026-04-02T10:30:00.000Z",
      dayStartedAt: "2026-04-02T03:00:00.000Z",
      operationDate: "2026-04-01",
      issueDate: "2026-04-02",
    },
  ])(
    "is the end of an overpaid Counter order's business day, paid $when",
    async ({ opened, paidAt, at, dayStartedAt, operationDate, issueDate }) => {
      const venue = await provisionBillVenue(suite.db);
      const { zoneId } = await withTransaction(venue.db, (tx) =>
        offerProducts(tx, { zone: "counter", paidWhen: "ticket_then_pay" }),
      );
      const id = await sentCounterOrder(venue, zoneId, ["Tarta"], { opened });
      await storeCash(venue, id, "20.00", paidAt);

      expect((await closeAt(venue, id, at, dayStartedAt)).kind).toBe("issued");

      expect(filedOf(venue, id)).toMatchObject([
        { total: 1800, tendered: 1800, operationDate, issueDate },
      ]);
    },
  );

  it.each([
    ["exactly, on the day it was paid", "18.00", WED_1200, "2026-03-18"],
    ["too much, on the day it was opened", "20.00", "2026-03-17T03:59:59.999Z", "2026-03-16"],
  ])("counts the closed bill of a Counter order paid %s", async (_, paid, settledAt, closedOn) => {
    const venue = await provisionBillVenue(suite.db);
    const { zoneId } = await withTransaction(venue.db, (tx) =>
      offerProducts(tx, { zone: "counter", paidWhen: "ticket_then_pay" }),
    );
    const id = await sentCounterOrder(venue, zoneId, ["Tarta"], {
      opened: MON_2200,
    });
    await storeCash(venue, id, paid, WED_1200);

    expect((await closeAt(venue, id, THU_1200, THU_0500)).kind).toBe("issued");

    expect(venue.db.all(sql`select settled_at as at from working_orders where id = ${id}`)).toEqual(
      [{ at: settledAt }],
    );
    const days = { closed: [] as string[], cash: [] as string[], sales: [] as string[] };
    for (const businessDay of ["2026-03-16", "2026-03-17", "2026-03-18", "2026-03-19"]) {
      const close = await withTransaction(venue.db, async (tx) =>
        computeDailyClose(tx, {
          ...(await readVenueClock(tx)),
          cutoverChanges: [],
          nodeIds: [venue.cfg.nodeId],
          businessDay,
        }),
      );
      if (close.departmentTakings.some((row) => row.billsClosed.count > 0))
        days.closed.push(businessDay);
      if (close.cash.tenderTotal !== "0.00") days.cash.push(businessDay);
      if (close.vat.grossTotal !== "0.00") days.sales.push(businessDay);
    }
    expect(days).toEqual({ closed: [closedOn], cash: ["2026-03-18"], sales: ["2026-03-16"] });
  });

  it("settles a Counter order paid on two days when the later payment was taken", async () => {
    const venue = await provisionBillVenue(suite.db);
    const { zoneId } = await withTransaction(venue.db, (tx) =>
      offerProducts(tx, { zone: "counter", paidWhen: "ticket_then_pay" }),
    );
    const id = await sentCounterOrder(venue, zoneId, ["Tarta"], { opened: MON_2200 });
    await storeCash(venue, id, "15.00", MON_2230);
    await storeCash(venue, id, "3.00", WED_1200);

    expect((await closeAt(venue, id, THU_1200, THU_0500)).kind).toBe("issued");

    expect(venue.db.all(sql`select settled_at as at from working_orders where id = ${id}`)).toEqual(
      [{ at: WED_1200 }],
    );
    expect(filedOf(venue, id)).toMatchObject([
      { total: 1800, tendered: 1800, operationDate: "2026-03-18", issueDate: "2026-03-19" },
    ]);
  });

  it.each([
    ["days late", THU_1200, THU_0500, "2026-03-17", "2026-03-19"],
    ["just after its day", TUE_0501, TUE_0500, null, "2026-03-17"],
  ])(
    "is the same from the day close and from paying 0.00 for a Counter order an advance covers, %s",
    async (_, at, dayStartedAt, operationDate, issueDate) => {
      const venue = await provisionBillVenue(suite.db);
      const { zoneId } = await withTransaction(venue.db, (tx) =>
        offerProducts(tx, { zone: "counter", paidWhen: "ticket_then_pay" }),
      );
      const complaint = await withTransaction(
        venue.db,
        async (tx) => (await createAdjustmentReason(tx, REASONS.complaint)).id,
      );
      const order = async () => {
        const id = await sentCounterOrder(venue, zoneId, ["Tarta"], { opened: MON_2200 });
        const app = venue.appAt(clockAt(MON_2230));
        await takeCashContribution({ ...venue, app }, id, "16.20", true);
        await holdTenPercent(venue, complaint, id);
        return id;
      };
      const [closed, pressed] = [await order(), await order()];

      expect((await closeAt(venue, closed, at, dayStartedAt)).kind).toBe("issued");
      expect(collectedAt(venue, closed)).not.toBeNull();
      const answer = await send(
        venue.appAt(clockAt(at)),
        venue.cookie,
        "POST",
        `/api/working-orders/${pressed}/payments`,
        closeRequest(),
      );

      expect(answer.status, JSON.stringify(answer.json)).toBe(200);
      for (const id of [closed, pressed])
        expect(filedOf(venue, id)).toMatchObject([
          { total: 0, tendered: 0, operationDate, issueDate },
        ]);
    },
  );

  it("is not moved by a later payment given back in full, by the day close or by paying 0.00", async () => {
    const venue = await provisionBillVenue(suite.db);
    const { zoneId } = await withTransaction(venue.db, (tx) =>
      offerProducts(tx, { zone: "counter", paidWhen: "ticket_then_pay" }),
    );
    const order = async () => {
      const id = await sentCounterOrder(venue, zoneId, ["Tarta"], { opened: MON_2200 });
      const later = await storeCash(venue, id, "5.00", "2026-03-18T11:00:00.000Z");
      await refundCashAsManager(venue, id, later, "5.00");
      await storeCash(venue, id, "18.00", MON_2230);
      expect(await statusOf(venue, id)).toBe("placed");
      return id;
    };
    const [closed, pressed] = [await order(), await order()];

    expect((await closeAt(venue, closed, THU_1200, THU_0500)).kind).toBe("issued");
    const answer = await send(
      venue.appAt(clockAt(THU_1200)),
      venue.cookie,
      "POST",
      `/api/working-orders/${pressed}/payments`,
      closeRequest(),
    );

    expect(answer.status, JSON.stringify(answer.json)).toBe(200);
    for (const id of [closed, pressed])
      expect(filedOf(venue, id)).toMatchObject([
        { total: 1800, operationDate: "2026-03-16", issueDate: "2026-03-19" },
      ]);
  });
});

describe("a sent Counter order at 0.00 that took a payment", () => {
  /** A free Tarta and Croquettes at 10.00, sent on Monday, on a venue whose clock stands at 22:30. */
  async function tartaGivenAway(): Promise<{ venue: BillVenue; id: string }> {
    const provisioned = await provisionBillVenue(suite.db);
    const clock = clockAt(MON_2230);
    const venue = { ...provisioned, clock, app: provisioned.appAt(clock) };
    const { zoneId } = await withTransaction(venue.db, (tx) =>
      offerProducts(tx, { zone: "counter", paidWhen: "ticket_then_pay" }),
    );
    const id = await sentCounterOrder(venue, zoneId, ["Tarta", "Croquettes"], {
      opened: MON_2200,
      givenAway: [1],
    });
    return { venue, id };
  }

  async function cancelCroquettes(venue: BillVenue, id: string): Promise<void> {
    const cancelled = await cancelItemHttp(venue.db, venue.app, venue.cookie, id, 2);
    expect(cancelled.status, JSON.stringify(cancelled.json)).toBe(200);
  }

  /** {@link tartaGivenAway}, 5.00 paid with `tip`, the Croquettes cancelled, then the 5.00 and
   * `tipBack` given back. */
  async function paidThenGivenBack(method: "cash" | "card", tip: string, tipBack: string) {
    const { venue, id } = await tartaGivenAway();
    // The fake card reader dates its payment by the system clock.
    vi.setSystemTime(MON_2230);
    const payment = await takeContribution(venue, id, "5.00", { method, tip }).finally(() =>
      vi.useRealTimers(),
    );
    await cancelCroquettes(venue, id);
    const refunded = await refundAsManager(venue, id, payment, "5.00", { tip: tipBack });
    expect(refunded.status, JSON.stringify(refunded.json)).toBe(200);
    expect(refunded.json).toMatchObject({ refund: { state: "completed" } });
    return { venue, id };
  }

  async function expectLeftOpen(venue: BillVenue, id: string): Promise<void> {
    expect(await statusOf(venue, id)).toBe("placed");
    expect(await closeAt(venue, id, THU_1200, THU_0500)).toEqual({ kind: "not_due" });
    expect(filedOf(venue, id)).toEqual([]);
    expect(await statusOf(venue, id)).toBe("placed");
  }

  it.each([
    ["in cash", "cash", "0.00"],
    ["by card with its tip", "card", "2.00"],
  ] as const)("is left open when it was all given back, paid %s", async (_, method, tip) => {
    const { venue, id } = await paidThenGivenBack(method, tip, tip);

    await expectLeftOpen(venue, id);
  });

  it("is dated by the end of its business day when paying 0.00 closes it, its money all given back", async () => {
    const { venue, id } = await paidThenGivenBack("cash", "0.00", "0.00");

    const answer = await send(
      venue.appAt(clockAt(THU_1200)),
      venue.cookie,
      "POST",
      `/api/working-orders/${id}/payments`,
      closeRequest(),
    );

    expect(answer.status, JSON.stringify(answer.json)).toBe(200);
    expect(filedOf(venue, id)).toMatchObject([
      { total: 0, tendered: 0, operationDate: "2026-03-17", issueDate: "2026-03-19" },
    ]);
  });

  it("is left open when its only advance was given back in full", async () => {
    const { venue, id } = await tartaGivenAway();
    await takeCashContribution(venue, id, "5.00", true);
    const [advance] = venue.db.all<{ saleId: string }>(
      sql`select advance_sale_id as "saleId" from bill_advances where working_order_id = ${id}`,
    );
    const { saleId } = advance!;
    const override = { personId: venue.adminId, pin: "1234" };
    const [reason] = await withTransaction(venue.db, (tx) => listAdjustmentReasons(tx));
    const correctionId = await openedCorrection(
      venue,
      saleId,
      {
        submissionId: randomUUID(),
        gross: "5.00",
        reasonId: reason!.id,
        note: "Given back",
        expectedSplit: await previewedSplit(venue, saleId, { gross: "5.00" }),
        override,
      },
      venue.cookie,
    );
    const givenBack = await send(
      venue.app,
      venue.cookie,
      "POST",
      `/api/invoice-corrections/${correctionId}/cash`,
      { submissionId: randomUUID(), amount: "5.00", override },
    );
    expect(givenBack.status, JSON.stringify(givenBack.json)).toBe(200);
    await cancelCroquettes(venue, id);

    await expectLeftOpen(venue, id);
  });

  it("is issued at 0.00 when only its tip was kept", async () => {
    const { venue, id } = await paidThenGivenBack("card", "2.00", "0.00");
    const waiting = async () =>
      (await listCounterWaiting({ db: venue.db })).map((order) => order.id);
    expect(await statusOf(venue, id)).toBe("placed");
    expect(await waiting()).toContain(id);

    expect((await closeAt(venue, id, THU_1200, THU_0500)).kind).toBe("issued");

    expect(filedOf(venue, id)).toMatchObject([
      { total: 0, tendered: 0, operationDate: "2026-03-16", issueDate: "2026-03-19" },
    ]);
    expect(await statusOf(venue, id)).toBe("settled");
    expect(collectedAt(venue, id)).not.toBeNull();
    expect(await waiting()).not.toContain(id);
  });
});
