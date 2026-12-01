import { randomUUID } from "node:crypto";
import { describe, expect, it } from "vitest";
import { eq, sql } from "drizzle-orm";
import {
  productTakeawayVatRates,
  products,
  readVenueClock,
  saleLines,
  sales,
  takeawayVatCorrections,
  withTransaction,
  workingOrders,
  type Transaction,
} from "@waitron/db";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import {
  createOptionList,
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
  type BillVenue,
} from "./testing/bill-venue.js";
import { addTabRound } from "./testing/order-writer-fixture.js";
import { reissue } from "./testing/reissued-receipt.js";
import { testTradingAdmission } from "./testing/trading-admission.js";
import { clockAtIso } from "./testing/later-sale-date-fixture.js";
import { offerProducts, type ZoneOffers } from "./testing/zone-offers.js";
import { parkOrder } from "./working-order-open.js";
import { readWrongVatRates } from "./wrong-vat-rates.js";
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

/** A correction of `productId` to `rate` (basis points), recorded by the venue's admin. */
async function correct(
  { venue }: Shop,
  productId: string,
  rate: number,
  dated: { startsOn: string; recordedOn: string; recordedAt: string },
): Promise<string> {
  const recordingId = randomUUID();
  await inTx(venue, (tx) =>
    tx
      .insert(takeawayVatCorrections)
      .values({ recordingId, productId, rate, recordedBy: venue.adminId, ...dated }),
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
        [large, s.bun].map((productId) => ({
          recordingId,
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
