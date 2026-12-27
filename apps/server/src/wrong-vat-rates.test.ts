import { randomUUID } from "node:crypto";
import { describe, expect, it, vi } from "vitest";
import { eq, sql } from "drizzle-orm";
import {
  kitchenCourses,
  productTakeawayVatRates,
  products,
  readLiveSeriesIdTx,
  readVenueClock,
  saleLines,
  sales,
  takeawayVatCorrections,
  withTransaction,
  workingOrders,
  type Transaction,
} from "@waitron/db";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { previewCorrectionAmounts, recordCorrection, recordVoid } from "@waitron/core";
import { loginWithPin } from "@waitron/identity";
import {
  addSetMenuDishes,
  createOptionList,
  menuItems,
  createProduct,
  setProductVariants,
  setTakeawayVatRate,
  writeProductModifiers,
} from "@waitron/menu";
import { manifestSets, migrationOptionsFor } from "@waitron/migrations";
import { departments, setDepartmentSalePolicyField } from "@waitron/venue-service";
import { closeOfDayConfig, issueBillAtClose } from "./close-of-day.js";
import {
  inTx,
  provisionBillVenue,
  seatedWith,
  send,
  tabWith,
  type BillVenue,
} from "./testing/bill-venue.js";
import { giveBackCash } from "./testing/invoice-correction.js";
import { cashContribution, inTx as partyInTx } from "./testing/party-venue.js";
import {
  addSpecLunch,
  discountSpecLine,
  groupLunchBillByHand,
  groupSpecBillByHand,
  lunchBill,
  setupSetMenuSpecVenue,
  specRows,
  specSaleLines,
  type SpecLunch,
  type SpecVenue,
} from "./testing/set-menu-spec-fixture.js";
import { addTabRound } from "./testing/order-writer-fixture.js";
import { reissue } from "./testing/reissued-receipt.js";
import { testTradingAdmission } from "./testing/trading-admission.js";
import { capturedPending, clockAtIso } from "./testing/later-sale-date-fixture.js";
import { openTillSession } from "./testing/session-device.js";
import { settlePendingBillPayments } from "./bill-payments-loop.js";
import { offerProducts, type ZoneOffers } from "./testing/zone-offers.js";
import { publishWorkingMenu } from "./testing/publish-menu.js";
import { parkOrder } from "./working-order-open.js";
import { storedOrderTotal } from "./stored-order-lines.js";
import { readWrongVatRates } from "./wrong-vat-rates.js";
import { computeVatCorrections } from "@waitron/reporting";
import { renderWrongVatRatesWorkbook } from "./corrections-report.js";
import { worksheetText, worksheetRows } from "./testing/xlsx-rows.js";
import { serveSent } from "./testing/serve-line.js";
import {
  decimal,
  negateDecimal,
  saleId as brandSaleId,
  type Decimal,
  seriesId as brandSeriesId,
} from "@waitron/shared";
import "./errors.js";

const suite = useVenueDb({
  migrations: migrationOptionsFor(manifestSets(), null),
  timeoutMs: 60_000,
});

interface Shop {
  venue: BillVenue;
  counter: ZoneOffers;
  wine: string;
  bun: string;
  cheese: string;
  sauce: { listId: string; labelIds: string[] };
}

async function shop(): Promise<Shop> {
  const venue = await provisionBillVenue(suite.db);
  const made = await inTx(venue, async (tx: Transaction) => {
    for (const { id } of await tx.select({ id: departments.id }).from(departments)) {
      await setDepartmentSalePolicyField(tx, id, "dining", "till_choice");
    }
    const product = async (
      name: string,
      pricingUnit: "each" | "weight",
      price: string,
      rate: string,
    ) =>
      (
        await createProduct(tx, {
          categoryId: null,
          name,
          pricingUnit,
          unitPrice: price,
          takeawayVatRate: rate,
        })
      ).id;
    const wine = await product("Bottle of house red", "each", "8.00", "10.00");
    const bun = await product("Bun", "each", "1.00", "10.00");
    const cheese = await product("Manchego", "weight", "20.00", "4.00");
    const list = await createOptionList(
      tx,
      {
        name: "Sauce",
        customerName: null,
        kitchenName: null,
        defaultLabelId: null,
        active: true,
        labels: ["Ketchup", "Mustard"].map((name) => ({
          name,
          customerName: null,
          kitchenName: null,
          available: true,
        })),
      },
      "es-ES",
    );
    await writeProductModifiers(tx, bun, [{ kind: "options", id: list.id }]);
    const counter = await offerProducts(tx);
    return {
      wine,
      bun,
      cheese,
      counter,
      sauce: { listId: list.id, labelIds: list.labels.map((label) => label.id) },
    };
  });
  return { venue, ...made };
}

interface Line {
  productId: string;
  quantity: string;
  sauce?: string;
  variantId?: string;
}

/** A walk-up sale paid in cash on a clock reading `iso`. */
async function sell(
  { venue, counter, sauce }: Shop,
  iso: string,
  dining: "takeaway" | "eat_in",
  lines: Line[],
): Promise<void> {
  const sold = await send(
    venue.appAt(clockAtIso(iso)),
    venue.cookie,
    "POST",
    `/api/working-orders/${randomUUID()}/payments`,
    {
      submissionId: randomUUID(),
      kind: "share",
      shareOf: 1,
      method: "cash",
      tendered: "200.00",
      dining,
      basket: {
        zoneId: counter.zoneId,
        lines: lines.map((line) => ({
          menuItemId: counter.offerFor(line.productId),
          ...(line.variantId === undefined ? {} : { variantId: line.variantId }),
          quantity: line.quantity,
          ...(line.sauce === undefined
            ? {}
            : { options: [{ listId: sauce.listId, labelId: line.sauce }] }),
        })),
      },
    },
  );
  expect(sold.status, JSON.stringify(sold.json)).toBe(200);
}

/** The sale issued at `iso` and its rows of `productId`, first row first. */
async function soldAt({ venue }: Shop, iso: string, productId: string) {
  const [sale] = await venue.db.select({ id: sales.id }).from(sales).where(eq(sales.issuedAt, iso));
  const rows = await venue.db
    .select({ id: saleLines.id })
    .from(saleLines)
    .where(sql`${saleLines.saleId} = ${sale!.id} and ${saleLines.productId} = ${productId}`)
    .orderBy(saleLines.lineNo);
  return { saleId: sale!.id, lineIds: rows.map((row) => row.id) };
}

async function adminSession({ venue }: Shop): Promise<string> {
  const session = await inTx(venue, (tx) =>
    loginWithPin(tx, { deviceId: venue.deviceId, personId: venue.adminId, pin: "1234" }),
  );
  return session.id;
}

/** Gives `gross` back in cash off `lineIds` of `saleId` on a clock reading `iso`: the corrective's id. */
async function giveBack(
  s: Shop,
  iso: string,
  saleId: string,
  gross: string,
  lineIds: string[],
): Promise<string> {
  const { correction } = await giveBackCash(
    {
      ...s.venue,
      clock: clockAtIso(iso),
      operator: { personId: s.venue.adminId, sessionId: await adminSession(s) },
    },
    brandSaleId(saleId),
    gross,
    lineIds,
  );
  return correction.correctiveSaleId!;
}

/**
 * Files a corrective of `gross` off `lineIds` of `saleId` on a clock reading `iso` through core's
 * `recordCorrection`, with no money moved: a full invoice made from a receipt is never settled
 * itself, so the Give back press refuses it. `withoutGross` files the lines with no gross and no
 * VAT split, as the corrective-invoice remedy's request may (`record-remedy-corrective-http.ts`);
 * `rated` then files them at its own rate and total.
 */
async function fileCorrective(
  s: Shop,
  iso: string,
  saleId: string,
  gross: string,
  lineIds: string[],
  {
    withoutGross = false,
    rated,
  }: { withoutGross?: boolean; rated?: { vatRate: Decimal; lineTotal: Decimal } } = {},
): Promise<string> {
  const sessionId = await adminSession(s);
  return inTx(s.venue, async (tx) => {
    const { backend, cfg } = s.venue;
    const preview = await previewCorrectionAmounts(
      tx,
      backend,
      brandSaleId(saleId),
      cfg.nodeId,
      {
        gross: decimal(gross),
        lineIds,
      },
      { fullInvoice: "as_admitted" },
    );
    const full = preview.fullInvoice === true;
    const { saleId: corrective } = await recordCorrection(tx, backend, {
      operationDescription: "Restaurante",
      origin: cfg.origin,
      nodeId: cfg.nodeId,
      seriesId: brandSeriesId(
        await readLiveSeriesIdTx(tx, cfg.nodeId, full ? "full_corrective" : "corrective"),
      ),
      correctsSaleId: brandSaleId(saleId),
      total: negateDecimal(preview.gross),
      ...(withoutGross
        ? { lines: preview.lines.map((line) => ({ ...line, ...rated, lineGross: null })) }
        : {
            lines: preview.lines,
            partialVatBreakdown: preview.vatBreakdown.map(({ rate, base, tax }) => ({
              rate,
              base: negateDecimal(base),
              tax: negateDecimal(tax),
            })),
          }),
      authz: { sessionId },
      clock: clockAtIso(iso),
      ...(full && { fullInvoice: true as const }),
    });
    return corrective;
  });
}

/** Voids `saleId` now, on the real clock. */
async function voidSale(s: Shop, saleId: string): Promise<void> {
  const sessionId = await adminSession(s);
  await inTx(s.venue, (tx) =>
    recordVoid(
      tx,
      s.venue.backend,
      brandSaleId(saleId),
      "rung in error",
      { sessionId },
      s.venue.cfg.nodeId,
    ),
  );
}

/** The `recording_seq` of a recording saved now, as `recordTakeawayVatCorrection` numbers one. */
function nextSeq(tx: Transaction): number {
  return tx.get<{ seq: number }>(
    sql`select coalesce(max(recording_seq), 0) + 1 as seq from takeaway_vat_corrections`,
  )!.seq;
}

/** A correction of `productId` to `rate` (basis points), recorded by the venue's admin. */
async function correct(
  { venue }: Shop,
  productId: string,
  rate: number,
  dated: { startsOn: string; recordedOn: string; recordedAt: string; id?: string },
): Promise<string> {
  const recordingId = randomUUID();
  await inTx(venue, (tx) =>
    tx.insert(takeawayVatCorrections).values({
      recordingId,
      recordingSeq: nextSeq(tx),
      productId,
      rate,
      recordedBy: venue.adminId,
      ...dated,
    }),
  );
  return recordingId;
}

const RECORDED = {
  startsOn: "2026-09-15",
  recordedOn: "2026-11-29",
  recordedAt: "2026-11-29T10:00:00.000Z",
};

const read = (venue: BillVenue, recordingId: string) =>
  inTx(venue, (tx) => readWrongVatRates(tx, { recordingId }));

describe("readWrongVatRates, one recording", () => {
  it("lists a €16.00 line at 10% that should have been 21%: 1.45 charged, 2.78 right, 1.33 short", async () => {
    const s = await shop();
    await sell(s, "2026-09-20T12:00:00.000Z", "takeaway", [{ productId: s.wine, quantity: "2" }]);
    const recordingId = await correct(s, s.wine, 2100, RECORDED);

    const [block, ...others] = await read(s.venue, recordingId);

    expect(others).toEqual([]);
    expect(block).toMatchObject({
      recordingId,
      productId: s.wine,
      product: "Bottle of house red",
      variant: null,
      recordedBy: "Administrator",
      rightRate: "21.00",
      startsOn: "2026-09-15",
      recordedOn: "2026-11-29",
      recordedAt: "2026-11-29T10:00:00.000Z",
      ratesCharged: ["10.00"],
      direction: "short",
      totals: {
        priceCharged: "16.00",
        vatCharged: "1.45",
        vatAtRightRate: "2.78",
        difference: "1.33",
      },
    });
    expect(block!.periods).toEqual([
      {
        period: "2026-3T",
        lines: [
          {
            period: "2026-3T",
            mealDay: "2026-09-20",
            invoice: { seriesCode: "A", number: expect.any(Number) },
            corrects: null,
            quantity: "2.000",
            priceCharged: "16.00",
            rateCharged: "10.00",
            vatCharged: "1.45",
            vatAtRightRate: "2.78",
            difference: "1.33",
          },
        ],
        totals: {
          priceCharged: "16.00",
          vatCharged: "1.45",
          vatAtRightRate: "2.78",
          difference: "1.33",
        },
      },
    ]);
  });

  it("lists three €1.00 lines on three invoices: 0.09 charged and 0.17 right each, 0.24 short", async () => {
    const s = await shop();
    for (const iso of [
      "2026-10-01T12:00:00.000Z",
      "2026-10-02T12:00:00.000Z",
      "2026-10-03T12:00:00.000Z",
    ]) {
      await sell(s, iso, "takeaway", [
        { productId: s.bun, quantity: "1", sauce: s.sauce.labelIds[0]! },
      ]);
    }
    const recordingId = await correct(s, s.bun, 2100, RECORDED);

    const [block] = await read(s.venue, recordingId);

    expect(
      block!.periods[0]!.lines.map((line) => [
        line.mealDay,
        line.vatCharged,
        line.vatAtRightRate,
        line.difference,
      ]),
    ).toEqual([
      ["2026-10-01", "0.09", "0.17", "0.08"],
      ["2026-10-02", "0.09", "0.17", "0.08"],
      ["2026-10-03", "0.09", "0.17", "0.08"],
    ]);
    expect(new Set(block!.periods[0]!.lines.map((line) => line.invoice.number)).size).toBe(3);
    expect(block!.totals).toEqual({
      priceCharged: "3.00",
      vatCharged: "0.27",
      vatAtRightRate: "0.51",
      difference: "0.24",
    });
  });

  it("works out the right rate's VAT per row: two €1.00 rows on one invoice give 0.34, not 0.35", async () => {
    const s = await shop();
    await sell(s, "2026-10-01T12:00:00.000Z", "takeaway", [
      { productId: s.bun, quantity: "1", sauce: s.sauce.labelIds[0]! },
      { productId: s.bun, quantity: "1", sauce: s.sauce.labelIds[1]! },
    ]);
    const recordingId = await correct(s, s.bun, 2100, RECORDED);

    const [block] = await read(s.venue, recordingId);

    const lines = block!.periods[0]!.lines;
    expect(lines.map((line) => [line.priceCharged, line.vatAtRightRate])).toEqual([
      ["1.00", "0.17"],
      ["1.00", "0.17"],
    ]);
    expect(lines[0]!.invoice).toEqual(lines[1]!.invoice);
    expect(block!.totals.vatAtRightRate).toBe("0.34");
  });

  it("lists 0.350 kg of cheese, €7.00 at 4% that should have been 10%: 0.27 → 0.64, 0.37 short", async () => {
    const s = await shop();
    await sell(s, "2026-10-01T12:00:00.000Z", "takeaway", [
      { productId: s.cheese, quantity: "0.350" },
    ]);
    const recordingId = await correct(s, s.cheese, 1000, RECORDED);

    const [block] = await read(s.venue, recordingId);

    expect(block!.periods[0]!.lines).toMatchObject([
      {
        quantity: "0.350",
        priceCharged: "7.00",
        rateCharged: "4.00",
        vatCharged: "0.27",
        vatAtRightRate: "0.64",
        difference: "0.37",
      },
    ]);
    expect(block!.direction).toBe("short");
  });

  it("calls €16.00 at 21% that should have been 10% 1.33 overpaid", async () => {
    const s = await shop();
    const wine = await inTx(s.venue, async (tx) => {
      await setTakeawayVatRate(tx, s.wine, "21.00");
      await offerProducts(tx);
      return s.wine;
    });
    await sell(s, "2026-10-01T12:00:00.000Z", "takeaway", [{ productId: wine, quantity: "2" }]);
    const recordingId = await correct(s, wine, 1000, RECORDED);

    const [block] = await read(s.venue, recordingId);

    expect(block!.direction).toBe("overpaid");
    expect(block!.ratesCharged).toEqual(["21.00"]);
    expect(block!.periods[0]!.lines).toMatchObject([
      { vatCharged: "2.78", vatAtRightRate: "1.45", difference: "1.33" },
    ]);
    expect(block!.totals.difference).toBe("1.33");
  });

  it("leaves out a line eaten in, a line before the first wrong day, a line at the right rate, and one issued after the recording", async () => {
    const s = await shop();
    await sell(s, "2026-10-01T12:00:00.000Z", "eat_in", [{ productId: s.wine, quantity: "1" }]);
    await sell(s, "2026-09-10T12:00:00.000Z", "takeaway", [{ productId: s.wine, quantity: "1" }]);
    await sell(s, "2026-10-02T12:00:00.000Z", "takeaway", [{ productId: s.wine, quantity: "3" }]);
    await sell(s, "2026-11-30T12:00:00.000Z", "takeaway", [{ productId: s.wine, quantity: "1" }]);
    const recordingId = await correct(s, s.wine, 2100, RECORDED);
    const atRight = await correct(s, s.wine, 1000, RECORDED);

    const [block] = await read(s.venue, recordingId);
    const [none] = await read(s.venue, atRight);

    expect(block!.periods.flatMap((period) => period.lines.map((line) => line.mealDay))).toEqual([
      "2026-10-02",
    ]);
    expect(none!.periods).toEqual([]);
    expect(none!.totals).toEqual({
      priceCharged: "0.00",
      vatCharged: "0.00",
      vatAtRightRate: "0.00",
      difference: "0.00",
    });
  });

  it("leaves out a line sold at 0.00", async () => {
    const s = await shop();
    const { freeBun, counter } = await inTx(s.venue, async (tx) => {
      const id = (
        await createProduct(tx, {
          categoryId: null,
          name: "Free bun",
          pricingUnit: "each",
          unitPrice: "0.00",
          takeawayVatRate: "10.00",
        })
      ).id;
      return { freeBun: id, counter: await offerProducts(tx) };
    });
    await sell({ ...s, counter }, "2026-10-01T12:00:00.000Z", "takeaway", [
      { productId: freeBun, quantity: "1" },
      { productId: s.wine, quantity: "1" },
    ]);
    const recordingId = await correct(s, freeBun, 2100, RECORDED);

    const [block] = await read(s.venue, recordingId);

    expect(block!.periods).toEqual([]);
  });
  it("takes a row filed without a gross as the receipt does, from its VAT group", async () => {
    const s = await shop();
    const workingOrderId = randomUUID();
    await parkOrder({ db: s.venue.db }, s.venue.cfg, {
      id: workingOrderId,
      lines: [{ menuItemId: s.counter.offerFor(s.wine), quantity: "2" }],
      zoneId: s.counter.zoneId,
      operatorId: s.venue.operatorId,
      dining: "takeaway",
    });
    await inTx(s.venue, async (tx) => {
      const [sale] = await tx
        .insert(sales)
        .values({
          source: "device",
          deviceId: s.venue.deviceId,
          seriesId: s.venue.seriesId,
          nodeId: s.venue.cfg.nodeId,
          invoiceNumber: 9000,
          issuedAt: "2026-10-05T10:00:00.000Z",
          issuedOffsetMinutes: 120,
          total: 1600,
          vatBreakdown: [{ rate: "10.00", base: "14.55", tax: "1.45" }],
          locale: "es-ES",
          invoiceLocales: ["es-ES"],
          fiscalBackend: "verifactu",
          fiscalState: "not_applicable",
          workingOrderId,
        })
        .returning({ id: sales.id });
      await tx.insert(saleLines).values(
        [727, 728].map((lineTotal, i) => ({
          saleId: sale!.id,
          lineNo: i + 1,
          name: "Bottle of house red",
          descriptions: { "es-ES": "Bottle of house red" },
          quantity: 1000,
          unitPrice: lineTotal,
          vatRate: 1000,
          lineTotal,
          lineGross: null,
          productId: s.wine,
        })),
      );
    });
    const recordingId = await correct(s, s.wine, 2100, RECORDED);

    const [block] = await read(s.venue, recordingId);

    expect(
      block!.periods[0]!.lines.map((line) => [
        line.priceCharged,
        line.vatCharged,
        line.vatAtRightRate,
      ]),
    ).toEqual([
      ["8.00", "0.73", "1.39"],
      ["8.00", "0.72", "1.39"],
    ]);
  });
  it("names a variant's row by its product and the variant, as they read now", async () => {
    const s = await shop();
    const large = await inTx(s.venue, async (tx) => {
      const [variant] = await setProductVariants(
        tx,
        s.bun,
        [
          {
            name: "Large",
            customerName: null,
            kitchenName: null,
            image: null,
            unitPrice: "1.50",
            available: true,
          },
        ],
        "es-ES",
      );
      return variant!.id;
    });
    const recordingId = randomUUID();
    await inTx(s.venue, (tx) =>
      tx.insert(takeawayVatCorrections).values(
        [large, s.bun].map((productId, i) => ({
          id: `00000000-0000-0000-0000-00000000000${i + 1}`,
          recordingId,
          recordingSeq: nextSeq(tx),
          productId,
          rate: 2100,
          recordedBy: s.venue.adminId,
          ...RECORDED,
        })),
      ),
    );

    const blocks = await read(s.venue, recordingId);

    expect(blocks.map((block) => [block.productId, block.product, block.variant])).toEqual([
      [s.bun, "Bun", null],
      [large, "Bun", "Large"],
    ]);
  });
  it("lists a receipt later made a full invoice once, leaving out its credit and full invoice", async () => {
    const s = await shop();
    await sell(s, "2026-10-01T12:00:00.000Z", "takeaway", [{ productId: s.wine, quantity: "2" }]);
    const [receipt] = await s.venue.db
      .select({ id: sales.id })
      .from(sales)
      .where(sql`${sales.workingOrderId} is not null`);
    await reissue(s.venue, receipt!.id as Parameters<typeof reissue>[1]);
    const recordingId = await correct(s, s.wine, 2100, {
      startsOn: "2026-09-15",
      recordedOn: "2099-01-01",
      recordedAt: "2099-01-01T10:00:00.000Z",
    });

    const [block] = await read(s.venue, recordingId);

    expect(
      await s.venue.db
        .select({ id: saleLines.id })
        .from(saleLines)
        .where(eq(saleLines.productId, s.wine)),
    ).toHaveLength(3);
    expect(block!.periods.flatMap((period) => period.lines)).toMatchObject([
      { mealDay: "2026-10-01", priceCharged: "16.00", difference: "1.33" },
    ]);
  });
});

describe("readWrongVatRates, the meal day", () => {
  it("dates a bill ticketed days after its meal by the meal's day, and counts it in that quarter", async () => {
    const s = await shop();
    const croquettes = (
      await s.venue.db
        .select({ id: products.id })
        .from(products)
        .where(eq(products.name, "Croquettes"))
    )[0]!.id;
    await inTx(s.venue, async (tx) => {
      await tx
        .delete(productTakeawayVatRates)
        .where(eq(productTakeawayVatRates.productId, croquettes));
      await tx
        .insert(productTakeawayVatRates)
        .values({ productId: croquettes, startsOn: null, rate: 1000 });
    });
    const { tabId } = await seatedWith(s.venue);
    await inTx(s.venue, (tx) =>
      tx.update(workingOrders).set({ dining: "takeaway" }).where(eq(workingOrders.id, tabId)),
    );
    await inTx(s.venue, (tx) =>
      addTabRound(tx, s.venue.cfg, tabId, [
        { menuItemId: s.venue.offerFor("Croquettes"), quantity: "1" },
      ]),
    );
    // Europe/Madrid, UTC+2 in September: opened Tue 29 Sep 22:00, ticketed at Fri 2 Oct's close.
    s.venue.db.run(
      sql`update working_orders set opened_at = '2026-09-29T20:00:00.000Z', trusted_opened_at = '2026-09-29T20:00:00.000Z' where id = ${tabId}`,
    );
    serveSent(s.venue, tabId);
    const outcome = await withTransaction(s.venue.db, async (tx) =>
      issueBillAtClose(
        tx,
        {
          admission: testTradingAdmission(),
          db: s.venue.db,
          backend: s.venue.backend,
          clock: clockAtIso("2026-10-02T10:00:00.000Z"),
        },
        closeOfDayConfig(s.venue.cfg),
        tabId,
        {
          dayStartedAt: new Date("2026-10-02T03:00:00.000Z"),
          venueClock: await readVenueClock(tx),
        },
      ),
    );
    expect(outcome.kind).toBe("issued");
    const [sale] = await s.venue.db
      .select({ supplyDay: sales.supplyDay })
      .from(sales)
      .where(eq(sales.workingOrderId, tabId));
    expect(sale!.supplyDay).toBe("2026-09-30");
    const covering = await correct(s, croquettes, 2100, RECORDED);
    const startingLater = await correct(s, croquettes, 2100, {
      ...RECORDED,
      startsOn: "2026-10-01",
    });

    const [covered] = await read(s.venue, covering);
    const [after] = await read(s.venue, startingLater);

    expect(covered!.periods).toMatchObject([
      { period: "2026-3T", lines: [{ period: "2026-3T", mealDay: "2026-09-30" }] },
    ]);
    expect(after!.periods).toEqual([]);
  });

  it("dates a sale by the venue's local day: 30 Sep 22:30 UTC is 1 Oct in Madrid, the next quarter", async () => {
    const s = await shop();
    await sell(s, "2026-09-30T22:30:00.000Z", "takeaway", [{ productId: s.wine, quantity: "2" }]);
    const recordingId = await correct(s, s.wine, 2100, RECORDED);

    const [block] = await read(s.venue, recordingId);

    expect(block!.periods).toMatchObject([
      { period: "2026-4T", lines: [{ period: "2026-4T", mealDay: "2026-10-01" }] },
    ]);
  });
});

describe("readWrongVatRates, a period", () => {
  it("lists the corrections recorded in the period, each with its own first day and frozen at its own recording", async () => {
    const s = await shop();
    await sell(s, "2026-09-10T12:00:00.000Z", "takeaway", [{ productId: s.wine, quantity: "1" }]);
    await sell(s, "2026-09-20T12:00:00.000Z", "takeaway", [{ productId: s.wine, quantity: "2" }]);
    await sell(s, "2026-10-01T12:00:00.000Z", "takeaway", [
      { productId: s.bun, quantity: "1", sauce: s.sauce.labelIds[0]! },
    ]);
    await sell(s, "2026-11-29T15:00:00.000Z", "takeaway", [{ productId: s.wine, quantity: "1" }]);
    const wine = await correct(s, s.wine, 2100, RECORDED);
    const bun = await correct(s, s.bun, 2100, {
      startsOn: "2026-09-01",
      recordedOn: "2026-11-30",
      recordedAt: "2026-11-30T10:00:00.000Z",
    });
    await correct(s, s.bun, 2100, {
      startsOn: "2026-09-15",
      recordedOn: "2027-01-05",
      recordedAt: "2027-01-05T10:00:00.000Z",
    });

    const blocks = await inTx(s.venue, (tx) =>
      readWrongVatRates(tx, { year: 2026, period: { kind: "quarter", quarter: 4 } }),
    );

    expect(
      blocks.map((block) => [
        block.recordingId,
        block.periods.flatMap((period) => period.lines.map((line) => line.mealDay)),
        block.totals.difference,
      ]),
    ).toEqual([
      [wine, ["2026-09-20"], "1.33"],
      [bun, ["2026-10-01"], "0.08"],
    ]);
  });

  it("labels each line by the month of its meal day on a monthly sheet", async () => {
    const s = await shop();
    await sell(s, "2026-09-20T12:00:00.000Z", "takeaway", [{ productId: s.wine, quantity: "2" }]);
    await correct(s, s.wine, 2100, RECORDED);

    const [block] = await inTx(s.venue, (tx) =>
      readWrongVatRates(tx, { year: 2026, period: { kind: "month", month: 11 } }),
    );

    expect(block!.periods.map((period) => period.period)).toEqual(["2026-09"]);
  });
});

describe("readWrongVatRates, correctives and voids", () => {
  it("lists a refund of a listed line as its own signed row in issue order, dated by the sale's meal day", async () => {
    const s = await shop();
    const iso = "2026-11-07T12:00:00.000Z";
    await sell(s, iso, "takeaway", [{ productId: s.wine, quantity: "2" }]);
    await sell(s, "2026-11-08T12:00:00.000Z", "takeaway", [{ productId: s.wine, quantity: "1" }]);
    const sold = await soldAt(s, iso, s.wine);
    const later = await soldAt(s, "2026-11-08T12:00:00.000Z", s.wine);
    const refund = await giveBack(s, "2026-11-10T12:00:00.000Z", sold.saleId, "8.00", sold.lineIds);
    const recordingId = await correct(s, s.wine, 2100, RECORDED);

    const [block] = await read(s.venue, recordingId);

    const [original] = await s.venue.db
      .select({ number: sales.invoiceNumber })
      .from(sales)
      .where(eq(sales.id, sold.saleId));
    const [corrective] = await s.venue.db
      .select({ number: sales.invoiceNumber })
      .from(sales)
      .where(eq(sales.id, refund));
    const [next] = await s.venue.db
      .select({ number: sales.invoiceNumber })
      .from(sales)
      .where(eq(sales.id, later.saleId));
    expect(block!.periods).toHaveLength(1);
    expect(block!.periods[0]!.lines).toEqual([
      {
        period: "2026-4T",
        mealDay: "2026-11-07",
        invoice: { seriesCode: "A", number: original!.number },
        corrects: null,
        quantity: "2.000",
        priceCharged: "16.00",
        rateCharged: "10.00",
        vatCharged: "1.45",
        vatAtRightRate: "2.78",
        difference: "1.33",
      },
      {
        period: "2026-4T",
        mealDay: "2026-11-08",
        invoice: { seriesCode: "A", number: next!.number },
        corrects: null,
        quantity: "1.000",
        priceCharged: "8.00",
        rateCharged: "10.00",
        vatCharged: "0.73",
        vatAtRightRate: "1.39",
        difference: "0.66",
      },
      {
        period: "2026-4T",
        mealDay: "2026-11-07",
        invoice: { seriesCode: expect.any(String), number: corrective!.number },
        corrects: { seriesCode: "A", number: original!.number },
        quantity: "-2.000",
        priceCharged: "-8.00",
        rateCharged: "10.00",
        vatCharged: "-0.73",
        vatAtRightRate: "-1.39",
        difference: "-0.66",
      },
    ]);
    expect(block!.totals).toEqual({
      priceCharged: "16.00",
      vatCharged: "1.45",
      vatAtRightRate: "2.78",
      difference: "1.33",
    });
  });

  it("lists a corrective filed without a gross at the gross its VAT group gives it", async () => {
    const s = await shop();
    const iso = "2026-11-07T12:00:00.000Z";
    await sell(s, iso, "takeaway", [{ productId: s.wine, quantity: "2" }]);
    const sold = await soldAt(s, iso, s.wine);
    await fileCorrective(s, "2026-11-10T12:00:00.000Z", sold.saleId, "8.00", sold.lineIds, {
      withoutGross: true,
    });
    const [filed] = await s.venue.db
      .select({ lineGross: saleLines.lineGross })
      .from(saleLines)
      .where(sql`${saleLines.correctsLineId} = ${sold.lineIds[0]!}`);
    expect(filed!.lineGross).toBeNull();
    const recordingId = await correct(s, s.wine, 2100, RECORDED);

    const [block] = await read(s.venue, recordingId);

    expect(
      block!.periods
        .flatMap((period) => period.lines)
        .map((line) => [line.priceCharged, line.vatCharged, line.vatAtRightRate, line.difference]),
    ).toEqual([
      ["16.00", "1.45", "2.78", "1.33"],
      ["-8.00", "-0.73", "-1.39", "-0.66"],
    ]);
  });

  it("leaves out a corrective row filed at the right rate, keeping the refund of the same line at the rate charged", async () => {
    const s = await shop();
    const iso = "2026-11-07T12:00:00.000Z";
    await sell(s, iso, "takeaway", [{ productId: s.wine, quantity: "2" }]);
    const sold = await soldAt(s, iso, s.wine);
    await giveBack(s, "2026-11-09T12:00:00.000Z", sold.saleId, "4.00", sold.lineIds);
    await fileCorrective(s, "2026-11-10T12:00:00.000Z", sold.saleId, "8.00", sold.lineIds, {
      withoutGross: true,
      rated: { vatRate: decimal("21.00"), lineTotal: decimal("-6.61") },
    });
    const recordingId = await correct(s, s.wine, 2100, RECORDED);

    const [block] = await read(s.venue, recordingId);

    expect(
      block!.periods
        .flatMap((period) => period.lines)
        .map((line) => [line.priceCharged, line.rateCharged, line.corrects !== null]),
    ).toEqual([
      ["16.00", "10.00", false],
      ["-4.00", "10.00", true],
    ]);
    expect(block!.ratesCharged).toEqual(["10.00"]);
    expect(block!.totals).toEqual({
      priceCharged: "12.00",
      vatCharged: "1.09",
      vatAtRightRate: "2.09",
      difference: "1.00",
    });
  });

  it("leaves a refund issued after the recording out of the frozen lines, keeping its sale, and lists it as found", async () => {
    const s = await shop();
    const iso = "2026-11-07T12:00:00.000Z";
    await sell(s, iso, "takeaway", [{ productId: s.wine, quantity: "2" }]);
    const sold = await soldAt(s, iso, s.wine);
    await giveBack(s, "2026-11-29T10:00:01.000Z", sold.saleId, "8.00", sold.lineIds);
    const wine = await correct(s, s.wine, 2100, RECORDED);
    await correct(s, s.bun, 2100, {
      startsOn: "2026-09-15",
      recordedOn: "2026-11-30",
      recordedAt: "2026-11-30T10:00:00.000Z",
    });

    const blocks = await inTx(s.venue, (tx) =>
      readWrongVatRates(tx, { year: 2026, period: { kind: "quarter", quarter: 4 } }),
    );

    const block = blocks.find((block) => block.recordingId === wine)!;
    expect(block.periods.flatMap((period) => period.lines)).toMatchObject([
      { priceCharged: "16.00", corrects: null },
    ]);
    expect(block.found.flatMap((period) => period.lines)).toMatchObject([
      { priceCharged: "-8.00", corrects: { seriesCode: "A" } },
    ]);
  });

  it("lists under a product only its own rows of a refund, and none of the product at the right rate", async () => {
    const s = await shop();
    const iso = "2026-11-07T12:00:00.000Z";
    await sell(s, iso, "takeaway", [
      { productId: s.wine, quantity: "1" },
      { productId: s.bun, quantity: "1", sauce: s.sauce.labelIds[0]! },
    ]);
    const wine = await soldAt(s, iso, s.wine);
    const bun = await soldAt(s, iso, s.bun);
    await giveBack(s, "2026-11-10T12:00:00.000Z", wine.saleId, "9.00", [
      ...wine.lineIds,
      ...bun.lineIds,
    ]);
    const recordingId = randomUUID();
    await inTx(s.venue, (tx) =>
      tx.insert(takeawayVatCorrections).values(
        [
          [s.wine, 2100],
          [s.bun, 1000],
        ].map(([productId, rate]) => ({
          recordingId,
          recordingSeq: nextSeq(tx),
          productId: productId as string,
          rate: rate as number,
          recordedBy: s.venue.adminId,
          ...RECORDED,
        })),
      ),
    );

    const blocks = await read(s.venue, recordingId);

    expect(
      blocks.map((block) => [
        block.productId,
        block.periods.flatMap((period) => period.lines.map((line) => line.priceCharged)),
      ]),
    ).toEqual([
      [s.wine, ["8.00", "-8.00"]],
      [s.bun, []],
    ]);
  });

  it("lists a refund of a receipt's full invoice under the receipt", async () => {
    const s = await shop();
    const iso = "2026-10-01T12:00:00.000Z";
    await sell(s, iso, "takeaway", [{ productId: s.wine, quantity: "2" }]);
    const sold = await soldAt(s, iso, s.wine);
    const { invoiceSaleId } = await reissue(s.venue, brandSaleId(sold.saleId));
    const [invoiceLine] = await s.venue.db
      .select({ id: saleLines.id })
      .from(saleLines)
      .where(eq(saleLines.saleId, invoiceSaleId));
    await fileCorrective(s, "2026-10-05T12:00:00.000Z", invoiceSaleId, "8.00", [invoiceLine!.id]);
    const recordingId = await correct(s, s.wine, 2100, {
      startsOn: "2026-09-15",
      recordedOn: "2099-01-01",
      recordedAt: "2099-01-01T10:00:00.000Z",
    });

    const [block] = await read(s.venue, recordingId);

    expect(
      block!.periods.flatMap((period) =>
        period.lines.map((line) => [line.mealDay, line.priceCharged, line.corrects !== null]),
      ),
    ).toEqual([
      ["2026-10-01", "16.00", false],
      ["2026-10-01", "-8.00", true],
    ]);
  });

  for (const [when, recorded, listed] of [
    [
      "leaves out a sale voided by the recording, with its refund",
      { startsOn: "2026-09-15", recordedOn: "2099-01-01", recordedAt: "2099-01-01T10:00:00.000Z" },
      [["2026-10-03", "8.00"]],
    ],
    [
      "keeps a sale voided after the recording, with its refund",
      RECORDED,
      [
        ["2026-10-01", "16.00"],
        ["2026-10-01", "-8.00"],
        ["2026-10-03", "8.00"],
      ],
    ],
  ] as const) {
    it(when, async () => {
      const s = await shop();
      const iso = "2026-10-01T12:00:00.000Z";
      await sell(s, iso, "takeaway", [{ productId: s.wine, quantity: "2" }]);
      const sold = await soldAt(s, iso, s.wine);
      await giveBack(s, "2026-10-02T12:00:00.000Z", sold.saleId, "8.00", sold.lineIds);
      await sell(s, "2026-10-03T12:00:00.000Z", "takeaway", [{ productId: s.wine, quantity: "1" }]);
      await voidSale(s, sold.saleId);
      const recordingId = await correct(s, s.wine, 2100, recorded);

      const [block] = await read(s.venue, recordingId);

      expect(
        block!.periods.flatMap((period) =>
          period.lines.map((line) => [line.mealDay, line.priceCharged]),
        ),
      ).toEqual(listed);
    });
  }
});

describe("readWrongVatRates, variants and overlaps", () => {
  it("lists a variant's lines in its own block and its product's in the product's", async () => {
    const s = await shop();
    await sell(s, "2026-10-01T12:00:00.000Z", "takeaway", [
      { productId: s.bun, quantity: "1", sauce: s.sauce.labelIds[0]! },
    ]);
    const { large, counter } = await inTx(s.venue, async (tx) => {
      const [variant] = await setProductVariants(
        tx,
        s.bun,
        [
          {
            name: "Large",
            customerName: null,
            kitchenName: null,
            image: null,
            unitPrice: "1.50",
            available: true,
          },
        ],
        "es-ES",
      );
      return { large: variant!.id, counter: await offerProducts(tx) };
    });
    await sell({ ...s, counter }, "2026-10-02T12:00:00.000Z", "takeaway", [
      { productId: s.bun, variantId: large, quantity: "1", sauce: s.sauce.labelIds[0]! },
    ]);
    const recordingId = randomUUID();
    await inTx(s.venue, (tx) =>
      tx.insert(takeawayVatCorrections).values(
        [s.bun, large].map((productId) => ({
          recordingId,
          recordingSeq: nextSeq(tx),
          productId,
          rate: 2100,
          recordedBy: s.venue.adminId,
          ...RECORDED,
        })),
      ),
    );

    const blocks = await read(s.venue, recordingId);

    expect(
      blocks.map((block) => [
        block.variant,
        block.periods.flatMap((period) => period.lines.map((line) => line.priceCharged)),
      ]),
    ).toEqual([
      [null, ["1.00"]],
      ["Large", ["1.50"]],
    ]);
  });

  it("lists on a second correction from an earlier day only the lines the first does not own, keeping with the first a line issued between the two", async () => {
    const s = await shop();
    for (const iso of [
      "2026-09-20T12:00:00.000Z",
      "2026-10-05T12:00:00.000Z",
      "2026-11-01T15:00:00.000Z",
      "2026-11-15T12:00:00.000Z",
    ]) {
      await sell(s, iso, "takeaway", [
        { productId: s.wine, quantity: "1" },
        { productId: s.bun, quantity: "1", sauce: s.sauce.labelIds[0]! },
      ]);
    }
    const FIRST = {
      startsOn: "2026-10-01",
      recordedOn: "2026-11-01",
      recordedAt: "2026-11-01T10:00:00.000Z",
    };
    const first = await correct(s, s.wine, 2100, FIRST);
    const second = await correct(s, s.wine, 2100, RECORDED);
    await correct(s, s.bun, 1000, FIRST);
    const bun = await correct(s, s.bun, 2100, RECORDED);

    const days = async (recordingId: string) =>
      (await read(s.venue, recordingId)).flatMap((block) =>
        block.periods.flatMap((period) => period.lines.map((line) => line.mealDay)),
      );

    expect(await days(first)).toEqual(["2026-10-05"]);
    expect(await days(second)).toEqual(["2026-09-20", "2026-11-15"]);
    expect(await days(bun)).toEqual(["2026-09-20", "2026-10-05", "2026-11-01", "2026-11-15"]);
    const quarter = await inTx(s.venue, (tx) =>
      readWrongVatRates(tx, { year: 2026, period: { kind: "quarter", quarter: 4 } }),
    );
    expect(
      quarter
        .filter((block) => block.productId === s.wine)
        .map((block) =>
          block.periods.flatMap((period) => period.lines.map((line) => line.mealDay)),
        ),
    ).toEqual([["2026-10-05"], ["2026-09-20", "2026-11-15"]]);
  });

  it.each([
    [
      "in the same millisecond, the second's row id sorting first",
      { ...RECORDED, id: "ffffffff-ffff-4fff-bfff-ffffffffffff" },
      { ...RECORDED, id: "00000000-0000-4000-8000-000000000000" },
    ],
    [
      "after the clock moved back five minutes",
      RECORDED,
      { ...RECORDED, recordedAt: "2026-11-29T09:55:00.000Z" },
    ],
  ])(
    "keeps a line with the recording saved first when a second is saved %s",
    async (_, firstDated, secondDated) => {
      const s = await shop();
      await sell(s, "2026-10-10T12:00:00.000Z", "takeaway", [{ productId: s.wine, quantity: "1" }]);
      const first = await correct(s, s.wine, 2100, firstDated);
      const total = async (recordingId: string) =>
        (await read(s.venue, recordingId))[0]!.totals.priceCharged;
      expect(await total(first)).toBe("8.00");

      const second = await correct(s, s.wine, 400, secondDated);

      expect([await total(first), await total(second)]).toEqual(["8.00", "0.00"]);
      const quarter = await inTx(s.venue, (tx) =>
        readWrongVatRates(tx, { year: 2026, period: { kind: "quarter", quarter: 4 } }),
      );
      expect(quarter.map((block) => [block.recordingId, block.totals.priceCharged])).toEqual([
        [first, "8.00"],
        [second, "0.00"],
      ]);
    },
  );
});

describe("readWrongVatRates, takeaway set menus", () => {
  /**
   * The Lunch menu at 14.00 (Soup 5.50 and Hake 12.50 at 10%, Lemonade 3.50 at `lemonade`), or two of
   * them, taken away and paid now after `beforePaying`: answers the filed rows. `withWine` adds Wine
   * (3.50 at 21%) to the Lunch menu, and the second Lunch menu takes it in place of the Lemonade.
   */
  async function lunchSold(
    lemonade: string,
    {
      twice = false,
      withWine = false,
      prices = [550, 1250, 350],
      beforePaying,
    }: {
      twice?: boolean;
      withWine?: boolean;
      prices?: [number, number, number];
      beforePaying?: (spec: SpecVenue, billId: string, lunch: SpecLunch) => Promise<void>;
    } = {},
  ) {
    const spec = await setupSetMenuSpecVenue(suite.db);
    const lunch = await addSpecLunch(spec);
    const wine = withWine
      ? await partyInTx(spec.venue, async (tx) => {
          const { id } = await createProduct(tx, {
            categoryId: null,
            name: "Wine",
            pricingUnit: "each",
            unitPrice: "3.50",
            takeawayVatRate: "21.00",
          });
          const [drink] = await tx
            .select({ id: kitchenCourses.id })
            .from(kitchenCourses)
            .where(eq(kitchenCourses.name, "Drink"));
          await tx.update(products).set({ courseId: drink!.id }).where(eq(products.id, id));
          await addSetMenuDishes(tx, lunch.menuId, [{ productId: id, excludedVariantIds: [] }]);
          const [item] = await tx
            .select({ id: menuItems.id })
            .from(menuItems)
            .where(sql`${menuItems.menuId} = ${lunch.menuId} and ${menuItems.productId} = ${id}`);
          lunch.versionId = await publishWorkingMenu(tx, spec.venue.tables.menuId);
          return item!.id;
        })
      : null;
    await partyInTx(spec.venue, async (tx) => {
      for (const [productId, price] of [
        [spec.productIds.Soup, prices[0]],
        [spec.productIds.Hake, prices[1]],
        [lunch.lemonadeId, prices[2]],
      ] as const)
        await tx.update(products).set({ unitPrice: price }).where(eq(products.id, productId));
      await setTakeawayVatRate(tx, lunch.lemonadeId, lemonade);
    });
    const more =
      wine !== null
        ? [lunch.items.Soup, lunch.items.Hake, wine]
        : twice
          ? [lunch.items.Soup, lunch.items.Hake, lunch.items.Lemonade]
          : [];
    const bill = await lunchBill(spec, lunch, lunch.versionId, more);
    await beforePaying?.(spec, bill.tabId, lunch);
    const total = await partyInTx(spec.venue, (tx) => storedOrderTotal(tx, bill.tabId));
    await cashContribution(spec.venue, bill.tabId, total);
    return { spec, lunch, bill, rows: await specSaleLines(spec, bill.tabId) };
  }

  const lemonadeLines = (block: Awaited<ReturnType<typeof correctedToTwentyOne>>) =>
    block.periods.flatMap((period) => period.lines);

  /** Corrects `productId` to 21% from 1 Nov 2026, recorded far ahead, and reads its one block. */
  async function correctedToTwentyOne(
    spec: SpecVenue,
    productId: string,
    { rate = 2100, recordedAt = "2099-01-01T10:00:00.000Z" } = {},
  ) {
    const recordingId = randomUUID();
    await partyInTx(spec.venue, (tx) =>
      tx.insert(takeawayVatCorrections).values({
        recordingId,
        recordingSeq: nextSeq(tx),
        productId,
        rate,
        recordedBy: spec.venue.operator.personId,
        startsOn: "2026-11-01",
        recordedOn: "2099-01-01",
        recordedAt,
      }),
    );
    const blocks = await partyInTx(spec.venue, (tx) => readWrongVatRates(tx, { recordingId }));
    expect(blocks).toHaveLength(1);
    return blocks[0]!;
  }

  const invoiceOf = async (spec: SpecVenue, saleId: string) =>
    (
      await spec.venue.db
        .select({ number: sales.invoiceNumber })
        .from(sales)
        .where(eq(sales.id, saleId))
    )[0]!.number;

  it("counts a divided set menu's dish at its filed gross, its share of the set menu included", async () => {
    const { spec, rows } = await lunchSold("21.00");
    const soup = rows.find((row) => row.name === "Soup")!;
    expect([soup.lineGross, soup.setMenuPart, soup.vatRate]).toEqual([358, 358, 1000]);

    const block = await correctedToTwentyOne(spec, spec.productIds.Soup);

    expect(block.periods.flatMap((period) => period.lines)).toEqual([
      {
        period: expect.stringMatching(/^\d{4}-[1-4]T$/u),
        mealDay: expect.stringMatching(/^\d{4}-\d{2}-\d{2}$/u),
        invoice: { seriesCode: "A", number: await invoiceOf(spec, soup.saleId) },
        corrects: null,
        quantity: "1.000",
        priceCharged: "3.58",
        rateCharged: "10.00",
        vatCharged: "0.33",
        vatAtRightRate: "0.62",
        difference: "0.29",
      },
    ]);
  });

  it("lists the Lemonade of an undivided €14.00 menu at its share by weight, 2.28, with its difference", async () => {
    const { spec, lunch, rows } = await lunchSold("10.00");
    expect(rows.map((row) => [row.name, row.lineGross, row.setMenuPart, row.vatRate])).toEqual([
      ["Soup", 0, null, 1000],
      ["Hake", 0, null, 1000],
      ["Lemonade", 0, null, 1000],
      ["Lunch menu", 1400, null, 1000],
    ]);

    const block = await correctedToTwentyOne(spec, lunch.lemonadeId);

    expect(block.periods.flatMap((period) => period.lines)).toEqual([
      {
        period: expect.stringMatching(/^\d{4}-[1-4]T$/u),
        mealDay: expect.stringMatching(/^\d{4}-\d{2}-\d{2}$/u),
        invoice: { seriesCode: "A", number: await invoiceOf(spec, rows[0]!.saleId) },
        corrects: null,
        quantity: "1.000",
        priceCharged: "2.28",
        rateCharged: "10.00",
        vatCharged: "0.21",
        vatAtRightRate: "0.40",
        difference: "0.19",
        setMenu: { name: "Lunch menu", price: "14.00" },
      },
    ]);
    expect(block.totals).toEqual({
      priceCharged: "2.28",
      vatCharged: "0.21",
      vatAtRightRate: "0.40",
      difference: "0.19",
    });
  });

  it("lists each of two identical Lunch menus' Lemonade at its own share, one line each", async () => {
    const { spec, lunch, rows } = await lunchSold("10.00", { twice: true });
    expect(
      rows
        .filter((row) => row.setMenuRole === "set_menu")
        .map((row) => [row.name, row.quantity, row.lineGross]),
    ).toEqual([
      ["Lunch menu", 1000, 1400],
      ["Lunch menu", 1000, 1400],
    ]);

    const block = await correctedToTwentyOne(spec, lunch.lemonadeId);

    expect(
      lemonadeLines(block).map((line) => [line.priceCharged, line.vatCharged, line.setMenu]),
    ).toEqual([
      ["2.28", "0.21", { name: "Lunch menu", price: "14.00" }],
      ["2.28", "0.21", { name: "Lunch menu", price: "14.00" }],
    ]);
    expect(block.totals).toEqual({
      priceCharged: "4.56",
      vatCharged: "0.42",
      vatAtRightRate: "0.80",
      difference: "0.38",
    });
  });

  it("lists to check by hand the Lemonade of two Lunch menus filed at different prices", async () => {
    const { spec, lunch, rows } = await lunchSold("10.00", {
      twice: true,
      beforePaying: async (venue, billId) => {
        const [menu] = (await specRows(venue, billId)).filter(
          (row) => row.setMenuRole === "set_menu",
        );
        await discountSpecLine(venue, billId, menu!.id, 5000);
      },
    });
    expect(
      rows.filter((row) => row.setMenuRole === "set_menu").map((row) => row.lineGross),
    ).toEqual([700, 1400]);

    const block = await correctedToTwentyOne(spec, lunch.lemonadeId);

    const hand = {
      period: expect.stringMatching(/^\d{4}-[1-4]T$/u),
      mealDay: expect.stringMatching(/^\d{4}-\d{2}-\d{2}$/u),
      invoice: { seriesCode: "A", number: await invoiceOf(spec, rows[0]!.saleId) },
      corrects: null,
      quantity: "1.000",
      rateCharged: "10.00",
      priceCharged: null,
      vatCharged: null,
      vatAtRightRate: null,
      difference: null,
      setMenu: { name: "Lunch menu", price: null },
      checkByHand: true,
    };
    expect(lemonadeLines(block)).toEqual([hand, hand]);
    expect(block.totals).toEqual({
      priceCharged: "0.00",
      vatCharged: "0.00",
      vatAtRightRate: "0.00",
      difference: "0.00",
    });
  });

  for (const [what, incomplete] of [
    ["with no gross", { lineGross: null }],
    ["for two menus", { quantity: 2000 }],
  ] as const) {
    it(`lists to check by hand the Lemonade of a Lunch menu beside a same-name row filed ${what}`, async () => {
      const { spec, lunch, rows } = await lunchSold("10.00");
      const menu = rows.find((row) => row.setMenuRole === "set_menu")!;
      // Written straight to storage, beside the sale's own Lunch menu row.
      await partyInTx(spec.venue, (tx) =>
        tx.insert(saleLines).values({
          ...menu,
          id: randomUUID(),
          lineNo: Math.max(...rows.map((row) => row.lineNo)) + 1,
          ...incomplete,
        }),
      );

      const block = await correctedToTwentyOne(spec, lunch.lemonadeId);

      expect(lemonadeLines(block)).toMatchObject([
        {
          rateCharged: "10.00",
          priceCharged: null,
          checkByHand: true,
          setMenu: { name: "Lunch menu", price: null },
        },
      ]);
    });
  }

  it("lists to check by hand the Lemonade of a Lunch menu grouped by hand whose dishes cost nothing a la carte", async () => {
    const { spec, lunch } = await lunchSold("10.00", {
      prices: [0, 0, 0],
      beforePaying: (venue, billId, lunch) =>
        groupLunchBillByHand(venue, lunch, billId).then(() => {}),
    });

    const block = await correctedToTwentyOne(spec, lunch.lemonadeId);

    expect(lemonadeLines(block)).toMatchObject([
      { priceCharged: null, checkByHand: true, setMenu: { name: "Lunch menu", price: "14.00" } },
    ]);
  });

  it("takes a Lemonade checked by hand off again, to check by hand, when its sale is voided after the recording", async () => {
    const { spec, lunch, rows } = await lunchSold("10.00", {
      prices: [0, 0, 0],
      beforePaying: (venue, billId, lunch) =>
        groupLunchBillByHand(venue, lunch, billId).then(() => {}),
    });
    await correctedToTwentyOne(spec, lunch.lemonadeId);
    vi.setSystemTime(new Date("2099-01-05T12:00:00.000Z"));
    try {
      const sessionId = await openTillSession(spec.venue.db, {
        deviceId: spec.venue.cfg.origin.deviceId,
        personId: spec.venue.operator.personId,
      });
      await partyInTx(spec.venue, (tx) =>
        recordVoid(
          tx,
          spec.venue.backend,
          brandSaleId(rows[0]!.saleId),
          "rung in error",
          { sessionId },
          spec.venue.cfg.nodeId,
        ),
      );
    } finally {
      vi.useRealTimers();
    }

    const blocks = await partyInTx(spec.venue, (tx) =>
      readWrongVatRates(tx, { year: 2099, period: { kind: "quarter", quarter: 1 } }),
    );

    expect(blocks.flatMap((block) => block.found.flatMap((period) => period.lines))).toEqual([
      expect.objectContaining({
        quantity: "-1.000",
        priceCharged: null,
        difference: null,
        checkByHand: true,
        voided: true,
        setMenu: { name: "Lunch menu", price: "14.00" },
      }),
    ]);
  });

  it("lists a give-back of the set menu itself to check by hand under the Lemonade", async () => {
    const { spec, lunch, rows } = await lunchSold("10.00");
    const menu = rows.find((row) => row.setMenuRole === "set_menu")!;
    const { correction } = await giveBackCash(spec.venue, brandSaleId(menu.saleId), "14.00", [
      menu.id,
    ]);

    const block = await correctedToTwentyOne(spec, lunch.lemonadeId);

    const original = await invoiceOf(spec, menu.saleId);
    expect(lemonadeLines(block)).toEqual([
      expect.objectContaining({ priceCharged: "2.28", corrects: null }),
      {
        period: expect.stringMatching(/^\d{4}-[1-4]T$/u),
        mealDay: expect.stringMatching(/^\d{4}-\d{2}-\d{2}$/u),
        invoice: {
          seriesCode: expect.any(String),
          number: await invoiceOf(spec, correction.correctiveSaleId!),
        },
        corrects: { seriesCode: "A", number: original },
        quantity: "-1.000",
        rateCharged: "10.00",
        priceCharged: null,
        vatCharged: null,
        vatAtRightRate: null,
        difference: null,
        setMenu: { name: "Lunch menu", price: "14.00" },
        checkByHand: true,
      },
    ]);
    expect(block.totals.priceCharged).toBe("2.28");
  });

  it("leaves out a give-back row of the set menu filed at the right rate, keeping the one at the rate charged", async () => {
    const { spec, lunch, rows } = await lunchSold("10.00");
    const menu = rows.find((row) => row.setMenuRole === "set_menu")!;
    const { correction } = await giveBackCash(spec.venue, brandSaleId(menu.saleId), "14.00", [
      menu.id,
    ]);
    const given = await spec.venue.db
      .select()
      .from(saleLines)
      .where(eq(saleLines.saleId, correction.correctiveSaleId!));
    // Written straight to storage, beside the give-back's own row of the set menu.
    await partyInTx(spec.venue, (tx) =>
      tx.insert(saleLines).values({
        ...given.find((row) => row.correctsLineId === menu.id)!,
        id: randomUUID(),
        lineNo: Math.max(...given.map((row) => row.lineNo)) + 1,
        vatRate: 2100,
      }),
    );

    const block = await correctedToTwentyOne(spec, lunch.lemonadeId);

    expect(lemonadeLines(block)).toMatchObject([
      { priceCharged: "2.28", corrects: null },
      { quantity: "-1.000", rateCharged: "10.00", checkByHand: true },
    ]);
    expect(block.ratesCharged).toEqual(["10.00"]);
  });

  it("lists a dish of a divided and of an undivided Lunch menu on one sale once each", async () => {
    const { spec, rows } = await lunchSold("10.00", { withWine: true });
    expect(rows.map((row) => [row.name, row.lineGross, row.setMenuPart, row.vatRate])).toEqual([
      ["Soup", 0, null, 1000],
      ["Hake", 0, null, 1000],
      ["Lemonade", 0, null, 1000],
      ["Soup", 358, 358, 1000],
      ["Hake", 814, 814, 1000],
      ["Wine", 228, 228, 2100],
      ["Lunch menu", 1400, null, 1000],
      ["Lunch menu", 0, -1400, 1000],
    ]);

    const block = await correctedToTwentyOne(spec, spec.productIds.Soup);

    expect(
      lemonadeLines(block).map((line) => [line.priceCharged, line.setMenu?.name ?? null]),
    ).toEqual([
      ["3.58", "Lunch menu"],
      ["3.58", null],
    ]);
    expect(block.totals.priceCharged).toBe("7.16");
  });

  it("lists to check by hand, with no rate, the Lemonade of Lunch menus of one name filed at different rates", async () => {
    const { spec, lunch } = await lunchSold("21.00", {
      beforePaying: async (venue, billId, menus) => {
        const dishes = (await specRows(venue, billId)).filter((row) => row.setMenuRole === "dish");
        const of = (productId: string) => dishes.find((row) => row.productId === productId)!.id;
        await groupSpecBillByHand(venue, billId, [
          { menuId: menus.menuId, lineIds: [of(venue.productIds.Soup), of(venue.productIds.Hake)] },
          { menuId: menus.menuId, lineIds: [of(menus.lemonadeId)] },
        ]);
      },
    });

    const block = await correctedToTwentyOne(spec, lunch.lemonadeId, { rate: 1000 });

    expect(lemonadeLines(block)).toMatchObject([
      { rateCharged: null, priceCharged: null, checkByHand: true, setMenu: { price: null } },
    ]);
  });

  it("leaves out a give-back of the set menu issued after the recording, beside a correction recorded later", async () => {
    const { spec, lunch, rows } = await lunchSold("10.00");
    const recordedAt = new Date().toISOString();
    const menu = rows.find((row) => row.setMenuRole === "set_menu")!;
    await giveBackCash(spec.venue, brandSaleId(menu.saleId), "14.00", [menu.id]);
    await correctedToTwentyOne(spec, lunch.lemonadeId, { recordedAt });
    await correctedToTwentyOne(spec, spec.productIds.Soup);

    const blocks = await partyInTx(spec.venue, (tx) =>
      readWrongVatRates(tx, { year: 2099, period: { kind: "quarter", quarter: 1 } }),
    );

    const lemonade = blocks.find((block) => block.productId === lunch.lemonadeId)!;
    expect(lemonadeLines(lemonade).map((line) => line.priceCharged)).toEqual(["2.28"]);
  });

  it("keeps a set menu share with the earlier of two corrections that both cover it", async () => {
    const { spec, lunch } = await lunchSold("10.00");

    const first = await correctedToTwentyOne(spec, lunch.lemonadeId, {
      recordedAt: "2099-01-01T09:00:00.000Z",
    });
    const second = await correctedToTwentyOne(spec, lunch.lemonadeId);

    expect(lemonadeLines(first).map((line) => line.priceCharged)).toEqual(["2.28"]);
    expect(lemonadeLines(second)).toEqual([]);
  });

  it("lists to check by hand a give-back of a Lunch menu whose Lemonade was checked by hand", async () => {
    const { spec, lunch, rows } = await lunchSold("10.00", {
      twice: true,
      beforePaying: async (venue, billId) => {
        const [menu] = (await specRows(venue, billId)).filter(
          (row) => row.setMenuRole === "set_menu",
        );
        await discountSpecLine(venue, billId, menu!.id, 5000);
      },
    });
    const menu = rows.find((row) => row.setMenuRole === "set_menu" && row.lineGross === 1400)!;
    await giveBackCash(spec.venue, brandSaleId(menu.saleId), "14.00", [menu.id]);

    const block = await correctedToTwentyOne(spec, lunch.lemonadeId);

    expect(
      lemonadeLines(block).map((line) => ["checkByHand" in line, line.corrects === null]),
    ).toEqual([
      [true, true],
      [true, true],
      [true, false],
    ]);
  });

  it("never lists a dish whose share is 0.00 because it costs nothing a la carte", async () => {
    const { spec, lunch, rows } = await lunchSold("10.00", {
      prices: [550, 1250, 0],
      beforePaying: (venue, billId, menus) =>
        groupLunchBillByHand(venue, menus, billId).then(() => {}),
    });
    expect(rows.map((row) => [row.name, row.lineGross, row.setMenuRole])).toContainEqual([
      "Lunch menu",
      1400,
      "set_menu",
    ]);
    expect(rows.find((row) => row.name === "Lemonade")!.setMenuRole).toBe("dish");

    const block = await correctedToTwentyOne(spec, lunch.lemonadeId);

    expect(lemonadeLines(block)).toEqual([]);
  });

  it("signs an overpaid block's worked lines and leaves its lines to check by hand as they are", async () => {
    const { spec, lunch, rows } = await lunchSold("10.00");
    const menu = rows.find((row) => row.setMenuRole === "set_menu")!;
    await giveBackCash(spec.venue, brandSaleId(menu.saleId), "14.00", [menu.id]);

    const block = await correctedToTwentyOne(spec, lunch.lemonadeId, { rate: 400 });

    expect(block.direction).toBe("overpaid");
    expect(lemonadeLines(block).map((line) => [line.priceCharged, line.difference])).toEqual([
      ["2.28", "0.12"],
      [null, null],
    ]);
  });
});

describe("readWrongVatRates, found since it was recorded", () => {
  const recordedInThirdQuarter = {
    startsOn: "2026-09-15",
    recordedOn: "2026-09-29",
    recordedAt: "2026-09-29T10:00:00.000Z",
  };
  const quarter = (venue: BillVenue, year: number, q: 1 | 2 | 3 | 4) =>
    inTx(venue, (tx) => readWrongVatRates(tx, { year, period: { kind: "quarter", quarter: q } }));

  it("reads nothing for a recording that does not exist, or a sheet before any correction", async () => {
    const s = await shop();
    await correct(s, s.wine, 2100, recordedInThirdQuarter);

    expect(await read(s.venue, randomUUID())).toEqual([]);
    expect(await quarter(s.venue, 2026, 2)).toEqual([]);
  });

  it("lists a void issued just after midnight on a period's first day, after a recording that night, though its sale's winter offset dates it the day before", async () => {
    const s = await shop();
    await sell(s, "2026-03-10T12:00:00.000Z", "takeaway", [{ productId: s.wine, quantity: "1" }]);
    const sold = await soldAt(s, "2026-03-10T12:00:00.000Z", s.wine);
    // Europe/Madrid: recorded at 00:10 on 1 Oct (UTC+2); the void at 00:40 is 23:40 on 30 Sep in
    // the sale's UTC+1.
    const recordingId = await correct(s, s.wine, 2100, {
      startsOn: "2026-03-01",
      recordedOn: "2026-10-01",
      recordedAt: "2026-09-30T22:10:00.000Z",
    });
    vi.setSystemTime(new Date("2026-09-30T22:40:00.000Z"));
    try {
      await voidSale(s, sold.saleId);
    } finally {
      vi.useRealTimers();
    }

    const [block] = await quarter(s.venue, 2026, 4);

    expect(block!.recordingId).toBe(recordingId);
    expect(block!.found.flatMap((period) => period.lines)).toMatchObject([
      { mealDay: "2026-03-10", priceCharged: "-8.00", voided: true },
    ]);
  });

  it("lists a void made at 00:40 on 1 Oct in Madrid on the quarter's sheet where the VAT corrections put it, dated in its winter sale's offset (D7)", async () => {
    const s = await shop();
    await sell(s, "2026-03-10T12:00:00.000Z", "takeaway", [{ productId: s.wine, quantity: "1" }]);
    const sold = await soldAt(s, "2026-03-10T12:00:00.000Z", s.wine);
    const recordingId = await correct(s, s.wine, 2100, {
      ...recordedInThirdQuarter,
      startsOn: "2026-03-01",
    });
    vi.setSystemTime(new Date("2026-09-30T22:40:00.000Z"));
    try {
      await voidSale(s, sold.saleId);
    } finally {
      vi.useRealTimers();
    }

    const quarterOf = (q: 3 | 4) =>
      inTx(s.venue, async (tx) => ({
        voids: (
          await computeVatCorrections(tx, { year: 2026, period: { kind: "quarter", quarter: q } })
        ).rows.filter((row) => row.kind === "void" && row.belongsTo === "2026-1T"),
        found: (
          await readWrongVatRates(tx, { year: 2026, period: { kind: "quarter", quarter: q } })
        ).flatMap((block) =>
          block.found.flatMap((period) =>
            period.lines.map((line) => ({ recordingId: block.recordingId, ...line })),
          ),
        ),
      }));
    const third = await quarterOf(3);
    const fourth = await quarterOf(4);

    expect(third.voids).toMatchObject([{ madeDay: "2026-09-30" }]);
    expect(third.found).toMatchObject([
      { recordingId, period: "2026-1T", priceCharged: "-8.00", voided: true },
    ]);
    expect(fourth).toEqual({ voids: [], found: [] });
  });

  it("reads a sheet of 251 corrections with different first days, as it reads 250", async () => {
    const s = await shop();
    await sell(s, "2026-10-10T12:00:00.000Z", "takeaway", [{ productId: s.wine, quantity: "1" }]);
    const insert = (from: number, to: number) =>
      inTx(s.venue, (tx) =>
        tx.insert(takeawayVatCorrections).values(
          Array.from({ length: to - from }, (_, at) => ({
            recordingId: randomUUID(),
            recordingSeq: nextSeq(tx) + at,
            productId: s.wine,
            rate: 2100,
            recordedBy: s.venue.adminId,
            ...RECORDED,
            startsOn: new Date(Date.UTC(2025, 0, 1 + from + at)).toISOString().slice(0, 10),
          })),
        ),
      );
    await insert(0, 250);
    const listed = (blocks: Awaited<ReturnType<typeof quarter>>) =>
      blocks.flatMap((block) => block.periods.flatMap((period) => period.lines)).length;
    const fourth = await quarter(s.venue, 2026, 4);
    expect([fourth.length, listed(fourth)]).toEqual([250, 1]);

    await insert(250, 251);

    const more = await quarter(s.venue, 2026, 4);
    expect([more.length, listed(more)]).toEqual([251, 1]);
  });

  it("keeps the instant download's direction when a refund issued after the recording would turn it", async () => {
    const s = await shop();
    const rated = (rate: string) =>
      inTx(s.venue, async (tx) => {
        await setTakeawayVatRate(tx, s.wine, rate);
        await offerProducts(tx);
      });
    await rated("4.00");
    await sell(s, "2026-10-01T12:00:00.000Z", "takeaway", [{ productId: s.wine, quantity: "1" }]);
    await rated("21.00");
    await sell(s, "2026-10-02T12:00:00.000Z", "takeaway", [{ productId: s.wine, quantity: "1" }]);
    const overpaid = await soldAt(s, "2026-10-02T12:00:00.000Z", s.wine);
    const recordingId = await correct(s, s.wine, 1000, RECORDED);
    const before = await read(s.venue, recordingId);
    expect([before[0]!.ratesCharged, before[0]!.direction]).toEqual([
      ["4.00", "21.00"],
      "overpaid",
    ]);

    await giveBack(s, "2026-11-30T12:00:00.000Z", overpaid.saleId, "8.00", overpaid.lineIds);

    expect(await read(s.venue, recordingId)).toEqual(before);
  });

  it("lists a recovered card sale of a day in the window issued the next quarter only in that quarter's sheet, under the first correction", async () => {
    const s = await shop();
    const croquettes = (
      await s.venue.db
        .select({ id: products.id })
        .from(products)
        .where(eq(products.name, "Croquettes"))
    )[0]!.id;
    await inTx(s.venue, async (tx) => {
      await tx
        .delete(productTakeawayVatRates)
        .where(eq(productTakeawayVatRates.productId, croquettes));
      await tx
        .insert(productTakeawayVatRates)
        .values({ productId: croquettes, startsOn: null, rate: 1000 });
    });
    const billId = await tabWith(s.venue, "Croquettes");
    await inTx(s.venue, (tx) =>
      tx.update(workingOrders).set({ dining: "takeaway" }).where(eq(workingOrders.id, billId)),
    );
    // Europe/Madrid, UTC+2: the card taken on Mon 28 Sep, found and completed on Fri 2 Oct.
    await capturedPending(s.venue, billId, 1000, {
      bill: "2026-09-28T12:00:00.000Z",
      card: "2026-09-28T12:00:00.000Z",
    });
    const first = await correct(s, croquettes, 2100, recordedInThirdQuarter);
    const instantBefore = await read(s.venue, first);
    const thirdBefore = await quarter(s.venue, 2026, 3);

    expect(
      await settlePendingBillPayments({
        admission: testTradingAdmission(),
        db: s.venue.db,
        backend: s.venue.backend,
        clock: clockAtIso("2026-10-02T10:00:00.000Z"),
        cfg: s.venue.cfg,
      }),
    ).toMatchObject({ received: 1 });
    const [sale] = await s.venue.db
      .select({ supplyDay: sales.supplyDay, issuedAt: sales.issuedAt })
      .from(sales)
      .where(eq(sales.workingOrderId, billId));
    expect(sale).toEqual({ supplyDay: "2026-09-28", issuedAt: "2026-10-02T10:00:00.000Z" });
    expect(
      (await quarter(s.venue, 2026, 4)).map((block) => [
        block.recordingId,
        block.found.flatMap((period) => period.lines.map((line) => line.mealDay)),
      ]),
    ).toEqual([[first, ["2026-09-28"]]]);
    const second = await correct(s, croquettes, 2100, {
      startsOn: "2026-09-01",
      recordedOn: "2026-10-05",
      recordedAt: "2026-10-05T10:00:00.000Z",
    });

    expect(await read(s.venue, first)).toEqual(instantBefore);
    expect(await quarter(s.venue, 2026, 3)).toEqual(thirdBefore);
    expect(thirdBefore.map((block) => [block.recordingId, block.periods, block.found])).toEqual([
      [first, [], []],
    ]);
    expect(
      (await quarter(s.venue, 2026, 4)).map((block) => [
        block.recordingId,
        block.periods,
        block.found.map((period) => [
          period.period,
          period.lines.map((line) => [line.period, line.mealDay, line.priceCharged]),
          period.totals,
        ]),
      ]),
    ).toEqual([
      [
        first,
        [],
        [
          [
            "2026-3T",
            [["2026-3T", "2026-09-28", "10.00"]],
            {
              priceCharged: "10.00",
              vatCharged: "0.91",
              vatAtRightRate: "1.74",
              difference: "0.83",
            },
          ],
        ],
      ],
      [second, [], []],
    ]);
    expect(await quarter(s.venue, 2027, 1)).toEqual([]);
  });

  it("lists a refund and a void of listed lines issued the next quarter there as minus rows, in their sales' period", async () => {
    const s = await shop();
    await sell(s, "2026-09-20T12:00:00.000Z", "takeaway", [{ productId: s.wine, quantity: "2" }]);
    await sell(s, "2026-09-21T12:00:00.000Z", "takeaway", [{ productId: s.wine, quantity: "1" }]);
    const refunded = await soldAt(s, "2026-09-20T12:00:00.000Z", s.wine);
    const voided = await soldAt(s, "2026-09-21T12:00:00.000Z", s.wine);
    const recordingId = await correct(s, s.wine, 2100, recordedInThirdQuarter);
    const instantBefore = await read(s.venue, recordingId);
    const thirdBefore = await quarter(s.venue, 2026, 3);
    expect(await quarter(s.venue, 2026, 4)).toEqual([]);

    const refund = await giveBack(
      s,
      "2026-10-10T12:00:00.000Z",
      refunded.saleId,
      "8.00",
      refunded.lineIds,
    );
    vi.setSystemTime(new Date("2026-10-12T12:00:00.000Z"));
    try {
      await voidSale(s, voided.saleId);
    } finally {
      vi.useRealTimers();
    }

    expect(await read(s.venue, recordingId)).toEqual(instantBefore);
    expect(await quarter(s.venue, 2026, 3)).toEqual(thirdBefore);
    expect(
      thirdBefore[0]!.periods.flatMap((period) =>
        period.lines.map((line) => [line.mealDay, line.priceCharged]),
      ),
    ).toEqual([
      ["2026-09-20", "16.00"],
      ["2026-09-21", "8.00"],
    ]);
    const number = async (id: string) =>
      (
        await s.venue.db.select({ number: sales.invoiceNumber }).from(sales).where(eq(sales.id, id))
      )[0]!.number;
    const [block] = await quarter(s.venue, 2026, 4);
    expect(block!.periods).toEqual([]);
    expect(block!.direction).toBe("short");
    expect(block!.found).toEqual([
      {
        period: "2026-3T",
        lines: [
          {
            period: "2026-3T",
            mealDay: "2026-09-20",
            invoice: { seriesCode: expect.any(String), number: await number(refund) },
            corrects: { seriesCode: "A", number: await number(refunded.saleId) },
            quantity: "-2.000",
            priceCharged: "-8.00",
            rateCharged: "10.00",
            vatCharged: "-0.73",
            vatAtRightRate: "-1.39",
            difference: "-0.66",
          },
          {
            period: "2026-3T",
            mealDay: "2026-09-21",
            invoice: { seriesCode: "A", number: await number(voided.saleId) },
            corrects: null,
            voided: true,
            quantity: "-1.000",
            priceCharged: "-8.00",
            rateCharged: "10.00",
            vatCharged: "-0.73",
            vatAtRightRate: "-1.39",
            difference: "-0.66",
          },
        ],
        totals: {
          priceCharged: "-16.00",
          vatCharged: "-1.46",
          vatAtRightRate: "-2.78",
          difference: "-1.32",
        },
      },
    ]);
  });
});

describe("readWrongVatRates through the sheet", () => {
  it("renders picture 2's sales, sold through the till, as the picture's rows and figures", async () => {
    const s = await shop();
    await sell(s, "2026-09-20T12:00:00.000Z", "takeaway", [{ productId: s.wine, quantity: "2" }]);
    await sell(s, "2026-11-02T12:00:00.000Z", "takeaway", [{ productId: s.wine, quantity: "1" }]);
    const iso = "2026-11-07T12:00:00.000Z";
    await sell(s, iso, "takeaway", [{ productId: s.wine, quantity: "2" }]);
    await sell(s, "2026-11-14T12:00:00.000Z", "takeaway", [{ productId: s.wine, quantity: "3" }]);
    const sold = await soldAt(s, iso, s.wine);
    await giveBack(s, "2026-11-20T12:00:00.000Z", sold.saleId, "8.00", sold.lineIds);
    await sell(s, "2026-11-28T12:00:00.000Z", "takeaway", [{ productId: s.wine, quantity: "1" }]);
    const recordingId = await correct(s, s.wine, 2100, RECORDED);

    const rows = worksheetRows(
      worksheetText(await renderWrongVatRatesWorkbook(await read(s.venue, recordingId), "en")),
    );

    expect(rows[0]).toEqual(["Wrong takeaway VAT rate — Bottle of house red"]);
    expect(rows[1]![0]).toMatch(
      /^Charged 10%; should have been 21% from 15 Sep 2026\. Recorded 29 Nov 2026 by .+; the product&apos;s rate was set to 21% from 29 Nov\.$/,
    );
    expect(rows[2]![0]).toMatch(/^Rate too low: the VAT short is owed\. /);
    expect(rows[3]![10]).toBe("VAT short");
    // Picture 2's cells, with the invoice numbers this venue's series gives them; the refund shows the
    // filed quantity, the line's whole -2.
    expect(rows.slice(4)).toEqual([
      ["2026-3T", "2026-09-20", "A/1", "", "2.000", "16.00", "10%", "1.45", "21%", "2.78", "1.33"],
      ["2026-3T", "1 line", "", "", "", "16.00", "", "1.45", "", "2.78", "1.33"],
      ["2026-4T", "2026-11-02", "A/2", "", "1.000", "8.00", "10%", "0.73", "21%", "1.39", "0.66"],
      ["2026-4T", "2026-11-07", "A/3", "", "2.000", "16.00", "10%", "1.45", "21%", "2.78", "1.33"],
      ["2026-4T", "2026-11-14", "A/4", "", "3.000", "24.00", "10%", "2.18", "21%", "4.17", "1.99"],
      [
        "2026-4T",
        "2026-11-07",
        "R/1",
        "A/3",
        "-2.000",
        "-8.00",
        "10%",
        "-0.73",
        "21%",
        "-1.39",
        "-0.66",
      ],
      ["2026-4T", "2026-11-28", "A/5", "", "1.000", "8.00", "10%", "0.73", "21%", "1.39", "0.66"],
      ["2026-4T", "5 lines", "", "", "", "48.00", "", "4.36", "", "8.34", "3.98"],
    ]);
  });
});
