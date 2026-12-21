import { setOrderInvoiceChoice } from "./testing/order-writer-fixture.js";
import { randomUUID } from "node:crypto";
import { eq } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import { invoiceSeries, sales, workingOrders, withTransaction } from "@waitron/db";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import {
  seedNode,
  seedVenue,
  seedWorkingOrder,
  seedZone,
  seedDepartmentReceipt,
} from "@waitron/db/testing/seed.js";
import { nodeId as brandNodeId } from "@waitron/shared";
import { departments } from "@waitron/venue-service";
import { manifestSets, migrationOptionsFor } from "@waitron/migrations";
import { checkedInvoiceChoiceDelivery, isEmailDelivery } from "./invoice-choice-delivery.js";
import { usedInvoiceDelivery } from "./staged-invoice-printer.js";
import type { InvoicePrinterChoice } from "./document-printer-offers.js";

const suite = useVenueDb({
  migrations: migrationOptionsFor(manifestSets(), null),
});
async function fixture(nullHeader = false) {
  await seedVenue(suite.db, {
    name: randomUUID(),
    invoiceLocales: ["es-ES"],
  });
  const cfg = {};
  const nodeId = await seedNode(suite.db);
  const [primary] = await suite.db
    .insert(departments)
    .values({ name: "Dining", tradingName: "Dining" })
    .returning();
  const [fallback] = await suite.db
    .insert(departments)
    .values({
      name: "Default",
      tradingName: "Default",
      isDefault: true,
      active: true,
    })
    .returning();
  const order = await seedWorkingOrder(suite.db, {
    nodeId,
    source: "readiness_test",
    orderNumber: 1,
    status: "open",
  });
  const zone = await seedZone(suite.db, { name: "Dining zone" });
  await suite.db
    .update(workingOrders)
    .set({
      zoneId: zone!.id,
      departmentId: primary!.id,
      serviceMode: "prepay",
    })
    .where(eq(workingOrders.id, order!.id));
  const [series] = await suite.db.insert(invoiceSeries).values({ nodeId, code: "F" }).returning();
  const [sale] = await suite.db
    .insert(sales)
    .values({
      source: "readiness_test",
      nodeId,
      seriesId: series!.id,
      invoiceNumber: 1,
      issuedAt: "2026-10-10T00:00:00Z",
      issuedOffsetMinutes: 0,
      total: 0,
      vatBreakdown: [],
      locale: "es-ES",
      invoiceLocales: ["es-ES"],
      fiscalBackend: "none",
      fiscalState: "not_applicable",
      receiptDepartmentId: nullHeader ? null : primary!.id,
      receiptTradingName: "Saved",
      receiptPrintsTradingName: true,
    })
    .returning();
  return {
    cfg,
    nodeId: brandNodeId(nodeId),
    primary: primary!.id,
    fallback: fallback!.id,
    orderId: order!.id,
    saleId: sale!.id,
  };
}
async function authored(departmentId: string, receipt: Record<string, unknown>) {
  await seedDepartmentReceipt(suite.db, departmentId, receipt);
}

const context = { personId: "operator", emailAvailable: true };
function delivery() {
  return { medium: "email", recipient: " customer@example.com " };
}
async function contacts(f: Awaited<ReturnType<typeof fixture>>) {
  await authored(f.primary, { email: "dining@example.com", phone: "+34911234567" });
  await authored(f.fallback, { email: "default@example.com", phone: "+34922345678" });
}
describe("isEmailDelivery", () => {
  it.each([
    [{ medium: "email", recipient: "customer@example.test" }, true],
    [{ medium: "email" }, true],
    [{ medium: "receipt" }, false],
    [{ recipient: "customer@example.test" }, false],
    [null, false],
    [undefined, false],
    ["email", false],
  ])("isEmailDelivery(%j) is %s", (delivery, expected) => {
    expect(isEmailDelivery(delivery)).toBe(expected);
  });
});

describe("invoice-choice email contact selection", () => {
  it.each(["order", "sale"] as const)(
    "accepts an email choice when its %s department has a contact email",
    async (kind) => {
      const f = await fixture();
      await contacts(f);
      const input = {
        delivery: delivery(),
        invoiceType: "F1" as const,
        context,
        source: kind === "order" ? { kind, orderId: f.orderId } : { kind, saleId: f.saleId },
      };
      expect(
        await withTransaction(suite.db, (tx) => checkedInvoiceChoiceDelivery(tx, input)),
      ).toEqual({ medium: "email", recipient: "customer@example.com", personId: "operator" });
    },
  );
  it("refuses email when only the venue-wide contact has an address", async () => {
    const f = await fixture();
    await contacts(f);
    await authored(f.primary, {});
    await authored(f.fallback, {});
    const input = {
      delivery: delivery(),
      invoiceType: "F1" as const,
      context,
      source: { kind: "order" as const, orderId: f.orderId },
    };
    await expect(
      withTransaction(suite.db, (tx) => checkedInvoiceChoiceDelivery(tx, input)),
    ).rejects.toMatchObject({ code: "invoice_delivery.email_unavailable", params: {} });
  });
  it("uses the local default department contact when the selected department has no email", async () => {
    const f = await fixture();
    await contacts(f);
    await authored(f.primary, {});
    const input = {
      delivery: delivery(),
      invoiceType: "F1" as const,
      context,
      source: { kind: "order" as const, orderId: f.orderId },
    };
    expect(
      await withTransaction(suite.db, (tx) => checkedInvoiceChoiceDelivery(tx, input)),
    ).toEqual({ medium: "email", recipient: "customer@example.com", personId: "operator" });
    await authored(f.fallback, {});
    await expect(
      withTransaction(suite.db, (tx) => checkedInvoiceChoiceDelivery(tx, input)),
    ).rejects.toMatchObject({
      code: "invoice_delivery.email_unavailable",
      params: {},
    });
  });
  it("stages the real order's email choice and refuses one without a contact without changing its revision", async () => {
    const f = await fixture();
    await contacts(f);
    const request = {
      revision: 0,
      invoiceType: "F1" as const,
      recipient: {
        taxId: "B12345674",
        legalName: "Customer SL",
        address: "2 Main Street, 28013 Madrid, Madrid",
        countryCode: "ES",
      },
      delivery: delivery(),
    };
    await expect(
      setOrderInvoiceChoice(
        suite.db,
        { recipientNameMaxLength: 120 },
        {},
        f.orderId,
        request,
        context,
      ),
    ).resolves.toBe(1);
    const saved = await suite.db
      .select()
      .from(workingOrders)
      .where(eq(workingOrders.id, f.orderId));
    expect(saved[0]!.invoiceDelivery).toEqual({
      medium: "email",
      recipient: "customer@example.com",
      personId: "operator",
    });
    await authored(f.primary, {});
    await authored(f.fallback, {});
    await expect(
      setOrderInvoiceChoice(
        suite.db,
        { recipientNameMaxLength: 120 },
        {},
        f.orderId,
        { ...request, revision: 1 },
        context,
      ),
    ).rejects.toMatchObject({ code: "invoice_delivery.email_unavailable" });
    expect(
      await suite.db.select().from(workingOrders).where(eq(workingOrders.id, f.orderId)),
    ).toEqual(saved);
  });
});

describe("invoice-choice A4 staging", () => {
  const office: InvoicePrinterChoice = {
    kind: "a4",
    id: randomUUID(),
    name: "Office",
    own: "invoice",
  };
  const annex: InvoicePrinterChoice = { kind: "a4", id: randomUUID(), name: "Annex", own: null };
  const bar: InvoicePrinterChoice = { kind: "receipt", id: randomUUID(), name: "Bar", own: null };
  async function staged(pagePrinterId: string, printers: readonly InvoicePrinterChoice[]) {
    const f = await fixture();
    return withTransaction(suite.db, (tx) =>
      checkedInvoiceChoiceDelivery(tx, {
        delivery: { medium: "a4", pagePrinterId },
        invoiceType: "F1",
        context,
        source: { kind: "order", orderId: f.orderId },
        printers: async () => printers,
      }),
    );
  }

  it("stages A4 on the device's A4 invoice printer", async () => {
    expect(await staged(office.id, [office])).toEqual({
      medium: "a4",
      pagePrinterId: office.id,
      personId: "operator",
    });
  });

  it("stages A4 on the second A4 printer in the device's list", async () => {
    expect(await staged(annex.id, [office, annex])).toEqual({
      medium: "a4",
      pagePrinterId: annex.id,
      personId: "operator",
    });
  });

  it.each([
    ["a printer not in the list", randomUUID(), [office]],
    ["a receipt printer", bar.id, [office, bar]],
    ["an empty list", office.id, []],
  ] as const)("refuses A4 staged on %s", async (_name, pagePrinterId, printers) => {
    await expect(staged(pagePrinterId, printers)).rejects.toMatchObject({
      code: "invoice_delivery.printer_invalid",
      params: {},
    });
  });

  it.each([
    ["a device", "dddddddd-0000-4000-8000-000000000001"],
    ["no device", null],
  ] as const)("stores the id of the device that saves a printed choice: %s", async (_name, id) => {
    const f = await fixture();
    const saving = id === null ? {} : { deviceId: id };
    const check = (delivery: unknown) =>
      withTransaction(suite.db, (tx) =>
        checkedInvoiceChoiceDelivery(tx, {
          delivery,
          invoiceType: "F1",
          context,
          source: { kind: "order", orderId: f.orderId },
          printers: async () => [office],
          deviceId: id,
        }),
      );
    expect(await check({ medium: "a4", pagePrinterId: office.id })).toEqual({
      medium: "a4",
      pagePrinterId: office.id,
      personId: "operator",
      ...saving,
    });
    expect(await check({ medium: "receipt" })).toEqual({ medium: "receipt", ...saving });
  });
});

describe("invoice-choice receipt printer staging", () => {
  const office: InvoicePrinterChoice = { kind: "a4", id: randomUUID(), name: "Office", own: null };
  const bar: InvoicePrinterChoice = { kind: "receipt", id: randomUUID(), name: "Bar", own: null };
  const terrace: InvoicePrinterChoice = {
    kind: "receipt",
    id: randomUUID(),
    name: "Terrace",
    own: "receipt",
  };
  const deviceId = randomUUID();
  async function staged(
    printerId: unknown,
    printers?: readonly InvoicePrinterChoice[],
    invoiceType: "F1" | "F2" = "F1",
  ) {
    const f = await fixture();
    return withTransaction(suite.db, (tx) =>
      checkedInvoiceChoiceDelivery(tx, {
        delivery: { medium: "receipt", printerId },
        invoiceType,
        context,
        source: { kind: "order", orderId: f.orderId },
        ...(printers !== undefined && { printers: async () => printers, deviceId }),
      }),
    );
  }

  it.each([
    ["a listed receipt printer", bar],
    ["the device's own receipt printer", terrace],
  ] as const)("stores %s with its id", async (_name, printer) => {
    expect(await staged(printer.id, [office, bar, terrace])).toEqual({
      medium: "receipt",
      printerId: printer.id,
      deviceId,
    });
  });

  it.each([
    ["a printer not in the list", randomUUID(), [office, bar]],
    ["an A4 printer's id", office.id, [office, bar]],
    ["no staging device", bar.id, undefined],
  ] as const)("refuses receipt paper on %s", async (_name, printerId, printers) => {
    await expect(staged(printerId, printers)).rejects.toMatchObject({
      code: "invoice_delivery.printer_invalid",
      params: {},
    });
  });

  it.each([
    ["a number", 123],
    ["null", null],
  ] as const)(
    "refuses a printer id that is %s as a malformed request",
    async (_name, printerId) => {
      await expect(staged(printerId, [office, bar])).rejects.toMatchObject({
        code: "management.request_invalid",
        params: { field: "delivery.printerId" },
      });
    },
  );

  it("refuses receipt paper naming a printer for a simplified invoice", async () => {
    await expect(staged(bar.id, [office, bar], "F2")).rejects.toMatchObject({
      code: "management.request_invalid",
      params: { field: "delivery.medium" },
    });
  });

  it("accepts unnamed receipt paper for a simplified invoice", async () => {
    expect(await staged(undefined, [office, bar], "F2")).toEqual({ medium: "receipt", deviceId });
  });
});

describe("usedInvoiceDelivery", () => {
  it("keeps the saved choice for a sale no device issued", async () => {
    const saved = {
      medium: "a4" as const,
      pagePrinterId: randomUUID(),
      personId: "operator",
      deviceId: randomUUID(),
    };
    expect(await withTransaction(suite.db, (tx) => usedInvoiceDelivery(tx, saved, null))).toEqual(
      saved,
    );
  });
});
