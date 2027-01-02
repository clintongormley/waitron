import { readSettings, VENUE_SETTINGS } from "@waitron/db";
import { correctionReasonFor, seedPerson, seedTakeawayVatRate } from "@waitron/db/testing/seed.js";
import { randomUUID } from "node:crypto";
import { eq } from "drizzle-orm";
import {
  addDecimal,
  saleId as brandSaleId,
  seriesId as brandSeriesId,
  decimal,
  percentOf,
  stringToBasisPoints,
  stringToCents,
  stringToThousandths,
} from "@waitron/shared";
import type {
  Dining,
  DeviceId,
  NodeId,
  SaleId,
  SaleLineClassification,
  SeriesId,
} from "@waitron/shared";
import {
  refunds,
  billPayments,
  diningTables,
  invoiceSeries,
  parties,
  partyTables,
  products,
  purchaseInvoiceVat,
  purchaseInvoices,
  saleLines,
  saleReissues,
  saleVoids,
  sales,
  tenders,
  ticketItems,
  workingOrderLines,
  workingOrders,
} from "@waitron/db";
import type { Database } from "@waitron/db";
import {
  seedKitchenStation,
  seedNode,
  seedDevice,
  seedVenue,
  seedZone,
} from "@waitron/db/testing/seed.js";
import type { TenderMethod } from "../src/types.js";

/**
 * Fixtures take decimal literals and convert them at the insert, so a test states the amount it
 * seeds and the amount it expects in the same form, and the conversion under test is the READ's.
 */

export interface SeededVenue {
  deviceId: DeviceId;
  nodeId: NodeId;
  seriesId: SeriesId;
}

/** Seeds the venue, a till device and a node with invoice series "A". */
export async function seedVenueWithSeries(db: Database): Promise<SeededVenue> {
  const venue = {
    name: "Main",
    invoiceLocales: ["es-ES"],
    operationDescription: "Test op",
    dayCutover: "05:00:00",
  };
  const existing = await readSettings(db, VENUE_SETTINGS);
  if (existing.revision === 0) await seedVenue(db, venue);
  const { deviceId } = await seedDevice(db, {});
  const nodeId = await seedNode(db);
  const [series] = await db
    .insert(invoiceSeries)
    .values({ nodeId, code: "A" })
    .returning({ id: invoiceSeries.id });
  return { deviceId, nodeId, seriesId: brandSeriesId(series!.id) };
}

export async function seedNodeAndSeries(
  db: Database,
  seriesCode = "B",
): Promise<{ nodeId: NodeId; seriesId: SeriesId }> {
  const nodeId = await seedNode(db);
  const [series] = await db
    .insert(invoiceSeries)
    .values({ nodeId, code: seriesCode })
    .returning({ id: invoiceSeries.id });
  return { nodeId, seriesId: brandSeriesId(series!.id) };
}

/** Another device, for a test that needs money taken on two. */
export async function seedVenueDevice(db: Database): Promise<DeviceId> {
  return (await seedDevice(db, {})).deviceId;
}

/**
 * The filed per-rate desglose a real sale would carry on `sales.vat_breakdown`, derived from the
 * fixture's own lines so the two agree: grouped by `vatRate`, `base` the summed `lineTotal`, `tax`
 * `percentOf(base, rate)` — the direct method.
 */
function breakdownFromLines(
  lines: Array<{ vatRate: string; lineTotal: string }>,
): { rate: string; base: string; tax: string }[] {
  const bases = new Map<string, string>();
  for (const line of lines) {
    const prev = bases.get(line.vatRate);
    bases.set(
      line.vatRate,
      prev === undefined ? line.lineTotal : addDecimal(decimal(prev), decimal(line.lineTotal)),
    );
  }
  return [...bases.entries()].map(([rate, base]) => ({
    rate,
    base,
    tax: percentOf(decimal(base), decimal(rate)),
  }));
}

export async function seedSale(
  db: Database,
  seed: { deviceId: DeviceId; nodeId: NodeId; seriesId: SeriesId },
  opts: {
    /** A fixed sale id, for a test that needs a known id order; absent means a fresh one. */
    id?: SaleId;
    invoiceNumber: number;
    /** A sale recorded by a job, with no device. Otherwise `seed.deviceId` rang it. */
    source?: "demo_seed" | "business_day_close";
    issuedAt: string;
    total: string;
    lines: Array<{
      vatRate: string;
      lineTotal: string;
      /** Frozen staff-facing name; defaults to `"Item"`. Top-sellers groups and labels by it. */
      name?: string;
      /** Frozen customer-facing label (receipt/invoice text); defaults to `{ "es-ES": "Item" }`. */
      descriptions?: Record<string, string>;
      /** The frozen kitchen name; absent means none was frozen. */
      kitchenName?: string;
      /** The frozen VARIANT staff name; absent means the line named no variant. Top-sellers nests
       *  it under the line's `name`. */
      variantName?: string;
      /** The frozen VARIANT customer-facing label; absent means the line named no variant. */
      variantDescriptions?: Record<string, string>;
      /** The frozen VARIANT kitchen name; absent means the line named no variant. */
      variantKitchenName?: string;
      /** The line quantity as a decimal literal, converted at the insert; defaults to "1.000".
       *  May be negative on a rectificativa. */
      quantity?: string;
      /** A fixed line id, so another line of the same sale can name it as `parentLineId`. */
      id?: string;
      /** The dish line an extras pick belongs to. */
      parentLineId?: string;
      /** The free-text category; absent means none. */
      category?: string;
      /** The product sold; absent means none was recorded, as on a line filed before it was. */
      productId?: string;
      /** The VAT-inclusive total as a decimal literal; absent means none was recorded. */
      lineGross?: string;
      /** The recorded classification snapshot; absent means none was recorded. */
      classification?: SaleLineClassification;
      /** On a correction's line, the corrected invoice's line it adjusts; absent means none. */
      correctsLineId?: string;
      /** An advance's own line, or the line taking an advance off; absent means a dish line. */
      advanceRole?: "payment_on_account" | "deduction";
      /** On a deduction line, the advance's sale it takes off. */
      deductsSaleId?: SaleId;
      /** A set menu's own line, or a dish taken as part of one; absent means neither. */
      setMenuRole?: "set_menu" | "dish";
      /** The stored part of a divided takeaway set menu's price; absent means none. */
      setMenuPart?: string;
    }>;
    correctsSaleId?: SaleId;
    /** The refused correction this one issues again, with a total of 0.00 and no lines. */
    repeatsSaleId?: SaleId;
    /** On a receipt's credit, the receipt it cancels when the receipt is made a full invoice. */
    creditsSaleId?: SaleId;
    /** A corrective by replacement: it carries the full amounts and takes `correctsSaleId`'s place. */
    replacesOriginal?: true;
    /** The day the sale really happened, when earlier than its issue day, `YYYY-MM-DD`. */
    supplyDay?: string;
    counterpartyTaxId?: string;
    counterpartyLegalName?: string;
    /** Overrides the breakdown derived from `lines`, for a test that needs a specific desglose. */
    vatBreakdown?: { rate: string; base: string; tax: string }[];
    /**
     * The snapshotted UTC offset (minutes) filed with the sale; defaults to 0. A test that needs the
     * filed *fecha de expedición* to differ from the UTC calendar date (the modelo 303 civil-date
     * bucketing) sets this to the venue's real offset, e.g. Madrid's summer +120.
     */
    issuedOffsetMinutes?: number;
    /** The bill this invoice was issued for; absent means a walk-up sale with no order. */
    workingOrderId?: string;
    receipt?: Pick<
      typeof sales.$inferInsert,
      "receiptDepartmentId" | "receiptTradingName" | "receiptPrintsTradingName"
    >;
  },
): Promise<SaleId> {
  const [row] = await db
    .insert(sales)
    .values({
      id: opts.id,
      source: opts.source ?? "device",
      deviceId: opts.source === undefined ? seed.deviceId : null,
      nodeId: seed.nodeId,
      seriesId: seed.seriesId,
      invoiceNumber: opts.invoiceNumber,
      issuedAt: opts.issuedAt,
      issuedOffsetMinutes: opts.issuedOffsetMinutes ?? 0,
      total: stringToCents(opts.total),
      counterpartyTaxId: opts.counterpartyTaxId ?? null,
      counterpartyLegalName: opts.counterpartyLegalName ?? null,
      vatBreakdown: opts.vatBreakdown ?? breakdownFromLines(opts.lines),
      locale: "es-ES",
      invoiceLocales: ["es-ES"],
      fiscalBackend: "fake",
      fiscalState: "recorded",
      correctsSaleId: opts.correctsSaleId,
      repeatsSaleId: opts.repeatsSaleId,
      correctionReason: correctionReasonFor(opts),
      creditsSaleId: opts.creditsSaleId ?? null,
      replacesOriginal: opts.replacesOriginal ?? false,
      supplyDay: opts.supplyDay ?? null,
      ...opts.receipt,
      workingOrderId: opts.workingOrderId ?? null,
    })
    .returning({ id: sales.id });
  const saleId = brandSaleId(row!.id);
  if (opts.lines.length === 0) return saleId;
  await db.insert(saleLines).values(
    opts.lines.map((line, i) => ({
      saleId,
      lineNo: i + 1,
      name: line.name ?? "Item",
      descriptions: line.descriptions ?? { "es-ES": "Item" },
      kitchenName: line.kitchenName ?? null,
      variantName: line.variantName ?? null,
      variantDescriptions: line.variantDescriptions ?? null,
      variantKitchenName: line.variantKitchenName ?? null,
      quantity: stringToThousandths(line.quantity ?? "1.000"),
      unitPrice: stringToCents(line.lineTotal),
      vatRate: stringToBasisPoints(line.vatRate),
      lineTotal: stringToCents(line.lineTotal),
      id: line.id,
      parentLineId: line.parentLineId ?? null,
      category: line.category ?? null,
      productId: line.productId ?? null,
      lineGross: line.lineGross === undefined ? null : stringToCents(line.lineGross),
      classification: line.classification ?? null,
      correctsLineId: line.correctsLineId ?? null,
      advanceRole: line.advanceRole ?? null,
      deductsSaleId: line.deductsSaleId ?? null,
      setMenuRole: line.setMenuRole ?? null,
      setMenuPart: line.setMenuPart === undefined ? null : stringToCents(line.setMenuPart),
    })),
  );
  return saleId;
}

/** A full-invoice series on `nodeId`, for a receipt's full invoice, or for a refund of one. */
export async function seedFullSeries(
  db: Database,
  nodeId: NodeId,
  code = "FF",
  purpose: "full" | "full_corrective" = "full",
): Promise<SeriesId> {
  const [series] = await db
    .insert(invoiceSeries)
    .values({ nodeId, code, purpose })
    .returning({ id: invoiceSeries.id });
  return brandSeriesId(series!.id);
}

type ReissueLine = Parameters<typeof seedSale>[2]["lines"][number];

/**
 * A receipt made a full invoice, as rows: a credit on the receipt's series cancelling `lines`, a
 * full invoice to Acme SL for the same lines on `fullSeriesId`, both issued at `issuedAt` and dated
 * `supplyDay`, and the `sale_reissues` row, which `sale_reissues_check_pair` vets.
 * `invoiceLineIds` are the full invoice's line ids, in `lines` order.
 */
export async function seedReissue(
  db: Database,
  venue: SeededVenue,
  opts: {
    receiptId: SaleId;
    fullSeriesId: SeriesId;
    creditNumber: number;
    invoiceNumber: number;
    issuedAt: string;
    /** The receipt's day, when earlier than `issuedAt`'s. */
    supplyDay?: string;
    /** Files the credit dated on its own issue day instead of the receipt's. */
    creditUndated?: true;
    total: string;
    lines: ReissueLine[];
  },
): Promise<{ creditId: SaleId; invoiceId: SaleId; invoiceLineIds: string[] }> {
  const negate = (amount: string): string =>
    amount.startsWith("-") ? amount.slice(1) : `-${amount}`;
  const creditId = await seedSale(db, venue, {
    invoiceNumber: opts.creditNumber,
    issuedAt: opts.issuedAt,
    total: negate(opts.total),
    lines: opts.lines.map((line) => ({
      ...line,
      quantity: negate(line.quantity ?? "1.000"),
      lineTotal: negate(line.lineTotal),
      ...(line.lineGross === undefined ? {} : { lineGross: negate(line.lineGross) }),
    })),
    creditsSaleId: opts.receiptId,
    ...(opts.creditUndated ? {} : { supplyDay: opts.supplyDay }),
  });
  const invoiceLineIds = opts.lines.map(() => randomUUID());
  const invoiceId = await seedSale(
    db,
    { ...venue, seriesId: opts.fullSeriesId },
    {
      invoiceNumber: opts.invoiceNumber,
      issuedAt: opts.issuedAt,
      total: opts.total,
      lines: opts.lines.map((line, i) => ({ ...line, id: invoiceLineIds[i] })),
      counterpartyTaxId: "B12345678",
      counterpartyLegalName: "Acme SL",
      supplyDay: opts.supplyDay,
    },
  );
  await db
    .insert(saleReissues)
    .values({ originalSaleId: opts.receiptId, creditSaleId: creditId, invoiceSaleId: invoiceId });
  return { creditId, invoiceId, invoiceLineIds };
}

/** An instant at `time` UTC on `day`: with the default offset 0 its filed date is `day`. */
export function at(day: string, time = "10:00:00"): string {
  return new Date(`${day}T${time}Z`).toISOString();
}

const CHIPS: ReissueLine = {
  name: "Chips",
  vatRate: "10.00",
  quantity: "2.000",
  lineTotal: "5.45",
  lineGross: "6.00",
};

/** The receipt of the full-invoice plan's worked example, and what can happen to it after. */
export interface BeerAndChipsReceipt {
  receiptId: SaleId;
  /** Makes the receipt a full invoice (credit A/140, full invoice FF/12) at 10:00 UTC on `day`. */
  swap(
    day: string,
    opts?: { creditUndated?: true },
  ): Promise<{ creditId: SaleId; invoiceId: SaleId }>;
  /**
   * Gives `gross` back off FF/12's chips line at 10:00 UTC on `day`, as the correction writer
   * stores it: an R1 on its own series whose line names the chips line and carries that line's
   * whole quantity (-2.000) with the money taken. "3.00" is -2.73 / -0.27; "6.00" is -5.45 / -0.55.
   */
  refundChips(day: string, gross: "3.00" | "6.00"): Promise<SaleId>;
}

/**
 * Receipt A/123 at 10:00 UTC on `receiptDay`: one beer 3.00 and two chips 6.00 at 10% (8.18 +
 * 0.82). With `refundBeerOn`, an R5 takes the beer back that day (-2.73 / -0.27) and the receipt
 * stands at the two chips.
 */
export async function seedBeerAndChipsReceipt(
  db: Database,
  venue: SeededVenue,
  receiptDay: string,
  opts: { refundBeerOn?: string } = {},
): Promise<BeerAndChipsReceipt> {
  const beerLineId = randomUUID();
  const receiptId = await seedSale(db, venue, {
    invoiceNumber: 123,
    issuedAt: at(receiptDay),
    total: "9.00",
    lines: [
      { id: beerLineId, name: "Beer", vatRate: "10.00", lineTotal: "2.73", lineGross: "3.00" },
      CHIPS,
    ],
  });
  const standing: { total: string; lines: ReissueLine[] } = { total: "9.00", lines: [] };
  if (opts.refundBeerOn === undefined) {
    standing.lines.push(
      { name: "Beer", vatRate: "10.00", lineTotal: "2.73", lineGross: "3.00" },
      CHIPS,
    );
  } else {
    await seedSale(db, venue, {
      invoiceNumber: 124,
      issuedAt: at(opts.refundBeerOn),
      total: "-3.00",
      correctsSaleId: receiptId,
      lines: [
        {
          name: "Beer",
          vatRate: "10.00",
          quantity: "-1.000",
          lineTotal: "-2.73",
          lineGross: "-3.00",
          correctsLineId: beerLineId,
        },
      ],
    });
    standing.total = "6.00";
    standing.lines.push(CHIPS);
  }
  const fullSeriesId = await seedFullSeries(db, venue.nodeId);
  const refundSeriesId = await seedFullSeries(db, venue.nodeId, "RF", "full_corrective");
  let swapped: { invoiceId: SaleId; chipsLineId: string } | undefined;
  return {
    receiptId,
    async swap(day, swapOpts = {}) {
      const pair = await seedReissue(db, venue, {
        receiptId,
        fullSeriesId,
        creditNumber: 140,
        invoiceNumber: 12,
        issuedAt: at(day),
        ...(day === receiptDay ? {} : { supplyDay: receiptDay }),
        ...swapOpts,
        ...standing,
      });
      swapped = {
        invoiceId: pair.invoiceId,
        chipsLineId: pair.invoiceLineIds[standing.lines.indexOf(CHIPS)]!,
      };
      return pair;
    },
    refundChips(day, gross) {
      if (swapped === undefined) throw new Error("fixture: refund before the swap");
      return seedSale(
        db,
        { ...venue, seriesId: refundSeriesId },
        {
          invoiceNumber: 1,
          issuedAt: at(day),
          total: `-${gross}`,
          correctsSaleId: swapped.invoiceId,
          lines: [
            {
              name: "Chips",
              vatRate: "10.00",
              quantity: "-2.000",
              lineTotal: gross === "3.00" ? "-2.73" : "-5.45",
              lineGross: `-${gross}`,
              correctsLineId: swapped.chipsLineId,
            },
          ],
        },
      );
    },
  };
}

/** A one-rate ticket: 10% on 11.00, VAT 1.10. */
export const TICKET = { total: "12.10", lines: [{ vatRate: "10.00", lineTotal: "11.00" }] };

type SaleOptions = Parameters<typeof seedSale>[2];

export type TicketSeller = (
  issuedDay: string,
  opts?: Omit<SaleOptions, "invoiceNumber" | "issuedAt" | "total" | "lines"> & {
    total?: string;
    lines?: SaleOptions["lines"];
  },
) => Promise<SaleId>;

/**
 * Seeds a `TICKET`, or the sale `opts` describe, issued at 10:00 UTC on `issuedDay`, numbering the
 * invoices 1, 2, 3, ... in the order they are seeded.
 */
export function ticketSeller(db: Database, venue: SeededVenue): TicketSeller {
  let nextNumber = 1;
  return (issuedDay, opts = {}) =>
    seedSale(db, venue, {
      ...TICKET,
      ...opts,
      invoiceNumber: nextNumber++,
      issuedAt: at(issuedDay),
    });
}

export async function seedTender(
  db: Database,
  ref: { saleId: SaleId },
  opts: {
    method: TenderMethod;
    amount: string;
    tipAmount?: string;
    settledAt: string;
    /** The bill payment this tender was issued from, as the invoice at full payment writes it. */
    billPaymentId?: string;
  },
): Promise<void> {
  await db.insert(tenders).values({
    saleId: ref.saleId,
    method: opts.method,
    amount: stringToCents(opts.amount),
    tipAmount: stringToCents(opts.tipAmount ?? "0.00"),
    settledAt: opts.settledAt,
    billPaymentId: opts.billPaymentId ?? null,
  });
}

const PERSON = "dddddddd-0000-4000-8000-000000000001";

/**
 * One payment taken against a bill before its invoice. `at` is when it moved out of `pending`:
 * `received_at` for `received` and `declined`, `failed_at` for `failed`; a `pending` one has
 * neither.
 */
export async function seedBillPayment(
  db: Database,
  ref: { workingOrderId: string; deviceId: DeviceId },
  opts: {
    method: "cash" | "card" | "outside_waitron";
    /** The booking this payment was made for. */
    bookingId?: string;
    applied: string;
    tip?: string;
    /** Cash handed over; defaults to exactly `applied + tip`. Ignored for a card. */
    tendered?: string;
    state: "pending" | "received" | "failed" | "declined";
    at?: string;
    /** When it was asked for; now by default. */
    askedAt?: string;
    fingerprint?: string;
  },
): Promise<string> {
  const tip = opts.tip ?? "0.00";
  const owed = addDecimal(decimal(opts.applied), decimal(tip));
  const moved = opts.state === "received" || opts.state === "declined";
  const [row] = await db
    .insert(billPayments)
    .values({
      workingOrderId: ref.workingOrderId,
      submissionId: randomUUID(),
      fingerprint: opts.fingerprint ?? "fixture",
      kind: "contribution",
      bookingId: opts.bookingId,
      method: opts.method,
      applied: stringToCents(opts.applied),
      tip: stringToCents(tip),
      tendered: opts.method === "cash" ? stringToCents(opts.tendered ?? owed) : null,
      state: opts.state,
      requestedBy: await seedPerson(db, { id: PERSON, displayName: "Bill payment operator" }),
      source: "device",
      deviceId: ref.deviceId,
      createdAt: opts.askedAt,
      receivedAt: moved ? opts.at! : null,
      failedAt: opts.state === "failed" ? opts.at! : null,
    })
    .returning({ id: billPayments.id });
  return row!.id;
}

/** Money given back from one bill payment, on `deviceId`. `at` is `completed_at` or `failed_at`. */
export async function seedBillRefund(
  db: Database,
  ref: { billPaymentId: string; deviceId: DeviceId; nodeId: NodeId },
  opts: {
    applied: string;
    tip?: string;
    payout?: "cash" | "card";
    state: "pending" | "completed" | "failed";
    at?: string;
    fingerprint?: string;
  },
): Promise<string> {
  const [payment] = await db
    .select({ method: billPayments.method })
    .from(billPayments)
    .where(eq(billPayments.id, ref.billPaymentId));
  const method = opts.payout ?? payment!.method;
  if (method === "booking_advance" || method === "outside_waitron")
    throw new Error("fixture: name the payout of a booking payment's refund");
  const [refund] = await db
    .insert(refunds)
    .values({
      billPaymentId: ref.billPaymentId,
      nodeId: ref.nodeId,
      method,
      manual: method === "card",
      submissionId: randomUUID(),
      fingerprint: opts.fingerprint ?? "fixture",
      appliedAmount: stringToCents(opts.applied),
      tipAmount: stringToCents(opts.tip ?? "0.00"),
      reason: "fixture",
      authorizedBy: PERSON,
      requestedBy: PERSON,
      source: "device",
      deviceId: ref.deviceId,
      state: opts.state,
      completedAt: opts.state === "completed" ? opts.at! : null,
      failedAt: opts.state === "failed" ? opts.at! : null,
    })
    .returning({ id: refunds.id });
  return refund!.id;
}

export async function seedVoid(
  db: Database,
  ref: { saleId: SaleId },
  voidedAt: string,
): Promise<void> {
  await db.insert(saleVoids).values({
    saleId: ref.saleId,
    reason: "test void",
    voidedAt,
  });
}

/**
 * Seeds one received supplier invoice (factura recibida) and its per-rate VAT lines straight into
 * the tables, so these tests take no dependency on `@waitron/purchasing`. `supplierInvoiceNumber`
 * must be unique per supplierTaxId.
 */
export async function seedPurchaseInvoice(
  db: Database,
  opts: {
    supplierTaxId?: string;
    supplierInvoiceNumber: string;
    issuedOn: string;
    receivedOn: string;
    total: string;
    regime?: "general" | "equivalence_surcharge";
    deductibleProportion?: string;
    lines: Array<{ rate: string; base: string; tax: string; kind?: "ordinary" | "capital" }>;
  },
): Promise<string> {
  const [row] = await db
    .insert(purchaseInvoices)
    .values({
      supplierTaxId: opts.supplierTaxId ?? "B00000000",
      supplierName: "Supplier",
      supplierInvoiceNumber: opts.supplierInvoiceNumber,
      issuedOn: opts.issuedOn,
      receivedOn: opts.receivedOn,
      total: stringToCents(opts.total),
      regime: opts.regime,
      deductibleProportion:
        opts.deductibleProportion === undefined
          ? undefined
          : stringToBasisPoints(opts.deductibleProportion),
    })
    .returning({ id: purchaseInvoices.id });
  const id = row!.id;
  await db.insert(purchaseInvoiceVat).values(
    opts.lines.map((l) => ({
      purchaseInvoiceId: id,
      rate: stringToBasisPoints(l.rate),
      base: stringToCents(l.base),
      tax: stringToCents(l.tax),
      kind: l.kind,
    })),
  );
  return id;
}

/**
 * Fires ONE line onto an EXISTING working order — a throwaway menu + product (this package
 * takes no dependency on `@waitron/menu`), a `working_order_lines` row, and its `ticket_items`
 * row with `queued_at` backdated by `opts.ageMinutes`. Split out from {@link seedFiredOrder} so a
 * test can add a SECOND line to one order.
 */
export async function seedFiredLine(
  db: Database,
  seed: { nodeId: NodeId; stationId: string },
  opts: {
    orderId: string;
    lineNo: number;
    /** Backdates `ticket_items.queued_at` by this many minutes — the age the classifier sees unless
     *  `requestedAgeMinutes` is given. Ignored when `queuedAt` is given. */
    ageMinutes: number;
    /** Marks the LINE served (drops it off the age clock). Defaults to unserved. */
    served?: boolean;
    /** An explicit ISO timestamp for `ticket_items.queued_at`, overriding `ageMinutes`, so two lines
     *  can share one exactly; two calls each backdating from their own clock reading need not tie. */
    queuedAt?: string;
    /** Leaves the dish held: neither `fired_at` nor `requested_at` is set. Ignored when
     *  `requestedAgeMinutes` is given. */
    held?: boolean;
    /** Makes the dish pass-controlled and requested this many minutes ago, with `fired_at` unset
     *  unless `released` is set. */
    requestedAgeMinutes?: number;
    /** With `requestedAgeMinutes`, also sets `fired_at`: the pass has released the dish. */
    released?: boolean;
  },
): Promise<void> {
  // One clock reading for this line's three stamps, so they agree.
  const firedAtMs = Date.now();
  const firedAt = new Date(firedAtMs).toISOString();
  const [product] = await db
    .insert(products)
    .values({
      name: "Item",

      unitPrice: stringToCents("1.00"),
    })
    .returning({ id: products.id });
  await seedTakeawayVatRate(db, product!.id);
  const [line] = await db
    .insert(workingOrderLines)
    .values({
      workingOrderId: opts.orderId,
      lineNo: opts.lineNo,
      productId: product!.id,
      name: "Item",
      descriptions: { "es-ES": "Item" },
      quantity: stringToThousandths("1.000"),
      unitPriceGross: stringToCents("1.00"),
      lineTotal: stringToCents("1.00"),
      servedAt: opts.served ? firedAt : null,
    })
    .returning({ id: workingOrderLines.id });
  await db.insert(ticketItems).values({
    workingOrderLineId: line!.id,
    stationId: seed.stationId,
    queuedAt: opts.queuedAt ?? new Date(firedAtMs - opts.ageMinutes * 60_000).toISOString(),
    firedAt: (opts.requestedAgeMinutes !== undefined ? opts.released : !opts.held) ? firedAt : null,
    ...(opts.requestedAgeMinutes !== undefined && {
      passControlled: true,
      requestedAt: new Date(firedAtMs - opts.requestedAgeMinutes * 60_000).toISOString(),
    }),
  });
}

/** What {@link seedFiredOrder} needs to seed one KITCHEN order with a single fired line. */
export interface FiredOrderSeed {
  deviceId: DeviceId;
  nodeId: NodeId;
  stationId: string;
}

/**
 * Creates a bare OPEN working order with no lines, so a test can fire lines in an order that differs
 * from their `line_no`.
 */
export async function seedOpenOrder(
  db: Database,
  seed: { deviceId: DeviceId; nodeId: NodeId },
  orderNumber: number,
  dining: Dining = "eat_in",
): Promise<{ orderId: string }> {
  const [order] = await db
    .insert(workingOrders)
    .values({
      source: "device",
      deviceId: seed.deviceId,
      nodeId: seed.nodeId,
      orderNumber,
      status: "open",
      dining,
    })
    .returning({ id: workingOrders.id });
  return { orderId: order!.id };
}

export async function settleOrder(db: Database, orderId: string, at: string): Promise<void> {
  await db
    .update(workingOrders)
    .set({ status: "settled", settledAt: at })
    .where(eq(workingOrders.id, orderId));
}

export async function seedFiredOrder(
  db: Database,
  seed: FiredOrderSeed,
  opts: {
    orderNumber: number;
    /** Backdates `ticket_items.queued_at` by this many minutes — the age the classifier sees. */
    ageMinutes: number;
    /** Marks the LINE served (drops it off the age clock). Defaults to unserved. */
    served?: boolean;
    /** Marks the ORDER collected (drops the whole order off the clock). Defaults to not collected. */
    collected?: boolean;
    status?: "open" | "placed" | "settled" | "abandoned";
    /** Seeds a dining table the order is delivered to, for the `tableLabel` projection. */
    tableLabel?: string;
  },
): Promise<{ orderId: string }> {
  // Created `open` and fired before any terminal status: the
  // `working_order_lines_require_open_parent_*` triggers refuse a line on a non-open parent.
  const { orderId } = await seedOpenOrder(db, seed, opts.orderNumber);
  if (opts.tableLabel !== undefined) {
    const zone = await seedZone(db, { name: randomUUID() });
    const [table] = await db
      .insert(diningTables)
      .values({ label: opts.tableLabel, zoneId: zone!.id })
      .returning({ id: diningTables.id });
    await db
      .update(workingOrders)
      .set({ deliveryTableId: table!.id })
      .where(eq(workingOrders.id, orderId));
  }
  await seedFiredLine(
    db,
    { nodeId: seed.nodeId, stationId: seed.stationId },
    { orderId, lineNo: 1, ageMinutes: opts.ageMinutes, served: opts.served },
  );
  const status = opts.status ?? "open";
  if (status !== "open" || opts.collected) {
    const terminalAt = new Date().toISOString();
    await db
      .update(workingOrders)
      .set({
        status,
        // working_orders_settled_at_ck: settled_at is set exactly when status is 'settled'.
        settledAt: status === "settled" ? terminalAt : null,
        collectedAt: opts.collected ? terminalAt : null,
      })
      .where(eq(workingOrders.id, orderId));
  }
  return { orderId };
}

/**
 * Puts the order on a new party seated at a new table per entry, each joined at its own `joinedAt`,
 * and left at `leftAt` where one is given; a table gets a random id unless the entry names one.
 * Returns the party's id.
 */
export async function seedPartyAt(
  db: Database,
  seed: { orderId: string },
  tables: { id?: string; label: string; joinedAt: string; leftAt?: string }[],
): Promise<string> {
  const [party] = await db
    .insert(parties)
    .values({ openedBy: await seedPerson(db, { displayName: randomUUID() }) })
    .returning({ id: parties.id });
  for (const table of tables) {
    const zone = await seedZone(db, { name: randomUUID() });
    const [row] = await db
      .insert(diningTables)
      .values({ id: table.id, label: table.label, zoneId: zone!.id })
      .returning({ id: diningTables.id });
    await db.insert(partyTables).values({
      partyId: party!.id,
      tableId: row!.id,
      joinedAt: table.joinedAt,
      leftAt: table.leftAt ?? null,
    });
  }
  await db
    .update(workingOrders)
    .set({ partyId: party!.id })
    .where(eq(workingOrders.id, seed.orderId));
  return party!.id;
}

/** Re-exported so `overdue-orders.test.ts` needs no second import path into
 * `@waitron/db/testing/seed.js`. */
export { seedKitchenStation };
