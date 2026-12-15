import { expect, it } from "vitest";
import type { BillSetMenuState } from "@waitron/shared";
import type { TabLine } from "../api/kitchen-api.js";
import { itemsPayLines, payLines, payWindowRows, setMenuPayLines } from "./bill-payment.js";
import { payPortionGroups } from "./items-paid.js";

const row = (over: Partial<TabLine> & Pick<TabLine, "lineNo">): TabLine => ({
  customerName: "Customer name",
  changesAfterSending: null,
  stationId: null,
  movable: false,
  id: `line-${over.lineNo}`,
  productId: "p",
  quantity: "1.000",
  unitPrecision: 0,
  unitPriceGross: "0.00",
  servedAt: null,
  courseId: null,
  sentAt: null,
  firedAt: null,
  state: null,
  groupId: null,
  note: null,
  listId: null,
  menuItemId: null,
  parentProductId: null,
  ...over,
});

const placed = (lineId: string, setMenuLineId: string, priceCents: number) => ({
  lineId,
  setMenuLineId,
  place: 1,
  productId: `product-${lineId}`,
  variantId: null,
  priceCents,
  countsAsCourseId: "starter",
  movable: true,
});

const state = (...dishes: ReturnType<typeof placed>[]): BillSetMenuState => ({
  copies: [],
  recorded: {},
  exact: true,
  setMenus: [
    { lineId: "daily-1", copyId: "daily-copy", lineNo: 1 },
    { lineId: "special-1", copyId: "special-copy", lineNo: 2 },
  ],
  dishes,
});

const menus = [
  row({ lineNo: 1, id: "daily-1", productId: null, name: "Daily menu", unitPriceGross: "14.00" }),
  row({
    lineNo: 2,
    id: "special-1",
    productId: null,
    name: "Special menu",
    unitPriceGross: "20.00",
  }),
];

it("payLines given set menus keeps the menus' rows and leaves out covered dishes at 0.00", () => {
  const lines = [
    ...menus,
    row({ lineNo: 3, id: "soup", name: "Soup" }),
    row({ lineNo: 4, id: "sea-bass", name: "Sea bass" }),
    row({ lineNo: 5, id: "sirloin", name: "Sirloin", unitPriceGross: "5.00" }),
  ];

  expect(
    payLines(
      lines,
      (line) => line.name!,
      state(
        placed("soup", "daily-1", 0),
        placed("sea-bass", "special-1", 0),
        placed("sirloin", "daily-1", 500),
      ),
    ),
  ).toEqual([
    {
      lineNo: 1,
      lineId: "daily-1",
      name: "Daily menu",
      quantity: "1",
      total: "14.00",
      unitTotal: null,
    },
    {
      lineNo: 2,
      lineId: "special-1",
      name: "Special menu",
      quantity: "1",
      total: "20.00",
      unitTotal: null,
    },
    {
      lineNo: 5,
      lineId: "sirloin",
      name: "Sirloin",
      quantity: "1",
      total: "5.00",
      unitTotal: null,
    },
  ]);
});

it("tags a covered dish and a supplement with their own set menu and keeps the menus' own rows", () => {
  const lines = [
    ...menus,
    row({ lineNo: 3, id: "soup", name: "Soup" }),
    row({ lineNo: 4, id: "sirloin", name: "Sirloin", unitPriceGross: "5.00" }),
    row({ lineNo: 5, id: "beer", name: "Beer", unitPriceGross: "3.00" }),
  ];
  const tagged = setMenuPayLines(
    lines,
    (line) => line.name!,
    state(placed("soup", "daily-1", 0), placed("sirloin", "special-1", 500)),
  );
  expect(tagged.map(({ name, total, setMenu }) => [name, total, setMenu])).toEqual([
    ["Daily menu", "14.00", undefined],
    ["Special menu", "20.00", undefined],
    ["Soup", "0.00", { lineId: "daily-1", name: "Daily menu", total: "14.00", quantity: "1" }],
    [
      "Sirloin",
      "5.00",
      { lineId: "special-1", name: "Special menu", total: "20.00", quantity: "1" },
    ],
    ["Beer", "3.00", undefined],
  ]);
});

it("Items keeps identical soups in different set menus apart and shows a covered dish's paid extra", () => {
  const soup = row({ lineNo: 3, name: "Soup", portion: true });
  const second = { ...soup, lineNo: 4, id: "second-soup" };
  const hake = row({ lineNo: 5, name: "Hake" });
  const bread = row({ lineNo: 6, parentLineNo: 5, name: "Bread", unitPriceGross: "1.50" });
  const setMenus = state(
    placed(soup.id, "daily-1", 0),
    placed(second.id, "special-1", 0),
    placed(hake.id, "special-1", 0),
  );
  const picker = itemsPayLines(
    [...menus, soup, second, hake, bread],
    (line) => line.name!,
    setMenus,
    [],
  );
  expect(
    payPortionGroups(picker).map((group) =>
      group.map(({ name, setMenu, total }) => [name, setMenu?.name, total]),
    ),
  ).toEqual([
    [["Soup", "Daily menu", "0.00"]],
    [["Soup", "Special menu", "0.00"]],
    [["Hake", "Special menu", "1.50"]],
  ]);
});

it("a covered soup with bread is listed at the bread's amount", () => {
  const lines = [
    ...menus,
    row({ lineNo: 3, id: "soup", name: "Soup" }),
    row({
      lineNo: 4,
      id: "bread",
      name: "Bread",
      parentLineNo: 3,
      productId: "bread",
      unitPriceGross: "1.50",
    }),
  ];

  expect(payLines(lines, (line) => line.name!, state(placed("soup", "daily-1", 0)))).toEqual([
    {
      lineNo: 1,
      lineId: "daily-1",
      name: "Daily menu",
      quantity: "1",
      total: "14.00",
      unitTotal: null,
    },
    {
      lineNo: 2,
      lineId: "special-1",
      name: "Special menu",
      quantity: "1",
      total: "20.00",
      unitTotal: null,
    },
    {
      lineNo: 3,
      lineId: "soup",
      name: "Soup",
      description: ["Bread"],
      quantity: "1",
      total: "1.50",
      unitTotal: null,
    },
  ]);
});

it("a comped dish that is not in a set menu is still listed", () => {
  const lines = [
    ...menus,
    row({ lineNo: 3, id: "soup", name: "Soup" }),
    row({
      lineNo: 4,
      id: "wine",
      name: "Wine",
      unitPriceGross: "0.00",
      listUnitPriceGross: "6.00",
    }),
  ];

  expect(payLines(lines, (line) => line.name!, state(placed("soup", "daily-1", 0)))).toEqual([
    {
      lineNo: 1,
      lineId: "daily-1",
      name: "Daily menu",
      quantity: "1",
      total: "14.00",
      unitTotal: null,
    },
    {
      lineNo: 2,
      lineId: "special-1",
      name: "Special menu",
      quantity: "1",
      total: "20.00",
      unitTotal: null,
    },
    { lineNo: 4, lineId: "wine", name: "Wine", quantity: "1", total: "0.00", unitTotal: null },
  ]);
});

it("the pay window lists set menus when refunding and their covered dishes when paying for items", () => {
  const lines = [
    ...menus,
    row({ lineNo: 3, id: "soup", name: "Soup" }),
    row({ lineNo: 4, id: "water", unitPriceGross: "2.00" }),
  ];
  const setMenus = state(placed("soup", "daily-1", 0));
  const shown = (refunding: boolean) =>
    payWindowRows(refunding, lines, setMenus, []).map(({ lineId, name }) => [lineId, name]);

  expect(shown(true)).toEqual([
    ["daily-1", "Daily menu"],
    ["special-1", "Special menu"],
    ["water", ""],
  ]);
  expect(shown(false)).toEqual([
    ["soup", "Soup"],
    ["water", ""],
  ]);
});
