import "../src/customer-menu-page.js";
import type { GuestTable } from "../src/guest-table.js";
import type { CustomerMenuPage } from "../src/customer-menu-page.js";
import { onTestFinished } from "vitest";

export const LINK = "k".repeat(88) + "." + "s".repeat(43);

/** The guest's page at Table 7 with Bill 2 open and its link to share. */
export async function openSharedBill(
  changes: Partial<GuestTable> = {},
  appearance?: CustomerMenuPage["appearance"],
) {
  const customer = document.createElement("customer-menu-page");
  const label = { billId: "b2", number: 2, name: null };
  Object.assign(customer, {
    menu: {
      name: "Lunch",
      language: "en",
      languages: ["en"],
      members: [
        {
          kind: "product",
          name: "Soup",
          description: "Hot",
          image: null,
          price: { min: "7.50", max: "7.50" },
          unit: "",
          allergens: null,
          dietary: [],
          variants: [],
          modifiers: [],
        },
      ],
      ordering: { edition: "lunch", maxQuantity: 4 },
    },
    appearance,
    place: "Table 7",
    table: {
      table: { name: "Table 7", area: "Terrace" },
      bills: [label],
      guests: 4,
      movedAlone: false,
      call: "none",
      ordering: { state: "open" },
      bill: { ...label, link: LINK, total: "0.00", discount: "0.00", setMenus: [], courses: [] },
      ...changes,
    } satisfies GuestTable,
  });
  const main = document.createElement("main");
  main.append(customer);
  document.body.append(main);
  onTestFinished(() => main.remove());
  await customer.updateComplete;
  return customer;
}
