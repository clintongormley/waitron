import { expect, it } from "vitest";
import { checkedCustomerMenuPrint, DEFAULT_CUSTOMER_MENU_PRINT } from "./customer-menu-print.js";

it("keeps every valid saved print choice", () => {
  const saved = {
    paper: "a3",
    orientation: "landscape",
    photos: "large",
    allergens: "words",
    pageColor: "white",
    layout: "one-column",
    sections: [],
  };
  expect(checkedCustomerMenuPrint(saved)).toEqual(saved);
});
it.each([
  { paper: "letter" },
  { orientation: "sideways" },
  { photos: ["small"] },
  { allergens: "none" },
  { pageColor: null },
  { layout: "card" },
  { sections: [{}] },
  { sections: "[]" },
])("refuses %j even if every other saved choice is valid", (change) => {
  expect(checkedCustomerMenuPrint({ ...DEFAULT_CUSTOMER_MENU_PRINT, ...change })).toBeNull();
});
it("refuses print settings outside an object", () => {
  for (const value of [null, "a4", []]) expect(checkedCustomerMenuPrint(value)).toBeNull();
});
