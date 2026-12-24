import { randomUUID } from "node:crypto";
import { beforeEach, describe, expect, it } from "vitest";
import { CORE_MIGRATIONS, withTransaction } from "@waitron/db";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { saleId } from "@waitron/shared";
import type { SaleId } from "@waitron/shared";
import {
  seedBeerAndChipsReceipt,
  seedNodeAndSeries,
  seedSale,
  seedVenueWithSeries,
  seedVoid,
} from "../test/fixtures.js";
import type { SeededVenue } from "../test/fixtures.js";
import { computeTopSellers } from "./top-sellers.js";
import type { TopSeller, TopSellersInput } from "./types.js";

const suite = useVenueDb({ migrations: [CORE_MIGRATIONS], timeoutMs: 60_000 });

let venue: SeededVenue;
const DAY = "2026-08-04";
const TZ = "Europe/Madrid";
// 2026-08-04 12:00 local (Madrid is UTC+2 in August), well inside the 05:00-cutover business day.
const noonUtc = new Date("2026-08-04T10:00:00Z").toISOString();

// Every product below carries a STAFF name and a customer-facing name that deliberately differ, so a
// test that reads the customer text instead of the staff name fails rather than passing by
// coincidence. Cost: a report reading the customer-facing text shipped once.
const coffeeName = "Coffee";
const coffeeText = { es: "Café" };
const toastName = "Toast";
const toastText = { es: "Tostada" };
const juiceName = "Juice";
const juiceText = { es: "Zumo" };
const doubleName = "Double";
const doubleText = { es: "Doble" };
const singleName = "Single";
const singleText = { es: "Sencillo" };

beforeEach(async () => {
  venue = await seedVenueWithSeries(suite.db);
});

function run(overrides: Partial<TopSellersInput> = {}): Promise<TopSeller[]> {
  const input: TopSellersInput = {
    cutoverChanges: [],
    nodeIds: [venue.nodeId],
    fromBusinessDay: DAY,
    toBusinessDay: DAY,
    timeZone: TZ,
    dayCutover: "05:00",
    limit: 5,
    ...overrides,
  };
  return withTransaction(suite.db, async (tx) => {
    return computeTopSellers(tx, input);
  });
}

describe("computeTopSellers", () => {
  it("keeps two products with the same relative variant separate under their frozen parent names", async () => {
    await seedSale(suite.db, venue, {
      invoiceNumber: 1,
      issuedAt: noonUtc,
      total: "20.00",
      lines: ["Seagrams Gin", "London Gin"].map((name) => ({
        name,
        descriptions: { es: `Cliente ${name}` },
        kitchenName: `COCINA ${name}`,
        variantName: "Single",
        variantDescriptions: { es: "Copa" },
        variantKitchenName: "SGL",
        vatRate: "10.00",
        lineTotal: "10.00",
        quantity: "1.000",
      })),
    });
    expect(await run()).toEqual([
      {
        name: "London Gin",
        quantity: "1.000",
        total: "10.00",
        variants: [{ name: "Single", quantity: "1.000", total: "10.00" }],
      },
      {
        name: "Seagrams Gin",
        quantity: "1.000",
        total: "10.00",
        variants: [{ name: "Single", quantity: "1.000", total: "10.00" }],
      },
    ]);
  });
  it("validates inputs before touching the database", async () => {
    await expect(run({ timeZone: "Nowhere/Nope" })).rejects.toThrow(/time zone/i);
    await expect(run({ dayCutover: "5:00" })).rejects.toThrow(/cutover/i);
    await expect(run({ fromBusinessDay: "04/08/2026" })).rejects.toThrow(/business day/i);
    await expect(run({ fromBusinessDay: "2026-08-05" })).rejects.toThrow(/on or before/i);
    await expect(run({ limit: 0 })).rejects.toThrow(/limit/i);
    await expect(run({ limit: 2.5 })).rejects.toThrow(/limit/i);
    await expect(run({ limit: -1 })).rejects.toThrow(/limit/i);
  });

  it("totals sub-euro line amounts exactly — the money column counts whole cents", async () => {
    // Amounts with a non-zero cents part, and two lines of the same product so the sum is taken in
    // cents and converted once: 1234 + 1 = 1235 cents is 12.35. Every other case in this file uses
    // whole euros, which a wrongly-scaled read can still render plausibly.
    await seedSale(suite.db, venue, {
      invoiceNumber: 1,
      issuedAt: noonUtc,
      total: "12.35",
      lines: [
        {
          vatRate: "10.00",
          lineTotal: "12.34",
          name: coffeeName,
          descriptions: coffeeText,
          quantity: "1.000",
        },
        {
          vatRate: "10.00",
          lineTotal: "0.01",
          name: coffeeName,
          descriptions: coffeeText,
          quantity: "1.000",
        },
      ],
    });
    expect(await run()).toEqual([
      { name: coffeeName, quantity: "2.000", total: "12.35", variants: [] },
    ]);
  });

  it("ranks products by summed quantity desc and respects the limit, labelled with the STAFF name", async () => {
    await seedSale(suite.db, venue, {
      invoiceNumber: 1,
      issuedAt: noonUtc,
      total: "90.00",
      lines: [
        {
          vatRate: "10.00",
          lineTotal: "50.00",
          name: coffeeName,
          descriptions: coffeeText,
          quantity: "5.000",
        },
        {
          vatRate: "10.00",
          lineTotal: "30.00",
          name: toastName,
          descriptions: toastText,
          quantity: "3.000",
        },
        {
          vatRate: "10.00",
          lineTotal: "10.00",
          name: juiceName,
          descriptions: juiceText,
          quantity: "1.000",
        },
      ],
    });
    const rows = await run({ limit: 2 });
    // The staff names ("Coffee"/"Toast"), never the customer text ("Café"/"Tostada").
    expect(rows.map((r) => r.name)).toEqual([coffeeName, toastName]);
    expect(rows[0]!.quantity).toBe("5.000");
  });

  it("breaks a quantity tie between products by staff name", async () => {
    await seedSale(suite.db, venue, {
      invoiceNumber: 1,
      issuedAt: noonUtc,
      total: "30.00",
      lines: [
        {
          vatRate: "10.00",
          lineTotal: "20.00",
          name: toastName,
          descriptions: toastText,
          quantity: "2.000",
        },
        {
          vatRate: "10.00",
          lineTotal: "10.00",
          name: juiceName,
          descriptions: juiceText,
          quantity: "2.000",
        },
      ],
    });
    // "Juice" before "Toast", whichever was sold first; with `limit: 1` only "Juice" is returned.
    expect((await run()).map((r) => r.name)).toEqual([juiceName, toastName]);
    expect((await run({ limit: 1 })).map((r) => r.name)).toEqual([juiceName]);
  });

  it("collapses two sales of the same product into one summed row", async () => {
    await seedSale(suite.db, venue, {
      invoiceNumber: 1,
      issuedAt: noonUtc,
      total: "20.00",
      lines: [
        {
          vatRate: "10.00",
          lineTotal: "20.00",
          name: coffeeName,
          descriptions: coffeeText,
          quantity: "2.000",
        },
      ],
    });
    await seedSale(suite.db, venue, {
      invoiceNumber: 2,
      issuedAt: noonUtc,
      total: "20.00",
      lines: [
        {
          vatRate: "10.00",
          lineTotal: "20.00",
          name: coffeeName,
          descriptions: coffeeText,
          quantity: "2.000",
        },
      ],
    });
    const rows = await run();
    expect(rows).toHaveLength(1);
    expect(rows[0]).toEqual({ name: coffeeName, quantity: "4.000", total: "40.00", variants: [] });
  });

  it("totals quantities whose sum is wider than any one line's nine integer digits", async () => {
    // Each line fits a quantity's nine integer digits; their sum does not, and the report reads
    // it exactly rather than refusing it. Both lines are one variant, so the parent row and the
    // nested row each read the wide sum.
    const line = {
      vatRate: "10.00",
      lineTotal: "1.00",
      name: coffeeName,
      descriptions: coffeeText,
      kitchenName: "CAF",
      variantName: doubleName,
      variantDescriptions: doubleText,
      variantKitchenName: "DBL",
      quantity: "600000000.000",
    };
    await seedSale(suite.db, venue, {
      invoiceNumber: 1,
      issuedAt: noonUtc,
      total: "2.00",
      lines: [line, line],
    });
    expect(await run()).toEqual([
      {
        name: coffeeName,
        quantity: "1200000000.000",
        total: "2.00",
        variants: [{ name: doubleName, quantity: "1200000000.000", total: "2.00" }],
      },
    ]);
  });

  it("nests a product's variants under it, each labelled with its own STAFF variant name", async () => {
    await seedSale(suite.db, venue, {
      invoiceNumber: 1,
      issuedAt: noonUtc,
      total: "83.00",
      lines: [
        {
          vatRate: "10.00",
          lineTotal: "50.00",
          name: coffeeName,
          descriptions: coffeeText,
          kitchenName: "CAFE",
          variantName: doubleName,
          variantDescriptions: doubleText,
          variantKitchenName: "DBL",
          quantity: "5.000",
        },
        {
          vatRate: "10.00",
          lineTotal: "20.00",
          name: coffeeName,
          descriptions: coffeeText,
          kitchenName: "CAFE",
          variantName: singleName,
          variantDescriptions: singleText,
          variantKitchenName: "SGL",
          quantity: "2.000",
        },
        // Coffee sold as itself, with no variant: it counts in Coffee's own figures and is not a
        // nested row.
        {
          vatRate: "10.00",
          lineTotal: "3.00",
          name: coffeeName,
          descriptions: coffeeText,
          kitchenName: "CAFE",
          quantity: "1.000",
        },
        {
          vatRate: "10.00",
          lineTotal: "10.00",
          name: toastName,
          descriptions: toastText,
          quantity: "1.000",
        },
      ],
    });

    expect(await run()).toEqual([
      {
        name: coffeeName,
        quantity: "8.000",
        total: "73.00",
        variants: [
          { name: doubleName, quantity: "5.000", total: "50.00" },
          { name: singleName, quantity: "2.000", total: "20.00" },
        ],
      },
      { name: toastName, quantity: "1.000", total: "10.00", variants: [] },
    ]);
  });

  it("counts a line frozen with an empty variant name as the product itself, as a blank name falls back", async () => {
    await seedSale(suite.db, venue, {
      invoiceNumber: 1,
      issuedAt: noonUtc,
      total: "3.00",
      lines: [
        {
          vatRate: "10.00",
          lineTotal: "3.00",
          name: coffeeName,
          descriptions: coffeeText,
          variantName: "",
          quantity: "1.000",
        },
      ],
    });
    expect(await run()).toEqual([
      { name: coffeeName, quantity: "1.000", total: "3.00", variants: [] },
    ]);
  });

  describe("the wine-by-the-glass fixture", () => {
    const wineName = "Wine by the glass";
    const wineText = { es: "Vino por copas" };
    const wine125Name = "125 ml";
    const wine125Text = { es: "Copa pequeña" };
    const wine175Name = "175 ml";
    const wine175Text = { es: "Copa grande" };
    const teaName = "Tea";
    const teaText = { es: "Té" };

    beforeEach(async () => {
      await seedSale(suite.db, venue, {
        invoiceNumber: 1,
        issuedAt: noonUtc,
        total: "28.50",
        lines: [
          {
            vatRate: "10.00",
            lineTotal: "8.00",
            name: wineName,
            descriptions: wineText,
            kitchenName: "VINO",
            variantName: wine125Name,
            variantDescriptions: wine125Text,
            variantKitchenName: "V125",
            quantity: "2.000",
          },
          {
            vatRate: "10.00",
            lineTotal: "16.50",
            name: wineName,
            descriptions: wineText,
            kitchenName: "VINO",
            variantName: wine175Name,
            variantDescriptions: wine175Text,
            variantKitchenName: "V175",
            quantity: "3.000",
          },
          {
            vatRate: "10.00",
            lineTotal: "4.00",
            name: teaName,
            descriptions: teaText,
            kitchenName: "TE",
            quantity: "2.000",
          },
        ],
      });
    });

    it("rolls the variants up into their parent's row, the larger seller nested first", async () => {
      expect(await run()).toEqual([
        {
          name: wineName,
          quantity: "5.000",
          total: "24.50",
          variants: [
            { name: wine175Name, quantity: "3.000", total: "16.50" },
            { name: wine125Name, quantity: "2.000", total: "8.00" },
          ],
        },
        { name: teaName, quantity: "2.000", total: "4.00", variants: [] },
      ]);
    });

    it("counts PARENT rows against the limit, and keeps every variant of the ones returned", async () => {
      expect(await run({ limit: 1 })).toEqual([
        {
          name: wineName,
          quantity: "5.000",
          total: "24.50",
          variants: [
            { name: wine175Name, quantity: "3.000", total: "16.50" },
            { name: wine125Name, quantity: "2.000", total: "8.00" },
          ],
        },
      ]);
    });

    it("nets a correction of one variant into that variant's row and into its parent's", async () => {
      await seedSale(suite.db, venue, {
        invoiceNumber: 2,
        issuedAt: noonUtc,
        total: "-5.50",
        correctsSaleId: await seedSale(suite.db, venue, {
          invoiceNumber: 3,
          issuedAt: noonUtc,
          total: "5.50",
          lines: [
            {
              vatRate: "10.00",
              lineTotal: "5.50",
              name: wineName,
              descriptions: wineText,
              variantName: wine175Name,
              variantDescriptions: wine175Text,
              quantity: "1.000",
            },
          ],
        }),
        lines: [
          {
            vatRate: "10.00",
            lineTotal: "-5.50",
            name: wineName,
            descriptions: wineText,
            variantName: wine175Name,
            variantDescriptions: wine175Text,
            quantity: "-1.000",
          },
        ],
      });
      // One more 175 ml sold and then returned: every figure is back where it was.
      const rows = await run({ limit: 1 });
      expect(rows[0]!.quantity).toBe("5.000");
      expect(rows[0]!.total).toBe("24.50");
      expect(rows[0]!.variants).toEqual([
        { name: wine175Name, quantity: "3.000", total: "16.50" },
        { name: wine125Name, quantity: "2.000", total: "8.00" },
      ]);
    });

    it("leaves a variant line of a sale voided the same day out of both its row and its parent's", async () => {
      const voided = await seedSale(suite.db, venue, {
        invoiceNumber: 2,
        issuedAt: noonUtc,
        total: "44.00",
        lines: [
          {
            vatRate: "10.00",
            lineTotal: "44.00",
            name: wineName,
            descriptions: wineText,
            variantName: wine125Name,
            variantDescriptions: wine125Text,
            quantity: "11.000",
          },
        ],
      });
      await seedVoid(suite.db, { saleId: voided }, noonUtc);
      expect(await run({ limit: 1 })).toEqual([
        {
          name: wineName,
          quantity: "5.000",
          total: "24.50",
          variants: [
            { name: wine175Name, quantity: "3.000", total: "16.50" },
            { name: wine125Name, quantity: "2.000", total: "8.00" },
          ],
        },
      ]);
    });
  });

  it("totals a parent exactly from variant amounts a binary float cannot hold — 0.10 + 0.20 is 0.30", async () => {
    await seedSale(suite.db, venue, {
      invoiceNumber: 1,
      issuedAt: noonUtc,
      total: "0.30",
      lines: [
        {
          vatRate: "10.00",
          lineTotal: "0.10",
          name: coffeeName,
          descriptions: coffeeText,
          variantName: singleName,
          variantDescriptions: singleText,
          quantity: "1.000",
        },
        {
          vatRate: "10.00",
          lineTotal: "0.20",
          name: coffeeName,
          descriptions: coffeeText,
          variantName: doubleName,
          variantDescriptions: doubleText,
          quantity: "1.000",
        },
      ],
    });
    expect(await run()).toEqual([
      {
        name: coffeeName,
        quantity: "2.000",
        total: "0.30",
        // Equal quantities: the variants fall back to name order.
        variants: [
          { name: doubleName, quantity: "1.000", total: "0.20" },
          { name: singleName, quantity: "1.000", total: "0.10" },
        ],
      },
    ]);
  });

  it("scopes to nodeId: a line under another node in the same taxpayer is excluded", async () => {
    await seedSale(suite.db, venue, {
      invoiceNumber: 1,
      issuedAt: noonUtc,
      total: "30.00",
      lines: [
        {
          vatRate: "10.00",
          lineTotal: "30.00",
          name: coffeeName,
          descriptions: coffeeText,
          quantity: "3.000",
        },
      ],
    });
    const nodeB = await seedNodeAndSeries(suite.db);
    await seedSale(
      suite.db,
      { ...venue, nodeId: nodeB.nodeId, seriesId: nodeB.seriesId },
      {
        invoiceNumber: 1,
        issuedAt: noonUtc,
        total: "100.00",
        lines: [
          {
            vatRate: "10.00",
            lineTotal: "100.00",
            name: coffeeName,
            descriptions: coffeeText,
            quantity: "10.000",
          },
        ],
      },
    );
    // Only node A's 3.000 — never node B's 10.000. Dropping the node predicate would total 13.000.
    const rows = await run();
    expect(rows).toEqual([{ name: coffeeName, quantity: "3.000", total: "30.00", variants: [] }]);
  });

  it("aggregates across all nodes when nodeId is omitted", async () => {
    await seedSale(suite.db, venue, {
      invoiceNumber: 1,
      issuedAt: noonUtc,
      total: "30.00",
      lines: [
        {
          vatRate: "10.00",
          lineTotal: "30.00",
          name: coffeeName,
          descriptions: coffeeText,
          quantity: "3.000",
        },
      ],
    });
    const nodeB = await seedNodeAndSeries(suite.db);
    await seedSale(
      suite.db,
      { ...venue, nodeId: nodeB.nodeId, seriesId: nodeB.seriesId },
      {
        invoiceNumber: 1,
        issuedAt: noonUtc,
        total: "100.00",
        lines: [
          {
            vatRate: "10.00",
            lineTotal: "100.00",
            name: coffeeName,
            descriptions: coffeeText,
            quantity: "10.000",
          },
        ],
      },
    );
    const rows = await run({ nodeIds: undefined });
    expect(rows).toEqual([{ name: coffeeName, quantity: "13.000", total: "130.00", variants: [] }]);
  });

  it("excludes a sale voided on its own business day", async () => {
    const voided = await seedSale(suite.db, venue, {
      invoiceNumber: 1,
      issuedAt: noonUtc,
      total: "50.00",
      lines: [
        {
          vatRate: "10.00",
          lineTotal: "50.00",
          name: coffeeName,
          descriptions: coffeeText,
          quantity: "5.000",
        },
      ],
    });
    await seedVoid(suite.db, { saleId: voided }, noonUtc);
    await seedSale(suite.db, venue, {
      invoiceNumber: 2,
      issuedAt: noonUtc,
      total: "10.00",
      lines: [
        {
          vatRate: "10.00",
          lineTotal: "10.00",
          name: toastName,
          descriptions: toastText,
          quantity: "1.000",
        },
      ],
    });
    // The Coffee voided the same day is gone; only the live Toast remains.
    const rows = await run();
    expect(rows).toEqual([{ name: toastName, quantity: "1.000", total: "10.00", variants: [] }]);
  });

  it("counts a sale on its issue day and a later void as negative lines on the void's day", async () => {
    const voided = await seedSale(suite.db, venue, {
      invoiceNumber: 1,
      issuedAt: noonUtc,
      total: "50.00",
      lines: [
        {
          vatRate: "10.00",
          lineTotal: "50.00",
          name: coffeeName,
          descriptions: coffeeText,
          quantity: "5.000",
        },
      ],
    });
    await seedVoid(suite.db, { saleId: voided }, new Date("2026-08-05T10:00:00Z").toISOString());
    expect(await run()).toEqual([
      { name: coffeeName, quantity: "5.000", total: "50.00", variants: [] },
    ]);
    expect(await run({ fromBusinessDay: "2026-08-05", toBusinessDay: "2026-08-05" })).toEqual([
      { name: coffeeName, quantity: "-5.000", total: "-50.00", variants: [] },
    ]);
    expect(await run({ toBusinessDay: "2026-08-05" })).toEqual([]);
  });

  it("reverses a later void only at the voided sale's own node", async () => {
    const nodeB = await seedNodeAndSeries(suite.db);
    const voided = await seedSale(
      suite.db,
      { ...venue, nodeId: nodeB.nodeId, seriesId: nodeB.seriesId },
      {
        invoiceNumber: 1,
        issuedAt: noonUtc,
        total: "50.00",
        lines: [
          {
            vatRate: "10.00",
            lineTotal: "50.00",
            name: coffeeName,
            descriptions: coffeeText,
            quantity: "5.000",
          },
        ],
      },
    );
    await seedVoid(suite.db, { saleId: voided }, new Date("2026-08-05T10:00:00Z").toISOString());
    const voidDay = { fromBusinessDay: "2026-08-05", toBusinessDay: "2026-08-05" };
    expect(await run(voidDay)).toEqual([]);
    expect(await run({ ...voidDay, nodeIds: [nodeB.nodeId] })).toEqual([
      { name: coffeeName, quantity: "-5.000", total: "-50.00", variants: [] },
    ]);
  });

  it("nets a correction's signed quantity down into the product total", async () => {
    const original = await seedSale(suite.db, venue, {
      invoiceNumber: 1,
      issuedAt: noonUtc,
      total: "30.00",
      lines: [
        {
          vatRate: "10.00",
          lineTotal: "30.00",
          name: coffeeName,
          descriptions: coffeeText,
          quantity: "3.000",
        },
      ],
    });
    await seedSale(suite.db, venue, {
      invoiceNumber: 2,
      issuedAt: noonUtc,
      total: "-10.00",
      correctsSaleId: original,
      lines: [
        {
          vatRate: "10.00",
          lineTotal: "-10.00",
          name: coffeeName,
          descriptions: coffeeText,
          quantity: "-1.000",
        },
      ],
    });
    // 3.000 sold − 1.000 returned = 2.000 net; 30.00 − 10.00 = 20.00 net.
    const rows = await run();
    expect(rows).toEqual([{ name: coffeeName, quantity: "2.000", total: "20.00", variants: [] }]);
  });

  it("top sellers count example 1's dishes once and leave out the advance's line and the deduction line", async () => {
    // Example 1: €120 of food at 10%; Ana's €30 advance ticket A/12 (27.27 + 2.73) at 21:30, and
    // the rest's ticket at 23:00 taking A/12 off.
    const onAccount = { name: "Payment on account", descriptions: { es: "Pago a cuenta" } };
    const advance = await seedSale(suite.db, venue, {
      invoiceNumber: 12,
      issuedAt: new Date("2026-08-04T19:30:00Z").toISOString(),
      total: "30.00",
      lines: [
        {
          ...onAccount,
          vatRate: "10.00",
          lineTotal: "27.27",
          lineGross: "30.00",
          advanceRole: "payment_on_account",
        },
      ],
    });
    await seedSale(suite.db, venue, {
      invoiceNumber: 13,
      issuedAt: new Date("2026-08-04T21:00:00Z").toISOString(),
      total: "90.00",
      lines: [
        {
          vatRate: "10.00",
          lineTotal: "109.09",
          lineGross: "120.00",
          name: toastName,
          descriptions: toastText,
          quantity: "4.000",
        },
        {
          ...onAccount,
          vatRate: "10.00",
          lineTotal: "-27.27",
          lineGross: "-30.00",
          advanceRole: "deduction",
          deductsSaleId: advance,
        },
      ],
    });

    expect(await run()).toEqual([
      { name: toastName, quantity: "4.000", total: "109.09", variants: [] },
    ]);
  });

  it("counts a replaced sale once, on its own day, and a full refund of the replacement returns the dish", async () => {
    const coffee = (id: string, sign: "" | "-", correctsLineId?: string) => ({
      id,
      vatRate: "10.00",
      lineTotal: `${sign}11.00`,
      lineGross: `${sign}12.10`,
      name: coffeeName,
      descriptions: coffeeText,
      quantity: `${sign}1.000`,
      correctsLineId,
    });
    const original = await seedSale(suite.db, venue, {
      invoiceNumber: 1,
      issuedAt: noonUtc,
      total: "12.10",
      lines: [coffee(randomUUID(), "")],
    });
    const replacementLine = randomUUID();
    const replacement = await seedSale(suite.db, venue, {
      invoiceNumber: 2,
      issuedAt: new Date("2026-08-05T10:00:00Z").toISOString(),
      total: "12.10",
      correctsSaleId: original,
      replacesOriginal: true,
      lines: [coffee(replacementLine, "")],
    });
    await seedSale(suite.db, venue, {
      invoiceNumber: 3,
      issuedAt: new Date("2026-08-06T10:00:00Z").toISOString(),
      total: "-12.10",
      correctsSaleId: replacement,
      lines: [coffee(randomUUID(), "-", replacementLine)],
    });

    expect(await run()).toEqual([
      { name: coffeeName, quantity: "1.000", total: "11.00", variants: [] },
    ]);
    expect(await run({ fromBusinessDay: "2026-08-05", toBusinessDay: "2026-08-05" })).toEqual([]);
    expect(await run({ fromBusinessDay: "2026-08-06", toBusinessDay: "2026-08-06" })).toEqual([
      { name: coffeeName, quantity: "-1.000", total: "-11.00", variants: [] },
    ]);
    expect(await run({ toBusinessDay: "2026-08-06" })).toEqual([
      { name: coffeeName, quantity: "0.000", total: "0.00", variants: [] },
    ]);
  });

  it("returns a dish only with the correction that completes its line's money", async () => {
    const coffeeLine = randomUUID();
    const invoice = await seedSale(suite.db, venue, {
      invoiceNumber: 1,
      issuedAt: noonUtc,
      total: "12.10",
      lines: [
        {
          id: coffeeLine,
          vatRate: "10.00",
          lineTotal: "11.00",
          lineGross: "12.10",
          name: coffeeName,
          descriptions: coffeeText,
          quantity: "1.000",
        },
      ],
    });
    const correct = (invoiceNumber: number, minute: string, net: string, gross: string) =>
      seedSale(suite.db, venue, {
        invoiceNumber,
        issuedAt: new Date(`2026-08-04T10:${minute}:00Z`).toISOString(),
        total: `-${gross}`,
        correctsSaleId: invoice,
        lines: [
          {
            vatRate: "10.00",
            lineTotal: `-${net}`,
            lineGross: `-${gross}`,
            name: coffeeName,
            descriptions: coffeeText,
            quantity: "-1.000",
            correctsLineId: coffeeLine,
          },
        ],
      });
    await correct(2, "01", "5.50", "6.05");
    await correct(3, "02", "5.47", "6.02");

    // €12.07 of €12.10 given back: the dish still counts as sold.
    expect(await run()).toEqual([
      { name: coffeeName, quantity: "1.000", total: "0.03", variants: [] },
    ]);

    // The money is back in gross, not in net: 10.99 of 11.00.
    await correct(4, "03", "0.02", "0.03");

    expect(await run()).toEqual([
      { name: coffeeName, quantity: "0.000", total: "0.01", variants: [] },
    ]);
  });

  describe("a dish an earlier correction added to the receipt", () => {
    const addedLine = randomUUID();
    const toast = (quantity: string, net: string, gross: string) => ({
      vatRate: "10.00",
      lineTotal: net,
      lineGross: gross,
      name: toastName,
      descriptions: toastText,
      quantity,
    });
    const correct = (
      of: SaleId,
      invoiceNumber: number,
      line: ReturnType<typeof toast> & { id?: string; correctsLineId?: string },
    ) =>
      seedSale(suite.db, venue, {
        invoiceNumber,
        issuedAt: new Date(`2026-08-04T10:0${invoiceNumber}:00Z`).toISOString(),
        total: line.lineGross,
        correctsSaleId: of,
        lines: [line],
      });
    const coffee = {
      vatRate: "10.00",
      lineTotal: "11.00",
      lineGross: "12.10",
      name: coffeeName,
      descriptions: coffeeText,
    };
    const receiptWithToastAdded = async (quantity: string, net: string, gross: string) => {
      const receipt = await seedSale(suite.db, venue, {
        invoiceNumber: 1,
        issuedAt: noonUtc,
        total: "12.10",
        lines: [coffee],
      });
      await correct(receipt, 2, { ...toast(quantity, net, gross), id: addedLine });
      return receipt;
    };
    const toastSold = async () => (await run()).find(({ name }) => name === toastName);

    it("stays sold while money off it leaves some, and is returned by the correction that takes the rest", async () => {
      const receipt = await receiptWithToastAdded("1.000", "5.91", "6.50");
      await correct(receipt, 3, {
        ...toast("-1.000", "-1.82", "-2.00"),
        correctsLineId: addedLine,
      });

      expect(await toastSold()).toMatchObject({ quantity: "1.000", total: "4.09" });

      await correct(receipt, 4, {
        ...toast("-1.000", "-4.09", "-4.50"),
        correctsLineId: addedLine,
      });

      expect(await toastSold()).toMatchObject({ quantity: "0.000", total: "0.00" });
    });

    it("is returned once when the receipt was replaced between two corrections of it", async () => {
      const receipt = await receiptWithToastAdded("1.000", "5.91", "6.50");
      await correct(receipt, 3, {
        ...toast("-1.000", "-1.82", "-2.00"),
        correctsLineId: addedLine,
      });
      const replacement = await seedSale(suite.db, venue, {
        invoiceNumber: 4,
        issuedAt: new Date("2026-08-04T10:04:00Z").toISOString(),
        total: "12.10",
        correctsSaleId: receipt,
        replacesOriginal: true,
        lines: [coffee],
      });
      await correct(replacement, 5, {
        ...toast("-1.000", "-0.91", "-1.00"),
        correctsLineId: addedLine,
      });

      expect(await toastSold()).toMatchObject({ quantity: "1.000", total: "3.18" });

      await correct(replacement, 6, {
        ...toast("-1.000", "-3.18", "-3.50"),
        correctsLineId: addedLine,
      });

      expect(await toastSold()).toMatchObject({ quantity: "0.000", total: "0.00" });
    });

    it("counts two when one of three added in one row is cancelled", async () => {
      const receipt = await receiptWithToastAdded("3.000", "8.31", "9.14");
      await correct(receipt, 3, {
        ...toast("-3.000", "-2.77", "-3.05"),
        correctsLineId: addedLine,
      });

      expect(await toastSold()).toMatchObject({ quantity: "2.000", total: "5.54" });
    });

    it("accounts for each uneven cent share once and reverses the last on its void day", async () => {
      const receipt = await receiptWithToastAdded("3.000", "8.31", "9.14");
      const refund = (number: number, gross: string) =>
        correct(receipt, number, { ...toast("-3.000", "-2.77", gross), correctsLineId: addedLine });
      await refund(3, "-3.04");
      expect(await toastSold()).toMatchObject({ quantity: "2.000", total: "5.54" });
      await refund(4, "-3.05");
      expect(await toastSold()).toMatchObject({ quantity: "1.000", total: "2.77" });
      const last = await refund(5, "-3.05");
      await seedVoid(suite.db, { saleId: last }, "2026-08-05T10:00:00.000Z");
      expect(await toastSold()).toMatchObject({ quantity: "0.000", total: "0.00" });
      expect(
        await run({ fromBusinessDay: "2026-08-05", toBusinessDay: "2026-08-05" }),
      ).toMatchObject([{ quantity: "1.000", total: "2.77" }]);
    });

    it("keeps the last portion while one cent of an uneven price remains", async () => {
      const receipt = await receiptWithToastAdded("3.000", "8.31", "9.14");
      await correct(receipt, 3, {
        ...toast("-3.000", "-8.30", "-9.13"),
        correctsLineId: addedLine,
      });
      expect(await toastSold()).toMatchObject({ quantity: "1.000", total: "0.01" });
    });

    it("rounds a remaining half thousandth up for a fractional quantity", async () => {
      const receipt = await receiptWithToastAdded("1.250", "4.00", "4.40");
      await correct(receipt, 3, {
        ...toast("-1.250", "-3.00", "-3.30"),
        correctsLineId: addedLine,
      });
      expect(await toastSold()).toMatchObject({ quantity: "0.313", total: "1.00" });
    });
  });

  it("combines refunds of the receipt line and its replacement on the final refund day", async () => {
    const original = randomUUID();
    const copy = randomUUID();
    const line = {
      name: toastName,
      descriptions: toastText,
      vatRate: "10.00",
      lineGross: "6.50",
      lineTotal: "5.91",
    };
    const receipt = await seedSale(suite.db, venue, {
      invoiceNumber: 1,
      issuedAt: noonUtc,
      total: "6.50",
      lines: [{ ...line, id: original }],
    });
    await seedSale(suite.db, venue, {
      invoiceNumber: 2,
      issuedAt: "2026-08-05T10:00:00.000Z",
      total: "-2.00",
      correctsSaleId: receipt,
      lines: [
        {
          ...line,
          correctsLineId: original,
          quantity: "-1.000",
          lineGross: "-2.00",
          lineTotal: "-1.82",
        },
      ],
    });
    const replacement = await seedSale(suite.db, venue, {
      invoiceNumber: 3,
      issuedAt: "2026-08-06T10:00:00.000Z",
      total: "6.50",
      correctsSaleId: receipt,
      replacesOriginal: true,
      lines: [{ ...line, id: copy }],
    });
    await seedSale(suite.db, venue, {
      invoiceNumber: 4,
      issuedAt: "2026-08-07T10:00:00.000Z",
      total: "-4.50",
      correctsSaleId: replacement,
      lines: [
        {
          ...line,
          correctsLineId: copy,
          quantity: "-1.000",
          lineGross: "-4.50",
          lineTotal: "-4.09",
        },
      ],
    });
    const day = (date: string) => run({ fromBusinessDay: date, toBusinessDay: date });
    expect(await day(DAY)).toMatchObject([{ quantity: "1.000", total: "5.91" }]);
    expect(await day("2026-08-05")).toMatchObject([{ quantity: "0.000", total: "-1.82" }]);
    expect(await day("2026-08-06")).toEqual([]);
    expect(await day("2026-08-07")).toMatchObject([{ quantity: "-1.000", total: "-4.09" }]);
    expect(await run({ toBusinessDay: "2026-08-07" })).toMatchObject([
      { quantity: "0.000", total: "0.00" },
    ]);
  });

  it("returns a free dish once when two corrections name it", async () => {
    const coffeeLine = randomUUID();
    const invoice = await seedSale(suite.db, venue, {
      invoiceNumber: 1,
      issuedAt: noonUtc,
      total: "0.00",
      lines: [
        {
          id: coffeeLine,
          vatRate: "10.00",
          lineTotal: "0.00",
          lineGross: "0.00",
          name: coffeeName,
          descriptions: coffeeText,
          quantity: "1.000",
        },
      ],
    });
    for (const [invoiceNumber, minute] of [
      [2, "01"],
      [3, "02"],
    ] as const) {
      await seedSale(suite.db, venue, {
        invoiceNumber,
        issuedAt: new Date(`2026-08-04T10:${minute}:00Z`).toISOString(),
        total: "0.00",
        correctsSaleId: invoice,
        lines: [
          {
            vatRate: "10.00",
            lineTotal: "0.00",
            lineGross: "0.00",
            name: coffeeName,
            descriptions: coffeeText,
            quantity: "-1.000",
            correctsLineId: coffeeLine,
          },
        ],
      });
    }

    expect(await run()).toEqual([
      { name: coffeeName, quantity: "0.000", total: "0.00", variants: [] },
    ]);
  });

  it("returns only the portions of a free row each correction names, and the rest once", async () => {
    const id = randomUUID();
    const line = {
      vatRate: "10.00",
      lineTotal: "0.00",
      lineGross: "0.00",
      name: toastName,
      descriptions: toastText,
    };
    const invoice = await seedSale(suite.db, venue, {
      invoiceNumber: 1,
      issuedAt: noonUtc,
      total: "0.00",
      lines: [{ ...line, id, quantity: "3.000" }],
    });
    // The last is a whole credit, which names the row's own quantity whatever left before.
    for (const [invoiceNumber, businessDay, quantity] of [
      [2, "2026-08-05", "-1.000"],
      [3, "2026-08-06", "-1.000"],
      [4, "2026-08-07", "-3.000"],
    ] as const) {
      await seedSale(suite.db, venue, {
        invoiceNumber,
        issuedAt: `${businessDay}T10:00:00.000Z`,
        total: "0.00",
        correctsSaleId: invoice,
        lines: [{ ...line, quantity, correctsLineId: id }],
      });
    }
    const day = (date: string) => run({ fromBusinessDay: date, toBusinessDay: date });

    expect(await day(DAY)).toMatchObject([{ quantity: "3.000", total: "0.00" }]);
    for (const date of ["2026-08-05", "2026-08-06", "2026-08-07"]) {
      expect(await day(date)).toMatchObject([{ quantity: "-1.000", total: "0.00" }]);
    }
  });

  it("returns a dish with a whole-invoice credit of a line that stored no gross", async () => {
    const line = randomUUID();
    const invoice = await seedSale(suite.db, venue, {
      invoiceNumber: 1,
      issuedAt: noonUtc,
      total: "22.00",
      lines: [
        {
          id: line,
          vatRate: "10.00",
          lineTotal: "20.00",
          name: coffeeName,
          descriptions: coffeeText,
          quantity: "2.000",
        },
      ],
    });
    await seedSale(suite.db, venue, {
      invoiceNumber: 2,
      issuedAt: noonUtc,
      total: "-22.00",
      correctsSaleId: invoice,
      lines: [
        {
          vatRate: "10.00",
          lineTotal: "-20.00",
          name: coffeeName,
          descriptions: coffeeText,
          quantity: "-2.000",
          correctsLineId: line,
        },
      ],
    });

    expect(await run()).toEqual([
      { name: coffeeName, quantity: "0.000", total: "0.00", variants: [] },
    ]);
  });

  describe("voided corrections of a line", () => {
    let coffeeLine: string;
    let invoice: Awaited<ReturnType<typeof seedSale>>;
    let nextNumber: number;

    beforeEach(async () => {
      coffeeLine = randomUUID();
      nextNumber = 2;
      invoice = await seedSale(suite.db, venue, {
        invoiceNumber: 1,
        issuedAt: noonUtc,
        total: "12.10",
        lines: [
          {
            id: coffeeLine,
            vatRate: "10.00",
            lineTotal: "11.00",
            lineGross: "12.10",
            name: coffeeName,
            descriptions: coffeeText,
            quantity: "1.000",
          },
        ],
      });
    });

    const correct = (issuedAt: string, net: string, gross: string, id?: SaleId) =>
      seedSale(suite.db, venue, {
        id,
        invoiceNumber: nextNumber++,
        issuedAt,
        total: `-${gross}`,
        correctsSaleId: invoice,
        lines: [
          {
            vatRate: "10.00",
            lineTotal: `-${net}`,
            lineGross: `-${gross}`,
            name: coffeeName,
            descriptions: coffeeText,
            quantity: "-1.000",
            correctsLineId: coffeeLine,
          },
        ],
      });
    const day = (businessDay: string) => ({
      fromBusinessDay: businessDay,
      toBusinessDay: businessDay,
    });

    it("leaves out of a later correction's sum a correction voided before it", async () => {
      const first = await correct("2026-08-04T10:01:00.000Z", "5.50", "6.05");
      await seedVoid(suite.db, { saleId: first }, "2026-08-04T10:02:00.000Z");
      await correct("2026-08-04T10:03:00.000Z", "5.50", "6.05");

      // Only half the money is back: the dish is still sold.
      expect(await run()).toEqual([
        { name: coffeeName, quantity: "1.000", total: "5.50", variants: [] },
      ]);
    });

    it("reverses at a later void only the dishes the correction returned", async () => {
      const half = await correct("2026-08-04T10:01:00.000Z", "5.50", "6.05");
      await seedVoid(suite.db, { saleId: half }, "2026-08-05T10:00:00.000Z");

      expect(await run(day("2026-08-05"))).toEqual([
        { name: coffeeName, quantity: "0.000", total: "5.50", variants: [] },
      ]);
    });

    it("gives the dish back at a later void of the correction that returned it", async () => {
      const whole = await correct("2026-08-04T10:01:00.000Z", "11.00", "12.10");
      await seedVoid(suite.db, { saleId: whole }, "2026-08-05T10:00:00.000Z");

      expect(await run(day("2026-08-04"))).toEqual([
        { name: coffeeName, quantity: "0.000", total: "0.00", variants: [] },
      ]);
      expect(await run(day("2026-08-05"))).toEqual([
        { name: coffeeName, quantity: "1.000", total: "11.00", variants: [] },
      ]);
    });

    it("orders corrections issued in the same millisecond by invoice number, not sale id", async () => {
      // The second-issued correction holds the lower id, so an order by id reads it first.
      await correct(
        "2026-08-04T10:01:00.000Z",
        "5.50",
        "6.05",
        saleId("ffffffff-ffff-4fff-8fff-ffffffffffff"),
      );
      const completing = await correct(
        "2026-08-04T10:01:00.000Z",
        "5.50",
        "6.05",
        saleId("00000000-0000-4000-8000-000000000001"),
      );
      await seedVoid(suite.db, { saleId: completing }, "2026-08-05T10:00:00.000Z");

      expect(await run(day("2026-08-05"))).toEqual([
        { name: coffeeName, quantity: "1.000", total: "5.50", variants: [] },
      ]);
    });

    it("keeps a closed day's count when an earlier correction is voided after it", async () => {
      const first = await correct("2026-08-04T10:01:00.000Z", "5.50", "6.05");
      await correct("2026-08-05T10:00:00.000Z", "5.50", "6.05");
      const closed = await run(day("2026-08-05"));
      expect(closed).toEqual([
        { name: coffeeName, quantity: "-1.000", total: "-5.50", variants: [] },
      ]);

      await seedVoid(suite.db, { saleId: first }, "2026-08-06T10:00:00.000Z");

      // Reversing only the first change leaves the combined count at zero despite money kept.
      expect(await run(day("2026-08-05"))).toEqual(closed);
      expect(await run(day("2026-08-06"))).toEqual([
        { name: coffeeName, quantity: "0.000", total: "5.50", variants: [] },
      ]);
    });
  });

  it("buckets by issuance and the cutover: a 01:30-local sale is outside its calendar day", async () => {
    // 2026-08-04 01:30 Madrid = 2026-08-03T23:30Z. With a 05:00 cutover it is business day 08-03.
    await seedSale(suite.db, venue, {
      invoiceNumber: 1,
      issuedAt: new Date("2026-08-03T23:30:00Z").toISOString(),
      total: "50.00",
      lines: [
        {
          vatRate: "10.00",
          lineTotal: "50.00",
          name: coffeeName,
          descriptions: coffeeText,
          quantity: "5.000",
        },
      ],
    });
    expect(await run({ fromBusinessDay: "2026-08-04", toBusinessDay: "2026-08-04" })).toEqual([]);
    expect(await run({ fromBusinessDay: "2026-08-03", toBusinessDay: "2026-08-03" })).toEqual([
      { name: coffeeName, quantity: "5.000", total: "50.00", variants: [] },
    ]);
  });

  it("returns [] for an empty range", async () => {
    expect(await run()).toEqual([]);
  });
  it("leaves a receipt's credit and full invoice out", async () => {
    const receipt = await seedBeerAndChipsReceipt(suite.db, venue, DAY, { refundBeerOn: DAY });
    const receiptDay = await run();
    await receipt.swap("2026-08-05");
    expect(await run()).toEqual(receiptDay);
    expect(receiptDay).toEqual([
      { name: "Chips", quantity: "2.000", total: "5.45", variants: [] },
      { name: "Beer", quantity: "0.000", total: "0.00", variants: [] },
    ]);
    expect(await run({ fromBusinessDay: "2026-08-05", toBusinessDay: "2026-08-05" })).toEqual([]);
  });

  it.each([
    { gross: "3.00", net: "2.73", returned: { quantity: "-1.000", total: "-2.73" } },
    { gross: "6.00", net: "5.45", returned: { quantity: "-2.000", total: "-5.45" } },
  ] as const)(
    "counts a $gross refund of the full invoice's chips line on its day as it counts the same refund of an ordinary sale",
    async ({ gross, net, returned }) => {
      const receipt = await seedBeerAndChipsReceipt(suite.db, venue, DAY, { refundBeerOn: DAY });
      await receipt.swap("2026-08-05");
      await receipt.refundChips("2026-08-06", gross);

      const chipsLine = randomUUID();
      const ordinary = await seedSale(suite.db, venue, {
        invoiceNumber: 300,
        issuedAt: new Date("2026-08-10T10:00:00Z").toISOString(),
        total: "6.00",
        lines: [
          {
            id: chipsLine,
            name: "Chips",
            vatRate: "10.00",
            quantity: "2.000",
            lineTotal: "5.45",
            lineGross: "6.00",
          },
        ],
      });
      await seedSale(suite.db, venue, {
        invoiceNumber: 301,
        issuedAt: new Date("2026-08-11T10:00:00Z").toISOString(),
        total: `-${gross}`,
        correctsSaleId: ordinary,
        lines: [
          {
            name: "Chips",
            vatRate: "10.00",
            quantity: "-2.000",
            lineTotal: `-${net}`,
            lineGross: `-${gross}`,
            correctsLineId: chipsLine,
          },
        ],
      });

      const expected = [{ name: "Chips", ...returned, variants: [] }];
      expect(await run({ fromBusinessDay: "2026-08-06", toBusinessDay: "2026-08-06" })).toEqual(
        expected,
      );
      expect(await run({ fromBusinessDay: "2026-08-11", toBusinessDay: "2026-08-11" })).toEqual(
        expected,
      );
    },
  );
});
