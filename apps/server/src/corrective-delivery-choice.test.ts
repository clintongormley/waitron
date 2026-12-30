// Must load first: otherwise some of the modules this file replaces with vi.mock are not replaced.
import "./bill-balance.js";
import { randomUUID } from "node:crypto";
import { and, eq, sql } from "drizzle-orm";
import { describe, expect, it, onTestFinished, vi } from "vitest";
import { listAdjustmentReasons } from "@waitron/adjustments";
import {
  deviceProfiles,
  devices,
  invoiceCorrections,
  invoiceDeliveries,
  outgoingMail,
  printAgents,
  printers,
  printJobs,
  refunds,
  sales,
  taxpayer,
} from "@waitron/db";
import { insertA4Printer, setPrinterListsForTest } from "@waitron/db/testing/printers.js";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { manifestSets, migrationOptionsFor } from "@waitron/migrations";
import { columnsFor, createPrinter, MAX_DELIVERY_ATTEMPTS } from "@waitron/printing";
import { saleId as brandSaleId } from "@waitron/shared";
import type { Hono } from "hono";
import { invoiceDeliveryAlertSource } from "./alert-sources.js";
import { refundProvidersOf } from "./bill-refunds.js";
import {
  abandonInvoiceEmail,
  claimInvoiceDelivery,
  reportInvoiceDelivery,
  reserveInvoiceDelivery,
  settleInvoiceEmail,
  startInvoiceEmail,
} from "./invoice-delivery.js";
import { invoiceMail } from "./invoice-mail.js";
import { createPageTestPages } from "./page-test-pages.js";
import { deletePrinter } from "./printer-delete.js";
import type { GiveBackRequest } from "./give-back-plan.js";
import { runMailPass } from "./mail-sender.js";
import { readInvoiceNumber } from "./stored-order-lines.js";
import type { ReceiptDocumentInput } from "./receipt-document.js";
import { correctCustomer } from "./testing/customer-fix.js";
import { printedLines } from "./testing/decode-ticket.js";
import { inTx, provisionBillVenue, send, tabWith, type BillVenue } from "./testing/bill-venue.js";
import * as fixture from "./testing/full-invoice-give-back.js";
import { ask } from "./testing/full-invoice-give-back.js";
import { openedCorrection, previewedSplit } from "./testing/invoice-correction.js";
import { testTradingAdmission } from "./testing/trading-admission.js";
import { recoverTenderRefunds } from "./tender-refund-recovery.js";

let venue: BillVenue;
let reasonId: string;
let adminCookie: string;
let officeId: string;
let backOfficeId: string;
let mailApp: Hono;

/** With `refuseOnce`, the next automatic filing throws, leaving its correction open; `before`
 * runs once, just ahead of the next automatic filing. */
const automaticFiling = vi.hoisted(() => ({
  refuseOnce: false,
  before: null as (() => Promise<void>) | null,
}));
vi.mock("./invoice-correction-alerts.js", async (importOriginal) => {
  const real = await importOriginal<typeof import("./invoice-correction-alerts.js")>();
  return {
    ...real,
    fileCorrectionAutomatically: async (
      ...args: Parameters<typeof real.fileCorrectionAutomatically>
    ) => {
      const before = automaticFiling.before;
      automaticFiling.before = null;
      if (before !== null) await before();
      if (!automaticFiling.refuseOnce) return real.fileCorrectionAutomatically(...args);
      automaticFiling.refuseOnce = false;
      return Promise.reject(new Error("automatic filing refused"));
    },
  };
});

/** The next send of a corrective of `on`'s kind throws: reserving an email or A4 delivery, or
 * reading a receipt print's document. */
const sendFault = vi.hoisted(() => ({ on: null as "reserve" | "receipt" | null }));
const injectedFault = (kind: "reserve" | "receipt") => {
  if (sendFault.on !== kind) return false;
  sendFault.on = null;
  return true;
};
vi.mock("./invoice-delivery.js", async (importOriginal) => {
  const real = await importOriginal<typeof import("./invoice-delivery.js")>();
  return {
    ...real,
    reserveInvoiceDelivery: (...args: Parameters<typeof real.reserveInvoiceDelivery>) =>
      args[2].requestKey.startsWith("corrective:") && injectedFault("reserve")
        ? Promise.reject(new Error("injected send fault"))
        : real.reserveInvoiceDelivery(...args),
  };
});
vi.mock("./transaction-receipt.js", async (importOriginal) => {
  const real = await importOriginal<typeof import("./transaction-receipt.js")>();
  return {
    ...real,
    readTransactionReceipt: (...args: Parameters<typeof real.readTransactionReceipt>) =>
      injectedFault("receipt")
        ? Promise.reject(new Error("injected document fault"))
        : real.readTransactionReceipt(...args),
  };
});

/** While `on`, every read of a filed corrective full invoice, as an answer shows it, throws. */
const sentReadFault = vi.hoisted(() => ({ on: false }));
vi.mock("./corrective-delivery.js", async (importOriginal) => {
  const real = await importOriginal<typeof import("./corrective-delivery.js")>();
  return {
    ...real,
    readSentCorrective: (...args: Parameters<typeof real.readSentCorrective>) =>
      sentReadFault.on
        ? Promise.reject(new Error("injected sent-corrective fault"))
        : real.readSentCorrective(...args),
  };
});

/** While `on`, every read of whether an invoice has an email contact throws. */
const contactFault = vi.hoisted(() => ({ on: false }));
vi.mock("./invoice-email-contact.js", async (importOriginal) => {
  const real = await importOriginal<typeof import("./invoice-email-contact.js")>();
  return {
    ...real,
    canEmailInvoice: (...args: Parameters<typeof real.canEmailInvoice>) =>
      contactFault.on
        ? Promise.reject(new Error("injected contact fault"))
        : real.canEmailInvoice(...args),
  };
});

useVenueDb({
  resetPerTest: false,
  migrations: migrationOptionsFor(manifestSets(), null),
  timeoutMs: 60_000,
  setup: async (db) => {
    venue = await provisionBillVenue(db);
    await inTx(venue, async (tx) => {
      await tx.update(taxpayer).set({ taxpayerDomicile: "Calle Fiscal 8, Madrid" });
      reasonId = (await listAdjustmentReasons(tx))[0]!.id;
      adminCookie = await fixture.adminTillCookie(tx, venue);
      officeId = await insertA4Printer(tx, { name: "Office", host: "10.0.0.9" });
      // Active, but not on this till's invoice list, so never offered to it.
      backOfficeId = await insertA4Printer(tx, { name: "Back office", host: "10.0.0.10" });
      await fixture.setReceiptContact(tx, "dining@example.test");
      for (const profile of await tx.select().from(deviceProfiles))
        await tx
          .update(deviceProfiles)
          .set({ capabilities: [...(profile.capabilities as string[]), "print-receipt"] })
          .where(eq(deviceProfiles.id, profile.id));
      const [device] = await tx
        .select({ profileId: devices.deviceProfileId, receipt: devices.receiptPrinterId })
        .from(devices)
        .where(eq(devices.id, venue.deviceId));
      await setPrinterListsForTest(tx, device!.profileId, {
        invoice: { ids: [officeId, device!.receipt!], defaultId: null },
      });
    });
    mailApp = venue.appWith({ invoiceEmailAvailable: () => Promise.resolve(true) });
  },
});

const receiptPrinterId = () =>
  venue.db.all<{ id: string }>(
    sql`select receipt_printer_id as id from devices where id = ${venue.deviceId}`,
  )[0]!.id;
const printerName = (id: string) =>
  venue.db.all<{ name: string }>(sql`select name from printers where id = ${id}`)[0]!.name;

const preview = (saleId: string, request: object, app: Hono = mailApp) =>
  send(app, adminCookie, "POST", `/api/transactions/${saleId}/give-back/preview`, request);

async function pressBody(saleId: string, more: Parameters<typeof ask>[2] = {}, app = mailApp) {
  return fixture.giveBackBody(
    venue,
    adminCookie,
    saleId,
    ask("goodwill", "10.00", more),
    reasonId,
    app,
  );
}

/** The refusal of a resend of `body` whose correction differs from what was stored. */
const reusedCorrection = (body: unknown) => ({
  code: "submission.id_reused",
  params: {
    submissionId: (body as { submissionIds: { correction: string } }).submissionIds.correction,
  },
});

const give = (saleId: string, body: unknown, app: Hono = mailApp) =>
  send(app, adminCookie, "POST", `/api/transactions/${saleId}/give-back`, body);

async function filedR1(answer: { json: Record<string, unknown> }) {
  const id = (answer.json as { parts: { correctionId?: string }[] }).parts.find(
    (part) => part.correctionId !== undefined,
  )!.correctionId!;
  const [row] = await venue.db
    .select()
    .from(invoiceCorrections)
    .where(eq(invoiceCorrections.id, id));
  expect(row!.state).toBe("filed");
  return row!.correctiveSaleId!;
}

const deliveriesOf = (saleId: string) =>
  venue.db
    .select({
      medium: invoiceDeliveries.medium,
      recipient: invoiceDeliveries.recipient,
      printerId: invoiceDeliveries.printerId,
    })
    .from(invoiceDeliveries)
    .where(eq(invoiceDeliveries.saleId, saleId));

async function onlyDeliveryOf(saleId: string) {
  const [only, ...more] = await venue.db
    .select({ id: invoiceDeliveries.id })
    .from(invoiceDeliveries)
    .where(eq(invoiceDeliveries.saleId, saleId));
  expect(more).toEqual([]);
  return only!.id;
}

const jobsOf = (saleId: string) =>
  venue.db
    .select({ printerId: printJobs.printerId, kind: printJobs.kind })
    .from(printJobs)
    .where(eq(printJobs.saleId, saleId));

/** `saleId`'s delivery attempts that failed, and why. */
const failedOf = (saleId: string) =>
  venue.db
    .select({
      medium: invoiceDeliveries.medium,
      recipient: invoiceDeliveries.recipient,
      printerId: invoiceDeliveries.printerId,
      failureCode: invoiceDeliveries.failureCode,
    })
    .from(invoiceDeliveries)
    .where(and(eq(invoiceDeliveries.saleId, saleId), eq(invoiceDeliveries.status, "failed")));

/** What a refused press left on `saleId`: its correctives, refunds and corrections. */
async function writtenOn(saleId: string) {
  return {
    correctives: (
      await venue.db.select({ id: sales.id }).from(sales).where(eq(sales.correctsSaleId, saleId))
    ).length,
    refunds: (
      await venue.db.select({ id: refunds.id }).from(refunds).where(eq(refunds.saleId, saleId))
    ).length,
    corrections: (
      await venue.db
        .select({ id: invoiceCorrections.id })
        .from(invoiceCorrections)
        .where(eq(invoiceCorrections.originalSaleId, saleId))
    ).length,
  };
}

const NOTHING = { correctives: 0, refunds: 0, corrections: 0 };

function offers() {
  return [
    { id: officeId, name: "Office", kind: "a4" },
    { id: receiptPrinterId(), name: printerName(receiptPrinterId()), kind: "receipt" },
  ].sort((a, b) => (a.name < b.name ? -1 : 1));
}

async function useOwnA4() {
  await venue.db
    .update(devices)
    .set({ invoicePrinterId: officeId })
    .where(eq(devices.id, venue.deviceId));
  onTestFinished(async () => {
    await venue.db
      .update(devices)
      .set({ invoicePrinterId: null })
      .where(eq(devices.id, venue.deviceId));
  });
}

describe("the give-back preview shows where the corrective full invoice will go", () => {
  it("shows email to the original's address when the original was emailed", async () => {
    const { saleId } = await fixture.fullInvoice(venue, { cash: "37.00" });
    await fixture.markDelivered(venue, saleId, {
      medium: "email",
      recipient: "accounts@harbour.example",
    });
    const shown = await preview(saleId, ask("goodwill", "10.00"));
    expect(shown.status, JSON.stringify(shown.json)).toBe(200);
    expect(shown.json.corrective).toEqual({
      customerName: "Harbour Foods",
      default: { medium: "email", recipient: "accounts@harbour.example" },
      printers: offers(),
      emailAvailable: true,
      emailNeedsReceiptContact: false,
    });
  });

  it("asks once whether email can be sent when the original was emailed", async () => {
    const { saleId } = await fixture.fullInvoice(venue, { cash: "37.00" });
    await fixture.markDelivered(venue, saleId, {
      medium: "email",
      recipient: "accounts@harbour.example",
    });
    const asked = vi.fn(() => Promise.resolve(true));
    const shown = await preview(
      saleId,
      ask("goodwill", "10.00"),
      venue.appWith({ invoiceEmailAvailable: asked }),
    );
    expect(shown.status, JSON.stringify(shown.json)).toBe(200);
    expect(shown.json.corrective).toMatchObject({
      default: { medium: "email", recipient: "accounts@harbour.example" },
      emailAvailable: true,
    });
    expect(asked).toHaveBeenCalledTimes(1);
  });

  it("shows this till's A4 printer when the original went on A4", async () => {
    const { saleId } = await fixture.fullInvoice(venue, { cash: "37.00" });
    await fixture.markDelivered(venue, saleId, { medium: "a4", pagePrinterId: officeId });
    await useOwnA4();
    const shown = await preview(saleId, ask("goodwill", "10.00"), venue.app);
    expect(shown.json.corrective).toEqual({
      customerName: "Harbour Foods",
      default: { medium: "a4", printerId: officeId, printerName: "Office" },
      printers: [
        { id: officeId, name: "Office", kind: "a4" },
        ...offers().filter((printer) => printer.id !== officeId),
      ],
      emailAvailable: false,
      emailNeedsReceiptContact: false,
    });
  });

  it("shows the A4 printer the original went on when this till is offered it but has no A4 printer of its own", async () => {
    const { saleId } = await fixture.fullInvoice(venue, { cash: "37.00" });
    await fixture.markDelivered(venue, saleId, { medium: "a4", pagePrinterId: officeId });
    const shown = await preview(saleId, ask("goodwill", "10.00"), venue.app);
    expect((shown.json.corrective as { default: unknown }).default).toEqual({
      medium: "a4",
      printerId: officeId,
      printerName: "Office",
    });
  });

  it("shows this till's receipt printer when nothing of the original was sent", async () => {
    const { saleId } = await fixture.fullInvoice(venue, { cash: "37.00" });
    const shown = await preview(saleId, ask("goodwill", "10.00"));
    const receipt = receiptPrinterId();
    expect(shown.json.corrective).toEqual({
      customerName: "Harbour Foods",
      default: { medium: "receipt", printerId: receipt, printerName: printerName(receipt) },
      printers: [
        { id: receipt, name: printerName(receipt), kind: "receipt" },
        ...offers().filter((printer) => printer.id !== receipt),
      ],
      emailAvailable: true,
      emailNeedsReceiptContact: false,
    });
  });

  it("names the customer as a correction of their details left them", async () => {
    const { saleId } = await fixture.fullInvoice(venue, { cash: "37.00" });
    await correctCustomer(
      venue,
      saleId,
      { taxId: fixture.CUSTOMER_TAX_ID, legalName: "Harbour Foods Ltd", countryCode: "ES" },
      "4 Quay Street, 28013 Madrid, Madrid",
    );

    const shown = await preview(saleId, ask("goodwill", "10.00"));

    expect(shown.status, JSON.stringify(shown.json)).toBe(200);
    expect(shown.json.corrective).toMatchObject({ customerName: "Harbour Foods Ltd" });
  });

  it("marks the corrective a cancellation when the give-back takes the invoice to zero, and not when it leaves part of it", async () => {
    const { saleId } = await fixture.fullInvoice(venue, { cash: "37.00" });
    const part = await preview(saleId, ask("goodwill", "10.00"));
    expect(part.status, JSON.stringify(part.json)).toBe(200);
    expect(part.json.corrective).toBeDefined();
    expect(part.json.corrective).not.toHaveProperty("cancellation");
    const whole = await preview(saleId, ask("goodwill", "37.00"));
    expect(whole.status, JSON.stringify(whole.json)).toBe(200);
    expect(whole.json.corrective).toMatchObject({ cancellation: true });

    const first = await give(saleId, await pressBody(saleId));
    expect(first.status, JSON.stringify(first.json)).toBe(200);
    const rest = await preview(saleId, ask("goodwill", "27.00"));
    expect(rest.status, JSON.stringify(rest.json)).toBe(200);
    expect(rest.json.corrective).toMatchObject({ cancellation: true });
    const less = await preview(saleId, ask("goodwill", "26.99"));
    expect(less.status, JSON.stringify(less.json)).toBe(200);
    expect(less.json.corrective).not.toHaveProperty("cancellation");
  });

  it("shows nothing about a corrective full invoice on a simplified invoice", async () => {
    const billId = await tabWith(venue, "Steak");
    await fixture.payPart(venue, billId, { cash: "25.00" });
    const saleId = await fixture.saleOf(venue, billId);
    const shown = await preview(saleId, ask("goodwill", "10.00"));
    expect(shown.status, JSON.stringify(shown.json)).toBe(200);
    expect(shown.json).not.toHaveProperty("corrective");
  });
});

describe("a second give-back on the same invoice shows the way an earlier corrective went, else the invoice's own", () => {
  /** A first give-back on an emailed full invoice choosing `chosen`, filed; its R1. */
  async function firstCorrective(
    saleId: string,
    chosen: { medium: "email"; recipient: string } | { medium: "print"; printerId: string },
  ) {
    await fixture.markDelivered(venue, saleId, { medium: "email", recipient: "old@example.com" });
    const answer = await give(saleId, await pressBody(saleId, { correctiveDelivery: chosen }));
    expect(answer.status, JSON.stringify(answer.json)).toBe(200);
    return filedR1(answer);
  }

  it("shows the address staff typed for the first corrective, and a press keeping it emails the second there", async () => {
    const { saleId } = await fixture.fullInvoice(venue, { cash: "37.00" });
    const first = await firstCorrective(saleId, { medium: "email", recipient: "new@example.com" });
    expect(await mailUntilEnded(await onlyDeliveryOf(first), "sent")).toBe("sent");
    const shown = await preview(saleId, ask("goodwill", "10.00"));
    expect(shown.status, JSON.stringify(shown.json)).toBe(200);
    expect(shown.json.corrective).toMatchObject({
      default: { medium: "email", recipient: "new@example.com" },
    });
    const answer = await give(saleId, await pressBody(saleId));
    expect(answer.status, JSON.stringify(answer.json)).toBe(200);
    const second = await filedR1(answer);
    expect(await storedChoiceOf(saleId)).toContainEqual({
      medium: "email",
      recipient: "new@example.com",
      byDefault: true,
    });
    expect(await deliveriesOf(second)).toEqual([
      { medium: "email", recipient: "new@example.com", printerId: null },
    ]);
    expect(await mailUntilEnded(await onlyDeliveryOf(second), "sent")).toBe("sent");
  });

  it("shows the invoice's email when the first corrective stored no way and so was sent nothing", async () => {
    const { saleId } = await fixture.fullInvoice(venue, { cash: "37.00" });
    await fixture.markDelivered(venue, saleId, {
      medium: "email",
      recipient: "accounts@harbour.example",
    });
    const mayPrintAgain = await tillsMayNotPrint();
    const answer = await give(saleId, await pressBody(saleId, {}, venue.app), venue.app);
    expect(answer.status, JSON.stringify(answer.json)).toBe(200);
    expect(await storedChoiceOf(saleId)).toEqual([null]);
    expect(await failedOf(await filedR1(answer))).toEqual([
      { medium: "receipt", recipient: null, printerId: null, failureCode: null },
    ]);
    await mayPrintAgain();
    const shown = await preview(saleId, ask("goodwill", "10.00"));
    expect(shown.status, JSON.stringify(shown.json)).toBe(200);
    expect((shown.json.corrective as { default: unknown }).default).toEqual({
      medium: "email",
      recipient: "accounts@harbour.example",
    });
  });

  it("shows the invoice's office printer when a corrective of it was recorded as sent no way under a request other than its filing's own", async () => {
    const { saleId } = await fixture.fullInvoice(venue, { cash: "37.00" });
    await fixture.markDelivered(venue, saleId, { medium: "a4", pagePrinterId: officeId });
    const mayPrintAgain = await tillsMayNotPrint();
    const answer = await give(saleId, await pressBody(saleId, {}, venue.app), venue.app);
    expect(answer.status, JSON.stringify(answer.json)).toBe(200);
    const first = await filedR1(answer);
    expect(await failedOf(first)).toEqual([
      { medium: "receipt", recipient: null, printerId: null, failureCode: null },
    ]);
    await venue.db
      .update(invoiceDeliveries)
      .set({ requestKey: randomUUID() })
      .where(eq(invoiceDeliveries.saleId, first));
    await mayPrintAgain();
    const shown = await preview(saleId, ask("goodwill", "10.00"));
    expect((shown.json.corrective as { default: unknown }).default).toEqual({
      medium: "a4",
      printerId: officeId,
      printerName: "Office",
    });
  });

  it("shows the address a first corrective that stored no way was emailed to afterwards", async () => {
    const { saleId } = await fixture.fullInvoice(venue, { cash: "37.00" });
    await fixture.markDelivered(venue, saleId, {
      medium: "email",
      recipient: "accounts@harbour.example",
    });
    const mayPrintAgain = await tillsMayNotPrint();
    const answer = await give(saleId, await pressBody(saleId, {}, venue.app), venue.app);
    expect(answer.status, JSON.stringify(answer.json)).toBe(200);
    const first = await filedR1(answer);
    await fixture.markDelivered(venue, first, { medium: "email", recipient: "new@example.com" });
    await mayPrintAgain();
    const shown = await preview(saleId, ask("goodwill", "10.00"));
    expect((shown.json.corrective as { default: unknown }).default).toEqual({
      medium: "email",
      recipient: "new@example.com",
    });
  });

  /** Ends the send the filing of the corrective `saleId` made as failed. */
  async function failFilingSend(saleId: string) {
    const [row] = await deliveriesOf(saleId);
    if (row!.medium === "email") {
      expect(await mailUntilEnded(await onlyDeliveryOf(saleId), "failed")).toBe("failed");
      return;
    }
    await venue.db
      .update(printJobs)
      .set({ status: "failed", attempts: MAX_DELIVERY_ATTEMPTS })
      .where(eq(printJobs.saleId, saleId));
    await venue.db
      .update(invoiceDeliveries)
      .set({
        status: "failed",
        failureCode: "transport_failed",
        reportedAt: new Date().toISOString(),
      })
      .where(eq(invoiceDeliveries.saleId, saleId));
  }

  it("passes over an earlier corrective that went no way, showing the address the one before it was emailed to", async () => {
    const { saleId } = await fixture.fullInvoice(venue, { cash: "37.00" });
    await fixture.markDelivered(venue, saleId, {
      medium: "email",
      recipient: "original@example.com",
    });
    const first = await give(
      saleId,
      await pressBody(saleId, {
        correctiveDelivery: { medium: "email", recipient: "latest@example.com" },
      }),
    );
    expect(first.status, JSON.stringify(first.json)).toBe(200);
    const mayPrintAgain = await tillsMayNotPrint();
    const second = await give(saleId, await pressBody(saleId, {}, venue.app), venue.app);
    expect(second.status, JSON.stringify(second.json)).toBe(200);
    expect(await failedOf(await filedR1(second))).toEqual([
      { medium: "receipt", recipient: null, printerId: null, failureCode: null },
    ]);
    await mayPrintAgain();
    const shown = await preview(saleId, ask("goodwill", "10.00"));
    expect((shown.json.corrective as { default: unknown }).default).toEqual({
      medium: "email",
      recipient: "latest@example.com",
    });
  });

  it.each([
    {
      sent: "emailed from Find a bill",
      chosen: () => ({ medium: "print" as const, printerId: receiptPrinterId() }),
      later: () => ({ medium: "email" as const, recipient: "later@example.com" }),
      shown: () => ({ medium: "email", recipient: "later@example.com" }),
    },
    {
      sent: "printed on A4 from Find a bill",
      chosen: () => ({ medium: "email" as const, recipient: "new@example.com" }),
      later: () => ({ medium: "a4" as const, pagePrinterId: officeId }),
      shown: () => ({ medium: "a4", printerId: officeId, printerName: "Office" }),
    },
  ])(
    "shows the way a first corrective was $sent after its filing's send failed, not the way its correction stored",
    async ({ chosen, later, shown }) => {
      const { saleId } = await fixture.fullInvoice(venue, { cash: "37.00" });
      const first = await firstCorrective(saleId, chosen());
      await failFilingSend(first);
      await fixture.markDelivered(venue, first, later());
      const previewed = await preview(saleId, ask("goodwill", "10.00"));
      expect(previewed.status, JSON.stringify(previewed.json)).toBe(200);
      expect((previewed.json.corrective as { default: unknown }).default).toEqual(shown());
    },
  );

  it("shows the address Find a bill attempted to email a first corrective to after its filing's print failed, though that print then printed", async () => {
    const { saleId } = await fixture.fullInvoice(venue, { cash: "37.00" });
    const first = await firstCorrective(saleId, { medium: "print", printerId: receiptPrinterId() });
    await failFilingSend(first);
    const emailed = await inTx(venue, (tx) =>
      reserveInvoiceDelivery(tx, first, {
        requestKey: randomUUID(),
        personId: venue.adminId,
        medium: "email",
        recipient: "latest@example.com",
      }),
    );
    expect(emailed.designation).toBe("original");
    expect(await mailUntilEnded(emailed.id, "failed")).toBe("failed");
    // Set by hand: the filing's print reported as printed after the email was tried.
    await venue.db
      .update(printJobs)
      .set({ status: "done", deliveredAt: new Date().toISOString() })
      .where(eq(printJobs.saleId, first));
    const previewed = await preview(saleId, ask("goodwill", "10.00"));
    expect(previewed.status, JSON.stringify(previewed.json)).toBe(200);
    expect((previewed.json.corrective as { default: unknown }).default).toEqual({
      medium: "email",
      recipient: "latest@example.com",
    });
  });

  /** Whether a second give-back on `saleId`, through `app` and keeping the window's way, says it
   * printed on the receipt printer rather than A4; it checks the R1 went on the receipt printer. */
  async function secondSaysReceiptNotA4(saleId: string, app: Hono) {
    const answer = await give(saleId, await pressBody(saleId, {}, app), app);
    expect(answer.status, JSON.stringify(answer.json)).toBe(200);
    const r1 = await filedR1(answer);
    expect(await jobsOf(r1)).toEqual([{ printerId: receiptPrinterId(), kind: "document" }]);
    const part = (answer.json as { parts: { corrective?: Record<string, unknown> }[] }).parts[0]!;
    return part.corrective?.printedOnReceiptNotA4;
  }

  it("says the second printed on the receipt printer, not A4, when the first went on A4, though the invoice was emailed", async () => {
    const { saleId } = await fixture.fullInvoice(venue, { cash: "37.00" });
    await firstCorrective(saleId, { medium: "print", printerId: officeId });
    await officeOffTheList();
    expect(await secondSaysReceiptNotA4(saleId, mailApp)).toBe(true);
  });

  it("still says the second printed on the receipt printer, not A4, when it is sent again after the first was emailed from Find a bill", async () => {
    const { saleId } = await fixture.fullInvoice(venue, { cash: "37.00" });
    const first = await firstCorrective(saleId, { medium: "print", printerId: officeId });
    await failFilingSend(first);
    await officeOffTheList();
    const body = await pressBody(saleId);
    const answer = await give(saleId, body);
    expect(answer.status, JSON.stringify(answer.json)).toBe(200);
    const r1 = await filedR1(answer);
    const part = (answer.json as { parts: { corrective?: Record<string, unknown> }[] }).parts[0]!;
    expect(part.corrective?.printedOnReceiptNotA4).toBe(true);
    await fixture.markDelivered(venue, first, { medium: "email", recipient: "later@example.com" });
    const again = await give(saleId, body);
    expect(again.status, JSON.stringify(again.json)).toBe(200);
    const resent = (again.json as { parts: { corrective?: Record<string, unknown> }[] }).parts[0]!;
    expect(resent.corrective?.saleId).toBe(r1);
    expect(resent.corrective?.printedOnReceiptNotA4).toBe(true);
  });

  it("does not take a till's claim that the way before went on A4", async () => {
    const { saleId } = await fixture.fullInvoice(venue, { cash: "37.00" });
    await fixture.markDelivered(venue, saleId, { medium: "email", recipient: "old@example.com" });
    const answer = await give(saleId, {
      ...(await pressBody(saleId)),
      correctiveDelivery: {
        medium: "print",
        printerId: receiptPrinterId(),
        byDefault: true,
        previousWayA4: true,
      },
    });
    expect(answer.status, JSON.stringify(answer.json)).toBe(200);
    const part = (answer.json as { parts: { corrective?: Record<string, unknown> }[] }).parts[0]!;
    expect(part.corrective?.printedOnReceiptNotA4).toBe(false);
    expect(await storedChoiceOf(saleId)).toEqual([
      { medium: "print", printerId: receiptPrinterId(), byDefault: true, ownReceiptPrinter: true },
    ]);
  });

  it("does not say the second printed on the receipt printer, not A4, when the first was emailed, though the invoice went on A4", async () => {
    const { saleId } = await fixture.fullInvoice(venue, { cash: "37.00" });
    await fixture.markDelivered(venue, saleId, { medium: "a4", pagePrinterId: officeId });
    const first = await give(
      saleId,
      await pressBody(saleId, {
        correctiveDelivery: { medium: "email", recipient: "new@example.com" },
      }),
    );
    expect(first.status, JSON.stringify(first.json)).toBe(200);
    expect(await mailUntilEnded(await onlyDeliveryOf(await filedR1(first)), "sent")).toBe("sent");
    expect(await secondSaysReceiptNotA4(saleId, venue.app)).toBe(false);
  });

  it("shows the printer the corrective filed last went on, though the box's clock moved back before it was filed", async () => {
    const { saleId } = await fixture.fullInvoice(venue, { cash: "37.00" });
    await fixture.markDelivered(venue, saleId, { medium: "email", recipient: "old@example.com" });
    const reading = venue.clock.now();
    const clock = vi.spyOn(venue.clock, "now");
    onTestFinished(() => clock.mockRestore());
    clock.mockReturnValue({ ...reading, instant: new Date(reading.instant.getTime() + 120_000) });
    const first = await give(
      saleId,
      await pressBody(saleId, {
        correctiveDelivery: { medium: "print", printerId: receiptPrinterId() },
      }),
    );
    expect(first.status, JSON.stringify(first.json)).toBe(200);
    clock.mockReturnValue(reading);
    const second = await give(
      saleId,
      await pressBody(saleId, {
        correctiveDelivery: { medium: "print", printerId: officeId },
      }),
    );
    expect(second.status, JSON.stringify(second.json)).toBe(200);
    const issuedAt = async (answer: { json: Record<string, unknown> }) =>
      (
        await venue.db
          .select({ issuedAt: sales.issuedAt })
          .from(sales)
          .where(eq(sales.id, await filedR1(answer)))
      )[0]!.issuedAt;
    expect((await issuedAt(second)) < (await issuedAt(first))).toBe(true);
    const shown = await preview(saleId, ask("goodwill", "10.00"));
    expect((shown.json.corrective as { default: unknown }).default).toEqual({
      medium: "a4",
      printerId: officeId,
      printerName: "Office",
    });
  });

  it.each([
    {
      till: "that A4 printer when it is this till's own",
      ownA4: true,
      offered: true,
      shown: () => ({ medium: "a4", printerId: officeId, printerName: "Office" }),
    },
    {
      till: "that A4 printer when this till is offered it but has no A4 printer of its own",
      ownA4: false,
      offered: true,
      shown: () => ({ medium: "a4", printerId: officeId, printerName: "Office" }),
    },
    {
      till: "this till's receipt printer when it is no longer offered that A4 printer and has none of its own",
      ownA4: false,
      offered: false,
      shown: () => ({
        medium: "receipt",
        printerId: receiptPrinterId(),
        printerName: printerName(receiptPrinterId()),
      }),
    },
  ])(
    "shows $till when the first corrective went on A4 and the original was emailed",
    async ({ ownA4, offered, shown }) => {
      if (ownA4) await useOwnA4();
      const { saleId } = await fixture.fullInvoice(venue, { cash: "37.00" });
      await firstCorrective(saleId, { medium: "print", printerId: officeId });
      if (!offered) await officeOffTheList();
      const previewed = await preview(saleId, ask("goodwill", "10.00"));
      expect(previewed.status, JSON.stringify(previewed.json)).toBe(200);
      expect((previewed.json.corrective as { default: unknown }).default).toEqual(shown());
    },
  );
});

/** Gives the second till (`till`: the first) a receipt printer of its own until the test ends;
 * its id. */
async function secondTillOwnReceiptPrinter(till = venue.device2Id) {
  const shared = receiptPrinterId();
  const own = await inTx(venue, (tx) =>
    createPrinter(tx, {
      name: "Terrace receipt",
      transport: "cloud_poll",
      pollId: `poll-${randomUUID()}`,
    }),
  );
  await venue.db.update(devices).set({ receiptPrinterId: own.id }).where(eq(devices.id, till));
  onTestFinished(async () => {
    await venue.db.update(devices).set({ receiptPrinterId: shared }).where(eq(devices.id, till));
    await venue.db.update(printers).set({ active: false }).where(eq(printers.id, own.id));
  });
  return own.id;
}

/** Whether the delivery row of the print job `jobId` marks its printer as one staff chose. */
const chosenMark = async (jobId: string) =>
  (
    await venue.db
      .select({ printerChosen: invoiceDeliveries.printerChosen })
      .from(invoiceDeliveries)
      .where(eq(invoiceDeliveries.printJobId, jobId))
  )[0]!.printerChosen;

describe("a previous way on a receipt printer suggests that printer while this till is offered it, else this till's own", () => {
  it.each([
    {
      shown:
        "the receipt printer the first corrective went on, though it has its own, while it is offered it",
      offered: true,
      expected: (_own: string, shared: string) => ({
        medium: "receipt",
        printerId: shared,
        printerName: printerName(shared),
      }),
    },
    {
      shown:
        "its own receipt printer once it is no longer offered the one the first corrective went on",
      offered: false,
      expected: (own: string) => ({
        medium: "receipt",
        printerId: own,
        printerName: "Terrace receipt",
      }),
    },
  ])("shows the second till $shown", async ({ offered, expected }) => {
    const own = await secondTillOwnReceiptPrinter();
    const shared = receiptPrinterId();
    const { saleId } = await fixture.fullInvoice(venue, { cash: "37.00" });
    const first = await give(
      saleId,
      await pressBody(saleId, {
        correctiveDelivery: { medium: "print", printerId: shared },
      }),
    );
    expect(first.status, JSON.stringify(first.json)).toBe(200);
    if (!offered) await receiptOffTheList();
    const secondTill = await inTx(venue, (tx) => fixture.adminTillCookie(tx, venue, true));
    const shown = await send(
      mailApp,
      secondTill,
      "POST",
      `/api/transactions/${saleId}/give-back/preview`,
      ask("goodwill", "10.00"),
    );
    expect(shown.status, JSON.stringify(shown.json)).toBe(200);
    const corrective = shown.json.corrective as {
      default: unknown;
      printers: { id: string }[];
    };
    expect(corrective.printers.some((printer) => printer.id === shared)).toBe(offered);
    expect(corrective.default).toEqual(expected(own, shared));
  });

  it.each([
    { kept: "kept by hand", earlier: false, claim: {} },
    {
      kept: "kept by hand, claimed as its own",
      earlier: false,
      claim: { ownReceiptPrinter: true },
    },
    { kept: "kept as the window showed it", earlier: true, claim: {} },
  ])(
    "refuses Find a bill's retry of a receipt print on another till's receipt printer, $kept, once this till is no longer offered it",
    async ({ earlier, claim }) => {
      await secondTillOwnReceiptPrinter();
      const { saleId } = await fixture.fullInvoice(venue, { cash: "37.00" });
      const secondTill = await inTx(venue, (tx) => fixture.adminTillCookie(tx, venue, true));
      const shared = receiptPrinterId();
      if (earlier) {
        const first = await give(
          saleId,
          await pressBody(saleId, { correctiveDelivery: { medium: "print", printerId: shared } }),
        );
        expect(first.status, JSON.stringify(first.json)).toBe(200);
      }
      const body = await fixture.giveBackBody(
        venue,
        secondTill,
        saleId,
        ask("goodwill", "10.00"),
        reasonId,
        mailApp,
      );
      const answer = await send(
        mailApp,
        secondTill,
        "POST",
        `/api/transactions/${saleId}/give-back`,
        earlier
          ? body
          : {
              ...body,
              correctiveDelivery: { medium: "print", printerId: shared, byDefault: true, ...claim },
            },
      );
      expect(answer.status, JSON.stringify(answer.json)).toBe(200);
      const r1 = await filedR1(answer);
      const [job] = await venue.db
        .select({ id: printJobs.id, printerId: printJobs.printerId })
        .from(printJobs)
        .where(eq(printJobs.saleId, r1));
      expect(job!.printerId).toBe(shared);
      expect(await storedChoiceOf(saleId)).not.toContainEqual(
        expect.objectContaining({ ownReceiptPrinter: true }),
      );
      expect(await chosenMark(job!.id)).toBe(true);
      await venue.db
        .update(printJobs)
        .set({ status: "failed", attempts: MAX_DELIVERY_ATTEMPTS })
        .where(eq(printJobs.id, job!.id));
      await venue.db
        .update(invoiceDeliveries)
        .set({
          status: "failed",
          failureCode: "transport_failed",
          reportedAt: new Date().toISOString(),
        })
        .where(eq(invoiceDeliveries.printJobId, job!.id));
      await receiptOffTheList();
      const retried = await send(
        mailApp,
        secondTill,
        "POST",
        `/api/transactions/${r1}/receipt-print/retry`,
        {},
      );
      expect(retried).toMatchObject({
        status: 409,
        json: { code: "invoice_delivery.printer_invalid" },
      });
      expect(await jobsOf(r1)).toHaveLength(1);
    },
  );
});

describe("a give-back sends the corrective full invoice the way staff chose", () => {
  it("emails it to the address staff typed, not the original's", async () => {
    const { saleId } = await fixture.fullInvoice(venue, { cash: "37.00" });
    await fixture.markDelivered(venue, saleId, {
      medium: "email",
      recipient: "accounts@harbour.example",
    });
    const body = await pressBody(saleId, {
      correctiveDelivery: { medium: "email", recipient: "ana@example.com" },
    });
    const answer = await give(saleId, body);
    expect(answer.status, JSON.stringify(answer.json)).toBe(200);
    const r1 = await filedR1(answer);
    expect(await deliveriesOf(r1)).toEqual([
      { medium: "email", recipient: "ana@example.com", printerId: null },
    ]);
    expect(await jobsOf(r1)).toEqual([]);
  });

  it("prints it on the A4 printer staff chose, though the original was emailed", async () => {
    const { saleId } = await fixture.fullInvoice(venue, { cash: "37.00" });
    await fixture.markDelivered(venue, saleId, {
      medium: "email",
      recipient: "accounts@harbour.example",
    });
    const body = await pressBody(saleId, {
      correctiveDelivery: { medium: "print", printerId: officeId },
    });
    const answer = await give(saleId, body);
    expect(answer.status, JSON.stringify(answer.json)).toBe(200);
    const r1 = await filedR1(answer);
    expect(await deliveriesOf(r1)).toEqual([
      { medium: "a4", recipient: null, printerId: officeId },
    ]);
  });

  it("prints it on the receipt printer staff chose when the original went on A4, without saying it fell back", async () => {
    const { saleId } = await fixture.fullInvoice(venue, { cash: "37.00" });
    await fixture.markDelivered(venue, saleId, { medium: "a4", pagePrinterId: officeId });
    await useOwnA4();
    const body = await pressBody(saleId, {
      correctiveDelivery: { medium: "print", printerId: receiptPrinterId() },
    });
    const answer = await give(saleId, body);
    expect(answer.status, JSON.stringify(answer.json)).toBe(200);
    const r1 = await filedR1(answer);
    expect(await jobsOf(r1)).toEqual([{ printerId: receiptPrinterId(), kind: "document" }]);
    expect(await deliveriesOf(r1)).toEqual([
      { medium: "receipt", recipient: null, printerId: null },
    ]);
    const part = (answer.json as { parts: { corrective?: Record<string, unknown> }[] }).parts[0]!;
    expect(part.corrective?.printedOnReceiptNotA4).toBe(false);
    // A resend of the same press answers the same, and sends nothing more.
    const again = await give(saleId, body);
    expect(again.status, JSON.stringify(again.json)).toBe(200);
    const resent = (again.json as { parts: { corrective?: Record<string, unknown> }[] }).parts[0]!;
    expect(resent.corrective?.printedOnReceiptNotA4).toBe(false);
    expect(await jobsOf(r1)).toHaveLength(1);
  });

  it("lays it out for the paper of the receipt printer staff chose", async () => {
    const narrow = await inTx(venue, (tx) =>
      createPrinter(tx, {
        name: "Narrow receipt",
        transport: "cloud_poll",
        pollId: `poll-${randomUUID()}`,
      }),
    );
    await venue.db.update(printers).set({ paperWidth: "58mm" }).where(eq(printers.id, narrow.id));
    const [device] = await venue.db
      .select({ profileId: devices.deviceProfileId })
      .from(devices)
      .where(eq(devices.id, venue.deviceId));
    await inTx(venue, (tx) =>
      setPrinterListsForTest(tx, device!.profileId, {
        invoice: { ids: [officeId, receiptPrinterId(), narrow.id], defaultId: null },
      }),
    );
    onTestFinished(async () => {
      await inTx(venue, (tx) =>
        setPrinterListsForTest(tx, device!.profileId, {
          invoice: { ids: [officeId, receiptPrinterId()], defaultId: null },
        }),
      );
      await inTx(venue, (tx) => deletePrinter(tx, narrow.id));
    });
    const { saleId } = await fixture.fullInvoice(venue, { cash: "37.00" });
    const body = await pressBody(saleId, {
      correctiveDelivery: { medium: "print", printerId: narrow.id },
    });
    const answer = await give(saleId, body);
    expect(answer.status, JSON.stringify(answer.json)).toBe(200);
    const r1 = await filedR1(answer);
    const [job] = await venue.db
      .select({ printerId: printJobs.printerId, payload: printJobs.payload })
      .from(printJobs)
      .where(eq(printJobs.saleId, r1));
    expect(job!.printerId).toBe(narrow.id);
    const widest = Math.max(...printedLines(job!.payload).map((line) => line.trimEnd().length));
    expect(widest).toBeLessThanOrEqual(columnsFor("58mm"));
  });

  it("lets Find a bill retry a failed chosen receipt print of the corrective only on the till's own invoice printer, as for any print request", async () => {
    const { saleId } = await fixture.fullInvoice(venue, { cash: "37.00" });
    await fixture.markDelivered(venue, saleId, { medium: "a4", pagePrinterId: officeId });
    await useOwnA4();
    const receipt = receiptPrinterId();
    const answer = await give(
      saleId,
      await pressBody(saleId, { correctiveDelivery: { medium: "print", printerId: receipt } }),
    );
    expect(answer.status, JSON.stringify(answer.json)).toBe(200);
    const r1 = await filedR1(answer);
    const [job] = await venue.db
      .select({ id: printJobs.id })
      .from(printJobs)
      .where(eq(printJobs.saleId, r1));
    await venue.db
      .update(printJobs)
      .set({ status: "failed", attempts: MAX_DELIVERY_ATTEMPTS })
      .where(eq(printJobs.id, job!.id));
    await venue.db
      .update(invoiceDeliveries)
      .set({
        status: "failed",
        failureCode: "transport_failed",
        reportedAt: new Date().toISOString(),
      })
      .where(eq(invoiceDeliveries.printJobId, job!.id));
    const findABill = (method: string, path: string, body?: unknown) =>
      send(mailApp, adminCookie, method, `/api/transactions/${r1}${path}`, body);

    // This till's invoice printer is the A4 one, so Find a bill prints no full invoice on the
    // receipt printer, the corrective's retry included, and offers the A4 printer instead.
    expect(
      await findABill("POST", "/deliveries", {
        medium: "print",
        requestKey: randomUUID(),
        printerId: receipt,
      }),
    ).toMatchObject({ status: 409, json: { code: "invoice_delivery.printer_invalid" } });
    expect((await findABill("GET", "/receipt-print")).json).toMatchObject({
      status: "failed",
      jobId: job!.id,
      canRetry: true,
      printerWithdrawn: true,
    });
    expect((await findABill("GET", "/deliveries")).json).toMatchObject({
      actions: { retryOriginal: null, print: { printers: [{ id: officeId }] } },
    });
    expect(await findABill("POST", "/receipt-print/retry", {})).toMatchObject({
      status: 409,
      json: { code: "invoice_delivery.printer_invalid" },
    });
    expect(await jobsOf(r1)).toHaveLength(1);

    // Once the receipt printer is the till's invoice printer again, the same retry is sent.
    await venue.db
      .update(devices)
      .set({ invoicePrinterId: receipt })
      .where(eq(devices.id, venue.deviceId));
    expect((await findABill("GET", "/receipt-print")).json).not.toHaveProperty("printerWithdrawn");
    const retried = await findABill("POST", "/receipt-print/retry", {});
    expect(retried.status, JSON.stringify(retried.json)).toBe(200);
    expect(await jobsOf(r1)).toEqual([
      { printerId: receipt, kind: "document" },
      { printerId: receipt, kind: "document" },
    ]);
  });

  it("refuses the same press sent again without the choice, and still says it did not fall back from A4 when it is sent again with it", async () => {
    const { saleId } = await fixture.fullInvoice(venue, { cash: "37.00" });
    await fixture.markDelivered(venue, saleId, { medium: "a4", pagePrinterId: officeId });
    await useOwnA4();
    const body = await pressBody(saleId, {
      correctiveDelivery: { medium: "print", printerId: receiptPrinterId() },
    });
    const answer = await give(saleId, body);
    expect(answer.status, JSON.stringify(answer.json)).toBe(200);
    const r1 = await filedR1(answer);
    const bare: Record<string, unknown> = { ...body };
    delete bare.correctiveDelivery;
    const refused = await give(saleId, bare);
    expect(refused.status, JSON.stringify(refused.json)).toBe(409);
    expect(refused.json).toEqual(reusedCorrection(body));
    const again = await give(saleId, body);
    expect(again.status, JSON.stringify(again.json)).toBe(200);
    const resent = (again.json as { parts: { corrective?: Record<string, unknown> }[] }).parts[0]!;
    expect(resent.corrective?.printedOnReceiptNotA4).toBe(false);
    expect(await jobsOf(r1)).toHaveLength(1);
  });

  it("refuses the same press sent again naming the receipt printer, and still says it fell back from A4 when it is sent again as it was", async () => {
    const { saleId } = await fixture.fullInvoice(venue, { cash: "37.00" });
    await fixture.markDelivered(venue, saleId, { medium: "a4", pagePrinterId: officeId });
    await officeOffTheList();
    const body = await pressBody(saleId);
    const answer = await give(saleId, body);
    expect(answer.status, JSON.stringify(answer.json)).toBe(200);
    const r1 = await filedR1(answer);
    const part = (answer.json as { parts: { corrective?: Record<string, unknown> }[] }).parts[0]!;
    expect(part.corrective?.printedOnReceiptNotA4).toBe(true);
    const refused = await give(saleId, {
      ...body,
      correctiveDelivery: { medium: "print", printerId: receiptPrinterId() },
    });
    expect(refused.status, JSON.stringify(refused.json)).toBe(409);
    expect(refused.json).toEqual(reusedCorrection(body));
    const again = await give(saleId, body);
    expect(again.status, JSON.stringify(again.json)).toBe(200);
    const resent = (again.json as { parts: { corrective?: Record<string, unknown> }[] }).parts[0]!;
    expect(resent.corrective?.printedOnReceiptNotA4).toBe(true);
    expect(await jobsOf(r1)).toHaveLength(1);
  });

  it("files a hand-keyed card's R1 after the press the way staff chose", async () => {
    const { saleId } = await fixture.fullInvoice(venue, { card: "37.00" });
    const way = fixture.tenderOf(venue, saleId, "card");
    const body = await pressBody(saleId, {
      way,
      correctiveDelivery: { medium: "email", recipient: "ana@example.com" },
    });
    const answer = await give(saleId, {
      ...body,
      manualConfirmed: true,
      override: { personId: venue.adminId, pin: "1234" },
    });
    expect(answer.status, JSON.stringify(answer.json)).toBe(200);
    const r1 = await filedR1(answer);
    expect(await deliveriesOf(r1)).toEqual([
      { medium: "email", recipient: "ana@example.com", printerId: null },
    ]);
  });

  it("files a reader card's R1 the way staff chose", async () => {
    const { saleId } = await fixture.fullInvoice(venue, { reader: "37.00" });
    const way = fixture.tenderOf(venue, saleId, "card");
    const body = await pressBody(saleId, {
      way,
      correctiveDelivery: { medium: "print", printerId: officeId },
    });
    const answer = await give(saleId, body);
    expect(answer.status, JSON.stringify(answer.json)).toBe(200);
    const r1 = await filedR1(answer);
    expect(await deliveriesOf(r1)).toEqual([
      { medium: "a4", recipient: null, printerId: officeId },
    ]);
  });
});

const storedChoiceOf = async (saleId: string) =>
  (
    await venue.db
      .select({ delivery: invoiceCorrections.delivery })
      .from(invoiceCorrections)
      .where(eq(invoiceCorrections.originalSaleId, saleId))
  ).map((row) => row.delivery);

const correctionsOf = (saleId: string) =>
  venue.db
    .select({
      state: invoiceCorrections.state,
      correctiveSaleId: invoiceCorrections.correctiveSaleId,
    })
    .from(invoiceCorrections)
    .where(eq(invoiceCorrections.originalSaleId, saleId));

/** A hand-keyed card press choosing `chosen` (null: nothing) whose automatic filing is refused
 * once, leaving its correction open; answers the press's body. */
async function leftOpen(
  saleId: string,
  chosen: { medium: "print"; printerId: string } | { medium: "email"; recipient: string } | null = {
    medium: "print",
    printerId: officeId,
  },
) {
  const way = fixture.tenderOf(venue, saleId, "card");
  const body = await pressBody(saleId, {
    way,
    ...(chosen === null ? {} : { correctiveDelivery: chosen }),
  });
  const full = {
    ...body,
    manualConfirmed: true,
    override: { personId: venue.adminId, pin: "1234" },
  };
  automaticFiling.refuseOnce = true;
  onTestFinished(() => {
    automaticFiling.refuseOnce = false;
  });
  const first = await give(saleId, full);
  expect(first.status, JSON.stringify(first.json)).toBe(200);
  expect(await correctionsOf(saleId)).toEqual([{ state: "open", correctiveSaleId: null }]);
  return full;
}

/** Files the open correction on `saleId` with File now on the second till; its R1. */
async function filedOnSecondTill(saleId: string) {
  const [correction] = await venue.db
    .select({ id: invoiceCorrections.id })
    .from(invoiceCorrections)
    .where(eq(invoiceCorrections.originalSaleId, saleId));
  const otherTill = await inTx(venue, (tx) => fixture.adminTillCookie(tx, venue, true));
  const read = await send(mailApp, otherTill, "GET", `/api/invoice-corrections/${correction!.id}`);
  const filed = await send(
    mailApp,
    otherTill,
    "POST",
    `/api/invoice-corrections/${correction!.id}/file`,
    { expectedSplit: (read.json as { fileNow: { vatBreakdown: unknown } }).fileNow.vatBreakdown },
  );
  expect(filed.status, JSON.stringify(filed.json)).toBe(200);
  return (filed.json as { correctiveSaleId: string }).correctiveSaleId;
}

/** Takes the shared till profile's `print-receipt` away until the test ends; answers what gives
 * it back sooner. */
async function tillsMayNotPrint() {
  const [profile] = await venue.db
    .select({ id: deviceProfiles.id, capabilities: deviceProfiles.capabilities })
    .from(deviceProfiles)
    .innerJoin(devices, eq(devices.deviceProfileId, deviceProfiles.id))
    .where(eq(devices.id, venue.device2Id));
  const capabilities = profile!.capabilities as string[];
  await venue.db
    .update(deviceProfiles)
    .set({ capabilities: capabilities.filter((action) => action !== "print-receipt") })
    .where(eq(deviceProfiles.id, profile!.id));
  const giveBack = async () => {
    await venue.db
      .update(deviceProfiles)
      .set({ capabilities })
      .where(eq(deviceProfiles.id, profile!.id));
  };
  onTestFinished(giveBack);
  return giveBack;
}

/** Takes the first till's receipt printer off its profile's invoice list until the test ends. */
async function receiptOffTheList() {
  const [device] = await venue.db
    .select({ profileId: devices.deviceProfileId })
    .from(devices)
    .where(eq(devices.id, venue.deviceId));
  await inTx(venue, (tx) =>
    setPrinterListsForTest(tx, device!.profileId, {
      invoice: { ids: [officeId], defaultId: null },
    }),
  );
  onTestFinished(async () => {
    await inTx(venue, (tx) =>
      setPrinterListsForTest(tx, device!.profileId, {
        invoice: { ids: [officeId, receiptPrinterId()], defaultId: null },
      }),
    );
  });
}

/** Takes Office off the till profile's invoice list until the test ends. */
async function officeOffTheList() {
  const [device] = await venue.db
    .select({ profileId: devices.deviceProfileId })
    .from(devices)
    .where(eq(devices.id, venue.deviceId));
  await inTx(venue, (tx) =>
    setPrinterListsForTest(tx, device!.profileId, {
      invoice: { ids: [receiptPrinterId()], defaultId: null },
    }),
  );
  onTestFinished(async () => {
    await inTx(venue, (tx) =>
      setPrinterListsForTest(tx, device!.profileId, {
        invoice: { ids: [officeId, receiptPrinterId()], defaultId: null },
      }),
    );
  });
}

describe("the way staff chose is kept on the correction, and a corrective filed later goes that way", () => {
  it("sends a late card answer's R1 the way staff chose, not the way the original went", async () => {
    const { saleId } = await fixture.fullInvoice(venue, { reader: "37.00" });
    await fixture.markDelivered(venue, saleId, {
      medium: "email",
      recipient: "accounts@harbour.example",
    });
    const way = fixture.tenderOf(venue, saleId, "card");
    venue.card.scriptNextRefund({
      made: "completed",
      answer: { kind: "uncertain", reason: "network" },
    });
    const answer = await give(
      saleId,
      await pressBody(saleId, {
        way,
        correctiveDelivery: { medium: "print", printerId: officeId },
      }),
    );
    expect(answer.status, JSON.stringify(answer.json)).toBe(200);
    expect(answer.json).toMatchObject({ parts: [{ kind: "correction", state: "pending" }] });
    expect(await storedChoiceOf(saleId)).toEqual([{ medium: "print", printerId: officeId }]);
    await recoverTenderRefunds({
      db: venue.db,
      backend: venue.backend,
      clock: venue.clock,
      admission: testTradingAdmission(),
      cfg: venue.cfg,
      refundProviderFor: refundProvidersOf({ pool: venue.pool }),
      invoiceEmailAvailable: () => Promise.resolve(true),
    });
    const r1 = await filedR1(answer);
    expect(await deliveriesOf(r1)).toEqual([
      { medium: "a4", recipient: null, printerId: officeId },
    ]);
  });

  it("sends the R1 the way staff chose when another till files the correction the press left open", async () => {
    const { saleId } = await fixture.fullInvoice(venue, { card: "37.00" });
    await leftOpen(saleId, { medium: "email", recipient: "ana@example.com" });
    const r1 = await filedOnSecondTill(saleId);
    expect(await deliveriesOf(r1)).toEqual([
      { medium: "email", recipient: "ana@example.com", printerId: null },
    ]);
    expect(await jobsOf(r1)).toEqual([]);
  });

  it("emails the R1 to the address staff chose when a till that may not print files it", async () => {
    const { saleId } = await fixture.fullInvoice(venue, { card: "37.00" });
    await fixture.markDelivered(venue, saleId, {
      medium: "email",
      recipient: "accounts@harbour.example",
    });
    await leftOpen(saleId, { medium: "email", recipient: "ana@example.com" });
    await tillsMayNotPrint();
    const r1 = await filedOnSecondTill(saleId);
    expect(await deliveriesOf(r1)).toEqual([
      { medium: "email", recipient: "ana@example.com", printerId: null },
    ]);
  });

  it("prints the R1 on the printer staff chose when a till not offered it files it", async () => {
    const { saleId } = await fixture.fullInvoice(venue, { card: "37.00" });
    await leftOpen(saleId, { medium: "print", printerId: officeId });
    await officeOffTheList();
    const r1 = await filedOnSecondTill(saleId);
    expect(await deliveriesOf(r1)).toEqual([
      { medium: "a4", recipient: null, printerId: officeId },
    ]);
  });

  it("prints a reader's R1 on the printer staff chose though it left this till's list after the press", async () => {
    const { saleId } = await fixture.fullInvoice(venue, { reader: "37.00" });
    const way = fixture.tenderOf(venue, saleId, "card");
    const body = await pressBody(saleId, {
      way,
      correctiveDelivery: { medium: "print", printerId: officeId },
    });
    automaticFiling.before = officeOffTheList;
    onTestFinished(() => {
      automaticFiling.before = null;
    });
    const answer = await give(saleId, body);
    expect(answer.status, JSON.stringify(answer.json)).toBe(200);
    expect(automaticFiling.before).toBeNull();
    const r1 = await filedR1(answer);
    expect(await deliveriesOf(r1)).toEqual([
      { medium: "a4", recipient: null, printerId: officeId },
    ]);
  });

  it("keeps the way the window showed when staff chose none, and answers the same press sent again", async () => {
    const { saleId } = await fixture.fullInvoice(venue, { cash: "37.00" });
    const body = await pressBody(saleId);
    const answer = await give(saleId, body);
    expect(answer.status, JSON.stringify(answer.json)).toBe(200);
    const shown = {
      medium: "print",
      printerId: receiptPrinterId(),
      byDefault: true,
      ownReceiptPrinter: true,
    };
    expect(await storedChoiceOf(saleId)).toEqual([shown]);
    const r1 = await filedR1(answer);
    const before = await deliveriesOf(r1);
    const again = await give(saleId, body);
    expect(again.status, JSON.stringify(again.json)).toBe(200);
    expect(await storedChoiceOf(saleId)).toEqual([shown]);
    expect(await deliveriesOf(r1)).toEqual(before);
    expect(await jobsOf(r1)).toHaveLength(1);
  });

  it("refuses a resend naming the way the window showed when the press chose none, writing nothing", async () => {
    const { saleId } = await fixture.fullInvoice(venue, { cash: "37.00" });
    const body = await pressBody(saleId);
    const answer = await give(saleId, body);
    expect(answer.status, JSON.stringify(answer.json)).toBe(200);
    const r1 = await filedR1(answer);
    const before = { written: await writtenOn(saleId), deliveries: await deliveriesOf(r1) };
    const refused = await give(saleId, {
      ...body,
      correctiveDelivery: { medium: "print", printerId: receiptPrinterId() },
    });
    expect(refused.status, JSON.stringify(refused.json)).toBe(409);
    expect(refused.json).toEqual(reusedCorrection(body));
    expect({ written: await writtenOn(saleId), deliveries: await deliveriesOf(r1) }).toEqual(
      before,
    );
    expect(await jobsOf(r1)).toHaveLength(1);
  });

  it("prints the R1 on the receipt printer the pressing till showed when nobody chose and another till files it", async () => {
    const { saleId } = await fixture.fullInvoice(venue, { card: "37.00" });
    await leftOpen(saleId, null);
    const pressed = receiptPrinterId();
    expect(await storedChoiceOf(saleId)).toEqual([
      { medium: "print", printerId: pressed, byDefault: true, ownReceiptPrinter: true },
    ]);
    const own = await inTx(venue, (tx) =>
      createPrinter(tx, {
        name: "Second till receipt",
        transport: "cloud_poll",
        pollId: `poll-${randomUUID()}`,
      }),
    );
    const [second] = await venue.db
      .select({ receipt: devices.receiptPrinterId })
      .from(devices)
      .where(eq(devices.id, venue.device2Id));
    await venue.db
      .update(devices)
      .set({ receiptPrinterId: own.id })
      .where(eq(devices.id, venue.device2Id));
    onTestFinished(async () => {
      await venue.db
        .update(devices)
        .set({ receiptPrinterId: second!.receipt })
        .where(eq(devices.id, venue.device2Id));
    });
    const r1 = await filedOnSecondTill(saleId);
    expect(await jobsOf(r1)).toEqual([{ printerId: pressed, kind: "document" }]);
  });

  it("still says it printed on the receipt printer, not A4, when nobody chose, the original went on A4 and the till has no A4", async () => {
    const { saleId } = await fixture.fullInvoice(venue, { card: "37.00" });
    await fixture.markDelivered(venue, saleId, { medium: "a4", pagePrinterId: officeId });
    await officeOffTheList();
    const resend = await give(saleId, await leftOpen(saleId, null));
    expect(resend.status, JSON.stringify(resend.json)).toBe(200);
    expect(await storedChoiceOf(saleId)).toEqual([
      {
        medium: "print",
        printerId: receiptPrinterId(),
        byDefault: true,
        ownReceiptPrinter: true,
        previousWayA4: true,
      },
    ]);
    const part = (resend.json as { parts: { corrective?: Record<string, unknown> }[] }).parts[0]!;
    expect(part.corrective?.printedOnReceiptNotA4).toBe(true);
  });

  it("answers a resend carrying the same choice, its fields in another order, sending nothing more", async () => {
    const { saleId } = await fixture.fullInvoice(venue, { cash: "37.00" });
    const body = await pressBody(saleId, {
      correctiveDelivery: { medium: "print", printerId: officeId },
    });
    const answer = await give(saleId, body);
    expect(answer.status, JSON.stringify(answer.json)).toBe(200);
    const r1 = await filedR1(answer);
    const again = await give(saleId, {
      ...body,
      correctiveDelivery: { printerId: officeId.toUpperCase(), medium: "print" },
    });
    expect(again.status, JSON.stringify(again.json)).toBe(200);
    expect(await deliveriesOf(r1)).toEqual([
      { medium: "a4", recipient: null, printerId: officeId },
    ]);
  });

  const choiceNamed = (name: "office" | "email" | "email2" | "none") =>
    name === "office"
      ? { medium: "print" as const, printerId: officeId }
      : name === "email" || name === "email2"
        ? {
            medium: "email" as const,
            recipient: name === "email" ? "ana@example.com" : "bea@example.com",
          }
        : undefined;

  it.each([
    ["another choice", "office", "email"],
    ["no choice", "office", "none"],
    ["a choice where none was made", "none", "office"],
    ["another address", "email", "email2"],
  ] as const)(
    "refuses a resend carrying %s as a reused submission, keeping the stored choice",
    async (_, first, resent) => {
      const { saleId } = await fixture.fullInvoice(venue, { cash: "37.00" });
      const firstChoice = choiceNamed(first);
      const body: Record<string, unknown> = await pressBody(
        saleId,
        firstChoice === undefined ? {} : { correctiveDelivery: firstChoice },
      );
      const answer = await give(saleId, body);
      expect(answer.status, JSON.stringify(answer.json)).toBe(200);
      const r1 = await filedR1(answer);
      const before = await deliveriesOf(r1);
      const again: Record<string, unknown> = { ...body, correctiveDelivery: choiceNamed(resent) };
      if (again.correctiveDelivery === undefined) delete again.correctiveDelivery;
      const refused = await give(saleId, again);
      expect(refused.status, JSON.stringify(refused.json)).toBe(409);
      expect(refused.json).toEqual(reusedCorrection(body));
      expect(await storedChoiceOf(saleId)).toEqual([
        firstChoice ?? {
          medium: "print",
          printerId: receiptPrinterId(),
          byDefault: true,
          ownReceiptPrinter: true,
        },
      ]);
      expect(await deliveriesOf(r1)).toEqual(before);
    },
  );

  it("keeps the way, kept mark included, on the rest a reader's pending extra leaves, and the rest's press files the R1 that way", async () => {
    const billId = await tabWith(venue, "Steak", "House salad");
    await fixture.chooseFullInvoice(venue, billId);
    await fixture.payPart(venue, billId, { reader: "40.00" }, { applied: "37.00", tip: "3.00" });
    const saleId = await fixture.saleOf(venue, billId);
    const way = fixture.tenderOf(venue, saleId, "card");
    const kept = { medium: "print" as const, printerId: officeId, byDefault: true as const };
    const body = await pressBody(saleId, { extra: "3.00", way, correctiveDelivery: kept });
    venue.card.scriptNextRefund({ made: false, answer: { kind: "uncertain", reason: "network" } });
    const answer = await give(saleId, body);
    expect(answer.status, JSON.stringify(answer.json)).toBe(200);
    expect(answer.json).toMatchObject({
      parts: [
        { kind: "extra", state: "pending" },
        { kind: "correction", state: "not_started" },
      ],
    });
    const rest = (answer.json as { rest: GiveBackRequest }).rest;
    expect(rest).toEqual({
      purpose: "goodwill",
      amount: "10.00",
      extra: "0.00",
      way,
      correctiveDelivery: { medium: "print", printerId: officeId, byDefault: true },
    });

    const extraId = (answer.json as { parts: { refundId: string }[] }).parts[0]!.refundId;
    const retried = await send(
      mailApp,
      adminCookie,
      "POST",
      `/api/tender-refunds/${extraId}/retry`,
      {},
    );
    expect(retried.json, JSON.stringify(retried.json)).toMatchObject({ state: "completed" });
    const finished = await give(
      saleId,
      await fixture.giveBackBody(venue, adminCookie, saleId, rest, reasonId, mailApp),
    );
    expect(finished.status, JSON.stringify(finished.json)).toBe(200);
    expect(await storedChoiceOf(saleId)).toEqual([kept]);
    expect(await deliveriesOf(await filedR1(finished))).toEqual([
      { medium: "a4", recipient: null, printerId: officeId },
    ]);
  });
});

describe("a correction finished later answers how its corrective full invoice went", () => {
  /** Files the correction a hand-keyed card press left open on `saleId`, with File now on this till. */
  async function fileLeftOpen(saleId: string) {
    const [correction] = await venue.db
      .select({ id: invoiceCorrections.id })
      .from(invoiceCorrections)
      .where(eq(invoiceCorrections.originalSaleId, saleId));
    const read = await send(
      mailApp,
      adminCookie,
      "GET",
      `/api/invoice-corrections/${correction!.id}`,
    );
    return send(mailApp, adminCookie, "POST", `/api/invoice-corrections/${correction!.id}/file`, {
      expectedSplit: (read.json as { fileNow: { vatBreakdown: unknown } }).fileNow.vatBreakdown,
    });
  }
  const numberOf = (saleId: string) =>
    inTx(venue, (tx) => readInvoiceNumber(tx, brandSaleId(saleId)));

  it("answers the corrective File now filed, with its number, customer, amount and send", async () => {
    const { saleId } = await fixture.fullInvoice(venue, { card: "37.00" });
    await leftOpen(saleId, { medium: "print", printerId: officeId });
    const filed = await fileLeftOpen(saleId);
    expect(filed.status, JSON.stringify(filed.json)).toBe(200);
    const r1 = (filed.json as { correctiveSaleId: string }).correctiveSaleId;
    expect((filed.json as { corrective: unknown }).corrective).toEqual({
      saleId: r1,
      invoiceNumber: await numberOf(r1),
      customerName: "Harbour Foods",
      amount: "10.00",
      delivery: expect.objectContaining({ medium: "a4", printerName: "Office" }),
      printedOnReceiptNotA4: false,
    });
    const reread = await send(
      mailApp,
      adminCookie,
      "GET",
      `/api/invoice-corrections/${(filed.json as { id: string }).id}`,
    );
    expect(reread.json).toMatchObject({ corrective: { saleId: r1, amount: "10.00" } });
  });

  it("answers the corrective the last cash given back filed, queued on this till's receipt printer", async () => {
    const { saleId } = await fixture.fullInvoice(venue, { cash: "37.00" });
    const id = await openedCorrection(
      venue,
      saleId,
      {
        submissionId: randomUUID(),
        gross: "10.00",
        reasonId,
        expectedSplit: await previewedSplit(venue, saleId, { gross: "10.00" }),
      },
      adminCookie,
    );
    expect(await storedChoiceOf(saleId)).toEqual([
      { medium: "print", printerId: receiptPrinterId(), byDefault: true, ownReceiptPrinter: true },
    ]);
    const cash = await send(mailApp, adminCookie, "POST", `/api/invoice-corrections/${id}/cash`, {
      submissionId: randomUUID(),
      amount: "10.00",
    });
    expect(cash.status, JSON.stringify(cash.json)).toBe(200);
    const correction = (cash.json as { correction: { state: string; correctiveSaleId: string } })
      .correction;
    expect(correction).toMatchObject({ state: "filed" });
    expect((correction as { corrective?: unknown }).corrective).toEqual({
      saleId: correction.correctiveSaleId,
      invoiceNumber: await numberOf(correction.correctiveSaleId),
      customerName: "Harbour Foods",
      amount: "10.00",
      delivery: expect.objectContaining({ medium: "receipt", status: "queued" }),
      printedOnReceiptNotA4: false,
    });
  });

  it("leaves the corrective out, and still answers the filing, when reading it fails", async () => {
    const { saleId } = await fixture.fullInvoice(venue, { card: "37.00" });
    await leftOpen(saleId, { medium: "print", printerId: officeId });
    sentReadFault.on = true;
    onTestFinished(() => {
      sentReadFault.on = false;
    });
    const filed = await fileLeftOpen(saleId);
    expect(filed.status, JSON.stringify(filed.json)).toBe(200);
    expect(filed.json).toMatchObject({ state: "filed", correctiveSaleId: expect.any(String) });
    expect(filed.json).not.toHaveProperty("corrective");
    expect(await correctionsOf(saleId)).toEqual([
      {
        state: "filed",
        correctiveSaleId: (filed.json as { correctiveSaleId: string }).correctiveSaleId,
      },
    ]);
  });
});

describe("Find a bill retries a failed print of a corrective that went the way the window showed, staff choosing none", () => {
  it.each([
    {
      where: "on the till that pressed, whose invoice printer is the A4 one",
      filed: async () => {
        await useOwnA4();
        const { saleId } = await fixture.fullInvoice(venue, { cash: "37.00" });
        const answer = await give(saleId, await pressBody(saleId));
        expect(answer.status, JSON.stringify(answer.json)).toBe(200);
        return { r1: await filedR1(answer), viewer: adminCookie };
      },
    },
    {
      where: "on the till that pressed, which has no invoice printer",
      filed: async () => {
        const { saleId } = await fixture.fullInvoice(venue, { cash: "37.00" });
        const answer = await give(saleId, await pressBody(saleId));
        expect(answer.status, JSON.stringify(answer.json)).toBe(200);
        return { r1: await filedR1(answer), viewer: adminCookie };
      },
    },
    {
      where: "on another till that filed it with File now",
      filed: async () => {
        const { saleId } = await fixture.fullInvoice(venue, { card: "37.00" });
        await leftOpen(saleId, null);
        const r1 = await filedOnSecondTill(saleId);
        return { r1, viewer: await inTx(venue, (tx) => fixture.adminTillCookie(tx, venue, true)) };
      },
    },
    {
      where:
        "on another till that filed it with File now after the pressing till's receipt printer changed",
      filed: async () => {
        const { saleId } = await fixture.fullInvoice(venue, { card: "37.00" });
        await leftOpen(saleId, null);
        await secondTillOwnReceiptPrinter(venue.deviceId);
        const r1 = await filedOnSecondTill(saleId);
        return { r1, viewer: await inTx(venue, (tx) => fixture.adminTillCookie(tx, venue, true)) };
      },
    },
  ])("sends it again on the same receipt printer $where", async ({ filed }) => {
    const pressed = receiptPrinterId();
    const { r1, viewer } = await filed();
    const [job] = await venue.db
      .select({ id: printJobs.id })
      .from(printJobs)
      .where(eq(printJobs.saleId, r1));
    expect(await chosenMark(job!.id)).toBe(false);
    await venue.db
      .update(printJobs)
      .set({ status: "failed", attempts: MAX_DELIVERY_ATTEMPTS })
      .where(eq(printJobs.id, job!.id));
    await venue.db
      .update(invoiceDeliveries)
      .set({
        status: "failed",
        failureCode: "transport_failed",
        reportedAt: new Date().toISOString(),
      })
      .where(eq(invoiceDeliveries.printJobId, job!.id));
    const findABill = (method: string, path: string, body?: unknown) =>
      send(mailApp, viewer, method, `/api/transactions/${r1}${path}`, body);

    const status = (await findABill("GET", "/receipt-print")).json;
    expect(status).toMatchObject({ status: "failed", jobId: job!.id, canRetry: true });
    expect(status).not.toHaveProperty("printerWithdrawn");
    expect((await findABill("GET", "/deliveries")).json).toMatchObject({
      actions: { retryOriginal: { medium: "receipt" } },
    });
    const retried = await findABill("POST", "/receipt-print/retry", {});
    expect(retried.status, JSON.stringify(retried.json)).toBe(200);
    expect(await jobsOf(r1)).toEqual([
      { printerId: pressed, kind: "document" },
      { printerId: pressed, kind: "document" },
    ]);
  });
});

describe("a give-back refuses a corrective way that is no longer there, before anything is filed or money moves", () => {
  it("refuses a printer switched off since the preview, under its field", async () => {
    const { saleId } = await fixture.fullInvoice(venue, { cash: "37.00" });
    const body = await pressBody(saleId, {
      correctiveDelivery: { medium: "print", printerId: officeId },
    });
    await venue.db.update(printers).set({ active: false }).where(eq(printers.id, officeId));
    onTestFinished(async () => {
      await venue.db.update(printers).set({ active: true }).where(eq(printers.id, officeId));
    });
    const answer = await give(saleId, body);
    expect(answer.status).toBe(409);
    expect(answer.json).toEqual({
      code: "invoice_delivery.printer_invalid",
      params: { field: "correctiveDelivery.printerId" },
    });
    expect(await writtenOn(saleId)).toEqual(NOTHING);
  });

  it("refuses email when this box cannot send it", async () => {
    const { saleId } = await fixture.fullInvoice(venue, { cash: "37.00" });
    const body = await pressBody(saleId, {}, venue.app);
    const answer = await give(
      saleId,
      { ...body, correctiveDelivery: { medium: "email", recipient: "ana@example.com" } },
      venue.app,
    );
    expect(answer.status).toBe(409);
    expect(answer.json).toEqual({
      code: "invoice_delivery.email_unavailable",
      params: { field: "correctiveDelivery.recipient" },
    });
    expect(await writtenOn(saleId)).toEqual(NOTHING);
  });

  it("refuses an address that is not one", async () => {
    const { saleId } = await fixture.fullInvoice(venue, { cash: "37.00" });
    const body = await pressBody(saleId);
    const answer = await give(saleId, {
      ...body,
      correctiveDelivery: { medium: "email", recipient: "not an address" },
    });
    expect(answer.status).toBe(400);
    expect(answer.json).toEqual({
      code: "management.request_invalid",
      params: { field: "correctiveDelivery.recipient" },
    });
    expect(await writtenOn(saleId)).toEqual(NOTHING);
  });

  it("refuses a way for a give-back that files no corrective full invoice", async () => {
    const billId = await tabWith(venue, "Steak");
    await fixture.payPart(venue, billId, { cash: "25.00" });
    const saleId = await fixture.saleOf(venue, billId);
    const body = await pressBody(saleId);
    const answer = await give(saleId, {
      ...body,
      correctiveDelivery: { medium: "print", printerId: officeId },
    });
    expect(answer.status).toBe(400);
    expect(answer.json).toEqual({
      code: "management.request_invalid",
      params: { field: "correctiveDelivery" },
    });
    expect(await writtenOn(saleId)).toEqual(NOTHING);
  });

  it("refuses a way on a resend of a press that filed a corrective simplified invoice, writing nothing more", async () => {
    const billId = await tabWith(venue, "Steak");
    await fixture.payPart(venue, billId, { cash: "25.00" });
    const saleId = await fixture.saleOf(venue, billId);
    const body = await pressBody(saleId);
    expect((await give(saleId, body)).status).toBe(200);
    const before = await writtenOn(saleId);
    const answer = await give(saleId, {
      ...body,
      correctiveDelivery: { medium: "print", printerId: officeId },
    });
    expect(answer.status).toBe(409);
    expect(answer.json).toEqual(reusedCorrection(body));
    expect(await writtenOn(saleId)).toEqual(before);
  });

  it("refuses a way on a resend of a press that gives back only an extra, writing nothing more", async () => {
    const billId = await tabWith(venue, "Steak", "House salad");
    await fixture.chooseFullInvoice(venue, billId);
    await fixture.payPart(venue, billId, { cash: "36.00" });
    await fixture.payPart(venue, billId, { reader: "1.00" }, { addedTip: "2.00", tip: "2.00" });
    const saleId = await fixture.saleOf(venue, billId);
    const body = await fixture.giveBackBody(
      venue,
      adminCookie,
      saleId,
      ask("extra", "2.00", { way: fixture.tenderOf(venue, saleId, "card") }),
      reasonId,
      mailApp,
    );
    expect((await give(saleId, body)).status).toBe(200);
    const before = await writtenOn(saleId);
    const answer = await give(saleId, {
      ...body,
      correctiveDelivery: { medium: "print", printerId: officeId },
    });
    expect(answer.status).toBe(400);
    expect(answer.json).toEqual({
      code: "management.request_invalid",
      params: { field: "correctiveDelivery" },
    });
    expect(await writtenOn(saleId)).toEqual(before);
  });
});

describe("a press keeping the way the window showed is refused before anything is written once that way cannot be used here, or with a kept mark that is not true", () => {
  const ORIGINAL = "accounts@harbour.example";

  it("refuses the shown email once this box can no longer send it, though the press names it", async () => {
    const { saleId } = await fixture.fullInvoice(venue, { cash: "37.00" });
    await fixture.markDelivered(venue, saleId, { medium: "email", recipient: ORIGINAL });
    const shown = await preview(saleId, ask("goodwill", "10.00"));
    expect((shown.json.corrective as { default: unknown }).default).toEqual({
      medium: "email",
      recipient: ORIGINAL,
    });
    const body = await pressBody(saleId, {
      correctiveDelivery: { medium: "email", recipient: ORIGINAL, byDefault: true },
    });
    const answer = await give(saleId, body, venue.app);
    expect(answer.status, JSON.stringify(answer.json)).toBe(409);
    expect(answer.json).toEqual({
      code: "invoice_delivery.email_unavailable",
      params: { field: "correctiveDelivery.recipient" },
    });
    expect(await writtenOn(saleId)).toEqual(NOTHING);
  });

  it("refuses the shown receipt printer once it is switched off", async () => {
    const { saleId } = await fixture.fullInvoice(venue, { cash: "37.00" });
    const receipt = receiptPrinterId();
    const body = await pressBody(saleId, {
      correctiveDelivery: { medium: "print", printerId: receipt, byDefault: true },
    });
    await venue.db.update(printers).set({ active: false }).where(eq(printers.id, receipt));
    onTestFinished(async () => {
      await venue.db.update(printers).set({ active: true }).where(eq(printers.id, receipt));
    });
    const answer = await give(saleId, body);
    expect(answer.status, JSON.stringify(answer.json)).toBe(409);
    expect(answer.json).toEqual({
      code: "invoice_delivery.printer_invalid",
      params: { field: "correctiveDelivery.printerId" },
    });
    expect(await writtenOn(saleId)).toEqual(NOTHING);
  });

  it("refuses the shown email on a till that may not print receipts, as it refuses a chosen email there", async () => {
    const { saleId } = await fixture.fullInvoice(venue, { cash: "37.00" });
    await fixture.markDelivered(venue, saleId, { medium: "email", recipient: ORIGINAL });
    const body = await pressBody(saleId);
    await tillsMayNotPrint();
    const answer = await give(saleId, {
      ...body,
      correctiveDelivery: { medium: "email", recipient: ORIGINAL, byDefault: true },
    });
    expect(answer.status, JSON.stringify(answer.json)).toBe(409);
    expect(answer.json).toEqual({
      code: "invoice_delivery.email_unavailable",
      params: { field: "correctiveDelivery.recipient" },
    });
    expect(await writtenOn(saleId)).toEqual(NOTHING);
  });

  it.each([false, "yes", null])("refuses a kept mark of %s under its field", async (byDefault) => {
    const { saleId } = await fixture.fullInvoice(venue, { cash: "37.00" });
    const body = await pressBody(saleId);
    const answer = await give(saleId, {
      ...body,
      correctiveDelivery: { medium: "print", printerId: receiptPrinterId(), byDefault },
    });
    expect(answer.status).toBe(400);
    expect(answer.json).toEqual({
      code: "management.request_invalid",
      params: { field: "correctiveDelivery.byDefault" },
    });
    expect(await writtenOn(saleId)).toEqual(NOTHING);
  });
});

describe("a press keeping a way stores and sends it while this till is offered that way or the window would still show it", () => {
  const ORIGINAL = "accounts@harbour.example";

  it("emails it to the shown address, stores it as kept, and answers the same press sent again", async () => {
    const { saleId } = await fixture.fullInvoice(venue, { cash: "37.00" });
    await fixture.markDelivered(venue, saleId, { medium: "email", recipient: ORIGINAL });
    const kept = { medium: "email" as const, recipient: ORIGINAL, byDefault: true as const };
    const body = await pressBody(saleId, { correctiveDelivery: kept });
    const answer = await give(saleId, body);
    expect(answer.status, JSON.stringify(answer.json)).toBe(200);
    expect(await storedChoiceOf(saleId)).toEqual([kept]);
    const r1 = await filedR1(answer);
    expect(await deliveriesOf(r1)).toEqual([
      { medium: "email", recipient: ORIGINAL, printerId: null },
    ]);
    const before = await writtenOn(saleId);
    const again = await give(saleId, body);
    expect(again.status, JSON.stringify(again.json)).toBe(200);
    expect(await writtenOn(saleId)).toEqual(before);
    expect(await storedChoiceOf(saleId)).toEqual([kept]);
    expect(await deliveriesOf(r1)).toEqual([
      { medium: "email", recipient: ORIGINAL, printerId: null },
    ]);
    expect(await mailUntilEnded(await onlyDeliveryOf(r1), "sent")).toBe("sent");
  });

  it("prints it on the shown receipt printer, as kept, not as a printer staff chose", async () => {
    const { saleId } = await fixture.fullInvoice(venue, { cash: "37.00" });
    const kept = {
      medium: "print" as const,
      printerId: receiptPrinterId(),
      byDefault: true as const,
    };
    const answer = await give(saleId, await pressBody(saleId, { correctiveDelivery: kept }));
    expect(answer.status, JSON.stringify(answer.json)).toBe(200);
    expect(await storedChoiceOf(saleId)).toEqual([{ ...kept, ownReceiptPrinter: true }]);
    const r1 = await filedR1(answer);
    expect(await jobsOf(r1)).toEqual([{ printerId: receiptPrinterId(), kind: "document" }]);
  });

  it.each([
    ["the same way chosen", { byDefault: undefined }],
    ["another address kept", { recipient: "ana@example.com" }],
  ] as const)(
    "refuses a resend carrying %s as a reused submission, keeping the stored way",
    async (_, change) => {
      const { saleId } = await fixture.fullInvoice(venue, { cash: "37.00" });
      await fixture.markDelivered(venue, saleId, { medium: "email", recipient: ORIGINAL });
      const kept = { medium: "email" as const, recipient: ORIGINAL, byDefault: true as const };
      const body: Record<string, unknown> = await pressBody(saleId, { correctiveDelivery: kept });
      const answer = await give(saleId, body);
      expect(answer.status, JSON.stringify(answer.json)).toBe(200);
      const r1 = await filedR1(answer);
      const before = await deliveriesOf(r1);
      const refused = await give(saleId, {
        ...body,
        correctiveDelivery: JSON.parse(JSON.stringify({ ...kept, ...change })) as unknown,
      });
      expect(refused.status, JSON.stringify(refused.json)).toBe(409);
      expect(refused.json).toEqual(reusedCorrection(body));
      expect(await storedChoiceOf(saleId)).toEqual([kept]);
      expect(await deliveriesOf(r1)).toEqual(before);
      expect(await mailUntilEnded(await onlyDeliveryOf(r1), "sent")).toBe("sent");
    },
  );

  it("prints it on an offered printer marked as kept though the window would now show another", async () => {
    const { saleId } = await fixture.fullInvoice(venue, { cash: "37.00" });
    const kept = { medium: "print" as const, printerId: officeId, byDefault: true as const };
    const answer = await give(saleId, await pressBody(saleId, { correctiveDelivery: kept }));
    expect(answer.status, JSON.stringify(answer.json)).toBe(200);
    expect(await storedChoiceOf(saleId)).toEqual([kept]);
    expect(await deliveriesOf(await filedR1(answer))).toEqual([
      { medium: "a4", recipient: null, printerId: officeId },
    ]);
  });

  it("emails it to an address marked as kept though the window would now show another", async () => {
    const { saleId } = await fixture.fullInvoice(venue, { cash: "37.00" });
    await fixture.markDelivered(venue, saleId, { medium: "email", recipient: ORIGINAL });
    const kept = {
      medium: "email" as const,
      recipient: "ana@example.com",
      byDefault: true as const,
    };
    const answer = await give(saleId, await pressBody(saleId, { correctiveDelivery: kept }));
    expect(answer.status, JSON.stringify(answer.json)).toBe(200);
    expect(await storedChoiceOf(saleId)).toEqual([kept]);
    expect(await deliveriesOf(await filedR1(answer))).toEqual([
      { medium: "email", recipient: "ana@example.com", printerId: null },
    ]);
  });

  it("prints it on the shown receipt printer when the window could not read email and the press can", async () => {
    const { saleId } = await fixture.fullInvoice(venue, { cash: "37.00" });
    await fixture.markDelivered(venue, saleId, { medium: "email", recipient: ORIGINAL });
    const brokenMail = venue.appWith({
      invoiceEmailAvailable: () => Promise.reject(new Error("email settings unreadable")),
    });
    const shown = await preview(saleId, ask("goodwill", "10.00"), brokenMail);
    expect((shown.json.corrective as { default: unknown }).default).toMatchObject({
      medium: "receipt",
      printerId: receiptPrinterId(),
    });
    const kept = {
      medium: "print" as const,
      printerId: receiptPrinterId(),
      byDefault: true as const,
    };
    const answer = await give(saleId, await pressBody(saleId, { correctiveDelivery: kept }));
    expect(answer.status, JSON.stringify(answer.json)).toBe(200);
    expect(await storedChoiceOf(saleId)).toEqual([{ ...kept, ownReceiptPrinter: true }]);
    expect(await jobsOf(await filedR1(answer))).toEqual([
      { printerId: receiptPrinterId(), kind: "document" },
    ]);
  });

  it("prints it on the shown receipt printer though this till's invoice list leaves it out", async () => {
    const { saleId } = await fixture.fullInvoice(venue, { cash: "37.00" });
    await receiptOffTheList();
    const kept = {
      medium: "print" as const,
      printerId: receiptPrinterId(),
      byDefault: true as const,
    };
    const answer = await give(saleId, await pressBody(saleId, { correctiveDelivery: kept }));
    expect(answer.status, JSON.stringify(answer.json)).toBe(200);
    expect(await jobsOf(await filedR1(answer))).toEqual([
      { printerId: receiptPrinterId(), kind: "document" },
    ]);
  });

  it("refuses a resend keeping the shown way when the press chose that way, as a reused submission", async () => {
    const { saleId } = await fixture.fullInvoice(venue, { cash: "37.00" });
    const chosen = { medium: "print" as const, printerId: receiptPrinterId() };
    const body = await pressBody(saleId, { correctiveDelivery: chosen });
    const answer = await give(saleId, body);
    expect(answer.status, JSON.stringify(answer.json)).toBe(200);
    const refused = await give(saleId, {
      ...body,
      correctiveDelivery: { ...chosen, byDefault: true },
    });
    expect(refused.status, JSON.stringify(refused.json)).toBe(409);
    expect(refused.json).toEqual(reusedCorrection(body));
    expect(await storedChoiceOf(saleId)).toEqual([chosen]);
  });
});

/** The dashboard's undelivered-invoice alert for `saleId`, sending staff to Find a bill. */
async function undeliveredAlert(saleId: string) {
  const now = new Date();
  const alerts = await inTx(venue, (tx) =>
    invoiceDeliveryAlertSource({
      testPages: createPageTestPages(() => now.getTime()),
    }).read({ tx, now }),
  );
  return alerts.find((one) => one.key === `invoice_delivery.undelivered:${saleId}`);
}

const FAILED_ALERT = {
  code: "invoice_delivery.failed",
  params: { invoice: expect.stringMatching(/\S/), corrective: true },
  severity: "error",
  since: expect.any(String),
};

describe("a way chosen at the press that is gone when a reader's refund is filed sends nothing and says so, keeping the money and the filing", () => {
  /** Gives back on a reader-paid full invoice choosing `chosen`, running `meanwhile` after the
   * reader refunded and before the R1 is filed; checks the send was refused with the press check's
   * `code`, and answers the filed R1 and the answer's corrective part. `original` runs on the
   * invoice before the press. */
  async function readerPress(
    chosen: object | undefined,
    code: string,
    meanwhile: () => Promise<void>,
    app: Hono = mailApp,
    original: (saleId: string) => Promise<void> = () => Promise.resolve(),
  ) {
    const { saleId } = await fixture.fullInvoice(venue, { reader: "37.00" });
    await original(saleId);
    const way = fixture.tenderOf(venue, saleId, "card");
    const body = await pressBody(
      saleId,
      { way, ...(chosen === undefined ? {} : { correctiveDelivery: chosen as never }) },
      app,
    );
    automaticFiling.before = meanwhile;
    onTestFinished(() => {
      automaticFiling.before = null;
    });
    const warned = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    onTestFinished(() => warned.mockRestore());
    const answer = await give(saleId, body, app);
    expect(answer.status, JSON.stringify(answer.json)).toBe(200);
    expect(automaticFiling.before).toBeNull();
    const r1 = await filedR1(answer);
    expect(warned).toHaveBeenCalledWith("receipt.optional_document_failed", {
      operation: "sendFiledCorrective",
      saleId: r1,
      code,
    });
    expect(
      await venue.db
        .select({ state: refunds.state })
        .from(refunds)
        .where(eq(refunds.saleId, saleId)),
    ).toEqual([{ state: "completed" }]);
    const part = (answer.json as { parts: { corrective?: Record<string, unknown> }[] }).parts[0]!;
    return { r1, corrective: part.corrective };
  }

  it("sends nothing to a receipt printer deleted meanwhile", async () => {
    const spare = await inTx(venue, (tx) =>
      createPrinter(tx, {
        name: "Spare receipt",
        transport: "cloud_poll",
        pollId: `poll-${randomUUID()}`,
      }),
    );
    const [device] = await venue.db
      .select({ profileId: devices.deviceProfileId })
      .from(devices)
      .where(eq(devices.id, venue.deviceId));
    await inTx(venue, (tx) =>
      setPrinterListsForTest(tx, device!.profileId, {
        invoice: { ids: [officeId, receiptPrinterId(), spare.id], defaultId: null },
      }),
    );
    onTestFinished(async () => {
      await inTx(venue, (tx) =>
        setPrinterListsForTest(tx, device!.profileId, {
          invoice: { ids: [officeId, receiptPrinterId()], defaultId: null },
        }),
      );
    });
    const { r1 } = await readerPress(
      { medium: "print", printerId: spare.id },
      "invoice_delivery.printer_invalid",
      async () => {
        await inTx(venue, (tx) => deletePrinter(tx, spare.id));
      },
    );
    expect(await failedOf(r1)).toEqual([
      { medium: "receipt", recipient: null, printerId: null, failureCode: "printer_disabled" },
    ]);
    expect(await jobsOf(r1)).toEqual([]);
    expect(await undeliveredAlert(r1)).toMatchObject(FAILED_ALERT);
  });

  it.each([
    {
      kind: "receipt",
      printer: receiptPrinterId,
      failed: () => ({ medium: "receipt", printerId: null }),
    },
    {
      kind: "A4",
      printer: () => officeId,
      failed: () => ({ medium: "a4", printerId: officeId }),
    },
  ])(
    "records the $kind printer staff chose, switched off meanwhile, as not printed, sending nothing",
    async ({ printer, failed }) => {
      const chosen = printer();
      const { r1 } = await readerPress(
        { medium: "print", printerId: chosen },
        "invoice_delivery.printer_invalid",
        async () => {
          await venue.db.update(printers).set({ active: false }).where(eq(printers.id, chosen));
          onTestFinished(async () => {
            await venue.db.update(printers).set({ active: true }).where(eq(printers.id, chosen));
          });
        },
      );
      expect(await failedOf(r1)).toEqual([
        { ...failed(), recipient: null, failureCode: "printer_disabled" },
      ]);
      expect(await jobsOf(r1)).toEqual([]);
      expect(await undeliveredAlert(r1)).toMatchObject(FAILED_ALERT);
    },
  );

  it("sends nothing when nobody chose, the window showed email and this box stopped being able to send it meanwhile", async () => {
    let mailUp = true;
    const app = venue.appWith({ invoiceEmailAvailable: () => Promise.resolve(mailUp) });
    const { r1 } = await readerPress(
      undefined,
      "invoice_delivery.email_unavailable",
      () => {
        mailUp = false;
        return Promise.resolve();
      },
      app,
      (saleId) =>
        fixture.markDelivered(venue, saleId, {
          medium: "email",
          recipient: "accounts@harbour.example",
        }),
    );
    expect(await failedOf(r1)).toEqual([
      {
        medium: "email",
        recipient: "accounts@harbour.example",
        printerId: null,
        failureCode: "transport_failed",
      },
    ]);
    expect(await deliveriesOf(r1)).toHaveLength(1);
    expect(await jobsOf(r1)).toEqual([]);
    expect(await undeliveredAlert(r1)).toMatchObject(FAILED_ALERT);
  });

  it.each([
    {
      gone: "deleted",
      take: (id: string) => inTx(venue, (tx) => deletePrinter(tx, id)),
    },
    {
      gone: "switched off",
      take: (id: string) =>
        venue.db.update(printers).set({ active: false }).where(eq(printers.id, id)),
    },
  ])(
    "sends nothing to the receipt printer the window showed, $gone meanwhile, though the filing till has another",
    async ({ take }) => {
      const spare = await inTx(venue, (tx) =>
        createPrinter(tx, {
          name: "Spare receipt",
          transport: "cloud_poll",
          pollId: `poll-${randomUUID()}`,
        }),
      );
      const own = receiptPrinterId();
      const ownReceipt = (id: string) =>
        venue.db
          .update(devices)
          .set({ receiptPrinterId: id })
          .where(eq(devices.id, venue.deviceId));
      await ownReceipt(spare.id);
      onTestFinished(async () => {
        await ownReceipt(own);
      });
      const { r1 } = await readerPress(undefined, "invoice_delivery.printer_invalid", async () => {
        await ownReceipt(own);
        await take(spare.id);
      });
      expect(await failedOf(r1)).toEqual([
        { medium: "receipt", recipient: null, printerId: null, failureCode: "printer_disabled" },
      ]);
      expect(await jobsOf(r1)).toEqual([]);
      expect(await undeliveredAlert(r1)).toMatchObject(FAILED_ALERT);
    },
  );

  it("does not say it prints on the receipt printer when the original went on A4 and the receipt printer staff chose was switched off meanwhile", async () => {
    const receipt = receiptPrinterId();
    const { r1, corrective } = await readerPress(
      { medium: "print", printerId: receipt },
      "invoice_delivery.printer_invalid",
      async () => {
        await venue.db.update(printers).set({ active: false }).where(eq(printers.id, receipt));
        onTestFinished(async () => {
          await venue.db.update(printers).set({ active: true }).where(eq(printers.id, receipt));
        });
      },
      mailApp,
      (saleId) => fixture.markDelivered(venue, saleId, { medium: "a4", pagePrinterId: officeId }),
    );
    expect(await failedOf(r1)).toEqual([
      { medium: "receipt", recipient: null, printerId: null, failureCode: "printer_disabled" },
    ]);
    expect(await jobsOf(r1)).toEqual([]);
    expect(corrective?.printedOnReceiptNotA4).toBe(false);
  });

  it("files it and records it as not printed when reporting the unsent way throws", async () => {
    const { r1 } = await readerPress(
      { medium: "print", printerId: officeId },
      "invoice_delivery.printer_invalid",
      async () => {
        await venue.db.update(printers).set({ active: false }).where(eq(printers.id, officeId));
        onTestFinished(async () => {
          await venue.db.update(printers).set({ active: true }).where(eq(printers.id, officeId));
        });
        vi.mocked(console.warn).mockImplementation((event: unknown) => {
          if (event === "receipt.optional_document_failed") throw new Error("log down");
        });
      },
    );
    expect(await failedOf(r1)).toEqual([
      { medium: "a4", recipient: null, printerId: officeId, failureCode: "printer_disabled" },
    ]);
    expect(await jobsOf(r1)).toEqual([]);
    expect(await undeliveredAlert(r1)).toMatchObject(FAILED_ALERT);
  });

  it("sends nothing by email when this box stopped being able to send it meanwhile", async () => {
    let mailUp = true;
    const app = venue.appWith({ invoiceEmailAvailable: () => Promise.resolve(mailUp) });
    const { r1 } = await readerPress(
      { medium: "email", recipient: "ana@example.com" },
      "invoice_delivery.email_unavailable",
      () => {
        mailUp = false;
        return Promise.resolve();
      },
      app,
    );
    expect(await failedOf(r1)).toEqual([
      {
        medium: "email",
        recipient: "ana@example.com",
        printerId: null,
        failureCode: "transport_failed",
      },
    ]);
    expect(await jobsOf(r1)).toEqual([]);
    const [attempt] = await venue.db
      .select({ id: invoiceDeliveries.id })
      .from(invoiceDeliveries)
      .where(eq(invoiceDeliveries.saleId, r1));
    expect(
      await venue.db
        .select({ id: outgoingMail.id })
        .from(outgoingMail)
        .where(eq(outgoingMail.dedupeKey, `invoice:${attempt!.id}`)),
    ).toEqual([]);
    expect(await undeliveredAlert(r1)).toMatchObject(FAILED_ALERT);
    // Once email works again, Find a bill sends it again to the address staff chose.
    mailUp = true;
    const retried = await send(
      app,
      adminCookie,
      "POST",
      `/api/transactions/${r1}/deliveries/${attempt!.id}/retry`,
      { requestKey: randomUUID() },
    );
    expect(retried.status, JSON.stringify(retried.json)).toBe(200);
    expect(
      await venue.db
        .select({ recipient: invoiceDeliveries.recipient, status: invoiceDeliveries.status })
        .from(invoiceDeliveries)
        .where(eq(invoiceDeliveries.id, (retried.json as { id: string }).id)),
    ).toEqual([{ recipient: "ana@example.com", status: "queued" }]);
  });
});

describe("a filed corrective full invoice that sends nothing raises the undelivered alert, keeping the filing", () => {
  it.each([
    {
      way: "email",
      fault: "reserve" as const,
      chosen: () => ({ medium: "email" as const, recipient: "ana@example.com" }),
      failed: () => ({ medium: "email", recipient: "ana@example.com", printerId: null }),
    },
    {
      way: "A4",
      fault: "reserve" as const,
      chosen: () => ({ medium: "print" as const, printerId: officeId }),
      failed: () => ({ medium: "a4", recipient: null, printerId: officeId }),
    },
    {
      way: "receipt",
      fault: "receipt" as const,
      chosen: () => ({ medium: "print" as const, printerId: receiptPrinterId() }),
      failed: () => ({ medium: "receipt", recipient: null, printerId: null }),
    },
  ])(
    "records one failed $way attempt when sending it throws, and a resend records no other",
    async ({ fault, chosen, failed }) => {
      const { saleId } = await fixture.fullInvoice(venue, { cash: "37.00" });
      const body = await pressBody(saleId, { correctiveDelivery: chosen() });
      const warned = vi.spyOn(console, "warn").mockImplementation(() => undefined);
      onTestFinished(() => warned.mockRestore());
      sendFault.on = fault;
      onTestFinished(() => {
        sendFault.on = null;
      });
      const answer = await give(saleId, body);
      expect(answer.status, JSON.stringify(answer.json)).toBe(200);
      expect(sendFault.on).toBeNull();
      const r1 = await filedR1(answer);
      expect(warned).toHaveBeenCalledWith("receipt.optional_document_failed", {
        operation: "sendFiledCorrective",
        saleId: r1,
        code: "receipt.document_failed",
      });
      expect(await failedOf(r1)).toEqual([{ ...failed(), failureCode: null }]);
      expect(await jobsOf(r1)).toEqual([]);
      expect(await undeliveredAlert(r1)).toMatchObject(FAILED_ALERT);
      const again = await give(saleId, body);
      expect(again.status, JSON.stringify(again.json)).toBe(200);
      expect(await deliveriesOf(r1)).toHaveLength(1);
    },
  );

  it("keeps the filing when recording the failed send throws too", async () => {
    const { saleId } = await fixture.fullInvoice(venue, { cash: "37.00" });
    const body = await pressBody(saleId, {
      correctiveDelivery: { medium: "email", recipient: "ana@example.com" },
    });
    const warned = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    onTestFinished(() => warned.mockRestore());
    await venue.db
      .run(sql`create temp trigger refuse_failed_delivery before insert on invoice_deliveries
      when new.status = 'failed' begin select raise(abort, 'recording refused'); end`);
    onTestFinished(() => {
      venue.db.run(sql`drop trigger if exists temp.refuse_failed_delivery`);
    });
    sendFault.on = "reserve";
    onTestFinished(() => {
      sendFault.on = null;
    });
    const answer = await give(saleId, body);
    expect(answer.status, JSON.stringify(answer.json)).toBe(200);
    const r1 = await filedR1(answer);
    expect(await deliveriesOf(r1)).toEqual([]);
    expect(
      warned.mock.calls.filter(
        ([event, detail]) =>
          event === "receipt.optional_document_failed" &&
          (detail as { saleId?: string }).saleId === r1,
      ),
    ).toEqual([
      [
        "receipt.optional_document_failed",
        { operation: "sendFiledCorrective", saleId: r1, code: "receipt.document_failed" },
      ],
      [
        "receipt.optional_document_failed",
        { operation: "sendFiledCorrective", saleId: r1, code: "receipt.document_failed" },
      ],
    ]);
  });

  it("records one failed attempt for a corrective filed later whose window showed no way, and the reprint route prints it", async () => {
    const { saleId } = await fixture.fullInvoice(venue, { card: "37.00" });
    const mayPrintAgain = await tillsMayNotPrint();
    const body = await leftOpen(saleId, null);
    expect(await storedChoiceOf(saleId)).toEqual([null]);
    const r1 = await filedOnSecondTill(saleId);
    expect(await failedOf(r1)).toEqual([
      { medium: "receipt", recipient: null, printerId: null, failureCode: null },
    ]);
    expect(await jobsOf(r1)).toEqual([]);
    expect(await undeliveredAlert(r1)).toMatchObject(FAILED_ALERT);
    const again = await give(saleId, body);
    expect(again.status, JSON.stringify(again.json)).toBe(200);
    expect(await deliveriesOf(r1)).toHaveLength(1);
    await mayPrintAgain();
    const printed = await send(mailApp, adminCookie, "POST", `/api/transactions/${r1}/reprint`, {});
    expect(printed.status, JSON.stringify(printed.json)).toBe(200);
    expect(await jobsOf(r1)).toEqual([{ printerId: receiptPrinterId(), kind: "document" }]);
  });
});

describe("a box that cannot read whether it can send email offers no email", () => {
  const brokenMail = () =>
    venue.appWith({
      invoiceEmailAvailable: () => Promise.reject(new Error("email settings unreadable")),
    });

  it("refuses an email choice as email that cannot be sent, writing nothing", async () => {
    const app = brokenMail();
    const { saleId } = await fixture.fullInvoice(venue, { cash: "37.00" });
    const body = await pressBody(saleId, {}, app);
    const answer = await give(
      saleId,
      { ...body, correctiveDelivery: { medium: "email", recipient: "ana@example.com" } },
      app,
    );
    expect(answer.status, JSON.stringify(answer.json)).toBe(409);
    expect(answer.json).toEqual({
      code: "invoice_delivery.email_unavailable",
      params: { field: "correctiveDelivery.recipient" },
    });
    expect(await writtenOn(saleId)).toEqual(NOTHING);
  });

  it("prints it on the A4 printer staff chose", async () => {
    const app = brokenMail();
    const { saleId } = await fixture.fullInvoice(venue, { cash: "37.00" });
    const body = await pressBody(
      saleId,
      { correctiveDelivery: { medium: "print", printerId: officeId } },
      app,
    );
    const answer = await give(saleId, body, app);
    expect(answer.status, JSON.stringify(answer.json)).toBe(200);
    expect(await deliveriesOf(await filedR1(answer))).toEqual([
      { medium: "a4", recipient: null, printerId: officeId },
    ]);
  });
});

describe("a print press does not read the invoice's email contact", () => {
  /** `give` with every email contact read failing. */
  async function giveWhileContactFails(saleId: string, body: unknown) {
    contactFault.on = true;
    onTestFinished(() => {
      contactFault.on = false;
    });
    const answer = await give(saleId, body);
    contactFault.on = false;
    return answer;
  }

  it.each([
    ["chosen", {}],
    ["kept", { byDefault: true as const }],
  ])("prints it on a %s offered receipt printer though that read fails", async (_, kept) => {
    const { saleId } = await fixture.fullInvoice(venue, { cash: "37.00" });
    const body = await pressBody(saleId, {
      correctiveDelivery: { medium: "print", printerId: receiptPrinterId(), ...kept },
    });
    const answer = await giveWhileContactFails(saleId, body);
    expect(answer.status, JSON.stringify(answer.json)).toBe(200);
    expect(await jobsOf(await filedR1(answer))).toEqual([
      { printerId: receiptPrinterId(), kind: "document" },
    ]);
  });

  it("prints it on the kept receipt printer this till's invoice list leaves out, the invoice having been emailed, though that read fails", async () => {
    const { saleId } = await fixture.fullInvoice(venue, { cash: "37.00" });
    await fixture.markDelivered(venue, saleId, {
      medium: "email",
      recipient: "accounts@harbour.example",
    });
    await receiptOffTheList();
    const body = {
      ...(await pressBody(saleId)),
      correctiveDelivery: { medium: "print", printerId: receiptPrinterId(), byDefault: true },
    };
    const answer = await giveWhileContactFails(saleId, body);
    expect(answer.status, JSON.stringify(answer.json)).toBe(200);
    expect(await jobsOf(await filedR1(answer))).toEqual([
      { printerId: receiptPrinterId(), kind: "document" },
    ]);
  });
});

describe("a box that can send email but has no receipt contact address offers no email, and says why", () => {
  /** Takes every department's receipt contact address away for the rest of the test. */
  async function withoutReceiptContact() {
    await inTx(venue, (tx) => fixture.setReceiptContact(tx));
    onTestFinished(() => inTx(venue, (tx) => fixture.setReceiptContact(tx, "dining@example.test")));
  }

  it("previews email as needing a receipt contact address", async () => {
    const { saleId } = await fixture.fullInvoice(venue, { cash: "37.00" });
    await withoutReceiptContact();
    const shown = await preview(saleId, ask("goodwill", "10.00"));
    expect(shown.status, JSON.stringify(shown.json)).toBe(200);
    expect(shown.json.corrective).toMatchObject({
      emailAvailable: false,
      emailNeedsReceiptContact: true,
    });
  });

  it("refuses an address staff typed as email that cannot be sent, writing nothing", async () => {
    const { saleId } = await fixture.fullInvoice(venue, { cash: "37.00" });
    await withoutReceiptContact();
    const body = await pressBody(saleId);
    const answer = await give(saleId, {
      ...body,
      correctiveDelivery: { medium: "email", recipient: "ana@example.com" },
    });
    expect(answer.status, JSON.stringify(answer.json)).toBe(409);
    expect(answer.json).toEqual({
      code: "invoice_delivery.email_unavailable",
      params: { field: "correctiveDelivery.recipient" },
    });
    expect(await writtenOn(saleId)).toEqual(NOTHING);
  });

  it("does not say a receipt contact address is needed when the box cannot send email at all", async () => {
    const { saleId } = await fixture.fullInvoice(venue, { cash: "37.00" });
    await withoutReceiptContact();
    const shown = await preview(saleId, ask("goodwill", "10.00"), venue.app);
    expect(shown.json.corrective).toMatchObject({
      emailAvailable: false,
      emailNeedsReceiptContact: false,
    });
  });
});

describe("a resend that files the correction its first press left open files it the way the press chose", () => {
  it("refuses another printer, one this till is not offered, as a reused submission, filing nothing", async () => {
    const { saleId } = await fixture.fullInvoice(venue, { card: "37.00" });
    const full = await leftOpen(saleId);
    const before = await writtenOn(saleId);
    const resend = await give(saleId, {
      ...full,
      correctiveDelivery: { medium: "print", printerId: backOfficeId },
    });
    expect(resend.status, JSON.stringify(resend.json)).toBe(409);
    expect(resend.json).toEqual(reusedCorrection(full));
    expect(await correctionsOf(saleId)).toEqual([{ state: "open", correctiveSaleId: null }]);
    expect(await writtenOn(saleId)).toEqual(before);
  });

  it("refuses email, on a box that cannot send it, as a reused submission, filing nothing", async () => {
    const { saleId } = await fixture.fullInvoice(venue, { card: "37.00" });
    const full = await leftOpen(saleId);
    const before = await writtenOn(saleId);
    const resend = await give(
      saleId,
      { ...full, correctiveDelivery: { medium: "email", recipient: "someone@else.example" } },
      venue.app,
    );
    expect(resend.status, JSON.stringify(resend.json)).toBe(409);
    expect(resend.json).toEqual(reusedCorrection(full));
    expect(await correctionsOf(saleId)).toEqual([{ state: "open", correctiveSaleId: null }]);
    expect(await writtenOn(saleId)).toEqual(before);
  });

  it("refuses an offered choice other than the press's as a reused submission, filing nothing", async () => {
    const { saleId } = await fixture.fullInvoice(venue, { card: "37.00" });
    const full = await leftOpen(saleId);
    const before = await writtenOn(saleId);
    const resend = await give(saleId, {
      ...full,
      correctiveDelivery: { medium: "email", recipient: "ana@example.com" },
    });
    expect(resend.status, JSON.stringify(resend.json)).toBe(409);
    expect(resend.json).toEqual(reusedCorrection(full));
    expect(await correctionsOf(saleId)).toEqual([{ state: "open", correctiveSaleId: null }]);
    expect(await writtenOn(saleId)).toEqual(before);
  });

  it("refuses the resend carrying no choice as a reused submission, filing nothing", async () => {
    const { saleId } = await fixture.fullInvoice(venue, { card: "37.00" });
    const full: Record<string, unknown> = { ...(await leftOpen(saleId)) };
    delete full.correctiveDelivery;
    const before = await writtenOn(saleId);
    const resend = await give(saleId, full);
    expect(resend.status, JSON.stringify(resend.json)).toBe(409);
    expect(resend.json).toEqual(reusedCorrection(full));
    expect(await correctionsOf(saleId)).toEqual([{ state: "open", correctiveSaleId: null }]);
    expect(await writtenOn(saleId)).toEqual(before);
  });

  it("files it the way the window showed when the press chose nothing and is sent again", async () => {
    const { saleId } = await fixture.fullInvoice(venue, { card: "37.00" });
    const full = await leftOpen(saleId, null);
    expect(await storedChoiceOf(saleId)).toEqual([
      { medium: "print", printerId: receiptPrinterId(), byDefault: true, ownReceiptPrinter: true },
    ]);
    const resend = await give(saleId, full);
    expect(resend.status, JSON.stringify(resend.json)).toBe(200);
    const [row] = await correctionsOf(saleId);
    expect(row!.state).toBe("filed");
    expect(await jobsOf(row!.correctiveSaleId!)).toEqual([
      { printerId: receiptPrinterId(), kind: "document" },
    ]);
    expect(await deliveriesOf(row!.correctiveSaleId!)).toEqual([
      { medium: "receipt", recipient: null, printerId: null },
    ]);
  });

  it("files it the way the press chose when the same press is sent again", async () => {
    const { saleId } = await fixture.fullInvoice(venue, { card: "37.00" });
    const resend = await give(saleId, await leftOpen(saleId));
    expect(resend.status, JSON.stringify(resend.json)).toBe(200);
    const [row] = await correctionsOf(saleId);
    expect(row!.state).toBe("filed");
    expect(await deliveriesOf(row!.correctiveSaleId!)).toEqual([
      { medium: "a4", recipient: null, printerId: officeId },
    ]);
  });
});

/** Mail job passes, the transport answering `outcome`, until `deliveryId` leaves `queued`. */
async function mailUntilEnded(deliveryId: string, outcome: "sent" | "failed") {
  if (outcome === "failed")
    // The worker queues automatic retries until its fifth attempt; this one is the fifth.
    await venue.db
      .update(outgoingMail)
      .set({ params: { attempt: 5 } })
      .where(eq(outgoingMail.dedupeKey, `invoice:${deliveryId}`));
  for (let pass = 0; pass < 20; pass++) {
    const [row] = await venue.db
      .select({ status: invoiceDeliveries.status })
      .from(invoiceDeliveries)
      .where(eq(invoiceDeliveries.id, deliveryId));
    if (row!.status !== "queued") return row!.status;
    await runMailPass({
      db: venue.db,
      owners: [
        invoiceMail({
          db: venue.db,
          readDocument: async () => ({}) as ReceiptDocumentInput,
          render: async () => ({ subject: "Invoice", text: "Invoice attached" }),
        }),
      ],
      now: () => new Date(),
      isPrimary: () => true,
      signal: new AbortController().signal,
      resolveDelivery: async () => ({
        mode: "smtp",
        smtp: { url: "smtp://mail.example.test", from: "sender@example.test" },
      }),
      log: () => {},
      send: () =>
        Promise.resolve(
          outcome === "sent"
            ? { status: "sent" as const }
            : {
                status: "rejected" as const,
                reason: "email.test_refused" as const,
                serverRefused: true,
              },
        ),
    });
  }
  throw new Error(`delivery ${deliveryId} stayed queued`);
}

describe("Find a bill emails a corrective full invoice and emails it again", () => {
  const findABill = (r1: string, path: string, body?: unknown, app: Hono = mailApp) =>
    send(app, adminCookie, "POST", `/api/transactions/${r1}${path}`, body);

  async function printedR1() {
    const { saleId } = await fixture.fullInvoice(venue, { cash: "37.00" });
    const answer = await give(saleId, await pressBody(saleId));
    expect(answer.status, JSON.stringify(answer.json)).toBe(200);
    return filedR1(answer);
  }

  /** Ends the corrective's receipt print as failed for good, so its original is still owed. */
  async function printFailed(r1: string) {
    await venue.db
      .update(printJobs)
      .set({ status: "failed", attempts: MAX_DELIVERY_ATTEMPTS })
      .where(eq(printJobs.saleId, r1));
    await venue.db
      .update(invoiceDeliveries)
      .set({
        status: "failed",
        failureCode: "transport_failed",
        reportedAt: new Date().toISOString(),
      })
      .where(eq(invoiceDeliveries.saleId, r1));
  }

  const statusOf = async (r1: string, app: Hono) => {
    const read = await send(app, adminCookie, "GET", `/api/transactions/${r1}/deliveries`);
    expect(read.status, JSON.stringify(read.json)).toBe(200);
    return read.json as {
      actions: { email: unknown; retryOriginal: { medium: string } | null };
    };
  };

  it("offers email for the corrective once its print failed, only on a box that can send it", async () => {
    const r1 = await printedR1();
    await printFailed(r1);
    expect((await statusOf(r1, mailApp)).actions.email).not.toBeNull();
    expect((await statusOf(r1, venue.app)).actions.email).toBeNull();
  });

  it("shows the corrective's email address only to a proven till that may print receipts, as for an order's invoice", async () => {
    const { saleId } = await fixture.fullInvoice(venue, { cash: "37.00" });
    const r1 = await filedR1(
      await give(
        saleId,
        await pressBody(saleId, {
          correctiveDelivery: { medium: "email", recipient: "ana@example.com" },
        }),
      ),
    );
    const read = async (cookie: string) => {
      const answer = await send(mailApp, cookie, "GET", `/api/transactions/${r1}/deliveries`);
      expect(answer.status, JSON.stringify(answer.json)).toBe(200);
      return answer.json as { current: { invoiceRecipientEmail?: string }; history: unknown[] };
    };
    const shown = await read(adminCookie);
    expect(shown.current.invoiceRecipientEmail).toBe("ana@example.com");
    expect(shown.history).toEqual([
      expect.objectContaining({ invoiceRecipientEmail: "ana@example.com" }),
    ]);
    const [session] = adminCookie.split("; ");
    expect(JSON.stringify(await read(session!))).not.toContain("ana@example.com");
    await tillsMayNotPrint();
    expect(JSON.stringify(await read(adminCookie))).not.toContain("ana@example.com");
  });

  it("offers a failed email of the corrective again, only on a box that can send it", async () => {
    const { saleId } = await fixture.fullInvoice(venue, { cash: "37.00" });
    const answer = await give(
      saleId,
      await pressBody(saleId, {
        correctiveDelivery: { medium: "email", recipient: "ana@example.com" },
      }),
    );
    const r1 = await filedR1(answer);
    const [first] = await venue.db
      .select({ id: invoiceDeliveries.id })
      .from(invoiceDeliveries)
      .where(eq(invoiceDeliveries.saleId, r1));
    expect(await mailUntilEnded(first!.id, "failed")).toBe("failed");
    expect((await statusOf(r1, mailApp)).actions.retryOriginal).toEqual({ medium: "email" });
    expect((await statusOf(r1, venue.app)).actions.retryOriginal).not.toEqual({
      medium: "email",
    });
  });

  it("queues an email of the corrective to the address staff typed once its print failed, and the mail job sends it", async () => {
    const r1 = await printedR1();
    await printFailed(r1);
    const answer = await findABill(r1, "/deliveries", {
      medium: "email",
      recipient: " ana@example.com ",
      requestKey: randomUUID(),
    });
    expect(answer.status, JSON.stringify(answer.json)).toBe(200);
    expect(answer.json).toMatchObject({ medium: "email", status: "queued" });
    const id = (answer.json as { id: string }).id;
    expect(await deliveriesOf(r1)).toContainEqual({
      medium: "email",
      recipient: "ana@example.com",
      printerId: null,
    });
    expect(await mailUntilEnded(id, "sent")).toBe("sent");
  });

  it("emails a failed email of the corrective again, to the same address", async () => {
    const { saleId } = await fixture.fullInvoice(venue, { cash: "37.00" });
    const answer = await give(
      saleId,
      await pressBody(saleId, {
        correctiveDelivery: { medium: "email", recipient: "ana@example.com" },
      }),
    );
    expect(answer.status, JSON.stringify(answer.json)).toBe(200);
    const r1 = await filedR1(answer);
    const [first] = await venue.db
      .select({ id: invoiceDeliveries.id })
      .from(invoiceDeliveries)
      .where(eq(invoiceDeliveries.saleId, r1));
    expect(await mailUntilEnded(first!.id, "failed")).toBe("failed");
    const retried = await findABill(r1, `/deliveries/${first!.id}/retry`, {
      requestKey: randomUUID(),
    });
    expect(retried.status, JSON.stringify(retried.json)).toBe(200);
    const rows = await venue.db
      .select({
        id: invoiceDeliveries.id,
        recipient: invoiceDeliveries.recipient,
        generation: invoiceDeliveries.generation,
        status: invoiceDeliveries.status,
      })
      .from(invoiceDeliveries)
      .where(eq(invoiceDeliveries.saleId, r1))
      .orderBy(invoiceDeliveries.generation);
    expect(rows).toEqual([
      { id: first!.id, recipient: "ana@example.com", generation: 1, status: "failed" },
      {
        id: (retried.json as { id: string }).id,
        recipient: "ana@example.com",
        generation: 2,
        status: "queued",
      },
    ]);
    expect(await mailUntilEnded(rows[1]!.id, "sent")).toBe("sent");
  });

  it("still answers, on the correction, that the original was emailed after a copy to another address failed", async () => {
    const { saleId } = await fixture.fullInvoice(venue, { cash: "37.00" });
    const answer = await give(
      saleId,
      await pressBody(saleId, {
        correctiveDelivery: { medium: "email", recipient: "original@example.com" },
      }),
    );
    expect(answer.status, JSON.stringify(answer.json)).toBe(200);
    const r1 = await filedR1(answer);
    const correctionId = (answer.json as { parts: { correctionId?: string }[] }).parts.find(
      (part) => part.correctionId !== undefined,
    )!.correctionId!;
    expect(await mailUntilEnded(await onlyDeliveryOf(r1), "sent")).toBe("sent");
    const copy = await findABill(r1, "/deliveries", {
      medium: "email",
      recipient: "copy@example.com",
      requestKey: randomUUID(),
    });
    expect(copy.status, JSON.stringify(copy.json)).toBe(200);
    expect(copy.json).toMatchObject({ designation: "duplicate" });
    expect(await mailUntilEnded((copy.json as { id: string }).id, "failed")).toBe("failed");
    const read = await send(
      mailApp,
      adminCookie,
      "GET",
      `/api/invoice-corrections/${correctionId}`,
    );
    expect(read.status, JSON.stringify(read.json)).toBe(200);
    expect((read.json as { corrective: { delivery: unknown } }).corrective.delivery).toMatchObject({
      medium: "email",
      designation: "original",
      status: "sent",
      invoiceRecipientEmail: "original@example.com",
    });
  });

  it("answers, on the correction, that the original was emailed once the email's late success arrives after a newer office print of the original failed", async () => {
    const { saleId } = await fixture.fullInvoice(venue, { cash: "37.00" });
    const answer = await give(
      saleId,
      await pressBody(saleId, {
        correctiveDelivery: { medium: "email", recipient: "original@example.com" },
      }),
    );
    expect(answer.status, JSON.stringify(answer.json)).toBe(200);
    const r1 = await filedR1(answer);
    const correctionId = (answer.json as { parts: { correctionId?: string }[] }).parts.find(
      (part) => part.correctionId !== undefined,
    )!.correctionId!;
    const [email] = await venue.db
      .select()
      .from(invoiceDeliveries)
      .where(eq(invoiceDeliveries.id, await onlyDeliveryOf(r1)));
    await inTx(venue, async (tx) => {
      await startInvoiceEmail(tx, email!.id);
      await abandonInvoiceEmail(tx, email!.id, new Date());
    });
    await useOwnA4();
    const office = await findABill(r1, "/deliveries", {
      medium: "print",
      printerId: officeId,
      requestKey: randomUUID(),
    });
    expect(office.status, JSON.stringify(office.json)).toBe(200);
    expect(office.json).toMatchObject({ medium: "a4", designation: "original" });
    await inTx(venue, async (tx) => {
      const [agent] = await tx
        .insert(printAgents)
        .values({ name: "Office agent", tokenHash: "scrypt$fixture" })
        .returning({ id: printAgents.id });
      const claim = await claimInvoiceDelivery(tx, (office.json as { id: string }).id, agent!.id);
      await reportInvoiceDelivery(tx, claim!, {
        status: "failed",
        failureCode: "transport_failed",
      });
      await settleInvoiceEmail(tx, email!, 1, { status: "sent" }, new Date());
    });
    const history = await send(mailApp, adminCookie, "GET", `/api/transactions/${r1}/deliveries`);
    expect((history.json as { history: unknown[] }).history).toEqual([
      expect.objectContaining({ medium: "a4", designation: "original", status: "failed" }),
      expect.objectContaining({ medium: "email", designation: "original", status: "sent" }),
    ]);
    const read = await send(
      mailApp,
      adminCookie,
      "GET",
      `/api/invoice-corrections/${correctionId}`,
    );
    expect(read.status, JSON.stringify(read.json)).toBe(200);
    expect((read.json as { corrective: { delivery: unknown } }).corrective.delivery).toMatchObject({
      medium: "email",
      designation: "original",
      status: "sent",
      invoiceRecipientEmail: "original@example.com",
    });
  });

  it("raises an alert for a failed corrective that names it as a corrective and points at no order", async () => {
    const { saleId } = await fixture.fullInvoice(venue, { cash: "37.00" });
    const answer = await give(
      saleId,
      await pressBody(saleId, {
        correctiveDelivery: { medium: "email", recipient: "ana@example.com" },
      }),
    );
    const r1 = await filedR1(answer);
    const [first] = await venue.db
      .select({ id: invoiceDeliveries.id })
      .from(invoiceDeliveries)
      .where(eq(invoiceDeliveries.saleId, r1));
    expect(await mailUntilEnded(first!.id, "failed")).toBe("failed");
    const now = new Date();
    const alerts = await inTx(venue, (tx) =>
      invoiceDeliveryAlertSource({
        testPages: createPageTestPages(() => now.getTime()),
      }).read({ tx, now }),
    );
    const alert = alerts.find((one) => one.key === `invoice_delivery.undelivered:${r1}`);
    expect(alert).toEqual({
      key: `invoice_delivery.undelivered:${r1}`,
      code: "invoice_delivery.failed",
      params: { invoice: expect.stringMatching(/\S/), corrective: true },
      severity: "error",
      since: expect.any(String),
    });
  });

  it("raises an alert for a failed corrective that takes its invoice to zero that names it as a cancellation", async () => {
    const { saleId } = await fixture.fullInvoice(venue, { cash: "37.00" });
    const body = await fixture.giveBackBody(
      venue,
      adminCookie,
      saleId,
      ask("goodwill", "37.00", {
        correctiveDelivery: { medium: "email", recipient: "ana@example.com" },
      }),
      reasonId,
      mailApp,
    );
    const r1 = await filedR1(await give(saleId, body));
    const [first] = await venue.db
      .select({ id: invoiceDeliveries.id })
      .from(invoiceDeliveries)
      .where(eq(invoiceDeliveries.saleId, r1));
    expect(await mailUntilEnded(first!.id, "failed")).toBe("failed");
    expect(await undeliveredAlert(r1)).toEqual({
      key: `invoice_delivery.undelivered:${r1}`,
      code: "invoice_delivery.failed",
      params: { invoice: expect.stringMatching(/\S/), cancellation: true },
      severity: "error",
      since: expect.any(String),
    });
  });

  it("refuses an address that is not one, writing nothing", async () => {
    const r1 = await printedR1();
    const before = await deliveriesOf(r1);
    expect(
      await findABill(r1, "/deliveries", {
        medium: "email",
        recipient: "ana@",
        requestKey: randomUUID(),
      }),
    ).toMatchObject({
      status: 400,
      json: { code: "management.request_invalid", params: { field: "recipient" } },
    });
    expect(await deliveriesOf(r1)).toEqual(before);
  });

  it("refuses email and its retry on a box that cannot send email, writing nothing", async () => {
    const { saleId } = await fixture.fullInvoice(venue, { cash: "37.00" });
    const answer = await give(
      saleId,
      await pressBody(saleId, {
        correctiveDelivery: { medium: "email", recipient: "ana@example.com" },
      }),
    );
    const r1 = await filedR1(answer);
    const [first] = await venue.db
      .select({ id: invoiceDeliveries.id })
      .from(invoiceDeliveries)
      .where(eq(invoiceDeliveries.saleId, r1));
    expect(await mailUntilEnded(first!.id, "failed")).toBe("failed");
    const before = await deliveriesOf(r1);
    const unavailable = { status: 409, json: { code: "invoice_delivery.email_unavailable" } };
    expect(
      await findABill(
        r1,
        "/deliveries",
        { medium: "email", recipient: "ana@example.com", requestKey: randomUUID() },
        venue.app,
      ),
    ).toMatchObject(unavailable);
    expect(
      await findABill(
        r1,
        `/deliveries/${first!.id}/retry`,
        { requestKey: randomUUID() },
        venue.app,
      ),
    ).toMatchObject(unavailable);
    expect(await deliveriesOf(r1)).toEqual(before);
  });
});

describe("Find a bill prints a corrective full invoice waiting for the office printer on the receipt printer instead", () => {
  it("offers the receipt printer instead of the office printer's unclaimed job, and prints it there", async () => {
    const { saleId } = await fixture.fullInvoice(venue, { cash: "37.00" });
    const answer = await give(
      saleId,
      await pressBody(saleId, { correctiveDelivery: { medium: "print", printerId: officeId } }),
    );
    expect(answer.status, JSON.stringify(answer.json)).toBe(200);
    const r1 = await filedR1(answer);
    const deliveryId = await onlyDeliveryOf(r1);
    const read = await send(mailApp, adminCookie, "GET", `/api/transactions/${r1}/deliveries`);
    expect(read.status, JSON.stringify(read.json)).toBe(200);
    expect((read.json as { actions: { receiptInstead: unknown } }).actions.receiptInstead).toEqual({
      deliveryId,
    });
    const switched = await send(
      mailApp,
      adminCookie,
      "POST",
      `/api/transactions/${r1}/deliveries/${deliveryId}/to-receipt`,
      { requestKey: randomUUID() },
    );
    expect(switched.status, JSON.stringify(switched.json)).toBe(200);
    expect(await jobsOf(r1)).toContainEqual({ printerId: receiptPrinterId(), kind: "document" });
    expect(await failedOf(r1)).toEqual([
      { medium: "a4", recipient: null, printerId: officeId, failureCode: "switched" },
    ]);
  });
});
