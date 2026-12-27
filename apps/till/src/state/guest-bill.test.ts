import { describe, expect, it } from "vitest";
import { grossLockedLines } from "@waitron/menu/src/pricing.js";
import { decimal, subtractDecimal, sumDecimals, type PendingDiscountView } from "@waitron/shared";
import type { PartyBill } from "../api/floor-api.js";
import type { TabLine } from "../api/kitchen-api.js";
import type { BillBalance } from "../api/payments-api.js";
import type { BillPaying } from "./table-pay-quote.js";
import {
  guestBills,
  guestBillView,
  guestLanguage,
  pastGuestBill,
  showsGuestBill,
  type GuestBillFacts,
  type GuestBillParty,
  type GuestBillSource,
} from "./guest-bill.js";

const balance = (over: Partial<BillBalance> = {}): BillBalance => ({
  workingOrderId: "wo-1",
  revision: 4,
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
  it("shows a table's whole, unpaid bill", () => {
    expect(showsGuestBill(paying(), unpaid)).toBe(true);
    expect(showsGuestBill(paying({ balance: balance() }), unpaid)).toBe(true);
  });

  it("shows on a printed bill", () => {
    expect(showsGuestBill(paying({ printed: true, balance: balance() }), unpaid)).toBe(true);
  });

  it.each<[string, Partial<BillPaying>]>([
    ["at the counter", { surface: "counter" }],
    ["paying a part", { way: "contribution" }],
    ["with a payment shown", { taken: {} as NonNullable<BillPaying["taken"]> }],
    ["with a refusal shown", { refusal: {} as NonNullable<BillPaying["refusal"]> }],
    ["once handed back", { guestHandedBack: true }],
    ["with money received", { balance: balance({ received: "5.00" }) }],
    ["with money held", { balance: balance({ reserved: "5.00" }) }],
    ["on a zero total", { balance: balance({ total: "0.00" }) }],
  ])("is skipped %s", (_, over) => {
    expect(showsGuestBill(paying(over), unpaid)).toBe(false);
  });

  it("reads the party bill until the box's balance is read", () => {
    expect(showsGuestBill(paying(), { hasPayments: true, total: "20.00" })).toBe(false);
    expect(showsGuestBill(paying(), { hasPayments: false, total: "0.00" })).toBe(false);
    expect(showsGuestBill(paying(), undefined)).toBe(false);
  });

  it("follows the box's balance over the party bill once read", () => {
    const read = paying({ balance: balance({ received: "5.00" }) });
    expect(showsGuestBill(read, unpaid)).toBe(false);
    expect(showsGuestBill(paying({ balance: balance() }), { ...unpaid, hasPayments: true })).toBe(
      true,
    );
  });
});

describe("pastGuestBill", () => {
  const partyBill = (over: { hasPayments?: boolean; total?: string } = {}) =>
    ({ workingOrderId: "bill-1", ...unpaid, ...over }) as unknown as PartyBill;

  it("leaves the open Pay as it is while the guest's bill shows", () => {
    const open = paying({ balance: balance() });
    expect(pastGuestBill(open, [partyBill()])).toBe(open);
  });

  it("leaves it as it is while neither the balance nor the party bill is known", () => {
    const open = paying();
    expect(pastGuestBill(open, [])).toBe(open);
  });

  it.each<[string, Partial<BillPaying>, { hasPayments?: boolean }]>([
    ["money received", { balance: balance({ received: "5.00" }) }, {}],
    ["a refusal", { refusal: {} as NonNullable<BillPaying["refusal"]> }, {}],
    ["a payment taken", { taken: {} as NonNullable<BillPaying["taken"]> }, {}],
    ["the party bill's payments before the balance is read", {}, { hasPayments: true }],
  ])("marks it handed back once Pay shows %s", (_, over, bill) => {
    const past = pastGuestBill(paying(over), [partyBill(bill)]);
    expect(past.guestHandedBack).toBe(true);
    const later = { ...past, balance: balance(), refusal: null, taken: null };
    expect(showsGuestBill(later, partyBill())).toBe(false);
  });

  it("reads only the open bill's own party bill", () => {
    const other = { ...partyBill({ hasPayments: true }), workingOrderId: "bill-2" } as PartyBill;
    expect(pastGuestBill(paying(), [other]).guestHandedBack).toBeUndefined();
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
  lines: target.kind === "line" ? [{ lineId: target.lineId, takes: "1.45" }] : [],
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
  shownAt: "2026-11-26T20:58:00.000Z",
  languages: ["es-ES", "en-GB"],
  language: "en-GB",
  total: null,
  ...over,
});

const summary = (view: ReturnType<typeof guestBillView>) =>
  view.rows.map((row) => [row.quantity, row.name, row.price, row.discounts.map(({ id }) => id)]);

describe("guestLanguage", () => {
  const view = { languages: ["es-ES", "ca-ES"], language: "es-ES" };

  it("follows the guest's pick among the bill's languages", () => {
    expect(guestLanguage(view, "ca-ES")).toBe("ca-ES");
  });

  it("keeps the bill's language with no pick, or a pick the bill no longer offers", () => {
    expect(guestLanguage(view, null)).toBe("es-ES");
    expect(guestLanguage(view, "gl-ES")).toBe("es-ES");
  });
});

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

  it("folds a dish across rounds, courses and kitchen notes, as the receipt does", () => {
    const beer = { customerName: "Estrella beer", productId: "beer", unitPriceGross: "3.20" };
    const view = guestBillView(
      source({
        lines: [
          line("b1", 1),
          line("e1", 2, { ...beer, quantity: "2.000" }),
          line("b2", 3, {
            groupId: "g2",
            courseId: "starters",
            sentAt: "2026-11-26T21:15:00.000Z",
            firedAt: null,
            state: null,
          }),
          line("b3", 4, { note: "No onions" }),
          line("e2", 5, beer),
        ],
      }),
    );
    expect(summary(view)).toEqual([
      ["3", "Beef burger", "43.50", []],
      ["3", "Estrella beer", "9.60", []],
    ]);
  });

  it("folds dishes with the same extras, keeping other extras, answers, prices and a discounted dish apart", () => {
    const answer = {
      listName: { "en-GB": "Cooking" },
      listCustomerName: null,
      listKitchenName: null,
      labelName: { "en-GB": "Rare" },
      labelCustomerName: null,
      labelKitchenName: null,
    };
    const view = guestBillView(
      source({
        lines: [
          line("b1", 1),
          extra("c1", 1),
          line("b2", 2),
          extra("c2", 2),
          line("b3", 3),
          line("b4", 4),
          line("b5", 5, { unitPriceGross: "15.00" }),
          line("b6", 6, { optionSnapshots: [answer] }),
          line("b7", 7),
        ],
        discounts: [discount("d-dish", { kind: "line", lineId: "b4" })],
      }),
    );
    expect(summary(view)).toEqual([
      ["2", "Beef burger", "31.00", []],
      ["2", "Beef burger", "29.00", []],
      ["1", "Beef burger", "14.50", ["d-dish"]],
      ["1", "Beef burger", "15.00", []],
      ["1", "Beef burger", "14.50", []],
    ]);
  });

  it("folds dishes whose answers differ only in order, as the receipt does", () => {
    const names = { listCustomerName: null, listKitchenName: null };
    const labels = { labelCustomerName: null, labelKitchenName: null };
    const rare = { listName: { "en-GB": "Cooking" }, ...names, labelName: { "en-GB": "Rare" } };
    const reordered = { ...labels, labelName: { "en-GB": "Rare" }, ...names };
    const fries = { listName: { "en-GB": "Side" }, ...names, labelName: { "en-GB": "Fries" } };
    const view = guestBillView(
      source({
        lines: [
          line("b1", 1, {
            optionSnapshots: [
              { ...rare, ...labels },
              { ...fries, ...labels },
            ],
          }),
          line("b2", 2, {
            optionSnapshots: [
              { ...fries, ...labels },
              { listName: { "en-GB": "Cooking" }, ...reordered },
            ],
          }),
        ],
      }),
    );
    expect(summary(view)).toEqual([["2", "Beef burger", "29.00", []]]);
  });

  it("keeps apart dishes whose extras are priced per different quantities", () => {
    const cheese = (id: string, parentLineNo: number, priceQuantity: string) =>
      line(id, parentLineNo + 100, {
        customerName: "Cheese",
        productId: "cheese",
        parentLineNo,
        quantity: "2.000",
        priceQuantity,
        unitPriceGross: "1.00",
        listId: "toppings",
      });
    const view = guestBillView(
      source({
        lines: [line("b1", 1), cheese("c1", 1, "2.000"), line("b2", 2), cheese("c2", 2, "1.000")],
      }),
    );
    expect(summary(view)).toEqual([
      ["1", "Beef burger", "15.50", []],
      ["1", "Beef burger", "16.50", []],
    ]);
  });

  it("keeps measured lines apart", () => {
    const ham = {
      customerName: "Ham",
      productId: "ham",
      unitPrecision: 3,
      quantity: "0.100",
      unitPriceGross: "80.00",
    };
    const view = guestBillView(source({ lines: [line("h1", 1, ham), line("h2", 2, ham)] }));
    expect(summary(view)).toEqual([
      ["0.1", "Ham", "8.00", []],
      ["0.1", "Ham", "8.00", []],
    ]);
  });

  it("gives each measured dish, or dish with a measured extra, a row of its own, as the receipt does", () => {
    const g = { quantity: "600.000", unitName: { es: "g", en: "g" }, unitPriceGross: "0.02" };
    const own = { ...g, hardwareUnit: "g" as const };
    const units = (over: Partial<TabLine>[]) =>
      guestBillView(source({ lines: over.map((each, at) => line(`d${at}`, at + 1, each)) }));
    const rows = units([own, own, g]).rows;
    expect(rows.map((row) => [row.quantity, row.hardwareUnit])).toEqual([
      ["600", "g"],
      ["600", "g"],
      ["600", undefined],
    ]);
    const lines = [own, g, own].flatMap((unit, at) => [
      line(`d${at}`, at + 1),
      { ...extra(`x${at}`, at + 1), ...unit },
    ]);
    const split = guestBillView(source({ lines })).rows;
    expect(split.map(({ quantity }) => quantity)).toEqual(["1", "1", "1"]);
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

  it("shows a set menu as the receipt does: its price, a dish costing more with a plus, a covered dish not at all", () => {
    const menu = line("m1", 1, {
      customerName: "Daily menu",
      name: "Menu of the day",
      productId: null,
      unitPriceGross: "14.00",
      portion: false,
    });
    const placed = (lineId: string) => ({
      lineId,
      setMenuLineId: "m1",
      place: 0,
      productId: "burger",
      variantId: null,
      priceCents: 0,
      countsAsCourseId: "mains",
      movable: true,
    });
    const view = guestBillView(
      source({
        lines: [
          menu,
          line("s1", 2, { customerName: "Soup", productId: "soup", unitPriceGross: "0.00" }),
          line("b1", 3, { unitPriceGross: "2.00" }),
          line("b2", 4),
          line("s2", 5, { unitPriceGross: "0.00" }),
          extra("c1", 5),
        ],
        setMenus: {
          copies: [],
          recorded: {},
          setMenus: [{ lineId: "m1", copyId: "copy-1", lineNo: 1 }],
          dishes: [placed("s1"), placed("b1"), placed("s2")],
          exact: true,
        },
        discounts: [
          discount("d-bill", { kind: "bill" }, { action: "discount_amount", percentBp: null }),
          discount("d-menu", { kind: "set_menu", lineId: "m1" }, { takes: "1.40" }),
          discount("d-extra", { kind: "line", lineId: "c1" }, { takes: "0.10" }),
          discount("d-gone", { kind: "set_menu", lineId: null }),
        ],
      }),
    );
    expect(summary(view)).toEqual([
      ["1", "Daily menu", "14.00", ["d-menu"]],
      ["1", "Beef burger", "2.00", []],
      ["1", "Beef burger", "14.50", []],
      ["1", "Beef burger", "1.00", ["d-extra"]],
    ]);
    expect(view.rows.at(-1)!.dishPrice).toBeNull();
    expect(view.rows.map(({ surcharge }) => surcharge)).toEqual([false, true, false, false]);
    expect(view.billDiscounts.map(({ id }) => id)).toEqual(["d-bill", "d-gone"]);
    expect(view.billDiscounts[0]!.adjustment).toEqual({ kind: "discount" });
  });

  it("shows a discount on both of two dishes under each by its own share once one is free", () => {
    const view = guestBillView(
      source({
        lines: [line("b1", 1), line("b2", 2)],
        discounts: [
          discount(
            "d-free",
            { kind: "line", lineId: "b1" },
            { action: "comp", percentBp: null, takes: "14.50" },
          ),
          discount(
            "d-pct",
            { kind: "line", lineId: "b1" },
            {
              lines: [
                { lineId: "b1", takes: "0.00" },
                { lineId: "b2", takes: "1.45" },
              ],
            },
          ),
        ],
      }),
    );
    expect(view.rows.map((row) => row.discounts.map(({ id, takes }) => [id, takes]))).toEqual([
      [["d-free", "14.50"]],
      [["d-pct", "1.45"]],
    ]);
    expect(view.billDiscounts).toEqual([]);
  });

  it("splits a discount's amount between the rows of the dishes it sits on", () => {
    const view = guestBillView(
      source({
        lines: [line("b1", 1), extra("c1", 1), line("b2", 2), extra("c2", 2)],
        discounts: [
          discount(
            "d-pct",
            { kind: "line", lineId: "b2" },
            {
              takes: "3.10",
              lines: [
                { lineId: "b1", takes: "1.45" },
                { lineId: "c1", takes: "0.10" },
                { lineId: "b2", takes: "1.45" },
                { lineId: "c2", takes: "0.10" },
              ],
            },
          ),
        ],
      }),
    );
    expect(view.rows.map((row) => row.discounts.map(({ id, takes }) => [id, takes]))).toEqual([
      [["d-pct", "1.55"]],
      [["d-pct", "1.55"]],
    ]);
    expect(view.billDiscounts).toEqual([]);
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

  it("has rows less discounts equal to the box's total, measured lines included", () => {
    const lines = [
      line("b1", 1),
      extra("c1", 1),
      line("b2", 2),
      line("w1", 3, { productId: "w", unitPriceGross: "2.50" }),
      line("h1", 4, {
        customerName: "Ham",
        productId: "ham",
        unitPrecision: 3,
        quantity: "0.500",
        priceQuantity: "0.100",
        unitPriceGross: "1.20",
      }),
      line("k1", 5, {
        customerName: "Manchego",
        productId: "manchego",
        unitPrecision: 3,
        quantity: "0.250",
        unitPriceGross: "12.00",
      }),
      line("t1", 6, { customerName: "Toast", productId: "toast", unitPriceGross: "3.00" }),
      line("t2", 106, {
        customerName: "Butter",
        productId: "butter",
        parentLineNo: 6,
        quantity: "50.000",
        priceQuantity: "50.000",
        unitPriceGross: "0.80",
      }),
    ];
    const discounts = [
      discount("d-dish", { kind: "line", lineId: "b2" }),
      discount(
        "d-bill",
        { kind: "bill" },
        { action: "discount_amount", percentBp: null, takes: "2.00" },
      ),
    ];
    const boxTotal = subtractDecimal(
      grossLockedLines(
        lines.map((row) => ({
          grossUnitPrice: row.unitPriceGross,
          quantity: row.quantity,
          priceQuantity: row.priceQuantity!,
          name: row.customerName,
          descriptions: {},
          category: null,
        })),
      ).total,
      sumDecimals(discounts.map(({ takes }) => decimal(takes))),
    );
    const view = guestBillView(source({ lines, discounts, total: boxTotal }));
    const cents = (value: string) => Math.round(Number(value) * 100);
    const shown =
      view.rows.reduce(
        (sum, row) =>
          sum + cents(row.price) - row.discounts.reduce((s, d) => s + cents(d.takes), 0),
        0,
      ) - view.billDiscounts.reduce((sum, d) => sum + cents(d.takes), 0);
    expect(summary(view).slice(3)).toEqual([
      ["0.5", "Ham", "6.00", []],
      ["0.25", "Manchego", "3.00", []],
      ["1", "Toast", "3.80", []],
    ]);
    expect(view.total).toBe("41.85");
    expect(shown).toBe(cents(view.total!));
  });

  it("is headed by the receipt's trading name, else the legal name", () => {
    expect(guestBillView(source()).venueName).toBe("Casa Delgado");
    expect(guestBillView(source({ receiptTradingName: null })).venueName).toBe(
      "Delgado e Hijos SL",
    );
  });
});

describe("guestBills", () => {
  const facts = (over: Partial<GuestBillFacts> = {}): GuestBillFacts => ({
    read: { billId: "bill-1", receiptTradingName: "Casa Delgado" },
    lines: [line("b1", 1), line("b2", 2)],
    revision: 4,
    legalName: "Delgado e Hijos SL",
    table: "4",
    languages: ["es-ES", "en-GB"],
    language: "en-GB",
    ...over,
  });
  const bill = (over: Partial<GuestBillParty> = {}): GuestBillParty => ({
    hasPayments: false,
    total: "29.00",
    revision: 4,
    discounts: [discount("d-bill", { kind: "bill" })],
    ...over,
  });
  const at = (...times: string[]) => {
    const left = [...times];
    return guestBills(() => left.shift()!);
  };

  it("is null where the guest's bill does not show", () => {
    const shows = at("2026-11-26T20:00:00.000Z");
    expect(shows(paying({ guestHandedBack: true }), bill(), facts())).toBeNull();
  });

  it("shows the lines with the party bill's discounts and Pay's total beside them", () => {
    const open = paying({ balance: balance({ total: "29.00", outstanding: "29.00" }) });
    const view = at("2026-11-26T20:00:00.000Z")(open, bill(), facts());

    expect(summary(view!)).toEqual([["2", "Beef burger", "29.00", []]]);
    expect(view?.billDiscounts.map(({ id }) => id)).toEqual(["d-bill"]);
    expect(view?.total).toBe("29.00");
    expect(view?.venueName).toBe("Casa Delgado");
  });

  it("shows no total or discounts beside lines read at another revision", () => {
    const newer = bill({ revision: 5, total: "43.50" });
    const open = paying({ balance: balance({ total: "43.50", outstanding: "43.50" }) });
    const view = at("2026-11-26T20:00:00.000Z")(open, newer, facts());

    expect(summary(view!)).toEqual([["2", "Beef burger", "29.00", []]]);
    expect(view?.billDiscounts).toEqual([]);
    expect(view?.total).toBeNull();
  });

  it("shows no total beside rows read at another revision than Pay's balance", () => {
    const newer = bill({ revision: 5, total: "43.50" });
    const three = facts({ lines: [line("b1", 1), line("b2", 2), line("b3", 3)], revision: 5 });
    const open = paying({
      balance: balance({ revision: 4, total: "29.00", outstanding: "29.00" }),
    });
    const view = at("2026-11-26T20:00:00.000Z")(open, newer, three);

    expect(summary(view!)).toEqual([["3", "Beef burger", "43.50", []]]);
    expect(view?.total).toBeNull();
  });

  it("shows Pay's total once its balance is read at the rows' revision", () => {
    const newer = bill({ revision: 5, total: "43.50" });
    const three = facts({ lines: [line("b1", 1), line("b2", 2), line("b3", 3)], revision: 5 });
    const open = paying({
      balance: balance({ revision: 5, total: "43.50", outstanding: "43.50" }),
    });
    const view = at("2026-11-26T20:00:00.000Z")(open, newer, three);

    expect(summary(view!)).toEqual([["3", "Beef burger", "43.50", []]]);
    expect(view?.total).toBe("43.50");
  });

  it("shows what Pay charges where the bill list's total differs from it by a rounding", () => {
    const shows = at("2026-11-26T20:00:00.000Z");
    const open = paying({ balance: balance({ total: "2.67", outstanding: "2.67" }) });
    const view = shows(open, bill({ total: "2.68" }), facts());

    expect(view?.total).toBe("2.67");
    expect(view?.billDiscounts.map(({ id }) => id)).toEqual(["d-bill"]);
  });

  it("shows no total until Pay's balance is read", () => {
    const view = at("2026-11-26T20:00:00.000Z")(paying(), bill(), facts());

    expect(summary(view!)).toEqual([["2", "Beef burger", "29.00", []]]);
    expect(view?.billDiscounts.map(({ id }) => id)).toEqual(["d-bill"]);
    expect(view?.total).toBeNull();
  });

  it("shows the lines with no total while the party bill is not read", () => {
    const open = paying({ balance: balance({ total: "29.00", outstanding: "29.00" }) });
    const view = at("2026-11-26T20:00:00.000Z")(open, undefined, facts());

    expect(summary(view!)).toEqual([["2", "Beef burger", "29.00", []]]);
    expect(view?.total).toBeNull();
  });

  it("shows no rows, discounts or total until the open bill's own lines are read", () => {
    const view = at("2026-11-26T20:00:00.000Z")(
      paying(),
      bill(),
      facts({ read: { billId: "bill-2", receiptTradingName: "Bar Sur" } }),
    );

    expect(view?.rows).toEqual([]);
    expect(view?.billDiscounts).toEqual([]);
    expect(view?.total).toBeNull();
    expect(view?.failed).toBe(false);
    expect(view?.venueName).toBe("Delgado e Hijos SL");
  });

  it("says the open bill's lines could not be read, with no rows or total", () => {
    const view = at("2026-11-26T20:00:00.000Z")(
      paying(),
      bill(),
      facts({ read: { billId: "bill-1", receiptTradingName: null, failed: true } }),
    );

    expect(view?.failed).toBe(true);
    expect(view?.rows).toEqual([]);
    expect(view?.total).toBeNull();
  });

  it("keeps the time a Pay first showed it, and takes a new one on a fresh Pay", () => {
    const shows = at("2026-11-26T20:00:00.000Z", "2026-11-26T20:02:00.000Z");
    expect(shows(paying(), bill(), facts())?.shownAt).toBe("2026-11-26T20:00:00.000Z");
    const read = facts().read;
    expect(
      shows(paying({ balance: balance({ total: "29.00" }) }), bill(), facts({ read }))?.shownAt,
    ).toBe("2026-11-26T20:00:00.000Z");
    expect(shows(paying({ id: 2 }), bill(), facts())?.shownAt).toBe("2026-11-26T20:02:00.000Z");
  });

  it("keeps the view while its inputs are the same", () => {
    const shows = at("2026-11-26T20:00:00.000Z");
    const [open, party, given] = [paying(), bill(), facts()];
    const first = shows(open, party, given);

    expect(shows({ ...open }, party, { ...given })).toBe(first);
    expect(shows(open, bill(), given)).not.toBe(first);
  });
});
