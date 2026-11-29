import { expect, it } from "vitest";
import {
  checkedCustomerMenuPrint,
  DEFAULT_CUSTOMER_MENU_PRINT,
  printSectionsFor,
} from "./customer-menu-print.js";

const first = "00000000-0000-4000-8000-000000000001";
const second = "00000000-0000-4000-8000-000000000002";
const removed = "00000000-0000-4000-8000-000000000003";

it("keeps every valid saved print choice", () => {
  const saved = {
    paper: "a3",
    orientation: "landscape",
    photos: "large",
    allergens: "words",
    pageColor: "white",
    layout: "one-column",
    sections: [second, first],
    excludedSections: [second],
    pageBreakSections: [first],
    sidePanelSections: [second],
  };
  expect(checkedCustomerMenuPrint(saved)).toEqual(saved);
});
it.each(["two-columns", "side-panel", "card", "price-list"])(
  "accepts print layout %s",
  (layout) => {
    expect(checkedCustomerMenuPrint({ ...DEFAULT_CUSTOMER_MENU_PRINT, layout })?.layout).toBe(
      layout,
    );
  },
);

it.each([
  { paper: "letter" },
  { orientation: "sideways" },
  { photos: ["small"] },
  { allergens: "none" },
  { pageColor: null },
  { layout: "poster" },
  { sections: [{}] },
  { sections: "[]" },
  { sections: [first, first] },
  { sections: ["invalid"] },
  { sections: [first], excludedSections: [second] },
  { sections: [first], pageBreakSections: [null] },
  { sections: [first], sidePanelSections: [second] },
  { sections: [first], sidePanelSections: [first, first] },
  { sections: [first], sidePanelSections: null },
])("refuses %j even if every other saved choice is valid", (change) => {
  expect(checkedCustomerMenuPrint({ ...DEFAULT_CUSTOMER_MENU_PRINT, ...change })).toBeNull();
});
it("refuses print settings outside an object", () => {
  for (const value of [null, "a4", []]) expect(checkedCustomerMenuPrint(value)).toBeNull();
});

it("keeps saved order and flags, drops missing sections and appends new ones ticked", () => {
  expect(
    printSectionsFor(
      [
        { id: first, name: "Starters" },
        { id: second, name: "Drinks" },
      ],
      {
        ...DEFAULT_CUSTOMER_MENU_PRINT,
        sections: [removed, second],
        excludedSections: [second],
        pageBreakSections: [second],
      },
    ),
  ).toEqual([
    { id: second, name: "Drinks", included: false, newPage: true },
    { id: first, name: "Starters", included: true, newPage: false },
  ]);
});

it("places newly published loose dishes ahead of a saved section order", () => {
  const outside = "00000000-0000-4000-8000-000000000004";
  const rows = [
    { id: outside, name: "" },
    { id: first, name: "Starters" },
    { id: second, name: "Drinks" },
  ];
  const print = { ...DEFAULT_CUSTOMER_MENU_PRINT, sections: [second, first] };

  expect(printSectionsFor(rows, print, outside).map(({ id }) => id)).toEqual([
    outside,
    second,
    first,
  ]);
  expect(
    printSectionsFor(rows, { ...print, sections: [second, outside, first] }, outside).map(
      ({ id }) => id,
    ),
  ).toEqual([second, outside, first]);
});
