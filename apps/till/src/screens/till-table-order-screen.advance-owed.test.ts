import { afterEach, expect, it } from "vitest";
import { page } from "vitest/browser";
import type { PartyBill } from "../api/floor-api.js";
import { cleanupWidgets } from "../widgets/test-helpers.js";
import { partyBill, switcherParty } from "./till-table-order-screen.bill-switcher.test-helpers.js";
import { mount, showView } from "./till-table-order-screen.test-helpers.js";

afterEach(cleanupWidgets);

/** A printed €72.00 bill whose receipt took a €50.00 deposit off, which the box sends as owing 22.00. */
const printed = (over: Partial<PartyBill> = {}) =>
  partyBill("wo-4", 1, "22.00", {
    status: "placed",
    total: "72.00",
    hasPayments: true,
    receiptAvailable: true,
    invoiceNumber: "A/2",
    correctives: [],
    amountDue: "22.00",
    stillOwed: "22.00",
    ...over,
  });

async function shown(bill: PartyBill) {
  const { el } = await mount({ party: switcherParty, handheld: true, bills: [bill] });
  await showView(el, "order", { ifShown: true });
  const dock = page.elementLocator(el.shadowRoot!.querySelector("[data-order-dock]")!);
  const menu = el.shadowRoot!.querySelector<HTMLElement>("[data-table-menu]")!;
  return { dock, menu };
}

it("on a printed €72.00 bill whose receipt took a €50.00 deposit off, Pay reads €22.00 and Record unpaid departure is offered", async () => {
  const { dock, menu } = await shown(printed());

  await expect.element(dock.getByRole("button", { name: "Pay €22.00", exact: true })).toBeVisible();
  expect(menu.querySelector("[data-record-departure]")).not.toBeNull();
});

it("Pay reads the box's still-owed figure as sent, not one worked out from the bill's other figures", async () => {
  const { dock } = await shown(printed({ stillOwed: "30.00" }));

  await expect.element(dock.getByRole("button", { name: "Pay €30.00", exact: true })).toBeVisible();
});

it("Record unpaid departure is not offered on a bill the box counts as overpaid, whatever its other figures say", async () => {
  const { menu } = await shown(printed({ stillOwed: "-1.00" }));

  expect(menu.querySelector("[data-record-departure]")).toBeNull();
});
