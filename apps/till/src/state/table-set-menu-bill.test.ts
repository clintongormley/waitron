import { expect, it } from "vitest";
import { setMenuCopyOf, sumDecimals } from "@waitron/shared";
import { daily, seaBass } from "../../test/set-menu-widgets.js";
import type { DraftPreview, DraftPreviewLine } from "../api/drafts-api.js";
import type { TabLine } from "../api/kitchen-api.js";
import { newOrderAmount, tableSetMenuBill } from "./table-set-menu-bill.js";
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

it("assigns the charged cancellation to its own portions and share of the Bill total", () => {
  const line: TabLine = {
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
});

it("sums a New order as its rows show it, plus each new set menu whose dishes are all its own", () => {
  const soup = { ...seaBass, draftLineId: "soup", product: { ...seaBass.product, name: "Soup" } };
  const quote: DraftPreview = {
    billId: "bill",
    billRevision: 5,
    draftId: "draft",
    draftRevision: 4,
    exact: true,
    total: "17.00",
    menus: [{ key: "menu-1", setMenuId: daily.menuId, menuVersionId: "lunch", charge: "14.00" }],
    copies: [{ setMenuId: daily.menuId, versionId: "lunch", name: daily.name, terms: daily.terms }],
    lines: [
      {
        draftLineId: seaBass.draftLineId!,
        portion: 0,
        quantity: "1.000",
        charge: "3.00",
        setMenu: { key: "menu-1", place: 1 },
        extras: [],
      },
    ],
  };
  const display = tableSetMenuBill({ total: "0.00" }, [], [seaBass], quote, [], () => "");
  const bread = { ...soup, setMenuId: undefined, product: { ...soup.product, unitPrice: "2.50" } };
  expect(Number(newOrderAmount([seaBass, bread], display))).toBe(19.5);
  expect(Number(newOrderAmount([bread], display))).toBe(2.5);
  expect(Number(newOrderAmount([seaBass, bread], undefined))).toBe(2.5);
});

const sentDish = (id: string, lineNo: number, unitPriceGross: string): TabLine => ({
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

const newMenuQuote = (total: string, lines: DraftPreviewLine[]): DraftPreview => ({
  billId: "bill",
  billRevision: 5,
  draftId: "draft",
  draftRevision: 4,
  exact: true,
  total,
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

it("leaves out the charge of a new set menu that takes in a sent dish", () => {
  const main = newDish("main", "12.00");
  const quote = newMenuQuote("14.00", [
    { lineId: "bravas", ...inMenu(0) },
    { draftLineId: "main", portion: 0, ...inMenu(1) },
  ]);
  const bravas = sentDish("bravas", 1, "8.00");
  const display = tableSetMenuBill({ total: "8.00" }, [bravas], [main], quote, [], () => "");
  expect(display.draft.get(main)).toMatchObject({ covered: true });
  expect(Number(display.draft.get(main)!.amount)).toBe(0);
  expect(Number(newOrderAmount([main], display))).toBe(0);
});

it("leaves out the charge of a new set menu that replaces a saved one and holds its sent dishes", () => {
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
  expect(Number(newOrderAmount([soup], display))).toBe(0);
});

it("leaves out the charge of a new set menu tied to a sent dish it gives no place, or to none of the order", () => {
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
  expect(Number(newOrderAmount([main], display))).toBe(0);

  const bread = newDish("bread", "2.50");
  const breadQuote = newMenuQuote("16.50", [
    {
      draftLineId: "bread",
      portion: 0,
      quantity: "1.000",
      charge: "2.50",
      setMenu: null,
      extras: [],
    },
  ]);
  const shown = tableSetMenuBill({ total: "0.00" }, [], [bread], breadQuote, [], () => "");
  expect(Number(newOrderAmount([bread], shown))).toBe(2.5);
});
