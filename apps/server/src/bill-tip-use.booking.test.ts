import { readBillEditState } from "./bill-editing.js";
import * as reopening from "./reopened-bill-settle.js";
import * as reopenClose from "./bill-reopen-close.js";
import * as settlement from "./bill-payment-settlement.js";
import { randomUUID } from "node:crypto";
import { sql } from "drizzle-orm";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { BOOKINGS_PERMISSIONS } from "@waitron/bookings";
import { listOpenIncidents } from "@waitron/core";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { registerModulePermissions, startManagementSession } from "@waitron/identity";
import { manifestSets, migrationOptionsFor } from "@waitron/migrations";
import { computeDailyClose } from "@waitron/reporting";
import { AppError, decimal, centsToDecimal, decimalToCents, sumDecimals } from "@waitron/shared";
import { readBillBalance } from "./bill-balance.js";
import { raiseExcessRefunds } from "./bill-refund-alerts.js";
import { excessRefunds } from "./closed-bill-money.js";
import { openCorrectionOf } from "./invoice-correction-legs.js";
import { listAccountantExport, renderAccountantWorkbook } from "./accountant-export.js";
import { parseTransactionsQuery } from "./find-bill-query.js";
import { readFindTransactions } from "./find-bill-transactions.js";
import { worksheetRows } from "./testing/xlsx-rows.js";
import { unzipSync, strFromU8 } from "fflate";
import { addDish } from "./testing/added-dish.js";
import { receiptLabelsFor } from "@waitron/country-packs";
import { printed, type AdvanceVenue } from "./testing/advance-bills.js";
import { inTx, refundAsManager, send } from "./testing/bill-venue.js";
import { bookedParty, issueBookingPayment, venueToday } from "./testing/booked-party.js";
import { bookingPaymentCredit } from "./testing/booking-payment-credit.js";
import { dayCloseReopenedSteps } from "./testing/day-close-reopened-steps.js";
import { filedOf, pressClose } from "./testing/exactly-paid-fixture.js";
import { adminTillCookie, makeFullInvoice } from "./testing/full-invoice-give-back.js";
import {
  answerNotPaid,
  provisionOldBox,
  returnedTo,
  standInAgency,
  takeOverOnCopy,
} from "./testing/taken-over-box.js";
import "./errors.js";

registerModulePermissions(BOOKINGS_PERMISSIONS);
const main = useVenueDb({
  migrations: migrationOptionsFor(manifestSets(), null),
  timeoutMs: 120_000,
});
const on = (box: AdvanceVenue) => dayCloseReopenedSteps(() => box);
const balance = ({ venue }: AdvanceVenue, billId: string) =>
  inTx(venue, (tx) => readBillBalance(tx, billId, { now: new Date() }));

/** What the bill asks and offers, what this box has filed, what the agency holds and the day's report. */
function watch(box: AdvanceVenue, billId: string) {
  const agency = standInAgency();
  const { venue } = box;
  return async () => {
    const { status, outstanding: asked, tips, tipToUse = "-" } = await balance(box, billId);
    await agency.file(box);
    const day = { dayCutover: "05:00", cutoverChanges: [], businessDay: venueToday() };
    const { cash } = await inTx(venue, (tx) =>
      computeDailyClose(tx, { timeZone: "Europe/Madrid", ...day }),
    );
    const filed = venue.db
      .all<{ total: number }>(sql`select total from sales order by rowid`)
      .map(({ total }) => centsToDecimal(total));
    const report = [cash.tenderTotal, cash.tipTotal];
    return { status, asked, tips, tipToUse, filed, agency: agency.holds(box), report };
  };
}

interface TipPress {
  outstanding?: string;
  submissionId?: string;
}

/** Asks to use the tip as the till's Pay does; `outstanding` is what the bill owes unless given. */
async function askTip(box: AdvanceVenue, billId: string, amount: string, more: TipPress = {}) {
  const { venue } = box;
  return send(venue.app, venue.cookie, "POST", `/api/working-orders/${billId}/use-tip`, {
    submissionId: randomUUID(),
    amount,
    outstanding: (await balance(box, billId)).outstanding,
    expectedEdit: await inTx(venue, (tx) => readBillEditState(tx, billId)),
    shownInvoice: null,
    ...more,
  });
}

async function payTip(box: AdvanceVenue, billId: string, amount: string, more: TipPress = {}) {
  const { status, json } = await askTip(box, billId, amount, more);
  expect(status, JSON.stringify(json)).toBe(200);
  return json;
}

async function post({ venue }: AdvanceVenue, path: string, body: object) {
  const sent = { submissionId: randomUUID(), ...body };
  const { status, json } = await send(venue.app, venue.cookie, "POST", path, sent);
  expect(status, JSON.stringify(json)).toBe(200);
  return json;
}

const close = async ({ venue }: AdvanceVenue, billId: string) => {
  const { status, json } = await pressClose(venue, venue.cookie, billId);
  expect(status, JSON.stringify(json)).toBe(200);
};

const READER = { method: "card", entry: "reader", tendered: undefined };
/** The payments with a receipt of their own, and how the overpaid list and the day's report name them. */
const KINDS = {
  booking: { listed: "booking_advance", reported: "outside_waitron", pay: {} },
  "separate receipt in cash": { listed: "cash", reported: "cash", pay: {} },
  "separate receipt by card": { listed: "card", reported: "card", pay: READER },
};
type Kind = keyof typeof KINDS;
const kinds = Object.keys(KINDS) as Kind[];
let kind: Kind;

/** Guests pay `amounts`, each with a receipt of its own, then all but €5.00 of the bill comes off. */
async function guestsPaid(box: AdvanceVenue, ...amounts: string[]) {
  const { advances, onAdvance, ok } = on(box);
  const billId = await advances.seatedTakeaway("Small plate", "Wine case");
  for (const amount of amounts)
    ok(await advances.cash(billId, amount, { ...KINDS[kind].pay, ownReceipt: true }));
  await onAdvance.cancel(billId, "Wine case");
  return { billId, receipts: await advances.advancesOf(billId) };
}

/** A €10.00 payment on a bill of €5.00, all it overpays kept as a tip. */
async function paid(box: AdvanceVenue) {
  if (kind !== "booking") {
    const { billId, receipts } = await guestsPaid(box, "10.00");
    const takeOffAndKeep = async (at: AdvanceVenue) => {
      await post(at, `/api/working-orders/${billId}/overpaid/keep-as-tip`, { overpaid: "5.00" });
    };
    return { billId, advanceSaleId: receipts[0]!, takeOffAndKeep };
  }
  const dishes = ["Small plate"];
  const party = { dishes, amount: "10.00", invoice: "ticket", dining: "takeaway" } as const;
  const { billId, advanceSaleId } = await bookedParty(box, "Set dinner", party);
  const takeOffAndKeep = async (at: AdvanceVenue) => {
    await post(at, `/api/working-orders/${billId}/booking-payments`, { advanceSaleId });
    await post(at, `/api/working-orders/${billId}/overpaid/keep-as-tip`, { overpaid: "5.00" });
  };
  return { billId, advanceSaleId, takeOffAndKeep };
}

/** Two payments of €7.50 on a bill of €5.00. */
async function paidTwice(box: AdvanceVenue) {
  if (kind !== "booking") return (await guestsPaid(box, "7.50", "7.50")).billId;
  const opts = { amount: "7.50", invoice: "ticket" } as const;
  const { billId, bookingId, tableId, advanceSaleId } = await bookedParty(box, "Set dinner", {
    ...opts,
    dishes: ["Small plate"],
    dining: "takeaway",
  });
  const second = await issueBookingPayment(box, { bookingId, tableId, day: venueToday() }, opts);
  for (const id of [advanceSaleId, second])
    await post(box, `/api/working-orders/${billId}/booking-payments`, { advanceSaleId: id });
  return billId;
}

const add = (box: AdvanceVenue, billId: string, dish: string, release: "fire" | "hold" = "fire") =>
  addDish(
    box.venue,
    { partyId: on(box).partyOf(billId), tabId: billId },
    box.offerFor(dish),
    release,
  );

/** A €5.00 meal, €5.00 of its €10.00 payment kept as a tip, closed and reopened. */
async function reopened() {
  const box = await provisionOldBox(main.db);
  const { billId, advanceSaleId, takeOffAndKeep } = await paid(box);
  await takeOffAndKeep(box);
  await close(box, billId);
  await on(box).reopen(billId);
  return { box, billId, advanceSaleId, look: watch(box, billId) };
}

const drawers = ({ venue }: AdvanceVenue) =>
  venue.db.get<{ drawer: number; drawerJobs: number; jobs: number; sales: number }>(sql`select
    (select count(*) from drawer_entries) as drawer, (select count(*) from print_jobs) as jobs,
    (select count(*) from print_jobs where kind = 'drawer') as drawerJobs,
    (select count(*) from sales) as sales`);

/** The VAT the box has filed at each rate, all its invoices together. */
function filedVat({ venue }: AdvanceVenue) {
  const sums: Record<string, number[]> = {};
  for (const { vat } of venue.db.all<{ vat: string }>(sql`select vat_breakdown as vat from sales`))
    for (const { rate, base, tax } of JSON.parse(vat) as Record<string, string>[]) {
      const at = (sums[Number(rate).toFixed(2)] ??= [0, 0]);
      at[0]! += decimalToCents(decimal(base!));
      at[1]! += decimalToCents(decimal(tax!));
    }
  return sums;
}

describe.each(kinds)("a tip kept from a %s, on one box", (each) => {
  beforeEach(() => {
    kind = each;
  });

  it("closes after a snack paid from the tip comes off and the money is kept and used again", async () => {
    const { box, billId, look } = await reopened();
    await add(box, billId, "Snack");
    await payTip(box, billId, "4.00");
    await on(box).reopen(billId);
    await on(box).onAdvance.cancel(billId, "Snack");
    await post(box, `/api/working-orders/${billId}/overpaid/keep-as-tip`, { overpaid: "4.00" });
    await add(box, billId, "Small plate");
    await payTip(box, billId, "5.00");
    expect(await look()).toMatchObject({ status: "settled", agency: "10.00", tips: "0.00" });
  });

  it("uses a card tip while the cheaper dish leaves the first receipt open for correction", async () => {
    const { box, billId, look } = await reopened();
    await add(box, billId, "Snack");
    await on(box).onAdvance.cancel(billId, "Small plate");
    await post(box, `/api/working-orders/${billId}/overpaid/keep-as-tip`, { overpaid: "1.00" });
    await add(box, billId, "Soup bowl");
    on(box).ok(
      await on(box).advances.cash(billId, "7.00", {
        method: "card",
        entry: "reader",
        tendered: undefined,
        tip: "2.00",
        addedTip: "2.00",
      }),
    );
    await payTip(box, billId, "2.00");
    expect(await look()).toMatchObject({ status: "settled", agency: "13.00", tips: "6.00" });
  });

  it.each([["5.00", "2.00"], ["7.00"]])(
    "keeps money given back from the used tip off the card that paid beside it (%s)",
    async (...presses) => {
      const { box, billId } = await reopened();
      await add(box, billId, "Wine");
      await add(box, billId, "Soup bowl");
      const card = { method: "card", entry: "reader", tendered: undefined };
      const tip = { tip: "2.00", addedTip: "2.00" };
      on(box).ok(await on(box).advances.cash(billId, "12.00", { ...card, ...tip }));
      for (const amount of presses) await payTip(box, billId, amount);
      const used = (await balance(box, billId)).payments.find((payment) => payment.fromTip)!;
      on(box).ok(await refundAsManager(box.venue, billId, used.id, "5.00"));
      const { restId, readTicket } = on(box).advances;
      expect(await readTicket(await restId(billId))).toMatchObject({
        payments: [{ method: "card", amount: "14.00", refunds: [] }],
        owed: "5.00",
      });
    },
  );

  it("pays for one more dish, and the agency then holds what was eaten", async () => {
    const { box, billId, look } = await reopened();
    expect(await look()).toMatchObject({ asked: "0.00", tips: "5.00", tipToUse: "-" });
    await add(box, billId, "Small plate");
    const before = { filed: ["10.00", "-5.00", "0.00"], agency: "5.00" };
    expect(await look()).toMatchObject({ ...before, asked: "5.00", tipToUse: "5.00" });
    const moved = drawers(box)!;
    await payTip(box, billId, "5.00");
    expect(drawers(box)).toEqual({ ...moved, jobs: moved.jobs + 1, sales: moved.sales + 1 });
    expect(await look()).toEqual({
      status: "settled",
      asked: "0.00",
      tips: "0.00",
      tipToUse: "-",
      filed: ["10.00", "-5.00", "0.00", "5.00"],
      agency: "10.00",
      report: ["10.00", "0.00"],
    });
    await on(box).reopen(billId);
    expect(await look()).toMatchObject({ asked: "0.00", tips: "0.00", tipToUse: "-" });
    await close(box, billId);
    const again = await look();
    expect(again).toMatchObject({ status: "settled", tips: "0.00", agency: "10.00" });
    expect(sumDecimals(again.filed.map(decimal))).toBe("10.00");
  });

  it("names the separate receipt without a cash payment or refund when its tip covers the dish", async () => {
    const { box, advanceSaleId, billId } = await reopened();
    await add(box, billId, "Small plate");
    await payTip(box, billId, "5.00");
    const { restId, readTicket } = on(box).advances;
    const tipAdvance = await on(box).advances.numberOf(advanceSaleId);
    expect((await readTicket(await restId(billId))).payments).toMatchObject([
      { tipAdvance, amount: "5.00", refunds: [] },
    ]);
    const from = venueToday();
    const data = await inTx(box.venue, async (tx) => {
      const query = parseTransactionsQuery(
        new URLSearchParams({ preset: "any", type: "overpaid" }),
      );
      const { rows } = await readFindTransactions(tx, query);
      expect.soft(rows).toMatchObject([
        {
          type: "tip",
          methods: [{ method: KINDS[kind].listed }],
          keptTips: [{ remaining: "0.00", refunds: [] }],
        },
      ]);
      return listAccountantExport(tx, { from, to: from });
    });
    const files = unzipSync(await renderAccountantWorkbook(data, "en"));
    const refunds = worksheetRows(strFromU8(files["xl/worksheets/sheet4.xml"]!));
    expect(refunds).toHaveLength(2);
  });

  it("pays what a closed bill owes again after a card refund, once reopened, filing nothing", async () => {
    const box = await provisionOldBox(main.db);
    const { billId, takeOffAndKeep } = await booked(box);
    await takeOffAndKeep(box);
    await add(box, billId, "Small plate");
    const cardId = await on(box).settled.pay(billId, "card", "5.00");
    on(box).ok(await refundAsManager(box.venue, billId, cardId, "5.00"));
    const look = watch(box, billId);
    const filed = { filed: ["10.00", "-5.00", "5.00"], agency: "10.00" };
    expect(await look()).toMatchObject({
      ...filed,
      status: "settled",
      asked: "5.00",
      tips: "5.00",
    });
    await on(box).reopen(billId);
    await payTip(box, billId, "5.00");
    expect(await look()).toMatchObject({
      ...filed,
      status: "settled",
      asked: "0.00",
      tips: "0.00",
    });
  });

  it("is used in part, the rest staying a tip", async () => {
    const { box, advanceSaleId, billId, look } = await reopened();
    await add(box, billId, "Small plate");
    await payTip(box, billId, "2.00");
    expect(await look()).toMatchObject({ asked: "3.00", tips: "3.00", tipToUse: "3.00" });
    const { cash } = await inTx(box.venue, (tx) =>
      computeDailyClose(tx, {
        timeZone: "Europe/Madrid",
        dayCutover: "05:00",
        cutoverChanges: [],
        businessDay: venueToday(),
      }),
    );
    const methods = cash.byOrigin.flatMap((origin) => origin.byMethod);
    expect(
      sumDecimals(methods.filter((m) => m.method === KINDS[kind].reported).map((m) => m.tip)),
    ).toBe("3.00");
    await on(box).settled.pay(billId, "cash", "3.00");
    if ((await look()).status === "open") await close(box, billId);
    expect(await look()).toMatchObject({
      status: "settled",
      asked: "0.00",
      tips: "3.00",
      filed: ["10.00", "-5.00", "0.00", "5.00"],
      agency: "10.00",
      report: ["13.00", "3.00"],
    });
    const { restId, readTicket } = on(box).advances;
    const tipAdvance = await on(box).advances.numberOf(advanceSaleId);
    const ticket = await readTicket(await restId(billId));
    const labels = receiptLabelsFor(ticket.locale);
    expect(printed(ticket)).toEqual(
      expect.arrayContaining([
        `${labels.cash} 3,00 €`,
        `${labels.fromTip.replace("{number}", tipAdvance)} 2,00 €`,
      ]),
    );
  });

  it("refunds only the unused part of the tip", async () => {
    const { box, billId, look } = await reopened();
    await add(box, billId, "Small plate");
    await payTip(box, billId, "2.00");
    const { payments } = await balance(box, billId);
    const refund = (tip: string) =>
      refundAsManager(box.venue, billId, payments[0]!.id, "0.00", {
        tip,
        keptTip: true,
        outside: true,
        outsideNote: "Cash",
      });
    expect(await refund("3.01")).toMatchObject({
      status: 422,
      json: { code: "bill.refund_exceeds_payment", params: { tip: "3.00" } },
    });
    expect(await refund("3.00")).toMatchObject({ status: 200 });
    expect(await look()).toMatchObject({
      asked: "3.00",
      tips: "0.00",
      tipToUse: "-",
      report: ["7.00", "0.00"],
    });
  });

  it("names both advances when one tip payment draws from two", async () => {
    const box = await provisionOldBox(main.db);
    const billId = await paidTwice(box);
    await post(box, `/api/working-orders/${billId}/overpaid/keep-as-tip`, { overpaid: "10.00" });
    await add(box, billId, "Small plate");
    await add(box, billId, "Small plate");
    const { payments } = await balance(box, billId);
    await payTip(box, billId, "10.00");
    const { restId, readTicket } = on(box).advances;
    const ticket = await readTicket(await restId(billId));
    expect(ticket.payments?.map((p) => p.amount).sort()).toEqual(["2.50", "7.50"]);
    for (const payment of payments)
      expect(ticket.payments).toContainEqual(
        expect.objectContaining({
          tipAdvance: await on(box).advances.numberOf(payment.saleId!),
          amount: payment.tipLeft,
        }),
      );
  });

  it("names the full invoice on the tip line after exchanging the separate receipt", async () => {
    const box = await provisionOldBox(main.db);
    const { venue } = box;
    const { advanceSaleId, billId, takeOffAndKeep } = await paid(box);
    const cookie = await inTx(venue, (tx) => adminTillCookie(tx, venue));
    const { invoiceSaleId } = await makeFullInvoice(venue.app, cookie, advanceSaleId);
    await takeOffAndKeep(box);
    await add(box, billId, "Small plate");
    await payTip(box, billId, "5.00");
    const { readTicket, restId, numberOf } = on(box).advances;
    const ticket = await readTicket(await restId(billId));
    expect(ticket.payments).toMatchObject([{ tipAdvance: await numberOf(invoiceSaleId) }]);
  });

  it("closes Mia's bill with the tip without reopening", async () => {
    try {
      vi.setSystemTime(new Date("2027-03-31T21:30:00Z"));
      const box = await provisionOldBox(main.db);
      const { advanceSaleId, billId, takeOffAndKeep } = await paid(box);
      await takeOffAndKeep(box);
      await add(box, billId, "Small plate");
      vi.setSystemTime(new Date("2027-03-31T22:10:00Z"));
      const { invoice } = await payTip(box, billId, "5.00");
      const { restId, readTicket } = on(box).advances;
      const tipAdvance = await on(box).advances.numberOf(advanceSaleId);
      const again = await readTicket(await restId(billId));
      const labels = receiptLabelsFor(again.locale);
      for (const ticket of [invoice as typeof again, again]) {
        expect(ticket.payments).toMatchObject([{ tipAdvance, amount: ticket.total }]);
        const lines = printed(ticket, ticket === again);
        expect(lines).toContain(`${labels.fromTip.replace("{number}", tipAdvance)} 5,00 €`);
        expect(lines.join(" ")).not.toContain(labels.cash);
      }
      expect(filedOf(box.venue, billId).at(-1)).toMatchObject({
        issueDate: "2027-04-01",
        operationDate: null,
      });
      expect(await watch(box, billId)()).toMatchObject({
        status: "settled",
        asked: "0.00",
        tips: "0.00",
        agency: "10.00",
      });
    } finally {
      vi.useRealTimers();
    }
  });

  it.each(["refused", "silent"])(
    "undoes a final payment when the reopened close is %s",
    async (mode) => {
      const { box, billId, look } = await reopened();
      await add(box, billId, "Small plate");
      const { venue } = box;
      const body = {
        submissionId: randomUUID(),
        amount: "5.00",
        outstanding: "5.00",
        expectedEdit: await inTx(venue, (tx) => readBillEditState(tx, billId)),
        shownInvoice: null,
      };
      const pay = () =>
        send(venue.app, venue.cookie, "POST", `/api/working-orders/${billId}/use-tip`, body);
      const before = await look();
      const report = vi.spyOn(reopening, "reportManualClose");
      const stop =
        mode === "silent"
          ? vi.spyOn(settlement, "issueWhenFullyPaid").mockResolvedValueOnce({ invoice: null })
          : vi
              .spyOn(reopenClose, "closeSettledReopenedBill")
              .mockRejectedValueOnce(new AppError("bill.changed", { workingOrderId: billId }));
      try {
        const answer = await pay();
        if (mode === "silent") expect(answer.status).toBe(500);
        else {
          expect(answer.json).toMatchObject({ code: "bill.changed" });
          expect(report).toHaveBeenCalledExactlyOnceWith(
            expect.anything(),
            billId,
            expect.objectContaining({ code: "bill.changed" }),
          );
        }
      } finally {
        report.mockRestore();
        stop.mockRestore();
      }
      expect(await look()).toEqual(before);
      expect(
        venue.db.all(
          sql`select data from activity_log where kind='bill.tip_used' and subject_id=${billId}`,
        ),
      ).toEqual([]);
      expect((await pay()).status).toBe(200);
      expect(await look()).toMatchObject({ status: "settled", agency: "10.00" });
    },
  );

  it("closes a table with a dish sent on hold", async () => {
    const { box, billId, look } = await reopened();
    await add(box, billId, "Small plate", "hold");
    await payTip(box, billId, "5.00");
    expect(await look()).toMatchObject({
      status: "settled",
      tips: "0.00",
      filed: ["10.00", "-5.00", "0.00", "5.00"],
      agency: "10.00",
    });
  });

  it("is used once when the same press is sent twice", async () => {
    const { box, billId, look } = await reopened();
    await add(box, billId, "Small plate");
    await add(box, billId, "Small plate");
    const press = { outstanding: "10.00", submissionId: randomUUID() };
    await payTip(box, billId, "5.00", press);
    const once = await look();
    expect(once).toMatchObject({ asked: "5.00", tips: "0.00", tipToUse: "-" });
    await payTip(box, billId, "5.00", press);
    expect(await look()).toEqual(once);
  });

  it("is refused once it was given back to the guest", async () => {
    const { box, billId, look } = await reopened();
    const { payments } = await balance(box, billId);
    const back = { tip: "4.00", keptTip: true, outside: true, outsideNote: "Cash" } as const;
    const { status, json } = await refundAsManager(
      box.venue,
      billId,
      payments[0]!.id,
      "0.00",
      back,
    );
    expect(status, JSON.stringify(json)).toBe(200);
    await add(box, billId, "Small plate");
    expect(await look()).toMatchObject({ asked: "5.00", tips: "1.00", tipToUse: "1.00" });
    expect(await askTip(box, billId, "5.00")).toMatchObject({
      status: 409,
      json: { code: "bill.changed" },
    });
    await payTip(box, billId, "1.00");
    expect(await look()).toMatchObject({ asked: "4.00", tips: "0.00", tipToUse: "-" });
  });

  // Whoever pays, the €5.00 kept took 4.55 and 0.45 off a payment filed as 9.09 and 0.91.
  it.each(["tip", "cash"])("files the same VAT at each rate, paid with the %s", async (how) => {
    const { box, billId, look } = await reopened();
    await add(box, billId, "Wine");
    if (how === "tip") await payTip(box, billId, "5.00");
    else await on(box).settled.pay(billId, "cash", "5.00");
    await on(box).settled.pay(billId, "cash", "5.00");
    if ((await look()).status === "open") await close(box, billId);
    expect(await look()).toMatchObject({ tips: how === "tip" ? "0.00" : "5.00", agency: "15.00" });
    // €5.00 of food at 10% and €10.00 of wine at 21%.
    expect(filedVat(box)).toEqual({ "10.00": [454, 46], "21.00": [826, 174] });
  });
});

describe("a tip added when paying by card for a separate receipt", () => {
  /** A €5.00 dish and a €10.00 wine: €10.00 and a €3.00 tip by card, then another guest's €`rest`. */
  async function tipped(rest: string, pay = {}) {
    const box = await provisionOldBox(main.db);
    const { advances, ok } = on(box);
    const billId = await advances.seatedTakeaway("Small plate", "Wine");
    const tip = { tip: "3.00", addedTip: "3.00" };
    ok(await advances.cash(billId, "10.00", { ...READER, ...tip, ownReceipt: true }));
    ok(await advances.cash(billId, rest, pay));
    return { box, billId, receipt: (await advances.advancesOf(billId))[0]! };
  }

  it("leaves that receipt printed again showing only its own payment", async () => {
    const { box, billId, receipt } = await tipped("2.00");
    await payTip(box, billId, "3.00");
    expect((await on(box).advances.readTicket(receipt)).payments).toMatchObject([
      { method: "card", amount: "13.00", tip: "3.00", refunds: [] },
    ]);
  });

  it("is used with another guest's card tip on a reopened bill while that receipt is being corrected", async () => {
    const ordinary = { ...READER, tip: "2.00", addedTip: "2.00" };
    const { box, billId, receipt } = await tipped("5.00", ordinary);
    await on(box).reopen(billId);
    await on(box).onAdvance.cancel(billId, "Wine");
    await post(box, `/api/working-orders/${billId}/overpaid/keep-as-tip`, { overpaid: "10.00" });
    await add(box, billId, "Burger");
    expect(await inTx(box.venue, (tx) => openCorrectionOf(tx, receipt))).toBeDefined();
    // All of it: €10.00 kept, and the tips of €3.00 and €2.00.
    await payTip(box, billId, "15.00");
    expect(await balance(box, billId)).toMatchObject({ outstanding: "1.50", tips: "0.00" });
  });
});

const TIP_BACK = { tip: "5.00", keptTip: true, outside: true, outsideNote: "Cash" } as const;

/** What managers are told was given back too much. */
async function excessAlerts({ venue }: AdvanceVenue) {
  await raiseExcessRefunds(venue.db, new Date());
  const open = await inTx(venue, listOpenIncidents);
  return open.filter(({ code }) => code === "bill.excess_refund").map(({ params }) => params);
}

/** A €5.00 meal and €5.00 kept here from its €10.00 payment, which the old box, then found,
 * gave back as `back`. */
async function twoBoxes() {
  const old = await provisionOldBox(main.db);
  const { billId, advanceSaleId, takeOffAndKeep } = await paid(old);
  const now = await takeOverOnCopy(old);
  await answerNotPaid(now, billId);
  await takeOffAndKeep(now);
  const back = async () => {
    if (kind !== "booking") {
      const { onAdvance, ok } = on(old);
      await onAdvance.cancel(billId, "Small plate");
      ok(await onAdvance.refundAdvance(billId, advanceSaleId, "10.00"));
      expect(new Set(await returnedTo(now, old))).toEqual(new Set([true]));
      return;
    }
    const { venue } = old;
    const { token } = await inTx(venue, (tx) =>
      startManagementSession(tx, { method: "password", personId: venue.adminId }),
    );
    const credit = bookingPaymentCredit(
      () => venue,
      () => token,
    );
    await credit.credit([advanceSaleId], { outcome: "given_back" });
    expect(new Set(await returnedTo(now, old))).toEqual(new Set([true]));
  };
  return { old, now, billId, back, look: watch(now, billId) };
}

describe.each(kinds)("a tip kept from a %s the old box gave back", (each) => {
  beforeEach(() => {
    kind = each;
  });

  it.each(["tip first", "cash first"])("leaves the guest the meal to pay: %s", async (order) => {
    const { now, billId, back, look } = await twoBoxes();
    await close(now, billId);
    await back();
    await on(now).reopen(billId);
    const filed = ["10.00", "-5.00", "0.00", "-10.00"];
    expect(await look()).toMatchObject({ filed, asked: "10.00", tips: "5.00", tipToUse: "5.00" });
    if (order === "tip first") {
      const moved = drawers(now);
      await payTip(now, billId, "5.00");
      expect(drawers(now)).toEqual(moved);
      expect(await look()).toMatchObject({ filed, asked: "5.00", tips: "0.00", tipToUse: "-" });
      await on(now).settled.pay(billId, "cash", "5.00");
    } else {
      await on(now).settled.pay(billId, "cash", "5.00");
      expect(await look()).toMatchObject({ asked: "5.00", tips: "5.00", tipToUse: "5.00" });
      await payTip(now, billId, "5.00");
    }
    expect(await look()).toEqual({
      status: "settled",
      asked: "0.00",
      tips: "0.00",
      tipToUse: "-",
      filed: [...filed, "10.00"],
      agency: "5.00",
      report: ["5.00", "0.00"],
    });
  });

  it("is used once when the same press is sent twice", async () => {
    const { now, billId, back, look } = await twoBoxes();
    await close(now, billId);
    await back();
    await on(now).reopen(billId);
    const press = { outstanding: "10.00", submissionId: randomUUID() };
    await payTip(now, billId, "2.00", press);
    const once = await look();
    expect(once).toMatchObject({ asked: "8.00", tips: "3.00", tipToUse: "3.00" });
    await payTip(now, billId, "2.00", press);
    expect(await look()).toEqual(once);
    expect(await askTip(now, billId, "4.00")).toMatchObject({
      status: 409,
      json: { code: "bill.changed" },
    });
  });

  it("still gives back nothing more of the payment itself", async () => {
    const { now, billId, back } = await twoBoxes();
    await close(now, billId);
    await back();
    const { payments } = await balance(now, billId);
    expect(payments[0]!.refundable).toEqual({ applied: "0.00", tip: "0.00" });
    const tip = { tip: "5.00", keptTip: true, outside: true, outsideNote: "Cash" } as const;
    const answer = await refundAsManager(now.venue, billId, payments[0]!.id, "0.00", tip);
    expect(answer).toMatchObject({ status: 409, json: { code: "tender.refunded_on_another_box" } });
  });

  it("tells no manager that too much was given back", async () => {
    const { now, billId, back } = await twoBoxes();
    await close(now, billId);
    await back();
    await on(now).reopen(billId);
    await payTip(now, billId, "5.00");
    await raiseExcessRefunds(now.venue.db, new Date());
    const alerts = await inTx(now.venue, listOpenIncidents);
    expect(alerts.map(({ code }) => code)).not.toContain("bill.excess_refund");
  });

  it("tells managers when this box refunded the tip as well", async () => {
    const { now, billId, back } = await twoBoxes();
    const { payments } = await balance(now, billId);
    on(now).ok(await refundAsManager(now.venue, billId, payments[0]!.id, "0.00", TIP_BACK));
    expect(await excessAlerts(now)).toEqual([]);
    await back();
    expect(await excessAlerts(now)).toMatchObject([{ amount: "5.00" }]);
  });

  it("is used while the bill was never closed, once the records are back", async () => {
    const { now, billId, back, look } = await twoBoxes();
    await back();
    expect(await look()).toMatchObject({ asked: "10.00", tips: "5.00", tipToUse: "5.00" });
    await payTip(now, billId, "5.00");
    await on(now).settled.pay(billId, "cash", "5.00");
    if ((await look()).status === "open") await close(now, billId);
    expect(await look()).toMatchObject({
      status: "settled",
      asked: "0.00",
      tips: "0.00",
      filed: ["10.00", "-5.00", "-10.00", "10.00"],
      agency: "5.00",
      report: ["5.00", "0.00"],
    });
  });

  it("was used before the records came back: the guest owes all of the meal", async () => {
    const { now, billId, back, look } = await twoBoxes();
    await close(now, billId);
    await on(now).reopen(billId);
    await add(now, billId, "Small plate");
    await payTip(now, billId, "5.00");
    expect(await look()).toMatchObject({ asked: "0.00", tips: "0.00", agency: "10.00" });
    await back();
    await on(now).reopen(billId);
    expect(await look()).toMatchObject({ asked: "10.00", tips: "0.00", tipToUse: "-" });
    await on(now).settled.pay(billId, "cash", "10.00");
    if ((await look()).status === "open") await close(now, billId);
    expect(await look()).toMatchObject({
      status: "settled",
      asked: "0.00",
      tips: "0.00",
      agency: "10.00",
      report: ["10.00", "0.00"],
    });
  });
});

it("still tells managers of too much given back on a card whose tip was used", async () => {
  const box = await provisionOldBox(main.db);
  const { venue } = box;
  const { db } = venue;
  const billId = await on(box).advances.seated("House paella");
  const card = { method: "card", entry: "reader", tendered: undefined };
  on(box).ok(
    await on(box).advances.cash(billId, "18.90", { ...card, tip: "2.00", addedTip: "2.00" }),
  );
  const giveBack = (applied: number) =>
    db.run(sql`insert into refunds (id, sale_id, tender_id, submission_id, fingerprint, applied_amount,
        reason, requested_by, authorized_by, source, device_id, node_id, method, state, created_at,
        completed_at)
      select ${randomUUID()}, t.sale_id, t.id, ${randomUUID()}, 'elsewhere', ${applied}, 'Extra',
        b.requested_by, b.requested_by, b.source, b.device_id, ${venue.cfg.nodeId}, 'cash', 'completed',
        b.received_at, b.received_at from tenders t join bill_payments b on b.id = t.bill_payment_id`);
  giveBack(200);
  await on(box).reopen(billId);
  await payTip(box, billId, "2.00");
  const excess = () => inTx(venue, async (tx) => excessRefunds(tx).map((row) => row.excess));
  expect(await excess()).toEqual([]);
  giveBack(1790);
  expect(await excess()).toEqual([100]);
});

it.each(kinds)(
  "reports no negative tip when a %s was still waiting at the last copy",
  async (each) => {
    kind = each;
    const old = await provisionOldBox(main.db);
    const { billId, takeOffAndKeep } = await paid(old);
    const now = await takeOverOnCopy(old);
    await takeOffAndKeep(old);
    await close(old, billId);
    await on(old).reopen(billId);
    await add(old, billId, "Small plate");
    await payTip(old, billId, "5.00");
    expect(new Set(await returnedTo(now, old))).toEqual(new Set([true]));
    expect(await watch(now, billId)()).toMatchObject({
      agency: "10.00",
      report: ["10.00", "0.00"],
    });
  },
);

it.each(kinds)("reports no negative tip when a %s was taken after the last copy", async (each) => {
  kind = each;
  const old = await provisionOldBox(main.db);
  const now = await takeOverOnCopy(old);
  const { billId, takeOffAndKeep } = await paid(old);
  await takeOffAndKeep(old);
  await close(old, billId);
  await on(old).reopen(billId);
  await add(old, billId, "Small plate");
  await payTip(old, billId, "5.00");
  expect(new Set(await returnedTo(now, old))).toEqual(new Set([true]));
  const day = { dayCutover: "05:00", cutoverChanges: [], businessDay: venueToday() };
  const { cash } = await inTx(now.venue, (tx) =>
    computeDailyClose(tx, { timeZone: "Europe/Madrid", ...day }),
  );
  expect([cash.tenderTotal, cash.tipTotal]).toEqual(["10.00", "0.00"]);
});

describe.each(kinds)("a tip kept from a %s before the last copy", (each) => {
  beforeEach(() => {
    kind = each;
  });

  it.each(["leaves open", "closes"])(
    "stays usable here when the old box used it on a bill it %s",
    async (end) => {
      const old = await provisionOldBox(main.db);
      const { billId, takeOffAndKeep } = await paid(old);
      await takeOffAndKeep(old);
      await close(old, billId);
      const now = await takeOverOnCopy(old);
      await on(old).reopen(billId);
      await add(old, billId, "Small plate");
      if (end === "leaves open") await add(old, billId, "Small plate");
      await payTip(old, billId, "5.00");
      expect(new Set(await returnedTo(now, old))).toEqual(new Set([true]));
      const look = watch(now, billId);
      const closed = end === "closes";
      const asked = closed ? "5.00" : "0.00";
      const agency = closed ? "10.00" : "5.00";
      expect(await look()).toMatchObject({
        asked,
        tips: "5.00",
        agency,
        report: ["10.00", "5.00"],
      });
      if (!closed) return;
      await on(now).reopen(billId);
      await payTip(now, billId, "5.00");
      const settled = { status: "settled", asked: "0.00", tips: "0.00", agency };
      expect(await look()).toMatchObject({ ...settled, report: ["10.00", "0.00"] });
    },
  );
});

it.each(kinds)("tells managers when the old box refunded the tip used here: %s", async (each) => {
  kind = each;
  const old = await provisionOldBox(main.db);
  const { billId, takeOffAndKeep } = await paid(old);
  await takeOffAndKeep(old);
  const now = await takeOverOnCopy(old);
  await answerNotPaid(now, billId);
  const { payments } = await balance(old, billId);
  on(old).ok(await refundAsManager(old.venue, billId, payments[0]!.id, "0.00", TIP_BACK));
  await add(now, billId, "Small plate");
  await payTip(now, billId, "5.00");
  expect(await excessAlerts(now)).toEqual([]);
  expect(new Set(await returnedTo(now, old))).toEqual(new Set([true]));
  expect(await excessAlerts(now)).toMatchObject([{ amount: "5.00" }]);
});
