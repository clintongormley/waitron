import { randomUUID } from "node:crypto";
import { eq, sql } from "drizzle-orm";
import { beforeAll, describe, expect, it } from "vitest";
import { manifestSets, migrationOptionsFor } from "@waitron/migrations";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { advancePlaces, tenders, withTransaction } from "@waitron/db";
import type { Transaction } from "@waitron/db";
import {
  assignMenuToVenue,
  createMenu,
  createCategory,
  createProduct,
  rateLines,
} from "@waitron/menu";
import { VerifactuBackend } from "@waitron/fiscal-verifactu";
import type { FiscalBackend, TrustedClock } from "@waitron/fiscal";
import { hashPassword, hashPin } from "@waitron/identity";
import type { VenueResult } from "@waitron/provisioning";
import { recordSale, settleSale } from "@waitron/core";
import { associatePaymentWithSale, insertCapturedPayment } from "@waitron/payments";
import type { CardDetails } from "@waitron/payments";
import {
  decimal,
  nodeId as brandNodeId,
  saleId as brandSaleId,
  seriesId as brandSeriesId,
  workingOrderId as brandWorkingOrderId,
} from "@waitron/shared";
import { deploymentEnvironment } from "./config.js";
import type { DeviceRequestConfig } from "./trading-context.js";

import { readTenderBlock } from "./till-sale.js";
import { createOpenOrder } from "./working-order-open.js";
import { priceStoredOrderForIssuance } from "./stored-order-lines.js";
import { mockRowIdOrder } from "./testing/descending-ids.js";
import { offerProducts } from "./testing/zone-offers.js";
import "./errors.js";
import { nifWithControlLetter } from "@waitron/fiscal-verifactu/src/testing/seed.js";
import { deviceRequestCfg } from "./testing/session-device.js";
import { receiptPrinter } from "./testing/venue-printing.js";
import type { TradingContext } from "./trading-context.js";
import { provisionTestVenue } from "./testing/provision-test-venue.js";

// The whole manifest is migrated because the seed runs the real provisioning plan and `recordSale`.
// Each case seeds its own sale under its own working-order id, which `sales_working_order_id_key`
// requires.
const LOCALE = "es-ES";

const suite = useVenueDb({
  migrations: migrationOptionsFor(manifestSets(), null),
  resetPerTest: false,
  timeoutMs: 60_000,
});

let backend: FiscalBackend;
let clock: TrustedClock;

/** The system wall clock, reported confident/anchored. */
function systemClock(): TrustedClock {
  return {
    now: () => {
      const instant = new Date();
      return {
        instant,
        offsetMinutes: -instant.getTimezoneOffset(),
        confident: true,
        confidence: "anchored",
        anchorAgeSeconds: 0,
      };
    },
    anchor: () => {
      throw new Error("till-sale-tender-block.test: anchor() is not used by recordSale");
    },
    currentAnchor: () => null,
  };
}

let nifCounter = 0;
function nextNif(): string {
  nifCounter += 1;
  return nifWithControlLetter(60_000_000 + nifCounter);
}

function tillConfigFromVenue(venue: VenueResult): TradingContext {
  return {
    nodeId: brandNodeId(venue.nodeId),
    locale: LOCALE,
    simplifiedInvoiceLimit: null,
  };
}

let cfg: DeviceRequestConfig;
let seriesId: ReturnType<typeof brandSeriesId>;
let menuItemId: string;
let zoneId: string;

beforeAll(async () => {
  clock = systemClock();
  backend = new VerifactuBackend({
    clock,
    db: suite.db,
    environment: deploymentEnvironment(process.env),
    deploymentEnvironment: deploymentEnvironment(process.env),
  });

  const venue = await provisionTestVenue(suite.db, {
    taxId: nextNif(),
    legalName: "Deli Tender SL",
    admin: {
      pinHash: hashPin("1234"),
      passwordHash: hashPassword("dashPass123"),
    },
  });

  seriesId = brandSeriesId(venue.seriesIds[0]!);

  cfg = await deviceRequestCfg(suite.db, tillConfigFromVenue(venue));
  ({ menuItemId, zoneId } = await withTransaction(suite.db, async (tx) => {
    const cat = await createMenu(tx, { name: "Delicatessen" });
    const drinks = await createCategory(tx, { name: "Drinks" });
    // Every case asserts against this 1.00 gross.
    const product = await createProduct(tx, {
      categoryId: drinks.id,
      name: "Water",
      pricingUnit: "each",
      unitPrice: "1.00",
    });
    await assignMenuToVenue(tx, cat.id);
    const offers = await offerProducts(tx);
    return { menuItemId: offers.offerFor(product.id), zoneId: offers.zoneId };
  }));
});

/**
 * File a settled sale for a fresh working order with a single 1.00 line and the supplied tender. A
 * card case may also seed its captured `payments` row.
 */
async function seedSale(
  tx: Transaction,
  tender: {
    method: "cash" | "card" | "deferred" | "other";
    amount: string;
    tipAmount: string;
    cashTendered?: string;
  },
  payment?: { provider: string; externalRef?: string; card?: CardDetails },
): Promise<{ saleId: ReturnType<typeof brandSaleId>; workingOrderId: string }> {
  const workingOrderId = randomUUID();
  const settledAt = new Date();
  await createOpenOrder(tx, cfg, workingOrderId, [{ menuItemId, quantity: "1" }], null, {
    zoneId,
  });
  const { gross } = await priceStoredOrderForIssuance(tx, workingOrderId);
  const priced = rateLines(gross, "2026-09-27");
  const { saleId } = await recordSale(tx, backend, {
    operationDescription: "Sale on premises",
    origin: cfg.origin,
    nodeId: cfg.nodeId,
    seriesId,
    workingOrderId: brandWorkingOrderId(workingOrderId),
    locale: cfg.locale,
    invoiceLocales: [cfg.locale],
    total: priced.total,
    lines: priced.lines,
    vatBreakdown: priced.vatBreakdown,
    clock,
    settlement: {
      kind: "immediate",
      tenders: [
        {
          method: tender.method,
          amount: tender.amount,
          tipAmount: tender.tipAmount,
          cashTendered: tender.cashTendered,
          settledAt,
        },
      ],
    },
  });
  if (payment !== undefined) {
    const paymentRef = randomUUID();
    await insertCapturedPayment(tx, {
      origin: cfg.origin,
      nodeId: cfg.nodeId,
      workingOrderId,
      provider: payment.provider,
      paymentRef,
      amount: decimal(tender.amount),
      settledAt,
      externalRef: payment.externalRef,
      card: payment.card,
    });
    await associatePaymentWithSale(tx, {
      provider: payment.provider,
      paymentRef,
      saleId,
    });
  }
  return { saleId, workingOrderId };
}

describe("readTenderBlock", () => {
  it("returns a cash block with the passed change", async () => {
    const block = await withTransaction(suite.db, async (tx) => {
      const { saleId, workingOrderId } = await seedSale(tx, {
        method: "cash",
        cashTendered: "2.00",
        amount: "1.00",
        tipAmount: "0.00",
      });
      return readTenderBlock(tx, saleId, workingOrderId);
    });
    expect(block).toEqual({ method: "cash", change: "1.00" });
  });

  it("reads a booking's payment put in a drawer as cash, and any other as other", async () => {
    const drawer = await receiptPrinter(suite, true);
    const blocks = await withTransaction(suite.db, async (tx) => {
      const read = async (place?: { printerId: string | null }) => {
        const { saleId, workingOrderId } = await seedSale(tx, {
          method: "other",
          amount: "1.00",
          tipAmount: "0.00",
        });
        if (place !== undefined)
          await tx.insert(advancePlaces).values({ advanceSaleId: saleId, ...place });
        return readTenderBlock(tx, saleId, workingOrderId);
      };
      return {
        drawer: await read({ printerId: drawer.id }),
        outside: await read({ printerId: null }),
        unrecorded: await read(),
      };
    });
    expect(blocks).toEqual({
      drawer: { method: "cash", change: "0.00" },
      outside: { method: "other" },
      unrecorded: { method: "other" },
    });
  });

  it("returns the card amounts and the card's details", async () => {
    const block = await withTransaction(suite.db, async (tx) => {
      const { saleId, workingOrderId } = await seedSale(
        tx,
        { method: "card", amount: "1.00", tipAmount: "0.00" },
        {
          provider: "stripe",
          card: { scheme: "VISA", last4: "5838", entryMode: "contactless", authCode: "328600" },
        },
      );
      return readTenderBlock(tx, saleId, workingOrderId);
    });
    expect(block).toEqual({
      method: "card",
      charged: "1.00",
      tip: "0.00",
      reference: null,
      card: { scheme: "VISA", last4: "5838", entryMode: "contactless", authCode: "328600" },
    });
  });

  it("shows tip and charged when a tip rode on the card", async () => {
    const block = await withTransaction(suite.db, async (tx) => {
      // total 1.00 + tip 0.50 → tenders.amount 1.50, tip_amount 0.50.
      const { saleId, workingOrderId } = await seedSale(
        tx,
        { method: "card", amount: "1.50", tipAmount: "0.50" },
        {
          provider: "stripe",
          card: { scheme: "VISA", last4: "5838", entryMode: "chip", authCode: null },
        },
      );
      return readTenderBlock(tx, saleId, workingOrderId);
    });
    expect(block).toMatchObject({ method: "card", charged: "1.50", tip: "0.50" });
  });

  it("a manual card tender carries the operator reference", async () => {
    const block = await withTransaction(suite.db, async (tx) => {
      const { saleId, workingOrderId } = await seedSale(
        tx,
        { method: "card", amount: "1.00", tipAmount: "0.00" },
        { provider: "manual", externalRef: "4471" },
      );
      return readTenderBlock(tx, saleId, workingOrderId);
    });
    expect(block).toEqual({
      method: "card",
      charged: "1.00",
      tip: "0.00",
      reference: "4471",
    });
  });

  it("keeps card amounts when the payment row has no card facts and is not manual", async () => {
    const block = await withTransaction(suite.db, async (tx) => {
      const { saleId, workingOrderId } = await seedSale(
        tx,
        { method: "card", amount: "1.00", tipAmount: "0.00" },
        { provider: "stripe" },
      );
      return readTenderBlock(tx, saleId, workingOrderId);
    });
    expect(block).toEqual({ method: "card", charged: "1.00", tip: "0.00", reference: null });
  });

  it("keeps card amounts when the card tender's payment row is absent entirely", async () => {
    // A filed sale must still present, never throw, so this degrades to a bare card block.
    const block = await withTransaction(suite.db, async (tx) => {
      const { saleId, workingOrderId } = await seedSale(tx, {
        method: "card",
        amount: "1.00",
        tipAmount: "0.00",
      });
      return readTenderBlock(tx, saleId, workingOrderId);
    });
    expect(block).toEqual({
      method: "card",
      charged: "1.00",
      tip: "0.00",
      reference: null,
    });
  });

  it("names a deferred closure with no amount, tip or reference, never as card", async () => {
    const block = await withTransaction(suite.db, async (tx) => {
      const { saleId, workingOrderId } = await seedSale(tx, {
        method: "deferred",
        amount: "1.00",
        tipAmount: "0.00",
      });
      return readTenderBlock(tx, saleId, workingOrderId);
    });
    expect(block).toEqual({ method: "deferred" });
  });

  it("shows the tender taken first when two were taken in the same millisecond", async () => {
    const { block, written } = await withTransaction(suite.db, async (tx) => {
      const workingOrderId = randomUUID();
      await createOpenOrder(tx, cfg, workingOrderId, [{ menuItemId, quantity: "1" }], null, {
        zoneId,
      });
      const { gross } = await priceStoredOrderForIssuance(tx, workingOrderId);
      const priced = rateLines(gross, "2026-09-27");
      const { saleId } = await recordSale(tx, backend, {
        operationDescription: "Sale on premises",
        origin: cfg.origin,
        nodeId: cfg.nodeId,
        seriesId,
        workingOrderId: brandWorkingOrderId(workingOrderId),
        locale: cfg.locale,
        invoiceLocales: [cfg.locale],
        total: priced.total,
        lines: priced.lines,
        vatBreakdown: priced.vatBreakdown,
        clock,
        settlement: { kind: "deferred" },
      });
      const settledAt = new Date();
      const restoreIds = mockRowIdOrder("descending");
      try {
        await settleSale(tx, {
          saleId,
          tenders: [
            { method: "cash", amount: "0.40", tipAmount: "0.00", cashTendered: "1.00", settledAt },
            { method: "card", amount: "0.60", tipAmount: "0.00", settledAt },
          ],
        });
      } finally {
        restoreIds();
      }
      const rows = await tx
        .select({ id: tenders.id })
        .from(tenders)
        .where(eq(tenders.saleId, saleId))
        .orderBy(sql`rowid`);
      return {
        block: await readTenderBlock(tx, saleId, workingOrderId),
        written: rows.map((row) => row.id),
      };
    });

    // Sorting by tender id would reverse the order they were written in.
    expect(written).toEqual([...written].sort().reverse());
    expect(block).toEqual({ method: "cash", change: "0.60" });
  });
});
