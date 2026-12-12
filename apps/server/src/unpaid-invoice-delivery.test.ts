import { insertA4Printer } from "@waitron/db/testing/printers.js";
import { seedDepartmentReceipt } from "@waitron/db/testing/seed.js";
import { testTradingAdmission } from "./testing/trading-admission.js";
import { setOrderInvoiceChoice } from "./testing/order-writer-fixture.js";
import { randomUUID } from "node:crypto";
import { and, eq } from "drizzle-orm";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  devices,
  invoiceDeliveries,
  invoiceSeries,
  printers,
  printJobs,
  saleLines,
  sales,
  saleSettlements,
  taxpayer,
  workingOrderLines,
  workingOrders,
  withTransaction,
  type Transaction,
} from "@waitron/db";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { manifestSets, migrationOptionsFor } from "@waitron/migrations";
import { decimal } from "@waitron/shared";
import { departments } from "@waitron/venue-service";
import * as selection from "./invoice-selection.js";
import { issueUnpaidInvoice, priceForIssuance } from "./working-order-invoice.js";
import { readOrderRevision } from "./working-order-context.js";
import { provisionBillVenue, tabWith, type BillVenue } from "./testing/bill-venue.js";
import { listInvoicePrinter } from "./testing/invoice-printer.js";

let venue: BillVenue;
const suite = useVenueDb({
  migrations: migrationOptionsFor(manifestSets(), null),
});

beforeEach(async () => {
  venue = await provisionBillVenue(suite.db);
  await withTransaction(suite.db, async (tx) => {
    await tx.update(taxpayer).set({ taxpayerDomicile: "Calle Fiscal 8, Madrid" });
    const receipt = { operationDescription: "Restaurante", email: "dining@example.test" };
    const rows = await tx.select({ id: departments.id }).from(departments);
    for (const { id } of rows) {
      await seedDepartmentReceipt(tx, id, receipt);
    }
  });
});

afterEach(() => vi.restoreAllMocks());

async function bill(kind: "email" | "a4" | "disabled-a4" | "receipt" | "unset") {
  const orderId = await tabWith(venue, "Small beer");
  const pagePrinterId = randomUUID();
  await withTransaction(suite.db, async (tx) => {
    await insertA4Printer(tx, { id: pagePrinterId, name: "Office", host: pagePrinterId });
    const [device] = await tx
      .select({ profileId: devices.deviceProfileId })
      .from(devices)
      .where(eq(devices.id, venue.cfg.origin.deviceId));
    await listInvoicePrinter(tx, { profileId: device!.profileId, pagePrinterId, isDefault: true });
  });
  await setOrderInvoiceChoice(
    suite.db,
    venue.backend,
    venue.cfg,
    orderId,
    {
      revision: await withTransaction(suite.db, (tx) => readOrderRevision(tx, orderId)),
      invoiceType: "F1",
      recipient: {
        taxId: "B12345674",
        legalName: "Cliente SL",
        address: "2 Main Street, 28013 Madrid, Madrid",
        countryCode: "ES",
      },
      ...(kind === "unset"
        ? {}
        : {
            delivery:
              kind === "email"
                ? { medium: "email", recipient: "customer@example.test" }
                : kind === "receipt"
                  ? { medium: "receipt" }
                  : { medium: "a4", pagePrinterId },
          }),
    },
    { personId: venue.adminId, emailAvailable: true },
  );
  if (kind === "disabled-a4") {
    await withTransaction(suite.db, (tx) =>
      tx.update(printers).set({ active: false }).where(eq(printers.id, pagePrinterId)),
    );
  }
  return { orderId, pagePrinterId };
}

async function state(tx: Transaction) {
  return {
    sales: await tx.select().from(sales),
    settlements: await tx.select().from(saleSettlements),
    series: await tx.select().from(invoiceSeries),
    deliveries: await tx.select().from(invoiceDeliveries),
    jobs: await tx.select().from(printJobs),
    orders: await tx.select().from(workingOrders),
  };
}

async function syntheticSelection(orderId: string) {
  const selected = await withTransaction(suite.db, (tx) =>
    selection.selectOrderInvoice(tx, venue.backend, venue.cfg, orderId, decimal("3.00")),
  );
  await withTransaction(suite.db, (tx) =>
    tx.update(workingOrders).set({ invoiceType: "F2" }).where(eq(workingOrders.id, orderId)),
  );
  vi.spyOn(selection, "selectOrderInvoice").mockResolvedValue(selected);
}

function issue(tx: Transaction, orderId: string) {
  return priceForIssuance(tx, venue.clock, venue.backend, venue.cfg, orderId, { asked: true }).then(
    (invoice) =>
      issueUnpaidInvoice(
        tx,
        venue.backend,
        venue.cfg,
        invoice,
        venue.operatorId,
        testTradingAdmission(),
      ),
  );
}

function officeJobs(kind: string, id: string | null, printerId: string, saleId: string) {
  return kind === "a4"
    ? [
        expect.objectContaining({
          id,
          kind: "a4",
          printerId,
          saleId,
          status: "queued",
          payload: null,
        }),
      ]
    : [];
}

describe("unpaid invoice delivery", () => {
  it.each(["email", "a4", "disabled-a4"] as const)(
    "reserves a synthetic %s original in the unpaid issuance transaction",
    async (kind) => {
      const { orderId, pagePrinterId } = await bill(kind);
      await syntheticSelection(orderId);
      const before = await withTransaction(suite.db, state);
      const rollback = new Error("rollback unpaid issuance");
      const medium = kind === "email" ? "email" : "a4";
      async function assertIssued(tx: Transaction) {
        const result = await issue(tx, orderId);
        const deliveries = await tx.select().from(invoiceDeliveries);
        expect(deliveries).toEqual([
          expect.objectContaining({
            saleId: result.saleId,
            requestKey: `issuance:${result.saleId}`,
            medium,
            designation: "original",
            ...(kind === "disabled-a4"
              ? { status: "failed", failureCode: "printer_disabled" }
              : { status: "queued" }),
            personId: venue.operatorId,
            ...(medium === "email"
              ? { recipient: "customer@example.test" }
              : { printerId: pagePrinterId }),
          }),
        ]);
        expect(await tx.select().from(saleSettlements)).toEqual([]);
        expect(await tx.select().from(printJobs)).toEqual([
          ...before.jobs,
          ...officeJobs(kind, deliveries[0]!.printJobId, pagePrinterId, result.saleId),
        ]);
        const rows = await tx.select().from(sales).where(eq(sales.id, result.saleId));
        expect(rows).toEqual([
          expect.objectContaining({
            workingOrderId: orderId,
            counterpartyTaxId: "B12345674",
            total: 300,
            operatorId: venue.operatorId,
          }),
        ]);
      }
      await expect(
        withTransaction(suite.db, async (tx) => {
          await assertIssued(tx);
          throw rollback;
        }),
      ).rejects.toBe(rollback);
      expect(await withTransaction(suite.db, state)).toEqual(before);
      await withTransaction(suite.db, assertIssued);
    },
  );

  it.each(["receipt", "unset"] as const)(
    "keeps synthetic %s unpaid invoices free of automatic print jobs",
    async (kind) => {
      const { orderId } = await bill(kind);
      await syntheticSelection(orderId);
      const before = await withTransaction(suite.db, state);
      await withTransaction(suite.db, (tx) => issue(tx, orderId));
      const after = await withTransaction(suite.db, state);
      expect(after.sales).toHaveLength(before.sales.length + 1);
      expect(after.deliveries).toEqual(before.deliveries);
      expect(after.jobs).toEqual(before.jobs);
      expect(after.settlements).toEqual(before.settlements);
    },
  );

  it("stores each line's unit price before any discount on an unpaid invoice, and nothing on an untouched line", async () => {
    const orderId = await tabWith(venue, "Small beer", "Small beer");
    await withTransaction(suite.db, (tx) =>
      tx
        .update(workingOrderLines)
        .set({ listUnitPriceGross: 400 })
        .where(and(eq(workingOrderLines.workingOrderId, orderId), eq(workingOrderLines.lineNo, 1))),
    );

    const { saleId } = await withTransaction(suite.db, (tx) => issue(tx, orderId));

    const saved = await withTransaction(suite.db, (tx) =>
      tx
        .select({
          listGross: saleLines.listGross,
          listUnitPriceGross: saleLines.listUnitPriceGross,
        })
        .from(saleLines)
        .where(eq(saleLines.saleId, saleId))
        .orderBy(saleLines.lineNo),
    );
    expect(saved).toEqual([
      { listGross: 400, listUnitPriceGross: 400 },
      { listGross: null, listUnitPriceGross: null },
    ]);
  });

  it("reserves the email chosen for a simplified unpaid invoice", async () => {
    const { orderId } = await bill("email");
    await withTransaction(suite.db, (tx) =>
      tx.update(workingOrders).set({ invoiceType: "F2" }).where(eq(workingOrders.id, orderId)),
    );
    const result = await withTransaction(suite.db, (tx) => issue(tx, orderId));
    const after = await withTransaction(suite.db, state);
    expect(after.sales).toEqual([
      expect.objectContaining({ id: result.saleId, counterpartyTaxId: null, total: 300 }),
    ]);
    expect(after.deliveries).toEqual([
      expect.objectContaining({ saleId: result.saleId, medium: "email", designation: "original" }),
    ]);
    expect(after.settlements).toEqual([]);
  });

  it.each(["email", "a4"] as const)(
    "issues the saved F1 and reserves its %s original without a synthetic selection",
    async (kind) => {
      const { orderId, pagePrinterId } = await bill(kind);
      const result = await withTransaction(suite.db, (tx) => issue(tx, orderId));
      const after = await withTransaction(suite.db, state);
      expect(after.sales).toEqual([
        expect.objectContaining({ id: result.saleId, counterpartyTaxId: "B12345674", total: 300 }),
      ]);
      expect(after.deliveries).toEqual([
        expect.objectContaining({
          saleId: result.saleId,
          medium: kind,
          designation: "original",
          status: "queued",
        }),
      ]);
      expect(after.settlements).toEqual([]);
      expect(after.jobs).toEqual(
        officeJobs(kind, after.deliveries[0]!.printJobId, pagePrinterId, result.saleId),
      );
    },
  );
});
