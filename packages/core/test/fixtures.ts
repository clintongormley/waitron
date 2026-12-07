import { readSettings, VENUE_SETTINGS, withTransaction } from "@waitron/db";
import {
  decimal,
  deviceOrigin,
  negateDecimal,
  saleId as brandSaleId,
  seriesId as brandSeriesId,
  stringToCents,
} from "@waitron/shared";
import type { DeviceId, NodeId, SaleId, SeriesId } from "@waitron/shared";
import type { FiscalBackend, TrustedClock } from "@waitron/fiscal";
import { invoiceSeries, sales, taxpayer } from "@waitron/db";
import type { Database } from "@waitron/db";
import { correctionReasonFor, seedDevice, seedNode, seedVenue } from "@waitron/db/testing/seed.js";
import { previewCorrectionAmounts } from "../src/correction-history.js";
import { recordCorrection } from "../src/record-correction.js";
import type { RecordSaleInput, RecordSaleLine } from "../src/record-sale.js";

export interface SeededTaxpayer {
  deviceId: DeviceId;
  nodeId: NodeId;
  seriesId: SeriesId;
}

let nifSequence = 0;

function freshNif(): string {
  nifSequence += 1;
  return `${String(10_000_000 + nifSequence).padStart(8, "0")}K`;
}

/**
 * Makes sure the one taxpayer row is there, then seeds the venue (first call only), a till device,
 * a node and that node's invoice series "A".
 * Each call mints its own node, so a second call gives a series owned by a different node.
 */
export async function seedTaxpayer(db: Database): Promise<SeededTaxpayer> {
  await db
    .insert(taxpayer)
    .values({ id: 1, country: "ES", taxId: freshNif(), legalName: "Waitron SL" })
    .onConflictDoNothing({ target: taxpayer.id });

  const existing = await readSettings(db, VENUE_SETTINGS);
  if (existing.revision === 0) {
    await seedVenue(db, {
      name: "Sala principal",
      invoiceLocales: ["es-ES", "ca-ES"],
    });
  }

  const { deviceId } = await seedDevice(db);
  const nodeId = await seedNode(db);

  const [series] = await db
    .insert(invoiceSeries)
    .values({ nodeId, code: "A" })
    .returning({ id: invoiceSeries.id });
  const seriesId = brandSeriesId(series!.id);

  return { deviceId, nodeId, seriesId };
}

/**
 * Adds a `corrective` series to an existing node, as `recordCorrection` requires.
 */
export function seedCorrectiveSeries(db: Database, nodeId: NodeId, code = "R"): Promise<SeriesId> {
  return seedSeries(db, nodeId, code, "corrective");
}

export async function seedSeries(
  db: Database,
  nodeId: NodeId,
  code: string,
  purpose: "standard" | "full" | "corrective" | "full_corrective",
): Promise<SeriesId> {
  const [row] = await db
    .insert(invoiceSeries)
    .values({ nodeId, code, purpose })
    .returning({ id: invoiceSeries.id });
  return brandSeriesId(row!.id);
}

/**
 * Inserts one `sales` row directly, for a test that needs an original sale with no fiscal record
 * or one planted under another node or series. Pass `correctsSaleId` to seed a corrective invoice.
 * `total` is a decimal ("65.00"), converted to whole cents as `recordSale` does.
 */
export async function seedBareSale(
  db: Database,
  seed: { deviceId: DeviceId; nodeId: NodeId; seriesId: SeriesId },
  overrides: {
    total?: string;
    invoiceNumber?: number;
    correctsSaleId?: SaleId;
    replacesOriginal?: boolean;
    creditsSaleId?: SaleId;
    /** A customer's tax id, making it a full invoice; the legal name and country are fixed. */
    counterpartyTaxId?: string;
    vatBreakdown?: { rate: string; base: string; tax: string }[];
    restatesSaleId?: SaleId;
    restatedTotal?: string;
    restatedVatBreakdown?: { rate: string; base: string; tax: string }[];
  } = {},
): Promise<SaleId> {
  const [row] = await db
    .insert(sales)
    .values({
      source: "device",
      deviceId: seed.deviceId,
      nodeId: seed.nodeId,
      seriesId: seed.seriesId,
      invoiceNumber: overrides.invoiceNumber ?? 1,
      issuedAt: new Date("2026-03-01T12:00:00Z").toISOString(),
      issuedOffsetMinutes: 0,
      total: stringToCents(overrides.total ?? "65.00"),
      // Empty by default: the tests that plant a bare original exercise the correction's own
      // breakdown.
      vatBreakdown: overrides.vatBreakdown ?? [],
      locale: "es-ES",
      invoiceLocales: ["es-ES"],
      fiscalBackend: "fake",
      fiscalState: "recorded",
      correctsSaleId: overrides.correctsSaleId,
      replacesOriginal: overrides.replacesOriginal,
      correctionReason: correctionReasonFor(overrides),
      creditsSaleId: overrides.creditsSaleId,
      restatesSaleId: overrides.restatesSaleId,
      ...(overrides.restatedTotal !== undefined && {
        restatedTotal: stringToCents(overrides.restatedTotal),
      }),
      restatedVatBreakdown: overrides.restatedVatBreakdown,
      ...(overrides.counterpartyTaxId !== undefined && {
        counterpartyTaxId: overrides.counterpartyTaxId,
        counterpartyLegalName: "Acme SL",
        counterpartyCountryCode: "ES",
      }),
    })
    .returning({ id: sales.id });
  return brandSaleId(row!.id);
}

/**
 * Stores a correction by differences of 0.01 at `rate` against `correctsSaleId`, numbered 900 in
 * `seed.seriesId`, so recordCorrection files the next correction of it by differences too. It
 * files no record, names no line and takes no number from a series counter, so the next
 * correction files the record, and the fingerprint, it would file as the first.
 */
export function seedCorrectionByDifferences(
  db: Database,
  seed: { deviceId: DeviceId; nodeId: NodeId; seriesId: SeriesId },
  correctsSaleId: SaleId,
  rate = "21.00",
): Promise<SaleId> {
  return seedBareSale(db, seed, {
    total: "-0.01",
    invoiceNumber: 900,
    correctsSaleId,
    vatBreakdown: [{ rate, base: "-0.01", tax: "0.00" }],
  });
}

/** A confident clock that always reads `iso`, at `offsetMinutes` from UTC. */
export function clockAt(iso: string, offsetMinutes: number): TrustedClock {
  return {
    now: () => ({
      instant: new Date(iso),
      offsetMinutes,
      confident: true,
      confidence: "anchored",
      anchorAgeSeconds: 0,
    }),
    anchor: () => {
      throw new Error("not used");
    },
    currentAnchor: () => null,
  };
}

/** A receipt of 1 beer 3.00 and 2 chips 6.00, both at 10%: 8.18 + 0.82. */
export function beerAndChips(): RecordSaleLine[] {
  return [
    {
      lineNo: 1,
      name: "Beer",
      descriptions: { "es-ES": "Beer" },
      quantity: "1",
      unitPrice: "2.73",
      vatRate: "10.00",
      lineTotal: "2.73",
      lineGross: "3.00",
    },
    {
      lineNo: 2,
      name: "Chips",
      descriptions: { "es-ES": "Chips" },
      quantity: "2",
      unitPrice: "2.73",
      vatRate: "10.00",
      lineTotal: "5.45",
      lineGross: "6.00",
      listGross: "6.00",
      listUnitPriceGross: "3.00",
      category: "Sides",
      productId: "product-chips",
    },
  ];
}

/** Where {@link cashSale} sells and {@link giveBack} gives back. */
export interface SaleSeat {
  db: Database;
  backend: FiscalBackend;
  deviceId: DeviceId;
  nodeId: NodeId;
  seriesId: SeriesId;
  correctiveSeriesId: SeriesId;
  /** A supervisor's session, which a correction is authorised by. */
  sessionId: string;
  saleClock: TrustedClock;
  refundClock: TrustedClock;
}

/** A sale of `lines` for `total` on the seat's series, paid in cash at its sale clock. */
export function cashSale(seat: SaleSeat, lines: RecordSaleLine[], total: string): RecordSaleInput {
  return {
    operationDescription: "Sale on premises",
    origin: deviceOrigin(seat.deviceId),
    nodeId: seat.nodeId,
    seriesId: seat.seriesId,
    locale: "es-ES",
    invoiceLocales: ["es-ES"],
    total,
    lines,
    settlement: {
      kind: "immediate",
      tenders: [
        {
          method: "cash",
          amount: total,
          tipAmount: "0",
          settledAt: seat.saleClock.now().instant,
        },
      ],
    },
    clock: seat.saleClock,
  };
}

/** Gives `gross` back from `saleId` as `fileCorrectionIn` files it: the preview, then its lines and
 * split, at the seat's refund clock. */
export async function giveBack(seat: SaleSeat, saleId: SaleId, gross: string, lineIds?: string[]) {
  return withTransaction(seat.db, async (tx) => {
    const preview = await previewCorrectionAmounts(tx, seat.backend, saleId, seat.nodeId, {
      gross: decimal(gross),
      ...(lineIds === undefined ? {} : { lineIds }),
    });
    const { saleId: correctionId } = await recordCorrection(tx, seat.backend, {
      operationDescription: "Sale on premises",
      origin: deviceOrigin(seat.deviceId),
      nodeId: seat.nodeId,
      seriesId: seat.correctiveSeriesId,
      correctsSaleId: saleId,
      total: negateDecimal(preview.gross),
      lines: preview.lines,
      partialVatBreakdown: preview.vatBreakdown.map(({ rate, base, tax }) => ({
        rate,
        base: negateDecimal(base),
        tax: negateDecimal(tax),
      })),
      authz: { sessionId: seat.sessionId },
      clock: seat.refundClock,
    });
    return { preview, correctionId };
  });
}

// A divided set menu's own row files 0.00 and carries minus its price as its part; its dishes
// are top-level rows, as the till files them, each carrying its share of that price.
export function dividedSetMenu(): RecordSaleLine[] {
  return [
    {
      lineNo: 1,
      name: "Takeaway menu",
      descriptions: { "es-ES": "Takeaway menu" },
      quantity: "1",
      unitPrice: "0.00",
      vatRate: "21.00",
      lineTotal: "0.00",
      lineGross: "0.00",
      setMenuRole: "set_menu",
      setMenuPart: decimal("-14.00"),
    },
    {
      lineNo: 2,
      name: "Soup",
      descriptions: { "es-ES": "Soup" },
      quantity: "1",
      unitPrice: "3.25",
      vatRate: "10.00",
      lineTotal: "3.25",
      lineGross: "3.58",
      setMenuRole: "dish",
      setMenuPart: decimal("3.58"),
    },
    {
      lineNo: 3,
      name: "Burger",
      descriptions: { "es-ES": "Burger" },
      quantity: "1",
      unitPrice: "8.61",
      vatRate: "21.00",
      lineTotal: "8.61",
      lineGross: "10.42",
      setMenuRole: "dish",
      setMenuPart: decimal("10.42"),
    },
  ];
}

export const dividedSetMenuSplit = {
  vatBreakdown: [
    { rate: decimal("10.00"), base: decimal("3.25"), tax: decimal("0.33") },
    { rate: decimal("21.00"), base: decimal("8.61"), tax: decimal("1.81") },
  ],
};

/** {@link dividedSetMenu} and the beer of {@link beerAndChips} (3.00 at 10%, line 4): 17.00. */
export function dividedSetMenuAndBeer(): Pick<RecordSaleInput, "lines" | "total" | "vatBreakdown"> {
  return {
    total: "17.00",
    lines: [...dividedSetMenu(), { ...beerAndChips()[0]!, lineNo: 4 }],
    vatBreakdown: [
      { rate: decimal("10.00"), base: decimal("5.98"), tax: decimal("0.60") },
      { rate: decimal("21.00"), base: decimal("8.61"), tax: decimal("1.81") },
    ],
  };
}

/** Gives back the soup and the burger of {@link dividedSetMenuAndBeer}'s sale whole: 14.00.
 * `lineIds` are the sale's line ids in line order. */
export function giveBackSetMenuDishes(seat: SaleSeat, saleId: SaleId, lineIds: string[]) {
  return giveBack(seat, saleId, "14.00", [lineIds[1]!, lineIds[2]!]);
}
