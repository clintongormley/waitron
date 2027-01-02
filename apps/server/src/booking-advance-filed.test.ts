import { createHash, randomUUID } from "node:crypto";
import { eq, sql } from "drizzle-orm";
import { afterAll, beforeAll, expect, it, vi } from "vitest";
import { departments, devices, floorZones, printJobs, readVenueClock } from "@waitron/db";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { startManagementSession } from "@waitron/identity";
import { manifestSets, migrationOptionsFor } from "@waitron/migrations";
import { computeDailyClose } from "@waitron/reporting";
import { addDay, saleId as brandSaleId, timeZoneOffsetMinutes } from "@waitron/shared";
import { createDepartment } from "@waitron/venue-service";
import {
  filedInvoiceOf,
  filedInvoiceXml,
  filedInvoicesOf,
} from "@waitron/fiscal-verifactu/test/invoice-records.js";
import { printed, spanish, type AdvanceVenue } from "./testing/advance-bills.js";
import { cashPayment, inTx, refundAsManager, send, type Answer } from "./testing/bill-venue.js";
import { bookedParty, issueBookingPayment, venueToday } from "./testing/booked-party.js";
import { bookingPaymentCredit } from "./testing/booking-payment-credit.js";
import {
  dayCloseReopenedSteps,
  provisionDayCloseVenue,
} from "./testing/day-close-reopened-steps.js";
import { commandNames, printedLines } from "./testing/decode-ticket.js";
import { pressClose } from "./testing/exactly-paid-fixture.js";
import { adminSessionOf, fileCorrectiveOf } from "./testing/invoice-correction.js";
import { chooseVenuePrinters, receiptPrinter } from "./testing/venue-printing.js";

const PINNED: string[] = [
  "A/1 | F2 | 20.00 | 21-12-2026 | same day | 10.00% 18.18+1.82 | 1 printed | xml b685136f5c85 | paper 7e8e659c51e4 | jobs 0816b39f5e61",
  "F/1 | F1 | 100.00 | 21-12-2026 | same day | 10.00% 90.91+9.09 | 1 printed | xml ce6b4f8ef938 | paper 474cc19c5142 | jobs facf28a13234",
  "A/2 | F2 | 5.00 | 21-12-2026 | same day | 10.00% 4.55+0.45 | 1 printed | xml e5bc55becc3c | paper 350f9149217a | jobs a5e6e8abacc4",
  "F/2 | F1 | 6.00 | 21-12-2026 | 18-12-2026 | 10.00% 5.45+0.55 | 1 printed | xml 4d9a03970f58 | paper 32732742ad38 | jobs c8b12164d24f",
  "A/3 | F2 | 4.00 | 21-12-2026 | 18-12-2026 | 10.00% 3.64+0.36 | 1 printed | xml 1cf7bba8034c | paper 11a9a00d7ee4 | jobs 00f2fb0e81fd",
  "A/4 | F2 | 15.00 | 21-12-2026 | same day | 10.00% 13.64+1.36 | 1 printed | xml 846414713e7b | paper fc6a2bccea3f | jobs 796705869c23",
  "F/3 | F1 | 17.00 | 21-12-2026 | same day | 10.00% 15.45+1.55 | 1 printed | xml 0e2e1b5b3352 | paper b1302682d60f | jobs e191588696c8",
  "A/5 | F2 | 20.00 | 21-12-2026 | same day | 10.00% 18.18+1.82 | 1 printed | xml 4abdfefb8235 | paper f4bd763201f8 | jobs 3b1c2a34d540",
  "F/4 | F1 | 20.00 | 21-12-2026 | same day | 10.00% 18.18+1.82 | 1 printed | xml fdaf13a37fe8 | paper d5b0c5eb6dbb | jobs 42d70a160d61",
  "A/6 | F2 | 40.00 | 21-12-2026 | same day | 10.00% 36.36+3.64 | 1 printed | xml c720c07a368b | paper ac999f027295 | jobs e3dd5a69aeb8",
  "A/7 | F2 | 4.00 | 21-12-2026 | same day | 10.00% 3.64+0.36 | 1 printed | xml fe8d704a30f7 | paper 38c89015b561 | jobs 5e01c3613b39",
  "R/1 | R5 | 25.00 | 21-12-2026 | same day | 10.00% 22.72+2.28 | corrects A/6 | 1 printed | xml 7c8e702e718c | paper eb685aee85f6 | jobs aa73c2bc141a",
  "A/8 | F2 | 10.00 | 22-12-2026 | same day | 10.00% 9.09+0.91 | 1 printed | xml c28d56635137 | paper c4e001c71789 | jobs 7d1d54fee214",
  "F/5 | F1 | 16.50 | 22-12-2026 | same day | 10.00% 15.00+1.50 | 1 printed | xml 4a5cf139fcdd | paper 2f6573cd8fd8 | jobs d486421466ff",
  "A/9 | F2 | 18.50 | 22-12-2026 | same day | 10.00% -3.18+-0.32 & 21.00% 18.18+3.82 | 1 printed | xml 4ac9c28d9b13 | paper f366e545c5be | jobs 41143ea7c7e1",
  "A/10 | F2 | 8.00 | 22-12-2026 | same day | 10.00% 7.27+0.73 | 1 printed | xml e59ab2b87c0b | paper 3fe6c0c14d58 | jobs f8e850c7af5a",
  "A/11 | F2 | 2.00 | 22-12-2026 | same day | 10.00% 1.81+0.19 | 1 printed | xml 81bc8b2cb018 | paper f1e24e67cd52 | jobs f5c3f57fa5b2",
  "R/2 | R5 | -15.00 | 22-12-2026 | 21-12-2026 | 10.00% -13.64+-1.36 | corrects A/4 | 1 printed | xml da6961caf612 | paper e38c604af22c | jobs 63a9f9b48982",
  "FR/1 | R1 | -17.00 | 22-12-2026 | 21-12-2026 | 10.00% -15.45+-1.55 | corrects F/3 | 1 printed | xml c03ecf89a206 | paper 8bfd428fb844 | jobs aec5df53cd00",
  "A/12 | F2 | 47.00 | 22-12-2026 | same day | 10.00% 42.73+4.27 | 1 printed | xml 9cd5346d08e7 | paper 0fb87030d877 | jobs c6b649856ea4",
  "A/13 | F2 | 0.00 | 22-12-2026 | same day | 10.00% 0.00+0.00 | 1 printed | xml 502cc301ff7e | paper 98c5ebbf23df | jobs f1e52ebaf6f3",
  "A/14 | F2 | 0.00 | 22-12-2026 | same day | 10.00% 0.00+0.00 | 1 printed | xml ab549faed51e | paper e3f6866ce55c | jobs 688e796f09bd",
  "R/3 | R5 | 11.00 | 22-12-2026 | 21-12-2026 | 10.00% 10.00+1.00 | corrects A/5 | 1 printed | xml 2b2d5d1e1e47 | paper add42927c3e8 | jobs 782bfbe75e33",
  "R/4 | R5 | 0.00 | 22-12-2026 | same day | 10.00% 0.00+0.00 | corrects A/13 | 1 printed | xml 0ee64f7dd856 | paper 4768f3a4141e | jobs 49623201df08",
  "FR/2 | R1 | 11.00 | 22-12-2026 | 21-12-2026 | 10.00% 10.00+1.00 | corrects F/4 | 1 printed | xml b22cbe20e284 | paper 842db3964008 | jobs b52a4b5578b5",
  "R/5 | R5 | 0.00 | 22-12-2026 | same day | 10.00% 0.00+0.00 | corrects A/14 | 1 printed | xml 1c8592d67d43 | paper bd839fca5db0 | jobs e9769195d9f1",
  "A/15 | F2 | 2.00 | 22-12-2026 | same day | 10.00% 1.81+0.19 | 1 printed | xml d5d8bece290c | paper 0cee43bd84ff | jobs 5d1ce3841f1c",
  "A/16 | F2 | 6.50 | 23-12-2026 | same day | 4.00% 15.87+0.63 & 10.00% -9.09+-0.91 | 1 printed | xml ee35359a7583 | paper 670d769182ad | jobs 14da0be1f0a4",
  "A/17 | F2 | 0.00 | 23-12-2026 | same day | 4.00% 15.87+0.63 & 10.00% -15.00+-1.50 | 1 printed | xml 9f5c968ec68a | paper 0be9f70b45ad | jobs ef63687564db",
];

const RATE_CHANGES_ON = "2026-12-23";

vi.mock("@waitron/country-packs", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@waitron/country-packs")>();
  return {
    ...actual,
    vatRatesFor: (...area: Parameters<typeof actual.vatRatesFor>) => {
      const rates = actual.vatRatesFor(...area);
      const dineIn = [
        { from: null, rate: "10.00" },
        { from: RATE_CHANGES_ON, rate: "4.00" },
      ];
      return rates && { ...rates, dineIn };
    },
  };
});

let at: AdvanceVenue;
let admin = "";
let drawer = "";
useVenueDb({
  resetPerTest: false,
  migrations: migrationOptionsFor(manifestSets(), null),
  timeoutMs: 60_000,
  setup: async (db) => {
    at = await provisionDayCloseVenue(db);
    // The test venue's clock takes its offset from the machine's time zone.
    const { clock } = at.venue;
    const now = clock.now.bind(clock);
    clock.now = () => {
      const reading = now();
      const offsetMinutes = timeZoneOffsetMinutes("Europe/Madrid", reading.instant);
      return { ...reading, offsetMinutes };
    };
    const { id } = await receiptPrinter(at.venue, true, "Till printer");
    drawer = id;
    await chooseVenuePrinters(at.venue, { receiptPrinterId: id, invoicePrinterId: id });
    db.update(devices).set({ cashDrawerPrinterId: id }).run();
    const login = { method: "password", personId: at.venue.adminId } as const;
    admin = (await inTx(at.venue, (tx) => startManagementSession(tx, login))).token;
  },
});
beforeAll(() => void vi.setSystemTime(new Date("2026-12-21T11:30:00Z")));
afterAll(() => void vi.useRealTimers());

const venue = () => at.venue;
const { settled, advances, onAdvance } = dayCloseReopenedSteps(() => at);
const { credit } = bookingPaymentCredit(venue, () => admin);

const minuteLater = () => vi.setSystemTime(new Date(Date.now() + 60_000));
const ok = (answer: Answer): void => {
  expect(answer.status, JSON.stringify(answer.json)).toBe(200);
  minuteLater();
};

type Party = Awaited<ReturnType<typeof bookedParty>>;
type Recorded = Parameters<typeof bookedParty>[2];

async function booked(dishes: string[], amount: string, more: Recorded = {}): Promise<Party> {
  const party = await bookedParty(at, "Set dinner", {
    dishes,
    amount,
    invoice: "ticket",
    place: drawer,
    contactName: "Bo Li",
    ...more,
  });
  minuteLater();
  return party;
}
const outsideFull = { invoice: "full", place: "outside_waitron" } as const;

/** Puts a booking's payment on the bill, which then shows it paid `applied`. */
const seat = async (
  { billId }: Party,
  advanceSaleId: string,
  applied: string,
  left: { left?: string } = {},
) => {
  const seated = await send(
    venue().app,
    venue().cookie,
    "POST",
    `/api/working-orders/${billId}/booking-payments`,
    { submissionId: randomUUID(), advanceSaleId },
  );
  expect(seated.json.payments).toContainEqual(
    expect.objectContaining({ saleId: advanceSaleId, applied, ...left }),
  );
  ok(seated);
};
/** Prints on paper every receipt not printed yet. */
const printTheRest = async () => {
  const unprinted = sql`select id from sales s where not exists (select 1 from print_jobs j where j.sale_id = s.id) order by rowid`;
  for (const { id } of venue().db.all<{ id: string }>(unprinted))
    ok(await send(venue().app, venue().cookie, "POST", `/api/transactions/${id}/reprint`, {}));
};
const payCash = async ({ billId }: Party, amount: string) =>
  ok(await cashPayment(venue(), venue().cookie, billId, amount));
const close = async ({ billId }: Party) => ok(await pressClose(venue(), venue().cookie, billId));

/** Reopens the paid bill, takes `dish` off, gives `amount` back from its first payment (the
 * booking's) the way it was paid, and closes the bill again. */
async function reopenAndRefund({ billId }: Party, dish: string, amount: string, outside = false) {
  await onAdvance.reopen(billId);
  minuteLater();
  await onAdvance.cancel(billId, dish);
  minuteLater();
  const { payments } = await onAdvance.balance(billId);
  ok(
    await refundAsManager(venue(), billId, payments[0]!.id, amount, {
      overpaid: true,
      ...(outside && { outside: true as const, outsideNote: "TX" }),
    }),
  );
  ok(await onAdvance.close(billId));
}

// Order numbers are left out: recording a booking's payment may use one up. Tables are named at random.
const ORDER_NUMBER = new RegExp(` *\\b${spanish.order} \\d+`, "g");
const steady = (text: string) =>
  text.replace(ORDER_NUMBER, " ORDER").replace(/\bB-[0-9a-f]{8}/g, "TABLE");
const digest = (text: string) => createHash("sha256").update(text).digest("hex").slice(0, 12);

/** Every receipt filed so far: one line of its figures and a digest of its whole filed XML, its
 * printed paper and the print jobs stored for it; and the texts those digests are of. */
async function receipts() {
  const { db } = venue();
  const lines: string[] = [];
  const texts: string[] = [];
  for (const { id } of db.all<{ id: string }>(sql`select id from sales order by rowid`)) {
    const filed = filedInvoiceOf(db, id);
    expect(filedInvoicesOf(db, id, new Date())[0]!.errors, filed.number).toEqual([]);
    const jobs = (await db.select().from(printJobs).where(eq(printJobs.saleId, id))).map((job) =>
      [
        job.kind,
        job.receiptCopy,
        commandNames(job.payload).join(),
        ...printedLines(job.payload),
      ].join("\n"),
    );
    const parts = {
      xml: filedInvoiceXml(db, id),
      paper: steady(printed(await advances.readTicket(id)).join("\n")),
      jobs: steady(jobs.join("\n")),
    };
    const figures = [
      filed.number,
      filed.kind,
      filed.total,
      filed.issuedOn,
      filed.operationDate ?? "same day",
      filed.breakdown.map(({ rate, base, vat }) => `${rate}% ${base}+${vat}`).join(" & "),
      filed.corrects.map(({ number }) => `corrects ${number}`).join(),
      `${jobs.length} printed`,
    ];
    const digests = Object.entries(parts).map(([part, text]) => `${part} ${digest(text)}`);
    lines.push([...figures, ...digests].filter(Boolean).join(" | "));
    texts.push([lines.at(-1), ...Object.values(parts)].join("\n"));
  }
  return { lines, texts };
}

const dayReport = (businessDay: string) =>
  inTx(venue(), async (tx) => {
    const { timeZone, dayCutover, cutoverChanges } = await readVenueClock(tx);
    const nodeIds = [venue().cfg.nodeId];
    return computeDailyClose(tx, { nodeIds, businessDay, timeZone, dayCutover, cutoverChanges });
  });

it("files, prints and queues the receipts of booking payments and their meals", async () => {
  const firstDay = venueToday();
  const twoRates = await booked(["Burger", "Bottle of wine"], "20.00", { dining: "takeaway" });
  const discounted = await booked(["Tasting menu"], "100.00", outsideFull);
  const threePayments = await booked(["Salad", "Side"], "5.00", { place: "outside_waitron" });
  const { bookingId, tableId } = threePayments;
  const late = { bookingId, tableId, day: addDay(firstDay, -3) };
  const lateFull = { invoice: "full", place: drawer, amount: "6.00" } as const;
  const lateFullSale = await issueBookingPayment(at, late, lateFull);
  minuteLater();
  const lateOutsideSale = await issueBookingPayment(at, late, {
    invoice: "ticket",
    amount: "4.00",
  });
  minuteLater();
  const noShow = await booked(["Side"], "15.00");
  const givenBack = await booked(["Side"], "17.00", outsideFull);
  const refundedCash = await booked(["Salad", "Soup bowl"], "20.00");
  const refundedOutside = await booked(["Salad", "Soup bowl"], "20.00", outsideFull);
  const corrected = await booked(["Grill for two"], "40.00");
  const otherDepartment = await booked(["Side"], "4.00");
  await fileCorrectiveOf(
    venue(),
    brandSaleId(corrected.advanceSaleId),
    "15.00",
    await adminSessionOf(venue()),
  );
  const firstDayReport = await dayReport(firstDay);

  vi.setSystemTime(new Date("2026-12-22T11:30:00Z"));
  const rateChanged = await booked(["Burger"], "10.00");
  const rateChangedFull = await booked(["Burger"], "16.50", outsideFull);
  await seat(twoRates, twoRates.advanceSaleId, "20.00");
  await payCash(twoRates, "18.50");
  await seat(discounted, discounted.advanceSaleId, "100.00");
  ok(await settled.discountDish(discounted.billId, "Tasting menu", "12.00"));
  await payCash(discounted, "8.00");
  await seat(threePayments, threePayments.advanceSaleId, "5.00");
  await seat(threePayments, lateFullSale, "6.00");
  await seat(threePayments, lateOutsideSale, "4.00");
  await payCash(threePayments, "2.00");
  await credit([noShow.advanceSaleId]);
  minuteLater();
  await credit([givenBack.advanceSaleId], { outcome: "given_back" });
  minuteLater();
  await seat(corrected, corrected.advanceSaleId, "40.00", { left: "25.00" });
  await payCash(corrected, "47.00");
  for (const party of [refundedCash, refundedOutside]) {
    await seat(party, party.advanceSaleId, "20.00");
    await close(party);
  }
  await reopenAndRefund(refundedCash, "Soup bowl", "9.00");
  await reopenAndRefund(refundedOutside, "Soup bowl", "9.00", true);
  await inTx(venue(), async (tx) => {
    const bar = await createDepartment(tx, { name: "Bar" });
    const served = { operationDescription: "Bar food" };
    await tx.update(departments).set(served).where(eq(departments.id, bar.id));
    await tx.update(floorZones).set({ departmentId: bar.id });
  });
  await seat(otherDepartment, otherDepartment.advanceSaleId, "4.00");
  await payCash(otherDepartment, "2.00");

  vi.setSystemTime(new Date(`${RATE_CHANGES_ON}T11:30:00Z`));
  await seat(rateChanged, rateChanged.advanceSaleId, "10.00");
  await payCash(rateChanged, "6.50");
  await seat(rateChangedFull, rateChangedFull.advanceSaleId, "16.50");
  await close(rateChangedFull);
  await printTheRest();

  const { lines, texts } = await receipts();
  const changed = lines.flatMap((line, i) => (line === PINNED[i] ? [] : [texts[i]])).join("\n\n");
  expect(lines, changed).toEqual(PINNED);
  expect(await dayReport(firstDay)).toEqual(firstDayReport);
  expect(firstDayReport.departmentTakings).toMatchObject([
    {
      departmentName: "Main room",
      byMethod: [
        { method: "cash", amount: "105.00" },
        { method: "outside_waitron", amount: "146.00" },
      ],
    },
  ]);
}, 120_000);
