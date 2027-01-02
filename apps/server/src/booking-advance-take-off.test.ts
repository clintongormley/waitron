import { bookingRoom } from "./booking-room.js";
import { bookingSlot, seedBooking } from "@waitron/bookings/testing/booking-slot.js";
import { readOrderRevision } from "./working-order-context.js";
import { readBillEditState } from "./bill-editing.js";
import { saveDraftForTest } from "./testing/draft-command-fixture.js";
import { createTable } from "./testing/live-table.js";
import { insertTabRound, priceTabRound } from "./working-order-open.js";
import { cancelItemHttp, cancelReasonId } from "./testing/cancel-line.js";
import { randomUUID } from "node:crypto";
import { eq, sql } from "drizzle-orm";
import { afterAll, afterEach, beforeAll, describe, expect, it, onTestFinished, vi } from "vitest";
import {
  billPayments,
  departments,
  devices,
  diningTables,
  drawerEntries,
  drawerOpens,
  deviceProfiles,
  invoiceDeliveries,
  partyTables,
  printJobs,
  readVenueClock,
  saleLines,
  sales,
  withTransaction,
  workingOrderLines,
  workingOrders,
  tenders,
} from "@waitron/db";
import { bookings } from "@waitron/bookings";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import {
  filedInvoiceXml,
  filedInvoicesOf,
} from "@waitron/fiscal-verifactu/test/invoice-records.js";
import { manifestSets, migrationOptionsFor } from "@waitron/migrations";
import { computeDailyClose } from "@waitron/reporting";
import { AppError, businessDayAt, saleId as brandSaleId } from "@waitron/shared";
import { getBillBalance } from "./bill-balance.js";
import { linkBookingAdvance } from "./bill-advances.js";
import { carryReceivedPayments } from "./split-after-print-money.js";
import { heldBillPayments, readPaymentRows, readPaymentsByBill } from "./bill-payment-rows.js";
import { latestAcceptance } from "./sale-day.js";
import { ALL_MODULES, VENUE_SERVICE, enabledFloorAnnotators } from "./modules.js";
import { closedBillMoney } from "./closed-bill-money.js";
import { readReceiptPayments } from "./receipt-payments.js";
import {
  advanceBills,
  entries as printEntries,
  ownFigures,
  printed,
  type AdvanceVenue,
} from "./testing/advance-bills.js";
import {
  startTwoShares,
  withTablePayFirst,
  inTx,
  send,
  type BillVenue,
} from "./testing/bill-venue.js";
import { guestBillBalance } from "./guest-table.js";
import { expectClosedByButton, pressClose } from "./testing/exactly-paid-fixture.js";
import { addTabRound } from "./testing/order-writer-fixture.js";
import { settledBillSteps } from "./testing/settled-bill-fixture.js";
import { reopenInPlace, revisionOf } from "./testing/split-after-print-fixture.js";
import {
  applyBookingPayment,
  bookedParty as bookedPartyAt,
  issueBookingPayment,
  provisionBookingVenue,
  venueToday,
  type GroupDinner,
} from "./testing/booked-party.js";
import { readTransactionReceipt } from "./transaction-receipt.js";
import { readFindBill } from "./find-bill-bills.js";
import { readTableWarnings } from "./table-warnings.js";
import { readRefundDrawers } from "./drawer-close-reminders.js";
import "./errors.js";

// Worked examples E2, E3 and E5: Acme SL's €1,000.00 booking payment for 40 guests, taken off the
// party's bill at the till. The booking is dated the venue's day, so Pay's seat lists it.
let at: AdvanceVenue;
let venue: BillVenue;

useVenueDb({
  resetPerTest: false,
  migrations: migrationOptionsFor(manifestSets(), null),
  timeoutMs: 60_000,
  setup: async (db) => {
    at = await provisionBookingVenue(db);
    venue = at.venue;
  },
});

afterEach(() => {
  vi.restoreAllMocks();
});

const {
  backOutFiled,
  correctivesAgainst,
  caption,
  readTicket,
  giveBack,
  integrityIssues,
  keptAndDeclared,
  numberOf,
  previewGiveBack,
  tenderOf,
  viewOf,
} = advanceBills(() => at);
const steps = settledBillSteps(() => venue);

let paidBy: "cash" | "outside_waitron" = "outside_waitron";
async function bookedParty(dinner: GroupDinner, quantity = "40") {
  const [drawer] = await inTx(venue, readRefundDrawers);
  const place = paidBy === "cash" ? drawer!.id : paidBy;
  return bookedPartyAt(at, dinner, { quantity, place });
}

function takeOff(billId: string, advanceSaleId: string, cookie: string = venue.cookie) {
  const path = `/api/working-orders/${billId}/booking-payments`;
  return send(venue.app, cookie, "POST", path, { advanceSaleId });
}

function pay(billId: string, method: "cash" | "card", amount: string) {
  return send(venue.app, venue.cookie, "POST", `/api/working-orders/${billId}/payments`, {
    submissionId: randomUUID(),
    kind: "contribution",
    amount,
    method,
    ...(method === "cash" ? { tendered: amount } : { entry: "manual" }),
    applied: amount,
    tip: "0.00",
  });
}

function written() {
  return venue.db.get<Record<string, number>>(sql`select
    (select count(*) from bill_payments) as payments,
    (select count(*) from bill_advances) as advances,
    (select count(*) from refunds) as refunds,
    (select count(*) from sales) as sales,
    (select count(*) from verifactu_records) as records`);
}

async function restOf(billId: string) {
  const [sale] = await inTx(venue, (tx) =>
    tx.select().from(sales).where(eq(sales.workingOrderId, billId)),
  );
  return sale;
}

function filedRecord(saleId: string) {
  const records = filedInvoicesOf(venue.db, saleId, new Date());
  expect(records).toHaveLength(1);
  expect(records[0]!.errors).toEqual([]);
  return records[0]!;
}

async function statusOf(billId: string) {
  const [row] = await inTx(venue, (tx) =>
    tx
      .select({ status: workingOrders.status })
      .from(workingOrders)
      .where(eq(workingOrders.id, billId)),
  );
  return row!.status;
}

describe("Take off a booking's payment", () => {
  it("E2: the bill owes the rest, and a €400 card payment issues it taking off F/3", async () => {
    const { billId, advanceSaleId } = await bookedParty("Set dinner");

    const receipt = () =>
      inTx(venue, (tx) => readTransactionReceipt(venue.backend, tx, venue.cfg, advanceSaleId));
    expect(await receipt()).toMatchObject({ orderLabel: null, orderNumber: 0 });
    const deposits = async () =>
      (
        await send(
          venue.app,
          venue.cookie,
          "GET",
          "/api/transactions?type=payments&preset=any&q=1000.00",
        )
      ).json;
    const before = await deposits();
    expect(before).toMatchObject({
      total: 1,
      rows: [
        {
          payment: {
            saleId: advanceSaleId,
            amount: "1000.00",
            method: "outside_waitron",
            staffId: venue.adminId,
          },
        },
      ],
    });
    const taken = await takeOff(billId, advanceSaleId);
    const [bill] = await inTx(venue, (tx) =>
      tx
        .select({ place: diningTables.label, orderNumber: workingOrders.orderNumber })
        .from(workingOrders)
        .innerJoin(partyTables, eq(partyTables.partyId, workingOrders.partyId))
        .innerJoin(diningTables, eq(diningTables.id, partyTables.tableId))
        .where(eq(workingOrders.id, billId)),
    );
    const [row] = (before as { rows: { payment: object }[] }).rows;
    // Now on the bill, it is named by the bill's table and opens the bill; nothing else of it changes.
    const onBill = {
      workingOrderId: billId,
      total: "1400.00",
      bill: expect.objectContaining({
        workingOrderId: billId,
        total: "1400.00",
        paid: "1000.00",
        stillOwed: "400.00",
        state: "part-paid",
      }),
    };
    expect(await deposits()).toEqual({
      ...before,
      rows: [{ ...row, payment: { ...row!.payment, ...bill, ...onBill } }],
    });

    expect(taken.status, JSON.stringify(taken.json)).toBe(200);
    expect(taken.json).toMatchObject({ status: "open", total: "1400.00", outstanding: "400.00" });
    expect(await receipt()).toMatchObject({ orderLabel: null, orderNumber: 0 });
    const paid = await pay(billId, "card", "400.00");
    expect(paid.status, JSON.stringify(paid.json)).toBe(200);
    const rest = await restOf(billId);
    expect(rest).toBeDefined();
    const lines = await inTx(venue, (tx) =>
      tx
        .select({
          advanceRole: saleLines.advanceRole,
          deductsSaleId: saleLines.deductsSaleId,
          lineGross: saleLines.lineGross,
        })
        .from(saleLines)
        .where(eq(saleLines.saleId, rest!.id))
        .orderBy(saleLines.lineNo),
    );
    expect(lines).toEqual([
      { advanceRole: null, deductsSaleId: null, lineGross: 140000 },
      { advanceRole: "deduction", deductsSaleId: advanceSaleId, lineGross: -100000 },
    ]);
    const record = filedRecord(rest!.id);
    expect(record).toMatchObject({ total: "400.00", vatTotal: "36.36" });
    expect(record.breakdown).toEqual([["10.00", "363.64", "36.36"]]);
    expect(await statusOf(billId)).toBe("settled");
  });

  it("closes a €100 booking with €80 of dishes and a €20 minimum spend sent nowhere", async () => {
    const { billId, advanceSaleId } = await bookedPartyAt(
      { venue, offerFor: venue.offerFor },
      "Group menu",
      { amount: "100.00", dishes: ["Octopus", "Octopus", "Octopus", "Octopus"] },
    );
    const invoice = filedInvoiceXml(venue.db, advanceSaleId);
    expect(invoice).toBeTruthy();
    expect((await takeOff(billId, advanceSaleId)).status).toBe(200);
    const sent = await sendMinimumSpend(billId);
    await expectClosedByButton(venue, venue.cookie, billId, sent);
    const receipt = (await restOf(billId))!;
    expect(filedRecord(receipt.id).total).toBe("0.00");
    const lines = venue.db.select().from(saleLines).where(eq(saleLines.saleId, receipt.id)).all();
    expect(lines).toContainEqual(
      expect.objectContaining({ name: "Minimum spend as agreed", lineGross: 2000 }),
    );
    expect(lines.filter((line) => line.advanceRole === "deduction")).toMatchObject([
      { deductsSaleId: advanceSaleId, lineGross: -10000 },
    ]);
    expect(filedInvoiceXml(venue.db, advanceSaleId)).toEqual(invoice);
  });

  it("keeps the €100 advance intact when staff reopen, discount and send a €20 minimum spend", async () => {
    const { billId, advanceSaleId } = await bookedPartyAt(
      { venue, offerFor: venue.offerFor },
      "Group menu",
      { amount: "100.00", dishes: ["Octopus", "Octopus", "Octopus", "Octopus", "Octopus"] },
    );
    const invoice = filedInvoiceXml(venue.db, advanceSaleId);
    expect(invoice).toBeTruthy();
    await expectClosedByButton(venue, venue.cookie, billId, await takeOff(billId, advanceSaleId));
    const original = (await restOf(billId))!;
    expect((await reopenInPlace(venue, billId)).status).toBe(200);
    const discounted = await steps.discountDish(billId, "Octopus", "20.00");
    expect(discounted.status, JSON.stringify(discounted.json)).toBe(200);
    await sendMinimumSpend(billId);
    const closed = await pressClose(venue, venue.cookie, billId);
    expect(closed.status, JSON.stringify(closed.json)).toBe(200);
    expect(await statusOf(billId)).toBe("settled");
    expect(filedInvoiceXml(venue.db, advanceSaleId)).toEqual(invoice);
    const [correction] = await correctivesAgainst(original.id);
    const lines = printed(await readTicket(correction!.id));
    expect(lines).toContain("Minimum spend as agreed 20,00");
    const deduction = await caption(advanceSaleId);
    const first = printed(await readTicket(original.id));
    expect(first.filter((line) => line.includes(deduction))).toEqual([`${deduction} -100,00`]);
    expect(lines.join(" ")).not.toContain(deduction);
    expect(await backOutFiled(original.id, [advanceSaleId])).toEqual({
      table: [{ kind: "R5 I", total: "0.00", names: [await numberOf(original.id)] }],
      advances: [[]],
    });
    expect(keptAndDeclared(billId)).toEqual({ kept: 10000, declared: 10000 });
  });

  async function sendMinimumSpend(billId: string) {
    const balance = () => getBillBalance(venue, billId, { now: new Date() });
    expect(await balance()).toMatchObject({ total: "80.00", overpaid: "20.00" });
    const partyId = venue.db.select().from(workingOrders).where(eq(workingOrders.id, billId)).get()!
      .partyId!;
    const tickets = () =>
      venue.db.all(
        sql`select t.id from ticket_items t join working_order_lines l on t.working_order_line_id=l.id where l.working_order_id=${billId} order by t.id`,
      );
    const before = tickets();
    const name = "Minimum spend as agreed";
    const drafts = `/api/parties/${partyId}/drafts`;
    const added = await send(venue.app, venue.cookie, "POST", `${drafts}/custom-item`, {
      billId,
      expectedEdit: await inTx(venue, (tx) => readBillEditState(tx, billId)),
      submissionId: randomUUID(),
      customItemApproval: { override: { personId: venue.adminId, pin: "1234" } },
      custom: { name, unitPriceGross: "20.00", takeawayRateBp: null },
      makeAt: null,
    });
    expect(added.status, JSON.stringify(added.json)).toBe(200);
    const draft = added.json.draft as { id: string; revision: number; lines: { id: string }[] };
    const sent = await send(venue.app, venue.cookie, "POST", `${drafts}/${draft.id}/submit`, {
      expectedEdit: await inTx(venue, (tx) => readBillEditState(tx, billId)),
      submissionId: randomUUID(),
      expectedPartyRevision: revisionOf(venue, partyId),
      draftRevision: draft.revision,
      dining: "eat_in",
      allergy: { party: { answer: "none", guests: [] }, ticks: [] },
      groups: [{ lineIds: draft.lines.map(({ id }) => id), release: "fire" }],
    });
    expect(sent.status, JSON.stringify(sent.json)).toBe(200);
    expect(tickets()).toEqual(before);
    expect(await balance()).toMatchObject({
      status: "open",
      total: "100.00",
      outstanding: "0.00",
      overpaid: "0.00",
    });
    return sent;
  }

  it.each([
    ["18.00", "7.00", "8.00", "5.00"],
    ["13.00", "12.00", "3.00", "3.00"],
  ])(
    "returns cash first when a discount of %s leaves a €%s meal",
    async (discount, meal, excess, cashBack) => {
      const { billId, advanceSaleId } = await bookedPartyAt(at, "Group menu", {
        quantity: "1",
        amount: "10.00",
      });
      expect((await pay(billId, "cash", "5.00")).status).toBe(200);
      expect((await takeOff(billId, advanceSaleId)).status).toBe(200);
      const changed = await steps.billDiscount(billId, discount);
      expect(changed.status, JSON.stringify(changed.json)).toBe(200);
      const bill = await getBillBalance(venue, billId, { now: new Date() });
      expect(bill).toMatchObject({
        status: "open",
        total: meal,
        received: "15.00",
        overpaid: excess,
      });
      const cash = bill.payments.find((payment) => !payment.booking)!;
      const booking = bill.payments.find((payment) => payment.booking)!;
      const offer = bill.refundDestinations?.overpaid.find(({ method }) => method === "cash");
      expect(offer?.maximum).toBe(excess);
      if (cashBack === excess) expect(offer?.paymentId).toBe(cash.id);
      else
        expect(offer?.shares).toEqual([
          { paymentId: cash.id, amount: cashBack },
          { paymentId: booking.id, amount: "3.00" },
        ]);
    },
  );

  it.each(["drawer", "outside_waitron"])(
    "Take off leaves %s takings and drawer entries unchanged",
    async (source) => {
      const [drawer] = await inTx(venue, readRefundDrawers);
      const place = source === "drawer" ? drawer!.id : source;
      const { billId, advanceSaleId } = await bookedPartyAt(at, "Set dinner", { place });
      const entries = await venue.db.$count(drawerEntries);
      const named = await venue.db
        .select({ id: drawerEntries.id })
        .from(drawerEntries)
        .innerJoin(tenders, eq(tenders.billPaymentId, drawerEntries.billPaymentId))
        .where(eq(tenders.saleId, advanceSaleId));
      expect(named).toHaveLength(source === "drawer" ? 1 : 0);
      const count = () =>
        withTransaction(venue.db, async (tx) => {
          const clock = await readVenueClock(tx);
          return (
            await computeDailyClose(tx, {
              cutoverChanges: clock.cutoverChanges,
              nodeIds: [venue.cfg.nodeId],
              businessDay: businessDayAt(clock, new Date()),
              timeZone: clock.timeZone,
              dayCutover: clock.dayCutover,
            })
          ).cash;
        });
      const before = await count();

      expect((await takeOff(billId, advanceSaleId)).status).toBe(200);

      expect(await count()).toEqual(before);
      expect(await venue.db.$count(drawerEntries)).toBe(entries);
    },
  );
});

describe.each(["outside_waitron", "cash"] as const)(
  "Take off a booking's payment taken by %s",
  (by) => {
    beforeAll(() => void (paidBy = by));
    afterAll(() => void (paidBy = "outside_waitron"));

    it("E2 closed: the bill reads paid, not the booking's €1,000 over, and its payments give back nothing without it owing", async () => {
      const { billId, advanceSaleId } = await bookedParty("Set dinner");
      expect((await takeOff(billId, advanceSaleId)).status).toBe(200);
      expect((await pay(billId, "card", "400.00")).status).toBe(200);
      expect(await statusOf(billId)).toBe("settled");

      expect((await inTx(venue, (tx) => closedBillMoney(tx, [billId]))).get(billId)).toEqual({
        kept: 40000,
        owed: 0,
      });
      const balance = await getBillBalance(venue, billId, { now: new Date() });
      expect(balance).toMatchObject({
        total: "1400.00",
        received: "1400.00",
        outstanding: "0.00",
        overpaid: "0.00",
      });
      const booking = balance.payments.find((payment) => payment.booking);
      const card = balance.payments.find((payment) => payment.method === "card");
      expect(booking).toMatchObject({ refundableWithoutOwing: "0.00" });
      expect(card).toMatchObject({ refundableWithoutOwing: "0.00" });
    });

    it("E2 closed: its receipt lists the €400 card and not the booking's payment, which is on its own ticket", async () => {
      const { billId, advanceSaleId } = await bookedParty("Set dinner");
      expect((await takeOff(billId, advanceSaleId)).status).toBe(200);
      expect((await pay(billId, "card", "400.00")).status).toBe(200);
      expect(await statusOf(billId)).toBe("settled");
      const rest = await restOf(billId);

      expect(
        await inTx(venue, (tx) => readReceiptPayments(tx, brandSaleId(rest!.id), billId, true)),
      ).toEqual({ payments: [expect.objectContaining({ method: "card", amount: "400.00" })] });
    });

    it("after Take off, readPaymentsByBill counts the payment and the bill owes 400.00", async () => {
      const { billId, advanceSaleId } = await bookedParty("Set dinner");

      expect((await takeOff(billId, advanceSaleId)).status).toBe(200);

      const { received, holdingMoney } = await inTx(venue, (tx) =>
        readPaymentsByBill(tx, [billId]),
      );
      expect(received.get(billId)).toBe("1000.00");
      expect(holdingMoney.has(billId)).toBe(true);
      expect(await getBillBalance(venue, billId, { now: new Date() })).toMatchObject({
        total: "1400.00",
        received: "1000.00",
        outstanding: "400.00",
        payments: [{ method: by, booking: true, applied: "1000.00", state: "received" }],
      });
    });

    it("a booking payment taken off whole prints its own figures, as any advance does", async () => {
      const { billId, advanceSaleId } = await bookedParty("Group menu");
      const taken = await takeOff(billId, advanceSaleId);
      await expectClosedByButton(venue, venue.cookie, billId, taken);
      const rest = (await restOf(billId))!;
      const words = await caption(advanceSaleId);
      expect(
        (await send(venue.app, venue.cookie, "POST", `/api/sales/${billId}/receipt`, {})).status,
      ).toBe(200);
      const [job] = await inTx(venue, (tx) =>
        tx
          .select({ payload: printJobs.payload })
          .from(printJobs)
          .where(eq(printJobs.saleId, rest.id)),
      );
      for (const lines of [printed(await readTicket(rest.id)), printEntries(job!.payload!)]) {
        const at = lines.findIndex((line) => line.includes(words));
        expect([lines[at], lines[at + 1]]).toEqual([
          `${words} -1000,00`,
          ownFigures("909,09", "10 %", "90,91"),
        ]);
      }
    });

    it("E3: an exact booking payment leaves the €0.00 receipt for staff to issue", async () => {
      const { billId, advanceSaleId } = await bookedParty("Group menu");

      const taken = await takeOff(billId, advanceSaleId);

      expect(taken.status, JSON.stringify(taken.json)).toBe(200);
      await expectClosedByButton(venue, venue.cookie, billId, taken);
      const rest = await restOf(billId);
      expect(rest).toBeDefined();
      const record = filedRecord(rest!.id);
      expect(record).toMatchObject({ total: "0.00", vatTotal: "0.00" });
      expect(await statusOf(billId)).toBe("settled");
    });

    it.each([
      ["is listed as not delivered on a till that may not print receipts", [], 1],
      ["is not listed on a till that can print it", ["print-receipt"], 0],
    ])("the €0.00 rest %s", async (_outcome, capabilities, listed) => {
      const { billId, advanceSaleId } = await bookedParty("Group menu");
      const profile = eq(
        deviceProfiles.id,
        sql`(select device_profile_id from devices where id = ${venue.deviceId})`,
      );
      const [kept] = await venue.db.select().from(deviceProfiles).where(profile);
      const others = (kept!.capabilities as string[]).filter((name) => name !== "print-receipt");
      const setActions = (names: unknown) =>
        inTx(venue, (tx) => tx.update(deviceProfiles).set({ capabilities: names }).where(profile));
      await setActions([...others, ...capabilities]);
      try {
        await expectClosedByButton(
          venue,
          venue.cookie,
          billId,
          await takeOff(billId, advanceSaleId),
        );
      } finally {
        await setActions(kept!.capabilities);
      }

      const rest = await restOf(billId);
      const failed = { medium: "receipt", status: "failed", printJobId: null };
      const rows = await venue.db
        .select()
        .from(invoiceDeliveries)
        .where(eq(invoiceDeliveries.saleId, rest!.id));
      expect(rows).toHaveLength(listed);
      for (const row of rows) expect(row).toMatchObject(failed);
    });

    it("E5: after €600 cash the full booking payment leaves €200 to return from cash", async () => {
      const { billId, advanceSaleId } = await bookedParty("Set dinner");
      expect((await pay(billId, "cash", "600.00")).status).toBe(200);
      const before = written();
      const added = await takeOff(billId, advanceSaleId);
      expect(added.status, JSON.stringify(added.json)).toBe(200);
      expect(written()).toEqual({
        ...before,
        advances: before.advances! + 1,
      });
      const bill = await getBillBalance(venue, billId, { now: new Date() });
      expect(bill).toMatchObject({ status: "open", received: "1600.00", overpaid: "200.00" });
      const cash = bill.payments.find((payment) => !payment.booking)!;
      expect(bill.refundDestinations?.overpaid).toContainEqual(
        expect.objectContaining({ method: "cash", maximum: "200.00", paymentId: cash.id }),
      );
    });

    it("on a bill reopened in place and added to, Take off is refused bill.reopened and writes nothing", async () => {
      const { billId, advanceSaleId } = await bookedParty("Set dinner");
      expect((await pay(billId, "cash", "1400.00")).status).toBe(200);
      expect((await reopenInPlace(venue, billId)).status).toBe(200);
      await inTx(venue, async (tx) => {
        const [line] = await tx
          .select({ menuItemId: workingOrderLines.menuItemId })
          .from(workingOrderLines)
          .where(eq(workingOrderLines.workingOrderId, billId));
        await addTabRound(tx, venue.cfg, billId, [
          { menuItemId: line!.menuItemId!, quantity: "40" },
        ]);
      });
      const before = written();

      const refused = await takeOff(billId, advanceSaleId);

      expect(refused).toEqual({
        status: 409,
        json: { code: "bill.reopened", params: { workingOrderId: billId } },
      });
      expect(written()).toEqual(before);
    });

    const sources = ["assigned", "named", "none", "booking", "booking-none"];
    it.each(sources)("returns guests’ €15 then booking €20 from %s", async (source) => {
      const { billId, advanceSaleId } = await bookedParty("Set dinner", "29");
      expect((await takeOff(billId, advanceSaleId)).status).toBe(200);
      expect((await pay(billId, "cash", "15.00")).status).toBe(200);
      expect((await reopenInPlace(venue, billId)).status).toBe(200);
      const before = written();
      const cancelled = await cancelItemHttp(venue.db, venue.app, venue.cookie, billId, 1, "1", {
        reasonId: await inTx(venue, cancelReasonId),
        approver: { personId: venue.adminId, pin: "1234" },
      });
      expect(cancelled.status, JSON.stringify(cancelled.json)).toBe(200);
      expect(written()).toEqual(before);
      const over = await getBillBalance(venue, billId, { now: new Date() });
      expect(over).toMatchObject({ status: "open", total: "980.00", overpaid: "35.00" });
      const booking = over.payments.find((payment) => payment.booking)!;
      const guests = over.payments.find((payment) => !payment.booking)!;
      const shares = [
        { paymentId: guests.id, amount: "15.00" },
        { paymentId: booking.id, amount: "20.00" },
      ];
      expect(over.refundDestinations?.overpaid).toEqual([
        expect.objectContaining({ method: "cash", maximum: "35.00", shares }),
        expect.objectContaining({
          method: "outside_waitron",
          maximum: "35.00",
          paymentId: booking.id,
        }),
      ]);

      const bookingOnly = source.startsWith("booking");
      const assigned = source === "assigned" ? shares : bookingOnly ? shares.slice(0, 1) : [];
      for (const { paymentId, amount } of assigned) {
        const refunded = await steps.refund(billId, paymentId, amount, { overpaid: true });
        expect(refunded.status, JSON.stringify(refunded.json)).toBe(200);
        expect(refunded.json.refund).toMatchObject({ appliedAmount: amount, state: "completed" });
      }
      if (source !== "assigned") {
        const device = eq(devices.id, venue.deviceId);
        const [row] = await venue.db.select().from(devices).where(device);
        const printerId = row!.cashDrawerPrinterId!;
        const paymentId = bookingOnly ? booking.id : guests.id;
        const submissionId = randomUUID();
        const submit = () =>
          send(
            venue.app,
            venue.cookie,
            "POST",
            `/api/working-orders/${billId}/payments/${paymentId}/refunds`,
            {
              submissionId,
              overpaid: true,
              ...(!bookingOnly && { split: true }),
              appliedAmount: bookingOnly ? "20.00" : "35.00",
              tipAmount: "0.00",
              reason: "Overpaid",
              drawer: source.endsWith("none") ? "none" : printerId,
              override: { personId: venue.adminId, pin: "1234" },
            },
          );
        const opens = await venue.db.$count(drawerOpens);
        const entries = () => venue.db.select().from(drawerEntries).orderBy(drawerEntries.sequence);
        const beforeEntries = await entries();
        await venue.db.update(devices).set({ cashDrawerPrinterId: null }).where(device);
        try {
          const paid = await submit();
          expect(paid.status, JSON.stringify(paid.json)).toBe(200);
          expect(await submit()).toMatchObject({ status: 200, json: { replayed: true } });
        } finally {
          await venue.db.update(devices).set({ cashDrawerPrinterId: printerId }).where(device);
        }
        expect(await venue.db.$count(drawerOpens)).toBe(opens + Number(!source.endsWith("none")));
        const added = (await entries()).filter((e) => !beforeEntries.some((b) => b.id === e.id));
        expect(added.map((e) => e.amount)).toEqual(
          source.endsWith("none") ? [] : bookingOnly ? [-2000] : [-1500, -2000],
        );
        for (const entry of added) expect(entry.printerId).toBe(printerId);
      }

      expect(await statusOf(billId)).toBe("open");
      const closed = await pressClose(venue, venue.cookie, billId);
      expect(closed.status, JSON.stringify(closed.json)).toBe(200);
      const rest = (await restOf(billId))!;
      const filed = await backOutFiled(rest.id, [advanceSaleId]);
      expect(filed).toEqual({
        table: [{ kind: "R5 I", total: "-15.00", names: [await numberOf(rest.id)] }],
        advances: [[{ kind: "R1 S", total: "980.00", names: [await numberOf(advanceSaleId)] }]],
      });
      expect(await getBillBalance(venue, billId, { now: new Date() })).toMatchObject({
        status: "settled",
        total: "980.00",
        received: "980.00",
        overpaid: "0.00",
      });
      expect(keptAndDeclared(billId)).toEqual({ kept: 98000, declared: 98000 });
      expect(await integrityIssues()).toEqual([]);
    });

    it("a meal below the payment offers the excess through ordinary Refund", async () => {
      const { billId, advanceSaleId } = await bookedParty("Group menu", "32");
      const before = written();
      const added = await takeOff(billId, advanceSaleId);
      expect(added.status, JSON.stringify(added.json)).toBe(200);
      expect(written()).toEqual({
        ...before,
        advances: before.advances! + 1,
      });
      const bill = await getBillBalance(venue, billId, { now: new Date() });
      expect(bill).toMatchObject({
        status: "open",
        received: "1000.00",
        overpaid: "200.00",
        payments: [{ method: by, booking: true, applied: "1000.00" }],
      });
      const paymentId = bill.payments[0]!.id;
      expect(bill.refundDestinations?.overpaid).toEqual([
        expect.objectContaining({ method: "cash", maximum: "200.00", paymentId }),
        expect.objectContaining({ method: "outside_waitron", maximum: "200.00", paymentId }),
      ]);
      const result = await steps.refund(billId, paymentId, "125.00", { overpaid: true });
      expect(result.status, JSON.stringify(result.json)).toBe(200);
      expect(await getBillBalance(venue, billId, { now: new Date() })).toMatchObject({
        status: "open",
        received: "875.00",
        overpaid: "75.00",
      });
      const corrections = await venue.db
        .select({ total: sales.total })
        .from(sales)
        .where(eq(sales.correctsSaleId, advanceSaleId));
      expect(corrections).toEqual([{ total: -12500 }]);
      expect(await restOf(billId)).toBeUndefined();
    });

    it("a second Take off of the same payment is refused advance.not_waiting", async () => {
      const { billId, advanceSaleId } = await bookedParty("Set dinner");
      const other = await bookedParty("Set dinner");
      expect((await takeOff(billId, advanceSaleId)).status).toBe(200);
      const before = written();

      const again = await takeOff(other.billId, advanceSaleId);

      expect(again).toEqual({
        status: 409,
        json: { code: "advance.not_waiting", params: { advanceSaleId } },
      });
      expect(written()).toEqual(before);
    });

    it("two tills taking off the same payment at once: one wins, the other is refused advance.not_waiting", async () => {
      const first = await bookedParty("Set dinner");
      const second = await bookedParty("Set dinner");

      const answers = await Promise.all([
        takeOff(first.billId, first.advanceSaleId, venue.cookie),
        takeOff(second.billId, first.advanceSaleId, venue.cookie2),
      ]);

      expect(answers.map((answer) => answer.status).sort()).toEqual([200, 409]);
      expect(answers.find((answer) => answer.status === 409)!.json).toEqual({
        code: "advance.not_waiting",
        params: { advanceSaleId: first.advanceSaleId },
      });
      const takenBy = venue.db.all<{ working_order_id: string }>(
        sql`select working_order_id from bill_advances where advance_sale_id = ${first.advanceSaleId}`,
      );
      expect(takenBy).toHaveLength(1);
    });

    it("a retry of the same request answers as the first did and writes nothing more", async () => {
      const { billId, advanceSaleId } = await bookedParty("Set dinner");
      await startTwoShares(venue, billId);
      const first = await takeOff(billId, advanceSaleId);
      const before = written();

      const again = await takeOff(billId, advanceSaleId);

      expect(first).toMatchObject({
        status: 200,
        json: { outstanding: "400.00", split: { left: 2, shares: ["200.00", "200.00"] } },
      });
      expect(again).toEqual(first);
      expect(written()).toEqual(before);
    });

    it("while the box waits for its time, Take off is refused and writes nothing", async () => {
      const { billId, advanceSaleId } = await bookedParty("Set dinner");
      const before = written();
      vi.spyOn(venue.backend, "refuseUntilRecordable").mockRejectedValue(
        new AppError("clock.unconfirmed", {}),
      );

      const refused = await takeOff(billId, advanceSaleId);

      expect(refused).toMatchObject({ status: 409, json: { code: "clock.unconfirmed" } });
      expect(written()).toEqual(before);
    });

    it("on a till that takes cash but no card, Refund of it is refused bill.refund_of_advance and writes nothing", async () => {
      const { billId, advanceSaleId } = await bookedParty("Set dinner");
      const taken = await takeOff(billId, advanceSaleId);
      const paymentId = (taken.json.payments as { id: string; booking?: true }[]).find(
        (payment) => payment.booking,
      )!.id;
      const before = written();

      const refused = await send(
        venue.app,
        venue.cookieNoCard,
        "POST",
        `/api/working-orders/${billId}/payments/${paymentId}/refunds`,
        {
          submissionId: randomUUID(),
          appliedAmount: "100.00",
          tipAmount: "0.00",
          reason: "Extra",
          override: { personId: venue.adminId, pin: "1234" },
        },
      );

      expect(refused).toMatchObject({ status: 409, json: { code: "bill.refund_of_advance" } });
      const device = eq(devices.id, venue.deviceId);
      const [row] = await venue.db.select().from(devices).where(device);
      await venue.db.update(devices).set({ cashDrawerPrinterId: null }).where(device);
      try {
        expect(
          await send(
            venue.app,
            venue.cookie,
            "POST",
            `/api/working-orders/${billId}/payments/${paymentId}/refunds`,
            {
              submissionId: randomUUID(),
              appliedAmount: "100.00",
              tipAmount: "0.00",
              reason: "Extra",
              drawer: row!.cashDrawerPrinterId,
              cashInstead: true,
              override: { personId: venue.adminId, pin: "1234" },
            },
          ),
        ).toMatchObject({ status: 409, json: { code: "bill.refund_of_advance" } });
      } finally {
        await venue.db
          .update(devices)
          .set({ cashDrawerPrinterId: row!.cashDrawerPrinterId })
          .where(device);
      }
      expect(written()).toEqual(before);
    });

    it("keeps when the payment came to the bill by the box's trusted clock", async () => {
      const { billId, advanceSaleId } = await bookedParty("Set dinner");
      const later = new Date(Date.now() + 120_000);
      const now = venue.clock.now();
      vi.spyOn(venue.clock, "now").mockReturnValue({ ...now, instant: later });

      expect((await takeOff(billId, advanceSaleId)).status).toBe(200);

      expect(
        venue.db.get(
          sql`select created_at as at from bill_advances where advance_sale_id = ${advanceSaleId}`,
        ),
      ).toEqual({ at: later.toISOString() });
    });

    it.each([
      { when: "after", cameAt: "2026-12-22T20:00:00.000Z", waits: true },
      { when: "before", cameAt: "2026-12-22T18:00:00.000Z", waits: false },
    ])("counts a booking's payment from when it came $when the guests' cash", async (row) => {
      const { billId, advanceSaleId, bookingId } = await bookedParty("Set dinner");
      const cashAt = "2026-12-22T19:00:00.000Z";
      await inTx(venue, async (tx) => {
        const [payment] = await tx
          .select({ id: billPayments.id, waitedOn: billPayments.workingOrderId })
          .from(billPayments)
          .where(eq(billPayments.bookingId, bookingId));
        await tx.insert(billPayments).values({
          workingOrderId: billId,
          submissionId: randomUUID(),
          fingerprint: "seeded",
          kind: "contribution",
          state: "received",
          requestedBy: venue.adminId,
          source: "operator_script",
          createdAt: cashAt,
          receivedAt: cashAt,
          method: "cash",
          applied: 1000,
          tendered: 1000,
        });
        const link = { workingOrderId: billId, billPaymentId: payment!.id };
        await linkBookingAdvance(tx, link, advanceSaleId, new Date(row.cameAt));
        await carryReceivedPayments(tx, payment!.waitedOn, billId);

        const { rows } = await readPaymentRows(tx, [billId]);
        expect(await latestAcceptance(tx, rows)).toBe(row.waits ? row.cameAt : cashAt);
        expect(await (await heldBillPayments(tx, billId)).waitsForClose()).toBe(row.waits);
      });
    });

    it("a payment slip of it is refused bill.payment_not_found and queues nothing", async () => {
      const { billId, advanceSaleId } = await bookedParty("Set dinner");
      const taken = await takeOff(billId, advanceSaleId);
      const paymentId = (taken.json.payments as { id: string; booking?: true }[]).find(
        (payment) => payment.booking,
      )!.id;
      const jobs = () => venue.db.get<{ n: number }>(sql`select count(*) as n from print_jobs`)!.n;
      const before = jobs();

      const refused = await send(
        venue.app,
        venue.cookie,
        "POST",
        `/api/working-orders/${billId}/payment-slip`,
        { paymentId },
      );

      expect(refused).toEqual({
        status: 400,
        json: { code: "bill.payment_not_found", params: { paymentId } },
      });
      expect(jobs()).toBe(before);
    });
  },
);

describe("A booking's payment put on its bill 15 minutes after it arrived", () => {
  async function seatedLater(between: (billId: string) => unknown = () => undefined) {
    onTestFinished(() => void vi.useRealTimers());
    const start = Date.now();
    vi.setSystemTime(start);
    const party = await bookedPartyAt(at, "Set dinner");
    const later = (minutes: number) => start + minutes * 60_000;
    vi.setSystemTime(later(5));
    await between(party.billId);
    vi.setSystemTime(later(15));
    const applied = await applyBookingPayment(venue, party.billId, party.advanceSaleId);
    expect(applied.status, JSON.stringify(applied.json)).toBe(200);
    return { ...party, later };
  }

  it("starts the quiet table's time again", async () => {
    const warnAfter = (quietWarnMinutes: number | null) =>
      venue.db.update(departments).set({ quietWarnMinutes, noOrderWarnMinutes: null });
    await warnAfter(20);
    onTestFinished(async () => void (await warnAfter(null)));
    const { tableId, later } = await seatedLater();
    const warned = (minutes: number) =>
      inTx(venue, async (tx) => (await readTableWarnings(tx, [tableId], later(minutes))).size);

    expect([await warned(21), await warned(34), await warned(36)]).toEqual([0, 0, 1]);
  });

  it("covers a counted card payment that failed before then", async () => {
    const found = (billId: string) => inTx(venue, (tx) => readFindBill(tx, billId));
    const { billId } = await seatedLater(async (workingOrderId) => {
      const now = new Date().toISOString();
      await venue.db.insert(billPayments).values({
        workingOrderId,
        submissionId: randomUUID(),
        fingerprint: "payment",
        kind: "contribution",
        method: "card",
        applied: 50_000,
        state: "failed",
        failedAt: now,
        readerChoice: "count-paid",
        readerChosenAt: now,
        readerChosenBy: venue.operatorId,
        requestedBy: venue.operatorId,
        source: "device",
        deviceId: venue.deviceId,
      });
      expect(await found(workingOrderId)).toMatchObject({ failedCountedCard: "500.00" });
    });

    const bill = await found(billId);
    expect(bill.stillOwed).toBe("400.00");
    expect(bill).not.toHaveProperty("failedCountedCard");
  });
});

describe("Refund from the receipt of a bill that took off a booking's payment", () => {
  it("gives back only the bill's own €400.00 card payment, never the booking's payment, and leaves its invoice as filed", async () => {
    const { billId, advanceSaleId } = await bookedParty("Set dinner");
    expect((await takeOff(billId, advanceSaleId)).status).toBe(200);
    expect((await pay(billId, "card", "400.00")).status).toBe(200);
    const receipt = (await restOf(billId))!.id;
    const card = await tenderOf(receipt);

    expect((await viewOf(receipt)).ways.map(({ way, moneyLeft }) => ({ way, moneyLeft }))).toEqual([
      { way: card, moneyLeft: "400.00" },
    ]);
    expect(
      await previewGiveBack(receipt, { purpose: "goodwill", amount: "400.01", way: card }),
    ).toEqual({
      status: 400,
      json: { code: "management.request_invalid", params: { field: "amount" } },
    });
    expect(
      await previewGiveBack(receipt, {
        purpose: "goodwill",
        amount: "1.00",
        way: await tenderOf(advanceSaleId),
      }),
    ).toEqual({
      status: 400,
      json: { code: "management.request_invalid", params: { field: "way" } },
    });

    await giveBack(receipt, "400.00", card);

    expect((await viewOf(receipt)).ways).toEqual([]);
    const onAdvance = venue.db.get<{ refunds: number; correctives: number }>(sql`select
      (select count(*) from refunds where sale_id = ${advanceSaleId}) as refunds,
      (select count(*) from sales where corrects_sale_id = ${advanceSaleId}) as correctives`);
    expect(onAdvance).toEqual({ refunds: 0, correctives: 0 });
  });
});

describe("Taking a booking's payment off a bill completes the booking", () => {
  /** K1's payment: Ana Lopez's €40.00 ticket, against a meal of 4 × Set dinner (€140.00). */
  function anaLopez() {
    return bookedPartyAt(at, "Set dinner", {
      quantity: "4",
      invoice: "ticket",
      contactName: "Ana Lopez",
      amount: "40.00",
    });
  }

  async function bookingStatus(bookingId: string) {
    const [row] = await inTx(venue, (tx) =>
      tx.select({ status: bookings.status }).from(bookings).where(eq(bookings.id, bookingId)),
    );
    return row!.status;
  }

  it("K7: taking €40.00 off the bill moves the booked booking to completed, and files nothing beyond today's take-off", async () => {
    const { billId, bookingId, advanceSaleId } = await anaLopez();
    expect(await bookingStatus(bookingId)).toBe("booked");
    const before = written();

    const taken = await takeOff(billId, advanceSaleId);

    expect(taken.status, JSON.stringify(taken.json)).toBe(200);
    expect(taken.json).toMatchObject({ status: "open", outstanding: "100.00" });
    expect(await bookingStatus(bookingId)).toBe("completed");
    expect(written()).toEqual({
      ...before,
      advances: before.advances! + 1,
    });
  });

  it("a seated booking (seated through the bookings module's seating step, which the till's Seat calls) completes the same way", async () => {
    const { billId, tableId, bookingId, advanceSaleId } = await anaLopez();
    const seating = enabledFloorAnnotators(ALL_MODULES).find((each) => each.seating)!.seating!;
    await inTx(venue, (tx) =>
      seating.open(tx, new Date(), tableId, bookingId, () => Promise.resolve({ tabId: billId })),
    );
    expect(await bookingStatus(bookingId)).toBe("seated");

    expect((await takeOff(billId, advanceSaleId)).status).toBe(200);

    expect(await bookingStatus(bookingId)).toBe("completed");
  });

  it.each([{ keepDifference: true }, { refundDifference: "cash" }])(
    "adding a payment cannot settle the excess even with %j",
    async (extra) => {
      const { billId, bookingId, advanceSaleId } = await bookedParty("Group menu", "32");
      const before = written();
      const opens = await venue.db.$count(drawerOpens);
      const added = await send(
        venue.app,
        venue.cookie,
        "POST",
        `/api/working-orders/${billId}/booking-payments`,
        {
          submissionId: randomUUID(),
          advanceSaleId,
          ...extra,
          expectedKept: "200.00",
          override: { personId: venue.adminId, pin: "1234" },
        },
      );
      expect(added).toMatchObject({
        status: 200,
        json: { status: "open", received: "1000.00", overpaid: "200.00" },
      });
      expect(await bookingStatus(bookingId)).toBe("completed");
      expect(await venue.db.$count(drawerOpens)).toBe(opens);
      expect(written()).toEqual({
        ...before,
        advances: before.advances! + 1,
      });
    },
  );

  it("a second waiting payment on the booking keeps it booked", async () => {
    const { billId, tableId, bookingId, advanceSaleId } = await anaLopez();
    await issueBookingPayment(
      at,
      { bookingId, tableId, day: venueToday() },
      { invoice: "ticket", amount: "20.00" },
    );

    expect((await takeOff(billId, advanceSaleId)).status).toBe(200);

    expect(await bookingStatus(bookingId)).toBe("booked");
  });

  it("a refused manual close leaves the payment on the open bill and the booking completed", async () => {
    const { billId, bookingId, advanceSaleId } = await bookedParty("Group menu");
    expect((await takeOff(billId, advanceSaleId)).status).toBe(200);
    const before = written();
    vi.spyOn(venue.backend, "recordSale").mockRejectedValue(new AppError("clock.unconfirmed", {}));

    const refused = await pressClose(venue, venue.cookie, billId);

    expect(refused).toMatchObject({ status: 409, json: { code: "clock.unconfirmed" } });
    expect(venue.backend.recordSale).toHaveBeenCalled();
    expect(written()).toEqual(before);
    expect(await statusOf(billId)).toBe("open");
    expect(await bookingStatus(bookingId)).toBe("completed");
  });

  it.each(["10.00", "12.00", "22.00", "5.00", "cancel", "discard", "seated", "send seated"])(
    "checks allergies before sending dishes paid by a booking advance at a pay-first table (%s)",
    (mode) =>
      withTablePayFirst(venue, async () => {
        const seated = mode === "seated" || mode === "send seated";
        const amount = seated || mode === "cancel" || mode === "discard" ? "10.00" : mode;
        const day = venueToday();
        const tableId = (
          await inTx(venue, (tx) =>
            createTable(tx, { label: randomUUID().slice(0, 8), zoneId: venue.zoneId }),
          )
        ).id;
        const bookingTime = new Intl.DateTimeFormat("en-GB", {
          timeZone: "Europe/Madrid",
          hour: "2-digit",
          minute: "2-digit",
        }).format(new Date());
        const bookingId = await inTx(venue, async (tx) =>
          seedBooking(tx, {
            ...(await bookingSlot(tx, day, bookingTime, bookingRoom)),
            partySize: 2,
            contactName: "Green",
            tableId,
            createdBy: venue.adminId,
          }),
        );
        const advance = await issueBookingPayment(
          at,
          { bookingId, tableId, day },
          { amount, invoice: "ticket" },
        );
        const seat = await send(
          venue.app,
          venue.cookie,
          "POST",
          `/api/tables/${tableId}/seat`,
          seated ? { bookingId } : { guestCount: 2 },
        );
        expect(seat.status, JSON.stringify(seat.json)).toBe(200);
        const id = seat.json.tabId as string;
        if (seated) {
          const empty = await inTx(venue, (tx) =>
            guestBillBalance(tx, { billId: id, number: 1, name: null }, new Date(), venue.zoneId),
          );
          expect(empty).toMatchObject({ total: "0.00", paid: "10.00", overpaid: "0.00" });
          const original = await venue.db
            .select({ issuedAt: sales.issuedAt })
            .from(sales)
            .where(eq(sales.id, advance))
            .get();
          const bill = await getBillBalance(venue, id, { now: new Date() });
          const issuedAt = original!.issuedAt;
          expect(bill.payments[0]).toMatchObject({ receivedAt: issuedAt, by: "Administrator" });
          expect(empty.history.payments[0]).toMatchObject({ receivedAt: issuedAt });
          expect(empty.history.payments[0]).not.toHaveProperty("by");
        }
        const addRound = () =>
          inTx(venue, async (tx) => {
            const round = await priceTabRound(tx, venue.cfg, id, [
              { menuItemId: venue.offerFor("Croquettes"), quantity: mode === "cancel" ? "2" : "1" },
            ]);
            await insertTabRound(tx, venue.cfg, round, round.rows);
          });
        const read = () =>
          venue.db.all(
            sql`select l.sent_at, t.id as ticket, t.quantity from working_order_lines l left join ticket_items t on t.working_order_line_id=l.id where l.working_order_id=${id}`,
          );
        if (mode !== "send seated") {
          await addRound();
          expect(read()).toEqual([{ sent_at: null, ticket: null, quantity: null }]);
        }
        const partyId = seat.json.partyId as string;
        const draft =
          mode === "discard" || mode === "send seated"
            ? await inTx(venue, (tx) =>
                saveDraftForTest(tx, partyId, venue.operatorId, {
                  billId: id,
                  draftId: null,
                  revision: 0,
                  lines: [
                    {
                      menuItemId: venue.offerFor("Croquettes"),
                      quantity: "1",
                      options: [],
                      extras: [],
                      note: null,
                      courseId: null,
                      makeAt: null,
                    },
                  ],
                }),
              )
            : null;
        if (mode === "send seated" && draft) {
          const order = await send(
            venue.app,
            venue.cookie,
            "POST",
            `/api/parties/${partyId}/drafts/${draft.id}/submit`,
            {
              expectedEdit: await inTx(venue, (tx) => readBillEditState(tx, id)),
              submissionId: randomUUID(),
              expectedPartyRevision: revisionOf(venue, partyId),
              draftRevision: draft.revision,
              dining: "eat_in",
              intent: "pay-and-send",
              allergy: { party: { answer: "none", guests: [] }, ticks: [] },
              groups: [{ lineIds: draft.lines.map(({ id }) => id), release: "fire" }],
            },
          );
          expect(order.status, JSON.stringify(order.json)).toBe(200);
          expect(read()).toEqual([
            { sent_at: expect.anything(), ticket: expect.anything(), quantity: 1000 },
          ]);
          expect(await statusOf(id)).toBe("open");
          expect(await bookingStatus(bookingId)).toBe("seated");
          return;
        }
        if (seated) {
          const phone = await inTx(venue, (tx) =>
            guestBillBalance(tx, { billId: id, number: 1, name: null }, new Date(), venue.zoneId),
          );
          expect(phone).toMatchObject({
            total: "10.00",
            paid: "10.00",
            owed: "0.00",
            history: {
              payments: [{ method: "outside_waitron", booking: true, applied: "10.00" }],
            },
          });
        }
        const apply = () => (seated ? pressClose(venue, venue.cookie, id) : takeOff(id, advance));
        const alerts = () =>
          venue.db.all(sql`select params from incidents where code='route.dish_not_sent'`);
        const before = written();
        const prior = await statusOf(id);
        const warnings = alerts();
        expect(await apply()).toMatchObject({
          status: 409,
          json: { code: "allergy.unanswered", params: { partyId } },
        });
        expect(written()).toEqual(before);
        expect(await statusOf(id)).toBe(prior);
        expect(await bookingStatus(bookingId)).toBe(seated ? "seated" : "booked");
        expect(await restOf(id)).toBeUndefined();
        expect(read()).toEqual([{ sent_at: null, ticket: null, quantity: null }]);
        expect(alerts()).toEqual(warnings);
        await inTx(venue, (tx) =>
          VENUE_SERVICE.writePartyAllergy(
            tx,
            partyId,
            { answer: "none", guests: [] },
            venue.operatorId,
          ),
        );
        const sent = { sent_at: expect.anything(), ticket: expect.anything(), quantity: 1000 };
        if (amount === "22.00") {
          const applied = await apply();
          expect(applied.status).toBe(200);
          await addRound();
          const bill = await getBillBalance(venue, id, { now: new Date() });
          const result = await steps.refund(id, bill.payments[0]!.id, "2.00", {
            overpaid: true,
          });
          expect(result.status, JSON.stringify(result.json)).toBe(200);
          expect(await statusOf(id)).toBe("open");
          expect(read()).toEqual([sent, sent]);
          return;
        }
        if (amount === "12.00") {
          expect(await apply()).toMatchObject({
            status: 200,
            json: { status: "open", overpaid: "2.00" },
          });
          expect(read()).toEqual([sent]);
          return;
        }
        if (amount === "5.00") {
          expect(await apply()).toMatchObject({ status: 200, json: { outstanding: "5.00" } });
          expect(read()).toEqual([{ sent_at: null, ticket: null, quantity: null }]);
          return;
        }
        if (draft || mode === "cancel") {
          expect(await apply()).toMatchObject({
            status: 200,
            json: { status: "open", outstanding: draft ? "0.00" : "10.00" },
          });
          expect(read()).toEqual(
            draft ? [sent] : [{ sent_at: null, ticket: null, quantity: null }],
          );
          const closed = draft
            ? await send(
                venue.app,
                venue.cookie,
                "POST",
                `/api/parties/${partyId}/drafts/${draft.id}/discard`,
                {
                  submissionId: randomUUID(),
                  revision: draft.revision,
                  expectedEdit: await inTx(venue, (tx) => readBillEditState(tx, id)),
                  expectedRevision: await inTx(venue, (tx) => readOrderRevision(tx, id)),
                },
              )
            : await cancelItemHttp(venue.db, venue.app, venue.cookie, id, 1, "1", {
                reasonId: await inTx(venue, cancelReasonId),
                approver: { personId: venue.adminId, pin: "1234" },
              });
          expect(read()).toEqual([sent]);
          await expectClosedByButton(venue, venue.cookie, id, closed);
        } else if (seated) {
          await expectClosedByButton(venue, venue.cookie, id, seat);
          expect(await bookingStatus(bookingId)).toBe("completed");
        } else {
          const applied = await apply();
          expect(read()).toEqual([sent]);
          await expectClosedByButton(venue, venue.cookie, id, applied);
          for (let i = 0; i < 2; i++)
            expect(await apply()).toMatchObject({
              status: 200,
              json: {
                status: "settled",
                payments: [{ applied: "10.00" }],
                bookingPaymentsWaiting: expect.not.arrayContaining([
                  expect.objectContaining({ saleId: advance }),
                ]),
              },
            });
        }
        expect(read()).toEqual([
          { sent_at: expect.anything(), ticket: expect.anything(), quantity: 1000 },
        ]);
        expect(alerts()).toEqual(warnings);
      }),
  );
});
