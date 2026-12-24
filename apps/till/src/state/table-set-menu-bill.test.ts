import { describe, expect, it } from "vitest";
import { setMenuCopyOf, sumDecimals } from "@waitron/shared";
import { line as billLine } from "../../test/bill-pay-app.js";
import { daily, seaBass, special } from "../../test/set-menu-widgets.js";
import type { DraftPreview, DraftPreviewLine } from "../api/drafts-api.js";
import type { TabLine } from "../api/kitchen-api.js";
import { newOrderRise, tableSetMenuBill } from "./table-set-menu-bill.js";
import type { OrderLine } from "./working-order.js";

it("joins the box's portions to their own draft lines and counts each charged extra once", () => {
  const bass = {
    ...seaBass,
    quantity: "2",
    optionSnapshots: [
      {
        listName: { en: "Side" },
        listCustomerName: null,
        listKitchenName: null,
        labelName: { en: "Chips" },
        labelCustomerName: null,
        labelKitchenName: null,
      },
    ],
  };
  const soup = {
    ...seaBass,
    draftLineId: "soup",
    product: { ...seaBass.product, name: "Soup" },
  };
  const quote: DraftPreview = {
    billId: "bill",
    billRevision: 5,
    draftId: "draft",
    draftRevision: 4,
    exact: true,
    total: "24.00",
    discounts: [],
    menus: [{ key: "menu-1", setMenuId: daily.menuId, menuVersionId: "lunch", charge: "14.00" }],
    copies: [{ setMenuId: daily.menuId, versionId: "lunch", name: daily.name, terms: daily.terms }],
    lines: [
      {
        draftLineId: bass.draftLineId!,
        portion: 1,
        quantity: "1.000",
        charge: "8.00",
        setMenu: null,
        extras: [],
      },
      {
        draftLineId: soup.draftLineId,
        portion: 0,
        quantity: "1.000",
        charge: "0.00",
        setMenu: { key: "menu-1", place: 0 },
        extras: [],
      },
      {
        draftLineId: bass.draftLineId!,
        portion: 0,
        quantity: "1.000",
        charge: "0.00",
        setMenu: { key: "menu-1", place: 1 },
        extras: [{ charge: "2.00" }],
      },
    ],
  };
  const display = tableSetMenuBill({ total: "0.00" }, [], [bass, soup], quote, [], () => "");
  const [menu] = display.menus;
  expect(
    menu!.places.map(({ dishes }) => dishes.map(({ name, amount }) => [name, Number(amount)])),
  ).toEqual([[["Soup", 0]], [["Sea bass", 2]], []]);
  expect(
    display.other.map(({ name, quantity, amount }) => [name, Number(quantity), Number(amount)]),
  ).toEqual([["Sea bass", 1, 8]]);
  expect(menu!.places[1]!.dishes[0]!.options).toEqual(["Chips"]);
  expect(display.draft.get(bass)).toMatchObject({ covered: false });
  expect(display.draft.get(bass)!.partly).toBe(true);
  expect(display.draft.get(soup)).toMatchObject({ covered: true, names: [daily.name] });
  expect(display.draft.get(soup)!.partly).toBeUndefined();
  expect(Number(display.draft.get(bass)!.amount)).toBe(10);
  expect(
    Number(
      sumDecimals([
        menu!.amount,
        ...menu!.places.flatMap(({ dishes }) => dishes.map(({ amount }) => amount)),
        ...display.other.map(({ amount }) => amount),
      ]),
    ),
  ).toBe(Number(display.total));
});

describe("a row split between a set menu and its own price", () => {
  const partlyFor = (inMenu: readonly boolean[]) => {
    const bass = { ...seaBass, quantity: String(inMenu.length) };
    const quote: DraftPreview = {
      billId: "bill",
      billRevision: 5,
      draftId: "draft",
      draftRevision: 4,
      exact: true,
      total: "22.00",
      discounts: [],
      menus: [{ key: "menu-1", setMenuId: daily.menuId, menuVersionId: "lunch", charge: "14.00" }],
      copies: [
        { setMenuId: daily.menuId, versionId: "lunch", name: daily.name, terms: daily.terms },
      ],
      lines: inMenu.map((menu, portion): DraftPreviewLine => ({
        draftLineId: bass.draftLineId!,
        portion,
        quantity: "1.000",
        charge: menu ? "0.00" : "8.00",
        setMenu: menu ? { key: "menu-1", place: 1 } : null,
        extras: [],
      })),
    };
    const display = tableSetMenuBill({ total: "0.00" }, [], [bass], quote, [], () => "");
    return display.draft.get(bass);
  };

  it("is partly in the menu when its first portion is charged on its own", () => {
    expect(partlyFor([false, true])).toMatchObject({ covered: false, partly: true });
  });

  it("stays partly in the menu over three portions", () => {
    expect(partlyFor([false, true, false])).toMatchObject({ covered: false, partly: true });
  });
});

it("assigns the charged cancellation to its own portions and share of the Bill total", () => {
  const line: TabLine = {
    customerName: "Customer name",
    id: "bravas",
    lineNo: 1,
    name: "Bravas",
    productId: "bravas",
    quantity: "4.000",
    cancelledQuantity: "1.000",
    unitPriceGross: "3.00",
    courseId: null,
    stationId: null,
    changesAfterSending: null,
    movable: false,
    servedAt: null,
    firedAt: null,
    sentAt: null,
    state: null,
    groupId: null,
    listId: null,
    menuItemId: null,
    parentProductId: null,
    note: null,
  };
  const display = tableSetMenuBill({ total: "12.00" }, [line], [], undefined, [], () => "Bravas");
  expect(
    display.other.map(({ name, quantity, amount, cancelled }) => [
      name,
      Number(quantity),
      Number(amount),
      cancelled,
    ]),
  ).toEqual([
    ["Bravas", 3, 9, false],
    ["Bravas", 1, 3, true],
  ]);
  expect(display.other.map(({ lineIds }) => lineIds)).toEqual([["bravas"], []]);
});

const sentDish = (id: string, lineNo: number, unitPriceGross: string): TabLine => ({
  customerName: "Customer name",
  id,
  lineNo,
  name: id,
  productId: id,
  quantity: "1.000",
  unitPriceGross,
  courseId: null,
  stationId: null,
  changesAfterSending: null,
  movable: true,
  servedAt: null,
  firedAt: null,
  sentAt: null,
  state: null,
  groupId: null,
  listId: null,
  menuItemId: null,
  parentProductId: null,
  note: null,
});

const newDish = (id: string, unitPrice: string): OrderLine => ({
  ...seaBass,
  draftLineId: id,
  setMenuId: undefined,
  product: { ...seaBass.product, id, name: id, unitPrice },
});

it("rises by the total with the New order less the saved total, or by the New order's own prices without a set-menu display", () => {
  const wine = sentDish("wine", 1, "5.00");
  const savedWine: DraftPreviewLine = {
    lineId: "wine",
    quantity: "1.000",
    charge: "5.00",
    setMenu: null,
    extras: [],
  };
  const bread = newDish("bread", "2.50");
  const breadRow: DraftPreviewLine = {
    draftLineId: "bread",
    portion: 0,
    quantity: "1.000",
    charge: "2.50",
    setMenu: null,
    extras: [],
  };
  const quote: DraftPreview = {
    billId: "bill",
    billRevision: 5,
    draftId: "draft",
    draftRevision: 4,
    exact: true,
    total: "26.50",
    discounts: [],
    menus: [{ key: "menu-1", setMenuId: special.menuId, menuVersionId: "lunch", charge: "19.00" }],
    copies: [
      { setMenuId: special.menuId, versionId: "lunch", name: special.name, terms: special.terms },
    ],
    lines: [
      savedWine,
      {
        draftLineId: seaBass.draftLineId!,
        portion: 0,
        quantity: "1.000",
        charge: "0.00",
        setMenu: { key: "menu-1", place: 0 },
        extras: [],
      },
      breadRow,
    ],
  };
  const both = [seaBass, bread];
  const display = tableSetMenuBill({ total: "5.00" }, [wine], both, quote, [], () => "");
  expect(Number(newOrderRise(both, display))).toBe(21.5);
  const breadQuote = { ...quote, total: "7.50", menus: [], lines: [savedWine, breadRow] };
  const breadDisplay = tableSetMenuBill(
    { total: "5.00" },
    [wine],
    [bread],
    breadQuote,
    [],
    () => "",
  );
  expect(Number(newOrderRise([bread], breadDisplay))).toBe(2.5);
  expect(Number(newOrderRise(both, undefined))).toBe(2.5);
});

const newMenuQuote = (total: string, lines: DraftPreviewLine[]): DraftPreview => ({
  billId: "bill",
  billRevision: 5,
  draftId: "draft",
  draftRevision: 4,
  exact: true,
  total,
  discounts: [],
  menus: [{ key: "menu-new", setMenuId: daily.menuId, menuVersionId: "lunch", charge: total }],
  copies: [{ setMenuId: daily.menuId, versionId: "lunch", name: daily.name, terms: daily.terms }],
  lines,
});

const inMenu = (place: number) => ({
  quantity: "1.000",
  charge: "0.00",
  setMenu: { key: "menu-new", place },
  extras: [],
});

it("rises by what a new set menu that takes in a sent dish adds to the total", () => {
  const main = newDish("main", "12.00");
  const quote = newMenuQuote("14.00", [
    { lineId: "bravas", ...inMenu(0) },
    { draftLineId: "main", portion: 0, ...inMenu(1) },
  ]);
  const bravas = sentDish("bravas", 1, "8.00");
  const display = tableSetMenuBill({ total: "8.00" }, [bravas], [main], quote, [], () => "");
  expect(display.draft.get(main)).toMatchObject({ covered: true });
  expect(Number(display.draft.get(main)!.amount)).toBe(0);
  expect(Number(newOrderRise([main], display))).toBe(6);
});

it("falls when a new dish completes a set menu cheaper than the sent dishes' own prices", () => {
  const dessert = newDish("dessert", "3.00");
  const quote = newMenuQuote("14.00", [
    { lineId: "starter", ...inMenu(0) },
    { lineId: "main", ...inMenu(1) },
    { draftLineId: "dessert", portion: 0, ...inMenu(2) },
  ]);
  const lines = [sentDish("starter", 1, "8.00"), sentDish("main", 2, "9.00")];
  const display = tableSetMenuBill({ total: "17.00" }, lines, [dessert], quote, [], () => "");
  expect(display.sent.get("main")?.names).toEqual(["Daily menu"]);
  expect(display.draft.get(dessert)?.names).toEqual(["Daily menu"]);
  expect(Number(newOrderRise([dessert], display))).toBe(-3);
});

it("rises by what a new set menu that replaces a saved one and holds its sent dishes adds", () => {
  const soup = newDish("soup", "6.00");
  const quote = newMenuQuote("16.00", [
    { lineId: "bravas", ...inMenu(0) },
    { lineId: "steak", ...inMenu(1) },
    { draftLineId: "soup", portion: 0, ...inMenu(0) },
  ]);
  const bill = {
    total: "14.00",
    setMenus: {
      copies: [setMenuCopyOf(daily, "lunch")],
      recorded: { [daily.menuId]: "lunch" },
      exact: true,
      setMenus: [{ lineId: "saved-menu", copyId: daily.key, lineNo: 1 }],
      dishes: [],
    },
  };
  const lines = [
    sentDish("saved-menu", 1, "14.00"),
    sentDish("bravas", 2, "0.00"),
    sentDish("steak", 3, "0.00"),
  ];
  const display = tableSetMenuBill(bill, lines, [soup], quote, [], () => "");
  expect(display.menus.map(({ key, saved }) => [key, saved])).toEqual([["menu-new", false]]);
  expect(Number(newOrderRise([soup], display))).toBe(2);
});

it("rises by what a new set menu tied to a sent dish it gives no place, or to none of the order, adds", () => {
  const main = newDish("main", "12.00");
  const unplacedBravas = {
    lineId: "bravas",
    ...inMenu(0),
    setMenu: { key: "menu-new", place: null },
  };
  const quote = newMenuQuote("14.00", [
    unplacedBravas,
    { draftLineId: "main", portion: 0, ...inMenu(1) },
  ]);
  const bravas = sentDish("bravas", 1, "8.00");
  const display = tableSetMenuBill({ total: "8.00" }, [bravas], [main], quote, [], () => "");
  expect(display.other.map(({ unsent, place }) => [unsent, place])).toEqual([
    [false, { key: "menu-new", place: null }],
  ]);
  expect(Number(newOrderRise([main], display))).toBe(6);

  const bread = newDish("bread", "2.50");
  const breadQuote = {
    ...newMenuQuote("16.50", [
      {
        draftLineId: "bread",
        portion: 0,
        quantity: "1.000",
        charge: "2.50",
        setMenu: null,
        extras: [],
      },
    ]),
    menus: [{ key: "menu-new", setMenuId: daily.menuId, menuVersionId: "lunch", charge: "14.00" }],
  };
  const shown = tableSetMenuBill({ total: "0.00" }, [], [bread], breadQuote, [], () => "");
  expect(Number(newOrderRise([bread], shown))).toBe(16.5);
});

it("keeps the code of Waitron's own unit on a sent dish and on one not sent yet", () => {
  const sent = {
    ...billLine({ name: "Ham", quantity: "0.200", unitPriceGross: "90.00" }),
    unitName: { en: "kg" },
    hardwareUnit: "kg" as const,
  };
  const draft: OrderLine = {
    ...seaBass,
    quantity: "0.300",
    product: { ...seaBass.product, unit: undefined, pricingUnit: "weight" },
  };
  const { other } = tableSetMenuBill(
    { total: "18.00" },
    [sent],
    [draft],
    undefined,
    [],
    (line) => line.name!,
  );
  expect(other).toMatchObject([
    { name: "Ham", quantity: "0.200", hardwareUnit: "kg" },
    { name: "Sea bass", quantity: "0.300", hardwareUnit: "kg" },
  ]);
});
