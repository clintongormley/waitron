import { reissue } from "./testing/reissued-receipt.js";
import { openAlert } from "./correction-incidents.js";
import { AppError, saleId as brandSaleId } from "@waitron/shared";
import { listHeldOrders } from "./working-order-held-read.js";
import { listTablesWithState } from "./working-order-table-state.js";
import { randomUUID } from "node:crypto";
import { sql } from "drizzle-orm";
import { Hono } from "hono";
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { readVenueClock } from "@waitron/db";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { hashSessionToken, startManagementSession, tillSessions } from "@waitron/identity";
import { manifestSets, migrationOptionsFor } from "@waitron/migrations";
import { computeDailyClose } from "@waitron/reporting";
import { MANAGEMENT_COOKIE } from "@waitron/server-kit";
import { listAccountantExport } from "./accountant-export.js";
import { readDailyTips } from "./tip-shares.js";
import type { BillBalance } from "./bill-balance.js";
import { leaveOpenBillsForStaffTx } from "./bills-left-for-staff.js";
import { holdCorrectionFiling } from "./correction-filing-hold.js";
import { mountOrdersApi } from "./orders-api.js";
import type { OrderDetail } from "./orders-detail.js";
import { outstandingBills } from "./overpaid-bills.js";
import { recoverTenderRefunds } from "./tender-refund-recovery.js";
import type { AdvanceVenue } from "./testing/advance-bills.js";
import { readFindBill } from "./find-bill-bills.js";
import { listOpenInvoiceCorrections } from "./invoice-corrections.js";
import { inTx, send } from "./testing/bill-venue.js";
import { ACME, bookedParty } from "./testing/booked-party.js";
import { pressClose } from "./testing/exactly-paid-fixture.js";
import { newDayCloseJob } from "./testing/day-close-job.js";
import {
  dayCloseReopenedSteps,
  provisionDayCloseVenue,
} from "./testing/day-close-reopened-steps.js";
import { seedSessionDevice, sessionCookieForTest } from "./testing/session-device.js";
import { personHolding } from "./testing/session-holding.js";
import { reopenInPlace } from "./testing/split-after-print-fixture.js";
import { takeOver } from "./testing/taken-over.js";
import { testTradingAdmission } from "./testing/trading-admission.js";
import { alertsOf } from "./testing/undelivered-alerts.js";
import { chooseVenuePrinters, drawerJobs, receiptPrinter } from "./testing/venue-printing.js";
import "./errors.js";

/** Runs once the card's answer is stored and before the request that asked files the correction. */
let beforeFiling: (() => Promise<unknown>) | undefined;
vi.mock("./invoice-correction-alerts.js", async (load) => {
  const real = await load<typeof import("./invoice-correction-alerts.js")>();
  const fileAfterRefund: typeof real.fileAfterRefund = async (...asked) => {
    await beforeFiling?.();
    return real.fileAfterRefund(...asked);
  };
  return { ...real, fileAfterRefund };
});

// Acme pays 10.00 for its booking, with its own invoice, and a guest 5.00 in cash. The 15.00 bill
// is reopened, 8.00 is taken off, and the day close closes it at 7.00.

let advanceVenue: AdvanceVenue;
useVenueDb({
  resetPerTest: false,
  migrations: migrationOptionsFor(manifestSets(), null),
  timeoutMs: 60_000,
  setup: async (db) => {
    advanceVenue = await provisionDayCloseVenue(db);
  },
});
const venue = () => advanceVenue.venue;
const { settled, advances, onAdvance, receipts, billOf, partyOf } = dayCloseReopenedSteps(
  () => advanceVenue,
);

const { ok } = onAdvance;

const at = (day: number, time = "12:00") =>
  vi.setSystemTime(new Date(`2027-01-${day}T${time}:00.000Z`));
beforeEach(() => at(12));
let emailOn = false;
afterEach(async () => {
  beforeFiling = undefined;
  emailOn = false;
  await chooseVenuePrinters(venue(), { receiptPrinterId: null, invoicePrinterId: null });
  await inTx(venue(), (tx) => leaveOpenBillsForStaffTx(tx, "restore"));
  vi.useRealTimers();
});

async function dayClose(day: number) {
  at(day, "05:00");
  expect(await newDayCloseJob(venue(), { at: new Date() }).pass()).toBeNull();
  at(day);
}
const reopen = (bill: string) => reopenInPlace(venue(), bill, { approver: settled.ADMIN_PIN() });

interface Closed {
  bill: string;
  acme: string;
  /** The receipt of a guest who paid early. */
  guest?: string;
}
type Kind = "full" | "ticket";
interface Paid {
  /** Acme's document, and a guest's own. */
  invoice?: Kind;
  /** The guest's 5.00: in cash, by reader card with its own receipt, or not paid. */
  guest?: "cash" | "own receipt" | "none";
}

/** Closes `bill` below what was paid, once `lower` has lowered it. */
async function closeBelow(bill: string, lower: () => Promise<unknown>) {
  ok(await reopen(bill));
  await lower();
  await dayClose(13);
  expect(billOf(bill).status).toBe("settled");
}
const takeOff = async (bill: string, advanceSaleId: string) =>
  ok(
    await send(
      venue().app,
      venue().cookie,
      "POST",
      `/api/working-orders/${bill}/booking-payments`,
      { submissionId: randomUUID(), advanceSaleId },
    ),
  );

async function paidBooking({ invoice, guest = "cash" }: Paid = {}): Promise<Closed> {
  const ownInvoice = invoice === "full" && { invoiceType: "F1", recipient: ACME };
  const { billId: bill, advanceSaleId: acme } = await bookedParty(
    { ...advanceVenue, offerFor: () => advanceVenue.offerFor("Small plate") },
    "Set dinner",
    { quantity: guest === "none" ? "2" : "3", amount: "10.00", invoice },
  );
  // A later receipt than Acme's, so which one the bill takes off first is not chance.
  if (guest === "own receipt") at(12, "12:01");
  const early =
    guest === "own receipt" && (await advances.cardDeposit(bill, "5.00", "reader", ownInvoice));
  await takeOff(bill, acme);
  if (guest === "cash") await settled.pay(bill, "cash", "5.00");
  else {
    expect(billOf(bill).status).toBe("open");
    ok(await pressClose(venue(), venue().cookie, bill));
  }
  return { bill, acme, ...(early && { guest: early }) };
}

async function closedOver(paid: Paid = {}): Promise<Closed> {
  const made = await paidBooking(paid);
  const { bill } = made;
  await closeBelow(bill, async () =>
    ok(await settled.billDiscount(bill, paid.guest === "none" ? "3.00" : "8.00")),
  );
  return made;
}

async function dashboard(method: string, path: string, body?: unknown) {
  const { token } = await inTx(venue(), (tx) =>
    startManagementSession(tx, { method: "password", personId: venue().adminId }),
  );
  const { db, backend, cfg, clock, pool } = venue();
  const app = new Hono();
  mountOrdersApi(
    app,
    {
      db,
      backend,
      cfg,
      tradingContext: cfg,
      money: {
        admission: testTradingAdmission(),
        clock,
        refundProviderFor: (name) => pool.get(name),
        invoiceEmailAvailable: async () => emailOn,
      },
      invoiceEmailAvailable: async () => false,
    },
    () => {},
  );
  return send(app, `${MANAGEMENT_COOKIE}=${token}`, method, `/management-api/orders/${path}`, body);
}
const moneyOf = async (bill: string) =>
  ok(await dashboard("GET", `${bill}/money`)).json as unknown as BillBalance;

type Way = "cash" | "outside_waitron" | "card";
const offered = (balance: BillBalance, way: Way) =>
  balance.refundDestinations?.overpaid.find(({ method }) => method === way);

/** The body and address of Refund as the Dashboard sends it, for the way the box offers. */
async function pressOf(bill: string, way: Way, amount: string) {
  const balance = await moneyOf(bill);
  const offer = offered(balance, way)!;
  const paymentId = offer.paymentId ?? offer.shares![0]!.paymentId;
  const paidBy = balance.payments.find(({ id }) => id === paymentId)!.method;
  const { id: drawer } = venue().db.get<{ id: string }>(
    sql`select id from printers where has_cash_drawer = 1 limit 1`,
  )!;
  return [
    `${bill}/payments/${paymentId}/refunds`,
    {
      submissionId: randomUUID(),
      appliedAmount: amount,
      tipAmount: "0.00",
      reason: "Extra",
      overpaid: true,
      ...(way !== "card" && { balanceSeen: offered(balance, "cash")!.maximum }),
      ...(offer.shares && { split: true }),
      ...(way === "outside_waitron" && { outside: true, outsideNote: "TX1" }),
      ...(way === "cash" && { drawer, ...(paidBy === "card" && { cashInstead: true }) }),
    },
  ] as const;
}
const press = async (bill: string, way: Way, amount: string) =>
  dashboard("POST", ...(await pressOf(bill, way, amount)));
const tillRefund = async (bill: string, sale: string | null, amount: string, how: object = {}) => {
  const payment = (await onAdvance.balance(bill)).payments.find((p) => (p.saleId ?? null) === sale);
  return settled.refund(bill, payment!.id, amount, { overpaid: true, ...how });
};

const keepOnTill = (bill: string, overpaid: string) =>
  send(venue().app, venue().cookie, "POST", `/api/working-orders/${bill}/overpaid/keep-as-tip`, {
    submissionId: randomUUID(),
    overpaid,
  });

async function undoTip(
  bill: string,
  sale: string,
  tipAmount: string,
  how: object = { outside: true },
  app = venue().app,
) {
  const payment = (await moneyOf(bill)).payments.find((p) => p.saleId === sale)!;
  return send(
    app,
    venue().cookie,
    "POST",
    `/api/working-orders/${bill}/payments/${payment.id}/refunds`,
    {
      submissionId: randomUUID(),
      appliedAmount: "0.00",
      tipAmount,
      keptTip: true,
      reason: "Tip",
      override: settled.ADMIN_PIN(),
      ...how,
    },
  );
}

const outsideNotes = ({ payments }: BillBalance) =>
  payments
    .flatMap(({ refunds }) => refunds)
    .filter(({ method }) => method === "outside_waitron")
    .map(({ note }) => note);

const listed = (bill: string) =>
  inTx(venue(), async (tx) =>
    (await outstandingBills(tx, await readVenueClock(tx), new Date()))
      .filter((row) => row.bill === bill)
      .map((row) => row.cents),
  );
/** In cents: the bill's total, the money held, what is filed for it, and what Acme's document says. */
async function figures({ bill, acme }: Closed) {
  const { kept, declared } = advances.keptAndDeclared(bill);
  return {
    total: Number((await onAdvance.balance(bill)).total) * 100,
    held: kept,
    filed: declared,
    acme: onAdvance.correctionsAgainst(acme).at(-1)?.leaves ?? 1000,
  };
}
const settledAt = (held: number, filed = held, acme = 700) => ({ total: 700, held, filed, acme });
const corrected = (sale: string) => onAdvance.correctionsAgainst(sale).map(({ change }) => change);

const recover = () => {
  const { db, backend, clock, cfg, pool } = venue();
  return recoverTenderRefunds({
    admission: testTradingAdmission(),
    db,
    backend,
    clock,
    cfg,
    refundProviderFor: (name) => pool.get(name),
    invoiceEmailAvailable: async () => emailOn,
  });
};

/** The guest's `amount` sent to the card, its answer lost until the next pass; the correction. */
async function answeredLate({ bill, guest }: Closed, amount: string) {
  venue().card.scriptNextRefund({
    made: "completed",
    answer: { kind: "uncertain", reason: "timeout" },
  });
  expect(ok(await press(bill, "card", amount)).json).toMatchObject({
    refund: { state: "pending" },
  });
  expect(offered(await moneyOf(bill), "cash")).toBeUndefined();
  return venue().db.get<{ id: string }>(
    sql`select id from invoice_corrections where original_sale_id = ${guest}`,
  )!.id;
}

/** The newest correction of `sale`: its printers, its email addresses and the Dashboard's alerts. */
async function wentOut(sale: string) {
  const { id } = receipts.correctivesOf(sale).at(-1)!;
  return {
    printed: receipts.printersOf(id).map(({ printerId }) => printerId),
    emailed: (await receipts.emailedTo(id)).map(({ recipient }) => recipient),
    alerts: await alertsOf(venue(), id),
  };
}
/** Each kind's own venue printer, set for both. */
async function venuePrinters() {
  const [ticket, full] = [await receiptPrinter(venue()), await receiptPrinter(venue())];
  const doc = { receiptPrinterId: ticket.id, invoicePrinterId: full.id };
  await chooseVenuePrinters(venue(), doc);
  return { full: full.id, ticket: ticket.id };
}
const tillPrinter = () =>
  venue().db.get<{ id: string }>(
    sql`select receipt_printer_id as id from devices where id = ${venue().deviceId}`,
  )!.id;

describe("Refund from the Dashboard on a closed bill below its booking's payment", () => {
  it.each<[string, Paid, [Way, string, ReturnType<typeof settledAt>][]]>([
    ["cash, at once", {}, [["cash", "8.00", settledAt(700)]]],
    [
      "cash, in two parts",
      {},
      [
        ["cash", "6.00", settledAt(900, 900, 900)],
        ["cash", "2.00", settledAt(700)],
      ],
    ],
    [
      "Outside Waitron in two parts, Acme's first",
      {},
      [
        ["outside_waitron", "6.00", settledAt(900, 700)],
        ["outside_waitron", "2.00", settledAt(700)],
      ],
    ],
    ["a ticket", { invoice: "ticket" }, [["outside_waitron", "8.00", settledAt(700)]]],
    ["Acme alone paid", { guest: "none" }, [["outside_waitron", "3.00", settledAt(700)]]],
  ])("%s", async (_, paid, presses) => {
    const made = await closedOver(paid);
    for (const [way, amount, after] of presses) {
      expect(ok(await press(made.bill, way, amount)).json).toMatchObject({
        refund: { state: "completed" },
      });
      expect(await figures(made)).toEqual(after);
    }

    const outside = presses.filter(([way]) => way === "outside_waitron");
    // One refund over both payments puts the note on each.
    const notes = new Set(outsideNotes(await moneyOf(made.bill)));
    expect([...notes]).toEqual(outside.length ? ["TX1"] : []);
    expect(await moneyOf(made.bill)).toMatchObject({ status: "settled", overpaid: "0.00" });
    expect(await listed(made.bill)).toEqual([]);
    expect(await advances.integrityIssues()).toEqual([]);
    const [filed] = (await advances.backOutFiled(await receipts.ownSale(made.bill), [made.acme]))
      .advances;
    expect(filed!.map(({ kind }) => kind)).toEqual(
      presses.flatMap(([way], at) =>
        way === "outside_waitron" && at > 0 ? [] : [paid.invoice === "ticket" ? "R5 S" : "R1 S"],
      ),
    );
  });

  it.each([false, true])(
    "leaves no unfinished refund alert when only Close remains (partial first: %s)",
    async (partial) => {
      const { bill, acme } = await closedOver();
      ok(await reopen(bill));
      const unfinished = () => openAlert(venue().db, "invoice_correction.unfinished", acme);
      if (partial) {
        ok(await tillRefund(bill, acme, "1.00", { outside: true }));
        at(13, "14:00");
        await recover();
        expect(await unfinished()).toHaveLength(1);
      }
      ok(await tillRefund(bill, acme, partial ? "7.00" : "8.00", { outside: true }));
      at(13, "16:00");
      await recover();
      expect(await moneyOf(bill)).toMatchObject({ status: "open", overpaid: "0.00" });
      expect(corrected(acme)).toEqual([]);
      expect(await unfinished()).toEqual([]);
      ok(await onAdvance.close(bill));
      expect(corrected(acme)).toEqual([-800]);
    },
  );

  it.each(["cash", "outside_waitron"] as const)(
    "returns reopened advance excess in Orders via %s and leaves Close to the till",
    async (way) => {
      const made = await closedOver();
      ok(await reopen(made.bill));
      ok(await press(made.bill, way, "8.00"));
      expect(await moneyOf(made.bill)).toMatchObject({ status: "open", overpaid: "0.00" });
      ok(await onAdvance.close(made.bill));
      expect(corrected(made.acme)).toEqual([way === "cash" ? -300 : -800]);
      expect(await figures(made)).toEqual(settledAt(700, 700, way === "cash" ? 700 : 200));
    },
  );

  it("a booking refunded on the till and in Orders stays open until somebody closes it", async () => {
    const made = await closedOver();
    ok(await reopen(made.bill));
    ok(await tillRefund(made.bill, made.acme, "1.00", { outside: true }));
    ok(await press(made.bill, "outside_waitron", "7.00"));
    expect(await moneyOf(made.bill)).toMatchObject({ status: "open", overpaid: "0.00" });
    await recover();
    expect(billOf(made.bill).status).toBe("open");
    expect(corrected(made.acme)).toEqual([]);
    ok(await onAdvance.close(made.bill));
    expect(corrected(made.acme)).toEqual([-800]);
    expect(await figures(made)).toEqual(settledAt(700, 700, 200));
  });

  it("corrects as the till's refund on the reopened bill does, also two days later", async () => {
    const onTill = await closedOver();
    ok(await reopen(onTill.bill));
    ok(await tillRefund(onTill.bill, null, "5.00"));
    ok(await tillRefund(onTill.bill, onTill.acme, "3.00"));
    at(12);
    const closed = await closedOver();
    await dayClose(15);
    ok(await press(closed.bill, "cash", "8.00"));

    for (const read of [
      figures,
      ({ acme }: Closed) => onAdvance.correctionsAgainst(acme),
      async ({ bill }: Closed) => corrected(await receipts.ownSale(bill)),
      ({ bill }: Closed) => onAdvance.filedByRate(bill),
    ])
      expect(await read(closed)).toEqual(await read(onTill));
    expect(await figures(closed)).toEqual(settledAt(700));

    ok(await reopen(closed.bill));
    ok(await onAdvance.close(closed.bill));
    expect(await figures(closed)).toEqual(settledAt(700));
    expect(corrected(closed.acme)).toEqual([-300]);
  });

  it("keeps the whole extra across cash and Acme’s invoice only once", async () => {
    const made = await closedOver();
    const keep = (overpaid: string) =>
      dashboard("POST", `${made.bill}/overpaid/keep-as-tip`, {
        submissionId: randomUUID(),
        overpaid,
      });
    expect(await moneyOf(made.bill)).toMatchObject({
      overpaid: "8.00",
      overpaidInAdvances: "3.00",
    });
    expect(await keep("8.01")).toMatchObject({ json: { code: "bill.overpaid_changed" } });
    ok(await keep("8.00"));
    expect((await keep("8.00")).status).toBe(409);
    expect(await moneyOf(made.bill)).toMatchObject({ overpaid: "0.00", tips: "8.00" });
    expect(corrected(made.acme)).toEqual([-300]);
    expect(await figures(made)).toEqual(settledAt(700));
  });

  it.each(["full", "ticket"] as const)(
    "corrects the booking %s for the tip left after a partial refund",
    async (invoice) => {
      const { bill, acme } = await closedOver({ guest: "none", invoice });
      ok(await reopen(bill));
      ok(await settled.billDiscount(bill, "1.00"));
      await dayClose(14);
      ok(await tillRefund(bill, acme, "3.00", { outside: true }));
      expect(await listed(bill)).toEqual([100]);
      await venuePrinters();
      const drawers = await drawerJobs(venue());
      ok(await keepOnTill(bill, "1.00"));
      expect(await drawerJobs(venue())).toBe(drawers);
      expect(await wentOut(acme)).toEqual({ printed: [tillPrinter()], emailed: [], alerts: [] });
      expect(
        venue().db.all(
          sql`select outcome, amount from advance_outcomes where advance_sale_id = ${acme}`,
        ),
      ).toEqual([{ outcome: "given_back", amount: 300 }]);
      const book = await inTx(venue(), (tx) =>
        listAccountantExport(tx, { from: "2027-01-14", to: "2027-01-14" }),
      );
      expect(
        receipts.correctivesOf(acme).map(({ id }) => {
          const row = book.invoices.find((invoiceRow) => invoiceRow.id === id)!;
          return [row.total, row.bookingPayment?.refunded];
        }),
      ).toEqual([
        ["-3.00", "3.00"],
        ["-1.00", undefined],
      ]);
      expect(await listed(bill)).toEqual([]);
      expect(corrected(acme)).toEqual([-300, -100]);
      expect(await figures({ bill, acme })).toEqual({
        total: 600,
        held: 600,
        filed: 600,
        acme: 600,
      });
      expect(await moneyOf(bill)).toMatchObject({ tips: "1.00", overpaid: "0.00" });
    },
  );

  it.each([false, true])(
    "reprints the original guest advance when Keep triggers the first close (reissued %s)",
    async (full) => {
      const bill = await advances.seated("Small plate", "Small plate");
      const guest = await advances.advance(bill, "9.00");
      const paper = full ? (await reissue(venue(), brandSaleId(guest))).invoiceSaleId : guest;
      const original = await advances.readTicket(paper);
      expect(original.payments).toMatchObject([{ amount: "9.00", tip: "0.00" }]);
      venue().db.run(sql`update working_order_lines set unit_price_gross = 300, line_total = 300
      where working_order_id = ${bill}`);
      ok(await keepOnTill(bill, "3.00"));
      expect((await advances.readTicket(paper)).payments).toEqual(original.payments);
    },
  );

  it("closes a reopened booking bill without asking for the tip again", async () => {
    const { bill, acme } = await closedOver({ guest: "none" });
    ok(await reopen(bill));
    ok(await keepOnTill(bill, "3.00"));
    expect(await onAdvance.balance(bill)).toMatchObject({
      received: "7.00",
      outstanding: "0.00",
      tips: "3.00",
      overpaid: "0.00",
    });
    expect(billOf(bill).status).toBe("open");
    ok(await pressClose(venue(), venue().cookie, bill));
    expect(billOf(bill).status).toBe("settled");
    expect(corrected(acme)).toEqual([-300]);
    expect(await figures({ bill, acme })).toEqual(settledAt(700));
  });

  it.each(["0.00", "2.00"])(
    "a filing refusal reports only the %s returned before Keep",
    async (back) => {
      const { bill, acme } = await paidBooking({ guest: "none" });
      ok(await reopen(bill));
      ok(await settled.billDiscount(bill, "5.00"));
      if (back === "2.00") ok(await tillRefund(bill, acme, back, { outside: true }));
      const refusal = vi
        .spyOn(venue().backend, "recordCorrection")
        .mockRejectedValueOnce(new AppError("clock.unconfirmed", {}));
      try {
        ok(await keepOnTill(bill, back === "2.00" ? "3.00" : "5.00"));
        expect(billOf(bill).status).toBe("open");
        expect(await pressClose(venue(), venue().cookie, bill)).toMatchObject({
          status: 409,
          json: { code: "clock.unconfirmed" },
        });
        expect(
          await openAlert(venue().db, "invoice_correction.filing_refused", acme),
        ).toMatchObject([{ params: { moneyBack: back } }]);
      } finally {
        refusal.mockRestore();
      }
    },
  );

  it.each([
    ["booking", "4.00"],
    ["booking", "6.00"],
    ["cash", "4.00"],
  ])(
    "shows the new dish's full price due on a reopened %s bill after refunding %s",
    async (source, back) => {
      const { bill, acme } =
        source === "booking"
          ? await paidBooking({ guest: "none" })
          : { bill: await advances.seated("Small plate", "Small plate"), acme: null };
      if (acme === null) await settled.pay(bill, "cash", "10.00");
      ok(await reopen(bill));
      ok(await settled.billDiscount(bill, back));
      const party = partyOf(bill);
      const dish = await receipts.draft(party, bill, advanceVenue.offerFor("Small plate"));
      ok(await tillRefund(bill, acme, back, acme === null ? {} : { outside: true }));

      ok(await receipts.submit(party, bill, dish));
      const held = await listHeldOrders({ db: venue().db });
      expect.soft(held.find((row) => row.id === bill)?.outstanding).toBe("5.00");
      const floor = await inTx(venue(), (tx) => listTablesWithState(tx));
      expect.soft(floor.find((row) => row.party?.id === party)?.party?.outstanding).toBe("5.00");
    },
  );

  it("accepts a new dish costing less than the tip kept on a reopened booking", async () => {
    const { bill, acme } = await paidBooking({ guest: "none" });
    ok(await reopen(bill));
    ok(await settled.billDiscount(bill, "6.00"));
    const party = partyOf(bill);
    const dish = await receipts.draft(party, bill, advanceVenue.offerFor("Small plate"));
    ok(await keepOnTill(bill, "6.00"));
    ok(await receipts.submit(party, bill, dish));
    expect(await onAdvance.balance(bill)).toMatchObject({ outstanding: "5.00" });
    await settled.pay(bill, "cash", "5.00");
    expect(corrected(acme)).toEqual([-600]);
    expect(await figures({ bill, acme })).toEqual({ total: 900, held: 900, filed: 900, acme: 400 });
  });

  it("waits for the reopened bill to close after a new dish before filing the booking correction", async () => {
    const { bill, acme } = await paidBooking({ guest: "none" });
    ok(await reopen(bill));
    ok(await settled.billDiscount(bill, "4.00"));
    const party = partyOf(bill);
    const dish = await receipts.draft(party, bill, advanceVenue.offerFor("Small plate"));
    ok(await keepOnTill(bill, "4.00"));
    expect(corrected(acme)).toEqual([]);
    expect(await onAdvance.balance(bill)).toMatchObject({
      received: "6.00",
      outstanding: "0.00",
      tips: "4.00",
      overpaid: "0.00",
    });
    expect(await inTx(venue(), (tx) => readFindBill(tx, bill))).toMatchObject({ paid: "6.00" });
    const open = await inTx(venue(), (tx) => listOpenInvoiceCorrections(tx));
    expect(open.find((row) => row.saleId === acme)).toMatchObject({
      moneyBack: "0.00",
      left: "0.00",
    });
    ok(await receipts.submit(party, bill, dish));
    expect(await onAdvance.balance(bill)).toMatchObject({ outstanding: "5.00" });
    const held = await listHeldOrders({ db: venue().db });
    expect.soft(held.find((row) => row.id === bill)?.outstanding).toBe("5.00");
    const floor = await inTx(venue(), (tx) => listTablesWithState(tx));
    expect.soft(floor.find((row) => row.party?.id === party)?.party?.outstanding).toBe("5.00");
    await settled.pay(bill, "cash", "5.00");
    expect(corrected(acme)).toEqual([-400]);
    expect(await figures({ bill, acme })).toEqual({
      total: 1100,
      held: 1100,
      filed: 1100,
      acme: 600,
    });
  });

  it.each(["Keep", "Refund"])("settles only once when Keep races %s", async (other) => {
    const { bill, acme } = await closedOver({ guest: "none" });
    const request =
      other === "Keep"
        ? ([
            `${bill}/overpaid/keep-as-tip`,
            { submissionId: randomUUID(), overpaid: "3.00" },
          ] as const)
        : await pressOf(bill, "outside_waitron", "3.00");
    const replies = await Promise.all([
      keepOnTill(bill, "3.00"),
      dashboard("POST", request[0], request[1]),
    ]);
    expect(replies.map((r) => r.status).sort()).toEqual([200, 409]);
    expect(corrected(acme)).toEqual([-300]);
    expect(await moneyOf(bill)).toMatchObject({
      overpaid: "0.00",
      tips: other === "Refund" && replies[1].status === 200 ? "0.00" : "3.00",
    });
  });

  it("rolls back a kept tip when its correction cannot be filed and lets the till retry", async () => {
    const { bill, acme } = await closedOver({ guest: "none" });
    const { db } = venue();
    db.run(
      sql`create trigger refuse_correction before insert on sales when new.corrects_sale_id is not null begin select raise(abort,'refused'); end`,
    );
    try {
      expect((await keepOnTill(bill, "3.00")).status).toBe(500);
    } finally {
      db.run(sql`drop trigger refuse_correction`);
    }
    expect(await moneyOf(bill)).toMatchObject({ overpaid: "3.00", tips: "0.00" });
    expect(corrected(acme)).toEqual([]);
    ok(await keepOnTill(bill, "3.00"));
    expect(corrected(acme)).toEqual([-300]);
  });

  it("shares the return with the staff of the day the booking tip was kept", async () => {
    const { bill, acme } = await closedOver({ guest: "none" });
    at(21);
    ok(await keepOnTill(bill, "3.00"));
    at(22);
    ok(await undoTip(bill, acme, "3.00"));
    at(23);
    await inTx(venue(), async (tx) => {
      const input = {
        businessDay: "2027-01-21",
        timeZone: "Europe/Madrid",
        dayCutover: "05:00",
        cutoverChanges: [],
      };
      const days = await readDailyTips(tx, input, null, "2027-01-22");
      expect
        .soft(
          days.map((row) => [
            row.businessDay,
            row.day,
            [...row.shares.values()].reduce((a, b) => a + b, 0),
          ]),
        )
        .toEqual([
          ["2027-01-21", "2027-01-21", 300],
          ["2027-01-22", "2027-01-21", -300],
        ]);
      const { cash } = await computeDailyClose(tx, input);
      expect
        .soft(cash.byOrigin.flatMap((row) => row.byMethod))
        .toMatchObject([{ method: "outside_waitron", amount: "0.00", tip: "3.00" }]);
      const book = await listAccountantExport(tx, { from: "2027-01-22", to: "2027-01-22" });
      expect(book.refundsWithoutCorrective).toMatchObject([
        { saleId: acme, amount: "0.00", tip: "3.00" },
      ]);
    });
  });

  it("reprints the guest's early receipt without the tip kept later", async () => {
    const { bill, guest } = await closedOver({ guest: "own receipt" });
    const original = await advances.readTicket(guest!);
    expect(original.payments).toMatchObject([{ amount: "5.00", tip: "0.00" }]);
    ok(await keepOnTill(bill, "8.00"));
    expect(corrected(guest!)).toEqual([-500]);
    expect((await advances.readTicket(guest!)).payments).toEqual(original.payments);
  });

  it("returns a booking tip the next morning without correcting the meal again", async () => {
    const { bill, acme } = await closedOver({ guest: "none" });
    ok(await keepOnTill(bill, "3.00"));
    const payments = `/api/transactions/${acme}/refundable-tenders`;
    expect.soft((await send(venue().app, venue().cookie, "GET", payments)).json).toEqual([]);
    expect(await advances.viewOf(acme)).toMatchObject({
      extraPaid: "0.00",
      choices: { extra: { available: false } },
      refundDestinations: { extra: [], goodwill: [] },
    });
    expect((await moneyOf(bill)).refundDestinations?.keptTip ?? []).toContainEqual(
      expect.objectContaining({ method: "outside_waitron", maximum: "3.00" }),
    );
    await dayClose(14);
    ok(await undoTip(bill, acme, "3.00"));
    expect(await undoTip(bill, acme, "3.00")).toMatchObject({
      status: 422,
      json: { code: "bill.refund_exceeds_payment", params: { tip: "0.00" } },
    });
    expect(await moneyOf(bill)).toMatchObject({ tips: "0.00", overpaid: "0.00" });
    expect(corrected(acme)).toEqual([-300]);
    expect(await figures({ bill, acme })).toEqual(settledAt(700));
  });

  it("returns a booking tip while its correction waits for closing", async () => {
    const { bill, acme } = await paidBooking({ guest: "none" });
    ok(await reopen(bill));
    ok(await settled.billDiscount(bill, "3.00"));
    await receipts.draft(partyOf(bill), bill, advanceVenue.offerFor("Small plate"));
    ok(await keepOnTill(bill, "3.00"));
    expect(billOf(bill).status).toBe("open");
    ok(await undoTip(bill, acme, "1.00"));
    expect(corrected(acme)).toEqual([]);
    await dayClose(14);
    expect(corrected(acme)).toEqual([-300]);
    expect(await moneyOf(bill)).toMatchObject({ tips: "2.00", overpaid: "0.00" });
  });

  it("returns an earlier booking tip while a later correction waits", async () => {
    const { bill, acme } = await paidBooking({ guest: "none" });
    ok(await reopen(bill));
    ok(await settled.billDiscount(bill, "3.00"));
    ok(await keepOnTill(bill, "3.00"));
    expect(billOf(bill).status).toBe("open");
    ok(await pressClose(venue(), venue().cookie, bill));
    ok(await reopen(bill));
    await receipts.draft(partyOf(bill), bill, advanceVenue.offerFor("Small plate"));
    ok(await settled.billDiscount(bill, "2.00"));
    ok(await tillRefund(bill, acme, "2.00", { outside: true }));
    expect(billOf(bill).status).toBe("open");
    expect(corrected(acme)).toEqual([-300]);
    ok(await undoTip(bill, acme, "3.00"));
    expect((await moneyOf(bill)).tips).toBe("0.00");
    await dayClose(14);
    expect(corrected(acme)).toEqual([-300, -200]);
    expect(await figures({ bill, acme })).toEqual({ total: 500, held: 500, filed: 500, acme: 500 });
  });

  it("records only the refund as given back when one correction includes a kept tip", async () => {
    const { bill, acme } = await paidBooking({ guest: "none" });
    ok(await reopen(bill));
    await receipts.draft(partyOf(bill), bill, advanceVenue.offerFor("Small plate"));
    ok(await settled.billDiscount(bill, "5.00"));
    ok(await tillRefund(bill, acme, "2.00", { outside: true }));
    ok(await keepOnTill(bill, "3.00"));
    expect(corrected(acme)).toEqual([]);
    await dayClose(14);
    expect(corrected(acme)).toEqual([-500]);
    expect(
      venue().db.all(
        sql`select outcome, amount from advance_outcomes where advance_sale_id = ${acme}`,
      ),
    ).toEqual([{ outcome: "given_back", amount: 200 }]);
  });

  it("keeps the original card tip out of a refund while the correction waits", async () => {
    const bill = await advances.seated("Small plate", "Small plate");
    ok(
      await advances.cash(bill, "5.00", {
        method: "card",
        entry: "reader",
        tendered: undefined,
        ownReceipt: true,
        addedTip: "2.00",
        tip: "2.00",
      }),
    );
    const [guest] = await advances.advancesOf(bill);
    await settled.pay(bill, "cash", "5.00");
    ok(await reopen(bill));
    ok(await settled.billDiscount(bill, "8.00"));
    await receipts.draft(partyOf(bill), bill, advanceVenue.offerFor("Small plate"));
    ok(await keepOnTill(bill, "8.00"));
    const tooMuch = await send(
      venue().app,
      venue().cookie,
      "POST",
      `/api/transactions/${guest}/refunds`,
      {
        submissionId: randomUUID(),
        tenderId: await advances.tenderOf(guest!),
        appliedAmount: "0.00",
        tipAmount: "3.01",
        reason: "Tip",
        override: settled.ADMIN_PIN(),
      },
    );
    expect(tooMuch.json).toMatchObject({ code: "invoice_correction.already_open" });
    ok(await undoTip(bill, guest!, "3.00", {}));
    expect((await onAdvance.balance(bill)).tips).toBe("7.00");
  });

  it("returns a guest tip to the reader card after closing a cash and card bill with a kept tip", async () => {
    const bill = await advances.seated("Small plate", "Small plate");
    const guest = await advances.cardDeposit(bill, "5.00", "reader");
    await settled.pay(bill, "cash", "5.00");
    ok(await reopen(bill));
    ok(await settled.billDiscount(bill, "8.00"));
    ok(await keepOnTill(bill, "8.00"));
    expect(billOf(bill).status).toBe("open");
    ok(await pressClose(venue(), venue().cookie, bill));
    expect(billOf(bill).status).toBe("settled");
    expect(await advances.viewOf(guest)).toMatchObject({ extraPaid: "3.00" });
    ok(await undoTip(bill, guest, "1.00", {}));
    expect(await onAdvance.balance(bill)).toMatchObject({ tips: "7.00", overpaid: "0.00" });
    expect(corrected(guest)).toEqual([-300]);
    expect(advances.keptAndDeclared(bill)).toMatchObject({ kept: 200, declared: 200 });
  });

  it("allows another discount and refund after keeping a booking tip", async () => {
    const { bill, acme } = await closedOver({ guest: "none" });
    ok(await tillRefund(bill, acme, "2.00", { outside: true }));
    ok(await keepOnTill(bill, "1.00"));
    await dayClose(14);
    ok(await reopen(bill));
    ok(await settled.billDiscount(bill, "2.00"));
    ok(await tillRefund(bill, acme, "2.00", { outside: true }));
    if (billOf(bill).status !== "settled") ok(await onAdvance.close(bill));
    ok(await undoTip(bill, acme, "1.00"));
    expect(corrected(acme)).toEqual([-200, -100, -200]);
    expect(await figures({ bill, acme })).toEqual({ total: 500, held: 500, filed: 500, acme: 500 });
  });

  it("gives back a sum and files it once, sent twice or by two people", async () => {
    const made = await closedOver();
    const [path, body] = await pressOf(made.bill, "cash", "8.00");
    const other = { ...body, submissionId: randomUUID() };

    const answers = await Promise.all([body, other].map((sent) => dashboard("POST", path, sent)));

    expect(answers.map(({ status }) => status).sort()).toEqual([200, 409]);
    const paid = answers[0]!.status === 200 ? body : other;
    expect(ok(await dashboard("POST", path, paid)).json).toMatchObject({ replayed: true });
    const late = paid === body ? other : body;
    expect(await dashboard("POST", path, late)).toMatchObject({
      json: { code: "bill.overpaid_changed" },
    });
    expect(await figures(made)).toEqual(settledAt(700));
    expect(corrected(made.acme)).toEqual([-300]);
  });

  it("leaves two rates right after one refund, four refunds or Keep", async () => {
    const rates = (bill: string) => {
      const sums: Record<string, number[]> = {};
      const own = sql`select id from sales where working_order_id = ${bill}
        union select advance_sale_id from bill_advances where working_order_id = ${bill}`;
      for (const { vat } of venue().db.all<{ vat: string }>(sql`select vat_breakdown as vat
        from sales where id in (${own}) or corrects_sale_id in (${own})`))
        for (const { rate, base, tax } of JSON.parse(vat) as Record<string, string>[]) {
          const sum = (sums[rate!] ??= [0, 0]);
          sum[0]! += Math.round(Number(base) * 100);
          sum[1]! += Math.round(Number(tax) * 100);
        }
      return sums;
    };
    for (const parts of [["47.37"], ["3.33", "0.01", "7.77", "36.26"], null]) {
      at(12);
      const { billId, advanceSaleId } = await bookedParty(advanceVenue, "Set dinner", {
        dishes: ["Wine", "Salad bowl", "Wine box"],
        dining: "takeaway",
        amount: "50.01",
      });
      await takeOff(billId, advanceSaleId);
      await settled.pay(billId, "cash", "4.99");
      await closeBelow(billId, async () => {
        for (const dish of ["Salad bowl", "Wine box"]) await onAdvance.cancel(billId, dish);
        ok(await settled.billDiscount(billId, "2.37"));
      });
      expect(rates(billId)).toEqual({ "10.00": [3852, 386], "21.00": [631, 132] });

      if (!parts) ok(await keepOnTill(billId, "47.37"));
      else for (const part of parts) ok(await press(billId, "cash", part));

      expect(rates(billId)).toEqual({ "10.00": [-1, 1], "21.00": [631, 132] });
      expect(await figures({ bill: billId, acme: advanceSaleId })).toEqual({
        total: 763,
        held: 763,
        filed: 763,
        acme: 763,
      });
    }
  });
});

describe("Refund on the till on a closed bill below its booking's payment", () => {
  it("gives Acme no more than its 3.00", async () => {
    const made = await closedOver();
    const outside = { outside: true, outsideNote: "TX1" };
    expect(await tillRefund(made.bill, made.acme, "3.01", outside)).toMatchObject({
      json: { code: "bill.overpaid_changed" },
    });
    expect(await tillRefund(made.bill, null, "5.01")).toMatchObject({
      json: { code: "bill.overpaid_changed" },
    });
    expect(await figures(made)).toEqual(settledAt(1500, 1000, 1000));

    ok(await tillRefund(made.bill, made.acme, "3.00", outside));
    expect(outsideNotes(await onAdvance.balance(made.bill))).toEqual(["TX1"]);
    expect(await figures(made)).toEqual(settledAt(1200, 700));
    ok(await tillRefund(made.bill, null, "5.00"));
    expect(await figures(made)).toEqual(settledAt(700));
  });

  it("offers nothing on Acme's own invoice or its payment, before and after", async () => {
    const made = await closedOver();
    for (const refunded of [false, true]) {
      if (refunded) ok(await press(made.bill, "cash", "8.00"));
      const path = `/api/transactions/${made.acme}/give-back`;
      const view = ok(await send(venue().app, venue().cookie, "GET", path)).json;
      const none = { available: false };
      expect(view).toMatchObject({ choices: { dishes: none, goodwill: none, extra: none } });
      expect(view).not.toHaveProperty("billExtra");
      if (refunded) expect(view.ways).toEqual([]);
      const payments = `/api/transactions/${made.acme}/refundable-tenders`;
      expect((await send(venue().app, venue().cookie, "GET", payments)).json).toEqual([]);
      expect(
        await advances.previewGiveBack(made.acme, { purpose: "goodwill", amount: "1.00" }),
      ).toMatchObject({
        status: refunded ? 400 : 409,
        json: { code: refunded ? "management.request_invalid" : "advance.taken_off_final_invoice" },
      });
    }
  });

  it("shows the whole extra in Find a bill", async () => {
    const { bill } = await closedOver();
    const extra = async (of: string) => {
      const path = `/api/transactions/${await receipts.ownSale(of)}/give-back`;
      return ok(await send(venue().app, venue().cookie, "GET", path)).json;
    };
    expect(await extra(bill)).toMatchObject({
      billExtra: { overpaid: "8.00", held: "0.00", destinations: [{ maximum: "8.00" }, {}] },
    });
    ok(await press(bill, "cash", "8.00"));
    expect(await extra(bill)).not.toHaveProperty("billExtra");

    at(12);
    const waiting = await closedOver({ guest: "own receipt" });
    await answeredLate(waiting, "2.00");
    expect(await extra(waiting.bill)).toMatchObject({
      billExtra: { overpaid: "8.00", pending: true },
    });
  });

  it("requires Take payments alone to keep a booking tip without an approval PIN", async () => {
    const { bill, acme } = await closedOver({ guest: "none" });
    const { db, app } = venue();
    async function keepWith(permission: string) {
      const token = randomUUID();
      await db.insert(tillSessions).values({
        deviceId: await seedSessionDevice(db),
        personId: await personHolding(db, [permission]),
        tokenHash: hashSessionToken(token),
      });
      return send(
        app,
        await sessionCookieForTest(db, token),
        "POST",
        `/api/working-orders/${bill}/overpaid/keep-as-tip`,
        {
          submissionId: randomUUID(),
          overpaid: "3.00",
        },
      );
    }
    expect(await keepWith("sale.refund")).toMatchObject({
      status: 403,
      json: { code: "authorization.not_permitted", params: { permission: "payment.take" } },
    });
    expect(corrected(acme)).toEqual([]);
    ok(await keepWith("payment.take"));
    expect(corrected(acme)).toEqual([-300]);
  });

  it("lets a waiter with no PIN give a guest's early payment back only to its card", async () => {
    const { bill, acme, guest } = await closedOver({ guest: "own receipt" });
    const denied = { status: 403, json: { code: "authorization.not_permitted" } };
    for (const [sale, how] of [
      [guest!, { cashInstead: true }],
      [guest!, { outside: true }],
      [acme, { outside: true }],
      [acme, {}],
    ] as const)
      expect(await tillRefund(bill, sale, "1.00", { withoutPin: true, ...how })).toMatchObject(
        denied,
      );
    ok(await tillRefund(bill, guest!, "5.00", { withoutPin: true }));
    expect(corrected(guest!)).toEqual([-500]);
    expect(await figures({ bill, acme })).toEqual(settledAt(1000, 1000, 1000));
  });
});

describe("a guest's own-receipt reader card refunded from the Dashboard", () => {
  it.each(["a later pass", "the close of the bill, reopened meanwhile"])(
    "keeps the bill's total while 2.00 waits to be filed, by %s",
    async (by) => {
      const printers = await venuePrinters();
      const made = await closedOver({ invoice: "full", guest: "own receipt" });
      const correction = await answeredLate(made, "2.00");
      const release = holdCorrectionFiling(venue().db, correction);
      await recover();
      release();
      expect(await figures(made)).toEqual(settledAt(1300, 1500, 1000));
      expect(await moneyOf(made.bill)).toMatchObject({ overpaid: "6.00" });
      expect(await listed(made.bill)).toEqual([600]);

      if (by !== "a later pass") ok(await reopen(made.bill));
      await recover();
      expect(corrected(made.guest!)).toEqual(by === "a later pass" ? [-200] : []);
      if (by !== "a later pass") await dayClose(14);

      expect(corrected(made.guest!)).toEqual([-200]);
      expect(await wentOut(made.guest!)).toEqual({
        printed: [printers.full],
        emailed: [],
        alerts: [],
      });
      expect(await figures(made)).toEqual(settledAt(1300, 1300, 1000));
      expect(await listed(made.bill)).toEqual([600]);
    },
  );

  it("files nothing when the card refuses, then 8.00 in cash", async () => {
    const made = await closedOver({ guest: "own receipt" });
    venue().card.scriptNextRefund({
      made: false,
      answer: { kind: "refused", httpStatus: 400, documented: true },
    });
    expect(ok(await press(made.bill, "card", "5.00")).json).toMatchObject({
      refund: { state: "failed" },
    });
    expect(await figures(made)).toEqual(settledAt(1500, 1500, 1000));

    ok(await press(made.bill, "cash", "8.00"));
    expect(corrected(made.guest!)).toEqual([-500]);
    expect(await figures(made)).toEqual(settledAt(700));
  });
});

describe("the document that corrects a refund on a closed bill", () => {
  const kinds: Kind[] = ["full", "ticket"];
  it.each(
    kinds.flatMap((kind) =>
      (["at once", "late", "by a later pass"] as const).map((when) => [kind, when] as const),
    ),
  )("a guest's %s, its card answered or filed %s, prints once at the venue", async (kind, when) => {
    const printers = await venuePrinters();
    const made = await closedOver({ invoice: kind, guest: "own receipt" });
    if (when === "at once") ok(await press(made.bill, "card", "5.00"));
    else {
      const correction = await answeredLate(made, "5.00");
      const release =
        when === "by a later pass" ? holdCorrectionFiling(venue().db, correction) : undefined;
      await recover();
      release?.();
    }
    await recover();
    await recover();

    expect(corrected(made.guest!)).toEqual([-500]);
    expect(await figures(made)).toEqual(settledAt(1000, 1000, 1000));
    expect(await wentOut(made.guest!)).toEqual({
      printed: [printers[kind]],
      emailed: [],
      alerts: [],
    });
    ok(await press(made.bill, "cash", "3.00"));
    expect(await figures(made)).toEqual(settledAt(700));
    expect((await wentOut(made.acme)).printed).toEqual([printers[kind]]);
  });

  it.each(kinds)("a guest's %s is corrected as Check again completes its refund", async (kind) => {
    const printers = await venuePrinters();
    const made = await closedOver({ invoice: kind, guest: "own receipt" });
    const correction = await answeredLate(made, "5.00");
    const { id: refund } = venue().db.get<{ id: string }>(
      sql`select tender_refund_id as id from invoice_correction_refunds
      where invoice_correction_id = ${correction}`,
    )!;
    const filedOnce = async () => {
      expect(await figures(made)).toEqual(settledAt(1000, 1000, 1000));
      expect(corrected(made.guest!)).toEqual([-500]);
      expect(await wentOut(made.guest!)).toEqual({
        printed: [printers[kind]],
        emailed: [],
        alerts: [],
      });
    };

    const answer = ok(await dashboard("POST", `${made.bill}/refunds/${refund}/resolve`));
    expect(answer.json).toEqual({ outcome: "completed" });
    await filedOnce();
    await recover();
    await filedOnce();
  });

  it.each(kinds)("Acme's %s given back in cash is emailed as it was, or listed", async (kind) => {
    const made = await closedOver({ invoice: kind });
    ok(await press(made.bill, "cash", "6.00"));
    expect(await wentOut(made.acme)).toEqual({ printed: [], emailed: [], alerts: ["failed"] });

    await venuePrinters();
    emailOn = true;
    await receipts.email(made.acme, "acme@example.test");
    ok(await press(made.bill, "cash", "2.00"));
    expect(await wentOut(made.acme)).toEqual({
      printed: [],
      emailed: ["acme@example.test"],
      alerts: [],
    });
  });

  it.each(kinds)(
    "Orders lists each %s paid early and says if its correction went out",
    async (kind) => {
      const made = await closedOver({ invoice: kind, guest: "own receipt" });
      const listedIn = async (list: "invoices" | "advanceInvoices") => {
        const order = ok(await dashboard("GET", made.bill)).json as unknown as OrderDetail;
        return order[list]!.map((d) => [d.kind, d.orderAmount ?? d.total, d.undelivered]);
      };
      const paid = (amount: string) => ["invoice", amount, undefined];
      const correction = (amount: string, undelivered?: true) => [
        "corrective",
        amount,
        undelivered,
      ];
      expect(await listedIn("advanceInvoices")).toEqual([paid("10.00"), paid("5.00")]);
      const own = await listedIn("invoices");
      expect(own).toEqual([paid("15.00"), correction("-8.00")]);

      ok(await press(made.bill, "card", "5.00"));
      await venuePrinters();
      ok(await press(made.bill, "cash", "3.00"));
      const { id } = receipts.correctivesOf(made.acme).at(-1)!;
      const guests = [paid("5.00"), correction("-5.00", true)];
      const acmes = (undelivered?: true) => [paid("10.00"), correction("-3.00", undelivered)];
      expect(await listedIn("advanceInvoices")).toEqual([...acmes(), ...guests]);
      // A ticket has only its print job, whose late report nothing keeps.
      for (const [job, reported, undelivered] of [
        ["failed", "failed", true],
        ["failed", "sent", kind === "ticket" || undefined],
        ["done", "failed", undefined],
      ] as const) {
        const { db } = venue();
        db.run(sql`update print_jobs set status = ${job}, attempts = 99 where sale_id = ${id}`);
        db.run(sql`update invoice_deliveries set status = 'failed', reported_outcome = ${reported}
        where sale_id = ${id}`);
        expect(await listedIn("advanceInvoices")).toEqual([...acmes(undelivered), ...guests]);
      }
      expect(await listedIn("invoices")).toEqual(own);
    },
  );

  it("a guest's full invoice prints on the till that closes the reopened bill after Refund", async () => {
    await venuePrinters();
    const made = await closedOver({ invoice: "full", guest: "own receipt" });
    const release = holdCorrectionFiling(venue().db, await answeredLate(made, "5.00"));
    await recover();
    release();
    ok(await reopen(made.bill));
    ok(await tillRefund(made.bill, made.acme, "3.00", { outside: true }));

    expect(billOf(made.bill).status).toBe("open");
    ok(await pressClose(venue(), venue().cookie, made.bill));
    expect(await figures(made)).toEqual(settledAt(700));
    expect(await wentOut(made.guest!)).toEqual({
      printed: [tillPrinter()],
      emailed: [],
      alerts: [],
    });
  });

  it.each([
    ["full", "once"],
    ["ticket", "once"],
    ["ticket", "again, its first answer lost"],
  ] as const)("a %s pressed on the till %s prints there only", async (kind, pressed) => {
    await venuePrinters();
    const made = await closedOver({ invoice: kind, guest: "own receipt" });
    emailOn = true;
    venue().db.run(sql`update print_jobs set status = 'done'`);
    venue().db.run(sql`update invoice_deliveries set status = 'sent'`);
    await receipts.email(made.guest!, "guest@example.test");
    const submissionId = randomUUID();
    if (pressed !== "once") {
      const answer = { kind: "uncertain", reason: "timeout" } as const;
      venue().card.scriptNextRefund({ made: "completed", answer });
      ok(await tillRefund(made.bill, made.guest!, "5.00", { submissionId }));
      expect(corrected(made.guest!)).toEqual([]);
    }
    beforeFiling = recover;
    ok(await tillRefund(made.bill, made.guest!, "5.00", { submissionId }));
    ok(await tillRefund(made.bill, made.acme, "3.00", { outside: true }));
    await recover();

    for (const sale of [made.guest!, made.acme]) {
      expect(corrected(sale)).toHaveLength(1);
      expect(await wentOut(sale)).toEqual({ printed: [tillPrinter()], emailed: [], alerts: [] });
    }
  });
});

describe("a closed bill copied to another box", () => {
  it.each([
    ["nothing given back before", "0.00", "8.00", "8.00", settledAt(700)],
    ["1.00 of Acme's given back before", "1.00", "7.00", "5.00", settledAt(900, 900, 900)],
  ])("%s", async (_, before, offer, pressed, end) => {
    const made = await closedOver();
    if (before !== "0.00") ok(await tillRefund(made.bill, made.acme, before, { outside: true }));
    await takeOver(venue(), { scenario: "emergency", standard: true });
    const ways = (balance: BillBalance) =>
      balance.refundDestinations?.overpaid.map(({ method, maximum }) => [method, maximum]) ?? [];
    expect(ways(await moneyOf(made.bill))).toEqual([
      ["cash", offer],
      ["outside_waitron", offer],
    ]);
    ok(await press(made.bill, "cash", pressed));
    expect(await figures(made)).toEqual(end);

    if (before === "0.00") return;
    expect(await listed(made.bill)).toEqual([200]);
    const refused = { json: { code: "bill.overpaid_changed" } };
    expect(await tillRefund(made.bill, made.acme, "2.01", { outside: true })).toMatchObject(
      refused,
    );
    ok(await tillRefund(made.bill, made.acme, "2.00", { outside: true }));
    expect(await figures(made)).toEqual(settledAt(700));
    expect(await listed(made.bill)).toEqual([]);
    ok(await reopen(made.bill));
    expect(ways(await moneyOf(made.bill))).toEqual([]);
    expect(await tillRefund(made.bill, made.acme, "0.01", { outside: true })).toMatchObject(
      refused,
    );
  });
});

describe.each(["partly refunded", "untouched", "kept"] as const)(
  "a booking payment %s before an emergency switch",
  (prior) => {
    let original: AdvanceVenue;
    useVenueDb({
      resetPerTest: false,
      migrations: migrationOptionsFor(manifestSets(), null),
      timeoutMs: 60000,
      setup: async (db) => {
        original = advanceVenue;
        advanceVenue = await provisionDayCloseVenue(db);
      },
    });
    afterAll(() => {
      advanceVenue = original;
    });

    it("keeps the excess once and returns the tip once", async () => {
      const { bill, acme } = await closedOver({ guest: "none" });
      const partial = prior === "partly refunded";
      const tip = partial ? "2.00" : "3.00";
      if (partial) ok(await tillRefund(bill, acme, "1.00", { outside: true }));
      if (prior === "kept") ok(await keepOnTill(bill, tip));
      await takeOver(venue(), { scenario: "emergency", standard: true });
      if (prior !== "kept") {
        const balance = await moneyOf(bill);
        expect(balance).toMatchObject({ overpaid: tip, keepAsTip: tip });
        if (partial)
          expect(balance.refundDestinations?.overpaid).toMatchObject([
            { method: "cash", maximum: "2.00" },
            { method: "outside_waitron", maximum: "2.00" },
          ]);
        ok(
          await dashboard("POST", `${bill}/overpaid/keep-as-tip`, {
            submissionId: randomUUID(),
            overpaid: tip,
          }),
        );
      }
      expect(await listed(bill)).toEqual([]);
      const balance = await moneyOf(bill);
      expect(balance).toMatchObject({ tips: tip, overpaid: "0.00" });
      ok(await undoTip(bill, acme, tip, { outside: true }, venue().appWith({})));
      expect((await moneyOf(bill)).tips).toBe("0.00");
      expect(
        await undoTip(bill, acme, "0.01", { outside: true }, venue().appWith({})),
      ).toMatchObject({ json: { code: "bill.refund_exceeds_payment" } });
      expect(corrected(acme)).toEqual(partial ? [-100, -200] : [-300]);
    });
  },
);
