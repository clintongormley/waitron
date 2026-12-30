import { randomUUID } from "node:crypto";
import { eq, sql } from "drizzle-orm";
import { beforeEach, describe, expect, it, onTestFinished, vi } from "vitest";
import { invoiceDeliveries, printJobs, printers } from "@waitron/db";
import { seedDepartmentReceipt } from "@waitron/db/testing/seed.js";
import { insertA4Printer } from "@waitron/db/testing/printers.js";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { manifestSets, migrationOptionsFor } from "@waitron/migrations";
import type { BookingDocumentDelivery } from "@waitron/module";
import { decimal } from "@waitron/shared";
import { createDepartment, createServiceZone } from "@waitron/venue-service";
import { bookingAdvanceServices } from "./booking-advance.js";
import * as receiptPrint from "./receipt-print.js";
import type { AdvanceVenue } from "./testing/advance-bills.js";
import { inTx } from "./testing/bill-venue.js";
import { ACME, provisionBookingVenue, venueToday } from "./testing/booked-party.js";
import { setReceiptContact } from "./testing/full-invoice-give-back.js";
import { createTable } from "./testing/live-table.js";
import { testTradingAdmission } from "./testing/trading-admission.js";
import { alertsOf } from "./testing/undelivered-alerts.js";
import { chooseVenuePrinters, receiptPrinter } from "./testing/venue-printing.js";
import "./errors.js";

let at: AdvanceVenue;
const venue = () => at.venue;

useVenueDb({
  resetPerTest: false,
  migrations: migrationOptionsFor(manifestSets(), null),
  timeoutMs: 60_000,
  setup: async (db) => {
    at = await provisionBookingVenue(db);
  },
});

beforeEach(async () => {
  await chooseVenuePrinters(venue(), { receiptPrinterId: null, invoicePrinterId: null });
  await inTx(venue(), async (tx) => {
    await tx.update(printers).set({ active: false });
    await setReceiptContact(tx, "sala@example.test");
  });
});

/** `email` answers each of the box's questions whether it can send, in turn; the last repeats. */
function services(...email: boolean[]) {
  return bookingAdvanceServices(venue().cfg, {
    db: venue().db,
    admission: testTradingAdmission(),
    backend: venue().backend,
    clock: venue().clock,
    invoiceEmailAvailable: () =>
      Promise.resolve((email.length > 1 ? email.shift() : email[0]) ?? false),
  });
}

const choices = (opts: { tableId?: string; email?: boolean } = {}) =>
  inTx(venue(), (tx) =>
    services(opts.email ?? false).readBookingPaymentDelivery(tx, opts.tableId ?? null),
  );

async function record(
  kind: "ticket" | "full",
  delivery: BookingDocumentDelivery | null,
  ...email: boolean[]
): Promise<string> {
  const core = services(...email);
  const { saleId } = await core.withIssuance(venue().db, (tx) =>
    core.issueBookingAdvance(tx, {
      bookingId: randomUUID(),
      tableId: null,
      amount: decimal("40.00"),
      place: "outside_waitron",
      receivedOn: venueToday(),
      bookingDate: venueToday(),
      partySize: 4,
      invoice: kind === "full" ? { kind, recipient: ACME } : { kind },
      delivery,
      operatorId: venue().adminId,
    }),
  );
  return saleId;
}

const officePrinter = (name = "Office") =>
  inTx(venue(), (tx) => insertA4Printer(tx, { name, host: `${randomUUID()}.test` }));

const switchOff = (id: string) =>
  inTx(venue(), (tx) => tx.update(printers).set({ active: false }).where(eq(printers.id, id)));

const print = (printerId: string): BookingDocumentDelivery => ({ medium: "print", printerId });
const EMAIL: BookingDocumentDelivery = { medium: "email", recipient: "ana@example.com" };

const jobsFor = (saleId: string) =>
  inTx(venue(), (tx) =>
    tx
      .select({ printerId: printJobs.printerId, kind: printJobs.kind, status: printJobs.status })
      .from(printJobs)
      .where(eq(printJobs.saleId, saleId)),
  );

const deliveriesOf = (saleId: string) =>
  inTx(venue(), (tx) =>
    tx
      .select({
        medium: invoiceDeliveries.medium,
        status: invoiceDeliveries.status,
        recipient: invoiceDeliveries.recipient,
        printerId: invoiceDeliveries.printerId,
        designation: invoiceDeliveries.designation,
      })
      .from(invoiceDeliveries)
      .where(eq(invoiceDeliveries.saleId, saleId)),
  );

function written() {
  return venue().db.get<{ sales: number; records: number; jobs: number }>(sql`select
    (select count(*) from sales) as sales,
    (select count(*) from verifactu_records) as records,
    (select count(*) from print_jobs) as jobs`);
}

describe("the ways a booking payment's document can go", () => {
  it("offers receipt printers for a receipt and A4 ones too for a full invoice, by name with their paper, leaving out a switched-off printer", async () => {
    const bar = await receiptPrinter(venue());
    const letter = await inTx(venue(), (tx) =>
      insertA4Printer(tx, {
        name: "Annex",
        host: `${randomUUID()}.test`,
        media: "na_letter_8.5x11in",
      }),
    );
    const office = await officePrinter("Office");
    await switchOff((await receiptPrinter(venue())).id);

    const barRow = { id: bar.id, name: bar.name, paper: "80mm", switchedOff: false };
    const [drawer] = await venue()
      .db.select({ id: printers.id, name: printers.name })
      .from(printers)
      .where(eq(printers.hasCashDrawer, true));
    expect(drawer!.name).toBe("Receipt printer");
    expect(await choices()).toEqual({
      drawers: [drawer],
      receipt: { printers: [barRow], startsOn: bar.id },
      invoice: {
        printers: [
          { id: letter, name: "Annex", paper: "letter", switchedOff: false },
          barRow,
          { id: office, name: "Office", paper: "a4", switchedOff: false },
        ],
        startsOn: null,
      },
      emailAvailable: false,
    });
  });

  it("starts on the venue's own printer for that document, offered there though switched off", async () => {
    const own = await receiptPrinter(venue());
    const other = await receiptPrinter(venue());
    const office = await officePrinter();
    await chooseVenuePrinters(venue(), { receiptPrinterId: own.id, invoicePrinterId: office });
    await switchOff(own.id);

    const { receipt, invoice } = await choices();

    expect(receipt.startsOn).toBe(own.id);
    expect(new Map(receipt.printers.map((p) => [p.id, p.switchedOff]))).toEqual(
      new Map([
        [own.id, true],
        [other.id, false],
      ]),
    );
    expect(invoice.startsOn).toBe(office);
    expect(invoice.printers.map((p) => p.id).sort()).toEqual([other.id, office].sort());
  });

  it("reads no venue printer when the venue's choice cannot be read", async () => {
    const only = await receiptPrinter(venue());
    await chooseVenuePrinters(venue(), { receiptPrinterId: only.id, invoicePrinterId: null });
    await venue().db.run(sql`update settings set version = 99 where module = 'venue_printers'`);
    const warned = vi.spyOn(console, "warn").mockImplementation(() => {
      throw new Error("log down");
    });
    try {
      expect((await choices()).receipt).toMatchObject({
        printers: [{ id: only.id }],
        startsOn: only.id,
      });
      expect(warned).toHaveBeenCalledExactlyOnceWith("receipt.optional_read_failed", {
        operation: "readVenuePrinters",
        code: "settings.invalid",
      });
    } finally {
      warned.mockRestore();
      await venue().db.run(sql`update settings set version = 1 where module = 'venue_printers'`);
    }
  });

  it("offers email when the box can send it and the booking's department has a contact address", async () => {
    await inTx(venue(), (tx) => setReceiptContact(tx, ""));
    const terraceTable = await inTx(venue(), async (tx) => {
      const department = await createDepartment(tx, { name: "Terrace", tradingName: "Patio" });
      const zone = await createServiceZone(tx, { name: "Terrace", departmentId: department.id });
      await seedDepartmentReceipt(tx, department.id, {
        operationDescription: "Restaurante",
        email: "terrace@example.test",
      });
      return (await createTable(tx, { label: "T-1", zoneId: zone.id })).id;
    });

    expect((await choices({ tableId: terraceTable, email: true })).emailAvailable).toBe(true);
    expect((await choices({ tableId: terraceTable, email: false })).emailAvailable).toBe(false);
    expect((await choices({ email: true })).emailAvailable).toBe(false);
  });
});

describe("Record a payment sends the document the way staff chose", () => {
  it("prints a receipt once on the chosen printer, not the venue's, and opens no drawer", async () => {
    const own = await receiptPrinter(venue(), true);
    const chosen = await receiptPrinter(venue(), true);
    await chooseVenuePrinters(venue(), { receiptPrinterId: own.id, invoicePrinterId: null });

    const saleId = await record("ticket", print(chosen.id));

    const jobs = await inTx(venue(), (tx) =>
      tx.select({ printerId: printJobs.printerId, kind: printJobs.kind }).from(printJobs),
    );
    expect(jobs.filter(({ printerId }) => [own.id, chosen.id].includes(printerId))).toEqual([
      { printerId: chosen.id, kind: "document" },
    ]);
    expect(await jobsFor(saleId)).toHaveLength(1);
  });

  it("prints a full invoice on the chosen A4 printer", async () => {
    const own = await receiptPrinter(venue());
    const office = await officePrinter();
    await chooseVenuePrinters(venue(), { receiptPrinterId: null, invoicePrinterId: own.id });

    const saleId = await record("full", print(office));

    expect(await deliveriesOf(saleId)).toMatchObject([
      { medium: "a4", status: "queued", printerId: office },
    ]);
    expect((await jobsFor(saleId)).map(({ printerId }) => printerId)).toEqual([office]);
  });

  it.each(["ticket", "full"] as const)(
    "emails a %s to the typed address as its original, and prints nothing",
    async (kind) => {
      const own = await receiptPrinter(venue());
      await chooseVenuePrinters(venue(), { receiptPrinterId: own.id, invoicePrinterId: own.id });

      const saleId = await record(kind, EMAIL, true);

      expect(await deliveriesOf(saleId)).toEqual([
        {
          medium: "email",
          status: "queued",
          recipient: "ana@example.com",
          printerId: null,
          designation: "original",
        },
      ]);
      expect(await jobsFor(saleId)).toEqual([]);
    },
  );

  it.each([
    ["an A4 printer for a receipt", "ticket", () => officePrinter()],
    ["an unknown printer", "ticket", async () => randomUUID()],
    [
      "a switched-off printer that is not the venue's",
      "full",
      async () => {
        const { id } = await receiptPrinter(venue());
        await switchOff(id);
        return id;
      },
    ],
  ] as const)("refuses %s and files nothing", async (_, kind, printer) => {
    const printerId = await printer();
    const before = written();

    await expect(record(kind, print(printerId), true)).rejects.toMatchObject({
      code: "invoice_delivery.printer_invalid",
      params: { field: "delivery.printerId" },
    });

    expect(written()).toEqual(before);
  });

  it("refuses email that cannot be sent now and files nothing", async () => {
    const before = written();

    await expect(record("ticket", EMAIL, false)).rejects.toMatchObject({
      code: "invoice_delivery.email_unavailable",
      params: { field: "delivery.recipient" },
    });

    expect(written()).toEqual(before);
  });

  it.each(["ticket", "full"] as const)(
    "files the payment and lists its document when the print of a %s queues nothing",
    async (kind) => {
      const { id } = await receiptPrinter(venue());
      const queue = vi
        .spyOn(receiptPrint, "enqueueOriginalReceipt")
        .mockResolvedValueOnce("not_queued");
      onTestFinished(() => queue.mockRestore());

      const saleId = await record(kind, print(id));

      expect(queue).toHaveBeenCalledTimes(1);
      expect(await jobsFor(saleId)).toEqual([]);
      expect(await alertsOf(venue(), saleId)).toEqual(["failed"]);
    },
  );

  it("files the payment and lists its receipt when email stops working after the check", async () => {
    const warned = vi.spyOn(console, "warn").mockImplementation(() => {});
    const saleId = await record("ticket", EMAIL, true, false).finally(() => warned.mockRestore());

    expect(await deliveriesOf(saleId)).toMatchObject([
      { medium: "email", status: "failed", recipient: "ana@example.com" },
    ]);
    expect(await alertsOf(venue(), saleId)).toEqual(["failed"]);
  });
});
