import { randomUUID } from "node:crypto";
import { eq, inArray } from "drizzle-orm";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { devices, invoiceDeliveries, printJobs, printers, sales } from "@waitron/db";
import { insertA4Printer } from "@waitron/db/testing/printers.js";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { startManagementSession } from "@waitron/identity";
import { manifestSets, migrationOptionsFor } from "@waitron/migrations";
import { MAX_DELIVERY_ATTEMPTS, PRINT_RETRY_MAX_WAIT_MS, updatePrinter } from "@waitron/printing";
import type { CorrectiveGoes } from "@waitron/module";
import { bookingAdvanceServices } from "./booking-advance.js";
import { reprintJobOn } from "./print-job-reprint.js";
import { deletePrinter } from "./printer-delete.js";
import { enqueueOriginalReceipt } from "./receipt-print.js";
import { advanceBills, type AdvanceVenue } from "./testing/advance-bills.js";
import { inTx, seatedWith, send, takeCashContribution } from "./testing/bill-venue.js";
import { bookedParty, provisionBookingVenue } from "./testing/booked-party.js";
import { setReceiptContact } from "./testing/full-invoice-give-back.js";
import { testTradingAdmission } from "./testing/trading-admission.js";
import { alertsOf } from "./testing/undelivered-alerts.js";
import {
  addPrintAgent,
  chooseVenuePrinters,
  claimJobs,
  printNextJob,
  receiptPrinter,
} from "./testing/venue-printing.js";
import "./errors.js";

vi.mock("./receipt-print.js", async (importOriginal) => {
  const actual = await importOriginal<typeof import("./receipt-print.js")>();
  return { ...actual, enqueueOriginalReceipt: vi.fn(actual.enqueueOriginalReceipt) };
});

let at: AdvanceVenue;
let adminSession: string;
const venue = () => at.venue;

useVenueDb({
  resetPerTest: false,
  migrations: migrationOptionsFor(manifestSets(), null),
  timeoutMs: 60_000,
  setup: async (db) => {
    at = await provisionBookingVenue(db);
    await inTx(at.venue, (tx) => setReceiptContact(tx, "sala@example.test"));
    adminSession = (
      await inTx(at.venue, (tx) =>
        startManagementSession(tx, { method: "password", personId: at.venue.adminId }),
      )
    ).token;
  },
});

beforeEach(async () => {
  vi.mocked(enqueueOriginalReceipt).mockClear();
  await chooseVenuePrinters(venue(), { receiptPrinterId: null, invoicePrinterId: null });
});

function services(opts: { email?: boolean } = {}) {
  return bookingAdvanceServices(venue().cfg, {
    admission: testTradingAdmission(),
    backend: venue().backend,
    clock: venue().clock,
    invoiceEmailAvailable: () => Promise.resolve(opts.email ?? true),
  });
}

async function a4Printer(): Promise<string> {
  return inTx(venue(), (tx) =>
    insertA4Printer(tx, { name: "Office", host: `${randomUUID()}.test` }),
  );
}

const jobsFor = (saleIds: string[]) =>
  inTx(venue(), (tx) =>
    tx
      .select({ printerId: printJobs.printerId, kind: printJobs.kind, status: printJobs.status })
      .from(printJobs)
      .where(inArray(printJobs.saleId, saleIds)),
  );

const allJobsOn = (printerId: string) =>
  inTx(venue(), (tx) =>
    tx
      .select({ kind: printJobs.kind, saleId: printJobs.saleId })
      .from(printJobs)
      .where(eq(printJobs.printerId, printerId)),
  );

const deliveriesOf = (saleId: string) =>
  inTx(venue(), (tx) =>
    tx
      .select({
        medium: invoiceDeliveries.medium,
        status: invoiceDeliveries.status,
        printerId: invoiceDeliveries.printerId,
        designation: invoiceDeliveries.designation,
      })
      .from(invoiceDeliveries)
      .where(eq(invoiceDeliveries.saleId, saleId)),
  );

function emailPayment(saleId: string, recipient: string) {
  const core = services();
  return core.withIssuance(venue().db, (tx) =>
    core.emailBookingAdvance(tx, saleId, {
      requestKey: randomUUID(),
      personId: venue().adminId,
      recipient,
    }),
  );
}

async function credit(
  saleIds: string[],
  outcome: "kept" | "given_back" = "kept",
  opts: { email?: boolean } = {},
) {
  const core = services(opts);
  const described = await inTx(venue(), (tx) => core.describeAdvances(tx, saleIds));
  const payments = described.flatMap(({ saleId, left, invoiceNumber }) =>
    left === null ? [] : [{ saleId, amount: left, invoiceNumber }],
  );
  return core.withIssuance(venue().db, (tx) =>
    core.creditBookingAdvances(tx, {
      saleIds,
      payments,
      outcome,
      authz: { managementSessionId: adminSession },
      personId: venue().adminId,
    }),
  );
}

describe("a booking payment sent to the venue's printer", () => {
  it("a receipt queues one print job on the venue's receipt printer and no drawer job, though it has a drawer", async () => {
    const printer = await receiptPrinter(venue(), true);
    await chooseVenuePrinters(venue(), { receiptPrinterId: printer.id, invoicePrinterId: null });

    const party = await bookedParty(at, "Set dinner", { invoice: "ticket", amount: "40.00" });

    expect(await jobsFor([party.advanceSaleId])).toEqual([
      { printerId: printer.id, kind: "document", status: "queued" },
    ]);
    expect(await allJobsOn(printer.id)).toEqual([
      { kind: "document", saleId: party.advanceSaleId },
    ]);
  });

  it("a full invoice queues one print job on a receipt-kind invoice printer", async () => {
    const printer = await receiptPrinter(venue());
    await chooseVenuePrinters(venue(), { receiptPrinterId: null, invoicePrinterId: printer.id });

    const party = await bookedParty(at, "Set dinner");

    expect(await jobsFor([party.advanceSaleId])).toEqual([
      { printerId: printer.id, kind: "document", status: "queued" },
    ]);
  });

  it("a full invoice goes to an A4 invoice printer", async () => {
    const office = await a4Printer();
    await chooseVenuePrinters(venue(), { receiptPrinterId: null, invoicePrinterId: office });

    const party = await bookedParty(at, "Set dinner");

    expect(await deliveriesOf(party.advanceSaleId)).toMatchObject([
      { medium: "a4", status: "queued", printerId: office },
    ]);
  });

  it("with none set, nothing prints and the receipt and the full invoice are listed as not delivered", async () => {
    const ticket = await bookedParty(at, "Set dinner", { invoice: "ticket", amount: "40.00" });
    const full = await bookedParty(at, "Set dinner");

    expect(await jobsFor([ticket.advanceSaleId, full.advanceSaleId])).toEqual([]);
    expect(await deliveriesOf(ticket.advanceSaleId)).toMatchObject([
      { medium: "receipt", status: "failed" },
    ]);
    expect(await deliveriesOf(full.advanceSaleId)).toMatchObject([
      { medium: "receipt", status: "failed" },
    ]);
  });

  it("a listed receipt a bill has since taken off is emailed from Find a bill as the original", async () => {
    const { billId, advanceSaleId } = await bookedParty(at, "Set dinner", {
      invoice: "ticket",
      amount: "40.00",
    });
    expect(await alertsOf(venue(), advanceSaleId)).toEqual(["failed"]);
    const app = venue().appWith({ invoiceEmailAvailable: () => Promise.resolve(true) });
    const email = () =>
      send(app, venue().cookie, "POST", `/api/transactions/${advanceSaleId}/deliveries`, {
        medium: "email",
        recipient: "ana@example.test",
        requestKey: randomUUID(),
      });
    expect((await email()).json.code).toBe("invoice_delivery.full_invoice_required");
    const taken = await send(
      app,
      venue().cookie,
      "POST",
      `/api/working-orders/${billId}/booking-payments`,
      { submissionId: randomUUID(), advanceSaleId },
    );
    expect(taken.status, JSON.stringify(taken.json)).toBe(200);

    expect(await email()).toMatchObject({
      status: 200,
      json: { medium: "email", designation: "original", status: "queued" },
    });
    expect(await alertsOf(venue(), advanceSaleId)).toEqual([]);
  });

  it("a listed receipt a bill has since taken off first prints from Find a bill as the original", async () => {
    const { billId, advanceSaleId } = await bookedParty(at, "Set dinner", {
      invoice: "ticket",
      amount: "40.00",
    });
    const taken = await send(
      venue().app,
      venue().cookie,
      "POST",
      `/api/working-orders/${billId}/booking-payments`,
      { submissionId: randomUUID(), advanceSaleId },
    );
    expect(taken.status, JSON.stringify(taken.json)).toBe(200);
    const { id: printerId } = await receiptPrinter(venue());
    const till = eq(devices.id, venue().deviceId);
    const [before] = await inTx(venue(), (tx) => tx.select().from(devices).where(till));
    await inTx(venue(), (tx) =>
      tx.update(devices).set({ receiptPrinterId: printerId }).where(till),
    );
    try {
      const path = `/api/transactions/${advanceSaleId}/reprint`;
      expect((await send(venue().app, venue().cookie, "POST", path, {})).status).toBe(200);
    } finally {
      await inTx(venue(), (tx) =>
        tx.update(devices).set({ receiptPrinterId: before!.receiptPrinterId }).where(till),
      );
    }

    expect(
      await venue()
        .db.select({ printerId: printJobs.printerId, copy: printJobs.receiptCopy })
        .from(printJobs)
        .where(eq(printJobs.saleId, advanceSaleId)),
    ).toEqual([{ printerId, copy: false }]);
  });

  it("with a printer deleted after it was chosen, nothing prints and the receipt is listed as not delivered", async () => {
    const printer = await receiptPrinter(venue());
    await chooseVenuePrinters(venue(), { receiptPrinterId: printer.id, invoicePrinterId: null });
    await inTx(venue(), (tx) =>
      tx
        .update(printers)
        .set({ deletedAt: new Date().toISOString(), active: false })
        .where(eq(printers.id, printer.id)),
    );

    const party = await bookedParty(at, "Set dinner", { invoice: "ticket", amount: "40.00" });

    expect(await jobsFor([party.advanceSaleId])).toEqual([]);
    expect(await deliveriesOf(party.advanceSaleId)).toMatchObject([
      { medium: "receipt", status: "failed" },
    ]);
  });

  it("a print step that throws leaves the payment filed, no print job, and the receipt listed as not delivered", async () => {
    const printer = await receiptPrinter(venue());
    await chooseVenuePrinters(venue(), { receiptPrinterId: printer.id, invoicePrinterId: null });
    vi.mocked(enqueueOriginalReceipt).mockImplementationOnce(async (tx, ...rest) => {
      const actual =
        await vi.importActual<typeof import("./receipt-print.js")>("./receipt-print.js");
      await actual.enqueueOriginalReceipt(tx, ...rest);
      throw new Error("printer exploded");
    });
    const warned = vi.spyOn(console, "warn").mockImplementation(() => {});

    const party = await bookedParty(at, "Set dinner", {
      invoice: "ticket",
      amount: "40.00",
    }).finally(() => warned.mockRestore());

    expect(vi.mocked(enqueueOriginalReceipt)).toHaveBeenCalledTimes(1);
    expect(await jobsFor([party.advanceSaleId])).toEqual([]);
    expect(await deliveriesOf(party.advanceSaleId)).toMatchObject([
      { medium: "receipt", status: "failed" },
    ]);
  });

  it("Email refuses while the print waits, and once printed sends a copy", async () => {
    const printer = await receiptPrinter(venue());
    await chooseVenuePrinters(venue(), { receiptPrinterId: printer.id, invoicePrinterId: null });
    const party = await bookedParty(at, "Set dinner", { invoice: "ticket", amount: "40.00" });

    await expect(emailPayment(party.advanceSaleId, "ana@example.com")).rejects.toMatchObject({
      code: "invoice_delivery.active",
    });
    await inTx(venue(), (tx) =>
      tx.update(printJobs).set({ status: "done" }).where(eq(printJobs.saleId, party.advanceSaleId)),
    );
    await emailPayment(party.advanceSaleId, "ana@example.com");

    expect(
      (await deliveriesOf(party.advanceSaleId)).filter(({ medium }) => medium === "email"),
    ).toMatchObject([{ status: "queued", designation: "duplicate" }]);
  });
});

describe("Keep and Give it back print the correction on the venue's printers", () => {
  it.each(["kept", "given_back"] as const)(
    "%s: a receipt whose original was emailed is emailed, printing nothing",
    async (outcome) => {
      const printer = await receiptPrinter(venue());
      const party = await bookedParty(at, "Set dinner", { invoice: "ticket", amount: "40.00" });
      await emailPayment(party.advanceSaleId, "ana@example.com");
      await chooseVenuePrinters(venue(), {
        receiptPrinterId: printer.id,
        invoicePrinterId: printer.id,
      });

      const [credited] = await credit([party.advanceSaleId], outcome);

      expect(await deliveriesOf(credited!.correctiveSaleId)).toMatchObject([
        { medium: "email", status: "queued" },
      ]);
      expect(await jobsFor([credited!.correctiveSaleId])).toEqual([]);
    },
  );

  it.each(["kept", "given_back"] as const)(
    "%s: a receipt not emailed prints once on the venue's receipt printer, no drawer job",
    async (outcome) => {
      const party = await bookedParty(at, "Set dinner", { invoice: "ticket", amount: "40.00" });
      const printer = await receiptPrinter(venue(), true);
      await chooseVenuePrinters(venue(), { receiptPrinterId: printer.id, invoicePrinterId: null });

      const [credited] = await credit([party.advanceSaleId], outcome);

      expect(await jobsFor([credited!.correctiveSaleId])).toEqual([
        { printerId: printer.id, kind: "document", status: "queued" },
      ]);
      expect(await allJobsOn(printer.id)).toEqual([
        { kind: "document", saleId: credited!.correctiveSaleId },
      ]);
    },
  );

  it("a full invoice emailed is emailed, printing nothing", async () => {
    const printer = await receiptPrinter(venue());
    const party = await bookedParty(at, "Set dinner");
    await emailPayment(party.advanceSaleId, "billing@acme.example");
    await chooseVenuePrinters(venue(), {
      receiptPrinterId: printer.id,
      invoicePrinterId: printer.id,
    });

    const [credited] = await credit([party.advanceSaleId]);

    expect(await deliveriesOf(credited!.correctiveSaleId)).toMatchObject([
      { medium: "email", status: "queued" },
    ]);
    expect(await jobsFor([credited!.correctiveSaleId])).toEqual([]);
  });

  it.each(["kept", "given_back"] as const)(
    "%s: a full invoice not emailed prints once on a receipt-kind invoice printer",
    async (outcome) => {
      const party = await bookedParty(at, "Set dinner");
      const printer = await receiptPrinter(venue());
      await chooseVenuePrinters(venue(), { receiptPrinterId: null, invoicePrinterId: printer.id });

      const [credited] = await credit([party.advanceSaleId], outcome);

      expect(await jobsFor([credited!.correctiveSaleId])).toEqual([
        { printerId: printer.id, kind: "document", status: "queued" },
      ]);
    },
  );

  it("a full invoice not emailed goes to an A4 invoice printer", async () => {
    const party = await bookedParty(at, "Set dinner");
    const office = await a4Printer();
    await chooseVenuePrinters(venue(), { receiptPrinterId: null, invoicePrinterId: office });

    const [credited] = await credit([party.advanceSaleId]);

    expect(await deliveriesOf(credited!.correctiveSaleId)).toMatchObject([
      { medium: "a4", status: "queued", printerId: office },
    ]);
  });

  it("with none set, nothing prints and both corrections are listed as not delivered", async () => {
    const ticket = await bookedParty(at, "Set dinner", { invoice: "ticket", amount: "40.00" });
    const full = await bookedParty(at, "Set dinner");

    const [first, second] = await credit([ticket.advanceSaleId, full.advanceSaleId]);

    for (const { correctiveSaleId } of [first!, second!]) {
      expect(await jobsFor([correctiveSaleId])).toEqual([]);
      expect(await deliveriesOf(correctiveSaleId)).toMatchObject([
        { medium: "receipt", status: "failed" },
      ]);
    }
  });
});

describe("describeAdvances reads where a waiting payment's correction would print", () => {
  const goes = async (saleId: string) =>
    (await inTx(venue(), (tx) => services().describeAdvances(tx, [saleId])))[0]!.correctiveGoes;

  it("a receipt not emailed reads print on the venue's receipt printer, by name; an emailed one reads email", async () => {
    const quiet = await bookedParty(at, "Set dinner", { invoice: "ticket", amount: "40.00" });
    const emailed = await bookedParty(at, "Set dinner", { invoice: "ticket", amount: "40.00" });
    await emailPayment(emailed.advanceSaleId, "ana@example.com");
    const printer = await receiptPrinter(venue());
    await chooseVenuePrinters(venue(), { receiptPrinterId: printer.id, invoicePrinterId: null });

    expect(await goes(quiet.advanceSaleId)).toEqual({ kind: "print", printer: printer.name });
    expect(await goes(emailed.advanceSaleId)).toBe("email");
  });

  it("a full invoice not emailed reads print on the venue's invoice printer, by name", async () => {
    const party = await bookedParty(at, "Set dinner");
    const printer = await receiptPrinter(venue());
    await chooseVenuePrinters(venue(), { receiptPrinterId: null, invoicePrinterId: printer.id });

    expect(await goes(party.advanceSaleId)).toEqual({ kind: "print", printer: printer.name });
  });

  it("reads none with no venue printer set", async () => {
    const party = await bookedParty(at, "Set dinner", { invoice: "ticket", amount: "40.00" });

    expect(await goes(party.advanceSaleId)).toBe("none");
  });
});

describe("a switched-off venue printer holds the job until it is back on", () => {
  const switchOff = (printerId: string) =>
    inTx(venue(), (tx) =>
      tx.update(printers).set({ active: false }).where(eq(printers.id, printerId)),
    );

  it("a receipt payment and its Keep correction each wait on a switched-off receipt printer", async () => {
    const printer = await receiptPrinter(venue(), true);
    await chooseVenuePrinters(venue(), { receiptPrinterId: printer.id, invoicePrinterId: null });
    await switchOff(printer.id);

    const party = await bookedParty(at, "Set dinner", { invoice: "ticket", amount: "40.00" });
    const [credited] = await credit([party.advanceSaleId]);

    expect(await jobsFor([party.advanceSaleId])).toEqual([
      { printerId: printer.id, kind: "document", status: "queued" },
    ]);
    expect(await jobsFor([credited!.correctiveSaleId])).toEqual([
      { printerId: printer.id, kind: "document", status: "queued" },
    ]);
    expect((await allJobsOn(printer.id)).map(({ kind }) => kind)).toEqual(["document", "document"]);
    expect(await deliveriesOf(credited!.correctiveSaleId)).not.toContainEqual(
      expect.objectContaining({ status: "failed" }),
    );
  });

  it("a full invoice payment and its Keep correction each wait on a switched-off receipt-kind invoice printer", async () => {
    const printer = await receiptPrinter(venue());
    await chooseVenuePrinters(venue(), { receiptPrinterId: null, invoicePrinterId: printer.id });
    await switchOff(printer.id);

    const party = await bookedParty(at, "Set dinner");
    const goes = (
      await inTx(venue(), (tx) => services().describeAdvances(tx, [party.advanceSaleId]))
    )[0]!.correctiveGoes;
    const [credited] = await credit([party.advanceSaleId]);

    expect(goes).toEqual({ kind: "print", printer: printer.name });
    for (const saleId of [party.advanceSaleId, credited!.correctiveSaleId]) {
      expect(await jobsFor([saleId])).toEqual([
        { printerId: printer.id, kind: "document", status: "queued" },
      ]);
      expect(await deliveriesOf(saleId)).not.toContainEqual(
        expect.objectContaining({ status: "failed" }),
      );
    }
    expect((await allJobsOn(printer.id)).map(({ kind }) => kind)).toEqual(["document", "document"]);
  });

  it.each(["receipt", "a4"] as const)(
    "a deleted %s invoice printer takes no job, and the full invoice is listed as not delivered",
    async (kind) => {
      const printer = kind === "receipt" ? (await receiptPrinter(venue())).id : await a4Printer();
      await chooseVenuePrinters(venue(), { receiptPrinterId: null, invoicePrinterId: printer });
      await inTx(venue(), (tx) =>
        tx
          .update(printers)
          .set(
            kind === "receipt"
              ? { active: false, deletedAt: new Date().toISOString() }
              : { active: false },
          )
          .where(eq(printers.id, printer)),
      );

      const party = await bookedParty(at, "Set dinner");

      expect(await jobsFor([party.advanceSaleId])).toEqual([]);
      expect(await deliveriesOf(party.advanceSaleId)).toMatchObject([
        { medium: "receipt", status: "failed" },
      ]);
    },
  );
});

describe("a booking's document that reached nobody is on the dashboard's undelivered list", () => {
  let agentId: string;

  beforeEach(async () => {
    agentId = await addPrintAgent(venue());
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  /** Fails `attempts` times, each once its wait is over; the alerts listed before the last one. */
  async function giveUp(printerId: string, saleId: string, attempts: number) {
    const failed = () => ({ status: "failed", error: "print_job.delivery_failed" }) as const;
    for (let attempt = 1; attempt < attempts; attempt += 1) {
      await printNextJob(venue(), agentId, printerId, failed);
      vi.setSystemTime(Date.now() + PRINT_RETRY_MAX_WAIT_MS + 1000);
    }
    const whileRetrying = await alertsOf(venue(), saleId);
    await printNextJob(venue(), agentId, printerId, failed);
    return whileRetrying;
  }

  const setActive = (printerId: string, active: boolean) =>
    inTx(venue(), (tx) => updatePrinter(tx, printerId, { active }));

  /** A booking payment, or its correction, whose print waits on a fresh venue printer. */
  async function waiting(document: "payment" | "correction", invoice: "ticket" | "full") {
    const pay = () =>
      bookedParty(
        at,
        "Set dinner",
        invoice === "ticket" ? { invoice, amount: "40.00" } : { invoice },
      );
    // Paid before the printer is chosen, so only the correction prints on it.
    const paid = document === "correction" ? await pay() : null;
    const { id: printerId } = await receiptPrinter(venue());
    await chooseVenuePrinters(
      venue(),
      invoice === "ticket"
        ? { receiptPrinterId: printerId, invoicePrinterId: null }
        : { receiptPrinterId: null, invoicePrinterId: printerId },
    );
    const saleId =
      paid === null
        ? (await pay()).advanceSaleId
        : (await credit([paid.advanceSaleId]))[0]!.correctiveSaleId;
    expect(await jobsFor([saleId])).toEqual([{ printerId, kind: "document", status: "queued" }]);
    return { printerId, saleId };
  }

  describe.each([
    ["payment", "ticket"],
    ["correction", "ticket"],
    ["payment", "full"],
    ["correction", "full"],
  ] as const)("a %s's %s", (document, invoice) => {
    it("is listed once its print gave up after the last attempt, not while a retry waits", async () => {
      const { printerId, saleId } = await waiting(document, invoice);

      // A full invoice's print is tried once.
      const attempts = invoice === "ticket" ? MAX_DELIVERY_ATTEMPTS : 1;
      expect(await giveUp(printerId, saleId, attempts)).toEqual([]);
      vi.setSystemTime(Date.now() + PRINT_RETRY_MAX_WAIT_MS + 1000);
      expect(await claimJobs(venue(), agentId, printerId)).toEqual([]);

      expect(await alertsOf(venue(), saleId)).toEqual(["failed"]);
    });

    it("is listed once its printer is deleted while the print waits", async () => {
      const { printerId, saleId } = await waiting(document, invoice);

      await inTx(venue(), (tx) => deletePrinter(tx, printerId));

      expect(await alertsOf(venue(), saleId)).toEqual(["failed"]);
    });

    it("is listed while its print waits on a switched-off printer, until that is back on", async () => {
      const { printerId, saleId } = await waiting(document, invoice);

      await setActive(printerId, false);
      expect(await alertsOf(venue(), saleId)).toEqual(["failed"]);

      await setActive(printerId, true);
      expect(await alertsOf(venue(), saleId)).toEqual([]);
    });

    it("leaves the list once moved off a switched-off printer, and stays off once printed", async () => {
      const { printerId, saleId } = await waiting(document, invoice);
      await setActive(printerId, false);
      expect(await alertsOf(venue(), saleId)).toEqual(["failed"]);
      const [job] = await inTx(venue(), (tx) =>
        tx.select({ id: printJobs.id }).from(printJobs).where(eq(printJobs.saleId, saleId)),
      );
      const { id: otherId } = await receiptPrinter(venue());

      const moved = await inTx(venue(), (tx) =>
        reprintJobOn(
          tx,
          async () => new Uint8Array([27, 64, 66]),
          job!.id,
          otherId,
          venue().adminId,
          new Date(),
          { seen: () => true },
        ),
      );

      expect(await alertsOf(venue(), saleId)).toEqual([]);
      expect(await printNextJob(venue(), agentId, otherId)).toBe(moved.jobId);
      expect(await alertsOf(venue(), saleId)).toEqual([]);
    });

    it("is not listed while its print waits on a switched-on printer, nor once printed", async () => {
      const { printerId, saleId } = await waiting(document, invoice);
      expect(await alertsOf(venue(), saleId)).toEqual([]);

      await printNextJob(venue(), agentId, printerId);

      expect(await alertsOf(venue(), saleId)).toEqual([]);
    });
  });

  it.each([
    ["gave up", "unlisted", []],
    ["waits on a switched-off printer", "listed", ["failed"]],
  ] as const)(
    "a till receipt whose print %s is %s in the dashboard delivery alerts",
    async (how, _listing, expected) => {
      const { id: printerId } = await receiptPrinter(venue());
      const till = eq(devices.id, venue().deviceId);
      const [before] = await inTx(venue(), (tx) => tx.select().from(devices).where(till));
      await inTx(venue(), (tx) =>
        tx.update(devices).set({ receiptPrinterId: printerId }).where(till),
      );
      try {
        const { tabId } = await seatedWith(venue(), "Small beer");
        await takeCashContribution(venue(), tabId, "1.00", true);
        const [saleId] = await advanceBills(() => at).advancesOf(tabId);
        const [sale] = await inTx(venue(), (tx) =>
          tx
            .select({ id: sales.id, source: sales.source })
            .from(sales)
            .where(eq(sales.id, saleId!)),
        );
        expect(sale!.source).toBe("device");
        expect(await jobsFor([sale!.id])).toEqual([
          { printerId, kind: "document", status: "queued" },
        ]);

        if (how === "gave up") {
          await giveUp(printerId, sale!.id, MAX_DELIVERY_ATTEMPTS);
          expect(await jobsFor([sale!.id])).toMatchObject([{ status: "failed" }]);
        } else await setActive(printerId, false);

        expect(await alertsOf(venue(), sale!.id)).toEqual(expected);
      } finally {
        await inTx(venue(), (tx) =>
          tx.update(devices).set({ receiptPrinterId: before!.receiptPrinterId }).where(till),
        );
      }
    },
  );
});

describe("what the bookings read promises is what Keep then does", () => {
  type Printer = "receipt" | "receipt_off" | "a4" | null;
  const cases: [
    string,
    { invoice: "ticket" | "full"; emailed?: true; email?: false; printer: Printer },
  ][] = [
    [
      "a receipt emailed, email available",
      { invoice: "ticket", emailed: true, printer: "receipt" },
    ],
    [
      "a receipt emailed, email unavailable",
      { invoice: "ticket", emailed: true, email: false, printer: "receipt" },
    ],
    [
      "a full invoice emailed, email unavailable",
      { invoice: "full", emailed: true, email: false, printer: "receipt" },
    ],
    ["a receipt not emailed, receipt printer set", { invoice: "ticket", printer: "receipt" }],
    [
      "a receipt not emailed, receipt printer switched off",
      { invoice: "ticket", printer: "receipt_off" },
    ],
    ["a receipt not emailed, no printer set", { invoice: "ticket", printer: null }],
    ["a full invoice emailed", { invoice: "full", emailed: true, printer: "receipt" }],
    ["a full invoice not emailed, A4 invoice printer", { invoice: "full", printer: "a4" }],
    [
      "a full invoice not emailed, receipt-kind invoice printer",
      { invoice: "full", printer: "receipt" },
    ],
    [
      "a full invoice not emailed, receipt-kind invoice printer switched off",
      { invoice: "full", printer: "receipt_off" },
    ],
    ["a full invoice not emailed, no invoice printer set", { invoice: "full", printer: null }],
  ];

  const nameOf = (id: string) =>
    inTx(venue(), async (tx) => {
      const [row] = await tx
        .select({ name: printers.name })
        .from(printers)
        .where(eq(printers.id, id));
      return row!.name;
    });

  /** What Keep did with corrective `saleId`, in the read's terms. */
  async function done(saleId: string): Promise<CorrectiveGoes> {
    const [job] = await jobsFor([saleId]);
    if (job !== undefined) return { kind: "print", printer: await nameOf(job.printerId) };
    const deliveries = await deliveriesOf(saleId);
    const a4 = deliveries.find(({ medium, status }) => medium === "a4" && status === "queued");
    if (a4 !== undefined) return { kind: "print", printer: await nameOf(a4.printerId!) };
    return deliveries.some(({ medium, status }) => medium === "email" && status === "queued")
      ? "email"
      : "none";
  }

  it.each(cases)("%s", async (_, { invoice, emailed, email, printer }) => {
    const party = await bookedParty(
      at,
      "Set dinner",
      invoice === "ticket" ? { invoice: "ticket", amount: "40.00" } : undefined,
    );
    if (emailed) await emailPayment(party.advanceSaleId, "ana@example.com");
    let chosen: string | null = null;
    if (printer === "a4") chosen = await a4Printer();
    else if (printer !== null) chosen = (await receiptPrinter(venue())).id;
    await chooseVenuePrinters(venue(), {
      receiptPrinterId: printer === "a4" ? null : chosen,
      invoicePrinterId: chosen,
    });
    if (printer === "receipt_off")
      await inTx(venue(), (tx) =>
        tx.update(printers).set({ active: false }).where(eq(printers.id, chosen!)),
      );

    const [promised] = await inTx(venue(), (tx) =>
      services({ email }).describeAdvances(tx, [party.advanceSaleId]),
    );
    const [credited] = await credit([party.advanceSaleId], "kept", { email });

    expect(promised!.correctiveGoes).toEqual(await done(credited!.correctiveSaleId));
  });
});
