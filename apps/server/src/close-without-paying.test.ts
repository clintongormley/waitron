import { eq, inArray } from "drizzle-orm";
import { beforeAll, describe, expect, it } from "vitest";
import { previewCorrectionAmounts, recordCustomerCorrection } from "@waitron/core";
import { readLiveSeriesIdTx, saleLines, taxpayer, workingOrders } from "@waitron/db";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { setTakeawayVatRate } from "@waitron/menu";
import { manifestSets, migrationOptionsFor } from "@waitron/migrations";
import {
  saleId as brandSaleId,
  seriesId as brandSeriesId,
  thousandthsToDecimal,
  type SaleId,
} from "@waitron/shared";
import { filedSharesOf, pairFiling, readBillFiling } from "./cancellation-refund-value.js";
import { comingOffReceipt } from "./close-without-paying.js";
import { AS_ADMITTED } from "./invoice-correction-legs.js";
import { BAR_SOL, fullInvoice } from "./testing/bill-invoice-fixture.js";
import { takeBillPayment } from "./testing/bill-payment-fixture.js";
import { commandFor, inTx, seatWithNoAllergies, type PartyVenue } from "./testing/party-venue.js";
import { reissue } from "./testing/reissued-receipt.js";
import { saveSetMenuDraft } from "./testing/set-menu-bill-fixture.js";
import {
  addSpecDishesToFullMenu,
  addSpecLunch,
  cancelSpecLineKeepingCharge,
  compSpecLine,
  lunchBill,
  makeSpecRowOfTwo,
  printSpecBill,
  sendSpecDishes,
  sendSpecDraft,
  setupSetMenuSpecVenue,
  specDeps,
  specRows,
  specSaleLines,
  type SpecExtra,
  type SpecLunch,
  type SpecVenue,
} from "./testing/set-menu-spec-fixture.js";
import { markServed } from "./working-order-serving.js";

let spec: SpecVenue;
let venue: PartyVenue;
let lunch: SpecLunch;
let soupOffer: string;
useVenueDb({
  migrations: migrationOptionsFor(manifestSets(), null),
  resetPerTest: false,
  timeoutMs: 60_000,
  setup: async (db) => {
    spec = await setupSetMenuSpecVenue(db);
    venue = spec.venue;
    await inTx(venue, (tx) =>
      tx.update(taxpayer).set({ taxpayerDomicile: "Calle Fiscal 8, Madrid" }),
    );
  },
});

beforeAll(async () => {
  soupOffer = (await addSpecDishesToFullMenu(spec)).Soup;
  lunch = await addSpecLunch(spec);
  await inTx(venue, async (tx) => {
    await setTakeawayVatRate(tx, venue.productId("Burger"), "10.00");
    await setTakeawayVatRate(tx, venue.productId("Water"), "21.00");
  });
});

type Bill = { partyId: string; tabId: string };

const seated = async (): Promise<Bill> =>
  seatWithNoAllergies(venue, await venue.table(crypto.randomUUID()));

/** Sends full-menu dishes, fired, to a fresh bill or `to`. */
async function sendDishes(
  lines: readonly { name: string; quantity?: string; extras?: SpecExtra[] }[],
  to?: Bill,
): Promise<Bill> {
  const bill = to ?? (await seated());
  const draft = await saveSetMenuDraft(
    venue,
    bill,
    ...lines.map(({ name, quantity = "1", extras }) => ({
      menuItemId: name === "Soup" ? soupOffer : venue.item(name),
      menuVersionId: spec.daily.versionId,
      quantity,
      ...(extras === undefined ? {} : { extras }),
    })),
  );
  await sendSpecDraft(spec, bill.partyId, draft.id, "fire");
  return bill;
}

const takeaway = (bill: Bill) =>
  inTx(venue, (tx) =>
    tx.update(workingOrders).set({ dining: "takeaway" }).where(eq(workingOrders.id, bill.tabId)),
  );

/** The bill's dish rows named `name`, in line order. */
const rowsNamed = async (bill: Bill, name: string) =>
  (await specRows(spec, bill.tabId)).filter((row) => row.name === name);

async function serve(bill: Bill, name: string, nth = 0, quantity?: string) {
  const row = (await rowsNamed(bill, name))[nth]!;
  const command = await commandFor(venue, bill.partyId);
  await inTx(venue, (tx) =>
    markServed(
      tx,
      venue.cfg,
      bill.partyId,
      [{ lineId: row.id, quantity: quantity ?? thousandthsToDecimal(row.quantity) }],
      { ...command, submissionId: crypto.randomUUID() },
    ),
  );
}

const print = async (bill: Bill): Promise<SaleId> =>
  brandSaleId((await printSpecBill(spec, bill.partyId, bill.tabId)).saleId!);

/** What comes off, with each receipt line's amount as core's own preview takes it. */
async function comingOff(bill: Bill, saleId: SaleId) {
  return inTx(venue, async (tx) => {
    const { dishes, correction } = await comingOffReceipt(tx, bill.tabId, saleId);
    const shown = dishes.map(({ dishName, quantity, amount, chargeKept }) => [
      dishName,
      quantity,
      amount,
      ...(chargeKept ? ["kept"] : []),
    ]);
    if (correction === null) return { dishes: shown, gross: null, lines: [] };
    const preview = await previewCorrectionAmounts(
      tx,
      venue.backend,
      saleId,
      venue.cfg.nodeId,
      correction,
      AS_ADMITTED,
    );
    const nameOf = new Map(
      (
        await tx
          .select({ id: saleLines.id, name: saleLines.name })
          .from(saleLines)
          .where(inArray(saleLines.id, Object.keys(correction.lineAmounts)))
      ).map(({ id, name }) => [id, name]),
    );
    expect(Object.keys(correction.lineAmounts)).toHaveLength(preview.allocations.length);
    return {
      dishes: shown,
      gross: preview.gross,
      lines: preview.allocations.map(({ saleLineId, gross }) => [nameOf.get(saleLineId), gross]),
    };
  });
}

const NOTHING = { dishes: [], gross: null, lines: [] };

describe("dishes of the full menu", () => {
  it("a portion's share of each receipt line, extras included", async () => {
    const bill = await sendDishes([
      { name: "Soup", quantity: "3", extras: [spec.bread] },
      { name: "Water" },
    ]);
    await serve(bill, "Soup");
    await serve(bill, "Water");
    const saleId = await print(bill);

    const soups = await rowsNamed(bill, "Soup");
    await inTx(venue, async (tx) => {
      const filing = await readBillFiling(tx, bill.tabId, saleId);
      expect(filing.filed.map((row) => [row.name, row.lineGross])).toEqual([
        ["Soup", 1800],
        ["Bread", 450],
        ["Water", 200],
      ]);
      const [soup, bread] = filing.filed;
      expect(soups).toHaveLength(3);
      for (const { id } of soups)
        expect(filedSharesOf(filing, pairFiling(filing), id)).toEqual([
          { rowId: soup!.id, gross: 600, setMenuPart: 0 },
          { rowId: bread!.id, gross: 150, setMenuPart: 0 },
        ]);
    });
    expect(await comingOff(bill, saleId)).toEqual({
      dishes: [
        ["Soup", "1.000", "7.50"],
        ["Soup", "1.000", "7.50"],
      ],
      gross: "15.00",
      lines: [
        ["Soup", "12.00"],
        ["Bread", "3.00"],
      ],
    });
  });

  it("takes only the unserved part of a part-served line", async () => {
    const bill = await sendDishes([{ name: "Soup", extras: [spec.bread] }]);
    const [soup] = await rowsNamed(bill, "Soup");
    await makeSpecRowOfTwo(spec, soup!.id, 1200);
    await serve(bill, "Soup", 0, "1.000");
    expect(await comingOff(bill, await print(bill))).toEqual({
      dishes: [["Soup", "1.000", "6.75"]],
      gross: "6.75",
      lines: [
        ["Soup", "6.00"],
        ["Bread", "0.75"],
      ],
    });
  });

  it("takes nothing off a bill handed over whole", async () => {
    const bill = await sendDishes([{ name: "Soup" }, { name: "Burger" }]);
    const saleId = await print(bill);
    expect((await comingOff(bill, saleId)).gross).toBe("18.00");
    await inTx(venue, (tx) =>
      tx
        .update(workingOrders)
        .set({ collectedAt: new Date().toISOString() })
        .where(eq(workingOrders.id, bill.tabId)),
    );
    expect(await comingOff(bill, saleId)).toEqual(NOTHING);
  });

  it("takes nothing off when every dish was served", async () => {
    const bill = await sendDishes([{ name: "Soup" }]);
    await serve(bill, "Soup");
    expect(await comingOff(bill, await print(bill))).toEqual(NOTHING);
  });
});

it("refuses a receipt whose lines do not match the bill's", async () => {
  const bill = await sendDishes([{ name: "Soup" }, { name: "Burger" }]);
  const other = await sendDishes([{ name: "Soup" }]);
  await print(bill);
  const saleId = await print(other);
  await expect(comingOff(bill, saleId)).rejects.toMatchObject({
    code: "sale.correction_history_unusable",
  });
});

/** Sends a Daily menu, fired: Soup with bread and Sirloin, 14.00 + 1.50 + 5.00. */
const sendDaily = (bill: Bill) =>
  sendSpecDishes(
    spec,
    bill,
    [
      { dish: "Soup", from: spec.daily, extras: [spec.bread] },
      { dish: "Sirloin", from: spec.daily },
    ],
    "fire",
  );

const DAILY_OFF = {
  dishes: [
    ["Soup", "1.000", "15.50"],
    ["Sirloin", "1.000", "5.00"],
  ],
  gross: "20.50",
  lines: [
    ["Bread", "1.50"],
    ["Sirloin", "5.00"],
    ["Daily menu", "14.00"],
  ],
};

describe("a set menu", () => {
  it("a set menu, one dish served, then none", async () => {
    const bill = await seated();
    await sendDaily(bill);
    await sendDishes([{ name: "Burger" }], bill);
    await serve(bill, "Soup");
    expect(await comingOff(bill, await print(bill))).toEqual({
      dishes: [
        ["Sirloin", "1.000", "0.00", "kept"],
        ["Burger", "1.000", "12.00"],
      ],
      gross: "12.00",
      lines: [["Burger", "12.00"]],
    });

    const none = await seated();
    await sendDaily(none);
    await sendDishes([{ name: "Burger" }], none);
    await serve(none, "Burger");
    expect(await comingOff(none, await print(none))).toEqual(DAILY_OFF);
  });

  it("files nothing when only dishes of a set menu that stays come off", async () => {
    const bill = await seated();
    await sendDaily(bill);
    await serve(bill, "Sirloin");
    expect(await comingOff(bill, await print(bill))).toEqual({
      dishes: [["Soup", "1.000", "0.00", "kept"]],
      gross: null,
      lines: [],
    });
  });

  it("stays whole when one of its dishes was cancelled with its charge kept", async () => {
    const bill = await seated();
    await sendDaily(bill);
    await cancelSpecLineKeepingCharge(spec, bill.tabId, (await rowsNamed(bill, "Soup"))[0]!.id);
    expect(await comingOff(bill, await print(bill))).toEqual({
      dishes: [["Sirloin", "1.000", "0.00", "kept"]],
      gross: null,
      lines: [],
    });
  });

  it("a set menu divided between VAT rates comes off whole", async () => {
    const bill = await lunchBill(spec, lunch, lunch.versionId, [], [spec.bread]);
    await sendDishes([{ name: "Burger" }], bill);
    await serve(bill, "Burger");
    expect(await comingOff(bill, await print(bill))).toEqual({
      dishes: [
        ["Soup", "1.000", "15.50"],
        ["Hake", "1.000", "0.00"],
        ["Lemonade", "1.000", "0.00"],
      ],
      gross: "15.50",
      lines: [
        ["Soup", "3.29"],
        ["Bread", "1.50"],
        ["Hake", "8.79"],
        ["Lemonade", "1.92"],
      ],
    });
  });

  it("comes off a receipt that takes off a payment on account", async () => {
    const bill = await seated();
    await sendDaily(bill);
    await sendDishes([{ name: "Burger" }], bill);
    await serve(bill, "Burger");
    await takeBillPayment(
      specDeps(spec),
      venue.cfg,
      bill.tabId,
      {
        submissionId: crypto.randomUUID(),
        kind: "contribution",
        amount: "5.00",
        method: "cash",
        tendered: "5.00",
        applied: "5.00",
        tip: "0.00",
        ownReceipt: true,
      },
      venue.operator,
    );
    const saleId = await print(bill);
    expect((await specSaleLines(spec, bill.tabId)).map(({ advanceRole }) => advanceRole)).toContain(
      "deduction",
    );
    expect(await comingOff(bill, saleId)).toEqual(DAILY_OFF);
  });
});

describe("a dish given free that holds part of the price", () => {
  /** Burgers at 12.00 and a free Water (2.00), taken away at 10% and 21%. */
  async function freeWater(burgers = "1") {
    const bill = await seated();
    await takeaway(bill);
    await sendDishes([{ name: "Burger", quantity: burgers }, { name: "Water" }], bill);
    await compSpecLine(spec, bill.tabId, (await rowsNamed(bill, "Water"))[0]!.id);
    return bill;
  }

  it("a free dish takes nothing off while a paid dish stays", async () => {
    const bill = await freeWater();
    await serve(bill, "Burger");
    const saleId = await print(bill);
    expect((await specSaleLines(spec, bill.tabId)).map(({ lineGross }) => lineGross)).toEqual([
      1029, 171,
    ]);
    expect(await comingOff(bill, saleId)).toEqual({
      dishes: [["Water", "1.000", "0.00"]],
      gross: null,
      lines: [],
    });
  });

  it("takes the whole receipt off when every paid dish comes off, the free one served or not", async () => {
    const lines = [
      ["Burger", "10.29"],
      ["Water", "1.71"],
    ];
    const served = await freeWater();
    await serve(served, "Water");
    expect(await comingOff(served, await print(served))).toEqual({
      dishes: [["Burger", "1.000", "12.00"]],
      gross: "12.00",
      lines,
    });
    const none = await freeWater();
    expect(await comingOff(none, await print(none))).toEqual({
      dishes: [
        ["Burger", "1.000", "10.29"],
        ["Water", "1.000", "1.71"],
      ],
      gross: "12.00",
      lines,
    });
  });

  it("takes the whole receipt off when the only thing paid for is a set menu coming off", async () => {
    const bill = await lunchBill(spec, lunch);
    await sendDishes([{ name: "Water" }], bill);
    await compSpecLine(spec, bill.tabId, (await rowsNamed(bill, "Water"))[0]!.id);
    await serve(bill, "Water");
    expect(await comingOff(bill, await print(bill))).toEqual({
      dishes: [
        ["Soup", "1.000", "14.00"],
        ["Hake", "1.000", "0.00"],
        ["Lemonade", "1.000", "0.00"],
      ],
      gross: "14.00",
      lines: [
        ["Soup", "2.88"],
        ["Hake", "7.69"],
        ["Lemonade", "1.68"],
        ["Water", "1.75"],
      ],
    });
  });

  it("counts a paid dish cancelled with its charge kept as staying", async () => {
    const bill = await freeWater("4");
    await cancelSpecLineKeepingCharge(spec, bill.tabId, (await rowsNamed(bill, "Burger"))[0]!.id);
    // The receipt files 46.08 for the four burgers and 1.92 for the water.
    expect(await comingOff(bill, await print(bill))).toEqual({
      dishes: [
        ["Burger", "1.000", "11.52"],
        ["Burger", "1.000", "11.52"],
        ["Burger", "1.000", "11.52"],
        ["Water", "1.000", "0.00"],
      ],
      gross: "34.56",
      lines: [["Burger", "34.56"]],
    });
  });

  it("a divided set menu given free takes nothing off while a paid dish stays", async () => {
    const bill = await lunchBill(spec, lunch);
    await sendDishes([{ name: "Burger" }], bill);
    await compSpecLine(spec, bill.tabId, (await rowsNamed(bill, "Lunch menu"))[0]!.id);
    await serve(bill, "Burger");
    const saleId = await print(bill);
    const parts = (await specSaleLines(spec, bill.tabId)).map((row) => row.setMenuPart ?? 0);
    expect(Math.max(...parts)).toBeGreaterThan(0);
    expect(await comingOff(bill, saleId)).toEqual({
      dishes: [
        ["Soup", "1.000", "0.00"],
        ["Hake", "1.000", "0.00"],
        ["Lemonade", "1.000", "0.00"],
      ],
      gross: null,
      lines: [],
    });
  });
});

describe("an invoice changed since", () => {
  const SOUP_OFF = {
    dishes: [["Soup", "1.000", "7.50"]],
    gross: "7.50",
    lines: [
      ["Soup", "6.00"],
      ["Bread", "1.50"],
    ],
  };
  const soupAndBurger = async () => {
    const bill = await sendDishes([{ name: "Soup", extras: [spec.bread] }, { name: "Burger" }]);
    await serve(bill, "Burger");
    return bill;
  };

  it("an invoice corrected for its customer", async () => {
    const bill = await soupAndBurger();
    await fullInvoice(venue, bill.tabId, BAR_SOL);
    const saleId = await print(bill);
    await inTx(venue, async (tx) =>
      recordCustomerCorrection(tx, venue.backend, {
        origin: venue.cfg.origin,
        operationDescription: "Restaurante",
        nodeId: venue.cfg.nodeId,
        seriesId: brandSeriesId(await readLiveSeriesIdTx(tx, venue.cfg.nodeId, "full_corrective")),
        correctsSaleId: saleId,
        counterparty: {
          taxId: BAR_SOL.taxId,
          legalName: BAR_SOL.legalName,
          countryCode: BAR_SOL.countryCode,
        },
        recipientAddress: "6 Sea Road, 28013 Madrid, Madrid",
        authz: { sessionId: venue.operator.sessionId },
        clock: venue.clock,
      }),
    );
    expect(await comingOff(bill, saleId)).toEqual(SOUP_OFF);
  });

  it("a receipt made a full invoice takes the amounts off the full invoice's lines", async () => {
    const bill = await soupAndBurger();
    const saleId = await print(bill);
    const seriesId = brandSeriesId(
      await inTx(venue, (tx) => readLiveSeriesIdTx(tx, venue.cfg.nodeId, "standard")),
    );
    const { invoiceSaleId } = await reissue(
      { ...venue, seriesId, operatorId: venue.operator.personId },
      saleId,
    );
    expect(await comingOff(bill, saleId)).toEqual(SOUP_OFF);
    const { correction } = await inTx(venue, (tx) => comingOffReceipt(tx, bill.tabId, saleId));
    const invoice = await specSaleLines(spec, bill.tabId, invoiceSaleId);
    expect(correction!.lineAmounts).toEqual({ [invoice[0]!.id]: 600, [invoice[1]!.id]: 150 });
  });
});
