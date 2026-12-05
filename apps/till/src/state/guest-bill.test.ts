import { describe, expect, it } from "vitest";
import type { PendingDiscountView } from "@waitron/shared";
import type { TabLine } from "../api/kitchen-api.js";
import type { BillBalance } from "../api/payments-api.js";
import type { BillPaying } from "./table-pay-quote.js";
import { guestBillView, showsGuestBill, type GuestBillSource } from "./guest-bill.js";

const balance = (over: Partial<BillBalance> = {}): BillBalance => ({
  workingOrderId: "wo-1",
  status: "open",
  total: "20.00",
  received: "0.00",
  reserved: "0.00",
  outstanding: "20.00",
  tips: "0.00",
  payments: [],
  ...over,
});

const paying = (over: Partial<BillPaying> = {}): BillPaying => ({
  surface: "table",
  billId: "bill-1",
  visit: 1,
  id: 1,
  way: "whole",
  amount: "20.00",
  lines: [],
  balance: null,
  asked: null,
  preview: null,
  expectedEdit: null,
  refusal: null,
  taken: null,
  refunded: null,
  busy: false,
  ...over,
});

const unpaid = { hasPayments: false, total: "20.00" };

describe("showsGuestBill", () => {
  it("shows on a table's whole, unpaid, unprinted bill at a venue with tips on", () => {
    expect(showsGuestBill(paying(), true, unpaid)).toBe(true);
    expect(showsGuestBill(paying({ balance: balance() }), true, unpaid)).toBe(true);
  });

  it.each<[string, Partial<BillPaying>]>([
    ["at the counter", { surface: "counter" }],
    ["paying a part", { way: "contribution" }],
    ["on a printed bill", { printed: true }],
    ["with a payment shown", { taken: {} as NonNullable<BillPaying["taken"]> }],
    ["with a refusal shown", { refusal: {} as NonNullable<BillPaying["refusal"]> }],
    ["once handed back", { guestHandedBack: true }],
    ["with money received", { balance: balance({ received: "5.00" }) }],
    ["with money held", { balance: balance({ reserved: "5.00" }) }],
    ["on a zero total", { balance: balance({ total: "0.00" }) }],
  ])("is skipped %s", (_, over) => {
    expect(showsGuestBill(paying(over), true, unpaid)).toBe(false);
  });

  it("is skipped with tips off", () => {
    expect(showsGuestBill(paying(), false, unpaid)).toBe(false);
  });

  it("reads the party bill until the box's balance is read", () => {
    expect(showsGuestBill(paying(), true, { hasPayments: true, total: "20.00" })).toBe(false);
    expect(showsGuestBill(paying(), true, { hasPayments: false, total: "0.00" })).toBe(false);
    expect(showsGuestBill(paying(), true, undefined)).toBe(false);
  });

  it("follows the box's balance over the party bill once read", () => {
    const read = paying({ balance: balance({ received: "5.00" }) });
    expect(showsGuestBill(read, true, unpaid)).toBe(false);
    expect(
      showsGuestBill(paying({ balance: balance() }), true, { ...unpaid, hasPayments: true }),
    ).toBe(true);
  });
});

function line(id: string, lineNo: number, over: Partial<TabLine> = {}): TabLine {
  return {
    customerName: "Beef burger",
    id,
    lineNo,
    stationId: "grill",
    changesAfterSending: null,
    movable: true,
    name: "Burg. beef",
    productId: "burger",
    parentProductId: null,
    parentLineNo: null,
    quantity: "1.000",
    priceQuantity: "1.000",
    unitPrecision: 0,
    unitPriceGross: "14.50",
    servedAt: null,
    courseId: "mains",
    sentAt: "2026-11-26T20:00:00.000Z",
    firedAt: "2026-11-26T20:00:00.000Z",
    state: "queued",
    groupId: "g1",
    note: null,
    listId: null,
    menuItemId: "offer-burger",
    portion: true,
    ...over,
  };
}

const extra = (id: string, parentLineNo: number) =>
  line(id, parentLineNo + 100, {
    customerName: "Cheese",
    name: "Cheese",
    productId: "cheese",
    parentLineNo,
    unitPriceGross: "1.00",
    listId: "toppings",
    stationId: null,
    state: null,
  });

const discount = (
  id: string,
  target: PendingDiscountView["target"],
  over: Partial<PendingDiscountView> = {},
): PendingDiscountView => ({
  id,
  target,
  action: "discount_percent",
  percentBp: 1000,
  amount: null,
  takes: "1.45",
  holds: "yes",
  origin: "given",
  reasonName: "Regular",
  ...over,
});

const source = (over: Partial<GuestBillSource> = {}): GuestBillSource => ({
  lines: [],
  discounts: [],
  receiptTradingName: "Casa Delgado",
  legalName: "Delgado e Hijos SL",
  table: "4",
  openedAt: "2026-11-26T20:58:00.000Z",
  languages: ["es-ES", "en-GB"],
  language: "en-GB",
  balance: null,
  ...over,
});

const summary = (view: ReturnType<typeof guestBillView>) =>
  view.rows.map((row) => [row.quantity, row.name, row.price, row.discounts.map(({ id }) => id)]);

describe("guestBillView", () => {
  it("folds identical one-portion dishes at one price, served or not", () => {
    const view = guestBillView(
      source({
        lines: [
          line("b1", 1),
          line("w1", 2, {
            customerName: "Water",
            name: "Agua",
            productId: "water",
            unitPriceGross: "2.50",
          }),
          line("b2", 3, { servedAt: "2026-11-26T20:30:00.000Z", state: "ready", movable: false }),
          line("b3", 4),
        ],
      }),
    );
    expect(summary(view)).toEqual([
      ["3", "Beef burger", "43.50", []],
      ["1", "Water", "2.50", []],
    ]);
  });

  it("keeps a dish with extras and a dish with its own discount alone", () => {
    const view = guestBillView(
      source({
        lines: [line("b1", 1), line("b2", 2), extra("c2", 2), line("b3", 3), line("b4", 4)],
        discounts: [discount("d-dish", { kind: "line", lineId: "b3" })],
      }),
    );
    expect(summary(view)).toEqual([
      ["2", "Beef burger", "29.00", []],
      ["1", "Beef burger", "15.50", []],
      ["1", "Beef burger", "14.50", ["d-dish"]],
    ]);
  });

  it("shows a quantity line's own quantity and price", () => {
    const view = guestBillView(
      source({
        lines: [
          line("e1", 1, {
            customerName: "Estrella beer",
            quantity: "2.000",
            unitPriceGross: "3.20",
          }),
        ],
      }),
    );
    expect(summary(view)).toEqual([["2", "Estrella beer", "6.40", []]]);
  });

  it("puts a discount on an extra under its dish", () => {
    const view = guestBillView(
      source({
        lines: [line("b1", 1), extra("c1", 1)],
        discounts: [discount("d-extra", { kind: "line", lineId: "c1" }, { takes: "0.10" })],
      }),
    );
    expect(summary(view)).toEqual([["1", "Beef burger", "15.50", ["d-extra"]]]);
    expect(view.billDiscounts).toEqual([]);
  });

  it("puts a set menu's discount under the set menu and a whole-bill one above Total", () => {
    const menu = line("m1", 1, {
      customerName: "Daily menu",
      name: "Menú",
      productId: null,
      unitPriceGross: "14.00",
      portion: false,
    });
    const view = guestBillView(
      source({
        lines: [menu, line("b1", 2), line("b2", 3)],
        setMenus: {
          copies: [],
          recorded: {},
          setMenus: [{ lineId: "m1", copyId: "copy-1", lineNo: 1 }],
          dishes: [
            {
              lineId: "b1",
              setMenuLineId: "m1",
              place: 0,
              productId: "burger",
              variantId: null,
              priceCents: 0,
              countsAsCourseId: "mains",
              movable: true,
            },
          ],
          exact: true,
        },
        discounts: [
          discount("d-bill", { kind: "bill" }, { action: "discount_amount", percentBp: null }),
          discount("d-menu", { kind: "set_menu", lineId: "m1" }, { takes: "1.40" }),
          discount("d-gone", { kind: "set_menu", lineId: null }),
        ],
      }),
    );
    expect(summary(view)).toEqual([
      ["1", "Daily menu", "14.00", ["d-menu"]],
      ["1", "Beef burger", "14.50", []],
      ["1", "Beef burger", "14.50", []],
    ]);
    expect(view.billDiscounts.map(({ id }) => id)).toEqual(["d-bill", "d-gone"]);
    expect(view.billDiscounts[0]!.adjustment).toEqual({ kind: "discount" });
  });

  it("words a comp and a percentage as the receipt's adjustment", () => {
    const view = guestBillView(
      source({
        lines: [line("b1", 1), line("b2", 2)],
        discounts: [
          discount(
            "d-comp",
            { kind: "line", lineId: "b1" },
            { action: "comp", percentBp: null, takes: "14.50" },
          ),
          discount("d-pct", { kind: "line", lineId: "b2" }),
        ],
      }),
    );
    expect(view.rows.map((row) => row.discounts[0]!.adjustment)).toEqual([
      { kind: "comp" },
      { kind: "discount", percentBp: 1000 },
    ]);
  });

  it("shows only discounts that take more than zero", () => {
    const view = guestBillView(
      source({
        lines: [line("b1", 1), line("b2", 2)],
        discounts: [
          discount("d-none", { kind: "line", lineId: "b1" }, { takes: "0.00" }),
          discount("d-bill", { kind: "bill" }, { takes: "0.00" }),
        ],
      }),
    );
    expect(summary(view)).toEqual([["2", "Beef burger", "29.00", []]]);
    expect(view.billDiscounts).toEqual([]);
  });

  it("has rows less discounts equal to the box's total, and no total until it is read", () => {
    const lines = [
      line("b1", 1),
      extra("c1", 1),
      line("b2", 2),
      line("w1", 3, { productId: "w", unitPriceGross: "2.50" }),
    ];
    const discounts = [
      discount("d-dish", { kind: "line", lineId: "b2" }),
      discount(
        "d-bill",
        { kind: "bill" },
        { action: "discount_amount", percentBp: null, takes: "2.00" },
      ),
    ];
    expect(guestBillView(source({ lines, discounts })).total).toBeNull();
    const view = guestBillView(source({ lines, discounts, balance: balance({ total: "29.05" }) }));
    const cents = (value: string) => Math.round(Number(value) * 100);
    const shown =
      view.rows.reduce(
        (sum, row) =>
          sum + cents(row.price) - row.discounts.reduce((s, d) => s + cents(d.takes), 0),
        0,
      ) - view.billDiscounts.reduce((sum, d) => sum + cents(d.takes), 0);
    expect(view.total).toBe("29.05");
    expect(shown).toBe(cents(view.total!));
  });

  it("is headed by the receipt's trading name, else the legal name", () => {
    expect(guestBillView(source()).venueName).toBe("Casa Delgado");
    expect(guestBillView(source({ receiptTradingName: null })).venueName).toBe(
      "Delgado e Hijos SL",
    );
  });
});
