import { TORTE } from "./testing/venue-dessert.js";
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
  seatedHeldWith,
  seatedWith,
  send,
  statusOf,
  takeCashContribution,
  takeContribution,
  type BillVenue,
} from "./testing/bill-venue.js";
import { addDish, seatedWithOneHeld } from "./testing/added-dish.js";
import { REASONS } from "./testing/adjustment-venue.js";
import { holdTenPercent } from "./testing/bill-discounts.js";
import { cancelItemHttp, seedGivenAwayLine } from "./testing/cancel-line.js";
import { saveCounterAddition } from "./testing/counter-addition.js";
import { clockAtIso as clockAt, filedFor } from "./testing/later-sale-date-fixture.js";
import { openedCorrection, previewedSplit } from "./testing/invoice-correction.js";
import { offerProducts } from "./testing/zone-offers.js";
import {
  closeRequest,
  closeRevision,
  collectedAt,
  filedOf,
  heldCounterOrder,
  openedAt,
  sentCounterOrder,
  storeCash,
} from "./testing/exactly-paid-fixture.js";
import { testTradingAdmission } from "./testing/trading-admission.js";
import { listCounterWaiting } from "./working-order-counter.js";
import { markServedAtTable, serveSent } from "./testing/serve-line.js";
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

function closeAt(venue: BillVenue, billId: string, at: string, dayStartedAt: string) {
  serveSent(venue, billId);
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

/** Adds Croquettes to a sent Counter order, saved and not sent. */
function saveCroquettes(venue: BillVenue, id: string) {
  return withTransaction(venue.db, (tx) =>
    saveCounterAddition(tx, venue, venue.operatorId, id, venue.offerFor("Croquettes")),
  );
}

/** Adds Croquettes to a table's bill, on hold, as if on the day it was opened: the till refuses a
 * dish on an earlier day's bill. */
async function holdCroquettes(venue: BillVenue, tabId: string) {
  const { partyId, opened } = venue.db.get<{ partyId: string; opened: string }>(
    sql`select party_id as partyId, trusted_opened_at as opened from working_orders
      where id = ${tabId}`,
  )!;
  openedAt(venue, tabId, new Date().toISOString());
  await addDish(venue, { partyId, tabId }, venue.offerFor("Croquettes"));
  openedAt(venue, tabId, opened);
}

/** Opens a correction giving back all 5.00 of the bill's only advance; the correction's id. */
async function openAdvanceCorrection(venue: BillVenue, id: string): Promise<string> {
  const [advance] = venue.db.all<{ saleId: string }>(
    sql`select advance_sale_id as "saleId" from bill_advances where working_order_id = ${id}`,
  );
  const { saleId } = advance!;
  const [reason] = await withTransaction(venue.db, (tx) => listAdjustmentReasons(tx));
  return openedCorrection(
    venue,
    saleId,
    {
      submissionId: randomUUID(),
      gross: "5.00",
      reasonId: reason!.id,
      note: "Given back",
      expectedSplit: await previewedSplit(venue, saleId, { gross: "5.00" }),
      override: { personId: venue.adminId, pin: "1234" },
    },
    venue.cookie,
  );
}

async function giveAdvanceBack(venue: BillVenue, correctionId: string): Promise<void> {
  const givenBack = await send(
    venue.app,
    venue.cookie,
    "POST",
    `/api/invoice-corrections/${correctionId}/cash`,
    {
      submissionId: randomUUID(),
      amount: "5.00",
      override: { personId: venue.adminId, pin: "1234" },
    },
  );
  expect(givenBack.status, JSON.stringify(givenBack.json)).toBe(200);
}

/** Gives all 5.00 of the bill's only advance back to its card, for its open correction. */
async function giveCardAdvanceBack(
  venue: BillVenue,
  id: string,
  correctionId: string,
): Promise<void> {
  const [advance] = venue.db.all<{ saleId: string; tenderId: string }>(sql`
    select a.advance_sale_id as "saleId", t.id as "tenderId"
    from bill_advances a join tenders t on t.sale_id = a.advance_sale_id
    where a.working_order_id = ${id}`);
  const refunded = await send(
    venue.app,
    venue.cookie,
    "POST",
    `/api/transactions/${advance!.saleId}/refunds`,
    {
      submissionId: randomUUID(),
      tenderId: advance!.tenderId,
      appliedAmount: "5.00",
      tipAmount: "0.00",
      reason: "Sent back",
      invoiceCorrectionId: correctionId,
      override: { personId: venue.adminId, pin: "1234" },
    },
  );
  expect(refunded.status, JSON.stringify(refunded.json)).toBe(200);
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
    ["on time", TUE_0501, TUE_0500, "18.00", "2026-03-16", "2026-03-17"],
    ["days late", THU_1200, THU_0500, "18.00", "2026-03-16", "2026-03-19"],
    ["days late at 0.00, by its day's end", THU_1200, THU_0500, null, "2026-03-17", "2026-03-19"],
  ])(
    "is the day a Counter order's latest payment was accepted, closed %s",
    async (_, at, dayStartedAt, paid, operationDate, issueDate) => {
      const venue = await provisionBillVenue(suite.db);
      const { zoneId } = await withTransaction(venue.db, (tx) =>
        offerProducts(tx, { zone: "counter", paidWhen: "ticket_then_pay" }),
      );
      const id = await sentCounterOrder(venue, zoneId, [TORTE], {
        opened: MON_2200,
        givenAway: paid === null ? [1] : [],
      });
      if (paid === null) markServedAtTable(venue, id);
      else await storeCash(venue, id, paid, MON_2230);

      expect((await closeAt(venue, id, at, dayStartedAt)).kind).toBe("issued");

      const total = paid === null ? 0 : 1800;
      expect(filedOf(venue, id)).toMatchObject([
        { total, tendered: total, operationDate, issueDate },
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
      const id = await sentCounterOrder(venue, zoneId, [TORTE], { opened });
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
    const id = await sentCounterOrder(venue, zoneId, [TORTE], {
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
    const id = await sentCounterOrder(venue, zoneId, [TORTE], { opened: MON_2200 });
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
    ["free, days late", null, THU_1200, THU_0500, "2026-03-17", "2026-03-19"],
    ["covered by an advance, days late", "16.20", THU_1200, THU_0500, "2026-03-17", "2026-03-19"],
    ["free, just after its day", null, TUE_0501, TUE_0500, null, "2026-03-17"],
    ["covered by an advance, just after its day", "16.20", TUE_0501, TUE_0500, null, "2026-03-17"],
  ])(
    "is the same from the day close and from paying 0.00 for a Counter order %s",
    async (_, advance, at, dayStartedAt, operationDate, issueDate) => {
      const venue = await provisionBillVenue(suite.db);
      const { zoneId } = await withTransaction(venue.db, (tx) =>
        offerProducts(tx, { zone: "counter", paidWhen: "ticket_then_pay" }),
      );
      const complaint = await withTransaction(
        venue.db,
        async (tx) => (await createAdjustmentReason(tx, REASONS.complaint)).id,
      );
      const order = async () => {
        const id = await sentCounterOrder(venue, zoneId, [TORTE], {
          opened: MON_2200,
          givenAway: advance === null ? [1] : [],
        });
        if (advance === null) markServedAtTable(venue, id);
        else {
          const app = venue.appAt(clockAt(MON_2230));
          await takeCashContribution({ ...venue, app }, id, advance, true);
          await holdTenPercent(venue, complaint, id);
        }
        return id;
      };
      const [closed, pressed] = [await order(), await order()];

      expect((await closeAt(venue, closed, at, dayStartedAt)).kind).toBe("issued");
      expect(collectedAt(venue, closed)).not.toBeNull();
      expect(
        venue.db.get(sql`select settled_at as at from working_orders where id = ${closed}`),
      ).toEqual({ at: new Date(Date.parse(TUE_0500) - 1).toISOString() });
      const answer = await send(
        venue.appAt(clockAt(at)),
        venue.cookie,
        "POST",
        `/api/working-orders/${pressed}/payments`,
        closeRequest(closeRevision(venue, pressed)),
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
      const id = await sentCounterOrder(venue, zoneId, [TORTE], { opened: MON_2200 });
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
      closeRequest(closeRevision(venue, pressed)),
    );

    expect(answer.status, JSON.stringify(answer.json)).toBe(200);
    for (const id of [closed, pressed])
      expect(filedOf(venue, id)).toMatchObject([
        { total: 1800, operationDate: "2026-03-16", issueDate: "2026-03-19" },
      ]);
  });

  describe.each([
    ["days late", THU_1200, THU_0500, "2026-03-19"],
    ["just after its day", TUE_0501, TUE_0500, "2026-03-17"],
  ])("with a dish never sent, %s", (_, at, dayStartedAt, issueDate) => {
    it.each([
      ["a paid table", "table", "cash", "2026-03-17"],
      ["a paid Counter order", "counter", "cash", "2026-03-16"],
      ["a table covered by an advance", "table", "advance", "2026-03-17"],
      ["a Counter order covered by an advance", "counter", "advance", "2026-03-17"],
    ])(
      "is the one %s carries with every dish sent, from the day close and from paying 0.00",
      async (_kind, place, money, mealDay) => {
        const venue = await provisionBillVenue(suite.db);
        const { zoneId } = await withTransaction(venue.db, (tx) =>
          offerProducts(tx, { zone: "counter", paidWhen: "ticket_then_pay" }),
        );
        const complaint = await withTransaction(
          venue.db,
          async (tx) => (await createAdjustmentReason(tx, REASONS.complaint)).id,
        );
        const allHeld = async () => {
          if (place === "counter") return heldCounterOrder(venue, zoneId, [TORTE], MON_2200);
          return (await seatedHeldWith(venue, TORTE)).tabId;
        };
        const allSent = async () => {
          if (place === "counter")
            return sentCounterOrder(venue, zoneId, [TORTE], { opened: MON_2200 });
          return (await seatedWith(venue, TORTE)).tabId;
        };
        /** `oneHeld` adds Croquettes nobody sends, which the day close takes off. */
        const paidBill = async (open: () => Promise<string>, oneHeld = false) => {
          const id = await open();
          if (place === "table") openedAt(venue, id, MON_2200);
          if (money === "cash") await storeCash(venue, id, "18.00", MON_2230);
          else {
            const app = venue.appAt(clockAt(MON_2230));
            // The payment's row is written by the machine's clock, not the till's pinned one.
            vi.useFakeTimers({ toFake: ["Date"], now: new Date(MON_2230) });
            try {
              await takeCashContribution({ ...venue, app }, id, "16.20", true);
            } finally {
              vi.useRealTimers();
            }
            await holdTenPercent(venue, complaint, id);
          }
          if (oneHeld && place === "counter") await saveCroquettes(venue, id);
          else if (oneHeld) await holdCroquettes(venue, id);
          return id;
        };
        const total = money === "cash" ? 1800 : 0;
        const operationDate = mealDay === issueDate ? null : mealDay;

        for (const sent of [true, false]) {
          const closed = await paidBill(allSent, !sent);
          expect((await closeAt(venue, closed, at, dayStartedAt)).kind).toBe("issued");
          const pressed = await paidBill(sent ? allSent : allHeld);
          const answer = await send(
            venue.appAt(clockAt(at)),
            venue.cookie,
            "POST",
            `/api/working-orders/${pressed}/payments`,
            closeRequest(closeRevision(venue, pressed)),
          );
          expect(answer.status, JSON.stringify(answer.json)).toBe(200);
          for (const [way, id] of Object.entries({ closed, pressed }))
            expect(filedOf(venue, id), `${way}, dish sent: ${sent}`).toMatchObject([
              { total, tendered: total, operationDate, issueDate },
            ]);
        }
      },
    );
  });

  it("is a table's day end when it was paid after that day, with or without a dish never sent", async () => {
    const venue = await provisionBillVenue(suite.db);
    for (const seat of [
      () => seatedWith(venue, TORTE),
      () => seatedWithOneHeld(venue, [TORTE], "Croquettes"),
    ]) {
      const { tabId } = await seat();
      openedAt(venue, tabId, MON_2200);
      await storeCash(venue, tabId, "18.00", "2026-03-18T11:00:00.000Z");

      expect((await closeAt(venue, tabId, THU_1200, THU_0500)).kind).toBe("issued");

      expect(filedOf(venue, tabId)).toMatchObject([
        { total: 1800, tendered: 1800, operationDate: "2026-03-17", issueDate: "2026-03-19" },
      ]);
    }
  });
});

describe("a sent Counter order at 0.00 that took a payment", () => {
  /** A free Torte and Croquettes at 10.00, sent on Monday, on a venue whose clock stands at 22:30. */
  async function torteGivenAway(): Promise<{ venue: BillVenue; id: string }> {
    const provisioned = await provisionBillVenue(suite.db);
    const clock = clockAt(MON_2230);
    const venue = { ...provisioned, clock, app: provisioned.appAt(clock) };
    const { zoneId } = await withTransaction(venue.db, (tx) =>
      offerProducts(tx, { zone: "counter", paidWhen: "ticket_then_pay" }),
    );
    const id = await sentCounterOrder(venue, zoneId, [TORTE, "Croquettes"], {
      opened: MON_2200,
      givenAway: [1],
    });
    return { venue, id };
  }

  async function cancelCroquettes(venue: BillVenue, id: string): Promise<void> {
    const cancelled = await cancelItemHttp(venue.db, venue.app, venue.cookie, id, 2);
    expect(cancelled.status, JSON.stringify(cancelled.json)).toBe(200);
  }

  /** {@link torteGivenAway}, 5.00 paid with `tip`, the Croquettes cancelled, then the 5.00 and
   * `tipBack` given back. */
  async function paidThenGivenBack(method: "cash" | "card", tip: string, tipBack: string) {
    const { venue, id } = await torteGivenAway();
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

  async function expectCancelled(venue: BillVenue, id: string): Promise<void> {
    expect(await statusOf(venue, id)).toBe("placed");
    expect(await closeAt(venue, id, THU_1200, THU_0500)).toEqual({ kind: "empty_ended" });
    expect(await closeAt(venue, id, THU_1200, THU_0500)).toEqual({ kind: "not_due" });
    expect(filedOf(venue, id)).toEqual([]);
    expect(await statusOf(venue, id)).toBe("abandoned");
  }

  it.each([
    ["in cash", "cash", "0.00"],
    ["by card with its tip", "card", "2.00"],
  ] as const)("is cancelled when it was all given back, paid %s", async (_, method, tip) => {
    const { venue, id } = await paidThenGivenBack(method, tip, tip);

    await expectCancelled(venue, id);
  });

  it("is dated by the end of its business day when paying 0.00 closes it, its money all given back", async () => {
    const { venue, id } = await paidThenGivenBack("cash", "0.00", "0.00");

    const answer = await send(
      venue.appAt(clockAt(THU_1200)),
      venue.cookie,
      "POST",
      `/api/working-orders/${id}/payments`,
      closeRequest(closeRevision(venue, id)),
    );

    expect(answer.status, JSON.stringify(answer.json)).toBe(200);
    expect(filedOf(venue, id)).toMatchObject([
      { total: 0, tendered: 0, operationDate: "2026-03-17", issueDate: "2026-03-19" },
    ]);
  });

  it.each([
    ["", "cash", "0.00"],
    [", its card tip kept", "card", "2.00"],
  ] as const)(
    "is cancelled when its only advance was given back in full%s",
    async (_, method, tip) => {
      const { venue, id } = await torteGivenAway();
      await takeContribution(venue, id, "5.00", { method, tip, ownReceipt: true });
      const correctionId = await openAdvanceCorrection(venue, id);
      if (method === "cash") await giveAdvanceBack(venue, correctionId);
      else await giveCardAdvanceBack(venue, id, correctionId);
      await cancelCroquettes(venue, id);

      await expectCancelled(venue, id);
      expect(
        venue.db.all(sql`select sum(tip) as tip from bill_payments where working_order_id = ${id}`),
      ).toEqual([{ tip: Number(tip) * 100 }]);
    },
  );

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

describe("a bill with a dish never sent", () => {
  async function venueAtMonday(): Promise<{ venue: BillVenue; zoneId: string }> {
    const provisioned = await provisionBillVenue(suite.db);
    const clock = clockAt(MON_2230);
    const venue = { ...provisioned, clock, app: provisioned.appAt(clock) };
    const { zoneId } = await withTransaction(venue.db, (tx) =>
      offerProducts(tx, { zone: "counter", paidWhen: "ticket_then_pay" }),
    );
    return { venue, zoneId };
  }

  /** A table with a Torte on hold whose advance of 5.00 is being given back. */
  async function advanceBeingGivenBack() {
    const { venue } = await venueAtMonday();
    const { tabId } = await seatedHeldWith(venue, TORTE);
    openedAt(venue, tabId, MON_2200);
    await takeCashContribution(venue, tabId, "5.00", true);
    return { venue, tabId, correctionId: await openAdvanceCorrection(venue, tabId) };
  }

  it("ends a table at 0.00 whose only advance was given back in full, filing nothing", async () => {
    const { venue, tabId, correctionId } = await advanceBeingGivenBack();
    await giveAdvanceBack(venue, correctionId);
    await seedGivenAwayLine(venue, tabId, 1);

    expect(await closeAt(venue, tabId, THU_1200, THU_0500)).toEqual({ kind: "empty_ended" });

    expect(filedOf(venue, tabId)).toEqual([]);
    expect(await statusOf(venue, tabId)).toBe("abandoned");
  });

  it("leaves a table open that owes, while its advance is being given back", async () => {
    const { venue, tabId } = await advanceBeingGivenBack();

    await expect(closeAt(venue, tabId, THU_1200, THU_0500)).rejects.toMatchObject({
      code: "advance.correction_open",
    });

    expect(filedOf(venue, tabId)).toEqual([]);
    expect(await statusOf(venue, tabId)).toBe("open");
  });

  it("settles a paid Counter order when its last payment was taken", async () => {
    const { venue, zoneId } = await venueAtMonday();
    const id = await sentCounterOrder(venue, zoneId, [TORTE], { opened: MON_2200 });
    await saveCroquettes(venue, id);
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

  it("dates a Counter order at 0.00 by the end of its business day when paying 0.00 closes it later", async () => {
    const provisioned = await provisionBillVenue(suite.db);
    const clock = clockAt(THU_1200);
    const venue = { ...provisioned, clock, app: provisioned.appAt(clock) };
    const { zoneId } = await withTransaction(venue.db, (tx) =>
      offerProducts(tx, { zone: "counter", paidWhen: "ticket_then_pay" }),
    );
    const id = await heldCounterOrder(venue, zoneId, [TORTE], MON_2200);
    await seedGivenAwayLine(venue, id, 1);
    await refundCashAsManager(venue, id, await storeCash(venue, id, "5.00", MON_2230), "5.00");
    const path = `/api/working-orders/${id}/payments`;

    const answer = await send(
      venue.app,
      venue.cookie,
      "POST",
      path,
      closeRequest(closeRevision(venue, id)),
    );

    expect(answer.status, JSON.stringify(answer.json)).toBe(200);
    expect(filedOf(venue, id)).toMatchObject([
      { total: 0, tendered: 0, operationDate: "2026-03-17", issueDate: "2026-03-19" },
    ]);
  });

  it("hands over a sent Counter order that an advance covers", async () => {
    const { venue, zoneId } = await venueAtMonday();
    const id = await sentCounterOrder(venue, zoneId, [TORTE, "Croquettes"], { opened: MON_2200 });
    await takeCashContribution(venue, id, "20.00", true);
    await saveCroquettes(venue, id);
    const cancelled = await cancelItemHttp(venue.db, venue.app, venue.cookie, id, 1);
    expect(cancelled.status, JSON.stringify(cancelled.json)).toBe(200);
    expect(await statusOf(venue, id)).toBe("placed");

    expect((await closeAt(venue, id, THU_1200, THU_0500)).kind).toBe("issued");

    expect(filedOf(venue, id)).toMatchObject([{ total: 0, tendered: 0 }]);
    expect(await statusOf(venue, id)).toBe("settled");
    expect(collectedAt(venue, id)).not.toBeNull();
  });
});
