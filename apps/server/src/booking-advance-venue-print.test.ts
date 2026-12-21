import { randomUUID } from "node:crypto";
import { eq, inArray } from "drizzle-orm";
import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  invoiceDeliveries,
  printJobs,
  printers,
  readSettings,
  saveSettings,
  type Transaction,
} from "@waitron/db";
import { insertA4Printer } from "@waitron/db/testing/printers.js";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { startManagementSession } from "@waitron/identity";
import { manifestSets, migrationOptionsFor } from "@waitron/migrations";
import { createPrinter } from "@waitron/printing";
import type { CorrectiveGoes } from "@waitron/module";
import { bookingAdvanceServices } from "./booking-advance.js";
import { enqueueOriginalReceipt } from "./receipt-print.js";
import type { AdvanceVenue } from "./testing/advance-bills.js";
import { inTx } from "./testing/bill-venue.js";
import { bookedParty, provisionBookingVenue } from "./testing/booked-party.js";
import { setReceiptContact } from "./testing/full-invoice-give-back.js";
import { testTradingAdmission } from "./testing/trading-admission.js";
import { VENUE_PRINTERS } from "./venue-printers.js";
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
  await choose({ receiptPrinterId: null, invoicePrinterId: null });
});

function services(opts: { email?: boolean } = {}) {
  return bookingAdvanceServices(venue().cfg, {
    admission: testTradingAdmission(),
    backend: venue().backend,
    clock: venue().clock,
    invoiceEmailAvailable: () => Promise.resolve(opts.email ?? true),
  });
}

async function receiptPrinter(hasCashDrawer = false): Promise<{ id: string; name: string }> {
  const name = `Bar ${randomUUID().slice(0, 6)}`;
  const { id } = await inTx(venue(), (tx) =>
    createPrinter(tx, {
      name,
      transport: "network_tcp",
      host: `${randomUUID()}.test`,
      paperWidth: "80mm",
      hasCashDrawer,
    }),
  );
  return { id, name };
}

async function a4Printer(): Promise<string> {
  return inTx(venue(), (tx) =>
    insertA4Printer(tx, { name: "Office", host: `${randomUUID()}.test` }),
  );
}

async function choose(doc: { receiptPrinterId: string | null; invoicePrinterId: string | null }) {
  await inTx(venue(), async (tx: Transaction) => {
    const { revision } = await readSettings(tx, VENUE_PRINTERS);
    await saveSettings(tx, VENUE_PRINTERS, { doc, expectedRevision: revision, personId: null });
  });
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

describe("Record a payment prints on the venue's printers", () => {
  it("a receipt queues one print job on the venue's receipt printer and no drawer job, though it has a drawer", async () => {
    const printer = await receiptPrinter(true);
    await choose({ receiptPrinterId: printer.id, invoicePrinterId: null });

    const party = await bookedParty(at, "Set dinner", { invoice: "ticket", amount: "40.00" });

    expect(await jobsFor([party.advanceSaleId])).toEqual([
      { printerId: printer.id, kind: "document", status: "queued" },
    ]);
    expect(await allJobsOn(printer.id)).toEqual([
      { kind: "document", saleId: party.advanceSaleId },
    ]);
  });

  it("a full invoice queues one print job on a receipt-kind invoice printer", async () => {
    const printer = await receiptPrinter();
    await choose({ receiptPrinterId: null, invoicePrinterId: printer.id });

    const party = await bookedParty(at, "Set dinner");

    expect(await jobsFor([party.advanceSaleId])).toEqual([
      { printerId: printer.id, kind: "document", status: "queued" },
    ]);
  });

  it("a full invoice goes to an A4 invoice printer", async () => {
    const office = await a4Printer();
    await choose({ receiptPrinterId: null, invoicePrinterId: office });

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

  it("with a printer deleted after it was chosen, nothing prints and the receipt is listed as not delivered", async () => {
    const printer = await receiptPrinter();
    await choose({ receiptPrinterId: printer.id, invoicePrinterId: null });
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
    const printer = await receiptPrinter();
    await choose({ receiptPrinterId: printer.id, invoicePrinterId: null });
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
    const printer = await receiptPrinter();
    await choose({ receiptPrinterId: printer.id, invoicePrinterId: null });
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
      const printer = await receiptPrinter();
      const party = await bookedParty(at, "Set dinner", { invoice: "ticket", amount: "40.00" });
      await emailPayment(party.advanceSaleId, "ana@example.com");
      await choose({ receiptPrinterId: printer.id, invoicePrinterId: printer.id });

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
      const printer = await receiptPrinter(true);
      await choose({ receiptPrinterId: printer.id, invoicePrinterId: null });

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
    const printer = await receiptPrinter();
    const party = await bookedParty(at, "Set dinner");
    await emailPayment(party.advanceSaleId, "billing@acme.example");
    await choose({ receiptPrinterId: printer.id, invoicePrinterId: printer.id });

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
      const printer = await receiptPrinter();
      await choose({ receiptPrinterId: null, invoicePrinterId: printer.id });

      const [credited] = await credit([party.advanceSaleId], outcome);

      expect(await jobsFor([credited!.correctiveSaleId])).toEqual([
        { printerId: printer.id, kind: "document", status: "queued" },
      ]);
    },
  );

  it("a full invoice not emailed goes to an A4 invoice printer", async () => {
    const party = await bookedParty(at, "Set dinner");
    const office = await a4Printer();
    await choose({ receiptPrinterId: null, invoicePrinterId: office });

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
    const printer = await receiptPrinter();
    await choose({ receiptPrinterId: printer.id, invoicePrinterId: null });

    expect(await goes(quiet.advanceSaleId)).toEqual({ kind: "print", printer: printer.name });
    expect(await goes(emailed.advanceSaleId)).toBe("email");
  });

  it("a full invoice not emailed reads print on the venue's invoice printer, by name", async () => {
    const party = await bookedParty(at, "Set dinner");
    const printer = await receiptPrinter();
    await choose({ receiptPrinterId: null, invoicePrinterId: printer.id });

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
    const printer = await receiptPrinter(true);
    await choose({ receiptPrinterId: printer.id, invoicePrinterId: null });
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
    const printer = await receiptPrinter();
    await choose({ receiptPrinterId: null, invoicePrinterId: printer.id });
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
      const printer = kind === "receipt" ? (await receiptPrinter()).id : await a4Printer();
      await choose({ receiptPrinterId: null, invoicePrinterId: printer });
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
    else if (printer !== null) chosen = (await receiptPrinter()).id;
    await choose({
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
