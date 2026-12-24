import { randomUUID } from "node:crypto";
import { and, eq, max, sql } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import {
  deletePendingDiscounts,
  readPendingDiscounts,
  recordDiscountTakenOff,
} from "@waitron/adjustments";
import type { RecordSaleLine } from "@waitron/core";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { manifestSets, migrationOptionsFor } from "@waitron/migrations";
import {
  invoiceCorrections,
  persons,
  saleLines,
  sales,
  workingOrderLines,
  workingOrders,
} from "@waitron/db";
import type { VatBreakdownLine } from "@waitron/fiscal";
import { loginWithPin } from "@waitron/identity";
import { setTakeawayVatRate } from "@waitron/menu";
import { decimal, saleId as brandSaleId } from "@waitron/shared";
import {
  correctiveRecordsOf,
  filedInvoiceOf,
  filedInvoicesOf,
} from "@waitron/fiscal-verifactu/test/invoice-records.js";
import { readRestatedInvoice } from "./restated-invoice.js";
import { takeBillPayment } from "./testing/bill-payment-fixture.js";
import { addTabRound } from "./testing/order-writer-fixture.js";
import { split as moveToNewBill, seatWithNoAllergies } from "./testing/party-venue.js";
import {
  reopenBills,
  setupReopenVenue,
  type ReopenVenue,
  type ShownLine,
} from "./testing/reopened-bill-venue.js";
import { saveSetMenuDraft } from "./testing/set-menu-bill-fixture.js";
import { readTransactionReceipt } from "./transaction-receipt.js";
import {
  addSpecDishesToFullMenu,
  addSpecLunch,
  lunchBill,
  sendSpecDraft,
  specDeps,
  type SpecLunch,
} from "./testing/set-menu-spec-fixture.js";
import "./errors.js";

let current: ReopenVenue;
useVenueDb({
  resetPerTest: false,
  migrations: migrationOptionsFor(manifestSets(), null),
  timeoutMs: 60_000,
  setup: async (db) => {
    current = await setupReopenVenue(db);
  },
});

const bills = reopenBills(() => current);
let addedLunch: SpecLunch | undefined;
/** The Lunch menu, added once: the venue is kept between cases. */
async function lunchMenu(): Promise<SpecLunch> {
  return (addedLunch ??= await addSpecLunch(current.spec));
}
const {
  add,
  change,
  close,
  corrective,
  discount,
  linesOfBill,
  pricedNow,
  print,
  reopen,
  run,
  takeOff,
  taken,
} = bills;

/** A reopened bill of a Rice pot (11.00) and a House wine (5.50), 16.50 at 10%. */
async function reopenedRiceAndWine() {
  const { billId } = await taken("Rice pot", "House wine");
  const receiptId = await print(billId);
  await reopen(billId);
  return { billId, receiptId };
}

/** Writes `values` on the bill's line `lineId`. */
function setLine(lineId: string, values: Partial<typeof workingOrderLines.$inferInsert>) {
  return run((tx) =>
    tx.update(workingOrderLines).set(values).where(eq(workingOrderLines.id, lineId)),
  );
}

/** Takes every discount the bill holds off it, as Remove does. */
function removeDiscounts(billId: string) {
  return run(async (tx) => {
    for (const held of await readPendingDiscounts(tx, [billId])) {
      await deletePendingDiscounts(tx, [held.id]);
      await recordDiscountTakenOff(tx, billId, held, current.spec.venue.operator.personId, null);
    }
  });
}

/** The bill's line of the dish named `name`. */
async function dishOf(billId: string, name: string) {
  return (await linesOfBill(billId)).find((line) => line.name === name)!;
}

/** Closes the bill, its one corrective restating `restates` at the figures the bill prices at. */
async function closedRestating(billId: string, restates: string) {
  const { saleId, priced } = await close(billId);
  const filed = await corrective(saleId!);
  expect(filed.restates).toBe(restates);
  expect(filed.restated).toEqual(priced);
  return { ...filed, saleId: saleId! };
}

function line(
  name: string,
  quantity: string,
  rate: string,
  base: string,
  gross: string,
  names: Partial<Pick<ShownLine, "of" | "dishes" | "under">> = {},
): ShownLine {
  return { name, quantity, rate, base, gross, of: null, dishes: [], under: null, ...names };
}

const UNCHANGED = { changed: false, total: "0.00", lines: [], split: [] };
const COFFEE = {
  name: "Coffee",
  quantity: "1",
  unitPrice: "2.00",
  lineTotal: "2.00",
  lineGross: "2.20",
  correctsLineId: null,
};
const ESPRESSO = line("Espresso", "1", "21.00", "1.82", "2.20", { dishes: ["Espresso"] });

describe("a bill with nothing changed since its last close", () => {
  it("has no change when only reopened", async () => {
    const { billId, receiptId } = await reopenedRiceAndWine();
    expect(await change(billId)).toEqual({ ...UNCHANGED, correctsSaleId: receiptId });
    expect((await close(billId)).saleId).toBeNull();
  });

  it("has no change when reopened after an earlier reopening added a dish", async () => {
    const { billId, receiptId } = await reopenedRiceAndWine();
    await add(billId, "Espresso");
    await closedRestating(billId, receiptId);
    await reopen(billId);
    expect(await change(billId)).toEqual({ ...UNCHANGED, correctsSaleId: receiptId });
  });

  it("has no change when reopened after an earlier reopening discounted a dish", async () => {
    const { billId, receiptId } = await reopenedRiceAndWine();
    await discount(billId, "House wine");
    await closedRestating(billId, receiptId);
    await reopen(billId);
    expect(await change(billId)).toEqual({ ...UNCHANGED, correctsSaleId: receiptId });
  });

  it("has no change after a correction took an added coffee off on a line naming its row", async () => {
    const { billId } = await taken("Rice pot");
    const receiptId = await print(billId);
    const added = await correctAsAdmin(receiptId, COFFEE);
    const off = await correctAsAdmin(
      receiptId,
      {
        ...COFFEE,
        quantity: "-1",
        lineTotal: "-2.00",
        lineGross: "-2.20",
        correctsLineId: await receiptRow(added, "Coffee"),
      },
      [{ rate: decimal("10.00"), base: decimal("-2.00"), tax: decimal("-0.20") }],
    );
    expect(await printedOf(off)).toEqual({ rows: [["Rice pot", "0.00", "0.00"]], reductions: [] });
    await reopen(billId);
    expect(await change(billId)).toEqual({ ...UNCHANGED, correctsSaleId: receiptId });
  });
});

describe("a dish lowered or taken off", () => {
  it("files a 100% discount as one substitution of the receipt, naming the receipt's row", async () => {
    const { billId, receiptId } = await reopenedRiceAndWine();
    await discount(billId, "House wine");
    const filed = await closedRestating(billId, receiptId);
    expect(filed).toMatchObject({
      total: "-5.50",
      lines: [line("House wine", "-1", "10.00", "-5.00", "-5.50", { of: "House wine" })],
      restated: { total: "11.00", split: [["10.00", "10.00", "1.00"]] },
    });
  });

  it("takes two of three coffees off the receipt's one row of three", async () => {
    const { billId } = await taken("Rice pot", ["Cortado", "3"]);
    const receiptId = await print(billId);
    await reopen(billId);
    const cortados = (await linesOfBill(billId)).filter((row) => row.name === "Cortado");
    expect(cortados).toHaveLength(3);
    await takeOff(cortados[1]!.id, cortados[2]!.id);
    expect(await closedRestating(billId, receiptId)).toMatchObject({
      total: "-4.40",
      lines: [line("Cortado", "-3", "10.00", "-4.00", "-4.40", { of: "Cortado" })],
      restated: { total: "13.20", split: [["10.00", "12.00", "1.20"]] },
    });
  });

  it("takes the third of three coffees off what the last reopening left of their row", async () => {
    const { billId } = await taken("Rice pot", ["Cortado", "3"]);
    const receiptId = await print(billId);
    await reopen(billId);
    const cortados = (await linesOfBill(billId)).filter((row) => row.name === "Cortado");
    await takeOff(cortados[0]!.id);
    const first = await closedRestating(billId, receiptId);
    await reopen(billId);
    await takeOff(cortados[1]!.id);
    expect(await closedRestating(billId, first.saleId)).toMatchObject({
      total: "-2.20",
      lines: [line("Cortado", "-3", "10.00", "-2.00", "-2.20", { of: "Cortado" })],
      restated: { total: "13.20", split: [["10.00", "12.00", "1.20"]] },
    });
  });

  it("prices a whole-bill discount given while the bill was reopened", async () => {
    const { billId, receiptId } = await reopenedRiceAndWine();
    await discount(billId, null);
    expect(await closedRestating(billId, receiptId)).toMatchObject({
      total: "-1.65",
      lines: [
        line("Rice pot", "-1", "10.00", "-1.00", "-1.10", { of: "Rice pot" }),
        line("House wine", "-1", "10.00", "-0.50", "-0.55", { of: "House wine" }),
      ],
      restated: { total: "14.85", split: [["10.00", "13.50", "1.35"]] },
    });
  });
});

describe("a dish added or raised", () => {
  it("files a coffee added at 21% as a line naming no row, linked to its dish", async () => {
    const { billId, receiptId } = await reopenedRiceAndWine();
    await add(billId, "Espresso");
    expect(await closedRestating(billId, receiptId)).toMatchObject({
      total: "2.20",
      lines: [ESPRESSO],
      restated: {
        total: "18.70",
        split: [
          ["10.00", "15.00", "1.50"],
          ["21.00", "1.82", "0.38"],
        ],
      },
    });
  });

  it("files a discount and then an added dish as two substitutions, the second of the first", async () => {
    const { billId, receiptId } = await reopenedRiceAndWine();
    await discount(billId, "House wine");
    const first = await closedRestating(billId, receiptId);
    await reopen(billId);
    await add(billId, "Cortado");
    expect(await closedRestating(billId, first.saleId)).toMatchObject({
      corrects: receiptId,
      total: "2.20",
      lines: [line("Cortado", "1", "10.00", "2.00", "2.20", { dishes: ["Cortado"] })],
      restated: { total: "13.20", split: [["10.00", "12.00", "1.20"]] },
    });
  });

  it("lowers in the second reopening a coffee the first one added, naming the row it added", async () => {
    const { billId, receiptId } = await reopenedRiceAndWine();
    await add(billId, "Espresso");
    const first = await closedRestating(billId, receiptId);
    await reopen(billId);
    const espresso = await dishOf(billId, "Espresso");
    await setLine(espresso.id, { unitPriceGross: 120, lineTotal: 120 });

    const second = await closedRestating(billId, first.saleId);

    expect(second).toMatchObject({
      corrects: receiptId,
      total: "-1.00",
      lines: [line("Espresso", "-1", "21.00", "-0.83", "-1.00", { of: "Espresso" })],
      restated: {
        total: "17.70",
        split: [
          ["10.00", "15.00", "1.50"],
          ["21.00", "0.99", "0.21"],
        ],
      },
    });
    expect(await namedBy(second.saleId)).toEqual([await receiptRow(first.saleId, "Espresso")]);
    await reopen(billId);
    expect(await change(billId)).toEqual({ ...UNCHANGED, correctsSaleId: receiptId });
  });

  it("takes off in the second reopening a coffee the first one added, naming its row", async () => {
    const { billId, receiptId } = await reopenedRiceAndWine();
    await add(billId, "Espresso");
    const first = await closedRestating(billId, receiptId);
    await reopen(billId);
    await takeOff((await dishOf(billId, "Espresso")).id);
    const second = await closedRestating(billId, first.saleId);
    expect(second).toMatchObject({
      total: "-2.20",
      lines: [line("Espresso", "-1", "21.00", "-1.82", "-2.20", { of: "Espresso" })],
      restated: { total: "16.50", split: [["10.00", "15.00", "1.50"]] },
    });
    const printed = await run(async (tx) => {
      const [sale] = await tx.select().from(sales).where(eq(sales.id, second.saleId));
      return readRestatedInvoice(tx, sale!);
    });
    expect(printed!.rows.map((row) => row.line.name)).toEqual(["Rice pot", "House wine"]);
    expect(printed!.reductions).toEqual([]);
  });

  it("takes two of three coffees an earlier reopening added off their own row", async () => {
    const { billId, receiptId } = await reopenedRiceAndWine();
    await add(billId, ["Espresso", "3"]);
    const first = await closedRestating(billId, receiptId);
    expect(first.lines).toEqual([
      line("Espresso", "3", "21.00", "5.45", "6.60", {
        dishes: ["Espresso", "Espresso", "Espresso"],
      }),
    ]);
    await reopen(billId);
    const added = (await linesOfBill(billId)).filter((row) => row.name === "Espresso");
    await takeOff(added[0]!.id, added[2]!.id);
    expect(await closedRestating(billId, first.saleId)).toMatchObject({
      total: "-4.40",
      lines: [line("Espresso", "-3", "21.00", "-3.63", "-4.40", { of: "Espresso" })],
      restated: { total: "18.70" },
    });
  });

  it("charges back a discount taken off, first off the line that charged it back", async () => {
    const { billId, receiptId } = await reopenedRiceAndWine();
    await discount(billId, "House wine");
    const first = await closedRestating(billId, receiptId);
    const wine = await dishOf(billId, "House wine");
    const priceWineAt = (cents: number) =>
      run((tx) =>
        tx
          .update(workingOrderLines)
          .set({ unitPriceGross: cents, lineTotal: cents })
          .where(eq(workingOrderLines.id, wine.id)),
      );

    await reopen(billId);
    await removeDiscounts(billId);
    await priceWineAt(330);
    const second = await closedRestating(billId, first.saleId);
    expect(second.lines).toEqual([
      line("House wine", "1", "10.00", "3.00", "3.30", { dishes: ["House wine"] }),
    ]);

    await reopen(billId);
    await priceWineAt(550);
    const third = await closedRestating(billId, second.saleId);
    expect(third.lines).toEqual([
      line("House wine", "1", "10.00", "2.00", "2.20", { dishes: ["House wine"] }),
    ]);

    await reopen(billId);
    await priceWineAt(110);
    const fourth = await closedRestating(billId, third.saleId);
    expect(fourth).toMatchObject({
      lines: [
        line("House wine", "-1", "10.00", "-3.00", "-3.30", { of: "House wine" }),
        line("House wine", "-1", "10.00", "-1.00", "-1.10", { of: "House wine" }),
      ],
      restated: { total: "12.10", split: [["10.00", "11.00", "1.10"]] },
    });
    expect(await namedBy(fourth.saleId)).toEqual([
      await receiptRow(second.saleId, "House wine"),
      await receiptRow(third.saleId, "House wine"),
    ]);
  });

  it("keeps the unit's code on a line taken off its row, and gives a price difference none", async () => {
    const { billId } = await taken("House wine");
    const wine = await dishOf(billId, "House wine");
    await setLine(wine.id, { unitName: { "es-ES": "ml" }, unitPrecision: 0, hardwareUnit: "ml" });
    const receiptId = await print(billId);

    await reopen(billId);
    await setLine(wine.id, { unitPriceGross: 330, lineTotal: 330 });
    const lowered = await closedRestating(billId, receiptId);
    await reopen(billId);
    await setLine(wine.id, { unitPriceGross: 660, lineTotal: 660 });
    const raised = await closedRestating(billId, lowered.saleId);

    const soldIn = (saleId: string) =>
      run((tx) =>
        tx
          .select({ gross: saleLines.lineGross, code: saleLines.hardwareUnit })
          .from(saleLines)
          .where(eq(saleLines.saleId, saleId)),
      );
    expect(await soldIn(receiptId)).toEqual([{ gross: 550, code: "ml" }]);
    expect(await soldIn(lowered.saleId)).toEqual([{ gross: -220, code: "ml" }]);
    expect(await soldIn(raised.saleId)).toEqual([{ gross: 330, code: null }]);
  });

  it("files one dish swapped for another at the same price and rate", async () => {
    const { billId, receiptId } = await reopenedRiceAndWine();
    await takeOff((await dishOf(billId, "House wine")).id);
    await add(billId, "Toast");
    expect(await closedRestating(billId, receiptId)).toMatchObject({
      total: "0.00",
      lines: [
        line("House wine", "-1", "10.00", "-5.00", "-5.50", { of: "House wine" }),
        line("Toast", "1", "10.00", "5.00", "5.50", { dishes: ["Toast"] }),
      ],
      restated: { total: "16.50", split: [["10.00", "15.00", "1.50"]] },
    });
  });
});

describe("rows filed from several rates", () => {
  it("moves a free item's share with the bill", async () => {
    const { billId } = await taken("Rice pot", "Espresso");
    await discount(billId, "Espresso");
    const receiptId = await print(billId);
    await reopen(billId);
    await add(billId, "Toast");
    // 16.50 shared by menu price over 11.00, 2.20 and 5.50; the receipt shared 11.00 as 9.17 and 1.83.
    expect(await closedRestating(billId, receiptId)).toMatchObject({
      total: "5.50",
      lines: [
        line("Rice pot", "1", "10.00", "0.49", "0.54", { dishes: ["Rice pot"] }),
        line("Espresso", "1", "21.00", "0.09", "0.11", { dishes: ["Espresso"] }),
        line("Toast", "1", "10.00", "4.41", "4.85", { dishes: ["Toast"] }),
      ],
      restated: {
        total: "16.50",
        split: [
          ["10.00", "13.24", "1.32"],
          ["21.00", "1.60", "0.34"],
        ],
      },
    });
  });

  it("adds a free item at its share of the bill", async () => {
    const { billId } = await taken("Rice pot");
    const receiptId = await print(billId);
    await reopen(billId);
    await add(billId, "Espresso");
    await discount(billId, "Espresso");
    expect(await closedRestating(billId, receiptId)).toMatchObject({
      total: "0.00",
      lines: [
        line("Rice pot", "-1", "10.00", "-1.66", "-1.83", { of: "Rice pot" }),
        line("Espresso", "1", "21.00", "1.51", "1.83", { dishes: ["Espresso"] }),
      ],
      restated: {
        total: "11.00",
        split: [
          ["10.00", "8.34", "0.83"],
          ["21.00", "1.51", "0.32"],
        ],
      },
    });
  });

  it("takes a set menu's course off, charging the rest at their own prices", async () => {
    const lunch = await lunchMenu();
    const { partyId, tabId: billId } = await lunchBill(current.spec, lunch);
    const receiptId = await print(billId);
    await reopen(billId);
    const lemonade = await dishOf(billId, "Lemonade");
    await moveToNewBill(current.spec.venue, partyId, billId, [lemonade.lineNo]);
    // The 14.00 menu was divided 3.29, 8.79 and 1.92 while the Lemonade's 21% was on the bill.
    const first = await closedRestating(billId, receiptId);
    expect(first).toMatchObject({
      total: "0.00",
      lines: [
        line("Soup", "-1", "10.00", "-2.99", "-3.29", { of: "Soup" }),
        line("Hake", "-1", "10.00", "-7.99", "-8.79", { of: "Hake" }),
        line("Lemonade", "-1", "21.00", "-1.59", "-1.92", { of: "Lemonade" }),
        line("Lunch menu", "1", "10.00", "12.73", "14.00"),
      ],
      restated: { total: "14.00", split: [["10.00", "12.73", "1.27"]] },
    });

    await reopen(billId);
    expect(await change(billId)).toEqual({ ...UNCHANGED, correctsSaleId: receiptId });
    const hake = await dishOf(billId, "Hake");
    await moveToNewBill(current.spec.venue, partyId, billId, [hake.lineNo]);
    expect((await linesOfBill(billId)).map((row) => row.name)).toEqual(["Soup"]);
    expect(await closedRestating(billId, first.saleId)).toMatchObject({
      total: "-8.00",
      lines: [
        line("Lunch menu", "-1", "10.00", "-12.73", "-14.00", { of: "Lunch menu" }),
        line("Soup", "1", "10.00", "5.45", "6.00", { dishes: ["Soup"] }),
      ],
      restated: { total: "6.00", split: [["10.00", "5.45", "0.55"]] },
    });
  });
});

describe("a set-menu dish leaving at an unchanged price", () => {
  let ordinary: Awaited<ReturnType<typeof addSpecDishesToFullMenu>> | undefined;
  /** A printed bill of a Soup and a Hake from the full menu, one 14.00 set menu, reopened. */
  async function reopenedDaily() {
    ordinary ??= await addSpecDishesToFullMenu(current.spec);
    const venue = current.spec.venue;
    const { partyId, tabId: billId } = await seatWithNoAllergies(
      venue,
      await venue.table(randomUUID()),
    );
    await run((tx) =>
      addTabRound(tx, venue.cfg, billId, [
        { menuItemId: ordinary!.Soup, quantity: "1" },
        { menuItemId: ordinary!.Hake, quantity: "1" },
      ]),
    );
    const receiptId = await print(billId);
    await reopen(billId);
    return { partyId, billId, receiptId };
  }
  const SOUP_LEFT = line("Soup", "-1", "10.00", "0.00", "0.00", { of: "Soup" });
  const ZERO_AT_10 = [{ rate: decimal("10.00"), base: decimal("0.00"), tax: decimal("0.00") }];

  it("names the Soup row, charged 0.00, by a 0.00 line when the Soup moves off", async () => {
    const { partyId, billId, receiptId } = await reopenedDaily();
    await moveToNewBill(current.spec.venue, partyId, billId, [
      (await dishOf(billId, "Soup")).lineNo,
    ]);

    expect(await change(billId)).toEqual({
      changed: true,
      correctsSaleId: receiptId,
      total: "0.00",
      lines: [SOUP_LEFT],
      split: ZERO_AT_10,
    });
    expect(await closedRestating(billId, receiptId)).toMatchObject({
      total: "0.00",
      lines: [SOUP_LEFT],
      restated: { total: "14.00", split: [["10.00", "12.73", "1.27"]] },
    });
  });

  it("files nothing at a later reopening left unchanged", async () => {
    const { partyId, billId, receiptId } = await reopenedDaily();
    await moveToNewBill(current.spec.venue, partyId, billId, [
      (await dishOf(billId, "Soup")).lineNo,
    ]);
    await closedRestating(billId, receiptId);
    await reopen(billId);

    expect(await change(billId)).toEqual({ ...UNCHANGED, correctsSaleId: receiptId });
    expect((await close(billId)).saleId).toBeNull();
  });

  it("files the 0.00 line by differences after an earlier correction by differences", async () => {
    const { partyId, billId, receiptId } = await reopenedDaily();
    expect((await close(billId)).saleId).toBeNull();
    // The set menu charged twice over and then once again: a line raising a receipt row is one core
    // files by differences, and so is every correction after it.
    // The set menu's own row: the Daily, or the Lunch menu once an earlier case has added it.
    const [menu] = await run((tx) =>
      tx
        .select({ id: saleLines.id, name: saleLines.name })
        .from(saleLines)
        .where(and(eq(saleLines.saleId, receiptId), eq(saleLines.lineGross, 1400))),
    );
    const of = { name: menu!.name, correctsLineId: menu!.id };
    const earlierId = await correctAsAdmin(receiptId, {
      ...of,
      quantity: "1",
      unitPrice: "12.73",
      lineTotal: "12.73",
      lineGross: "14.00",
    });
    const laterId = await correctAsAdmin(
      receiptId,
      { ...of, quantity: "-1", unitPrice: "12.73", lineTotal: "-12.73", lineGross: "-14.00" },
      [{ rate: decimal("10.00"), base: decimal("-12.73"), tax: decimal("-1.27") }],
    );
    expect([(await corrective(earlierId)).restates, (await corrective(laterId)).restates]).toEqual([
      null,
      null,
    ]);
    await reopen(billId);
    await moveToNewBill(current.spec.venue, partyId, billId, [
      (await dishOf(billId, "Soup")).lineNo,
    ]);

    const { saleId } = await close(billId);
    expect(await corrective(saleId!)).toEqual({
      restates: null,
      corrects: receiptId,
      total: "0.00",
      restated: null,
      lines: [SOUP_LEFT],
    });
    // The 0/0 group is the record's Desglose: an R5 "I" of all zeros.
    expect(
      current.spec.venue.db.all(sql`select desglose, importe_total as total
        from verifactu_records where sale_id = ${saleId}`),
    ).toEqual([
      {
        desglose: JSON.stringify([
          {
            ClaveRegimen: "01",
            TipoImpositivo: "10.00",
            BaseImponibleOimporteNoSujeto: "0.00",
            CuotaRepercutida: "0.00",
            CalificacionOperacion: "S1",
          },
        ]),
        total: "0.00",
      },
    ]);
    expect(correctiveRecordsOf(current.spec.venue.db, receiptId).at(-1)).toEqual({
      type: "R5",
      by: "differences",
      purpose: "corrective",
      customer: null,
      total: 0,
    });
  });
});

/** The receipt's row named `name`. */
function receiptRow(receiptId: string, name: string): Promise<string> {
  return run(async (tx) => {
    const [row] = await tx
      .select({ id: saleLines.id })
      .from(saleLines)
      .where(and(eq(saleLines.saleId, receiptId), eq(saleLines.name, name)));
    return row!.id;
  });
}

/** The rows the lines of the corrective `saleId` name, in its order. */
async function namedBy(saleId: string): Promise<(string | null)[]> {
  const rows = await run((tx) =>
    tx
      .select({ named: saleLines.correctsLineId })
      .from(saleLines)
      .where(eq(saleLines.saleId, saleId))
      .orderBy(saleLines.lineNo),
  );
  return rows.map(({ named }) => named);
}

/** Corrects the receipt by one line at 10%, as no reopening would, its split derived from it unless
 * given. */
function correctAsAdmin(
  receiptId: string,
  of: Pick<
    RecordSaleLine,
    "name" | "quantity" | "unitPrice" | "lineTotal" | "lineGross" | "correctsLineId"
  >,
  partialVatBreakdown?: VatBreakdownLine[],
): Promise<string> {
  return run(async (tx) => {
    const [admin] = await tx
      .select({ id: persons.id })
      .from(persons)
      .where(eq(persons.email, "owner@example.test"));
    const { id: sessionId } = await loginWithPin(tx, {
      deviceId: current.spec.venue.cfg.origin.deviceId!,
      personId: admin!.id,
      pin: "1234",
    });
    const { saleId } = await bills.fileCorrection(tx, {
      correctsSaleId: brandSaleId(receiptId),
      total: of.lineGross!,
      lines: [{ ...of, lineNo: 1, descriptions: { "es-ES": of.name }, vatRate: "10.00" }],
      partialVatBreakdown,
      authz: { sessionId },
    });
    return saleId;
  });
}

/** Gives 0.50 of the receipt's 10% row named `name` back, as a give-back files it. */
async function giveBackHalf(receiptId: string, name: string): Promise<void> {
  const correctiveSaleId = await correctAsAdmin(receiptId, {
    name,
    quantity: "-1",
    unitPrice: "0.45",
    lineTotal: "-0.45",
    lineGross: "-0.50",
    correctsLineId: await receiptRow(receiptId, name),
  });
  const { operator, cfg } = current.spec.venue;
  await run((tx) =>
    tx.insert(invoiceCorrections).values({
      originalSaleId: receiptId,
      submissionId: randomUUID(),
      fingerprint: "half",
      gross: 50,
      reason: "article_80",
      requestedBy: operator.personId,
      authorizedBy: operator.personId,
      viaOverride: false,
      source: "device",
      deviceId: cfg.origin.deviceId,
      nodeId: cfg.nodeId,
      state: "filed",
      correctiveSaleId,
      endedAt: new Date().toISOString(),
    }),
  );
}

/** Stores a copy of the one-line correction `saleId` whose line names the row `named`, which core
 * would not file. */
function storedCopyNaming(saleId: string, named: string): Promise<void> {
  return run(async (tx) => {
    const [sale] = await tx.select().from(sales).where(eq(sales.id, saleId));
    const [row] = await tx.select().from(saleLines).where(eq(saleLines.saleId, saleId));
    const [last] = await tx
      .select({ number: max(sales.invoiceNumber) })
      .from(sales)
      .where(eq(sales.seriesId, sale!.seriesId));
    const id = randomUUID();
    await tx.insert(sales).values({
      ...sale!,
      id,
      invoiceNumber: last!.number! + 1,
      restatesSaleId: saleId,
    });
    await tx
      .insert(saleLines)
      .values({ ...row!, id: randomUUID(), saleId: id, correctsLineId: named });
  });
}

/** Pays `amount` in cash on account of the bill, on a receipt of its own. */
async function advanceOf(billId: string, amount: string) {
  const { venue } = current.spec;
  await takeBillPayment(
    specDeps(current.spec),
    venue.cfg,
    billId,
    {
      submissionId: randomUUID(),
      kind: "contribution",
      amount,
      method: "cash",
      tendered: amount,
      applied: amount,
      tip: "0.00",
      ownReceipt: true,
    },
    venue.operator,
  );
}

describe("a bill with an advance taken off", () => {
  it("leaves the advance's row alone", async () => {
    const { billId } = await taken("Rice pot", "House wine");
    await advanceOf(billId, "3.30");
    const receiptId = await print(billId);
    await reopen(billId);
    expect(await change(billId)).toEqual({ ...UNCHANGED, correctsSaleId: receiptId });
    await discount(billId, null);
    const closed = await closedRestating(billId, receiptId);
    expect(closed).toMatchObject({
      total: "-1.65",
      lines: [
        line("Rice pot", "-1", "10.00", "-1.00", "-1.10", { of: "Rice pot" }),
        line("House wine", "-1", "10.00", "-0.50", "-0.55", { of: "House wine" }),
      ],
      restated: { total: "11.55", split: [["10.00", "10.50", "1.05"]] },
    });
    const printed = await run(async (tx) => {
      const [sale] = await tx.select().from(sales).where(eq(sales.id, closed.saleId));
      return readRestatedInvoice(tx, sale!);
    });
    expect(printed!.rows.filter(({ line: row }) => row.advanceRole === "deduction")).toHaveLength(
      1,
    );
  });

  it("takes the whole €5.50 off the wine made free, eaten in beside a €3.30 advance", async () => {
    const { venue } = current.spec;
    const { tabId: billId } = await seatWithNoAllergies(venue, await venue.table(randomUUID()));
    const [bill] = await run((tx) =>
      tx.select().from(workingOrders).where(eq(workingOrders.id, billId)),
    );
    expect(bill!.dining).toBe("eat_in");
    await add(billId, "Rice pot", "House wine");
    await advanceOf(billId, "3.30");
    const receiptId = await print(billId);
    await reopen(billId);
    await discount(billId, "House wine");
    const closed = await closedRestating(billId, receiptId);
    expect(closed).toMatchObject({
      total: "-5.50",
      lines: [line("House wine", "-1", "10.00", "-5.00", "-5.50", { of: "House wine" })],
      restated: { total: "7.70", split: [["10.00", "7.00", "0.70"]] },
    });
    const [filed] = await run((tx) => tx.select().from(sales).where(eq(sales.id, closed.saleId)));
    expect(filed!.vatBreakdown).toEqual([{ rate: "10.00", base: "-5.00", tax: "-0.50" }]);
  });
});

describe("a bill whose earlier correction was by differences", () => {
  it("files an added coffee by differences, naming no row", async () => {
    const { billId } = await taken("Rice pot", "House wine");
    const receiptId = await print(billId);
    // The rice charged twice over: a line raising a receipt row is one core files by differences.
    const earlierId = await correctAsAdmin(receiptId, {
      name: "Rice pot",
      quantity: "1",
      unitPrice: "10.00",
      lineTotal: "10.00",
      lineGross: "11.00",
      correctsLineId: await receiptRow(receiptId, "Rice pot"),
    });
    expect((await corrective(earlierId)).restates).toBeNull();
    await reopen(billId);
    const rice = await dishOf(billId, "Rice pot");
    await run((tx) =>
      tx
        .update(workingOrderLines)
        .set({ unitPriceGross: 2200, lineTotal: 2200 })
        .where(eq(workingOrderLines.id, rice.id)),
    );
    await add(billId, "Espresso");
    const { saleId } = await close(billId);
    expect(await corrective(saleId!)).toEqual({
      restates: null,
      corrects: receiptId,
      total: "2.20",
      restated: null,
      lines: [ESPRESSO],
    });
  });

  it("files nothing more when its close is sent again", async () => {
    const { billId } = await taken("Rice pot");
    const receiptId = await print(billId);
    await correctAsAdmin(receiptId, {
      name: "Rice pot",
      quantity: "1",
      unitPrice: "10.00",
      lineTotal: "10.00",
      lineGross: "11.00",
      correctsLineId: await receiptRow(receiptId, "Rice pot"),
    });
    await reopen(billId);
    const rice = await dishOf(billId, "Rice pot");
    await setLine(rice.id, { unitPriceGross: 2200, lineTotal: 2200 });
    await add(billId, "Espresso");
    const { saleId } = await close(billId);
    expect((await corrective(saleId!)).restates).toBeNull();
    const filed = () => run((tx) => tx.select({ id: sales.id }).from(sales));
    const before = await filed();

    await expect(close(billId)).rejects.toMatchObject({
      code: "bill.not_reopened",
      params: { workingOrderId: billId },
    });

    expect(await filed()).toEqual(before);
  });
});

/** The corrected bill the restatement `saleId` prints: each row's name, discount and base taken,
 * and its reductions. */
function printedOf(saleId: string) {
  return run(async (tx) => {
    const [sale] = await tx.select().from(sales).where(eq(sales.id, saleId));
    const printed = (await readRestatedInvoice(tx, sale!))!;
    return {
      rows: printed.rows.map(({ line, discount, baseTaken }) => [line.name, discount, baseTaken]),
      reductions: printed.reductions,
    };
  });
}

describe("extras and rows priced together", () => {
  it("adds and takes off a dish's extra under its dish", async () => {
    const { billId } = await taken("Rice pot");
    const receiptId = await print(billId);
    await reopen(billId);
    const { Soup } = await addSpecDishesToFullMenu(current.spec);
    await run((tx) =>
      addTabRound(tx, current.spec.venue.cfg, billId, [
        { menuItemId: Soup, quantity: "1", extras: [current.spec.bread] },
      ]),
    );
    const first = await closedRestating(billId, receiptId);
    expect(first.lines).toEqual([
      line("Soup", "1", "10.00", "5.45", "6.00", { dishes: ["Soup"] }),
      line("Bread", "1", "10.00", "1.36", "1.50", { dishes: ["Soup"], under: "Soup" }),
    ]);

    await reopen(billId);
    await takeOff(...(await linesOfBill(billId)).slice(1).map((row) => row.id));
    expect((await closedRestating(billId, first.saleId)).lines).toEqual([
      line("Soup", "-1", "10.00", "-5.45", "-6.00", { of: "Soup" }),
      line("Bread", "-1", "10.00", "-1.36", "-1.50", { of: "Bread", under: "Soup" }),
    ]);
  });

  it("keeps what a later reopening took off an added extra on the extra, not its dish", async () => {
    const { billId } = await taken("Rice pot");
    const receiptId = await print(billId);
    await reopen(billId);
    const { Soup } = await addSpecDishesToFullMenu(current.spec);
    await run((tx) =>
      addTabRound(tx, current.spec.venue.cfg, billId, [
        { menuItemId: Soup, quantity: "1", extras: [current.spec.bread] },
      ]),
    );
    const first = await closedRestating(billId, receiptId);
    await reopen(billId);
    await discount(billId, null);
    const second = await closedRestating(billId, first.saleId);
    expect(second.lines).toEqual([
      line("Rice pot", "-1", "10.00", "-1.00", "-1.10", { of: "Rice pot" }),
      line("Soup", "-1", "10.00", "-0.54", "-0.60", { of: "Soup" }),
      line("Bread", "-1", "10.00", "-0.13", "-0.15", { of: "Bread", under: "Soup" }),
    ]);
    const printed = await run(async (tx) => {
      const [sale] = await tx.select().from(sales).where(eq(sales.id, second.saleId));
      return readRestatedInvoice(tx, sale!);
    });
    expect(
      printed!.rows.map(({ line, discount, baseTaken }) => [line.name, discount, baseTaken]),
    ).toEqual([
      ["Rice pot", "1.10", "1.00"],
      ["Soup", "0.60", "0.54"],
      ["Bread", "0.15", "0.13"],
    ]);

    await reopen(billId);
    expect(await change(billId)).toEqual({ ...UNCHANGED, correctsSaleId: receiptId });
  });

  it("takes a later reopening's lowering of an added extra alone off the extra", async () => {
    const { billId } = await taken("Rice pot");
    const receiptId = await print(billId);
    await reopen(billId);
    const { Soup } = await addSpecDishesToFullMenu(current.spec);
    await run((tx) =>
      addTabRound(tx, current.spec.venue.cfg, billId, [
        { menuItemId: Soup, quantity: "1", extras: [current.spec.bread] },
      ]),
    );
    const first = await closedRestating(billId, receiptId);
    await reopen(billId);
    await setLine((await dishOf(billId, "Bread")).id, { unitPriceGross: 50, lineTotal: 50 });
    const second = await closedRestating(billId, first.saleId);
    expect(second.lines).toEqual([line("Bread", "-1", "10.00", "-0.91", "-1.00", { of: "Bread" })]);
    expect(await printedOf(second.saleId)).toEqual({
      rows: [
        ["Rice pot", "0.00", "0.00"],
        ["Soup", "0.00", "0.00"],
        ["Bread", "1.00", "0.91"],
      ],
      reductions: [],
    });

    await reopen(billId);
    expect(await change(billId)).toEqual({ ...UNCHANGED, correctsSaleId: receiptId });
  });

  it("prints a later reopening's raise of an added set menu's extra on the extra, once, though filed as a line of its own", async () => {
    const lunch = await lunchMenu();
    const { partyId, billId } = await taken("Rice pot");
    const receiptId = await print(billId);
    await reopen(billId);
    const draft = await saveSetMenuDraft(
      current.spec.venue,
      { partyId, tabId: billId },
      ...(["Soup", "Hake", "Lemonade"] as const).map((dish) => ({
        menuItemId: lunch.items[dish],
        menuVersionId: lunch.versionId,
        setMenuId: lunch.menuId,
        quantity: "1",
        ...(dish === "Soup" ? { extras: [current.spec.bread] } : {}),
      })),
    );
    await sendSpecDraft(current.spec, partyId, draft.id, "fire");
    const first = await closedRestating(billId, receiptId);
    await reopen(billId);
    await setLine((await dishOf(billId, "Bread")).id, { unitPriceGross: 300, lineTotal: 300 });

    const second = await closedRestating(billId, first.saleId);

    expect(second.lines).toEqual([
      line("Bread", "1", "10.00", "1.37", "1.50", { dishes: ["Soup"] }),
    ]);
    const { venue } = current.spec;
    const ticket = await run((tx) =>
      readTransactionReceipt(venue.backend, tx, venue.cfg, second.saleId),
    );
    expect(
      ticket.lines.map((row) => [row.descriptions["es-ES"], row.gross, row.parentLineNo ?? null]),
    ).toEqual([
      ["Rice pot", "11.00", null],
      ["Soup", "3.29", null],
      ["Bread", "3.00", 2],
      ["Hake", "8.79", null],
      ["Lemonade", "1.92", null],
      // The menu's 14.00 is on its dishes' rows; the paper draws it here, as a first receipt's does.
      ["Lunch menu", "0.00", null],
    ]);
    expect({ total: ticket.total, vat: ticket.vatBreakdown }).toEqual({
      total: "28.00",
      vat: [
        { rate: "10.00", base: "23.71", tax: "2.37" },
        { rate: "21.00", base: "1.59", tax: "0.33" },
      ],
    });
  });

  it("takes a later reopening's lowering of an added set menu's extra alone off the extra", async () => {
    const lunch = await lunchMenu();
    const { partyId, billId } = await taken("Rice pot");
    const receiptId = await print(billId);
    await reopen(billId);
    const draft = await saveSetMenuDraft(
      current.spec.venue,
      { partyId, tabId: billId },
      ...(["Soup", "Hake", "Lemonade"] as const).map((dish) => ({
        menuItemId: lunch.items[dish],
        menuVersionId: lunch.versionId,
        setMenuId: lunch.menuId,
        quantity: "1",
        ...(dish === "Soup" ? { extras: [current.spec.bread] } : {}),
      })),
    );
    await sendSpecDraft(current.spec, partyId, draft.id, "fire");
    const first = await closedRestating(billId, receiptId);
    expect(first.lines.map(({ name, under }) => [name, under])).toEqual([
      ["Soup", null],
      ["Bread", "Soup"],
      ["Hake", null],
      ["Lemonade", null],
    ]);
    await reopen(billId);
    await setLine((await dishOf(billId, "Bread")).id, { unitPriceGross: 50, lineTotal: 50 });
    const second = await closedRestating(billId, first.saleId);
    expect(second.lines).toEqual([line("Bread", "-1", "10.00", "-0.91", "-1.00", { of: "Bread" })]);
    expect(await printedOf(second.saleId)).toEqual({
      rows: [
        ["Rice pot", "0.00", "0.00"],
        ["Soup", "0.00", "0.00"],
        ["Bread", "1.00", "0.91"],
        ["Hake", "0.00", "0.00"],
        ["Lemonade", "0.00", "0.00"],
      ],
      reductions: [],
    });
    await reopen(billId);
    expect(await change(billId)).toEqual({ ...UNCHANGED, correctsSaleId: receiptId });

    const hake = await dishOf(billId, "Hake");
    await moveToNewBill(current.spec.venue, partyId, billId, [hake.lineNo]);
    const third = await closedRestating(billId, second.saleId);
    // Without the Hake the menu no longer applies: the Soup and the Lemonade are charged on their own.
    expect(third.lines).toEqual([
      line("Hake", "-1", "10.00", "-7.99", "-8.79", { of: "Hake" }),
      line("Soup", "1", "10.00", "2.46", "2.71", { dishes: ["Soup"] }),
      line("Lemonade", "1", "21.00", "1.30", "1.58", { dishes: ["Lemonade"] }),
    ]);
    expect((await printedOf(third.saleId)).reductions).toEqual([]);
    await reopen(billId);
    expect(await change(billId)).toEqual({ ...UNCHANGED, correctsSaleId: receiptId });
  });

  it("charges only the free coffee when the receipt's two rows of coffee price as one", async () => {
    const { billId } = await taken(["Cortado", "3"]);
    const free = (await linesOfBill(billId))[2]!.id;
    const priceFreeAt = (cents: number) =>
      setLine(free, { unitPriceGross: cents, lineTotal: cents, listUnitPriceGross: 220 });
    await priceFreeAt(0);
    const receiptId = await print(billId);
    await reopen(billId);
    await priceFreeAt(220);
    expect(await closedRestating(billId, receiptId)).toMatchObject({
      total: "2.20",
      lines: [line("Cortado", "1", "10.00", "2.00", "2.20", { dishes: ["Cortado"] })],
      restated: { total: "6.60", split: [["10.00", "6.00", "0.60"]] },
    });
  });
});

describe("rows kept apart or together", () => {
  it("has no change after a raise that names two of the receipt row's three dishes", async () => {
    const { billId } = await taken(["Cortado", "3"]);
    const receiptId = await print(billId);
    await reopen(billId);
    // The receipt row's links read lowest id first: the one taken off leads them, not the others.
    const [gone, ...kept] = (await linesOfBill(billId)).sort((a, b) => (a.id < b.id ? -1 : 1));
    await takeOff(gone!.id);
    for (const { id } of kept) await setLine(id, { unitPriceGross: 440, lineTotal: 440 });
    expect(await closedRestating(billId, receiptId)).toMatchObject({
      total: "2.20",
      lines: [line("Cortado", "1", "10.00", "2.00", "2.20", { dishes: ["Cortado", "Cortado"] })],
    });
    await reopen(billId);
    expect(await change(billId)).toEqual({ ...UNCHANGED, correctsSaleId: receiptId });
  });

  it("moves a dish whose rate changed from one rate to the other", async () => {
    const { billId } = await taken("Rice pot", "Cortado");
    const receiptId = await print(billId);
    await reopen(billId);
    const { productId } = await dishOf(billId, "Cortado");
    await run((tx) => setTakeawayVatRate(tx, productId!, "21.00"));
    const closed = await closedRestating(billId, receiptId);
    await run((tx) => setTakeawayVatRate(tx, productId!, "10.00"));
    expect(closed).toMatchObject({
      total: "0.00",
      lines: [
        line("Cortado", "-1", "10.00", "-2.00", "-2.20", { of: "Cortado" }),
        line("Cortado", "1", "21.00", "1.82", "2.20", { dishes: ["Cortado"] }),
      ],
      restated: {
        total: "13.20",
        split: [
          ["10.00", "10.00", "1.00"],
          ["21.00", "1.82", "0.38"],
        ],
      },
    });
  });

  it("lowers a dish's extra on the extra's own row", async () => {
    const { billId } = await taken("Rice pot");
    const { Soup } = await addSpecDishesToFullMenu(current.spec);
    await run((tx) =>
      addTabRound(tx, current.spec.venue.cfg, billId, [
        { menuItemId: Soup, quantity: "1", extras: [current.spec.bread] },
      ]),
    );
    const receiptId = await print(billId);
    await reopen(billId);
    await setLine((await dishOf(billId, "Bread")).id, { unitPriceGross: 50, lineTotal: 50 });
    expect((await closedRestating(billId, receiptId)).lines).toEqual([
      line("Bread", "-1", "10.00", "-0.91", "-1.00", { of: "Bread" }),
    ]);
  });
});

describe("the split", () => {
  it("is the bill priced now less the bill as last closed, each row's base rounded on its own", async () => {
    const { billId } = await taken("Rice pot", "Nibble", "Nibble", "Nibble", ["Lager", "2"]);
    await print(billId);
    await reopen(billId);
    expect(await pricedNow(billId)).toEqual({
      total: "21.45",
      split: [
        ["10.00", "13.42", "1.33"],
        ["21.00", "5.54", "1.16"],
      ],
    });
    const [, first, second] = await linesOfBill(billId);
    await takeOff(first!.id, second!.id);
    expect(await change(billId)).toMatchObject({
      total: "-2.50",
      lines: [
        line("Nibble", "-1", "10.00", "-1.14", "-1.25", { of: "Nibble" }),
        line("Nibble", "-1", "10.00", "-1.14", "-1.25", { of: "Nibble" }),
      ],
      split: [{ rate: "10.00", base: "-2.28", tax: "-0.22" }],
    });
    expect(await pricedNow(billId)).toEqual({
      total: "18.95",
      split: [
        ["10.00", "11.14", "1.11"],
        ["21.00", "5.54", "1.16"],
      ],
    });
  });

  it("puts on a line the cent its rate's base rounds differently by", async () => {
    const { billId } = await taken("Rice pot", ["Nibble", "3"]);
    await print(billId);
    await reopen(billId);
    const nibbles = (await linesOfBill(billId)).slice(1);
    await setLine(nibbles[0]!.id, { unitPriceGross: 124, lineTotal: 124 });
    // Three at 1.25 file one row of 3.41 before VAT; 1.24 and two at 1.25 file 1.13 and 2.27.
    const made = await change(billId);
    expect(made).toMatchObject({
      total: "-0.01",
      lines: [line("Nibble", "-3", "10.00", "-0.01", "-0.01", { of: "Nibble" })],
      split: [{ rate: "10.00", base: "-0.01", tax: "0.00" }],
    });
  });
});

/** Takes `amount` of the bill in cash. */
function payCash(billId: string, amount: string) {
  const { venue } = current.spec;
  return takeBillPayment(
    specDeps(current.spec),
    venue.cfg,
    billId,
    {
      submissionId: randomUUID(),
      kind: "share",
      shareOf: 1,
      method: "cash",
      tendered: amount,
      applied: amount,
      tip: "0.00",
    },
    venue.operator,
  );
}

describe("a dish added at another rate, a paid 7% shared again over the bill", () => {
  // The 10% dishes come to 0.01 less: their base falls 0.02 and their VAT rises 0.01.
  it.each(["Print", "paying the 3.11"])("closes by %s, filing 3.11", async (how) => {
    const { billId } = await taken(["Toast", "3"], "Nibble");
    await discount(billId, null, 700);
    await payCash(billId, "16.51");
    const { db } = current.spec.venue;
    const salesOf = () =>
      run((tx) => tx.select({ id: sales.id }).from(sales).where(eq(sales.correctsSaleId, own!.id)));
    const [own] = await run((tx) =>
      tx.select({ id: sales.id }).from(sales).where(eq(sales.workingOrderId, billId)),
    );
    await reopen(billId);
    await add(billId, "Lager");
    if (how === "Print") await close(billId);
    else expect(await payCash(billId, "3.11")).toMatchObject({ outcome: "received" });

    const [filed, ...more] = await salesOf();
    expect(more).toEqual([]);
    expect(await run((tx) => tx.select().from(sales).where(eq(sales.id, filed!.id)))).toMatchObject(
      [
        {
          total: 311,
          vatBreakdown: [
            { rate: "10.00", base: "-0.02", tax: "0.01" },
            { rate: "21.00", base: "2.58", tax: "0.54" },
          ],
        },
      ],
    );
    // AEAT gets the whole bill restated, not the change.
    expect(filedInvoiceOf(db, filed!.id)).toMatchObject({
      kind: "R5",
      correctionKind: "S",
      total: "19.62",
      vatTotal: "2.05",
      breakdown: [
        { rate: "10.00", base: "14.99", vat: "1.51" },
        { rate: "21.00", base: "2.58", vat: "0.54" },
      ],
      rectifiedAmount: { base: "15.01", vat: "1.50" },
    });
    await reopen(billId);
    expect(await change(billId)).toMatchObject({ changed: false, total: "0.00" });
  });

  it.each([
    ["the Toasts", ["Toast"]],
    ["both 10% dishes", ["Toast", "Nibble"]],
  ])("files 3.11 when 0.50 was given back on %s, which stays given", async (_, names) => {
    const { billId } = await taken(["Toast", "3"], "Nibble");
    await discount(billId, null, 700);
    const receiptId = await print(billId);
    for (const name of names) await giveBackHalf(receiptId, name);
    await reopen(billId);
    await add(billId, "Lager");

    const { saleId } = await close(billId);

    expect(await corrective(saleId!)).toMatchObject({
      total: "3.11",
      lines: [
        line("Toast", "-2", "10.00", "-8.86", "-9.74", { of: "Toast" }),
        line("Toast", "-1", "10.00", "-4.65", "-5.11", { of: "Toast" }),
        line("Toast", "1", "10.00", "8.85", "9.73", { dishes: ["Toast", "Toast"] }),
        line("Toast", "1", "10.00", "4.64", "5.11", { dishes: ["Toast"] }),
        line("Lager", "1", "21.00", "2.58", "3.12", { dishes: ["Lager"] }),
      ],
      restated: { total: names.length === 1 ? "19.12" : "18.62" },
    });
    await reopen(billId);
    expect(await change(billId)).toMatchObject({ changed: false, total: "0.00" });
  });

  it("files the change itself when the receipt was already corrected by differences", async () => {
    const { billId } = await taken(["Toast", "3"], "Nibble");
    await discount(billId, null, 700);
    const receiptId = await print(billId);
    const toast = { name: "Toast", correctsLineId: await receiptRow(receiptId, "Toast") };
    for (const sign of ["", "-"])
      await correctAsAdmin(receiptId, {
        ...toast,
        quantity: `${sign}1`,
        unitPrice: "1.00",
        lineTotal: `${sign}1.00`,
        lineGross: `${sign}1.10`,
      });
    await reopen(billId);
    await add(billId, "Lager");
    const { saleId } = await close(billId);
    const { db } = current.spec.venue;
    expect(filedInvoiceOf(db, saleId!)).toMatchObject({
      correctionKind: "I",
      total: "3.11",
      breakdown: [
        { rate: "10.00", base: "-0.02", vat: "0.01" },
        { rate: "21.00", base: "2.58", vat: "0.54" },
      ],
    });
    expect(filedInvoicesOf(db, saleId!, new Date()).flatMap(({ errors }) => errors)).toEqual([]);
  });
});

describe("a rate whose rows are grouped differently", () => {
  it("moves the cent to the line filed at that rate", async () => {
    const { billId } = await taken("Rice pot", ["Nibble", "3"]);
    const receiptId = await print(billId);
    await reopen(billId);
    // One row of three files 3.41 before VAT; three rows of one, 1.14 each, file 3.42.
    const nibbles = (await linesOfBill(billId)).slice(1);
    for (const [index, { id }] of nibbles.entries())
      await setLine(id, { listUnitPriceGross: 200 + index });
    await add(billId, "Toast");
    expect(await closedRestating(billId, receiptId)).toMatchObject({
      total: "5.50",
      lines: [line("Toast", "1", "10.00", "5.01", "5.50", { dishes: ["Toast"] })],
      restated: { total: "20.25", split: [["10.00", "18.42", "1.83"]] },
    });
  });

  it("takes the row off and adds the rows it is priced as now when only its rate's split moved", async () => {
    const { billId } = await taken("Rice pot", ["Nibble", "3"]);
    const receiptId = await print(billId);
    await reopen(billId);
    const nibbles = (await linesOfBill(billId)).slice(1);
    const listApart = async () => {
      for (const [index, { id }] of nibbles.entries())
        await setLine(id, { unitPriceGross: 125, lineTotal: 125, listUnitPriceGross: 200 + index });
    };
    await listApart();
    const nibble = line("Nibble", "1", "10.00", "1.14", "1.25", { dishes: ["Nibble"] });
    expect(await change(billId)).toMatchObject({
      total: "0.00",
      lines: [
        line("Nibble", "-3", "10.00", "-3.41", "-3.75", { of: "Nibble" }),
        nibble,
        nibble,
        nibble,
      ],
      split: [{ rate: "10.00", base: "0.01", tax: "-0.01" }],
      changed: true,
    });
    expect(await closedRestating(billId, receiptId)).toMatchObject({
      total: "0.00",
      restated: { total: "14.75", split: [["10.00", "13.42", "1.33"]] },
    });
    await reopen(billId);
    await listApart();
    expect(await change(billId)).toEqual({ ...UNCHANGED, correctsSaleId: receiptId });
  });
});

describe("what cannot be worked out", () => {
  it("throws for a bill that is not reopened", async () => {
    const { billId } = await taken("Rice pot");
    await print(billId);
    await expect(change(billId)).rejects.toThrow(`bill ${billId} is not reopened`);
    await reopen(billId);
    await add(billId, "Espresso");
    await close(billId);
    await expect(change(billId)).rejects.toThrow(`bill ${billId} is not reopened`);
  });

  it.each([
    ["naming no dish", false, "-1.10", "-1.00"],
    ["taking more off a dish than it cost", true, "-7.70", "-7.00"],
  ])("refuses a bill whose earlier correction is %s", async (_name, namesWine, gross, base) => {
    const { billId } = await taken("Rice pot", "House wine");
    const receiptId = await print(billId);
    await correctAsAdmin(receiptId, {
      name: namesWine ? "House wine" : "Goodwill",
      quantity: "-1",
      unitPrice: base.slice(1),
      lineTotal: base,
      lineGross: gross,
      correctsLineId: namesWine ? await receiptRow(receiptId, "House wine") : null,
    });
    await reopen(billId);
    await expect(change(billId)).rejects.toMatchObject({
      code: "sale.correction_history_unusable",
    });
  });

  it.each([
    ["adds money to an added row", "Coffee"],
    ["names a row of another bill", "House wine"],
  ])("refuses a bill with a stored correction whose line %s", async (_name, names) => {
    const { billId } = await taken("Rice pot");
    const receiptId = await print(billId);
    const added = await correctAsAdmin(receiptId, COFFEE);
    const other = await taken("House wine");
    const otherId = await print(other.billId);
    await storedCopyNaming(added, await receiptRow(names === "Coffee" ? added : otherId, names));
    await reopen(billId);
    await expect(change(billId)).rejects.toMatchObject({
      code: "sale.correction_history_unusable",
    });
  });

  it("refuses a bill whose earlier correction took money off naming no row, beside an added row of its product", async () => {
    const { billId } = await taken("Rice pot");
    const receiptId = await print(billId);
    const goodwill = { name: "Goodwill", unitPrice: "2.00", correctsLineId: null };
    await correctAsAdmin(receiptId, {
      ...goodwill,
      quantity: "1",
      lineTotal: "2.00",
      lineGross: "2.20",
    });
    await correctAsAdmin(receiptId, {
      ...goodwill,
      quantity: "-2",
      lineTotal: "-4.00",
      lineGross: "-4.40",
    });
    await reopen(billId);
    await expect(change(billId)).rejects.toMatchObject({
      code: "sale.correction_history_unusable",
    });
  });
});
