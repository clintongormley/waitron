import { randomUUID } from "node:crypto";
import { and, eq, sql } from "drizzle-orm";
import { beforeAll, describe, expect, it } from "vitest";
import {
  adjustments,
  computeAdjustmentReport,
  readPendingDiscounts,
  type NewPendingDiscount,
  type PendingDiscount,
} from "@waitron/adjustments";
import { departments, taxpayer, workingOrderLines, workingOrders } from "@waitron/db";
import { SimulatorPaymentProvider } from "@waitron/payments";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { addProducts, menuItems, requireMenuRoot } from "@waitron/menu";
import { manifestSets, migrationOptionsFor } from "@waitron/migrations";
import { currentBusinessDay, resolveVenueClock } from "@waitron/reporting";
import { AppError, centsToDecimal, decimalToCents } from "@waitron/shared";
import { discountViewsOf } from "./bill-discounts-list.js";
import { readHeldBillDiscounts } from "./bill-discounts-read.js";
import { reopenBill } from "./bill-reopen.js";
import { insertPartyBill } from "./parties.js";
import { readOrderRevision } from "./working-order-context.js";
import { setOrderInvoiceChoice } from "./testing/order-writer-fixture.js";
import {
  payForItems,
  previewPayForItems,
  type ItemPick,
  type PayForItemsAsk,
} from "./pay-for-items.js";
import { gateSeatOnStartClock, startClockGateHolds } from "./start-clock-gate.js";
import { startClockState } from "./start-clock-check.js";
import { storedOrderTotal } from "./stored-order-lines.js";
import { readTransactionReceipt } from "./transaction-receipt.js";
import { TradingAdmission } from "./trading-admission.js";
import { moveDishes } from "./testing/bill-action-fixture.js";
import { takeBillPayment } from "./testing/bill-payment-fixture.js";
import { holdDiscount } from "./testing/bill-discounts.js";
import { expectCorrectedRowsAddUp } from "./testing/corrected-rows.js";
import { COMP_BILL_REASON, cancelLine, reasonIdOf } from "./testing/cancel-line.js";
import { publishWorkingMenu } from "./testing/publish-menu.js";
import { mockRowIdOrder } from "./testing/descending-ids.js";
import { placeGroups } from "./testing/group-submit-fixture.js";
import {
  BEER,
  commandFor,
  inTx,
  seatWithNoAllergies,
  type PartyVenue,
} from "./testing/party-venue.js";
import {
  addSpecDishesToFullMenu,
  addSpecLunch,
  lunchBill,
  makeSpecRowOfTwo,
  printSpecBill,
  serveSpecBill,
  setupSetMenuSpecVenue,
  specDeps,
  specLineId,
  specPayRequest,
  type SpecDish,
  type SpecLunch,
  type SpecVenue,
} from "./testing/set-menu-spec-fixture.js";
import "./errors.js";

// Pay for items' preview and payment of a bill holding a whole-bill discount (spec 6.4, 7.3).
let spec: SpecVenue;
let venue: PartyVenue;
let ordinary: Record<SpecDish, string>;
let complaint: string;

useVenueDb({
  migrations: migrationOptionsFor(manifestSets(), null),
  resetPerTest: false,
  timeoutMs: 60_000,
  setup: async (db) => {
    spec = await setupSetMenuSpecVenue(db);
    venue = spec.venue;
    ordinary = await addSpecDishesToFullMenu(spec);
    complaint = await inTx(venue, (tx) => reasonIdOf(tx, COMP_BILL_REASON));
  },
});

type Bill = { partyId: string; tabId: string };

/** A bill at a fresh table with `lines` sent in one round, each a menu item, its quantity and,
 * for a Soup, its Bread. */
async function billWith(lines: [string, string, "with bread"?][]): Promise<Bill> {
  const bill = await seatWithNoAllergies(venue, await venue.table(randomUUID()));
  await inTx(venue, (tx) =>
    placeGroups(tx, venue.cfg, bill.partyId, {
      operatorId: venue.operator.personId,
      billId: bill.tabId,
      groups: [
        {
          lines: lines.map(([menuItemId, quantity, bread]) => ({
            menuItemId,
            quantity,
            ...(bread === undefined ? {} : { extras: [spec.bread] }),
          })),
          release: "fire",
        },
      ],
    }),
  );
  return bill;
}

/** Holds `row` off the whole of the bill: 10% unless it says otherwise. */
function holdOffBill(bill: Bill, row: { action?: "discount_amount"; amount?: number } = {}) {
  return hold({ workingOrderId: bill.tabId, ...(row.action ? { ...row, percentBp: null } : {}) });
}

/** Holds 10% off what `row` names, unless it says otherwise. */
function hold(row: Partial<NewPendingDiscount>) {
  return inTx(venue, (tx) =>
    holdDiscount(tx, { reasonId: { complaint }, staffId: venue.operator.personId }, row),
  );
}

function quote(
  bill: Bill,
  picks: ItemPick[],
  pay: Omit<PayForItemsAsk, "picks"> = { method: "cash", tendered: "100.00" },
) {
  return previewPayForItems(
    specDeps(spec),
    venue.cfg,
    bill.tabId,
    { picks, ...pay },
    venue.operator,
    null,
  );
}

async function preview(bill: Bill, picks: ItemPick[], pay?: Omit<PayForItemsAsk, "picks">) {
  return (await quote(bill, picks, pay)).total;
}

/** Pays `applied` for the items in cash and answers the bill they were paid on. */
async function pay(bill: Bill, picks: ItemPick[], applied: string): Promise<string> {
  const paid = await payForItems(
    specDeps(spec),
    venue.cfg,
    bill.tabId,
    await specPayRequest(spec, bill, picks, { method: "cash", applied, tendered: applied }),
    venue.operator,
    null,
  );
  expect(paid.payment.outcome).toBe("received");
  return paid.billId;
}

function totalOf(billId: string) {
  return inTx(venue, (tx) => storedOrderTotal(tx, billId));
}

/** What the receipt `saleId`'s latest correction prints. */
async function correctedReceipt(saleId: string) {
  const [latest] = venue.db.all<{ id: string }>(
    sql`select id from sales where corrects_sale_id = ${saleId} order by rowid desc limit 1`,
  );
  const ticket = await inTx(venue, (tx) =>
    readTransactionReceipt(venue.backend, tx, venue.cfg, latest!.id),
  );
  return ticket;
}

/** The refusal `attempt` ends with: its code and its parameters. */
async function refusalOf(attempt: Promise<unknown>) {
  const error = await attempt.then(
    () => undefined,
    (thrown: unknown) => thrown,
  );
  expect(error).toBeInstanceOf(AppError);
  const { code, params } = error as AppError;
  return { code, params };
}

/** Takes `amount` towards the bill in cash, with a receipt of its own. */
async function advance(bill: Bill, amount: string) {
  await takeBillPayment(
    specDeps(spec),
    venue.cfg,
    bill.tabId,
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

/** The id of the Bread added to the Soup `soupId`, made a row of two at 3.00. */
async function breadOfTwo(soupId: string): Promise<string> {
  const [bread] = await venue.db
    .update(workingOrderLines)
    .set({ quantity: 2000, lineTotal: 300 })
    .where(eq(workingOrderLines.parentLineId, soupId))
    .returning({ id: workingOrderLines.id });
  return bread!.id;
}

/** A bill of a Soup with its Bread, a beer and a Flan, holding 7.00 off the Soup, whose Bread is
 * then cancelled, so the 7.00 is more than the 6.00 Soup costs; the Soup's line and the
 * discount's id. */
async function soupHoldingMoreThanItCosts(): Promise<{
  bill: Bill;
  soup: string;
  discountId: string;
}> {
  const bill = await billWith([
    [ordinary.Soup, "1", "with bread"],
    [venue.item(BEER), "1"],
    [venue.item("Flan"), "1"],
  ]);
  const soup = await specLineId(spec, bill.tabId, "Soup");
  const discountId = await hold({
    lineId: soup,
    action: "discount_amount",
    percentBp: null,
    amount: 700,
  });
  await inTx(venue, async (tx) => {
    const [bread] = await tx
      .select({ lineNo: workingOrderLines.lineNo })
      .from(workingOrderLines)
      .where(eq(workingOrderLines.parentLineId, soup));
    await cancelLine(tx, venue.cfg, bill.tabId, bread!.lineNo, undefined, venue.operator.personId);
  });
  return { bill, soup, discountId };
}

const tenEuros = { action: "discount_amount", amount: 1000 } as const;

describe("Pay for items' preview takes the chosen dishes' share of the bill's discounts", () => {
  it("previews and charges 12.00 for 15.00 of a 50.00 bill holding 10.00 off, leaving 28.00", async () => {
    const bill = await billWith([
      [venue.item("Red wine bottle"), "1"],
      [venue.item("Tarta"), "1"],
      [venue.item("Flan"), "1"],
    ]);
    await holdOffBill(bill, tenEuros);
    expect(await totalOf(bill.tabId)).toBe("40.00");
    const picks = [{ lineId: await specLineId(spec, bill.tabId, "Tarta") }];

    expect(await quote(bill, picks)).toMatchObject({
      total: "12.00",
      bill: {
        discounts: [
          { action: "discount_amount", takes: "3.00", reasonName: COMP_BILL_REASON.name },
        ],
      },
    });
    const newBill = await pay(bill, picks, "12.00");

    expect(await totalOf(newBill)).toBe("12.00");
    expect(await totalOf(bill.tabId)).toBe("28.00");
  });

  it("previews and charges 90% of the chosen dishes' price from a bill holding 10% off", async () => {
    const bill = await billWith([
      [venue.item("Red wine bottle"), "1"],
      [venue.item("Tarta"), "1"],
    ]);
    await holdOffBill(bill);
    const picks = [{ lineId: await specLineId(spec, bill.tabId, "Tarta") }];

    expect(await quote(bill, picks)).toMatchObject({
      total: "13.50",
      bill: {
        discounts: [
          { action: "discount_percent", takes: "1.50", reasonName: COMP_BILL_REASON.name },
        ],
      },
    });
    const newBill = await pay(bill, picks, "13.50");

    expect(await totalOf(newBill)).toBe("13.50");
    expect(await totalOf(bill.tabId)).toBe("27.00");
  });

  it("previews and charges 11.50 for the Hake alone from a Daily, leaving 11.50 (spec 7.3)", async () => {
    const bill = await billWith([
      [ordinary.Soup, "1"],
      [ordinary.Hake, "1"],
      [venue.item("Flan"), "1"],
      [venue.item(BEER), "1"],
    ]);
    await holdOffBill(bill, { ...tenEuros, amount: 500 });
    expect(await totalOf(bill.tabId)).toBe("17.00");
    const picks = [{ lineId: await specLineId(spec, bill.tabId, "Hake") }];

    expect(await preview(bill, picks)).toBe("11.50");
    const newBill = await pay(bill, picks, "11.50");

    expect(await totalOf(newBill)).toBe("11.50");
    expect(await totalOf(bill.tabId)).toBe("11.50");
  });

  it.each([
    ["10.00 off", tenEuros],
    ["3.33 off", { ...tenEuros, amount: 333 }],
    ["10% off", {}],
  ] as const)(
    "the preview's figure is the payment's, holding %s, for two dishes of five",
    async (_, row) => {
      const bill = await billWith([
        [venue.item("Paella"), "1"],
        [venue.item(BEER), "1"],
        [venue.item("Tarta"), "1"],
        [venue.item("Flan"), "1"],
        [venue.item("Water"), "1"],
      ]);
      await holdOffBill(bill, row);
      const picks = [
        { lineId: await specLineId(spec, bill.tabId, BEER) },
        { lineId: await specLineId(spec, bill.tabId, "Tarta") },
      ];

      const shown = await preview(bill, picks);
      const newBill = await pay(bill, picks, shown);

      expect(await totalOf(newBill)).toBe(shown);
    },
  );

  it("previews and charges one beer of two with its share of 2.60 off", async () => {
    const bill = await billWith([
      [venue.item("Paella"), "1"],
      [venue.item(BEER), "2"],
    ]);
    await holdOffBill(bill, { ...tenEuros, amount: 260 });
    const picks = [{ lineId: await specLineId(spec, bill.tabId, BEER), quantity: "1" }];

    expect(await preview(bill, picks)).toBe("2.70");
    const newBill = await pay(bill, picks, "2.70");

    expect(await totalOf(newBill)).toBe("2.70");
    expect(await totalOf(bill.tabId)).toBe("20.70");
  });
});

describe("Pay for items' preview leaves each held discount where the move leaves it", () => {
  it("previews and charges one Soup of a row of two holding 10% off, copied onto the part", async () => {
    const bill = await billWith([
      [ordinary.Soup, "1"],
      [venue.item("Water"), "1"],
    ]);
    const soup = await specLineId(spec, bill.tabId, "Soup");
    await makeSpecRowOfTwo(spec, soup, 1200);
    await hold({ lineId: soup });
    expect(await totalOf(bill.tabId)).toBe("12.80");
    const picks = [{ lineId: soup, quantity: "1" }];

    expect(await preview(bill, picks)).toBe("5.40");
    const newBill = await pay(bill, picks, "5.40");

    expect(await totalOf(newBill)).toBe("5.40");
    expect(await totalOf(bill.tabId)).toBe("7.40");
  });

  it("previews and charges one Soup of a row of two holding 3.01 off, shared with the part", async () => {
    const bill = await billWith([
      [ordinary.Soup, "1"],
      [venue.item("Water"), "1"],
    ]);
    const soup = await specLineId(spec, bill.tabId, "Soup");
    await makeSpecRowOfTwo(spec, soup, 1200);
    await hold({ lineId: soup, action: "discount_amount", percentBp: null, amount: 301 });
    const picks = [{ lineId: soup, quantity: "1" }];

    expect(await preview(bill, picks)).toBe("4.50");
    const newBill = await pay(bill, picks, "4.50");

    expect(await totalOf(newBill)).toBe("4.50");
    expect(await totalOf(bill.tabId)).toBe("6.49");
  });

  it("previews and charges one Soup of two with its Bread's 10% off, copied onto the Bread's part", async () => {
    const bill = await billWith([
      [ordinary.Soup, "1", "with bread"],
      [venue.item("Water"), "1"],
    ]);
    const soup = await specLineId(spec, bill.tabId, "Soup");
    await makeSpecRowOfTwo(spec, soup, 1200);
    await hold({ lineId: await breadOfTwo(soup) });
    expect(await totalOf(bill.tabId)).toBe("16.70");
    const picks = [{ lineId: soup, quantity: "1" }];

    expect(await preview(bill, picks)).toBe("7.35");
    const newBill = await pay(bill, picks, "7.35");

    expect(await totalOf(newBill)).toBe("7.35");
    expect(await totalOf(bill.tabId)).toBe("9.35");
  });

  it.each([
    ["nothing", null],
    ["19.50", "19.50"],
  ])(
    "moves a share of a bill held on a Special the Soup leaves onto the Sea bass, %s paid ahead",
    async (_, paidAhead) => {
      const source = await billWith([
        [ordinary.Soup, "1"],
        [ordinary.Hake, "1"],
        [ordinary["Sea bass"], "1"],
      ]);
      await holdOffBill(source);
      const bill: Bill = {
        partyId: source.partyId,
        tabId: await inTx(venue, (tx) => insertPartyBill(tx, venue.cfg, source.partyId)),
      };
      await inTx(venue, (tx) =>
        placeGroups(tx, venue.cfg, bill.partyId, {
          operatorId: venue.operator.personId,
          billId: bill.tabId,
          groups: [
            { lines: [{ menuItemId: venue.item("Water"), quantity: "1" }], release: "fire" },
          ],
        }),
      );
      const soup = await specLineId(spec, source.tabId, "Soup");
      const seaBass = await specLineId(spec, source.tabId, "Sea bass");
      const command = await commandFor(venue, source.partyId);
      await inTx(venue, (tx) =>
        moveDishes(tx, venue.cfg, source.tabId, bill.tabId, [soup, seaBass], command),
      );
      // The Special (20.00) less its share of 10%, and the Water.
      expect(await totalOf(bill.tabId)).toBe("20.00");
      const picks = [{ lineId: soup }];

      if (paidAhead === null) {
        expect(await preview(bill, picks)).toBe("6.00");
        const newBill = await pay(bill, picks, "6.00");
        expect(await totalOf(newBill)).toBe("6.00");
        expect(await totalOf(bill.tabId)).toBe("19.00");
      } else {
        await advance(bill, paidAhead);
        const refused = { code: "bill.below_advances" };
        expect(await refusalOf(preview(bill, picks))).toMatchObject(refused);
        expect(await refusalOf(pay(bill, picks, "6.00"))).toMatchObject(refused);
      }
    },
  );

  it.each([
    ["12.61", true],
    ["12.60", false],
  ] as const)(
    "keeps 10% off a Daily that stays with the Hake on the bill, refusing below 12.60 paid ahead: %s",
    async (paidAhead, refused) => {
      const bill = await billWith([
        [ordinary.Soup, "1"],
        [ordinary.Hake, "1"],
        [venue.item("Water"), "1"],
      ]);
      const daily = await specLineId(spec, bill.tabId, "Daily menu");
      await hold({
        workingOrderId: bill.tabId,
        setMenuId: spec.daily.menuId,
        setMenuName: spec.daily.name,
        setMenuLineId: daily,
      });
      await advance(bill, paidAhead);
      const picks = [
        { lineId: await specLineId(spec, bill.tabId, "Soup") },
        { lineId: await specLineId(spec, bill.tabId, "Water") },
      ];

      if (refused) {
        const below = { code: "bill.below_advances", params: { excess: "0.01" } };
        expect(await refusalOf(preview(bill, picks))).toMatchObject(below);
        expect(await refusalOf(pay(bill, picks, "8.00"))).toMatchObject(below);
      } else {
        expect(await preview(bill, picks)).toBe("8.00");
        expect(await totalOf(await pay(bill, picks, "8.00"))).toBe("8.00");
      }
    },
  );

  it.each([
    ["10% off", ["Tarta", "Flan"], {}, "13.50", ["4.50", "4.51"]],
    ["10.00 off", ["Red wine bottle", "Tarta", "Flan"], tenEuros, "12.00", ["28.00", "28.01"]],
  ] as const)(
    "takes the Tarta from a bill holding %s only while what stays covers what was paid ahead",
    async (_, items, row, charged, [covered, over]) => {
      for (const paidAhead of [covered, over]) {
        const bill = await billWith(items.map((name) => [venue.item(name), "1"]));
        await holdOffBill(bill, row);
        await advance(bill, paidAhead);
        const picks = [{ lineId: await specLineId(spec, bill.tabId, "Tarta") }];

        if (paidAhead === over) {
          const below = { code: "bill.below_advances", params: { excess: "0.01" } };
          expect(await refusalOf(preview(bill, picks))).toMatchObject(below);
          expect(await refusalOf(pay(bill, picks, charged))).toMatchObject(below);
        } else {
          expect(await preview(bill, picks)).toBe(charged);
          expect(await totalOf(await pay(bill, picks, charged))).toBe(charged);
        }
      }
    },
  );

  it("refuses, as the payment does, a dish's 7.00 off that no longer holds once its Bread is cancelled", async () => {
    const { bill, soup, discountId } = await soupHoldingMoreThanItCosts();
    expect(await totalOf(bill.tabId)).toBe("8.00");
    const picks = [{ lineId: soup }, { lineId: await specLineId(spec, bill.tabId, BEER) }];

    const shown = await refusalOf(preview(bill, picks));
    const paid = await refusalOf(pay(bill, picks, "3.00"));

    const discounts = [
      {
        discountId,
        why: "cut_down",
        on: { kind: "dish", targetName: "Soup" },
        action: "discount_amount",
        percentBp: null,
        amount: "7.00",
      },
    ];
    expect(shown).toEqual({
      code: "adjustment.no_longer_applies",
      params: { workingOrderId: bill.tabId, discounts },
    });
    expect(paid).toMatchObject({ code: "adjustment.no_longer_applies", params: { discounts } });
  });

  it.each([
    ["nothing", null],
    ["3.00", "3.00"],
  ])(
    "refuses a dish's discount that no longer holds on what stays only when the money paid ahead pays it off, %s paid ahead",
    async (_, paidAhead) => {
      const { bill } = await soupHoldingMoreThanItCosts();
      if (paidAhead !== null) await advance(bill, paidAhead);
      const picks = [{ lineId: await specLineId(spec, bill.tabId, "Flan") }];

      if (paidAhead === null) {
        expect(await preview(bill, picks)).toBe("5.00");
        expect(await totalOf(await pay(bill, picks, "5.00"))).toBe("5.00");
        expect(await totalOf(bill.tabId)).toBe("3.00");
      } else {
        const refused = {
          code: "adjustment.no_longer_applies",
          params: { workingOrderId: bill.tabId, discounts: [{ why: "cut_down" }] },
        };
        expect(await refusalOf(preview(bill, picks))).toMatchObject(refused);
        expect(
          await refusalOf(preview(bill, picks, { method: "card", entry: "reader" })),
        ).toMatchObject(refused);
        expect(await refusalOf(pay(bill, picks, "5.00"))).toMatchObject(refused);
      }
    },
  );
});

describe("Pay for items' preview for a card reader refuses as the reader's payment does", () => {
  it("refuses a dish's discount that no longer holds on a remainder it pays off, where cash takes it", async () => {
    const { bill } = await soupHoldingMoreThanItCosts();
    const picks = [
      { lineId: await specLineId(spec, bill.tabId, BEER) },
      { lineId: await specLineId(spec, bill.tabId, "Flan") },
    ];
    const refused = {
      code: "adjustment.no_longer_applies",
      params: { workingOrderId: bill.tabId, discounts: [{ why: "cut_down" }] },
    };

    expect(
      await refusalOf(preview(bill, picks, { method: "card", entry: "reader" })),
    ).toMatchObject(refused);
    const reader = payForItems(
      { ...specDeps(spec), provider: new SimulatorPaymentProvider(venue.db) },
      venue.cfg,
      bill.tabId,
      await specPayRequest(spec, bill, picks, { method: "card", entry: "reader", applied: "8.00" }),
      venue.operator,
      null,
    );
    expect(await refusalOf(reader)).toMatchObject(refused);
    expect(await preview(bill, picks, { method: "card" })).toBe("8.00");
    expect(await preview(bill, picks)).toBe("8.00");
    expect(await totalOf(await pay(bill, picks, "8.00"))).toBe("8.00");
  });
});

describe("A1621-F Pay for items' preview runs the payment's own move and undoes all of it", () => {
  /** Every row of every table, so a preview that leaves anything behind shows. */
  async function everyRow(): Promise<Record<string, unknown[]>> {
    const tables = await venue.db.all<{ name: string }>(
      sql`select name from sqlite_master where type = 'table' order by name`,
    );
    const rows: Record<string, unknown[]> = {};
    for (const { name } of tables)
      rows[name] = await venue.db.all(sql`select * from ${sql.identifier(name)}`);
    return rows;
  }

  /** A 50.00 bill holding 10.00 off, the 28.00 that stays paid ahead, so the Tarta's move issues
   * the bill it leaves (or, for a reader card, holds its invoice). */
  async function staysPaidAhead() {
    const bill = await billWith([
      [venue.item("Red wine bottle"), "1"],
      [venue.item("Tarta"), "1"],
      [venue.item("Flan"), "1"],
    ]);
    await holdOffBill(bill, tenEuros);
    await advance(bill, "28.00");
    return { bill, picks: [{ lineId: await specLineId(spec, bill.tabId, "Tarta") }] };
  }

  /** A printed bill of a Daily (a Soup and a Hake), a Flan and a beer, holding 5.00 off. */
  async function printedDailyHolding5Off() {
    const bill = await billWith([
      [ordinary.Soup, "1"],
      [ordinary.Hake, "1"],
      [venue.item("Flan"), "1"],
      [venue.item(BEER), "1"],
    ]);
    await holdOffBill(bill, { ...tenEuros, amount: 500 });
    await serveSpecBill(spec, bill.partyId, bill.tabId);
    await printSpecBill(spec, bill.partyId, bill.tabId);
    const picks = [
      { lineId: await specLineId(spec, bill.tabId, "Hake") },
      { lineId: await specLineId(spec, bill.tabId, "Flan") },
    ];
    return { bill, picks };
  }

  const reader = { method: "card", entry: "reader" } as const;

  it.each([
    ["cash", { method: "cash", tendered: "20.00" }],
    ["a reader card", reader],
  ] as const)("leaves every table as it was for %s", async (_, ask) => {
    const { bill, picks } = await staysPaidAhead();
    const before = await everyRow();

    expect(await preview(bill, picks, ask)).toBe("12.00");

    expect(await everyRow()).toEqual(before);
  });

  it("leaves every table as it was on a printed bill", async () => {
    const { bill, picks } = await printedDailyHolding5Off();
    const before = await everyRow();

    await preview(bill, picks);

    expect(await everyRow()).toEqual(before);
  });

  it("charges a printed bill holding a discount and a Daily what its preview showed", async () => {
    const { bill, picks } = await printedDailyHolding5Off();

    const shown = await preview(bill, picks);
    const newBill = await pay(bill, picks, shown);

    expect(await totalOf(newBill)).toBe(shown);
  });

  it("gives a printed bill's 10% again on its reopened bill, and the items paid take their share of it", async () => {
    const bill = await billWith([
      [venue.item("Flan"), "1"],
      [venue.item(BEER), "1"],
    ]);
    await holdOffBill(bill);
    await serveSpecBill(spec, bill.partyId, bill.tabId);
    await printSpecBill(spec, bill.partyId, bill.tabId);
    const records = (billId: string) =>
      venue.db
        .select({
          lineId: adjustments.lineId,
          percentBp: adjustments.percentBp,
          id: adjustments.id,
          reapplies: adjustments.reappliesAdjustmentId,
        })
        .from(adjustments)
        .where(eq(adjustments.workingOrderId, billId));
    const [printed] = await records(bill.tabId);
    const flan = await specLineId(spec, bill.tabId, "Flan");
    const [{ list }] = await venue.db
      .select({ list: workingOrderLines.listUnitPriceGross })
      .from(workingOrderLines)
      .where(eq(workingOrderLines.id, flan));
    const picks = [{ lineId: flan }];

    const shown = await preview(bill, picks);
    const newBill = await pay(bill, picks, shown);

    expect(shown).toBe(centsToDecimal((list! * 9) / 10));
    expect(await totalOf(newBill)).toBe(shown);
    expect(await records(newBill)).toEqual([
      { lineId: null, percentBp: 1000, id: expect.any(String), reapplies: printed!.id },
    ]);
    // The payment closes the reopened bill: its corrected receipt gives the 10% again.
    expect(await records(bill.tabId)).toEqual([
      printed,
      { lineId: null, percentBp: 1000, id: expect.any(String), reapplies: printed!.id },
    ]);
  });

  it.each([
    ["10.00 off", tenEuros],
    ["10% off", {}],
  ] as const)(
    "counts a printed bill's %s, given again and split by Pay for items, in the adjustments report as the same bill never printed counts it",
    async (_, off) => {
      const report = () =>
        inTx(venue, async (tx) => {
          const clock = await resolveVenueClock(tx, venue.cfg.nodeId);
          const day = currentBusinessDay(clock);
          const { overall } = await computeAdjustmentReport(tx, {
            ...clock,
            fromBusinessDay: day,
            toBusinessDay: day,
          });
          return { count: overall.count, reduction: overall.reduction };
        });
      /** The report's count and reduction for a bill holding `off`, printed first when `print`,
       * whose Tarta is paid for alone and whose rest is then printed or, reopened, closed. */
      const counted = async (print: boolean) => {
        const before = await report();
        const bill = await billWith([
          [venue.item("Red wine bottle"), "1"],
          [venue.item("Tarta"), "1"],
          [venue.item("Flan"), "1"],
        ]);
        await holdOffBill(bill, off);
        await serveSpecBill(spec, bill.partyId, bill.tabId);
        if (print) await printSpecBill(spec, bill.partyId, bill.tabId);
        const picks = [{ lineId: await specLineId(spec, bill.tabId, "Tarta") }];
        await pay(bill, picks, await preview(bill, picks));
        // The payment closes a reopened bill.
        if (!print) await printSpecBill(spec, bill.partyId, bill.tabId);
        const after = await report();
        return {
          count: after.count - before.count,
          reduction: centsToDecimal(
            decimalToCents(after.reduction) - decimalToCents(before.reduction),
          ),
        };
      };

      const neverPrinted = await counted(false);
      const printed = await counted(true);

      expect(neverPrinted.count).toBeGreaterThan(0);
      expect(printed).toEqual(neverPrinted);
    },
  );

  it("charges a reader card what its preview showed", async () => {
    const { bill, picks } = await staysPaidAhead();

    const shown = await preview(bill, picks, reader);
    const paid = await payForItems(
      { ...specDeps(spec), provider: new SimulatorPaymentProvider(venue.db) },
      venue.cfg,
      bill.tabId,
      await specPayRequest(spec, bill, picks, { ...reader, applied: shown }),
      venue.operator,
      null,
    );

    expect(paid.payment.outcome).toBe("received");
    expect(await totalOf(paid.billId)).toBe(shown);
  });

  it("names the source bill's row for the part of a dish's discount a split copies, where it no longer holds", async () => {
    const bill = await billWith([
      [ordinary.Soup, "1"],
      [venue.item("Water"), "1"],
    ]);
    const soup = await specLineId(spec, bill.tabId, "Soup");
    await makeSpecRowOfTwo(spec, soup, 1200);
    // 6.50 of it goes with the Soup the split takes, which costs 6.00.
    const held = await hold({
      lineId: soup,
      action: "discount_amount",
      percentBp: null,
      amount: 1300,
    });
    const picks = [
      { lineId: soup, quantity: "1" },
      { lineId: await specLineId(spec, bill.tabId, "Water") },
    ];

    const shown = await refusalOf(preview(bill, picks));
    const paid = await refusalOf(pay(bill, picks, "2.00"));

    expect(shown).toMatchObject({
      code: "adjustment.no_longer_applies",
      params: { workingOrderId: bill.tabId, discounts: [{ discountId: held, why: "cut_down" }] },
    });
    const [copy] = (paid.params as { discounts: { discountId: string }[] }).discounts;
    expect(paid).toMatchObject({ code: "adjustment.no_longer_applies" });
    expect(copy!.discountId).not.toBe(held);
  });

  it.each([
    [
      "the start's time is not confirmed",
      () => ({
        ...specDeps(spec),
        backend: gateSeatOnStartClock(
          venue.backend,
          startClockGateHolds(
            startClockState(),
            () => true,
            () => false,
          ),
        ),
      }),
      "clock.unconfirmed",
    ],
    [
      "trading is stopped",
      () => ({ ...specDeps(spec), admission: new TradingAdmission() }),
      "venue.time_zone_not_ready",
    ],
  ] as const)("refuses as the payment does while %s", async (_, depsOf, code) => {
    const { bill, picks } = await staysPaidAhead();
    const deps = depsOf();

    const shown = await refusalOf(
      previewPayForItems(
        deps,
        venue.cfg,
        bill.tabId,
        { picks, method: "cash", tendered: "20.00" },
        venue.operator,
        null,
      ),
    );
    const paid = await refusalOf(
      payForItems(
        deps,
        venue.cfg,
        bill.tabId,
        await specPayRequest(spec, bill, picks, {
          method: "cash",
          applied: "12.00",
          tendered: "12.00",
        }),
        venue.operator,
        null,
      ),
    );

    expect(shown.code).toBe(code);
    expect(shown).toEqual(paid);
  });
});

describe("Pay for items' preview refuses what the payment refuses, in the payment's order", () => {
  const readerDeps = () => ({
    ...specDeps(spec),
    provider: new SimulatorPaymentProvider(venue.db),
  });

  it("refuses cash short of the figure before a discount that no longer holds", async () => {
    const { bill, soup } = await soupHoldingMoreThanItCosts();
    const picks = [{ lineId: soup }, { lineId: await specLineId(spec, bill.tabId, BEER) }];
    const short = { code: "management.request_invalid", params: { field: "tendered" } };

    const shown = await refusalOf(preview(bill, picks, { method: "cash", tendered: "0.00" }));
    const paid = await refusalOf(
      payForItems(
        specDeps(spec),
        venue.cfg,
        bill.tabId,
        await specPayRequest(spec, bill, picks, {
          method: "cash",
          applied: "3.00",
          tendered: "0.00",
        }),
        venue.operator,
        null,
      ),
    );

    expect(shown).toEqual(short);
    expect(paid).toEqual(short);
  });

  it.each([
    ["cash", { method: "cash", tendered: "15.00" }],
    ["a hand-keyed card", { method: "card" }],
    ["a reader card", { method: "card", entry: "reader" }],
  ] as const)("refuses %s while the department has no operation description", async (_, ask) => {
    const bill = await billWith([
      [venue.item("Red wine bottle"), "1"],
      [venue.item("Tarta"), "1"],
    ]);
    const picks = [{ lineId: await specLineId(spec, bill.tabId, "Tarta") }];
    const request = await specPayRequest(spec, bill, picks, { ...ask, applied: "15.00" });
    const held = await venue.db
      .select({ id: departments.id, operationDescription: departments.operationDescription })
      .from(departments);
    await venue.db.update(departments).set({ operationDescription: null });
    try {
      const shown = await refusalOf(preview(bill, picks, ask));
      const paid = await refusalOf(
        payForItems(readerDeps(), venue.cfg, bill.tabId, request, venue.operator, null),
      );

      expect(shown.code).toBe("department.operation_description_required");
      expect(paid).toEqual(shown);
    } finally {
      for (const { id, operationDescription } of held)
        await venue.db
          .update(departments)
          .set({ operationDescription })
          .where(eq(departments.id, id));
    }
  });

  it("names a discount held as two rows by the row the bill's list shows, when only its second row's dish is chosen", async () => {
    const bill = await billWith([
      [ordinary.Soup, "1", "with bread"],
      [venue.item(BEER), "1"],
      [venue.item("Flan"), "1"],
    ]);
    const soup = await specLineId(spec, bill.tabId, "Soup");
    const together = {
      action: "discount_amount",
      percentBp: null,
      givenTogether: randomUUID(),
    } as const;
    const flan = await specLineId(spec, bill.tabId, "Flan");
    const restoreIds = mockRowIdOrder("ascending");
    let first: string;
    try {
      first = await hold({ ...together, lineId: flan, amount: 100 });
      await hold({ ...together, lineId: soup, amount: 700 });
    } finally {
      restoreIds();
    }
    // 7.00 of the 8.00 is the Soup's, which costs 6.00 once its Bread is cancelled.
    await inTx(venue, async (tx) => {
      const [bread] = await tx
        .select({ lineNo: workingOrderLines.lineNo })
        .from(workingOrderLines)
        .where(eq(workingOrderLines.parentLineId, soup));
      await cancelLine(
        tx,
        venue.cfg,
        bill.tabId,
        bread!.lineNo,
        undefined,
        venue.operator.personId,
      );
    });
    const listed = await inTx(venue, async (tx) => {
      const { bill: held, worked } = await readHeldBillDiscounts(tx, bill.tabId);
      return discountViewsOf(held!, worked);
    });
    const picks = [{ lineId: soup }, { lineId: await specLineId(spec, bill.tabId, BEER) }];

    const shown = await refusalOf(preview(bill, picks));
    const paid = await refusalOf(pay(bill, picks, "3.00"));

    expect(listed).toMatchObject([{ id: first, amount: "8.00", holds: "cut_down" }]);
    expect(shown).toMatchObject({
      code: "adjustment.no_longer_applies",
      params: { workingOrderId: bill.tabId, discounts: [{ discountId: first, amount: "8.00" }] },
    });
    expect(paid.code).toBe("adjustment.no_longer_applies");
  });
});

// Last: publishing the Lunch menu groups a Soup and a Hake as a Lunch on every later bill.
describe("Pay for items' preview moves a share of a bill as the regrouping moves it", () => {
  let lunch: SpecLunch;
  beforeAll(async () => {
    lunch = await addSpecLunch(spec);
  });

  /** A bill holding Water and a Lunch moved onto it from a bill holding `percentBp` off, and so
   * its share of that; and the Lunch's dishes' lines. */
  async function lunchMovedOnto(percentBp: number) {
    const source = await lunchBill(spec, lunch);
    await hold({ workingOrderId: source.tabId, percentBp });
    const bill: Bill = {
      partyId: source.partyId,
      tabId: await inTx(venue, (tx) => insertPartyBill(tx, venue.cfg, source.partyId)),
    };
    await inTx(venue, async (tx) => {
      await tx
        .update(workingOrders)
        .set({ dining: "takeaway" })
        .where(eq(workingOrders.id, bill.tabId));
      await placeGroups(tx, venue.cfg, bill.partyId, {
        operatorId: venue.operator.personId,
        billId: bill.tabId,
        groups: [{ lines: [{ menuItemId: venue.item("Water"), quantity: "1" }], release: "fire" }],
      });
    });
    const soup = await specLineId(spec, source.tabId, "Soup");
    const hake = await specLineId(spec, source.tabId, "Hake");
    const lemonade = await specLineId(spec, source.tabId, "Lemonade");
    const command = await commandFor(venue, source.partyId);
    await inTx(venue, (tx) =>
      moveDishes(tx, venue.cfg, source.tabId, bill.tabId, [soup, hake, lemonade], command),
    );
    return { bill, soup, hake, lemonade };
  }

  /** Holds `amount` off the dish `lineId` as a share of the bill `share` came from (D8), given
   * before `share`, so it takes first; unlike a discount given on the dish, it keeps the dish in its
   * set menu (spec 6.7). */
  function holdShareOn(lineId: string, share: PendingDiscount, amount: number) {
    return hold({
      lineId,
      action: "discount_amount",
      percentBp: null,
      amount,
      origin: "bill_share",
      sharedFrom: share.sharedFrom,
      sharedFromBillName: share.sharedFromBillName,
      sharedFromPercentBp: share.sharedFromPercentBp,
      position: share.position - 1,
    });
  }

  it.each([
    ["nothing", null],
    ["3.10", "3.10"],
    ["3.11", "3.11"],
  ] as const)(
    "moves a Lunch menu's 8.40 share of a bill onto the Soup and the Lemonade the Hake leaves, %s paid ahead",
    async (_, paidAhead) => {
      const { bill, soup, hake, lemonade } = await lunchMovedOnto(6000);
      const menu = await specLineId(spec, bill.tabId, "Lunch menu");
      expect(await inTx(venue, (tx) => readPendingDiscounts(tx, [bill.tabId]))).toMatchObject([
        { origin: "bill_share", amount: 840, lineId: menu },
      ]);
      if (paidAhead !== null) await advance(bill, paidAhead);
      const picks = [{ lineId: hake }];

      if (paidAhead === "3.11") {
        const below = { code: "bill.below_advances", params: { excess: "0.01" } };
        expect(await refusalOf(preview(bill, picks))).toMatchObject(below);
        expect(await refusalOf(pay(bill, picks, "14.00"))).toMatchObject(below);
      } else {
        expect(await preview(bill, picks)).toBe("14.00");
        expect(await totalOf(await pay(bill, picks, "14.00"))).toBe("14.00");
      }
      if (paidAhead === null) {
        expect(await totalOf(bill.tabId)).toBe("3.10");
        expect(await inTx(venue, (tx) => readPendingDiscounts(tx, [bill.tabId]))).toEqual(
          expect.arrayContaining([
            expect.objectContaining({ origin: "bill_share", lineId: soup, amount: 600 }),
            expect.objectContaining({ origin: "bill_share", lineId: lemonade, amount: 240 }),
          ]),
        );
      }
    },
  );

  it("moves a printed Lunch menu's share of a bill, given again on its reopened bill, as on the same bill never printed", async () => {
    /** Pays 14.00 for the Hake of a bill holding a Lunch menu's 8.40 share, printed first when
     * `print`; what the preview showed, the bill left and what it holds, by dish, each row saying
     * whether it names the bill the share came from: held on the bill never printed, and on the
     * printed bill's corrected receipt, as the payment closes the reopened bill. */
    const payHake = async (print: boolean) => {
      const { bill, hake } = await lunchMovedOnto(6000);
      const [share] = await inTx(venue, (tx) => readPendingDiscounts(tx, [bill.tabId]));
      if (print) {
        await serveSpecBill(spec, bill.partyId, bill.tabId);
        await printSpecBill(spec, bill.partyId, bill.tabId);
      }
      const recorded = () =>
        venue.db
          .select({
            id: adjustments.id,
            lineId: adjustments.lineId,
            amount: adjustments.reduction,
            sharedFromBillName: adjustments.sharedFromBillName,
          })
          .from(adjustments)
          .where(eq(adjustments.workingOrderId, bill.tabId));
      const before = new Set((await recorded()).map(({ id }) => id));
      const picks = [{ lineId: hake }];
      const shown = await preview(bill, picks);
      await pay(bill, picks, "14.00");
      const names = new Map(
        (
          await venue.db
            .select({ id: workingOrderLines.id, name: workingOrderLines.name })
            .from(workingOrderLines)
            .where(eq(workingOrderLines.workingOrderId, bill.tabId))
        ).map(({ id, name }) => [id, name]),
      );
      const rows = print
        ? (await recorded()).filter(({ id }) => !before.has(id))
        : await inTx(venue, (tx) => readPendingDiscounts(tx, [bill.tabId]));
      const held = rows
        .map((row) => ({
          on: names.get(row.lineId!) ?? null,
          amount: row.amount,
          namesSource: row.sharedFromBillName === share!.sharedFromBillName,
        }))
        .sort((a, b) => String(a.on).localeCompare(String(b.on)));
      if (print) expect(await expectCorrectedRowsAddUp(venue, bill.tabId)).toBe(1);
      return { shown, total: await totalOf(bill.tabId), held };
    };

    const neverPrinted = await payHake(false);
    const printed = await payHake(true);

    expect(neverPrinted.total).toBe("3.10");
    expect(neverPrinted.held).toEqual([
      { on: "Lemonade", amount: 240, namesSource: true },
      { on: "Soup", amount: 600, namesSource: true },
    ]);
    expect(printed).toEqual(neverPrinted);
  });

  /** Reopens the closed bill in place, as Reopen does. */
  async function reopen(bill: Bill) {
    const [{ revision }] = await venue.db
      .select({ revision: workingOrders.revision })
      .from(workingOrders)
      .where(eq(workingOrders.id, bill.tabId));
    await inTx(venue, (tx) =>
      reopenBill(tx, specDeps(spec), venue.cfg, bill.tabId, revision, {
        personId: venue.operator.personId,
        sessionId: randomUUID(),
      }),
    );
  }

  /** A printed bill holding a Lunch menu's 8.40 share of a bill, reopened in place; its Hake. */
  async function reopenedLunchShare() {
    const { bill, hake } = await lunchMovedOnto(6000);
    await serveSpecBill(spec, bill.partyId, bill.tabId);
    await printSpecBill(spec, bill.partyId, bill.tabId);
    await reopen(bill);
    return { bill, hake };
  }

  it("moves a printed Lunch menu's share of a bill off its reopened bill by a plain move, leaving 3.10", async () => {
    const { bill, hake } = await reopenedLunchShare();
    const command = await commandFor(venue, bill.partyId);

    await inTx(venue, (tx) => moveDishes(tx, venue.cfg, bill.tabId, null, [hake], command));

    expect(await totalOf(bill.tabId)).toBe("3.10");
  });

  it.each(["Pay for items", "a plain move"] as const)(
    "prints the receipt corrected to 3.10 when the Lunch's Hake leaves by %s, its rows adding up to it",
    async (route) => {
      const { bill, hake } = await lunchMovedOnto(6000);
      await serveSpecBill(spec, bill.partyId, bill.tabId);
      const { saleId } = await printSpecBill(spec, bill.partyId, bill.tabId);

      if (route === "Pay for items") await pay(bill, [{ lineId: hake }], "14.00");
      else {
        await reopen(bill);
        const command = await commandFor(venue, bill.partyId);
        const { billId } = await inTx(venue, (tx) =>
          moveDishes(tx, venue.cfg, bill.tabId, null, [hake], command),
        );
        await printSpecBill(spec, bill.partyId, billId);
      }

      const printed = await correctedReceipt(saleId);
      expect(printed.total).toBe("3.10");
      expect(await expectCorrectedRowsAddUp(venue, bill.tabId)).toBe(1);
      expect(
        printed.lines.map((row) => [
          Object.values(row.descriptions)[0],
          row.gross,
          ...(row.adjustments ?? []).map(({ kind, amount }) => `${kind} ${amount}`),
        ]),
      ).toEqual([
        ["Agua mineral", "0.54", "discount 1.46"],
        ["Soup", "1.32"],
        ["Hake", "3.51"],
        ["Lemonade", "0.77"],
        ["Lunch menu", "-3.51", "discount 8.40", "discount 3.51"],
        ["Soup", "0.30"],
        ["Lemonade", "0.17"],
      ]);
      expect(printed.vatBreakdown).toEqual([
        { rate: "10.00", base: "1.96", tax: "0.20" },
        { rate: "21.00", base: "0.78", tax: "0.16" },
      ]);
    },
  );

  it("prints the full invoice corrected to 3.10 when the Lunch's Hake is paid for, its rows adding up to it", async () => {
    const { bill, hake } = await lunchMovedOnto(6000);
    await serveSpecBill(spec, bill.partyId, bill.tabId);
    await venue.db.update(taxpayer).set({ taxpayerDomicile: "Calle Fiscal 8, 28001 Madrid" });
    await setOrderInvoiceChoice(venue.db, venue.backend, venue.cfg, bill.tabId, {
      revision: await inTx(venue, (tx) => readOrderRevision(tx, bill.tabId)),
      invoiceType: "F1",
      recipient: {
        taxId: "B12345674",
        legalName: "Harbour Foods",
        address: "2 Main Street, 28013 Madrid, Madrid",
        countryCode: "ES",
      },
    });
    const { saleId } = await printSpecBill(spec, bill.partyId, bill.tabId);

    await pay(bill, [{ lineId: hake }], "14.00");

    const printed = await correctedReceipt(saleId);
    expect(printed.total).toBe("3.10");
    expect(await expectCorrectedRowsAddUp(venue, bill.tabId)).toBe(1);
    expect(
      printed.lines.map((row) => [
        Object.values(row.descriptions)[0],
        row.gross,
        row.net?.base,
        row.net?.unitPrice,
        ...(row.adjustments ?? []).map(({ kind, amount }) => `${kind} ${amount}`),
      ]),
    ).toEqual([
      ["Agua mineral", "0.54", "0.49", "1.82", "discount 1.46"],
      ["Soup", "1.32", "1.20", "1.20"],
      ["Hake", "0.00", "0.00", "3.19", "comp 3.51"],
      ["Lemonade", "0.77", "0.64", "0.64"],
      ["Lunch menu", "0.00", "0.00", "0.00", "discount 8.40"],
      ["Soup", "0.30", "0.27", "0.27"],
      ["Lemonade", "0.17", "0.14", "0.14"],
    ]);
    expect(printed.vatBreakdown).toEqual([
      { rate: "10.00", base: "1.96", tax: "0.20" },
      { rate: "21.00", base: "0.78", tax: "0.16" },
    ]);
  });

  /** A printed takeaway bill holding two Lunch menus, each Soup, Hake and Lemonade; its receipt. */
  async function twoLunchesPrinted() {
    const bill = await lunchBill(spec, lunch, lunch.versionId, [
      lunch.items.Soup,
      lunch.items.Hake,
      lunch.items.Lemonade,
    ]);
    await serveSpecBill(spec, bill.partyId, bill.tabId);
    const { saleId } = await printSpecBill(spec, bill.partyId, bill.tabId);
    return { bill, saleId };
  }

  /** The bill's dish lines of the Lunch menu that holds its first Hake. */
  async function firstLunchOf(bill: Bill): Promise<string[]> {
    const hake = await specLineId(spec, bill.tabId, "Hake");
    const [{ menu }] = await venue.db
      .select({ menu: workingOrderLines.setMenuLineId })
      .from(workingOrderLines)
      .where(eq(workingOrderLines.id, hake));
    const dishes = await venue.db
      .select({ id: workingOrderLines.id })
      .from(workingOrderLines)
      .where(eq(workingOrderLines.setMenuLineId, menu!));
    return dishes.map(({ id }) => id);
  }

  /** What a corrected receipt prints, row by row: name, quantity, gross and adjustments. */
  const rowsOf = (printed: Awaited<ReturnType<typeof correctedReceipt>>) =>
    printed.lines.map((row) => [
      Object.values(row.descriptions)[0],
      row.quantity,
      row.gross,
      ...(row.adjustments ?? []).map(({ kind, amount }) => `${kind} ${amount}`),
    ]);

  it("corrects the receipt to 23.50 when one of two Lunches' Hake is paid for", async () => {
    const { bill, saleId } = await twoLunchesPrinted();

    await pay(bill, [{ lineId: await specLineId(spec, bill.tabId, "Hake") }], "14.00");

    expect(await totalOf(bill.tabId)).toBe("23.50");
    const printed = await correctedReceipt(saleId);
    expect(printed.total).toBe("23.50");
    expect(await expectCorrectedRowsAddUp(venue, bill.tabId)).toBe(1);
    expect(rowsOf(printed)).toEqual([
      ["Soup", "1", "3.29"],
      ["Hake", "1", "8.79"],
      ["Lemonade", "1", "1.92"],
      ["Soup", "1", "3.29"],
      ["Hake", "1", "8.79"],
      ["Lemonade", "1", "1.92"],
      ["Lunch menu", "1", "-4.40", "discount 4.40"],
      ["Lunch menu", "1", "-4.39", "discount 4.39"],
      ["Soup", "1", "2.71"],
      ["Lemonade", "1", "1.58"],
    ]);
  });

  it("prints a copy of the first correction as it was first printed, once the other Lunch's Hake is paid for too", async () => {
    const { bill, saleId } = await twoLunchesPrinted();
    const payHake = async () =>
      pay(bill, [{ lineId: await specLineId(spec, bill.tabId, "Hake") }], "14.00");
    await payHake();
    const { id: first } = venue.db.get<{ id: string }>(
      sql`select id from sales where corrects_sale_id = ${saleId}`,
    )!;
    const copy = () =>
      inTx(venue, (tx) => readTransactionReceipt(venue.backend, tx, venue.cfg, first));
    const asFiled = rowsOf(await copy());

    await payHake();

    expect(rowsOf(await copy())).toEqual(asFiled);
    expect(await expectCorrectedRowsAddUp(venue, bill.tabId)).toBe(2);
  });

  it("corrects the receipt to 14.00 when one of two Lunches is paid for whole", async () => {
    const { bill, saleId } = await twoLunchesPrinted();
    const picks = (await firstLunchOf(bill)).map((lineId) => ({ lineId }));
    expect(picks).toHaveLength(3);

    await pay(bill, picks, "14.00");

    expect(await totalOf(bill.tabId)).toBe("14.00");
    const printed = await correctedReceipt(saleId);
    expect(printed.total).toBe("14.00");
    expect(await expectCorrectedRowsAddUp(venue, bill.tabId)).toBe(1);
    expect(rowsOf(printed)).toEqual([
      ["Soup", "1", "3.29"],
      ["Hake", "1", "8.79"],
      ["Lemonade", "1", "1.92"],
      ["Soup", "1", "3.29"],
      ["Hake", "1", "8.79"],
      ["Lemonade", "1", "1.92"],
      ["Lunch menu", "1", "-7.00", "discount 7.00"],
      ["Lunch menu", "1", "-7.00", "discount 7.00"],
    ]);
  });

  it("names the share it re-homes by the row held, where a home it gives part of the share cannot take it", async () => {
    const { bill, soup, hake } = await lunchMovedOnto(4000);
    const [share] = await inTx(venue, (tx) => readPendingDiscounts(tx, [bill.tabId]));
    // The Lemonade takes 3.50 of the 5.60 share; the Soup, 5.00 off its 6.00, 1.00 of the 2.10 left.
    await holdShareOn(soup, share!, 500);
    await advance(bill, "2.00");
    const picks = [{ lineId: hake }];
    const notHolding = {
      why: "cut_down",
      on: { kind: "dish", targetName: "Soup" },
      action: "discount_amount",
      percentBp: null,
      amount: "2.10",
    };

    const shown = await refusalOf(preview(bill, picks));
    const paid = await refusalOf(pay(bill, picks, "14.00"));

    const menu = await specLineId(spec, bill.tabId, "Lunch menu");
    expect(share).toMatchObject({ lineId: menu, action: "discount_amount", amount: 560 });
    expect(shown).toEqual({
      code: "adjustment.no_longer_applies",
      params: {
        workingOrderId: bill.tabId,
        discounts: [
          {
            discountId: share!.id,
            why: "cut_down",
            on: { kind: "dish", targetName: "Lunch menu" },
            action: "discount_amount",
            percentBp: null,
            amount: "5.60",
          },
        ],
      },
    });
    expect(paid).toMatchObject({
      code: "adjustment.no_longer_applies",
      params: { workingOrderId: bill.tabId, discounts: [notHolding] },
    });
  });

  it("names the share it re-homes by the row held, where the home keeping the share cannot take its part", async () => {
    const { bill, soup, hake } = await lunchMovedOnto(6000);
    const [share] = await inTx(venue, (tx) => readPendingDiscounts(tx, [bill.tabId]));
    // The Soup keeps 4.90 of the 8.40 share, more than the 3.00 it holds leaves of its 6.00.
    await holdShareOn(soup, share!, 300);
    await advance(bill, "2.00");
    const picks = [{ lineId: hake }];

    const shown = await refusalOf(preview(bill, picks, { method: "card", entry: "reader" }));

    const menu = await specLineId(spec, bill.tabId, "Lunch menu");
    expect(share).toMatchObject({ lineId: menu, action: "discount_amount", amount: 840 });
    expect(shown).toEqual({
      code: "adjustment.no_longer_applies",
      params: {
        workingOrderId: bill.tabId,
        discounts: [
          {
            discountId: share!.id,
            why: "cut_down",
            on: { kind: "dish", targetName: "Lunch menu" },
            action: "discount_amount",
            percentBp: null,
            amount: "8.40",
          },
        ],
      },
    });
  });

  it("corrects the receipt to 23.50 when two Lunches were ordered as quantities of two and one Hake is paid for", async () => {
    const bill = await seatWithNoAllergies(venue, await venue.table(randomUUID()));
    await inTx(venue, async (tx) => {
      await addProducts(tx, await requireMenuRoot(tx, venue.tables.menuId), [lunch.lemonadeId]);
      await publishWorkingMenu(tx, venue.tables.menuId);
      const [lemonade] = await tx
        .select({ id: menuItems.id })
        .from(menuItems)
        .where(
          and(eq(menuItems.menuId, venue.tables.menuId), eq(menuItems.productId, lunch.lemonadeId)),
        );
      await tx
        .update(workingOrders)
        .set({ dining: "takeaway" })
        .where(eq(workingOrders.id, bill.tabId));
      await placeGroups(tx, venue.cfg, bill.partyId, {
        operatorId: venue.operator.personId,
        billId: bill.tabId,
        groups: [
          {
            lines: [ordinary.Soup, ordinary.Hake, lemonade!.id].map((menuItemId) => ({
              menuItemId,
              quantity: "2",
            })),
            release: "fire",
          },
        ],
      });
    });
    await serveSpecBill(spec, bill.partyId, bill.tabId);
    const { saleId } = await printSpecBill(spec, bill.partyId, bill.tabId);

    await pay(bill, [{ lineId: await specLineId(spec, bill.tabId, "Hake") }], "14.00");

    expect(await totalOf(bill.tabId)).toBe("23.50");
    expect(await expectCorrectedRowsAddUp(venue, bill.tabId)).toBe(1);
    expect(rowsOf(await correctedReceipt(saleId))).toEqual([
      ["Soup", "2", "6.58"],
      ["Hake", "2", "17.58"],
      ["Lemonade", "2", "3.84"],
      ["Lunch menu", "1", "-4.40", "discount 4.40"],
      ["Lunch menu", "1", "-4.39", "discount 4.39"],
      ["Soup", "1", "2.71"],
      ["Lemonade", "1", "1.58"],
    ]);
  });
});
