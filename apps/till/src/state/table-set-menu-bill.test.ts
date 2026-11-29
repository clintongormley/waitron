import { expect, it } from "vitest";
import { sumDecimals } from "@waitron/shared";
import { daily, seaBass } from "../../test/set-menu-widgets.js";
import type { DraftPreview } from "../api/drafts-api.js";
import type { TabLine } from "../api/kitchen-api.js";
import { newOrderAmount, tableSetMenuBill } from "./table-set-menu-bill.js";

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

it("sums a New order as its rows show it, with a set menu the quote forms only from those rows", () => {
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
