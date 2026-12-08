import { afterEach, expect, it } from "vitest";
import { page } from "vitest/browser";
import { cleanupWidgets } from "../widgets/test-helpers.js";
import { partyBill, switcherParty } from "./till-table-order-screen.bill-switcher.test-helpers.js";
import { mount, showView } from "./till-table-order-screen.test-helpers.js";

afterEach(cleanupWidgets);

it("on a printed €72.00 bill whose receipt took a €50.00 deposit off, Pay reads €22.00 and Record unpaid departure is offered", async () => {
  const { el } = await mount({
    party: switcherParty,
    handheld: true,
    bills: [
      partyBill("wo-4", 1, "22.00", {
        status: "placed",
        total: "72.00",
        hasPayments: true,
        receiptAvailable: true,
        invoiceNumber: "A/2",
        correctives: [],
        amountDue: "22.00",
        advancesPaid: "50.00",
      }),
    ],
  });
  await showView(el, "order", { ifShown: true });

  const dock = page.elementLocator(el.shadowRoot!.querySelector("[data-order-dock]")!);
  await expect.element(dock.getByRole("button", { name: "Pay €22.00", exact: true })).toBeVisible();
  const menu = el.shadowRoot!.querySelector<HTMLElement>("[data-table-menu]")!;
  expect(menu.querySelector("[data-record-departure]")).not.toBeNull();
});
