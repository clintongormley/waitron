import "../src/customer-menu-page.js";
import type { GuestTable } from "../src/guest-table.js";
import { onTestFinished } from "vitest";
import { published } from "./published-menu.js";

export const LINK = "k".repeat(88) + "." + "s".repeat(43);

/** The guest's page at Table 7 with Bill 2 open and its link to share. */
export async function openSharedBill(changes: Partial<GuestTable> = {}) {
  const customer = document.createElement("customer-menu-page");
  const label = { billId: "b2", number: 2, name: null };
  Object.assign(customer, {
    menu: { ...published().menu, ordering: { edition: "lunch", maxQuantity: 4 } },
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
  const main = document.body.appendChild(document.createElement("main"));
  main.append(customer);
  onTestFinished(() => main.remove());
  await customer.updateComplete;
  return customer;
}
